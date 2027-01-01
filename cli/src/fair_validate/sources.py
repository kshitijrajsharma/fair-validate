from collections.abc import Callable, Generator
from contextlib import AbstractContextManager, contextmanager, nullcontext
from pathlib import Path
from urllib.parse import urlsplit

import morecantile
import rasterio
import urllib3
from rasterio.warp import calculate_default_transform
from rio_tiler.errors import TileOutsideBounds
from rio_tiler.io import Reader

from fair_validate.project import Project

GRID = morecantile.tms.get("WebMercatorQuad")
CONNECTIONS = 8
EMPTY_STATUSES = (204, 404)

FetchTile = Callable[[morecantile.Tile], bytes | None]
OpenTiles = Callable[[], AbstractContextManager[FetchTile]]


def connections() -> urllib3.PoolManager:
    retries = urllib3.Retry(total=5, backoff_factor=0.5, status_forcelist=[429, 500, 502, 503, 504])
    return urllib3.PoolManager(maxsize=CONNECTIONS, retries=retries, timeout=60)


def url_tiles(template: str) -> OpenTiles:
    pool = connections()

    def fetch(tile: morecantile.Tile) -> bytes | None:
        url = template
        for name in ("z", "x", "y"):
            url = url.replace(f"{{{name}}}", str(getattr(tile, name)))
        response = pool.request("GET", url)
        if response.status in EMPTY_STATUSES:
            return None
        if response.status != 200:
            raise ValueError(f"imagery answered {response.status} for {tile}")
        return response.data

    return lambda: nullcontext(fetch)


def geotiff_tiles(path: str, quality: int | None) -> OpenTiles:
    compression = {"lossless": True} if quality is None else {"quality": quality}

    @contextmanager
    def opened() -> Generator[FetchTile, None, None]:
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"), Reader(input=path) as reader:

            def fetch(tile: morecantile.Tile) -> bytes | None:
                try:
                    image = reader.tile(
                        tile.x,
                        tile.y,
                        tile.z,
                        indexes=(1, 2, 3),
                        resampling_method="bilinear",
                        reproject_method="bilinear",
                    )
                except TileOutsideBounds:
                    return None
                if image.array.mask.all():
                    return None
                return image.render(img_format="WEBP", **compression)

            yield fetch

    return opened


def native_zoom(dataset: rasterio.DatasetReader) -> int:
    transform, _, _ = calculate_default_transform(
        dataset.crs, GRID.crs.to_wkt(), dataset.width, dataset.height, *dataset.bounds
    )
    return GRID.zoom_for_res(transform.a, zoom_level_strategy="upper")


def open_source(project: Project, folder: Path) -> tuple[OpenTiles, int]:
    source = project.imagery
    remote = source.startswith(("http://", "https://"))
    tiled = remote and ("{z}" in source or urlsplit(source).path.endswith(".json"))
    if tiled and project.quality is not None:
        raise ValueError("quality can't be used with a tile URL; those tiles are kept as served")
    if remote and "{z}" in source:
        if project.max_zoom is None:
            raise ValueError("max_zoom is required when imagery is an XYZ URL")
        return url_tiles(source), project.max_zoom
    if tiled:
        response = urllib3.request("GET", source)
        if response.status != 200:
            raise ValueError(f"imagery answered {response.status}")
        tilejson = response.json()
        if tilejson.get("scheme", "xyz") != "xyz":
            raise ValueError("imagery is a tms TileJSON; only xyz is supported")
        if not tilejson.get("tiles"):
            raise ValueError("imagery is not a TileJSON: it doesn't list tiles")
        max_zoom = project.max_zoom or tilejson.get("maxzoom")
        if max_zoom is None:
            raise ValueError("max_zoom is required when the TileJSON doesn't give maxzoom")
        return url_tiles(tilejson["tiles"][0]), max_zoom
    path = source if remote else str(folder / source)
    with Reader(input=path) as reader:
        if reader.dataset.count < 3 or reader.dataset.dtypes[0] != "uint8":
            raise ValueError("imagery must be an 8-bit RGB GeoTIFF")
        if reader.dataset.crs is None:
            raise ValueError("the imagery file does not name its CRS")
        max_zoom = project.max_zoom or native_zoom(reader.dataset)
        return geotiff_tiles(path, project.quality), max_zoom
