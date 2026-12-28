package requestcheck

import (
	"context"
	"fmt"

	"github.com/osamashannak/uaeu-space/services/internal/requestcheck/directory"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

// Database has the requests, and everything on SpaceRead that they are compared with.
type Database interface {
	Requests(ctx context.Context) ([]Request, error)
	Professors(ctx context.Context) ([]Professor, error)
	Teachers(ctx context.Context) ([]Teacher, error)
	Save(ctx context.Context, checks []Check) error
	Settle(ctx context.Context, check Check) (bool, error)
}

// Run checks every request that is waiting and saves what it found. With settle it also adds the
// professors, and closes the requests that are clear.
func Run(ctx context.Context, db Database, client *directory.Client, sources []directory.Source, settle bool) error {
	requests, err := db.Requests(ctx)
	if err != nil {
		return fmt.Errorf("load requests: %w", err)
	}
	if len(requests) == 0 {
		return nil
	}
	professors, err := db.Professors(ctx)
	if err != nil {
		return fmt.Errorf("load professors: %w", err)
	}
	teachers, err := db.Teachers(ctx)
	if err != nil {
		return fmt.Errorf("load the class search: %w", err)
	}

	checks := NewChecker(ctx, client, sources, requests, professors, teachers).Check(ctx, requests)
	if err := db.Save(ctx, checks); err != nil {
		return fmt.Errorf("save checks: %w", err)
	}
	counts := map[Result]int{}
	for _, check := range checks {
		counts[check.Result]++
	}
	logging.FromContext(ctx).Infow("checked professor requests", "waiting", len(requests), "add", counts[Add], "listed", counts[Listed], "dismiss", counts[Dismiss], "unclear", counts[Unclear])
	if !settle {
		return nil
	}

	settled := 0
	for _, check := range checks {
		done, err := db.Settle(ctx, check)
		if err != nil {
			return err
		}
		if done {
			settled++
		}
	}
	logging.FromContext(ctx).Infow("settled professor requests", "settled", settled)
	return nil
}
