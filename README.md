# Knowledge graph visualization in Next.js with sigma.js, better-auth and Cloudflare D1

A Next.js app, not yet deployed, that shows a team's shared Claude Code repo as a knowledge graph, with an approval queue for AI drafts and a night log, built to run on Webflow Cloud.

![Knowledge graph visualization of a made-up design studio: people, projects, playbooks, meetings, skills and night jobs drawn as a coloured network with search, type filters and an org-chart button](docs/img/graph-view.png)

**Not yet deployed. Google sign-in has not been completed end to end.** Everything below was run on one machine. [Limits](#limits) says what was and wasn't exercised.

It is the companion to [company-brain](https://github.com/ItsWillGordon/company-brain), a template for running Claude Code across a small team from one git repo. That repo builds a graph of its notes, skills and night jobs. This app is where the team looks at it: what links to what, which drafts are waiting for a person, and what ran overnight.

Everything on screen is demo data for Northfield Studio, a six-person design studio. Northfield Studio is fictional. Any resemblance to a real business is a coincidence.

## Try it in two minutes

You need Node 22.18 or newer. No accounts and no keys: local demo mode skips sign-in, and the database is a local file.

```bash
git clone https://github.com/ItsWillGordon/company-brain-dashboard.git
cd company-brain-dashboard
npm ci
cp .env.example .env.local
npm run db:migrate
npm run dev
```

`npm run db:migrate` creates the local database:

```text
> company-brain-dashboard@1.0.0 db:migrate
> node scripts/migrate-local.mjs

Using secrets defined in .env.local
apply  0001_init.sql (9 statements)
apply  0002_action_kind.sql (2 statements)
```

Open <http://localhost:3000/app/graph>. The graph view works straight away on the bundled sample graph.

To fill the other pages, send the app some demo data from a second terminal. Each request is signed the way the brain repo signs them:

```bash
npm run demo:seed
```

```text
> company-brain-dashboard@1.0.0 demo:seed
> node scripts/send-ingest.mjs demo

200  graph.update  {"ok":true,"kind":"graph.update"}
200  run.finish  {"ok":true,"kind":"run.finish"}
200  run.finish  {"ok":true,"kind":"run.finish"}
200  approval.create  {"ok":true,"kind":"approval.create"}
200  approval.create  {"ok":true,"kind":"approval.create"}
```

Now <http://localhost:3000/app/approvals> has two drafts to approve or reject, and <http://localhost:3000/app/night-log> shows two jobs. Run the seed once: each run adds two more drafts.

![A selected person in the knowledge graph, with the notes they own, the meetings they attended and their department listed in a side panel](docs/img/graph-selected.png)

## Why it exists

A folder of markdown notes is easy for Claude Code to read and hard for a person to see the shape of. The graph shows who owns what, what depends on a skill, and which notes nothing links to. The approval queue and the night log cover what a team has to be able to check: what the AI wants to send, and what ran while the office was closed.

## How the knowledge graph view works

![The brain repo posts signed requests to the ingest route. The app stores the graph in KV and runs and drafts in D1. People sign in with Google and pass the middleware to get to the pages. A decision is queued for the runner to collect.](docs/img/flow.svg)

The graph view is sigma.js on graphology. Node positions are computed ahead of time by the brain repo's builder, for a force layout and an org chart. The bundled file, [data/graph.sample.json](data/graph.sample.json), is a copy of that repo's `derived/graph.json`.

A live graph arrives from the brain repo's `scripts/publish-to-dashboard.mjs`, which signs each request and posts it to `/app/api/ingest`. Both repos test their signing against the same worked example, and the two have been run against each other on one machine.

| Path | Who can call it | What it does |
|---|---|---|
| `/app`, `/app/graph`, `/app/approvals`, `/app/night-log` | A signed-in person | The pages |
| `/app/api/graph` | A signed-in person | The latest graph, or the bundled sample |
| `/app/api/approvals` | A signed-in person, same origin | List drafts, record a decision |
| `/app/api/ingest` | The brain repo, signed | Store a graph, a finished job or a new draft |
| `/app/api/actions` | The brain repo, signed | Collect decisions, report progress |
| `/app/api/health` | Anyone | Says the app is up, nothing more |

Approving a draft records who decided and when, and queues a follow-up to be collected from `/api/actions`. The app makes no outbound call. A person still sends or publishes the draft. The brain repo does not yet create drafts or collect that queue: in the demo, the seed script creates the two drafts.

A signed request covers the method, the path, the query, a timestamp, a nonce and a hash of the body. The app refuses a timestamp more than three minutes off, a nonce it has seen, and a body over 2 MB.

## Setup for real use

Settings are environment variables. Locally they live in `.env.local`.

| Variable | Meaning |
|---|---|
| `DEMO_MODE` | `1` skips sign-in with one fictional user. Refused in production builds. Never set it on a deployed copy. |
| `BETTER_AUTH_SECRET` | Signs session cookies. 32 characters or more. |
| `BETTER_AUTH_BASE_URL` | The site's public origin, for example `https://www.example.com` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | A Google OAuth client. Its redirect address is `<origin>/app/api/auth/callback/google`. |
| `GOOGLE_WORKSPACE_DOMAIN` | Optional. Limits Google's account chooser to one domain. |
| `ALLOWED_EMAILS` | Comma-separated addresses that may sign in. Empty means nobody. |
| `INGEST_SECRET` | Shared with the brain repo. 16 characters or more. |

Outside development the app answers every request with 503 while either secret is missing or still starts with `replace-me`, the value in `.env.example`.

Storage is one D1 database bound as `BRAIN_DB` and one KV namespace bound as `BRAIN_KV`. Put their ids in `wrangler.json` and apply the two files in `migrations/`. The app is mounted under `/app`, which is how Webflow Cloud serves an app beside a site. `npm run build:worker` produces the Cloudflare Workers bundle with OpenNext.

Retention, applied when the brain repo sends a `prune`: nonces 2 days, audit log 45 days, runs 120 days, and a draft nobody decided expires after 21 days.

## What went wrong along the way

[NOTES.txt](NOTES.txt) has the full list.

- **The middleware never ran.** Next ignores a `middleware.ts` at the repo root when there is a `src/` folder, and the matcher patterns had the base path written in, which compiled to `/app/app/...`. Every page rendered without a session until a review caught it.
- **Then the root page was still outside it.** The fixed pattern matched `/app/anything` and missed the bare `/app`. It showed up when the production build was asked for the overview page with no session. Each page now checks the session itself as well, and `npm run check:gate` reads the compiled patterns after every build.
- **The content security policy blocked the app.** `script-src 'self'` stops the small inline scripts Next writes into every page, so nothing interactive started. Each response now carries a fresh nonce.
- **The base path tripped everything that builds an address by hand.** Links came out as `/app/app/...` and Google's callback address lacked it.
- **The graph's controls were unstyled.** They were written with utility classes from a CSS framework that was never installed.

## Tests

```bash
npm test             # the logic, with Node's built-in test runner
npm run lint
npm run typecheck
npm run build && npm run check:gate
```

`npm test` needs no server, database or network. It covers the graph parser, which paths are public, the sign-in allowlist, demo mode, the refusal of placeholder secrets, the same-origin rule, the security headers, request signing against the example shared with the brain repo, decisions, action progress, retention, the body size limit and every ingest shape. `check:gate` fails the build if any path is left outside the middleware. GitHub runs all of it, from a clean install, on every push to `main`.

## Limits

- It has not been deployed. It has been run three ways on one machine: `next dev` with local D1 and KV, a production build with `next start`, and the Workers bundle under `wrangler dev`. The sign-in gate, the signed routes and the database paths were exercised in those.
- Google sign-in has not been completed against a live Google OAuth client. The redirect it builds was checked with placeholder credentials.
- Sign-in runs better-auth with no database, and the migrations have no auth tables. Whether sign-in works in that mode, and whether the hook that refuses an unlisted user at creation fires, is unconfirmed. The allowlist is checked again on every request, and that check is tested.
- The pages behind sign-in were used in demo mode, which only exists in development. The production content security policy was checked on them once in Chrome, with a temporary local change to let demo mode through.
- Next 16 prefers the name `proxy.ts` for middleware and prints a warning. This repo keeps `middleware.ts`, which is what was tested.
- The graph is drawn from precomputed positions and has been tried at this demo size only.
- There is no rate limiting in the app. Put it at the host.

This project isn't affiliated with Webflow, Cloudflare, Vercel, Google or Anthropic. Their names are their trademarks.

## How I built this

I built this with Claude Code. The goal, the rules and the decisions along the way were mine. Claude Code wrote most of the code and the tests to my direction.

Published as a snapshot on December 21, 2026; the private history stays private.

## Licence

All rights reserved. The source is published so it can be read. Please ask before using it. See [LICENSE](LICENSE).
