import { $, api, fileAction, formatBytes, videoUrl } from './dom.js';
import { loadVideo, playingItem } from './player.js';
import { categories } from './sources.js';

const library = { items: [], busy: false };
const uploadStatus = (message) => {
  $('upload-message').textContent = message;
};
let member = false;

function renderLibrary() {
  $('capacity').textContent = library.items.length + ' of 3 slots used';
  const search = $('search').value.trim().toLowerCase();
  const filter = $('library-category').value;
  const items = library.items.filter(
    (item) =>
      item.name.toLowerCase().includes(search) &&
      (filter === 'all' || filter === item.category),
  );
  const rows = items.map((item) => {
    const row = document.createElement('tr');
    row.insertCell().textContent = item.name;
    row.insertCell().textContent = categories[item.category];
    row.insertCell().textContent = formatBytes(item.size);
    row.insertCell().textContent = new Date(item.uploaded).toLocaleDateString();
    const download = document.createElement('a');
    download.href = videoUrl(item) + '&download=1';
    download.textContent = 'Download';
    row.insertCell().append(
      fileAction(item.type === 'audio/mpeg' ? 'Listen' : 'Watch', () =>
        loadVideo(item),
      ),
      download,
      fileAction('Remove', () => removeVideo(item)),
    );
    return row;
  });
  if (!rows.length) {
    const row = document.createElement('tr');
    const cell = row.insertCell();
    cell.colSpan = 5;
    cell.textContent =
      search || filter !== 'all'
        ? 'No files match that filter.'
        : 'Your uploads will appear here.';
    rows.push(row);
  }
  $('file-list').replaceChildren(...rows);
}
export async function refreshLibrary() {
  library.items = await api('/api/videos');
  renderLibrary();
}
async function removeVideo(item) {
  if (library.busy || !confirm('Remove “' + item.name + '” from the library?'))
    return;
  library.busy = true;
  try {
    await api(videoUrl(item), { method: 'DELETE' });
    if (playingItem(item.id)) {
      loadVideo();
      location.hash = 'library';
    }
    await refreshLibrary();
    uploadStatus(item.name + ' was removed.');
  } catch (e) {
    uploadStatus(e.message);
  } finally {
    library.busy = false;
  }
}
async function uploadFiles(files) {
  if (!member || !files.length || library.busy) return;
  library.busy = true;
  $('upload-spinner').hidden = false;
  $('drop').setAttribute('aria-busy', 'true');
  let uploaded = 0;
  const issues = [];
  const category = $('upload-category').value;
  try {
    await refreshLibrary();
    for (const file of files) {
      if (library.items.length + uploaded >= 3) {
        issues.push('All three upload slots are full.');
        break;
      }
      let type;
      if (/\.mp4$/i.test(file.name)) type = 'video/mp4';
      if (/\.webm$/i.test(file.name)) type = 'video/webm';
      if (/\.mp3$/i.test(file.name)) type = 'audio/mpeg';
      if (!type || file.size > 25 * 1024 * 1024 || !file.size) {
        issues.push(
          file.name + ' must be a nonempty MP4, WebM or MP3 up to 25 MB.',
        );
        continue;
      }
      uploadStatus('Uploading ' + file.name + '…');
      try {
        await api('/api/videos', {
          method: 'POST',
          headers: {
            'Content-Type': type,
            'X-Video-Name': encodeURIComponent(file.name),
            'X-Media-Category': category,
          },
          body: file,
        });
        uploaded++;
      } catch (e) {
        issues.push(e.message);
      }
    }
    await refreshLibrary();
    uploadStatus(
      [
        uploaded
          ? uploaded + ' file' + (uploaded === 1 ? '' : 's') + ' uploaded.'
          : '',
        ...issues,
      ]
        .filter(Boolean)
        .join(' '),
    );
  } catch (e) {
    uploadStatus(e.message);
  } finally {
    library.busy = false;
    $('files').value = '';
    $('upload-spinner').hidden = true;
    $('drop').removeAttribute('aria-busy');
  }
}
$('files').onchange = (event) => uploadFiles([...event.target.files]);
$('search').oninput = renderLibrary;
$('library-category').onchange = renderLibrary;
const drop = $('drop');
drop.ondragover = (event) => {
  event.preventDefault();
  drop.classList.add('drag');
};
drop.ondragleave = () => drop.classList.remove('drag');
drop.ondrop = (event) => {
  event.preventDefault();
  drop.classList.remove('drag');
  uploadFiles([...event.dataTransfer.files]);
};

export function setLibraryAccount(signedIn) {
  member = signedIn;
  $('library-guest').hidden = signedIn;
  $('library-member').hidden = !signedIn;
}
