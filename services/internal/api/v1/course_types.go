package v1

import "time"

type CourseInList struct {
	Tag  string `json:"tag"`
	Name string `json:"name"`
}

type CourseFileCount struct {
	Tag   string `json:"tag"`
	Name  string `json:"name"`
	Files int    `json:"files"`
}

type CourseFind struct {
	Tag string `json:"tag" required:"true"`
}

type CourseFindResponse struct {
	Tag   string `json:"tag"`
	Name  string `json:"name"`
	Files []File `json:"files"`
}

type UploadFile struct {
	Tag      string `json:"course_tag" required:"true"`
	FileName string `json:"file_name" required:"true"`
	Contents []byte `json:"contents" required:"true"`
}

type File struct {
	ID            int64  `json:"id,string"`
	Name          string `json:"name"`
	Type          string `json:"type"`
	Size          int    `json:"size"`
	DownloadCount int    `json:"download_count"`
	CreatedAt     string `json:"created_at"`
}

type StartUploadRequest struct {
	Tag string `json:"course_tag"`
	// FileName is the file's own name. Its extension says what the file has to be.
	FileName string `json:"file_name"`
	Title    string `json:"title"`
	Size     int64  `json:"size"`
}

type StartUploadResponse struct {
	ID string `json:"id"`
	// URL is where the browser sends the file, with PUT.
	URL string `json:"url"`
}

type FinishUploadRequest struct {
	ID string `json:"id"`
}

// Upload is a file as its uploader sees it.
type Upload struct {
	ID            int64     `json:"id,string"`
	Name          string    `json:"name"`
	Type          string    `json:"type"`
	Size          int       `json:"size"`
	DownloadCount int       `json:"download_count"`
	CreatedAt     time.Time `json:"created_at"`
	CourseTag     string    `json:"course_tag"`
	CourseName    string    `json:"course_name"`
	// Status is "public", "in_review", "duplicate" (the same file is already public in this course) or "not_published".
	Status string `json:"status"`
}

type UploadsResponse struct {
	Uploads []Upload `json:"uploads"`
}

type CourseFileReportRequest struct {
	FileID  string `json:"file_id" required:"true"`
	Reason  string `json:"reason" required:"true"`
	Details string `json:"details"`
}
