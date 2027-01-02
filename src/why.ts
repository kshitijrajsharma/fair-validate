import { icons } from "./icons";
import { escape } from "./ui";

const DOUBLE_TAP_MS = 400;
const GAP = 8;

/** Asks for reasons, and moves on at the first reason unless `multiple`; closing gives the focus back to `opener`. */
export function reasonPicker(
  box: HTMLElement,
  opener: HTMLElement,
  reasons: string[],
  multiple: boolean,
  words: { title: string; none: string },
  next: (picked: string[]) => void,
) {
  box.innerHTML = `<h2 class="title" id="why-title">${words.title}</h2>
    <button class="icon-button" id="why-close" aria-label="Close">${icons.close}</button>
    <div class="reasons">${reasons.map((reason) => `<button aria-pressed="false">${escape(reason)}</button>`).join("")}</div>
    <button id="why-next"></button>`;
  const $ = (selector: string) => box.querySelector(selector) as HTMLElement;
  const choices = [...box.querySelectorAll<HTMLElement>(".reasons button")];
  const screen = box.parentElement as HTMLElement;
  const covered = screen.querySelectorAll<HTMLElement>(
    ".nav, .answers, .latest",
  );
  const isPicked = (choice: HTMLElement) =>
    choice.getAttribute("aria-pressed") === "true";
  const set = (choice: HTMLElement, picked: boolean) => {
    choice.setAttribute("aria-pressed", String(picked));
    const some = multiple && choices.some(isPicked);
    $("#why-next").textContent = some ? "Next" : words.none;
    $("#why-next").className = `${some ? "primary" : "secondary"}-button`;
  };
  const stage = screen.querySelector(".stage") as HTMLElement;
  const tile = stage.querySelector(".tile") as HTMLElement;
  // Offsets leave out the transform set here, so measuring again gives the same result.
  const makeRoom = () => {
    const height = box.offsetTop;
    const scale = Math.min(1, (height - 2 * GAP) / tile.offsetHeight);
    const top = (height - tile.offsetHeight * scale) / 2;
    stage.style.transform = box.hidden
      ? ""
      : `translateY(${top - stage.offsetTop - tile.offsetTop * scale}px) scale(${scale})`;
  };
  new ResizeObserver(makeRoom).observe(screen);
  let openedAt = 0;
  const show = (shown: boolean) => {
    box.hidden = !shown;
    for (const element of covered) element.inert = shown;
    makeRoom();
  };
  const close = () => {
    const focused = box.contains(document.activeElement);
    show(false);
    if (focused) opener.focus();
  };
  const send = () => next(reasons.filter((_, at) => isPicked(choices[at])));
  // The box appears where the answer button was, so a double tap would hit it too.
  const doubleTap = ({ timeStamp }: Event) =>
    timeStamp - openedAt <= DOUBLE_TAP_MS;
  choices.forEach((choice, at) =>
    choice.addEventListener("click", (event) => {
      if (multiple) {
        openedAt = 0;
        set(choice, !isPicked(choice));
      } else if (!doubleTap(event)) next([reasons[at]]);
    }),
  );
  $("#why-next").addEventListener("click", (event) => {
    if (doubleTap(event)) return;
    if (multiple) send();
    else next([]);
  });
  $("#why-close").addEventListener("click", close);
  box.addEventListener("keydown", ({ key }) => {
    if (key === "Escape") close();
  });
  return {
    isOpen: () => !box.hidden,
    open(picked: string[] = []) {
      choices.forEach((choice, at) =>
        set(choice, picked.includes(reasons[at])),
      );
      show(true);
      openedAt = performance.now();
      choices[0].focus();
    },
    close,
    send,
  };
}
