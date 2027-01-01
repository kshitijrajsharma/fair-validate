# Example configurations

Copy the example closest to your task, put your own file names in it, then [build and open the project](https://github.com/kshitijrajsharma/fair-validate#check-your-own-data). You can combine their settings, but `review_by: tile` can't be used with `color_by` or `margin_meters`. [Photos](#photos) can't use `crs`, `max_zoom`, `margin_meters`, `color_by`, `model_areas`, `review_by` or `tile_zoom`. See [all settings](https://github.com/kshitijrajsharma/fair-validate/blob/main/cli/README.md#settings). The [credits](https://github.com/kshitijrajsharma/fair-validate#credits) name the imagery and map data in the screenshots.

## One feature at a time

The app zooms to each feature of the vector file and shows some ground around it.

```yaml
title: Potholes
question: Is this a pothole?
features: potholes.geojson
imagery: orthophoto.tif
```

<img src="https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/examples/feature.webp" width="260" alt="One pothole outlined on drone imagery, with the buttons No and Yes">

## One tile at a time

The build groups the features by map tile, and the app shows one tile at a time. A feature that crosses a tile's edge shows in each tile it reaches. The results have one row per tile.

```yaml
title: Building tiles
question: Are all buildings mapped in this tile?
review_by: tile
features: buildings.geojson
imagery: orthophoto.tif
```

<img src="https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/examples/tile.webp" width="260" alt="A square map tile with every mapped building outlined">

Tiles are at zoom 19, about 76 metres wide at the equator. Set `tile_zoom` for another size.

The build skips tiles without features. To choose the tiles yourself, give the vector file one row per tile, with a text column named `tile` that holds zoom/x/y, such as `19/401234/228765`. The app outlines the row's geometry. A row without one shows a tile without outlines.

## Your own answers

Set two or three answers. Swipe right gives the first, swipe left the second; a third has only a button.

```yaml
title: Building outlines
question: How well does the outline fit?
answers: [Good, Not good, Not sure]
features: buildings.geojson
imagery: orthophoto.tif
```

<img src="https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/examples/answers.webp" width="260" alt="One building outlined, with the buttons Not good, Not sure and Good">

## Ask why

After the second answer (No in this example), people tap a reason or No reason, and the next feature opens. To let them pick several and then tap Next, add `multiple_reasons: true`.

```yaml
title: Building outlines
question: Is this building mapped well?
reasons: [Shifted, Wrong shape, Several buildings in one, Bad imagery]
features: buildings.geojson
imagery: orthophoto.tif
```

<img src="https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/examples/reasons.webp" width="260" alt="After No, the app asks why and shows the four reasons and a No reason button">

## Check a model's answers

Under the question, the app shows what a model says. People tap Right to go on, or Wrong, the second answer, to correct it. The reasons that the model named start selected.

```yaml
title: Model check
question: Is the model right?
answers: [Right, Wrong, Not sure]
reasons:
  - Building missing
  - Outline shifted
  - Badly drawn shape
  - Several buildings in one outline
multiple_reasons: true
model_answer: problems
model_areas: places
review_by: tile
features: tiles.geojson
imagery: orthophoto.tif
```

<img src="https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/examples/suggestion.webp" width="260" alt="The text Building missing, Outline shifted under the question, and white boxes around two buildings without an outline"> <img src="https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/examples/correction.webp" width="260" alt="After Wrong, the app asks what is right, with Building missing and Outline shifted selected">

The vector file has one row per tile and the columns below. For one feature at a time, leave out `review_by`; the file then has one row per feature. `model_answer` and `model_areas` name the `problems` and `places` columns, which can have any name:

| Column     | Value                                                                 | Example                                     |
| ---------- | --------------------------------------------------------------------- | ------------------------------------------- |
| `tile`     | The [tile](#one-tile-at-a-time) as zoom/x/y                           | `19/401234/228765`                          |
| `problems` | Text to show. Write reasons as in `reasons`, with commas between them | `Building missing, Outline shifted`         |
| `places`   | Optional: areas to look at, as GeoJSON in longitude and latitude      | `{"type": "Polygon", "coordinates": [...]}` |

The geometry of a row holds the outlines to draw on that tile and can be empty. Where the model finds nothing, write `No problem found` or similar and leave `places` empty. The results keep these columns next to people's answers.

## Check a class

A column of the vector file sets the colour of each outline, and a legend names each colour.

```yaml
title: Roof materials
question: Is the roof material correct?
color_by: roof
features: buildings.geojson
imagery: orthophoto.tif
```

<img src="https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/examples/class.webp" width="260" alt="One building outlined in the colour of its roof material, named below the image">

## Photos

The app shows one whole photo at a time. The photos don't need a location.

```yaml
title: Footpaths
question: Is there a footpath?
answers: [Footpath, No footpath, Can't tell]
photos: photos
```

`photos` is a folder of JPEG, PNG, WebP, HEIC or other photos, with its subfolders. The build turns them upright, makes the longer side at most 2560 pixels and removes their location and camera data. To keep each photo's location in the results, add `keep_location: true`.

For photos on the web, set `photos` to a JSON file or URL with a list like this:

```json
[
  {
    "id": "road1",
    "link": "https://example.org/road1.jpg",
    "credit": "[Ana](https://example.org/ana), CC BY 4.0"
  },
  { "id": "road2", "link": "https://example.org/road2.jpg" }
]
```

Each photo needs a `link`. In a JSON file on your computer, it can also be a file path relative to that JSON file. Other fields, such as `id`, `lat` and `lon`, are optional and stay in the results. The app shows a photo's `credit` under it. To credit all photos at once, add `credit` to the YAML file; a photo's own `credit` replaces it.

Before you share a project, check that the photos don't show faces or number plates, because the files become public. The file names, links, other fields and any kept locations become public too.

## Answers from several people

Add `save_answers_to` to any example and follow [Collect everyone's answers in one place](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/sharing.md#collect-everyones-answers-in-one-place).

## fAIr projects

Projects in the fAIr tab don't need a configuration file. They go one tile at a time, with Yes and No, and are set up through the [fAIr API](https://github.com/hotosm/fAIr/blob/develop/docs/architecture/api.md#validation-endpoints).
