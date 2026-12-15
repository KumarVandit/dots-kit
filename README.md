# Dots Kit

Interactive characters for the web. A typed browser SDK, React component, and four-tab character editor with local saves and custom colors.

![Editor](docs/editor.jpg)

## Install

```sh
npm install github:KumarVandit/dots-kit
npx dots-kit assets public
```

Serve the copied `public/dots-kit` directory on the same origin as your app. The renderer uses WebGL2 and WebAssembly. When upgrading, rerun the asset-copy command; the default asset path is now `/dots-kit/`.

## Browser

```ts
import { createDot, Category } from '@kumarvandit/dots-kit';

const dot = await createDot(document.querySelector<HTMLElement>('#character')!, {
  preset: 'alfred',
});

await dot.color('#42B8A5');
await dot.select(Category.Accessory, 'beret');
await dot.color('#FF6A40', { accessory: 'beret' });
dot.setView({ mode: 'orbit', zoom: 1.3 });

// When the host is removed:
dot.destroy();
```

Give the host a width and height, for example `400px` × `400px`. Call `destroy()` on teardown to release the renderer and its resources.

## React

```tsx
import { Dot } from '@kumarvandit/dots-kit/react';

export function Companion() {
  return <Dot preset="blue_beret" style={{ width: 400, height: 400 }} />;
}
```

`Dot` accepts `appearance`, `assetsBase`, `activity`, a controlled `view`, and `onChange` / `onViewChange` / `onReady` / `onError` callbacks. Its ref exposes the same handle as `createDot`. Server rendering creates a sized host; the renderer starts in the browser.

The editor component is available from `@kumarvandit/dots-kit/editor`; import `@kumarvandit/dots-kit/editor.css` for its styles. It accepts a renderer slot and controlled preview/command callbacks.


## Character controls

| Method | Use |
| --- | --- |
| `select(category, id)` | Change shape, body palette, eyes, glasses, or accessory |
| `color(hex, target?)` | Apply a custom RGB color to the body or selected accessory |
| `accessoryColor(accessory, id)` | Choose a built-in accessory color; an empty ID restores its original paint |
| `reaction('wave' \| 'signature')` | Play a reaction; availability depends on the character |
| `setView({ mode, zoom, yaw, pitch, panX, panY })` | Inspect the character with Play, Orbit, or Pan |
| `setActivity(0…9)` | Switch between interactive Play and character activities |
| `state()` / `restore(bytes)` | Copy or restore an appearance |
| `snapshot()` | Capture a transparent neutral-pose PNG and appearance bytes |
| `destroy()` | Release the character |

Angles use radians. Zoom ranges from 0.5 to 3. Orbit supports full horizontal rotation, vertical tilt, wheel zoom, shift/right-drag panning, and touch pinch/pan. Play uses the character's elastic grab interaction.

The catalog contains 108 presets, 11 shapes, 9 eye styles, 6 glasses options, and 8 accessories. `loadCatalog()` and `loadAppearance(preset?)` load metadata and appearance bytes. Compatibility is enforced by the renderer: one accessory at a time, with headphones and bow ties supported on the ear shapes.

## Editor

```sh
npm install
npm run dev
```

Open [localhost:3428](http://127.0.0.1:3428/). The studio opens with Saved, Community, and Characters tabs; Characters shows eighteen presets first. Swipe or drag anywhere in the gallery content to move between collections; horizontal trackpad gestures and tab clicks use the same circular spring transition, and each collection retains its vertical scroll position. Choose a character or **New dot** to open Shape, Eyes, Glasses, and Accessories. Swipe horizontally across the options, or drag with a mouse, to switch categories. Categories loop from the last back to the first in either direction, including horizontal wheel and trackpad gestures. Each category keeps its own vertical scroll position. The **Motion** tab previews Wave, each supported character’s special move, and nine activity animations. Click or tap the character to replay the selected animation, or choose **Idle** to stop an activity. Choosing a reaction again restarts it, including during its release. Its preview supports drag-to-rotate, Shift/right-drag to move, and wheel/pinch zoom. Double-click or press Home to reset the view; arrow keys rotate, Shift+arrows move, and +/− zoom. Built-in and saved colors share one horizontally scrollable strip. Click the color-wheel swatch to open the HSV/hex picker. Save a color for reuse, or choose **Delete color** in the picker to remove a saved color. **Save** stores the character and preview locally. The Saved tab keeps your local characters, Community shows public dots, and Characters offers eighteen starting presets with the rest under **More characters**. Saved characters can be deleted individually; deleting a shared save also removes it from the community gallery.

Local saves belong to the current browser and origin. The SDK's appearance bytes can also be stored by your app using `encodeAppearance` / `decodeAppearance`.

All 108 catalog characters ship with six-second, 30 fps animation loops and lossless 512px PNG posters, including the characters under **More characters**. Gallery browsing does not start the 3D renderer. Five gentle idle styles—looking around, nodding, floating, swaying, and small bounces—are baked into the actual character clips. The gallery selects a 320px or 384px delivery only when it covers the card’s physical screen pixels, including Retina density; larger cards use the unchanged 512px originals. Each delivery retains all 180 frames and passes a per-clip SSIM check of at least 0.997 against the source at that size. Originals, saved portraits, and the interactive editor retain their original quality.

Visible clips never wait in a whole-file download queue. Four upcoming clips prepare concurrently within a 1200px look-ahead, with twenty-four decoded offscreen players retained and priority following scroll direction. The next twelve catalog cards also prepare before **More characters** opens, without adding visible cards or controls. Real first frames decode offscreen and remain paused; entering view resumes actual character motion without a poster fade or whole-image animation. Vertical scrolling keeps playback running. Hidden collections, category transitions, background tabs, and reduced-motion preferences pause playback. Versioned media uses immutable CDN caching. Hovering or focusing a character prepares the retained engine; opening Community warms its first character. Editor opening uses separate, lossless 512px transparent portraits for all 108 catalog characters. Their size matches the interactive preview; opaque gallery posters are never shown over the editor surface. The incoming iframe stays transparent until its appearance is ready, while ordinary edits keep the live character visible. Appearance handoffs wait for native readiness. Older saved previews upgrade once the renderer starts; sharing an older save first opens it for a fresh save.

Opening a character also starts serial background preparation for its fitted eye, accessory, glasses and shape alternatives and its complete motion kit. A lightweight cache worker keeps fitted assemblies in a bounded 64 MiB memory cache at their original quality, while one CPU fitting worker prepares meshes. Cache hits return independently of an ongoing fit. A new foreground miss can interrupt unrelated speculation after an 80ms input budget while retaining cached fits and the compiled WebAssembly module; matching work is reused. New fits are immediately usable; lossless compression runs later in small batches and never holds up a foreground choice. The visible renderer keeps its appearance and animation clock; the selector used to enumerate alternatives never draws a hidden preview. Touch, scrolling, background tabs and frame pressure pause speculative work, while actual selections stay responsive. Interrupted queues resume their remaining options. An accepted shape change queues accessory and motion follow-ups before another pass through shapes; changing an accessory prepares its new motion kit first. Entering Motion prioritizes its current outfit's Ready and full kits during the tab transition. Native Ready handoffs reuse the normal body packet instead of preparing an unused extra variant. Choosing a new appearance updates the preparation context and ages older cache priorities.

To create a new delivery revision, run `node scripts/optimize-gallery.mjs v5` with FFmpeg installed. Use a fresh version; existing immutable media is never overwritten.

Opening Eyes, Glasses, or Accessories prepares supported choices in the background, with hover and keyboard focus prioritizing a choice. The current avatar remains an interactive 3D preview during preparation. Prepared choices reuse the editor’s native cache at the same quality; a choice made before preparation finishes can still require its initial fitting. Preparation stops or yields for real edits, navigation, and resizing.

## Photo experiment

Photo-to-dot is disabled on the deployed site. Its implementation, models, and
tests are retained in [experiments/photo-dot](experiments/photo-dot/README.md).
Use `npm run dev:photo` to try it locally; normal development and production
builds do not expose the feature or publish its assets.

## Community gallery

Saving always keeps a private browser copy first. A separate prompt offers **Share publicly** or **Keep private**, with an optional character name and X handle or profile URL for attribution. The current name is prefilled; leaving it blank keeps that name. Renaming updates local metadata without regenerating portraits or animations. Community display names are assigned once when published and stored with the dot. Number reservations remain after withdrawal, so refreshes, pagination, new posts, and deletions never reassign existing labels. Existing Community names migrate once; later publications use indexed, conditional writes rather than scanning the gallery. Chosen names remain saved as entered. Shared dots appear in the Community tab and can be opened as editable copies. **Shared** on a saved dot lets its creator update it or remove it from the community while keeping the private copy.

Each X handle has one visible Community dot, matched without regard to capitalization. Sharing a different dot with the same handle asks the original browser to replace the previous one; the private saved characters remain available. Older duplicate entries are hidden from the gallery without deleting their stored records.

Saved animation clips live in a dedicated IndexedDB store (`dots-kit:saved-motion`), separate from the disposable gallery cache. Existing clips migrate without re-encoding. A new appearance or gallery motion prepares its clip once during Save; changing only its name reuses the clip. Removing a saved dot releases its clip only when no other saved dot uses it. The first twelve Saved and Community cards prepare paused after the active gallery is ready. Nearby cards decode ahead of scrolling, and visible playback continues during scrolling. Community movies use a shared, bounded download cache with stable sources so scrolling does not restart a download or repeat media range probes.

Publication sends the original portrait, movie, and animation poster together as a binary upload. The public entry becomes visible only after its media is stored. Older posts remain supported.

Saved 512×512 portraits preserve the renderer’s original PNG bytes, including transparency, without lossy encoding. Detailed portraits use IndexedDB when they exceed the small localStorage preview budget. Older local previews regenerate from their saved appearance when the renderer starts. Newly captured animation posters also use lossless PNG; cached videos keep their existing recording and playback settings. If localStorage fills up, previews move into image storage while character metadata stays compact.

Sharing controls are stored in the creator’s browser. The studio only uploads an appearance and portrait after explicit consent; the SDK itself does not publish characters. X handles are attribution, not verified identities.

The hosted studio uses a private Vercel Blob store behind `/api/community`. Connect a private store to your Vercel project, then run `vercel env pull .env.local` for local development. See `.env.example`. Store credentials stay on the server. The endpoint validates native appearances and preview dimensions, limits publication requests, and keeps withdrawn posts in a private archive. The gallery reads only active public entries.

## Development

```sh
npm test
npm run build
```

`build:sdk` creates the JavaScript modules, types, and editor stylesheet. `build:studio` builds the standalone editor. Builds, tests, and packaging run locally.

## License

Dots Kit supplies the application SDK and editor. The integration code is MIT licensed; the bundled renderer and artwork remain third-party components with their applicable terms and notices. See [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

### Catalog animation assets

Run `npm run render:gallery`, then open the printed localhost URL in a browser with WebCodecs H.264 encoding support. Render and download batches of 24 characters (the last batch has 12). Import each downloaded TAR with `node scripts/import-gallery.mjs /absolute/path/to/batch.tar`. The import requires FFmpeg and remuxes without re-encoding, copies the original PNG posters, and validates dimensions, timing, frame movement, and SHA-256 hashes. `npm test` checks that every catalog character has its matching assets. Capture and encoding happen during asset preparation, never on gallery visitors’ devices. The hosted gallery media is excluded from the SDK package; SDK consumers receive the interactive engine and character assets.
