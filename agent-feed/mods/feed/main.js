// Agent Feed: a pane of cards an agent posts through the ktrl daemon's kv
// store. docs/cards.md in the repo has the card format.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { checking, panes, props, run, spaces, theme, tint, window, Chip } from "ktrlr";
import { HEARTBEAT_MS, POLL_MS, PrCache, heartbeat, listCards, removeCard, sessionOrigin, stopHeartbeat } from "./data.js";
import { NS, VIEW, ago, cardContext, cardLabel, checkSummary, feedId, isKnownKind, shareOffset, signature, visible, withOrigin } from "./model.js";

const ICON = (name) => `icons/ui/${name}.svg`;
// A tone is said in words on a chip, never by color alone.
const TONES = { info: ["Info", "outline"], success: ["Done", "success"], warning: ["Attention", "accent"], danger: ["Problem", "danger"] };

export default class Feed extends View {
  init(_props, cx) {
    this.feed = feedId(props());
    this.raw = [];
    this.all = [];
    this.cards = [];
    this.origins = new Map();
    this.scope = localStorage.getItem(`scope:${this.feed}`) || "chat";
    this.own = null;
    this.sig = "";
    this.error = null;
    this.loaded = false;
    this.prs = new PrCache();
    this.busy = new Set();
    if (checking()) return;
    this.poll(cx);
    cx.timer.every(POLL_MS, (cx) => {
      if (window()?.visible === false) return;
      this.poll(cx);
    });
    // Agents read this to skip opening a second pane for the same feed. It
    // beats while the window is hidden too: the pane still exists then.
    cx.spawn(async () => { await heartbeat(this.feed); });
    cx.timer.every(HEARTBEAT_MS, (cx) => cx.spawn(async () => { await heartbeat(this.feed); }));
  }

  async close(_cx) {
    if (!checking()) await stopHeartbeat(this.feed);
  }

  poll(cx) {
    cx.spawn(async (cx) => {
      try {
        const cards = await listCards();
        const sig = signature(cards);
        const changed = sig !== this.sig || !this.loaded || this.error;
        this.raw = cards;
        this.refilter();
        this.sig = sig;
        this.error = null;
        this.loaded = true;
        this.loadOrigins(cx);
        this.loadPrs(cx);
        if (changed) cx.notify();
      } catch (e) {
        if (this.error !== e.message) {
          this.error = e.message;
          cx.notify();
        }
      }
    });
  }

  refilter() {
    this.all = withOrigin(this.raw, this.origins);
    this.cards = this.visible();
  }

  // Each feed's session is looked up once per pane, so an agent writes only
  // the card and the workspace switch still knows where it came from.
  loadOrigins(cx) {
    const feeds = new Set([this.feed, ...this.raw.map((c) => c.feed)]);
    for (const feed of feeds) {
      if (this.origins.has(feed)) continue;
      this.origins.set(feed, null);
      cx.spawn(async (cx) => {
        const o = await sessionOrigin(feed).catch(() => null);
        if (!o) return;
        this.origins.set(feed, o);
        if (feed === this.feed && o.scope) this.own = { id: o.scope, label: o.scope_label };
        this.refilter();
        cx.notify();
      });
    }
  }

  loadPrs(cx) {
    for (const c of this.cards) {
      if (c.type !== "pr" || !c.url || !this.prs.stale(c.url)) continue;
      cx.spawn(async (cx) => {
        await this.prs.load(c.url);
        cx.notify();
      });
    }
  }

  // pane.split always halves the pane, so the share is applied once by moving
  // this pane's left border. The flag is kept per pane in localStorage so a
  // reload of the mod does not shrink it again.
  applyShare(size, cx) {
    const px = shareOffset(size.width, props()?.share);
    if (px === null || this.shared) return;
    this.shared = true;
    const space = spaces().find((s) => s.id === props()?.space);
    const tabs = new Set((space?.tabs ?? []).map((t) => t.id));
    const mine = panes().filter((p) => p.view === VIEW && (tabs.size === 0 || tabs.has(p.tab)));
    if (mine.length !== 1) return;
    const pane = mine[0].pane;
    const flag = `share-applied:${pane}`;
    if (localStorage.getItem(flag)) return;
    localStorage.setItem(flag, "1");
    run("pane.resize", { pane, direction: "right", px });
  }

  dismiss(card, cx) {
    this.busy.add(card.key);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await removeCard(card.key);
        this.raw = this.raw.filter((c) => c.key !== card.key);
        this.refilter();
        this.sig = signature(this.raw);
      } catch (e) {
        this.error = e.message;
      }
      this.busy.delete(card.key);
      cx.notify();
    });
  }

  visible(scope = this.scope) {
    return visible(this.all, scope, this.feed, this.own);
  }

  setScope(scope, cx) {
    this.scope = scope;
    localStorage.setItem(`scope:${this.feed}`, scope);
    this.cards = this.visible();
    this.loadPrs(cx);
    cx.notify();
  }

  scopeBar(t) {
    const options = [["chat", "This chat"], ...(this.own ? [["workspace", this.own.label]] : []), ["all", "All"]];
    return h_flex().px(10).pt(8).gap(4).flex_none().items_center()
      .children(options.map(([id, label]) => {
        const on = this.scope === id || (id === "chat" && this.scope === "workspace" && !this.own);
        return h_flex().id(`scope-${id}`).px(8).py(3).gap(5).rounded(5).items_center().text_size(11.5)
          .bg(on ? (t.tab_selected ?? t.selected) : "#00000000")
          .text_color(on ? t.foreground : t.muted)
          .hover((s) => s.bg(on ? (t.tab_selected ?? t.selected) : (t.tab_hover ?? t.hover)))
          .on_click((_e, cx) => this.setScope(id, cx))
          .child(div().max_w(160).truncate().child(label))
          .child(div().text_color(t.dim).child(String(this.visible(id).length)));
      }));
  }

  copy(card, cx) {
    cx.write_to_clipboard(cardContext(card, card.type === "pr" ? this.prs.get(card.url)?.data : null));
    this.copied = card.key;
    cx.notify();
    cx.timer.after(1500, (cx) => {
      if (this.copied === card.key) this.copied = null;
      cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    return v_flex().id("feed-root").size_full().bg(t.surface).text_color(t.foreground)
      .on_size_change((size, cx) => this.applyShare(size, cx))
      .child(this.scopeBar(t))
      .when(Boolean(this.error), (el) => el.child(
        div().mx(10).mt(8).p(8).rounded(6).bg(tint("danger", "wash")).text_size(12).text_color(t.danger ?? t.blocked).child(this.error)))
      .child(
        v_flex().id("feed-list").flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(10)
          .children(this.cards.length ? this.cards.map((c) => this.card(c, t, cx)) : [this.empty(t)]));
  }

  empty(t) {
    const hint = [
      "Nothing here yet.",
      "",
      "An agent posts a card by writing a kv record:",
      "",
      "```sh",
      `ktrl kv set ${NS} ${this.feed}/build '{"type":"markdown","title":"Build","body":"Green on main","tone":"success"}'`,
      `ktrl kv set ${NS} ${this.feed}/pr-owner-repo-1 '{"type":"pr","url":"https://github.com/owner/repo/pull/1"}'`,
      "```",
    ].join("\n");
    return div().p(4).text_size(12.5).text_color(t.muted)
      .child(this.loaded ? TextView.markdown("feed-empty", hint) : "Loading...");
  }

  card(c, t, cx) {
    const body = c.type === "pr" ? this.prBody(c, t, cx)
      : c.type === "link" ? this.linkBody(c, t)
      : this.noteBody(c, t);
    return v_flex().id(`card-${c.key}`).flex_none().rounded(8).border_1().border_color(t.border).bg(t.background)
      .when(this.busy.has(c.key), (el) => el.opacity(0.5))
      .child(this.cardTop(c, t, cx))
      .when(this.scope !== "chat" && c.feed !== this.feed, (el) => el.child(this.origin(c, t)))
      .child(v_flex().px(12).pb(10).gap(8).child(body));
  }

  origin(c, t) {
    const where = [c.scope_label, c.session_name].filter(Boolean).join(" / ") || c.feed;
    return div().px(12).pb(6).mt(-2).text_size(11).text_color(t.dim).truncate().child(where);
  }

  cardTop(c, t, cx) {
    const icon = c.type === "pr" ? "git-compare" : c.type === "link" ? "chevron-right" : "file-text";
    const label = cardLabel(c);
    const strong = c.type !== "pr" && c.type !== "link" && Boolean(c.title);
    return h_flex().px(12).pt(10).pb(6).items_center().gap(6)
      .child(svg(ICON(icon)).size(12).text_color(t.muted))
      .child(div().flex_1().truncate().text_size(12).text_color(strong ? t.foreground : t.muted).when(strong, (el) => el.font_semibold()).child(label))
      .when(Boolean(TONES[c.tone]), (el) => el.child(Chip.new(`tone-${c.key}`, { label: TONES[c.tone][0], tone: TONES[c.tone][1] })))
      .when(c.type !== "pr", (el) => el.child(this.textAction(`cp-${c.key}`, this.copied === c.key ? "Copied" : "Copy", (_e, cx) => this.copy(c, cx), t)))
      .child(div().text_size(11).text_color(t.dim).child(ago(c.updated)))
      .child(div().id(`x-${c.key}`).p(2).rounded(4).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.dismiss(c, cx))
        .child(svg(ICON("x")).size(12).text_color(t.muted)));
  }

  // A kind this pane has no drawing for reads as a note: its title is the
  // label, then its body and its url. Another plugin's kind stays legible.
  noteBody(c, t) {
    const kind = isKnownKind(c.type) ? null : c.type;
    return v_flex().gap(6)
      .child(div().text_size(13).child(TextView.markdown(`md-${c.key}`, String(c.body ?? "")).selectable(true)))
      .when(Boolean(c.url), (el) => el.child(div().id(`nu-${c.key}`).text_size(11.5).text_color(t.accent).truncate()
        .hover((s) => s.underline()).on_click((_e, cx) => cx.open_url(c.url)).child(c.url)))
      .when(Boolean(kind && c.title), (el) => el.child(div().text_size(11).text_color(t.dim).child(kind)));
  }

  linkBody(c, t) {
    return v_flex().gap(4)
      .child(div().id(`ln-${c.key}`).text_size(13).font_semibold().text_color(t.accent).hover((s) => s.underline())
        .on_click((_e, cx) => c.url && cx.open_url(c.url)).child(c.title || c.url || ""))
      .when(Boolean(c.url && c.title), (el) => el.child(div().text_size(11).text_color(t.dim).truncate().child(c.url)))
      .when(Boolean(c.body), (el) => el.child(div().text_size(12.5).child(TextView.markdown(`lb-${c.key}`, String(c.body)).selectable(true))));
  }

  prBody(c, t, cx) {
    const entry = c.url ? this.prs.get(c.url) : null;
    const pr = entry?.data;
    const chips = [];
    if (pr) {
      const state = pr.isDraft && pr.state === "OPEN" ? ["Draft", "outline"]
        : pr.state === "MERGED" ? ["Merged", "accent"]
        : pr.state === "CLOSED" ? ["Closed", "danger"]
        : ["Open", "success"];
      chips.push(Chip.new(`st-${c.key}`, { label: state[0], tone: state[1] }));
      const review = { APPROVED: ["Approved", "success"], CHANGES_REQUESTED: ["Changes requested", "danger"], REVIEW_REQUIRED: ["Review required", "outline"] }[pr.reviewDecision];
      if (review) chips.push(Chip.new(`rv-${c.key}`, { label: review[0], tone: review[1] }));
      const ck = checkSummary(pr.statusCheckRollup);
      if (ck.fail) chips.push(Chip.new(`ck-${c.key}`, { label: `${ck.fail} failing`, tone: "danger" }));
      else if (ck.pending) chips.push(Chip.new(`ck-${c.key}`, { label: `${ck.pending} pending`, tone: "outline" }));
      else if (ck.pass) chips.push(Chip.new(`ck-${c.key}`, { label: "Checks pass", tone: "success" }));
    }
    const meta = pr ? [
      div().text_size(11.5).text_color(t.muted).child(pr.author?.login ?? ""),
      div().text_size(11.5).text_color(t.done).child(`+${pr.additions}`),
      div().text_size(11.5).text_color(t.danger ?? t.blocked).child(`-${pr.deletions}`),
    ] : [];
    return v_flex().gap(6)
      .child(div().id(`pt-${c.key}`).text_size(13.5).font_semibold().hover((s) => s.text_color(t.accent))
        .on_click((_e, cx) => c.url && cx.open_url(c.url))
        .child(pr?.title ?? c.title ?? (entry?.loading || !entry ? "Loading..." : c.url || "Pull request")))
      .when(Boolean(entry?.error), (el) => el.child(div().text_size(11.5).text_color(t.danger ?? t.blocked).child(entry.error)))
      .when(Boolean(c.note), (el) => el.child(div().text_size(12.5).child(TextView.markdown(`pn-${c.key}`, String(c.note)).selectable(true))))
      .child(h_flex().items_center().gap(8).flex_wrap()
        .child(h_flex().items_center().gap(6).flex_wrap().children([...chips, ...meta]))
        .child(div().flex_1())
        .child(h_flex().gap(4)
          .child(this.button(`open-${c.key}`, "Open in GitHub", (_e, cx) => c.url && cx.open_url(c.url), t))
          .child(this.button(`cp-${c.key}`, this.copied === c.key ? "Copied" : "Copy context", (_e, cx) => this.copy(c, cx), t))));
  }

  button(id, label, onClick, t) {
    return div().id(id).px(8).py(2).rounded(5).text_size(11.5)
      .bg(t.secondary ?? t.raised).text_color(t.secondary_foreground ?? t.foreground)
      .hover((s) => s.opacity(0.85))
      .on_click(onClick).child(label);
  }

  textAction(id, label, onClick, t) {
    return div().id(id).px(4).rounded(4).text_size(11).text_color(t.muted)
      .hover((s) => s.text_color(t.foreground).bg(t.hover))
      .on_click(onClick).child(label);
  }
}
