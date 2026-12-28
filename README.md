# SpaceRead

[![Build and deploy of the public site](https://github.com/osamashannak/spaceread/actions/workflows/deploy-web-client.yml/badge.svg?branch=main)](https://github.com/osamashannak/spaceread/actions/workflows/deploy-web-client.yml)

SpaceRead lets students at UAE universities review professors, share course files and plan their semester. This is the source code of **[spaceread.net](https://spaceread.net)**. It isn't affiliated with any university.

<p>
  <img src=".github/images/professor-page.png" width="400" alt="A professor's page: the average rating, how many students recommend them, and a review with two replies">
  <img src=".github/images/course-page.png" width="400" alt="A course's page: a box to upload files, and six files to preview or download">
</p>

The professor, reviews and files in these pictures are made up.

## What you can do there

- **Review professors.** Give a rating and say if you'd recommend them. For UAEU professors, you can add the course and your grade too. Reviews don't show a name. Others can reply, under a random name that the site picks.
- **Share course files.** Upload notes, slides and other files for a course, and download what others shared. New files appear once they pass a virus scan and a moderator approves them.
- **Plan your semester.** Choose your major and the courses you've passed, and get a week of classes that don't overlap, with the ratings of the professors who teach them.

You don't need an account for any of this. With one, you can also see and delete the files you uploaded.

The reviews cover five universities: United Arab Emirates University (UAEU), Khalifa University (KU), University of Sharjah (UOS), American University of Sharjah (AUS) and Zayed University (ZU). Course files and the planner are only for UAEU.

## How it's built

- **Public site, and a site for moderators:** React, TypeScript, Vite and Sass, hosted on Amazon S3. Visitors get the public site through CloudFront.
- **APIs, and jobs such as the virus scan:** Go, on Google Cloud Run.
- **Database:** Postgres.
- **Uploaded files:** Azure Blob Storage.

GitHub Actions tests each code change on `main` and puts it live.

## Run it on your computer

With [Docker](https://docs.docker.com/get-docker/):

```sh
git clone https://github.com/osamashannak/spaceread.git
cd spaceread
docker compose up --build
```

Then open http://localhost:5173. This starts both sites, the APIs and a database with made-up professors and reviews, all on your computer. Nothing you do there reaches spaceread.net, so you can post, report and delete anything. You don't need any passwords or keys.

[CONTRIBUTING.md](CONTRIBUTING.md) lists the sample accounts, and explains how to test and send a change.

## Report a problem

- **Something is broken, or you have an idea:** [open an issue](https://github.com/osamashannak/spaceread/issues/new/choose).
- **A security problem:** don't open an issue. [SECURITY.md](SECURITY.md) says how to report it privately.
- **A review or file that shouldn't be on the site:** report it there. For a reply or anything else, email contact@spaceread.net.

## License

SpaceRead is shared under the [GPL-3.0 license](LICENSE).

The emoji pictures are from [jdecked/twemoji](https://github.com/jdecked/twemoji), a fork of Twitter's [Twemoji](https://twemoji.twitter.com/). They are licensed under [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/).
