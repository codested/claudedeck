# claudedeck

A Stream Deck plugin that puts your Claude Desktop Code sessions on the keys. Each key shows
one session and what it is doing; press it and Claude Desktop opens that session. Sessions you
archive drop off, new ones take the next free key, and the last key starts a new session.

## Reading a key

![Key states](docs/key-states.png)

The session open in Claude Desktop shows its state as the background colour:

- Grey: idle
- Blue with a light band sweeping across: working
- Amber, pulsing: waiting for you
- Red: the last turn ended in an error

Every other session keeps a dark background and shows its state as a border:

- No border: idle, nothing new
- Blue with a glow travelling round it: working
- Amber: finished something while you were in another session
- Amber, pulsing: waiting for you
- Red: the last turn ended in an error

A teal border with a glow travelling round it means the session is idle, but a subagent or
background command it started is still running.

- Bottom left: running subagents (Claude's spark) and background commands or monitors (an eye),
  each with a count
- Bottom right: one icon for the session's latest pull request: grey draft, green ready for
  review, amber spinner while checks run, red when checks fail, purple when merged; none once
  closed

## Requirements

- macOS, Stream Deck 7.1 or later, Claude Desktop with Code sessions
- Node.js 20 or later to build
- The GitHub CLI (`gh`), signed in, for pull request checks; without it, keys show only the
  state Claude Desktop recorded for the pull request

## Install

```bash
npm install
```

```bash
npm run build
```

Stream Deck loads plugins you build yourself only in developer mode:

```bash
npx @elgato/cli dev
```

```bash
npm run link
```

```bash
npm run restart
```

Then drag the "Claude session" action from the "Claude" category onto every key of a page.
Keys fill in order, left to right and top to bottom; the last one becomes "New session".

## Commands

The plugin listens on `127.0.0.1:47321` (set `CLAUDE_DECK_PORT` to change it):

| Command | What it does |
| --- | --- |
| `curl localhost:47321/status` | Lists the keys and what each shows |
| `curl localhost:47321/open/2` | Opens the session on key 2 |
| `curl "localhost:47321/flash?text=Deploy%20done&bg=%232ea043&seconds=3"` | Shows a message on every key |
| `curl "localhost:47321/key/5?text=Hi&bg=%23d29922&seconds=0"` | Shows a message on key 5; `seconds=0` keeps it until `clear` |
| `curl localhost:47321/clear` | Removes all messages |

## Where the data comes from

Claude Desktop has no public API for its sessions, so the plugin reads what the app and
Claude Code leave on disk. An app update can change these files and break a part of the plugin.

- Sessions: `~/Library/Application Support/Claude/claude-code-sessions/**/local_*.json`
- Which session is open: Claude Desktop's log, `~/Library/Logs/Claude/main.log`, which records a
  switch at once; the session files catch up only 1–3 seconds later
- Subagents: `~/.claude/projects/<project>/<session>/subagents/*.meta.json`
- Background commands and monitors: each session's `tasks/*.output` in the temp folder, minus
  those the transcript reports finished
- Pull request checks: `gh pr view`, every minute while a pull request is open
- Opening a session: `claude://code/continue?session=<id>`; a new one: `claude://code/new`

## Develop

After a change:

```bash
npm run build && npm run restart
```

Logs are in `com.personal.claude-sessions.sdPlugin/logs/` and `~/Library/Logs/ElgatoStreamDeck/`.

## Licence

MIT. Pull request and check icons are [GitHub Octicons](https://github.com/primer/octicons)
(MIT).
