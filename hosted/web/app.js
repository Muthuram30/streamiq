import {simulate} from './benchmark.js';
import {nearestHub, regions} from './regions.js';
import {categories, identifyMedia, readMediaFeed} from './sources.js';

const $ = id => document.getElementById(id);
const video = $('video');
const timeline = $('timeline');
const timelineTrack = $('timeline-track');
const seekInput = $('seek');
const seekPreview = $('seek-preview');
const previewVideo = $('preview-video');
const demo = '/media/sample.mp4';
const library = {items:[], busy:false};
const account = {user:null, providers:[], youtubeSearch:false};
let sourceItems = [];
const presets = {stable:[4,30,15], fiveg:[25,30,25], commute:[.65,120,55], weak:[.18,350,80]};
const selected = {id:null, job:null, objectUrl:null, audio:false};
const benchmarkData = fetch('/media/benchmark.json').then(response => {
  if (!response.ok) throw new Error('Benchmark data is unavailable.');
  return response.json();
});
let run;
let previewTime = 0;
let scrubPointer;
let animationFrame;
let previousRanges;
let locationRequest = 0;

function navigate() {
  const hash = location.hash.slice(1);
  const page = ['library','sources'].includes(hash) ? hash : 'stream';
  for (const id of ['stream','library','sources']) $(id).hidden = page !== id;
  document.querySelectorAll('[data-page]').forEach(link => {
    if (link.dataset.page === page) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  if (page !== 'stream') {
    seekPreview.hidden = true;
    video.pause();
  }
  if (page !== 'sources') closeSource();
  if (page === 'library' && account.user) refreshLibrary().catch(e=>uploadStatus(e.message));
}
window.addEventListener('hashchange', navigate);

const formatTime = seconds => {
  seconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(seconds / 60);
  const remainder = String(seconds % 60).padStart(2,'0');
  return minutes < 60 ? minutes+':'+remainder
    : Math.floor(minutes / 60)+':'+String(minutes % 60).padStart(2,'0')+':'+remainder;
};

function updateBufferedRanges() {
  const duration = Number(seekInput.max);
  const ranges = video.buffered;
  const bounds = [];
  for (let i = 0; duration > 0 && i < ranges.length; i++) {
    bounds.push([Math.min(1, ranges.start(i) / duration), Math.min(1, ranges.end(i) / duration)]);
  }
  const key = JSON.stringify(bounds);
  if (previousRanges === key) return;
  previousRanges = key;
  $('seek-buffer').replaceChildren(...bounds.map(([start,end]) => {
    const segment = document.createElement('span');
    segment.style.left = start * 100 + '%';
    segment.style.width = (end - start) * 100 + '%';
    return segment;
  }));
}

function displayTime(position) {
  const time = formatTime(position)+' / '+formatTime(Number(seekInput.max));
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
  if (!video.paused && !video.ended && !document.hidden) animationFrame = requestAnimationFrame(animatePosition);
}

function updatePlayer() {
  const duration = selected.job && !Number.isFinite(video.duration) ? 24 : video.duration;
  seekInput.max = Number.isFinite(duration) ? duration : 0;
  seekInput.disabled = Number(seekInput.max) <= 0;
  updatePosition();
  const paused = video.paused || video.ended;
  $('play').classList.toggle('is-playing', !paused);
  $('play').setAttribute('aria-label', paused ? 'Play' : 'Pause');
  $('hero-play').classList.toggle('hero-out', !paused);
  $('hero-play').disabled = !paused;
  $('mute').setAttribute('aria-label',video.muted ? 'Unmute' : 'Mute');
  $('mute').textContent = video.muted ? '×♪' : '◖))';
  if (!paused && animationFrame === undefined && !document.hidden) animationFrame = requestAnimationFrame(animatePosition);
}
for (const event of ['play','pause','ended','loadedmetadata','durationchange','volumechange','emptied'])
  video.addEventListener(event,updatePlayer);
video.addEventListener('timeupdate', () => { if (animationFrame === undefined) updatePosition(); });
document.addEventListener('visibilitychange', updatePlayer);
for (const event of ['progress','timeupdate','loadedmetadata','durationchange','seeking','seeked','emptied'])
  video.addEventListener(event,updateBufferedRanges);

function seekPreviewVideo() {
  if (seekPreview.hidden || !Number.isFinite(previewVideo.duration) || previewVideo.seeking) return;
  const time = Math.max(0, Math.min(previewTime, previewVideo.duration - .05));
  if (Math.abs(previewVideo.currentTime - time) >= .1) previewVideo.currentTime = time;
}
previewVideo.addEventListener('loadedmetadata',seekPreviewVideo);
previewVideo.addEventListener('seeked',seekPreviewVideo);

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
    $('preview-frames').style.backgroundPosition = (frame % 8) / 7 * 100 + '% ' + Math.floor(frame / 8) / 5 * 100 + '%';
  }
}

function previewPointer(event) {
  const {left,width} = timelineTrack.getBoundingClientRect();
  if (width) showSeekPreview(Math.max(0, Math.min(1, (event.clientX - left) / width)));
}
seekInput.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') previewPointer(event); });
seekInput.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || seekInput.disabled) return;
  scrubPointer = event.pointerId;
  previewPointer(event);
});
seekInput.addEventListener('pointermove',previewPointer);
for (const event of ['pointerleave','blur']) {
  seekInput.addEventListener(event, () => { if (scrubPointer === undefined) seekPreview.hidden = true; });
}
window.addEventListener('pointerup', event => {
  if (scrubPointer !== event.pointerId) return;
  scrubPointer = undefined;
  seek(Number(seekInput.value));
  if (event.pointerType !== 'mouse' || !seekInput.matches(':hover')) seekPreview.hidden = true;
});
window.addEventListener('pointercancel', event => {
  if (scrubPointer !== event.pointerId) return;
  scrubPointer = undefined;
  seekPreview.hidden = true;
  updatePosition();
});

function playerStatus(message) { $('player-status').textContent = message; }
function playerLoading(loading) {
  $('player-loading').hidden = !loading;
  $('screen').classList.toggle('is-loading', loading);
}
video.addEventListener('waiting', () => { if (!video.paused) playerLoading(true); });
for (const event of ['playing','pause','ended','error']) video.addEventListener(event, () => playerLoading(false));
async function togglePlay() {
  if (!video.paused) return video.pause();
  try { await video.play(); }
  catch (e) {
    if (e.name !== 'AbortError') {
      playerLoading(false);
      playerStatus('Playback could not start in this browser.');
    }
  }
}
function seek(time) {
  if (Number.isFinite(video.duration)) video.currentTime = Math.min(video.duration,Math.max(0,time));
}
$('play').onclick = $('hero-play').onclick = togglePlay;
video.onclick = togglePlay;
$('back').onclick = () => seek(video.currentTime-10);
$('forward').onclick = () => seek(video.currentTime+10);
seekInput.oninput = () => {
  const time = Number(seekInput.value);
  displayTime(time);
  if (scrubPointer === undefined) seek(time);
  showSeekPreview(time / Number(seekInput.max));
};
$('mute').onclick = () => { video.muted = !video.muted; };
$('speed').onchange = () => { video.playbackRate = Number($('speed').value); };
$('fit').onclick = () => {
  const fill = $('screen').classList.toggle('fill');
  $('fit').setAttribute('aria-pressed',String(fill));
};
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if ($('screen').requestFullscreen) await $('screen').requestFullscreen();
    else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    else playerStatus('Fullscreen is unavailable in this browser.');
  } catch { playerStatus('Fullscreen is unavailable in this browser.'); }
};
document.addEventListener('keydown', event => {
  if ($('stream').hidden || !['BODY','VIDEO'].includes(event.target.tagName)) return;
  if (event.code === 'Space') { event.preventDefault(); togglePlay(); }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    seek(video.currentTime + (event.key === 'ArrowLeft' ? -10 : 10));
  }
});
video.addEventListener('error', () => playerStatus('This file could not be played. Check your browser’s codec support.'));

function loadVideo(item) {
  selected.job?.abort();
  selected.job = null;
  if (selected.objectUrl) URL.revokeObjectURL(selected.objectUrl);
  selected.objectUrl = null;
  selected.id = item?.id ?? null;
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
  $('clip-description').textContent = item ? formatBytes(item.size)+' · '+categories[item.category] : 'Original animated sample · 24 seconds · Silent';
  $('screen-label').textContent = item ? categories[item.category].toUpperCase() : 'DEMO CLIP';
  $('sample').hidden = !item;
  playerStatus('');
  location.hash = 'stream';
}
$('sample').onclick = () => loadVideo();

async function updateComparison() {
  const baseRtt = Number($('latency').value);
  const regionDelay = Number($('region').selectedOptions[0]?.dataset.delay ?? 0);
  const profile = {name:$('profile').value,bandwidth:Number($('bandwidth').value),
    rtt:baseRtt + regionDelay,variability:Number($('variability').value)/100};
  $('bw-out').textContent = profile.bandwidth.toFixed(2)+' Mbps';
  $('rtt-out').textContent = baseRtt+' ms';
  $('region-rtt').hidden = regionDelay === 0;
  $('region-rtt').textContent = `+${regionDelay} ms region delay · ${profile.rtt} ms simulated RTT`;
  $('var-out').textContent = Math.round(profile.variability*100)+'%';
  try {
    const data = await benchmarkData;
    run = {iq:simulate(data.iq,'iq',profile),hls:simulate(data.hls,'hls',profile)};
    const metrics = [
      ['Perceptual quality per MB', result=>result.efficiency.toFixed(1)+' SSIM pts/MB'],
      ['Rebuffering ratio', result=>(result.ratio*100).toFixed(1)+'%'],
      ['Startup latency', result=>result.startup.toFixed(2)+' s'],
      ['Mean quality', result=>result.meanQuality.toFixed(2)+' / 100'],
      ['Video payload', result=>result.mb.toFixed(3)+' MB']
    ];
    $('metrics').replaceChildren(...metrics.map(([label,value])=>{
      const row = document.createElement('tr');
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = label;
      row.append(heading);
      for (const engine of ['iq','hls']) row.insertCell().textContent = value(run[engine]);
      return row;
    }));
  } catch (e) { playerStatus(e.message); }
}
$('profile').onchange = () => {
  const values = presets[$('profile').value];
  if (values) {
    $('bandwidth').max = $('profile').value === 'fiveg' ? 50 : 5;
    [$('bandwidth').value,$('latency').value,$('variability').value] = values;
  }
  updateComparison();
};
$('region').onchange = () => {
  locationRequest++;
  $('find-region').disabled = false;
  $('region-location').textContent = 'Location stays on this device.';
  updateComparison();
};
$('find-region').onclick = () => {
  const status = $('region-location');
  if (!navigator.geolocation) {
    status.textContent = 'Location is unavailable. Choose a hub manually.';
    return;
  }
  const request = ++locationRequest;
  $('find-region').disabled = true;
  status.textContent = 'Waiting for your browser’s location permission…';
  const finish = message => {
    $('find-region').disabled = false;
    status.textContent = message;
  };
  navigator.geolocation.getCurrentPosition(({coords}) => {
    if (request !== locationRequest) return;
    const region = $('region');
    region.value = nearestHub(coords.latitude, coords.longitude);
    finish('Nearest simulated hub selected. Location stays on this device.');
    updateComparison();
  }, error => {
    if (request === locationRequest) finish(error.code === 1
      ? 'Location permission was declined. Choose a hub manually.'
      : 'Location could not be determined. Choose a hub manually.');
  }, {enableHighAccuracy:false, timeout:10000, maximumAge:300000});
};
for (const id of ['bandwidth','latency','variability']) $(id).oninput = () => {
  $('profile').value = 'custom';
  updateComparison();
};

function at(target, event, signal) {
  return new Promise((resolve,reject)=>{
    const cleanup = () => {
      target.removeEventListener(event, complete);
      target.removeEventListener('error', fail);
      signal.removeEventListener('abort', cancel);
    };
    const complete = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error('The browser could not decode the adaptive stream.')); };
    const cancel = () => { cleanup(); reject(signal.reason); };
    if (signal.aborted) return cancel();
    target.addEventListener(event,complete);
    target.addEventListener('error',fail);
    signal.addEventListener('abort',cancel);
  });
}
function delay(ms,signal) {
  return new Promise((resolve,reject)=>{
    const cancel = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(()=>{
      signal.removeEventListener('abort',cancel);
      resolve();
    }, Math.max(0,ms));
    if (signal.aborted) cancel();
    else signal.addEventListener('abort',cancel,{once:true});
  });
}
async function segmentBytes(path,signal) {
  const response = await fetch('/media/'+path,{signal});
  if (!response.ok) throw new Error('A demo segment is unavailable.');
  return new Uint8Array(await response.arrayBuffer());
}
async function playProfile() {
  const schedule = run?.[$('mode').value].schedule;
  if (!schedule) return;
  const mime = variant => 'video/mp4; codecs="avc1.'+variant.codec+'"';
  if (!window.MediaSource || schedule.some(entry=>!MediaSource.isTypeSupported(mime(entry.variant)))) {
    playerStatus('Adaptive playback requires Media Source support for H.264. The comparison and regular player are available.');
    return;
  }
  loadVideo();
  const engine = $('mode').value === 'iq' ? 'StreamIQ' : 'HLS baseline';
  const profileLabel = $('profile').selectedOptions[0].text;
  const regionLabel = $('region').value !== '0' ? ' · '+$('region').selectedOptions[0].text : '';
  const job = new AbortController();
  selected.job = job;
  const {signal} = job;
  const source = new MediaSource();
  const open = at(source,'sourceopen',signal);
  selected.objectUrl = URL.createObjectURL(source);
  video.src = selected.objectUrl;
  $('sample').hidden = false;
  $('screen-label').textContent = engine;
  $('clip-description').textContent = 'Profile playback · '+profileLabel+regionLabel;
  playerStatus('Buffering the first segment…');
  playerLoading(true);
  const play = video.play().catch(e=>{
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
      const {variant,index,switched,arrival} = entry;
      const [segment, init] = await Promise.all([
        segmentBytes(variant.name+'-'+index+'.m4s',signal),
        switched ? segmentBytes(variant.name+'-init.mp4',signal) : null,
        delay(begun+arrival*1000-performance.now(),signal)
      ]);
      if (variant.codec !== previousCodec) {
        buffer.changeType(mime(variant));
        previousCodec = variant.codec;
      }
      const payload = new Uint8Array((init?.length ?? 0)+segment.length);
      if (init) payload.set(init);
      payload.set(segment,init?.length ?? 0);
      buffer.appendBuffer(payload);
      await at(buffer,'updateend',signal);
      updateBufferedRanges();
      playerStatus(engine+' · '+variant.height+'p · buffered segment '+(index+1)+' of '+schedule.length);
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
$('profile-play').onclick = playProfile;

function videoUrl(item) { return '/api/videos/'+item.id+'?rev='+encodeURIComponent(item.revision); }
const formatBytes = bytes => (bytes/1e6).toFixed(bytes < 1e6 ? 2 : 1)+' MB';
const uploadStatus = message => { $('upload-message').textContent = message; };
async function api(url, options) {
  const response = await fetch(url,options);
  if (response.status === 204) return;
  const data = await response.json().catch(()=>({error:'The storage service returned an unexpected response.'}));
  if (!response.ok) throw new Error(data.error ?? 'The storage request failed.');
  return data;
}
function fileAction(label, action) {
  const button = document.createElement('button');
  button.textContent = label;
  button.onclick = action;
  return button;
}
function renderLibrary() {
  $('capacity').textContent = library.items.length+' of 3 slots used';
  const search = $('search').value.trim().toLowerCase();
  const filter = $('library-category').value;
  const items = library.items.filter(item=>item.name.toLowerCase().includes(search) && (filter === 'all' || filter === item.category));
  const rows = items.map(item=>{
    const row = document.createElement('tr');
    row.insertCell().textContent = item.name;
    row.insertCell().textContent = categories[item.category];
    row.insertCell().textContent = formatBytes(item.size);
    row.insertCell().textContent = new Date(item.uploaded).toLocaleDateString();
    const download = document.createElement('a');
    download.href = videoUrl(item)+'&download=1';
    download.textContent = 'Download';
    row.insertCell().append(fileAction(item.type === 'audio/mpeg' ? 'Listen' : 'Watch',()=>loadVideo(item)),download,
      fileAction('Remove',()=>removeVideo(item)));
    return row;
  });
  if (!rows.length) {
    const row = document.createElement('tr');
    const cell = row.insertCell();
    cell.colSpan = 5;
    cell.textContent = search || filter !== 'all' ? 'No files match that filter.' : 'Your uploads will appear here.';
    rows.push(row);
  }
  $('file-list').replaceChildren(...rows);
}
async function refreshLibrary() {
  library.items = await api('/api/videos');
  renderLibrary();
}
async function removeVideo(item) {
  if (library.busy || !confirm('Remove “'+item.name+'” from the library?')) return;
  library.busy = true;
  try {
    await api(videoUrl(item),{method:'DELETE'});
    if (selected.id === item.id) {
      loadVideo();
      location.hash = 'library';
    }
    await refreshLibrary();
    uploadStatus(item.name+' was removed.');
  } catch (e) { uploadStatus(e.message); }
  finally { library.busy = false; }
}
async function uploadFiles(files) {
  if (!account.user || !files.length || library.busy) return;
  library.busy = true;
  $('upload-spinner').hidden = false;
  $('drop').setAttribute('aria-busy', 'true');
  let uploaded = 0;
  const issues = [];
  const category = $('upload-category').value;
  try {
    await refreshLibrary();
    for (const file of files) {
      if (library.items.length+uploaded >= 3) {
        issues.push('All three upload slots are full.');
        break;
      }
      let type;
      if (/\.mp4$/i.test(file.name)) type = 'video/mp4';
      if (/\.webm$/i.test(file.name)) type = 'video/webm';
      if (/\.mp3$/i.test(file.name)) type = 'audio/mpeg';
      if (!type || file.size > 25*1024*1024 || !file.size) {
        issues.push(file.name+' must be a nonempty MP4, WebM or MP3 up to 25 MB.');
        continue;
      }
      uploadStatus('Uploading '+file.name+'…');
      try {
        await api('/api/videos',{method:'POST',headers:{'Content-Type':type,'X-Video-Name':encodeURIComponent(file.name),
          'X-Media-Category':category},body:file});
        uploaded++;
      } catch (e) { issues.push(e.message); }
    }
    await refreshLibrary();
    uploadStatus([uploaded ? uploaded+' file'+(uploaded===1?'':'s')+' uploaded.' : '',...issues].filter(Boolean).join(' '));
  } catch (e) { uploadStatus(e.message); }
  finally {
    library.busy = false;
    $('files').value = '';
    $('upload-spinner').hidden = true;
    $('drop').removeAttribute('aria-busy');
  }
}
$('files').onchange = event=>uploadFiles([...event.target.files]);
$('search').oninput = renderLibrary;
$('library-category').onchange = renderLibrary;
const drop = $('drop');
drop.ondragover = event=>{event.preventDefault();drop.classList.add('drag');};
drop.ondragleave = ()=>drop.classList.remove('drag');
drop.ondrop = event=>{
  event.preventDefault();
  drop.classList.remove('drag');
  uploadFiles([...event.dataTransfer.files]);
};

for (const [label, hubs] of Object.entries(regions)) {
  const group = document.createElement('optgroup');
  group.label = label;
  for (const [code, city, delay] of hubs) {
    const option = new Option(city, code);
    option.dataset.delay = delay;
    group.append(option);
  }
  $('region').append(group);
}

for (const select of document.querySelectorAll('[data-categories]')) {
  for (const [value, label] of Object.entries(categories)) {
    if (value === 'all' || select.value === value || (value === 'audio' && ['upload-category','link-category'].includes(select.id))) continue;
    select.append(new Option(label, value));
  }
}

function openAccount() {
  if (!$('account-dialog').open) $('account-dialog').showModal();
}
function continueAsGuest() {
  sessionStorage.setItem('streamiq-guest', 'yes');
  $('account-dialog').close();
}
for (const id of ['account-button','library-login','sources-login']) $(id).onclick = openAccount;
$('guest-button').onclick = continueAsGuest;
$('close-account').onclick = continueAsGuest;
$('account-dialog').addEventListener('cancel', () => sessionStorage.setItem('streamiq-guest', 'yes'));

async function loadAccount() {
  try {
    const session = await api('/api/session');
    account.user = session.account;
    account.providers = session.providers;
    account.youtubeSearch = session.youtubeSearch;
  } catch {
    $('account-status').textContent = 'Account options are temporarily unavailable.';
  }
  const signedIn = Boolean(account.user);
  $('account-button').textContent = signedIn ? 'Account' : 'Guest · Sign in';
  $('sign-in-options').hidden = signedIn;
  $('account-title').textContent = signedIn ? 'Your account' : 'Welcome to StreamIQ';
  if (signedIn) $('account-detail').textContent = 'Signed in as ' + account.user.name;
  $('library-guest').hidden = signedIn;
  $('library-member').hidden = !signedIn;
  $('sources-guest').hidden = signedIn;
  $('sources-member').hidden = !signedIn;
  $('external-logout').hidden = !signedIn || account.user.provider === 'chatgpt';
  $('chatgpt-logout').hidden = !signedIn || account.user.provider !== 'chatgpt';
  $('youtube-search').disabled = !account.youtubeSearch;
  $('youtube-availability').hidden = account.youtubeSearch;
  const pending = [];
  for (const [provider, name] of [['google','Google'], ['github','GitHub']]) {
    const login = $(provider + '-login');
    login.hidden = false;
    if (!account.providers.includes(provider)) {
      login.removeAttribute('href');
      login.setAttribute('aria-disabled', 'true');
      pending.push(name);
    }
  }
  if (pending.length) $('account-provider-detail').textContent = pending.join(' and ') + ' sign-in setup is pending.';
  const url = new URL(location.href);
  if (url.searchParams.has('sign_in')) {
    $('account-status').textContent = 'Sign-in could not complete. Choose another option or try again.';
    url.searchParams.delete('sign_in');
    history.replaceState(null, '', url);
    openAccount();
  } else if (!signedIn && !sessionStorage.getItem('streamiq-guest')) openAccount();
  if (signedIn && location.hash === '#library') refreshLibrary().catch(e => uploadStatus(e.message));
}

function closeSource() {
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
  $('source-category-label').textContent = categories[item.category] + ' · ' + item.provider;
  $('source-open').href = item.url;
  $('source-open').textContent = item.provider === 'Netflix' ? 'Open in Netflix' : 'Open original link';
  if (item.embed) {
    const frame = document.createElement('iframe');
    frame.title = item.title || item.provider + ' video';
    frame.allow = 'encrypted-media; fullscreen; picture-in-picture';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    $('source-loading').hidden = false;
    frame.addEventListener('load', () => { if (frame.isConnected) $('source-loading').hidden = true; });
    frame.src = item.embed;
    content.append(frame);
  } else if (item.media) {
    const player = document.createElement(item.category === 'audio' ? 'audio' : 'video');
    player.controls = true;
    player.playsInline = true;
    player.preload = 'metadata';
    player.title = item.title || item.provider;
    player.addEventListener('error', () => {
      $('source-status').textContent = 'Your browser could not play this format. Try the original link.';
    });
    player.src = item.media;
    content.append(player);
  } else {
    const note = document.createElement('p');
    note.textContent = 'Watch this title on Netflix.';
    content.append(note);
  }
  $('source-player').scrollIntoView({block:'nearest'});
}

function renderSources() {
  const filter = $('source-category').value;
  const items = sourceItems.filter(item => filter === 'all' || filter === item.category);
  const rows = items.map(item => {
    const row = document.createElement('li');
    const title = document.createElement('span');
    title.textContent = item.title || item.provider;
    const meta = document.createElement('small');
    meta.textContent = item.provider + ' · ' + categories[item.category];
    const button = fileAction(item.provider === 'Netflix' ? 'Open details' : 'Play', () => showSource(item));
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
$('link-form').onsubmit = event => {
  event.preventDefault();
  try {
    const item = identifyMedia($('media-link').value, location.hostname);
    const category = $('link-category').value;
    if (category !== 'auto' && item.category !== 'audio') item.category = category;
    $('source-status').textContent = '';
    showSource(item);
  } catch (e) { $('source-status').textContent = e.message; }
};
function loadSources(form, button, pendingText, request) {
  $(form).onsubmit = async event => {
    event.preventDefault();
    if (!account.user || $(button).disabled) return;
    $(button).disabled = true;
    $(form).setAttribute('aria-busy','true');
    $('source-status').textContent = pendingText;
    try {
      sourceItems = await request();
      $('source-category').value = 'all';
      renderSources();
      $('source-status').textContent = sourceItems.length ? '' : 'No playable media was returned.';
    } catch (e) {
      $('source-status').textContent = e.message || 'Unable to connect to the source.';
    } finally {
      $(form).removeAttribute('aria-busy');
      $(button).disabled = false;
    }
  };
}
loadSources('feed-form', 'feed-connect', 'Connecting to the media feed…',
  () => readMediaFeed($('feed-url').value, location.hostname));
loadSources('youtube-form', 'youtube-search', 'Searching YouTube…', async () => {
  const {items} = await api('/api/youtube/search', {method:'POST', body:$('youtube-query').value});
  return items.map(item => ({...identifyMedia(item.url, location.hostname), title:item.title}));
});

navigate();
updateComparison();
updatePlayer();
loadAccount();
