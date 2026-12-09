# Card format

A card is one record in the ktrl daemon's kv store on the Mac that runs the ktrlr window.

- Namespace: `feed`
- Key: `<session id>/<card id>`
- Value: a JSON object

The session id is the last part of `KTRLR_SESSION` (`m-abc/s-doz5fbqk` gives `s-doz5fbqk`). It is also the id of the session's space in the app, so every chat and code session has its own feed. The card id is anything without a `/`. Writing the same key again replaces the card and moves it to the top.

The pane shows cards newest first, by when the record last changed. The x on a card deletes its record.

## Fields

Every card:

| Field | Required | Meaning |
|---|---|---|
| `type` | yes | `markdown`, `pr`, `link`, or a kind of your own. `kind` works in its place, and `note` is the same as `markdown` |
| `title` | no | the card's heading |
| `tone` | no | `info`, `success`, `warning` or `danger`. The pane shows it as a chip that says Info, Done, Attention or Problem. Any other value is ignored |

Per kind:

| `type` | Fields | What the pane does |
|---|---|---|
| `markdown` | `body` (Markdown) | draws the body; Copy puts the title and body on the clipboard |
| `pr` | `url` (a GitHub pull request), `note` (Markdown) | reads the title, state, review, checks and size with `gh pr view` on the Mac, every 2 minutes; Open in GitHub and Copy context buttons |
| `link` | `url`, `body` (Markdown) | the title (or the url) opens the link |
| anything else | `title`, `body`, `url` | drawn as a note: the title as its heading, the body, the url as a link, and the kind's name in small print. Extra fields are kept in the record and ignored by the pane |

The pane fills in where a card came from (the session's agent workspace, else its repo, and the session's name) by looking up the session. A card may also carry `scope`, `scope_label` and `session_name` itself; those win. Cards written by the core plugin's `ktrl-feed` carry them.

## Conventions

- A PR card's id is `pr-<owner>-<repo>-<number>`, so posting the same PR again updates its card instead of adding one.
- A card you update over time (a deploy, a status) gets a stable id such as `deploy-status`.
- A new kind of your own needs no change here. Add a drawing for it to `mods/feed/main.js` when the note form is not enough.

## Examples

```sh
S=${KTRLR_SESSION##*/}

ktrl kv set feed "$S/import-report" "$(jq -nc --arg body "$(cat report.md)" \
  '{type: "markdown", title: "Nightly import run", body: $body, tone: "warning"}')"

ktrl kv set feed "$S/pr-acme-api-42" \
  '{"type":"pr","url":"https://github.com/acme/api/pull/42","note":"Changes the retry policy. The risky part is `fetch.ts`."}'

ktrl kv set feed "$S/deploy-status" \
  '{"type":"deploy","title":"Prod deploy","body":"v1.2.0 is out on 3 of 3 hosts.","url":"https://ci.example.com/run/88","tone":"success"}'

ktrl kv list feed --prefix "$S/"
ktrl kv delete feed "$S/deploy-status"
```

Through the ktrl MCP server the same calls are `kv_set {ns: "feed", key: "<session>/<card>", value: {...}}`, `kv_list {ns: "feed", prefix: "<session>/"}` and `kv_delete {ns: "feed", key: "<session>/<card>"}`.

An agent on another machine writes to the Mac's store with `--machine <the Mac's name>` (or `machine` in the MCP call). The pane draws only on the Mac that runs the window.

## The pane's heartbeat

An open pane writes `feed-panes/<session id>` (`{"at": <ms since epoch>}`) every 10 seconds and deletes it when it closes. A beat under 30 seconds old means the feed already shows somewhere, so an agent can skip opening a second pane.
