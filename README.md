# openchamber-pwa-offline

A local stopgap for the OpenChamber PWA: **keep the chat you already loaded readable when the connection drops**, instead of letting a full-screen "OpenChamber isn't answering" cover take over.

This is not part of OpenChamber and is not the upstream fix. The durable fix is being worked on in [openchamber/openchamber#8263](https://github.com/openchamber/openchamber/issues/8263) and [PR #8270](https://github.com/openchamber/openchamber/pull/8270).

## What it changes

1. The full-screen connection cover becomes a compact top bar. The transcript underneath stays scrollable and selectable, and the existing **Restart / Check again / Copy logs** actions remain.
2. The mobile web "Unable to reach server" dead-end is skipped, so the app shell is not replaced by that page.
3. On versions that still reload the page after a failed lazy-chunk import, the reload is guarded by a `/health` check: reload only if the server answers within 5 seconds, otherwise stay where you are. OpenChamber `2.9.1` already retries chunk imports without reloading, so this part is skipped there and the script says so.

Sending is not queued. This protects reading and the open view; it does not make offline sends work.

## Tested against

- OpenChamber `2.9.0` and `2.9.1` (`@openchamber/web`), PWA served from the same origin.
- Node.js 20+.

It fails safely when the upstream bundle no longer contains the expected code: the script refuses with a message instead of half-patching. That is likely after an OpenChamber update; re-run it against the new version, or install the update hook below.

## Install

From a checkout:

```bash
git clone https://github.com/Magid-William/openchamber-pwa-offline.git
cd openchamber-pwa-offline
./install.sh
```

Or install through npm from GitHub:

```bash
npm install -g github:Magid-William/openchamber-pwa-offline
```

The install step only puts a command in `~/.local/bin` (or your npm global bin). The patch is applied in the next step.

## Use

```bash
openchamber-pwa-offline
```

Then **fully close and reopen the PWA** from the iOS app switcher. The first open downloads the JS again under a new asset URL; later opens are cached.

Check the current state:

```bash
openchamber-pwa-offline --check
```

Remove it:

```bash
openchamber-pwa-offline --restore
```

### After `openchamber update`

The updater replaces `@openchamber/web/dist`, so the patch is gone. Run it again:

```bash
openchamber-pwa-offline
```

The script detects the installed `dist` automatically. If yours lives elsewhere:

```bash
openchamber-pwa-offline --dist /path/to/@openchamber/web/dist
```

## Keep it applied after updates (hook)

On Linux with `systemd --user`, install the hook once:

```bash
openchamber-pwa-offline --install-hook
```

It creates `openchamber-pwa-offline.service` plus a `openchamber-pwa-offline.path` watcher under `~/.config/systemd/user/`. The watcher reacts when `openchamber update` (or any reinstall) replaces the installed `dist/index.html` or `dist/assets`, waits a moment for the install to settle, and re-applies the patch. It also applies once at login, so a reboot cannot leave the patch behind.

Check and remove it:

```bash
openchamber-pwa-offline --hook-status
openchamber-pwa-offline --remove-hook   # removes the hook; --restore removes the patch
```

The hook calls the installed command at its current path, so keep `openchamber-pwa-offline` installed (for example in `~/.local/bin/`) rather than moving it around. On systems without `systemd --user`, run the command again after each update instead.

## How it works

OpenChamber serves its Vite assets under `/assets/` with `Cache-Control: public, max-age=31536000, immutable`. Editing a hashed file in place is not enough: an installed PWA keeps using its cached copy for a year.

The script therefore:

- hard-links the current `dist/assets` tree into a **new versioned directory** (for example `assets/oc-offline-2.9.0-644a5d61/`);
- points `index.html`, `mobile.html`, and `mini-chat.html` at that new directory;
- patches three modules inside the new directory;
- writes the original HTML files and a small manifest under `~/.local/state/openchamber-pwa-offline/`.

The new URL is what makes the PWA pick the patched code up without clearing site data. See [docs/how-it-works.md](docs/how-it-works.md) for the exact code changes and the reasoning.

## Limits

- **PWA only.** The native Capacitor app ships its own copy of the UI; a server-side patch cannot reach it.
- **Cold start while offline** (for example iOS evicted the PWA, then you launch it with no network) can still show WebKit's own error page, because the HTML itself cannot be fetched. That needs an offline service-worker app shell, which this does not add.
- **No offline send queue.** The composer and submit actions still fail while disconnected.
- The rest of the app is unchanged. If the upstream implementation changes, the string-based patch may stop matching; the script reports that instead of guessing.

## Development

```bash
npm test
```

The test builds a fake `dist` with the expected code shapes, applies the patch, checks the new overlay and rewritten HTML, applies again to check idempotence, and restores the original.

## License

MIT
