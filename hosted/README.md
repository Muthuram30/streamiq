# StreamIQ hosted workspace

The hosted StreamIQ app includes the adaptive streaming benchmark, 87 simulated network hubs, a live speed check, external media sources, and a private media library. This is the Cloudflare Worker version of StreamIQ.

## Run locally

Use Node.js 22 or newer. Run `npm run build` and `npm test` from this directory. Start a guest preview with `npm run dev` and open http://127.0.0.1:3000. Set `STREAMIQ_PREVIEW_ACCOUNT=1` before starting the preview to test the signed-in UI with temporary, in-memory storage. The preview account injection is absent from the production Worker.

The sample and measured benchmark assets are committed in `media/`. Python with NumPy and FFmpeg can regenerate them using `python make_media.py`. Do this only when you intend to regenerate the sample benchmark on your FFmpeg version.

## Deploy and configure authentication

The Worker needs the `BUCKET` R2 binding. The hosted app uses ChatGPT Sites sign-in and can also enable direct Google and GitHub OAuth.

| Runtime value | Purpose |
| --- | --- |
| `OAUTH_ORIGIN` | Canonical HTTPS origin with no trailing slash |
| `SESSION_SECRET` | Random secret with at least 32 characters |
| `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` | OAuth web client with redirect URI `<origin>/auth/google/callback` |
| `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` | OAuth app with callback URL `<origin>/auth/github/callback` |
| `YOUTUBE_API_KEY` | Optional server API key restricted to YouTube Data API v3 |

Set these values in the hosting runtime. Guests can watch the sample, compare network profiles, check connection speed and open public media links. The Worker requires a signed-in account for private listing, reads, downloads, uploads, deletions and YouTube API search. Google, GitHub and ChatGPT accounts have separate libraries, keyed to stable provider IDs. A signed-in account can store three files, up to 25 MiB each.

## Media sources

Paste a YouTube, Vimeo, Twitch or Netflix link, or a direct HTTPS MP4, WebM, MP3 or HLS URL. Playback follows the provider's embed rules and the browser's format support. Netflix links open on Netflix. Signed-in users can search YouTube if the API key is configured and connect public video-provider or AI-agent JSON feeds. The browser reads feeds without credentials. Configure CORS for the StreamIQ origin and return JSON in this shape:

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
