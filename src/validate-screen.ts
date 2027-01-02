import { bindGestures } from "./gestures";
import { gestureHint } from "./hint";
import { icons } from "./icons";
import { drawResults } from "./results";
import type { Source } from "./source";
import { tileMotion } from "./tile-motion";
import { countProgress, isDone, storageFull, type Tile } from "./tiles";
import {
  app,
  backToProjects,
  bar,
  bindPending,
  bindResults,
  buttons,
  count,
  escape,
  markdown,
  networkPill,
  pendingLine,
  remember,
  resultsButton,
  resultsLegend,
  session,
  skeleton,
  yourAnswers,
  type Current,
} from "./ui";
import { reasonPicker } from "./why";

const FIRST_TILES = 10;

export async function validateScreen(
  open: () => Promise<Source>,
  current: Current,
): Promise<void> {
  const back = location.hash.replace(/\/go$/, "");
  const legendKey = `legend-${back.split("/").pop()}`;
  app.innerHTML = `${bar("", back, "")}<section id="screen" aria-busy="true"><div class="stage">${skeleton(49)}<span class="skeleton tile"></span>${remember(legendKey) === "yes" ? `<span class="skeleton legend"></span>` : ""}<div class="nav">${skeleton(44)}</div></div><div class="answers">${skeleton(58, 58)}</div></section>`;
  const [source, { reviewMap }] = await Promise.all([
    open(),
    import("./review-map"),
  ]);
  const { noun, shared, swipe, zoom, prefetch } = source;
  const outlined = noun !== "photo";
  const labels = source.answers.map(escape);
  const [{ list, bits, mine }, imagery] = await Promise.all([
    source.progress(),
    source.imagery(),
  ]);
  if (!current()) return;
  const hasLegend = (imagery.classes?.values.length ?? 0) > 1;
  if (imagery.classes) remember(legendKey, hasLegend ? "yes" : "no");
  const byId = new Map(list.map((tile) => [tile.id, tile]));
  const answers = new Map<number, number>(
    mine.map((a) => [a.tileId, a.choice]),
  );
  const pickedReasons = new Map(mine.map((a) => [a.tileId, a.reasons]));
  const queue = source
    .order(list)
    .filter((t) => !isDone(bits, t) && !answers.has(t.id));
  const missing = new Set<number>();
  let history: Tile[] = [...mine]
    .sort((a, b) => a.at - b.at)
    .flatMap((answer) => byId.get(answer.tileId) ?? []);
  let position = shared || queue.length ? history.length - 1 : -1;

  app.innerHTML = `${bar(source.title, back, networkPill(`<span class="counter" id="counter"></span>`))}<div class="progress" id="progress" role="progressbar" aria-label="Answered" aria-valuemax="${list.length}"></div>
    <section id="screen" aria-label="${swipe ? `Swipe right for ${labels[0]}, left for ${labels[1]}, up for the next ${noun}, down for the previous one. Arrow keys work too.` : `Right arrow for ${labels[0]}, left arrow for ${labels[1]}, up for the next ${noun}, down for the previous one.`}">
      <div class="stage">
        <p class="question">${escape(source.question)}${source.suggestion ? `<span class="note" id="suggestion"></span>` : ""}</p>
        <div class="tile${imagery.tall ? " tall" : ""} loading" id="tile"><div class="tint" id="tint"></div><div class="stamp" id="stamp" aria-hidden="true"></div>
          <button class="latest" id="latest" aria-label="Latest ${noun}" hidden>${icons.chevron}</button>
          <div class="coach" id="hint" hidden>
            <span class="pill yes" data-step="right">${labels[0]} ${icons.chevron}</span><span class="pill no" data-step="left">${icons.chevron} ${labels[1]}</span>
            <span class="pill next" data-step="up">${icons.chevron} Next</span><span class="pill back" data-step="down">${icons.chevron} Back</span>
            <span class="finger" id="finger"></span>
            ${outlined ? `<span class="coach-text" data-step="hold">Hold to hide the outlines</span>` : ""}<button class="hint-done" id="hint-done">Got it</button></div>
          <div class="message" id="message" hidden></div>
        </div>
        ${hasLegend ? `<ul class="classes" id="classes"></ul>` : ""}
        ${source.credit ? `<div class="note credit" id="credit"></div>` : ""}
        <div class="nav">
          ${zoom ? `<button id="zoom-out" aria-label="Zoom out">${icons.minus}</button>` : ""}
          <button id="previous" aria-label="Previous ${noun}">${icons.chevron}</button>
          ${outlined ? `<button id="outline" aria-label="Hide the outlines" aria-pressed="false">${icons.eyeClosed}</button>` : ""}
          ${swipe ? `<button id="help" aria-label="Show how to answer">${icons.info}</button>` : ""}
          <button class="next" id="next" aria-label="Next ${noun}">${icons.chevron}</button>
          ${zoom ? `<button id="zoom-in" aria-label="Zoom in">${icons.plus}</button>` : ""}
        </div>
      </div>
      <div class="answers"><button class="no" id="no">${labels[1]}</button>${labels[2] ? `<button class="other" id="other">${labels[2]}</button>` : ""}<button class="yes" id="yes">${labels[0]}</button></div>
      ${source.reasons ? `<div class="why" id="why" role="group" aria-labelledby="why-title" hidden></div>` : ""}
      <div class="end" id="end" hidden></div>
    </section>`;
  const $ = <T extends HTMLElement>(selector: string) =>
    app.querySelector(selector) as T;
  const tileBox = $("#tile");
  const answerButtons = ["#yes", "#no", "#other"]
    .slice(0, labels.length)
    .map((selector) => $<HTMLButtonElement>(selector));
  const message = $("#message");
  const motion = tileMotion({
    tileBox,
    tint: $("#tint"),
    stamp: $("#stamp"),
    buttons: answerButtons,
  });
  const hint = gestureHint($("#hint"));
  const zoomIn = app.querySelector<HTMLButtonElement>("#zoom-in");
  const zoomOut = app.querySelector<HTMLButtonElement>("#zoom-out");
  const map = reviewMap(tileBox, source, imagery, (canZoomIn, canZoomOut) => {
    if (zoomIn) zoomIn.disabled = !canZoomIn;
    if (zoomOut) zoomOut.disabled = !canZoomOut;
  });
  zoomIn?.addEventListener("click", map.zoomIn);
  zoomOut?.addEventListener("click", map.zoomOut);
  const outlineToggle = app.querySelector("#outline");
  const outlineOn = () =>
    outlineToggle?.getAttribute("aria-pressed") !== "true";

  const updateCounter = () => {
    const done = countProgress(bits, list, answers.keys());
    const at = history[position] ? position + 1 : done;
    $("#counter").textContent =
      `${at.toLocaleString()} / ${list.length.toLocaleString()}`;
    const progress = $("#progress");
    progress.setAttribute("aria-valuenow", String(done));
    progress.style.width = `${(100 * done) / list.length}%`;
  };

  const nextAvailable = async (): Promise<Tile | undefined> => {
    const later: Tile[] = [];
    let tile: Tile | undefined;
    while (!tile && queue.length) {
      const candidate = queue.shift() as Tile;
      // Others may have answered it since the queue was made.
      if (missing.has(candidate.id) || isDone(bits, candidate)) continue;
      const result = await imagery.load(candidate);
      if (result === "saved") tile = candidate;
      else if (result === "absent") missing.add(candidate.id);
      else later.push(candidate);
    }
    queue.push(...later);
    return tile;
  };

  let prefetching = false;
  const loadAhead = async () => {
    if (prefetching) return;
    prefetching = true;
    try {
      for (const tile of queue.slice(0, prefetch)) {
        if (!current()) break;
        const result = await imagery.load(tile, true);
        if (result === "absent") missing.add(tile.id);
        if (result === "offline") break;
      }
    } catch (error) {
      // Prefetch is best effort; the tile is fetched again, and any error shown, when it is answered.
      if (!(error instanceof Error)) throw error;
    } finally {
      prefetching = false;
    }
  };

  let stopSync: (() => void) | undefined;
  const showEnd = () => {
    const end = $("#end");
    const skipped = history.filter(
      (tile) => !answers.has(tile.id) && !isDone(bits, tile),
    );
    const offlineLeft = queue.length > 0;
    const again = !shared && skipped.length > 0;
    const title = offlineLeft
      ? `Every saved ${noun} is answered`
      : again
        ? `${count(skipped.length, noun)} left to answer`
        : answers.size
          ? "All done. Thank you!"
          : `Every ${noun} has been checked`;
    end.innerHTML = `<div class="end-body">
        <span class="end-mark">${icons.check}</span>
        <h2>${title}</h2>
        ${answers.size ? `<p>${yourAnswers(source.answers, answers.values())}</p>` : ""}
        ${shared && skipped.length ? `<p class="note">${count(skipped.length, noun)} skipped for others to answer.</p>` : ""}
        ${offlineLeft ? `<p class="note">More ${noun}s load when you are back online.</p>` : ""}
        ${pendingLine(source)}
        <canvas class="results" id="results" aria-label="Map of the project's ${noun}s"></canvas>
        ${resultsLegend}
      </div>
      <div class="end-actions">${buttons(
        offlineLeft && { label: `Load more ${noun}s`, id: "more" },
        again && { label: "Answer the skipped ones", id: "again" },
        resultsButton(source),
        backToProjects,
      )}</div>`;
    end.querySelector("#more")?.addEventListener("click", () => void move(1));
    end.querySelector("#again")?.addEventListener("click", () => {
      history = history.filter((tile) => !skipped.includes(tile));
      position = history.length;
      queue.push(...skipped);
      void move(1);
    });
    bindResults(source);
    stopSync?.();
    stopSync = bindPending(source, answers.size > 0);
    drawResults(
      end.querySelector("#results") as HTMLCanvasElement,
      list,
      (tile) => isDone(bits, tile) || answers.has(tile.id),
      280,
    );
  };

  // The item that Latest opens: the last one reached, or the one after it once that is answered.
  const latest = () =>
    history.length - (answers.has(history[history.length - 1]?.id) ? 0 : 1);

  const show = async () => {
    if (!current()) return;
    const tile = history[position];
    updateCounter();
    $("#latest").hidden = position >= latest() - 1;
    message.hidden = true;
    $("#screen").classList.toggle("ended", !tile);
    $("#end").hidden = !!tile;
    if (!tile) {
      showEnd();
      return;
    }
    // The credit's height sets the room that the map fits the photo to.
    if (source.credit) {
      $("#credit").innerHTML = markdown(source.credit(tile));
      for (const link of app.querySelectorAll<HTMLAnchorElement>("#credit a"))
        link.target = "_blank";
    }
    const colors = await map.show(tile);
    if (hasLegend)
      $("#classes").innerHTML = [...colors]
        .map(
          ([value, color]) =>
            `<li><i style="--swatch:${color}"></i>${escape(value.replaceAll("_", " ").replaceAll(";", " + "))}</li>`,
        )
        .join("");
    if (source.suggestion)
      $("#suggestion").textContent = source.suggestion(tile).join(", ");
    tileBox.classList.remove("loading");
    const prior = answers.get(tile.id);
    answerButtons.forEach((button, choice) =>
      button.setAttribute("aria-pressed", String(prior === choice)),
    );
  };

  const forward = async (from = position) => {
    if (from < history.length - 1) position = from + 1;
    else {
      const tile = await nextAvailable();
      if (tile) history.push(tile);
      position = history.length - (tile ? 1 : 0);
    }
    await show();
    void loadAhead();
  };

  const backward = async () => {
    if (position <= 0) return;
    position = Math.min(position, history.length) - 1;
    await show();
  };

  const showError = (error: Error) => {
    message.hidden = false;
    message.textContent = `${error.message.replace(/\.$/, "")}. Try the next ${noun}.`;
  };

  let busy = false;
  const answer = async (choice: number, reasons?: string[]) => {
    const tile = history[position];
    if (!tile || busy) return;
    if (why && choice === 1 && !reasons) {
      hint.hide();
      motion.lean(0, 0);
      if (!why.isOpen())
        why.open(pickedReasons.get(tile.id) ?? source.suggestion?.(tile));
      return;
    }
    busy = true;
    try {
      await saveAndAdvance(tile, choice, reasons);
    } finally {
      busy = false;
    }
  };

  const why =
    source.reasons &&
    reasonPicker(
      $("#why"),
      answerButtons[1],
      source.reasons,
      source.multipleReasons ?? false,
      source.suggestion
        ? { title: "What is right?", none: "None of these" }
        : { title: "Why?", none: "No reason" },
      (picked) => void answer(1, picked),
    );

  const saveAndAdvance = async (
    tile: Tile,
    choice: number,
    reasons?: string[],
  ) => {
    hint.hide();
    try {
      await source.answer(tile, choice, reasons);
    } catch (error) {
      if (!storageFull(error)) throw error;
      message.hidden = false;
      message.textContent =
        "Storage is full; this answer was not saved. Free some space, then answer again.";
      motion.lean(0, 0);
      return;
    }
    answers.set(tile.id, choice);
    pickedReasons.set(tile.id, reasons);
    why?.close();
    updateCounter();
    motion.resetButtons();
    await motion.fly(choice);
    try {
      await forward();
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      showError(error);
    } finally {
      await motion.arrive();
    }
  };

  const move = async (
    step: 1 | -1,
    change = step === 1 ? forward : backward,
  ) => {
    if (busy) return;
    if (why?.isOpen()) {
      motion.lean(0, 0);
      if (step === 1) why.send();
      else why.close();
      return;
    }
    busy = true;
    try {
      hint.hide();
      motion.resetButtons();
      if (step === -1 && position <= 0) {
        motion.lean(0, 0);
        return;
      }
      if ($("#screen").classList.contains("ended")) await change();
      else await motion.page(step, change);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      showError(error);
    } finally {
      busy = false;
    }
  };

  answerButtons.forEach((button, choice) =>
    button.addEventListener("click", () => void answer(choice)),
  );
  $("#next").addEventListener("click", () => void move(1));
  $("#previous").addEventListener("click", () => void move(-1));
  $("#latest").addEventListener(
    "click",
    () => void move(1, () => forward(latest() - 1)),
  );
  app.querySelector("#help")?.addEventListener("click", hint.toggle);
  outlineToggle?.addEventListener("click", () => {
    outlineToggle.setAttribute("aria-pressed", String(outlineOn()));
    map.outline(outlineOn());
  });

  const unbind = bindGestures($("#screen"), tileBox, {
    busy: () => busy || !swipe,
    lean: motion.lean,
    settle: () => motion.lean(0, 0),
    hold: (holding) => map.outline(!holding && outlineOn()),
    answer: (choice) => void answer(choice),
    move: (step) => void move(step),
  });
  session.leave = () => {
    unbind();
    stopSync?.();
    hint.stop();
    map.remove();
  };

  if (swipe) hint.showOnFirstVisit();
  // Only fAIr projects load this many ahead, and only their tiles can be absent.
  const firstTiles = prefetch > FIRST_TILES ? queue.slice(0, FIRST_TILES) : [];
  await Promise.all(
    firstTiles.map(
      async (tile) =>
        (await imagery.load(tile)) === "absent" && missing.add(tile.id),
    ),
  );
  await forward();
}
