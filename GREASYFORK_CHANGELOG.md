## 1.2.1

- Fix Author only matching only the comment author header and Steam profile ID instead of scanning comment body text, so quoting someone with `[author]` no longer produces false matches.
- Support multi-author Workshop items by reading all listed creators from the Created By sidebar (including when Steam omits the inline `[author]` badge).
- Preserve Steam's thread `extended_data` during batch requests so native author badges stay intact in loaded comments.
