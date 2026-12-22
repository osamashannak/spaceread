package filepreview

import (
	"context"
	"errors"
	"time"
)

// ErrBusy means the scoring service asked us to slow down.
var ErrBusy = errors.New("the scoring service is busy")

// PacedScorer shares the scoring service's limits with live professor reviews:
// it spaces out requests, waits when the service is busy, and stops early
// rather than use up the day's allowance.
type PacedScorer struct {
	Next Scorer
	// Interval is the least time between two requests.
	Interval time.Duration
	// BusyWait is how long to pause when the service is busy.
	BusyWait    time.Duration
	MaxRequests int

	requests int
	last     time.Time
}

const maxBusyWaits = 3

func (s *PacedScorer) Score(ctx context.Context, page Page) (map[string]float64, error) {
	for waits := 0; ; waits++ {
		if s.requests >= s.MaxRequests {
			return nil, ErrLimitReached
		}
		if err := sleep(ctx, time.Until(s.last.Add(s.Interval))); err != nil {
			return nil, err
		}
		s.requests++
		s.last = time.Now()
		scores, err := s.Next.Score(ctx, page)
		if !errors.Is(err, ErrBusy) {
			return scores, err
		}
		if waits == maxBusyWaits {
			return nil, ErrLimitReached
		}
		if err := sleep(ctx, s.BusyWait); err != nil {
			return nil, err
		}
	}
}

func sleep(ctx context.Context, duration time.Duration) error {
	if duration <= 0 {
		return ctx.Err()
	}
	timer := time.NewTimer(duration)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}
