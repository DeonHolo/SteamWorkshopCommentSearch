# Changelog

## 1.3.0

- Cache loaded comments (including partial progress after stopping) in the browser for up to 24 hours so refreshing the page restores them automatically without refetching.
- Remove the internal `(4x parallel)` label from the loading status line.

## 1.2.1

- Fix Author only matching only the comment author header and Steam profile ID instead of scanning comment body text, so quoting someone with `[author]` no longer produces false matches.
- Support multi-author Workshop items by reading all listed creators from the Created By sidebar (including when Steam omits the inline `[author]` badge).
- Preserve Steam's thread `extended_data` during batch requests so native author badges stay intact in loaded comments.

## 1.2.0

- Match the native Steam Workshop comment header, inherited font, and dark recessed checkbox style instead of custom colors and browser defaults.
- Clone the comment speech-bubble icon directly from the Steam Workshop page header.
- Restyle the search box, buttons, and keyword highlights to match Steam's comment input and subtle blue/slate controls.

## 1.1.0

- Fetch comments in parallel in batches of 500 with automatic throttling on rate limits.
- Index loaded comments in memory and render 500 matches at a time with a Show more button so large threads stay responsive.
- Resume loading from already-fetched batches after stopping instead of starting over from the top.
