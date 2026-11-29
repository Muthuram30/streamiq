const oauth = {
  google: {
    label: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    profile: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid profile',
    identity: (data) => ({ id: data.sub, name: data.name }),
  },
  github: {
    label: 'GitHub',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    profile: 'https://api.github.com/user',
    scope: 'read:user',
    identity: (data) => ({
      id: Number.isSafeInteger(data.id) && String(data.id),
      name: data.name || data.login,
    }),
  },
};
const sessionCookie = '__Host-streamiq';
const flowCookie = '__Host-streamiq-flow';
const sessionSeconds = 8 * 3600;
const flowSeconds = 600;
const encoder = new TextEncoder();

function authSettings(env, provider, url) {
  if (
    !Object.hasOwn(oauth, provider) ||
    !env.SESSION_SECRET ||
    env.SESSION_SECRET.length < 32 ||
    env.OAUTH_ORIGIN !== url.origin ||
    url.protocol !== 'https:'
  )
    return null;
  const clientId = env[provider.toUpperCase() + '_CLIENT_ID'];
  const clientSecret = env[provider.toUpperCase() + '_CLIENT_SECRET'];
  if (!clientId || !clientSecret) return null;
  return {
    ...oauth[provider],
    clientId,
    clientSecret,
    callback: url.origin + '/auth/' + provider + '/callback',
  };
}

function encode64(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function decode64(value) {
  return Uint8Array.from(
    atob(value.replaceAll('-', '+').replaceAll('_', '/')),
    (char) => char.charCodeAt(0),
  );
}

const randomToken = () => encode64(crypto.getRandomValues(new Uint8Array(32)));
const authExpiry = (seconds) => Date.now() + seconds * 1000;
const cookie = (name, value, age) =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;

function cookieValue(request, name) {
  const items = request.headers.get('Cookie')?.split(';') ?? [];
  return items
    .map((item) => item.trim())
    .find((item) => item.startsWith(name + '='))
    ?.slice(name.length + 1);
}

async function signingKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function seal(data, secret) {
  const body = encode64(encoder.encode(JSON.stringify(data)));
  const tag = await crypto.subtle.sign(
    'HMAC',
    await signingKey(secret),
    encoder.encode(body),
  );
  return body + '.' + encode64(new Uint8Array(tag));
}

async function unseal(value, type, secret) {
  if (!value || value.length > 4096 || !secret || secret.length < 32)
    return null;
  try {
    const parts = value.split('.');
    if (parts.length !== 2) return null;
    const [body, tag] = parts;
    if (
      !(await crypto.subtle.verify(
        'HMAC',
        await signingKey(secret),
        decode64(tag),
        encoder.encode(body),
      ))
    )
      return null;
    const data = JSON.parse(new TextDecoder().decode(decode64(body)));
    return data.type === type && data.expires > Date.now() ? data : null;
  } catch {
    return null;
  }
}

async function userFor(request, env) {
  const session = await unseal(
    cookieValue(request, sessionCookie),
    'session',
    env.SESSION_SECRET,
  );
  if (session)
    return { id: session.id, name: session.name, provider: session.provider };
  if (!trustsSitesIdentity(env)) return null;
  const id = request.headers.get('oai-authenticated-user-id');
  if (!id) return null;
  return {
    id,
    name:
      request.headers.get('oai-authenticated-user-email') ?? 'ChatGPT account',
    provider: 'chatgpt',
  };
}

function trustsSitesIdentity(env) {
  return env.TRUST_SITES_IDENTITY === 'true';
}

function authRedirect(location, cookies = []) {
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
  });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 303, headers });
}

async function handleAuth(request, env, url) {
  if (url.pathname === '/auth/logout' && request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin)
      return error('Open StreamIQ to sign out.', 403);
    return authRedirect('/', [cookie(sessionCookie, '', 0)]);
  }
  const route = /^\/auth\/(google|github)\/(start|callback)$/.exec(
    url.pathname,
  );
  if (!route || request.method !== 'GET')
    return error('Sign-in route not found.', 404);
  const [, provider, action] = route;
  const settings = authSettings(env, provider, url);
  if (!settings) return authRedirect('/?sign_in=unconfigured');
  if (action === 'start') {
    const state = randomToken();
    const verifier = randomToken();
    const challenge = await crypto.subtle.digest(
      'SHA-256',
      encoder.encode(verifier),
    );
    const proof = await seal(
      {
        type: 'oauth',
        provider,
        state,
        verifier,
        expires: authExpiry(flowSeconds),
      },
      env.SESSION_SECRET,
    );
    const redirect = new URL(settings.authorize);
    redirect.search = new URLSearchParams({
      client_id: settings.clientId,
      redirect_uri: settings.callback,
      state,
      scope: settings.scope,
      response_type: 'code',
      code_challenge_method: 'S256',
      code_challenge: encode64(new Uint8Array(challenge)),
    }).toString();
    return authRedirect(redirect, [cookie(flowCookie, proof, flowSeconds)]);
  }
  const flow = await unseal(
    cookieValue(request, flowCookie),
    'oauth',
    env.SESSION_SECRET,
  );
  const expired = cookie(flowCookie, '', 0);
  const code = url.searchParams.get('code');
  if (
    !flow ||
    flow.provider !== provider ||
    flow.state !== url.searchParams.get('state') ||
    !code
  ) {
    return authRedirect('/?sign_in=failed', [expired]);
  }
  try {
    const token = await fetch(settings.token, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: settings.clientId,
        client_secret: settings.clientSecret,
        code,
        code_verifier: flow.verifier,
        redirect_uri: settings.callback,
        grant_type: 'authorization_code',
      }),
    });
    if (!token.ok) throw new Error('Token exchange rejected');
    const { access_token: accessToken } = await token.json();
    if (!accessToken) throw new Error('Provider returned no token');
    const profile = await fetch(settings.profile, {
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'StreamIQ',
        Authorization: 'Bearer ' + accessToken,
      },
    });
    if (!profile.ok) throw new Error('Profile request rejected');
    const { id, name } = settings.identity(await profile.json());
    if (typeof id !== 'string' || !id || id.length > 255)
      throw new Error('Provider returned no account ID');
    const data = {
      id: 'oauth/' + provider + '/' + id,
      name: String(name || settings.label + ' account').slice(0, 160),
      provider,
      type: 'session',
      expires: authExpiry(sessionSeconds),
    };
    const session = await seal(data, env.SESSION_SECRET);
    return authRedirect('/', [
      expired,
      cookie(sessionCookie, session, sessionSeconds),
    ]);
  } catch {
    return authRedirect('/?sign_in=failed', [expired]);
  }
}
