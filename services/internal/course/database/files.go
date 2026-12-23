package database

import (
	"context"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

// GetCoursesWithFiles returns every course that has files, those with the most first.
func (db *CourseDB) GetCoursesWithFiles(ctx context.Context) ([]v1.CourseFileCount, error) {
	return db.courseFileCounts(ctx, `
		SELECT c.tag, c.name, COUNT(*)
		FROM course.file f
		JOIN course.course c ON c.tag = f.course_tag
		WHERE f.visible
		GROUP BY c.tag, c.name
		ORDER BY COUNT(*) DESC, c.tag`)
}

// GetMostDownloadedCourses returns the courses whose files were downloaded the most in the last seven days.
func (db *CourseDB) GetMostDownloadedCourses(ctx context.Context) ([]v1.CourseFileCount, error) {
	return db.courseFileCounts(ctx, `
		WITH downloads AS (
			SELECT target, SUM(count) AS total
			FROM analytics.daily_count
			WHERE kind = 'file_download' AND day > (NOW() AT TIME ZONE 'Asia/Dubai')::date - 7
			GROUP BY target
		)
		SELECT c.tag, c.name, COUNT(*)
		FROM course.file f
		JOIN course.course c ON c.tag = f.course_tag
		LEFT JOIN downloads d ON d.target = f.id::text
		WHERE f.visible
		GROUP BY c.tag, c.name
		HAVING SUM(d.total) > 0
		ORDER BY SUM(d.total) DESC, c.tag
		LIMIT 5`)
}

func (db *CourseDB) courseFileCounts(ctx context.Context, query string) ([]v1.CourseFileCount, error) {
	rows, err := db.Db.Pool.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	courses := make([]v1.CourseFileCount, 0)
	for rows.Next() {
		var course v1.CourseFileCount
		if err := rows.Scan(&course.Tag, &course.Name, &course.Files); err != nil {
			return nil, err
		}
		courses = append(courses, course)
	}
	return courses, rows.Err()
}
