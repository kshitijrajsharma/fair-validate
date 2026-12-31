import argparse
import sys
from pathlib import Path

import urllib3
import yaml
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
from fair_validate.project import Project
from fair_validate.sources import GRID, open_source


def build(config: Path) -> str:
    project = Project.model_validate(yaml.safe_load(config.read_text()))
    folder = config.parent
    source, target = folder / project.features_source, folder / project.features
    if source.resolve() == target.resolve():
        raise ValueError("features and features_source must be different files")
    by_tile = project.review_by == "tile"
    features = read_features(source, project.crs, allow_empty=by_tile)
    suggested = [project.suggestion_column, project.suggestion_boxes]
    for column in filter(None, [project.class_column, *suggested]):
        if column not in features.columns:
            raise ValueError(f"features_source has no column named {column}")
    if project.suggestion_boxes:
        name = project.suggestion_boxes
        features[name] = boxes_as_text(features, name)
    if by_tile and TILE_COLUMN not in features.columns:
        if any(suggested):
            raise ValueError(f"suggestions about tiles need a column named {TILE_COLUMN}")
        features = group_by_tile(features, project.tile_zoom)
    opened, max_zoom = open_source(project, folder)
    if by_tile:
        tiles = [parse_tile(text) for text in features[TILE_COLUMN]]
        boxes = [tuple(GRID.bounds(tile)) for tile in tiles]
        per_feature = [tiles_within(tile, max_zoom) for tile in tiles]
    else:
        boxes = list(features.bounds.itertuples(index=False, name=None))
        per_feature = [feature_tiles(box, project.margin, max_zoom) for box in boxes]
    west, south, east, north = zip(*boxes, strict=True)
    around = (min(west), min(south), max(east), max(north))
    wanted = sorted(set().union(*per_feature), key=tile_id)
    imagery = folder / project.imagery
    written = write_imagery(imagery, fetch_all(opened, wanted), around, project.title)
    features.to_parquet(target, index=False, compression="zstd", compression_level=15)
    bare = sum(not any(t.z == max_zoom and t in written for t in near) for near in per_feature)
    without = f" ({bare} without imagery at zoom {max_zoom})" if bare else ""
    return (
        f"Wrote {target} with {len(features)} features{without} "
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
    except BUILD_ERRORS as error:
        sys.exit(f"error: {error}")
