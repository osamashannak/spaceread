#!/usr/bin/env bash
# Uploads the generated per-page HTML, robots.txt and sitemap.xml from dist/ to the
# main site bucket. CloudFront's origin path is /www, so www/professor/<email> answers
# https://spaceread.net/professor/<email>. Used by the deploy and the daily refresh.
# Run from web-client/ after `npm run sitemap:generate`. Does not upload index.html.
set -euo pipefail

BUCKET="${SITE_BUCKET:-spaceread.net}"
ROOT="s3://${BUCKET}/www"
HTML_CACHE="private, no-cache, s-maxage=0, max-age=0, must-revalidate, no-store"
HTML_EXPIRES="Tue, 31 Mar 1981 09:00:00 GMT"
HTML_TYPE="text/html; charset=utf-8"
DISCOVERY_CACHE="public, max-age=0, s-maxage=0, must-revalidate"

for required in dist/pages/professor dist/pages/course dist/pages/routes dist/robots.txt dist/sitemap.xml; do
  if [ ! -e "$required" ]; then
    echo "Missing $required; run npm run sitemap:generate after the build first." >&2
    exit 1
  fi
done

# There are thousands of small pages and the bucket is far from GitHub's runners, so the
# default of about 10 connections spent minutes waiting on the network. The CLI's CRT client
# opens more of them (up to 128) as target_bandwidth goes up. It has to be asked for: the
# default client ignores that setting. This goes in a copy of the config, so running the
# script locally doesn't change ~/.aws/config.
aws_config=$(mktemp)
trap 'rm -f "$aws_config"' EXIT
cat "${AWS_CONFIG_FILE:-$HOME/.aws/config}" > "$aws_config" 2>/dev/null || true
export AWS_CONFIG_FILE="$aws_config"
aws configure set s3.preferred_transfer_client crt
aws configure set s3.target_bandwidth 50Gb/s

# --delete removes pages for professors and courses that left the catalog. Refuse to
# publish a set much smaller than the live one (for example an API returning an
# empty list), unless ALLOW_PAGE_DROP=1.
for section in professor course; do
  new_count=$(find "dist/pages/${section}" -type f | wc -l)
  # `aws s3 ls` exits 1 when nothing is there yet (the first publish).
  live_count=$( (aws s3 ls "${ROOT}/${section}/" || true) | wc -l)
  if [ "${ALLOW_PAGE_DROP:-0}" != "1" ] && [ $((new_count * 10)) -lt $((live_count * 9)) ]; then
    echo "Refusing to publish ${new_count} ${section} pages over ${live_count} live ones (more than 10% fewer). Set ALLOW_PAGE_DROP=1 to override." >&2
    exit 1
  fi
  echo "Publishing ${new_count} ${section} pages (${live_count} live before)."
  aws s3 sync "dist/pages/${section}" "${ROOT}/${section}" \
    --delete --only-show-errors \
    --content-type "$HTML_TYPE" \
    --cache-control "$HTML_CACHE" \
    --expires "$HTML_EXPIRES"
done

# Directory and app routes. Locally they live under routes/ because a file cannot share
# its name with the professor/ and course/ directories; in S3 they sit beside them.
aws s3 cp dist/pages/routes "$ROOT" --recursive --only-show-errors \
  --content-type "$HTML_TYPE" \
  --cache-control "$HTML_CACHE" \
  --expires "$HTML_EXPIRES"

aws s3 cp dist/robots.txt "${ROOT}/robots.txt" --only-show-errors \
  --cache-control "$DISCOVERY_CACHE" \
  --content-type "text/plain; charset=utf-8"
aws s3 cp dist/sitemap.xml "${ROOT}/sitemap.xml" --only-show-errors \
  --cache-control "$DISCOVERY_CACHE" \
  --content-type "application/xml; charset=utf-8"
