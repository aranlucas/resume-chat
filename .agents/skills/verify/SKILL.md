---
name: verify
description: Verify Resume Chat by running the fixture build with a stand-in model and resume, then driving the chat page and its API in a browser. Any request that would leave the machine fails the run. Use before shipping a change to the chat route, prompt, limits, resume loading or UI; skip for docs-only or test-only changes.
---

# Verify Resume Chat

`pnpm ci:local` covers the suites, and its browser tests fake `/api/chat`. This drives the real route, SDK and prompt. Two outside services are replaced inside the server process by [outside.mts](../../../test/verify/outside.mts): the model and the resume API. No secrets are needed.

Run everything from the repository root in one zsh or bash 5 shell. macOS's own `/bin/bash` 3.2 can lose lines of a pasted block: there, save each block to a file and `source` it. Needs `pnpm`, `jq`, `lsof` and Google Chrome.

## Launch

The run builds a copy of your working tree, without ignored files and `.env*`, in a folder of its own, with an empty home folder and none of your shell's variables. The checkout stays untouched and two runs can go side by side. Only this step uses the network: for packages and the page's Google font.

```sh
REPO=$PWD NAME=verify.resume-chat URL= CHECKED= EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)}
RUN=$(mktemp -d) && RUN=$(cd "$RUN" && pwd -P) || RUN=
COPY=$RUN/app LOG=$EVIDENCE/server.jsonl
clean_env() { [ -n "$RUN" ] && env -i PATH="$PATH" HOME="$RUN/home" TMPDIR="${TMPDIR:-/tmp}" LANG=en_US.UTF-8 HUSKY=0 NEXT_TELEMETRY_DISABLED=1 PORTLESS_STATE_DIR="$RUN/portless" PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0 PORTLESS_PORT="$PROXY_PORT" "$@" < /dev/null; }
sources() { (cd "${REPO:?}" && comm -23 <(git -c core.quotePath=false ls-files -co --exclude-standard | sort -u) <(git -c core.quotePath=false ls-files -d | sort -u) | awk '/\.env\.schema$/ || !/(^|\/)\.env[^\/]*$/'); }
checksums() { sources | (cd "${1:?}" && tr '\n' '\0' | xargs -0 shasum 2> /dev/null); }
unused_port() { node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
proxy() { clean_env "$COPY/node_modules/.bin/portless" "$@"; }
serve() { cd "$COPY" && proxy run --no-worktree --name $NAME env ZEROROUTER_API_KEY=stand-in RESUME_API_URL=http://resume.invalid VERIFY_LOG="$LOG" VERIFY_RESUME="$RUN/resume" NODE_OPTIONS="--import=$COPY/test/verify/outside.mts" node node_modules/next/dist/bin/next start --hostname 127.0.0.1; }
resume_is() { printf '{"basics":{"name":"%s","location":{"city":"Example City"},"profiles":[]},"work":[{"name":"Example Company","position":"Engineer","startDate":"2020-01"}],"education":[]}' "$1" > "${RUN:?}/resume/resume.json" && printf '# %s\n\nKnows the word pangolin.\n' "$1" > "$RUN/resume/resume.md"; }
launch() {
  [ -n "$RUN" ] && [ -n "$EVIDENCE" ] && [ -f "$REPO/scripts/build-fixture.mjs" ] || { echo "STOP: not in the repository root, or no temporary folder"; return 1; }
  : > "$RUN/.verify-run" && mkdir -p "$EVIDENCE" "$RUN/home" "$RUN/resume" "$COPY" && : > "$LOG" && resume_is "Fictional Candidate" || return 1
  SUMS=$(checksums "$REPO"); sources | tar -C "$REPO" -cf "$RUN/copy.tar" -T - && tar -xf "$RUN/copy.tar" -C "$COPY" || return 1
  (cd "$COPY" && clean_env pnpm install --frozen-lockfile && clean_env pnpm build:test && clean_env npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27) > "$EVIDENCE/build.log" 2>&1 || return 1
  PROXY_PORT=$(unused_port) URL=http://$NAME.localhost:$PROXY_PORT; serve > "$EVIDENCE/app.log" 2>&1 & local app=$!
  for i in $(seq 60); do sleep 1; curl -sf -o /dev/null "$URL/" && return 0; kill -0 $app || return 1; done; return 1
}
printf 'RUN=%q EVIDENCE=%q\n' "$RUN" "$EVIDENCE"; launch; echo "launch $?"
```

`launch 0` means that something answers; Doctor proves that it is this app. Otherwise read `build.log` and `app.log` in `$EVIDENCE`, clean up and stop. After an edit: Clean up, then Launch and Doctor again.

## Helpers

```sh
raw_browser() { (cd "${EVIDENCE:?}" && clean_env "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" "$@"); }
pw() { [ -n "$CHECKED" ] || { echo "STOP: Doctor has not passed" >&2; return 1; }; raw_browser "$@"; }
act() { local out; out=$(pw --raw "$@" 2>&1) || { echo "FAILED: $*"; echo "$out" | head -8; return 1; }; }
on_page() { act run-code "async page => { await page.getByText($(jq -n --arg t "$2" '$t')).filter({ visible: true }).first().waitFor({ state: '$1', timeout: 15000 }); }"; }
shows() { on_page visible "$1" && echo "shows: $1"; }
hides() { on_page hidden "$1" && echo "does not show: $1"; }
equal() { [ "$2" = "$3" ] && echo "$1: $2" || { echo "FAILED: $1 is '$2', not '$3'"; return 1; }; }
press_button() { act click "getByRole('button', { name: '$1', exact: true })"; }
ask() { act fill "getByRole('textbox', { name: 'Your question' })" "$1" && press_button Ask; }
visit() { act goto "$URL$1"; }
events() { jq -rs --arg e "$1" '[.[] | select(.event == $e)] | length' "$LOG"; }
last_call() { jq -rs '[.[] | select(.event == "model")][-1] | (.messages | map(.role) | join(",")) + (if (.messages[0].content | contains("pangolin")) then " with" else " without" end) + " resume, retry " + (.isRetry | tostring)' "$LOG"; }
post() { [ -n "$CHECKED" ] || { echo "STOP: Doctor has not passed"; return 1; }; curl -s -w ' %{http_code}\n' -H 'content-type: application/json' -d "$1" "$URL/api/chat"; }
stayed_local() {
  local seen; seen=$(pw --raw requests --static | grep -oE '(https?|wss?)://[^ ]+')
  [ -n "$seen" ] && equal "browser requests to other hosts" "$(echo "$seen" | grep -vF "$URL/")" "" && equal "server requests to other hosts" "$(jq -r 'select(.event == "outside") | .to' "$LOG" 2>&1)" "" &&
    equal "console errors" "$(pw --raw console error | grep '^\[ERROR\]' | grep -vF "404 (Not Found) @ $URL/_vercel/insights/script.js")" ""
}
```

Any `FAILED:` line is a finding. `stayed_local` covers the page since it was last loaded and the server since Launch. The one console error it allows is Vercel's analytics script, which exists only on Vercel.

## Doctor

```sh
checks() {
  local pid port server build
  proxy doctor > "$EVIDENCE/portless.txt" && echo "proxy is ours" &&
    pid=$(proxy list --json | jq -er --arg h "$NAME.localhost" '.routes[] | select(.hostname == $h) | .pid') && port=$(proxy list --json | jq -er --arg h "$NAME.localhost" '.routes[] | select(.hostname == $h) | .port') &&
    ps -ww -o command= -p "$pid" | grep -qF "$RUN/" && echo "route is ours" &&
    server=$(lsof -nP -t -iTCP:"$port" -sTCP:LISTEN) && [ "$(lsof -nP -a -p "$server" -iTCP -sTCP:LISTEN -Fn | grep '^n')" = "n127.0.0.1:$port" ] && echo "server listens on 127.0.0.1 only" &&
    [ "$(jq -r --arg p "$server" 'select(.event == "armed" and (.pid | tostring) == $p) | .event' "$LOG")" = armed ] && echo "server cannot leave the machine" &&
    build=_next/static/$(cat "$COPY/.next/BUILD_ID")/_buildManifest.js && curl -sf "$URL/$build" | cmp - "$COPY/.next/${build#_next/}" && echo "server has this build" &&
    [ -n "$SUMS" ] && [ "$SUMS" = "$(checksums "$REPO")" ] && [ "$SUMS" = "$(checksums "$COPY")" ] && echo "build is current" &&
    printf '{"browser":{"isolated":true,"launchOptions":{"args":["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE *.localhost"]}}}' > "$RUN/browser.json" &&
    raw_browser open --config="$RUN/browser.json" "$URL/" > /dev/null && [ "$(raw_browser --raw eval '() => [location.origin, document.querySelectorAll("#question").length, document.body.textContent.includes("Example Company")].join(" ")')" = "\"$URL 1 true\"" ] && echo "browser shows the fixture build" &&
    [ "$(raw_browser --raw eval '() => fetch("http://192.0.2.1/", { signal: AbortSignal.timeout(5000) }).catch((error) => error.name + ": " + error.message)')" = '"TypeError: Failed to fetch"' ] && echo "browser cannot leave the machine"
}
doctor() { CHECKED=; checks > "$EVIDENCE/doctor.txt" 2>&1 && CHECKED=1; cat "$EVIDENCE/doctor.txt"; [ -n "$CHECKED" ] || { echo "STOP: Doctor failed after the last line above"; return 1; }; }
doctor
```

Expect eight lines. The checks stop at the first that fails, and every later step refuses to run until all have passed.

## Drive

[features/README.md](features/README.md) lists each feature. Run the files your change touches, or all four for a change to shared code, dependencies or the build.

## Evidence

Everything goes in `$EVIDENCE`, outside the repository: screenshots, logs, and `server.jsonl` with every model call, resume read and refused connection. Open every screenshot.

## Clean up

In a new shell, paste the `RUN=… EVIDENCE=…` line that Launch printed first.

```sh
ours() {
  { ps -axww -o pid=,ppid=,command=; echo "== folders"; lsof -a -u "$(id -u)" -d cwd -Fpn 2> /dev/null; } | RUN=${RUN:?} ME=$$ awk '
    /^== folders$/ { folders = 1; next }
    !folders { pid = $1; parent[pid] = $2; sub(/^ *[0-9]+ +[0-9]+ /, ""); command[pid] = $0; if (index($0, ENVIRON["RUN"] "/")) hit[pid] = 1; next }
    /^p/ { pid = substr($0, 2) }
    /^n/ && index(substr($0, 2) "/", ENVIRON["RUN"] "/") == 1 { hit[pid] = 1 }
    END { me = ENVIRON["ME"]; for (pid in hit) mine[pid] = command[pid] != command[me]; for (p = me; p > 1; p = parent[p]) mine[p] = 0; for (pid in mine) if (mine[pid]) print pid }'
}
clean_up() {
  [ -n "$RUN" ] && [ -f "$RUN/.verify-run" ] || { echo "STOP: RUN is not the folder of a run"; return 1; }
  ours | xargs kill 2> /dev/null; for i in $(seq 20); do [ -z "$(ours)" ] && break; sleep 0.5; done
  ours | xargs kill -9 2> /dev/null; sleep 0.5; [ -z "$(ours)" ] && echo "all processes stopped" || { echo "STILL RUNNING:" $(ours); return 1; }
  rm -rf "${RUN:?}" && CHECKED= && echo "run folder removed"
  ls "$EVIDENCE"; echo "evidence: $EVIDENCE"; git --no-pager status --short
}
clean_up
```

`ours` finds processes by the run folder's unique name, in their command or as their working folder, so it also works after a crash or Ctrl-C. Keep `$EVIDENCE`. The checkout must show only your own changes.

## Report

Give each step you ran, the line that proves it, the screenshot paths and the evidence path. Say that the model and the resume were stand-ins. Not covered: answer quality, BotID and the deployed site.
