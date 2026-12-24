# Contributing

Thanks for helping improve SpaceRead. This repo contains the React web client and Go backend services for the student resource and professor review platform.

## Project Layout

- `web-client/`: Vite, React, TypeScript, Sass frontend.
- `services/`: Go backend services.
- `services/cmd/course`: course API entrypoint.
- `services/cmd/professor`: professor API entrypoint.
- `services/migrations/`: versioned database migrations.

## Local Setup

Use the versions expected by the project:

- Node.js `22.18.0`
- npm `10.7.0` or newer
- Go `1.23.x`

Install frontend dependencies from `web-client/`:

```powershell
cd web-client
npm install
```

Download backend dependencies from `services/`:

```powershell
cd services
go mod download
```

Environment files are required for most runtime flows. Do not commit real production secrets. Prefer local-only values for development and rotate any token that is accidentally shared.

## Docker Compose Workflow

The root `docker-compose.yaml` starts a disposable local stack:

```powershell
docker compose up --build
```

It exposes:

- Web client: `http://localhost:5173`
- Admin client: `http://localhost:5174`
- Course API: `http://localhost:8081`
- Professor API: `http://localhost:8082`
- Account API: `http://localhost:8083`
- Admin API: `http://localhost:8084`
- Postgres: `localhost:5432`

Compose runs the database migrations before starting the APIs. The default database credentials are local-only: database `spaceread`, user `spaceread`, password `spaceread`.

The professor service uses `RECAPTCHA_BYPASS=true` in Compose so it can boot without Google Cloud credentials. This is for local development only. Uploads, translation, email delivery, and other third-party integrations still need real provider credentials if you want to exercise those paths.

## Frontend Workflow

Run the dev server:

```powershell
cd web-client
npm run dev
```

Before opening a PR or merging a frontend change, run:

```powershell
cd web-client
npm run lint
npm run build
```

While working on a change, `npm run build:quick` checks that it builds in less than half the time. It leaves out the bundles for old browsers, so never deploy its output.

If the global npm shim is broken on Windows, the repo-local binaries can still verify the app:

```powershell
cd web-client
.\node_modules\.bin\tsc.cmd
.\node_modules\.bin\vite.cmd build
```

### Checking a page in a browser

`tools/browser/run.sh` runs a Puppeteer script in a container that already has Chromium, so there is nothing to install each time. It needs Podman or Docker.

```js
// check.mjs
import puppeteer from "puppeteer-core";

const browser = await puppeteer.launch({executablePath: process.env.CHROMIUM, args: ["--no-sandbox"]});
const page = await browser.newPage();
await page.goto("http://localhost:5173/professor");
await page.screenshot({path: "professor.png"});
await browser.close();
```

```sh
tools/browser/run.sh check.mjs
```

## Backend Workflow

Run backend checks from `services/`:

```powershell
cd services
go test ./...
```

Run a service locally after configuring its environment:

```powershell
cd services
go run ./cmd/professor
go run ./cmd/course
```

Use `gofmt` on changed Go files before submitting:

```powershell
gofmt -w path\to\file.go
```

## Course File Scanning

Uploaded course files start with `scan_status = 'pending'` and can't be approved until `services/cmd/coursescan` marks them `clean`. The command scans pending files once and exits, so it is meant to run on a schedule. It checks each file's structure, scans it with ClamAV and sends it to VirusTotal.

Build the image, which includes ClamAV, with:

```powershell
docker build -f services/Dockerfile.coursescan services
```

It needs about 4 GB of memory, the usual `DB_*`, `AZURE_STORAGE_*` and `MATERIALS_CONTAINER` variables, and `VIRUSTOTAL_API_KEY`. `SCAN_MAX_DURATION` (default `2h30m`) limits each run; unfinished files wait for the next one.

Two tests need real services and are skipped unless `TEST_DATABASE_URL` (a migrated, disposable database) or `TEST_CLAMD_ADDRESS` is set.

### Reports

Students can report a public file. Reported files move to the top of the admin queue, and a file is hidden automatically once people on three different network addresses have open reports on it. Any decision on the file closes its reports.

### Duplicates

Scanned files with the same contents in the same course are decided together on the Review files page. Approving leaves one copy public, rejecting takes down all of them, and undo restores every copy. If several copies were already public, the most downloaded one stays. A decision made in a file's details under All files covers only that upload.

The scanner applies earlier decisions to clean files with the same contents in the same course, and notes it in their history:

- A new copy of an approved file stays hidden as a duplicate.
- A new copy of a rejected file is rejected for the same reason. Only files with a saved reason count as rejected.
- When public files turn out to be identical, only the most downloaded one stays public.

### Previews

Word, PowerPoint and Excel files are shown on the Review files page as PDF copies. `services/cmd/filepreview` makes them with LibreOffice after a file passes the malware scan, and stores them in the `PREVIEWS_CONTAINER` blob container (default `previews`), which must not allow public access. Only the admin API reads it; students always download the original.

The command also lists content that is easy to miss: text that can't be seen or is too small to read, hidden slides and sheets, speaker notes, comments and deleted text. Text covered by a picture isn't detected. The review page adds links and PDF comments itself.

Press F or Ctrl+F on the Review files page to search inside a PDF or a PDF copy. The search runs in the browser and only reads text stored in the file, so it can't search scans, photos, or files whose fonts store the wrong letters. Test it with `npm run test:search` in `admin-client/`, which needs Node 22.18 or later.

It prepares files once and exits. Build it with `docker build -f services/Dockerfile.filepreview services`. It needs the `DB_*`, `AZURE_STORAGE_*` and `MATERIALS_CONTAINER` variables, about 2 GB of memory, and to start as root on Linux: LibreOffice and Poppler run as another user with no network and no secrets, and the command stops if it can't set that up. With Docker or Podman, add `--cap-add SYS_ADMIN`. Raise `filepreview.Version` to prepare every waiting file again.

With `OPENAI_API_KEY` set, the same command then scores every page's picture and text with OpenAI's free moderation endpoint, reading scans with Tesseract first. High scores become warnings on the review page; nothing is decided automatically. It misses a lot of abusive Arabic text. `CHECK_INTERVAL` (default `1s`) and `CHECK_MAX_REQUESTS` (default `2000`) leave most of the shared limit to professor reviews, and unfinished files wait for the next run. Raise `filepreview.CheckVersion` to check every waiting file again.

Tests that run the real programs are skipped unless `TEST_PREVIEW_PROGRAMS=1` is set.

### Weekly email

`services/cmd/filedigest` emails a summary of files that need a decision, and sends nothing when there are none. It runs weekly on Cloud Run and needs the `DB_*` variables plus:

- `DIGEST_EMAIL_TO`: who gets the email.
- `DIGEST_AWS_REGION`: the Amazon SES region.
- `DIGEST_AWS_ROLE_ARN`: an AWS role that trusts the job's Google service account and may only send email. No AWS keys are stored.

## Class Schedule Sync

`services/cmd/schedulesync` copies UAEU's undergraduate class schedule from the university's public class search into the `schedule` tables. It runs once and exits, and Cloud Run bills at least a minute for each run, so it only runs when it's useful:

- Once a day on a timer, which also finds new terms.
- When someone opens the schedule planner and the copy is more than three hours old, or one hour while many seats are changing. The course service starts the job named in `SCHEDULE_SYNC_JOB`, and at most one copy an hour.

Try it locally with:

```powershell
docker compose --profile schedule run --rm --build schedulesync
```

Each run replaces the sections and seat counts of every upcoming term. Registration rules (restrictions, prerequisites, corequisites and linked sections) need separate requests, so they are only fetched for new sections and once they are older than `SCHEDULE_DETAILS_MAX_AGE` (default `168h`, a week). The first run therefore takes several minutes and later ones are much shorter. `SCHEDULE_TERMS` limits the sync to certain term codes, like `202720` for Spring 2027, and `SCHEDULE_MAX_DURATION` (default `20m`) limits each run.

A term keeps its last good copy when the class search is down or returns an incomplete list. Set `TEST_DATABASE_URL` (a migrated, disposable database) to run the database test, or `BANNER_LIVE_TEST=1` to test against the real class search.

### Schedule planner

The planner at `/schedule` builds schedules in the browser, from the course service's `/schedule/courses` and `/schedule/sections` endpoints. `VITE_SCHEDULE_PLANNER` in the web client's `.env` files turns on the page and every link to it. It's off in production until launch.

Students follow the catalog of the year they started, so each year has its own file in `web-client/src/generated`. `degrees.json` is the current one. When UAEU publishes a new catalog, copy it to `degrees-<year>.json` and add that year in `web-client/src/lib/schedule/catalogs.ts`. Then update the current one and review the difference:

```powershell
cd web-client
npm run sync-degrees
npm run test:planner
```

Catalogs from before 2026 are only published as PDF files. `scripts/sync-old-degrees.mjs` explains how to read one again, including its minors. Both imports list any degree whose courses don't add up to its published credit hours.

To launch the planner:

1. Apply the `000028_schedule` migration.
2. Merge to `main`, which deploys the course service and creates the `spaceread-schedulesync` job. The planner stays hidden.
3. Give the job its `DB_*` variables, let the course service's account run it, run it once, and schedule it with `0 7 * * *` in the `Asia/Dubai` time zone.
4. Set `VITE_SCHEDULE_PLANNER=true` in `web-client/.env.production` and merge that. It opens `/schedule`, its links, and its entry in the sitemap.

## Database Migrations

Database migrations live in `services/migrations/` and are run through the Go helper in `services/cmd/migrate`.

For a local database, set either `DATABASE_URL` or the existing `DB_*` environment variables. Local Postgres usually needs `DB_SSLMODE=disable`.

Create a migration pair:

```powershell
cd services
go run ./cmd/migrate create add_review_indexes
```

Apply pending migrations:

```powershell
cd services
go run ./cmd/migrate up
```

Roll back one migration:

```powershell
cd services
go run ./cmd/migrate down 1
```

Check the current version:

```powershell
cd services
go run ./cmd/migrate version
```

The first migration is a baseline for the schema the code already expects. For an existing shared database that already has this schema, verify it first and mark the baseline as applied with:

```powershell
cd services
go run ./cmd/migrate force 1
```

Run the optional PostgreSQL migration regression tests from `services/`:

```powershell
$env:TEST_DATABASE_URL = 'postgres://spaceread:spaceread@localhost:5432/spaceread?sslmode=disable'
go test ./migrations -v
```

The test role needs `CREATEDB` permission. Tests create and remove a uniquely named database; they do not modify the database named in `TEST_DATABASE_URL`. These tests are skipped when the variable is unset.

After the baseline, every schema change should include an `.up.sql` file and a matching `.down.sql` file in the same PR as the code that depends on it.

## Code Style

- Follow existing patterns in the area you are editing.
- Keep changes focused; avoid unrelated refactors in the same change.
- Prefer typed data handling over ad hoc string manipulation.
- Keep user-facing UI states resilient to missing API fields and failed third-party requests.
- Do not add secrets, API tokens, private keys, or production credentials to commits, logs, screenshots, or issues.

## Pull Requests

Good PRs should include:

- A short description of the problem and fix.
- Screenshots or notes for visible UI changes.
- The commands you ran to verify the change.
- Any remaining risk, follow-up work, or production rollout notes.
