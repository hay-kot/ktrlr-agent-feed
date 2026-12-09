// The feed's reads and writes: cards in the daemon's kv store, the pane's
// heartbeat, the session's scope, and the GitHub data behind PR cards.
import { daemonCall, exec } from "ktrlr";
import { NS, PANES_NS, toCards } from "./model.js";

export const POLL_MS = 2000;
export const HEARTBEAT_MS = 10000;
const PR_TTL_MS = 120000;
const PR_FIELDS = [
  "number", "title", "url", "state", "isDraft", "author", "reviewDecision",
  "statusCheckRollup", "additions", "deletions", "headRefName", "baseRefName",
].join(",");

// Every feed's cards: the pane filters by scope itself, so switching scope
// needs no new read. Mods have no kv subscription yet, hence the poll.
export async function listCards() {
  const r = await daemonCall("kv.list", { ns: NS, limit: 5000 });
  if (!r.ok) throw new Error(r.error.message);
  return toCards(r.result.entries);
}

// Where a feed's session belongs: its agent workspace, else its repo, with
// the session's name. Null when the daemon does not know the session (ended
// and deleted, or a feed id that is not a session).
export async function sessionOrigin(feed) {
  const r = await daemonCall("session.show", { session: feed });
  if (!r.ok) return null;
  const s = r.result;
  const name = s.name || undefined;
  if (s.workspace) {
    const w = await daemonCall("workspace.show", { workspace: s.workspace });
    return { scope: s.workspace, scope_label: w.ok ? w.result.name : s.workspace.split("/").pop(), session_name: name };
  }
  if (s.repo) return { scope: `repo:${s.repo}`, scope_label: s.repo, session_name: name };
  return { session_name: name };
}

// One record per feed while a pane shows it, so an agent can tell that its
// feed already shows (a beat under 30 s old) before it opens another pane.
export async function heartbeat(feed) {
  await daemonCall("kv.set", { ns: PANES_NS, key: feed, value: { at: Date.now() } });
}

export async function stopHeartbeat(feed) {
  await daemonCall("kv.delete", { ns: PANES_NS, key: feed });
}

export async function removeCard(key) {
  const r = await daemonCall("kv.delete", { ns: NS, key });
  if (!r.ok) throw new Error(r.error.message);
}

// There is no pr.show op yet, so PR cards read GitHub through the gh CLI on
// this computer.
export class PrCache {
  constructor() {
    this.entries = new Map();
  }

  get(url) {
    return this.entries.get(url) ?? null;
  }

  stale(url) {
    const e = this.entries.get(url);
    return !e || (!e.loading && Date.now() - e.at > PR_TTL_MS);
  }

  async load(url) {
    const prev = this.entries.get(url);
    this.entries.set(url, { ...prev, loading: true, at: prev?.at ?? 0 });
    try {
      const r = await exec("gh", ["pr", "view", url, "--json", PR_FIELDS], { timeout: 20000 });
      if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `gh exited ${r.code}`);
      this.entries.set(url, { data: JSON.parse(r.stdout), error: null, loading: false, at: Date.now() });
    } catch (e) {
      this.entries.set(url, { data: prev?.data ?? null, error: e.message, loading: false, at: Date.now() });
    }
  }
}
