<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Verification

Run `pnpm ci:local` (about 10 seconds, no secrets). Install Chromium once with `pnpm exec e2e-web install chromium --with-deps`. It does not cover the Vercel build, BotID, the live model or the live resume service.

## Conventions

- **Scripts:** before adding a script file, or a package script that runs one, try in order: an existing tool's flag, its declarative config, a maintained plugin, a one-line package.json command, a Vitest test. A custom script is only for repo-specific behavior: its first comment names the native option it couldn't use and why, it has a test, and the PR quotes that comment.
- **Libraries:** prefer a maintained, typed library over hand-written general-purpose code, starting with existing dependencies. A PR that adds one says why it was picked; a PR that hand-writes what a library covers names the library and why it didn't fit. Use the AI SDK (`useChat`) for chat transport and streaming state, `zod` for runtime validation, and `streamdown` for streaming Markdown.
- **Tests:** before adding one, name the behavior, a credible mistake it catches, and an independently justified expected result. Assert on observable contracts, and do not mirror implementation logic in assertions or mocks. Use integration/E2E tests only for interactions isolated tests cannot establish. Remove temporary scaffolding.
- Never delete or weaken a failing test just to make the suite pass.
