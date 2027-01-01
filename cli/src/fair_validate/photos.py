import io
import json
import math
import sys
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import geopandas
import morecantile
import pandas
import pillow_heif
import shapely
import urllib3
from PIL import ExifTags, Image, ImageOps

from fair_validate.imagery import write_imagery
from fair_validate.project import Project
from fair_validate.sources import CONNECTIONS, connections

pillow_heif.register_heif_opener()

LINK_COLUMN = "link"
LONGEST_SIDE = 2560
QUALITY = 80
# src/photos.ts reads photo n of the features file from tile n of this zoom's first row.
PHOTO_ZOOM = 20


def is_online(source: str) -> bool:
    return source.lower().startswith(("http://", "https://"))


def download(url: str, pool: urllib3.PoolManager) -> bytes:
    response = pool.request("GET", url)
    if response.status != 200:
        raise ValueError(f"{url} returned status {response.status}")
    return response.data


def read_photos(source: str, folder: Path) -> tuple[pandas.DataFrame, Path]:
    """The table of photos, and the folder that their paths start from."""
    path = folder / source
    if not is_online(source) and path.is_dir():
        photos = [{LINK_COLUMN: name} for name in photos_in(path)]
        root = path
    else:
        listed = download(source, connections()) if is_online(source) else path.read_bytes()
        try:
            photos = json.loads(listed)
        except ValueError as error:
            raise ValueError(f"photos is not a folder or valid JSON: {error}") from error
        root = path.parent
    if not isinstance(photos, list) or not all(isinstance(photo, dict) for photo in photos):
        raise ValueError("photos must be a folder, or JSON with a list of photos")
    if not photos:
        raise ValueError("photos has no photos")
    for number, photo in enumerate(photos, 1):
        if not isinstance(photo.get(LINK_COLUMN), str):
            raise ValueError(f"photo {number} in photos has no {LINK_COLUMN}")
        # A list from the internet must not name files on this computer.
        if is_online(source) and not is_online(photo[LINK_COLUMN]):
            raise ValueError(
                f"the {LINK_COLUMN} of photo {number} in photos must start with http:// or https://"
            )
        if "geometry" in photo:
            raise ValueError(f"photo {number} in photos has a field named geometry; rename it")
    # Without a type of its own, a column with gaps would turn whole numbers into decimals.
    return pandas.DataFrame(photos, dtype=object), root


def photos_in(folder: Path) -> list[str]:
    readable = {end for end, kind in Image.registered_extensions().items() if kind in Image.OPEN}
    paths = (path.relative_to(folder) for path in folder.rglob("*"))
    return sorted(
        path.as_posix()
        for path in paths
        if path.suffix.lower() in readable and not any(part.startswith(".") for part in path.parts)
    )


def location(photo: Image.Image) -> shapely.Point | None:
    gps = photo.getexif().get_ifd(ExifTags.IFD.GPSInfo)

    def degrees(value: ExifTags.GPS, reference: ExifTags.GPS, negative: str) -> float:
        parts = gps.get(value, ())
        size = sum(float(part) / 60**power for power, part in enumerate(parts))
        return math.nan if not parts else -size if gps.get(reference) == negative else size

    x = degrees(ExifTags.GPS.GPSLongitude, ExifTags.GPS.GPSLongitudeRef, "W")
    y = degrees(ExifTags.GPS.GPSLatitude, ExifTags.GPS.GPSLatitudeRef, "S")
    return shapely.Point(x, y) if abs(x) <= 180 and abs(y) <= 90 else None


def as_webp(photo: Image.Image, quality: int) -> bytes:
    """The photo upright and without its metadata, which can hold the place and the camera."""
    # Reads a large JPEG at a lower size, so that several fit in memory at once.
    photo.draft("RGB", (LONGEST_SIDE, LONGEST_SIDE))
    colours = photo.info.get("icc_profile") if photo.mode == "RGB" else None
    upright = ImageOps.exif_transpose(photo).convert("RGB")
    upright.thumbnail((LONGEST_SIDE, LONGEST_SIDE))
    target = io.BytesIO()
    upright.save(target, "WEBP", quality=quality, icc_profile=colours)
    return target.getvalue()


def pack_photos(
    table: pandas.DataFrame, root: Path, imagery: Path, project: Project
) -> geopandas.GeoDataFrame:
    links = table[LINK_COLUMN].tolist()
    pool = connections()
    places: list[shapely.Point | None] = []

    def convert(link: str) -> tuple[bytes, shapely.Point | None]:
        source = io.BytesIO(download(link, pool)) if is_online(link) else root / link
        try:
            with Image.open(source) as photo:
                place = location(photo) if project.keep_location else None
                return as_webp(photo, project.quality or QUALITY), place
        except (OSError, SyntaxError, TypeError, Image.DecompressionBombError) as error:
            raise ValueError(f"{link} could not be read as a photo: {error}") from error

    def tiles() -> Iterator[tuple[morecantile.Tile, bytes]]:
        with ThreadPoolExecutor(CONNECTIONS) as workers:
            for index, (data, place) in enumerate(workers.map(convert, links)):
                places.append(place)
                yield morecantile.Tile(index, 0, PHOTO_ZOOM), data
                print(f"\r{index + 1} of {len(links)} photos", end="", file=sys.stderr)
        print(file=sys.stderr)

    write_imagery(imagery, tiles(), (0, 0, 0, 0), project.title)
    return geopandas.GeoDataFrame(table, geometry=places, crs=4326)
