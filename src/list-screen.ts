import { ReadError } from "./api";
import { icons } from "./icons";
import type { Mode } from "./source";
import {
  app,
  bar,
  contributors,
  escape,
  meter,
  modes,
  networkPill,
  percentDone,
  skeleton,
  type Current,
} from "./ui";

export async function listScreen(mode: Mode, current: Current): Promise<void> {
  const footer = mode.footer
    ? `<footer class="footer">${mode.footer.html}</footer>`
    : "";
  app.innerHTML = `${bar("Validate", null, networkPill())}${modes(mode.name)}<section class="scroll" id="list" aria-busy="true">${skeleton(96, 96)}</section>${footer}`;
  mode.footer?.bind(current);
  const list = app.querySelector("#list") as HTMLElement;
  const sources = await mode.list();
  if (!current()) return;
  list.removeAttribute("aria-busy");
  const about = `<p class="note">${mode.about} <a href="https://github.com/kshitijrajsharma/fair-validate#readme">How it works</a></p>`;
  if (!sources.length) {
    list.innerHTML = about + mode.empty;
    return;
  }
  const cards = sources
    .map(
      ({ id, href, icon, title, question }) => `<a class="card" href="${href}">
        <h2>${icon}${escape(title)}</h2>
        <p class="summary">${escape(question)}</p>
        <div data-progress="${id}">${skeleton(6)}<div class="meta"><span>&nbsp;</span></div></div></a>`,
    )
    .join("");
  list.innerHTML = about + cards;
  for (const source of sources) {
    const slot = list.querySelector(
      `[data-progress="${source.id}"]`,
    ) as HTMLElement;
    Promise.all([source.progress(), source.savedOffline()]).then(
      ([{ list, done }, saved]) => {
        const status = source.finished
          ? `<span class="status done">${icons.check}Finished</span>`
          : saved
            ? `<span class="status">${icons.cloudDownload}Saved offline</span>`
            : "";
        slot.innerHTML = `${meter(done, list.length)}<div class="meta"><span class="meta-start">${percentDone(done, list.length)}${status}</span><span>${contributors(source.contributors)}</span></div>`;
      },
      (error: unknown) => {
        if (!(error instanceof ReadError)) throw error;
        if (navigator.onLine) {
          slot.innerHTML = `<p class="note">${escape(error.message)}</p>`;
          return;
        }
        slot.parentElement?.classList.add("unavailable");
        slot.parentElement?.setAttribute(
          "aria-label",
          `${source.title}, not saved for offline`,
        );
        slot.remove();
      },
    );
  }
}
