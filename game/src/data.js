// Neon Monsoon Grand Prix — championship data: 7 circuits, 7 rivals, 4 cars,
// 3 sponsor contracts, upgrade shop. All names original; no commercial IP.

export const GAME_TITLE = 'Neon Monsoon Grand Prix';
export const GAME_TAGLINE = 'Seven storms. Seven rivals. One monsoon crown.';

// Circuits: control points in metres (world ~2600x1700). width = half-width of asphalt.
export const CIRCUITS = [
  {
    id: 'harbor', name: 'Harbor Lights Circuit', place: 'Port Meridian — night street',
    length_km: 4.2, width: 46, grip: 1.0, weather: ['DRY', 'LIGHT RAIN', 'LIGHT RAIN'],
    record: '1:38.214 — K. Tanaka', blurb: 'Neon docks, wet cobbles, a harbour wall that forgives nothing.',
    pts: [[-900, -420], [-420, -560], [120, -520], [620, -430], [950, -180], [880, 220], [520, 420], [60, 520], [-420, 460], [-860, 180]],
  },
  {
    id: 'volcano', name: 'Volcano Ridge Pass', place: 'Mount Asha — mountain climb',
    length_km: 5.8, width: 42, grip: 0.97, weather: ['DRY', 'WIND', 'DRY'],
    record: '2:11.902 — M. Reyes', blurb: 'Eleven hairpins up a live volcano. Brakes die here first.',
    pts: [[-820, -300], [-500, -620], [-80, -580], [240, -300], [620, -520], [920, -260], [700, 120], [900, 480], [380, 560], [-120, 380], [-620, 520], [-950, 120]],
  },
  {
    id: 'dune', name: 'Dune Mirage Speedway', place: 'Erg Halcyon — desert oval',
    length_km: 3.6, width: 52, grip: 0.94, weather: ['DRY', 'WIND', 'DRY'],
    record: '1:21.447 — Z. Haddad', blurb: 'A fast oval where the sand drifts across the racing line.',
    pts: [[-950, -260], [-500, -520], [100, -560], [700, -480], [980, -140], [760, 260], [220, 480], [-420, 440], [-920, 140]],
  },
  {
    id: 'glacier', name: 'Glacier Strait Run', place: 'Fjord Kald — ice coast',
    length_km: 5.1, width: 44, grip: 0.88, weather: ['LIGHT RAIN', 'HEAVY RAIN', 'WIND'],
    record: '2:04.631 — I. Halvorsen', blurb: 'Black ice between fjord walls. The grip you trust is a rumour.',
    pts: [[-880, -380], [-380, -540], [220, -500], [700, -560], [960, -220], [820, 200], [980, 520], [420, 560], [-80, 340], [-560, 540], [-960, 160]],
  },
  {
    id: 'bamboo', name: 'Bamboo Forest Sprint', place: 'Kiri Valley — forest technical',
    length_km: 4.6, width: 40, grip: 0.98, weather: ['LIGHT RAIN', 'DRY', 'LIGHT RAIN'],
    record: '1:52.088 — D. Fontana', blurb: 'Narrow, green, relentless. One racing line, no forgiveness.',
    pts: [[-840, -200], [-560, -560], [-60, -480], [320, -600], [760, -420], [940, -60], [640, 260], [840, 520], [300, 540], [-220, 420], [-640, 520], [-960, 240]],
  },
  {
    id: 'cobble', name: 'Old Town Cobble Ring', place: 'Vieux Quartier — tight city',
    length_km: 3.1, width: 38, grip: 0.95, weather: ['DRY', 'LIGHT RAIN', 'DRY'],
    record: '1:14.975 — F. Novak', blurb: 'Ninety-degree corners, café terraces, and a fountain chicane.',
    pts: [[-780, -320], [-340, -500], [180, -460], [620, -520], [900, -260], [820, 140], [880, 460], [420, 520], [-80, 420], [-520, 520], [-900, 220]],
  },
  {
    id: 'storm', name: 'Storm Coast Cliffs', place: 'Cape Tempest — coastal storm',
    length_km: 6.4, width: 46, grip: 0.9, weather: ['HEAVY RAIN', 'HEAVY RAIN', 'WIND'],
    record: '2:24.310 — A. Okafor', blurb: 'The finale. Rain sideways, cliffs on the left, glory on the right.',
    pts: [[-920, -420], [-460, -580], [60, -520], [560, -620], [940, -360], [880, 40], [960, 420], [520, 560], [0, 420], [-480, 560], [-900, 260]],
  },
];

// Rivals: name, tag, country, skill (0-1 target-speed factor), colour, car.
export const RIVALS = [
  { id: 'kira', name: 'Kira Tanaka', tag: 'Slipstream', country: 'JPN', skill: 0.97, color: '#22d3ee', car: 'Comet S-9' },
  { id: 'marco', name: 'Marco Reyes', tag: 'El Toro', country: 'ESP', skill: 0.94, color: '#ef4444', car: 'Hornet GT' },
  { id: 'ingrid', name: 'Ingrid Halvorsen', tag: 'Ice Queen', country: 'NOR', skill: 0.92, color: '#e2e8f0', car: 'Bulwark X' },
  { id: 'dario', name: 'Dario Fontana', tag: 'The Professor', country: 'ITA', skill: 0.9, color: '#22c55e', car: 'Comet S-9' },
  { id: 'zara', name: 'Zara Haddad', tag: 'Sandstorm', country: 'MAR', skill: 0.88, color: '#f97316', car: 'Spark EV' },
  { id: 'felix', name: 'Felix Novak', tag: 'Lucky', country: 'CZE', skill: 0.86, color: '#eab308', car: 'Hornet GT' },
  { id: 'amara', name: 'Amara Okafor', tag: 'Thunder', country: 'NGA', skill: 0.84, color: '#a855f7', car: 'Bulwark X' },
];

// Player cars: top speed km/h, accel & grip factors, toughness, special.
export const CARS = [
  { id: 'comet', name: 'Comet S-9', team: 'Falcon Works', top: 218, accel: 1.0, grip: 1.0, tough: 1.0, color: '#38bdf8', blurb: 'Balanced. Does everything well, nothing badly.' },
  { id: 'hornet', name: 'Hornet GT', team: 'Viper Dynamics', top: 232, accel: 0.94, grip: 0.94, tough: 0.7, color: '#f43f5e', blurb: 'Fastest in a straight line. Fragile in a fight.' },
  { id: 'bulwark', name: 'Bulwark X', team: 'Titan Motors', top: 204, accel: 1.06, grip: 1.08, tough: 1.4, color: '#f59e0b', blurb: 'Grips like a vice. Shrugs off contact.' },
  { id: 'spark', name: 'Spark EV', team: 'Zephyr Electric', top: 210, accel: 1.14, grip: 0.98, tough: 1.0, color: '#34d399', blurb: 'Instant torque, +20% nitro tank. Quiet, then gone.' },
];

// Sponsor contracts: objective + credit reward.
export const SPONSORS = [
  { id: 'volt', brand: 'VOLT ENERGY', objective: 'Finish Top 3 at Harbor Lights', reward: 800, done: false },
  { id: 'aerodrink', brand: 'AERODRINK', objective: 'Win a race in the rain', reward: 1200, done: false },
  { id: 'titan', brand: 'TITAN TYRES', objective: '3 slipstream overtakes in one race', reward: 500, done: false },
];

// Upgrade shop: Engine / Tyres / Nitro, levels 0-5.
export const UPGRADES = [
  { id: 'E', name: 'ENGINE', desc: '+4% top speed per level', costs: [400, 800, 1400, 2200, 3200] },
  { id: 'T', name: 'TYRES', desc: '+3% grip, slower wear per level', costs: [400, 800, 1400, 2200, 3200] },
  { id: 'N', name: 'NITRO', desc: '+15% tank, faster refill per level', costs: [400, 800, 1400, 2200, 3200] },
];

export const LAPS = 5;
export const START_CREDITS = 1500;
