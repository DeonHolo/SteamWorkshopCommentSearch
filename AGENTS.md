# Repository Instructions — SteamWorkshopCommentSearch

## Release Workflow (GitHub + Manual GreasyFork Updates)
- **GitHub repo:** `https://github.com/DeonHolo/SteamWorkshopCommentSearch` (default branch: `main`)
- **Script file:** `steam-workshop-comment-search.user.js`
- **GreasyFork page:** `https://greasyfork.org/en/scripts/611603-steam-workshop-comment-search`
- **Source Sync:** **Disabled** on purpose. Do **not** enable GreasyFork Source Sync (it writes `Imported from URL` in History instead of real changelog notes).

### How to publish an update
1. Edit `steam-workshop-comment-search.user.js` and bump `@version` (only bump for public releases). Preserve the public filename, `@name`, `@namespace`, and identity.
2. Update `README.md` if user-facing features or install instructions changed.
3. Commit and push to `origin main` (do not publish or push unless the user requests it).
4. Post the update manually on GreasyFork (`Post a new version`) by pasting the updated `steam-workshop-comment-search.user.js` code and entering the changelog note in the History/changelog box.

### Public Changelog & GreasyFork History Style
- Public changelogs use **version-only headings with no dates**.
- Describe **user-visible changes since the previous public release**; omit internal iterations and already-public features.
- Keep GreasyFork History entries as short, direct plain sentences with no bullet prefixes or labels (e.g., `Fetch comments in parallel, render matches in batches of 500, and resume from where you left off after stopping.`).
