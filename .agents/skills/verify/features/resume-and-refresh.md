# Resume and refresh

`/resume` shows the published Markdown. It is cached for 30 days, and the resume project's deploy calls `POST /api/revalidate` to refresh it.

## Sub-features

- Resume page, and the way back to the chat
- Refresh on request, for the page and for what the model gets
- The last copy stays when the resume API is down

## How to get to it (user POV)

Press "Resume" or "Check the resume" on `/`.

## Driving it with playwright-cli

Preconditions: Doctor passed. The stand-in resume is in `$RUN/resume`; `resume_is NAME` publishes a new one.

1. Publish a new name. The cached page does not change by itself.

   ```sh
   name_on() { [ -n "$CHECKED" ] && curl -s "$URL/resume" | grep -oE '(Fictional|Revised) Candidate' | sort -u | paste -sd, -; }
   refresh() { [ -n "$CHECKED" ] && READS=$(events resume) && equal refresh "$(curl -s -X POST "$URL/api/revalidate")" '{"revalidated":true}' && name_on > /dev/null && for i in $(seq 20); do [ "$(events resume)" -gt "$READS" ] && break; sleep 0.5; done && equal 'resume was read again' "$(( $(events resume) > READS ))" 1; }
   BEFORE=$(name_on); [ -n "$CHECKED" ] && resume_is 'Revised Candidate'; sleep 1; equal 'cached page' "$(name_on)" "${BEFORE:-no name}"
   ```

2. Refresh. The page changes, and the model gets the new text.

   ```sh
   refresh && for i in $(seq 20); do [ "$(name_on)" = 'Revised Candidate' ] && break; sleep 0.5; done; equal 'resume page' "$(name_on)" 'Revised Candidate'
   visit /resume && shows 'Revised Candidate' && act screenshot --filename=resume.png; stayed_local
   act click 'getByRole("link", { name: "Ask Lucas" })' && ask 'Who is it?' && shows 'He knows pangolin.'
   equal 'model got the new resume' "$(jq -rs '[.[] | select(.event == "model")][-1].messages[0].content | contains("Revised Candidate")' "$LOG")" true
   ```

3. Take the resume API down and refresh. Visitors keep the last copy, and the chat still answers.

   ```sh
   [ -n "$CHECKED" ] && rm -f "${RUN:?}/resume/resume.json" "${RUN:?}/resume/resume.md"; refresh; sleep 2
   equal 'resume page' "$(name_on)" 'Revised Candidate'
   visit / && ask 'Still there?' && shows 'He knows pangolin.' && equal 'model call' "$(last_call)" 'system,user with resume, retry false'; stayed_local
   [ -n "$CHECKED" ] && resume_is 'Revised Candidate'
   ```

## Gotchas

- The first visit after a refresh still gets the old page: it starts the update.
- With the resume API down, `app.log` shows a failed revalidation. That is the point of step 3.
