import argparse
import sys
from pathlib import Path

import urllib3
import yaml
from pyogrio.errors import DataSourceError
from pyproj.exceptions import CRSError

from fair_validate.features import read_features
from fair_validate.imagery import feature_tiles, fetch_all, tile_id, write_imagery
from fair_validate.project import Project
from fair_validate.sources import open_source


def build(config: Path) -> str:
    project = Project.model_validate(yaml.safe_load(config.read_text()))
    folder = config.parent
    source, target = folder / project.features_source, folder / project.features
    if source.resolve() == target.resolve():
        raise ValueError("features and features_source must be different files")
    features = read_features(source, project.crs)
    if project.class_column and project.class_column not in features.columns:
        raise ValueError(f"features_source has no column named {project.class_column}")
    opened, max_zoom = open_source(project, folder)
    per_feature = [
        feature_tiles(bounds, project.margin, max_zoom)
        for bounds in features.bounds.itertuples(index=False, name=None)
    ]
    wanted = sorted(set().union(*per_feature), key=tile_id)
    imagery = folder / project.imagery
    written = write_imagery(
        imagery, fetch_all(opened, wanted), tuple(features.total_bounds), project.title
    )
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
