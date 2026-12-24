package database

import (
	"context"
	"fmt"
	"strconv"
	"strings"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// containsPattern matches text with every word of value in the same order.
func containsPattern(value string) string {
	return "%" + strings.Join(strings.Fields(likeEscaper.Replace(value)), "%") + "%"
}

// Search finds things by name, text or ID, a few of each kind.
func (db *AdminDB) Search(ctx context.Context, query string) ([]v1.AdminSearchResult, error) {
	results := []v1.AdminSearchResult{}
	add := func(sql string, args ...any) error {
		rows, err := db.db.Pool.Query(ctx, sql, args...)
		if err != nil {
			return fmt.Errorf("search: %w", err)
		}
		defer rows.Close()
		for rows.Next() {
			var result v1.AdminSearchResult
			if err := rows.Scan(&result.Kind, &result.ID, &result.Title, &result.Subtitle, &result.Hidden); err != nil {
				return fmt.Errorf("search: %w", err)
			}
			results = append(results, result)
		}
		return rows.Err()
	}

	if id, err := strconv.ParseInt(query, 10, 64); err == nil && id > 0 {
		if err := add(`
			SELECT 'review', r.id::text, COALESCE(p.name, r.professor_email), left(r.content, 160), NOT r.visible
			FROM professor.review r LEFT JOIN professor.professor p ON p.email = r.professor_email WHERE r.id = $1
			UNION ALL
			SELECT 'reply', rr.id::text, 'Reply', left(rr.content, 160), NOT rr.visible FROM professor.review_reply rr WHERE rr.id = $1
			UNION ALL
			SELECT 'course_file', f.id::text, f.name, f.course_tag, NOT f.visible FROM course.file f WHERE f.id = $1
			UNION ALL
			SELECT 'professor_request', pr.id::text, pr.professor_name, pr.university, false FROM professor.professor_request pr WHERE pr.id = $1
			UNION ALL
			SELECT 'user', u.id::text, u.username, u.primary_email, false FROM account."user" u WHERE u.id = $1
			UNION ALL
			SELECT 'session', s.id::text, 'Session', COALESCE(s.user_agent, ''), false FROM account.session s WHERE s.id = $1`, id); err != nil {
			return nil, err
		}
	}

	pattern := containsPattern(query)
	startsWith := strings.TrimPrefix(pattern, "%")
	// Course codes are stored without a space, but people type "MATH 101".
	tag := "%" + strings.Join(strings.Fields(likeEscaper.Replace(query)), "") + "%"
	if err := add(`
		(SELECT 'professor', p.email, p.name, concat_ws(' · ', p.university, NULLIF(p.college, '')), NOT p.visible
			FROM professor.professor p
			WHERE p.name ILIKE $1 OR p.email ILIKE $1 OR array_to_string(COALESCE(p.aliases, '{}'), ' ') ILIKE $1
			ORDER BY p.name ILIKE $2 DESC, p.views DESC, p.email LIMIT 6)
		UNION ALL
		(SELECT 'course', c.tag, c.tag, c.name, false
			FROM course.course c
			WHERE c.tag ILIKE $3 OR c.name ILIKE $1
			ORDER BY c.tag ILIKE $2 DESC, c.views DESC, c.tag LIMIT 5)
		UNION ALL
		(SELECT 'course_file', f.id::text, f.name, f.course_tag, NOT f.visible
			FROM course.file f
			WHERE f.name ILIKE $1
			ORDER BY f.download_count DESC, f.id DESC LIMIT 5)
		UNION ALL
		(SELECT 'professor_request', pr.id::text, pr.professor_name, pr.university, false
			FROM professor.professor_request pr
			WHERE pr.status = 'pending' AND (pr.professor_name ILIKE $1 OR pr.professor_email ILIKE $1)
			ORDER BY pr.created_at DESC LIMIT 4)
		UNION ALL
		(SELECT 'user', u.id::text, u.username, u.primary_email, false
			FROM account."user" u
			WHERE u.username ILIKE $1 OR u.primary_email ILIKE $1
			ORDER BY u.id LIMIT 4)`, pattern, startsWith, tag); err != nil {
		return nil, err
	}

	// Shorter text matches too much, and can't use the index on review text.
	if len([]rune(query)) >= 3 {
		if err := add(`
			SELECT 'review', r.id::text, COALESCE(p.name, r.professor_email), left(r.content, 160), NOT r.visible
			FROM professor.review r LEFT JOIN professor.professor p ON p.email = r.professor_email
			WHERE r.deleted_at IS NULL AND r.content ILIKE $1
			ORDER BY r.created_at DESC, r.id DESC LIMIT 5`, pattern); err != nil {
			return nil, err
		}
	}
	return results, nil
}
