package course

import "net/http"

// robotsTxt keeps crawlers off the file endpoints. Each crawl of a download link
// counted as a download, and its signed, IP-locked blob redirect showed up in
// Search Console as a 403. The other endpoints stay open: Google renders course
// pages by calling them.
const robotsTxt = "User-agent: *\nDisallow: /course/download\nDisallow: /course/preview\n"

func (s *Server) RobotsTxt() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Header().Set("Cache-Control", "public, max-age=3600")
		_, _ = w.Write([]byte(robotsTxt))
	})
}
