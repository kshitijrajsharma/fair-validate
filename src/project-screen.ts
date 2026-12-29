import { icons } from "./icons";
import { drawResults } from "./results";
import type { Offline, Source } from "./source";
import { isDone, type Tile } from "./tiles";
import {
  app,
  backToProjects,
  bar,
  buttons,
  count,
  bindResults,
  escape,
  iosWithoutOffline,
  markdown,
  meter,
  networkPill,
  percent,
  question,
  resultsButton,
  resultsLegend,
  session,
  skeleton,
  yourAnswers,
  type Current,
} from "./ui";

function bindOffline(
  offline: Offline,
  open: Tile[],
  current: Current,
): () => Promise<void> {
  const $ = <T extends HTMLElement>(selector: string) =>
    app.querySelector(selector) as T;
  const toggle = $<HTMLButtonElement>("#offline");
  const label = $("#saved");
  const problem = $("#problem");
  const savingBar = $("#saving");
  let saving: AbortController | undefined;
  let saved = Promise.resolve();

  const showLabel = async () => {
    const text = await offline.label();
    if (current() && !saving) label.textContent = text;
  };

  const save = async () => {
    if (saving) return;
    const mine = new AbortController();
    saving = mine;
    toggle.setAttribute("aria-pressed", "true");
    problem.textContent = "";
    savingBar.hidden = false;
    let message: string | undefined;
    try {
      message = await offline.keep(
        open,
        (text, part) => {
          if (mine.signal.aborted) return;
          label.textContent = text;
          savingBar.style.setProperty("--progress", String(part));
        },
        mine.signal,
      );
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (!mine.signal.aborted) message = error.message;
    } finally {
      saving = undefined;
    }
    if (!current()) return;
    savingBar.hidden = true;
    if (!mine.signal.aborted)
      toggle.setAttribute("aria-pressed", String(offline.isOn()));
    problem.textContent = message ?? "";
    void showLabel();
  };

  toggle.closest(".row")?.addEventListener("click", (event) => {
    if (!toggle.contains(event.target as Node)) toggle.click();
  });
  toggle.addEventListener("click", async () => {
    if (toggle.getAttribute("aria-pressed") !== "true") {
      saved = save();
      return;
    }
    saving?.abort();
    toggle.setAttribute("aria-pressed", "false");
    // A download that is just finishing would otherwise be stored after it was dropped.
    await saved;
    await offline.drop();
    toggle.setAttribute("aria-pressed", String(offline.isOn()));
    await showLabel();
  });
  const resume = () => {
    if (offline.isOn() && !saving) saved = save();
  };
  void showLabel();
  window.addEventListener("online", resume);
  resume();
  return () => {
    saving?.abort();
    window.removeEventListener("online", resume);
    return saved;
  };
}

function bindRemove(
  remove: () => Promise<void>,
  stopSaving?: () => Promise<void>,
): void {
  const button = app.querySelector("#remove") as HTMLButtonElement;
  let confirmed = false;
  button.addEventListener("click", async () => {
    if (confirmed) {
      await stopSaving?.();
      await remove();
      location.hash = "#/";
      return;
    }
    confirmed = true;
    button.textContent = "Press again to delete the project and its answers";
  });
}

export async function projectScreen(
  open: () => Promise<Source>,
  current: Current,
): Promise<void> {
  app.innerHTML = `${bar("", "#/", networkPill())}<section class="scroll" aria-busy="true">${skeleton(24, 6, 26, 120, 120)}</section>`;
  const source = await open();
  const { finished, noun, offline, shared } = source;
  const { list, bits, mine, done } = await source.progress();
  if (!current()) return;
  const answered = new Map(
    mine.map((answer) => [answer.tileId, answer.choice]),
  );
  const openTiles = list.filter((tile) => !isDone(bits, tile));
  const doneForMe =
    finished || openTiles.every((tile) => answered.has(tile.id));
  const answers = mine.length
    ? `<p class="note">${yourAnswers(source.answers, answered.values())}</p>`
    : "";
  app.innerHTML = `${bar(source.title, "#/", networkPill())}
    <section class="scroll">
      <h2 class="title">${escape(source.title)}</h2>
      ${meter(done, list.length)}
      <div class="meta"><span>${finished ? `${done.toLocaleString()} of ${count(list.length, noun)} done` : `${count(list.length - done, noun)} left`}</span>${
        finished
          ? `<span class="status done">${icons.check}Finished</span>`
          : `<span>${percent(done, list.length)}</span>`
      }</div>
      ${
        doneForMe
          ? `<div class="results-block">${answers}<canvas class="results" id="results" aria-label="Map of the project's ${noun}s"></canvas>${resultsLegend}</div>`
          : `${answers}${
              offline
                ? `<div class="row"><span class="label" title="Save for offline">${icons.cloudDownload}<span id="saved"></span></span><button class="toggle" id="offline" aria-pressed="${offline.isOn()}" aria-label="Save for offline"></button></div>
      <div class="saving" id="saving" hidden><i></i></div>
      <p class="problem" id="problem" role="alert"></p>
      ${iosWithoutOffline() ? `<p class="note">Saved imagery works while this page stays open. To open the app offline, open it in Safari and add it to your Home Screen.</p>` : ""}`
                : ""
            }`
      }
      ${source.onPending ? `<p class="status" id="pending"></p>` : ""}
      ${source.note ? `<p class="note">${source.note}</p>` : ""}
      <div class="description">${question(source.description) === source.question ? "" : `<p>${escape(source.question)}</p>`}${markdown(source.description)}</div>
      ${source.remove ? `<button class="text-button" id="remove">Remove from this device</button>` : ""}
    </section>
    <footer class="footer">${buttons(
      !doneForMe && {
        label: mine.length ? "Continue" : "Start",
        href: `${source.href}/go`,
        id: "start",
      },
      resultsButton(source),
      doneForMe &&
        !shared && { label: "Review again", href: `${source.href}/go` },
      doneForMe && shared && backToProjects,
    )}</footer>`;
  bindResults(source);
  if (doneForMe)
    drawResults(
      app.querySelector("#results") as HTMLCanvasElement,
      list,
      (tile) => isDone(bits, tile) || answered.has(tile.id),
    );
  const pendingLabel = app.querySelector("#pending") as HTMLElement;
  const stopSync = source.onPending?.((pending) => {
    pendingLabel.hidden = pending === 0 && mine.length === 0;
    pendingLabel.classList.toggle("done", pending === 0);
    pendingLabel.innerHTML = pending
      ? `${icons.refresh}${count(pending, "answer")} to send`
      : `${icons.check}All answers sent`;
  });
  const stopSaving =
    offline && !doneForMe
      ? bindOffline(offline, openTiles, current)
      : undefined;
  if (source.remove) bindRemove(source.remove, stopSaving);
  session.leave = () => {
    stopSync?.();
    void stopSaving?.();
  };
}
