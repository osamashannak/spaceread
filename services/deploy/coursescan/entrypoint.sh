#!/bin/sh
# Update the virus signatures, start ClamAV, scan pending files once and exit.
set -eu

# The scanner refuses to run on signatures older than a week, so a failed
# update is only fatal once the bundled ones are too old.
freshclam --foreground --stdout || echo "freshclam failed; using existing signatures" >&2

clamd --config-file=/app/clamd.conf &
clamd_pid=$!

tries=0
until [ -S /tmp/clamd.sock ]; do
    tries=$((tries + 1))
    if [ "$tries" -gt 180 ] || ! kill -0 "$clamd_pid" 2>/dev/null; then
        echo "clamd did not start" >&2
        exit 1
    fi
    sleep 1
done

exec /app/coursescan
