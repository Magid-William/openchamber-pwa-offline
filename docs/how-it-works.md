# How it works

This is a local, reversible patch of the installed `@openchamber/web` build. It does not modify OpenChamber's source or send anything anywhere.

## The problem

When the OpenChamber PWA loses its connection, `ServerUnavailableScreen` mounts as a `fixed inset-0` cover. The chat stays mounted underneath, including the cached transcript, but the cover blocks reading and scrolling.

On the mobile web surface there is a second path: after the connection verdict stops being `reconnecting`, the mobile renderer returns a full-screen "Unable to reach server" page instead of the app tree.

A third, separate annoyance comes from the lazy-chunk helper: on older versions, if a dynamic `import()` fails while offline, it calls `window.location.reload()`. On an installed iOS PWA that can land on WebKit's own **Reload** page. OpenChamber `2.9.1` retries the import and then leaves the view in place, so the script detects that and skips this third change.

## Why a new asset directory

`dist/assets/*` is served with:

```
Cache-Control: public, max-age=31536000, immutable
```

The file names are content-hashed. Patching a hashed file in place does not update an already-installed PWA, because the browser will not revalidate that URL for a year.

The script creates a sibling directory:

```
dist/assets/oc-offline-<openchamber-version>-<patch-fingerprint>/
```

It hard-links every top-level asset into it, updates the Vite preload maps inside the new modules to point at the new directory, and rewrites the HTML entry files to load from it. Because the URL is new, the PWA fetches the whole graph fresh, once.

The directory name includes a fingerprint of the patch templates, so changing the patch creates a new URL instead of serving stale content from the immutable cache.

## The three code changes

The script works on the installed minified bundles and refuses to continue if an expected string is missing.

### 1. Connection cover

File: `ServerUnavailableScreen-*.js`

```diff
- "alertdialog","aria-modal":"true"
+ "status","aria-modal":"false"
```

This removes the modal semantics (so assistive technology is not trapped) while the injected CSS restyles the same element into a top bar and keeps its buttons.

The injected CSS targets:

```css
div[aria-labelledby="server-unavailable-title"]
```

It removes the full-screen positioning, hides the full-page background layers, and lays the title and actions out as a compact card. The chat below stays interactive.

### 2. Mobile dead-end

File: `renderMobileApp-*.js`

```diff
- if(!r&&!Re){if(!V){
+ if(!r&&!Re&&!1){if(!V){
```

and the resume/connect branch:

```diff
- if(L&&(!rt||!r&&!Re)){
+ if(L&&(!rt||!r&&!Re)&&!1){
```

With the branch unreachable, the component falls through to the normal app render. The transcript cache and the app shell remain available. A page that never connected still has its own earlier guards.

### 3. Chunk-failure reload (only where it still exists)

File: `katex.min-*.js` (the shared helper)

```diff
- window.setTimeout(() => { window.location.reload() }, 0)
+ window.setTimeout(() => {
+   const c = new AbortController();
+   const t = setTimeout(() => c.abort(), 5000);
+   fetch("/health", { cache: "no-store", signal: c.signal })
+     .then(() => { clearTimeout(t); window.location.reload(); })
+     .catch(() => { clearTimeout(t); });
+ }, 0)
```

If the server is reachable, recovery still reloads. If it is not, the page stays where it is instead of navigating to a browser error page.

OpenChamber `2.9.1` replaced this with an internal retry (`om` / `ose` / `DP`) that does not reload the page, so this string is absent. The script reports `not needed on this version` instead of failing.

## Re-applying after an update

The installed `dist` is replaced wholesale by `openchamber update`. The tool can install a systemd user hook:

- `openchamber-pwa-offline.service` is a oneshot that runs the installed command with `--quiet`;
- `openchamber-pwa-offline.path` watches `<dist>/index.html` and `<dist>/assets` and starts the service when either changes;
- the service is also enabled at login, so the current install is patched after a reboot.

The service waits a few seconds before patching so a running package install can settle, and `apply()` is a no-op when the files already match (it only writes changed files). That also stops the path watcher from looping on its own writes.

`--install-hook` first applies the patch, then enables both units. `--remove-hook` only removes the units; `--restore` still removes the patch itself.

## State and restore

`~/.local/state/openchamber-pwa-offline/state.json` records:

- the installed `dist`;
- the overlay directory name;
- the original HTML backup paths;
- hashes of the patched HTML files.

`--restore` restores the HTML only if it still matches the patched hash, removes the overlay directory, and deletes the manifest. If an update replaced the HTML in the meantime, restore skips it rather than overwriting the new version.

## What this deliberately does not do

- It does not touch the native Capacitor app; its assets are bundled in the app.
- It does not add an offline service-worker shell, so a cold start while the PWA is not loaded and the server is unreachable can still show the browser error page.
- It does not queue sends or mutate application data.
- It does not modify OpenCode or the OpenChamber server code; only static UI files in `dist`.

## Upstream

- Issue: <https://github.com/openchamber/openchamber/issues/8263>
- PR: <https://github.com/openchamber/openchamber/pull/8270>

Once the upstream change ships, `--restore` and remove this tool.
