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
	return objectStreamAt(t, zlib.DefaultCompression, dictionary, contents)
}

// storedObjectStream keeps the text as it is inside the compressed data. Which
// contents that happens to at other levels depends on the Go version.
func storedObjectStream(t *testing.T, dictionary, contents string) string {
	t.Helper()
	stream := objectStreamAt(t, zlib.NoCompression, dictionary, contents)
	if !strings.Contains(stream, contents) {
		t.Fatal("the contents were compressed")
	}
	return stream
}

func objectStreamAt(t *testing.T, level int, dictionary, contents string) string {
	t.Helper()
	var compressed bytes.Buffer
	writer, err := zlib.NewWriterLevel(&compressed, level)
	if err != nil {
		t.Fatal(err)
	}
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

const (
	radioClass = "5512D118-5CC6-11CF-8D67-00AA00BDCE1D"
	quizTypes  = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="bin" ContentType="application/vnd.ms-office.activeX"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/activeX/activeX1.xml" ContentType="application/vnd.ms-office.activeX+xml"/><Override PartName="/word/activeX/activeX2.xml" ContentType="application/vnd.ms-office.activeX+xml"/></Types>`
)

func control(class string) string {
	return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>` + "\r\n" + `<ax:ocx ax:classid="{` + class + `}" ax:persistence="persistStream" r:id="rId1" xmlns:ax="http://schemas.microsoft.com/office/2006/activeX" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>`
}

func buttonData(class byte, html string) string {
	data := []byte{class, 0xd1, 0x12, 0x55, 0xc6, 0x5c, 0xcf, 0x11, 0x8d, 0x67, 0x00, 0xaa, 0x00, 0xbd, 0xce, 0x1d}
	for _, c := range []byte(html) {
		data = append(data, c, 0)
	}
	return string(data)
}

func activeXLink(kind, target string) string {
	return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2006/relationships/` + kind + `" Target="` + target + `"/></Relationships>`
}

// quiz is a document with two answer buttons, as Word stores them after they
// are copied from a web page.
func quiz(changes map[string]string) map[string]string {
	parts := map[string]string{
		"[Content_Types].xml":                  quizTypes,
		"word/_rels/document.xml.rels":         activeXLink("control", "activeX/activeX1.xml"),
		"word/activeX/activeX1.xml":            control(radioClass),
		"word/activeX/activeX1.bin":            buttonData(0x18, `<INPUT TYPE="radio" CHECKED NAME="mc-ans-_1_1" VALUE="1">`),
		"word/activeX/_rels/activeX1.xml.rels": activeXLink("activeXControlBinary", "activeX1.bin"),
		"word/activeX/activeX2.xml":            control("5512D116-5CC6-11CF-8D67-00AA00BDCE1D"),
		"word/activeX/activeX2.bin":            buttonData(0x16, `<INPUT TYPE="checkbox" NAME="ma-ans-_2_1" VALUE="2">`),
		"word/activeX/_rels/activeX2.xml.rels": activeXLink("activeXControlBinary", "activeX2.bin"),
	}
	for name, contents := range changes {
		parts[name] = contents
	}
	return parts
}

func TestAttachedFileNames(t *testing.T) {
	file := "8 0 obj << /Type /EmbeddedFile /Subtype /application#2Fpdf /Length 1 >>\nstream\nx\nendstream endobj\n12 0 obj << /Type /EmbeddedFile /Subtype /text#2Fplain /Length 1 >>\nstream\nx\nendstream endobj\n"
	tests := []struct{ name, body, want string }{
		{"name and type", file + "3 0 obj << /Type /Filespec /F (old.pdf) /UF (notes \\(1\\).pdf) /EF << /F 8 0 R /UF 8 0 R >> >> endobj",
			`PDF contains an attached file: "notes (1).pdf" (application/pdf)`},
		{"object numbers are not mixed up", file + "3 0 obj << /EF << /F 2 0 R >> /F (a.txt) >> endobj",
			`PDF contains an attached file: "a.txt"`},
		{"compressed description", file + objectStream(t, "/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode", "3 0 << /F <612E747874> /EF << /F 12 0 R >> >>"),
			`PDF contains an attached file: "a.txt" (text/plain)`},
		{"arabic name", file + "3 0 obj << /UF <FEFF06450644062E0635002E007000640066> /EF << /F 8 0 R >> >> endobj",
			`PDF contains an attached file: "ملخص.pdf" (application/pdf)`},
		{"reversed name is shown as it is", file + "3 0 obj << /UF <FEFF0061202E006600640070002E006500780065> /EF << /F 8 0 R >> >> endobj",
			`PDF contains an attached file: "a\u202efdp.exe" (application/pdf)`},
		{"several", file + "3 0 obj << /Names [(a) << /F (a) /EF << /F 8 0 R >> >> (b) << /F (b) /EF << /F 8 0 R >> >> (c) << /F (c) /EF 9 0 R >> (d) << /F (d) /EF 9 0 R >>] >> endobj",
			`PDF contains 4 attached files: "a" (application/pdf), "b" (application/pdf), "c" and 1 more`},
		{"linked files are not attached", file + "3 0 obj << /S /GoToR /F (other.pdf) >> endobj",
			"PDF may contain an attached file, but its name couldn't be read"},
		{"empty list", "3 0 obj << /EmbeddedFiles << /Names [] >> >> endobj",
			"PDF may contain an attached file, but its name couldn't be read"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			found := inspect("a.pdf", pdf(test.body))
			if len(found) != 1 || found[0].Code != "pdf_embedded_file" || found[0].Message != test.want {
				t.Fatalf("findings = %+v, want %q", found, test.want)
			}
		})
	}
}

func TestContentCredentials(t *testing.T) {
	box := func(contents string) string {
		size := len(contents) + 4
		return string([]byte{byte(size >> 24), byte(size >> 16), byte(size >> 8), byte(size)}) + contents
	}
	record := box("jumb" + box(string(contentCredentialsLabel)) + box("jumbclaim"))
	stream := func(number, dictionary, contents string) string {
		return number + " 0 obj\n<<" + dictionary + ">>\nstream\r\n" + contents + "\nendstream\nendobj\n"
	}
	const (
		marked = "/Type /EmbeddedFile /Subtype /application#2Fc2pa"
		list   = "2 0 obj << /EmbeddedFiles << /Names [(x) 3 0 R] >> >> endobj\n"
		note   = "3 0 obj << /AFRelationship /C2PA_Manifest /F (Content Credentials) /EF << /F 8 0 R /UF 8 0 R >> >> endobj\n"
	)
	good := list + note + stream("8", marked, record)
	compressed := strings.Replace(objectStream(t, marked+" /Filter /FlateDecode", record), "5 0 obj", "8 0 obj", 1)
	const objects = "/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode"
	stored := func(description string) string {
		return list + stream("8", marked, record) + storedObjectStream(t, objects, "3 0 "+description)
	}
	tests := []struct {
		name, body string
		allowed    bool
	}{
		{"record", good, true},
		{"compressed record", list + note + compressed, true},
		{"unmarked record", list + note + stream("8", "", record), true},
		{"compressed description", list + stream("8", marked, record) + objectStream(t, objects, "3 0 << /F (Acro00000001) /EF << /F 8 0 R >> >>"), true},
		{"stored description", stored("<< /F (Acro00000001) /EF << /F 8 0 R >> >>"), true},
		{"stored description after other text", stored("<< /Title (object) >> << /F (Acro00000001) /EF << /F 8 0 R /UF 8 0 R >> >>"), true},
		{"stored description of another file", stored("<< /F (a) /EF << /F 9 0 R >> >>") + stream("9", "", "PK"), false},
		{"stored description with a second file", stored("<< /F (a) /EF << /F 8 0 R >> >> << /F (b) /EF << /F 9 0 R >> >>") + stream("9", "", "PK"), false},
		{"stored description with a file inside", stored("<< /F (a) /EF << /F 9 0 R /X << /EF << /F 8 0 R >> >> >> >>") + stream("9", "", "PK"), false},
		{"stored description that is unreadable", stored("<< /F (a) /EF 9 0 R >>") + stream("9", "", "PK"), false},
		{"stored description and another one after it", stored("<< /F (a) /EF << /F 8 0 R >> >>") + "\n4 0 obj << /F (b) /EF << /F 9 0 R >> >> endobj\n" + stream("9", "", "PK"), false},
		{"another file with the same name", list + note + stream("8", marked, "MZ program"), false},
		{"file after the record", list + note + stream("8", marked, record+"MZ program"), false},
		{"record that is cut off", list + note + stream("8", marked, record[:len(record)-4]), false},
		{"program name", list + strings.Replace(note, "Content Credentials", "setup.exe", 1) + stream("8", marked, record), false},
		{"second attachment", good + "4 0 obj << /F (a.zip) /EF << /F 9 0 R >> >> endobj\n" + stream("9", marked, "PK"), false},
		{"second attachment without a description", good + stream("9", marked, "PK"), false},
		{"unreadable second description", good + "4 0 obj << /F (a) /EF 9 0 R", false},
		{"different file for some readers", list + strings.Replace(note, "/UF 8 0 R", "/UF 9 0 R", 1) + stream("8", marked, record) + stream("9", "", "PK"), false},
		{"different file for some systems", list + strings.Replace(note, "/UF 8 0 R", "/Mac 9 0 R", 1) + stream("8", marked, record) + stream("9", "", "PK"), false},
		{"object defined twice", good + strings.Replace(stream("8", "", "PK"), "8 0 obj", "8\n00 obj", 1), false},
		{"unmarked attachment", "3 0 obj << /Subtype /FileAttachment /FS << /F (a.zip) /EF << /F 9 0 R >> >> >> endobj\n" + stream("9", "", "PK"), false},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			found := inspect("a.pdf", pdf(test.body))
			if test.allowed && len(found) != 0 {
				t.Fatalf("findings = %+v, want none", found)
			}
			if !test.allowed && (len(found) != 1 || found[0].Code != "pdf_embedded_file") {
				t.Fatalf("findings = %+v, want an attached file", found)
			}
		})
	}
	// Other warnings still apply.
	if found := inspect("a.pdf", pdf(good+"4 0 obj << /S /JavaScript >> endobj")); len(found) != 1 || found[0].Code != "pdf_javascript" {
		t.Fatalf("findings = %+v, want JavaScript", found)
	}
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
		{"pdf stored bookmarks", "a.pdf", pdf(storedObjectStream(t, "/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode", "1 0 << /Type /Outlines /First 2 0 R >>")), ""},
		{"pdf stored javascript", "a.pdf", pdf(storedObjectStream(t, "/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode", "1 0 << /S /JavaScript >>")), "pdf_javascript"},
		{"pdf untyped object stream after a stored end", "a.pdf", pdf(objectStream(t, "/N 1 /First 4 /X /endstream /Filter /FlateDecode", "1 0 << /S /Launch >>")), "pdf_launch"},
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
		{"docx quiz buttons", "a.docx", office(t, quiz(nil)), ""},
		{"docx nested quiz buttons", "a.docx", office(t, map[string]string{"word/embeddings/b.docx": string(office(t, quiz(nil)))}), ""},
		{"docx other control", "a.docx", office(t, quiz(map[string]string{"word/activeX/activeX2.xml": control("D27CDB6E-AE6D-11CF-96B8-444553540000")})), "active_content"},
		{"docx control with settings", "a.docx", office(t, quiz(map[string]string{"word/activeX/activeX2.xml": strings.Replace(control(radioClass), "/>", `><ax:ocxPr ax:name="Movie" ax:value="x"/></ax:ocx>`, 1)})), "active_content"},
		{"docx button with a script", "a.docx", office(t, quiz(map[string]string{"word/activeX/activeX1.bin": buttonData(0x18, `<INPUT TYPE="radio" onclick="x()">`)})), "active_content"},
		{"docx button with more HTML", "a.docx", office(t, quiz(map[string]string{"word/activeX/activeX1.bin": buttonData(0x18, `<INPUT TYPE="radio"><SCRIPT>x()</SCRIPT>`)})), "active_content"},
		{"docx button of another class", "a.docx", office(t, quiz(map[string]string{"word/activeX/activeX1.bin": buttonData(0x10, `<INPUT TYPE="radio">`)})), "active_content"},
		{"docx unknown control file", "a.docx", office(t, quiz(map[string]string{"word/activeX/x.dll": "MZ"})), "active_content"},
		{"docx control in another folder", "a.docx", office(t, quiz(map[string]string{"word/_rels/document.xml.rels": activeXLink("control", "other/x.xml")})), "active_content"},
		{"docx control data in another folder", "a.docx", office(t, quiz(map[string]string{"word/activeX/_rels/activeX1.xml.rels": activeXLink("activeXControlBinary", "../media/x.bin")})), "active_content"},
		{"docx control file linked as something else", "a.docx", office(t, quiz(map[string]string{"word/activeX/_rels/activeX1.xml.rels": activeXLink("image", "../media/x.bin")})), "active_content"},
		{"docx control type in another folder", "a.docx", office(t, quiz(map[string]string{"[Content_Types].xml": strings.Replace(quizTypes, "/word/activeX/activeX2.xml", "/word/other/x.xml", 1)})), "active_content"},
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
