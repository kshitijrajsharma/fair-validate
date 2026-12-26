import { MissingError, saveListForOffline } from "./api";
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

async function localRoute(
  id: string | undefined,
  action: string | undefined,
  current: () => boolean,
): Promise<void> {
  if (id && action === "go") {
    const { localReviewScreen } = await import("./local-review-screen");
    if (current()) await localReviewScreen(id, current);
    return;
  }
  const [{ linkIn }, screens] = await Promise.all([
    import("./local-open"),
    import("./local-screens"),
  ]);
  if (!current()) return;
  const link = linkIn(location.hash);
  if (link !== undefined) await screens.localLinkScreen(link, current);
  else if (id) await screens.localProjectScreen(id, current);
  else await screens.localListScreen(current);
}

async function route(): Promise<void> {
  session.leave?.();
  session.leave = undefined;
  const [, kind, id, action] = location.hash.split("/");
  const mine = ++generation;
  const current = () => mine === generation;
  const local = kind ? kind.startsWith("local") : remember("mode") === "local";
  if (local || kind === "fair") remember("mode", local ? "local" : "fair");
  try {
    if (local) await localRoute(id, action, current);
    else if (kind === "p" && action === "go") await validateScreen(id, current);
    else if (kind === "p") await projectScreen(id, current);
    else await listScreen(current);
    if (!local) saveAheadOnce();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    if (!current()) return;
    const home = !id && (!kind || kind === "fair" || kind === "local");
    const plain = local ? " plain" : "";
    const action =
      error instanceof MissingError && !home
        ? `<a class="primary-button" href="#/">Back to projects</a>`
        : `<button class="primary-button" id="retry">Try again</button>`;
    app.innerHTML = `${bar("Validate", home ? null : "#/", networkPill())}${home ? modes(local ? "local" : "fair") : ""}<section class="scroll${plain}"><p class="empty">${escape(error.message)}</p></section><footer class="footer${plain}">${action}</footer>`;
    app.querySelector("#retry")?.addEventListener("click", () => void route());
  }
}

window.addEventListener("hashchange", () => void route());
const refreshPills = () =>
  document
    .querySelectorAll(".net")
    .forEach((slot) => (slot.innerHTML = offlinePill()));
window.addEventListener("online", refreshPills);
window.addEventListener("offline", refreshPills);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
startSync();
void route();
