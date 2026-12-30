import { icons } from "./icons";
import { escape } from "./ui";

const DOUBLE_TAP_MS = 400;

/** Asks which reasons apply; closing gives the focus back to `opener`. */
export function reasonPicker(
  box: HTMLElement,
  opener: HTMLElement,
  reasons: string[],
  next: (picked: string[]) => void,
) {
  box.innerHTML = `<h2 class="title" id="why-title">Why?</h2>
    <button class="icon-button" id="why-close" aria-label="Close">${icons.close}</button>
    <div class="reasons">${reasons.map((reason) => `<button aria-pressed="false">${escape(reason)}</button>`).join("")}</div>
    <button id="why-next"></button>`;
  const $ = (selector: string) => box.querySelector(selector) as HTMLElement;
  const choices = [...box.querySelectorAll<HTMLElement>(".reasons button")];
  const screen = box.parentElement as HTMLElement;
  const covered = screen.querySelectorAll<HTMLElement>(".nav, .answers");
  const isPicked = (choice: HTMLElement) =>
    choice.getAttribute("aria-pressed") === "true";
  const set = (choice: HTMLElement, picked: boolean) => {
    choice.setAttribute("aria-pressed", String(picked));
    const some = choices.some(isPicked);
    $("#why-next").textContent = some ? "Next" : "No reason";
    $("#why-next").className = `${some ? "primary" : "secondary"}-button`;
  };
  let openedAt = 0;
  const show = (shown: boolean) => {
    box.hidden = !shown;
    for (const element of covered) element.inert = shown;
  };
  const close = () => {
    const focused = box.contains(document.activeElement);
    show(false);
    if (focused) opener.focus();
  };
  const send = () => next(reasons.filter((_, at) => isPicked(choices[at])));
  for (const choice of choices)
    choice.addEventListener("click", () => {
      openedAt = 0;
      set(choice, !isPicked(choice));
    });
  $("#why-next").addEventListener("click", ({ timeStamp }) => {
    // It appears where the answer button was, so a double tap would hit it too.
    if (timeStamp - openedAt > DOUBLE_TAP_MS) send();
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
