package coursescan

import (
	"archive/zip"
	"bytes"
	"compress/zlib"
	"fmt"
	"strings"
	"testing"
)

func pdf(body string) []byte {
	return []byte("%PDF-1.7\n" + body + "\n%%EOF")
}

func objectStream(t *testing.T, dictionary, contents string) string {
	t.Helper()
	var compressed bytes.Buffer
	writer := zlib.NewWriter(&compressed)
	if _, err := writer.Write([]byte(contents)); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	return fmt.Sprintf("5 0 obj\n<< %s /Length %d >>\nstream\r\n%s\nendstream\nendobj", dictionary, compressed.Len(), compressed.String())
}

func office(t *testing.T, extra map[string]string) []byte {
	t.Helper()
	parts := map[string]string{
		"[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
		"_rels/.rels":         `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
		"word/document.xml":   `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`,
	}
	for name, contents := range extra {
		parts[name] = contents
	}
	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	for name, contents := range parts {
		part, err := writer.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write([]byte(contents)); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	return archive.Bytes()
}

func relationship(kind, mode string) string {
	return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/` + kind + `" Target="https://example.com/x" TargetMode="` + mode + `"/></Relationships>`
}

func TestInspect(t *testing.T) {
	tests := []struct {
		name     string
		file     string
		contents []byte
		want     string // comma-separated finding codes
	}{
		{"plain pdf", "a.pdf", pdf("1 0 obj << /Type /Catalog /OpenAction [3 0 R /Fit] >> endobj"), ""},
		{"pdf bookmarks", "a.pdf", pdf("1 0 obj << /Type /Outlines /First 2 0 R >> endobj\n2 0 obj << /Length 3 >>\nstream\nabc\nendstream endobj"), ""},
		{"pdf clean object stream", "a.pdf", pdf(objectStream(t, "/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode", "1 0 << /Type /Page >>")), ""},
		{"pdf javascript", "a.pdf", pdf("1 0 obj << /S /JavaScript /JS (x) >> endobj"), "pdf_javascript"},
		{"pdf escaped javascript", "a.pdf", pdf("1 0 obj << /S /J#61vaScr#69pt /JS (x) >> endobj"), "pdf_javascript"},
		{"pdf compressed javascript", "a.pdf", pdf(objectStream(t, "/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode", "1 0 << /S /JavaScript >>")), "pdf_javascript"},
		{"pdf escaped object stream", "a.pdf", pdf(objectStream(t, "/Type /Obj#53tm /N 1 /First 4 /Filter /Fl", "1 0 << /S /Launch >>")), "pdf_launch"},
		{"pdf untyped object stream", "a.pdf", pdf(objectStream(t, "/N 1 /First 4 /Filter /FlateDecode", "1 0 << /S /Launch >>")), "pdf_launch"},
		{"pdf unsupported filter", "a.pdf", pdf("5 0 obj << /Type /ObjStm /Filter [/ASCIIHexDecode /FlateDecode] >>\nstream\n00\nendstream endobj"), "pdf_unreadable"},
		{"pdf corrupt object stream", "a.pdf", pdf("5 0 obj << /Type /ObjStm /Filter /FlateDecode >>\nstream\nnot zlib\nendstream endobj"), "pdf_unreadable"},
		{"pdf attachment", "a.pdf", pdf("1 0 obj << /Type /EmbeddedFile >> endobj"), "pdf_embedded_file"},
		{"pdf encrypted", "a.pdf", pdf("trailer << /Encrypt 9 0 R >>"), "encrypted"},
		{"renamed program", "a.pdf", []byte("MZ\x90\x00 program"), "invalid_file"},
		{"old disallowed type", "a.zip", []byte("PK\x03\x04"), "invalid_file"},

		{"plain docx", "a.docx", office(t, nil), ""},
		{"docx hyperlink", "a.docx", office(t, map[string]string{"word/_rels/document.xml.rels": relationship("hyperlink", "External")}), ""},
		{"docx remote template", "a.docx", office(t, map[string]string{"word/_rels/settings.xml.rels": relationship("attachedTemplate", "External")}), "external_content"},
		{"docx macros", "a.docx", office(t, map[string]string{"word/vbaProject.bin": "x"}), "macros"},
		{"docx activex", "a.docx", office(t, map[string]string{"word/activeX/activeX1.xml": "x"}), "active_content"},
		{"docx embedded program", "a.docx", office(t, map[string]string{"word/embeddings/setup.exe": "MZ"}), "embedded_file"},
		{"docx bad ole object", "a.docx", office(t, map[string]string{"word/embeddings/oleObject1.bin": "x"}), "embedded_file"},
		{"docx nested clean", "a.docx", office(t, map[string]string{"word/embeddings/b.docx": string(office(t, nil))}), ""},
		{"docx nested macros", "a.docx", office(t, map[string]string{"word/embeddings/b.docx": string(office(t, map[string]string{"word/vbaProject.bin": "x"}))}), "macros"},
		{"docx broken relationships", "a.docx", office(t, map[string]string{"word/_rels/document.xml.rels": "<broken"}), "office_unreadable"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var codes []string
			for _, finding := range inspect(test.file, test.contents) {
				codes = append(codes, finding.Code)
			}
			if got := strings.Join(codes, ","); got != test.want {
				t.Fatalf("findings = %q, want %q", got, test.want)
			}
		})
	}
}
