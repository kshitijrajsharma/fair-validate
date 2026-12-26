# fair-validate

Builds the features and imagery files of a [fAIr Validate](https://github.com/kshitijrajsharma/fair-validate) project from a YAML file.

```bash
uvx fair-validate build potholes.yaml
```

`uvx` comes with [uv](https://docs.astral.sh/uv/getting-started/installation/). The [project README](https://github.com/kshitijrajsharma/fair-validate#check-your-own-data) shows an example file and how to open the result. File paths are relative to the YAML file.

| Setting           | Required                                     | Meaning                                                                                                                                                                                                     |
| ----------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`           | yes                                          | Project name                                                                                                                                                                                                |
| `question`        | yes                                          | Question shown above each feature                                                                                                                                                                           |
| `description`     | no                                           | Instructions in Markdown                                                                                                                                                                                    |
| `features_source` | yes                                          | Vector file to check: GeoJSON, GeoParquet, GeoPackage, shapefile or another format GDAL reads, in any CRS. GeoParquet files end in `.parquet` or `.geoparquet`                                              |
| `crs`             | no                                           | CRS of `features_source`, such as `EPSG:32645`, when the file names none or a wrong one                                                                                                                     |
| `imagery_source`  | yes                                          | Path or URL of an 8-bit RGB GeoTIFF in any CRS, a Web Mercator XYZ URL with `{z}`, `{x}` and `{y}`, or an XYZ-scheme TileJSON URL ending in `.json`                                                         |
| `features`        | yes                                          | GeoParquet file to write                                                                                                                                                                                    |
| `imagery`         | yes                                          | PMTiles file to write                                                                                                                                                                                       |
| `max_zoom`        | for XYZ URLs, and TileJSON without `maxzoom` | Most detailed zoom to store; a GeoTIFF or TileJSON sets its own by default                                                                                                                                  |
| `margin`          | no                                           | Metres of ground shown around each feature when it opens, 10 by default                                                                                                                                     |
| `quality`         | no                                           | GeoTIFF only: WebP quality from 1 to 100; lossless by default. Tiles from a URL are stored as served                                                                                                        |
| `swipe`           | no                                           | Swipe to answer and to move between features, `true` by default; dragging moves the imagery only while it is zoomed. With `false`, dragging always moves the imagery, and the buttons and arrow keys answer |
| `zoom`            | no                                           | Lets reviewers zoom the imagery, `true` by default. The range runs from the stored imagery's least detailed level to two levels closer than its most detailed one                                           |
| `class_column`    | no                                           | Column of `features_source` whose value sets each outline's colour, for questions such as whether the roof material is right. With two or more values, a legend names the colours                           |

For lossless tiles from a TiTiler XYZ URL, add `.png` after `{y}`: `{z}/{x}/{y}.png`. TiTiler serves JPEG for tiles without transparent pixels.

The YAML file is uploaded with the project and becomes public, so remove any access token from `imagery_source` first.

## Development

```bash
just setup
just lint
just test
```
