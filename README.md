# fAIr Validate

Validate training data and predictions from GeoAI models with a simple swipe on your phone. The map data is outlined on the imagery, and you answer Yes or No.

It also works on a computer, and offline. Your own projects don't need a server: the app reads cloud native files (GeoParquet and PMTiles) from your device or a public link, and your answers stay on your device.

![Swiping through potholes on drone imagery](https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/demo.gif)

[Try the example](https://kshitijrajsharma.github.io/fair-validate/#/local?project=https://kshitijrajsharma.github.io/fair-validate/example/potholes.yaml) with six possible potholes on drone imagery. You don't install anything.

| You want to             | Use                                                                       | Answers             |
| ----------------------- | ------------------------------------------------------------------------- | ------------------- |
| Help check fAIr's maps  | The [fAIr tab](https://kshitijrajsharma.github.io/fair-validate/#/fair)   | Sent to fAIr        |
| Check your own map data | The [Local tab](https://kshitijrajsharma.github.io/fair-validate/#/local) | Stay on your device |

## What you can ask

![Four questions on drone imagery: is this a pothole, is the roof material correct, is the mapping correct in this tile, are all trees mapped in this tile](https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/questions.webp)

Any question with a Yes or No answer works. Your own project can set two or three [answers of its own](https://github.com/kshitijrajsharma/fair-validate/blob/main/cli/README.md#settings), such as Yes, No and Not sure. fAIr projects ask about whole tiles. In your own data, each feature is one question:

| To check                                                         | Make each feature                                                                                                                                    |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| One object, such as a pothole or a building outline              | The object                                                                                                                                           |
| A property, such as the roof material                            | The object, with the property's column named in [`class_column`](https://github.com/kshitijrajsharma/fair-validate/blob/main/cli/README.md#settings) |
| A whole tile, such as whether its mapping is correct             | All objects in a square you draw, merged into one multipart feature                                                                                  |
| Something you haven't mapped, such as whether an area is flooded | The square itself                                                                                                                                    |

## How to answer

![A finger swipes right for Yes, left for No, up for the next one and down to go back](https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/how-to-answer.gif)

| To                                        | Touch                        | Computer                                      |
| ----------------------------------------- | ---------------------------- | --------------------------------------------- |
| Answer Yes                                | Swipe right                  | <kbd>→</kbd> or the Yes button                |
| Answer No                                 | Swipe left                   | <kbd>←</kbd> or the No button                 |
| Skip to the next                          | Swipe up                     | <kbd>↑</kbd>                                  |
| Go back                                   | Swipe down                   | <kbd>↓</kbd>                                  |
| Look closer                               | Spread two fingers, or tap + | Scroll up, or click +                         |
| See the surroundings (your own data only) | Pinch, or tap −              | Scroll down, or click −                       |
| Move the image when zoomed in             | Drag with two fingers        | Scroll down, then scroll up over another spot |
| Zoom in on a spot, and back               | Double tap                   | Double-click                                  |
| Hide the outline                          | Hold                         | The eye button                                |

One finger, or a mouse drag, swipes even when zoomed in. In a project with its own answers, right gives the first and left the second; a third has only a button.

## Help check fAIr's maps

[fAIr](https://github.com/hotosm/fAIr) is an AI mapping tool from the Humanitarian OpenStreetMap Team. Volunteers check its training data and predictions, one image tile at a time.

1. Open the [fAIr tab](https://kshitijrajsharma.github.io/fair-validate/#/fair) and choose a project. You don't need an account.
2. Read the question, choose Start and answer.

To answer without a connection, turn on Save for offline on the project page first. Your answers are sent once you are online again.

To set up a fAIr project for others to check, use the [fAIr API](https://github.com/hotosm/fAIr/blob/develop/docs/architecture/api.md#validation-endpoints). A finished project offers its results as a Parquet file.

## Check your own data

You need a vector file, such as GeoJSON, GeoPackage or shapefile, and imagery as an 8-bit RGB GeoTIFF. A tile URL also works; it needs the `max_zoom` [setting](https://github.com/kshitijrajsharma/fair-validate/blob/main/cli/README.md#settings) too.

1. Save this as `potholes.yaml` next to your data. Set `features_source` and `imagery_source` to your own files; the build writes the other two.

   ```yaml
   title: Potholes
   question: Is this a pothole?
   features_source: potholes.geojson
   imagery_source: orthophoto.tif
   features: potholes.parquet
   imagery: potholes.pmtiles
   ```

2. Build it with [uv](https://docs.astral.sh/uv/getting-started/installation/).

   ```bash
   uvx fair-validate build potholes.yaml
   ```

3. In [the app](https://kshitijrajsharma.github.io/fair-validate/#/local), choose Open files and select `potholes.yaml`, `potholes.parquet` and `potholes.pmtiles`.

Answer, then choose Download results on the last screen or the project page. You get your features as GeoJSON with a `valid` property: `true`, `false`, or `null` when unanswered. In a project with its own answers, the property is `answer`: the chosen text, or `null` when unanswered. Your data stays on your device too.

Next steps:

- [All settings](https://github.com/kshitijrajsharma/fair-validate/blob/main/cli/README.md#settings): zoom, colours, instructions and more
- [Share a project with a link](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/sharing.md), so others can review it
- [Review very large files](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/large-files.md) from your own computer

## Development

```bash
pnpm install
pnpm exec playwright install chromium
pnpm dev
pnpm lint
pnpm test
pnpm test:browser
```

## Credits

fAIr Validate is inspired by [MapSwipe](https://mapswipe.org/). Thank you to the MapSwipe team and volunteers, who show how much a simple swipe can do for mapping.

This app is meant to complement MapSwipe. It adds small, standalone projects that run from cloud native files, so a quick check of your own data doesn't need a server, and MapSwipe's volunteers can keep their time for the projects that need a community. For those projects, MapSwipe is the place to go.

Example imagery: OpenAerialMap ([Pokhara](https://api.imagery.hotosm.org/stac/collections/openaerialmap/items/e4045a46-7921-4566-92b4-ce7e9aff3115), [Nairobi](https://api.imagery.hotosm.org/stac/collections/openaerialmap/items/69ed86c445781de300a01c0e), [Freetown](https://api.imagery.hotosm.org/stac/collections/openaerialmap/items/69075f1de47603686de24fe8)), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Buildings and trees: [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

The `fair-validate` package is licensed under [AGPL-3.0-or-later](https://github.com/kshitijrajsharma/fair-validate/blob/main/cli/LICENSE).
