package database

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

var (
	// ErrTooManyPasswordResets means that all the links someone may have at a time are still valid.
	ErrTooManyPasswordResets = errors.New("too many password resets")
	// ErrPasswordResetInvalid means that a link expired, was used, or never existed.
	ErrPasswordResetInvalid = errors.New("invalid password reset")
)

// CreatePasswordReset saves a link for the active account with this email, and returns nil if there is none.
func (db *DB) CreatePasswordReset(ctx context.Context, email, tokenHash string, lifetime time.Duration, limit int) (*AccountUser, error) {
	var user AccountUser
	err := pgx.BeginFunc(ctx, db.Pool, func(tx pgx.Tx) error {
		// The lock makes requests sent at the same time count each other.
		err := tx.QueryRow(ctx, `
			SELECT id, username, primary_email, role, status
			FROM account."user"
			WHERE lower(primary_email) = lower($1) AND status = 'active'
			FOR NO KEY UPDATE`, email).Scan(&user.ID, &user.Username, &user.PrimaryEmail, &user.Role, &user.Status)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM account.password_reset WHERE user_id = $1 AND expires_at <= now()`, user.ID); err != nil {
			return err
		}
		var valid int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM account.password_reset WHERE user_id = $1`, user.ID).Scan(&valid); err != nil {
			return err
		}
		if valid >= limit {
			return ErrTooManyPasswordResets
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO account.password_reset (token_hash, user_id, expires_at)
			VALUES ($1, $2, now() + $3::double precision * interval '1 second')`, tokenHash, user.ID, lifetime.Seconds())
		return err
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &user, nil
}

// DeletePasswordReset is for a link that couldn't be sent.
func (db *DB) DeletePasswordReset(ctx context.Context, tokenHash string) error {
	_, err := db.Pool.Exec(ctx, `DELETE FROM account.password_reset WHERE token_hash = $1`, tokenHash)
	return err
}

// ResetPassword sets the password of whoever the link was sent to and ends all their logins, in case someone
// else knew the old one. An account that only had Google gets a password, with identityID. The link proves that
// the email is theirs. What was posted from the account stays, because nearly always they posted it themselves.
func (db *DB) ResetPassword(ctx context.Context, tokenHash, passwordHash string, identityID int64) (*AccountUser, error) {
	var user AccountUser
	err := pgx.BeginFunc(ctx, db.Pool, func(tx pgx.Tx) error {
		// Using one link ends the others too. When it is sent twice, the second one waits here and finds nothing.
		err := tx.QueryRow(ctx, `
			WITH used AS (
				DELETE FROM account.password_reset
				WHERE user_id = (SELECT user_id FROM account.password_reset WHERE token_hash = $1 AND expires_at > now())
				RETURNING user_id
			)
			SELECT id, username, primary_email, role, status
			FROM account."user"
			WHERE id IN (SELECT user_id FROM used) AND status = 'active'`, tokenHash).
			Scan(&user.ID, &user.Username, &user.PrimaryEmail, &user.Role, &user.Status)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrPasswordResetInvalid
		}
		if err != nil {
			return err
		}

		// The password has to change before the logins end, like in removeUnverifiedPassword.
		tag, err := tx.Exec(ctx, `
			UPDATE account.identity
			SET password_hash = $2, email_verified = true, sign_in_attempts = 0, sign_in_attempts_since = NULL
			WHERE user_id = $1 AND provider = 'password'`, user.ID, passwordHash)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			if _, err := tx.Exec(ctx, `
				INSERT INTO account.identity (id, user_id, provider, provider_subject, email, password_hash, email_verified)
				VALUES ($1, $2, 'password', $3, $3, $4, true)`, identityID, user.ID, user.PrimaryEmail, passwordHash); err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, `
			UPDATE account.login_session
			SET revoked_at = now()
			WHERE user_id = $1 AND revoked_at IS NULL`, user.ID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return &user, nil
}
