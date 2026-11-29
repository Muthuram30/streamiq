import { $ } from './dom.js';
import {
  compareLadders,
  comparisonColumns,
  equalQualityPayload,
  presets,
} from './benchmark.js';
import { nearestHub, regions } from './regions.js';
import { playProfile } from './player.js';

const benchmarkData = fetch('/media/benchmark.json').then((response) => {
  if (!response.ok) throw new Error('Benchmark data is unavailable.');
  return response.json();
});
let run;
let locationRequest = 0;

async function updateComparison() {
  const baseRtt = Number($('latency').value);
  const regionDelay = Number(
    $('region').selectedOptions[0]?.dataset.delay ?? 0,
  );
  const profile = {
    name: $('profile').value,
    bandwidth: Number($('bandwidth').value),
    rtt: baseRtt + regionDelay,
    variability: Number($('variability').value) / 100,
  };
  $('bw-out').textContent = profile.bandwidth.toFixed(2) + ' Mbps';
  $('rtt-out').textContent = baseRtt + ' ms';
  $('region-rtt').hidden = regionDelay === 0;
  $('region-rtt').textContent =
    `+${regionDelay} ms region delay · ${profile.rtt} ms simulated RTT`;
  $('var-out').textContent = Math.round(profile.variability * 100) + '%';
  try {
    const data = await benchmarkData;
    run = compareLadders(data, profile);
    const matched = equalQualityPayload(data);
    $('matched-quality').textContent = matched
      ? `Fixed renditions at ${matched.target.toFixed(2)} SSIM: ${matched.crfMb.toFixed(3)} MB capped CRF / ${matched.rateMb.toFixed(3)} MB target bitrate (estimated).`
      : 'No shared SSIM range between the measured fixed renditions.';
    const metrics = [
      ['Rebuffering ratio', (result) => (result.ratio * 100).toFixed(1) + '%'],
      ['Startup latency', (result) => result.startup.toFixed(2) + ' s'],
      ['Mean quality', (result) => result.meanQuality.toFixed(2) + ' / 100'],
      ['Video payload', (result) => result.mb.toFixed(3) + ' MB'],
    ];
    $('metrics').replaceChildren(
      ...metrics.map(([label, value]) => {
        const row = document.createElement('tr');
        const heading = document.createElement('th');
        heading.scope = 'row';
        heading.textContent = label;
        row.append(heading);
        for (const { key } of comparisonColumns)
          row.insertCell().textContent = value(run[key]);
        return row;
      }),
    );
  } catch (e) {
    $('player-status').textContent = e.message;
  }
}
$('profile').onchange = () => {
  const values = presets[$('profile').value];
  if (values) {
    $('bandwidth').max = $('profile').value === 'fiveg' ? 50 : 5;
    [$('bandwidth').value, $('latency').value, $('variability').value] = [
      values.bandwidth,
      values.rtt,
      values.variability * 100,
    ];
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
  const finish = (message) => {
    $('find-region').disabled = false;
    status.textContent = message;
  };
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      if (request !== locationRequest) return;
      const region = $('region');
      region.value = nearestHub(coords.latitude, coords.longitude);
      finish('Nearest simulated hub selected. Location stays on this device.');
      updateComparison();
    },
    (error) => {
      if (request === locationRequest)
        finish(
          error.code === 1
            ? 'Location permission was declined. Choose a hub manually.'
            : 'Location could not be determined. Choose a hub manually.',
        );
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
  );
};
for (const id of ['bandwidth', 'latency', 'variability'])
  $(id).oninput = () => {
    $('profile').value = 'custom';
    updateComparison();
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

$('profile-play').onclick = () => playProfile(run?.[$('mode').value]?.schedule);
updateComparison();
