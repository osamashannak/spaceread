package coursescan

import (
	"bytes"
	"fmt"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

const (
	maxPDFAttachments      = 100
	maxPDFAttachmentChecks = 1000
	maxPDFNesting          = 64
	maxListedAttachments   = 3
	maxAttachmentName      = 80
)

// pdfAttachment is what a PDF says about a file attached to it. None of it is
// proof of what the file really contains.
type pdfAttachment struct {
	name   string
	object string // number and generation of the object that holds the file
	mixed  bool   // whether it also points to another object
}

// rawPDFAttachments finds attachments described outside object streams. Those
// objects sit between pictures and fonts, so each one is read on its own.
//
// stored has the offsets just after each /EF that is inside compressed data. The
// object around it is not a description, so only the entry itself is read.
func rawPDFAttachments(contents []byte, stored map[int]bool) []pdfAttachment {
	var attachments []pdfAttachment
	checked := map[int]bool{}
	checks := 0
	forEachPDFName(contents, func(name string, end int) {
		if name != "EF" || checks >= maxPDFAttachmentChecks {
			return
		}
		checks++
		if stored[end] {
			attachments = append(attachments, readStoredPDFAttachment(contents[end:min(end+maxPDFDictionarySize, len(contents))])...)
			return
		}
		start := max(end-maxPDFDictionarySize, 0)
		object := bytes.LastIndex(contents[start:end], []byte("obj"))
		if object < 0 {
			return
		}
		start += object + len("obj")
		if !checked[start] {
			checked[start] = true
			attachments = append(attachments, readPDFAttachments(contents[start:min(end+maxPDFDictionarySize, len(contents))])...)
		}
	})
	return attachments
}

// readStoredPDFAttachment reads the value of one /EF entry, which data starts
// with. The name is left out because the decompressed copy has it. These entries
// can't just be skipped: a PDF could point a reader at the compressed data itself.
func readStoredPDFAttachment(data []byte) []pdfAttachment {
	value, _, closed := bytes.Cut(data, []byte(">>"))
	if !closed || bytes.Count(value, []byte("<")) != len("<<") {
		return nil // Anything but a plain list of files counts as not understood.
	}
	return readPDFAttachments([]byte("<< /EF" + string(value) + ">> >>"))
}

// readPDFAttachments reads objects and returns the dictionaries that have an
// /EF entry, which is what makes a file description an attachment.
func readPDFAttachments(data []byte) []pdfAttachment {
	type level struct {
		array       bool
		key         string
		hasValue    bool
		words       []string // numbers after the key, for references like "12 0 R"
		plain       string   // from /F
		unicode     string   // from /UF, which readers prefer
		object      string
		mixed       bool
		hasAttached bool
	}
	var (
		attachments []pdfAttachment
		levels      []level
	)
	value := func(text string, isText bool) {
		if len(levels) == 0 {
			return
		}
		top := &levels[len(levels)-1]
		if top.array || top.key == "" {
			return
		}
		top.hasValue = true
		switch {
		case top.key == "EF":
			top.hasAttached = true
		case isText && top.key == "F":
			top.plain = text
		case isText && top.key == "UF":
			top.unicode = text
		case !isText && (top.key == "F" || top.key == "UF"):
			if top.words = append(top.words, text); len(top.words) == 3 && text == "R" {
				object := top.words[0] + " " + top.words[1]
				top.mixed = top.mixed || (top.object != "" && top.object != object)
				top.object = object
			}
		}
	}

	for i := 0; i < len(data) && len(attachments) < maxPDFAttachments; {
		switch c := data[i]; {
		case c == '%':
			for i < len(data) && data[i] != '\n' && data[i] != '\r' {
				i++
			}
		case c == '(':
			var text []byte
			text, i = readPDFString(data, i)
			value(decodePDFText(text), true)
		case c == '<' && i+1 < len(data) && data[i+1] == '<', c == '[':
			value("", false)
			if len(levels) >= maxPDFNesting {
				return attachments
			}
			levels = append(levels, level{array: c == '['})
			i++
			if c == '<' {
				i++
			}
		case c == '<':
			end := bytes.IndexByte(data[i:], '>')
			if end < 0 {
				return attachments
			}
			value(decodePDFText(readPDFHexString(data[i+1:i+end])), true)
			i += end + 1
		case c == '>' && i+1 < len(data) && data[i+1] == '>', c == ']':
			i++
			if c == '>' {
				i++
			}
			if len(levels) == 0 {
				continue
			}
			closed := levels[len(levels)-1]
			levels = levels[:len(levels)-1]
			if len(levels) > 0 && levels[len(levels)-1].key == "EF" {
				parent := &levels[len(levels)-1]
				parent.mixed = parent.mixed || closed.mixed || (parent.object != "" && parent.object != closed.object)
				parent.object = closed.object
			}
			if closed.hasAttached {
				name := closed.unicode
				if name == "" {
					name = closed.plain
				}
				attachments = append(attachments, pdfAttachment{name: name, object: closed.object, mixed: closed.mixed})
			}
		case c == '/':
			name, length := "", 0
			forFirstPDFName(data[i:], func(found string, end int) { name, length = found, end })
			i += max(length, 1)
			if len(levels) == 0 {
				continue
			}
			top := &levels[len(levels)-1]
			if top.array {
				continue
			}
			if top.key != "" && !top.hasValue {
				value(name, false)
				continue
			}
			top.key, top.hasValue, top.words = name, false, nil
			if len(levels) > 1 && levels[len(levels)-2].key == "EF" && name != "F" && name != "UF" {
				top.mixed = true // Older PDFs can list a file for each system.
			}
		case isPDFDelimiter(c):
			i++
		default:
			start := i
			for i < len(data) && !isPDFDelimiter(data[i]) {
				i++
			}
			word := string(data[start:min(i, start+maxPDFNameLength)])
			if word == "endobj" || word == "stream" {
				return attachments
			}
			value(word, false)
		}
	}
	return attachments
}

func forFirstPDFName(data []byte, visit func(name string, end int)) {
	end := 1
	for end < len(data) && !isPDFDelimiter(data[end]) {
		end++
	}
	forEachPDFName(data[:end], visit)
}

// readPDFString reads the string that starts at data[start] and returns the
// offset just after it.
func readPDFString(data []byte, start int) ([]byte, int) {
	var text []byte
	depth := 0
	for i := start; i < len(data); i++ {
		c := data[i]
		switch c {
		case '(':
			if depth++; depth == 1 {
				continue
			}
		case ')':
			if depth--; depth == 0 {
				return text, i + 1
			}
		case '\\':
			if i++; i >= len(data) {
				return text, i
			}
			c = data[i]
			if at := strings.IndexByte("nrtbf", c); at >= 0 {
				c = "\n\r\t\b\f"[at]
			} else if c == '\r' || c == '\n' {
				if c == '\r' && i+1 < len(data) && data[i+1] == '\n' {
					i++
				}
				continue // The string goes on in the next line.
			} else if c >= '0' && c <= '7' {
				code := 0
				digits := 0
				for ; digits < 3 && i < len(data) && data[i] >= '0' && data[i] <= '7'; digits++ {
					code = code*8 + int(data[i]-'0')
					i++
				}
				i--
				c = byte(code)
			}
		}
		text = append(text, c)
	}
	return text, len(data)
}

func readPDFHexString(data []byte) []byte {
	var text []byte
	half, high := false, byte(0)
	for _, c := range data {
		digit, ok := unhex(c)
		if !ok {
			continue
		}
		if half {
			text = append(text, high<<4|digit)
		}
		half, high = !half, digit
	}
	if half {
		text = append(text, high<<4)
	}
	return text
}

func decodePDFText(text []byte) string {
	if bytes.HasPrefix(text, []byte{0xFE, 0xFF}) {
		units := make([]uint16, 0, len(text)/2)
		for i := 2; i+1 < len(text); i += 2 {
			units = append(units, uint16(text[i])<<8|uint16(text[i+1]))
		}
		return string(utf16.Decode(units))
	}
	text = bytes.TrimPrefix(text, []byte{0xEF, 0xBB, 0xBF})
	if utf8.Valid(text) {
		return string(text)
	}
	runes := make([]rune, len(text))
	for i, c := range text {
		runes[i] = rune(c)
	}
	return string(runes)
}

// pdfAttachmentType returns the type the PDF gives for an attached file.
func pdfAttachmentType(contents []byte, object string) string {
	if object == "" {
		return ""
	}
	marker := []byte(object + " obj")
	for end := len(contents); ; {
		start := bytes.LastIndex(contents[:end], marker)
		if start < 0 {
			return ""
		}
		if start > 0 && contents[start-1] >= '0' && contents[start-1] <= '9' {
			end = start // "2 0 obj" also matches the end of "12 0 obj".
			continue
		}
		dictionary := contents[start+len(marker) : min(start+len(marker)+maxPDFDictionarySize, len(contents))]
		if stream := bytes.Index(dictionary, []byte("stream")); stream >= 0 {
			dictionary = dictionary[:stream]
		}
		kind, next := "", false
		forEachPDFName(dictionary, func(name string, _ int) {
			if next && kind == "" {
				kind = name
			}
			next = name == "Subtype"
		})
		return kind
	}
}

// describePDFAttachments names the attached files, so a reviewer can judge them.
func describePDFAttachments(contents []byte, attachments []pdfAttachment) string {
	var listed []string
	seen := map[pdfAttachment]bool{}
	total := 0
	for _, attachment := range attachments {
		if attachment.name == "" || seen[attachment] {
			continue
		}
		seen[attachment] = true
		if total++; total > maxListedAttachments {
			continue
		}
		description := quoteShort(attachment.name)
		if kind := pdfAttachmentType(contents, attachment.object); kind != "" {
			description += " (" + strings.Trim(quoteShort(kind), `"`) + ")"
		}
		listed = append(listed, description)
	}
	switch {
	case total == 0:
		return "PDF may contain an attached file, but its name couldn't be read"
	case total == 1:
		return "PDF contains an attached file: " + listed[0]
	case total > maxListedAttachments:
		return fmt.Sprintf("PDF contains %d attached files: %s and %d more", total, strings.Join(listed, ", "), total-maxListedAttachments)
	}
	return fmt.Sprintf("PDF contains %d attached files: %s", total, strings.Join(listed, ", "))
}

// quoteShort also escapes characters that can't be seen or that reverse the
// text after them, which can make a program look like a document.
func quoteShort(text string) string {
	runes := []rune(text)
	if len(runes) > maxAttachmentName {
		// The end has the file extension.
		half := maxAttachmentName / 2
		text = string(runes[:half]) + "…" + string(runes[len(runes)-half:])
	}
	return strconv.Quote(text)
}
