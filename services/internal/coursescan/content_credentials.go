package coursescan

import (
	"bytes"
	"encoding/binary"
	"path"
	"regexp"
	"strings"
)

const maxContentCredentialsBytes = 64 << 20

// Every C2PA record starts with this description, after two box headers.
var contentCredentialsLabel = []byte("jumdc2pa\x00\x11\x00\x10\x80\x00\x00\xaa\x00\x38\x9b\x71\x03c2pa\x00")

// onlyContentCredentials reports whether every file attached to a PDF is a
// Content Credentials (C2PA) record. AI tools and Adobe apps add this signed note
// about how a file was made. A name proves nothing, so the contents are checked.
//
// described is how many /EF entries the PDF has. If some weren't understood,
// another file could be attached.
func onlyContentCredentials(contents []byte, attachments []pdfAttachment, described int) bool {
	if len(attachments) == 0 || len(attachments) != described {
		return false
	}
	checked := map[string]bool{}
	marked := 0
	for _, attachment := range attachments {
		if extension := strings.ToLower(path.Ext(attachment.name)); extension != "" && extension != ".c2pa" {
			return false
		}
		if attachment.object == "" || attachment.mixed {
			return false
		}
		if checked[attachment.object] {
			continue
		}
		checked[attachment.object] = true
		dictionary, body, ok := onlyPDFStream(contents, attachment.object)
		if !ok || !isContentCredentials(dictionary, body) {
			return false
		}
		marked += countPDFName(dictionary, "EmbeddedFile")
	}
	// A file that is marked as attached but not described could be anything.
	return marked == countPDFName(contents, "EmbeddedFile")
}

// onlyPDFStream returns the dictionary of a stream object and everything after
// it. It fails if the PDF defines the object twice, because readers may then use
// the other one.
func onlyPDFStream(contents []byte, object string) (dictionary, body []byte, ok bool) {
	number, generation, _ := strings.Cut(object, " ")
	const space = `[\x00\t\n\f\r ]+`
	definition, err := regexp.Compile(`(?:^|[^0-9])0*` + regexp.QuoteMeta(number) + space + `0*` + regexp.QuoteMeta(generation) + space + `obj`)
	if err != nil {
		return nil, nil, false
	}
	found := definition.FindAllIndex(contents, 2)
	if len(found) != 1 {
		return nil, nil, false
	}
	rest := contents[found[0][1]:]
	stream := bytes.Index(rest[:min(maxPDFDictionarySize, len(rest))], []byte("stream"))
	if stream < 0 || bytes.Contains(rest[:stream], []byte("endobj")) {
		return nil, nil, false
	}
	body = rest[stream+len("stream"):]
	body = bytes.TrimPrefix(body, []byte("\r"))
	return rest[:stream], bytes.TrimPrefix(body, []byte("\n")), true
}

// isContentCredentials checks that a stream holds one C2PA record and nothing
// else.
func isContentCredentials(dictionary, body []byte) bool {
	compressed, supported := describePDFStream(dictionary)
	if !supported {
		return false
	}
	if compressed {
		inflated, _, err := inflate(body, maxContentCredentialsBytes)
		return err == nil && contentCredentialsSize(inflated) == len(inflated)
	}
	size := contentCredentialsSize(body)
	return size > 0 && bytes.HasPrefix(bytes.TrimLeft(body[size:], "\r\n"), []byte("endstream"))
}

// contentCredentialsSize returns the size of the C2PA record that data starts
// with, or 0.
func contentCredentialsSize(data []byte) int {
	const headers = 12 // size and type of the record, then the size of its description
	if len(data) < headers+len(contentCredentialsLabel) || string(data[4:8]) != "jumb" ||
		!bytes.HasPrefix(data[headers:], contentCredentialsLabel) {
		return 0
	}
	size := int64(binary.BigEndian.Uint32(data))
	if size < int64(headers+len(contentCredentialsLabel)) || size > int64(len(data)) {
		return 0
	}
	return int(size)
}

func countPDFName(data []byte, wanted string) int {
	count := 0
	forEachPDFName(data, func(name string, _ int) {
		if name == wanted {
			count++
		}
	})
	return count
}
