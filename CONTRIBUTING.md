# Contributing to SpaceRead

Thanks for helping! [SpaceRead](https://spaceread.net) lets students at UAE universities review professors, share course files and plan their semester. Anyone can contribute, and you don't need any passwords or keys to get started.

## Ways to help

- **Found a bug, or have an idea?** [Open an issue](https://github.com/osamashannak/spaceread/issues). For a bug, say what you did, what happened, and which browser and device you used. A screenshot helps.
- **Want to fix something small?** Send a pull request.
- **Planning something bigger?** Open an issue first, so nobody spends time on something that won't fit.
- **Found a security problem?** Don't open an issue, because everyone can read it. [SECURITY.md](SECURITY.md) says how to report it privately.

## Run it on your computer

You need [Docker](https://docs.docker.com/get-docker/) with Compose. [Fork the repo](https://github.com/osamashannak/spaceread/fork), then:

```sh
git clone https://github.com/<your-username>/spaceread.git
cd spaceread
docker compose up --build
```

This starts both sites, the APIs and a database with sample data. The first time takes a few minutes.

| | Address |
|---|---|
| Public site | http://localhost:5173 |
| Admin site | http://localhost:5174 |
| Course, professor, account and admin APIs | Ports 8081, 8082, 8083 and 8084 |
| Uploaded files | Port 10000 |

You can sign in with these sample accounts:

| | Email | Password |
|---|---|---|
| Admin | `admin@spaceread.local` | `DevAdmin123!` |
| Student | `user@spaceread.local` | `DevUser123!` |

To see some sample data, search for the professor Maya Hassan or the course COMP370.

Changes to either site show up as you save. After changing Go code, stop it with Ctrl+C and start it again. `docker compose down` removes everything except the data, and `docker compose down -v` deletes the data too. If you have `make`, `make help` lists shorter commands.

Files that you upload stay on your computer, in a stand-in for Azure. They keep waiting for review, because the virus scan doesn't run locally, but moderators can open them. The files in the sample data are only names, so they can't be opened.

Translating reviews and sending email don't work locally, because they need real accounts with other companies. The planner has no classes in it either.

If any of this doesn't work for you, please open an issue.

### Use your own Node.js for the public site

With [Node.js](https://nodejs.org) 22.18.0, start only the APIs in Docker:

```sh
docker compose up --build course professor account seed
```

Then, in another terminal:

```sh
cd web-client
npm ci
npm run dev
```

`npm ci` installs the exact versions in `package-lock.json`. To add or update a package, use `npm install <package>` and commit both `package.json` and `package-lock.json`.

## Find your way around

| Folder | What's inside |
|---|---|
| `web-client/` | The public site: React, TypeScript, Vite and Sass |
| `admin-client/` | The site that moderators use, built the same way |
| `services/cmd/` | The Go programs: four APIs, and jobs that run on a timer |
| `services/internal/` | The code behind each program |
| `services/pkg/` | Code that the programs share |
| `services/migrations/` | Changes to the database |

## Check your change

GitHub builds and tests both sites on your pull request, runs lint on the public site, and runs the Go tests if you changed something in `services/`. Running these yourself first saves you from waiting for GitHub.

**Public site**, in `web-client/`:

| Command | What it does |
|---|---|
| `npm run build` | Checks types and builds the site |
| `npm run lint` | Finds common mistakes. Your pull request needs it to pass. |
| `npm run test:planner` | Tests the schedule planner |
| `npm run test:emojis` | Tests the emojis and the review length |
| `npm run test:not-found` | Tests what a course or professor that doesn't exist leads to |
| `npm run test:discovery` | Tests the pages and sitemap made for search engines |

**Admin site**, in `admin-client/`: `npm ci`, then `npm run build` and `npm run test:search`.

**Go code**, in `services/`, with [Go](https://go.dev/dl/) 1.27:

```sh
gofmt -w path/to/file.go
go test ./...
```

If a program starts using another package in `services/`, its deploy workflow in `.github/workflows/` has to list that package. `go run ./cmd/deploytriggers` tells you what's missing.

After deploying a service, GitHub loads a few of its pages and goes back to the previous version if they fail. If you add a service, or change the address or status of one of those pages, update `.github/actions/deploy-service/go-live.sh` too.

If you changed a database query, also run the database tests. They're skipped unless you give them their own empty database. With everything running:

```sh
docker compose exec postgres createdb -U spaceread spaceread_test
export TEST_DATABASE_URL='postgres://spaceread:spaceread@localhost:5432/spaceread_test?sslmode=disable'
cd services
DATABASE_URL="$TEST_DATABASE_URL" go run ./cmd/migrate up
go test -p 1 ./...
```

## Change the database

Add a pair of files to `services/migrations/`, one that makes the change and one that undoes it. This creates both:

```sh
cd services
go run ./cmd/migrate create add_review_indexes
```

`docker compose up --build` applies new ones when it starts. Try undoing yours too:

```sh
export DATABASE_URL='postgres://spaceread:spaceread@localhost:5432/spaceread?sslmode=disable'
go run ./cmd/migrate down 1
go run ./cmd/migrate up
```

After your change is merged, GitHub applies the migration to the real database before it deploys the code. If it removes something that the live code still uses, make `-- After deploy` the first line. A maintainer then runs the "Test Go services and migrate the database" workflow once the deploys are done.

## Send a pull request

- Keep it to one change, and match the style of the code around it.
- Start the title with a verb and say what changes for people, like "Search inside files while reviewing them".
- Explain what you changed and how you tested it. Add screenshots if it looks different.
- Check it on a phone-sized screen too, and make sure pages still work when a server is slow or fails.
- Say so if it needs a database change or a new setting.
- Never include passwords, keys or anyone's personal information, also not in screenshots.

A maintainer will review it, and it goes live soon after it's merged.

SpaceRead is shared under the [GPL-3.0 license](LICENSE), and so is anything you contribute.
