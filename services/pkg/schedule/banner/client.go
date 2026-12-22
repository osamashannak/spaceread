// Package banner reads UAEU's public class search, which runs on Ellucian Banner.
package banner

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/osamashannak/uaeu-space/services/pkg/schedule/models"
	"golang.org/x/net/html"
)

const (
	DefaultBaseURL = "https://eservices.uaeu.ac.ae/StudentRegistrationSsb/ssb"

	pageSize        = 500
	pageConcurrency = 3
	termListSize    = 30
	attempts        = 3
	maxResponseSize = 32 << 20
)

// errChanged means sections were added or removed while the pages were being read.
var errChanged = errors.New("the section list changed while it was being read")

type Client struct {
	baseURL    string
	retryDelay time.Duration
}

func New(baseURL string) *Client {
	return &Client{baseURL: strings.TrimRight(baseURL, "/"), retryDelay: 2 * time.Second}
}

// Session is a class search for one term. Banner keeps the chosen term on its
// side, tied to the session's cookies.
type Session struct {
	client *Client
	http   *http.Client
	term   string
	id     string
}

// Terms lists the most recent terms, newest first.
func (c *Client) Terms(ctx context.Context) ([]models.Term, error) {
	session, err := c.newSession("")
	if err != nil {
		return nil, err
	}
	var raw []rawTerm
	query := url.Values{"searchTerm": {""}, "offset": {"1"}, "max": {strconv.Itoa(termListSize)}}
	if err := session.getJSON(ctx, "/classSearch/getTerms", query, &raw); err != nil {
		return nil, fmt.Errorf("list terms: %w", err)
	}
	terms := make([]models.Term, 0, len(raw))
	for _, term := range raw {
		name := strings.TrimSuffix(clean(term.Description), "(View Only)")
		terms = append(terms, models.Term{Code: term.Code, Name: strings.TrimSpace(name)})
	}
	return terms, nil
}

// Open starts a class search for a term.
func (c *Client) Open(ctx context.Context, term string) (*Session, error) {
	session, err := c.newSession(term)
	if err != nil {
		return nil, err
	}
	page, err := session.do(ctx, http.MethodGet, "/term/termSelection", url.Values{"mode": {"search"}}, nil, nil)
	if err != nil {
		return nil, fmt.Errorf("open class search: %w", err)
	}
	token, err := synchronizerToken(page)
	if err != nil {
		return nil, err
	}
	form := url.Values{"mode": {"search"}, "term": {term}, "uniqueSessionId": {session.id}}
	headers := map[string]string{"X-Synchronizer-Token": token, "X-Requested-With": "XMLHttpRequest"}
	if _, err := session.do(ctx, http.MethodPost, "/term/search", url.Values{"mode": {"search"}}, form, headers); err != nil {
		return nil, fmt.Errorf("select term %s: %w", term, err)
	}
	return session, nil
}

func (c *Client) newSession(term string) (*Session, error) {
	jar, err := cookiejar.New(nil)
	if err != nil {
		return nil, err
	}
	return &Session{
		client: c,
		http:   &http.Client{Timeout: time.Minute, Jar: jar},
		term:   term,
		id:     newSessionID(),
	}, nil
}

// Sections returns every section in the term. It fails rather than returning
// part of the list, because a missing section looks like a cancelled one.
func (s *Session) Sections(ctx context.Context) ([]models.Section, error) {
	var err error
	for range attempts {
		var raw []rawSection
		raw, err = s.allPages(ctx)
		if err == nil {
			return toSections(raw)
		}
		if !errors.Is(err, errChanged) {
			break
		}
	}
	return nil, fmt.Errorf("list sections of term %s: %w", s.term, err)
}

func (s *Session) allPages(ctx context.Context) ([]rawSection, error) {
	first, err := s.page(ctx, 0)
	if err != nil {
		return nil, err
	}
	total := first.TotalCount
	pages := make([][]rawSection, (total+pageSize-1)/pageSize)
	if len(pages) == 0 {
		return nil, nil
	}
	pages[0] = first.Data

	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	var wg sync.WaitGroup
	slots := make(chan struct{}, pageConcurrency)
	for i := 1; i < len(pages); i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			slots <- struct{}{}
			defer func() { <-slots }()
			page, err := s.page(ctx, i*pageSize)
			if err == nil && page.TotalCount != total {
				err = errChanged
			}
			if err != nil {
				cancel(err)
				return
			}
			pages[i] = page.Data
		}()
	}
	wg.Wait()
	if err := context.Cause(ctx); err != nil {
		return nil, err
	}

	all := make([]rawSection, 0, total)
	seen := make(map[string]bool, total)
	for _, page := range pages {
		for _, section := range page {
			if !seen[section.CRN] {
				seen[section.CRN] = true
				all = append(all, section)
			}
		}
	}
	if len(all) != total {
		return nil, fmt.Errorf("%w: got %d of %d", errChanged, len(all), total)
	}
	return all, nil
}

func (s *Session) page(ctx context.Context, offset int) (*sectionPage, error) {
	query := url.Values{
		"txt_term":        {s.term},
		"uniqueSessionId": {s.id},
		"pageOffset":      {strconv.Itoa(offset)},
		"pageMaxSize":     {strconv.Itoa(pageSize)},
		"sortColumn":      {"subjectDescription"},
		"sortDirection":   {"asc"},
	}
	var page sectionPage
	if err := s.getJSON(ctx, "/searchResults/searchResults", query, &page); err != nil {
		return nil, err
	}
	if !page.Success {
		return nil, fmt.Errorf("class search was refused at offset %d", offset)
	}
	return &page, nil
}

// Details returns the registration rules of a section. When some can't be read
// it returns the others along with the error, because the class search always
// fails on the restrictions of a few sections.
func (s *Session) Details(ctx context.Context, crn string, linked bool) (models.Details, error) {
	form := url.Values{"term": {s.term}, "courseReferenceNumber": {crn}}
	var details models.Details
	var failures []error

	page, err := s.do(ctx, http.MethodPost, "/searchResults/getRestrictions", nil, form, nil)
	if err == nil {
		details.Restrictions, err = parseRestrictions(page)
	}
	if err != nil {
		failures = append(failures, fmt.Errorf("restrictions of %s: %w", crn, err))
	}

	page, err = s.do(ctx, http.MethodPost, "/searchResults/getSectionPrerequisites", nil, form, nil)
	if err == nil {
		details.Prerequisites, err = parsePrerequisites(page)
	}
	if err != nil {
		failures = append(failures, fmt.Errorf("prerequisites of %s: %w", crn, err))
	}

	page, err = s.do(ctx, http.MethodPost, "/searchResults/getCorequisites", nil, form, nil)
	if err == nil {
		details.Corequisites, err = parseCorequisites(page)
	}
	if err != nil {
		failures = append(failures, fmt.Errorf("corequisites of %s: %w", crn, err))
	}

	if linked {
		details.Links, err = s.links(ctx, form)
		if err != nil {
			failures = append(failures, fmt.Errorf("linked sections of %s: %w", crn, err))
		}
	} else {
		details.Links = [][]string{}
	}
	return details, errors.Join(failures...)
}

func (s *Session) links(ctx context.Context, query url.Values) ([][]string, error) {
	var linked linkedSections
	if err := s.getJSON(ctx, "/searchResults/fetchLinkedSections", query, &linked); err != nil {
		return nil, err
	}
	links := make([][]string, 0, len(linked.Choices))
	for _, choice := range linked.Choices {
		crns := make([]string, 0, len(choice))
		for _, section := range choice {
			crns = append(crns, section.CRN)
		}
		links = append(links, crns)
	}
	return links, nil
}

func (s *Session) getJSON(ctx context.Context, path string, query url.Values, target any) error {
	body, err := s.do(ctx, http.MethodGet, path, query, nil, nil)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(body, target); err != nil {
		return fmt.Errorf("decode %s: %w", path, err)
	}
	return nil
}

// do sends a request, retrying when the server is unreachable or failing.
// Every request here only reads data, so repeating one is safe.
func (s *Session) do(ctx context.Context, method, path string, query, form url.Values, headers map[string]string) ([]byte, error) {
	var err error
	for attempt := range attempts {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return nil, context.Cause(ctx)
			case <-time.After(s.client.retryDelay * time.Duration(attempt)):
			}
		}
		var body []byte
		var retry bool
		body, retry, err = s.send(ctx, method, path, query, form, headers)
		if err == nil {
			return body, nil
		}
		if !retry {
			break
		}
	}
	return nil, err
}

func (s *Session) send(ctx context.Context, method, path string, query, form url.Values, headers map[string]string) (body []byte, retry bool, err error) {
	target := s.client.baseURL + path
	if len(query) > 0 {
		target += "?" + query.Encode()
	}
	var payload io.Reader
	if form != nil {
		payload = strings.NewReader(form.Encode())
	}
	request, err := http.NewRequestWithContext(ctx, method, target, payload)
	if err != nil {
		return nil, false, err
	}
	if form != nil {
		request.Header.Set("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
	}
	for name, value := range headers {
		request.Header.Set(name, value)
	}
	response, err := s.http.Do(request)
	if err != nil {
		return nil, ctx.Err() == nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		retry := response.StatusCode >= 500 || response.StatusCode == http.StatusTooManyRequests
		return nil, retry, fmt.Errorf("%s returned status %d", path, response.StatusCode)
	}
	body, err = io.ReadAll(io.LimitReader(response.Body, maxResponseSize))
	return body, true, err
}

func synchronizerToken(page []byte) (string, error) {
	document, err := html.Parse(strings.NewReader(string(page)))
	if err != nil {
		return "", err
	}
	for node := range document.Descendants() {
		if node.Data == "meta" && attribute(node, "name") == "synchronizerToken" {
			if token := attribute(node, "content"); token != "" {
				return token, nil
			}
		}
	}
	return "", errors.New("class search page has no synchronizer token")
}

// newSessionID mimics the ID Banner's own page generates: five random characters and the time.
func newSessionID() string {
	const charset = "abcdefghijklmnopqrstuvwxyz0123456789"
	id := make([]byte, 5)
	for i := range id {
		id[i] = charset[rand.Intn(len(charset))]
	}
	return string(id) + strconv.FormatInt(time.Now().UnixMilli(), 10)
}
