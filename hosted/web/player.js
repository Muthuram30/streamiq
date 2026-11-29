import { $, formatBytes, videoUrl } from './dom.js';
import { categories } from './sources.js';

const video = $('video');
const timeline = $('timeline');
const timelineTrack = $('timeline-track');
const seekInput = $('seek');
const seekPreview = $('seek-preview');
const previewVideo = $('preview-video');
const demo = '/media/sample.mp4';
const selected = { id: null, job: null, objectUrl: null, audio: false };
let previewTime = 0;
let scrubPointer;
let animationFrame;
let previousRanges;

const formatTime = (seconds) => {
  seconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(seconds / 60);
  const remainder = String(seconds % 60).padStart(2, '0');
  return minutes < 60
    ? minutes + ':' + remainder
    : Math.floor(minutes / 60) +
        ':' +
        String(minutes % 60).padStart(2, '0') +
        ':' +
        remainder;
};

function updateBufferedRanges() {
  const duration = Number(seekInput.max);
  const ranges = video.buffered;
  const bounds = [];
  for (let i = 0; duration > 0 && i < ranges.length; i++) {
    bounds.push([
      Math.min(1, ranges.start(i) / duration),
      Math.min(1, ranges.end(i) / duration),
    ]);
  }
  const key = JSON.stringify(bounds);
  if (previousRanges === key) return;
  previousRanges = key;
  $('seek-buffer').replaceChildren(
    ...bounds.map(([start, end]) => {
      const segment = document.createElement('span');
      segment.style.left = start * 100 + '%';
      segment.style.width = (end - start) * 100 + '%';
      return segment;
    }),
  );
}

function displayTime(position) {
  const duration = Number(seekInput.max);
  const fraction = duration > 0 ? Math.min(1, position / duration) : 0;
  timeline.style.setProperty('--played', fraction * 100 + '%');
  const time = formatTime(position) + ' / ' + formatTime(duration);
  if (time !== $('time').textContent) {
    seekInput.setAttribute('aria-valuetext', time);
    $('time').textContent = time;
  }
}

function updatePosition() {
  if (scrubPointer === undefined) {
    seekInput.value = video.currentTime;
    displayTime(video.currentTime);
  }
}

function animatePosition() {
  animationFrame = undefined;
  updatePosition();
  if (!video.paused && !video.ended && !document.hidden)
    animationFrame = requestAnimationFrame(animatePosition);
}

function updatePlayer() {
  const duration =
    selected.job && !Number.isFinite(video.duration) ? 24 : video.duration;
  seekInput.max = Number.isFinite(duration) ? duration : 0;
  seekInput.disabled = Number(seekInput.max) <= 0;
  updatePosition();
  const paused = video.paused || video.ended;
  $('play').classList.toggle('is-playing', !paused);
  $('play').setAttribute('aria-label', paused ? 'Play' : 'Pause');
  $('hero-play').classList.toggle('hero-out', !paused);
  $('hero-play').disabled = !paused;
  $('mute').setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute');
  $('mute').textContent = video.muted ? '×♪' : '◖))';
  if (!paused && animationFrame === undefined && !document.hidden)
    animationFrame = requestAnimationFrame(animatePosition);
}
for (const event of [
  'play',
  'pause',
  'ended',
  'loadedmetadata',
  'durationchange',
  'volumechange',
  'emptied',
])
  video.addEventListener(event, updatePlayer);
video.addEventListener('timeupdate', () => {
  if (animationFrame === undefined) updatePosition();
});
document.addEventListener('visibilitychange', updatePlayer);
for (const event of [
  'progress',
  'timeupdate',
  'loadedmetadata',
  'durationchange',
  'seeking',
  'seeked',
  'emptied',
])
  video.addEventListener(event, updateBufferedRanges);

function seekPreviewVideo() {
  if (
    seekPreview.hidden ||
    !Number.isFinite(previewVideo.duration) ||
    previewVideo.seeking
  )
    return;
  const time = Math.max(0, Math.min(previewTime, previewVideo.duration - 0.05));
  if (Math.abs(previewVideo.currentTime - time) >= 0.1)
    previewVideo.currentTime = time;
}
previewVideo.addEventListener('loadedmetadata', seekPreviewVideo);
previewVideo.addEventListener('seeked', seekPreviewVideo);

function showSeekPreview(fraction) {
  if (seekInput.disabled) return;
  previewTime = fraction * Number(seekInput.max);
  seekPreview.hidden = false;
  seekPreview.style.setProperty('--preview-left', fraction * 100 + '%');
  $('preview-time').textContent = formatTime(previewTime);
  $('preview-frames').hidden = Boolean(selected.id);
  previewVideo.hidden = !selected.id || selected.audio;
  if (selected.audio) return;
  if (selected.id) {
    if (!previewVideo.hasAttribute('src')) {
      previewVideo.preload = 'metadata';
      previewVideo.src = video.src;
    }
    seekPreviewVideo();
  } else {
    const frame = Math.min(47, Math.floor(previewTime * 2));
    $('preview-frames').style.backgroundPosition =
      ((frame % 8) / 7) * 100 + '% ' + (Math.floor(frame / 8) / 5) * 100 + '%';
  }
}

function previewPointer(event) {
  const { left, width } = timelineTrack.getBoundingClientRect();
  if (width)
    showSeekPreview(Math.max(0, Math.min(1, (event.clientX - left) / width)));
}
seekInput.addEventListener('pointerenter', (event) => {
  if (event.pointerType === 'mouse') previewPointer(event);
});
seekInput.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0 || seekInput.disabled) return;
  scrubPointer = event.pointerId;
  previewPointer(event);
});
seekInput.addEventListener('pointermove', previewPointer);
for (const event of ['pointerleave', 'blur']) {
  seekInput.addEventListener(event, () => {
    if (scrubPointer === undefined) seekPreview.hidden = true;
  });
}
window.addEventListener('pointerup', (event) => {
  if (scrubPointer !== event.pointerId) return;
  scrubPointer = undefined;
  seek(Number(seekInput.value));
  if (event.pointerType !== 'mouse' || !seekInput.matches(':hover'))
    seekPreview.hidden = true;
});
window.addEventListener('pointercancel', (event) => {
  if (scrubPointer !== event.pointerId) return;
  scrubPointer = undefined;
  seekPreview.hidden = true;
  updatePosition();
});

function playerStatus(message) {
  $('player-status').textContent = message;
}
function playerLoading(loading) {
  $('player-loading').hidden = !loading;
  $('screen').classList.toggle('is-loading', loading);
}
video.addEventListener('waiting', () => {
  if (!video.paused) playerLoading(true);
});
for (const event of ['playing', 'pause', 'ended', 'error'])
  video.addEventListener(event, () => playerLoading(false));
async function togglePlay() {
  if (!video.paused) return video.pause();
  try {
    await video.play();
  } catch (e) {
    if (e.name !== 'AbortError') {
      playerLoading(false);
      playerStatus('Playback could not start in this browser.');
    }
  }
}
function seek(time) {
  if (Number.isFinite(video.duration))
    video.currentTime = Math.min(video.duration, Math.max(0, time));
}
$('play').onclick = $('hero-play').onclick = togglePlay;
video.onclick = togglePlay;
$('back').onclick = () => seek(video.currentTime - 10);
$('forward').onclick = () => seek(video.currentTime + 10);
seekInput.oninput = () => {
  const time = Number(seekInput.value);
  displayTime(time);
  if (scrubPointer === undefined) seek(time);
  showSeekPreview(time / Number(seekInput.max));
};
$('mute').onclick = () => {
  video.muted = !video.muted;
};
$('speed').onchange = () => {
  video.playbackRate = Number($('speed').value);
};
$('fit').onclick = () => {
  const fill = $('screen').classList.toggle('fill');
  $('fit').setAttribute('aria-pressed', String(fill));
};
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if ($('screen').requestFullscreen)
      await $('screen').requestFullscreen();
    else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    else playerStatus('Fullscreen is unavailable in this browser.');
  } catch {
    playerStatus('Fullscreen is unavailable in this browser.');
  }
};
document.addEventListener('keydown', (event) => {
  if ($('stream').hidden || !['BODY', 'VIDEO'].includes(event.target.tagName))
    return;
  if (event.code === 'Space') {
    event.preventDefault();
    togglePlay();
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    seek(video.currentTime + (event.key === 'ArrowLeft' ? -10 : 10));
  }
});
video.addEventListener('error', () =>
  playerStatus(
    'This file could not be played. Check your browser’s codec support.',
  ),
);

export function loadVideo(item) {
  selected.job?.abort();
  selected.job = null;
  if (selected.objectUrl) URL.revokeObjectURL(selected.objectUrl);
  selected.objectUrl = null;
  selected.id = item?.id ?? null;
  $('demo-community').hidden = Boolean(item);
  scrubPointer = undefined;
  selected.audio = item?.type === 'audio/mpeg';
  $('audio-art').hidden = !selected.audio;
  playerLoading(false);
  seekPreview.hidden = true;
  if (previewVideo.hasAttribute('src')) {
    previewVideo.removeAttribute('src');
    previewVideo.load();
  }
  video.poster = item ? '' : '/media/poster.jpg';
  video.src = item ? videoUrl(item) : demo;
  video.playbackRate = Number($('speed').value);
  $('clip-title').textContent = item?.name ?? 'Afterlight Ridge';
  $('clip-description').textContent = item
    ? formatBytes(item.size) + ' · ' + categories[item.category]
    : 'Original animated sample · 24 seconds · Silent';
  $('screen-label').textContent = item
    ? categories[item.category].toUpperCase()
    : 'DEMO CLIP';
  $('sample').hidden = !item;
  playerStatus('');
  location.hash = 'stream';
}
$('sample').onclick = () => loadVideo();

function at(target, event, signal) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      target.removeEventListener(event, complete);
      target.removeEventListener('error', fail);
      signal.removeEventListener('abort', cancel);
    };
    const complete = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error('The browser could not decode the adaptive stream.'));
    };
    const cancel = () => {
      cleanup();
      reject(signal.reason);
    };
    if (signal.aborted) return cancel();
    target.addEventListener(event, complete);
    target.addEventListener('error', fail);
    signal.addEventListener('abort', cancel);
  });
}
function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(
      () => {
        signal.removeEventListener('abort', cancel);
        resolve();
      },
      Math.max(0, ms),
    );
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  });
}
async function segmentBytes(path, signal) {
  const response = await fetch('/media/' + path, { signal });
  if (!response.ok) throw new Error('A demo segment is unavailable.');
  return new Uint8Array(await response.arrayBuffer());
}
export async function playProfile(schedule) {
  if (!schedule) return;
  const mime = (variant) => 'video/mp4; codecs="avc1.' + variant.codec + '"';
  if (
    !window.MediaSource ||
    schedule.some((entry) => !MediaSource.isTypeSupported(mime(entry.variant)))
  ) {
    playerStatus(
      'Adaptive playback requires Media Source support for H.264. The comparison and regular player are available.',
    );
    return;
  }
  loadVideo();
  const engine = $('mode').value === 'iq' ? 'StreamIQ' : 'Rate-based baseline';
  const profileLabel = $('profile').selectedOptions[0].text;
  const regionLabel =
    $('region').value !== '0'
      ? ' · ' + $('region').selectedOptions[0].text
      : '';
  const job = new AbortController();
  selected.job = job;
  const { signal } = job;
  const source = new MediaSource();
  const open = at(source, 'sourceopen', signal);
  selected.objectUrl = URL.createObjectURL(source);
  video.src = selected.objectUrl;
  $('sample').hidden = false;
  $('screen-label').textContent = engine;
  $('clip-description').textContent =
    'Profile playback · ' + profileLabel + regionLabel;
  playerStatus('Buffering the first segment…');
  playerLoading(true);
  const play = video.play().catch((e) => {
    if (e.name !== 'AbortError' && !signal.aborted) {
      playerLoading(false);
      playerStatus('Press play to start the buffered stream.');
    }
  });
  try {
    await open;
    const buffer = source.addSourceBuffer(mime(schedule[0].variant));
    source.duration = 24;
    const begun = performance.now();
    let previousCodec = schedule[0].variant.codec;
    for (const entry of schedule) {
      const { variant, index, switched, arrival } = entry;
      const [segment, init] = await Promise.all([
        segmentBytes(variant.name + '-' + index + '.m4s', signal),
        switched ? segmentBytes(variant.name + '-init.mp4', signal) : null,
        delay(begun + arrival * 1000 - performance.now(), signal),
      ]);
      if (variant.codec !== previousCodec) {
        buffer.changeType(mime(variant));
        previousCodec = variant.codec;
      }
      const payload = new Uint8Array((init?.length ?? 0) + segment.length);
      if (init) payload.set(init);
      payload.set(segment, init?.length ?? 0);
      buffer.appendBuffer(payload);
      await at(buffer, 'updateend', signal);
      updateBufferedRanges();
      playerStatus(
        engine +
          ' · ' +
          variant.height +
          'p · buffered segment ' +
          (index + 1) +
          ' of ' +
          schedule.length,
      );
    }
    source.endOfStream();
    await play;
  } catch (e) {
    if (!signal.aborted) {
      playerLoading(false);
      playerStatus(e.message || 'The adaptive stream stopped.');
    }
  }
}

export function pausePlayer() {
  seekPreview.hidden = true;
  video.pause();
}
export function playingItem(id) {
  return selected.id === id;
}
export function setPlaybackSpeed(speed) {
  video.playbackRate = speed;
  const options = Array.from($('speed').options);
  $('speed').selectedIndex = options.findIndex(
    (option) => Number(option.value) === speed,
  );
}

updatePlayer();
