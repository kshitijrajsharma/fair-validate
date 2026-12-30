import io
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import geopandas
import numpy as np
import pytest
import rasterio
import yaml
from PIL import Image
from pmtiles.reader import MmapSource, Reader
from rasterio.transform import from_origin

from fair_validate import build
from fair_validate.imagery import feature_tiles
from fair_validate.project import Project


def square(x: float, y: float) -> dict:
    ring = [[x, y], [x + 1e-5, y], [x + 1e-5, y + 1e-5], [x, y]]
    return {
        "type": "Feature",
        "properties": {},
        "geometry": {"type": "Polygon", "coordinates": [ring]},
    }


def write_project(folder: Path, features: list[dict], **changes: object) -> Path:
    config = {
        "title": "Potholes",
        "question": "Is this a pothole?",
        "features_source": "potholes.geojson",
        "features": "potholes.parquet",
        "imagery": "potholes.pmtiles",
        "imagery_source": "image.tif",
    } | changes
    (folder / "potholes.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": features})
    )
    path = folder / "potholes.yaml"
    path.write_text(yaml.safe_dump(config))
    return path


@pytest.fixture
def image(tmp_path: Path) -> Path:
    pixels = np.zeros((3, 400, 400), dtype="uint8")
    pixels[0] = 200
    transform = from_origin(330_000, 3_065_040, 0.1, 0.1)
    with rasterio.open(
        tmp_path / "image.tif",
        "w",
        driver="GTiff",
        width=400,
        height=400,
        count=3,
        dtype="uint8",
        crs="EPSG:32645",
        transform=transform,
    ) as target:
        target.write(pixels)
    return tmp_path


# UTM 45N 330020, 3065020 is the centre of the image; coordinates from gdaltransform.
CENTER = (85.2761194052173, 27.6987415309241)


def test_geotiff_tiles_cover_the_feature_with_the_image_colour(image: Path) -> None:
    build.build(write_project(image, [square(*CENTER)]))

    with (image / "potholes.pmtiles").open("rb") as file:
        archive = Reader(MmapSource(file))
        zoom = archive.header()["max_zoom"]
        n = 2**zoom
        x = int((CENTER[0] + 180) / 360 * n)
        y = int((1 - np.arcsinh(np.tan(np.radians(CENTER[1]))) / np.pi) / 2 * n)
        tile = Image.open(io.BytesIO(archive.get(zoom, x, y))).convert("RGB")
    assert np.asarray(tile)[128, 128].tolist() == [200, 0, 0]


def test_default_zoom_keeps_every_pixel_of_the_geotiff(image: Path) -> None:
    build.build(write_project(image, [square(*CENTER)]))

    with (image / "potholes.pmtiles").open("rb") as file:
        zoom = Reader(MmapSource(file)).header()["max_zoom"]
    ground_size = 156_543.03 * np.cos(np.radians(CENTER[1])) / 2**zoom
    assert ground_size <= 0.1


@pytest.mark.parametrize("width, height", [(1.5, 1.5), (30, 30), (200, 200), (5, 600)])
def test_every_stored_zoom_fills_the_map_around_the_feature(width: float, height: float) -> None:
    longitude, latitude = CENTER
    east = longitude + width / 111_320 / np.cos(np.radians(latitude))
    tiles = feature_tiles((longitude, latitude, east, latitude + height / 111_320), 10, 22)

    zooms = {tile.z for tile in tiles}
    assert 40_075_017 * np.cos(np.radians(latitude)) / 2 ** min(zooms) >= max(width, height)
    for zoom in zooms:
        middle_x = ((longitude + east) / 2 + 180) / 360 * 2**zoom
        middle_y = (1 - np.arcsinh(np.tan(np.radians(latitude + height / 222_640))) / np.pi) / 2
        columns = range(int(middle_x - 260 / 256), int(middle_x + 260 / 256) + 1)
        rows = range(int(middle_y * 2**zoom - 320 / 256), int(middle_y * 2**zoom + 320 / 256) + 1)
        assert {(x, y, zoom) for x in columns for y in rows} <= tiles


def test_features_outside_the_image_are_counted(image: Path) -> None:
    message = build.build(write_project(image, [square(*CENTER), square(10, 10)]))
    assert "2 features (1 without imagery" in message


def test_projected_coordinates_without_a_crs_are_refused(image: Path) -> None:
    with pytest.raises(ValueError, match="set crs"):
        build.build(write_project(image, [square(330_020, 3_065_020)]))


def test_crs_setting_places_projected_features_and_keeps_their_properties(image: Path) -> None:
    feature = square(330_020, 3_065_020) | {"properties": {"chip": "a7"}}
    build.build(write_project(image, [feature], crs="EPSG:32645"))

    features = geopandas.read_parquet(image / "potholes.parquet")
    assert features.crs.to_epsg() == 4326
    assert features["chip"].tolist() == ["a7"]
    assert features.total_bounds[:2] == pytest.approx(CENTER, abs=1e-7)


def test_geoparquet_in_another_crs_is_read_with_its_own_crs(image: Path) -> None:
    point = geopandas.GeoSeries.from_xy([330_020], [3_065_020], crs="EPSG:32645")
    geopandas.GeoDataFrame({"chip": ["a7"]}, geometry=point).to_parquet(image / "utm.parquet")
    build.build(write_project(image, [square(*CENTER)], features_source="utm.parquet"))

    features = geopandas.read_parquet(image / "potholes.parquet")
    assert features.total_bounds[:2] == pytest.approx(CENTER, abs=1e-7)


def test_failed_build_keeps_the_previous_imagery(image: Path) -> None:
    (image / "potholes.pmtiles").write_bytes(b"earlier build")
    with pytest.raises(ValueError, match="no imagery at any feature"):
        build.build(write_project(image, [square(10, 10)]))
    assert (image / "potholes.pmtiles").read_bytes() == b"earlier build"


def test_xyz_source_needs_a_max_zoom(tmp_path: Path) -> None:
    config = write_project(
        tmp_path, [square(*CENTER)], imagery_source="https://tiles.example/{z}/{x}/{y}"
    )
    with pytest.raises(ValueError, match="max_zoom is required"):
        build.build(config)


def test_app_settings_are_accepted(image: Path) -> None:
    path = write_project(image, [square(*CENTER)], swipe=False, zoom=False)
    build.build(path)

    assert (image / "potholes.pmtiles").exists()


@pytest.mark.parametrize("answers", ["[Yes, No]", "[Yes, No, Not sure]", "[Paved, Unpaved]"])
def test_unquoted_answers_are_accepted(image: Path, answers: str) -> None:
    path = write_project(image, [square(*CENTER)])
    path.write_text(f"{path.read_text()}answers: {answers}\n")
    build.build(path)

    assert (image / "potholes.pmtiles").exists()


def test_an_answers_dataset_is_accepted(image: Path) -> None:
    build.build(write_project(image, [square(*CENTER)], answers_dataset="me/pot-holes_1.0"))

    assert (image / "potholes.pmtiles").exists()


@pytest.mark.parametrize("dataset", ["potholes", "https://huggingface.co/datasets/a/b", "a/b/c"])
def test_the_answers_dataset_is_a_name_and_a_dataset(image: Path, dataset: str) -> None:
    with pytest.raises(ValueError, match="answers_dataset"):
        build.build(write_project(image, [square(*CENTER)], answers_dataset=dataset))


@pytest.mark.parametrize("answers", [["Yes"], ["a", "b", "c", "d"], ["a", "a"], ["a", ""]])
def test_answers_must_be_two_or_three_different_texts(image: Path, answers: list[str]) -> None:
    with pytest.raises(ValueError, match="answers"):
        build.build(write_project(image, [square(*CENTER)], answers=answers))


def test_unquoted_reasons_are_read_as_text(image: Path) -> None:
    path = write_project(image, [square(*CENTER)])
    path.write_text(f"{path.read_text()}reasons: [Not aligned, No]\n")

    assert Project(**yaml.safe_load(path.read_text())).reasons == ["Not aligned", "No"]


@pytest.mark.parametrize("reasons", [["a"], list("abcdefg"), ["a", "a"]])
def test_reasons_must_be_two_to_six_different_texts(image: Path, reasons: list[str]) -> None:
    with pytest.raises(ValueError, match="reasons"):
        build.build(write_project(image, [square(*CENTER)], reasons=reasons))


def test_class_column_must_exist(image: Path) -> None:
    with pytest.raises(ValueError, match="no column named roof"):
        build.build(write_project(image, [square(*CENTER)], class_column="roof"))


def test_misspelled_setting_is_refused(image: Path) -> None:
    with pytest.raises(ValueError, match="maxzoom"):
        build.build(write_project(image, [square(*CENTER)], maxzoom=20))


def test_xyz_tiles_are_fetched_and_missing_ones_left_out(tmp_path: Path) -> None:
    picture = io.BytesIO()
    Image.new("RGB", (512, 512), (0, 0, 250)).save(picture, "PNG")

    requested: set[tuple[int, int]] = set()

    class Tiles(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            found = self.path.startswith("/18/")
            self.send_response(200 if found else 404)
            self.end_headers()
            if found:
                _, _, x, y = self.path.split("/")
                requested.add((int(x), int(y)))
                self.wfile.write(picture.getvalue())

        def log_message(self, format: str, *args: object) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Tiles)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    source = f"http://127.0.0.1:{server.server_port}/{{z}}/{{x}}/{{y}}"
    build.build(write_project(tmp_path, [square(*CENTER)], imagery_source=source, max_zoom=19))
    server.shutdown()

    with (tmp_path / "potholes.pmtiles").open("rb") as file:
        archive = Reader(MmapSource(file))
        header = archive.header()
        stored = archive.get(18, *next(iter(requested)))
    assert (header["min_zoom"], header["max_zoom"]) == (18, 18)
    assert stored == picture.getvalue()


def test_quality_is_refused_for_tile_urls(tmp_path: Path) -> None:
    source = "https://tiles.example/{z}/{x}/{y}"
    changes = {"imagery_source": source, "max_zoom": 19, "quality": 80}
    with pytest.raises(ValueError, match="kept as served"):
        build.build(write_project(tmp_path, [square(*CENTER)], **changes))
