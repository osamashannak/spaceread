package database

import (
	"context"
	"errors"
	"fmt"
	"strconv"

	"github.com/jackc/pgx/v5"
)

// ErrAdminAccount means the account can't be erased, because it belongs to an admin.
var ErrAdminAccount = errors.New("admin accounts can't be erased")

// EraseUser deletes an account for a student who asked for it. What they posted stays, without the
// account. Sign-ins, identities, password resets and notifications are deleted with it.
func (db *AdminDB) EraseUser(ctx context.Context, userID int64, actorUserID *int64) error {
	return pgx.BeginFunc(ctx, db.db.Pool, func(tx pgx.Tx) error {
		var role string
		err := tx.QueryRow(ctx, `SELECT role FROM account."user" WHERE id = $1 FOR UPDATE`, userID).Scan(&role)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if role == "admin" {
			return ErrAdminAccount
		}

		// Nothing links these to the account in the database. The others are cleared when it is deleted.
		for _, table := range []string{
			"professor.review",
			"professor.review_reply",
			"professor.review_rating",
			"professor.reply_like",
			"professor.reply_name",
		} {
			if _, err := tx.Exec(ctx, `UPDATE `+table+` SET user_id = NULL WHERE user_id = $1`, userID); err != nil {
				return fmt.Errorf("%s: %w", table, err)
			}
		}
		if _, err := tx.Exec(ctx, `DELETE FROM account."user" WHERE id = $1`, userID); err != nil {
			return err
		}
		return insertActionLog(ctx, tx, actionLogInput{
			ActorUserID: actorUserID,
			TargetType:  "account",
			TargetID:    strconv.FormatInt(userID, 10),
			Action:      "delete",
		})
	})
}
