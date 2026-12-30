# Share a project with a link

You need a free [Hugging Face](https://huggingface.co/) account. Replace `NAME` with your user name.

1. Put the YAML, Parquet and PMTiles files in a folder named `potholes`. They become public, so remove any access token from `imagery_source`.

2. Sign in and upload the folder. Run this from the folder that holds `potholes`:

   ```bash
   uvx hf auth login
   uvx hf upload NAME/potholes potholes . --repo-type dataset
   ```

3. Send this link:

   ```text
   https://kshitijrajsharma.github.io/fair-validate/#/local?project=https://huggingface.co/datasets/NAME/potholes/resolve/main/potholes.yaml
   ```

   Or open the link yourself and choose the share icon at the top to show a QR code that others can scan.

Each person chooses Download results at the end and sends you the file.

## Collect everyone's answers in one place

The app can save everyone's answers to one public file and skip features that others have answered.

1. Create a dataset for the answers:

   ```bash
   uvx hf repos create NAME/potholes-answers --repo-type dataset
   ```

2. Add this line to `potholes.yaml`, then upload the folder again:

   ```yaml
   answers_dataset: NAME/potholes-answers
   ```

3. Open this address, check that it lists only `NAME/potholes-answers`, choose Create token and copy the token:

   ```text
   https://huggingface.co/settings/tokens/new?tokenType=fineGrained&displayName=potholes-answers&repos=dataset:NAME/potholes-answers&repoPermissions=repo.write
   ```

4. Add `&key=` and the token to the end of the project link, so it ends in `potholes.yaml&key=hf_...`. Send it only to people you trust, because anyone with it can change or delete the answers.

5. When everyone is done and back online, open the link from step 4, choose Download results, then [delete the token](https://huggingface.co/settings/tokens).

The results show the most common answer for each feature, or `null` for a tie or a feature without answers, and `votes` counts each answer.

## Changes and problems

- Download the results before you change the features. Changed features start a new project.
- If the app says the answers file is damaged, upload an earlier `results.json` from the history of `NAME/potholes-answers` on Hugging Face.
- The files can also be in [your own bucket](https://github.com/kshitijrajsharma/fair-validate/blob/main/docs/own-bucket.md).
