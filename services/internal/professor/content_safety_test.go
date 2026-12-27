package professor

import (
	"context"
	"errors"
	"testing"

	"github.com/osamashannak/uaeu-space/services/pkg/openai/moderation"
)

type fakeModerator struct {
	result *moderation.Result
	err    error
	calls  int
}

func (f *fakeModerator) Check(context.Context, moderation.Input) (*moderation.Result, error) {
	f.calls++
	return f.result, f.err
}

func TestUnsafeReviewText(t *testing.T) {
	scores := func(category moderation.Category, score float64) *moderation.Result {
		return &moderation.Result{Scores: map[moderation.Category]float64{category: score}}
	}
	limit := reviewScoreLimits[moderation.Harassment]

	tests := map[string]struct {
		text      string
		moderator fakeModerator
		want      bool
		unchecked bool
		wantCalls int
	}{
		"at the limit":                     {"text", fakeModerator{result: scores(moderation.Harassment, limit)}, true, false, 1},
		"below the limit":                  {"text", fakeModerator{result: scores(moderation.Harassment, limit-0.01)}, false, false, 1},
		"Arabic at its limit":              {"نص", fakeModerator{result: scores(moderation.Harassment, arabicHarassmentLimit)}, true, false, 1},
		"English at the Arabic limit":      {"text", fakeModerator{result: scores(moderation.Harassment, arabicHarassmentLimit)}, false, false, 1},
		"word list, without asking OpenAI": {"هالدكتور كلب", fakeModerator{err: errors.New("down")}, true, false, 0},
		"category not used":                {"text", fakeModerator{result: scores("unknown", 1)}, false, false, 1},
		"check failed":                     {"text", fakeModerator{err: errors.New("down")}, false, true, 1},
		"image or GIF alone":               {"", fakeModerator{err: moderation.ErrNoInput}, false, false, 0},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			s := &Server{moderation: &tt.moderator}
			unsafe, unchecked := s.unsafeReviewText(context.Background(), 1, tt.text)
			if unsafe != tt.want || unchecked != tt.unchecked {
				t.Errorf("unsafe = %v and unchecked = %v, want %v and %v", unsafe, unchecked, tt.want, tt.unchecked)
			}
			if tt.moderator.calls != tt.wantCalls {
				t.Errorf("made %d calls, want %d", tt.moderator.calls, tt.wantCalls)
			}
		})
	}
}

func TestReviewLanguage(t *testing.T) {
	tests := map[string]string{
		"Great professor":      "en",
		"mara 7elw el doctor":  "en",
		"دكتور ممتاز":          "ar",
		"Great class, شكرا":    "ar",
		"Hard exams ١٢٣ ، ؟ 👍": "en",
		"":                     "en",
	}
	for text, want := range tests {
		if got := reviewLanguage(text); got != want {
			t.Errorf("reviewLanguage(%q) = %q, want %q", text, got, want)
		}
	}
}
