# Host project files in your own bucket

Project files can be on any public host that allows cross-origin and range requests. Collected answers always go to Hugging Face.

The link to send is `https://kshitijrajsharma.github.io/fair-validate/#/local?project=` followed by the address of the YAML file.

For S3, save this as `cors.json`:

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

Then apply it. This replaces the bucket's existing CORS rules.

```bash
aws s3api put-bucket-cors --bucket BUCKET --cors-configuration file://cors.json
```
