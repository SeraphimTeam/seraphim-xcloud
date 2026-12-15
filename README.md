# Seraphim xCloud

Userscript for Xbox Cloud Gaming on [play.xbox.com](https://play.xbox.com).

- Ask for 720p, 1080p or 1080p HQ, pick the H.264 profile, cap the bitrate, change the game language, prefer IPv6
- Pick the server region, or get around the region lock (BR / JP / KR / PL / US)
- Sharpen the picture (unsharp mask or AMD CAS), tweak saturation / contrast / brightness, cap the frame rate
- Stats overlay: ping, jitter, FPS, bitrate, decode time, packet and frame loss, data used

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/). On Chromium browsers, turn on **Allow User Scripts** for it in the extensions page.
2. Open [seraphim-xcloud.user.js](https://raw.githubusercontent.com/SeraphimTeam/seraphim-xcloud/main/dist/seraphim-xcloud.user.js) and click Install.

Tampermonkey checks this repo for updates.

## Usage

| Key | |
| --- | --- |
| Insert | Settings (or the **S** button in the top bar) |
| F9 | Stats overlay |
| Esc | Close settings |

Stream settings apply to the next game you launch. Video and stats settings apply right away. The region bypass needs a page reload.

`Seraphim` is exposed on `window` for debugging, e.g. `Seraphim.registry.statuses()`.

## How it works

It runs at `document-start` with `@grant none` and patches the page before the site loads.

- **Resolution / language**: rewrites `POST /sessions/cloud/play`. The server picks the resolution from the client OS it's told about (Android 720p, Windows 1080p, Tizen 1080p HQ).
- **Codec / bitrate**: wraps `RTCPeerConnection.prototype.setLocalDescription` to reorder the H.264 payload types and add `b=AS` to the offer.
- **IPv6**: reorders the candidates in the `/ice` response.
- **Region**: on `/v2/login/user` it adds `X-Forwarded-For` for the bypass and trims the region list to the one you picked. The bypass also rewrites the `territory` cookie, the experimentation response, and the cached copies in localStorage and the SSR data.
- **Video**: finds the stream `<video>` through its `srcObject` setter. The CSS renderer uses filters plus an SVG convolution. The WebGL2 renderer hides the video and draws each frame through a shader.
- **Stats**: `getStats()` once a second.

Each feature in `src/features` installs on its own. If one fails, the rest keep working and the About tab shows which one broke.

## Development

```
bun install
bun run build      # dist/seraphim-xcloud.user.js
bun run watch
bun test
bun run typecheck
bun run dev        # test page on http://localhost:5173
```

The test page fakes a stream with a WebRTC loopback and echoes the xCloud endpoints, so most things can be checked without an account.

## Credits

The approach is based on [Better xCloud](https://github.com/redphx/better-xcloud) by redphx (MIT).

Not affiliated with Microsoft or Xbox.
