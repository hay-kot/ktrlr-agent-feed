// The feed's card model: how a kv record becomes a card, which cards a pane
// shows, and what Copy puts on the clipboard. Nothing here imports gpui-kit or
// ktrlr, so `bun test` runs it outside the app.

export const NS = "feed";
export const PANES_NS = "feed-panes";
export const VIEW = "agent-feed";
export const TONES = ["info", "success", "warning", "danger"];

// `note` is the design doc's name for a markdown card; `kind` is accepted
// beside `type` so a card written to that shape still reads.
const ALIASES = { note: "markdown", md: "markdown" };

export function cardKind(value) {
  const raw = String(value?.type ?? value?.kind ?? "markdown").toLowerCase();
  return ALIASES[raw] ?? raw;
}

export function isKnownKind(kind) {
  return kind === "markdown" || kind === "pr" || kind === "link";
}

// A kv entry ({key, value, version, updated_at}) as a card, or null for a
// value that is not an object.
export function toCard(entry) {
  if (!entry || !entry.value || typeof entry.value !== "object" || Array.isArray(entry.value)) return null;
  const slash = entry.key.indexOf("/");
  const updated = Date.parse(entry.updated_at);
  return {
    ...entry.value,
    type: cardKind(entry.value),
    tone: TONES.includes(entry.value.tone) ? entry.value.tone : undefined,
    key: entry.key,
    feed: slash < 0 ? entry.key : entry.key.slice(0, slash),
    id: slash < 0 ? entry.key : entry.key.slice(slash + 1),
    version: entry.version,
    updated: Number.isNaN(updated) ? 0 : updated,
  };
}

export function toCards(entries) {
  return (entries ?? [])
    .map(toCard)
    .filter(Boolean)
    .sort((a, b) => (b.updated - a.updated) || a.key.localeCompare(b.key));
}

// Keys and versions together change whenever any card is added, edited or
// removed, so the pane redraws only then.
export function signature(cards) {
  return cards.map((c) => `${c.key}@${c.version}`).join("|");
}

// Fills a card's scope, scope_label and session_name from its feed's session
// (`origins`: feed id -> {scope, scope_label, session_name} or null), so an
// agent writes only the card. Fields the card carries itself win.
export function withOrigin(cards, origins) {
  return cards.map((c) => {
    const o = origins.get(c.feed);
    if (!o) return c;
    return { ...c, scope: c.scope ?? o.scope, scope_label: c.scope_label ?? o.scope_label, session_name: c.session_name ?? o.session_name };
  });
}

// A card belongs to a chat by its key, and to a workspace (or repo) by the
// `scope` withOrigin gives it. A card without a scope still shows in its own
// chat's workspace view.
export function visible(cards, scope, feed, own) {
  if (scope === "all") return cards;
  if (scope === "workspace" && own) return cards.filter((c) => c.feed === feed || c.scope === own.id);
  return cards.filter((c) => c.feed === feed);
}

// The pane's feed: an explicit `feed` prop (an agent's pane.split passes one), else
// its space's id. A session's space id is its bare session id, the one agents
// key cards by; `session` can carry a machine prefix, so it comes last.
export function feedId(p) {
  return p?.feed || p?.space || p?.session || "default";
}

export function parsePrUrl(url) {
  const m = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(url || "");
  return m ? { repo: m[1], num: Number(m[2]) } : null;
}

export function cardLabel(c) {
  if (c.type === "pr") {
    const ref = parsePrUrl(c.url);
    return ref ? `${ref.repo} #${ref.num}` : "Pull request";
  }
  if (c.type === "link") return "Link";
  if (c.title) return c.title;
  if (c.type === "markdown") return "Note";
  return c.type.charAt(0).toUpperCase() + c.type.slice(1);
}

// gh mixes two kinds of check: CheckRun (status + conclusion) and
// StatusContext (state).
export function checkSummary(rollup) {
  const s = { pass: 0, fail: 0, pending: 0 };
  for (const c of rollup ?? []) {
    if (c.__typename === "StatusContext") {
      if (c.state === "SUCCESS") s.pass++;
      else if (c.state === "PENDING" || c.state === "EXPECTED") s.pending++;
      else s.fail++;
    } else if (c.status !== "COMPLETED") s.pending++;
    else if (["SUCCESS", "NEUTRAL", "SKIPPED"].includes(c.conclusion)) s.pass++;
    else s.fail++;
  }
  return s;
}

export function prState(pr) {
  if (pr.isDraft && pr.state === "OPEN") return "draft";
  return String(pr.state ?? "").toLowerCase();
}

export function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

// What Copy puts on the clipboard: enough for another agent or a message to
// act on without opening the pane.
export function cardContext(c, pr) {
  if (c.type === "pr") {
    const ref = parsePrUrl(c.url);
    const lines = [`PR: ${pr?.title ?? c.title ?? ""}`.trimEnd(), c.url];
    if (pr) {
      const ck = checkSummary(pr.statusCheckRollup);
      const checks = ck.fail ? `${ck.fail} failing` : ck.pending ? `${ck.pending} pending` : ck.pass ? "passing" : "none";
      const review = pr.reviewDecision ? `, review: ${pr.reviewDecision.toLowerCase().replace(/_/g, " ")}` : "";
      lines.push(`${ref ? `${ref.repo} #${ref.num}` : ""} by ${pr.author?.login ?? "unknown"}: ${prState(pr)}${review}, checks ${checks}, +${pr.additions} -${pr.deletions}`);
      lines.push(`Branch: ${pr.headRefName} -> ${pr.baseRefName}`);
    }
    if (c.note) lines.push("", c.note);
    return lines.join("\n");
  }
  if (c.type === "link") {
    return [c.title ? `${c.title}: ${c.url}` : c.url, c.body ? `\n${c.body}` : ""].join("").trim();
  }
  const parts = [c.title ? `## ${c.title}\n` : "", String(c.body ?? "")];
  if (c.url) parts.push(`\n${c.url}`);
  return parts.join("\n").trim();
}

// The pane splits at half; this many pixels moved from its left edge bring it
// to `share` of the pair's width. Null when there is nothing to move.
export function shareOffset(width, share) {
  const s = Number(share);
  if (!s || s <= 0 || s >= 1 || !width) return null;
  const px = Math.round(width - width * 2 * s);
  return px > 0 ? px : null;
}
