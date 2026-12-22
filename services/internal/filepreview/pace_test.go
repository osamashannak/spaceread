package filepreview

import (
	"context"
	"errors"
	"testing"
	"time"
)

type busyScorer struct{ busy, calls int }

func (s *busyScorer) Score(context.Context, Page) (map[string]float64, error) {
	if s.calls++; s.calls <= s.busy {
		return nil, ErrBusy
	}
	return map[string]float64{}, nil
}

func TestPacedScorer(t *testing.T) {
	ctx := context.Background()
	service := &busyScorer{busy: 2}
	paced := &PacedScorer{Next: service, Interval: 20 * time.Millisecond, BusyWait: time.Millisecond, MaxRequests: 5}
	start := time.Now()
	for i, want := range []error{nil, nil, nil, ErrLimitReached} {
		if _, err := paced.Score(ctx, Page{}); !errors.Is(err, want) {
			t.Errorf("page %d: err = %v, want %v", i+1, err, want)
		}
	}
	if elapsed := time.Since(start); service.calls != 5 || elapsed < 80*time.Millisecond {
		t.Errorf("%d requests in %v", service.calls, elapsed)
	}

	service = &busyScorer{busy: 100}
	paced = &PacedScorer{Next: service, MaxRequests: 50}
	if _, err := paced.Score(ctx, Page{}); !errors.Is(err, ErrLimitReached) || service.calls != maxBusyWaits+1 {
		t.Errorf("err = %v after %d requests", err, service.calls)
	}

	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := (&PacedScorer{Next: service, MaxRequests: 5}).Score(cancelled, Page{}); !errors.Is(err, context.Canceled) {
		t.Errorf("err = %v, want cancelled", err)
	}
}
