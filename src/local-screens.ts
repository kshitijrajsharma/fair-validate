import { MissingError } from "./api";
import { results } from "./local-format";
import { icons } from "./icons";
import {
  keepOffline,
  keepOnline,
  linkTo,
  openFiles,
  openLink,
} from "./local-open";
import {
  deleteLocalProject,
  getLocalProject,
  localAnswers,
  localProjects,
  type LocalAnswer,
  type LocalProject,
} from "./store";
import {
  app,
  bar,
  escape,
  iosWithoutOffline,
  markdown,
  meter,
  modes,
  networkPill,
  percent,
  percentDone,
  session,
  skeleton,
  yourAnswers,
  type Current,
} from "./ui";

const megabytes = (bytes: number) => `${Math.ceil(bytes / 1e6)} MB`;

export async function localLinkScreen(
  link: string,
  current: Current,
): Promise<void> {
  app.innerHTML = `${bar("Validate", "#/local", networkPill())}<section class="scroll plain"><p class="empty" id="loading" role="status">Opening the project</p></section>`;
  const loading = app.querySelector("#loading") as HTMLElement;
  const id = await openLink(link, (loaded) => {
    loading.textContent = `Updating the offline imagery: ${megabytes(loaded)}`;
  });
  if (current()) location.replace(`#/local/${id}`);
}

export async function localListScreen(current: Current): Promise<void> {
  const projects = await localProjects();
  const answers = await Promise.all(projects.map(({ id }) => localAnswers(id)));
  if (!current()) return;
  const cards = projects.map((project, index) => {
    const total = project.features.features.length;
    const done = answers[index].length;
    return `<a class="card" href="#/local/${project.id}"><h2>${escape(project.title)}</h2><p class="summary">${escape(project.question)}</p>${meter(done, total)}<div class="meta"><span>${percentDone(done, total)}</span><span>${done.toLocaleString()} / ${total.toLocaleString()}</span></div></a>`;
  });
  app.innerHTML = `${bar("Validate", null, networkPill())}${modes("local")}
    <section class="scroll plain">
      ${cards.join("") || `<p class="empty">Open a project from a link or from your device. Your answers stay on this device.</p>`}
    </section>
    <footer class="footer plain">
      <form class="link" id="link"><input name="url" type="url" required placeholder="https://.../project.yaml" aria-label="Link to a project YAML file" /><button>Open link</button></form>
      <label class="secondary-button" for="files">Open files</label><input class="visually-hidden" id="files" type="file" multiple />
      <p class="problem" id="problem" role="alert"></p>
    </footer>`;
  const form = app.querySelector("#link") as HTMLFormElement;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    location.hash = linkTo(String(new FormData(form).get("url")));
  });
  const picker = app.querySelector("#files") as HTMLInputElement;
  picker.addEventListener("change", () => {
    openFiles([...(picker.files ?? [])]).then(
      (id) => {
        if (current()) location.hash = `#/local/${id}`;
      },
      (error: Error) => {
        if (!current()) return;
        picker.value = "";
        (app.querySelector("#problem") as HTMLElement).textContent =
          error.message;
      },
    );
  });
}

function bindOffline(project: LocalProject, current: Current): void {
  const toggle = app.querySelector<HTMLButtonElement>("#offline");
  if (!toggle) return;
  const label = app.querySelector("#saved") as HTMLElement;
  const savingBar = app.querySelector("#saving") as HTMLElement;
  const problem = app.querySelector("#problem") as HTMLElement;
  const leaving = new AbortController();
  session.leave = () => leaving.abort();
  const size = project.imagerySize ?? 0;
  const show = (saved: boolean) => {
    toggle.setAttribute("aria-pressed", String(saved));
    toggle.disabled = false;
    savingBar.hidden = true;
    label.textContent = `Available offline${size ? ` (${megabytes(size)})` : ""}`;
  };
  show(!!project.imagery);
  toggle.closest(".row")?.addEventListener("click", (event) => {
    if (!toggle.contains(event.target as Node)) toggle.click();
  });
  toggle.addEventListener("click", async () => {
    const wanted = toggle.getAttribute("aria-pressed") !== "true";
    toggle.setAttribute("aria-pressed", String(wanted));
    toggle.disabled = true;
    problem.textContent = "";
    try {
      if (wanted) {
        savingBar.hidden = false;
        await keepOffline(
          project,
          (loaded) => {
            label.textContent = `Saving ${megabytes(loaded)}${size ? ` of ${megabytes(size)}` : ""}`;
            savingBar.style.setProperty(
              "--progress",
              String(size && loaded / size),
            );
          },
          leaving.signal,
        );
      } else await keepOnline(project.id);
      if (current()) show(wanted);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (!current()) return;
      show(!wanted);
      problem.textContent = error.message;
    }
    const focused = document.activeElement;
    if (current() && (focused === document.body || focused === toggle))
      toggle.focus({ preventScroll: true });
  });
}

function saveResults(project: LocalProject, answers: LocalAnswer[]): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(results(project, answers))], {
      type: "application/geo+json",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${project.title.replace(/[^\p{L}\p{N}]+/gu, "-")}-results.geojson`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function localProjectScreen(
  id: string,
  current: Current,
): Promise<void> {
  app.innerHTML = `${bar("", "#/local", networkPill())}<section class="scroll plain" aria-busy="true">${skeleton(24, 6, 26, 120)}</section>`;
  const project = await getLocalProject(id);
  if (!project)
    throw new MissingError("This project is not saved on this device.");
  const answers = await localAnswers(id);
  if (!current()) return;
  const total = project.features.features.length;
  const left = total - answers.length;
  const review = `<a class="${left ? "primary" : "secondary"}-button" href="#/local/${id}/go">${left ? (answers.length ? "Continue" : "Start") : "Review again"}</a>`;
  const download = `<button class="${left ? "secondary" : "primary"}-button" id="download">Download results</button>`;
  app.innerHTML = `${bar(project.title, "#/local", networkPill())}
    <section class="scroll plain">
      <h2 class="title">${escape(project.title)}</h2>
      ${meter(answers.length, total)}
      <div class="meta"><span>${left.toLocaleString()} of ${total.toLocaleString()} left</span><span>${percent(answers.length, total)}</span></div>
      ${answers.length ? `<p class="note">${yourAnswers(answers.map((answer) => answer.valid))}</p>` : ""}
      ${
        project.imageryUrl
          ? `<div class="row"><span class="label">${icons.cloudDownload}<span id="saved"></span></span><button class="toggle" id="offline" aria-label="Available offline"></button></div><div class="saving" id="saving" hidden><i></i></div><p class="problem" id="problem" role="alert"></p>${iosWithoutOffline() ? `<p class="note">Saved imagery works while this page stays open. To open the app offline, open it in Safari and add it to your Home Screen.</p>` : ""}`
          : ""
      }
      <p class="note">Answers are saved only in this browser. Download the results to keep a copy.</p>
      ${project.description ? `<div class="description">${markdown(project.description)}</div>` : ""}
      <button class="text-button" id="remove">Remove from this device</button>
    </section>
    <footer class="footer plain">${left ? review + download : download + review}</footer>`;
  bindOffline(project, current);
  app
    .querySelector("#download")
    ?.addEventListener("click", () => saveResults(project, answers));
  const remove = app.querySelector("#remove") as HTMLButtonElement;
  let confirmed = false;
  remove.addEventListener("click", () => {
    if (!confirmed) {
      confirmed = true;
      remove.textContent = "Press again to delete the project and its answers";
      return;
    }
    void deleteLocalProject(id).then(() => {
      location.hash = "#/local";
    });
  });
}
