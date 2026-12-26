from pathlib import Path

import geopandas

MAX_LATITUDE = 85
PARQUET_SUFFIXES = (".parquet", ".geoparquet")


def read_features(path: Path, crs: str | None) -> geopandas.GeoDataFrame:
    parquet = path.suffix.lower() in PARQUET_SUFFIXES
    features = geopandas.read_parquet(path) if parquet else geopandas.read_file(path)
    if crs:
        features = features.set_crs(crs, allow_override=True)
    if features.empty:
        raise ValueError("features_source has no features")
    if features.crs is None:
        raise ValueError("features_source does not name its CRS; add crs to the project file")
    shapes = features.geometry
    unusable = shapes.isna() | shapes.is_empty | (shapes.geom_type == "GeometryCollection")
    if unusable.any():
        raise ValueError(f"{unusable.sum()} features have an empty or mixed geometry")
    features = features.to_crs(4326)
    if shapes.name != "geometry":
        features = features.rename_geometry("geometry")
    west, south, east, north = features.total_bounds
    if not (west >= -180 and east <= 180 and south >= -MAX_LATITUDE and north <= MAX_LATITUDE):
        raise ValueError("features fall outside the web map; set crs to the CRS of features_source")
    return features
