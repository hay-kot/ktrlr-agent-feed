# Agent snippet

Paste this into a `CLAUDE.md` or `AGENTS.md` that your agents read. It is the short form of the `agent-feed` skill, for agents that do not load the skill.

````markdown
## Agent Feed

In ktrlr, the person reads an Agent Feed pane beside this session. Post a card there when you have something they should see or act on: a PR that waits on them, a finished result, a decision you need, a link they need. No progress chatter, no CI state, no copy of the chat.

A card is a kv record: namespace `feed`, key `<session>/<card-id>`, where `<session>` is `${KTRLR_SESSION##*/}`. Writing the same key replaces the card, so use ids that say what the card is and reuse them for updates.

```sh
S=${KTRLR_SESSION##*/}
ktrl kv set feed "$S/result" '{"type":"markdown","title":"Tests","body":"All 120 pass on main.","tone":"success"}'
ktrl kv set feed "$S/pr-acme-api-42" '{"type":"pr","url":"https://github.com/acme/api/pull/42","note":"Why to look"}'
ktrl kv set feed "$S/doc" '{"type":"link","url":"https://...","title":"Design doc","body":"Section 3 is open"}'
ktrl kv delete feed "$S/result"
```

Or the ktrl MCP tools `kv_set` / `kv_list` / `kv_delete` with `ns: "feed"`. `tone` is optional: info, success, warning, danger. Build long bodies with `jq -nc --arg body ...`.

Open the pane once before the first card, unless `ktrl kv get feed-panes "$S"` shows a beat under 30 s old:

```sh
ktrlr do pane.split "{\"direction\":\"right\",\"pane\":\"adopt:p:$HC_TERMINAL_ID\",\"view\":\"agent-feed\",\"props\":{\"feed\":\"$S\",\"share\":0.3}}"
```

Without `HC_TERMINAL_ID`, use `ktrlr do tab.new '{"space":"<session>","view":"agent-feed","props":{"feed":"<session>"},"focus":false}'`.
````
