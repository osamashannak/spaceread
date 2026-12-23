package filepreview

import (
	"archive/zip"
	"bytes"
	"reflect"
	"strings"
	"testing"
)

const officeNamespaces = ` xmlns:w="w" xmlns:p="p" xmlns:a="a" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"`

func officeZip(t *testing.T, parts map[string]string) []byte {
	t.Helper()
	var buffer bytes.Buffer
	archive := zip.NewWriter(&buffer)
	for name, contents := range parts {
		part, err := archive.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write([]byte(strings.ReplaceAll(contents, " NS", officeNamespaces))); err != nil {
			t.Fatal(err)
		}
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

func relationshipsXML(items ...string) string {
	var out strings.Builder
	out.WriteString("<Relationships>")
	for i := 0; i < len(items); i += 3 {
		out.WriteString(`<Relationship Id="` + items[i] + `" Type="http://x/` + items[i+1] + `" Target="` + items[i+2] + `"/>`)
	}
	return out.String() + "</Relationships>"
}

func TestOfficeHiddenContent(t *testing.T) {
	tests := map[string]struct {
		parts map[string]string
		want  []Item
	}{
		"word": {
			parts: map[string]string{
				"word/document.xml": `<w:document NS><w:body>
					<w:p><w:pPr><w:rPr><w:vanish/></w:rPr></w:pPr><w:r><w:t>shown</w:t></w:r></w:p>
					<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>secret </w:t></w:r><w:r><w:rPr><w:vanish w:val="true"/></w:rPr><w:t>words</w:t></w:r></w:p>
					<w:p><w:r><w:rPr><w:vanish w:val="0"/></w:rPr><w:t>also shown</w:t></w:r><w:del><w:r><w:delText>removed</w:delText></w:r></w:del></w:p>
				</w:body></w:document>`,
				"word/comments.xml": `<w:comments NS><w:comment><w:p><w:r><w:t>a </w:t></w:r><w:r><w:t>comment</w:t></w:r></w:p></w:comment><w:comment><w:p/></w:comment></w:comments>`,
			},
			want: []Item{{Kind: KindHiddenText, Text: "secret words"}, {Kind: KindDeletedText, Text: "removed"}, {Kind: KindComment, Text: "a comment"}},
		},
		// The slide order comes from the presentation, not from the file names.
		"powerpoint": {
			parts: map[string]string{
				"ppt/presentation.xml":            `<p:presentation NS><p:sldIdLst><p:sldId id="256" r:id="r2"/><p:sldId id="257" r:id="r1"/></p:sldIdLst></p:presentation>`,
				"ppt/_rels/presentation.xml.rels": relationshipsXML("r1", "slide", "slides/slide1.xml", "r2", "slide", "/ppt/slides/slide2.xml"),
				"ppt/slides/slide1.xml":           `<p:sld NS show="0"><a:t>hidden slide</a:t></p:sld>`,
				"ppt/slides/slide2.xml":           `<p:sld NS><a:t>first</a:t></p:sld>`,
				"ppt/slides/_rels/slide2.xml.rels": relationshipsXML(
					"r1", "notesSlide", "../notesSlides/notesSlide9.xml"),
				"ppt/notesSlides/notesSlide9.xml": `<p:notes NS><p:cSld><p:spTree><a:p><a:r><a:t>say this</a:t></a:r></a:p><a:p><a:fld><a:t>1</a:t></a:fld></a:p></p:spTree></p:cSld></p:notes>`,
			},
			want: []Item{{Kind: KindSpeakerNotes, Page: 1, Text: "say this"}, {Kind: KindHiddenSlide, Page: 2}},
		},
		"excel": {
			parts: map[string]string{
				"xl/workbook.xml":            `<workbook NS><sheets><sheet name="Main" r:id="r1"/><sheet name="Extra" state="veryHidden" r:id="r2"/></sheets></workbook>`,
				"xl/_rels/workbook.xml.rels": relationshipsXML("r1", "worksheet", "worksheets/sheet1.xml", "r2", "worksheet", "worksheets/sheet2.xml"),
				"xl/sharedStrings.xml":       `<sst><si><t>shown</t></si><si/><si><r><t>two </t></r><r><t>parts</t></r></si></sst>`,
				"xl/worksheets/sheet2.xml":   `<worksheet><sheetData><row><c t="s"><v>2</v></c><c><v>2</v></c><c t="inlineStr"><is><t>inline</t></is></c></row></sheetData></worksheet>`,
				"xl/comments1.xml":           `<comments><commentList><comment><text><t>cell note</t></text></comment></commentList></comments>`,
			},
			want: []Item{{Kind: KindHiddenSheet, Text: "Extra: two parts 2 inline "}, {Kind: KindComment, Text: "cell note"}},
		},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			got, err := officeHiddenContent(officeZip(t, test.parts))
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, test.want) {
				t.Errorf("got  %+v\nwant %+v", got, test.want)
			}
		})
	}
	if _, err := officeHiddenContent(officeZip(t, map[string]string{"other.xml": "<a/>"})); err == nil {
		t.Error("an unknown archive should be an error")
	}
	if _, err := officeHiddenContent(officeZip(t, map[string]string{"word/document.xml": "<a><b>"})); err == nil {
		t.Error("broken XML should be an error")
	}
}
