# Local photo matcher

Used only by the opt-in, local **From photo** experiment. These assets are not
deployed, loaded by the gallery, or included in the interactive SDK package.

- Runtime: `@mediapipe/tasks-vision` **1.4.0**, Apache-2.0. Unmodified files from
  https://www.npmjs.com/package/@mediapipe/tasks-vision/v/1.4.0
- Model: Google's Face Landmarker, float16, version **1**:
  https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
- Upstream documentation and model card:
  https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker
- Runtime license and bundled notices: `LICENSE` and `NOTICE` in this directory.

The worker runs a single image locally, uses face-outline distances and colors
outside the face, then releases the model and bitmap. It neither identifies a
person nor produces demographic, emotion, or personality labels. A photo and
its landmarks are never persisted or sent to a server. Only the resulting
editable dot appearance is passed to the existing customizer.

This is an aesthetic suggestion, not a face-shape diagnosis or a likeness model.
Style choices are selected by the user. Update `assets.json` when replacing a
file, and retain the upstream license and notice files beside the assets.
