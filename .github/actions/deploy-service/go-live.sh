#!/usr/bin/env bash
# Checks that the newest version of a service answers like it should. If it doesn't,
# visitors get the previous version again and the deploy fails.
#
# Needs SERVICE, PREVIOUS (the version to go back to), PROJECT_ID and REGION.
set -euo pipefail

body=$(mktemp)

# load <expected status> <address> [curl options] keeps the answer in $body. It only prints
# the address, because anyone can read these logs and the options can name a professor.
load() {
  local expected=$1 address=$2 status
  shift 2
  # The link in the user agent makes the services treat this as a crawler, so it doesn't
  # get a session. The cookie isn't a real sign-in. It makes them look for one.
  status=$(curl --silent --compressed --max-time 10 --output "$body" --write-out '%{http_code}' \
    --user-agent 'SpaceRead-deploy-check (+https://github.com/osamashannak/spaceread)' \
    --cookie 'aid=deploy-check' "$@" "https://$address") || true
  if [ "$status" != "$expected" ]; then
    echo "$address answered $status instead of $expected."
    return 1
  fi
}

# first <field> prints a field of the first entry in the last answer.
first() {
  jq --exit-status --raw-output ".[0].$1" "$body" 2> /dev/null || {
    echo "There is no $1 in the last answer." >&2
    return 1
  }
}

check_once() {
  local api value
  case $SERVICE in
    spaceread-course)
      api='course.api.spaceread.net'
      load 200 "$api/course/list" &&
        value=$(first tag) &&
        load 200 "$api/course" --get --data-urlencode "tag=$value" &&
        load 200 "$api/course/files/popular"
      ;;
    spaceread-prof)
      api='professor.api.spaceread.net'
      load 200 "$api/professor/all" &&
        value=$(first email) &&
        load 200 "$api/professor" --get --data-urlencode "email=$value" &&
        load 200 "$api/professor/popular" --get --data-urlencode 'university=United Arab Emirates University'
      ;;
    spaceread-account)
      load 200 'auth.api.spaceread.net/gate/account/settings'
      ;;
    spaceread-admin)
      # Everything needs a sign-in, so this only shows that it can look for one.
      load 401 'admin.api.spaceread.net/overview'
      ;;
    *)
      echo "Add what to check for $SERVICE to go-live.sh."
      return 1
      ;;
  esac
}

# The switch to another version takes a moment, so one good answer isn't enough.
check() {
  local good=0 bad=0
  while true; do
    if check_once; then
      good=$((good + 1))
      [ "$good" -lt 3 ] || return 0
    else
      good=0
      bad=$((bad + 1))
      [ "$bad" -lt 3 ] || return 1
    fi
    sleep 3
  done
}

send_visitors() {
  gcloud run services update-traffic "$SERVICE" --project "$PROJECT_ID" --region "$REGION" "$@"
}

# After going back to a previous version, Cloud Run stays on it until it's told otherwise.
send_visitors --to-latest

if check; then
  echo 'The new version works.'
  exit 0
fi

echo "::error::The new version of $SERVICE doesn't answer like it should. Going back to $PREVIOUS."
send_visitors --to-revisions "$PREVIOUS=100"

if check; then
  echo 'The previous version works. Visitors get it until the next deploy that works.'
else
  echo "::error::$PREVIOUS doesn't answer like it should either, so something else may be broken, like the database."
fi
exit 1
