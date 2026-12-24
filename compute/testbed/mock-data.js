// Deterministic mock dataset generator for compute benchmark testbed.
// No external dependencies — seeded PRNG (mulberry32) guarantees identical
// output for the same rowCount on every call.

const SEED = 0xdeadbeef;

// mulberry32 — fast, good distribution, single 32-bit state
function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

const CATEGORIES = Array.from({ length: 50 }, (_, i) => `cat-${String(i).padStart(2, '0')}`);
const REGIONS = ['north', 'south', 'east', 'west', 'northeast', 'northwest', 'southeast', 'southwest'];

// Box–Muller transform for normal-ish distribution
function normalSample(rand, mean, stddev) {
  const u1 = rand();
  const u2 = rand();
  const z = Math.sqrt(-2 * Math.log(u1 + 1e-10)) * Math.cos(2 * Math.PI * u2);
  return mean + stddev * z;
}

// Days from 2024-01-01 to 2025-12-31 = 731 days (2024 is leap)
const EPOCH_START = new Date('2024-01-01').getTime();
const DATE_RANGE_DAYS = 731;

function daysSinceEpoch(dayOffset) {
  const ms = EPOCH_START + dayOffset * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

// Weighted rating 1-5, toward 3-4
// weights: 1→0.08, 2→0.15, 3→0.30, 4→0.32, 5→0.15
const RATING_THRESHOLDS = [0.08, 0.23, 0.53, 0.85, 1.00];
function weightedRating(r) {
  for (let i = 0; i < RATING_THRESHOLDS.length; i++) {
    if (r < RATING_THRESHOLDS[i]) return i + 1;
  }
  return 5;
}

export const columns = [
  { name: 'id',       type: 'int',    description: 'Sequential row id' },
  { name: 'category', type: 'string', description: '50 categories cat-00..cat-49' },
  { name: 'amount',   type: 'float',  description: 'Normal ~ mean=1000 stddev=500 clamped > 0' },
  { name: 'price',    type: 'float',  description: 'Uniform 1.00–999.99, 2 dp' },
  { name: 'quantity', type: 'int',    description: 'Uniform 1–500' },
  { name: 'date',     type: 'string', description: 'ISO date 2024-01-01..2025-12-31' },
  { name: 'region',   type: 'string', description: '8 regions' },
  { name: 'score',    type: 'float',  description: 'Uniform 0.0–100.0' },
  { name: 'rating',   type: 'int',    description: '1–5 weighted toward 3-4' },
  { name: 'flag',     type: 'bool',   description: '30% true' },
  { name: 'lat',      type: 'float',  description: '-90..90' },
  { name: 'lng',      type: 'float',  description: '-180..180' },
];

export function generateData(rowCount = 200_000) {
  const rand = mulberry32(SEED);
  const rows = new Array(rowCount);

  for (let i = 0; i < rowCount; i++) {
    const rawAmount = normalSample(rand, 1000, 500);
    const dayOffset = Math.floor(rand() * DATE_RANGE_DAYS);

    rows[i] = {
      id:       i,
      category: CATEGORIES[Math.floor(rand() * 50)],
      amount:   Math.max(0.01, +rawAmount.toFixed(4)),
      price:    +(1 + rand() * 998.99).toFixed(2),
      quantity: 1 + Math.floor(rand() * 500),
      date:     daysSinceEpoch(dayOffset),
      region:   REGIONS[Math.floor(rand() * 8)],
      score:    +(rand() * 100).toFixed(4),
      rating:   weightedRating(rand()),
      flag:     rand() < 0.3,
      lat:      +(-90 + rand() * 180).toFixed(6),
      lng:      +(-180 + rand() * 360).toFixed(6),
    };
  }

  return { rows, columns };
}

export function generateTypedData(rowCount = 200_000) {
  const rand = mulberry32(SEED);

  const ids        = new Int32Array(rowCount);
  const categories = new Int32Array(rowCount);
  const amounts    = new Float64Array(rowCount);
  const prices     = new Float64Array(rowCount);
  const quantities = new Int32Array(rowCount);
  const dates      = new Int32Array(rowCount);
  const regions    = new Int32Array(rowCount);
  const scores     = new Float64Array(rowCount);
  const ratings    = new Int32Array(rowCount);
  const flags      = new Uint8Array(rowCount);
  const lats       = new Float64Array(rowCount);
  const lngs       = new Float64Array(rowCount);

  for (let i = 0; i < rowCount; i++) {
    const rawAmount = normalSample(rand, 1000, 500);
    const dayOffset = Math.floor(rand() * DATE_RANGE_DAYS);

    ids[i]        = i;
    categories[i] = Math.floor(rand() * 50);
    amounts[i]    = Math.max(0.01, rawAmount);
    prices[i]     = +(1 + rand() * 998.99).toFixed(2);
    quantities[i] = 1 + Math.floor(rand() * 500);
    dates[i]      = dayOffset;
    regions[i]    = Math.floor(rand() * 8);
    scores[i]     = rand() * 100;
    ratings[i]    = weightedRating(rand());
    flags[i]      = rand() < 0.3 ? 1 : 0;
    lats[i]       = -90 + rand() * 180;
    lngs[i]       = -180 + rand() * 360;
  }

  return {
    ids, categories, amounts, prices, quantities,
    dates, regions, scores, ratings, flags, lats, lngs,
    rowCount,
    // convenience maps
    categoryNames: CATEGORIES,
    regionNames: REGIONS,
  };
}
