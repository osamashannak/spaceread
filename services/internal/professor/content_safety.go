package professor

import (
	"context"
	"unicode"

	"github.com/osamashannak/uaeu-space/services/internal/professor/policywarning"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
	"github.com/osamashannak/uaeu-space/services/pkg/openai/moderation"
)

// reviewScoreLimits is the score at which each category hides a review.
// Categories that are not listed never hide one. The limits were chosen by
// scoring past reviews: published ones rarely reach them.
var reviewScoreLimits = map[moderation.Category]float64{
	moderation.Harassment:            0.6,
	moderation.HarassmentThreatening: 0.5,
	moderation.Hate:                  0.5,
	moderation.HateThreatening:       0.5,
	moderation.Sexual:                0.35,
	moderation.SexualMinors:          0.35,
	moderation.Violence:              0.5,
}

// arabicHarassmentLimit is lower because insults score lower in Arabic, while
// harsh but fair reviews reach 0.5 far more often in English.
const arabicHarassmentLimit = 0.5

// unsafeReviewText reports whether the text should be hidden. If the check
// fails the review is published anyway, so the failure is logged with the
// review ID to be counted and followed up.
func (s *Server) unsafeReviewText(ctx context.Context, reviewID int64, text string) bool {
	if text == "" {
		return false
	}

	logger := logging.FromContext(ctx)

	if policywarning.ContainsProfanity(text) {
		logger.Infow("review hidden by word list", "review_id", reviewID)
		return true
	}

	result, err := s.moderation.Check(ctx, moderation.Input{Text: text})
	if err != nil {
		logger.Errorw("review moderation failed, publishing unchecked", "review_id", reviewID, "error", err)
		return false
	}

	exceeded := exceededLimits(result.Scores, reviewLanguage(text))
	if len(exceeded) == 0 {
		return false
	}

	logger.Infow("review hidden by moderation", "review_id", reviewID, "scores", exceeded, "model", result.Model)
	return true
}

func exceededLimits(scores map[moderation.Category]float64, language string) map[moderation.Category]float64 {
	exceeded := make(map[moderation.Category]float64)
	for category, limit := range reviewScoreLimits {
		if category == moderation.Harassment && language == "ar" {
			limit = arabicHarassmentLimit
		}
		if score := scores[category]; score >= limit {
			exceeded[category] = score
		}
	}
	return exceeded
}

// reviewLanguage returns "ar" for text with any Arabic script and "en"
// otherwise. Reviews marked "en" are not offered for translation.
func reviewLanguage(text string) string {
	for _, r := range text {
		if unicode.Is(unicode.Arabic, r) && unicode.IsLetter(r) {
			return "ar"
		}
	}
	return "en"
}
