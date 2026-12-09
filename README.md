# ktrlr-agent-feed

A [ktrlr](https://github.com/hay-kot/ktrlr) plugin that gives every session a pane of cards beside its agent. Agents post pull requests that wait on you, results, decisions and links there, so they don't get buried in the conversation.

![The Agent Feed pane](docs/screenshot.png)

- Cards are plain records in the ktrl daemon's kv store (namespace `feed`, key `<session>/<card>`). An agent writes one with `ktrl kv set` or the `kv_set` MCP tool. There is no CLI to install.
- Kinds: Markdown notes, GitHub PRs (title, state, review and checks read live with `gh`), links, and any kind of your own, which shows as a note.
- The switch at the top shows this chat's cards, every card from the same workspace or repo, or all cards.
- The plugin ships the pane (a mod with the view kind `agent-feed`) and the `agent-feed` skill that tells agents when and how to post.

## Requirements

- ktrlr 0.1.209 or later, on a Mac (the pane draws in the app window).
- `gh`, logged in, for PR cards.
- `jq` is handy for agents that build card JSON in a shell. The skill uses it.

## Install

### From git

```sh
ktrl plugin install agent-feed@github.com/hay-kot/ktrlr-agent-feed
```

That follows the `main` branch. For a release, add its version (`agent-feed@github.com/hay-kot/ktrlr-agent-feed:0.1.0`, the tag `agent-feed-v0.1.0`). The first install from a source asks you to trust it. `ktrl plugin update agent-feed` fetches a newer copy.

### From a clone

Use this when you want to edit the plugin. ktrlr reads the clone in place, so a `git pull` or an edit there is live.

```sh
git clone https://github.com/hay-kot/ktrlr-agent-feed ~/code/ktrlr-agent-feed
ktrl plugin collection add ~/code/ktrlr-agent-feed
```

### Enable

A new plugin comes switched on. Check with `ktrl plugin list` (look for `agent-feed` with `state: ok`), and switch it with `ktrl plugin enable agent-feed` or `ktrl plugin disable agent-feed`, or in Settings > Plugins.

## Give agents the instructions

The pane does nothing until agents post to it. Give them the skill or the snippet:

- **Chats in an agent workspace:** add `agent-feed:agent-feed` to the workspace's `skills:` in its `agent-workspace.yaml` (or pick it in the workspace editor).
- **Code sessions:** ktrlr does not pass plugin skills to code sessions yet. Paste [docs/agent-snippet.md](docs/agent-snippet.md) into the `CLAUDE.md` or `AGENTS.md` your agents read, or link the skill into your agent's skill folder, for example `ln -s ~/code/ktrlr-agent-feed/agent-feed/skills/agent-feed ~/.claude/skills/agent-feed`.

The agent needs `ktrl` (on PATH in every ktrlr session) or the ktrl MCP server to post, and `ktrlr` to open the pane.

## Use

Open the pane by hand from the command palette ("Open the Agent Feed beside this pane") or the pane menu ("Split right with Agent Feed"). An agent opens it beside its own terminal with:

```sh
S=${KTRLR_SESSION##*/}
ktrlr do pane.split "{\"direction\":\"right\",\"pane\":\"adopt:p:$HC_TERMINAL_ID\",\"view\":\"agent-feed\",\"props\":{\"feed\":\"$S\",\"share\":0.3}}"
```

and posts with:

```sh
ktrl kv set feed "$S/tests" '{"type":"markdown","title":"Tests","body":"All 120 pass on main.","tone":"success"}'
```

[docs/cards.md](docs/cards.md) has the card format, the key convention, the kinds and how to add your own.

## Uninstall

- Installed from git: `ktrl plugin remove agent-feed`.
- From a clone: `ktrl plugin collection remove <path of the clone>`.

Cards stay in the kv store either way. To delete them all: `ktrl kv list feed --limit 5000 | jq -r '.entries[].key' | while read -r k; do ktrl kv delete feed "$k"; done`.

## Troubleshooting

| Symptom | Check |
|---|---|
| `pane.split` says the view kind is unknown | The plugin is off or broken: `ktrl plugin list` (state and problems), `ktrl plugin enable agent-feed`, and `ktrlr status` for mod load errors. |
| The pane opens but stays empty | The pane's feed is its session id. Compare `${KTRLR_SESSION##*/}` with the keys in `ktrl kv list feed`, or try the All switch. |
| No workspace or repo in the switch | The pane looks up the session with `session.show`. A session the daemon no longer knows (deleted) has no scope, so its cards show only under its own chat and All. |
| A PR card shows an error | The pane runs `gh pr view <url>` on the Mac. Run it yourself: `gh auth status`, access to the repo. |
| An agent can't open the pane | `ktrlr` works only on the Mac that runs the window, and `HC_TERMINAL_ID` exists only in a terminal agent. A Conversation View agent opens a tab instead (see the skill). An agent on another machine posts with `ktrl kv set --machine <the Mac>` and leaves the pane to you. |
| Two panes for one session | An agent should check `ktrl kv get feed-panes <session>` first: an open pane writes it every 10 s. Close the extra pane. |
| The core plugin's Feed is also on | Both panes read the same cards. They have different view kinds (`feed` and `agent-feed`), so both can be on. |

## Development

```sh
mise install        # bun
mi test             # bun test test/  (the card model)
mi check            # ktrlr check agent-feed/mods/feed (needs ktrlr)
mi validate         # the plugin files against ktrlr's JSON schemas
```

The mod keeps everything that needs no window in `agent-feed/mods/feed/model.js`, which imports nothing from `gpui-kit` or `ktrlr`, so `bun test` runs it. `ktrlr check` loads and renders the mod once. Try a change in the app too: load your clone as a collection and post a card.

To release, bump `version` in `ktrlr-plugins.yaml`, then tag `agent-feed-v<version>` and push the tag.

## Roadmap

The design for agent cards in ktrlr (a plugin pane, with four pieces of core work) names what ktrlr still lacks. Each piece changes this plugin when it lands:

| ktrlr slice | Today | When it lands |
|---|---|---|
| Plugin tools in `plugin.yaml`, given to every session agent | Agents need the skill or the snippet, and code sessions get no plugin skills. | Declare `post` and `remove` tools (a kv write to `feed/{session}/{id}`) in `plugin.yaml`, so every agent gets `feed_post` with its session filled in. The skill shrinks to when to post. |
| Companion panes (`companion` in `mod.json`) | An agent opens the pane with `ktrlr do pane.split`, or a tab for a Conversation View agent. | Declare a companion on `feed` / `{session}/`. The app opens the pane beside the agent on its first card, once per session, and a closed pane stays closed. The open step and the heartbeat go away. |
| `watchKv` for mods | The pane polls `kv.list` every 2 s while the window shows. | Subscribe to `feed`, redraw on change, drop the poll. |
| `pr.show {url}` | PR cards run `gh pr view` from the mod every 2 minutes. | Read PRs through the op. No `gh` needed on the Mac. |
| Card actions (`actions: [{label, command, args}]`) | Cards have fixed buttons. | Draw a button per action that runs an app command, so a card can open a file, a Drive doc or a diff. |
| Session group (Plan, Changes, Branch & PR, Subagents) | Not drawn. | Draw it above the agent's cards from `conversation.show` and `diff.changes`, once conversation and diff subscriptions exist. |

The design also proposes shipping the Agent Feed in ktrlr's built-in plugin. If that happens, this repo becomes the place to fork it from.
