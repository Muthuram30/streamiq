export const segmentSeconds = 4;
export const presets = {
  stable: { bandwidth: 4, rtt: 30, variability: 0.15, label: 'Stable Wi-Fi' },
  fiveg: { bandwidth: 25, rtt: 30, variability: 0.25, label: '5G' },
  commute: {
    bandwidth: 0.65,
    rtt: 120,
    variability: 0.55,
    label: 'Variable 4G',
  },
  weak: {
    bandwidth: 0.18,
    rtt: 350,
    variability: 0.8,
    label: 'Constrained 3G',
  },
};
export const comparisonColumns = [
  { key: 'iq', selector: 'iq', ladder: 'iq' },
  { key: 'rateOnCrf', selector: 'hls', ladder: 'iq' },
  { key: 'iqOnRate', selector: 'iq', ladder: 'hls' },
  { key: 'hls', selector: 'hls', ladder: 'hls' },
];
const profileShapes = {
  stable: [0.97, 1.06, 0.94, 1.02, 1, 1.01],
  fiveg: [1, 0.82, 1.16, 0.68, 0.94, 1.2],
  commute: [1, 0.42, 0.14, 0.21, 0.78, 1.65, 1.18, 0.64],
  weak: [0.83, 0.39, 0.15, 0.35, 0.69, 1.3, 0.48, 1],
  custom: [1, 0.42, 0.14, 0.21, 0.78, 1.65, 1.18, 0.64],
};

export function networkRate(time, profile) {
  const shape = profileShapes[profile.name];
  const bin = shape[Math.floor(time / 2) % shape.length];
  return (profile.bandwidth * 1e6 * (1 + (bin - 1) * profile.variability)) / 8;
}

function transfer(start, bytes, profile) {
  let time = start + profile.rtt / 1000;
  while (bytes > 0) {
    const boundary = (Math.floor(time / 2) + 1) * 2;
    const rate = networkRate(time, profile);
    const room = (boundary - time) * rate;
    if (bytes <= room) return time + bytes / rate;
    bytes -= room;
    time = boundary;
  }
  return time;
}

function choose(variants, engine, index, estimate, buffer) {
  if (index === 0) return variants[0];
  if (engine === 'hls') {
    return (
      variants.findLast(
        (variant) => (variant.rate * 1000) / 8 <= estimate * 0.8,
      ) ?? variants[0]
    );
  }
  const budget = Math.min(6, Math.max(2, buffer * 0.85)) * estimate;
  const eligible = variants.filter(
    (variant) => variant.segments[index].bytes + variant.initBytes <= budget,
  );
  const best = eligible.at(-1);
  return (
    eligible.find(
      (variant) =>
        best.segments[index].quality - variant.segments[index].quality <= 0.55,
    ) ?? variants[0]
  );
}

export function simulate(variants, engine, profile, duration = segmentSeconds) {
  let wall = 0;
  let startup = 0;
  let stalled = 0;
  let buffer = 0;
  let estimate = networkRate(0, profile);
  let bytes = 0;
  let quality = 0;
  let vmaf = 0;
  let scoredVmaf = 0;
  let previous;
  const schedule = [];
  for (let index = 0; index < variants[0].segments.length; index++) {
    const variant = choose(variants, engine, index, estimate, buffer);
    const segment = variant.segments[index];
    const switched = previous !== variant;
    const start = wall;
    if (switched) wall = transfer(wall, variant.initBytes, profile);
    const segmentStart = wall;
    wall = transfer(wall, segment.bytes, profile);
    const throughput =
      segment.bytes / Math.max(0.001, wall - segmentStart - profile.rtt / 1000);
    estimate = estimate * 0.25 + throughput * 0.75;
    if (index === 0) startup = wall;
    else stalled += Math.max(0, wall - start - buffer);
    buffer = Math.max(0, buffer - (wall - start)) + duration;
    bytes += segment.bytes + (switched ? variant.initBytes : 0);
    quality += segment.quality;
    if (Number.isFinite(segment.vmaf)) {
      vmaf += segment.vmaf;
      scoredVmaf++;
    }
    schedule.push({ variant, index, switched, arrival: wall });
    previous = variant;
  }
  const meanQuality = quality / schedule.length;
  return {
    schedule,
    startup,
    stalled,
    mb: bytes / 1e6,
    meanQuality,
    meanVmaf: scoredVmaf === schedule.length ? vmaf / scoredVmaf : null,
    ratio: stalled / (schedule.length * duration + stalled),
  };
}

export function compareLadders(ladders, profile, duration = segmentSeconds) {
  return Object.fromEntries(
    comparisonColumns.map(({ key, selector, ladder }) => [
      key,
      simulate(ladders[ladder], selector, profile, duration),
    ]),
  );
}

function qualityFrontier(variants) {
  const points = variants
    .map((variant) => ({
      quality:
        variant.segments.reduce((sum, segment) => sum + segment.quality, 0) /
        variant.segments.length,
      mb:
        (variant.initBytes +
          variant.segments.reduce((sum, segment) => sum + segment.bytes, 0)) /
        1e6,
    }))
    .sort((a, b) => a.mb - b.mb || b.quality - a.quality);
  const frontier = [];
  for (const point of points) {
    const previous = frontier.at(-1);
    if (
      !previous ||
      (point.mb > previous.mb && point.quality > previous.quality)
    )
      frontier.push(point);
  }
  return frontier;
}

function mbAtQuality(points, quality) {
  const index = points.findIndex((point) => point.quality >= quality);
  const upper = points[index];
  if (index === 0 || upper.quality === quality) return upper.mb;
  const lower = points[index - 1];
  const fraction = (quality - lower.quality) / (upper.quality - lower.quality);
  return lower.mb + (upper.mb - lower.mb) * fraction;
}

// Fixed-rendition encoding comparison. Interpolate within the measured overlap only.
export function equalQualityPayload(ladders) {
  const crf = qualityFrontier(ladders.iq);
  const rate = qualityFrontier(ladders.hls);
  const target = Math.min(crf.at(-1).quality, rate.at(-1).quality);
  if (target < Math.max(crf[0].quality, rate[0].quality)) return null;
  return {
    target,
    crfMb: mbAtQuality(crf, target),
    rateMb: mbAtQuality(rate, target),
  };
}
