# Photo-to-dot experiment

Disabled on the deployed site and in normal development. Its component, matcher,
worker, models, licenses, styles, and tests remain in this repository.

Run locally from the repository root:

```sh
npm ci
npm run dev:photo
```

Open http://127.0.0.1:3428/ and choose **From photo**. Stop this server before
starting normal development on the same port.

Only Vite's `photo-experiment` development mode exposes the action, worker, and
model URLs. Production builds disable it unconditionally; a URL parameter or a
production environment variable cannot turn it on. Assets live here instead of
`public/`, so deployment does not publish the model files.

The matcher uses face-outline proportions and a scene palette. Simple, Playful,
and Classic are chosen by the user. Photos and landmarks stay in memory on the
device; only an editable dot goes to the normal customizer. See
[asset sources and notices](assets/README.md). No image API key is needed.
