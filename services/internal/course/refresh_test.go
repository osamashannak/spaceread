package course

import (
	"context"
	"testing"
)

func TestRefreshScheduleWithoutAJob(t *testing.T) {
	// Without a job there's nothing to start, so the database isn't asked either.
	(&Server{}).refreshSchedule(context.Background(), "202720")()
}
