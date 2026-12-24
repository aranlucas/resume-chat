<p align="center">
  <img src="src/app/apple-icon.png" alt="Resume Chat icon" width="96" />
</p>

# Resume Chat

[![CI](https://github.com/aranlucas/resume-chat/actions/workflows/ci.yml/badge.svg)](https://github.com/aranlucas/resume-chat/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/aranlucas/resume-chat)](LICENSE)

Ask about Lucas Arango's public resume at
[hire-lucas.vercel.app](https://hire-lucas.vercel.app/). Answers use the published
resume directly as model context; check consequential claims against the source
resume. See [product constraints](PRODUCT.md) and the [proposed roadmap](ROADMAP.md).

## Setup

```bash
pnpm install
pnpm dev
```

`pnpm dev` checks the variables in [.env.schema](.env.schema) with
[Varlock](https://varlock.dev) and gets the ZeroRouter key from Infisical through
`devsecrets`, a script in the maintainer's homelab repo. Without it, create an app
key (it starts with `sk-cp-`) in [ZeroRouter](https://zerorouter.fly.dev) and supply
it yourself:

```bash
NO_DEVSECRETS=true ZEROROUTER_API_KEY=... pnpm dev
```

The chat uses model `auto`, letting ZeroRouter handle model selection and fallback
routing.

Open the URL printed by [Portless](https://github.com/vercel-labs/portless):
normally `https://resume-chat.localhost`, with a branch subdomain in linked
worktrees. Its first run may ask for `sudo` to bind port 443 and trust a local
certificate.

## Configuration

| Variable             | Required | Default                                    | Description                              |
| -------------------- | -------- | ------------------------------------------ | ---------------------------------------- |
| `ZEROROUTER_API_KEY` | Yes      | —                                          | ZeroRouter app key (`sk-cp-`)            |
| `RESUME_API_URL`     | No       | `https://resume-api.aranlucas.workers.dev` | Resume API base URL, e.g. a local server |

## Vercel deployment

The existing project is `aranlucas-projects/resume-chat`, served at
[hire-lucas.vercel.app](https://hire-lucas.vercel.app/).

1. Link this checkout: `vercel link --project resume-chat --scope aranlucas-projects`.
2. Set `ZEROROUTER_API_KEY` as a server-only secret for Production and Preview
   in the project's environment settings. BotID also needs
   the project's "Secure backend access with OIDC federation" setting, which is
   on by default; without it, function logs show `Bot check failed` and the
   chat answers unchecked.
3. Deploy with `vercel deploy --prod`. Environment changes require a new
   deployment to take effect.
4. Ask a question on the live site and confirm a complete answer streams.

Local development doesn't use Vercel's variables. A missing `ZEROROUTER_API_KEY`
stops `pnpm dev`; an invalid one produces the normal provider error stream.

## Resume source

The resume lives in [aranlucas/resume](https://github.com/aranlucas/resume) as a
[JSON Resume](https://jsonresume.org/schema), published without private info to
[resume-api.aranlucas.workers.dev](https://resume-api.aranlucas.workers.dev/).
Edit resume facts in that repository. This app loads `resume.md` for assistant
context and the `/resume` page, and `resume.json` for the profile and timeline.
Both are cached for 30 days under the `resume` tag.

The resume deploy calls `POST /api/revalidate`, which returns
`{"revalidated":true}` and marks both documents stale. Refresh happens in the
background on a subsequent visit; visitors may receive the cached version while
it runs. This webhook is deliberately unauthenticated because the resume is
public and the operation only marks cached data stale.

## Verify

```bash
pnpm ci:local
```

`pnpm ci:local` runs the commands below in order and stops at the first failure.
It needs Chromium installed once (the `e2e-web install` line). It does not run
the Vercel build, BotID, the live model or the live resume service.

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build:test
pnpm exec e2e-web install chromium --with-deps
pnpm test:e2e
```

`pnpm test` exercises profile projection, request validation, and resume and
provider failures with a mocked model and synthetic resume data.
`pnpm build:test` (also used by CI) prerenders against a loopback fixture server
with the model key cleared. Its build output contains a fictional profile and
is only for verification; use `pnpm build` for a production build.
The browser journeys use the fixture build. On Linux, `--with-deps` also
installs the Chromium system libraries.

## Chat API and operating limits

`POST /api/chat` accepts a JSON body with an AI SDK UI-message `messages` array
and returns the SDK's UI-message event stream. User messages carry question text
only; assistant messages carry the step, reasoning and text parts the route
streamed. Validated history is converted directly for the model, including
assistant reasoning; message and provider metadata are dropped. Malformed JSON,
other roles or part types, and histories over these caps return 400 before
upstream access:

| Limit                                 | Value                         |
| ------------------------------------- | ----------------------------- |
| Messages per conversation             | 24 (12 questions and answers) |
| Question text                         | 1,000 characters              |
| Answer text and reasoning, per answer | 16,000 characters             |
| Parts per answer                      | 16                            |

The chat stops taking questions at 24 messages and points to a new conversation.
On Vercel deployments, [BotID](https://vercel.com/docs/botid) Basic checks each
request, and one it flags as a bot gets 403 before the resume or model is
reached. A failed check is logged and the question is answered anyway. Local and
CI builds skip BotID. Resume-loading failures return 503; provider failures
produce a generic, retryable error in the stream.

Each request opts in to ZeroRouter's exact-match response cache for a day, so a
starter or timeline question someone already asked replays without a model call.
The resume is part of the request, so editing it misses the old answers. "Try
again" replaces the stored answer. The cache is in the gateway's memory and
empties when it restarts.

Resume loading has a 10-second deadline and answers are capped at 2,048 tokens.
The chat labels an answer that stops at that cap as possibly cut off, and offers
a retry when a response finishes without any answer text.
The route declares a 60-second platform duration budget. None of these limits is
a per-visitor rate limit: a person in a browser can still send capped requests
as often as they like. Model availability, provider rate limits, and
resume-service availability can affect responses.

## Deterministic browser regressions

CI runs tester-army `e2e@0.26.1` with `@e2e-dev/web@0.17.2` against the
synthetic production build (Node ^22.22.3 or >=24.8). It verifies chat
follow-ups, conversation reset, error and empty-answer retry without duplicate
questions, and source-resume navigation. Browser-level API fixtures avoid live
model calls; the existing route suite separately verifies the real SDK/provider
adapter.
No agent steps or model credentials are used. Failure reports, app logs and
browser traces are uploaded as `e2e-evidence`. The audit's tests and builds
first ran in CI; they also run locally with `pnpm ci:local`. See [the audit](docs/reliability-audit.md) for scope and evidence.
