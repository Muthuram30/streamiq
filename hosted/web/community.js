import { $, api, fileAction } from './dom.js';
import { loadVideo, setPlaybackSpeed } from './player.js';

const prefix = '/api/community';
let member = false;
let requestSignIn;
let demo;
let nextPage;
let changingDemo = false;

const jsonRequest = (method, payload) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
});
const demoMessage = (message) => {
  $('demo-message').textContent = message;
};

export function setCommunityAccount(signedIn, openAccount) {
  member = signedIn;
  requestSignIn = openAccount;
  $('profile-guest').hidden = signedIn;
  $('profile-member').hidden = !signedIn;
  if (signedIn)
    Promise.all([loadDemo(), loadPreferences()]).catch((error) =>
      demoMessage(error.message),
    );
}

function renderDemo(state) {
  demo = state;
  $('demo-like').textContent =
    (state.liked ? '♥ Liked · ' : '♡ Like · ') +
    state.likes +
    (state.moreLikes ? '+' : '');
  $('demo-like').setAttribute('aria-pressed', state.liked);
  $('demo-save').textContent = state.saved ? 'Saved' : 'Save';
  $('demo-save').setAttribute('aria-pressed', state.saved);
  $('saved-demo').hidden = !state.saved;
  $('saved-empty').hidden = state.saved;
  const items = state.comments.map((comment) => {
    const item = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = comment.author;
    const date = document.createElement('small');
    date.textContent = new Date(comment.created).toLocaleDateString();
    const body = document.createElement('p');
    body.textContent = comment.text;
    item.append(name, date, body);
    if (comment.own) {
      const remove = fileAction('Remove', () =>
        changeDemo('/comments/' + comment.id, { method: 'DELETE' }),
      );
      remove.className = 'button subtle';
      item.append(remove);
    }
    return item;
  });
  if (!items.length) {
    const item = document.createElement('li');
    item.textContent = 'No comments yet.';
    items.push(item);
  }
  $('demo-comments').replaceChildren(...items);
}

async function loadDemo() {
  renderDemo(await api(prefix + '/demo'));
}

async function memberAction(action) {
  if (!member) return requestSignIn();
  try {
    await action();
  } catch (error) {
    demoMessage(error.message);
  }
}

async function changeDemo(path, options) {
  if (changingDemo) return false;
  changingDemo = true;
  try {
    renderDemo(await api(prefix + '/demo' + path, options));
    demoMessage('');
    return true;
  } catch (error) {
    demoMessage(error.message);
    return false;
  } finally {
    changingDemo = false;
  }
}

$('demo-like').onclick = () =>
  memberAction(async () => {
    if (!demo) await loadDemo();
    await changeDemo('/like', jsonRequest('PUT', { enabled: !demo.liked }));
  });
$('demo-save').onclick = () =>
  memberAction(async () => {
    if (!demo) await loadDemo();
    await changeDemo('/save', jsonRequest('PUT', { enabled: !demo.saved }));
  });
$('demo-comment').onclick = () =>
  memberAction(async () => {
    $('demo-discussion').hidden = false;
    $('comment-text').focus();
    await loadDemo();
  });
$('comment-form').onsubmit = (event) => {
  event.preventDefault();
  memberAction(async () => {
    const text = $('comment-text');
    if (
      await changeDemo('/comments', jsonRequest('POST', { text: text.value }))
    )
      text.value = '';
  });
};
$('demo-share').onclick = () =>
  memberAction(async () => {
    const url = new URL('/#stream', location.href).href;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Afterlight Ridge · StreamIQ', url });
      } catch (error) {
        if (error.name !== 'AbortError') throw error;
      }
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(url);
      demoMessage('Video link copied.');
    } else demoMessage(url);
  });
$('demo-download').onclick = () =>
  memberAction(() => {
    const download = document.createElement('a');
    download.href = prefix + '/demo/download';
    download.download = 'afterlight-ridge.mp4';
    download.click();
  });
$('saved-demo').onclick = () => loadVideo();

async function loadPreferences() {
  const profile = await api(prefix + '/profile');
  $('profile-display-name').value = profile.displayName;
  const supportsSpeed = (option) => Number(option.value) === profile.speed;
  $('profile-speed').selectedIndex = Array.from(
    $('profile-speed').options,
  ).findIndex(supportsSpeed);
  $('profile-discoverable').checked = profile.discoverable;
  setPlaybackSpeed(profile.speed);
}

async function loadMembers(cursor) {
  const result = await api(
    prefix +
      '/members' +
      (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),
  );
  const items = result.members.map((member) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = member.displayName;
    const follow = fileAction(
      member.following ? 'Unfollow' : 'Follow',
      async () => {
        follow.disabled = true;
        try {
          const update = await api(
            prefix + '/members/' + member.id,
            jsonRequest('PUT', { enabled: !member.following }),
          );
          member.following = update.following;
          follow.textContent = member.following ? 'Unfollow' : 'Follow';
          follow.setAttribute(
            'aria-label',
            follow.textContent + ' ' + member.displayName,
          );
          $('members-message').textContent = '';
        } catch (error) {
          $('members-message').textContent = error.message;
        } finally {
          follow.disabled = false;
        }
      },
    );
    follow.className = 'button subtle';
    follow.setAttribute(
      'aria-label',
      (member.following ? 'Unfollow ' : 'Follow ') + member.displayName,
    );
    item.append(name, follow);
    return item;
  });
  if (!cursor) $('member-list').replaceChildren();
  $('member-list').append(...items);
  nextPage = result.next;
  $('members-more').hidden = !nextPage;
  $('members-message').textContent =
    !nextPage && !$('member-list').childElementCount
      ? 'No discoverable members yet.'
      : '';
}

export async function loadProfile() {
  if (!member) return;
  try {
    await Promise.all([loadPreferences(), loadMembers(), loadDemo()]);
  } catch (error) {
    $('profile-message').textContent = error.message;
  }
}
$('members-more').onclick = async () => {
  const button = $('members-more');
  button.disabled = true;
  try {
    await loadMembers(nextPage);
  } catch (error) {
    $('members-message').textContent = error.message;
  } finally {
    button.disabled = false;
  }
};
$('profile-form').onsubmit = async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  try {
    const profile = await api(
      prefix + '/profile',
      jsonRequest('PUT', {
        displayName: $('profile-display-name').value,
        discoverable: $('profile-discoverable').checked,
        speed: Number($('profile-speed').value),
      }),
    );
    setPlaybackSpeed(profile.speed);
    $('profile-message').textContent = 'Settings saved.';
  } catch (error) {
    $('profile-message').textContent = error.message;
  } finally {
    button.disabled = false;
  }
};
