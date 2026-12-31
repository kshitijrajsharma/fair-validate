# Example configurations

Copy the example closest to your task, put your own file names in it, then [build and open the project](https://github.com/kshitijrajsharma/fair-validate#check-your-own-data). You can combine their settings, except `review_by: tile` with `class_column`. The [settings table](https://github.com/kshitijrajsharma/fair-validate/blob/main/cli/README.md#settings) lists every setting. The [credits](https://github.com/kshitijrajsharma/fair-validate#credits) name the imagery and map data in the screenshots.

## One feature at a time

The app zooms to each feature of the vector file and shows some ground around it.

```yaml
title: Potholes
question: Is this a pothole?
features_source: potholes.geojson
imagery_source: orthophoto.tif
features: potholes.parquet
imagery: potholes.pmtiles
```

<img src="https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/examples/feature.webp" width="260" alt="One pothole outlined on drone imagery, with the buttons No and Yes">

## One tile at a time

The build groups the features by map tile, and the app shows one tile at a time. A feature that crosses a tile's edge shows in each tile it reaches. The results have one row per tile.

```yaml
title: Building tiles
question: Are all buildings mapped in this tile?
review_by: tile
features_source: buildings.geojson
imagery_source: orthophoto.tif
features: tiles.parquet
imagery: tiles.pmtiles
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
features_source: buildings.geojson
imagery_source: orthophoto.tif
features: buildings.parquet
imagery: buildings.pmtiles
```

<img src="https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/examples/answers.webp" width="260" alt="One building outlined, with the buttons Not good, Not sure and Good">

## Ask why

After the second answer (No in this example), people tap a reason or No reason, and the next feature opens. To let them pick several and then tap Next, add `multiple_reasons: true`.

```yaml
title: Building outlines
question: Is this building mapped well?
reasons: [Shifted, Wrong shape, Several buildings in one, Bad imagery]
features_source: buildings.geojson
imagery_source: orthophoto.tif
features: buildings.parquet
imagery: buildings.pmtiles
```

<img src="https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/examples/reasons.webp" width="260" alt="After No, the app asks why and shows the four reasons and a No reason button">

## Check a class

A column of the vector file sets the colour of each outline, and a legend names each colour.

```yaml
title: Roof materials
question: Is the roof material correct?
class_column: roof
features_source: buildings.geojson
imagery_source: orthophoto.tif
features: buildings.parquet
imagery: buildings.pmtiles
```

<img src="https://raw.githubusercontent.com/kshitijrajsharma/fair-validate/main/docs/examples/class.webp" width="260" alt="One building outlined in the colour of its roof material, named below the image">

## Answers from several people

Add `answers_dataset` to any example and follow [Collect everyone's answers in one place](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/sharing.md#collect-everyones-answers-in-one-place).

## fAIr projects

Projects in the fAIr tab don't need a configuration file. They go one tile at a time, with Yes and No, and are set up through the [fAIr API](https://github.com/hotosm/fAIr/blob/develop/docs/architecture/api.md#validation-endpoints).
