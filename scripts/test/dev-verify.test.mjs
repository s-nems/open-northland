import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { verifyBuildPreview, verifyPreview } from '../../packages/app/scripts/dev-verify.mjs';

const expected = { checkout: '/task', clientBuild: 'current' };

async function fixture(t) {
  const files = new Map([
    ['/__dev/checkout', expected],
    ['/ir.json', {}],
    ['/maps-index.json', [{ id: 'forest' }]],
    [
      '/bobs-index.json',
      [
        { stem: 'smoke', image: 'c0ffee.png' },
        { stem: 'worker', image: 'd00d.webp' },
      ],
    ],
    ['/maps/forest.terrain.json', {}],
    ['/maps/forest.meta.json', {}],
    ['/bobs/atlases.json', {}],
    ['/bobs/c0ffee.png', 'png'],
    ['/bobs/d00d.webp', 'webp'],
  ]);
  const server = createServer((req, res) => {
    if (!files.has(req.url)) {
      // A Vite SPA fallback is HTTP 200 too; the verifier must reject HTML.
      res.setHeader('Content-Type', 'text/html');
      res.end('<html>menu</html>');
      return;
    }
    const type = req.url.endsWith('.webp')
      ? 'image/webp'
      : req.url.endsWith('.png')
        ? 'image/png'
        : 'application/json';
    res.setHeader('Content-Type', type);
    res.end(JSON.stringify(files.get(req.url)));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { files, url: new URL(`http://127.0.0.1:${server.address().port}/?map=forest`) };
}

test('accepts this checkout with current code, a generated map and sprites', async (t) => {
  const f = await fixture(t);
  assert.deepEqual(await verifyPreview(f.url, expected), expected);
});

test('rejects another checkout even when its build hash matches', async (t) => {
  const f = await fixture(t);
  f.files.set('/__dev/checkout', { ...expected, checkout: '/main' });
  await assert.rejects(verifyPreview(f.url, expected), /different checkout/);
});

test('rejects an old server build in the correct checkout', async (t) => {
  const f = await fixture(t);
  f.files.set('/__dev/checkout', { ...expected, clientBuild: 'old' });
  await assert.rejects(verifyPreview(f.url, expected), /stale client build/);
});

test('rejects missing generated content even if the server answers HTTP 200', async (t) => {
  const f = await fixture(t);
  f.files.delete('/ir.json');
  await assert.rejects(verifyPreview(f.url, expected), /ir.json: expected application\/json/);
});

test('rejects an indexed map or sprite that was not actually generated', async (t) => {
  const f = await fixture(t);
  f.files.delete('/maps/forest.terrain.json');
  await assert.rejects(verifyPreview(f.url, expected), /forest.terrain.json/);
  f.files.set('/maps/forest.terrain.json', {});
  f.files.delete('/bobs/c0ffee.png');
  await assert.rejects(verifyPreview(f.url, expected), /c0ffee.png/);
});

test('checks the map an editor URL names, the first indexed map for a bare one, never `map` beside it', async (t) => {
  const f = await fixture(t);
  f.url.search = '?editor=lake';
  await assert.rejects(verifyPreview(f.url, expected), /Map lake is absent/);
  f.url.search = '?editor&map=lake';
  assert.deepEqual(await verifyPreview(f.url, expected), expected);
  f.url.search = '?map=';
  await assert.rejects(verifyPreview(f.url, expected), /Map {2}is absent/);
});

test('accepts a build of these sources over generated content, rejects one of others', async (t) => {
  const f = await fixture(t);
  f.files.delete('/__dev/checkout');
  f.files.set('/version.json', { version: 'dev', restore: 'current', content: null });
  assert.equal((await verifyBuildPreview(f.url, { restore: 'current' })).restore, 'current');
  await assert.rejects(verifyBuildPreview(f.url, { restore: 'other' }), /other sources or content/);
  f.files.delete('/ir.json');
  await assert.rejects(verifyBuildPreview(f.url, { restore: 'current' }), /ir.json/);
});
