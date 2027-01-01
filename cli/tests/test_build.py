import io
import json
import threading
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import geopandas
import morecantile
import numpy as np
import pyarrow.parquet
import pytest
import rasterio
import yaml
from PIL import ExifTags, Image
from pmtiles.reader import MmapSource, Reader, all_tiles
from rasterio.transform import from_origin
from shapely.geometry import box, mapping

from fair_validate import build
from fair_validate.imagery import feature_tiles
from fair_validate.project import Project
from fair_validate.sources import GRID


def square(x: float, y: float) -> dict:
    ring = [[x, y], [x + 1e-5, y], [x + 1e-5, y + 1e-5], [x, y]]
    return {
        "type": "Feature",
        "properties": {},
        "geometry": {"type": "Polygon", "coordinates": [ring]},
    }


def write_project(folder: Path, features: list[dict], /, **changes: object) -> Path:
    config = {
        "title": "Potholes",
        "question": "Is this a pothole?",
        "features": "potholes.geojson",
        "imagery": "image.tif",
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
    build.build(write_project(image, [square(*CENTER)], features="utm.parquet"))

    features = geopandas.read_parquet(image / "potholes.parquet")
    assert features.total_bounds[:2] == pytest.approx(CENTER, abs=1e-7)


def test_failed_build_keeps_the_previous_imagery(image: Path) -> None:
    (image / "potholes.pmtiles").write_bytes(b"earlier build")
    with pytest.raises(ValueError, match="does not cover any feature"):
        build.build(write_project(image, [square(10, 10)]))
    assert (image / "potholes.pmtiles").read_bytes() == b"earlier build"


def test_xyz_source_needs_a_max_zoom(tmp_path: Path) -> None:
    config = write_project(tmp_path, [square(*CENTER)], imagery="https://tiles.example/{z}/{x}/{y}")
    with pytest.raises(ValueError, match="max_zoom is required"):
        build.build(config)


def test_app_settings_are_accepted(image: Path) -> None:
    path = write_project(
        image,
        [square(*CENTER)],
        allow_swipe=False,
        allow_zoom=False,
        reasons=["a", "b"],
        multiple_reasons=True,
    )
    build.build(path)

    assert (image / "potholes.pmtiles").exists()


@pytest.mark.parametrize("answers", ["[Yes, No]", "[Yes, No, Not sure]", "[Paved, Unpaved]"])
def test_unquoted_answers_are_accepted(image: Path, answers: str) -> None:
    path = write_project(image, [square(*CENTER)])
    path.write_text(f"{path.read_text()}answers: {answers}\n")
    build.build(path)

    assert (image / "potholes.pmtiles").exists()


def test_a_dataset_for_the_answers_is_accepted(image: Path) -> None:
    build.build(write_project(image, [square(*CENTER)], save_answers_to="me/pot-holes_1.0"))

    assert (image / "potholes.pmtiles").exists()


@pytest.mark.parametrize(
    "dataset", ["", "potholes", "https://huggingface.co/datasets/a/b", "a/b/c"]
)
def test_save_answers_to_is_a_name_and_a_dataset(image: Path, dataset: str) -> None:
    with pytest.raises(ValueError, match="save_answers_to"):
        build.build(write_project(image, [square(*CENTER)], save_answers_to=dataset))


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


def tile_at(zoom: int) -> tuple[int, int, int]:
    n = 2**zoom
    y = (1 - np.arcsinh(np.tan(np.radians(CENTER[1]))) / np.pi) / 2
    return zoom, int((CENTER[0] + 180) / 360 * n), int(y * n)


def tile_row(tile: str, geometry: dict | None) -> dict:
    return {"type": "Feature", "properties": {"tile": tile}, "geometry": geometry}


@pytest.mark.parametrize("empty", [None, {"type": "Polygon", "coordinates": []}])
def test_a_tile_project_stores_only_its_tiles_and_keeps_empty_ones(
    image: Path, empty: dict | None
) -> None:
    z, x, y = tile_at(21)
    rows = [
        tile_row(f"{z}/{x}/{y}", square(*CENTER)["geometry"]),
        tile_row(f"{z}/{x}/{y + 1}", empty),
    ]
    build.build(write_project(image, rows, review_by="tile", max_zoom=22))

    features = geopandas.read_parquet(image / "potholes.parquet")
    assert features["tile"].tolist() == [f"{z}/{x}/{y}", f"{z}/{x}/{y + 1}"]
    assert features.geometry.isna().tolist() == [False, True]
    with (image / "potholes.pmtiles").open("rb") as file:
        stored = {tile for tile, _ in all_tiles(MmapSource(file))}
    inside = {(22, 2 * x + i, 2 * y + j) for i in range(2) for j in range(4)}
    assert stored == {(z, x, y), (z, x, y + 1)} | inside


def test_a_tile_project_may_have_nothing_to_outline(image: Path) -> None:
    rows = [tile_row("/".join(map(str, tile_at(21))), None)]
    build.build(write_project(image, rows, review_by="tile", max_zoom=21, crs="EPSG:4326"))
    assert geopandas.read_parquet(image / "potholes.parquet").geometry.isna().all()


@pytest.mark.parametrize("tile", ["21/5", "2/9/0", "a/b/c", "40/1/1"])
def test_a_wrong_tile_is_refused(image: Path, tile: str) -> None:
    rows = [tile_row(tile, square(*CENTER)["geometry"])]
    with pytest.raises(ValueError, match="is not a tile"):
        build.build(write_project(image, rows, review_by="tile"))


def test_a_tile_deeper_than_the_imagery_is_refused(image: Path) -> None:
    rows = [tile_row("/".join(map(str, tile_at(21))), None), tile_row("21/0/0", None)]
    with pytest.raises(ValueError, match="max_zoom 20 is below"):
        build.build(write_project(image, rows, review_by="tile", max_zoom=20, crs="EPSG:4326"))


def test_tiles_are_made_from_the_features_and_keep_them_whole(image: Path) -> None:
    z, x, y = tile_at(21)
    edge = x / 2**z * 360 - 180
    across, inside = square(edge - 5e-6, CENTER[1]), square(*CENTER)
    config = write_project(image, [across, inside], review_by="tile", tile_zoom=z, max_zoom=z)
    build.build(config)

    features = geopandas.read_parquet(image / "potholes.parquet")
    assert dict(zip(features["tile"], features.geometry.count_geometries(), strict=True)) == {
        f"{z}/{x - 1}/{y}": 1,
        f"{z}/{x}/{y}": 2,
    }
    assert features.total_bounds[0] == pytest.approx(edge - 5e-6)


def test_a_feature_that_only_touches_a_tile_is_left_out_of_it(image: Path) -> None:
    z, x, y = tile_at(21)
    west, south, east, north = GRID.bounds(morecantile.Tile(x, y, z))
    middle = (south + north) / 2
    halves = [
        square(0, 0) | {"geometry": mapping(box(west - 1e-5, middle, west, north))},
        square(0, 0) | {"geometry": mapping(box(west, middle, west + 1e-5, north))},
    ]
    build.build(write_project(image, halves, review_by="tile", tile_zoom=z, max_zoom=z))

    features = geopandas.read_parquet(image / "potholes.parquet")
    assert features["tile"].tolist() == [f"{z}/{x - 1}/{y}", f"{z}/{x}/{y}"]
    assert features.geometry.count_geometries().tolist() == [1, 1]


def test_a_feature_without_a_geometry_needs_its_tile(image: Path) -> None:
    rows = [square(*CENTER), square(*CENTER) | {"geometry": None}]
    with pytest.raises(ValueError, match="need a column named tile"):
        build.build(write_project(image, rows, review_by="tile"))


def test_tiles_need_features_of_one_kind(image: Path) -> None:
    point = square(*CENTER) | {"geometry": {"type": "Point", "coordinates": CENTER}}
    with pytest.raises(ValueError, match="features of one kind"):
        build.build(write_project(image, [square(*CENTER), point], review_by="tile"))


def test_a_tile_has_no_class_colour(image: Path) -> None:
    with pytest.raises(ValueError, match="color_by needs review_by: feature"):
        build.build(write_project(image, [square(*CENTER)], review_by="tile", color_by="roof"))


def test_color_by_must_exist(image: Path) -> None:
    with pytest.raises(ValueError, match="have a column named roof"):
        build.build(write_project(image, [square(*CENTER)], color_by="roof"))


def suggested(boxes: object, **properties: object) -> dict:
    return square(*CENTER) | {"properties": {"problems": "Shifted", "boxes": boxes, **properties}}


SUGGESTIONS = {"model_answer": "problems", "model_areas": "boxes"}


def as_feature(area: dict) -> dict:
    return {"type": "Feature", "properties": {}, "geometry": area}


@pytest.mark.parametrize("written_as", [json.dumps, dict, as_feature])
def test_suggestions_are_kept_for_the_app(image: Path, written_as: Callable) -> None:
    boxes = written_as(mapping(box(*CENTER, CENTER[0] + 1e-5, CENTER[1] + 1e-5)))
    build.build(write_project(image, [suggested(boxes), suggested(None)], **SUGGESTIONS))

    features = geopandas.read_parquet(image / "potholes.parquet")
    assert features["problems"].tolist() == ["Shifted", "Shifted"]
    assert json.loads(features["boxes"][0])["type"] == "Polygon"
    assert features["boxes"].isna().tolist() == [False, True]


def test_model_areas_may_be_objects_in_geoparquet(image: Path) -> None:
    boxes = mapping(box(*CENTER, CENTER[0] + 1e-5, CENTER[1] + 1e-5))
    point = geopandas.GeoSeries.from_xy([CENTER[0]], [CENTER[1]], crs="EPSG:4326")
    source = geopandas.GeoDataFrame({"problems": ["Shifted"], "boxes": [boxes]}, geometry=point)
    source.to_parquet(image / "source.parquet")
    build.build(write_project(image, [], features="source.parquet", **SUGGESTIONS))

    text = geopandas.read_parquet(image / "potholes.parquet")["boxes"][0]
    assert json.loads(text)["type"] == "Polygon"


@pytest.mark.parametrize(
    "boxes",
    [
        "1,2,3,4",
        {"type": "Point", "coordinates": CENTER},
        mapping(box(330_000, 3_065_000, 330_001, 3_065_001)),
    ],
)
def test_model_areas_must_be_areas_on_the_map(image: Path, boxes: object) -> None:
    with pytest.raises(ValueError, match="1 values in boxes are not GeoJSON areas"):
        build.build(write_project(image, [suggested(boxes)], **SUGGESTIONS))


def test_model_answers_must_exist(image: Path) -> None:
    with pytest.raises(ValueError, match="have a column named problems"):
        build.build(write_project(image, [square(*CENTER)], model_answer="problems"))


def test_suggestions_about_tiles_need_the_tiles(image: Path) -> None:
    with pytest.raises(ValueError, match="need a column named tile"):
        build.build(write_project(image, [suggested(None)], review_by="tile", **SUGGESTIONS))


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
    build.build(write_project(tmp_path, [square(*CENTER)], imagery=source, max_zoom=19))
    server.shutdown()

    with (tmp_path / "potholes.pmtiles").open("rb") as file:
        archive = Reader(MmapSource(file))
        header = archive.header()
        stored = archive.get(18, *next(iter(requested)))
    assert (header["min_zoom"], header["max_zoom"]) == (18, 18)
    assert stored == picture.getvalue()


def test_quality_is_refused_for_tile_urls(tmp_path: Path) -> None:
    source = "https://tiles.example/{z}/{x}/{y}"
    changes = {"imagery": source, "max_zoom": 19, "quality": 80}
    with pytest.raises(ValueError, match="kept as served"):
        build.build(write_project(tmp_path, [square(*CENTER)], **changes))


def write_photos(folder: Path, source: str = "photos", **changes: object) -> Path:
    config = {
        "title": "Roads",
        "question": "Is there a footpath?",
        "photos": source,
    } | changes
    path = folder / "roads.yaml"
    path.write_text(yaml.safe_dump(config))
    return path


def stored_photo(folder: Path, index: int) -> Image.Image:
    with (folder / "roads.pmtiles").open("rb") as file:
        return Image.open(io.BytesIO(Reader(MmapSource(file)).get(20, index, 0) or b""))


@pytest.fixture
def photos(tmp_path: Path) -> Path:
    (tmp_path / "photos/more").mkdir(parents=True)
    exif = Image.Exif()
    exif[ExifTags.Base.Orientation] = 6
    exif[ExifTags.IFD.GPSInfo] = {1: "N", 2: (27.0, 42.0, 0.0), 3: "E", 4: (85.0, 18.0, 0.0)}
    Image.new("RGB", (60, 40), "red").save(tmp_path / "photos/a.JPG", "JPEG", exif=exif)
    Image.new("RGB", (4000, 1000), "blue").save(tmp_path / "photos/more/b.heic")
    (tmp_path / "photos/notes.txt").write_text("not a photo")
    (tmp_path / "photos/.trash").mkdir()
    Image.new("RGB", (9, 9)).save(tmp_path / "photos/.trash/deleted.jpg")
    (tmp_path / "photos/._a.jpg").write_text("left behind by macOS")
    return tmp_path


def test_a_folder_of_photos_is_packed_upright_and_without_metadata(photos: Path) -> None:
    build.build(write_photos(photos))

    table = geopandas.read_parquet(photos / "roads.parquet")
    assert table["link"].tolist() == ["a.JPG", "more/b.heic"]
    assert table.geometry.isna().all()
    first, second = stored_photo(photos, 0), stored_photo(photos, 1)
    assert (first.size, second.size) == ((40, 60), (2560, 640))
    assert not first.getexif()
    red, _, blue = second.convert("RGB").getpixel((5, 5))  # ty: ignore[not-iterable]
    assert blue > 200 > red


def test_the_place_of_a_photo_is_kept_only_when_asked(photos: Path) -> None:
    build.build(write_photos(photos, keep_location=True))

    placed, unplaced = geopandas.read_parquet(photos / "roads.parquet").geometry
    assert (placed.x, placed.y) == pytest.approx((85.3, 27.7))
    assert unplaced is None


def test_a_photo_list_can_come_from_a_web_address(photos: Path) -> None:
    listed: list[dict] = [
        {"id": 9007199254740993, "credit": "Ana"},
        {},
    ]

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(200)
            self.end_headers()
            is_list = self.path == "/photos"
            self.wfile.write(
                json.dumps(listed).encode() if is_list else (photos / "photos/a.JPG").read_bytes()
            )

        def log_message(self, format: str, *args: object) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    address = f"http://127.0.0.1:{server.server_port}"
    for photo in listed:
        photo["link"] = f"{address}/photo.jpg"
    build.build(write_photos(photos, f"{address}/photos"))
    listed[1]["link"] = "photos/a.JPG"
    with pytest.raises(ValueError, match="photo 2 in photos must start with http"):
        build.build(write_photos(photos, f"{address}/photos"))
    server.shutdown()

    table = geopandas.read_parquet(photos / "roads.parquet")
    stored = pyarrow.parquet.read_table(photos / "roads.parquet").column("id")
    assert stored.to_pylist() == [9007199254740993, None]
    assert table["credit"].isna().tolist() == [False, True]
    assert stored_photo(photos, 1).size == (40, 60)


@pytest.mark.parametrize(
    ("listed", "message"),
    [
        ({"link": "a.JPG"}, "list of photos"),
        ([], "no photos"),
        ([{"link": "a.JPG"}, {"id": 2}], "photo 2 in photos has no link"),
        ([{"link": "a.JPG", "geometry": None}], "field named geometry"),
        ([{"link": "notes.txt"}], "notes.txt could not be read as a photo"),
    ],
)
def test_a_wrong_photo_list_is_explained(photos: Path, listed: object, message: str) -> None:
    (photos / "photos/list.json").write_text(json.dumps(listed))
    with pytest.raises(ValueError, match=message):
        build.build(write_photos(photos, "photos/list.json"))


@pytest.mark.parametrize(
    ("setting", "value", "message"),
    [
        ("review_by", "tile", "review_by can't be used"),
        ("imagery", "image.tif", "imagery can't be used"),
        ("model_answer", "nobody", "have a field named nobody"),
    ],
)
def test_photos_refuse_settings_that_do_not_fit(
    photos: Path, setting: str, value: str, message: str
) -> None:
    with pytest.raises(ValueError, match=message):
        build.build(write_photos(photos, **{setting: value}))


def test_a_source_that_is_not_json_is_explained(photos: Path) -> None:
    with pytest.raises(ValueError, match="not a folder or valid JSON"):
        build.build(write_photos(photos, "photos/notes.txt"))


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"tile_zoom": 18}, "tile_zoom needs review_by: tile"),
        ({"review_by": "tile", "margin_meters": 5}, "margin_meters needs review_by: feature"),
        ({"review_by": "tile", "color_by": "roof"}, "color_by needs review_by: feature"),
        ({"multiple_reasons": True}, "multiple_reasons needs reasons"),
        ({"keep_location": True}, "keep_location needs photos"),
        ({"question": ""}, "question"),
        ({"title": ""}, "title"),
        ({"imagery": ""}, "set features and imagery, or photos"),
    ],
)
def test_a_setting_without_effect_is_explained(tmp_path: Path, changes: dict, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        build.build(write_project(tmp_path, [square(*CENTER)], **changes))


def test_the_build_does_not_replace_its_own_features(image: Path) -> None:
    with pytest.raises(ValueError, match="the build writes potholes.parquet"):
        build.build(write_project(image, [], features="potholes.parquet"))


def test_every_problem_in_the_project_file_gets_a_plain_line(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    config = write_project(tmp_path, [], margin=3, answers=["a", "a"])
    monkeypatch.setattr("sys.argv", ["fair-validate", "build", str(config)])
    with pytest.raises(SystemExit) as stopped:
        build.main()
    assert stopped.value.code == (
        "error: answers: each must be different\nmargin: is not a setting"
    )
