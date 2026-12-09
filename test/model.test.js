import { describe, expect, test } from "bun:test";
import {
  ago, cardContext, cardKind, cardLabel, checkSummary, feedId, isKnownKind,
  parsePrUrl, shareOffset, signature, toCard, toCards, visible, withOrigin,
} from "../agent-feed/mods/feed/model.js";

const entry = (key, value, updated_at = "2026-12-09T10:00:00Z", version = 1) => ({ key, value, updated_at, version });

describe("cardKind", () => {
  test("type wins, kind is read, note and md alias markdown", () => {
    expect(cardKind({ type: "pr", kind: "link" })).toBe("pr");
    expect(cardKind({ kind: "Deploy" })).toBe("deploy");
    expect(cardKind({ type: "note" })).toBe("markdown");
    expect(cardKind({ type: "md" })).toBe("markdown");
    expect(cardKind({})).toBe("markdown");
  });

  test("known kinds", () => {
    expect(["markdown", "pr", "link"].every(isKnownKind)).toBe(true);
    expect(isKnownKind("deploy")).toBe(false);
  });
});

describe("toCard", () => {
  test("splits the key into feed and id", () => {
    const c = toCard(entry("s-1/hello", { type: "markdown", body: "hi" }));
    expect(c).toMatchObject({ feed: "s-1", id: "hello", key: "s-1/hello", type: "markdown", body: "hi", version: 1 });
    expect(c.updated).toBe(Date.parse("2026-12-09T10:00:00Z"));
  });

  test("an id may hold more slashes after the feed", () => {
    expect(toCard(entry("s-1/a/b", { body: "x" }))).toMatchObject({ feed: "s-1", id: "a/b" });
  });

  test("drops an unknown tone and skips non-objects", () => {
    expect(toCard(entry("s/x", { body: "x", tone: "loud" })).tone).toBeUndefined();
    expect(toCard(entry("s/x", "text"))).toBeNull();
    expect(toCard(entry("s/x", [1]))).toBeNull();
    expect(toCard(entry("s/x", null))).toBeNull();
  });

  test("a bad timestamp sorts last instead of breaking the sort", () => {
    expect(toCard(entry("s/x", { body: "x" }, "nope")).updated).toBe(0);
  });
});

describe("toCards", () => {
  test("newest first, then by key", () => {
    const cards = toCards([
      entry("s/old", { body: "1" }, "2026-12-01T00:00:00Z"),
      entry("s/b", { body: "2" }),
      entry("s/a", { body: "3" }),
      entry("s/bad", 42),
    ]);
    expect(cards.map((c) => c.id)).toEqual(["a", "b", "old"]);
  });
});

test("signature changes with a version", () => {
  const a = toCards([entry("s/a", { body: "x" }, undefined, 1)]);
  const b = toCards([entry("s/a", { body: "y" }, undefined, 2)]);
  expect(signature(a)).not.toBe(signature(b));
});

describe("visible", () => {
  const cards = [
    { feed: "s-1", scope: "repo:acme/api" },
    { feed: "s-2", scope: "repo:acme/api" },
    { feed: "s-3", scope: "repo:other/x" },
    { feed: "s-1" },
  ];
  const own = { id: "repo:acme/api", label: "acme/api" };

  test("chat shows only this feed", () => {
    expect(visible(cards, "chat", "s-1", own)).toHaveLength(2);
  });

  test("workspace adds cards with the same scope", () => {
    expect(visible(cards, "workspace", "s-1", own).map((c) => c.feed)).toEqual(["s-1", "s-2", "s-1"]);
  });

  test("workspace without a scope of its own falls back to the chat", () => {
    expect(visible(cards, "workspace", "s-1", null)).toHaveLength(2);
  });

  test("all shows every card", () => {
    expect(visible(cards, "all", "s-1", own)).toHaveLength(4);
  });
});

test("feedId prefers feed, then space, then session", () => {
  expect(feedId({ feed: "f", space: "s", session: "m/x" })).toBe("f");
  expect(feedId({ space: "s", session: "m/x" })).toBe("s");
  expect(feedId({ session: "m/x" })).toBe("m/x");
  expect(feedId(undefined)).toBe("default");
});

test("parsePrUrl", () => {
  expect(parsePrUrl("https://github.com/acme/api/pull/42/files")).toEqual({ repo: "acme/api", num: 42 });
  expect(parsePrUrl("https://github.com/acme/api/issues/42")).toBeNull();
  expect(parsePrUrl(undefined)).toBeNull();
});

describe("cardLabel", () => {
  test("per kind", () => {
    expect(cardLabel({ type: "pr", url: "https://github.com/acme/api/pull/7" })).toBe("acme/api #7");
    expect(cardLabel({ type: "pr", url: "nope" })).toBe("Pull request");
    expect(cardLabel({ type: "link", title: "Doc" })).toBe("Link");
    expect(cardLabel({ type: "markdown", title: "Result" })).toBe("Result");
    expect(cardLabel({ type: "markdown" })).toBe("Note");
    expect(cardLabel({ type: "deploy", title: "Prod" })).toBe("Prod");
    expect(cardLabel({ type: "deploy" })).toBe("Deploy");
  });
});

test("checkSummary counts both check kinds", () => {
  expect(checkSummary([
    { __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" },
    { __typename: "CheckRun", status: "COMPLETED", conclusion: "SKIPPED" },
    { __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" },
    { __typename: "CheckRun", status: "IN_PROGRESS" },
    { __typename: "StatusContext", state: "SUCCESS" },
    { __typename: "StatusContext", state: "PENDING" },
    { __typename: "StatusContext", state: "ERROR" },
  ])).toEqual({ pass: 3, fail: 2, pending: 2 });
  expect(checkSummary(null)).toEqual({ pass: 0, fail: 0, pending: 0 });
});

test("ago", () => {
  const now = 1_000_000_000;
  expect(ago(now - 5_000, now)).toBe("now");
  expect(ago(now - 5 * 60_000, now)).toBe("5m");
  expect(ago(now - 3 * 3_600_000, now)).toBe("3h");
  expect(ago(now - 2 * 86_400_000, now)).toBe("2d");
  expect(ago(now + 60_000, now)).toBe("now");
});

describe("cardContext", () => {
  test("a PR with GitHub data", () => {
    const pr = {
      title: "Retry imports", state: "OPEN", isDraft: false, author: { login: "kim" },
      reviewDecision: "REVIEW_REQUIRED", statusCheckRollup: [{ status: "COMPLETED", conclusion: "SUCCESS" }],
      additions: 10, deletions: 2, headRefName: "fix/retry", baseRefName: "main",
    };
    const text = cardContext({ type: "pr", url: "https://github.com/acme/api/pull/42", note: "Look at fetch.ts" }, pr);
    expect(text).toBe([
      "PR: Retry imports",
      "https://github.com/acme/api/pull/42",
      "acme/api #42 by kim: open, review: review required, checks passing, +10 -2",
      "Branch: fix/retry -> main",
      "",
      "Look at fetch.ts",
    ].join("\n"));
  });

  test("a PR before GitHub answers", () => {
    expect(cardContext({ type: "pr", url: "u" }, null)).toBe("PR:\nu");
  });

  test("a draft PR", () => {
    const text = cardContext({ type: "pr", url: "u" }, { state: "OPEN", isDraft: true, additions: 0, deletions: 0 });
    expect(text).toContain(": draft, checks none");
  });

  test("link, note and another kind", () => {
    expect(cardContext({ type: "link", url: "https://x", title: "X", body: "why" })).toBe("X: https://x\nwhy");
    expect(cardContext({ type: "markdown", title: "T", body: "b" })).toBe("## T\n\nb");
    expect(cardContext({ type: "deploy", title: "Prod", body: "out", url: "https://ci" })).toBe("## Prod\n\nout\n\nhttps://ci");
  });
});

test("shareOffset", () => {
  expect(shareOffset(500, 0.3)).toBe(200);
  expect(shareOffset(500, "0.3")).toBe(200);
  expect(shareOffset(500, 0.5)).toBeNull();
  expect(shareOffset(500, 0)).toBeNull();
  expect(shareOffset(500, 1.5)).toBeNull();
  expect(shareOffset(0, 0.3)).toBeNull();
  expect(shareOffset(500, undefined)).toBeNull();
});

test("withOrigin fills from the feed's session and keeps the card's own fields", () => {
  const origins = new Map([
    ["s-1", { scope: "repo:acme/api", scope_label: "acme/api", session_name: "fix login" }],
    ["s-2", null],
  ]);
  const [a, b, c] = withOrigin([
    { feed: "s-1" },
    { feed: "s-1", scope: "local/workspace/lab:ops", scope_label: "Ops" },
    { feed: "s-2" },
  ], origins);
  expect(a).toMatchObject({ scope: "repo:acme/api", scope_label: "acme/api", session_name: "fix login" });
  expect(b).toMatchObject({ scope: "local/workspace/lab:ops", scope_label: "Ops", session_name: "fix login" });
  expect(c.scope).toBeUndefined();
});
