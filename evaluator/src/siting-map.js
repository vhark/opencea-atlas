/* National greenhouse cooling siting map domain logic.
 * Pure ES module: zero DOM, zero Node I/O. Runs unmodified src/physics.js::classifyWeather
 * and src/config.js::makeScenario so map classifications cannot diverge from the Site Evaluator. */

import {classifyWeather, localClock, weatherState, wetBulb, dewPoint} from './physics.js';
import {makeScenario, MODEL_VERSION} from './config.js';
import {PROVIDERS} from './providers.js';

export {MODEL_VERSION, weatherState, wetBulb, dewPoint};

/** Moisture contract matching src/weather.js::fetchWeather({ provider: 'nasa' }). */
export const NASA_MOISTURE = Object.freeze({
  authoritative: 'rh',
  rhReference: 'water',
  dewPointReference: 'unknown',
});

/** Moisture contract for US NOAA NCEI GHCNh / ASOS METAR stations.
 * Federal Meteorological Handbook No. 1 (FMH-1) specifies dew point is calculated
 * with respect to liquid water at all temperatures, including subfreezing dew points. */
export const GHCNH_MOISTURE = Object.freeze({
  authoritative: 'dewPointC',
  rhReference: 'water',
  dewPointReference: 'water',
});

/** Convert a 4-letter US ICAO identifier to the station code expected by IEM ASOS.
 * CONUS K-prefixed 4-letter alpha codes strip the leading K (KDEN -> DEN); AK/HI/PR
 * (PANC, PHNL, TJSJ) and non-alpha codes keep their full 3-4 character identifier. */
export function formatIemStationCode(icao) {
  const code = String(icao ?? '').trim().toUpperCase();
  if (!code) return null;
  if (/^K[A-Z]{3}$/.test(code)) return code.slice(1);
  return /^[A-Z0-9]{3,4}$/.test(code) ? code : null;
}

/** Ordered 5-class siting strategy table (precedence order matches classifySitingProfile). */
export const SITING_CLASSES = Object.freeze([
  Object.freeze({
    id: 'passive_vent_heating',
    precedence: 1,
    label: 'Passive vent + heating',
    shortLabel: 'Passive vent',
    colorDark: '#5AA3D6',
    colorLight: '#2E6B9E',
    structureFit: 'Vented greenhouse with thermal curtains, heating, dehumidification (marine), or lighting (high latitude); evaporative pads rarely needed',
    summary: 'Cooling demand is under 300 h/yr; passive ventilation and heating dominate seasonal climate control.',
  }),
  Object.freeze({
    id: 'pad_vent_strong',
    precedence: 2,
    label: 'Pad-and-fan strong fit',
    shortLabel: 'Pad + fan',
    colorDark: '#52E619',
    colorLight: '#3D8B04',
    structureFit: 'Gutter-connected vented greenhouse with evaporative pad-and-fan cooling',
    summary: 'Evaporative pads clear the temperature margin and moisture ceiling in at least 70% of cooling-demand hours with under 15% pad-ineffective share.',
  }),
  Object.freeze({
    id: 'closed_mechanical',
    precedence: 3,
    label: 'Closed / mechanical cooling',
    shortLabel: 'Mechanical',
    colorDark: '#E04F5F',
    colorLight: '#C23646',
    structureFit: 'Tightly sealed semi-closed greenhouse or insulated indoor facility with mechanical cooling (chiller/DX) and dedicated dehumidification',
    summary: 'At least 1,500 pad-ineffective hours/yr with under 25% pad-effective share; ambient humidity or heat defeats evaporative pads across the cooling season.',
  }),
  Object.freeze({
    id: 'pad_vent_shade_fog',
    precedence: 4,
    label: 'Pad-and-fan + shade / fog',
    shortLabel: 'Pad + shade/fog',
    colorDark: '#E8A020',
    colorLight: '#C47B0E',
    structureFit: 'Pad-and-fan primary cooling paired with shade curtains, high-pressure fog, or peak mechanical assist for midday heat or monsoon spikes',
    summary: 'Evaporative pads cover at least 45% of cooling-demand hours (or 40% pad-effective), with shade, fog, or peak assist needed during hot-season extremes.',
  }),
  Object.freeze({
    id: 'hybrid_semi_closed',
    precedence: 5,
    label: 'Semi-closed / hybrid',
    shortLabel: 'Semi-closed',
    colorDark: '#AE7CE8',
    colorLight: '#7348A8',
    structureFit: 'Semi-closed positive-pressure greenhouse or vented greenhouse with mechanical cooling and condensing dehumidification during humid summer months',
    summary: 'Mixed cooling season where evaporative pads work part of the year but humid summer periods require mechanical cooling and condensing dehumidification.',
  }),
]);

export const SITING_CLASS_BY_ID = Object.freeze(
  Object.fromEntries(SITING_CLASSES.map(entry => [entry.id, entry]))
);

export const SITING_CLASS_IDS = Object.freeze(SITING_CLASSES.map(entry => entry.id));

/** Two-sided 90% Student-t critical values (alpha = 0.10, upper tail p = 0.95) for df = 1..25. */
export const STUDENT_T_90 = Object.freeze({
  1: 6.3138,
  2: 2.9200,
  3: 2.3534,
  4: 2.1318,
  5: 2.0150,
  6: 1.9432,
  7: 1.8946,
  8: 1.8595,
  9: 1.8331,
  10: 1.8125,
  11: 1.7959,
  12: 1.7823,
  13: 1.7709,
  14: 1.7613,
  15: 1.7531,
  16: 1.7459,
  17: 1.7396,
  18: 1.7341,
  19: 1.7291,
  20: 1.7247,
  21: 1.7207,
  22: 1.7171,
  23: 1.7139,
  24: 1.7109,
  25: 1.7081,
});

export function studentT90(df) {
  const k = Math.round(df);
  if (!Number.isFinite(k) || k < 1) return null;
  if (Object.hasOwn(STUDENT_T_90, k)) return STUDENT_T_90[k];
  // Cornish-Fisher approximation for df > 25 (two-sided 90%, z = 1.6448536).
  const z = 1.6448536269514722;
  return z + (z ** 3 + z) / (4 * k) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * k * k);
}

const posNum = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * Strict ordered 5-class total partition from docs/NATIONAL-SITING-MAP-DESIGN.md.
 * Zero gaps, zero overlaps, scale-free ratios for long-season dry sites.
 */
export function classifySitingProfile({
  coolingDemandHours = null,
  padEffectiveHours = 0,
  padMarginalHours = 0,
  padIneffectiveHours = 0,
  padTempFailHours = 0,
  padMoistFailHours = 0,
} = {}) {
  const PE = posNum(padEffectiveHours);
  const PM = posNum(padMarginalHours);
  const PI = posNum(padIneffectiveHours);
  const sumCD = PE + PM + PI;
  const CD = coolingDemandHours !== null && Number.isFinite(coolingDemandHours) && coolingDemandHours >= 0
    ? coolingDemandHours
    : sumCD;
  const denom = sumCD > 0 ? sumCD : CD;
  const padEffShare = denom > 0 ? PE / denom : 0;
  const padUsableShare = denom > 0 ? (PE + PM) / denom : 0;
  const piShare = denom > 0 ? PI / denom : 0;

  let id;
  if (CD < 300) {
    id = 'passive_vent_heating';
  } else if (padEffShare >= 0.70 && piShare < 0.15) {
    id = 'pad_vent_strong';
  } else if (PI >= 1500 && padEffShare < 0.25) {
    id = 'closed_mechanical';
  } else if (padUsableShare >= 0.45 || padEffShare >= 0.40) {
    id = 'pad_vent_shade_fog';
  } else {
    id = 'hybrid_semi_closed';
  }

  return {
    ...SITING_CLASS_BY_ID[id],
    coolingDemandHours: CD,
    padEffShare,
    padUsableShare,
    piShare,
    padTempFailHours: posNum(padTempFailHours),
    padMoistFailHours: posNum(padMoistFailHours),
  };
}

/**
 * Ordinary Least Squares linear trend over n (year, value) pairs with exact Student-t
 * 90% confidence interval (mean trend line) and 90% prediction interval (single future year).
 */
export function fitLinearTrend(
  yearValues,
  targetYear = 2035,
  {minValue = -Infinity, maxValue = Infinity} = {}
) {
  if (!Array.isArray(yearValues)) return null;
  const pts = [];
  for (const item of yearValues) {
    const year = Array.isArray(item) ? item[0] : item?.year;
    const value = Array.isArray(item) ? item[1] : item?.value;
    if (typeof year === 'number' && Number.isFinite(year) && typeof value === 'number' && Number.isFinite(value)) {
      pts.push({year, value});
    }
  }
  const n = pts.length;
  if (n < 3) return null;
  pts.sort((a, b) => a.year - b.year);

  let sumT = 0;
  let sumY = 0;
  for (const p of pts) {
    sumT += p.year;
    sumY += p.value;
  }
  const tMean = sumT / n;
  const yMean = sumY / n;

  let sxx = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p.year - tMean;
    sxx += dx * dx;
    sxy += dx * (p.value - yMean);
  }
  if (!(sxx > 0)) return null;

  const slope = sxy / sxx;
  const intercept = yMean - slope * tMean;

  let sse = 0;
  for (const p of pts) {
    const resid = p.value - (yMean + slope * (p.year - tMean));
    sse += resid * resid;
  }
  sse = Math.max(0, sse);

  const df = n - 2;
  const s2 = sse / df;
  const residualSD = Math.sqrt(s2);
  const seSlope = Math.sqrt(s2 / sxx);
  const tCrit = studentT90(df);

  const firstYear = pts[0].year;
  const lastYear = pts[n - 1].year;
  const xStar = targetYear - tMean;

  const clampVal = v => Math.max(minValue, Math.min(maxValue, v));
  const fittedFirstRaw = yMean + slope * (firstYear - tMean);
  const fittedLastRaw = yMean + slope * (lastYear - tMean);
  const projectedTargetRaw = yMean + slope * xStar;

  const ci90HalfWidth = tCrit * Math.sqrt(s2 * (1 / n + (xStar * xStar) / sxx));
  const pi90HalfWidth = tCrit * Math.sqrt(s2 * (1 + 1 / n + (xStar * xStar) / sxx));

  const significant90 = seSlope > 0
    ? Math.abs(slope) > tCrit * seSlope
    : Math.abs(slope) > 1e-12;

  const half = Math.floor(n / 2);
  const earlySlice = pts.slice(0, half);
  const lateSlice = pts.slice(n - half);
  const meanOf = arr => arr.reduce((acc, p) => acc + p.value, 0) / arr.length;
  const fiveYearShift = half > 0 ? meanOf(lateSlice) - meanOf(earlySlice) : 0;

  return {
    n,
    df,
    firstYear,
    lastYear,
    targetYear,
    slope,
    intercept,
    seSlope,
    residualSD,
    tCrit90: tCrit,
    fittedFirst: clampVal(fittedFirstRaw),
    fittedLast: clampVal(fittedLastRaw),
    projectedTarget: clampVal(projectedTargetRaw),
    projectedTargetUnclamped: projectedTargetRaw,
    ci90HalfWidth,
    pi90HalfWidth,
    ci90Low: clampVal(projectedTargetRaw - ci90HalfWidth),
    ci90High: clampVal(projectedTargetRaw + ci90HalfWidth),
    pi90Low: clampVal(projectedTargetRaw - pi90HalfWidth),
    pi90High: clampVal(projectedTargetRaw + pi90HalfWidth),
    significant90,
    fiveYearShift,
  };
}

const HOUR_TREND_BOUNDS = Object.freeze({minValue: 0, maxValue: 8760});
const CDH_TREND_BOUNDS = Object.freeze({minValue: 0, maxValue: Infinity});

/**
 * Consistent OLS-to-OLS siting-class shift comparison between fitted last baseline year
 * (e.g. 2025) and linearly extrapolated target year (default 2035).
 * Sets classShift2035 = true ONLY when the class changes AND the 90% CI on either
 * padIneffectiveHours slope or coolingDegreeHours slope excludes zero.
 */
export function projectSitingShift(yearlyRows, targetYear = 2035) {
  const fit = (key, bounds) => fitLinearTrend(
    yearlyRows.map(r => ({year: r.year, value: r[key]})),
    targetYear,
    bounds
  );
  const trends = {
    padEffectiveHours: fit('padEffectiveHours', HOUR_TREND_BOUNDS),
    padMarginalHours: fit('padMarginalHours', HOUR_TREND_BOUNDS),
    padIneffectiveHours: fit('padIneffectiveHours', HOUR_TREND_BOUNDS),
    padTempFailHours: fit('padTempFailHours', HOUR_TREND_BOUNDS),
    padMoistFailHours: fit('padMoistFailHours', HOUR_TREND_BOUNDS),
    coolingDegreeHours: fit('coolingDegreeHours', CDH_TREND_BOUNDS),
    highWetBulbHours: fit('highWetBulbHours', HOUR_TREND_BOUNDS),
  };

  if (!trends.padIneffectiveHours) {
    return {
      trends,
      olsLast: null,
      olsTarget: null,
      classAtLastYear: null,
      classAtTargetYear: null,
      rawClassChanged: false,
      significantTrend: false,
      classShift2035: false,
    };
  }

  const olsLast = {
    padEffectiveHours: trends.padEffectiveHours.fittedLast,
    padMarginalHours: trends.padMarginalHours.fittedLast,
    padIneffectiveHours: trends.padIneffectiveHours.fittedLast,
    padTempFailHours: trends.padTempFailHours.fittedLast,
    padMoistFailHours: trends.padMoistFailHours.fittedLast,
  };
  const olsTarget = {
    padEffectiveHours: trends.padEffectiveHours.projectedTarget,
    padMarginalHours: trends.padMarginalHours.projectedTarget,
    padIneffectiveHours: trends.padIneffectiveHours.projectedTarget,
    padTempFailHours: trends.padTempFailHours.projectedTarget,
    padMoistFailHours: trends.padMoistFailHours.projectedTarget,
  };

  const classLast = classifySitingProfile(olsLast);
  const classTarget = classifySitingProfile(olsTarget);
  const rawClassChanged = classLast.id !== classTarget.id;
  const significantTrend = Boolean(
    trends.padIneffectiveHours.significant90 || trends.coolingDegreeHours?.significant90
  );

  return {
    trends,
    olsLast,
    olsTarget,
    classAtLastYear: classLast.id,
    classAtTargetYear: classTarget.id,
    rawClassChanged,
    significantTrend,
    classShift2035: rawClassChanged && significantTrend,
  };
}

function quantile(sorted, p) {
  if (!sorted.length) return 0;
  const at = (sorted.length - 1) * p;
  const lo = Math.floor(at);
  return sorted[lo] + (sorted[Math.ceil(at)] - sorted[lo]) * (at - lo);
}

function median(values) {
  const sorted = values.filter(v => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  return sorted.length ? quantile(sorted, 0.5) : 0;
}

/**
 * Ranked 0.4% exceedance dry-bulb (with coincident wet-bulb from the same hour) and 0.4% wet-bulb,
 * matching src/metrics.js::designHours exactly (index = Math.floor(n * 0.004) in descending order,
 * preserving chronological tie order).
 */
function computeExceedance04(temps, wetBulbs, count) {
  if (count <= 0) return {dryBulb04C: null, coincidentWetBulb04C: null, wetBulb04C: null};
  const idxDb = new Array(count);
  const idxWb = new Array(count);
  for (let i = 0; i < count; i++) {
    idxDb[i] = i;
    idxWb[i] = i;
  }
  idxDb.sort((a, b) => (temps[b] - temps[a]) || (a - b));
  idxWb.sort((a, b) => (wetBulbs[b] - wetBulbs[a]) || (a - b));
  const pos = Math.min(count - 1, Math.floor(count * 0.004));
  const dbHour = idxDb[pos];
  const wbHour = idxWb[pos];
  return {
    dryBulb04C: temps[dbHour],
    coincidentWetBulb04C: wetBulbs[dbHour],
    wetBulb04C: wetBulbs[wbHour],
  };
}

function emptyYearBucket(year) {
  return {
    year,
    validHours: 0,
    missingHours: 0,
    coolingDemandHours: 0,
    padEffectiveHours: 0,
    padMarginalHours: 0,
    padIneffectiveHours: 0,
    padTempFailHours: 0,
    padMoistFailHours: 0,
    passiveVentCoolDryHours: 0,
    heatingHours: 0,
    coolingDegreeHours: 0,
    highWetBulbHours: 0,
  };
}

const MEDIAN_KEYS = [
  'coolingDemandHours',
  'padEffectiveHours',
  'padMarginalHours',
  'padIneffectiveHours',
  'padTempFailHours',
  'padMoistFailHours',
  'passiveVentCoolDryHours',
  'heatingHours',
  'coolingDegreeHours',
  'highWetBulbHours',
];

/**
 * Precompute local calendar year for each hour index in a contiguous UTC hourly array.
 * Verified bit-for-bit identical to localClock(time, timezone).date.slice(0, 4).
 */
export function buildLocalYearTable(startUtcMs, count, timezone) {
  const years = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    years[i] = Number(localClock(startUtcMs + i * 3600000, timezone).date.slice(0, 4));
  }
  return years;
}

/**
 * Summarize multi-year hourly weather for one grid cell or weather station using unmodified
 * src/physics.js::classifyWeather and src/config.js::makeScenario('greenhouse', 'bench', cropKey).
 *
 * When minAnnualCompleteness > 0 (e.g. 0.85 for surface stations), years below the completeness
 * threshold are kept in `yearly` with `qualifying: false` and excluded from `medians` and OLS
 * trends so missing station outages never distort siting classes or multi-year slopes.
 */
export function summarizeCellYears(hours, timezone, cropKey, options = {}) {
  const {
    startYear = null,
    endYear = null,
    targetYear = 2035,
    yearByIndex = null,
    minAnnualCompleteness = 0,
    scenarioOverrides = null,
  } = options;

  const scenario = {
    ...makeScenario('greenhouse', 'bench', cropKey),
    ...(scenarioOverrides || {}),
    timezone,
  };
  const byYear = new Map();
  const temps = new Float64Array(hours.length);
  const wetBulbs = new Float64Array(hours.length);
  let validCount = 0;
  let missingCount = 0;

  for (let i = 0; i < hours.length; i++) {
    const hour = hours[i];
    const year = yearByIndex
      ? yearByIndex[i]
      : Number(localClock(hour.time, timezone).date.slice(0, 4));
    if (startYear !== null && year < startYear) continue;
    if (endYear !== null && year > endYear) continue;

    let row = byYear.get(year);
    if (!row) {
      row = emptyYearBucket(year);
      byYear.set(year, row);
    }

    const c = classifyWeather(hour, scenario);
    if (!c.valid) {
      row.missingHours++;
      missingCount++;
      continue;
    }

    row.validHours++;
    temps[validCount] = hour.tempC;
    wetBulbs[validCount] = c.wetBulbC;
    validCount++;

    if (c.mode === 'PAD_EFFECTIVE') {
      row.padEffectiveHours++;
      row.coolingDemandHours++;
    } else if (c.mode === 'PAD_MARGINAL') {
      row.padMarginalHours++;
      row.coolingDemandHours++;
    } else if (c.mode === 'PAD_INEFFECTIVE_DEHU_NEEDED') {
      row.padIneffectiveHours++;
      row.coolingDemandHours++;
      if (c.flags.includes('PAD_TEMPERATURE_LIMIT')) row.padTempFailHours++;
      if (c.flags.includes('PAD_MOISTURE_LIMIT')) row.padMoistFailHours++;
    } else if (c.mode === 'PASSIVE_VENT_COOL_DRY') {
      row.passiveVentCoolDryHours++;
    } else if (
      c.mode === 'HEAT_MIN_VENT' ||
      c.mode === 'HEAT_VENT_HUMID' ||
      c.mode === 'HEAT_MAJOR_VENT_DRY'
    ) {
      row.heatingHours++;
    }

    if (hour.tempC > c.maxTempC) {
      row.coolingDegreeHours += hour.tempC - c.maxTempC;
    }
    if (c.wetBulbC > 20) {
      row.highWetBulbHours++;
    }
  }

  const yearly = [...byYear.values()].sort((a, b) => a.year - b.year);
  for (const row of yearly) {
    const total = row.validHours + row.missingHours;
    row.completeness = total > 0 ? row.validHours / total : 0;
    row.qualifying = minAnnualCompleteness > 0 ? row.completeness >= minAnnualCompleteness : true;
  }
  const activeYears = minAnnualCompleteness > 0
    ? yearly.filter(r => r.qualifying)
    : yearly;
  const statsYears = activeYears.length ? activeYears : yearly;

  const medians = Object.fromEntries(
    MEDIAN_KEYS.map(key => [key, median(statsYears.map(r => r[key]))])
  );
  const baseline = classifySitingProfile(medians);
  const projection = projectSitingShift(statsYears, targetYear);
  const exceedance = computeExceedance04(temps, wetBulbs, validCount);

  return {
    crop: cropKey,
    timezone,
    modelVersion: MODEL_VERSION,
    years: yearly.map(r => r.year),
    qualifyingYears: statsYears.map(r => r.year),
    validHoursTotal: validCount,
    missingHoursTotal: missingCount,
    yearly,
    medians,
    baselineClass: baseline.id,
    padEffShare: baseline.padEffShare,
    padUsableShare: baseline.padUsableShare,
    piShare: baseline.piShare,
    exceedance,
    trends: projection.trends,
    classAtLastYear: projection.classAtLastYear,
    classAtTargetYear: projection.classAtTargetYear,
    classShift2035: projection.classShift2035,
  };
}

/**
 * Parse Site Evaluator deep-link query parameters (?zip=XXXXX&provider=iem&station=DEN).
 * Strictly preserves 5-digit ZIP strings (including leading zeros), validates provider IDs,
 * and validates optional station identifiers (3-4 char ICAO/IEM or 11-digit NCEI ID).
 */
export function parseEvaluatorQuery(search, allowedProviders = Object.keys(PROVIDERS)) {
  if (!search) return {zip: null, provider: null, station: null};
  const params = search instanceof URLSearchParams
    ? search
    : new URLSearchParams(String(search).startsWith('?') ? String(search) : `?${search}`);
  const allowed = new Set(allowedProviders);

  const rawZip = params.get('zip');
  const trimmedZip = rawZip == null ? '' : rawZip.trim();
  const zip = /^\d{5}$/.test(trimmedZip) ? trimmedZip : null;

  const rawProvider = params.get('provider');
  const trimmedProvider = rawProvider == null ? '' : rawProvider.trim().toLowerCase();
  const provider = allowed.has(trimmedProvider) ? trimmedProvider : null;

  const rawStation = params.get('station');
  const trimmedStation = rawStation == null ? '' : rawStation.trim().toUpperCase();
  const station = /^(?:[A-Z0-9]{3,4}|\d{11})$/.test(trimmedStation) ? trimmedStation : null;

  return {zip, provider, station};
}
