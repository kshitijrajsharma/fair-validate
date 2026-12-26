import { linkTo, openFiles, openLink } from "./local-open";
import { app, bar, megabytes, networkPill, skeleton, type Current } from "./ui";

export async function linkScreen(
  link: string,
  current: Current,
): Promise<void> {
  app.innerHTML = `${bar("", "#/local", networkPill())}<section class="scroll" aria-busy="true"><p class="visually-hidden" id="loading" role="status">Opening the project</p>${skeleton(24, 6, 26, 120, 120)}</section>`;
  const loading = app.querySelector("#loading") as HTMLElement;
  const id = await openLink(link, (loaded) => {
    loading.className = "note";
    loading.textContent = `Updating the offline imagery: ${megabytes(loaded)}`;
  });
  if (current()) location.replace(`#/local/${id}`);
}

const html = `
      <form class="link" id="link"><input name="url" type="url" required placeholder="https://.../project.yaml" aria-label="Link to a project YAML file" /><button>Open link</button></form>
      <label class="secondary-button" for="files">Open files</label><input class="visually-hidden" id="files" type="file" multiple />
      <p class="problem" id="problem" role="alert"></p>
    `;

function bind(current: Current): void {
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

export const footer = { html, bind };
