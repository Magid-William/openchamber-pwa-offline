'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.resolve(__dirname, '..', 'openchamber-pwa-offline');

const originalHtml = '<!doctype html><html><head><title>fixture</title></head><body>'
  + '<script type="module" src="/assets/main-abc.js"></script>'
  + '</body></html>';

function makeFixture({ legacyReload = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocpo-'));
  const dist = path.join(root, 'dist');
  const assets = path.join(dist, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture', version: '9.9.9' }));
  for (const name of ['index.html', 'mobile.html', 'mini-chat.html']) {
    fs.writeFileSync(path.join(dist, name), originalHtml);
  }
  fs.writeFileSync(
    path.join(assets, 'main-abc.js'),
    'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/mod-def.js"])))=>i.map(i=>d[i]);import("./lazy-ghi.js");',
  );
  fs.writeFileSync(path.join(assets, 'mod-def.js'), 'export const x = 1;\n');
  fs.writeFileSync(path.join(assets, 'lazy-ghi.js'), 'export const y = 2;\n');
  fs.writeFileSync(
    path.join(assets, 'ServerUnavailableScreen-test.js'),
    'const props={role:"alertdialog","aria-modal":"true"};\n',
  );
  fs.writeFileSync(
    path.join(assets, 'renderMobileApp-test.js'),
    'function render(r,Re,V,L,rt){if(L&&(!rt||!r&&!Re)){return "native"}if(!r&&!Re){if(!V){return "splash"}return "network"}return "app"}\n',
  );
  fs.writeFileSync(
    path.join(assets, 'katex.min-test.js'),
    legacyReload
      ? 'function reload(){window.setTimeout(()=>{window.location.reload()},0)}\n'
      : 'const retry=[/ChunkLoadError/i];function load(e){return e().catch(t=>{throw t})}\n',
  );
  return { root, dist, assets, state: path.join(root, 'state') };
}

function run(fixture, args = []) {
  return spawnSync(
    process.execPath,
    [SCRIPT, '--dist', fixture.dist, '--state-dir', fixture.state, ...args],
    { encoding: 'utf8' },
  );
}

test('applies, checks, is idempotent, and restores', () => {
  const fixture = makeFixture();

  const before = run(fixture, ['--check']);
  assert.equal(before.status, 1);
  assert.match(before.stdout, /Not applied/);

  const applied = run(fixture);
  assert.equal(applied.status, 0, applied.stderr);

  const manifest = JSON.parse(fs.readFileSync(path.join(fixture.state, 'state.json'), 'utf8'));
  assert.match(manifest.overlayName, /^oc-offline-9\.9\.9-[0-9a-f]{8}$/);
  assert.equal(manifest.packageVersion, '9.9.9');
  assert.equal(manifest.files.reloadApplied, true);

  const overlay = path.join(fixture.assets, manifest.overlayName);
  assert.ok(fs.existsSync(path.join(overlay, '.complete')));

  const index = fs.readFileSync(path.join(fixture.dist, 'index.html'), 'utf8');
  assert.match(index, new RegExp(`/assets/${manifest.overlayName}/main-abc\\.js`));
  assert.match(index, /id="oc-pwa-offline-patch"/);
  assert.match(index, /aria-labelledby="server-unavailable-title"/);
  assert.doesNotMatch(index, /\/assets\/main-abc\.js/);

  const main = fs.readFileSync(path.join(overlay, 'main-abc.js'), 'utf8');
  assert.match(main, new RegExp(`"assets/${manifest.overlayName}/mod-def\\.js"`));

  const screen = fs.readFileSync(path.join(overlay, 'ServerUnavailableScreen-test.js'), 'utf8');
  assert.match(screen, /"status","aria-modal":"false"/);
  assert.match(screen, /OC_PWA_OFFLINE_PATCH/);

  const mobile = fs.readFileSync(path.join(overlay, 'renderMobileApp-test.js'), 'utf8');
  assert.match(mobile, /if\(!r&&!Re&&!1\)/);
  assert.match(mobile, /if\(L&&\(!rt\|\|!r&&!Re\)&&!1\)/);

  const reload = fs.readFileSync(path.join(overlay, 'katex.min-test.js'), 'utf8');
  assert.match(reload, /fetch\("\/health",\{cache:"no-store",signal:c\.signal\}\)/);

  // Originals stay untouched; only the new directory is patched.
  assert.doesNotMatch(
    fs.readFileSync(path.join(fixture.assets, 'renderMobileApp-test.js'), 'utf8'),
    /OC_PWA_OFFLINE_PATCH/,
  );

  const checked = run(fixture, ['--check']);
  assert.equal(checked.status, 0, checked.stderr);
  assert.match(checked.stdout, /Applied/);
  assert.match(checked.stdout, new RegExp(manifest.overlayName));

  const again = run(fixture);
  assert.equal(again.status, 0, again.stderr);
  const twice = fs.readFileSync(path.join(overlay, 'main-abc.js'), 'utf8');
  const doublePrefix = `${manifest.overlayName}/${manifest.overlayName}`;
  assert.equal(twice.includes(doublePrefix), false);
  const indexAgain = fs.readFileSync(path.join(fixture.dist, 'index.html'), 'utf8');
  assert.equal((indexAgain.match(/id="oc-pwa-offline-patch"/g) || []).length, 1);

  const restored = run(fixture, ['--restore']);
  assert.equal(restored.status, 0, restored.stderr);
  assert.equal(fs.readFileSync(path.join(fixture.dist, 'index.html'), 'utf8'), originalHtml);
  assert.equal(fs.readFileSync(path.join(fixture.dist, 'mobile.html'), 'utf8'), originalHtml);
  assert.equal(fs.existsSync(overlay), false);
  assert.equal(fs.existsSync(path.join(fixture.state, 'state.json')), false);

  const after = run(fixture, ['--check']);
  assert.equal(after.status, 1);
  assert.match(after.stdout, /Not applied/);
});

test('applies when the newer chunk retry has no reload to guard', () => {
  const fixture = makeFixture({ legacyReload: false });

  const applied = run(fixture);
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /not needed on this version/);

  const manifest = JSON.parse(fs.readFileSync(path.join(fixture.state, 'state.json'), 'utf8'));
  assert.equal(manifest.files.reloadFile, 'katex.min-test.js');
  assert.equal(manifest.files.reloadApplied, false);

  const overlay = path.join(fixture.assets, manifest.overlayName);
  const reload = fs.readFileSync(path.join(overlay, 'katex.min-test.js'), 'utf8');
  assert.doesNotMatch(reload, /OC_PWA_OFFLINE_PATCH/);
  assert.match(fs.readFileSync(path.join(fixture.dist, 'index.html'), 'utf8'), /id="oc-pwa-offline-patch"/);
});

test('refuses to patch when the expected upstream code is missing', () => {
  const fixture = makeFixture();
  fs.writeFileSync(
    path.join(fixture.assets, 'renderMobileApp-test.js'),
    'function render(){return "app"}\n',
  );

  const result = run(fixture);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /does not contain the expected code/);

  // The HTML must not point at a half-applied overlay.
  assert.equal(fs.readFileSync(path.join(fixture.dist, 'index.html'), 'utf8'), originalHtml);
});

test('prints help', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /openchamber-pwa-offline/);
  assert.match(result.stdout, /--restore/);
});
