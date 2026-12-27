package coursescan

import (
	"archive/zip"
	"bytes"
	"compress/zlib"
	"encoding/xml"
	"fmt"
	"io"
	"path"
	"path/filepath"
	"strings"

	"github.com/osamashannak/uaeu-space/services/internal/course"
)

const (
	maxInflatedPDFBytes  = 512 << 20
	maxOfficePartBytes   = 128 << 20
	maxOfficeNesting     = 3
	maxPDFDictionarySize = 64 << 10
	maxPDFNameLength     = 128
	maxPDFObjectStreams  = 100_000
)

type findings struct {
	items []Finding
	seen  map[string]bool
}

func (f *findings) add(code, message string) {
	if f.seen == nil {
		f.seen = map[string]bool{}
	}
	if key := code + "\x00" + message; !f.seen[key] {
		f.seen[key] = true
		f.items = append(f.items, Finding{Code: code, Message: message, Severity: SeveritySuspicious})
	}
}

// inspect looks for active or hidden content that a virus scanner may allow.
// Anything it can't read is reported rather than assumed to be safe.
func inspect(fileName string, contents []byte) []Finding {
	var found findings
	if err := course.ValidateStoredMaterial(fileName, contents); err != nil {
		found.add("invalid_file", capitalize(err.Error()))
		return found.items
	}
	switch strings.ToLower(filepath.Ext(fileName)) {
	case ".pdf":
		inspectPDF(contents, &found)
	case ".docx", ".pptx", ".xlsx":
		inspectOffice(contents, 1, &found)
	}
	return found.items
}

// These names are matched anywhere in the file, so even unusual layouts can't
// hide them. The names are long enough not to appear in binary data by chance.
var blockedPDFNames = map[string]Finding{
	"JavaScript": {Code: "pdf_javascript", Message: "PDF contains JavaScript"},
	"Launch":     {Code: "pdf_launch", Message: "PDF can launch another program or file"},
	"RichMedia":  {Code: "pdf_rich_media", Message: "PDF contains embedded rich media"},
	"XFA":        {Code: "pdf_xfa", Message: "PDF contains a dynamic XFA form"},
}

func inspectPDF(contents []byte, found *findings) {
	encrypted, attached := false, false
	var attachments []pdfAttachment
	described := 0
	stored := map[int]bool{}
	defer func() {
		if !encrypted {
			attachments = append(rawPDFAttachments(contents, stored), attachments...)
		}
		// The marker for attached files is optional, their description isn't.
		if (attached || len(attachments) > 0) && !onlyContentCredentials(contents, attachments, described) {
			found.add("pdf_embedded_file", describePDFAttachments(contents, attachments))
		}
	}()
	var candidates []pdfStreamCandidate
	forEachPDFName(contents, func(name string, end int) {
		if blocked, ok := blockedPDFNames[name]; ok {
			found.add(blocked.Code, blocked.Message)
		}
		switch name {
		case "Encrypt":
			encrypted = true
		case "EmbeddedFile", "EmbeddedFiles":
			attached = true
		case "EF":
			described++
		case "ObjStm", "First":
			if len(candidates) <= maxPDFObjectStreams {
				candidates = append(candidates, pdfStreamCandidate{end: end, typed: name == "ObjStm"})
			}
		}
	})
	if encrypted {
		found.add("encrypted", "PDF is encrypted, so its contents can't be fully checked")
		return
	}

	unreadable := func() {
		found.add("pdf_unreadable", "Part of the PDF could not be read, so it can't be fully checked")
	}
	if len(candidates) > maxPDFObjectStreams {
		unreadable()
		return
	}

	// Objects can also be stored inside compressed object streams.
	remaining := int64(maxInflatedPDFBytes)
	inspected := map[int]bool{}
	for _, candidate := range candidates {
		window := contents[candidate.end:min(candidate.end+maxPDFDictionarySize, len(contents))]
		length := indexPDFStream(window)
		// /First also appears in bookmarks, which are not streams.
		if !candidate.typed && (length < 0 || bytes.Contains(window[:length], []byte("endobj"))) {
			continue
		}
		if length < 0 {
			unreadable()
			return
		}
		keyword := candidate.end + length
		if inspected[keyword] {
			continue
		}
		inspected[keyword] = true

		dictionaryStart := max(candidate.end-maxPDFDictionarySize, 0)
		if object := bytes.LastIndex(contents[dictionaryStart:candidate.end], []byte("obj")); object >= 0 {
			dictionaryStart += object
		}
		compressed, supported := describePDFStream(contents[dictionaryStart:keyword])
		if !supported {
			unreadable()
			return
		}
		if !compressed {
			continue // The search of the raw file already covered it.
		}

		body := bytes.TrimLeft(contents[keyword+len("stream"):], " \r\n")
		inflated, used, err := inflate(body, remaining)
		if err != nil {
			unreadable()
			return
		}
		remaining -= int64(len(inflated))
		before := described
		forEachPDFName(inflated, func(name string, _ int) {
			if blocked, ok := blockedPDFNames[name]; ok {
				found.add(blocked.Code, blocked.Message)
			}
			attached = attached || name == "EmbeddedFile" || name == "EmbeddedFiles"
			if name == "EF" {
				described++
			}
		})
		if described > before && len(attachments) < maxPDFAttachments {
			attachments = append(attachments, readPDFAttachments(inflated)...)
		}

		// Compressed data can keep text as it is, usually when it's short. The
		// search of the raw file then counted the same descriptions already.
		bodyStart := len(contents) - len(body)
		forEachPDFName(body[:used], func(name string, end int) {
			if name == "EF" {
				stored[bodyStart+end] = true
			}
		})
	}
}

type pdfStreamCandidate struct {
	end   int  // offset just after the name that marked it
	typed bool // declared as /ObjStm
}

// indexPDFStream finds the keyword that starts a stream. An "endstream" means
// that data is inside another stream, which kept its text as it is.
func indexPDFStream(data []byte) int {
	offset := 0
	for {
		at := bytes.Index(data[offset:], []byte("stream"))
		if at < 0 {
			return -1
		}
		if at += offset; !bytes.HasSuffix(data[:at], []byte("end")) {
			return at
		}
		offset = at + len("stream")
	}
}

func describePDFStream(dictionary []byte) (compressed, supported bool) {
	supported = true
	forEachPDFName(dictionary, func(name string, _ int) {
		switch name {
		case "FlateDecode", "Fl":
			if compressed {
				supported = false
			}
			compressed = true
		case "ASCIIHexDecode", "AHx", "ASCII85Decode", "A85", "LZWDecode", "LZW",
			"RunLengthDecode", "RL", "Crypt", "Predictor":
			supported = false
		}
	})
	return compressed, supported
}

// inflate also returns how many bytes of data were compressed. The rest comes
// after the stream.
func inflate(data []byte, limit int64) (inflated []byte, used int, err error) {
	source := bytes.NewReader(data)
	reader, err := zlib.NewReader(source)
	if err != nil {
		return nil, 0, err
	}
	defer reader.Close()
	inflated, err = io.ReadAll(io.LimitReader(reader, limit+1))
	if err != nil {
		return nil, 0, err
	}
	if int64(len(inflated)) > limit {
		return nil, 0, fmt.Errorf("expanded size limit exceeded")
	}
	return inflated, len(data) - source.Len(), nil
}

// forEachPDFName visits every /Name with the offset just after it. It decodes
// #xx escapes, which are a common way to hide a name.
func forEachPDFName(data []byte, visit func(name string, end int)) {
	offset := 0
	name := make([]byte, 0, maxPDFNameLength)
	for {
		slash := bytes.IndexByte(data, '/')
		if slash < 0 {
			return
		}
		data = data[slash+1:]
		offset += slash + 1
		name = name[:0]
		i := 0
		for i < len(data) && len(name) < maxPDFNameLength && !isPDFDelimiter(data[i]) {
			if data[i] == '#' && i+2 < len(data) {
				high, okHigh := unhex(data[i+1])
				low, okLow := unhex(data[i+2])
				if okHigh && okLow {
					name = append(name, high<<4|low)
					i += 3
					continue
				}
			}
			name = append(name, data[i])
			i++
		}
		data = data[i:]
		offset += i
		visit(string(name), offset)
	}
}

func isPDFDelimiter(b byte) bool {
	return bytes.IndexByte([]byte("\x00\t\n\f\r ()<>[]{}/%"), b) >= 0
}

func unhex(b byte) (byte, bool) {
	switch {
	case b >= '0' && b <= '9':
		return b - '0', true
	case b >= 'a' && b <= 'f':
		return b - 'a' + 10, true
	case b >= 'A' && b <= 'F':
		return b - 'A' + 10, true
	}
	return 0, false
}

// Relationship types that load or run content from outside the document.
// External hyperlinks and linked pictures are ordinary in course notes.
var blockedExternalRelationships = map[string]string{
	"attachedtemplate": "Office file loads a template from outside the document",
	"oleobject":        "Office file links to an outside object",
	"frame":            "Office file loads an outside frame",
	"subdocument":      "Office file loads an outside document",
	"externallinkpath": "Spreadsheet links to another workbook",
	"afchunk":          "Office file loads outside content",
}

// inspectOffice expects a package that already passed the upload format checks,
// which bound its entry count and expanded size.
func inspectOffice(contents []byte, depth int, found *findings) {
	unreadable := func() {
		found.add("office_unreadable", "Part of the Office file could not be read, so it can't be fully checked")
	}
	if depth > maxOfficeNesting {
		unreadable()
		return
	}
	archive, err := zip.NewReader(bytes.NewReader(contents), int64(len(contents)))
	if err != nil {
		unreadable()
		return
	}
	activeX := false
	defer func() {
		if activeX && !onlyQuizButtons(archive) {
			found.add("active_content", "Office file contains ActiveX controls")
		}
	}()
	for _, part := range archive.File {
		name := strings.ToLower(part.Name)
		if strings.HasSuffix(name, "/") {
			continue
		}
		base := path.Base(name)
		switch {
		case strings.HasPrefix(base, "vbaproject") || base == "vbadata.xml":
			found.add("macros", "Office file contains macros")
		case strings.Contains(name, activeXFolder):
			activeX = true
		case name == "[content_types].xml":
			types, err := readPart(part)
			if err != nil {
				unreadable()
				continue
			}
			lower := bytes.ToLower(types)
			if bytes.Contains(lower, []byte("vbaproject")) || bytes.Contains(lower, []byte("macroenabled")) {
				found.add("macros", "Office file contains macros")
			}
			activeX = activeX || bytes.Contains(lower, []byte("activex"))
		case strings.HasSuffix(name, ".rels"):
			if err := inspectRelationships(part, found); err != nil {
				unreadable()
			}
		case strings.Contains(name, "/embeddings/"):
			inspectEmbedding(part, depth, found, unreadable)
		}
	}
}

func inspectRelationships(part *zip.File, found *findings) error {
	contents, err := readPart(part)
	if err != nil {
		return err
	}
	var relationships struct {
		Items []struct {
			Type       string `xml:"Type,attr"`
			TargetMode string `xml:"TargetMode,attr"`
		} `xml:"Relationship"`
	}
	if err := xml.Unmarshal(contents, &relationships); err != nil {
		return err
	}
	for _, relationship := range relationships.Items {
		if !strings.EqualFold(relationship.TargetMode, "External") {
			continue
		}
		if message, blocked := blockedExternalRelationships[strings.ToLower(path.Base(relationship.Type))]; blocked {
			found.add("external_content", message)
		}
	}
	return nil
}

// Charts embed .xlsx data and equations embed OLE objects, so those are opened
// and checked. Any other embedded file is reported.
func inspectEmbedding(part *zip.File, depth int, found *findings, unreadable func()) {
	contents, err := readPart(part)
	if err != nil {
		unreadable()
		return
	}
	extension := strings.ToLower(path.Ext(part.Name))
	switch extension {
	case ".docx", ".pptx", ".xlsx":
		if err := course.ValidateStoredMaterial("embedded"+extension, contents); err != nil {
			found.add("embedded_file", "Office file contains an invalid embedded document")
			return
		}
		inspectOffice(contents, depth+1, found)
	case ".bin", ".doc", ".ppt", ".xls":
		if err := course.CheckCompoundFile(contents); err != nil {
			found.add("embedded_file", "Office file contains an "+err.Error())
		}
	default:
		found.add("embedded_file", fmt.Sprintf("Office file contains an embedded %q file", extension))
	}
}

func readPart(part *zip.File) ([]byte, error) {
	reader, err := part.Open()
	if err != nil {
		return nil, err
	}
	defer reader.Close()
	contents, err := io.ReadAll(io.LimitReader(reader, maxOfficePartBytes+1))
	if err != nil {
		return nil, err
	}
	if len(contents) > maxOfficePartBytes {
		return nil, fmt.Errorf("part is too large")
	}
	return contents, nil
}

func capitalize(text string) string {
	if text == "" {
		return text
	}
	return strings.ToUpper(text[:1]) + text[1:]
}
