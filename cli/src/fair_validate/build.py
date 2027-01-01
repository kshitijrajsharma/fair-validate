import argparse
import sys
from pathlib import Path

import geopandas
import urllib3
import yaml
from pydantic import ValidationError
from pyogrio.errors import DataSourceError
from pyproj.exceptions import CRSError

from fair_validate.features import TILE_COLUMN, boxes_as_text, group_by_tile, read_features
from fair_validate.imagery import (
    feature_tiles,
    fetch_all,
    parse_tile,
    tile_id,
    tiles_within,
    write_imagery,
)
from fair_validate.photos import pack_photos, read_photos
from fair_validate.project import Project, explain
from fair_validate.sources import GRID, open_source


def build(config: Path) -> str:
    project = Project.model_validate(yaml.safe_load(config.read_text()))
    folder = config.parent
    if project.photos:
        return build_photos(project, config)
    source, target = folder / project.features, config.with_suffix(".parquet")
    if source.resolve() == target.resolve():
        raise ValueError(f"the build writes {target.name}; rename your file or the YAML file")
    by_tile = project.review_by == "tile"
    features = read_features(source, project.crs, allow_empty=by_tile)
    suggested = [project.model_answer, project.model_areas]
    for column in filter(None, [project.color_by, *suggested]):
        if column not in features.columns:
            raise ValueError(f"the features file doesn't have a column named {column}")
    if project.model_areas:
        name = project.model_areas
        features[name] = boxes_as_text(features, name)
    if by_tile and TILE_COLUMN not in features.columns:
        if any(suggested):
            raise ValueError(f"a model's answers about tiles need a column named {TILE_COLUMN}")
        features = group_by_tile(features, project.tile_zoom)
    opened, max_zoom = open_source(project, folder)
    if by_tile:
        tiles = [parse_tile(text) for text in features[TILE_COLUMN]]
        boxes = [tuple(GRID.bounds(tile)) for tile in tiles]
        per_feature = [tiles_within(tile, max_zoom) for tile in tiles]
    else:
        boxes = list(features.bounds.itertuples(index=False, name=None))
        per_feature = [feature_tiles(box, project.margin_meters, max_zoom) for box in boxes]
    west, south, east, north = zip(*boxes, strict=True)
    around = (min(west), min(south), max(east), max(north))
    wanted = sorted(set().union(*per_feature), key=tile_id)
    imagery = config.with_suffix(".pmtiles")
    written = write_imagery(imagery, fetch_all(opened, wanted), around, project.title)
    write_features(features, target)
    bare = sum(not any(t.z == max_zoom and t in written for t in near) for near in per_feature)
    without = f" ({bare} without imagery at zoom {max_zoom})" if bare else ""
    return summary(config, target, f"{len(features)} features{without}", imagery)


def build_photos(project: Project, config: Path) -> str:
    table, root = read_photos(project.photos, config.parent)
    column = project.model_answer
    if column and column not in table.columns:
        raise ValueError(f"the list of photos doesn't have a field named {column}")
    target, imagery = config.with_suffix(".parquet"), config.with_suffix(".pmtiles")
    photos = pack_photos(table, root, imagery, project)
    write_features(photos, target)
    return summary(config, target, f"{len(photos)} photos", imagery)


def write_features(features: geopandas.GeoDataFrame, target: Path) -> None:
    features.to_parquet(target, index=False, compression="zstd", compression_level=15)


def summary(config: Path, target: Path, content: str, imagery: Path) -> str:
    return (
        f"Wrote {target} with {content} "
        f"and {imagery}, {imagery.stat().st_size / 1e6:.1f} MB.\n"
        f"Upload both with {config.name}, or open the three files in the app."
    )


BUILD_ERRORS = (
    ValueError,
    OSError,
    yaml.YAMLError,
    urllib3.exceptions.HTTPError,
    DataSourceError,
    CRSError,
)


def main() -> None:
    parser = argparse.ArgumentParser(prog="fair-validate")
    commands = parser.add_subparsers(dest="command", required=True)
    command = commands.add_parser("build", help="build the features and imagery of a project")
    command.add_argument("config", type=Path, help="project YAML file")
    arguments = parser.parse_args()
    try:
        print(build(arguments.config))
    except ValidationError as error:
        sys.exit(f"error: {explain(error)}")
    except BUILD_ERRORS as error:
        sys.exit(f"error: {error}")
