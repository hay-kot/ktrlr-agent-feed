---
name: agent-feed
description: Post cards to the person's Agent Feed pane beside this session in ktrlr -- pull requests that need their review, results, decisions and links -- by writing kv records with ktrl. Use when work produces something the person should see or act on, instead of leaving it buried in the conversation.
---

# Agent Feed

The person reads an Agent Feed pane beside this session in ktrlr. Each card is one record in the ktrl daemon's kv store: namespace `feed`, key `<session id>/<card id>`, value a JSON object. Post a card when you have something they should look at or act on. Keep the conversation for the conversation.

## Post, list, remove

Your session id is the last part of `KTRLR_SESSION`:

```sh
S=${KTRLR_SESSION##*/}
ktrl kv set feed "$S/<card-id>" '<card json>'     # post or replace
ktrl kv list feed --prefix "$S/"                  # your cards
ktrl kv delete feed "$S/<card-id>"                # remove one
```

With the ktrl MCP server, use `kv_set {ns: "feed", key: "<session id>/<card-id>", value: {...}}`, `kv_list` and `kv_delete` the same way.

Writing an existing key replaces that card and moves it to the top. Pick ids that say what the card is (`import-report`, `deploy-status`), and reuse them when you update.

## Cards

| `type` | Fields | Notes |
|---|---|---|
| `markdown` | `body`, optional `title` | results, summaries, decisions |
| `pr` | `url`, optional `note` | the pane reads title, state, review and checks live from GitHub. Use id `pr-<owner>-<repo>-<number>` |
| `link` | `url`, optional `title`, `body` | a doc, dashboard or issue |
| your own | `title`, `body`, `url` | shows as a note with the kind's name |

Every card takes an optional `tone`: `info`, `success` (shows "Done"), `warning` (shows "Attention") or `danger` (shows "Problem"). Leave it off unless it tells the person something.

Build JSON with `jq` when the body is more than a line, so quotes and newlines stay safe:

```sh
ktrl kv set feed "$S/import-report" "$(jq -nc --arg body "$(cat <<'EOF'
3 of 120 imports failed, all from one site:

| Site | Failures |
|---|---|
| example.com | 3 |

The fetcher got a 403 each time. No code change is needed yet.
EOF
)" '{type: "markdown", title: "Nightly import run", body: $body, tone: "warning"}')"

ktrl kv set feed "$S/pr-acme-api-42" \
  '{"type":"pr","url":"https://github.com/acme/api/pull/42","note":"Changes the retry policy. The risky part is `fetch.ts`."}'
```

## Open the pane

Open it once, before your first card in a session. Skip it when it already shows: `ktrl kv get feed-panes "$S"` answers `.value.at` (ms since epoch) while a pane is open, and a beat under 30 seconds old means it shows. If the person closed the pane, do not reopen it on your own.

From a terminal agent (`HC_TERMINAL_ID` is set), split it beside your pane, at 30% width:

```sh
ktrlr do pane.split "$(jq -nc --arg pane "adopt:p:$HC_TERMINAL_ID" --arg feed "$S" \
  '{direction: "right", pane: $pane, view: "agent-feed", props: {feed: $feed, share: 0.3}}')"
```

Without `HC_TERMINAL_ID` (a Conversation View agent), add it as a tab of your session instead:

```sh
ktrlr do tab.new "$(jq -nc --arg s "$S" \
  '{space: $s, view: "agent-feed", props: {feed: $s}, name: "Agent Feed", focus: false}')"
```

`ktrlr` works only on the Mac that runs the window. On another machine, post cards with `ktrl kv set --machine <that Mac's name>` and leave the pane to the person.

## What deserves a card

- A pull request that waits on the person's review or decision.
- A finished result: what changed, a report, a test run that matters.
- A decision or question you cannot settle yourself, with the options.
- A link to a document, dashboard or issue they need.

Do not post progress chatter, CI state the PR card already shows, a copy of what you said in the chat, or one card per small step. A few cards that each earn their place beat a long feed. Write titles and notes that make sense outside this conversation: the pane's Workspace and All views show your cards next to other sessions'. Delete a card when it no longer applies.
