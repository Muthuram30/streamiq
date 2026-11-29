import { $, api, fileAction } from './dom.js';
import { categories, identifyMedia, readMediaFeed } from './sources.js';

let sourceItems = [];
let member = false;
let hls;
function sourceError() {
  $('source-status').textContent =
    'Playback is unavailable. Check the format or open the original link.';
}

async function playHls(player, url) {
  const liveButton = $('go-live');
  liveButton.onclick = () => {
    const edge =
      hls?.liveSyncPosition ??
      (player.seekable.length
        ? player.seekable.end(player.seekable.length - 1)
        : null);
    if (Number.isFinite(edge)) {
      player.currentTime = edge;
      player.play().catch(() => {});
    }
  };
  try {
    if (player.canPlayType('application/vnd.apple.mpegurl')) {
      player.addEventListener('durationchange', () => {
        liveButton.hidden = player.duration !== Infinity;
      });
      player.src = url;
      return;
    }
    const { default: Hls } = await import('/hls-client.js');
    if (!player.isConnected) return;
    if (!Hls.isSupported()) return sourceError();
    hls = new Hls();
    hls.on(Hls.Events.LEVEL_LOADED, (_, { details }) => {
      liveButton.hidden = !details.live;
    });
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (data.fatal) {
        hls.destroy();
        hls = undefined;
        liveButton.hidden = true;
        sourceError();
      }
    });
    hls.loadSource(url);
    hls.attachMedia(player);
  } catch {
    if (player.isConnected) sourceError();
  }
}

$('live-link').onclick = () => {
  $('link-category').value = 'streams';
  $('media-link').focus();
};
export function setSourcesAccount(signedIn, youtubeSearch) {
  member = signedIn;
  $('sources-guest').hidden = signedIn;
  $('sources-member').hidden = !signedIn;
  $('youtube-search').disabled = !youtubeSearch;
  $('youtube-availability').hidden = youtubeSearch;
}

export function closeSource() {
  hls?.destroy();
  hls = undefined;
  $('go-live').hidden = true;
  $('source-player').hidden = true;
  $('source-content').replaceChildren();
  $('source-loading').hidden = true;
}
$('close-source').onclick = closeSource;

function showSource(item) {
  const content = $('source-content');
  closeSource();
  $('source-player').hidden = false;
  $('source-title').textContent = item.title || item.provider;
  $('source-category-label').textContent =
    categories[item.category] + ' · ' + item.provider;
  $('source-open').href = item.url;
  $('source-open').textContent =
    item.provider === 'Netflix' ? 'Open in Netflix' : 'Open original link';
  if (item.embed) {
    const frame = document.createElement('iframe');
    frame.title = item.title || item.provider + ' video';
    frame.allow = 'encrypted-media; fullscreen; picture-in-picture';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    $('source-loading').hidden = false;
    frame.addEventListener('load', () => {
      if (frame.isConnected) $('source-loading').hidden = true;
    });
    frame.src = item.embed;
    content.append(frame);
  } else if (item.media) {
    const player = document.createElement(
      item.category === 'audio' ? 'audio' : 'video',
    );
    player.controls = true;
    player.playsInline = true;
    player.preload = 'metadata';
    player.title = item.title || item.provider;
    player.addEventListener('error', sourceError);
    content.append(player);
    if (/\.m3u8$/i.test(new URL(item.media).pathname))
      playHls(player, item.media);
    else player.src = item.media;
  } else {
    const note = document.createElement('p');
    note.textContent = 'Watch this title on Netflix.';
    content.append(note);
  }
  $('source-player').scrollIntoView({ block: 'nearest' });
}

function renderSources() {
  const filter = $('source-category').value;
  const items = sourceItems.filter(
    (item) => filter === 'all' || filter === item.category,
  );
  const rows = items.map((item) => {
    const row = document.createElement('li');
    const title = document.createElement('span');
    title.textContent = item.title || item.provider;
    const meta = document.createElement('small');
    meta.textContent = item.provider + ' · ' + categories[item.category];
    const button = fileAction(
      item.provider === 'Netflix' ? 'Open details' : 'Play',
      () => showSource(item),
    );
    button.className = 'button subtle';
    const description = document.createElement('div');
    description.append(title, meta);
    row.append(description, button);
    return row;
  });
  if (!rows.length) {
    const empty = document.createElement('li');
    empty.textContent = 'No items match this category.';
    rows.push(empty);
  }
  $('source-items').replaceChildren(...rows);
  $('source-results').hidden = sourceItems.length === 0;
}
$('source-category').onchange = renderSources;
$('link-form').onsubmit = (event) => {
  event.preventDefault();
  try {
    const item = identifyMedia($('media-link').value, location.hostname);
    const category = $('link-category').value;
    if (category !== 'auto' && item.category !== 'audio')
      item.category = category;
    $('source-status').textContent = '';
    showSource(item);
  } catch (e) {
    $('source-status').textContent = e.message;
  }
};
function loadSources(form, button, pendingText, request) {
  $(form).onsubmit = async (event) => {
    event.preventDefault();
    if (!member || $(button).disabled) return;
    $(button).disabled = true;
    $(form).setAttribute('aria-busy', 'true');
    $('source-status').textContent = pendingText;
    try {
      sourceItems = await request();
      $('source-category').value = 'all';
      renderSources();
      $('source-status').textContent = sourceItems.length
        ? ''
        : 'No playable media was returned.';
    } catch (e) {
      $('source-status').textContent =
        e.message || 'Unable to connect to the source.';
    } finally {
      $(form).removeAttribute('aria-busy');
      $(button).disabled = false;
    }
  };
}
loadSources('feed-form', 'feed-connect', 'Connecting to the media feed…', () =>
  readMediaFeed($('feed-url').value, location.hostname),
);
loadSources(
  'youtube-form',
  'youtube-search',
  'Searching YouTube…',
  async () => {
    const { items } = await api('/api/youtube/search', {
      method: 'POST',
      body: $('youtube-query').value,
    });
    return items.map((item) => ({
      ...identifyMedia(item.url, location.hostname),
      title: item.title,
    }));
  },
);
