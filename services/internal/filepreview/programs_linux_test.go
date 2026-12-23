package filepreview

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Set TEST_PREVIEW_PROGRAMS=1 and run as root where LibreOffice and Poppler are installed.
func testPrograms(t *testing.T) Programs {
	t.Helper()
	if os.Getenv("TEST_PREVIEW_PROGRAMS") == "" {
		t.Skip("TEST_PREVIEW_PROGRAMS is not set")
	}
	programs := Programs{UserID: 10001}
	if err := programs.Check(context.Background()); err != nil {
		t.Fatal(err)
	}
	return programs
}

func simplePDF(content string) []byte {
	var out bytes.Buffer
	objects := []string{
		"<</Type/Catalog/Pages 2 0 R>>",
		"<</Type/Pages/Kids[3 0 R]/Count 1>>",
		"<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>",
		fmt.Sprintf("<</Length %d>>stream\n%s\nendstream", len(content), content),
		"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
	}
	out.WriteString("%PDF-1.4\n")
	offsets := make([]int, len(objects))
	for i, object := range objects {
		offsets[i] = out.Len()
		fmt.Fprintf(&out, "%d 0 obj\n%s\nendobj\n", i+1, object)
	}
	start := out.Len()
	fmt.Fprintf(&out, "xref\n0 %d\n0000000000 65535 f \n", len(objects)+1)
	for _, offset := range offsets {
		fmt.Fprintf(&out, "%010d 00000 n \n", offset)
	}
	fmt.Fprintf(&out, "trailer<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF", len(objects)+1, start)
	return out.Bytes()
}

func TestHiddenText(t *testing.T) {
	programs := testPrograms(t)
	line := func(y int, setup, text string) string {
		return fmt.Sprintf("q BT /F 14 Tf %s 50 %d Td (%s) Tj ET Q\n", setup, y, text)
	}
	items, err := programs.HiddenText(context.Background(), simplePDF(
		line(700, "", "Normal words")+
			line(650, "0.75 g", "Pale words")+
			line(600, "1 g", "Whiteword")+
			line(550, "3 Tr", "Transparentword")+
			line(500, "", "Coveredword")+"1 g 40 490 300 30 re f\n"+
			line(450, "/F 1 Tf", "Tinyword")+
			"0 0 0.5 rg 40 390 300 40 re f\n"+line(400, "1 g", "White on blue")))
	if err != nil {
		t.Fatal(err)
	}
	got := fmt.Sprint(items)
	if want := "[{invisible_text 1 Whiteword Transparentword Coveredword} {tiny_text 1 Tinyword}]"; got != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
	if _, err := programs.HiddenText(context.Background(), []byte("not a pdf")); err == nil {
		t.Error("a broken PDF should be an error")
	}
}

func TestConvert(t *testing.T) {
	programs := testPrograms(t)
	var rtf = []byte(`{\rtf1 Hello from an old file}`)
	converted, err := programs.Convert(context.Background(), rtf, "doc")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(converted.PDF, []byte("%PDF")) {
		t.Error("no PDF was made")
	}
	if _, err := officeHiddenContent(converted.OOXML); err != nil {
		t.Errorf("an old file should be upgraded: %v", err)
	}
}

func TestPages(t *testing.T) {
	programs := testPrograms(t)
	content := "BT /F 40 Tf 60 600 Td (Photosynthesis notes) Tj ET"
	var pages []Page
	collect := func(page Page) error { pages = append(pages, page); return nil }
	if err := programs.Pages(context.Background(), simplePDF(content), collect); err != nil {
		t.Fatal(err)
	}
	if len(pages) != 1 || pages[0].Number != 1 || !strings.Contains(pages[0].Text, "Photosynthesis notes") || !bytes.HasPrefix(pages[0].Image, []byte("\xff\xd8")) {
		t.Fatalf("pages = %d, first text %q", len(pages), pages[0].Text)
	}
	// The picture of the page stands in for a scan.
	text, err := programs.ImageText(context.Background(), pages[0].Image)
	if err != nil || !strings.Contains(text, "Photosynthesis") {
		t.Errorf("recognized %q, %v", text, err)
	}
	if text, err := programs.ImageText(context.Background(), []byte("not a picture")); err != nil || text != "" {
		t.Errorf("a broken picture gave %q, %v", text, err)
	}
	stop := errors.New("stop")
	if err := programs.Pages(context.Background(), simplePDF(content), func(Page) error { return stop }); !errors.Is(err, stop) {
		t.Errorf("err = %v, want the visitor's error", err)
	}
}

// Every cell has to be in the preview, whatever the file's print settings are.
func TestConvertKeepsAllCells(t *testing.T) {
	programs := testPrograms(t)
	sheet := func(name string) string {
		var rows strings.Builder
		for row := 1; row <= 120; row++ {
			fmt.Fprintf(&rows, `<row r="%d" ht="45" customHeight="1">`, row)
			for column := 'A'; column <= 'Z'; column++ {
				fmt.Fprintf(&rows, `<c r="%c%d" t="inlineStr"><is><t>%s%c%d</t></is></c>`, column, row, name, column, row)
			}
			rows.WriteString("</row>")
		}
		return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr codeName="x"/><sheetData>` + rows.String() +
			`</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><pageSetup scale="400" orientation="portrait"/></worksheet>`
	}
	const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
	contents := officeZip(t, map[string]string{
		"[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
		"_rels/.rels":         `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="` + office + `/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
		"xl/workbook.xml": `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="` + office + `"><sheets><sheet name="One" sheetId="1" r:id="r1"/><sheet name="Two" sheetId="2" state="hidden" r:id="r2"/></sheets>` +
			`<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">One!$B$2:$C$3</definedName></definedNames></workbook>`,
		"xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="` + office + `/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="` + office + `/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
		"xl/worksheets/sheet1.xml":   sheet("p"),
		"xl/worksheets/sheet2.xml":   sheet("q"),
	})
	converted, err := programs.Convert(context.Background(), contents, "xlsx")
	if err != nil {
		t.Fatal(err)
	}
	directory := t.TempDir()
	if err := os.WriteFile(filepath.Join(directory, "a.pdf"), converted.PDF, 0o600); err != nil {
		t.Fatal(err)
	}
	text, err := exec.Command("pdftotext", "-layout", filepath.Join(directory, "a.pdf"), "-").Output()
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]bool{}
	for _, cell := range strings.Fields(string(text)) {
		found[cell] = true
	}
	missing := 0
	for _, name := range []string{"p", "q"} {
		for row := 1; row <= 120; row++ {
			for column := 'A'; column <= 'Z'; column++ {
				if !found[fmt.Sprintf("%s%c%d", name, column, row)] {
					missing++
				}
			}
		}
	}
	if missing > 0 {
		t.Errorf("%d of %d cells are missing", missing, 2*120*26)
	}
	if hidden, err := officeHiddenContent(converted.OOXML); err != nil || len(hidden) != 1 || hidden[0].Kind != KindHiddenSheet {
		t.Errorf("the hidden sheet should still be listed: %v, %v", hidden, err)
	}
}

func TestProgramsAreIsolated(t *testing.T) {
	programs := testPrograms(t)
	directory, err := programs.workspace()
	if err != nil {
		t.Fatal(err)
	}
	defer os.RemoveAll(directory)
	t.Setenv("DB_PASSWORD", "secret")
	run := func(script string) error {
		return programs.run(context.Background(), 5*time.Second, directory, "sh", "-c", script)
	}
	if err := run(`test -z "$DB_PASSWORD"`); err != nil {
		t.Errorf("programs can see our environment: %v", err)
	}
	if err := run(fmt.Sprintf("! cat /proc/%d/environ", os.Getpid())); err != nil {
		t.Errorf("programs can read our environment: %v", err)
	}
	secret := filepath.Join(t.TempDir(), "secret")
	if err := os.WriteFile(secret, []byte("secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := run("ln -s " + secret + " file.pdf; ln -s " + filepath.Dir(secret) + " out; echo fine > ok"); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"file.pdf", "out/secret"} {
		if data, err := programs.readOutput(filepath.Join(directory, name)); err == nil {
			t.Errorf("%s was followed: %q", name, data)
		}
	}
	if data, err := programs.readOutput(filepath.Join(directory, "ok")); err != nil || string(data) != "fine\n" {
		t.Errorf("ok = %q, %v", data, err)
	}

	// Nothing keeps running after a program ends or is stopped.
	marker := filepath.Join(directory, "late")
	if err := run("(sleep 1; touch " + marker + ") & exit 0"); err != nil {
		t.Fatal(err)
	}
	if err := programs.run(context.Background(), 200*time.Millisecond, directory, "sh", "-c", "(sleep 1; touch "+marker+") & sleep 5"); err == nil || !strings.Contains(err.Error(), "deadline") {
		t.Errorf("err = %v, want a timeout", err)
	}
	time.Sleep(1300 * time.Millisecond)
	if _, err := os.Stat(marker); err == nil {
		t.Error("a program kept running")
	}
}
