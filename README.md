<img src="docs/banner.svg" width="100%" alt="DeepScan: deepfake detection with Grad-CAM explanations">

# DeepScan

**Deepfake detection you can audit.** Upload an image or video, paste a URL or point a webcam at it. DeepScan finds the faces, scores each one with a Vision Transformer, and shows *where* the model looked with Grad-CAM heatmaps, so the verdict comes with evidence rather than a bare number.

**Live demo:** [deep-scan-cyan.vercel.app](https://deep-scan-cyan.vercel.app)

![Python](https://img.shields.io/badge/Python-3.10+-3776AB?style=flat-square&logo=python&logoColor=white)
![PyTorch](https://img.shields.io/badge/PyTorch-ViT-EE4C2C?style=flat-square&logo=pytorch&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-async-009688?style=flat-square&logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)

## Features

- **Three ways in:** file upload (image or video), URL scan, and a live webcam mode
- **Explainable verdicts:** Grad-CAM heatmaps over each face, plus the regions the model attended to
- **Readable results:** verdict ring (authentic / suspect / deepfake) with confidence, per-signal metric bars and a frame-by-frame timeline for video
- **Forensic PDF reports** for any scan (ReportLab), plus CSV export of the full history
- **Accounts and history:** JWT auth, per-user scan history and aggregate stats

## How it works

```text
React + Vite  ──►  FastAPI  ──►  Detector
 Detect · Live cam   scan · history     1. MediaPipe face detection → face crops (+20% margin)
 History · Reports   export · auth      2. ViT classifier (Wvolf/ViT_Deepfake_Detection) → P(fake)
                         │              3. FFT frequency score → GAN-artifact signal
                         ▼              4. Grad-CAM on the final LayerNorm → heatmap + regions
                  SQLite (async SQLAlchemy) · PDF engine
```

A probability of 70 or more is a **deepfake**, 40–70 is **suspect**, and anything lower is **authentic**.

The detector has a **mock mode** (`USE_MOCK_MODEL=true`) that returns deterministic, realistic output. That let the whole frontend be built and tested before the real model was wired in, and keeps local development fast.

## Run it locally

**Backend**

```bash
cd backend
python -m venv venv && source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt
pip install torch transformers mediapipe            # only needed for the real model
cp .env.example .env                                # set USE_MOCK_MODEL=false to use the real model
python run.py                                       # API on :8000, docs at /docs
```

**Frontend**

```bash
cd frontend
npm install
npm run dev                                         # http://localhost:5173
```

## API

| Method | Path | What it does |
| --- | --- | --- |
| `POST` | `/api/scan/upload` | Scan an uploaded file |
| `POST` | `/api/scan/url` | Scan media from a URL |
| `GET` | `/api/scan/{id}` | Fetch a scan result |
| `GET` | `/api/history`, `/api/history/stats` | Paginated history and aggregate stats |
| `GET` | `/api/export/pdf/{id}`, `/api/export/csv` | Forensic PDF report, or full history as CSV |
| `POST` | `/api/auth/signup`, `/api/auth/login` | JWT auth |
| `GET` | `/health` | Health check |

## Stack

**ML:** PyTorch, Hugging Face Transformers (ViT), MediaPipe, OpenCV, NumPy &nbsp;·&nbsp; **Backend:** FastAPI, SQLAlchemy (async) + SQLite, Pydantic, ReportLab, python-jose &nbsp;·&nbsp; **Frontend:** React, Vite, Tailwind, Framer Motion, Recharts &nbsp;·&nbsp; **Deploy:** Vercel (frontend), Render / Railway (API)

---

Built by [Aryaman](https://aryaman-dobhal.vercel.app), AI / ML Engineer · [More projects](https://github.com/aryaman-dobhal1)
