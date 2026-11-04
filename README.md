# Movie Verdict

Select a film title in Chrome, right click, choose "Movie verdict for ...". A side panel shows a quick first impression: whether it is mainstream or not, its genres, a one line verdict, up to three scores from reputable sources, and links for the official trailer (YouTube search), reviews and where to watch (Google).

## Install (Mac, Chrome 116+)

1. Unzip and keep the `movie-verdict` folder somewhere permanent.
2. Open `chrome://extensions`, turn on Developer mode, click Load unpacked, pick the folder.
3. The settings page opens on install. Paste your Anthropic API key, click Test connection, then Save.
4. Select a title on any page, right click, Movie verdict.

## How it works

- The side panel calls the Anthropic Messages API directly with the web search tool, restricted to the source list in settings.
- One search per lookup by default (setting, up to 8). Each search costs about 1 cent. Output streams, so scores appear before the prose.
- Results are cached locally for 7 days (setting). The refresh button bypasses the cache.
- Scores and links come only from search results. A link that does not match a searched site is dropped.

## Notes

- Web search must be enabled for your organization in the Anthropic Console. If it is not, the panel shows the API error.
- Some publishers block Anthropic's search crawler (for example nytimes.com, theguardian.com, bbc.com). The API rejects the whole request if one is in the source list, so the extension removes any it reports and retries.
- Your key sits in extension storage on this machine. Set a spend limit on it.
- Default model is `claude-haiku-5-5`. Switch to `claude-sonnet-5-5` in settings for more careful summaries.
- If a title is ambiguous, the panel shows the film it resolved. Select more text, such as "Heat 1995", to pin it down.
- Settings has Test connection. It checks the key, model, search tool and source list without running a search.
