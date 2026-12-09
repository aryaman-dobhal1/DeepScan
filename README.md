<img src="docs/banner.svg" width="100%" alt="DeepScan: was this face made by a machine?">

# DeepScan

**Was this face made by a machine?** Lay a photo or video on DeepScan's light table and it checks it with a detector trained on images from 4,803 different generators. Then it shows you *which parts of the picture decided the answer*. Everything runs in your browser, so nothing you examine is uploaded.

**Live demo:** [deep-scan-nu.vercel.app](https://deep-scan-nu.vercel.app)

![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)
![Transformers.js](https://img.shields.io/badge/Transformers.js-ONNX-FFD21E?style=flat-square&logo=huggingface&logoColor=black)
![WebGPU](https://img.shields.io/badge/WebGPU-%2B%20WASM%20fallback-005A9C?style=flat-square)
![three.js](https://img.shields.io/badge/three.js-GLSL-000000?style=flat-square&logo=threedotjs&logoColor=white)

## What it does

- **Examine a photo or video.** Drop a file on the table or pick one of the sample prints (some real, some generated). Videos are sampled at 12 frames and laid out as a contact sheet with a score per frame.
- **See the evidence.** The print develops under a darkroom safelight while DeepScan blurs each area in turn and re-scores the image. The areas whose removal moved the score most are traced as contour lines, and the strongest one is ringed.
- **Read the frequency fingerprint.** A 2D Fourier spectrum of the analysed square. Many generators leave grids of bright dots here from the way they upscale.
- **Live camera.** Score your webcam twice a second, with a 30-second strip chart.
- **Case log and reports.** Past examinations are kept in your browser only, and any result prints as a one-page report.

## How it works

```text
main thread                                    web worker
────────────────────────────────────          ──────────────────────────────────────────
open image / sample 12 video frames
crop the square the model sees      ──────►  ViT-S/16 @ 384px (ONNX, 4-bit), WebGPU → WASM
(shortest edge 440, centre 384)                  1. score: one logit → sigmoid
                                                 2. occlusion: 5×5 grid, 2×2-cell window,
three.js print shader  ◄── partial maps ──         16 blurred copies, Δlogit per cell
  safelight · development · grain                3. FFT: 256² radix-2, Hann window, log-mag
  bicubic heat field · contours
```

- **Detector:** [CommunityForensics ViT-S](https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT) ([CVPR 2025](https://huggingface.co/papers/2411.04125)), trained on 2.7M images from 4,803 generators. It is pinned to a specific revision, and its preprocessing (CLIP normalisation, 440 → 384 centre crop) is reproduced exactly in the browser.
- **Why occlusion rather than Grad-CAM:** gradients aren't available from an ONNX model in the browser. Occlusion sensitivity is model-agnostic and honest: it measures what actually happens to the score when a region is hidden. It also makes the scanning animation the real computation rather than decoration.
- **60fps while the model runs:** inference, blurring and the FFT all happen in a Web Worker. Cross-origin isolation headers enable multi-threaded WASM on CPUs.
- **Small first load:** the intro ships at about 92 KB gzipped. three.js and the 16 MB model load only when needed, and the model is cached after the first visit.

## Run it

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/, deploys to Vercel as-is
```

## Accuracy and limits

On our spot checks with public-domain StyleGAN faces and CC0 camera photos, the detector was correct and confident on every image. No detector is perfect: it can miss newer generators and can be thrown off by heavy compression, filters or screenshots. DeepScan says so on every result, and treats the score as evidence, not proof.

## Optional API server

`backend/` holds the earlier FastAPI service (ViT classifier on MediaPipe face crops, Grad-CAM, SQLite history, PDF export) for server-side use. The web app does not need it.

```bash
cd backend && pip install -r requirements.txt && python run.py   # :8000, docs at /docs
```

## Credits

Sample photos: StyleGAN faces in the public domain and camera portraits by Wilfredo Rodríguez (CC0), via Wikimedia Commons.

---

Built by [Aryaman](https://aryaman-dobhal.vercel.app), AI / ML Engineer · [More projects](https://github.com/aryaman-dobhal1)
