# Review very large files

Open files copies the imagery into the browser, so the device needs that much free disk space. To review without the copy, run this in the folder that holds the three files. It needs [Node.js](https://nodejs.org).

```bash
npx http-server -a 127.0.0.1 -p 9020 --cors -c-1
```

On the same computer, open this link in Chrome and allow local network access if Chrome asks:

```text
https://kshitijrajsharma.github.io/fair-validate/#/local?project=http://127.0.0.1:9020/potholes.yaml
```

Keep the command running while you review.
