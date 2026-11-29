# StreamIQ

![Python](https://img.shields.io/badge/Python-3776AB?logo=python&logoColor=white) ![FFmpeg](https://img.shields.io/badge/FFmpeg-497820?logo=ffmpeg&logoColor=white) ![SQLite](https://img.shields.io/badge/SQLite-196181?logo=sqlite&logoColor=white)

StreamIQ explores video playback on constrained networks and provides two ways to use it.

[Open the live StreamIQ workspace](https://streamiq-network-studio.knittoast16.chatgpt.site/) · [Hosted source and setup](hosted/README.md)

![StreamIQ player, network lab, and benchmark comparison](docs/streamiq-workspace.jpg)

| Edition | What it runs | Upload limit |
| --- | --- | --- |
| Local Python library | Single-user loopback server, SQLite, local disk and FFmpeg | 3 videos, up to 1 GiB each |
| Hosted workspace | Cloudflare Worker, R2, account-protected media, community controls and a network simulator | 3 media files, up to 25 MiB each |

The local limit suits disk-backed playback. The hosted limit bounds per-request memory and per-account storage in the Worker.

```mermaid
flowchart LR
  Browser["Browser"] --> Local["Local Python server"]
  Browser --> Hosted["Hosted Worker"]
  Local --> Disk["Videos and SQLite"]
  Hosted --> R2["Private media and profiles"]
  Hosted --> Lab["Demo assets and trace simulator"]
```

## Local library features

- Browser playback with pause, seeking, fullscreen controls, and HTTP byte-range responses.
- Up to 10 curated videos. Previously watched videos move higher in For you.
- Three uploaded videos in My Drive, each up to 1 GB. FFprobe checks for a video stream before accepting an upload.
- Playback position saved in SQLite. Reopening a video resumes at the saved position.
- Optional 480p H.264/AAC copies generated with FFmpeg. The player offers Auto, Original, and Data saver. Auto uses the browser's connection estimate when available and switches to Data saver after sustained buffering.
- Video thumbnails generated alongside compact playback copies.
- Local media storage outside Git. The Python app needs no pip dependencies.

## Requirements and setup

Use Python 3.11 or newer and install FFmpeg with FFprobe on `PATH`. A modern browser is required. Source videos must use codecs supported by that browser. Keep enough disk space for source files and generated copies.

```powershell
cd streamiq
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python app.py
```

Open **http://127.0.0.1:8000**. Use either that address or **http://localhost:8000** for local playback and uploads.

To populate For you, put up to 10 `.mp4`, `.webm`, or `.ogg` files in `data/catalog` and refresh the browser. My Drive accepts files through **Upload video**. The collections are independent.

After adding or uploading videos, generate smaller playback copies in a terminal with `.venv` activated:

```powershell
python prepare.py --all
```

Keep the command running until each video reports `Ready`. Refresh the browser to expose Data saver. Original files play before conversion finishes. Conversion takes time and disk space, particularly for long videos.

## Project files

| Path | Purpose |
| --- | --- |
| `app.py` | HTTP server, validation, SQLite metadata, byte-range playback, and playback progress |
| `prepare.py` | FFmpeg conversion to compact 480p MP4 copies |
| `index.html`, `app.js`, `style.css` | Browser interface |
| `data/catalog/` | Curated source videos |
| `data/uploads/` | Browser-uploaded source videos |
| `data/processed/` | Generated playback copies and thumbnails |
| `data/streamiq.sqlite3` | Upload records and playback progress |

Git ignores the entire `data/` folder. Back up that folder together to preserve the videos and their metadata. The app creates it on first run. There is no video deletion control.

## HTTP interface

| Endpoint | Function |
| --- | --- |
| `GET /api/library` | Curated and uploaded video listings with playback URLs |
| `POST /api/uploads?name=<filename>` | Raw video request body, limited to 1 GB and three stored uploads |
| `GET /media/{catalog\|uploads}/{id}` | Original video, with optional `Range` header |
| `GET /media/{catalog\|uploads}/{id}?quality=efficient` | Generated compact video, when ready |
| `GET /api/playback?section=<section>&id=<id>` | Saved playback progress |
| `POST /api/playback` | Update playback progress and watch count |

The local server accepts loopback hostnames on port 8000 and checks the origin of browser writes. Use the hosted edition for account-based access.

## Streaming benchmark

The demo runs both selectors on both encoding ladders using the same 24-second *Afterlight Ridge* clip. This table uses the default Variable 4G simulation at 0.65 Mbps, 120 ms RTT, and 55% variability.

| Measure | Buffer-aware / CRF | Rate-based / CRF | Buffer-aware / target bitrate | Rate-based / target bitrate |
| --- | ---: | ---: | ---: | ---: |
| Video payload | 0.318 MB | 0.318 MB | 0.871 MB | 0.801 MB |
| Mean SSIM (0–100) | 98.65 | 98.65 | 99.17 | 98.80 |
| Rebuffering ratio | 0.0% | 0.0% | 0.0% | 0.0% |
| Simulated startup latency | 0.34 s | 0.34 s | 0.81 s | 0.81 s |

On this demo, the two selectors produce identical results on the CRF ladder. The original end-to-end comparison sent about **60% less data** with a 0.15-point difference in mean SSIM. The demo CRF ladder also uses lower bitrate caps. The rate-based selector is a simulation of a throughput rule for HLS-compatible media.

The follow-up used three real clips across five network traces, with matching resolution rungs and peak bitrate caps. At a common SSIM target, capped CRF used less data on the seagull clip and slightly more on the pedestrian and waterfall clips. [Method, results, and reproduction](hosted/README.md#benchmark-method)

## Credits

Made with the help of ChatGPT.
