# TerraPlay by Noob_JSK

[TerraPlay by Noob_JSK](https://t.me/noob_jsk) is an independent, ad-free web player for TeraBox share links. It is built for personal, authorized viewing: paste a share link, pick a video, and stream it in a responsive player.

## Features

- Buffer-aware HLS playback with conservative adaptive bitrate selection, viewport-sized renditions, bounded buffers, and short browser-private segment caching; includes playback speed, picture-in-picture, fullscreen, and next/previous controls.
- The player avoids speculative fragment prefetching and automatically tries the compatible direct stream when HLS stalls, while showing a retry option if the source stops responding.
- Search and sort the resolved video list; save favorites and reopen recent share links.
- Optional resume positions, favorites, and recent links are stored only in this browser's local storage.
- No ad network, analytics, account system, or database.
- Same-origin server routes resolve links and rewrite HLS playlists, avoiding browser CORS issues while keeping provider tokens out of source control.
- Responsive dark interface with animated activity transitions across the player, saved, and recent-link layouts; motion respects reduced-motion preferences.
- Animated creator credit linking to [Noob_JSK on Telegram](https://t.me/noob_jsk).

## Run locally

Use Node.js 20.9 or newer.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. The API endpoint in `.env.example` is a third-party service supplied with the project brief; set `TERABOX_API_BASE` to a compatible HTTPS endpoint if you have authorization to use a different one.

## Deploy to Vercel

Import this Git repository into Vercel and use the **Next.js** framework preset. No database or public environment variable is required. If the API base ever changes, add `TERABOX_API_BASE` as a server-side environment variable and redeploy.

The interface has no ads, analytics scripts, or ad network. Vercel's free plan and any upstream link service have usage limits; streaming video through serverless routes consumes bandwidth and function time, so a large public audience may require a paid hosting plan or a provider that permits direct browser playback. TerraPlay cannot guarantee third-party API availability.

## Responsible use and privacy

Only open links for media you own or are authorized to view. TerraPlay is not affiliated with or endorsed by TeraBox or the third-party resolver. When you press **Find videos**, the share link is sent to this app's resolve route and forwarded to the configured resolver. The app does not keep a server-side library or watch history, but the hosting provider and resolver may process normal request logs. Recent links (including their share URLs), favorites, and resume positions are saved in local storage on the device and can be cleared from the History/Saved pages or browser settings. Video segments are requested through the configured resolver and playback proxy; thumbnails may load from TeraBox's image host.

The attached API example contains a live share link and short-lived playback tokens; those sample credentials are deliberately not included in this repository.
