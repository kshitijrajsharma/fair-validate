import { MissingError, saveListForOffline } from "./api";
import { fair } from "./fair";
import { listScreen } from "./list-screen";
import { projectScreen } from "./project-screen";
import { startSync } from "./sync";
import {
  app,
  bar,
  escape,
  modes,
  networkPill,
  offlinePill,
  remember,
  session,
} from "./ui";
import { validateScreen } from "./validate-screen";
import "./styles.css";

let generation = 0;
let savedAhead = false;

function saveAheadOnce(): void {
  if (savedAhead || !navigator.onLine) return;
  savedAhead = true;
  void saveListForOffline();
}

async function route(): Promise<void> {
  session.leave?.();
  session.leave = undefined;
  const [, kind, id, action] = location.hash.split("/");
  const mine = ++generation;
  const current = () => mine === generation;
  const local = kind ? kind.startsWith("local") : remember("mode") === "local";
  if (kind) remember("mode", local ? "local" : "fair");
  try {
    const link = local && (await import("./local-open")).linkIn(location.hash);
    if (link) {
      const { linkScreen } = await import("./local-link");
      if (current()) await linkScreen(link, current);
      return;
    }
    const mode = local ? (await import("./local")).local : fair;
    if (!current()) return;
    if (id && action === "go")
      await validateScreen(() => mode.open(id), current);
    else if (id) await projectScreen(() => mode.open(id), current);
    else await listScreen(mode, current);
    if (!local) saveAheadOnce();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    if (!current()) return;
    const home = !id && (!kind || kind === "fair" || kind === "local");
    const action =
      error instanceof MissingError && !home
        ? `<a class="primary-button" href="#/">Back to projects</a>`
        : `<button class="primary-button" id="retry">Try again</button>`;
    app.innerHTML = `${bar("Validate", home ? null : "#/", networkPill())}${home ? modes(local ? "local" : "fair") : ""}<section class="scroll"><p class="empty">${escape(error.message)}</p></section><footer class="footer">${action}</footer>`;
    app.querySelector("#retry")?.addEventListener("click", () => void route());
  }
}

const reviewing = () => location.hash.endsWith("/go");
let outdated = false;

function reloadOutdated(): boolean {
  if (!outdated || reviewing()) return false;
  location.reload();
  return true;
}

window.addEventListener("hashchange", () => {
  if (!reloadOutdated()) void route();
});
const refreshPills = () =>
  document
    .querySelectorAll(".net")
    .forEach((slot) => (slot.innerHTML = offlinePill()));
window.addEventListener("online", refreshPills);
window.addEventListener("offline", refreshPills);
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  // On a first visit the page already runs the version being installed.
  if (navigator.serviceWorker.controller)
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      outdated = true;
      reloadOutdated();
    });
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
}
startSync();
void route();
