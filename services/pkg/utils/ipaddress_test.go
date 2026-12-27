package utils

import (
	"net/http/httptest"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestClientIP(t *testing.T) {
	const connection = "169.254.1.1:4000"
	for _, test := range []struct {
		name    string
		headers []string
		hops    int
		want    string
	}{
		{"no header", nil, 0, "169.254.1.1"},
		{"one address", []string{"203.0.113.7"}, 0, "203.0.113.7"},
		{"made-up address first", []string{"198.51.100.1, 203.0.113.7"}, 0, "203.0.113.7"},
		{"made-up IPv4 before a real IPv6", []string{"198.51.100.1,2001:db8::7"}, 0, "2001:db8::7"},
		{"made-up address in its own header", []string{"198.51.100.1", "203.0.113.7"}, 0, "203.0.113.7"},
		{"many made-up addresses", []string{strings.Repeat("198.51.100.1, ", 50) + "203.0.113.7"}, 0, "203.0.113.7"},
		{"load balancer in front", []string{"198.51.100.1, 203.0.113.7, 192.0.2.9"}, 1, "203.0.113.7"},
		{"fewer addresses than hops", []string{"203.0.113.7"}, 1, "169.254.1.1"},
		{"no address at the end", []string{"198.51.100.1, unknown"}, 0, "169.254.1.1"},
	} {
		request := httptest.NewRequest("GET", "/", nil)
		request.RemoteAddr = connection
		for _, header := range test.headers {
			request.Header.Add("X-Forwarded-For", header)
		}
		if got := clientIP(request, test.hops); got.String() != test.want {
			t.Errorf("%s: got %s, want %s", test.name, got, test.want)
		}
	}
}

func TestLinkIPIgnoresAddressesThatCannotBeTheVisitors(t *testing.T) {
	for _, address := range []string{"127.0.0.1", "10.0.0.1", "169.254.1.1", "::1", "0.0.0.0"} {
		request := httptest.NewRequest("GET", "/", nil)
		request.Header.Set("X-Forwarded-For", address)
		if got := LinkIP(request); got != nil {
			t.Errorf("%s: got %s", address, got)
		}
	}
}

func TestSenderOfKeepsTheUserAgentShortAndValid(t *testing.T) {
	request := httptest.NewRequest("GET", "/", nil)
	request.Header.Set("X-Forwarded-For", "203.0.113.7")
	request.Header.Set("User-Agent", strings.Repeat("a", maxUserAgentLength-1)+"é"+strings.Repeat("b", 100))
	sender := SenderOf(request)
	if sender.IPAddress != "203.0.113.7" || len(sender.UserAgent) != maxUserAgentLength-1 || !utf8.ValidString(sender.UserAgent) {
		t.Errorf("got %s and %d bytes", sender.IPAddress, len(sender.UserAgent))
	}
}
