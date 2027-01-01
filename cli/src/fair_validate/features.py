import json
from pathlib import Path

import geopandas
import numpy as np
import shapely

from fair_validate.sources import GRID

MAX_LATITUDE = 85
TILE_COLUMN = "tile"
COLLECT = {
    "Point": shapely.multipoints,
    "LineString": shapely.multilinestrings,
    "Polygon": shapely.multipolygons,
}
PARQUET_SUFFIXES = (".parquet", ".geoparquet")


def read_features(
    path: Path, crs: str | None, *, allow_empty: bool = False
) -> geopandas.GeoDataFrame:
    parquet = path.suffix.lower() in PARQUET_SUFFIXES
    features = geopandas.read_parquet(path) if parquet else geopandas.read_file(path)
    if crs:
        features = features.set_crs(crs, allow_override=True)
    if features.empty:
        raise ValueError("the features file is empty")
    if features.crs is None:
        raise ValueError("the features file does not name its CRS; add crs to the project file")
    shapes = features.geometry
    empty = shapes.isna() | shapes.is_empty
    mixed = shapes.geom_type == "GeometryCollection"
    unusable = mixed & ~empty if allow_empty else empty | mixed
    if unusable.any():
        raise ValueError(f"{unusable.sum()} features have an empty or mixed geometry")
    # The app takes a missing geometry as nothing to outline, and refuses an empty one.
    features.loc[empty, shapes.name] = None
    features = features.to_crs(4326)
    if shapes.name != "geometry":
        features = features.rename_geometry("geometry")
    if empty.all():
        return features
    west, south, east, north = features.total_bounds
    if not (west >= -180 and east <= 180 and south >= -MAX_LATITUDE and north <= MAX_LATITUDE):
        raise ValueError(
            "features fall outside the web map; set crs to the CRS of the features file"
        )
    return features


def boxes_as_text(features: geopandas.GeoDataFrame, name: str) -> np.ndarray:
    """The column as GeoJSON text; raises unless each value is empty or an area on the map."""
    column = features[name]
    texts = [
        value if isinstance(value, str) else json.dumps(value, default=np.ndarray.tolist)
        for value in column
    ]
    shapes = shapely.from_geojson(texts, on_invalid="ignore")
    west, south, east, north = shapely.bounds(shapes).T
    areas = np.isin(shapely.get_type_id(shapes), [3, 6])
    placed = (west >= -180) & (east <= 180) & (south >= -90) & (north <= 90)
    wrong = column.notna() & ~(areas & placed)
    if wrong.any():
        raise ValueError(
            f"{wrong.sum()} values in {name} are not GeoJSON areas in longitude and latitude"
        )
    return shapely.to_geojson(shapes)


def group_by_tile(features: geopandas.GeoDataFrame, zoom: int) -> geopandas.GeoDataFrame:
    """One row per tile, with every shape that reaches into it kept whole."""
    if features.geometry.isna().any():
        raise ValueError(f"features without a geometry need a column named {TILE_COLUMN}")
    shapes = features.geometry.explode(ignore_index=True)
    kinds = shapes.geom_type.unique()
    if len(kinds) != 1:
        raise ValueError(
            "review_by: tile needs features of one kind: all points, all lines or all areas"
        )
    boxes = shapes.bounds.itertuples(index=False, name=None)
    tiles = sorted({tile for bounds in boxes for tile in GRID.tiles(*bounds, zooms=[zoom])})
    squares = np.array([shapely.box(*GRID.bounds(tile)) for tile in tiles])
    shape, square = shapely.STRtree(squares).query(shapes.to_numpy(), predicate="intersects")
    if kinds[0] != "Point":
        # A shape that only touches a tile would draw a line along its edge.
        inside = shapely.relate_pattern(shapes.to_numpy()[shape], squares[square], "T********")
        shape, square = shape[inside], square[inside]
    used, group = np.unique(square, return_inverse=True)
    order = np.argsort(group, kind="stable")
    merged = COLLECT[kinds[0]](shapes.to_numpy()[shape[order]], indices=group[order])
    names = [f"{tile.z}/{tile.x}/{tile.y}" for tile in (tiles[at] for at in used)]
    return geopandas.GeoDataFrame({TILE_COLUMN: names}, geometry=merged, crs=features.crs)
