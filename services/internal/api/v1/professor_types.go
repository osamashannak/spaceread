package v1

import "time"

type ProfessorInList struct {
	Email string `json:"email"`
	Name  string `json:"name"`
}

type ProfessorRequestBody struct {
	ProfessorName  *string `json:"professor_name" required:"true"`
	ProfessorEmail *string `json:"professor_email"`
	University     *string `json:"university" required:"true"`
	College        *string `json:"college"`
}

type ProfessorRequestResponse struct {
	ID      int64  `json:"id,string"`
	Success bool   `json:"success"`
	Message string `json:"message"`
}

type ProfessorResponse struct {
	Email             string             `json:"email"`
	Name              string             `json:"name"`
	College           string             `json:"college"`
	University        string             `json:"university"`
	Reviews           []Review           `json:"reviews"`
	SimilarProfessors []SimilarProfessor `json:"similar_professors"`
	Reviewed          bool               `json:"reviewed"`
	Score             float64            `json:"score"`
	Courses           []string           `json:"courses"`
	CourseOptions     []CourseInList     `json:"course_options"`
}

// ProfessorSummary is one line in the lists beside a page.
type ProfessorSummary struct {
	Email        string  `json:"email"`
	Name         string  `json:"name"`
	College      string  `json:"college"`
	Score        float64 `json:"score"`
	ReviewsCount int     `json:"reviews_count"`
	// The course they share with the professor they are listed for.
	CourseName string `json:"course_name,omitempty"`
}

type SimilarProfessor struct {
	ProfessorEmail   string  `json:"professor_email"`
	ProfessorName    string  `json:"professor_name"`
	ProfessorCollege string  `json:"professor_college"`
	ReviewsCount     int     `json:"reviews_count"`
	Score            float64 `json:"score"`
	// Always empty. Pages opened before 22 December 2026 crash without it.
	ReviewPreview string `json:"review_preview"`
}

type Review struct {
	SortIndex     int64             `json:"sort_index,string"`
	ID            int64             `json:"id,string"`
	Score         int               `json:"score"`
	Positive      bool              `json:"positive"`
	Text          string            `json:"text"`
	CreatedAt     time.Time         `json:"created_at"`
	Author        string            `json:"author"`
	Language      string            `json:"language"`
	LikeCount     int               `json:"like_count"`
	DislikeCount  int               `json:"dislike_count"`
	ReplyCount    int               `json:"reply_count"`
	GradeReceived *string           `json:"grade_received,omitempty"`
	CourseTaken   *string           `json:"course_taken,omitempty"`
	CourseName    *string           `json:"course_name,omitempty"`
	Attachment    *ReviewAttachment `json:"attachment,omitempty"`
	Gif           *string           `json:"gif,omitempty"`
	Self          bool              `json:"self"`
	Rated         *string           `json:"rated,omitempty"`
	UaeuOrigin    bool              `json:"uaeu_origin"`
	Pinned        bool              `json:"pinned,omitempty"`
}

type ReviewAttachment struct {
	ID       int64  `json:"id,string"`
	Height   int    `json:"height"`
	Width    int    `json:"width"`
	URL      string `json:"url"`
	MimeType string `json:"mime_type,omitempty"`
}

type ReviewPostBody struct {
	Text                      string                 `json:"text"`
	Score                     *int                   `json:"score" required:"true"`
	Positive                  *bool                  `json:"positive" required:"true"`
	ProfessorEmail            *string                `json:"professor_email" required:"true"`
	RecaptchaToken            *string                `json:"recaptcha_token" required:"true"`
	Attachment                *int64                 `json:"attachment,string"`
	Gif                       *string                `json:"gif"`
	GradeReceived             *string                `json:"grade_received"`
	CourseTaken               *string                `json:"course_taken"`
	PolicyWarningAcknowledged *string                `json:"policy_warning_acknowledged"`
	ClientFingerprint         *ClientFingerprintBody `json:"client_fingerprint"`
}

type ClientFingerprintBody struct {
	Version     string                           `json:"version"`
	GeneratedAt string                           `json:"generated_at"`
	Components  []ClientFingerprintComponentBody `json:"components"`
}

type ClientFingerprintComponentBody struct {
	Source      string         `json:"source"`
	Fingerprint string         `json:"fingerprint"`
	Version     *string        `json:"version"`
	DurationMS  *int           `json:"duration_ms"`
	Signals     map[string]any `json:"signals"`
	Error       *string        `json:"error"`
}

type ReviewAttachmentResponse struct {
	ID int64 `json:"id,string"`
}

type ReviewRatingBody struct {
	ReviewID          int64                  `json:"review_id,string"`
	Rating            string                 `json:"rating"`
	ClientFingerprint *ClientFingerprintBody `json:"client_fingerprint"`
}

type ReviewPostResponse struct {
	SortIndex     int64                `json:"sort_index,string"`
	Text          string               `json:"text"`
	Score         int                  `json:"score"`
	Positive      bool                 `json:"positive"`
	CourseTaken   *string              `json:"course_taken,omitempty"`
	CourseName    *string              `json:"course_name,omitempty"`
	GradeReceived *string              `json:"grade_received,omitempty"`
	Attachment    *ReviewAttachment    `json:"attachment,omitempty"`
	Gif           *string              `json:"gif,omitempty"`
	ID            int64                `json:"id,string"`
	Flagged       *bool                `json:"flagged,omitempty"`
	Warning       *ReviewPolicyWarning `json:"warning,omitempty"`
	CreatedAt     time.Time            `json:"created_at"`
	Language      string               `json:"language"`
}

type ReviewPolicyWarning struct {
	Code       string `json:"code"`
	ReasonCode string `json:"reason_code"`
	Title      string `json:"title"`
	Message    string `json:"message"`
}

type ReviewPolicyWarningResponse struct {
	Warning ReviewPolicyWarning `json:"warning"`
}

type ReplyReportBody struct {
	ReplyID int64  `json:"reply_id,string"`
	Reason  string `json:"reason"`
}

type ReviewReportBody struct {
	ReviewID int64  `json:"review_id,string"`
	Reason   string `json:"reason"`
}

type SuccessResponse struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
}

type ReviewTranslationResponse struct {
	Content string `json:"content"`
	Target  string `json:"target"`
}

type ReplyNameBody struct {
	ReviewID int64 `json:"review_id,string"`
}

type ReplyNameResponse struct {
	Name string `json:"name"`
}

type ReplyPostBody struct {
	ReviewID int64   `json:"review_id,string" required:"true"`
	ReplyID  *int64  `json:"reply_id,string"`
	Comment  string  `json:"comment"`
	Gif      *string `json:"gif"`
}

type Reply struct {
	ID        int64     `json:"id,string"`
	Comment   string    `json:"comment"`
	CreatedAt time.Time `json:"created_at"`
	Gif       *string   `json:"gif,omitempty"`
	Author    string    `json:"author"`
	Mention   *string   `json:"mention,omitempty"`
	Op        bool      `json:"op"`
	Self      bool      `json:"self"`
	Liked     bool      `json:"liked"`
	LikeCount int       `json:"like_count"`
}

type GetRepliesResponse struct {
	Replies []Reply `json:"replies"`
}

type StudentVerifyRequest struct {
	Email string `json:"email"`
}

type StudentConfirmRequest struct {
	OTP   string `json:"otp"`
	Email string `json:"email"`
}
