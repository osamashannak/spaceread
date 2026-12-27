package utils

import (
	"encoding/json"
	"fmt"
	"github.com/osamashannak/uaeu-space/services/pkg/cache"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"io"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

type ipPrefix struct {
	IPv4Prefix string `json:"ipv4Prefix"`
	IPv6Prefix string `json:"ipv6Prefix"`
}

type ipJSON struct {
	Prefixes []ipPrefix `json:"prefixes"`
}

var (
	ipCache = cache.New[[]*net.IPNet](time.Hour)
)

// fetchRanges downloads IP ranges from a given URL
func fetchRanges(url string) ([]*net.IPNet, error) {
	resp, err := http.Get(url)
	if err != nil {
		return nil, fmt.Errorf("fetch %s: %w", url, err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", url, err)
	}

	var data ipJSON
	if err := json.Unmarshal(body, &data); err != nil {
		return nil, fmt.Errorf("unmarshal %s: %w", url, err)
	}

	var nets []*net.IPNet
	for _, p := range data.Prefixes {
		if p.IPv4Prefix != "" {
			if _, ipnet, err := net.ParseCIDR(p.IPv4Prefix); err == nil {
				nets = append(nets, ipnet)
			}
		}
		if p.IPv6Prefix != "" {
			if _, ipnet, err := net.ParseCIDR(p.IPv6Prefix); err == nil {
				nets = append(nets, ipnet)
			}
		}
	}
	return nets, nil
}

// getGoogleServiceRanges returns goog.json - cloud.json
func getGoogleServiceRanges() ([]*net.IPNet, error) {
	if ranges, found := ipCache.Get("goog-service"); found {
		return ranges, nil
	}

	googNets, err := fetchRanges("https://www.gstatic.com/ipranges/goog.json")
	if err != nil {
		return nil, err
	}

	cloudNets, err := fetchRanges("https://www.gstatic.com/ipranges/cloud.json")
	if err != nil {
		return nil, err
	}

	var result []*net.IPNet
	for _, g := range googNets {
		if !coveredByAny(g, cloudNets) {
			result = append(result, g)
		}
	}

	ipCache.Set("goog-service", result)
	return result, nil
}

// coveredByAny checks if g is inside any cloud range
func coveredByAny(g *net.IPNet, clouds []*net.IPNet) bool {
	for _, c := range clouds {
		if cidrContains(c, g) {
			return true
		}
	}
	return false
}

// cidrContains checks if netA contains the network netB
func cidrContains(netA, netB *net.IPNet) bool {
	return netA.Contains(netB.IP)
}

// IsGoogleServiceIP returns true if ip belongs to Google service ranges
func IsGoogleServiceIP(ip net.IP) bool {
	ranges, err := getGoogleServiceRanges()
	if err != nil {
		return false
	}
	for _, r := range ranges {
		if r.Contains(ip) {
			return true
		}
	}
	return false
}

// Google adds the visitor's address at the end of X-Forwarded-For, after whatever the visitor sent.
// With a load balancer in front of Cloud Run, its own address follows: set TRUSTED_PROXY_HOPS to the
// number of addresses that come after the visitor's. It is 0 for the domains mapped to Cloud Run.
var trustedProxyHops = sync.OnceValue(func() int {
	hops, err := strconv.Atoi(os.Getenv("TRUSTED_PROXY_HOPS"))
	if err != nil || hops < 0 {
		return 0
	}
	return hops
})

// GetClientIP returns the address that a request came from. It never uses the addresses at the start of
// X-Forwarded-For, as the sender can write anything there. Without the header, as in development, it is
// the address of the connection.
func GetClientIP(r *http.Request) string {
	if r == nil {
		return ""
	}
	ip := clientIP(r, trustedProxyHops())
	if ip == nil {
		return ""
	}
	return ip.String()
}

func clientIP(r *http.Request, hops int) net.IP {
	// The header can be sent more than once, and Google's address is in the last one.
	addresses := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	if position := len(addresses) - 1 - hops; position >= 0 {
		if ip := parseClientIP(addresses[position]); ip != nil {
			return ip
		}
	}
	return parseClientIP(r.RemoteAddr)
}

// LinkIP returns the address that a file link may be limited to, or nil when it can't be the visitor's.
// So if TRUSTED_PROXY_HOPS is wrong, files can still be opened.
func LinkIP(r *http.Request) net.IP {
	ip := net.ParseIP(GetClientIP(r))
	if ip == nil || ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() {
		return nil
	}
	if IsGoogleServiceIP(ip) {
		logging.FromContext(r.Context()).Warnw("the visitor's address is one of Google's, check TRUSTED_PROXY_HOPS", "ip", ip.String())
		return nil
	}
	return ip
}

const maxUserAgentLength = 512

// Sender is what is saved about where a submission came from.
type Sender struct {
	IPAddress string
	UserAgent string
}

func SenderOf(r *http.Request) Sender {
	userAgent := r.UserAgent()
	if len(userAgent) > maxUserAgentLength {
		userAgent = userAgent[:maxUserAgentLength]
	}
	// Postgres refuses text that isn't valid UTF-8.
	return Sender{IPAddress: GetClientIP(r), UserAgent: strings.ToValidUTF8(userAgent, "")}
}

func parseClientIP(value string) net.IP {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil
	}

	if host, _, err := net.SplitHostPort(value); err == nil {
		value = host
	}

	value = strings.Trim(value, "[]")
	return net.ParseIP(value)
}
