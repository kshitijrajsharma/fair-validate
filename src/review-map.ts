import type { Feature } from "geojson";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { classColors, LABEL_COLOR } from "./render";
import type { Imagery, Picture, Source } from "./source";
import type { Tile } from "./tiles";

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
    doubleClickZoom: zoom,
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
  const atStart = () =>
    !zooming && !!home && Math.abs(map.getZoom() - home.zoom) < 0.01;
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
  map.on("zoomend", () => {
    zooming = false;
    setDragging();
    if (swipe && home && atStart()) map.panTo(home.center);
  });

  let picture: Picture | undefined;
  const fit = () => {
    if (!picture || !map.getSize().x) return;
    const { limit, ...view } = picture.place(map);
    home = view;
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
    outline: (visible: boolean) =>
      void (visible ? outline.addTo(map) : outline.remove()),
    remove: () => void map.remove(),
  };
}
