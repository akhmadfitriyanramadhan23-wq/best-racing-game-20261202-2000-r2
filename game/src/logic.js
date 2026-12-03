// Neon Monsoon Grand Prix — pure game logic (no DOM). Shared by game/src/main.js
// (browser) and tools/test-logic.mjs (node). Deterministic: every function of its
// inputs only; randomness flows through mulberry32(seed).

/** Deterministic PRNG. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clamp v into [lo, hi]. */
export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

/** Linear interpolation. */
export function lerp(a, b, t) { return a + (b - a) * t; }

/**
 * Catmull-Rom sample of a closed loop of control points.
 * pts: [[x,y],...] (at least 4). Returns {x,y,angle} at parameter t in [0,1).
 */
export function catmullRom(pts, t) {
  const n = pts.length;
  const f = ((t % 1) + 1) % 1 * n;
  const i = Math.floor(f) % n;
  const u = f - Math.floor(f);
  const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
  const u2 = u * u, u3 = u2 * u;
  const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3);
  const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3);
  // Tangent by finite difference.
  const e = 0.002;
  const q = catmullRomRaw(pts, ((t + e) % 1 + 1) % 1);
  const angle = Math.atan2(q[1] - y, q[0] - x);
  return { x, y, angle };
}

function catmullRomRaw(pts, t) {
  const n = pts.length;
  const f = ((t % 1) + 1) % 1 * n;
  const i = Math.floor(f) % n;
  const u = f - Math.floor(f);
  const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
  const u2 = u * u, u3 = u2 * u;
  const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3);
  const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3);
  return [x, y];
}

/**
 * Sample a closed track loop into evenly spaced points.
 * Returns [{x,y,angle,dist}] with dist = cumulative metres from the start line.
 * scale: world units per metre (track coordinates are in metres here).
 */
export function sampleTrack(pts, samplesPerSeg = 24) {
  const n = pts.length;
  const total = n * samplesPerSeg;
  const raw = [];
  for (let s = 0; s < total; s++) raw.push(catmullRom(pts, s / total));
  // Cumulative distance.
  let dist = 0;
  const out = [];
  for (let s = 0; s < total; s++) {
    const a = raw[s], b = raw[(s + 1) % total];
    if (s > 0) dist += Math.hypot(b.x - a.x, b.y - a.y);
    out.push({ x: a.x, y: a.y, angle: a.angle, dist });
  }
  const length = dist + Math.hypot(raw[0].x - raw[total - 1].x, raw[0].y - raw[total - 1].y);
  return { points: out, length };
}

/** Nearest centreline sample index to (x,y), searching around a hint index. */
export function nearestSample(track, x, y, hint = 0) {
  const pts = track.points;
  const n = pts.length;
  let best = hint, bestD = Infinity;
  // Search a window around the hint (cars move continuously), fall back to full scan.
  const win = 40;
  for (let k = -win; k <= win; k++) {
    const i = (((hint + k) % n) + n) % n;
    const dx = pts[i].x - x, dy = pts[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  if (bestD > 120 * 120) {
    for (let i = 0; i < n; i++) {
      const dx = pts[i].x - x, dy = pts[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  return { index: best, dist: Math.sqrt(bestD), progress: pts[best].dist };
}

/** Championship points for a finish position (1-8). */
export const CHAMP_POINTS = [25, 18, 15, 12, 10, 8, 6, 4];
export function champPoints(pos) { return CHAMP_POINTS[pos - 1] ?? 0; }

/** Race credit payout for a finish position (1-8). */
export const RACE_PAYOUT = [1500, 1100, 850, 650, 500, 400, 300, 200];
export function racePayout(pos) { return RACE_PAYOUT[pos - 1] ?? 0; }

/** Upgrade costs per level (1-5) for Engine / Tyres / Nitro. */
export const UPGRADE_COSTS = [400, 800, 1400, 2200, 3200];
export function upgradeCost(level) { return UPGRADE_COSTS[level] ?? Infinity; }

/** Grip multiplier by weather. */
export const WEATHER_GRIP = { DRY: 1.0, 'LIGHT RAIN': 0.92, 'HEAVY RAIN': 0.8, WIND: 0.97 };
export function weatherGrip(w) { return WEATHER_GRIP[w] ?? 1.0; }

/** Top speed (km/h) of a car spec with upgrades applied. */
export function topSpeedKmh(car, upgrades) {
  return car.top * (1 + 0.04 * (upgrades.E || 0)) * (1 - 0.06 * (car.fragile ? 0 : 0));
}

/** Grip factor of a car spec with upgrades + tyre wear + weather. */
export function gripFactor(car, upgrades, tyreWear, weather) {
  const wear = 1 - 0.45 * (1 - tyreWear / 100); // worn tyres lose up to 45% grip
  return car.grip * (1 + 0.03 * (upgrades.T || 0)) * wear * weatherGrip(weather);
}

/** Tyre wear per second at given conditions. Base 0.55%/s racing, more off-track/drift. */
export function tyreWearRate({ offTrack, drifting, rain }) {
  let r = 0.55;
  if (offTrack) r += 1.5;
  if (drifting) r += 0.9;
  if (rain) r += 0.25;
  return r;
}

/** Slipstream: true when a car sits in another's wake. */
export function inSlipstream(me, other) {
  const dx = other.x - me.x, dy = other.y - me.y;
  const d = Math.hypot(dx, dy);
  if (d > 130 || d < 12) return false;
  const ahead = Math.atan2(dy, dx);
  let diff = ahead - me.heading;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  return Math.abs(diff) < 0.45; // within ~26 degrees of heading
}

/** Damage from a wall hit at impact speed (km/h). */
export function wallDamage(impactKmh) {
  if (impactKmh < 40) return 0;
  return clamp((impactKmh - 40) * 0.22, 0, 18);
}

/** Rank cars by total progress (lap * length + progress). Returns array of car ids, best first. */
export function rankCars(cars, trackLength) {
  return [...cars]
    .sort((a, b) => (b.lap * trackLength + b.progress) - (a.lap * trackLength + a.progress))
    .map((c) => c.id);
}

/** Lap time formatter: seconds -> M:SS.mmm */
export function fmtLapTime(s) {
  if (!isFinite(s) || s <= 0) return '--:--.---';
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${m}:${sec.toFixed(3).padStart(6, '0')}`;
}

/** Speed formatter: m/s -> km/h integer. */
export function kmh(ms) { return Math.round(ms * 3.6); }
