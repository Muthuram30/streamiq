const $ = id => document.getElementById(id);
const connection = navigator.connection;
let running = false;
let timer;

function updateEstimate() {
  const rate = connection?.downlink;
  $('connection-estimate').textContent = Number.isFinite(rate) ? `${rate.toFixed(2)} Mbps` : 'Unavailable';
  $('connection-estimate').title = 'Browser-reported downlink estimate';
}

async function measure() {
  if (running || document.hidden) return;
  running = true;
  $('speed-check').disabled = true;
  $('speed-reading').textContent = 'Measuring…';
  const started = performance.now();
  try {
    const response = await fetch('/api/network-sample', {cache:'no-store', signal:AbortSignal.timeout(8000)});
    if (!response.ok) throw new Error('Probe unavailable');
    const firstByteMs = performance.now() - started;
    const bytes = (await response.arrayBuffer()).byteLength;
    const seconds = Math.max(.001, (performance.now() - started) / 1000);
    $('speed-reading').textContent = `${(bytes * 8 / seconds / 1e6).toFixed(2)} Mbps`;
    const edge = response.headers.get('X-StreamIQ-Edge');
    $('speed-detail').textContent = `${Math.round(firstByteMs)} ms to response headers${edge ? ' · Edge ' + edge : ''}`;
  } catch {
    $('speed-reading').textContent = 'Unavailable';
    $('speed-detail').textContent = 'Try the connection check again.';
  } finally {
    running = false;
    $('speed-check').disabled = false;
  }
}

$('speed-check').onclick = measure;
$('speed-live').onchange = event => {
  clearInterval(timer);
  if (event.target.checked) {
    measure();
    timer = setInterval(measure, 15000);
  }
};
connection?.addEventListener('change', updateEstimate);
updateEstimate();
