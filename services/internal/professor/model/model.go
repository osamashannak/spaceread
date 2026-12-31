package model

import (
	"time"

	"github.com/osamashannak/uaeu-space/services/pkg/utils"
)

type Professor struct {
	Email      string
	Name       string
	College    string
	University string
}

type ProfessorRequest struct {
	ID             int64
	ProfessorName  string
	ProfessorEmail *string
	University     string
	College        *string
	SessionId      int64
	UserId         *int64
	Sender         utils.Sender
}

type Review struct {
	SortIndex            int64
	ID                   int64
	Score                int
	Positive             bool
	Content              string
	Attachment           *int64
	Gif                  *string
	ProfessorEmail       string
	CourseTaken          *string
	GradeReceived        *string
	Sender               utils.Sender
	DeletedAt            *time.Time
	Visible              bool
	Reviewed             bool
	Unchecked            bool
	LikeCount            int
	DislikeCount         int
	Language             string
	UaeuOrigin           bool
	SessionId            *int64
	UserId               *int64
	CreatedAt            time.Time
	BrowserFingerprint   *string
	ThumbmarkFingerprint *string
	CreepFingerprint     *string
}

type ReviewAttachment struct {
	ID        int64
	MimeType  string
	Size      int
	Width     int
	Height    int
	Visible   bool
	BlobName  string
	Sender    utils.Sender
	CreatedAt time.Time
}

type ReviewRating struct {
	Value                bool
	Sender               utils.Sender
	CreatedAt            time.Time
	ReviewId             int64
	SessionId            int64
	UserId               *int64
	BrowserFingerprint   *string
	ThumbmarkFingerprint *string
	CreepFingerprint     *string
}

type ReviewReply struct {
	ID          int64
	Content     string
	Gif         *string
	SoftDeleted bool
	Op          bool
	CreatedAt   time.Time
	ReviewId    int64
	UserId      *int64
	SessionId   int64
	MentionId   *int64
	Visible     bool
	Sender      utils.Sender
}

type ReviewScores struct {
	ReviewId  int64
	Attribute string
	Score     int
	CreatedAt time.Time
}

type ReplyName struct {
	ID        int64
	Name      string
	ReviewId  int64
	UserId    *int64
	SessionId int64
}

type ReplyLike struct {
	ID        int64
	SessionId int64
	UserId    *int64
	ReplyId   int64
	CreatedAt time.Time
}

type ReviewTranslation struct {
	ReviewId       int64
	TranslatedText string
	Target         string
	CreatedAt      time.Time
}

type ReplyReport struct {
	ID        int64
	ReplyId   int64
	Reason    string
	SessionId int64
	UserId    *int64
	Sender    utils.Sender
}

type ReviewReport struct {
	ID        int64
	ReviewId  int64
	Reason    string
	CreatedAt time.Time
	SessionId int64
	Sender    utils.Sender
}
