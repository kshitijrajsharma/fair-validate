# fair-validate

Prepares your map data and imagery, or your photos, for review in the [fAIr Validate](https://kshitijrajsharma.github.io/fair-validate/) app.

```yaml
title: Potholes
question: Is this a pothole?
features: potholes.geojson
imagery: orthophoto.tif
```

```bash
uvx fair-validate build potholes.yaml
```

The [project README](https://github.com/kshitijrajsharma/fair-validate#check-your-own-data) shows how to open the result. `uvx` comes with [uv](https://docs.astral.sh/uv/getting-started/installation/).

## Settings

File paths are relative to the YAML file.

Most projects need only `title`, `question`, `features` and `imagery`. The build writes two files with the name of the YAML file, such as `potholes.parquet` and `potholes.pmtiles`.

### Needed

| Setting                  | Meaning                                                                 |
| ------------------------ | ----------------------------------------------------------------------- |
| `title`                  | Project name                                                            |
| `question`               | Question shown above each feature, tile or photo                        |
| `features` and `imagery` | Map projects: the [vector file and the imagery](#map-projects) to check |
| `photos`                 | Photo projects: the [photos](#photo-projects) to check                  |

### Optional, for any project

| Setting            | Meaning                                                                                                                                                                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `instructions`     | Text in Markdown that people read before they start                                                                                                                                                                                                                                      |
| `credit`           | Who made the imagery or photos, in Markdown, shown under each one. A `credit` column or field on a feature, tile or photo replaces it for that one                                                                                                                                       |
| `answers`          | Two or three answers, such as `[Yes, No, Not sure]`; `[Yes, No]` by default. Swipe right gives the first, swipe left the second; a third has only a button. The results then give the chosen text in an `answer` property                                                                |
| `reasons`          | Two to six reasons, such as `[Not aligned, Bad imagery]`, asked after the second answer, which is `No` by default. The results count each reason in a `reasons` property                                                                                                                 |
| `multiple_reasons` | `false` by default: a tap on a reason opens the next feature, tile or photo. With `true`, reviewers pick one or more reasons, then tap Next                                                                                                                                              |
| `model_answer`     | Column or field with a model's answer, shown under the question for people to [check and correct](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/configuration.md#check-a-models-answers)                                                                              |
| `save_answers_to`  | Hugging Face dataset, such as `name/potholes-answers`, that [collects everyone's answers](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/sharing.md#collect-everyones-answers-in-one-place). Without it, answers stay on each person's device until they download them |
| `allow_swipe`      | Swipe to answer and to move between features, `true` by default; two fingers move the imagery when zoomed in. With `false`, dragging moves the imagery, and the buttons and arrow keys answer                                                                                            |
| `allow_zoom`       | Lets reviewers zoom, from up to two levels wider than the first view to two levels closer than the stored imagery; `true` by default. A tile project never zooms out past its tile                                                                                                       |
| `quality`          | WebP quality from 1 to 100. A GeoTIFF is lossless by default, and photos use 80. It can't be used with a tile URL, because those tiles are stored as served                                                                                                                              |

### Map projects

| Setting         | Meaning                                                                                                                                                                                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features`      | Vector file to check: GeoJSON, GeoParquet, GeoPackage, shapefile or another format GDAL reads, in any CRS. GeoParquet files end in `.parquet` or `.geoparquet`                                                                                                                     |
| `imagery`       | Path or URL of an 8-bit RGB GeoTIFF in any CRS, a Web Mercator XYZ URL with `{z}`, `{x}` and `{y}`, or an XYZ-scheme TileJSON URL ending in `.json`                                                                                                                                |
| `max_zoom`      | Most detailed zoom to store. Needed for an XYZ URL, and for a TileJSON without `maxzoom`                                                                                                                                                                                           |
| `crs`           | CRS of `features`, such as `EPSG:32645`, when the file names none or a wrong one                                                                                                                                                                                                   |
| `margin_meters` | Meters of ground shown around each feature when it opens, 10 by default. A feature too large for the screen with its margin fills the frame. Only for `review_by: feature`                                                                                                         |
| `color_by`      | Column of `features` whose value sets each outline's colour, for questions such as whether the roof material is right. With two or more values, a legend names the colours                                                                                                         |
| `review_by`     | `feature` by default. With `tile`, the build groups the features by map tile and the app shows [one tile at a time](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/configuration.md#one-tile-at-a-time). `tile` can't be used with `color_by` or `margin_meters` |
| `tile_zoom`     | Zoom of those tiles, 19 by default. The imagery must reach it. Ignored when `features` has its own `tile` column                                                                                                                                                                   |
| `model_areas`   | Column of `features` with areas that the model wants people to look at, as GeoJSON in longitude and latitude. The app marks them with white lines                                                                                                                                  |

For lossless tiles from a TiTiler XYZ URL, add `.png` after `{y}`: `{z}/{x}/{y}.png`. TiTiler serves JPEG for tiles without transparent pixels.

Before you [share a project](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/sharing.md), remove any access token from `imagery`, because the YAML file becomes public.

### Photo projects

| Setting         | Meaning                                                                                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `photos`        | Folder of photos, or a JSON list as a file or URL. See the [example](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/configuration.md#photos) |
| `keep_location` | `false` by default. With `true`, the results keep each photo's GPS location                                                                                    |

## Development

Run these in the `cli` folder of the [repository](https://github.com/kshitijrajsharma/fair-validate).

```bash
just setup
just lint
just test
```
