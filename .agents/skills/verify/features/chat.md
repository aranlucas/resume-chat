# Chat

A visitor asks about the resume and reads a streamed answer. The browser keeps the conversation; each request sends it whole, and the server adds the resume.

## Sub-features

- Ask in the box, from a suggested question or from an experience row
- Markdown answers whose links open in a new tab, and whose pictures are not loaded
- Follow-up questions with history
- New conversation

## How to get to it (user POV)

Open `/`, type in "Your question" and press Ask.

## Driving it with playwright-cli

Preconditions: Doctor passed.

1. Ask a question. The answer appears as Markdown, the question box has the focus, and the model got the resume.

   ```sh
   visit / && ask 'What does he know?' && shows 'He knows pangolin.'
   equal 'focus' "$(pw --raw eval '() => document.activeElement.id')" '"question"'
   equal 'model call' "$(last_call)" 'system,user with resume, retry false'
   equal 'bold and link' "$(pw --raw eval '() => { const a = document.querySelector("[role=log] a[href=\"https://github.com/example\"]"); return [document.querySelector("[role=log] strong")?.textContent, a?.target, a?.rel].join(" "); }')" '"pangolin _blank noopener noreferrer"'
   ```

2. Ask a follow-up. The history goes along and both questions stay on the page.

   ```sh
   ask 'Tell me more.' && shows 'Tell me more.' && act run-code 'async page => { await page.locator("[role=log] strong").nth(1).waitFor({ timeout: 15000 }); }'
   equal 'model call' "$(last_call)" 'system,user,assistant,user with resume, retry false'
   shows 'What does he know?'; act screenshot --filename=chat.png; stayed_local
   ```

3. Start over, type half a question, then ask from an experience row. The old text is gone, only the new question is sent, and the typed one stays in the box.

   ```sh
   press_button 'New conversation' && hides 'Tell me more.' && act fill "getByRole('textbox', { name: 'Your question' })" 'Half a' && act click 'getByRole("button", { name: "Ask about Example Company" }).filter({ visible: true })' && shows 'He knows pangolin.'
   equal 'model call' "$(last_call)" 'system,user with resume, retry false'
   equal 'question names the company' "$(jq -rs '[.[] | select(.event == "model")][-1].messages[-1].content | tostring | contains("Example Company")' "$LOG")" true
   equal 'typed question' "$(pw --raw eval '() => document.querySelector("#question").value')" '"Half a"'
   stayed_local
   ```

4. Get an answer with two pictures from another host, one in Markdown and one in HTML. The page shows their descriptions and asks no other host for anything.

   ```sh
   visit / && ask 'PICTURE please' && shows 'first picture' && shows 'second picture' && shows 'He knows pangolin.'
   equal 'pictures' "$(pw --raw eval '() => document.querySelectorAll("[role=log] img").length')" 0; stayed_local
   ```

## Gotchas

- The page needs the run's own `*.localhost` address; the browser cannot resolve any other name.
- Reloading drops the conversation. That is by design.
