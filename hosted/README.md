# StreamIQ hosted workspace

The hosted StreamIQ app includes the adaptive streaming benchmark, 87 simulated network hubs, a live speed check, external media sources, and a private media library. This is the Cloudflare Worker version of StreamIQ.

## Run locally

Use Node.js 22 or newer. Run `npm ci`, then `npm run build` from this directory. Run `node --test --test-skip-pattern=OAuth core.test.js` for the non-OAuth checks. Start a guest preview with `npm run dev` and open http://127.0.0.1:3000. Set `STREAMIQ_PREVIEW_ACCOUNT=1` before starting the preview to test the signed-in UI with temporary, in-memory storage. The preview account injection is absent from the production Worker.

The sample and measured benchmark assets are committed in `media/`. Python with NumPy and FFmpeg can regenerate them using `python make_media.py`. Do this only when you intend to regenerate the sample benchmark on your FFmpeg version.

## Deploy and configure authentication

Bind an R2 bucket as `BUCKET`. Use `.env.example` as a key list for your hosting runtime. Set secret values in the runtime secret manager.

| Runtime value | Purpose |
| --- | --- |
| `TRUST_SITES_IDENTITY` | Defaults to off. Set to `true` only behind trusted ChatGPT Sites ingress that provides authenticated identity headers. |
| `OAUTH_ORIGIN` | Canonical HTTPS origin, without a trailing slash |
| `SESSION_SECRET` | Random server-only signing secret of at least 32 characters |
| `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` | Google OAuth web client |
| `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` | Optional GitHub OAuth app |
| `YOUTUBE_API_KEY` | Optional server key restricted to YouTube Data API v3 |

### Google sign-in

1. Set up a consent screen and create a **Web application** OAuth client in Google Cloud. Register the exact redirect URI `https://YOUR_HOST/auth/google/callback`. Use the equivalent `/auth/github/callback` URL for a GitHub OAuth app. [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server)
2. Set `OAUTH_ORIGIN=https://YOUR_HOST` and the provider client values. Generate a session secret locally with `openssl rand -hex 32`, then store it in your runtime.
3. Deploy. The Google button becomes active when those runtime values are present. StreamIQ requests the OpenID profile, verifies the OAuth state and PKCE exchange, then creates a signed session cookie using the provider account ID. Google access tokens are used for the profile request and discarded.

The Worker requires a signed-in account for private media, YouTube search and community actions. Google, GitHub and ChatGPT accounts use separate libraries. Guests can view the demo and use the network lab and public source links.

## Media sources

Paste a YouTube, Vimeo, Twitch or Netflix link, or a direct HTTPS MP4, WebM, MP3 or HLS URL. Playback follows the provider's embed rules. Direct HLS uses the native browser player or the bundled [hls.js](https://github.com/video-dev/hls.js) client. The HLS server must allow cross-origin requests for the playlist and segments. Live HLS exposes a jump-to-live control. Netflix links open on Netflix. Signed-in users can search YouTube if the API key is configured and connect public video-provider or AI-agent JSON feeds. The browser reads feeds without credentials. Configure CORS for the StreamIQ origin and return JSON in this shape:

```json
{
  "items": [
    {
      "title": "Example clip",
      "url": "https://example.com/media/clip.mp4",
      "category": "short-films"
    }
  ]
}
```

The feed accepts categories `reels`, `short-films`, `movies`, `streams` and `library`. MP3 is detected from its URL. The app reads up to 30 entries and 64 KiB per feed.

## Network measurements

Region delays are illustrative simulation inputs. Use **Use my location** to select the geographically nearest preset. The browser asks for permission and computes the match on-device. The selected hub changes the simulation trace. The live connection check measures a short HTTPS transfer to StreamIQ and shows the serving edge code when available. The browser estimate, live check and simulation are independent.

## Community

The bundled demo supports likes, comments, sharing, download and saves. Signed-in members can opt into discovery, follow other discoverable profiles and set a default playback speed. Comments and profile names are visible to signed-in members. Private uploads stay in the uploader’s library.

## Benchmark method

The demo matrix runs the buffer-aware and simulated rate-based selectors against both bundled ladders. The buffer-aware rule can use premeasured segment sizes and SSIM, while the rate-based rule uses throughput and nominal rendition rates. Startup and stalls come from a simulation using measured segment bytes. Payload counts media segments and initialization objects downloaded when switching. SSIM is reported beside payload to show when a smaller transfer also reduced quality.

The follow-up uses three 12-second extracts at 640×360 and 24 fps without audio. Both H.264 ladders use the same 256-, 426-, and 640-pixel widths and 90, 195, and 350 kbps peak caps. The encoding modes use capped CRF and capped target bitrate. All combinations run on Stable Wi-Fi, 5G, Variable 4G, Constrained 3G and a custom 0.35 Mbps, 210 ms, 35% variability trace.

The fixed-rendition estimates interpolate within the measured SSIM overlap. The target is the highest SSIM available on both ladders for each clip. Values are decimal MB and include one initialization object per fixed rendition.

| Clip | Target SSIM (0–100) | Capped CRF | Target bitrate |
| --- | ---: | ---: | ---: |
| Pedestrian area | 90.56 | 0.524 MB | 0.519 MB |
| Seagulls | 99.52 | 0.315 MB | 0.427 MB |
| Waterfall | 95.01 | 0.521 MB | 0.502 MB |

On the seagull clip’s Variable 4G trace, the buffer-aware selector sent 0.083 MB at 99.09 SSIM on the CRF ladder. The rate-based selector sent 0.232 MB at 99.25 SSIM on the same ladder. On Constrained 3G, the buffer-aware CRF run stalled 4.2% of the time and the rate-based CRF run had no stalls, with lower SSIM. These are short-clip results.

Reproduce all results from the measured segment data with `node benchmark-report.mjs benchmarks.json`. To evaluate a new clip, run `python measure_clip.py local-clip.mp4 --start 0 --seconds 12 --output clip.json`, then `node benchmark-report.mjs clip.json`. Use `--vmaf` in the measurement step if FFmpeg includes the `libvmaf` filter. The reported runs use SSIM.

Reference sources, with the start offset used for each extract:

- Taurus Media Technik, pedestrian area, at 1 s. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Video_Codec_Test_pedestrian_area_1080p25.y4m.webm)
- Jeffrey Beach, seagulls, at 5 s. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:SeagullsCloseMaster_h264.webm)
- Editor, waterfall, at 5 s. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Small_waterfall.webm)
