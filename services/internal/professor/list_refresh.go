package professor

import (
	"context"
	"net/http"
	"sync"
	"time"

	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

// The admin panel is another service, so it can't clear the lists that this one keeps for hours.
// Instead, a request for a list looks up what was hidden or added last, at most this often.
const listCheckInterval = 30 * time.Second

type listRefresh struct {
	latest func(context.Context) (string, error)

	mu      sync.Mutex
	checked time.Time
	seen    string
	known   bool
}

// changed is true once after something was hidden, shown again or added.
func (l *listRefresh) changed(ctx context.Context, now time.Time) bool {
	// While one request checks, the others go on.
	if !l.mu.TryLock() {
		return false
	}
	defer l.mu.Unlock()
	if now.Sub(l.checked) < listCheckInterval {
		return false
	}
	l.checked = now

	latest, err := l.latest(ctx)
	if err != nil {
		logging.FromContext(ctx).Errorf("failed to check for hidden and added professors and reviews: %v", err)
		return false
	}
	changed := l.known && latest != l.seen
	l.seen, l.known = latest, true
	return changed
}

// withFreshLists drops every kept list before the request if anything in them may be hidden
// by now, or a professor may be missing.
func (s *Server) withFreshLists(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.listRefresh.changed(r.Context(), time.Now()) {
			s.cache.Clear()
			s.similarProfCache.Clear()
			s.summaryCache.Clear()
			s.alternativeCache.Clear()
		}
		next.ServeHTTP(w, r)
	})
}
