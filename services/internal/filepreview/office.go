package filepreview

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"path"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

const maxPartSize = 64 << 20

type officeFile struct{ parts map[string]*zip.File }

// officeHiddenContent lists what a printed copy of a docx, pptx or xlsx leaves out.
func officeHiddenContent(contents []byte) ([]Item, error) {
	archive, err := zip.NewReader(bytes.NewReader(contents), int64(len(contents)))
	if err != nil {
		return nil, err
	}
	file := officeFile{parts: map[string]*zip.File{}}
	for _, part := range archive.File {
		file.parts[strings.TrimPrefix(part.Name, "/")] = part
	}
	switch {
	case file.parts["word/document.xml"] != nil:
		return file.wordItems()
	case file.parts["ppt/presentation.xml"] != nil:
		return file.slideItems()
	case file.parts["xl/workbook.xml"] != nil:
		return file.sheetItems()
	}
	return nil, errors.New("not a word, powerpoint or excel file")
}

// walk calls visit for each XML token. stack holds the open element names.
func (f officeFile) walk(name string, visit func(token xml.Token, stack []string)) error {
	part := f.parts[name]
	if part == nil {
		return nil
	}
	reader, err := part.Open()
	if err != nil {
		return err
	}
	defer reader.Close()
	limited := &io.LimitedReader{R: reader, N: maxPartSize}
	decoder := xml.NewDecoder(limited)
	var stack []string
	for {
		token, err := decoder.Token()
		if errors.Is(err, io.EOF) && limited.N > 0 {
			return nil
		}
		if err != nil {
			return fmt.Errorf("read %s: %w", name, err)
		}
		switch t := token.(type) {
		case xml.StartElement:
			stack = append(stack, t.Name.Local)
			visit(t, stack)
		case xml.EndElement:
			visit(t, stack)
			stack = stack[:len(stack)-1]
		default:
			visit(t, stack)
		}
	}
}

func (f officeFile) matching(pattern string) []string {
	expression := regexp.MustCompile(pattern)
	var names []string
	for name := range f.parts {
		if expression.MatchString(name) {
			names = append(names, name)
		}
	}
	sort.Strings(names)
	return names
}

func attribute(element xml.StartElement, name string) (string, bool) {
	for _, attr := range element.Attr {
		if attr.Name.Local == name {
			return attr.Value, true
		}
	}
	return "", false
}

func isOff(value string) bool { return value == "0" || value == "false" || value == "off" }

// texts returns the text inside each element named group, using only text
// elements in textNames.
func (f officeFile) texts(part, group string, textNames ...string) ([]string, error) {
	var (
		result  []string
		current strings.Builder
		depth   int
	)
	err := f.walk(part, func(token xml.Token, stack []string) {
		name := ""
		if len(stack) > 0 {
			name = stack[len(stack)-1]
		}
		switch t := token.(type) {
		case xml.StartElement:
			if name == group {
				depth++
			}
			if name == "p" {
				current.WriteByte(' ')
			}
		case xml.CharData:
			// Fields such as slide numbers aren't something the author wrote.
			if depth > 0 && contains(textNames, name) && !contains(stack, "fld") {
				current.Write(t)
			}
		case xml.EndElement:
			if name == group {
				if depth--; depth == 0 {
					if text := strings.TrimSpace(current.String()); text != "" {
						result = append(result, text)
					}
					current.Reset()
				}
			}
		}
	})
	return result, err
}

func contains(values []string, value string) bool {
	for _, candidate := range values {
		if candidate == value {
			return true
		}
	}
	return false
}

func (f officeFile) wordItems() ([]Item, error) {
	var items []Item
	// Text split over neighbouring runs reads better joined together.
	add := func(kind, text string, joined bool) {
		if last := len(items) - 1; joined && last >= 0 && items[last].Kind == kind {
			items[last].Text += text
			return
		}
		items = append(items, Item{Kind: kind, Text: text})
	}
	for _, name := range f.matching(`^word/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$`) {
		hidden, lastKind := false, ""
		if err := f.walk(name, func(token xml.Token, stack []string) {
			if len(stack) == 0 {
				return
			}
			element := stack[len(stack)-1]
			switch t := token.(type) {
			case xml.StartElement:
				switch element {
				case "r":
					hidden = false
				case "vanish":
					value, _ := attribute(t, "val")
					hidden = contains(stack, "r") && !isOff(value)
				}
			case xml.CharData:
				kind := ""
				if element == "delText" {
					kind = KindDeletedText
				} else if element == "t" && hidden {
					kind = KindHiddenText
				} else if element != "t" {
					return
				}
				if kind != "" {
					add(kind, string(t), kind == lastKind)
				}
				lastKind = kind
			case xml.EndElement:
				if element == "p" {
					lastKind = ""
				}
			}
		}); err != nil {
			return nil, err
		}
	}
	comments, err := f.texts("word/comments.xml", "comment", "t")
	for _, text := range comments {
		items = append(items, Item{Kind: KindComment, Text: text})
	}
	return items, err
}

type relationship struct{ kind, target string }

// relationships resolves the targets of a part's links to other parts.
func (f officeFile) relationships(part string) (map[string]relationship, error) {
	result := map[string]relationship{}
	directory, name := path.Split(part)
	err := f.walk(directory+"_rels/"+name+".rels", func(token xml.Token, _ []string) {
		element, ok := token.(xml.StartElement)
		if !ok || element.Name.Local != "Relationship" {
			return
		}
		if mode, _ := attribute(element, "TargetMode"); mode == "External" {
			return
		}
		id, _ := attribute(element, "Id")
		kind, _ := attribute(element, "Type")
		target, _ := attribute(element, "Target")
		if strings.HasPrefix(target, "/") {
			target = strings.TrimPrefix(target, "/")
		} else {
			target = path.Join(directory, target)
		}
		result[id] = relationship{kind: path.Base(kind), target: target}
	})
	return result, err
}

func (f officeFile) slideItems() ([]Item, error) {
	relationships, err := f.relationships("ppt/presentation.xml")
	if err != nil {
		return nil, err
	}
	var slides []string
	if err := f.walk("ppt/presentation.xml", func(token xml.Token, _ []string) {
		if element, ok := token.(xml.StartElement); ok && element.Name.Local == "sldId" {
			for _, attr := range element.Attr {
				// The slide's own id attribute has no namespace.
				if attr.Name.Local == "id" && attr.Name.Space != "" {
					slides = append(slides, relationships[attr.Value].target)
				}
			}
		}
	}); err != nil {
		return nil, err
	}

	var items []Item
	for i, slide := range slides {
		page := i + 1
		if err := f.walk(slide, func(token xml.Token, stack []string) {
			if element, ok := token.(xml.StartElement); ok && len(stack) == 1 {
				if show, found := attribute(element, "show"); found && isOff(show) {
					items = append(items, Item{Kind: KindHiddenSlide, Page: page})
				}
			}
		}); err != nil {
			return nil, err
		}
		related, err := f.relationships(slide)
		if err != nil {
			return nil, err
		}
		for _, relation := range related {
			kind, group := "", ""
			switch relation.kind {
			case "notesSlide":
				kind, group = KindSpeakerNotes, "spTree"
			case "comments":
				kind, group = KindComment, "cm"
			default:
				continue
			}
			texts, err := f.texts(relation.target, group, "t", "text")
			if err != nil {
				return nil, err
			}
			for _, text := range texts {
				items = append(items, Item{Kind: kind, Page: page, Text: text})
			}
		}
	}
	return items, nil
}

func (f officeFile) sheetItems() ([]Item, error) {
	relationships, err := f.relationships("xl/workbook.xml")
	if err != nil {
		return nil, err
	}
	type sheet struct{ name, part string }
	var hidden []sheet
	if err := f.walk("xl/workbook.xml", func(token xml.Token, _ []string) {
		element, ok := token.(xml.StartElement)
		if !ok || element.Name.Local != "sheet" {
			return
		}
		if state, _ := attribute(element, "state"); state != "hidden" && state != "veryHidden" {
			return
		}
		name, _ := attribute(element, "name")
		for _, attr := range element.Attr {
			if attr.Name.Local == "id" && attr.Name.Space != "" {
				hidden = append(hidden, sheet{name: name, part: relationships[attr.Value].target})
			}
		}
	}); err != nil {
		return nil, err
	}

	var items []Item
	if len(hidden) > 0 {
		shared, err := f.sharedStrings()
		if err != nil {
			return nil, err
		}
		for _, sheet := range hidden {
			text, err := f.sheetText(sheet.part, shared)
			if err != nil {
				return nil, err
			}
			items = append(items, Item{Kind: KindHiddenSheet, Text: sheet.name + ": " + text})
		}
	}
	for _, name := range f.matching(`^xl/(comments\d*|comments/comment\d*|threadedComments/.*)\.xml$`) {
		group := "comment"
		if strings.Contains(name, "threadedComments") {
			group = "threadedComment"
		}
		texts, err := f.texts(name, group, "t", "text")
		if err != nil {
			return nil, err
		}
		for _, text := range texts {
			items = append(items, Item{Kind: KindComment, Text: text})
		}
	}
	return items, nil
}

// sharedStrings keeps empty entries because cells refer to strings by position.
func (f officeFile) sharedStrings() ([]string, error) {
	var (
		result  []string
		current strings.Builder
	)
	err := f.walk("xl/sharedStrings.xml", func(token xml.Token, stack []string) {
		if len(stack) == 0 {
			return
		}
		switch t := token.(type) {
		case xml.CharData:
			if stack[len(stack)-1] == "t" {
				current.Write(t)
			}
		case xml.EndElement:
			if t.Name.Local == "si" {
				result = append(result, current.String())
				current.Reset()
			}
		}
	})
	return result, err
}

// sheetText returns the start of a sheet's contents.
func (f officeFile) sheetText(part string, shared []string) (string, error) {
	var (
		text   strings.Builder
		isText bool
	)
	err := f.walk(part, func(token xml.Token, stack []string) {
		if len(stack) == 0 || text.Len() > 8*maxItemLength {
			return
		}
		switch t := token.(type) {
		case xml.StartElement:
			if t.Name.Local == "c" {
				kind, _ := attribute(t, "t")
				isText = kind == "s"
			}
		case xml.CharData:
			switch stack[len(stack)-1] {
			case "v":
				value := string(t)
				if index, err := strconv.Atoi(value); isText && err == nil && index >= 0 && index < len(shared) {
					value = shared[index]
				}
				text.WriteString(value + " ")
			case "t":
				text.WriteString(string(t) + " ")
			}
		}
	})
	return text.String(), err
}
