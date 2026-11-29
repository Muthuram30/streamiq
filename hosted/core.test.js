import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import app from './dist/server/index.js';
import { makeTestBucket } from './test-bucket.mjs';
import {
  compareLadders,
  equalQualityPayload,
  presets,
  simulate,
} from './web/benchmark.js';

const data = JSON.parse(await readFile('media/benchmark.json', 'utf8'));
const sample = await readFile('media/sample.mp4');
const origin = 'https://streamiq.example';
test('network controls affect both traces and measured segment bytes match assets', async () => {
  for (const [engine, variants] of Object.entries(data)) {
    const stable = simulate(variants, engine, {
      name: 'stable',
      bandwidth: 4,
      rtt: 30,
      variability: 0.15,
    });
    const weak = simulate(variants, engine, {
      name: 'weak',
      bandwidth: 0.08,
      rtt: 800,
      variability: 0.85,
    });
    assert.ok(stable.startup < weak.startup);
    assert.ok(weak.ratio >= stable.ratio);
    assert.equal(stable.schedule.length, 6);
    assert.ok(stable.meanQuality > 0 && stable.mb > 0);
    for (const variant of variants) {
      for (const [i, segment] of variant.segments.entries()) {
        assert.equal(
          (await readFile('media/' + variant.name + '-' + i + '.m4s')).length,
          segment.bytes,
        );
        assert.ok(segment.quality > 0 && segment.quality <= 100);
      }
    }
  }
});
test('three concurrent uploads are allowed, with private ranged playback and slot reuse', async () => {
  const context = { BUCKET: makeTestBucket(), TRUST_SITES_IDENTITY: 'true' };
  const send = (path, opts = {}, user = 'owner') => {
    const headers = new Headers(opts.headers);
    if (user) headers.set('oai-authenticated-user-id', user);
    headers.set('Origin', origin);
    return app.fetch(new Request(origin + path, { ...opts, headers }), context);
  };
  const upload = (i, body = sample) =>
    send('/api/videos', {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'video/mp4', 'X-Video-Name': i + '.mp4' },
    });
  assert.equal((await send('/api/videos', {}, null)).status, 401);
  assert.equal((await upload(0, new Uint8Array(10))).status, 415);
  const uploads = await Promise.all([1, 2, 3, 4].map((i) => upload(i)));
  assert.deepEqual(uploads.map((x) => x.status).sort(), [201, 201, 201, 409]);
  const list = await (await send('/api/videos')).json();
  assert.equal(list.length, 3);
  assert.deepEqual(await (await send('/api/videos', {}, 'other')).json(), []);
  const path = '/api/videos/' + list[0].id + '?rev=' + list[0].revision;
  assert.equal((await send(path, {}, 'other')).status, 404);
  const range = await send(path, { headers: { Range: 'bytes=4-7' } });
  assert.equal(range.status, 206);
  assert.equal(await range.text(), 'ftyp');
  assert.equal(
    (await send(path, { headers: { Range: 'bytes=999999999-' } })).status,
    416,
  );
  assert.match(
    (await send(path + '&download=1')).headers.get('Content-Disposition'),
    /^attachment/,
  );
  assert.equal((await send(path, { method: 'DELETE' })).status, 204);
  assert.equal((await upload(5)).status, 201);
  assert.equal((await send(path)).status, 412);
});

test('guests can probe network speed and cannot access library files or YouTube API search', async () => {
  const env = { BUCKET: makeTestBucket(), YOUTUBE_API_KEY: 'local-test-key' };
  const call = (path, options) =>
    app.fetch(new Request(origin + path, options), env);
  const session = await (await call('/api/session')).json();
  assert.deepEqual(session, {
    account: null,
    providers: [],
    youtubeSearch: false,
  });
  assert.equal(
    (await call('/api/network-sample')).headers.get('Cache-Control'),
    'no-store, no-transform',
  );
  assert.equal(
    (await (await call('/api/network-sample')).arrayBuffer()).byteLength,
    65536,
  );
  for (const [path, method] of [
    ['/api/videos', 'GET'],
    ['/api/videos', 'POST'],
    ['/api/videos/1', 'GET'],
    ['/api/videos/1', 'HEAD'],
    ['/api/videos/1', 'DELETE'],
    ['/api/youtube/search', 'POST'],
  ]) {
    assert.equal(
      (await call(path, { method, headers: { Origin: origin } })).status,
      401,
    );
  }
  const header = { 'oai-authenticated-user-id': 'ignored-outside-sites' };
  assert.equal((await call('/api/videos', { headers: header })).status, 401);
  assert.equal(
    (await call('/api/community/demo', { headers: header })).status,
    401,
  );
});

test('validated MP3 stays in the uploader account and supports ranged playback', async () => {
  const env = { BUCKET: makeTestBucket(), TRUST_SITES_IDENTITY: 'true' };
  const send = (path, options = {}, user = 'owner') => {
    const headers = new Headers(options.headers);
    headers.set('Origin', origin);
    headers.set('oai-authenticated-user-id', user);
    return app.fetch(new Request(origin + path, { ...options, headers }), env);
  };
  const upload = (body) =>
    send('/api/videos', {
      method: 'POST',
      body,
      headers: {
        'Content-Type': 'audio/mpeg',
        'X-Video-Name': 'music.mp3',
        'X-Media-Category': 'reels',
      },
    });
  assert.equal((await upload(sample)).status, 415);
  const sound = new Uint8Array(417);
  sound.set([0xff, 0xfb, 0x90, 0x64]);
  const response = await upload(sound);
  assert.equal(response.status, 201);
  const item = await response.json();
  assert.equal(item.category, 'audio');
  assert.equal(item.type, 'audio/mpeg');
  const url = '/api/videos/' + item.id + '?rev=' + item.revision;
  assert.equal((await send(url, {}, 'other')).status, 404);
  const partial = await send(url, { headers: { Range: 'bytes=0-3' } });
  assert.equal(partial.status, 206);
  assert.deepEqual(
    new Uint8Array(await partial.arrayBuffer()),
    sound.slice(0, 4),
  );
});

test('OAuth enforces state and signs provider-isolated sessions without storing provider tokens', async (t) => {
  const env = {
    OAUTH_ORIGIN: origin,
    SESSION_SECRET: 'only-for-testing-32-or-more-characters',
    GOOGLE_CLIENT_ID: 'test-id',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GITHUB_CLIENT_ID: 'test-id',
    GITHUB_CLIENT_SECRET: 'test-secret',
  };
  const send = (path, cookie) =>
    app.fetch(
      new Request(origin + path, { headers: cookie ? { Cookie: cookie } : {} }),
      env,
    );
  for (const [key, name, profile] of [
    ['google', 'Google test', { sub: '123', name: 'Google test' }],
    ['github', 'GitHub test', { id: 123, login: 'GitHub test' }],
  ]) {
    const start = await send('/auth/' + key + '/start');
    const redirect = new URL(start.headers.get('Location'));
    const state = redirect.searchParams.get('state');
    const proof = start.headers.get('Set-Cookie').split(';')[0];
    assert.equal(redirect.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(
      (
        await send('/auth/' + key + '/callback?code=abc&state=wrong', proof)
      ).headers.get('Location'),
      '/?sign_in=failed',
    );
    const stub = t.mock.method(globalThis, 'fetch', async (url, options) => {
      if (options.method === 'POST') {
        assert.match(options.body.get('code_verifier'), /^[\w-]{43}$/);
        return Response.json({ access_token: 'test-upstream-token' });
      }
      assert.equal(options.headers.Authorization, 'Bearer test-upstream-token');
      return Response.json(profile);
    });
    const callback = await send(
      '/auth/' + key + '/callback?code=abc&state=' + state,
      proof,
    );
    stub.mock.restore();
    const cookies = callback.headers.getSetCookie();
    const session = cookies
      .find((value) => value.startsWith('__Host-streamiq='))
      .split(';')[0];
    assert.equal(cookies.join().includes('test-upstream-token'), false);
    const verified = await (await send('/api/session', session)).json();
    assert.deepEqual(verified.account, { name, provider: key });
    const invalid = await (
      await send('/api/session', session + '.edited')
    ).json();
    assert.equal(invalid.account, null);
  }
});

test('nearest-hub selection covers every preset and handles global longitude', async () => {
  const { nearestHub, regions } = await import('./web/regions.js');
  const hubs = Object.values(regions).flat();
  assert.equal(new Set(hubs.map(([code]) => code)).size, 87);
  for (const [latitude, longitude, expected] of [
    [19.08, 72.57, 'BOM'],
    [11.01, 76.96, 'COK'],
    [1.34, 103.8, 'SIN'],
    [51.5, -0.12, 'LHR'],
    [-23.54, -46.63, 'GRU'],
    [-33.89, 151.2, 'SYD'],
    [-40, -179, 'AKL'],
  ])
    assert.equal(nearestHub(latitude, longitude), expected);
});

test('the comparison separates selectors from ladders and reports matched quality', () => {
  const results = compareLadders(data, { name: 'commute', ...presets.commute });
  assert.equal(results.iq.mb, results.rateOnCrf.mb);
  assert.equal(results.iq.meanQuality, results.rateOnCrf.meanQuality);
  assert.notEqual(results.iqOnRate.mb, results.hls.mb);
  const match = equalQualityPayload(data);
  assert.ok(match.target > 0 && match.crfMb < match.rateMb);
});

test('community writes are per-account, private for guests and limited to discoverable follows', async () => {
  const env = { BUCKET: makeTestBucket(), TRUST_SITES_IDENTITY: 'true' };
  async function send(path, user, method = 'GET', data) {
    const headers = { Origin: origin };
    if (user) headers['oai-authenticated-user-id'] = user;
    const body = data === undefined ? undefined : JSON.stringify(data);
    return app.fetch(
      new Request(origin + '/api/community' + path, { method, headers, body }),
      env,
    );
  }
  const profile = { displayName: 'Alex', discoverable: true, speed: 1.25 };
  assert.equal((await send('/profile', null, 'PUT', profile)).status, 401);
  assert.equal((await send('/profile', 'alex', 'PUT', profile)).status, 200);
  const directory = await (await send('/members', 'sam')).json();
  assert.equal(directory.members[0].displayName, 'Alex');
  const follow = '/members/' + directory.members[0].id;
  assert.deepEqual(
    await (await send(follow, 'sam', 'PUT', { enabled: true })).json(),
    { following: true },
  );
  assert.equal(
    (await (await send('/members', 'sam')).json()).members[0].following,
    true,
  );
  await send('/profile', 'alex', 'PUT', { ...profile, discoverable: false });
  assert.equal(
    (await send(follow, 'third', 'PUT', { enabled: true })).status,
    404,
  );
  await send('/demo/like', 'alex', 'PUT', { enabled: true });
  await send('/demo/like', 'alex', 'PUT', { enabled: true });
  await send('/demo/save', 'alex', 'PUT', { enabled: true });
  const saved = await (await send('/demo', 'alex')).json();
  assert.equal(saved.likes, 1);
  assert.equal(saved.saved, true);
  assert.equal((await (await send('/demo', 'sam')).json()).saved, false);
  const posted = await (
    await send('/demo/comments', 'alex', 'POST', { text: 'Hello!' })
  ).json();
  assert.equal(posted.comments[0].author, 'Alex');
  const comment = '/demo/comments/' + posted.comments[0].id;
  assert.equal((await send(comment, 'sam', 'DELETE')).status, 404);
  assert.equal((await send(comment, 'alex', 'DELETE')).status, 200);
});
