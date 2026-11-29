import { readFile } from 'node:fs/promises';
import {
  compareLadders,
  comparisonColumns,
  equalQualityPayload,
  presets,
} from './web/benchmark.js';

const paths = process.argv.slice(2);
if (!paths.length) {
  console.error(
    'Usage: node benchmark-report.mjs measurements.json [more-measurements.json]',
  );
  process.exit(1);
}
const inputs = await Promise.all(
  paths.map(async (path) => JSON.parse(await readFile(path, 'utf8'))),
);
const clips = inputs.flat();
const profiles = {
  ...presets,
  custom: {
    label: 'Custom example',
    bandwidth: 0.35,
    rtt: 210,
    variability: 0.35,
  },
};
const labels = [
  'Buffer-aware / CRF',
  'Rate-based / CRF',
  'Buffer-aware / target bitrate',
  'Rate-based / target bitrate',
];

function cell({ mb, meanQuality, meanVmaf, startup, ratio }) {
  const vmaf = meanVmaf === null ? '' : ` / ${meanVmaf.toFixed(2)} VMAF`;
  return `${mb.toFixed(3)} MB / ${meanQuality.toFixed(2)} SSIM${vmaf} / ${startup.toFixed(2)} s / ${(ratio * 100).toFixed(1)}%`;
}

console.log('| Clip | Profile | ' + labels.join(' | ') + ' |');
console.log('| --- | --- | ' + labels.map(() => '---').join(' | ') + ' |');
for (const clip of clips) {
  for (const [name, settings] of Object.entries(profiles)) {
    const results = compareLadders(
      clip.ladders,
      { name, ...settings },
      clip.segmentSeconds,
    );
    console.log(
      `| ${clip.clip} | ${settings.label} | ${comparisonColumns.map(({ key }) => cell(results[key])).join(' | ')} |`,
    );
  }
}

console.log(
  '\n| Clip | Common SSIM target (0–100) | Capped CRF bytes (MB) | Target-bitrate bytes (MB) |',
);
console.log('| --- | ---: | ---: | ---: |');
for (const { clip, ladders } of clips) {
  const estimate = equalQualityPayload(ladders);
  console.log(
    estimate
      ? `| ${clip} | ${estimate.target.toFixed(2)} | ${estimate.crfMb.toFixed(3)} | ${estimate.rateMb.toFixed(3)} |`
      : `| ${clip} | No measured overlap | — | — |`,
  );
}
