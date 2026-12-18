# Agent Instructions — SteamWorkshopCommentSearch

## Release & Sync Workflow (GitHub → GreasyFork)
- **GitHub repo:** `https://github.com/DeonHolo/SteamWorkshopCommentSearch` (default branch: `main`)
- **Script file:** `steam-workshop-comment-search.user.js`
- **GreasyFork page:** `https://greasyfork.org/en/scripts/611603-steam-workshop-comment-search`
- **GreasyFork Source Sync:** Enabled (**Automatic**) pointing to:
  `https://raw.githubusercontent.com/DeonHolo/SteamWorkshopCommentSearch/main/steam-workshop-comment-search.user.js`

### How to publish an update
1. Edit `steam-workshop-comment-search.user.js` and **bump `@version`** (semver, e.g. `1.1.0` → `1.1.1` or `1.2.0`). GreasyFork will not publish a new version unless `@version` increases.
2. Update `README.md` if user-facing features or install instructions changed.
3. Commit and push to `origin main`.
4. **GreasyFork sync:** GreasyFork automatically polls and pulls the new version from `raw.githubusercontent.com` (or click **Update and sync now** on the GreasyFork **Admin** tab to sync immediately).
5. **Changelog / History note:** GreasyFork's automatic Source Sync creates a new version entry with a **blank** changelog description (it does **not** import git commit messages). If a readable History entry is needed, keep it as a single short plain sentence (matching the author's style on other GreasyFork scripts, e.g. `Fetch comments in parallel and resume after stopping.`) and add/post it on GreasyFork's version update page.
