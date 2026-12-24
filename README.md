<p align="center">
  <img src="src/app/apple-icon.png" alt="Resume Chat icon" width="96" />
</p>

# Resume Chat

[![CI](https://github.com/aranlucas/resume-chat/actions/workflows/ci.yml/badge.svg)](https://github.com/aranlucas/resume-chat/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/aranlucas/resume-chat)](LICENSE)

Ask about Lucas Arango's public resume at [hire-lucas.vercel.app](https://hire-lucas.vercel.app/). Check consequential claims against the source resume. See [product constraints](PRODUCT.md).

## Setup

```bash
pnpm install
pnpm dev
```

`pnpm dev` gets the ZeroRouter key from Infisical through `devsecrets`, a script in the maintainer's homelab repo. Without it, create an app key (it starts with `sk-cp-`) in [ZeroRouter](https://zerorouter.fly.dev) and run:

```bash
NO_DEVSECRETS=true ZEROROUTER_API_KEY=... pnpm dev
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

Edit resume facts in [aranlucas/resume](https://github.com/aranlucas/resume), not here. This app caches them for 30 days; the resume deploy calls `POST /api/revalidate` to mark them stale. That webhook is deliberately unauthenticated because the resume is public and it only marks cached data stale.
