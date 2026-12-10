<img src="docs/banner.svg" width="100%" alt="DeepScan: was this face made by a machine?">

# DeepScan

**Was this face made by a machine?** Lay a photo or video on DeepScan's light table and it checks it with a detector trained on images from 4,803 different generators. Then it shows you *which parts of the picture decided the answer*. Everything runs in your browser, so nothing you examine is uploaded.

**Live demo:** [deep-scan-ten.vercel.app](https://deep-scan-ten.vercel.app)

![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)
![Transformers.js](https://img.shields.io/badge/Transformers.js-ONNX-FFD21E?style=flat-square&logo=huggingface&logoColor=black)
![WebGPU](https://img.shields.io/badge/WebGPU-%2B%20WASM%20fallback-005A9C?style=flat-square)
![three.js](https://img.shields.io/badge/three.js-GLSL-000000?style=flat-square&logo=threedotjs&logoColor=white)

## What it does

**Examine**
- **Photos and videos.** Drop a file, paste an image (Ctrl+V), paste an image link, or pick one of the sample prints (some real, some generated). Videos are sampled at 12 frames, scored one by one, and laid out as a film strip with a score timeline. Any frame can be put on the print and explained on its own.
- **See the evidence.** The print develops under a darkroom safelight while DeepScan blurs each area in turn and re-scores the image. The areas that moved the score most are traced as contour lines, and the strongest one is ringed.
- **Inspect it.** Zoom, pan and pinch the print, magnify pixels with a loupe, drag a divider to compare evidence with the original, and open a 5×5 grid where each square shows its pixel range, how far the score moved when it was hidden, and its share of the evidence.
- **Frequency fingerprint.** A 2D Fourier spectrum of the analysed square, with a zoomable inspector, log or linear scale, and a readout of the pattern under your pointer.
- **Batch mode.** Drop many photos at once and get a contact sheet sorted by score, then open any one for the full examination.

**More checks on every result**
- **Find faces.** A face detector (MediaPipe BlazeFace) finds every face in the photo, including ones outside the centre square the main examination reads, and scores each one separately.
- **Stress test.** The photo is re-saved the way the internet would treat it (social-media resize, heavy JPEG, half size, thumbnail, screenshot-like) and every version is re-scored, so you can see whether the verdict holds up.
- **Blur it yourself.** Paint over any part of the face and the detector re-reads it after each stroke, showing the score and the raw logit. It is the evidence sweep, done by hand.
- **Evidence terrain.** The evidence map as a 3D relief over the photo that you can turn around (three.js).
- **Compression differences.** Classic error level analysis, shown beside the score and kept separate from it.
- **Report card.** A 1080 × 1350 PNG of the print, stamp, score and reason, with the "evidence, not proof" caveat built in. Phones can share it directly.

**Around the table**
- **Live camera.** Score a webcam feed continuously, with pause, camera choice and a 30-second strip chart.
- **Case log.** Past examinations are kept in your browser only, with their print, evidence and spectrum. Search, filter, sort, reopen, export to JSON, or compare two cases side by side with synced zoom.
- **Quiz.** Guess camera or generator for each sample print, then see the truth and what the detector said.
- **How it works.** A plain-language guide with interactive illustrations, including a frequency lab where you add a pattern to a photo and watch it appear in the spectrum.
- **Installable app.** DeepScan installs to a phone or desktop home screen, opens offline after the first visit, and accepts photos from the system share sheet.
- **Printable report.** Any result prints as a one-page report.

## How it works

```text
main thread                                    web worker
────────────────────────────────────          ──────────────────────────────────────────
open image / sample 12 video frames
crop the square the model sees      ──────►  ViT-S/16 @ 384px (ONNX, 4-bit), WebGPU → WASM
(shortest edge 440, centre 384)                  1. score: one logit → sigmoid
                                                 2. occlusion: 5×5 grid, 2×2-cell window,
three.js print shader  ◄── partial maps ──         16 blurred copies, Δlogit per cell
  safelight · development · grain                3. FFT: 256² radix-2, Hann window, log + linear
  bicubic heat field · contours

on request: MediaPipe face finder (WASM, loaded only when used) · ELA · stress-test re-encodes
```

- **Detector:** [CommunityForensics ViT-S](https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT) ([CVPR 2025](https://huggingface.co/papers/2411.04125)), trained on 2.7M images from 4,803 generators. It is pinned to a specific revision, and its preprocessing (CLIP normalisation, 440 → 384 centre crop) is reproduced exactly in the browser.
- **Several views, not one crop:** flat white or black caption bars are trimmed first, then the ViT reads the centre, the whole picture, both ends and four close-ups. Its score is the mean of its two strongest views, so a generated area off-centre still counts.
- **Provenance:** C2PA Content Credentials, the IPTC `trainedAlgorithmicMedia` source type, Stable Diffusion prompt chunks and editor software tags are read from the file's bytes. A file that declares generation is called generated; one that records editing is never shown as "no traces found".
- **Why occlusion rather than Grad-CAM:** gradients aren't available from an ONNX model in the browser. Occlusion sensitivity is model-agnostic and honest: it measures what actually happens to the score when a region is hidden. It also makes the scanning animation the real computation rather than decoration.
- **60fps while the model runs:** inference, blurring and the FFT all happen in a Web Worker. Cross-origin isolation headers enable multi-threaded WASM on CPUs.
- **Small first load:** the homepage ships at about 137 KB gzipped (JS and CSS). three.js, the 16 MB model and the 11 MB face finder load only when they are needed, and the model is cached after the first visit.
- **Offline and sharing:** a service worker caches the app shell and assets, and the web app manifest registers DeepScan as a share target for images and videos.

## Run it

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/ (also copies the face finder's WASM), deploys to Vercel as-is
```

## Accuracy and limits

DeepScan is strict on purpose. 30 and above: made by AI. 5 to 30: could be AI. Below 5: "no traces found", shown in grey and never as proof the picture is real. Metadata that declares generation or editing overrides the score.

Tested on openly licensed Wikimedia Commons images (cells: called AI / could be AI / no traces found):

| Set | Before (centre crop, 85/15 bands) | Now (trimmed, eight views, 30/5 bands) |
|---|---|---|
| 56 images from recent generators | 24 / 16 / 16 | 38 / 6 / 12 |
| The same 56 as captioned memes | 11 / 11 / 34 | 21 / 7 / 28 |
| 23 viral AI memes | 11 / 5 / 7 | 15 / 3 / 5 |
| 38 camera photos | 0 / 0 / 38 | 0 / 3 / 35 |
| The same 38 as captioned memes | 0 / 0 / 38 | 0 / 1 / 37 |

It is a small test, not a benchmark. The detector still misses many pictures from recent generators, especially once they have been re-saved as memes: those score near zero, so no threshold catches them, and DeepScan can only report "no traces found". A second detector (a SigLIP AI-vs-human classifier) was tried and dropped, because it called about half of the real photos generated in one form or another.

DeepScan detects generated pixels. It does not detect ordinary edits (cut-and-paste between real photos, retouching, false captions) or most AI retouching of a real photo, unless the file's metadata records it. The stress test shows how a verdict holds up under compression and resizing.

## Optional API server

`backend/` holds the earlier FastAPI service (ViT classifier on MediaPipe face crops, Grad-CAM, SQLite history, PDF export) for server-side use. The web app does not need it.

```bash
cd backend && pip install -r requirements.txt && python run.py   # :8000, docs at /docs
```

## Credits

Sample photos: StyleGAN faces in the public domain and camera portraits by Wilfredo Rodríguez (CC0), via Wikimedia Commons. Face detection: MediaPipe BlazeFace (Apache 2.0).

---

Built by [Aryaman](https://aryaman-dobhal.vercel.app), AI / ML Engineer · [More projects](https://github.com/aryaman-dobhal1)
