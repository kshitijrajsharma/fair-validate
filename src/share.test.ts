import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { shareAnswers } from "./share";
import type { LocalAnswer, SharedAnswer, SharedCopy } from "./store";

const key = "hf_abc";
const mine: LocalAnswer[] = [];
const copies = new Map<string, SharedCopy>();
let full = false;

vi.mock("./store", () => ({
  getLocalProject: async (id: string) =>
    id === "p1" ? { id, key, answers_dataset: "me/answers" } : undefined,
  getShared: async (id: string) => copies.get(id),
  localAnswers: async () => mine,
  putShared: async (id: string, copy: SharedCopy) => {
    if (full) throw new DOMException("full", "QuotaExceededError");
    copies.set(id, copy);
  },
}));

const row = (person: string, feature: number, answer: string, project = "p1") =>
  ({
    project,
    feature,
    person,
    answer,
    at: "2026-01-01T00:00:00.000Z",
  }) satisfies SharedAnswer;

function hub(rows?: SharedAnswer[]) {
  const dataset = { version: 1, text: rows && JSON.stringify(rows) };
  const beforeCommit: (() => number | undefined)[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${key}` });
    const { pathname } = new URL(url);
    if (pathname === "/api/datasets/me/answers/revision/main")
      return Response.json({ sha: `v${dataset.version}` });
    if (
      pathname ===
      `/datasets/me/answers/resolve/v${dataset.version}/results.json`
    )
      return new Response(dataset.text, { status: dataset.text ? 200 : 404 });
    expect(pathname).toBe("/api/datasets/me/answers/commit/main");
    const failure = beforeCommit.shift()?.();
    if (failure) return new Response(null, { status: failure });
    const [header, file] = String(init.body)
      .split("\n")
      .map((line) => JSON.parse(line).value);
    if (header.parentCommit !== `v${dataset.version}`)
      return new Response(null, { status: 412 });
    dataset.version++;
    dataset.text = Buffer.from(file.content, "base64").toString();
    return Response.json({});
  });
  return {
    beforeCommit,
    text: () => dataset.text,
    write: (text: string) => void (dataset.text = text),
    rows: () => JSON.parse(dataset.text ?? "[]") as SharedAnswer[],
    save(added: SharedAnswer) {
      dataset.text = JSON.stringify([...this.rows(), added]);
      dataset.version++;
    },
  };
}

beforeEach(() => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  mine.splice(0, mine.length, { index: 0, answer: "Sí", at: 0 });
  copies.clear();
  full = false;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("shareAnswers", () => {
  it("creates the file with the first answers", async () => {
    const dataset = hub();

    expect(await shareAnswers("p1", "ana")).toBe(204);
    expect(dataset.rows()).toEqual([
      { ...row("ana", 0, "Sí"), at: "1970-01-01T00:00:00.000Z" },
    ]);
  });

  it("saves the reasons with the answer", async () => {
    const dataset = hub([row("ben", 1, "Yes")]);
    mine[0].reasons = ["Not aligned"];

    expect(await shareAnswers("p1", "ana")).toBe(204);
    expect(dataset.rows().map(({ reasons }) => reasons)).toEqual([
      undefined,
      ["Not aligned"],
    ]);
  });

  it("keeps what someone else saved in between", async () => {
    const dataset = hub([row("ben", 0, "No")]);
    dataset.beforeCommit.push(() => void dataset.save(row("cy", 1, "Yes")));

    expect(await shareAnswers("p1", "ana")).toBe(204);
    expect(
      dataset.rows().map(({ person, answer }) => [person, answer]),
    ).toEqual([
      ["ben", "No"],
      ["cy", "Yes"],
      ["ana", "Sí"],
    ]);
    expect(copies.get("p1")?.answers).toHaveLength(3);
  });

  it("replaces only the same person's answer to the same feature", async () => {
    const kept = [row("ana", 1, "No"), row("ana", 0, "No", "p2")];
    const dataset = hub([row("ana", 0, "No"), ...kept]);

    await shareAnswers("p1", "ana");

    expect(dataset.rows().slice(0, 2)).toEqual(kept);
    expect(dataset.rows()[2]).toMatchObject({ feature: 0, answer: "Sí" });
  });

  it("asks to try later and remembers a refused key", async () => {
    const dataset = hub();
    dataset.beforeCommit.push(() => 403);

    expect(await shareAnswers("p1", "ana")).toBe(503);
    expect(copies.get("p1")?.refused).toBe(key);
  });

  it("remembers a key refused while reading and keeps the known answers", async () => {
    const answers = [row("ben", 1, "No")];
    copies.set("p1", { answers });
    vi.stubGlobal("fetch", async () => new Response(null, { status: 401 }));

    expect(await shareAnswers("p1", "ana")).toBe(503);
    expect(copies.get("p1")).toEqual({ answers, refused: key });
  });

  it("counts answers as sent when the device has no room for the copy", async () => {
    const dataset = hub();
    full = true;

    expect(await shareAnswers("p1", "ana")).toBe(204);
    expect(dataset.rows()).toHaveLength(1);
  });

  it("does not save again when nothing changed", async () => {
    const dataset = hub();
    await shareAnswers("p1", "ana");
    dataset.beforeCommit.push(() => 500);

    expect(await shareAnswers("p1", "ana")).toBe(204);
  });

  it.each([
    "{}",
    "[null]",
    '[{"feature":"__proto__"}]',
    "not json",
    JSON.stringify([{ ...row("ben", 0, "No"), reasons: "Not aligned" }]),
    JSON.stringify([{ ...row("ben", 0, "No"), reasons: [1] }]),
    JSON.stringify([{ ...row("ben", 0, "No"), reasons: null }]),
  ])("leaves a damaged file alone: %s", async (text) => {
    const dataset = hub();
    dataset.write(text);

    expect(await shareAnswers("p1", "ana")).toBe(503);
    expect(dataset.text()).toBe(text);
  });

  it("gives up for now when the dataset stays busy", async () => {
    const dataset = hub();
    dataset.beforeCommit.push(...Array(5).fill(() => 409));

    expect(await shareAnswers("p1", "ana")).toBe(503);
    expect(dataset.rows()).toEqual([]);
  });

  it("drops the answers of a project removed from this device", async () => {
    expect(await shareAnswers("gone", "ana")).toBe(410);
  });
});
