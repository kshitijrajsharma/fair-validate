# fair-validate

Prepares your map data and imagery for review in the [fAIr Validate](https://kshitijrajsharma.github.io/fair-validate/) app.

```yaml
title: Potholes
question: Is this a pothole?
features_source: potholes.geojson
imagery_source: orthophoto.tif
features: potholes.parquet
imagery: potholes.pmtiles
```

```bash
uvx fair-validate build potholes.yaml
```

The [project README](https://github.com/kshitijrajsharma/fair-validate#check-your-own-data) shows how to open the result. `uvx` comes with [uv](https://docs.astral.sh/uv/getting-started/installation/).

## Settings

File paths are relative to the YAML file.

| Setting             | Required                                     | Meaning                                                                                                                                                                                                                                                             |
| ------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`             | yes                                          | Project name                                                                                                                                                                                                                                                        |
| `question`          | yes                                          | Question shown above each feature                                                                                                                                                                                                                                   |
| `description`       | no                                           | Instructions in Markdown                                                                                                                                                                                                                                            |
| `features_source`   | yes                                          | Vector file to check: GeoJSON, GeoParquet, GeoPackage, shapefile or another format GDAL reads, in any CRS. GeoParquet files end in `.parquet` or `.geoparquet`                                                                                                      |
| `crs`               | no                                           | CRS of `features_source`, such as `EPSG:32645`, when the file names none or a wrong one                                                                                                                                                                             |
| `imagery_source`    | yes                                          | Path or URL of an 8-bit RGB GeoTIFF in any CRS, a Web Mercator XYZ URL with `{z}`, `{x}` and `{y}`, or an XYZ-scheme TileJSON URL ending in `.json`                                                                                                                 |
| `features`          | yes                                          | GeoParquet file to write                                                                                                                                                                                                                                            |
| `imagery`           | yes                                          | PMTiles file to write                                                                                                                                                                                                                                               |
| `max_zoom`          | for XYZ URLs, and TileJSON without `maxzoom` | Most detailed zoom to store; a GeoTIFF or TileJSON sets its own by default                                                                                                                                                                                          |
| `margin`            | no                                           | Metres of ground shown around each feature when it opens, 10 by default. A feature too large for that fills the frame                                                                                                                                               |
| `quality`           | no                                           | GeoTIFF only: WebP quality from 1 to 100; lossless by default. Tiles from a URL are stored as served                                                                                                                                                                |
| `swipe`             | no                                           | Swipe to answer and to move between features, `true` by default; two fingers move the imagery when zoomed in. With `false`, dragging moves the imagery, and the buttons and arrow keys answer                                                                       |
| `zoom`              | no                                           | Lets reviewers zoom, from up to two levels wider than the first view to two levels closer than the stored imagery; `true` by default. A tile project never zooms out past its tile                                                                                  |
| `class_column`      | no                                           | Column of `features_source` whose value sets each outline's colour, for questions such as whether the roof material is right. With two or more values, a legend names the colours                                                                                   |
| `review_by`         | no                                           | `feature` by default. With `tile`, the build groups the features by map tile and the app shows [one tile at a time](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/configuration.md#one-tile-at-a-time). `tile` can't be used with `class_column` |
| `tile_zoom`         | no                                           | Zoom of those tiles, 19 by default. The imagery must reach it. Ignored when `features_source` has its own `tile` column                                                                                                                                             |
| `answers`           | no                                           | Two or three answers, such as `[Yes, No, Not sure]`; `[Yes, No]` by default. Swipe right gives the first, swipe left the second; a third has only a button. With `answers` set, the results give the chosen text in an `answer` property                            |
| `reasons`           | no                                           | Two to six reasons, such as `[Not aligned, Bad imagery]`. A reviewer who gives the second answer (`No` unless `answers` is set) is asked why, and the results count each reason in a `reasons` property                                                             |
| `multiple_reasons`  | no                                           | `false` by default: a tap on a reason saves the answer and opens the next feature or tile. With `true`, reviewers pick one or more reasons, then tap Next                                                                                                           |
| `suggestion_column` | no                                           | Column of `features_source` with a model's answer, shown under the question for people to [check and correct](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/configuration.md#check-a-models-answers)                                             |
| `suggestion_boxes`  | no                                           | Column of `features_source` with the areas the model points at, as GeoJSON in longitude and latitude. The app marks them with white lines                                                                                                                           |
| `answers_dataset`   | no                                           | Hugging Face dataset, such as `name/potholes-answers`, that [collects everyone's answers](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/sharing.md#collect-everyones-answers-in-one-place)                                                       |

For lossless tiles from a TiTiler XYZ URL, add `.png` after `{y}`: `{z}/{x}/{y}.png`. TiTiler serves JPEG for tiles without transparent pixels.

Before you [share a project](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/sharing.md), remove any access token from `imagery_source`, because the YAML file becomes public.

## Development

Run these in the `cli` folder of the [repository](https://github.com/kshitijrajsharma/fair-validate).

```bash
just setup
just lint
just test
```
