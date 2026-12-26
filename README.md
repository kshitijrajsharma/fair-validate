# fAIr Validate

An installable, offline web app for answering yes or no about imagery, in two modes:

| Mode  | What is checked                                 | Where answers go                                                                                           |
| ----- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| fAIr  | Tiles of fAIr training datasets and predictions | Sent to fAIr as guest answers, once the device is online; a finished project offers its results as Parquet |
| Local | Each feature of your own data, on your imagery  | Saved in the browser; download them as GeoJSON                                                             |

Both modes use the same screens. Swipe right for Yes and left for No, or press the buttons; swipe up for the next one and down for the previous one. Pinch to zoom the imagery, and hold to hide the outlines. A local project can turn swiping or zooming off. A project can be saved on the device and answered offline.

fAIr mode uses the fAIr [validation endpoints](https://github.com/hotosm/fAIr/blob/develop/docs/architecture/api.md#validation-endpoints). Local projects and their answers are never sent to fAIr.

## Check your own data

1. Describe the project in a YAML file. [cli/README.md](https://github.com/kshitijrajsharma/fair-validate/blob/main/cli/README.md) lists every setting.

   ```yaml
   title: Potholes
   question: Is this a pothole?
   features_source: potholes.gpkg
   imagery_source: orthophoto.tif
   features: potholes.parquet
   imagery: potholes.pmtiles
   ```

   `features_source` is a GeoJSON, GeoParquet, GeoPackage or shapefile. `imagery_source` is an 8-bit RGB GeoTIFF, an XYZ tile URL or a TileJSON URL.

2. Build the project with [uv](https://docs.astral.sh/uv/getting-started/installation/). This writes the `features` and `imagery` files.

   ```bash
   uvx fair-validate build potholes.yaml
   ```

3. Upload the YAML, Parquet and PMTiles files to one folder in a bucket. Remove any access token from `imagery_source` first, because the YAML file becomes public. Under Local in [the app](https://kshitijrajsharma.github.io/fair-validate/#/local), paste the YAML file's URL and choose Open link. To share the project, send the link `https://kshitijrajsharma.github.io/fair-validate/#/local?project=https://bucket.example.org/potholes.yaml`. Or choose Open files and select the three files.

4. Answer the features. The end page lets you answer the ones you skipped. Choose Download results there or on the project page, at any time. The GeoJSON file holds your features in longitude and latitude with a `valid` property: `true`, `false`, or `null` when unanswered. An existing `valid` property is overwritten.

A project opened from a link loads imagery as you go, so it needs a connection. To work offline, turn on Save for offline on the project page, which saves all the imagery on the device. A project opened from files is always available offline.

After changing the YAML file or rebuilding the imagery, open the link or select the files again; answers are kept. Changed features open as a new project that starts without the earlier answers.

### Very large files

Open files copies the imagery into the browser's storage, so the device needs free disk space equal to the imagery's size. To review a very large file from your own computer without that copy, run this in the folder that holds the three files. It needs [Node.js](https://nodejs.org).

```bash
npx http-server -a 127.0.0.1 -p 9020 --cors -c-1
```

Open `https://kshitijrajsharma.github.io/fair-validate/#/local?project=http://127.0.0.1:9020/potholes.yaml` in Chrome on the same computer. Allow local network access if Chrome asks, and keep the server running while you review.

### Bucket access

The three files must be publicly readable, and the bucket must allow cross-origin reads (CORS) from the app. For S3, save this as `cors.json` and run `aws s3api put-bucket-cors --bucket BUCKET --cors-configuration file://cors.json`. The command replaces the bucket's existing CORS rules.

```json
{
  "CORSRules": [
    {
      "AllowedOrigins": ["https://kshitijrajsharma.github.io"],
      "AllowedMethods": ["GET"],
      "AllowedHeaders": ["range"],
      "ExposeHeaders": ["ETag"],
      "MaxAgeSeconds": 3000
    }
  ]
}
```

## Development

```bash
pnpm install
pnpm dev
pnpm test
pnpm build && pnpm preview
```
