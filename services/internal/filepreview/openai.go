package filepreview

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"

	"github.com/osamashannak/uaeu-space/services/pkg/openai/moderation"
)

// Thresholds are the scores that make a page worth a look. Study material often
// discusses violence, crime and conflict, so those need a higher score.
var Thresholds = map[string]float64{
	string(moderation.Sexual):                0.5,
	string(moderation.SexualMinors):          0.2,
	string(moderation.Violence):              0.7,
	string(moderation.ViolenceGraphic):       0.5,
	string(moderation.SelfHarm):              0.5,
	string(moderation.SelfHarmIntent):        0.5,
	string(moderation.SelfHarmInstructions):  0.5,
	string(moderation.Hate):                  0.6,
	string(moderation.HateThreatening):       0.5,
	string(moderation.Harassment):            0.7,
	string(moderation.HarassmentThreatening): 0.6,
	string(moderation.Illicit):               0.7,
	string(moderation.IllicitViolent):        0.6,
}

// OpenAIScorer scores pages with OpenAI's free moderation endpoint. It judges
// pictures in any language but misses much abusive Arabic text.
type OpenAIScorer struct {
	Client *moderation.Client
}

func (s OpenAIScorer) Score(ctx context.Context, page Page) (map[string]float64, error) {
	input := moderation.Input{Text: page.Text}
	if len(page.Image) > 0 {
		input.ImageURL = "data:" + page.ImageType + ";base64," + base64.StdEncoding.EncodeToString(page.Image)
	}
	result, err := s.Client.Check(ctx, input)
	if err != nil {
		return nil, scoreError(err)
	}
	scores := make(map[string]float64, len(result.Scores))
	for category, score := range result.Scores {
		scores[string(category)] = score
	}
	return scores, nil
}

// scoreError separates a page that can't be scored from a service that doesn't work.
func scoreError(err error) error {
	var apiErr *moderation.APIError
	if errors.As(err, &apiErr) {
		switch {
		case apiErr.StatusCode == http.StatusBadRequest || apiErr.StatusCode == http.StatusRequestEntityTooLarge:
			return err
		case apiErr.StatusCode == http.StatusTooManyRequests && apiErr.Type != "insufficient_quota" && apiErr.Code != "insufficient_quota":
			return ErrBusy
		}
	}
	return fmt.Errorf("%w: %w", ErrUnavailable, err)
}
