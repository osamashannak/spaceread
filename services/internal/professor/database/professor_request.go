package database

import (
	"context"

	"github.com/osamashannak/uaeu-space/services/internal/professor/model"
)

func (db *ProfessorDB) InsertProfessorRequest(ctx context.Context, request model.ProfessorRequest) error {
	_, err := db.Db.Pool.Exec(ctx, `
		INSERT INTO professor.professor_request (
			id,
			professor_name,
			professor_email,
			university,
			college,
			session_id,
			user_id,
			ip_address,
			user_agent,
			ip_checked
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, NULLIF($8, '')::inet, $9, true)`,
		request.ID,
		request.ProfessorName,
		request.ProfessorEmail,
		request.University,
		request.College,
		request.SessionId,
		request.UserId,
		request.Sender.IPAddress,
		request.Sender.UserAgent,
	)

	return err
}
