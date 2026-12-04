# Prompted

**Your year with Claude Code & Codex, as a Wrapped-style story.** Runs 100% on your machine, zero dependencies.

![Prompted story preview](docs/preview.png)

```bash
npx prompted-wrapped
```

It reads the logs already on your computer, writes `prompted-<year>.html` and opens it in your browser. Tap through the story with music, then download your summary card (1080×1920) and share it.

[Türkçe README](README.tr.md)

## What you get

- Your first prompt of the year, and how many you sent (guess first)
- Your peak hour (guess that too), longest streak, your wildest day and favorite weekday
- Total tokens, with an estimated API cost at list prices (cache reads and writes priced separately)
- Top repos, your Claude model mix, and how often you "cheated" with Codex
- Your prompt quirks: how often you said *please*, *still not working*, or heard *you're absolutely right*
- Lines of code you shipped together (from AI co-authored git commits)
- Your coder type: Midnight Architect, Prompt Novelist, Two-Worlds Diplomat and more
- A summary poster you can share straight to X, LinkedIn, WhatsApp or your phone's share sheet, or save as a 1080×1920 image

Slides that need data you don't have are skipped, so you still get a clean story with only a history file.

## The full year, even after the 30-day cleanup

Claude Code deletes transcripts after 30 days by default. Prompted rebuilds the year by combining:

| Source | What it gives |
|---|---|
| `~/.claude/history.jsonl` | Every prompt you typed: time, project, text |
| `~/.claude/projects/**/*.jsonl` | Recent detail: tokens, models, tool use |
| `~/.claude/stats-cache.json` | Daily token totals from `/stats` (kept after transcripts are gone) |
| `~/.claude.json` | When you first started Claude Code |
| `~/.codex/sessions`, `~/.codex/history.jsonl` | Codex sessions, prompts and tokens |
| git history | Your commits co-authored by Claude or Codex, and their line counts |

`CLAUDE_CONFIG_DIR`, `~/.config/claude` and `CODEX_HOME` are honoured. A prompt seen in several sources counts once; for daily tokens the larger source wins.

To make next year's story complete:

```bash
npx prompted-wrapped --keep-history
```

This sets `cleanupPeriodDays: 3650` in `~/.claude/settings.json` (a backup is saved next to it first).

## Privacy

- Nothing is sent anywhere. The only exception is `--github`, which counts your PRs through your own `gh` login.
- The HTML file contains the text of your first prompt of the year. Things that look like keys, tokens, passwords and emails are masked. Use `--hide-first` to leave it out entirely.
- `--doctor` shows which sources were found, using counts only.

## Options

```
--year 2026          Which year (default: this year)
--out file.html      Output file (default: ./prompted-<year>.html)
--lang en|tr         Story language (default: from your system)
--no-open            Don't open the browser
--no-git             Skip scanning git repositories
--roots a,b          Only scan these folders for git repos (default: home)
--github             Also count your Claude Code PRs on GitHub (gh CLI)
--hide-first         Don't show the text of your first prompt
--json               Also write the computed summary as JSON
--doctor             Show which data sources were found, then exit
--keep-history       Stop Claude Code from deleting transcripts after 30 days
```

Requires Node.js 18 or newer. Works on macOS, Linux and Windows.

## Development

```bash
npm test
```

Open `index.html` directly to see the story with sample data. Releases are published to npm by GitHub Actions when a `v*` tag is pushed.

## License

MIT. Not affiliated with Anthropic, OpenAI or Spotify.
