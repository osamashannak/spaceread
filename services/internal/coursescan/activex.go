package coursescan

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"path"
	"regexp"
	"strings"
	"unicode/utf16"
)

const activeXFolder = "/activex/"

// Quizzes copied from a web page into Word keep their answer buttons as ActiveX
// controls. These two only draw a button, so they are allowed.
var quizButtons = map[string]string{
	"{5512D116-5CC6-11CF-8D67-00AA00BDCE1D}": "checkbox",
	"{5512D118-5CC6-11CF-8D67-00AA00BDCE1D}": "radio",
}

// A stored button is its class ID followed by its HTML. Other attributes, such
// as scripts, don't match.
var quizButtonHTML = regexp.MustCompile(`^<INPUT TYPE="(checkbox|radio)"(?: CHECKED)?(?: NAME="[^"<>]*")?(?: VALUE="[^"<>]*")?>\x00?$`)

// onlyQuizButtons reports whether every ActiveX part of an Office file belongs
// to a plain quiz button. Anything unexpected counts as another control.
func onlyQuizButtons(archive *zip.Reader) bool {
	checked := map[string]bool{}
	for _, part := range archive.File {
		name := strings.ToLower(part.Name)
		if !strings.Contains(name, activeXFolder) || strings.HasSuffix(name, "/") {
			continue
		}
		contents, err := readPart(part)
		if err != nil || checked[name] {
			return false
		}
		checked[name] = true
		switch path.Ext(name) {
		case ".xml":
			if !isQuizButton(contents) {
				return false
			}
		case ".bin":
			if !isQuizButtonData(contents) {
				return false
			}
		case ".rels":
		default:
			return false
		}
	}

	// Controls stored under another name or in another folder weren't checked above.
	for _, part := range archive.File {
		name := strings.ToLower(part.Name)
		if name != "[content_types].xml" && !strings.HasSuffix(name, ".rels") {
			continue
		}
		contents, err := readPart(part)
		if err != nil {
			return false
		}
		if name == "[content_types].xml" {
			if !activeXTypesChecked(contents, checked) {
				return false
			}
		} else if !activeXLinksChecked(name, contents, checked) {
			return false
		}
	}
	return true
}

// isQuizButton checks the part that names a control's class. It must be a single
// element without settings of its own.
func isQuizButton(contents []byte) bool {
	elements, classes := 0, 0
	ok := forEachXMLElement(contents, func(element xml.StartElement) bool {
		elements++
		for _, attribute := range element.Attr {
			switch attribute.Name.Local {
			case "classid":
				classes++
				if quizButtons[strings.ToUpper(attribute.Value)] == "" {
					return false
				}
			case "persistence":
				if attribute.Value != "persistStream" {
					return false
				}
			case "id", "ax", "r":
			default:
				return false
			}
		}
		return element.Name.Local == "ocx"
	})
	return ok && elements == 1 && classes == 1
}

func isQuizButtonData(contents []byte) bool {
	const classIDSize = 16
	if len(contents) < classIDSize || len(contents)%2 != 0 || len(contents) > 4096 {
		return false
	}
	units := make([]uint16, 0, len(contents)/2)
	for i := classIDSize; i < len(contents); i += 2 {
		units = append(units, uint16(contents[i])|uint16(contents[i+1])<<8)
	}
	match := quizButtonHTML.FindStringSubmatch(string(utf16.Decode(units)))
	return match != nil && quizButtons[formatClassID(contents[:classIDSize])] == match[1]
}

func formatClassID(id []byte) string {
	const digits = "0123456789ABCDEF"
	var text strings.Builder
	text.WriteByte('{')
	// The first three groups are stored with their lowest byte first.
	for i, position := range []int{3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15} {
		if i == 4 || i == 6 || i == 8 || i == 10 {
			text.WriteByte('-')
		}
		text.WriteByte(digits[id[position]>>4])
		text.WriteByte(digits[id[position]&15])
	}
	text.WriteByte('}')
	return text.String()
}

// activeXTypesChecked makes sure every part declared as ActiveX was checked.
func activeXTypesChecked(contents []byte, checked map[string]bool) bool {
	return forEachXMLElement(contents, func(element xml.StartElement) bool {
		var part, extension string
		declared := false
		for _, attribute := range element.Attr {
			value := strings.ToLower(attribute.Value)
			switch attribute.Name.Local {
			case "PartName":
				part = strings.TrimPrefix(value, "/")
			case "Extension":
				extension = value
			}
			declared = declared || strings.Contains(value, "activex")
		}
		// Data files have no meaning without a control that links to them.
		return !declared || checked[part] || (element.Name.Local == "Default" && extension == "bin")
	})
}

// activeXLinksChecked makes sure every control a part links to was checked.
func activeXLinksChecked(name string, contents []byte, checked map[string]bool) bool {
	folder := path.Dir(path.Dir(name)) // word/_rels/document.xml.rels describes a part in word/
	return forEachXMLElement(contents, func(element xml.StartElement) bool {
		var kind, target, mode string
		for _, attribute := range element.Attr {
			switch attribute.Name.Local {
			case "Type":
				kind = strings.ToLower(path.Base(attribute.Value))
			case "Target":
				target = strings.ToLower(attribute.Value)
			case "TargetMode":
				mode = strings.ToLower(attribute.Value)
			}
		}
		if kind != "control" && !strings.HasPrefix(kind, "activex") {
			// Files next to the controls have no reason to link to anything else.
			return element.Name.Local != "Relationship" || !strings.Contains(name, activeXFolder)
		}
		if strings.HasPrefix(target, "/") {
			target = strings.TrimPrefix(path.Clean(target), "/")
		} else {
			target = path.Join(folder, target)
		}
		return mode != "external" && checked[target]
	})
}

// forEachXMLElement stops and returns false when visit does, or when the XML
// can't be read or has a document type.
func forEachXMLElement(contents []byte, visit func(xml.StartElement) bool) bool {
	decoder := xml.NewDecoder(bytes.NewReader(contents))
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			return true
		}
		if err != nil {
			return false
		}
		switch token := token.(type) {
		case xml.Directive:
			return false
		case xml.StartElement:
			if !visit(token) {
				return false
			}
		}
	}
}
