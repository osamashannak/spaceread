// Package directory reads the staff lists that the universities publish on their own sites.
package directory

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode"

	"golang.org/x/net/html"
)

const (
	attempts        = 3
	maxResponseSize = 16 << 20
)

// Person is someone on a university's own list.
type Person struct {
	Name string
	// OtherNames are other spellings that the university uses too.
	OtherNames []string
	// Email is empty when the university doesn't publish one, or gives the same one to several people.
	Email   string
	College string
	Title   string
	// URL is the page that shows them.
	URL string
	// Older means that they are only on a page that the university no longer links to. Some who teach
	// there now are only on those.
	Older bool
}

var teaching = regexp.MustCompile(`(?i)prof|instructor|lecturer|faculty|teach|tutor|adjunct|\bdean\b|\bchair\b`)

// Teaches tells teachers from the office and lab staff on the same lists.
func (p Person) Teaches() bool {
	return teaching.MatchString(p.Title)
}

// Source is the staff list of one university.
type Source struct {
	University string
	// Domain is what comes after the @ in the university's addresses.
	Domain string
	List   func(ctx context.Context, client *Client) ([]Person, error)
	// Email reads the address from someone's own page. It is nil when the list already has the addresses.
	Email func(ctx context.Context, client *Client, person Person) (string, error)
}

// Sources has the universities on SpaceRead.
var Sources = []Source{
	{University: "United Arab Emirates University", Domain: "uaeu.ac.ae", List: listUAEU},
	{University: "Zayed University", Domain: "zu.ac.ae", List: listZayed, Email: zayedEmail},
	{University: "University of Sharjah", Domain: "sharjah.ac.ae", List: listSharjah},
	{University: "American University of Sharjah", Domain: "aus.edu", List: listAUS},
	{University: "Khalifa University", Domain: "ku.ac.ae", List: listKhalifa},
}

// Client loads pages one at a time, with a pause in between.
type Client struct {
	http  *http.Client
	pause time.Duration
	// sites replaces the addresses of the universities' sites in tests.
	sites func(url string) string
	last  time.Time
}

func NewClient() *Client {
	sites := transports{"www.zu.ac.ae": zayedTransport()}
	return &Client{http: &http.Client{Timeout: 45 * time.Second, Transport: sites}, pause: time.Second}
}

// transports has the sites that need their own connection settings.
type transports map[string]http.RoundTripper

func (t transports) RoundTrip(request *http.Request) (*http.Response, error) {
	if own := t[request.URL.Host]; own != nil {
		return own.RoundTrip(request)
	}
	return http.DefaultTransport.RoundTrip(request)
}

func (c *Client) page(ctx context.Context, url string) (*html.Node, error) {
	body, err := c.get(ctx, url, c.pause)
	if err != nil {
		return nil, err
	}
	return html.Parse(strings.NewReader(string(body)))
}

// get only reads public pages, so repeating a request is safe.
func (c *Client) get(ctx context.Context, url string, pause time.Duration) ([]byte, error) {
	if c.sites != nil {
		url = c.sites(url)
	}
	var err error
	for attempt := range attempts {
		wait := time.Until(c.last.Add(pause * time.Duration(attempt+1)))
		select {
		case <-ctx.Done():
			return nil, context.Cause(ctx)
		case <-time.After(wait):
		}
		var body []byte
		var retry bool
		body, retry, err = c.send(ctx, url)
		c.last = time.Now()
		if err == nil {
			return body, nil
		}
		if !retry {
			break
		}
	}
	return nil, err
}

func (c *Client) send(ctx context.Context, url string) (body []byte, retry bool, err error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, false, err
	}
	response, err := c.http.Do(request)
	if err != nil {
		return nil, ctx.Err() == nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		retry := response.StatusCode >= 500 || response.StatusCode == http.StatusTooManyRequests
		return nil, retry, fmt.Errorf("%s returned status %d", url, response.StatusCode)
	}
	body, err = io.ReadAll(io.LimitReader(response.Body, maxResponseSize))
	return body, true, err
}

var errNobody = errors.New("found nobody on the list, so the page has probably changed")

var (
	titleBefore = regexp.MustCompile(`(?i)^(?:(?:prof(?:essor)?|dr|mrs?|ms|miss)(?:\.\s*|\s+))+`)
	degreeAfter = regexp.MustCompile(`(?i)\s*,?\s*\bph\.?\s?d\.?\s*$`)
)

// cleanName leaves out titles and degrees: "Dr. Oliver Manlik, PhD" becomes "Oliver Manlik".
func cleanName(name string) string {
	name = degreeAfter.ReplaceAllString(clean(name), "")
	return strings.Trim(titleBefore.ReplaceAllString(name, ""), " ,.")
}

// clean also removes invisible characters, which some pages have inside addresses.
func clean(value string) string {
	value = strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Cf, r) {
			return -1
		}
		return r
	}, value)
	return strings.Join(strings.Fields(value), " ")
}

var address = regexp.MustCompile(`(?i)[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}`)

// addressesIn returns the different addresses of a university in a text.
func addressesIn(value, domain string) []string {
	var found []string
	seen := map[string]bool{}
	for _, email := range address.FindAllString(clean(value), -1) {
		email = strings.ToLower(email)
		if strings.HasSuffix(email, "@"+domain) && !seen[email] {
			seen[email] = true
			found = append(found, email)
		}
	}
	return found
}

func attribute(node *html.Node, name string) string {
	for _, attribute := range node.Attr {
		if attribute.Key == name {
			return attribute.Val
		}
	}
	return ""
}

func isElement(node *html.Node, tag, class string) bool {
	if node.Type != html.ElementNode || (tag != "" && node.Data != tag) {
		return false
	}
	if class == "" {
		return true
	}
	for _, name := range strings.Fields(attribute(node, "class")) {
		if name == class {
			return true
		}
	}
	return false
}

// find returns the first element with a tag and class inside a node. Either can be empty.
func find(node *html.Node, tag, class string) *html.Node {
	for child := range node.Descendants() {
		if isElement(child, tag, class) {
			return child
		}
	}
	return nil
}

// Elements inside a line of text. Any other element starts a new line.
var inline = map[string]bool{"a": true, "b": true, "em": true, "font": true, "i": true, "span": true, "strong": true, "u": true}

// text returns the visible text of a node, which can be nil.
func text(node *html.Node) string {
	if node == nil {
		return ""
	}
	var words strings.Builder
	var read func(node *html.Node)
	read = func(node *html.Node) {
		for child := range node.ChildNodes() {
			switch {
			case child.Type == html.TextNode:
				words.WriteString(child.Data)
			case child.Type != html.ElementNode || child.Data == "script" || child.Data == "style":
			case inline[child.Data]:
				read(child)
			default:
				words.WriteByte(' ')
				read(child)
				words.WriteByte(' ')
			}
		}
	}
	read(node)
	return clean(words.String())
}
