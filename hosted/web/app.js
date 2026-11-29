import { $, api } from './dom.js';
import { pausePlayer } from './player.js';
import { categories } from './sources.js';
import { refreshLibrary, setLibraryAccount } from './library.js';
import { closeSource, setSourcesAccount } from './sources-view.js';
import { setCommunityAccount, loadProfile } from './community.js';
import './network-lab.js';

const account = { user: null, providers: [], youtubeSearch: false };
const showLibraryError = (error) => {
  $('upload-message').textContent = error.message;
};

function navigate() {
  const hash = location.hash.slice(1);
  const page = ['library', 'sources', 'profile'].includes(hash)
    ? hash
    : 'stream';
  for (const id of ['stream', 'library', 'sources', 'profile'])
    $(id).hidden = page !== id;
  document.querySelectorAll('[data-page]').forEach((link) => {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (page !== 'stream') {
    pausePlayer();
  }
  if (page !== 'sources') closeSource();
  if (page === 'profile' && account.user) loadProfile();
  if (page === 'library' && account.user)
    refreshLibrary().catch(showLibraryError);
}
window.addEventListener('hashchange', navigate);

for (const select of document.querySelectorAll('[data-categories]')) {
  for (const [value, label] of Object.entries(categories)) {
    if (
      value === 'all' ||
      select.value === value ||
      (value === 'audio' &&
        ['upload-category', 'link-category'].includes(select.id))
    )
      continue;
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
for (const id of [
  'account-button',
  'library-login',
  'sources-login',
  'profile-login',
])
  $(id).onclick = openAccount;
$('guest-button').onclick = continueAsGuest;
$('close-account').onclick = continueAsGuest;
$('account-dialog').addEventListener('cancel', () =>
  sessionStorage.setItem('streamiq-guest', 'yes'),
);

async function loadAccount() {
  try {
    const session = await api('/api/session');
    account.user = session.account;
    account.providers = session.providers;
    account.youtubeSearch = session.youtubeSearch;
  } catch {
    $('account-status').textContent =
      'Account options are temporarily unavailable.';
  }
  const signedIn = Boolean(account.user);
  $('account-button').textContent = signedIn ? 'Account' : 'Guest · Sign in';
  $('sign-in-options').hidden = signedIn;
  $('account-title').textContent = signedIn
    ? 'Your account'
    : 'Welcome to StreamIQ';
  if (signedIn)
    $('account-detail').textContent = 'Signed in as ' + account.user.name;
  $('external-logout').hidden =
    !signedIn || account.user.provider === 'chatgpt';
  $('chatgpt-logout').hidden = !signedIn || account.user.provider !== 'chatgpt';
  $('chatgpt-login').hidden = !account.providers.includes('chatgpt');
  $('profile-link').hidden = !signedIn;
  setLibraryAccount(signedIn);
  setSourcesAccount(signedIn, account.youtubeSearch);
  setCommunityAccount(signedIn, openAccount);
  if (signedIn && location.hash === '#profile') loadProfile();
  const pending = [];
  for (const [provider, name] of [
    ['google', 'Google'],
    ['github', 'GitHub'],
  ]) {
    const login = $(provider + '-login');
    login.hidden = false;
    if (!account.providers.includes(provider)) {
      login.removeAttribute('href');
      login.setAttribute('aria-disabled', 'true');
      pending.push(name);
    }
  }
  if (pending.length)
    $('account-provider-detail').textContent =
      pending.join(' and ') + ' sign-in setup is pending.';
  const url = new URL(location.href);
  if (url.searchParams.has('sign_in')) {
    $('account-status').textContent =
      'Sign-in could not complete. Choose another option or try again.';
    url.searchParams.delete('sign_in');
    history.replaceState(null, '', url);
    openAccount();
  } else if (!signedIn && !sessionStorage.getItem('streamiq-guest'))
    openAccount();
  if (signedIn && location.hash === '#library')
    refreshLibrary().catch(showLibraryError);
}

$('profile-link').onclick = () => $('account-dialog').close();
navigate();
loadAccount();
