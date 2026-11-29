export const categories = {
  all: 'All media', reels: 'Reels & shorts', 'short-films': 'Short films', movies: 'Movies',
  streams: 'Streams', library: 'Library videos', audio: 'MP3 audio'
};

function publicUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.') ||
      /(?:\.local|\.internal|\.localhost)$/.test(url.hostname) || /^\d+(?:\.\d+){3}$/.test(url.hostname)) {
    throw new Error('Enter a public HTTPS link.');
  }
  return url;
}

export function identifyMedia(value, parent) {
  const url = publicUrl(value);
  const host = url.hostname.replace(/^www\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  if (['youtube.com', 'm.youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) {
    const id = host === 'youtu.be' ? parts[0] : url.searchParams.get('v') ?? parts[1];
    if (!/^[\w-]{11}$/.test(id ?? '')) throw new Error('Enter a YouTube video, Short or live link.');
    return {provider: 'YouTube', url: url.href, embed: 'https://www.youtube-nocookie.com/embed/' + id,
      category: parts[0] === 'shorts' ? 'reels' : parts[0] === 'live' ? 'streams' : 'library'};
  }
  if (['vimeo.com', 'player.vimeo.com'].includes(host)) {
    const id = parts.findLast(part => /^\d+$/.test(part));
    if (!id) throw new Error('Enter a Vimeo video link.');
    const embed = new URL('https://player.vimeo.com/video/' + id);
    const hash = url.searchParams.get('h') ?? parts[parts.indexOf(id) + 1];
    if (hash && /^[a-z\d]+$/i.test(hash)) embed.searchParams.set('h', hash);
    return {provider: 'Vimeo', url: url.href, embed: embed.href, category: 'library'};
  }
  if (host === 'twitch.tv') {
    const embed = new URL('https://player.twitch.tv/');
    if (parts[0] === 'videos' && /^\d+$/.test(parts[1] ?? '')) embed.searchParams.set('video', parts[1]);
    else if (parts.length === 1 && /^[a-z\d_]{3,25}$/i.test(parts[0])) embed.searchParams.set('channel', parts[0]);
    else throw new Error('Enter a Twitch channel or video link.');
    embed.searchParams.set('parent', parent);
    embed.searchParams.set('autoplay', 'false');
    return {provider: 'Twitch', url: url.href, embed: embed.href, category: 'streams'};
  }
  if (host === 'netflix.com') return {provider: 'Netflix', url: url.href, category: 'movies'};
  if (/\.(mp4|webm|mp3|m3u8)$/i.test(url.pathname)) {
    return {provider: 'Direct media', url: url.href, media: url.href,
      category: /\.mp3$/i.test(url.pathname) ? 'audio' : /\.m3u8$/i.test(url.pathname) ? 'streams' : 'library'};
  }
  throw new Error('Use a YouTube, Vimeo, Twitch, Netflix or direct media link.');
}

export async function readMediaFeed(value, parent) {
  const url = publicUrl(value);
  const response = await fetch(url, {credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
    headers:{Accept:'application/json'}, signal:AbortSignal.timeout(8000)});
  if (!response.ok || !/application\/(?:[a-z0-9.+-]+\+)?json/i.test(response.headers.get('Content-Type') ?? '')) {
    throw new Error('The feed must return a public JSON response with CORS enabled.');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('The feed returned an empty response.');
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  for (;;) {
    const {done, value: chunk} = await reader.read();
    if (done) break;
    bytes += chunk.byteLength;
    if (bytes > 65536) {
      await reader.cancel();
      throw new Error('The feed exceeds 64 KB.');
    }
    body += decoder.decode(chunk, {stream:true});
  }
  const {items} = JSON.parse(body + decoder.decode());
  if (!Array.isArray(items)) throw new Error('The feed must contain an items array.');
  return items.slice(0, 30).flatMap(item => {
    try {
      const media = identifyMedia(item.url, parent);
      const category = typeof item.category === 'string' && !['all','audio'].includes(item.category) &&
        Object.hasOwn(categories, item.category) && media.category !== 'audio' ? item.category : media.category;
      return [{...media, title: String(item.title || media.provider).slice(0, 120), category}];
    } catch {
      return [];
    }
  });
}
