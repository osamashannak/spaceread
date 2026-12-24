# Contributing to SpaceRead

SpaceRead lets students at UAE universities review professors, share course files and plan their semester. This guide covers running it, changing it and what happens when a change is merged.

**Merging to `main` deploys to production.** There is no staging site, so test before you merge.

## What's in the repo

| Folder | What it is |
|---|---|
| `web-client/` | The public site: React, TypeScript, Vite and Sass |
| `admin-client/` | The moderation site, with the same tools |
| `services/cmd/` | One folder for each Go program: four APIs, five background jobs, and two tools (`migrate` and `seed`) |
| `services/internal/` | The code of each service |
| `services/pkg/` | Code that services share, like the database, sessions and storage |
| `services/migrations/` | Database changes, in order |
| `services/data/` | The snapshot of Zayed University's faculty, with its own README |
| `tools/browser/` | Runs scripts in a ready-made Chromium container |

The APIs are `account` (sign-in and sessions), `professor` (professors and reviews), `course` (courses, files and the class schedule) and `admin`.

## Run everything locally

You need Docker with Compose. This builds the four APIs, creates the database, and starts both sites:

```sh
make dev
```

In another terminal, add sample professors, reviews and files:

```sh
make seed
```

| | Address |
|---|---|
| Public site | http://localhost:5173 |
| Admin site | http://localhost:5174 |
| Course, professor, account and admin APIs | Ports 8081, 8082, 8083 and 8084 |
| Postgres | `localhost:5432`, with `spaceread` as the database, user and password |

Sample accounts, which only exist locally:

| | Email | Password |
|---|---|---|
| Admin | `admin@spaceread.local` | `DevAdmin123!` |
| Student | `user@spaceread.local` | `DevUser123!` |

`make stop` stops everything and keeps the data, and `make reset` deletes the data too. `make help` lists the rest. For another Compose program, use for example `make dev COMPOSE="podman compose"`.

Compose uses made-up credentials, and skips reCAPTCHA and review moderation. File uploads, translation and email need real credentials. Keep those out of the repo.

## Public site

You need Node.js 22.18.0, which is the version used for deploys. There is no lockfile, so leave it out when installing:

```sh
cd web-client
npm install --no-package-lock
npm run dev
```

**On its own, `npm run dev` uses the live APIs**, so you see real data. Don't submit reviews, files or reports from it. To use the APIs from Compose instead, create `web-client/.env.local`, which git ignores:

```sh
VITE_PROFESSOR_PROXY_TARGET=http://localhost:8082
VITE_COURSE_PROXY_TARGET=http://localhost:8081
VITE_AUTH_PROXY_TARGET=http://localhost:8083
```

| Command | What it does |
|---|---|
| `npm run build` | Checks types and builds the site, like a deploy |
| `npm run build:quick` | The same without the bundles for old browsers, in less than half the time. Never deploy its output. |
| `npm run lint` | Lints everything. It already reports older problems, so check that you didn't add any. |
| `npm run test:planner` | Tests the schedule planner |
| `npm run test:discovery` | Tests the sitemap and the pages made for search engines |

### Check a page in a browser

`tools/browser/run.sh` runs a Puppeteer script in a container that already has Chromium. It needs Podman or Docker.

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

## Admin site

It works like the public site, but always uses local APIs, so start Compose first. If Compose is already running the admin site, you don't need this.

```sh
cd admin-client
npm install --no-package-lock
npm run dev -- --port 5174
```

Before a pull request, run `npm run build` and `npm run test:search`, which tests searching inside files.

## Go services

You need Go 1.23.

```sh
cd services
gofmt -l cmd internal pkg   # lists files that need formatting
go test ./...
```

Compose is the easiest way to run a service, and `docker-compose.yaml` shows the settings each one needs. To run one yourself, set those and use `go run ./cmd/course`. Some programs also read `services/.env`, but `course` and `account` don't.

Some tests are skipped unless you set what they need:

| Setting | What it tests |
|---|---|
| `TEST_DATABASE_URL` | Database queries |
| `TEST_CLAMD_ADDRESS` | Scanning with a running ClamAV |
| `TEST_PREVIEW_PROGRAMS=1` | Converting files with LibreOffice and Poppler. Run it inside the preview image. |
| `BANNER_LIVE_TEST=1` | Reading UAEU's real class search |

The database tests need their own empty database, because the sample data makes one of them fail. Run them with `-p 1`, since some use the same row IDs and fail when they run at the same time. With Compose running:

```sh
docker compose exec postgres createdb -U spaceread spaceread_test
export TEST_DATABASE_URL='postgres://spaceread:spaceread@localhost:5432/spaceread_test?sslmode=disable'
cd services
DATABASE_URL="$TEST_DATABASE_URL" go run ./cmd/migrate up
go test -p 1 ./...
```

## Database changes

Every change to the database is a pair of files in `services/migrations/`: one to apply it and one to undo it.

```sh
cd services
export DATABASE_URL='postgres://spaceread:spaceread@localhost:5432/spaceread?sslmode=disable'
go run ./cmd/migrate create add_review_indexes   # makes both files
go run ./cmd/migrate up                          # applies everything new
go run ./cmd/migrate down 1                      # undoes the last one
go run ./cmd/migrate version
```

Compose applies new migrations when it starts. **Deploys don't.** Apply a migration to production before merging the code that needs it, and make sure the code that is already live keeps working with it.

If a migration fails halfway, the version is marked dirty. Fix the database by hand, then use `migrate force <version>` to record the version it's really at.

## Background jobs

These run once and exit. Their timers are set up in Google Cloud, not in this repo.

| Job | What it does |
|---|---|
| `coursescan` | Checks new course files for malware |
| `filepreview` | Prepares course files for review |
| `filedigest` | Emails a weekly summary of files that need a decision, if there are any |
| `reviewrank` | Updates the order of recent reviews. `reviewrank backfill` updates all of them. |
| `schedulesync` | Copies UAEU's class schedule |

All of them need the `DB_*` settings. The two file jobs also need `AZURE_STORAGE_ACCOUNT`, `AZURE_STORAGE_ACCESS_KEY` and `MATERIALS_CONTAINER`, and pick up unfinished files on the next run.

**`coursescan`** checks a file's structure, scans it with ClamAV and sends it to VirusTotal. It needs `VIRUSTOTAL_API_KEY` and about 4 GB of memory. `SCAN_MAX_DURATION` (`2h30m`) limits each run.

```sh
docker build -f services/Dockerfile.coursescan services
```

**`filepreview`** turns Word, PowerPoint and Excel files into PDF copies, and lists content that's easy to miss, such as hidden slides, comments and tiny text. It can't detect text covered by a picture. With `OPENAI_API_KEY`, it also scores pages for harmful content. Scores only add warnings, and they miss a lot of abusive Arabic text.

- It needs Linux, about 2 GB of memory, and to start as root with `--cap-add SYS_ADMIN`. LibreOffice and Poppler then run as another user, without network access or secrets. The job stops if it can't set that up.
- The `PREVIEWS_CONTAINER` (`previews`) must not allow public access.
- `CHECK_INTERVAL` (`1s`) and `CHECK_MAX_REQUESTS` (`2000`) leave most of the OpenAI limit for reviews.
- Raise `filepreview.Version` to prepare every waiting file again, or `filepreview.CheckVersion` to score them again.

```sh
docker build -f services/Dockerfile.filepreview services
```

**`filedigest`** needs `DIGEST_EMAIL_TO`, `DIGEST_AWS_REGION` and `DIGEST_AWS_ROLE_ARN`, a role that may only send email. It signs in with the job's Google account, so there are no AWS keys to store.

**`schedulesync`** replaces the sections and seats of every upcoming term. If the class search is down or its list is incomplete, the last good copy stays.

- It runs once a day. The course API also starts it, through `SCHEDULE_SYNC_JOB`, when someone opens the planner and the copy is over three hours old, or one hour while many seats are changing.
- Registration rules need separate requests, so they're only fetched for new sections and when older than `SCHEDULE_DETAILS_MAX_AGE` (`168h`). That makes the first run take several minutes.
- `SCHEDULE_TERMS` limits it to certain terms, like `202720` for Spring 2027, and `SCHEDULE_MAX_DURATION` (`20m`) limits each run.

```sh
docker compose --profile schedule run --rm --build schedulesync
```

## How course files are reviewed

1. An uploaded file starts as `pending`, and can't be approved until `coursescan` marks it `clean`.
2. An admin approves or rejects it on the fast review page, where F or Ctrl+F searches inside PDFs and PDF copies. The search can't read scans or photos.
3. Students always download the original file, never the PDF copy.

**Identical files** in the same course are decided together on the fast review page. Approving keeps one copy public, rejecting takes them all down, and undo restores every copy. If several are already public, only the most downloaded one stays, and the scanner does the same when it finds some. The full queue still decides one file at a time.

**Files uploaded again** get the earlier decision once they're scanned. A copy of an approved file stays hidden, and a copy of a rejected file is rejected for the same reason if that reason was saved.

**Reported files** move to the top of the queue. A file is hidden once people on three different network addresses have open reports on it. Any decision closes its reports.

## Schedule planner

The planner at `/schedule` builds schedules in the browser, from the course API's `/schedule/courses` and `/schedule/sections`. `VITE_SCHEDULE_PLANNER` in the `.env` files turns the page and every link to it on or off.

Students follow the catalog of the year they started, so each year has a file in `web-client/src/generated/`. `degrees.json` is the current one. When UAEU publishes a new catalog:

1. Copy `degrees.json` to `degrees-<year>.json`, using the year it's for.
2. Update the years in `web-client/src/lib/schedule/catalogs.ts`.
3. Run `npm run sync-degrees`, then `npm run test:planner`.
4. Read through the difference. The import lists degrees whose courses don't add up to their credit hours.

Catalogs from before 2026 only exist as PDF files. `web-client/scripts/sync-old-degrees.mjs` explains how to read one.

## Deploys

Each part has its own workflow in `.github/workflows/`, and deploys when a file in its `paths` list changes on `main`. When a service starts using another shared package, add that package to the list, or later changes to it won't deploy the service.

Deploying the public site also publishes an HTML page for every professor and course, so search engines and link previews show the right title. The pages are refreshed every day at 05:17 UAE time. Publishing stops if more than 10% of the pages would disappear.

To undo a deploy, revert the commit on `main`. That doesn't undo migrations.

## Pull requests

GitHub only builds and tests the two sites. It doesn't run lint or any Go tests, so run those yourself.

- Keep each pull request to one change, and follow the style of the code around it.
- Start the title with a verb and say what changes for people, like "Search inside files on the fast review page".
- Say how you tested it, and add screenshots if it looks different.
- Mention anything to do before or after merging, such as a migration or a new setting.
- Update this file if you change something it describes.
- Pages should still work when an API is slow, fails or leaves out a field.
- Never commit passwords, keys or student data, or show them in screenshots. If a secret gets out, replace it.
