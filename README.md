<p align="center">
  <img src="src/app/apple-icon.png" alt="Resume Chat icon" width="96" />
</p>

# Resume Chat

[![CI](https://github.com/aranlucas/resume-chat/actions/workflows/ci.yml/badge.svg)](https://github.com/aranlucas/resume-chat/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/aranlucas/resume-chat)](LICENSE)

[Ask about Lucas’s work](https://resume.lucasarango.space/) · [Read the public résumé](https://resume-api.lucasarango.space/resume.md)

Resume Chat answers questions from the public résumé. Check important details against the source before relying on an answer.

![A ferry passes the Seattle skyline with Mount Rainier in the distance.](public/cover.jpg)

## Setup

```bash
pnpm install
pnpm dev
```

`pnpm dev` gets the ZeroRouter key from Infisical, using a login in the maintainer's macOS Keychain. Without that login, create an app key (it starts with `sk-cp-`) in [ZeroRouter](https://router.lucasarango.space) and run:

```bash
NO_INFISICAL=true ZEROROUTER_API_KEY=... pnpm dev
```

Open the URL printed by [Portless](https://github.com/vercel-labs/portless), normally `https://resume-chat.localhost`. Its first run may ask for `sudo` to bind port 443 and trust a local certificate. `RESUME_API_URL` optionally points at another resume API.

## Verify

```bash
pnpm exec e2e-web install chromium --with-deps # once
pnpm ci:local
```

`pnpm build:test` output contains a fictional profile and is only for verification; use `pnpm build` for production.

## Deploy

1. Run `vercel link --project resume-chat --scope aranlucas-projects`.
2. Set `ZEROROUTER_API_KEY` as a server-only secret for Production and Preview. Keep "Secure backend access with OIDC federation" on: without it, BotID fails and the chat answers unchecked.
3. Run `vercel deploy --prod`, then ask a question on the live site and confirm a complete answer streams.

There is no per-visitor rate limit: a person in a browser can send capped requests as often as they like.

## Resume source

Update facts in `sidequest-labs/resume`. This app caches the [public feed](https://resume-api.lucasarango.space/) for 30 days. A résumé deploy calls `POST /api/revalidate` to mark that cache stale. This unauthenticated endpoint can only invalidate the public résumé cache.
