# AGENTS.md

Notes for coding agents working on Seraphim xCloud. The README is for players; this file is for whoever changes the code.

## What this is

A Tampermonkey userscript for Xbox Cloud Gaming on `play.xbox.com`. It is one IIFE bundle that runs at `document-start` with `@grant none` and `@noframes`, so it shares the page's `window` and must patch things before the site's own code runs. There are no runtime dependencies. Keep it that way.

## Commands

Bun runs everything. On a fresh checkout run `bun install` first.

| Command | What it does |
| --- | --- |
| `bun run build` | Bundles `src/main.ts` into `dist/seraphim-xcloud.user.js` and `dist/seraphim-xcloud.meta.js` |
| `bun run watch` | Same, and rebuilds on every change in `src/` |
| `bun test` | Unit tests in `test/` |
| `bun run typecheck` | `tsc --noEmit` (strict, `noUnusedLocals`) |
| `bun run dev` | Test bench on http://localhost:5173 (run `build` or `watch` first) |

Before you call a change done, run `bun test`, `bun run typecheck` and `bun run build`.

## Layout

```
src/
  main.ts          boot: settings, territory cookie, registers every feature
  header.txt       userscript header; [[VERSION]] comes from package.json
  core/            feature registry, event bus, settings store, fetch wrapping, DOM helpers, logger
  net/             pure request/response rewrites: SDP, ICE, session, regions, territory
  features/        one Feature per file or folder (peer, region, video, stats, mkb, ...)
  ui/              settings flyout, its controls and field list, icons, toast, key names
test/              bun:test suites for the pure logic
dev/               test bench: a fake xCloud page and a server that answers the session endpoints
dist/              built userscript, committed (see Releasing)
docs/              README screenshots
```

## How it fits together

- **Features.** Each feature is a `Feature` (`src/core/features.ts`) with an `id`, a `name` and `install(ctx)`. `main.ts` registers them all, and `FeatureRegistry.installAll` installs them. If `install` throws, that feature shows as failed in the panel's About tab and the others keep running.
- **Timing.** The code runs at `document-start`, and the site may keep its own reference to anything it reads early. So patch prototypes and globals synchronously at the top of `install`, before the first `await`. The synchronous parts of `install` run in registration order, so the order in `main.ts` decides which `fetch` wrapper sits outermost.
- **Context.** `install` gets `{ win, settings, bus, state, log }`.
  - `settings` is the `SettingsStore`. Use `get`, `set` and `subscribe`.
  - `bus` is a typed event bus. Add new events to `EventMap` in `src/core/events.ts`.
  - `state` is the shared `RuntimeState`: the current peer connection, the stream's video element, the region list and a few flags.
  - `log` is a logger tagged with the feature id.
- **Network rewrites.** Wrap `fetch` only through `wrapFetch` (`src/core/fetch-chain.ts`). It makes the wrapper report itself as native code; without that, Sentry takes a clean `fetch` from an iframe and skips every wrapper. Keep the rewrite itself as a pure function in `src/net/` and test it there.
- **WebRTC.** `features/peer.ts` patches `RTCPeerConnection.prototype.setLocalDescription` to rewrite the SDP (codec profile, bitrate). The xCloud client makes the offer.
- **Stream detection.** `features/stream-watch.ts` hooks the `srcObject` setter and emits `stream:playing` and `stream:stopped`. Features that work on the live stream listen for those events and do not look for the video element themselves.
- **DOM.** React hydrates all of `<html>`, and nodes added before hydration finishes cause a mismatch. Wait for `domReady()` and `hydrationCommitted()` (`src/core/dom.ts`) before adding anything to the page. Build elements with `h()`. Add CSS with `addStyle(css, id)`.
- **Debugging.** In devtools, `window.Seraphim` holds `{ version, settings, registry, state, bus }`. Log lines start with `[Seraphim:<feature id>]`.

## Settings

All settings live in `src/core/settings.ts`. To add one:

1. Add the key and its type to `Settings`, and its default to `DEFAULTS`.
2. If it is a fixed set of values, add it to `ONE_OF`. If it is a number, add a clamp to `RANGES`.
3. Add a field to `SECTIONS` in `src/ui/fields.ts`. Set `applies` honestly: `live`, `next-stream` or `reload`. The panel uses it to tell people when a change takes effect.
4. Add a test if `sanitize` gains new logic.

Only values that differ from the defaults are saved. That way, changing a default later reaches everyone who never touched it. A saved value that fails `sanitize` falls back to its default, and renaming a key drops everyone's saved value. Don't rename or remove keys without a good reason.

Keybind values are `KeyboardEvent.code` strings, `Mouse0` to `Mouse2`, `WheelUp` and `WheelDown`, or `''` for unbound.

## Naming

- DOM ids start with `seraphim-`. CSS classes in the panel start with `sx-`.
- `localStorage` keys start with `Seraphim.` (for example `Seraphim.Settings` and `Seraphim.Regions`).
- Overlays sit near the top of the z-index range: the stats overlay at `2147483000`, the panel at `2147483600`, the toast at `2147483601`.

## Code style

- TypeScript, strict. 4-space indent, single quotes, semicolons, trailing commas in multi-line literals.
- Use `#private` class fields and small exported pure functions. Keep logic you can test out of DOM code.
- Import `.css` and `.glsl` files as text with `with { type: 'text' }`. The types are in `src/text.d.ts`.
- Keep comments sparse. Write them in plain words and explain why, not what. Most functions need none.
- No new dependencies, runtime or dev, unless they're truly needed.
- Seraphim is written from scratch. Better xCloud is a good place to learn how xCloud works inside, not code to paste in.

## UI and copy

- The settings panel is a compact floating flyout in the Windows 11 Fluent / WPF UI style. It is dark, uses Segoe UI Variable, and has accent `#60cdff`. Use the `--sx-*` tokens in `src/ui/panel.css` instead of new colours.
- No logos in titles. The entry points are the **S** button in the xCloud top bar, the Seraphim button in the in-game guide, and the Insert key.
- Labels and notes are short, sentence case and plain English. Say what the setting does for the player, not how it works.
- The README stays short and player-facing: features, install, keys. No technical sections.

## Testing

- **Unit tests** (`bun test`) cover the pure logic in `src/net`, settings, stats grading, the virtual pad and key names. Add tests next to the existing ones when you change that logic. `test/state.test.ts` has an in-memory `Storage` you can reuse.
- **Test bench** (`bun run dev`, then open http://localhost:5173). It loads the built script into a fake xCloud page with a title bar and a WebRTC loopback stream. Use it for the panel, the stats overlay, video filters and SDP rewrites. The page sets `window.__SERAPHIM_DEV__`, which lets the script run on localhost and skips the territory cookie sync. `dev/serve.ts` answers the play, ICE and login endpoints.
- **The real site.** Some things only `play.xbox.com` can show: hydration timing, the in-game guide, region pinning, the bypass and mouse & keyboard in a real game. Check those in a browser with Tampermonkey and the built script, and say so if you could not.

## Releasing

Tampermonkey updates itself from `dist/` on `main`, so a push to `main` is a release.

- For any change that alters the built script, bump `version` in `package.json`. Use a patch bump for fixes and small tweaks, and a minor bump for new features. Then run `bun run build` and commit `dist/` in the same commit as the source.
- Changes to docs or the README alone don't need a bump or a rebuild.
- Never edit `dist/` or the version in `src/header.txt` by hand.

## Commits

- The subject line is short and in the imperative ("Add a Seraphim button to the in-game guide"). If the change needs more, add a plain-English body that says what changed for the player and why.
- Commits are authored as SeraphimTeam. Don't add `Co-Authored-By` or "Generated with" trailers.
- Push to `main` or open a PR only when the maintainer asks.
