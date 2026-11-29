export const segmentSeconds = 4;
const profileShapes = {
  stable: [0.97, 1.06, 0.94, 1.02, 1, 1.01],
  fiveg: [1, .82, 1.16, .68, .94, 1.2],
  commute: [1, .42, .14, .21, .78, 1.65, 1.18, .64],
  weak: [.83, .39, .15, .35, .69, 1.3, .48, 1],
  custom: [1, .42, .14, .21, .78, 1.65, 1.18, .64]
};

export function networkRate(time, profile) {
  const shape = profileShapes[profile.name];
  const bin = shape[Math.floor(time / 2) % shape.length];
  return profile.bandwidth * 1e6 * (1 + (bin - 1) * profile.variability) / 8;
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
    return variants.findLast(variant => variant.rate * 1000 / 8 <= estimate * .8) ?? variants[0];
  }
  const budget = Math.min(6, Math.max(2, buffer * .85)) * estimate;
  const eligible = variants.filter(variant => variant.segments[index].bytes + variant.initBytes <= budget);
  const best = eligible.at(-1);
  return eligible.find(variant => best.segments[index].quality - variant.segments[index].quality <= .55)
    ?? variants[0];
}

export function simulate(variants, engine, profile) {
  let wall = 0;
  let startup = 0;
  let stalled = 0;
  let buffer = 0;
  let estimate = networkRate(0, profile);
  let bytes = 0;
  let quality = 0;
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
    const throughput = segment.bytes / Math.max(.001, wall - segmentStart - profile.rtt / 1000);
    estimate = estimate * .25 + throughput * .75;
    if (index === 0) startup = wall;
    else stalled += Math.max(0, wall - start - buffer);
    buffer = Math.max(0, buffer - (wall - start)) + segmentSeconds;
    bytes += segment.bytes + (switched ? variant.initBytes : 0);
    quality += segment.quality;
    schedule.push({variant, index, switched, arrival: wall});
    previous = variant;
  }
  const meanQuality = quality / schedule.length;
  return {
    schedule, startup, stalled, mb: bytes / 1e6, meanQuality,
    efficiency: meanQuality / (bytes / 1e6),
    ratio: stalled / (schedule.length * segmentSeconds + stalled)
  };
}
