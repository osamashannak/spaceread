package filepreview

import (
	"archive/zip"
	"bytes"
	"errors"
	"io"
	"regexp"
	"strings"
)

var (
	worksheetPattern  = regexp.MustCompile(`^/?xl/worksheets/[^/]+\.xml$`)
	pageSetupPattern  = regexp.MustCompile(`<pageSetup\b[^>]*?(/>|>\s*</pageSetup>)`)
	fitToPagePattern  = regexp.MustCompile(`<pageSetUpPr\b[^>]*?(/>|>\s*</pageSetUpPr>)`)
	emptySheetPattern = regexp.MustCompile(`<sheetPr\b([^>]*)/>`)
	sheetOpenPattern  = regexp.MustCompile(`<sheetPr\b[^>]*>`)
	worksheetOpen     = regexp.MustCompile(`<worksheet\b[^>]*>`)
	printAreaPattern  = regexp.MustCompile(`<definedName\b[^>]*"_xlnm\.Print_Area"[^>]*>[^<]*</definedName>`)
	hiddenState       = regexp.MustCompile(`(<sheet\b[^>]*?)\s+state="[^"]*"`)
)

// printableWorkbook returns a copy of an xlsx file that prints everything:
// each sheet as wide as the page, without print areas, and with hidden sheets.
// LibreOffice's SinglePageSheets option isn't used because it drops top rows.
func printableWorkbook(contents []byte) ([]byte, error) {
	archive, err := zip.NewReader(bytes.NewReader(contents), int64(len(contents)))
	if err != nil {
		return nil, err
	}
	var out bytes.Buffer
	writer := zip.NewWriter(&out)
	for _, part := range archive.File {
		var change func(string) string
		if worksheetPattern.MatchString(part.Name) {
			change = fitToWidth
		} else if strings.TrimPrefix(part.Name, "/") == "xl/workbook.xml" {
			change = printAllSheets
		} else {
			if err := writer.Copy(part); err != nil {
				return nil, err
			}
			continue
		}
		reader, err := part.Open()
		if err != nil {
			return nil, err
		}
		text, err := io.ReadAll(io.LimitReader(reader, maxPartSize+1))
		reader.Close()
		if err != nil {
			return nil, err
		}
		if len(text) > maxPartSize {
			return nil, errors.New("a sheet is too large")
		}
		target, err := writer.Create(part.Name)
		if err != nil {
			return nil, err
		}
		if _, err := io.WriteString(target, change(string(text))); err != nil {
			return nil, err
		}
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func fitToWidth(sheet string) string {
	const fit = `<pageSetUpPr fitToPage="1"/>`
	sheet = pageSetupPattern.ReplaceAllString(sheet, "")
	sheet = fitToPagePattern.ReplaceAllString(sheet, "")
	sheet = emptySheetPattern.ReplaceAllString(sheet, "<sheetPr$1></sheetPr>")
	open := sheetOpenPattern.FindStringIndex(sheet)
	insert := fit
	if open == nil {
		open = worksheetOpen.FindStringIndex(sheet)
		insert = "<sheetPr>" + fit + "</sheetPr>"
	}
	end := strings.LastIndex(sheet, "</worksheet>")
	if open == nil || end < open[1] {
		return sheet
	}
	// Paper size 8 is A3. A height of 0 allows any number of pages.
	return sheet[:open[1]] + insert + sheet[open[1]:end] +
		`<pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="0"/>` + sheet[end:]
}

func printAllSheets(workbook string) string {
	workbook = printAreaPattern.ReplaceAllString(workbook, "")
	return hiddenState.ReplaceAllString(workbook, "$1")
}
