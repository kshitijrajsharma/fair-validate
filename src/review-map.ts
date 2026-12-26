import type { Feature } from "geojson";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { classColors, LABEL_COLOR } from "./render";
import type { Imagery, Picture, Source } from "./source";
import type { Tile } from "./tiles";

const CLOSE_UP = 2;
const FURTHER_OUT = 2;
const NEARLY_FITTED = 0.5;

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
    touchZoom: zoom,
    ...imagery.options,
  });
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
  let returning = false;
  let animating = false;
  let refit = false;
  const atStart = () =>
    returning || (!zooming && !!home && map.getZoom() - home.zoom < 0.01);
  const goHome = () => {
    if (home) map.setView(home.center, home.zoom);
  };
  const setDragging = () =>
    swipe && atStart() ? map.dragging.disable() : map.dragging.enable();
  map.on("zoomend zoomlevelschange", () =>
    onZoom(
      map.getZoom() < map.getMaxZoom() - 0.01,
      map.getZoom() > map.getMinZoom() + 0.01,
    ),
  );
  map.on("zoomstart", () => {
    zooming = true;
  });
  const settle = () => {
    zooming = false;
    animating = false;
    if (refit) {
      fit();
      return;
    }
    if (home && map.getZoom() === home.zoom) returning = false;
    setDragging();
  };
  map.on("zoomanim", () => {
    animating = true;
  });
  map.on("zoomend", settle);
  // Every scroll tick stops a running pan, so the way back to the centre starts again.
  map.on("moveend", () => {
    if (!swipe || !home || returning || !atStart()) return;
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

  let peeking: boolean | undefined;
  if (zoom && swipe)
    L.DomEvent.on(box, "touchstart", (event) => {
      if ((event as TouchEvent).touches.length === 2) peeking = atStart();
    }).on(box, "touchend touchcancel", () => {
      const peek = peeking;
      peeking = undefined;
      if (peek === undefined || !home || !zooming || returning) return;
      if (!peek && map.getZoom() - home.zoom > NEARLY_FITTED) return;
      returning = true;
      // Leaflet ends the pinch after this event; with animation and snap off, the way back starts where the fingers left.
      const { zoomAnimation, zoomSnap } = map.options;
      Object.assign(map.options, { zoomAnimation: false, zoomSnap: 0 });
      setTimeout(() => {
        Object.assign(map.options, { zoomAnimation, zoomSnap });
        // A pinch that never left the fitted zoom ends without a zoomend.
        const fitted = map.getZoom() === home?.zoom;
        goHome();
        if (fitted) settle();
      });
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
    returning = false;
    if (limit) map.setMaxBounds(limit);
    map.setView(view.center, view.zoom, { animate: false });
    map.fire("zoomlevelschange");
    zooming = false;
    setDragging();
  };
  map.on("resize", fit);

  const show = async (tile: Tile): Promise<Map<string, string>> => {
    picture = await imagery.read(tile);
    const { features } = picture;
    const present = new Set(features.map(classOf));
    colors = classes
      ? classColors(
          classes,
          classes.values.filter((value) => present.has(value)),
        )
      : new Map();
    outline.clearLayers();
    for (const feature of features) outline.addData(feature);
    // The end page hides the map, so its size may have changed unseen.
    map.invalidateSize({ animate: false });
    fit();
    return colors;
  };

  return {
    atStart,
    show,
    zoomIn: () => void map.zoomIn(),
    zoomOut: () => void map.zoomOut(),
    outline: (visible: boolean) => {
      if (visible) outline.addTo(map);
      else outline.remove();
    },
    remove: () => void map.remove(),
  };
}
