# Share a project with a link

1. Remove any access token from `imagery_source` in the YAML file, because the file becomes public.
2. Upload the YAML, Parquet and PMTiles files to one folder in a public bucket. Another web host works too, if it allows cross-origin and range requests.
3. Send this link, with your own YAML address at the end:

   ```text
   https://kshitijrajsharma.github.io/fair-validate/#/local?project=https://bucket.example.org/potholes.yaml
   ```

Each person's answers stay on their device. Ask them to choose Download results and send you the file.

To work without a connection, people turn on Save for offline on the project page.

After you change the YAML file or rebuild the imagery, people open the link again and keep their answers. Changed features open as a new project without the earlier answers, so collect the results first.

## Bucket access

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
