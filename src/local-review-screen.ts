import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  FetchSource,
  FileSource,
  leafletRasterLayer,
  PMTiles,
  type Source,
} from "pmtiles";

import { MissingError } from "./api";
import { icons } from "./icons";
import {
  getLocalProject,
  localAnswers,
  putLocalAnswer,
  type LocalProject,
} from "./store";
import {
  app,
  bar,
  escape,
  networkPill,
  session,
  skeleton,
  type Current,
} from "./ui";

const CLOSER_ZOOMS = 2;
const OUTLINE = { color: "#d63f40", weight: 2, fill: false };

function imagerySource({ id, imagery, imageryUrl }: LocalProject): Source {
  if (imagery) return new FileSource(new File([imagery], id));
  if (imageryUrl) return new FetchSource(imageryUrl);
  throw new MissingError("This project has no imagery.");
}

export async function localReviewScreen(
  id: string,
  current: Current,
): Promise<void> {
  app.innerHTML = `${bar("", `#/local/${id}`, "")}<section class="scroll plain" aria-busy="true">${skeleton(48, 360)}</section>`;
  const project = await getLocalProject(id);
  if (!project)
    throw new MissingError("This project is not saved on this device.");
  const archive = new PMTiles(imagerySource(project));
  const [saved, header] = await Promise.all([
    localAnswers(id),
    archive.getHeader().catch((error: unknown) => {
      if (!(error instanceof Error)) throw error;
      if (!(error instanceof TypeError))
        throw new Error(`The imagery could not be read: ${error.message}`);
      throw new Error(
        "The imagery could not be read. Connect to the internet, or turn on Available offline before you go.",
      );
    }),
  ]);
  if (!current()) return;
  const features = project.features.features;
  const answers = new Map(saved.map((answer) => [answer.index, answer.valid]));
  const nextOpen = (from: number) =>
    features
      .map((_, step) => (from + step) % features.length)
      .find((index) => !answers.has(index));
  let position = nextOpen(0) ?? 0;

  app.innerHTML = `${bar(project.title, `#/local/${id}`, networkPill(`<span class="counter" id="counter"></span>`))}
    <section class="review plain">
      <p class="question">${escape(project.question)}</p>
      <div class="map" id="map"></div>
      <p class="message-line" id="message" role="alert"></p>
      <div class="nav">
        <button id="previous" aria-label="Previous">${icons.chevron}</button>
        <button id="outline" aria-label="Hide the outline" aria-pressed="false">${icons.eyeClosed}</button>
        <button class="next" id="next" aria-label="Next">${icons.chevron}</button>
      </div>
      <div class="answers"><button class="no" id="no">No</button><button class="yes" id="yes">Yes</button></div>
    </section>`;
  const $ = <T extends HTMLElement>(selector: string) =>
    app.querySelector(selector) as T;
  const yes = $<HTMLButtonElement>("#yes");
  const no = $<HTMLButtonElement>("#no");
  const outlineToggle = $<HTMLButtonElement>("#outline");

  const map = L.map($("#map"), {
    attributionControl: false,
    keyboard: false,
    minZoom: header.minZoom,
    maxZoom: header.maxZoom + CLOSER_ZOOMS,
  });
  leafletRasterLayer(archive, {
    minZoom: header.minZoom,
    maxZoom: header.maxZoom + CLOSER_ZOOMS,
    maxNativeZoom: header.maxZoom,
  }).addTo(map);
  const outline = L.geoJSON(undefined, {
    style: OUTLINE,
    pointToLayer: (_, point) => L.circleMarker(point, OUTLINE),
  }).addTo(map);

  const show = () => {
    outline.clearLayers().addData(features[position]);
    const bounds = outline.getBounds();
    const around = (corner: L.LatLng) => corner.toBounds(project.margin * 2);
    const view = around(bounds.getSouthWest()).extend(
      around(bounds.getNorthEast()),
    );
    // The margin box fills the frame unless that would cut the feature.
    const zoom = Math.min(
      map.getBoundsZoom(view, true),
      map.getBoundsZoom(bounds.pad(0.1)),
    );
    map.setView(bounds.getCenter(), zoom, { animate: false });
    $("#counter").textContent =
      `${answers.size.toLocaleString()} / ${features.length.toLocaleString()}`;
    yes.setAttribute("aria-pressed", String(answers.get(position) === true));
    no.setAttribute("aria-pressed", String(answers.get(position) === false));
  };

  const move = (step: 1 | -1) => {
    position = (position + step + features.length) % features.length;
    show();
  };

  let busy = false;
  const answer = async (valid: boolean) => {
    if (busy) return;
    busy = true;
    const index = position;
    try {
      await putLocalAnswer(id, { index, valid });
      $("#message").textContent = "";
    } catch (error) {
      if (!(error instanceof Error || error instanceof DOMException))
        throw error;
      $("#message").textContent = `This answer was not saved: ${error.message}`;
      return;
    } finally {
      busy = false;
    }
    if (!current()) return;
    const wasOpen = !answers.has(index);
    answers.set(index, valid);
    const next = nextOpen(index + 1);
    if (next !== undefined) position = next;
    else if (wasOpen) {
      location.hash = `#/local/${id}`;
      return;
    } else position = (index + 1) % features.length;
    show();
  };

  yes.addEventListener("click", () => void answer(true));
  no.addEventListener("click", () => void answer(false));
  $("#next").addEventListener("click", () => move(1));
  $("#previous").addEventListener("click", () => move(-1));
  outlineToggle.addEventListener("click", () => {
    const hidden = outlineToggle.getAttribute("aria-pressed") !== "true";
    outlineToggle.setAttribute("aria-pressed", String(hidden));
    if (hidden) outline.remove();
    else outline.addTo(map);
  });
  const keys: Record<string, () => void> = {
    ArrowRight: () => void answer(true),
    ArrowLeft: () => void answer(false),
    ArrowUp: () => move(1),
    ArrowDown: () => move(-1),
  };
  const onKey = (event: KeyboardEvent) => {
    if (!keys[event.key] || event.repeat) return;
    event.preventDefault();
    keys[event.key]();
  };
  document.addEventListener("keydown", onKey);
  session.leave = () => {
    document.removeEventListener("keydown", onKey);
    map.remove();
  };
  show();
}
