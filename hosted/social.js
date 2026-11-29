const socialRoot = 'community/';
const demoRoot = socialRoot + 'demo/';
const accountRoot = socialRoot + 'accounts/';
const playbackSpeeds = [0.5, 1, 1.25, 1.5, 2];

async function publicAccountId(user) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode('streamiq-community/' + user.id),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

const profileKey = (id) => accountRoot + id;
const followKey = (id, other) => socialRoot + 'following/' + id + '/' + other;
const likeKey = (id) => demoRoot + 'likes/' + id;
const saveKey = (id) => demoRoot + 'saves/' + id;
const commentsPrefix = demoRoot + 'comments/';

function profileOf(object) {
  const metadata = object?.customMetadata;
  return {
    displayName: metadata?.displayName ?? '',
    discoverable: metadata?.discoverable === 'true',
    speed: Number(metadata?.speed ?? 1),
  };
}

function storeMetadata(bucket, key, metadata = {}) {
  return bucket.put(key, new Uint8Array(), { customMetadata: metadata });
}

async function socialBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(8192);
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.byteLength > bytes.length) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, offset);
    offset += value.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes.subarray(0, offset)));
  } catch {
    return null;
  }
}

async function demoState(bucket, id) {
  const [liked, saved, likes, comments] = await Promise.all([
    bucket.head(likeKey(id)),
    bucket.head(saveKey(id)),
    bucket.list({ prefix: demoRoot + 'likes/', limit: 1000 }),
    bucket.list({
      prefix: commentsPrefix,
      include: ['customMetadata'],
      limit: 20,
    }),
  ]);
  return {
    liked: Boolean(liked),
    saved: Boolean(saved),
    likes: likes.objects.length,
    moreLikes: likes.truncated,
    comments: comments.objects.map(({ key, customMetadata }) => ({
      id: key.slice(commentsPrefix.length),
      author: customMetadata.author,
      text: customMetadata.text,
      created: customMetadata.created,
      own: customMetadata.owner === id,
    })),
  };
}

async function saveProfile(request, bucket, id) {
  const data = await socialBody(request);
  const name =
    typeof data?.displayName === 'string' ? data.displayName.trim() : '';
  if (
    !name ||
    name.length > 40 ||
    /[\u0000-\u001f\u007f]/.test(name) ||
    !playbackSpeeds.includes(data.speed) ||
    typeof data.discoverable !== 'boolean'
  ) {
    return error(
      'Use a display name of 1–40 characters and choose a playback speed.',
      400,
    );
  }
  const profile = {
    displayName: name,
    discoverable: data.discoverable,
    speed: data.speed,
  };
  await storeMetadata(bucket, profileKey(id), {
    displayName: name,
    discoverable: String(profile.discoverable),
    speed: String(profile.speed),
  });
  return json(profile);
}

async function addComment(request, bucket, id) {
  const data = await socialBody(request);
  const message = typeof data?.text === 'string' ? data.text.trim() : '';
  if (
    !message ||
    new TextEncoder().encode(message).length > 500 ||
    /[\u0000-\u0008\u000b-\u001f\u007f]/.test(message)
  ) {
    return error('Write a comment up to 500 bytes.', 400);
  }
  const profile = profileOf(await bucket.head(profileKey(id)));
  const now = Date.now();
  const order = String(9999999999999 - now).padStart(13, '0');
  await storeMetadata(
    bucket,
    commentsPrefix + order + '-' + crypto.randomUUID(),
    {
      owner: id,
      author: profile.displayName || 'StreamIQ member',
      text: message,
      created: new Date(now).toISOString(),
    },
  );
  return json(await demoState(bucket, id), 201);
}

async function listMembers(bucket, id, cursor) {
  const result = await bucket.list({
    prefix: accountRoot,
    include: ['customMetadata'],
    limit: 50,
    cursor: cursor || undefined,
  });
  const visible = result.objects.filter(
    (object) =>
      object.customMetadata?.discoverable === 'true' &&
      object.key !== profileKey(id),
  );
  const members = await Promise.all(
    visible.map(async (object) => {
      const other = object.key.slice(accountRoot.length);
      return {
        id: other,
        displayName: object.customMetadata.displayName,
        following: Boolean(await bucket.head(followKey(id, other))),
      };
    }),
  );
  return json({ members, next: result.truncated ? result.cursor : null });
}

async function handleSocial(request, env, url) {
  const user = await userFor(request, env);
  if (!user) return error('Sign in to use community features.', 401);
  const bucket = env.BUCKET;
  if (!bucket) return error('Community storage is unavailable.', 503);

  const { method } = request;
  if (method !== 'GET' && request.headers.get('Origin') !== url.origin) {
    return error('Open StreamIQ to make changes.', 403);
  }
  const path = url.pathname.slice('/api/community'.length);
  const id = await publicAccountId(user);
  if (path === '/demo' && method === 'GET')
    return json(await demoState(bucket, id));
  if (path === '/demo/download' && method === 'GET') {
    const [type, value] = assets['/media/sample.mp4'];
    return new Response(
      Uint8Array.from(atob(value), (char) => char.charCodeAt(0)),
      {
        headers: {
          'Content-Type': type,
          'Content-Disposition': 'attachment; filename="afterlight-ridge.mp4"',
        },
      },
    );
  }
  if (['/demo/like', '/demo/save'].includes(path) && method === 'PUT') {
    const value = await socialBody(request);
    if (typeof value?.enabled !== 'boolean')
      return error('Choose whether to enable this action.', 400);
    const key = path.endsWith('/like') ? likeKey(id) : saveKey(id);
    if (value.enabled) await storeMetadata(bucket, key);
    else await bucket.delete(key);
    return json(await demoState(bucket, id));
  }
  if (path === '/demo/comments' && method === 'POST')
    return addComment(request, bucket, id);
  const comment = /^\/demo\/comments\/(\d{13}-[0-9a-f-]{36})$/.exec(path);
  if (comment && method === 'DELETE') {
    const key = commentsPrefix + comment[1];
    const object = await bucket.head(key);
    if (object?.customMetadata?.owner !== id)
      return error('Comment not found.', 404);
    await bucket.delete(key);
    return json(await demoState(bucket, id));
  }
  if (path === '/profile') {
    if (method === 'GET')
      return json(profileOf(await bucket.head(profileKey(id))));
    if (method === 'PUT') return saveProfile(request, bucket, id);
  }
  if (path === '/members' && method === 'GET')
    return listMembers(bucket, id, url.searchParams.get('cursor'));
  const follow = /^\/members\/([0-9a-f]{64})$/.exec(path);
  if (follow && method === 'PUT' && follow[1] !== id) {
    const value = await socialBody(request);
    if (typeof value?.enabled !== 'boolean')
      return error('Choose whether to follow this member.', 400);
    const key = followKey(id, follow[1]);
    if (value.enabled) {
      const profile = profileOf(await bucket.head(profileKey(follow[1])));
      if (!profile.discoverable)
        return error('This member is unavailable.', 404);
      await storeMetadata(bucket, key);
    } else await bucket.delete(key);
    return json({ following: value.enabled });
  }
  return error('Community action not found.', 404);
}
