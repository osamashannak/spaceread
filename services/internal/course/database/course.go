package database

import (
	"context"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/internal/course/model"
)

func (db *CourseDB) GetCourses(ctx context.Context) ([]v1.CourseInList, error) {
	var courses = make([]v1.CourseInList, 0)

	rows, err := db.Db.Pool.Query(ctx, `SELECT name, tag FROM course.course ORDER BY views DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var (
			name string
			tag  string
		)

		err := rows.Scan(&name, &tag)
		if err != nil {
			return nil, err
		}

		courses = append(courses, v1.CourseInList{
			Name: name,
			Tag:  tag,
		})
	}

	return courses, nil
}

const viewCourse = `
UPDATE course.course
SET views = views + 1
WHERE tag = UPPER($1)
RETURNING name, tag`

// GetCourse counts a view and returns the course, or nil if there is none.
func (db *CourseDB) GetCourse(ctx context.Context, tag string) (*v1.CourseInList, error) {
	return scanCourse(db.Db.Pool.QueryRow(ctx, viewCourse, tag))
}

// GetCourseWithFiles does the same as GetCourse and gets the visible files in the same trip.
func (db *CourseDB) GetCourseWithFiles(ctx context.Context, tag string) (*v1.CourseInList, []v1.File, error) {
	batch := &pgx.Batch{}
	batch.Queue(viewCourse, tag)
	batch.Queue(`
SELECT id, name, type, size, download_count, created_at
FROM course.file
WHERE course_tag = UPPER($1) AND visible
ORDER BY created_at DESC`, tag)
	results := db.Db.Pool.SendBatch(ctx, batch)
	defer results.Close()

	course, err := scanCourse(results.QueryRow())
	if err != nil || course == nil {
		return nil, nil, err
	}
	files, err := scanCourseFiles(results.Query())
	if err != nil {
		return nil, nil, err
	}
	return course, files, results.Close()
}

func scanCourse(row pgx.Row) (*v1.CourseInList, error) {
	var course v1.CourseInList
	if err := row.Scan(&course.Name, &course.Tag); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &course, nil
}

func scanCourseFiles(rows pgx.Rows, err error) ([]v1.File, error) {
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	files := make([]v1.File, 0)
	for rows.Next() {
		var file v1.File
		if err := rows.Scan(
			&file.ID,
			&file.Name,
			&file.Type,
			&file.Size,
			&file.DownloadCount,
			&file.CreatedAt,
		); err != nil {
			return nil, err
		}
		files = append(files, file)
	}
	return files, rows.Err()
}

func (db *CourseDB) GetCourseFileBlobName(ctx context.Context, id string) (*string, error) {
	var blobName string

	err := db.Db.Pool.QueryRow(ctx, `SELECT blob_name FROM course.file WHERE id = $1 AND visible`, id).Scan(&blobName)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}

	return &blobName, nil
}

func (db *CourseDB) IncrementCourseFileDownloadCount(ctx context.Context, id string) error {
	ct, err := db.Db.Pool.Exec(ctx, `UPDATE course.file SET download_count = download_count + 1 WHERE id = $1`, id)

	if err != nil {
		return err
	}

	if ct.RowsAffected() == 0 {
		return fmt.Errorf("no course file found with id %s", id)
	}

	return nil
}

func (db *CourseDB) GetCourseFileForPreview(ctx context.Context, id string) (*model.CourseFile, error) {
	var file model.CourseFile
	err := db.Db.Pool.QueryRow(ctx, `SELECT blob_name, name, type FROM course.file WHERE id = $1 AND visible`, id).
		Scan(&file.BlobName, &file.Name, &file.Type)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &file, nil
}

func (db *CourseDB) GetAccessToken(ctx context.Context, ipAddress string) (*model.FileAccessToken, error) {
	var accessToken model.FileAccessToken

	err := db.Db.Pool.QueryRow(ctx, `SELECT 
    client_address, query_params, expires_on, created_at 
FROM course.access_token 
WHERE client_address = $1`, ipAddress).Scan(&accessToken.ClientAddress, &accessToken.QueryParams, &accessToken.ExpiresOn, &accessToken.CreatedAt)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}

	return &accessToken, nil
}

func (db *CourseDB) InsertAccessToken(ctx context.Context, accessToken *model.FileAccessToken) error {
	_, err := db.Db.Pool.Exec(ctx, `INSERT INTO 
    course.access_token (client_address, query_params, expires_on, created_at) VALUES ($1, $2, $3, $4)`,
		accessToken.ClientAddress, accessToken.QueryParams, accessToken.ExpiresOn, accessToken.CreatedAt)

	return err
}

func (db *CourseDB) UpdateAccessToken(ctx context.Context, accessToken *model.FileAccessToken) error {
	_, err := db.Db.Pool.Exec(ctx, `UPDATE course.access_token SET query_params = $1, expires_on = $2 WHERE client_address = $3`,
		accessToken.QueryParams, accessToken.ExpiresOn, accessToken.ClientAddress)

	return err
}

func (db *CourseDB) InsertCourseFile(ctx context.Context, file *model.CourseFile) error {
	_, err := db.Db.Pool.Exec(ctx, `INSERT INTO 
	course.file (id, course_tag, name, type, size, blob_name, user_id, session_id, ip_address, user_agent, ip_checked)
	VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULLIF($9, '')::inet, $10, true)`,
		file.ID, file.CourseTag, file.Name, file.Type, file.Size, file.BlobName, file.UserId, file.SessionId,
		file.Sender.IPAddress, file.Sender.UserAgent)

	return err
}
