# Layout and theme

On a phone the profile, the questions and the box share one column, and the chat replaces the profile. From 1024 px wide the profile stays beside the chat.

## Sub-features

- Phone and desktop layout, on the chat and the resume page
- Dark theme, kept after a reload

## How to get to it (user POV)

Open `/` on a phone and on a computer. The sun or moon button changes the theme.

## Driving it with playwright-cli

Preconditions: Doctor passed.

1. Look at each page on both sizes. Nothing is wider than the screen, also with a long unbroken word.

   ```sh
   fits() { equal "$1 fits" "$(pw --raw eval '() => [...document.querySelectorAll("html, [role=log], [role=log] h2")].every((e) => e.scrollWidth <= e.clientWidth)')" true && act screenshot --filename="$1.png"; }
   look_at() { act resize "$2" "$3" && visit / && fits "home-$1" && ask "Which $(printf 'long%.0s' $(seq 50)) skills?" && shows 'He knows pangolin.' && fits "chat-$1" && equal "profile beside the chat on $1" "$(pw --raw eval '() => document.querySelector("aside").getClientRects().length > 0')" "$4" && visit /resume && fits "resume-$1"; }
   look_at phone 390 844 false
   look_at desktop 1280 800 true
   ```

2. Switch to dark and reload. The page stays dark, without errors.

   ```sh
   act set-color-scheme light && act localstorage-clear && visit / && press_button 'Switch to dark theme' && act reload
   equal 'theme after a reload' "$(pw --raw eval '() => [document.documentElement.classList.contains("dark"), getComputedStyle(document.body).backgroundColor !== "rgba(0, 0, 0, 0)", localStorage.theme].join(" ")')" '"true true dark"'
   act screenshot --filename=dark.png; press_button 'Switch to light theme'; stayed_local
   ```

3. Open `home-phone.png`, `chat-phone.png`, `chat-desktop.png` and `dark.png`. Look for cut-off text, overlaps and unreadable colours.

## Gotchas

- The name in the heading is part of the page; the name above a phone chat comes from the resume.
