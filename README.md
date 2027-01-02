# fAIr Validate

Validate training data and predictions from GeoAI models with a simple swipe on your phone. The map data is outlined on the imagery, and you answer Yes or No.

It also works on a computer and offline, and your own projects don't need a server.

![Swiping through potholes on drone imagery](https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/demo.gif)

[Try the example](https://kshitijrajsharma.github.io/fair-validate/#/local?project=https://kshitijrajsharma.github.io/fair-validate/example/potholes.yaml). You don't install anything.

## What you can ask

![Four questions on drone imagery: is this a pothole, is the roof material correct, is the mapping correct in this tile, are all trees mapped in this tile](https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/questions.webp)

Ask any Yes or No question, or set [two or three answers of your own](https://github.com/kshitijrajsharma/fair-validate/blob/main/cli/README.md#settings). Set `reasons` to also ask why after No, or after your own second answer. The app goes through your data one feature, one map tile or one [photo](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/configuration.md#photos) at a time.

The [example configurations](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/configuration.md) show a project file for each kind of task.

## How to answer

![A finger swipes right for Yes, left for No, up for the next one and down to go back](https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/how-to-answer.gif)

| To                       | Touch                                                      | Computer                       |
| ------------------------ | ---------------------------------------------------------- | ------------------------------ |
| Answer Yes               | Swipe right                                                | <kbd>→</kbd>                   |
| Answer No                | Swipe left                                                 | <kbd>←</kbd>                   |
| Skip                     | Swipe up                                                   | <kbd>↑</kbd>                   |
| Go back                  | Swipe down                                                 | <kbd>↓</kbd>                   |
| Return to where you were | Tap the up arrow in a circle, shown after going back twice | Click the up arrow in a circle |
| Zoom                     | Spread two fingers, or tap +                               | Scroll up, or click +          |
| Hide the outline         | Hold                                                       | The eye button                 |

## Help check fAIr's maps

[fAIr](https://github.com/hotosm/fAIr) is an AI mapping tool from the Humanitarian OpenStreetMap Team. Open the [fAIr tab](https://kshitijrajsharma.github.io/fair-validate/#/fair), choose a project and answer. You don't need an account.

To set up a fAIr project for others to check, use the [fAIr API](https://github.com/hotosm/fAIr/blob/develop/docs/architecture/api.md#validation-endpoints).

## Check your own data

You need a vector file, such as GeoJSON or GeoPackage, and imagery as an 8-bit RGB GeoTIFF or a [tile URL](https://github.com/kshitijrajsharma/fair-validate/blob/main/cli/README.md#settings). To check photos, you need only [the photos](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/configuration.md#photos).

1. Save this as `potholes.yaml` next to your data. Put your own file names in `features` and `imagery`. The build writes `potholes.parquet` and `potholes.pmtiles`, named after the YAML file.

   ```yaml
   title: Potholes
   question: Is this a pothole?
   features: potholes.geojson
   imagery: orthophoto.tif
   ```

2. Build it with [uv](https://docs.astral.sh/uv/getting-started/installation/).

   ```bash
   uvx fair-validate build potholes.yaml
   ```

3. In [the app](https://kshitijrajsharma.github.io/fair-validate/#/local), choose Open files and select `potholes.yaml`, `potholes.parquet` and `potholes.pmtiles`.

Answer, then choose Download results. You get your features as GeoJSON with each answer in a `valid` property, or `answer` if you set your own answers.

Next steps:

- [All settings](https://github.com/kshitijrajsharma/fair-validate/blob/main/cli/README.md#settings): zoom, colours, instructions and more
- [Share a project with a link](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/sharing.md) and collect everyone's answers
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
