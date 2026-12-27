package main

import (
	"slices"
	"testing"
)

const workflow = `
on:
  push:
    paths:
      - '.github/workflows/deploy-course.yml'
      # A comment.
      - 'services/cmd/course/**'
      - 'services/internal/api/v1/course_types.go'
      - 'services/migrations/*.go'
      - 'services/pkg/azure/**'
      - 'services/Dockerfile'
      - 'services/go.mod'
jobs:
  deploy:
    steps:
      - run: docker build --file services/Dockerfile --build-arg SERVICE=course --tag "${DOCKER_TAG}" services
`

func TestMissingTriggers(t *testing.T) {
	program, dockerfile, ok := parseBuild("deploy-course.yml", workflow)
	if !ok || program != "course" || dockerfile != "services/Dockerfile" {
		t.Fatalf("got program %q, Dockerfile %q, %t", program, dockerfile, ok)
	}

	got := missingTriggers(parseTriggers(workflow), "deploy-course.yml", dockerfile, []string{
		"services/cmd/course",
		"services/internal/api/v1",
		"services/migrations",
		"services/pkg/azure/blobstorage",
		"services/pkg/cache",
	})
	want := []string{"services/go.sum", "services/internal/api/v1/**", "services/pkg/cache/**"}
	if !slices.Equal(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestParseBuild(t *testing.T) {
	program, dockerfile, ok := parseBuild("deploy-coursescan.yml",
		`docker build --file services/Dockerfile.coursescan --tag "${DOCKER_TAG}" services`)
	if !ok || program != "coursescan" || dockerfile != "services/Dockerfile.coursescan" {
		t.Fatalf("got program %q, Dockerfile %q, %t", program, dockerfile, ok)
	}
	if _, _, ok := parseBuild("deploy-web-client.yml", "run: npm run build"); ok {
		t.Fatal("a website isn't a Go program")
	}
}
