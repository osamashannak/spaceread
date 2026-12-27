// Command deploytriggers checks that a change to any code a program uses also
// deploys that program.
//
// Every deploy workflow lists the folders that start it. When a program starts using
// another package and nobody adds it to the list, later changes to that package never
// go live, and nothing fails. Run it from services/:
//
//	go run ./cmd/deploytriggers
package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

const module = "github.com/osamashannak/uaeu-space/services"

var (
	// The program and the Dockerfile that a workflow builds.
	buildCommand = regexp.MustCompile(`docker build --file (\S+)(?: --build-arg SERVICE=(\S+))?`)
	pathsBlock   = regexp.MustCompile(`(?m)^    paths:\n((?:      .*\n)+)`)
	pathEntry    = regexp.MustCompile(`(?m)^      - '([^']+)'`)
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	files, err := filepath.Glob("../.github/workflows/deploy-*.yml")
	if err != nil {
		return err
	}

	var problems []error
	checked := 0
	for _, file := range files {
		content, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		name := filepath.Base(file)
		program, dockerfile, ok := parseBuild(name, string(content))
		if !ok {
			continue // A website, which is a single folder.
		}
		checked++

		packages, err := packagesOf(program)
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		triggers := parseTriggers(string(content))
		for _, missing := range missingTriggers(triggers, name, dockerfile, packages) {
			problems = append(problems, fmt.Errorf("%s doesn't run when this changes, add it to its paths: '%s'", name, missing))
		}
	}
	if checked == 0 {
		return errors.New("found no workflows that deploy a Go program, run this from services/")
	}
	if len(problems) > 0 {
		return errors.Join(problems...)
	}
	fmt.Printf("All %d deploy workflows run when the code they deploy changes.\n", checked)
	return nil
}

// parseBuild returns the folder in cmd/ of the program that a workflow deploys, and its Dockerfile.
func parseBuild(name, workflow string) (program, dockerfile string, ok bool) {
	match := buildCommand.FindStringSubmatch(workflow)
	if match == nil {
		return "", "", false
	}
	dockerfile, program = match[1], match[2]
	if program == "" { // It has a Dockerfile of its own.
		program = strings.TrimSuffix(strings.TrimPrefix(name, "deploy-"), ".yml")
	}
	return program, dockerfile, true
}

func parseTriggers(workflow string) []string {
	block := pathsBlock.FindStringSubmatch(workflow)
	if block == nil {
		return nil
	}
	var triggers []string
	for _, entry := range pathEntry.FindAllStringSubmatch(block[1], -1) {
		triggers = append(triggers, entry[1])
	}
	return triggers
}

// packagesOf returns the folders, from the top of the repository, of this module's
// packages that are compiled into a program.
func packagesOf(program string) ([]string, error) {
	command := exec.Command("go", "list", "-deps", "./cmd/"+program)
	// The images are built for Linux, which can use different packages.
	command.Env = append(os.Environ(), "GOOS=linux", "GOARCH=amd64", "CGO_ENABLED=0")
	command.Stderr = os.Stderr
	output, err := command.Output()
	if err != nil {
		return nil, fmt.Errorf("list the packages of %s: %w", program, err)
	}
	var folders []string
	for _, pkg := range strings.Fields(string(output)) {
		if folder, ok := strings.CutPrefix(pkg, module+"/"); ok {
			folders = append(folders, "services/"+folder)
		}
	}
	return folders, nil
}

// missingTriggers returns what has to be added to the triggers of a workflow.
func missingTriggers(triggers []string, name, dockerfile string, packages []string) []string {
	var missing []string
	for _, file := range []string{".github/workflows/" + name, dockerfile, "services/go.mod", "services/go.sum"} {
		if !slices.Contains(triggers, file) {
			missing = append(missing, file)
		}
	}
	for _, folder := range packages {
		if !coversPackage(triggers, folder) {
			missing = append(missing, folder+"/**")
		}
	}
	return missing
}

// coversPackage reports whether every Go file in a folder is a trigger. Listing only some
// of its files isn't enough, because a new file or a moved type would be missed.
func coversPackage(triggers []string, folder string) bool {
	if slices.Contains(triggers, folder+"/*.go") {
		return true
	}
	for ; folder != "."; folder = path.Dir(folder) {
		if slices.Contains(triggers, folder+"/**") {
			return true
		}
	}
	return false
}
