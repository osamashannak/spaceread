package account

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"html/template"
	"net/http"
	"strings"
	"time"

	accountdb "github.com/osamashannak/uaeu-space/services/internal/account/database"
	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
	"github.com/osamashannak/uaeu-space/services/pkg/authutil"
	"github.com/osamashannak/uaeu-space/services/pkg/jsonutil"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

const (
	passwordResetLifetime = time.Hour
	maxPasswordResets     = 3 // valid at a time, so also the most emails someone gets in an hour
)

// ForgotPassword emails a link to set a new password. It says the same whether or not the email has an account.
func (s *Server) ForgotPassword() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		logger := logging.FromContext(ctx)

		var request v1.ForgotPasswordRequest
		code, err := jsonutil.Unmarshal(w, r, &request)
		if err != nil {
			jsonutil.MarshalResponse(w, code, v1.ErrorResponse{Message: err.Error(), Error: code})
			return
		}
		email := normalizeEmail(request.Email)
		if err := validateEmail(email); err != nil {
			jsonutil.MarshalResponse(w, http.StatusBadRequest, v1.ErrorResponse{Message: err.Error(), Error: http.StatusBadRequest})
			return
		}

		token, err := authutil.GenerateOpaqueToken()
		if err != nil {
			logger.Errorf("failed to generate password reset token: %v", err)
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, serverError())
			return
		}
		tokenHash, err := authutil.HashToken(token)
		if err != nil {
			logger.Errorf("failed to hash password reset token: %v", err)
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, serverError())
			return
		}

		user, err := s.db.CreatePasswordReset(ctx, email, tokenHash, passwordResetLifetime, maxPasswordResets)
		if errors.Is(err, accountdb.ErrTooManyPasswordResets) {
			jsonutil.MarshalResponse(w, http.StatusTooManyRequests, v1.ErrorResponse{
				Message: "too many password reset emails. please try again later.",
				Error:   http.StatusTooManyRequests,
			})
			return
		}
		if err != nil {
			logger.Errorf("failed to create password reset: %v", err)
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, serverError())
			return
		}

		if user != nil {
			if err := s.sendPasswordReset(ctx, user, token); err != nil {
				logger.Errorf("failed to send password reset to user %d: %v", user.ID, err)
				if err := s.db.DeletePasswordReset(context.WithoutCancel(ctx), tokenHash); err != nil {
					logger.Errorf("failed to delete unsent password reset: %v", err)
				}
				jsonutil.MarshalResponse(w, http.StatusInternalServerError, serverError())
				return
			}
		}
		jsonutil.MarshalResponse(w, http.StatusOK, v1.SuccessResponse{
			Success: true,
			Message: "if this email has an account, a link was sent to it",
		})
	})
}

// ResetPassword sets a new password with an emailed link, and signs in with it.
func (s *Server) ResetPassword() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		logger := logging.FromContext(ctx)

		profile, ok := s.gateway.GetProfile(ctx)
		if !ok || profile.SessionId == 0 {
			jsonutil.MarshalResponse(w, http.StatusUnauthorized, v1.ErrorResponse{
				Message: "session missing",
				Error:   http.StatusUnauthorized,
			})
			return
		}

		var request v1.ResetPasswordRequest
		code, err := jsonutil.Unmarshal(w, r, &request)
		if err != nil {
			jsonutil.MarshalResponse(w, code, v1.ErrorResponse{Message: err.Error(), Error: code})
			return
		}
		if err := validatePassword(request.Password); err != nil {
			jsonutil.MarshalResponse(w, http.StatusBadRequest, v1.ErrorResponse{Message: err.Error(), Error: http.StatusBadRequest})
			return
		}
		tokenHash, err := authutil.HashToken(request.Token)
		if err != nil {
			jsonutil.MarshalResponse(w, http.StatusBadRequest, v1.ErrorResponse{Message: "token is required", Error: http.StatusBadRequest})
			return
		}

		passwordHash, err := authutil.HashPassword(request.Password, s.config.PasswordPepper)
		if err != nil {
			logger.Errorf("failed to hash password: %v", err)
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, serverError())
			return
		}
		user, err := s.db.ResetPassword(ctx, tokenHash, passwordHash, int64(s.generator.Next()))
		if errors.Is(err, accountdb.ErrPasswordResetInvalid) {
			jsonutil.MarshalResponse(w, http.StatusGone, v1.ErrorResponse{
				Message: "this link has expired or was already used",
				Error:   http.StatusGone,
			})
			return
		}
		if err != nil {
			logger.Errorf("failed to reset password: %v", err)
			jsonutil.MarshalResponse(w, http.StatusInternalServerError, serverError())
			return
		}
		s.finishLogin(w, r, profile, user, passwordHash)
	})
}

func (s *Server) sendPasswordReset(ctx context.Context, user *accountdb.AccountUser, token string) error {
	// Browsers don't send the part after the # to any server, so the token stays out of logs.
	link := strings.TrimRight(s.config.SiteURL, "/") + "/reset-password#token=" + token

	var html bytes.Buffer
	if err := passwordResetEmail.Execute(&html, map[string]string{"Username": user.Username, "Link": link}); err != nil {
		return err
	}
	text := fmt.Sprintf(`Set a new password

We got a request to reset the password of your SpaceRead account, %s. This link works once, for one hour:

%s

If you didn't ask for this, you can ignore this email. Your password stays the same.
`, user.Username, link)
	return s.mailer.Send(ctx, user.PrimaryEmail, "Set a new SpaceRead password", strings.TrimSpace(html.String()), text)
}

var passwordResetEmail = template.Must(template.New("password reset").Parse(`
<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f7f9f9;font-family:Arial,sans-serif;color:#16232b">
<div style="max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e0e0e0;border-radius:8px">
<h1 style="margin:0 0 16px;font-size:20px">Set a new password</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.5">We got a request to reset the password of your SpaceRead account, <strong>{{.Username}}</strong>. This link works once, for one hour.</p>
<p style="margin:0 0 24px"><a href="{{.Link}}" style="display:inline-block;padding:12px 20px;background:#0478b3;border-radius:6px;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none">Set a new password</a></p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#536471">If you didn't ask for this, you can ignore this email. Your password stays the same.</p>
</div>
</body>
</html>`))

// LogMailer writes emails to the log, for development.
type LogMailer struct{}

func (LogMailer) Send(ctx context.Context, to, subject, _, text string) error {
	logging.FromContext(ctx).Infof("email to %s: %s\n%s", to, subject, text)
	return nil
}
