import math
import sys
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

import morecantile
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer

from fair_validate.sources import CONNECTIONS, GRID, OpenTiles

METERS_PER_DEGREE = 111_320
WIDER_ZOOMS = 2
# Half the 640 px max-height of .review .map in src/styles.css, in tiles of 256 px.
SCREEN_TILES = 1.25
BATCH = 8

Bounds = tuple[float, float, float, float]


def feature_tiles(bounds: Bounds, margin: float, max_zoom: int) -> set[morecantile.Tile]:
    west, south, east, north = bounds
    parallel = math.cos(math.radians((south + north) / 2))
    width = max((east - west) * parallel, north - south) + 2 * margin / METERS_PER_DEGREE
    fitting = min(max_zoom, int(math.log2(360 * parallel / width)))
    tiles: set[morecantile.Tile] = set()
    for zoom in range(max(0, fitting - WIDER_ZOOMS), max_zoom + 1):
        pad = SCREEN_TILES * 360 * parallel / 2**zoom
        box = (west - pad / parallel, south - pad, east + pad / parallel, north + pad)
        tiles.update(GRID.tiles(*box, zooms=[zoom]))
    return tiles


def parse_tile(text: object) -> morecantile.Tile:
    parts = str(text).split("/")
    if len(parts) == 3 and all(part.isdecimal() for part in parts):
        z, x, y = map(int, parts)
        if z <= GRID.maxzoom and max(x, y) < 2**z:
            return morecantile.Tile(x, y, z)
    raise ValueError(f"{text} is not a tile such as 19/401234/228765")


def tiles_within(tile: morecantile.Tile, max_zoom: int) -> set[morecantile.Tile]:
    if tile.z > max_zoom:
        raise ValueError(
            f"max_zoom {max_zoom} is below the zoom of tile {tile.z}/{tile.x}/{tile.y}"
        )
    deeper = (GRID.children(tile, zoom=zoom) for zoom in range(tile.z + 1, max_zoom + 1))
    return {tile}.union(*deeper)


def tile_id(tile: morecantile.Tile) -> int:
    return zxy_to_tileid(tile.z, tile.x, tile.y)


def fetch_all(
    opened: OpenTiles, wanted: list[morecantile.Tile]
) -> Iterator[tuple[morecantile.Tile, bytes]]:
    def fetch_batch(batch: list[morecantile.Tile]) -> list[bytes | None]:
        with opened() as fetch:
            return [fetch(tile) for tile in batch]

    batches = [wanted[start : start + BATCH] for start in range(0, len(wanted), BATCH)]
    done = 0
    with ThreadPoolExecutor(CONNECTIONS) as pool:
        for batch, images in zip(batches, pool.map(fetch_batch, batches), strict=True):
            yield from ((tile, data) for tile, data in zip(batch, images, strict=True) if data)
            done += len(batch)
            print(f"\r{done} of {len(wanted)} tiles", end="", file=sys.stderr)
    print(file=sys.stderr)


def write_imagery(
    target: Path,
    tiles: Iterator[tuple[morecantile.Tile, bytes]],
    bounds: Bounds,
    title: str,
) -> set[morecantile.Tile]:
    west, south, east, north = bounds
    header = {
        # A tile server may mix JPEG and PNG; browsers detect the format of an untyped image.
        "tile_type": TileType.UNKNOWN,
        "tile_compression": Compression.NONE,
        "min_lon_e7": int(west * 1e7),
        "min_lat_e7": int(south * 1e7),
        "max_lon_e7": int(east * 1e7),
        "max_lat_e7": int(north * 1e7),
        "center_zoom": 0,
        "center_lon_e7": int((west + east) / 2 * 1e7),
        "center_lat_e7": int((south + north) / 2 * 1e7),
    }
    written = set()
    with TemporaryDirectory(dir=target.parent) as folder:
        partial = Path(folder) / target.name
        with partial.open("wb") as file:
            writer = Writer(file)
            for tile, data in tiles:
                writer.write_tile(tile_id(tile), data)
                written.add(tile)
            if not written:
                raise ValueError("imagery_source has no imagery at any feature")
            writer.finalize(header, {"name": title})
        partial.replace(target)
    return written
