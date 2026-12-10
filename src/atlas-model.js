/**
 * Pure domain model for the OpenCEA Atlas integrated viewer.
 * Zero DOM, zero I/O, zero runtime dependencies.
 *
 * Strictly joins separate OpenCEA Atlas datasets in memory using US Census 2020
 * 5-digit county FIPS (countyFips) and 5-digit ZCTA5 (zcta5) keys so public-domain
 * Cooling/Biogas/USDA files never mix with ODbL-1.0 Greenhouse Atlas outputs on disk.
 */

export const COOLING_CLASSES = Object.freeze([
  Object.freeze({
    id: 'passive_vent_heating',
    rank: 1,
    label: 'Passive vent + heating',
    shortLabel: 'Passive vent',
    colorDark: '#5AA3D6',
    colorLight: '#2E6B9E',
    summary: 'Under 300 cooling-demand h/yr; passive ventilation and heating dominate.',
  }),
  Object.freeze({
    id: 'pad_vent_strong',
    rank: 2,
    label: 'Pad-and-fan strong fit',
    shortLabel: 'Pad + fan',
    colorDark: '#52E619',
    colorLight: '#3D8B04',
    summary: 'Evaporative pads satisfy >= 70% of cooling hours with < 15% pad-ineffective share.',
  }),
  Object.freeze({
    id: 'pad_vent_shade_fog',
    rank: 3,
    label: 'Pad-and-fan + shade / fog',
    shortLabel: 'Pad + shade/fog',
    colorDark: '#E8A020',
    colorLight: '#C47B0E',
    summary: 'Evaporative pads cover >= 45% of cooling hours; shade, fog, or peak assist helps at extremes.',
  }),
  Object.freeze({
    id: 'hybrid_semi_closed',
    rank: 4,
    label: 'Semi-closed / hybrid',
    shortLabel: 'Semi-closed',
    colorDark: '#AE7CE8',
    colorLight: '#7348A8',
    summary: 'Mixed season; evaporative pads work part of the year but humid summers need mechanical assist.',
  }),
  Object.freeze({
    id: 'closed_mechanical',
    rank: 5,
    label: 'Closed / mechanical cooling',
    shortLabel: 'Mechanical',
    colorDark: '#E04F5F',
    colorLight: '#C23646',
    summary: '>= 1,500 pad-ineffective h/yr and < 25% pad-effective share; mechanical cooling and dehumidification required.',
  }),
]);

export const COOLING_CLASS_BY_ID = Object.freeze(
  Object.fromEntries(COOLING_CLASSES.map((c) => [c.id, c]))
);

export const BIOGAS_TIERS = Object.freeze([
  Object.freeze({
    id: 'tier_4_hub',
    rank: 4,
    label: 'Tier 4: Hub (>= 5.0 MWe)',
    shortLabel: 'Hub (>= 5 MWe)',
    minMwe: 5.0,
    colorDark: '#52E619',
    colorLight: '#1E6B02',
    summary: 'Multi-MW RNG upgrading hub or utility CHP cluster (~42,000+ dairy cow eq.).',
  }),
  Object.freeze({
    id: 'tier_3_commercial',
    rank: 3,
    label: 'Tier 3: Commercial (1.0 to 5.0 MWe)',
    shortLabel: 'Commercial (1-5 MWe)',
    minMwe: 1.0,
    colorDark: '#38A617',
    colorLight: '#429B04',
    summary: 'Commercial 1 to 5 MWe CHP or pipeline RNG plant.',
  }),
  Object.freeze({
    id: 'tier_2_farm_scale',
    rank: 2,
    label: 'Tier 2: Farm Scale (0.25 to 1.0 MWe)',
    shortLabel: 'Farm (0.25-1 MWe)',
    minMwe: 0.25,
    colorDark: '#E8A020',
    colorLight: '#C57F15',
    summary: '250 kW to 1 MW farm-scale or multi-farm CHP.',
  }),
  Object.freeze({
    id: 'tier_1_small_marginal',
    rank: 1,
    label: 'Tier 1: Small / Marginal (0.06 to 0.25 MWe)',
    shortLabel: 'Small (0.06-0.25)',
    minMwe: 0.06,
    colorDark: '#5D7458',
    colorLight: '#A89B7A',
    summary: 'Meets EPA AgSTAR ~60 kW threshold if concentrated on one farm or co-digested.',
  }),
  Object.freeze({
    id: 'tier_0_insufficient',
    rank: 0,
    label: 'Tier 0: Below Threshold (< 0.06 MWe)',
    shortLabel: 'Below (< 0.06)',
    minMwe: 0,
    colorDark: '#1A2A17',
    colorLight: '#DFDCD4',
    summary: 'Below standalone wet-manure digester scale.',
  }),
]);

export const BIOGAS_TIER_BY_ID = Object.freeze(
  Object.fromEntries(BIOGAS_TIERS.map((t) => [t.id, t]))
);

export const PROTECTED_AREA_TIERS = Object.freeze([
  Object.freeze({
    id: 'gh_mega',
    rank: 5,
    label: '>= 5.0M sq ft',
    shortLabel: '>= 5M sq ft',
    minSqft: 5_000_000,
    colorDark: '#52E619',
    colorLight: '#1E6B02',
    summary: 'Major US commercial protected-production county (>= 46 ha disclosed under cover).',
  }),
  Object.freeze({
    id: 'gh_major',
    rank: 4,
    label: '1.0M to 5.0M sq ft',
    shortLabel: '1M-5M sq ft',
    minSqft: 1_000_000,
    colorDark: '#38A617',
    colorLight: '#3D8B04',
    summary: 'Established commercial greenhouse and nursery cluster (9.3 to 46 ha disclosed).',
  }),
  Object.freeze({
    id: 'gh_regional',
    rank: 3,
    label: '250k to 1.0M sq ft',
    shortLabel: '250k-1M sq ft',
    minSqft: 250_000,
    colorDark: '#47A8A0',
    colorLight: '#1E7E68',
    summary: 'Regional protected-production hub (2.3 to 9.3 ha disclosed).',
  }),
  Object.freeze({
    id: 'gh_local',
    rank: 2,
    label: '50k to 250k sq ft',
    shortLabel: '50k-250k sq ft',
    minSqft: 50_000,
    colorDark: '#5A7B96',
    colorLight: '#47688A',
    summary: 'Local greenhouse / high-tunnel footprint (0.46 to 2.3 ha disclosed).',
  }),
  Object.freeze({
    id: 'gh_small',
    rank: 1,
    label: '< 50k sq ft (or (D) only)',
    shortLabel: '< 50k / (D)',
    minSqft: 1,
    colorDark: '#2E4332',
    colorLight: '#B4B9AE',
    summary: 'Small disclosed protected area or USDA (D) disclosure-suppressed operations present.',
  }),
  Object.freeze({
    id: 'gh_none',
    rank: 0,
    label: 'No USDA 2022 record',
    shortLabel: 'None',
    minSqft: 0,
    colorDark: '#162414',
    colorLight: '#E5E1D9',
    summary: 'No county-level protected-production area reported in USDA NASS 2022 Census.',
  }),
]);

export const PROTECTED_TIER_BY_ID = Object.freeze(
  Object.fromEntries(PROTECTED_AREA_TIERS.map((t) => [t.id, t]))
);

export const OPERATION_SIZE_CLASSES = Object.freeze([
  Object.freeze({ id: 'industrial', label: 'Industrial (>= 50k m2)', colorDark: '#52E619', colorLight: '#1E6B02', radius: 8.5 }),
  Object.freeze({ id: 'large', label: 'Large (10k-50k m2)', colorDark: '#38A617', colorLight: '#3D8B04', radius: 7.0 }),
  Object.freeze({ id: 'medium', label: 'Medium (2.5k-10k m2)', colorDark: '#E8A020', colorLight: '#C57F15', radius: 5.5 }),
  Object.freeze({ id: 'small', label: 'Small (500-2.5k m2)', colorDark: '#5AA3D6', colorLight: '#2E6B9E', radius: 4.5 }),
  Object.freeze({ id: 'micro', label: 'Micro (< 500 m2)', colorDark: '#AE7CE8', colorLight: '#7348A8', radius: 3.5 }),
]);

export const OPERATION_SIZE_BY_ID = Object.freeze(
  Object.fromEntries(OPERATION_SIZE_CLASSES.map((c) => [c.id, c]))
);

/**
 * Transparent, rule-based cross-layer screen combining Cooling Siting (Map 1)
 * and Biogas CHP Feedstock (Map 2). Every threshold is explicit and auditable.
 */
export const COLOCATION_CLASSES = Object.freeze([
  Object.freeze({
    id: 'prime_chp_evap',
    rank: 5,
    label: 'Prime: Evap Cooling + Commercial Biogas CHP',
    shortLabel: 'Prime Evap + CHP',
    colorDark: '#52E619',
    colorLight: '#1E6B02',
    rule: 'Cooling in {Passive vent, Pad + fan, Pad + shade/fog} AND wet manure >= 1.0 MWe (Tier 3/4).',
    summary: 'Low evaporative cooling capex paired with commercial-scale digester electricity and recoverable CHP waste heat.',
  }),
  Object.freeze({
    id: 'thermal_chp_corridor',
    rank: 4,
    label: 'Thermal CHP Corridor (High Heating + Biogas)',
    shortLabel: 'Thermal CHP',
    colorDark: '#47C2B2',
    colorLight: '#1B7B70',
    rule: 'Heating demand >= 2,000 h/yr (hybrid or mechanical summer) AND wet manure >= 1.0 MWe (>= 1.36 MWth).',
    summary: 'Strong winter heating demand that can absorb digester CHP thermal output (~45% recovery) alongside summer mechanical assist.',
  }),
  Object.freeze({
    id: 'farm_scale_synergy',
    rank: 3,
    label: 'Farm-Scale / Co-Digestion Synergy',
    shortLabel: 'Farm Synergy',
    colorDark: '#E8A020',
    colorLight: '#C57F15',
    rule: '(Evap-friendly OR heating >= 2,000 h/yr) AND (wet manure 0.25-1.0 MWe OR combined + BT23 >= 1.0 MWe).',
    summary: 'Favorable greenhouse climate or winter heat sink paired with farm-scale wet manure or BT23 co-digestion feedstock.',
  }),
  Object.freeze({
    id: 'single_factor',
    rank: 2,
    label: 'Single-Factor Opportunity (Climate or Biogas)',
    shortLabel: 'Single-Factor',
    colorDark: '#4A6E82',
    colorLight: '#5C7B8E',
    rule: 'Strong passive/pad cooling without commercial biogas, OR >= 1.0 MWe biogas in a low-heating mechanical climate.',
    summary: 'Strong on either greenhouse cooling fit or biogas supply, but not both simultaneously.',
  }),
  Object.freeze({
    id: 'constrained',
    rank: 1,
    label: 'Constrained Overlap',
    shortLabel: 'Constrained',
    colorDark: '#1E2D1C',
    colorLight: '#DCD8CF',
    rule: 'Mechanical or hybrid cooling with modest heating and < 0.25 MWe wet manure (< 1.0 MWe combined).',
    summary: 'Neither low-cost evaporative cooling nor commercial biogas feedstock is locally abundant.',
  }),
  Object.freeze({
    id: 'cooling_only_territory',
    rank: 0,
    label: 'Cooling Only (No NASS Biogas Coverage)',
    shortLabel: 'Cooling Only (PR)',
    colorDark: '#3A3244',
    colorLight: '#CFC6D8',
    rule: 'Puerto Rico municipios carry full NOAA/NASA cooling siting data; USDA NASS biogas covers 50 states + DC.',
    summary: 'Cooling siting is available; biogas feedstock layer covers the 50 US states and DC.',
  }),
]);

export const COLOCATION_BY_ID = Object.freeze(
  Object.fromEntries(COLOCATION_CLASSES.map((c) => [c.id, c]))
);

const EVAP_FRIENDLY_CLASSES = new Set([
  'passive_vent_heating',
  'pad_vent_strong',
  'pad_vent_shade_fog',
]);

export function normalizeZip5(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits || digits.length > 5) return null;
  return digits.padStart(5, '0');
}

export function normalizeCountyFips(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits || digits.length > 5) return null;
  return digits.padStart(5, '0');
}

export function classifyBiogasMwe(mwe) {
  const val = Number(mwe);
  if (!Number.isFinite(val) || val < 0.06) return 'tier_0_insufficient';
  if (val >= 5.0) return 'tier_4_hub';
  if (val >= 1.0) return 'tier_3_commercial';
  if (val >= 0.25) return 'tier_2_farm_scale';
  return 'tier_1_small_marginal';
}

export function classifyProtectedSqft(sqft, hasSuppression = false) {
  const val = Number(sqft);
  if (Number.isFinite(val) && val >= 5_000_000) return 'gh_mega';
  if (Number.isFinite(val) && val >= 1_000_000) return 'gh_major';
  if (Number.isFinite(val) && val >= 250_000) return 'gh_regional';
  if (Number.isFinite(val) && val >= 50_000) return 'gh_local';
  if ((Number.isFinite(val) && val > 0) || hasSuppression) return 'gh_small';
  return 'gh_none';
}

export function getBiogasMetricValue(biogasRec, metric = 'wet') {
  if (!biogasRec) return 0;
  if (metric === 'all_manure') return Number(biogasRec.allManureMwe) || 0;
  if (metric === 'combined') return Number(biogasRec.combinedMwe) || 0;
  return Number(biogasRec.wetMwe) || 0;
}

/**
 * Deterministic, transparent Co-Location Siting Screen uniting Cooling Siting (Map 1)
 * and Biogas CHP Feedstock (Map 2).
 */
export function classifyColocation(coolingCropRec, biogasRec) {
  if (!biogasRec) {
    return {
      id: 'cooling_only_territory',
      coolingClass: coolingCropRec?.cls || null,
      wetMwe: null,
      combinedMwe: null,
      heatHours: coolingCropRec?.med?.heat ?? null,
      rationale: 'USDA NASS biogas feedstock covers the 50 US states and DC; cooling siting is available for this location.',
    };
  }
  const cls = coolingCropRec?.cls || null;
  const heatHours = Number(coolingCropRec?.med?.heat ?? 0);
  const wetMwe = Number(biogasRec.wetMwe ?? 0);
  const wetMwth = Number(biogasRec.wetMwth ?? 0);
  const combinedMwe = Number(biogasRec.combinedMwe ?? 0);
  const evapFriendly = EVAP_FRIENDLY_CLASSES.has(cls);
  const highHeat = heatHours >= 2000;

  if (evapFriendly && wetMwe >= 1.0) {
    return {
      id: 'prime_chp_evap',
      coolingClass: cls,
      wetMwe,
      combinedMwe,
      heatHours,
      rationale: `${COOLING_CLASS_BY_ID[cls]?.shortLabel || cls} cooling paired with ${wetMwe.toFixed(2)} MWe (${wetMwth.toFixed(2)} MWth) wet-manure CHP feedstock.`,
    };
  }
  if (!evapFriendly && highHeat && wetMwe >= 1.0) {
    return {
      id: 'thermal_chp_corridor',
      coolingClass: cls,
      wetMwe,
      combinedMwe,
      heatHours,
      rationale: `${Math.round(heatHours).toLocaleString('en-US')} heating h/yr pairs directly with ${wetMwth.toFixed(2)} MWth recoverable CHP heat (${wetMwe.toFixed(2)} MWe wet manure).`,
    };
  }
  if ((evapFriendly || highHeat) && (wetMwe >= 0.25 || combinedMwe >= 1.0)) {
    return {
      id: 'farm_scale_synergy',
      coolingClass: cls,
      wetMwe,
      combinedMwe,
      heatHours,
      rationale: `${evapFriendly ? (COOLING_CLASS_BY_ID[cls]?.shortLabel || cls) : `${Math.round(heatHours).toLocaleString('en-US')} heating h/yr`} paired with ${wetMwe.toFixed(2)} MWe wet manure (${combinedMwe.toFixed(2)} MWe combined + BT23).`,
    };
  }
  if (cls === 'pad_vent_strong' || cls === 'passive_vent_heating' || wetMwe >= 1.0) {
    const driver = wetMwe >= 1.0
      ? `${wetMwe.toFixed(2)} MWe wet-manure supply in a mechanical-cooling climate with ${Math.round(heatHours).toLocaleString('en-US')} heating h/yr`
      : `${COOLING_CLASS_BY_ID[cls]?.label || cls} climate with limited local wet manure (${wetMwe.toFixed(2)} MWe)`;
    return {
      id: 'single_factor',
      coolingClass: cls,
      wetMwe,
      combinedMwe,
      heatHours,
      rationale: `Single-factor fit: ${driver}.`,
    };
  }
  return {
    id: 'constrained',
    coolingClass: cls,
    wetMwe,
    combinedMwe,
    heatHours,
    rationale: `${COOLING_CLASS_BY_ID[cls]?.shortLabel || 'Mechanical/hybrid'} cooling with ${wetMwe.toFixed(2)} MWe wet manure (${combinedMwe.toFixed(2)} MWe combined).`,
  };
}

/**
 * Resolve nearest NASA POWER MERRA-2 grid cell ID from lat/lon.
 * Matches us-cooling-siting-map 0.5 deg x 0.625 deg grid indexing.
 */
export function resolveGridCellId(lat, lon, gridCells) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !gridCells) return null;
  const latIdx = Math.round((lat + 90) / 0.5);
  const lonIdx = Math.round((lon + 180) / 0.625);
  const exact = `${latIdx}:${lonIdx}`;
  if (gridCells[exact]) return exact;
  let bestId = null;
  let bestD2 = Infinity;
  for (let dLat = -2; dLat <= 2; dLat++) {
    for (let dLon = -2; dLon <= 2; dLon++) {
      const candidate = `${latIdx + dLat}:${lonIdx + dLon}`;
      const cell = gridCells[candidate];
      if (!cell) continue;
      const d2 = (cell.lat - lat) ** 2 + (cell.lon - lon) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestId = candidate;
      }
    }
  }
  return bestId;
}

/**
 * Build NAIP RGB and CIR chip paths for a Greenhouse Atlas building feature.
 */
export function buildChipUrls(buildingProps, basePath = '../data/greenhouses/chips') {
  if (!buildingProps || !buildingProps.candidate_id || !buildingProps.naip_year) return null;
  const gsdCm = Math.round(Number(buildingProps.naip_gsd_m || 0.6) * 100);
  const stem = `${buildingProps.candidate_id}_${buildingProps.naip_year}_${gsdCm}cm`;
  return {
    rgb: `${basePath}/${encodeURIComponent(stem + '_rgb.png')}`,
    cir: `${basePath}/${encodeURIComponent(stem + '_cir.png')}`,
    stem,
    year: buildingProps.naip_year,
    gsdCm,
  };
}

/**
 * Client-side multi-layer county join (strictly in memory; zero file mixing).
 */
export function joinCountyRecord(countyProps, datasets, options = {}) {
  const fips = normalizeCountyFips(countyProps?.f ?? countyProps?.fips);
  if (!fips) return null;
  const source = options.coolingSource || 'ghcnh';
  const crop = options.crop || 'lettuce';

  const stationId = countyProps?.s || null;
  const station = stationId ? datasets.stations?.[stationId] || null : null;
  const gridId = resolveGridCellId(countyProps?.lat, countyProps?.lon, datasets.gridCells);
  const gridCell = gridId ? datasets.gridCells?.[gridId] || null : null;
  const coolingRec = source === 'nasa' ? (gridCell || station) : (station || gridCell);
  const coolingCrop = coolingRec?.[crop] || null;
  const altCoolingRec = source === 'nasa' ? station : gridCell;

  const biogas = datasets.biogasByFips?.get(fips) || null;
  const agstar = datasets.agstarByFips?.get(fips) || null;
  const nassProtected = datasets.nassByFips?.get(fips) || null;
  const ghSmoke = datasets.ghSmokeByFips?.get(fips) || null;
  const colocation = classifyColocation(coolingCrop, biogas);

  return {
    fips,
    name: biogas?.name || countyProps?.n || fips,
    namelsad: biogas?.namelsad || `${countyProps?.n || fips} County`,
    state: countyProps?.st || biogas?.state || '',
    lat: countyProps?.lat ?? biogas?.lat ?? null,
    lon: countyProps?.lon ?? biogas?.lon ?? null,
    stationDistKm: countyProps?.d ?? null,
    coolingSource: source === 'nasa' && gridCell ? 'nasa' : 'ghcnh',
    station,
    gridCell,
    coolingRec,
    coolingCrop,
    altCoolingRec,
    biogas,
    agstar,
    nassProtected,
    protectedTier: classifyProtectedSqft(nassProtected?.disclosedSqft, nassProtected?.hasSuppression),
    ghSmoke,
    colocation,
  };
}

/**
 * Client-side multi-layer ZCTA5 join uniting cooling ZCTA index, biogas ZCTA lookup,
 * county biogas/USDA baseline, and Greenhouse Atlas ZCTA rollup.
 */
export function joinZctaRecord(zcta5, datasets, options = {}) {
  const zip = normalizeZip5(zcta5);
  if (!zip) return null;
  const source = options.coolingSource || 'ghcnh';
  const crop = options.crop || 'lettuce';

  const cRec = datasets.coolingZctaByCode?.get(zip) || null;
  const bRec = datasets.biogasZctaByCode?.get(zip) || null;
  const ghZcta = datasets.ghSmokeZctaByCode?.get(zip) || null;
  if (!cRec && !bRec && !ghZcta) return null;

  const fips = normalizeCountyFips(bRec?.fips || ghZcta?.countyFips || null);
  const countyFeat = fips ? datasets.countyFeatureByFips?.get(fips) || null : null;
  const station = cRec?.stationId ? datasets.stations?.[cRec.stationId] || null : null;
  const gridCell = cRec?.gridId ? datasets.gridCells?.[cRec.gridId] || null : null;
  const coolingRec = source === 'nasa' ? (gridCell || station) : (station || gridCell);
  const coolingCrop = coolingRec?.[crop] || null;
  const altCoolingRec = source === 'nasa' ? station : gridCell;

  const biogas = fips ? datasets.biogasByFips?.get(fips) || null : null;
  const agstar = fips ? datasets.agstarByFips?.get(fips) || null : null;
  const nassProtected = fips ? datasets.nassByFips?.get(fips) || null : null;
  const ghSmokeCounty = fips ? datasets.ghSmokeByFips?.get(fips) || null : null;
  const colocation = classifyColocation(coolingCrop, biogas);

  return {
    zcta5: zip,
    city: cRec?.city || '',
    state: cRec?.state || bRec?.st || countyFeat?.properties?.st || '',
    lat: cRec?.lat ?? bRec?.lat ?? null,
    lon: cRec?.lon ?? bRec?.lon ?? null,
    fips,
    countyName: biogas?.namelsad || (countyFeat?.properties?.n ? `${countyFeat.properties.n} County` : ''),
    countyWeight: bRec?.w ?? null,
    countySplits: bRec?.splits || null,
    efomCount: bRec?.efomN ?? 0,
    efomTons: bRec?.efomT ?? 0,
    stationDistKm: cRec?.stationDistKm ?? null,
    gridDistKm: cRec?.gridDistKm ?? null,
    coolingSource: source === 'nasa' && gridCell ? 'nasa' : 'ghcnh',
    station,
    gridCell,
    coolingRec,
    coolingCrop,
    altCoolingRec,
    biogas,
    agstar,
    nassProtected,
    protectedTier: classifyProtectedSqft(nassProtected?.disclosedSqft, nassProtected?.hasSuppression),
    ghSmokeCounty,
    ghSmokeZcta: ghZcta,
    colocation,
  };
}

/**
 * Build deep links into the sibling standalone tools served on the same LAN host.
 */
export function buildDeepLinks({ zip, state, coolingSource = 'ghcnh', station = null }) {
  const links = {};
  const cleanZip = normalizeZip5(zip);
  if (cleanZip) {
    const iem = station?.iem || station?.icao || null;
    if (coolingSource === 'ghcnh' && iem) {
      links.evaluator = `../evaluator/?zip=${encodeURIComponent(cleanZip)}&provider=iem&station=${encodeURIComponent(iem)}`;
      links.evaluatorLabel = `Open ${cleanZip} in Site Evaluator (IEM ${iem})`;
    } else {
      links.evaluator = `../evaluator/?zip=${encodeURIComponent(cleanZip)}&provider=nasa`;
      links.evaluatorLabel = `Open ${cleanZip} in Site Evaluator (NASA POWER)`;
    }
    links.coolingMap = `../evaluator/map/?zip=${encodeURIComponent(cleanZip)}&source=${encodeURIComponent(coolingSource)}`;
  } else if (state) {
    links.coolingMap = `../evaluator/map/?state=${encodeURIComponent(state)}&source=${encodeURIComponent(coolingSource)}`;
  } else {
    links.coolingMap = '../evaluator/map/';
  }
  links.biogasMap = '../biogas/';
  return links;
}

/**
 * Rank top US counties for the active layer leaderboard.
 */
export function rankTopCounties(joinedCounties, mode = 'colocation', options = {}) {
  const limit = options.limit ?? 12;
  const biogasMetric = options.biogasMetric || 'wet';
  const rows = [];

  for (const c of joinedCounties) {
    if (!c) continue;
    if (mode === 'colocation') {
      if (!c.biogas) continue;
      const clsRank = COLOCATION_BY_ID[c.colocation.id]?.rank ?? 0;
      if (clsRank < 3) continue;
      rows.push({
        fips: c.fips,
        name: c.namelsad,
        state: c.state,
        badge: COLOCATION_BY_ID[c.colocation.id]?.shortLabel || c.colocation.id,
        badgeId: c.colocation.id,
        primaryVal: c.biogas.wetMwe,
        secondaryVal: c.coolingCrop?.med?.heat ?? 0,
        protectedSqft: c.nassProtected?.disclosedSqft ?? 0,
        sortKey: clsRank * 1000 + (c.biogas.wetMwe || 0),
        record: c,
      });
    } else if (mode === 'biogas') {
      if (!c.biogas) continue;
      const mwe = getBiogasMetricValue(c.biogas, biogasMetric);
      if (mwe <= 0) continue;
      const tierId = classifyBiogasMwe(mwe);
      rows.push({
        fips: c.fips,
        name: c.namelsad,
        state: c.state,
        badge: BIOGAS_TIER_BY_ID[tierId]?.shortLabel || tierId,
        badgeId: tierId,
        primaryVal: mwe,
        secondaryVal: biogasMetric === 'combined' ? (c.biogas.combinedMwth || 0) : (c.biogas.wetMwth || 0),
        protectedSqft: c.nassProtected?.disclosedSqft ?? 0,
        sortKey: mwe,
        record: c,
      });
    } else if (mode === 'greenhouses') {
      const sqft = c.nassProtected?.disclosedSqft ?? 0;
      if (sqft <= 0) continue;
      rows.push({
        fips: c.fips,
        name: c.namelsad,
        state: c.state,
        badge: c.ghSmoke ? 'Smoke + USDA' : (PROTECTED_TIER_BY_ID[c.protectedTier]?.shortLabel || ''),
        badgeId: c.protectedTier,
        primaryVal: sqft,
        secondaryVal: c.biogas?.wetMwe ?? 0,
        protectedSqft: sqft,
        sortKey: sqft,
        record: c,
      });
    } else if (mode === 'cooling') {
      if (!c.coolingCrop) continue;
      const padEff = c.coolingCrop.shares?.pe ?? 0;
      const cd = c.coolingCrop.med?.cd ?? 0;
      const isPad = c.coolingCrop.cls === 'pad_vent_strong';
      if (!isPad && !c.coolingCrop.shift2035) continue;
      rows.push({
        fips: c.fips,
        name: c.namelsad,
        state: c.state,
        badge: c.coolingCrop.shift2035 ? '2035 shift' : 'Pad + fan',
        badgeId: c.coolingCrop.cls,
        primaryVal: padEff * 100,
        secondaryVal: cd,
        protectedSqft: c.nassProtected?.disclosedSqft ?? 0,
        sortKey: (isPad ? 100000 : 0) + (c.nassProtected?.disclosedSqft ? Math.log10(c.nassProtected.disclosedSqft) * 100 : 0) + padEff * 1000,
        record: c,
      });
    }
  }

  rows.sort((a, b) => b.sortKey - a.sortKey);
  return rows.slice(0, limit);
}

/**
 * Compute live summary counts for the KPI bar across all joined counties.
 */
export function computeNationalSummary(joinedCounties) {
  const counts = {
    totalCounties: joinedCounties.length,
    primeColocation: 0,
    thermalChp: 0,
    farmSynergy: 0,
    coolingShift2035: 0,
    biogasCommercialPlus: 0,
    usdaProtectedCounties: 0,
    usdaProtectedSqftTotal: 0,
    smokeCounties: 0,
  };
  for (const c of joinedCounties) {
    if (!c) continue;
    if (c.colocation?.id === 'prime_chp_evap') counts.primeColocation += 1;
    else if (c.colocation?.id === 'thermal_chp_corridor') counts.thermalChp += 1;
    else if (c.colocation?.id === 'farm_scale_synergy') counts.farmSynergy += 1;
    if (c.coolingCrop?.shift2035) counts.coolingShift2035 += 1;
    if ((c.biogas?.wetMwe ?? 0) >= 1.0) counts.biogasCommercialPlus += 1;
    if (c.nassProtected) {
      counts.usdaProtectedCounties += 1;
      if ((c.nassProtected.disclosedSqft ?? 0) > 0) {
        counts.usdaProtectedSqftTotal += c.nassProtected.disclosedSqft;
      }
    }
    if (c.ghSmoke) counts.smokeCounties += 1;
  }
  return counts;
}

/**
 * Filter joined US counties against interactive multi-layer scenario criteria.
 * Used by the OpenCEA Scenario Modeler (/scenario/) to screen all 3 datasets in concert.
 */
export function filterScenarioCounties(joinedCounties, criteria = {}) {
  const {
    coolingFilter = 'any',      // 'any' | 'evap_friendly' | 'pad_or_passive' | 'high_heat'
    biogasStream = 'wet',       // 'wet' | 'all_manure' | 'combined'
    minBiogasMwe = 0,
    minProtectedSqft = 0,
    stable2035Only = false,
    requireAgstar = false,
    stateFilter = 'ALL',
  } = criteria;

  const matched = [];
  for (const c of joinedCounties) {
    if (!c) continue;
    if (stateFilter && stateFilter !== 'ALL' && c.state !== stateFilter) continue;

    const cls = c.coolingCrop?.cls || null;
    const heat = Number(c.coolingCrop?.med?.heat ?? 0);
    if (coolingFilter === 'evap_friendly' && !EVAP_FRIENDLY_CLASSES.has(cls)) continue;
    if (coolingFilter === 'pad_or_passive' && cls !== 'pad_vent_strong' && cls !== 'passive_vent_heating') continue;
    if (coolingFilter === 'high_heat' && heat < 2000) continue;

    if (stable2035Only && c.coolingCrop?.shift2035) continue;

    const mwe = c.biogas ? getBiogasMetricValue(c.biogas, biogasStream) : 0;
    if (minBiogasMwe > 0 && (!c.biogas || mwe < minBiogasMwe)) continue;

    if (requireAgstar && !(c.biogas?.agstarActive > 0)) continue;

    const sqft = Number(c.nassProtected?.disclosedSqft ?? 0);
    if (minProtectedSqft > 0 && sqft < minProtectedSqft) continue;

    matched.push(c);
  }
  return matched;
}

function csvCell(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replaceAll('"', '""')}"`;
  return s;
}

/**
 * Serialize matched scenario counties into a clean RFC-4180 CSV shortlist.
 * Excludes ODbL fields so exported county siting shortlists remain Public Domain / CC BY 4.0.
 */
export function formatScenarioCsv(matchedCounties, options = {}) {
  const crop = options.crop || 'lettuce';
  const header = [
    'county_fips',
    'county_name',
    'state',
    'colocation_class',
    `cooling_class_${crop}`,
    'cooling_pad_eff_pct',
    'heating_hours_yr',
    'cooling_shift_2035',
    'biogas_wet_mwe',
    'biogas_wet_mwth',
    'biogas_combined_mwe',
    'biogas_15mi_mwe',
    'agstar_active_digesters',
    'usda_2022_protected_sqft',
    'usda_has_suppression',
  ];
  const lines = [header.join(',')];
  for (const c of matchedCounties) {
    const row = [
      c.fips,
      c.namelsad,
      c.state,
      c.colocation?.id || '',
      c.coolingCrop?.cls || '',
      Number.isFinite(c.coolingCrop?.shares?.pe) ? (c.coolingCrop.shares.pe * 100).toFixed(1) : '',
      Number.isFinite(c.coolingCrop?.med?.heat) ? Math.round(c.coolingCrop.med.heat) : '',
      c.coolingCrop?.shift2035 ? 'true' : 'false',
      c.biogas ? Number(c.biogas.wetMwe || 0).toFixed(3) : '',
      c.biogas ? Number(c.biogas.wetMwth || 0).toFixed(3) : '',
      c.biogas ? Number(c.biogas.combinedMwe || 0).toFixed(3) : '',
      c.biogas ? Number(c.biogas.uniform15miMwe || 0).toFixed(3) : '',
      c.biogas ? Number(c.biogas.agstarActive || 0) : '',
      c.nassProtected ? Math.round(c.nassProtected.disclosedSqft || 0) : 0,
      c.nassProtected?.hasSuppression ? 'true' : 'false',
    ];
    lines.push(row.map(csvCell).join(','));
  }
  return lines.join('\n') + '\n';
}
