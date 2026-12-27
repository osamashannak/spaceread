package database

import (
	"fmt"

	v1 "github.com/osamashannak/uaeu-space/services/internal/api/v1"
)

// senderColumns selects where a submission came from, for senderTargets. The query has to join the
// account.session of the visitor as the given session.
func senderColumns(submission, session string) string {
	return fmt.Sprintf(`
			COALESCE(%[1]s.ip_address, %[2]s.ip_address)::text,
			CASE WHEN %[1]s.ip_address IS NOT NULL THEN 'submission' WHEN %[2]s.ip_address IS NOT NULL THEN 'first_visit' END,
			CASE WHEN %[1]s.ip_address IS NOT NULL THEN %[1]s.ip_checked ELSE COALESCE(%[2]s.ip_checked, false) END,
			COALESCE(%[1]s.user_agent, %[2]s.user_agent),
			CASE WHEN %[1]s.user_agent IS NOT NULL THEN 'submission' WHEN %[2]s.user_agent IS NOT NULL THEN 'first_visit' END`,
		submission, session)
}

func senderTargets(sender *v1.AdminSender) []any {
	return []any{&sender.IPAddress, &sender.IPFrom, &sender.IPChecked, &sender.UserAgent, &sender.UserAgentFrom}
}

// sentFrom matches what was sent from the address $1. Older submissions have no address of their own,
// so they match by the one of the visitor's first visit.
func sentFrom(submission string) string {
	return fmt.Sprintf(`(%[1]s.ip_address = $1::inet OR (%[1]s.ip_address IS NULL
			AND %[1]s.session_id IN (SELECT id FROM account.session WHERE ip_address = $1::inet)))`, submission)
}
