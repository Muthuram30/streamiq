const LIMIT = 25 * 1024 * 1024;
const slots = ['1', '2', '3'];
const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const error = (message, status) => json({ error: message }, status);
const uploadTypes = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
};
const videoCategories = [
  'reels',
  'short-films',
  'movies',
  'streams',
  'library',
];
let networkSample;

function rangeFor(value, size) {
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return false;
  if (!match[1]) {
    const length = Math.min(Number(match[2]), size);
    return length ? { offset: size - length, length } : false;
  }
  const offset = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return offset < size && end >= offset
    ? { offset, length: end - offset + 1 }
    : false;
}

function assetResponse(request, payload, contentType) {
  const bytes =
    typeof payload === 'string' ? new TextEncoder().encode(payload) : payload;
  const range = rangeFor(request.headers.get('Range'), bytes.length);
  if (range === false)
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${bytes.length}` },
    });
  const headers = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Content-Length': range?.length ?? bytes.length,
    'Cache-Control': 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff',
  };
  if (range)
    headers['Content-Range'] =
      `bytes ${range.offset}-${range.offset + range.length - 1}/${bytes.length}`;
  return new Response(
    request.method === 'HEAD'
      ? null
      : range
        ? bytes.subarray(range.offset, range.offset + range.length)
        : bytes,
    { status: range ? 206 : 200, headers },
  );
}

function describe(object) {
  const type = object.httpMetadata.contentType;
  const category =
    type === 'audio/mpeg'
      ? 'audio'
      : object.customMetadata.category || 'library';
  return {
    id: object.key.split('/').at(-1),
    name: object.customMetadata.name,
    size: object.size,
    uploaded: object.uploaded.toISOString(),
    type,
    category,
    revision: object.customMetadata.revision,
  };
}

function isMp3(bytes) {
  let offset = 0;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    if (bytes.length < 10 || bytes.subarray(6, 10).some((byte) => byte >= 128))
      return false;
    offset =
      10 + bytes.subarray(6, 10).reduce((size, byte) => size * 128 + byte, 0);
    if (bytes[3] === 4 && bytes[5] & 0x10) offset += 10;
  }
  const bitrate = bytes[offset + 2] >> 4;
  return (
    offset + 4 < bytes.length &&
    bytes[offset] === 0xff &&
    (bytes[offset + 1] & 0xe6) === 0xe2 &&
    (bytes[offset + 1] & 0x18) !== 0x08 &&
    bitrate > 0 &&
    bitrate < 15 &&
    (bytes[offset + 2] & 0x0c) !== 0x0c
  );
}

async function upload(request, bucket, prefix) {
  const type = request.headers.get('Content-Type')?.split(';')[0];
  let name;
  try {
    name = decodeURIComponent(request.headers.get('X-Video-Name') ?? '');
  } catch {
    return error('The file name is invalid.', 400);
  }
  if (
    !type ||
    !Object.hasOwn(uploadTypes, type) ||
    !name.toLowerCase().endsWith('.' + uploadTypes[type]) ||
    name.length > 160 ||
    /[\u0000-\u001f/\\]/.test(name)
  )
    return error('Choose an MP4, WebM or MP3 with a valid file name.', 415);
  const category =
    type === 'audio/mpeg'
      ? 'audio'
      : (request.headers.get('X-Media-Category') ?? 'library');
  if (type !== 'audio/mpeg' && !videoCategories.includes(category))
    return error('Choose a supported media category.', 400);
  if (Number(request.headers.get('Content-Length')) > LIMIT)
    return error('Each file must be 25 MB or smaller.', 413);
  const reader = request.body?.getReader();
  if (!reader) return error('The video is empty.', 400);
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LIMIT) {
      await reader.cancel();
      return error('Each file must be 25 MB or smaller.', 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  chunks.length = 0;
  const mp4 = new TextDecoder().decode(bytes.subarray(4, 8)) === 'ftyp';
  const webm =
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3;
  const valid =
    type === 'video/mp4' ? mp4 : type === 'video/webm' ? webm : isMp3(bytes);
  if (!valid) return error('That file does not contain supported media.', 415);
  for (const slot of slots) {
    const stored = await bucket.put(prefix + slot, bytes, {
      onlyIf: { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: type },
      customMetadata: { name, category, revision: crypto.randomUUID() },
    });
    if (stored) return json(describe(stored), 201);
  }
  return error(
    'All three upload slots are full. Remove a video to free a slot.',
    409,
  );
}

async function mediaApi(request, env, url) {
  const user = await userFor(request, env);
  if (!user) return error('Sign in to access your media library.', 401);
  if (!env.BUCKET) return error('Media storage is unavailable.', 503);
  const prefix = 'videos/' + encodeURIComponent(user.id) + '/';
  if (
    !['GET', 'HEAD'].includes(request.method) &&
    request.headers.get('Origin') !== url.origin
  )
    return error('Open the workspace to change your media library.', 403);
  if (url.pathname === '/api/videos') {
    if (request.method === 'GET') {
      const items = await Promise.all(
        slots.map((slot) => env.BUCKET.head(prefix + slot)),
      );
      return json(
        items
          .filter(Boolean)
          .map(describe)
          .sort((a, b) => b.uploaded.localeCompare(a.uploaded)),
      );
    }
    if (request.method === 'POST') return upload(request, env.BUCKET, prefix);
    return error('Method unavailable.', 405);
  }
  const id = url.pathname.split('/').at(-1);
  if (!slots.includes(id) || url.pathname !== '/api/videos/' + id)
    return error('Video not found.', 404);
  const key = prefix + id;
  const object = await env.BUCKET.head(key);
  if (!object) return error('Video not found.', 404);
  if (url.searchParams.get('rev') !== object.customMetadata.revision)
    return error('Refresh the library to access this video.', 412);
  if (request.method === 'DELETE') {
    await env.BUCKET.delete(key);
    return new Response(null, { status: 204 });
  }
  if (!['GET', 'HEAD'].includes(request.method))
    return error('Method unavailable.', 405);
  const range = rangeFor(request.headers.get('Range'), object.size);
  if (range === false)
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${object.size}` },
    });
  const headers = {
    'Content-Type': object.httpMetadata.contentType,
    'Accept-Ranges': 'bytes',
    'Content-Length': range?.length ?? object.size,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (range)
    headers['Content-Range'] =
      `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}`;
  if (url.searchParams.has('download'))
    headers['Content-Disposition'] =
      "attachment; filename*=UTF-8''" +
      encodeURIComponent(object.customMetadata.name).replace(
        /['()*]/g,
        (ch) => '%' + ch.charCodeAt(0).toString(16),
      );
  const stored =
    request.method === 'HEAD'
      ? null
      : await env.BUCKET.get(key, {
          range: range || undefined,
          onlyIf: { etagMatches: object.etag },
        });
  if (request.method === 'GET' && !stored?.body)
    return error('Video no longer available.', 404);
  return new Response(stored?.body ?? null, {
    status: range ? 206 : 200,
    headers,
  });
}

async function youtubeSearch(request, env, url) {
  if (request.method !== 'POST') return error('Method unavailable.', 405);
  if (request.headers.get('Origin') !== url.origin)
    return error('Open StreamIQ to search YouTube.', 403);
  if (!(await userFor(request, env)))
    return error('Sign in to use YouTube search.', 401);
  if (!env.YOUTUBE_API_KEY)
    return error(
      'YouTube search is unavailable. You can still paste a video link.',
      503,
    );
  const reader = request.body?.getReader();
  if (!reader) return error('Search text must be 1–120 characters.', 400);
  const bytes = new Uint8Array(480);
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > bytes.byteLength) {
      await reader.cancel();
      return error('Search text must be 1–120 characters.', 400);
    }
    bytes.set(value, size);
    size += value.byteLength;
  }
  const query = new TextDecoder().decode(bytes.subarray(0, size)).trim();
  if (!query || query.length > 120)
    return error('Search text must be 1–120 characters.', 400);
  const endpoint = new URL('https://www.googleapis.com/youtube/v3/search');
  endpoint.search = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    maxResults: '10',
    q: query,
    key: env.YOUTUBE_API_KEY,
  });
  try {
    const response = await fetch(endpoint, {
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    if (!response.ok)
      return error('YouTube search is unavailable. Try a video link.', 502);
    const result = await response.json();
    return json({
      items: (result.items || [])
        .filter((item) => item.id?.videoId)
        .map((item) => ({
          title: item.snippet.title,
          url: 'https://www.youtube.com/watch?v=' + item.id.videoId,
        })),
    });
  } catch {
    return error('YouTube search is unavailable. Try a video link.', 502);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/auth/'))
        return await handleAuth(request, env, url);
      if (url.pathname === '/api/session' && request.method === 'GET') {
        const user = await userFor(request, env);
        const providers = Object.keys(oauth).filter((provider) =>
          authSettings(env, provider, url),
        );
        if (trustsSitesIdentity(env)) providers.push('chatgpt');
        return json({
          account: user ? { name: user.name, provider: user.provider } : null,
          providers,
          youtubeSearch: Boolean(user && env.YOUTUBE_API_KEY),
        });
      }
      if (url.pathname === '/api/youtube/search')
        return await youtubeSearch(request, env, url);
      if (url.pathname === '/api/network-sample' && request.method === 'GET') {
        if (!networkSample)
          networkSample = crypto.getRandomValues(new Uint8Array(64 * 1024));
        const headers = {
          'Content-Type': 'application/octet-stream',
          'Cache-Control': 'no-store, no-transform',
        };
        if (request.cf?.colo) headers['X-StreamIQ-Edge'] = request.cf.colo;
        return new Response(networkSample, { headers });
      }
      if (url.pathname.startsWith('/api/community/'))
        return await handleSocial(request, env, url);
      if (url.pathname.startsWith('/api/videos'))
        return await mediaApi(request, env, url);
      const asset = assets[url.pathname];
      if (!asset || !['GET', 'HEAD'].includes(request.method))
        return error('Page not found.', 404);
      const [type, value, binary] = asset;
      return assetResponse(
        request,
        binary
          ? Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
          : value,
        type,
      );
    } catch (err) {
      console.error(err);
      return error('The request could not be completed. Try again.', 500);
    }
  },
};
