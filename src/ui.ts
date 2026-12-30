import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";

import { icons } from "./icons";
import type { Source } from "./source";

export const app = document.getElementById("app") as HTMLElement;

export type Current = () => boolean;

export const session: { leave?: () => void } = {};

export const escape = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string,
  );

export function remember(key: string, value?: string): string | null {
  if (value !== undefined) localStorage.setItem(key, value);
  return localStorage.getItem(key);
}

export const offlinePill = () =>
  navigator.onLine
    ? ""
    : `<span class="pill offline">${icons.cloudDownload}Offline</span>`;

export function networkPill(extra = ""): string {
  return `<span class="bar-end"><span class="net">${offlinePill()}</span>${extra}</span>`;
}

export function bar(title: string, back: string | null, right: string): string {
  const lead = back
    ? `<a class="icon-button back" href="${back}" aria-label="Back">${icons.chevron}</a>`
    : `<img src="${import.meta.env.BASE_URL}icon.svg" alt="fAIr" />`;
  return `<header class="bar"><div class="brand">${lead}${title && `<h1>${escape(title)}</h1>`}</div>${right}</header>`;
}

export function modes(active: "fair" | "local"): string {
  const link = (mode: string, icon: string, label: string) =>
    `<a href="#/${mode}"${mode === active ? ` aria-current="page"` : ""}>${icon}${label}</a>`;
  return `<nav class="modes" aria-label="Project source">${link("fair", icons.cloud, "fAIr")}${link("local", icons.laptop, "Local")}</nav>`;
}

export const skeleton = (...heights: number[]) =>
  heights
    .map(
      (height) => `<span class="skeleton" style="height:${height}px"></span>`,
    )
    .join("");

export const markdown = (text: string) =>
  micromark(text, { extensions: [gfm()], htmlExtensions: [gfmHtml()] });

export const question = (description: string) =>
  description
    .trim()
    .split("\n")[0]
    .replace(/^#+\s*/, "");

export function yourAnswers(
  answers: string[],
  choices: Iterable<number>,
): string {
  const totals = answers.map(() => 0);
  for (const choice of choices) totals[choice]++;
  return `Your answers: ${answers.map((answer, choice) => `${totals[choice].toLocaleString()} ${escape(answer)}`).join(", ")}`;
}

type Button = { label: string; href?: string; id?: string };

export const backToProjects: Button = { label: "Back to projects", href: "#/" };

/** The first button that applies is the main one. */
export const buttons = (...all: (Button | false | undefined)[]) =>
  all
    .filter((button) => !!button)
    .map(({ label, href, id }, index) => {
      const look = `class="${index ? "secondary" : "primary"}-button"${id ? ` id="${id}"` : ""}`;
      return href
        ? `<a ${look} href="${href}">${label}</a>`
        : `<button ${look}>${label}</button>`;
    })
    .join("");

export const resultsLegend = `<p class="legend"><span class="key done"></span>Done<span class="key open"></span>Open</p>`;

export const count = (amount: number, noun: string) =>
  `${amount.toLocaleString()} ${noun}${amount === 1 ? "" : "s"}`;

export const megabytes = (bytes: number) => `${Math.ceil(bytes / 1e6)} MB`;

export function percent(done: number, total: number): string {
  return `${total ? Math.floor((done / total) * 100) : 0}%`;
}

export const percentDone = (done: number, total: number) =>
  `${percent(done, total)} done`;

export const contributors = (people: number | undefined) =>
  people === undefined ? "" : count(people, "contributor");

export function meter(done: number, total: number): string {
  return `<div class="meter"><i style="width:${percent(done, total)}"></i></div>`;
}

// iOS browsers without Apple's browser entitlement have no service workers (firt.dev/ios-14), so check for the API itself.
export const iosWithoutOffline = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) &&
  !("serviceWorker" in navigator);

export const resultsButton = ({ results }: Source): Button | undefined =>
  results
    ? {
        label: "Download results",
        id: "download",
        href: typeof results === "string" ? results : undefined,
      }
    : undefined;

export function bindResults({ results }: Source): void {
  if (typeof results !== "function") return;
  app.querySelector("#download")?.addEventListener("click", async () => {
    const { url, name } = await results();
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });
}

export const pendingLine = ({ onPending }: Source) =>
  onPending ? `<p class="status" id="pending" role="status"></p>` : "";

export function bindPending(
  { onPending }: Source,
  answered: boolean,
): (() => void) | undefined {
  const line = app.querySelector("#pending") as HTMLElement;
  return onPending?.((pending, problem) => {
    line.hidden = !problem && !pending && !answered;
    line.className = problem ? "problem" : `status${pending ? "" : " done"}`;
    if (problem)
      line.textContent = `${problem}${pending ? " Your answers wait on this device." : ""}`;
    else
      line.innerHTML = pending
        ? `${icons.refresh}${count(pending, "answer")} to send`
        : `${icons.check}All answers sent`;
  });
}
