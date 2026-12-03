// Neon Monsoon Grand Prix — top-down 2D championship racer.
// Vanilla JS + canvas + WebAudio synth, static files, no network, deterministic
// (seeded RNG). Keyboard: W/Up accelerate, S/Down brake, A/D steer, Space drift,
// Shift nitro, P pit, Esc pause. Menu: mouse + keys 1-7 (circuit), 1-4 (car).
// Staged screenshots: ?shot=cover|pit|rain|podium&seed=N renders one fixed frame.

import {
  mulberry32, clamp, lerp, catmullRom, sampleTrack, nearestSample,
  champPoints, racePayout, upgradeCost, weatherGrip, gripFactor,
  tyreWearRate, inSlipstream, wallDamage, rankCars, fmtLapTime, kmh,
} from './logic.js';
import { GAME_TITLE, GAME_TAGLINE, CIRCUITS, RIVALS, CARS, SPONSORS, UPGRADES, LAPS, START_CREDITS } from './data.js';
import { ensureAudio, engine, beep, rain as rainAudio } from './audio.js';

const VIEW_W = 1280, VIEW_H = 720, HUD_X = 940, HUD_W = 340;
const TRACK_W = 46; // half-width is per-circuit; this is the draw default
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_W; canvas.height = VIEW_H;

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';
const SEED = parseInt(params.get('seed') || '7', 10) || 7;

const rng = mulberry32(SEED);

// ---- career state (in-memory; a fresh championship each page load) ----
const career = {
  credits: START_CREDITS,
  upgrades: { E: 0, T: 0, N: 0 },
  points: {},           // rival id -> points
  playerPoints: 0,
  circuitIdx: 0,
  racesDone: 0,
  sponsors: SPONSORS.map((s) => ({ ...s })),
  slipOvertakes: 0,
};
RIVALS.forEach((r) => { career.points[r.id] = 0; });

// ---- race state ----
let race = null;
let screen = 'title'; // title | countdown | race | results | standings
let titleSel = { circuit: 0, car: 0, tab: 'race' }; // tab: race | garage | sponsors
let keys = {};
let countdownT = 0;
let raceTime = 0;
let lastLapTime = 0;
let bestLap = Infinity;
let lapStart = 0;
let msg = { text: '', until: 0 };
let paused = false;

function showMsg(text, secs = 2.5) { msg = { text, until: raceTime + secs }; }

function buildTrack(ci) {
  const c = CIRCUITS[ci];
  const t = sampleTrack(c.pts, 24);
  return { ...c, ...t, width: c.width };
}

function makeCars(ci, carId) {
  const track = buildTrack(ci);
  const car = CARS.find((c) => c.id === carId) || CARS[0];
  const cars = [];
  // Player starts P8 (back of the grid — every overtake is earned).
  const grid = [...RIVALS];
  const all = [{ id: 'you', name: 'YOU', tag: 'Rookie', color: car.color, skill: 1, isPlayer: true, car }, ...grid.map((r) => ({ ...r, isPlayer: false, car: CARS.find((c) => c.name === r.car) || CARS[0] }))];
  all.forEach((d, i) => {
    const back = 26 + i * 16; // metres behind the start line
    const prog = (track.length - back) % track.length;
    const idx = Math.floor((prog / track.length) * track.points.length) % track.points.length;
    const p = track.points[idx];
    const lane = (i % 2 === 0 ? -14 : 14);
    const nx = Math.cos(p.angle + Math.PI / 2), ny = Math.sin(p.angle + Math.PI / 2);
    cars.push({
      id: d.id, name: d.name, tag: d.tag, color: d.color, skill: d.skill, isPlayer: !!d.isPlayer,
      car: d.car, x: p.x + nx * lane, y: p.y + ny * lane, heading: p.angle,
      speed: 0, lap: 1, progress: prog, sample: idx, tyre: 100, damage: 0,
      nitro: 100, finished: false, finishTime: 0, lapTimes: [], offTrack: false,
      drift: false, slip: false, pitTimer: 0, inPit: false, wobble: rng(),
    });
  });
  return { track, cars, car };
}

function startRace(ci, carId) {
  const built = makeCars(ci, carId);
  race = {
    ...built,
    circuitIdx: ci,
    weather: weatherFor(ci, 1),
    lap: 1,
    slipCount: 0,
    overtakeCount: 0,
    prevRank: 8,
    rainDrops: [],
    camX: 0, camY: 0,
  };
  raceTime = 0; lapStart = 0; lastLapTime = 0; bestLap = Infinity;
  countdownT = 3.2;
  screen = 'countdown';
  const c = CIRCUITS[ci];
  showMsg(`${c.name.toUpperCase()} — ${c.weather[0]} — LAP 1/${LAPS}`, 3);
}

function weatherFor(ci, lap) {
  const w = CIRCUITS[ci].weather;
  return w[(lap - 1) % w.length];
}

function playerCar() { return race ? race.cars[0] : null; }

// ---- input ----
addEventListener('keydown', (e) => {
  keys[e.key.toLowerCase()] = true;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
  ensureAudio();
  if (screen === 'title') {
    if (e.key >= '1' && e.key <= '7' && titleSel.tab === 'race') titleSel.circuit = +e.key - 1;
    if (e.key >= '1' && e.key <= '4' && titleSel.tab === 'race') titleSel.car = +e.key - 1;
    if (e.key.toLowerCase() === 'g') titleSel.tab = 'garage';
    if (e.key.toLowerCase() === 's') titleSel.tab = 'sponsors';
    if (e.key.toLowerCase() === 'r') titleSel.tab = 'race';
    if (e.key === 'Enter') startRace(titleSel.circuit, CARS[titleSel.car].id);
  } else if (screen === 'race' || screen === 'countdown') {
    if (e.key === 'Escape') paused = !paused;
    if (e.key.toLowerCase() === 'p') tryPit();
  } else if (screen === 'results') {
    if (e.key === 'Enter') nextCircuit();
  }
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('click', (e) => {
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) * (VIEW_W / r.width);
  const y = (e.clientY - r.top) * (VIEW_H / r.height);
  handleClick(x, y);
});

function handleClick(x, y) {
  if (screen === 'title') {
    // Tabs.
    if (y > 92 && y < 122) {
      if (x > 40 && x < 180) titleSel.tab = 'race';
      if (x > 190 && x < 330) titleSel.tab = 'garage';
      if (x > 340 && x < 500) titleSel.tab = 'sponsors';
    }
    if (titleSel.tab === 'race') {
      CIRCUITS.forEach((c, i) => {
        const cy = 258 + i * 52;
        if (x > 40 && x < 560 && y > cy && y < cy + 46) titleSel.circuit = i;
      });
      CARS.forEach((c, i) => {
        const cy = 258 + i * 56;
        if (x > 600 && x < 900 && y > cy && y < cy + 50) titleSel.car = i;
      });
      if (x > 40 && x < 420 && y > 634 && y < 686) startRace(titleSel.circuit, CARS[titleSel.car].id);
    }
    if (titleSel.tab === 'garage') {
      UPGRADES.forEach((u, i) => {
        for (let lv = 0; lv < 5; lv++) {
          const bx = 420 + lv * 90, by = 200 + i * 90;
          if (x > bx && x < bx + 78 && y > by && y < by + 40 && career.upgrades[u.id] === lv) {
            const cost = upgradeCost(lv);
            if (career.credits >= cost) { career.credits -= cost; career.upgrades[u.id]++; beep(990, 0.1); }
          }
        }
      });
    }
  } else if (screen === 'results') {
    if (x > 40 && x < 420 && y > 600 && y < 660) nextCircuit();
  } else if (screen === 'standings') {
    if (x > 40 && x < 420 && y > 600 && y < 660) { titleSel.circuit = career.circuitIdx; screen = 'title'; }
  }
}

function nextCircuit() {
  career.circuitIdx = (career.circuitIdx + 1) % CIRCUITS.length;
  if (career.circuitIdx === 0) { screen = 'standings'; return; }
  titleSel.circuit = career.circuitIdx;
  screen = 'title';
  titleSel.tab = 'race';
}

// ---- pit stop ----
function tryPit() {
  const me = playerCar();
  if (!me || me.inPit) return;
  const near = nearestSample(race.track, me.x, me.y, me.sample);
  const inZone = near.progress < 90 || near.progress > race.track.length - 40;
  if (inZone && me.speed < 9) {
    me.inPit = true;
    me.pitTimer = 3.5;
    showMsg('PIT CREW — TYRES + REPAIRS', 3);
    beep(660, 0.15);
  }
}

// ---- physics + race step (fixed dt = 1/60) ----
function step(dt) {
  if (!race || paused) return;
  if (screen === 'countdown') {
    countdownT -= dt;
    if (countdownT <= 0) { screen = 'race'; showMsg('GO! GO! GO!', 1.2); beep(1320, 0.2); }
    return;
  }
  if (screen !== 'race') return;
  raceTime += dt;
  const me = playerCar();
  const w = race.weather;
  const rainNow = w.includes('RAIN');
  const gripW = weatherGrip(w);

  // --- player ---
  if (!me.finished) {
    const up = keys['w'] || keys['arrowup'];
    const down = keys['s'] || keys['arrowdown'];
    const left = keys['a'] || keys['arrowleft'];
    const right = keys['d'] || keys['arrowright'];
    const wantDrift = !!keys[' '];
    const wantNitro = !!keys['shift'];
    const car = me.car;
    const topMs = (car.top * (1 + 0.04 * career.upgrades.E)) / 3.6;
    const grip = gripFactor(car, career.upgrades, me.tyre, w) * race.track.grip;
    const near = nearestSample(race.track, me.x, me.y, me.sample);
    me.sample = near.index;
    me.progress = near.progress;
    me.offTrack = near.dist > race.track.width / 2 + 6;
    const prevSpeed = me.speed;

    let accel = 0;
    if (up) accel += 15 * car.accel;
    if (down) accel -= me.speed > 0.5 ? 26 : 8;
    if (!up && !down) accel -= 3.5; // coast drag
    // Nitro.
    let nitroOn = false;
    const nitroCap = 100 + 15 * career.upgrades.N;
    if (wantNitro && up && me.nitro > 0 && me.speed > 4) {
      nitroOn = true;
      accel += 11;
      me.nitro = Math.max(0, me.nitro - 30 * dt);
    } else {
      me.nitro = Math.min(nitroCap, me.nitro + (6 + 2 * career.upgrades.N) * dt);
    }
    // Slipstream: +12% top speed, nitro regen.
    me.slip = false;
    for (const o of race.cars) {
      if (o === me || o.finished) continue;
      if (inSlipstream(me, o)) { me.slip = true; break; }
    }
    const top = topMs * (me.slip ? 1.12 : 1) * (me.offTrack ? 0.45 : 1) * (me.damage > 60 ? 0.82 : 1);
    me.speed = clamp(me.speed + accel * dt, -8, top);
    if (me.speed < 0) me.speed = Math.min(0, me.speed + 10 * dt);
    // Steering (less at high speed, more while drifting).
    const steerInput = (left ? -1 : 0) + (right ? 1 : 0);
    me.drift = wantDrift && me.speed > 12;
    const steerRate = (me.drift ? 3.4 : 2.3) * clamp(me.speed / 18, 0.25, 1) * grip;
    me.heading += steerInput * steerRate * dt * (me.speed >= 0 ? 1 : -1);
    if (me.drift) me.nitro = Math.min(nitroCap, me.nitro + 9 * dt);
    // Move.
    const nx = me.x + Math.cos(me.heading) * me.speed * dt;
    const ny = me.y + Math.sin(me.heading) * me.speed * dt;
    // Wall: clamp to track corridor, damage on hard hits.
    const near2 = nearestSample(race.track, nx, ny, me.sample);
    const maxDist = race.track.width / 2 + 14;
    if (near2.dist > maxDist) {
      const p = race.track.points[near2.index];
      const dx = nx - p.x, dy = ny - p.y;
      const d = Math.hypot(dx, dy) || 1;
      me.x = p.x + (dx / d) * maxDist;
      me.y = p.y + (dy / d) * maxDist;
      const impact = Math.abs(prevSpeed) * 3.6;
      const dmg = wallDamage(impact) * (2 - me.car.tough * 0.5);
      if (dmg > 0) { me.damage = clamp(me.damage + dmg, 0, 100); me.speed *= 0.5; showMsg(`WALL HIT — DAMAGE ${Math.round(me.damage)}%`, 1.6); }
    } else {
      me.x = nx; me.y = ny;
      me.sample = near2.index; me.progress = near2.progress;
    }
    // Tyre wear.
    me.tyre = clamp(me.tyre - tyreWearRate({ offTrack: me.offTrack, drifting: me.drift, rain: rainNow }) * dt, 0, 100);
    // Pit stop.
    if (me.inPit) {
      me.pitTimer -= dt;
      me.speed = 0;
      if (me.pitTimer <= 0) {
        me.inPit = false; me.tyre = 100; me.damage = 0;
        showMsg('PIT DONE — FRESH TYRES, REPAIRED', 2);
        beep(990, 0.12);
      }
    }
    // Lap counting: wrap past the start line.
    const prevProg = me._prevProg ?? me.progress;
    if (prevProg > race.track.length * 0.85 && me.progress < race.track.length * 0.15 && raceTime > 5) {
      const lapT = raceTime - lapStart;
      me.lapTimes.push(lapT);
      lastLapTime = lapT;
      if (lapT < bestLap) bestLap = lapT;
      lapStart = raceTime;
      me.lap++;
      race.weather = weatherFor(race.circuitIdx, me.lap);
      beep(880, 0.1);
      if (me.lap > LAPS) {
        me.finished = true;
        me.finishTime = raceTime;
        finishRace();
      } else {
        showMsg(`LAP ${me.lap}/${LAPS} — ${race.weather}`, 2);
      }
    }
    me._prevProg = me.progress;
    // Slipstream overtake tracking (for the TITAN TYRES contract).
    const order = rankCars(race.cars, race.track.length);
    const rank = order.indexOf('you') + 1;
    if (me.slip && rank < race.prevRank) {
      race.overtakeCount++;
      race.slipCount++;
      showMsg(`SLIPSTREAM OVERTAKE — P${rank}`, 1.4);
    }
    race.prevRank = rank;
    engine(clamp(me.speed / topMs, 0, 1), nitroOn);
    rainAudio(rainNow ? (w === 'HEAVY RAIN' ? 1 : 0.45) : 0);
  }

  // --- AI rivals: follow the centreline with skill-based target speed ---
  for (const o of race.cars) {
    if (o.isPlayer || o.finished) continue;
    const targetMs = ((o.car.top * o.skill) / 3.6) * gripW * race.track.grip * (1 + 0.05 * Math.sin(raceTime * 0.3 + o.wobble * 9));
    o.speed = lerp(o.speed, targetMs, 1 - Math.pow(0.5, dt * 0.8));
    o.progress += o.speed * dt;
    if (o.progress >= race.track.length) {
      o.progress -= race.track.length;
      o.lap++;
      if (o.lap > LAPS && !o.finished) { o.finished = true; o.finishTime = raceTime + (o.progress / Math.max(o.speed, 1)); }
    }
    const idx = Math.floor((o.progress / race.track.length) * race.track.points.length) % race.track.points.length;
    const p = race.track.points[idx];
    const lane = Math.sin(raceTime * 0.5 + o.wobble * 12) * 12;
    const nx = Math.cos(p.angle + Math.PI / 2), ny = Math.sin(p.angle + Math.PI / 2);
    o.x = p.x + nx * lane;
    o.y = p.y + ny * lane;
    o.heading = p.angle;
    o.sample = idx;
    o.tyre = clamp(o.tyre - 0.4 * dt, 20, 100);
  }

  // Camera follows the player.
  const me2 = playerCar();
  race.camX = lerp(race.camX || me2.x, me2.x, 0.12);
  race.camY = lerp(race.camY || me2.y, me2.y, 0.12);
  // Rain drops (visual only).
  if (rainNow && race.rainDrops.length < 90) {
    race.rainDrops.push({ x: rng() * VIEW_W, y: -10, v: 420 + rng() * 260 });
  }
  race.rainDrops.forEach((d) => { d.y += d.v * dt; d.x -= d.v * 0.25 * dt; });
  race.rainDrops = race.rainDrops.filter((d) => d.y < VIEW_H + 10);
}

function finishRace() {
  const order = rankCars(race.cars, race.track.length);
  const pos = order.indexOf('you') + 1;
  const pts = champPoints(pos);
  const payout = racePayout(pos);
  career.playerPoints += pts;
  career.credits += payout;
  // AI points.
  order.forEach((id, i) => {
    if (id !== 'you') career.points[id] = (career.points[id] || 0) + champPoints(i + 1);
  });
  // Sponsor contracts.
  const c = CIRCUITS[race.circuitIdx];
  const s0 = career.sponsors[0];
  if (!s0.done && c.id === 'harbor' && pos <= 3) { s0.done = true; career.credits += s0.reward; }
  const s1 = career.sponsors[1];
  if (!s1.done && race.weather.includes('RAIN') && pos === 1) { s1.done = true; career.credits += s1.reward; }
  const s2 = career.sponsors[2];
  if (!s2.done && race.slipCount >= 3) { s2.done = true; career.credits += s2.reward; }
  career.racesDone++;
  race.result = { pos, pts, payout };
  screen = 'results';
  beep(1046, 0.2);
  setTimeout(() => beep(1318, 0.25), 220);
}

// ---- staged screenshot states (deterministic; no input, one frame) ----
function stageShot(kind) {
  const ci = kind === 'podium' ? 6 : kind === 'rain' ? 6 : 0;
  const built = makeCars(ci, 'comet');
  race = { ...built, circuitIdx: ci, weather: kind === 'rain' ? 'HEAVY RAIN' : kind === 'cover' ? 'LIGHT RAIN' : 'DRY', lap: 1, slipCount: 0, overtakeCount: 0, prevRank: 8, rainDrops: [], camX: 0, camY: 0 };
  const me = race.cars[0];
  const track = race.track;
  const placeAt = (car, prog, lane) => {
    const idx = Math.floor((prog / track.length) * track.points.length) % track.points.length;
    const p = track.points[idx];
    const nx = Math.cos(p.angle + Math.PI / 2), ny = Math.sin(p.angle + Math.PI / 2);
    car.x = p.x + nx * lane; car.y = p.y + ny * lane;
    car.heading = p.angle; car.sample = idx; car.progress = prog;
  };
  if (kind === 'cover') {
    // Mid-action: LAP 3/5, P4/8, 212 km/h, SLIPSTREAM active, light rain, mid-pack.
    me.lap = 3; me.speed = 58.9; me.nitro = 62; me.tyre = 58; me.damage = 12;
    placeAt(me, track.length * 0.42, -8);
    const ahead = race.cars[1];
    placeAt(ahead, track.length * 0.42 + 46, -8);
    ahead.speed = 57; ahead.lap = 3;
    me.slip = true;
    race.cars[2].lap = 3; placeAt(race.cars[2], track.length * 0.42 + 96, 12); race.cars[2].speed = 57.5;
    race.cars[3].lap = 3; placeAt(race.cars[3], track.length * 0.42 - 40, 10); race.cars[3].speed = 58;
    race.cars[4].lap = 3; placeAt(race.cars[4], track.length * 0.42 - 95, -12); race.cars[4].speed = 58.4;
    race.cars[5].lap = 2; placeAt(race.cars[5], track.length * 0.42 - 160, 8); race.cars[5].speed = 56;
    race.cars[6].lap = 3; placeAt(race.cars[6], track.length * 0.42 + 150, -14); race.cars[6].speed = 57.2;
    race.cars[7].lap = 3; placeAt(race.cars[7], track.length * 0.42 - 210, 10); race.cars[7].speed = 58.6;
    raceTime = 214.6; lapStart = 142.1; lastLapTime = 96.4; bestLap = 95.8;
    race.camX = me.x; race.camY = me.y;
    for (let i = 0; i < 60; i++) race.rainDrops.push({ x: rng() * VIEW_W, y: rng() * VIEW_H, v: 500 });
    screen = 'race';
    showMsg('SLIPSTREAM +12% — HOLD THE LINE', 99);
  } else if (kind === 'pit') {
    // Pit lane: tyres at 12%, crew working, damage 34%.
    me.lap = 2; me.speed = 0; me.nitro = 41; me.tyre = 12; me.damage = 34; me.inPit = true; me.pitTimer = 2.1;
    const idx = 6;
    const p = track.points[idx];
    const nx = Math.cos(p.angle + Math.PI / 2), ny = Math.sin(p.angle + Math.PI / 2);
    me.x = p.x + nx * (track.width / 2 + 26); me.y = p.y + ny * (track.width / 2 + 26);
    me.heading = p.angle; me.sample = idx; me.progress = p.dist;
    race.cars[1].lap = 2; placeAt(race.cars[1], track.length * 0.06, -10); race.cars[1].speed = 52;
    race.cars[2].lap = 2; placeAt(race.cars[2], track.length * 0.06 + 80, 10); race.cars[2].speed = 52;
    race.cars[3].lap = 2; placeAt(race.cars[3], track.length * 0.94, -10); race.cars[3].speed = 51;
    race.cars[4].lap = 2; placeAt(race.cars[4], track.length * 0.94 - 90, 12); race.cars[4].speed = 51;
    race.cars[5].lap = 1; placeAt(race.cars[5], track.length * 0.94 - 190, -12); race.cars[5].speed = 50;
    race.cars[6].lap = 2; placeAt(race.cars[6], track.length * 0.94 - 290, 10); race.cars[6].speed = 51;
    race.cars[7].lap = 2; placeAt(race.cars[7], track.length * 0.94 - 390, -10); race.cars[7].speed = 50;
    raceTime = 128.3; lastLapTime = 98.1; bestLap = 97.4;
    race.camX = me.x; race.camY = me.y;
    screen = 'race';
    showMsg('PIT CREW — TYRES 12% → 100% · REPAIRS', 99);
  } else if (kind === 'rain') {
    // Heavy rain, LAP 4/5, P2/8, spray everywhere.
    me.lap = 4; me.speed = 52.4; me.nitro = 28; me.tyre = 31; me.damage = 8;
    placeAt(me, track.length * 0.71, 6);
    race.cars[1].lap = 4; placeAt(race.cars[1], track.length * 0.71 + 38, -8); race.cars[1].speed = 53;
    race.cars[2].lap = 4; placeAt(race.cars[2], track.length * 0.71 - 70, -10); race.cars[2].speed = 52;
    race.cars[3].lap = 4; placeAt(race.cars[3], track.length * 0.71 - 130, 12); race.cars[3].speed = 51;
    raceTime = 312.8; lastLapTime = 104.2; bestLap = 98.9;
    race.camX = me.x; race.camY = me.y;
    for (let i = 0; i < 90; i++) race.rainDrops.push({ x: rng() * VIEW_W, y: rng() * VIEW_H, v: 620 });
    screen = 'race';
    showMsg('HEAVY RAIN — GRIP 80% · SPRAY', 99);
  } else if (kind === 'podium') {
    // Championship decided: player P1, 132 pts, trophy + standings table.
    career.playerPoints = 132;
    career.points = { kira: 118, marco: 104, ingrid: 96, dario: 88, zara: 74, felix: 61, amara: 52 };
    career.credits = 6840;
    career.racesDone = 7;
    race.result = { pos: 1, pts: 25, payout: 1500 };
    screen = 'results';
    raceTime = 0;
  }
  // One static frame.
  render();
}

// ---- rendering ----
function hash2(ix, iy, s) {
  let h = (ix * 374761393 + iy * 668265263 + s * 974634) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function drawTrackWorld() {
  const t = race.track;
  const c = CIRCUITS[race.circuitIdx];
  // Ground.
  ctx.fillStyle = c.id === 'glacier' ? '#cfe3ee' : c.id === 'dune' ? '#e3cf9e' : c.id === 'bamboo' ? '#1d3a24' : c.id === 'volcano' ? '#3a2f2a' : '#16211a';
  ctx.fillRect(race.camX - 500, race.camY - 400, 1000, 800);
  // Decorations: deterministic per grid cell.
  const cell = 90;
  const x0 = Math.floor((race.camX - 500) / cell), x1 = Math.floor((race.camX + 500) / cell);
  const y0 = Math.floor((race.camY - 400) / cell), y1 = Math.floor((race.camY + 400) / cell);
  for (let ix = x0; ix <= x1; ix++) {
    for (let iy = y0; iy <= y1; iy++) {
      const h = hash2(ix, iy, SEED + race.circuitIdx * 31);
      if (h < 0.16) {
        const px = ix * cell + 45, py = iy * cell + 45;
        const near = nearestSample(t, px, py, 0);
        if (near.dist < t.width / 2 + 30) continue;
        ctx.fillStyle = c.id === 'glacier' ? '#8fb8c9' : c.id === 'dune' ? '#c9a86a' : '#2c6e3f';
        ctx.beginPath(); ctx.arc(px, py, 10 + h * 90, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.arc(px + 4, py + 5, 10 + h * 90, 0, Math.PI * 2); ctx.fill();
      } else if (h > 0.96) {
        const px = ix * cell + 45, py = iy * cell + 45;
        const near = nearestSample(t, px, py, 0);
        if (near.dist < t.width / 2 + 30) continue;
        ctx.fillStyle = '#5b6b8c';
        ctx.fillRect(px - 14, py - 10, 28, 20);
        ctx.fillStyle = '#ffe08a';
        ctx.fillRect(px - 10, py - 6, 6, 5); ctx.fillRect(px + 3, py - 6, 6, 5);
      }
    }
  }
  // Asphalt: white edge, dark surface, centre dashes.
  const path = () => {
    ctx.beginPath();
    t.points.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    ctx.closePath();
  };
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  path(); ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = t.width + 12; ctx.stroke();
  path(); ctx.strokeStyle = '#2b3242'; ctx.lineWidth = t.width; ctx.stroke();
  path(); ctx.strokeStyle = '#39415a'; ctx.lineWidth = t.width - 14; ctx.stroke();
  ctx.setLineDash([26, 34]);
  path(); ctx.strokeStyle = 'rgba(248,250,252,0.5)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.setLineDash([]);
  // Start/finish: checkered band across the track at sample 0.
  const s0 = t.points[0];
  const nx = Math.cos(s0.angle + Math.PI / 2), ny = Math.sin(s0.angle + Math.PI / 2);
  for (let i = -4; i < 4; i++) {
    for (let j = 0; j < 2; j++) {
      ctx.fillStyle = (i + j) % 2 === 0 ? '#f8fafc' : '#0f172a';
      const cx = s0.x + nx * i * (t.width / 8) - Math.cos(s0.angle) * (j - 0.5) * 10;
      const cy = s0.y + ny * i * (t.width / 8) - Math.sin(s0.angle) * (j - 0.5) * 10;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(s0.angle);
      ctx.fillRect(-5, -t.width / 16, 10, t.width / 8); ctx.restore();
    }
  }
  // Pit lane box beside the start line.
  ctx.save();
  ctx.translate(s0.x + nx * (t.width / 2 + 26), s0.y + ny * (t.width / 2 + 26));
  ctx.rotate(s0.angle);
  ctx.fillStyle = 'rgba(56,189,248,0.16)';
  ctx.fillRect(-40, -16, 80, 32);
  ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
  ctx.strokeRect(-40, -16, 80, 32); ctx.setLineDash([]);
  ctx.fillStyle = '#38bdf8'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('PIT', 0, 5);
  ctx.restore();
}

function drawCar(car) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.heading);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.roundRect(-13, -6, 28, 15, 5); ctx.fill();
  // Body.
  ctx.fillStyle = car.color;
  ctx.beginPath(); ctx.roundRect(-15, -8, 30, 16, 5); ctx.fill();
  ctx.fillStyle = 'rgba(15,23,42,0.85)';
  ctx.beginPath(); ctx.roundRect(-4, -6, 10, 12, 3); ctx.fill(); // cockpit
  ctx.fillStyle = car.color;
  ctx.fillRect(-15, -8, 4, 16); // rear wing
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(13, -6, 2, 4); ctx.fillRect(13, 2, 2, 4); // headlights
  ctx.restore();
  // Name tag.
  ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
  const label = car.isPlayer ? 'YOU' : car.name.split(' ')[0].toUpperCase();
  const w = ctx.measureText(label).width + 10;
  ctx.fillStyle = 'rgba(2,6,23,0.75)';
  ctx.beginPath(); ctx.roundRect(car.x - w / 2, car.y - 30, w, 15, 4); ctx.fill();
  ctx.fillStyle = car.isPlayer ? '#fde047' : '#e2e8f0';
  ctx.fillText(label, car.x, car.y - 19);
  if (car.isPlayer) {
    ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(car.x, car.y, 24, 0, Math.PI * 2); ctx.stroke();
  }
  // Slipstream cone.
  if (car.slip) {
    ctx.save();
    ctx.translate(car.x, car.y); ctx.rotate(car.heading);
    ctx.fillStyle = 'rgba(251,191,36,0.25)';
    ctx.beginPath(); ctx.moveTo(16, -12); ctx.lineTo(110, -26); ctx.lineTo(110, 26); ctx.lineTo(16, 12); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

function bar(x, y, w, h, frac, color, bg = '#1e293b') {
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 3); ctx.fill();
  ctx.fillStyle = color;
  if (frac > 0) { ctx.beginPath(); ctx.roundRect(x, y, Math.max(4, w * clamp(frac, 0, 1)), h, 3); ctx.fill(); }
}

function drawHUD() {
  const me = playerCar();
  const order = rankCars(race.cars, race.track.length);
  const rank = order.indexOf('you') + 1;
  const c = CIRCUITS[race.circuitIdx];
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(HUD_X, 0, HUD_W, VIEW_H);
  ctx.fillStyle = '#111c33';
  ctx.fillRect(HUD_X, 0, HUD_W, 54);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8'; ctx.font = 'bold 17px sans-serif';
  ctx.fillText('NEON MONSOON GP', HUD_X + 14, 24);
  ctx.fillStyle = '#94a3b8'; ctx.font = '12px sans-serif';
  ctx.fillText(`${c.name}  ·  ${race.weather}`, HUD_X + 14, 42);
  let y = 72;
  // Position.
  ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 44px sans-serif';
  ctx.fillText(`P${rank}/8`, HUD_X + 14, y + 36);
  ctx.font = 'bold 13px sans-serif'; ctx.fillStyle = '#94a3b8';
  ctx.fillText(`LAP ${Math.min(me.lap, LAPS)}/${LAPS}`, HUD_X + 150, y + 14);
  ctx.fillText(`TIME ${fmtLapTime(raceTime)}`, HUD_X + 150, y + 34);
  ctx.fillText(`LAST ${fmtLapTime(lastLapTime)}  BEST ${fmtLapTime(bestLap)}`, HUD_X + 14, y + 56);
  y += 78;
  // Speed.
  ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 58px sans-serif';
  ctx.fillText(`${kmh(me.speed)}`, HUD_X + 14, y + 48);
  ctx.font = 'bold 15px sans-serif'; ctx.fillStyle = '#94a3b8';
  ctx.fillText('km/h', HUD_X + 150, y + 48);
  bar(HUD_X + 14, y + 58, 312, 8, me.speed / ((me.car.top * 1.15) / 3.6), '#38bdf8');
  y += 78;
  // Nitro / tyre / damage.
  ctx.font = 'bold 12px sans-serif'; ctx.fillStyle = '#e2e8f0';
  ctx.fillText('NITRO — SHIFT', HUD_X + 14, y + 12);
  bar(HUD_X + 14, y + 18, 312, 10, me.nitro / (100 + 15 * career.upgrades.N), '#22d3ee');
  y += 34;
  ctx.fillText(`TYRES ${Math.round(me.tyre)}%`, HUD_X + 14, y + 12);
  bar(HUD_X + 14, y + 18, 150, 10, me.tyre / 100, me.tyre > 50 ? '#22c55e' : me.tyre > 25 ? '#eab308' : '#ef4444');
  ctx.fillText(`DMG ${Math.round(me.damage)}%`, HUD_X + 180, y + 12);
  bar(HUD_X + 180, y + 18, 146, 10, me.damage / 100, '#f97316');
  y += 34;
  // Badges.
  if (me.slip) {
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.roundRect(HUD_X + 14, y, 190, 26, 5); ctx.fill();
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 13px sans-serif';
    ctx.fillText('⚡ SLIPSTREAM +12%', HUD_X + 24, y + 18);
  }
  if (me.inPit) {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.roundRect(HUD_X + 214, y, 112, 26, 5); ctx.fill();
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`PIT ${me.pitTimer.toFixed(1)}s`, HUD_X + 224, y + 18);
  }
  if (!me.slip && !me.inPit) {
    ctx.fillStyle = '#94a3b8'; ctx.font = '12px sans-serif';
    ctx.fillText(me.offTrack ? 'OFF TRACK — SLOW' : 'CLEAN AIR', HUD_X + 14, y + 18);
  }
  y += 40;
  // Weather + grip.
  ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 12px sans-serif';
  ctx.fillText(`WEATHER  ${race.weather}`, HUD_X + 14, y + 12);
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`GRIP ${Math.round(weatherGrip(race.weather) * race.track.grip * 100)}%`, HUD_X + 200, y + 12);
  y += 26;
  // Points + credits.
  ctx.fillStyle = '#fde047'; ctx.font = 'bold 16px sans-serif';
  ctx.fillText(`PTS ${career.playerPoints}`, HUD_X + 14, y + 14);
  ctx.fillStyle = '#34d399';
  ctx.fillText(`CR ${career.credits.toLocaleString('en-US')}`, HUD_X + 130, y + 14);
  ctx.fillStyle = '#94a3b8'; ctx.font = '12px sans-serif';
  ctx.fillText(`E${career.upgrades.E} T${career.upgrades.T} N${career.upgrades.N}`, HUD_X + 250, y + 14);
  y += 30;
  // Minimap.
  ctx.fillStyle = '#111c33';
  ctx.beginPath(); ctx.roundRect(HUD_X + 14, y, 312, 96, 6); ctx.fill();
  const t = race.track;
  let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
  t.points.forEach((p) => { mnx = Math.min(mnx, p.x); mxx = Math.max(mxx, p.x); mny = Math.min(mny, p.y); mxy = Math.max(mxy, p.y); });
  const sc = Math.min(300 / (mxx - mnx), 84 / (mxy - mny));
  const ox = HUD_X + 20 - mnx * sc, oy = y + 6 - mny * sc;
  ctx.strokeStyle = '#475569'; ctx.lineWidth = 3;
  ctx.beginPath();
  t.points.forEach((p, i) => { const px = ox + p.x * sc, py = oy + p.y * sc; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
  ctx.closePath(); ctx.stroke();
  race.cars.forEach((car) => {
    ctx.fillStyle = car.isPlayer ? '#fde047' : car.color;
    ctx.beginPath(); ctx.arc(ox + car.x * sc, oy + car.y * sc, car.isPlayer ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
  });
  y += 108;
  // Sponsors.
  ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 12px sans-serif';
  ctx.fillText('SPONSORS', HUD_X + 14, y + 12);
  y += 20;
  career.sponsors.forEach((s) => {
    ctx.fillStyle = s.done ? '#34d399' : '#94a3b8'; ctx.font = '12px sans-serif';
    let line = `${s.done ? '✓' : '○'} ${s.brand} — ${s.objective}  (+${s.reward} CR)`;
    while (ctx.measureText(line).width > 312 && line.length > 20) line = line.slice(0, -2) + '…';
    ctx.fillText(line, HUD_X + 14, y + 12);
    y += 18;
  });
  // Controls.
  ctx.fillStyle = '#64748b'; ctx.font = '11px sans-serif';
  ctx.fillText('WASD drive · SPACE drift · SHIFT nitro · P pit · ESC pause', HUD_X + 14, VIEW_H - 12);
}

function drawRace() {
  ctx.save();
  ctx.translate(470 - race.camX, 360 - race.camY);
  drawTrackWorld();
  // Rivals first, player last (on top).
  [...race.cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0)).forEach(drawCar);
  ctx.restore();
  // Rain streaks (screen space).
  if (race.weather.includes('RAIN')) {
    ctx.strokeStyle = 'rgba(186,230,253,0.5)';
    ctx.lineWidth = 1.4;
    race.rainDrops.forEach((d) => {
      ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - 7, d.y + 18); ctx.stroke();
    });
  }
  drawHUD();
  // Countdown overlay.
  if (screen === 'countdown') {
    ctx.fillStyle = 'rgba(2,6,23,0.55)';
    ctx.fillRect(0, 0, HUD_X, VIEW_H);
    ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 120px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(countdownT > 2.2 ? '3' : countdownT > 1.2 ? '2' : countdownT > 0.2 ? '1' : 'GO!', 470, 400);
    ctx.font = 'bold 22px sans-serif'; ctx.fillStyle = '#38bdf8';
    ctx.fillText(CIRCUITS[race.circuitIdx].name.toUpperCase(), 470, 460);
    ctx.textAlign = 'left';
  }
  // Message banner.
  if (msg.text && raceTime < msg.until) {
    ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center';
    const w = ctx.measureText(msg.text).width + 40;
    ctx.fillStyle = 'rgba(2,6,23,0.8)';
    ctx.beginPath(); ctx.roundRect(470 - w / 2, 24, w, 40, 8); ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.fillText(msg.text, 470, 51);
    ctx.textAlign = 'left';
  }
  if (paused) {
    ctx.fillStyle = 'rgba(2,6,23,0.6)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 48px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('PAUSED', 640, 360);
    ctx.textAlign = 'left';
  }
}

function drawTitle() {
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // Neon rain backdrop: diagonal streaks.
  ctx.strokeStyle = 'rgba(56,189,248,0.12)';
  for (let i = 0; i < 40; i++) {
    const x = hash2(i, 3, SEED) * VIEW_W, y = hash2(i, 7, SEED) * VIEW_H;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 14, y + 44); ctx.stroke();
  }
  ctx.fillStyle = '#38bdf8'; ctx.font = 'bold 54px sans-serif';
  ctx.fillText('NEON MONSOON', 40, 72);
  ctx.fillStyle = '#fde047';
  ctx.fillText('GRAND PRIX', 40, 126);
  ctx.fillStyle = '#94a3b8'; ctx.font = '16px sans-serif';
  ctx.fillText(GAME_TAGLINE, 42, 152);
  ctx.fillStyle = '#34d399'; ctx.font = 'bold 15px sans-serif';
  ctx.fillText(`CREDITS ${career.credits.toLocaleString('en-US')} CR   ·   CHAMPIONSHIP PTS ${career.playerPoints}   ·   RACES ${career.racesDone}/7`, 42, 178);
  // Tabs.
  const tabs = [['race', 'RACE'], ['garage', 'GARAGE'], ['sponsors', 'SPONSORS']];
  tabs.forEach(([id, label], i) => {
    const x = 40 + i * 150;
    ctx.fillStyle = titleSel.tab === id ? '#38bdf8' : '#1e293b';
    ctx.beginPath(); ctx.roundRect(x, 196, 140, 30, 6); ctx.fill();
    ctx.fillStyle = titleSel.tab === id ? '#0f172a' : '#e2e8f0'; ctx.font = 'bold 14px sans-serif';
    ctx.fillText(label, x + 18, 216);
  });
  if (titleSel.tab === 'race') {
    ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 14px sans-serif';
    ctx.fillText('7 CIRCUITS — pick one (keys 1-7)', 40, 248);
    ctx.fillText('4 CARS — pick one (keys 1-4)', 600, 248);
    CIRCUITS.forEach((c, i) => {
      const y = 258 + i * 52;
      ctx.fillStyle = titleSel.circuit === i ? '#12365e' : '#111c33';
      ctx.beginPath(); ctx.roundRect(40, y, 520, 46, 6); ctx.fill();
      if (titleSel.circuit === i) { ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 15px sans-serif';
      ctx.fillText(`${i + 1}. ${c.name}`, 52, y + 19);
      ctx.fillStyle = '#94a3b8'; ctx.font = '12px sans-serif';
      ctx.fillText(`${c.place} · ${c.length_km} km · record ${c.record}`, 52, y + 36);
    });
    CARS.forEach((c, i) => {
      const y = 258 + i * 56;
      ctx.fillStyle = titleSel.car === i ? '#12365e' : '#111c33';
      ctx.beginPath(); ctx.roundRect(600, y, 300, 50, 6); ctx.fill();
      if (titleSel.car === i) { ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.fillStyle = c.color; ctx.fillRect(612, y + 14, 22, 22);
      ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 15px sans-serif';
      ctx.fillText(`${i + 1}. ${c.name} — ${c.team}`, 644, y + 20);
      ctx.fillStyle = '#94a3b8'; ctx.font = '12px sans-serif';
      ctx.fillText(`TOP ${c.top} km/h · ${c.blurb}`, 644, y + 38);
    });
    ctx.fillStyle = '#e2e8f0'; ctx.font = '12px sans-serif';
    ctx.fillText('RIVALS: K. Tanaka · M. Reyes · I. Halvorsen · D. Fontana · Z. Haddad · F. Novak · A. Okafor', 600, 500);
    ctx.fillText('SYSTEMS: nitro · drift · tyre wear + pit · slipstream · credits + upgrades · weather · damage · points + sponsors', 600, 522);
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.roundRect(40, 634, 380, 52, 8); ctx.fill();
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 20px sans-serif';
    ctx.fillText('▶  START RACE  (Enter)', 64, 668);
  } else if (titleSel.tab === 'garage') {
    ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 14px sans-serif';
    ctx.fillText('GARAGE — spend credits on upgrades (click a level box to buy)', 40, 248);
    UPGRADES.forEach((u, i) => {
      const y = 280 + i * 100;
      ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 16px sans-serif';
      ctx.fillText(`${u.name} — ${u.desc}   (level ${career.upgrades[u.id]}/5)`, 40, y);
      for (let lv = 0; lv < 5; lv++) {
        const x = 40 + lv * 90;
        const owned = lv < career.upgrades[u.id];
        const next = lv === career.upgrades[u.id];
        ctx.fillStyle = owned ? '#22c55e' : next ? '#f59e0b' : '#1e293b';
        ctx.beginPath(); ctx.roundRect(x, y + 12, 78, 40, 6); ctx.fill();
        ctx.fillStyle = '#0f172a'; ctx.font = 'bold 13px sans-serif';
        ctx.fillText(owned ? 'OWNED' : `${u.costs[lv]} CR`, x + 8, y + 37);
      }
    });
  } else {
    ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 14px sans-serif';
    ctx.fillText('SPONSOR CONTRACTS — finish the objective, bank the credits', 40, 248);
    career.sponsors.forEach((s, i) => {
      const y = 280 + i * 80;
      ctx.fillStyle = '#111c33';
      ctx.beginPath(); ctx.roundRect(40, y, 700, 62, 6); ctx.fill();
      ctx.fillStyle = s.done ? '#34d399' : '#f8fafc'; ctx.font = 'bold 16px sans-serif';
      ctx.fillText(`${s.done ? '✓ PAID' : '○ OPEN'}  ${s.brand} — ${s.objective}`, 56, y + 26);
      ctx.fillStyle = '#94a3b8'; ctx.font = '13px sans-serif';
      ctx.fillText(`Reward: +${s.reward} CR`, 56, y + 48);
    });
  }
  ctx.fillStyle = '#64748b'; ctx.font = '12px sans-serif';
  ctx.fillText('WASD drive · SPACE drift · SHIFT nitro · P pit · ESC pause — 5 laps, 8 cars, 7 circuits, 1 monsoon crown.', 40, 700);
}

function drawResults() {
  const r = race.result;
  const c = CIRCUITS[race.circuitIdx];
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = r.pos === 1 ? '#fde047' : '#38bdf8';
  ctx.font = 'bold 64px sans-serif';
  ctx.fillText(r.pos === 1 ? '🏆  P1 — RACE WIN' : `P${r.pos} — RACE COMPLETE`, 40, 96);
  ctx.fillStyle = '#e2e8f0'; ctx.font = '20px sans-serif';
  ctx.fillText(`${c.name} · ${c.place} · best lap ${fmtLapTime(bestLap)}`, 42, 132);
  ctx.fillStyle = '#34d399'; ctx.font = 'bold 22px sans-serif';
  ctx.fillText(`+${r.pts} CHAMPIONSHIP PTS   ·   +${r.payout} CR RACE PAYOUT`, 42, 168);
  // Standings table.
  const rows = [{ name: 'YOU', pts: career.playerPoints, you: true }, ...RIVALS.map((rv) => ({ name: rv.name, pts: career.points[rv.id] || 0 }))].sort((a, b) => b.pts - a.pts);
  ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 16px sans-serif';
  ctx.fillText('CHAMPIONSHIP STANDINGS', 40, 212);
  rows.forEach((row, i) => {
    const y = 228 + i * 40;
    ctx.fillStyle = row.you ? '#12365e' : '#111c33';
    ctx.beginPath(); ctx.roundRect(40, y, 560, 34, 6); ctx.fill();
    ctx.fillStyle = row.you ? '#fde047' : '#f8fafc'; ctx.font = 'bold 15px sans-serif';
    ctx.fillText(`${i + 1}. ${row.name}`, 56, y + 22);
    ctx.fillText(`${row.pts} PTS`, 500, y + 22);
  });
  // Sponsors status.
  ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 16px sans-serif';
  ctx.fillText('SPONSORS', 660, 212);
  career.sponsors.forEach((s, i) => {
    ctx.fillStyle = s.done ? '#34d399' : '#94a3b8'; ctx.font = '14px sans-serif';
    ctx.fillText(`${s.done ? '✓' : '○'} ${s.brand} — ${s.objective} (+${s.reward} CR)`, 660, 250 + i * 28);
  });
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath(); ctx.roundRect(40, 600, 380, 56, 8); ctx.fill();
  ctx.fillStyle = '#0f172a'; ctx.font = 'bold 20px sans-serif';
  ctx.fillText('▶  NEXT CIRCUIT  (Enter)', 64, 636);
}

function render() {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  if (screen === 'title') drawTitle();
  else if (screen === 'standings') drawResults();
  else if (screen === 'results') drawResults();
  else drawRace();
}

function frame(t) {
  if (SHOT) return; // staged: one frame already rendered
  step(1 / 60);
  render();
  requestAnimationFrame(frame);
}

// ---- boot ----
if (SHOT) {
  const kind = ['cover', 'pit', 'rain', 'podium'].includes(SHOT) ? SHOT : 'cover';
  stageShot(kind);
  document.title = `${GAME_TITLE} — shot:${kind}`;
} else {
  document.title = GAME_TITLE;
  requestAnimationFrame(frame);
}


