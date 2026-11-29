export const $ = (id) => document.getElementById(id);

export function videoUrl(item) {
  return '/api/videos/' + item.id + '?rev=' + encodeURIComponent(item.revision);
}
export const formatBytes = (bytes) =>
  (bytes / 1e6).toFixed(bytes < 1e6 ? 2 : 1) + ' MB';
export async function api(url, options) {
  const response = await fetch(url, options);
  if (response.status === 204) return;
  const data = await response
    .json()
    .catch(() => ({
      error: 'The storage service returned an unexpected response.',
    }));
  if (!response.ok)
    throw new Error(data.error ?? 'The storage request failed.');
  return data;
}
export function fileAction(label, action) {
  const button = document.createElement('button');
  button.textContent = label;
  button.onclick = action;
  return button;
}
