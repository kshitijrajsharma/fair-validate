import type { Feature } from "geojson";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { classColors, LABEL_COLOR } from "./render";
import type { Imagery, Picture, Source } from "./source";
import type { Tile } from "./tiles";

const MARK = { color: "#ffffff", weight: 2, fill: false };
const CLOSE_UP = 2;
const FURTHER_OUT = 2;
const CLOSER_THAN_TILE = 3;

export function reviewMap(
  box: HTMLElement,
  { swipe, zoom }: Pick<Source, "swipe" | "zoom">,
  imagery: Imagery,
  onZoom: (canZoomIn: boolean, canZoomOut: boolean) => void,
) {
  const map = L.map(box, {
    attributionControl: false,
    keyboard: false,
    boxZoom: false,
    maxBoundsViscosity: 1,
    bounceAtZoomLimits: false,
    zoomControl: false,
    scrollWheelZoom: zoom,
    doubleClickZoom: false,
    dragging: !swipe,
    touchZoom: zoom,
    ...imagery.options,
  });
  map.getPanes().mapPane.setAttribute("aria-hidden", "true");
  const { classes } = imagery;
  let colors = new Map<string, string>();
  const classOf = (feature?: Feature) =>
    String(classes && feature?.properties?.[classes.property]);
  const style = (feature?: Feature) => ({
    color: colors.get(classOf(feature)) ?? LABEL_COLOR,
    weight: Math.max(2, box.clientWidth / 170),
    fill: feature?.geometry.type.endsWith("Point"),
    fillOpacity: 1,
  });
  const outline = L.geoJSON(undefined, {
    style,
    pointToLayer: (feature, at) =>
      L.circleMarker(at, { ...style(feature), radius: 4 }),
  }).addTo(map);

  let home: { center: L.LatLng; zoom: number } | undefined;
  let zooming = false;
  let animating = false;
  let refit = false;
  let waiting = 0;
  const atStart = () => !zooming && !!home && map.getZoom() - home.zoom < 0.01;
  const goHome = () => {
    if (home) map.setView(home.center, home.zoom);
  };
  map.on("zoomend zoomlevelschange", () =>
    onZoom(
      map.getZoom() < map.getMaxZoom() - 0.01,
      map.getZoom() > map.getMinZoom() + 0.01,
    ),
  );
  map.on("zoomstart", () => {
    zooming = true;
  });
  map.on("zoomanim", () => {
    animating = true;
  });
  map.on("zoomend", () => {
    zooming = false;
    animating = false;
    const steps = waiting;
    waiting = 0;
    if (refit) fit();
    else if (steps) map.setZoom(map.getZoom() + steps);
  });
  // Leaflet drops a zoom while another runs (Map._tryAnimatedZoom), so quick taps wait for its end.
  const zoomBy = (step: number) => {
    if (animating) waiting += step;
    else map.setZoom(map.getZoom() + step);
  };
  // Every scroll tick stops a running pan, so the way back to the centre starts again.
  map.on("moveend", () => {
    if (!swipe || !home || !atStart()) return;
    const away = map
      .latLngToContainerPoint(home.center)
      .distanceTo(map.getSize().divideBy(2));
    if (away > 1) map.panTo(home.center);
  });

  if (zoom)
    map.on("dblclick", ({ latlng }) => {
      if (!home) return;
      if (atStart())
        map.setZoomAround(
          latlng,
          Math.min(home.zoom + CLOSE_UP, map.getMaxZoom()),
        );
      else goHome();
    });

  let picture: Picture | undefined;
  const fit = () => {
    if (!picture || !map.getSize().x) return;
    // A running zoom animation overrides a new view, so the view is set again when it ends.
    refit = animating;
    map.options.minZoom = imagery.options.minZoom;
    const { limit, ...view } = picture.place(map);
    map.options.minZoom = limit
      ? view.zoom
      : Math.max(map.getMinZoom(), view.zoom - FURTHER_OUT);
    home = view;
    if (limit) {
      map.options.maxZoom = Math.max(
        imagery.options.maxZoom ?? 0,
        view.zoom + CLOSER_THAN_TILE,
      );
    }
    // The last item's limit would slide the map while the new view opens.
    map.setMaxBounds();
    map.setView(view.center, view.zoom, { animate: false });
    if (limit) map.setMaxBounds(limit);
    map.fire("zoomlevelschange");
    zooming = false;
  };
  map.on("resize", fit);

  const show = async (tile: Tile): Promise<Map<string, string>> => {
    picture = await imagery.read(tile);
    const { features, marks } = picture;
    const present = new Set(features.map(classOf));
    colors = classes
      ? classColors(
          classes,
          classes.values.filter((value) => present.has(value)),
        )
      : new Map();
    outline.clearLayers();
    for (const feature of features) outline.addData(feature);
    if (marks) L.geoJSON(marks, { style: MARK }).addTo(outline);
    // The end page hides the map, so its size may have changed unseen.
    map.invalidateSize({ animate: false });
    fit();
    return colors;
  };

  return {
    show,
    zoomIn: () => zoomBy(1),
    zoomOut: () => zoomBy(-1),
    outline: (visible: boolean) => {
      if (visible) outline.addTo(map);
      else outline.remove();
    },
    remove: () => void map.remove(),
  };
}
