package filepreview

import (
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unicode"

	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

const (
	convertTimeout = 2 * time.Minute
	readTimeout    = 2 * time.Minute
	maxPages       = 1000
	maxOutputSize  = 200 << 20
	pagesPerBatch  = 20
	// Pages are drawn with this many pixels on the longer side.
	pagePixels = 1000
	// Words whose area varies less than this, out of 255 shades, can't be seen.
	minContrast = 10
	tinyPoints  = 2.0
)

// Programs runs LibreOffice and Poppler on files we don't trust. Each program
// runs as another user, with no network and none of our environment variables,
// so a harmful file can't reach the database password or other services. This
// command itself has to run as root to set that up.
type Programs struct {
	UserID int
}

func (p Programs) Check(ctx context.Context) error {
	directory, err := p.workspace()
	if err != nil {
		return err
	}
	defer os.RemoveAll(directory)
	network, err := os.Readlink("/proc/self/ns/net")
	if err != nil {
		return err
	}
	// A separate network without routes can't reach anything.
	script := fmt.Sprintf(`test "$(id -u)" = %d && test "$(readlink /proc/self/ns/net)" != "%s" && test "$(tail -n +2 /proc/self/net/route | wc -l)" = 0`, p.UserID, network)
	if err := p.run(ctx, 10*time.Second, directory, "sh", "-c", script); err != nil {
		return fmt.Errorf("programs can't be isolated here: %w", err)
	}
	return nil
}

func (p Programs) workspace() (string, error) {
	directory, err := os.MkdirTemp("", "preview-")
	if err != nil {
		return "", err
	}
	return directory, os.Chown(directory, p.UserID, p.UserID)
}

func (p Programs) run(ctx context.Context, timeout time.Duration, directory, name string, arguments ...string) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	command := exec.CommandContext(ctx, name, arguments...)
	command.Dir = directory
	command.Env = []string{"HOME=" + directory, "TMPDIR=" + directory, "PATH=/usr/local/bin:/usr/bin:/bin", "LANG=C.UTF-8"}
	ids := []syscall.SysProcIDMap{{ContainerID: p.UserID, HostID: p.UserID, Size: 1}}
	command.SysProcAttr = &syscall.SysProcAttr{
		Setpgid:     true,
		Cloneflags:  syscall.CLONE_NEWUSER | syscall.CLONE_NEWNET | syscall.CLONE_NEWPID,
		UidMappings: ids,
		GidMappings: ids,
		Credential:  &syscall.Credential{Uid: uint32(p.UserID), Gid: uint32(p.UserID), NoSetGroups: true},
	}
	command.WaitDelay = 5 * time.Second
	var stderr bytes.Buffer
	command.Stderr = &limitedWriter{writer: &stderr, remaining: 2000}
	if err := command.Run(); err != nil {
		if ctx.Err() != nil {
			err = ctx.Err()
		}
		return fmt.Errorf("%s: %w: %s", name, err, strings.TrimSpace(stderr.String()))
	}
	return nil
}

// readOutput reads a file made by one of the programs. Checking the owner stops
// a link from pointing us at a file only this command may read.
func (p Programs) readOutput(name string) ([]byte, error) {
	file, err := os.OpenFile(name, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return nil, err
	}
	owner, ok := info.Sys().(*syscall.Stat_t)
	if !ok || !info.Mode().IsRegular() || int(owner.Uid) != p.UserID {
		return nil, fmt.Errorf("%s isn't a file made by the program", filepath.Base(name))
	}
	if info.Size() > maxOutputSize {
		return nil, fmt.Errorf("%s is too large", filepath.Base(name))
	}
	return io.ReadAll(io.LimitReader(file, maxOutputSize))
}

type limitedWriter struct {
	writer    io.Writer
	remaining int
}

func (w *limitedWriter) Write(data []byte) (int, error) {
	kept := data[:min(len(data), w.remaining)]
	w.remaining -= len(kept)
	_, err := w.writer.Write(kept)
	return len(data), err
}

// pdfFilters print hidden slides too.
var pdfFilters = map[string]string{
	"doc":  "pdf:writer_pdf_Export",
	"docx": "pdf:writer_pdf_Export",
	"ppt":  `pdf:impress_pdf_Export:{"ExportHiddenSlides":{"type":"boolean","value":"true"}}`,
	"pptx": `pdf:impress_pdf_Export:{"ExportHiddenSlides":{"type":"boolean","value":"true"}}`,
	"xlsx": "pdf:calc_pdf_Export",
}

func (p Programs) Convert(ctx context.Context, contents []byte, format string) (*Converted, error) {
	directory, err := p.workspace()
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(directory)
	input, printed := filepath.Join(directory, "file."+format), contents
	if format == "xlsx" {
		if printed, err = printableWorkbook(contents); err != nil {
			return nil, err
		}
	}
	if err := os.WriteFile(input, printed, 0o644); err != nil {
		return nil, err
	}
	convert := func(target, extension string) ([]byte, error) {
		output := filepath.Join(directory, "out")
		if err := p.run(ctx, convertTimeout, directory, "soffice", "--headless", "--norestore",
			"-env:UserInstallation=file://"+directory+"/profile", "--convert-to", target, "--outdir", output, input); err != nil {
			return nil, err
		}
		// LibreOffice reports success even when it can't open the file.
		return p.readOutput(filepath.Join(output, "file."+extension))
	}

	result := &Converted{OOXML: contents}
	if result.PDF, err = convert(pdfFilters[format], "pdf"); err != nil {
		return nil, err
	}
	if format == "doc" || format == "ppt" {
		if result.OOXML, err = convert(format+"x", format+"x"); err != nil {
			return nil, err
		}
	}
	return result, nil
}

type word struct {
	XMin float64 `xml:"xMin,attr"`
	YMin float64 `xml:"yMin,attr"`
	XMax float64 `xml:"xMax,attr"`
	YMax float64 `xml:"yMax,attr"`
	Text string  `xml:",chardata"`
}

type textPage struct {
	Width  float64 `xml:"width,attr"`
	Height float64 `xml:"height,attr"`
	Words  []word  `xml:"word"`
}

// HiddenText finds words that are in the PDF but can't be seen, by checking
// that something is drawn where each word should be. It can't tell when a
// picture covers the words.
func (p Programs) HiddenText(ctx context.Context, pdf []byte) ([]Item, error) {
	directory, err := p.workspace()
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(directory)
	input, textFile := filepath.Join(directory, "file.pdf"), filepath.Join(directory, "text.html")
	if err := os.WriteFile(input, pdf, 0o644); err != nil {
		return nil, err
	}
	if err := p.run(ctx, readTimeout, directory, "pdftotext", "-bbox", "-l", strconv.Itoa(maxPages), input, textFile); err != nil {
		return nil, err
	}
	words, err := p.readOutput(textFile)
	if err != nil {
		return nil, err
	}
	pages, err := readTextPages(words)
	if err != nil {
		return nil, err
	}

	var items []Item
	for first := 1; first <= len(pages); first += pagesPerBatch {
		last := min(first+pagesPerBatch-1, len(pages))
		if err := p.run(ctx, readTimeout, directory, "pdftoppm", "-gray", "-scale-to", strconv.Itoa(pagePixels),
			"-f", strconv.Itoa(first), "-l", strconv.Itoa(last), input, filepath.Join(directory, "page")); err != nil {
			return nil, err
		}
		images, err := filepath.Glob(filepath.Join(directory, "page-*.pgm"))
		if err != nil {
			return nil, err
		}
		// Page numbers are padded to the same length, so names sort in page order.
		sort.Strings(images)
		if len(images) != last-first+1 {
			return nil, fmt.Errorf("drew %d of %d pages", len(images), last-first+1)
		}
		for i, name := range images {
			data, err := p.readOutput(name)
			if err != nil {
				return nil, err
			}
			picture, err := readPGM(data)
			if err != nil {
				return nil, err
			}
			os.Remove(name)
			items = append(items, hiddenWords(pages[first-1+i], picture, first+i)...)
		}
	}
	return items, nil
}

func readTextPages(data []byte) ([]textPage, error) {
	decoder := xml.NewDecoder(bytes.NewReader(data))
	// Text taken from a PDF can hold characters that XML doesn't allow.
	decoder.Strict = false
	decoder.Entity = xml.HTMLEntity
	var pages []textPage
	for {
		token, err := decoder.Token()
		if errors.Is(err, io.EOF) {
			return pages, nil
		}
		if err != nil {
			return nil, fmt.Errorf("read words: %w", err)
		}
		if element, ok := token.(xml.StartElement); ok && element.Name.Local == "page" {
			var page textPage
			if err := decoder.DecodeElement(&page, &element); err != nil {
				return nil, fmt.Errorf("read words: %w", err)
			}
			pages = append(pages, page)
		}
	}
}

type grayImage struct {
	width, height int
	pixels        []byte
}

func readPGM(data []byte) (*grayImage, error) {
	var width, height, levels int
	reader := bytes.NewReader(data)
	if _, err := fmt.Fscanf(reader, "P5\n%d %d\n%d\n", &width, &height, &levels); err != nil {
		return nil, fmt.Errorf("read page image: %w", err)
	}
	pixels := data[len(data)-reader.Len():]
	if width <= 0 || height <= 0 || len(pixels) < width*height {
		return nil, errors.New("read page image: unexpected size")
	}
	return &grayImage{width: width, height: height, pixels: pixels}, nil
}

func hiddenWords(page textPage, picture *grayImage, number int) []Item {
	if page.Width <= 0 || page.Height <= 0 {
		return nil
	}
	scaleX, scaleY := float64(picture.width)/page.Width, float64(picture.height)/page.Height
	if math.Abs(scaleX/scaleY-1) > 0.05 {
		return nil // The words and the picture don't line up.
	}
	var invisible, tiny []string
	for _, w := range page.Words {
		height := w.YMax - w.YMin
		switch {
		case w.XMax <= 0 || w.YMax <= 0 || w.XMin >= page.Width || w.YMin >= page.Height:
			invisible = append(invisible, w.Text)
		case height < tinyPoints:
			tiny = append(tiny, w.Text)
		case height*scaleY >= 4 && !picture.hasContrast(w.XMin*scaleX, w.YMin*scaleY, w.XMax*scaleX, w.YMax*scaleY):
			invisible = append(invisible, w.Text)
		}
	}
	var items []Item
	if text := strings.Join(invisible, " "); countLetters(text) >= 3 {
		items = append(items, Item{Kind: KindInvisibleText, Page: number, Text: text})
	}
	if text := strings.Join(tiny, " "); countLetters(text) >= 3 {
		items = append(items, Item{Kind: KindTinyText, Page: number, Text: text})
	}
	return items
}

func (g *grayImage) hasContrast(xMin, yMin, xMax, yMax float64) bool {
	left, right := max(int(xMin)-1, 0), min(int(math.Ceil(xMax))+1, g.width)
	top, bottom := max(int(yMin)-1, 0), min(int(math.Ceil(yMax))+1, g.height)
	darkest, lightest := byte(255), byte(0)
	for y := top; y < bottom; y++ {
		for _, shade := range g.pixels[y*g.width+left : y*g.width+max(right, left)] {
			darkest, lightest = min(darkest, shade), max(lightest, shade)
			if lightest >= darkest && lightest-darkest >= minContrast {
				return true
			}
		}
	}
	return false
}

func countLetters(text string) int {
	count := 0
	for _, r := range text {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			count++
		}
	}
	return count
}

// minPageLetters is how much text a page needs before we trust it isn't a scan.
const minPageLetters = 20

// Pages draws each page and collects its text, reading scans with Tesseract.
func (p Programs) Pages(ctx context.Context, pdf []byte, visit func(Page) error) error {
	directory, err := p.workspace()
	if err != nil {
		return err
	}
	defer os.RemoveAll(directory)
	input, textFile := filepath.Join(directory, "file.pdf"), filepath.Join(directory, "text.txt")
	if err := os.WriteFile(input, pdf, 0o644); err != nil {
		return err
	}
	if err := p.run(ctx, readTimeout, directory, "pdftotext", "-l", strconv.Itoa(maxPages), input, textFile); err != nil {
		return err
	}
	text, err := p.readOutput(textFile)
	if err != nil {
		return err
	}
	// Every page ends with a form feed.
	texts := strings.Split(strings.TrimSuffix(string(text), "\f"), "\f")
	for first := 1; first <= len(texts); first += pagesPerBatch {
		last := min(first+pagesPerBatch-1, len(texts))
		if err := p.run(ctx, readTimeout, directory, "pdftoppm", "-jpeg", "-scale-to", strconv.Itoa(pagePixels),
			"-f", strconv.Itoa(first), "-l", strconv.Itoa(last), input, filepath.Join(directory, "page")); err != nil {
			return err
		}
		images, err := filepath.Glob(filepath.Join(directory, "page-*.jpg"))
		if err != nil {
			return err
		}
		sort.Strings(images)
		if len(images) != last-first+1 {
			return fmt.Errorf("drew %d of %d pages", len(images), last-first+1)
		}
		for i, name := range images {
			page := Page{Number: first + i, Text: texts[first-1+i], ImageType: "image/jpeg"}
			if page.Image, err = p.readOutput(name); err != nil {
				return err
			}
			if countLetters(page.Text) < minPageLetters {
				page.Text += "\n" + p.recognize(ctx, directory, name)
			}
			os.Remove(name)
			if err := visit(page); err != nil {
				return err
			}
		}
	}
	return nil
}

func (p Programs) ImageText(ctx context.Context, image []byte) (string, error) {
	directory, err := p.workspace()
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(directory)
	input := filepath.Join(directory, "image")
	if err := os.WriteFile(input, image, 0o644); err != nil {
		return "", err
	}
	return p.recognize(ctx, directory, input), nil
}

// recognize returns the text in a picture. When that fails the picture itself
// is still checked, so it only logs the problem.
func (p Programs) recognize(ctx context.Context, directory, image string) string {
	output := filepath.Join(directory, "recognized")
	err := p.run(ctx, time.Minute, directory, "tesseract", image, output, "-l", "eng+ara")
	var text []byte
	if err == nil {
		text, err = p.readOutput(output + ".txt")
	}
	os.Remove(output + ".txt")
	if err != nil {
		logging.FromContext(ctx).Warnw("could not read the text in a picture", "error", err)
	}
	return strings.TrimSpace(string(text))
}
