package v1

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

type CourseFileReportRequest struct {
	FileID  string `json:"file_id" required:"true"`
	Reason  string `json:"reason" required:"true"`
	Details string `json:"details"`
}
