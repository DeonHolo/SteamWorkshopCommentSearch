# Steam Workshop Comment Search

A lightweight Tampermonkey / Violentmonkey userscript that lets you **load and live-search all comments** on any Steam Workshop item page.

<p align="center">
  <img src="https://i.imgur.com/TYIrxVJ.png" alt="Steam Workshop Comment Search preview" />
</p>

## Features
- **Fast parallel loading:** Fetches comments in parallel in batches of 500 using Steam's native comment endpoint with automatic throttling on HTTP 429 rate limits.
- **Instant search on huge threads:** Indexes loaded comments in memory and renders 500 matches at a time (with a **Show more** button) so even 20,000+ comment pages stay responsive.
- **Stop & resume:** Cancel mid-load at any time and click **Resume** to pick up where you left off without starting over from the top.
- **Author-only filter:** One-click toggle to show only `[author]` replies.
- **Native Steam styling:** Matches Steam Workshop's comment header, inherited font, dark recessed checkbox, search input, and button styling.

## Installation
1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Install from either:
   - **GreasyFork:** [Steam Workshop Comment Search on GreasyFork](https://greasyfork.org/en/scripts/611603-steam-workshop-comment-search)
   - **GitHub (Raw):** [`steam-workshop-comment-search.user.js`](https://raw.githubusercontent.com/DeonHolo/SteamWorkshopCommentSearch/main/steam-workshop-comment-search.user.js)
3. Visit any Steam Workshop item page (`steamcommunity.com/sharedfiles/filedetails/?id=...`) and use the **Load All Comments** & search bar right above the comment section.

## License
MIT
