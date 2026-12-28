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
	site := strings.TrimRight(s.config.SiteURL, "/")
	// Browsers don't send the part after the # to any server, so the token stays out of logs.
	link := site + "/reset-password#token=" + token

	var html bytes.Buffer
	if err := passwordResetEmail.Execute(&html, map[string]string{"Site": site, "Username": user.Username, "Link": link}); err != nil {
		return err
	}
	text := fmt.Sprintf(`Set a new password

Hi %s, open this link to choose a new password for your SpaceRead account:

%s

It works once, for one hour. Your new password signs you out everywhere else.

Didn't ask for this? You can ignore this email. Your password stays the same.

SpaceRead
%s
`, user.Username, link, site)
	return s.mailer.Send(ctx, user.PrimaryEmail, "Set a new SpaceRead password", strings.TrimSpace(html.String()), text)
}

// Tables and inline styles, because that's all that Outlook and Gmail agree on. Many people see it without the logo
// at first, so the name beside it is text.
var passwordResetEmail = template.Must(template.New("password reset").Parse(`
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light">
<title>Set a new SpaceRead password</title>
</head>
<body style="margin:0;padding:0;background:#ffffff">
<div style="display:none;max-height:0;overflow:hidden">The link works once, for one hour.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff">
<tr><td align="center" style="padding:28px 16px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;text-align:left">
<tr><td style="padding:0 24px 18px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<a href="{{.Site}}" style="color:#049ae5;font-size:21px;font-weight:800;letter-spacing:-0.5px;line-height:32px;text-decoration:none"><img src="{{.Site}}/logo192.png" width="30" height="30" alt="" style="border:0;margin-right:9px;vertical-align:middle"><span style="vertical-align:middle">SpaceRead</span></a>
</td></tr>
<tr><td bgcolor="#eaf6fd" style="border-radius:22px;padding:28px 24px;color:#0f1419;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<h1 style="margin:0;font-size:28px;font-weight:800;letter-spacing:-0.7px;line-height:34px">Set a new password</h1>
<p style="margin:10px 0 22px;font-size:16px;line-height:24px;color:#3f4c5a">Hi <strong style="color:#0f1419">{{.Username}}</strong>, use this button to choose a new password for your SpaceRead account.</p>
<table role="presentation" cellpadding="0" cellspacing="0">
<tr><td bgcolor="#0470a8" style="border-radius:24px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"><a href="{{.Link}}" style="display:inline-block;padding:13px 26px;color:#ffffff;font-size:16px;font-weight:600;line-height:22px;text-decoration:none">Set a new password</a></td></tr>
</table>
</td></tr>
<tr><td style="padding:24px 24px 0;font-size:14px;line-height:21px;color:#536471;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<p style="margin:0">The link works once, for one hour. Your new password signs you out everywhere else.</p>
<p style="margin:14px 0 0"><strong style="color:#0f1419">Didn't ask for this?</strong> You can ignore this email. Your password stays the same.</p>
<p style="margin:14px 0 0">Button not working? Copy this link into your browser:<br><a href="{{.Link}}" style="color:#0470a8;word-break:break-all">{{.Link}}</a></p>
<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #dfe5ea;font-size:13px;line-height:20px">SpaceRead · Not affiliated with any university</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`))

// LogMailer writes emails to the log, for development.
type LogMailer struct{}

func (LogMailer) Send(ctx context.Context, to, subject, _, text string) error {
	logging.FromContext(ctx).Infof("email to %s: %s\n%s", to, subject, text)
	return nil
}
