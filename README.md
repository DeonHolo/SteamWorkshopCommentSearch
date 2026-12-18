# Steam Workshop Comment Search

A lightweight Tampermonkey / Violentmonkey userscript that lets you **load and live-search all comments** on any Steam Workshop item page.

## Features
- **Fast batch loading:** Uses Steam's native comment render endpoint (`500` comments per request with a polite delay and automatic retry on HTTP 429), so even 2,000+ comments load in a few seconds.
- **Live search & keyword highlighting:** Filter comments by keyword, error message, mod name, or username as you type.
- **Author-only filter:** One-click toggle to show only `[author]` replies.
- **Stop anytime:** Cancel mid-load and still search everything fetched so far.
- **Zero dependencies:** Pure vanilla JavaScript, styled to match Steam's native UI.

## Installation
1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Install from either:
   - **GreasyFork:** [Steam Workshop Comment Search on GreasyFork](https://greasyfork.org/en/scripts/611603-steam-workshop-comment-search)
   - **GitHub (Raw):** [`steam-workshop-comment-search.user.js`](https://raw.githubusercontent.com/DeonHolo/SteamWorkshopCommentSearch/main/steam-workshop-comment-search.user.js)
3. Visit any Steam Workshop item page (`steamcommunity.com/sharedfiles/filedetails/?id=...`) and use the **Load All Comments** & search bar right above the comment section.

## License
MIT
