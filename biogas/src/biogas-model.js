/**
 * Pure domain model for US Biogas Feedstock Map.
 * Zero DOM, zero I/O, zero runtime dependencies.
 *
 * Volume basis: 20 C, 1 atm (IPCC 2006 Vol. 4 Ch. 10 Eq. 10.23 CH4 density 0.67 kg/m3;
 * US EPA GHG Inventory Annex 3.11 uses 0.662 kg/m3 at ~22 C, a ~1.2% difference with zero tier shifts).
 * Zero double-counting rule:
 * - DOE BT23 Manure_animal is strictly a reference comparison field and is NEVER added to NASS livestock totals.
 * - EPA EFOM industrial food processors are strictly a ZIP-level overlay and are NEVER added to DOE BT23 food waste.
 */

export const CH4_DENSITY_KG_M3 = 0.67;
export const CH4_LHV_MJ_KG = 50.0;
export const CH4_LHV_KWH_M3 = 9.31; // 0.67 * 50.0 / 3.6 = 9.3056, IPCC 2006 20 C 1 atm basis
export const CHP_ELEC_EFF = 0.33;
export const CHP_THERMAL_EFF = 0.45;
export const KWH_E_PER_M3_CH4 = 3.07; // 9.31 * 0.33 = 3.0723 kWh_e / m3 CH4
export const KWH_TH_PER_M3_CH4 = 4.19; // 9.31 * 0.45 = 4.1895 kWh_th / m3 CH4
export const HOURS_PER_YEAR = 8760;

export const HAUL_RADIUS_MILES = 15;
export const HAUL_RADIUS_KM = 24;
export const HAUL_CIRCLE_KM2 = 1810; // pi * 24^2 = 1,809.6 km2 (15-mile liquid manure haul circle)
export const FOG_MAX_CH4_SHARE = 0.25; // Lipid loading cap: max 25% of base manure + food + sludge CH4

export const LIVESTOCK_FACTORS = Object.freeze({
  dairy: Object.freeze({
    id: 'dairy',
    label: 'Dairy cows',
    group: 'wet_manure',
    nassShortDesc: 'CATTLE, COWS, MILK - INVENTORY',
    nassOpsShortDesc: 'CATTLE, COWS, MILK - OPERATIONS WITH INVENTORY',
    nassBracketDomain: 'INVENTORY OF MILK COWS',
    vsKgDay: 7.40,
    b0M3KgVs: 0.24,
    fColl: 0.80,
    fAd: 0.65,
    m3Ch4PerHeadYr: 337.1,
    citation: 'ASABE D384.2; USDA-NRCS AWMFH Ch. 4; EPA Annex 3.11',
  }),
  hogs: Object.freeze({
    id: 'hogs',
    label: 'Hogs and pigs',
    group: 'wet_manure',
    nassShortDesc: 'HOGS - INVENTORY',
    nassOpsShortDesc: 'HOGS - OPERATIONS WITH INVENTORY',
    nassBracketDomain: 'INVENTORY OF HOGS',
    vsKgDay: 0.28,
    b0M3KgVs: 0.48,
    fColl: 0.85,
    fAd: 0.65,
    m3Ch4PerHeadYr: 27.1,
    citation: 'ASABE D384.2; EPA Annex 3.11',
  }),
  feedlot: Object.freeze({
    id: 'feedlot',
    label: 'Feedlot beef',
    group: 'dry_litter',
    nassShortDesc: 'CATTLE, ON FEED - INVENTORY',
    nassOpsShortDesc: 'CATTLE, ON FEED - OPERATIONS WITH INVENTORY',
    nassBracketDomain: 'INVENTORY OF CATTLE ON FEED',
    vsKgDay: 2.70,
    b0M3KgVs: 0.33,
    fColl: 0.60,
    fAd: 0.65,
    m3Ch4PerHeadYr: 126.8,
    citation: 'ASABE D384.2; EPA Annex 3.11',
  }),
  layers: Object.freeze({
    id: 'layers',
    label: 'Poultry layers',
    group: 'dry_litter',
    nassShortDesc: 'CHICKENS, LAYERS - INVENTORY',
    nassOpsShortDesc: 'CHICKENS, LAYERS - OPERATIONS WITH INVENTORY',
    nassBracketDomain: 'INVENTORY',
    vsKgDay: 0.022,
    b0M3KgVs: 0.39,
    fColl: 0.70,
    fAd: 0.55,
    m3Ch4PerHeadYr: 1.21,
    citation: 'ASABE D384.2; EPA Annex 3.11 / IPCC',
  }),
  broilers: Object.freeze({
    id: 'broilers',
    label: 'Poultry broilers',
    group: 'dry_litter',
    nassShortDesc: 'CHICKENS, BROILERS - INVENTORY',
    nassOpsShortDesc: 'CHICKENS, BROILERS - OPERATIONS WITH INVENTORY',
    nassBracketDomain: null,
    vsKgDay: 0.015,
    b0M3KgVs: 0.36,
    fColl: 0.50,
    fAd: 0.50,
    m3Ch4PerHeadYr: 0.49,
    citation: 'ASABE D384.2; EPA Annex 3.11 / IPCC',
  }),
  turkeys: Object.freeze({
    id: 'turkeys',
    label: 'Turkeys',
    group: 'dry_litter',
    nassShortDesc: 'TURKEYS - INVENTORY',
    nassOpsShortDesc: 'TURKEYS - OPERATIONS WITH INVENTORY',
    nassBracketDomain: null,
    vsKgDay: 0.095,
    b0M3KgVs: 0.36,
    fColl: 0.50,
    fAd: 0.50,
    m3Ch4PerHeadYr: 3.12,
    citation: 'ASABE D384.2; EPA Annex 3.11 / IPCC',
  }),
  beef_cows: Object.freeze({
    id: 'beef_cows',
    label: 'Range beef cows (non-collectable context)',
    group: 'non_collectable',
    nassShortDesc: 'CATTLE, COWS, BEEF - INVENTORY',
    nassOpsShortDesc: 'CATTLE, COWS, BEEF - OPERATIONS WITH INVENTORY',
    nassBracketDomain: 'INVENTORY OF BEEF COWS',
    vsKgDay: 5.90,
    b0M3KgVs: 0.17,
    fColl: 0,
    fAd: 0,
    m3Ch4PerHeadYr: 0,
    citation: 'ASABE D384.2; EPA Annex 3.11 (pasture/range manure, fColl = 0)',
  }),
});

export const ORGANIC_WASTE_FACTORS = Object.freeze({
  food_waste: Object.freeze({
    id: 'food_waste',
    label: 'Food waste',
    m3Ch4PerShortTon: 78.2,
    btuPerLb: 2500,
    unitBasis: 'wet short ton (as-received, ~28% TS)',
    citation: 'DOE/ORNL BT23 (Aug 2024, class=Wastes, mature-market medium); NREL TP-6A20-60178',
  }),
  sludge: Object.freeze({
    id: 'sludge',
    label: 'Wastewater biosolids / sludge',
    m3Ch4PerShortTon: 170,
    btuPerLb: 6500,
    unitBasis: 'dry short ton',
    citation: 'DOE/ORNL BT23 (Aug 2024, class=Wastes, mature-market medium); NREL TP-6A20-60178',
  }),
  fog: Object.freeze({
    id: 'fog',
    label: 'Fats, oils, and grease (FOG)',
    m3Ch4PerShortTon: 590,
    btuPerLb: 17000,
    unitBasis: 'dry lipid short ton',
    maxCh4ShareOfBase: FOG_MAX_CH4_SHARE,
    citation: 'DOE/ORNL BT23 (Aug 2024, brown/yellow grease + animal fats); NREL/WEF (capped at 25% of base CH4)',
  }),
});

export const VIABILITY_TIERS = Object.freeze([
  Object.freeze({
    id: 'tier_4_hub',
    rank: 4,
    label: 'Hub / Utility Corridor',
    shortLabel: 'Tier 4: Hub (>= 5.0 MWe)',
    minMwe: 5.0,
    maxMwe: null,
    scale: 'Multi-MW RNG upgrading hub or utility CHP cluster (~42,000+ dairy cow eq.)',
    colorDark: '#52E619',
    colorLight: '#1E6B02',
  }),
  Object.freeze({
    id: 'tier_3_commercial',
    rank: 3,
    label: 'Commercial Power / RNG',
    shortLabel: 'Tier 3: Commercial (1.0 to 5.0 MWe)',
    minMwe: 1.0,
    maxMwe: 5.0,
    scale: 'Commercial 1 to 5 MWe CHP or pipeline RNG plant',
    colorDark: '#38A617',
    colorLight: '#429B04',
  }),
  Object.freeze({
    id: 'tier_2_farm_scale',
    rank: 2,
    label: 'Large Farm / Co-Digestion',
    shortLabel: 'Tier 2: Farm Scale (0.25 to 1.0 MWe)',
    minMwe: 0.25,
    maxMwe: 1.0,
    scale: '250 kW to 1 MW farm-scale or multi-farm CHP',
    colorDark: '#E8A020',
    colorLight: '#C57F15',
  }),
  Object.freeze({
    id: 'tier_1_small_marginal',
    rank: 1,
    label: 'Small Farm / Marginal',
    shortLabel: 'Tier 1: Small / Marginal (0.06 to 0.25 MWe)',
    minMwe: 0.06,
    maxMwe: 0.25,
    scale: 'Meets EPA AgSTAR ~60 kW minimum if concentrated on one farm or co-digested',
    colorDark: '#5D7458',
    colorLight: '#A89B7A',
  }),
  Object.freeze({
    id: 'tier_0_insufficient',
    rank: 0,
    label: 'Below Threshold',
    shortLabel: 'Tier 0: Below Threshold (< 0.06 MWe)',
    minMwe: 0,
    maxMwe: 0.06,
    scale: 'Below standalone wet-manure digester scale (shows suppression floor/ceiling if (D) present)',
    colorDark: '#1A2A17',
    colorLight: '#DFDCD4',
  }),
]);

const TIER_BY_ID = Object.freeze(
  Object.fromEntries(VIABILITY_TIERS.map((tier) => [tier.id, tier]))
);

function nonNeg(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Convert annual recoverable methane (m3 CH4/yr at 20 C, 1 atm) to continuous
 * average CHP electric capacity (MWe at 33% electrical efficiency).
 */
export function ch4M3YrToMwe(ch4M3Yr) {
  return (nonNeg(ch4M3Yr) * KWH_E_PER_M3_CH4) / (HOURS_PER_YEAR * 1000);
}

/**
 * Convert annual recoverable methane (m3 CH4/yr at 20 C, 1 atm) to continuous
 * recoverable CHP thermal capacity (MWth at 45% thermal efficiency).
 */
export function ch4M3YrToMwth(ch4M3Yr) {
  return (nonNeg(ch4M3Yr) * KWH_TH_PER_M3_CH4) / (HOURS_PER_YEAR * 1000);
}

/**
 * Look up a viability tier by ID.
 */
export function getTierById(tierId) {
  return TIER_BY_ID[tierId] || TIER_BY_ID.tier_0_insufficient;
}

/**
 * Classify continuous electric capacity (MWe) into the 5-tier viability registry.
 */
export function classifyBiogasTier(mwe) {
  const value = nonNeg(mwe);
  for (const tier of VIABILITY_TIERS) {
    if (value >= tier.minMwe) {
      return tier;
    }
  }
  return TIER_BY_ID.tier_0_insufficient;
}

/**
 * Parse lower and upper head bounds from a USDA NASS DOMAINCAT_DESC string.
 * Examples:
 * - "INVENTORY OF MILK COWS: (500 OR MORE HEAD)" -> { min: 500, max: null }
 * - "INVENTORY OF MILK COWS: (20 TO 49 HEAD)" -> { min: 20, max: 49 }
 * - "INVENTORY OF HOGS: (1,000 OR MORE HEAD)" -> { min: 1000, max: null }
 * - "INVENTORY: (100,000 OR MORE HEAD)" -> { min: 100000, max: null }
 */
export function parseNassBracketBounds(domainCatDesc) {
  if (typeof domainCatDesc !== 'string' || !domainCatDesc.trim()) {
    return null;
  }
  const rangeMatch = domainCatDesc.match(/\(\s*([\d,]+)\s+TO\s+([\d,]+)\s+HEAD\s*\)/i);
  if (rangeMatch) {
    const min = Number(rangeMatch[1].replace(/,/g, ''));
    const max = Number(rangeMatch[2].replace(/,/g, ''));
    if (Number.isFinite(min) && Number.isFinite(max)) {
      return { min, max };
    }
  }
  const openMatch = domainCatDesc.match(/\(\s*([\d,]+)\s+OR\s+MORE\s+HEAD\s*\)/i);
  if (openMatch) {
    const min = Number(openMatch[1].replace(/,/g, ''));
    if (Number.isFinite(min)) {
      return { min, max: null };
    }
  }
  return null;
}

/**
 * Parse only the arithmetic lower bound (heads per operation) from a NASS DOMAINCAT_DESC string.
 * Returns integer lower bound, or null when not a recognized size bracket.
 */
export function parseNassBracketLowerBound(domainCatDesc) {
  const bounds = parseNassBracketBounds(domainCatDesc);
  return bounds ? bounds.min : null;
}

/**
 * Compute concentrated vs uniform-density 15-mile haul catchment metrics.
 *
 * Avoids both large-county dilution distortion (e.g. San Bernardino, CA at 52,000 km2)
 * and small-county border truncation (adding neighbor density when landKm2 < 1,810 km2).
 */
export function computeCatchmentRange(countyMwe, landKm2, neighborDensityMwePerKm2 = 0) {
  const mwe = nonNeg(countyMwe);
  const area = nonNeg(landKm2);
  const neighborDensity = nonNeg(neighborDensityMwePerKm2);

  if (area <= 0) {
    return {
      concentratedMwe: mwe,
      uniform15miMwe: 0,
      neighborInclusive15miMwe: 0,
      haulCircleFraction: 0,
      densityKwePer100Km2: 0,
      largeCountySpreadRatio: 1,
    };
  }

  const haulCircleFraction = Math.min(1, HAUL_CIRCLE_KM2 / area);
  const uniform15miMwe = mwe * haulCircleFraction;
  const spillAreaKm2 = Math.max(0, HAUL_CIRCLE_KM2 - area);
  const neighborInclusive15miMwe = uniform15miMwe + spillAreaKm2 * neighborDensity;
  const densityKwePer100Km2 = (mwe * 1000) / (area / 100);
  const largeCountySpreadRatio = uniform15miMwe > 0 ? mwe / uniform15miMwe : 1;

  return {
    concentratedMwe: mwe,
    uniform15miMwe,
    neighborInclusive15miMwe,
    haulCircleFraction,
    densityKwePer100Km2,
    largeCountySpreadRatio,
  };
}

/**
 * Normalize a US 5-digit ZIP / ZCTA5 string while strictly preserving leading zeros.
 * Examples: "01001" -> "01001", 1001 -> "01001", "01001-1234" -> "01001".
 * Returns null for empty or non-numeric inputs.
 */
export function normalizeZip5(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    const s = String(Math.trunc(value));
    return s.length <= 5 ? s.padStart(5, '0') : s.slice(0, 5);
  }
  const raw = String(value).trim();
  if (!raw) return null;
  const base = raw.split('-')[0].trim();
  const digits = base.replace(/\D/g, '');
  if (!digits) return null;
  return digits.length <= 5 ? digits.padStart(5, '0') : digits.slice(0, 5);
}

/**
 * Compute full county biogas feedstock balance, energy output, FOG cap,
 * AgSTAR netting, suppression bounds, catchment range, and viability tier.
 *
 * Strictly enforces zero double-counting:
 * - inputs.bt23ManureDryTons is echoed in reference only (never added to manure CH4).
 * - inputs.efomFoodTons and inputs.efomFacilities are echoed in reference only (never added to BT23 food waste).
 */
export function computeCountyFeedstock(inputs = {}) {
  const livestock = inputs.livestock || {};
  const livestockMax = inputs.livestockMax || {};
  const organic = inputs.organic || {};
  const agstar = inputs.agstar || {};
  const suppressed = inputs.suppressed || {};

  const heads = {};
  const headsMax = {};
  const ch4ByCategory = {};
  const ch4MaxByCategory = {};

  for (const [key, factor] of Object.entries(LIVESTOCK_FACTORS)) {
    const h = nonNeg(livestock[key]);
    const hMax = Math.max(h, nonNeg(livestockMax[key] !== undefined ? livestockMax[key] : h));
    heads[key] = h;
    headsMax[key] = hMax;
    // Range beef cows have fColl = 0 -> m3Ch4PerHeadYr = 0
    ch4ByCategory[key] = h * factor.m3Ch4PerHeadYr;
    ch4MaxByCategory[key] = hMax * factor.m3Ch4PerHeadYr;
  }

  const wetManureCh4 = ch4ByCategory.dairy + ch4ByCategory.hogs;
  const wetManureMaxCh4 = ch4MaxByCategory.dairy + ch4MaxByCategory.hogs;

  const dryLitterCh4 =
    ch4ByCategory.feedlot +
    ch4ByCategory.layers +
    ch4ByCategory.broilers +
    ch4ByCategory.turkeys;
  const dryLitterMaxCh4 =
    ch4MaxByCategory.feedlot +
    ch4MaxByCategory.layers +
    ch4MaxByCategory.broilers +
    ch4MaxByCategory.turkeys;

  const allManureCh4 = wetManureCh4 + dryLitterCh4;
  const allManureMaxCh4 = wetManureMaxCh4 + dryLitterMaxCh4;

  // DOE BT23 organic waste (net Wastes / mature-market medium only)
  const foodWasteWetTons = nonNeg(organic.foodWasteWetTons);
  const sludgeDryTons = nonNeg(organic.sludgeDryTons);
  const fogDryTons = nonNeg(organic.fogDryTons);

  const foodWasteCh4 = foodWasteWetTons * ORGANIC_WASTE_FACTORS.food_waste.m3Ch4PerShortTon;
  const sludgeCh4 = sludgeDryTons * ORGANIC_WASTE_FACTORS.sludge.m3Ch4PerShortTon;
  const fogUncappedCh4 = fogDryTons * ORGANIC_WASTE_FACTORS.fog.m3Ch4PerShortTon;

  // Cap FOG at 25% of base manure + food + sludge methane (digester lipid-loading limit)
  const baseCh4 = allManureCh4 + foodWasteCh4 + sludgeCh4;
  const fogCapLimitCh4 = baseCh4 * FOG_MAX_CH4_SHARE;
  const fogCappedCh4 = Math.min(fogUncappedCh4, fogCapLimitCh4);
  const fogWasCapped = fogUncappedCh4 > fogCapLimitCh4 + 1e-9;

  const baseMaxCh4 = allManureMaxCh4 + foodWasteCh4 + sludgeCh4;
  const fogCappedMaxCh4 = Math.min(fogUncappedCh4, baseMaxCh4 * FOG_MAX_CH4_SHARE);

  const organicWasteCh4 = foodWasteCh4 + sludgeCh4 + fogCappedCh4;
  const combinedCh4 = allManureCh4 + organicWasteCh4;
  const combinedMaxCh4 = allManureMaxCh4 + foodWasteCh4 + sludgeCh4 + fogCappedMaxCh4;

  // EPA AgSTAR netting on wet-slurry dairy + swine heads
  const agstarDairyHeads = nonNeg(agstar.dairyHeads);
  const agstarSwineHeads = nonNeg(agstar.swineHeads);
  const agstarWetCh4 =
    agstarDairyHeads * LIVESTOCK_FACTORS.dairy.m3Ch4PerHeadYr +
    agstarSwineHeads * LIVESTOCK_FACTORS.hogs.m3Ch4PerHeadYr;
  const netRemainingWetCh4 = Math.max(0, wetManureCh4 - agstarWetCh4);

  // Energy conversion (MWe electric at 33%, MWth recoverable heat at 45%)
  const wetManureMwe = ch4M3YrToMwe(wetManureCh4);
  const wetManureMwth = ch4M3YrToMwth(wetManureCh4);
  const wetManureMaxMwe = ch4M3YrToMwe(wetManureMaxCh4);

  const dryLitterMwe = ch4M3YrToMwe(dryLitterCh4);
  const allManureMwe = ch4M3YrToMwe(allManureCh4);
  const allManureMwth = ch4M3YrToMwth(allManureCh4);
  const allManureMaxMwe = ch4M3YrToMwe(allManureMaxCh4);

  const organicWasteMwe = ch4M3YrToMwe(organicWasteCh4);
  const organicWasteMwth = ch4M3YrToMwth(organicWasteCh4);

  const combinedMwe = ch4M3YrToMwe(combinedCh4);
  const combinedMwth = ch4M3YrToMwth(combinedCh4);
  const combinedMaxMwe = ch4M3YrToMwe(combinedMaxCh4);

  const netRemainingWetMwe = ch4M3YrToMwe(netRemainingWetCh4);
  const netRemainingWetMwth = ch4M3YrToMwth(netRemainingWetCh4);

  // Spatial catchment metrics (evaluated on wet manure headline basis)
  const catchment = computeCatchmentRange(
    wetManureMwe,
    inputs.landKm2 || 0,
    inputs.neighborWetDensityMwePerKm2 || 0
  );

  // Viability tier (headline on confirmed wet manure MWe, plus interval tier for (D) or large-county spread)
  const headlineTier = classifyBiogasTier(wetManureMwe);
  const uniformTier =
    nonNeg(inputs.landKm2) > 0 ? classifyBiogasTier(catchment.uniform15miMwe) : headlineTier;
  const upperTier = classifyBiogasTier(wetManureMaxMwe);
  const tierLow = uniformTier.rank < headlineTier.rank ? uniformTier : headlineTier;
  const tierHigh = upperTier.rank > headlineTier.rank ? upperTier : headlineTier;

  const suppressedCategories = Object.keys(LIVESTOCK_FACTORS).filter((k) => Boolean(suppressed[k]));
  const wetManureSuppressed = Boolean(suppressed.dairy || suppressed.hogs);

  // Dominant livestock stream (for per-stream empirical AgSTAR validation)
  const streamCh4 = {
    dairy: ch4ByCategory.dairy,
    swine: ch4ByCategory.hogs,
    feedlot: ch4ByCategory.feedlot,
    poultry: ch4ByCategory.layers + ch4ByCategory.broilers + ch4ByCategory.turkeys,
  };
  let dominantLivestockStream = null;
  let dominantStreamVal = 0;
  for (const [stream, val] of Object.entries(streamCh4)) {
    if (val > dominantStreamVal) {
      dominantStreamVal = val;
      dominantLivestockStream = stream;
    }
  }

  return {
    heads,
    headsMax,
    ch4M3Yr: {
      ...ch4ByCategory,
      poultry: ch4ByCategory.layers + ch4ByCategory.broilers + ch4ByCategory.turkeys,
      wetManure: wetManureCh4,
      wetManureMax: wetManureMaxCh4,
      dryLitter: dryLitterCh4,
      allManure: allManureCh4,
      allManureMax: allManureMaxCh4,
      foodWaste: foodWasteCh4,
      sludge: sludgeCh4,
      fogUncapped: fogUncappedCh4,
      fogCapped: fogCappedCh4,
      organicWaste: organicWasteCh4,
      combined: combinedCh4,
      combinedMax: combinedMaxCh4,
      agstarWet: agstarWetCh4,
      netRemainingWet: netRemainingWetCh4,
    },
    fogWasCapped,
    mwe: {
      dairy: ch4M3YrToMwe(ch4ByCategory.dairy),
      hogs: ch4M3YrToMwe(ch4ByCategory.hogs),
      feedlot: ch4M3YrToMwe(ch4ByCategory.feedlot),
      poultry: ch4M3YrToMwe(ch4ByCategory.layers + ch4ByCategory.broilers + ch4ByCategory.turkeys),
      wetManure: wetManureMwe,
      wetManureMax: wetManureMaxMwe,
      dryLitter: dryLitterMwe,
      allManure: allManureMwe,
      allManureMax: allManureMaxMwe,
      foodWaste: ch4M3YrToMwe(foodWasteCh4),
      sludge: ch4M3YrToMwe(sludgeCh4),
      fogCapped: ch4M3YrToMwe(fogCappedCh4),
      organicWaste: organicWasteMwe,
      combined: combinedMwe,
      combinedMax: combinedMaxMwe,
      netRemainingWet: netRemainingWetMwe,
    },
    mwth: {
      wetManure: wetManureMwth,
      allManure: allManureMwth,
      organicWaste: organicWasteMwth,
      combined: combinedMwth,
      netRemainingWet: netRemainingWetMwth,
    },
    catchment,
    tier: headlineTier,
    tierLow,
    tierHigh,
    hasTierInterval: tierLow.id !== tierHigh.id,
    suppressedCategories,
    wetManureSuppressed,
    dominantLivestockStream,
    // Strictly reference / overlay only: never summed into CH4 or MWe totals
    reference: {
      bt23ManureDryTons: nonNeg(inputs.bt23ManureDryTons),
      efomFoodTons: nonNeg(inputs.efomFoodTons),
      efomFacilities: Math.round(nonNeg(inputs.efomFacilities)),
    },
  };
}
