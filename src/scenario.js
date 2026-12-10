/* Multi-Layer Scenario Modeler (/scenario/).
 * Uses Cooling Siting (Map 1), Biogas Feedstock (Map 2), and USDA 2022 Protected Area (Map 3)
 * in concert with interactive multi-criteria screening and RFC-4180 CSV shortlist export. */

import {
  COOLING_CLASS_BY_ID,
  BIOGAS_TIER_BY_ID,
  COLOCATION_CLASSES,
  COLOCATION_BY_ID,
  normalizeZip5,
  normalizeCountyFips,
  getBiogasMetricValue,
  joinCountyRecord,
  buildDeepLinks,
  filterScenarioCounties,
  formatScenarioCsv,
} from './atlas-model.js';

import {
  STATE_NAMES,
  zoneForState,
  geoRings,
  projectPoint,
  projectPoly,
  tracePoly,
  pointInPoly,
  buildNationalZones,
} from './projection.js';

const $ = (id) => document.getElementById(id);

const PRESETS = {
  overview: {
    crop: 'lettuce',
    coolingFilter: 'any',
    biogasStream: 'wet',
    minBiogasMwe: 0,
    minProtectedSqft: 0,
    stable2035Only: false,
    requireAgstar: false,
    stateFilter: 'ALL',
  },
  evap_chp: {
    crop: 'tomato',
    coolingFilter: 'evap_friendly',
    biogasStream: 'wet',
    minBiogasMwe: 1.0,
    minProtectedSqft: 0,
    stable2035Only: false,
    requireAgstar: false,
    stateFilter: 'ALL',
  },
  thermal_chp: {
    crop: 'lettuce',
    coolingFilter: 'high_heat',
    biogasStream: 'wet',
    minBiogasMwe: 1.0,
    minProtectedSqft: 0,
    stable2035Only: false,
    requireAgstar: false,
    stateFilter: 'ALL',
  },
  retrofit_hub: {
    crop: 'tomato',
    coolingFilter: 'any',
    biogasStream: 'wet',
    minBiogasMwe: 0.25,
    minProtectedSqft: 1_000_000,
    stable2035Only: false,
    requireAgstar: false,
    stateFilter: 'ALL',
  },
  megahub: {
    crop: 'tomato',
    coolingFilter: 'any',
    biogasStream: 'wet',
    minBiogasMwe: 5.0,
    minProtectedSqft: 0,
    stable2035Only: false,
    requireAgstar: false,
    stateFilter: 'ALL',
  },
};

const state = {
  theme: localStorage.getItem('opencea-theme') === 'light' ? 'light' : 'dark',
  activePreset: 'overview',
  coolingSource: 'ghcnh',
  overlayAgstar: true,
  legendFilter: null,
  criteria: { ...PRESETS.overview },

  selectedFips: '06019',
  hovered: null,

  // Separate source datasets joined client-side
  usStatesGeo: null,
  usCountiesGeo: null,
  stations: null,
  gridCells: null,
  gridLoading: false,
  coolingZctaByCode: new Map(),
  biogasByFips: new Map(),
  biogasZctaByCode: new Map(),
  agstarByFips: new Map(),
  nassByFips: new Map(),
  ghSmokeByFips: new Map(),
  countyFeatureByFips: new Map(),
  joinedCountyByFips: new Map(),
  matchedSet: new Set(),
  matchedList: [],

  // Canvas viewport
  view: { zoom: 1, panX: 0, panY: 0 },
  dragging: false,
  dragMoved: false,
  dragStart: { x: 0, y: 0, panX: 0, panY: 0 },
  canvasW: 800,
  canvasH: 550,
  dpr: 1,
  hitPolys: [],
};

const fmtInt = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('en-US') : 'N/A');
const fmt1 = (v) => (Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : 'N/A');
const fmt2 = (v) => (Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'N/A');
const fmtPct = (v) => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : 'N/A');
const fmtSqft = (v) => {
  if (!Number.isFinite(v) || v <= 0) return '0 sq ft';
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M sq ft`;
  if (v >= 10_000) return `${Math.round(v / 1000).toLocaleString('en-US')}k sq ft`;
  return `${Math.round(v).toLocaleString('en-US')} sq ft`;
};

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function isLight() {
  return state.theme === 'light';
}

function pickColor(entry) {
  if (!entry) return isLight() ? '#DCD8CF' : '#1E2D1C';
  return isLight() ? entry.colorLight : entry.colorDark;
}

function applyTheme() {
  document.documentElement.dataset.theme = isLight() ? 'light' : '';
  $('theme-toggle').textContent = isLight() ? 'Instrument dark' : 'Archive light';
}

function resizeCanvas() {
  const wrap = $('canvas-wrap');
  const canvas = $('map-canvas');
  const rect = wrap.getBoundingClientRect();
  state.dpr = Math.min(window.devicePixelRatio || 1, 2);
  state.canvasW = Math.max(300, Math.round(rect.width));
  state.canvasH = Math.max(300, Math.round(rect.height));
  canvas.width = Math.round(state.canvasW * state.dpr);
  canvas.height = Math.round(state.canvasH * state.dpr);
}

function resetView() {
  state.view = { zoom: 1, panX: 0, panY: 0 };
}

function hasActiveFilter() {
  const c = state.criteria;
  return (
    c.coolingFilter !== 'any' ||
    c.minBiogasMwe > 0 ||
    c.minProtectedSqft > 0 ||
    c.stable2035Only ||
    c.requireAgstar ||
    (c.stateFilter && c.stateFilter !== 'ALL')
  );
}

function rebuildAndFilter() {
  state.joinedCountyByFips.clear();
  if (!state.usCountiesGeo) return;
  const ds = {
    stations: state.stations,
    gridCells: state.gridCells,
    biogasByFips: state.biogasByFips,
    agstarByFips: state.agstarByFips,
    nassByFips: state.nassByFips,
    ghSmokeByFips: state.ghSmokeByFips,
  };
  const opts = { coolingSource: state.coolingSource, crop: state.criteria.crop };
  for (const feat of state.usCountiesGeo.features) {
    const joined = joinCountyRecord(feat.properties, ds, opts);
    if (joined) state.joinedCountyByFips.set(joined.fips, joined);
  }

  const all = [...state.joinedCountyByFips.values()];
  const matched = filterScenarioCounties(all, state.criteria);
  matched.sort((a, b) => {
    const am = getBiogasMetricValue(a.biogas, state.criteria.biogasStream);
    const bm = getBiogasMetricValue(b.biogas, state.criteria.biogasStream);
    if (bm !== am) return bm - am;
    return (b.nassProtected?.disclosedSqft ?? 0) - (a.nassProtected?.disclosedSqft ?? 0);
  });

  state.matchedList = matched;
  state.matchedSet = new Set(matched.map((c) => c.fips));

  let sumMwe = 0;
  let sumMwth = 0;
  for (const c of matched) {
    sumMwe += c.biogas?.wetMwe || 0;
    sumMwth += c.biogas?.wetMwth || 0;
  }
  $('stat-matched').textContent = fmtInt(matched.length);
  $('stat-mwe').textContent = `${fmt1(sumMwe)} MWe`;
  $('stat-mwth').textContent = `${fmt1(sumMwth)} MWth`;

  const filtering = hasActiveFilter();
  $('stage-title').textContent = filtering
    ? `Scenario Match Screen: ${fmtInt(matched.length)} Matching US Counties`
    : `National Co-Location Screen (${state.criteria.crop === 'tomato' ? 'Tomato 20 C Td' : 'Lettuce 18 C Td'} · ${state.coolingSource === 'nasa' ? 'NASA MERRA-2' : 'NOAA GHCNh'})`;
  $('shortlist-title').textContent = filtering
    ? `Matching Counties Shortlist (${fmtInt(matched.length)} total · showing top 25)`
    : 'Top 25 US Counties by Active Biogas Stream';
}

function renderMap() {
  if (!state.usStatesGeo || !state.usCountiesGeo) return;
  const canvas = $('map-canvas');
  const ctx = canvas.getContext('2d');
  const W = state.canvasW;
  const H = state.canvasH;
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

  const colors = {
    ground: cssVar('--ground') || '#0D1A0D',
    panel: cssVar('--panel') || '#12200F',
    line: cssVar('--line') || '#233A1A',
    ink: cssVar('--ink') || '#C4D9C8',
    ink3: cssVar('--ink-3') || '#6E7F68',
    accent: cssVar('--accent') || '#52E619',
    warn: cssVar('--warn') || '#E8A020',
  };

  ctx.fillStyle = colors.ground;
  ctx.fillRect(0, 0, W, H);

  state.hitPolys = [];
  const zones = buildNationalZones(state.usStatesGeo, W, H, true);
  const countyStroke = isLight() ? 'rgba(43,44,46,0.16)' : 'rgba(13,26,13,0.45)';
  const filtering = hasActiveFilter();

  for (const z of Object.values(zones)) {
    if (!z.box) continue;
    const bx = z.box.x * state.view.zoom + state.view.panX;
    const by = z.box.y * state.view.zoom + state.view.panY;
    const bw = z.box.w * state.view.zoom;
    const bh = z.box.h * state.view.zoom;
    ctx.fillStyle = colors.panel;
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeRect(bx, by, bw, bh);
    ctx.fillStyle = colors.ink3;
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillText(z.box.label, bx + 6, by + 13);
  }

  let selectedSp = null;
  let hoveredSp = null;

  for (const feat of state.usCountiesGeo.features) {
    const fips = normalizeCountyFips(feat.properties.f);
    const zone = zones[zoneForState(feat.properties.st)];
    if (!zone) continue;

    const rec = state.joinedCountyByFips.get(fips);
    const colId = rec?.colocation?.id || 'constrained';
    const inScenario = !filtering || state.matchedSet.has(fips);
    const inLegend = !state.legendFilter || colId === state.legendFilter;
    const dimmed = !inScenario || !inLegend;

    const screenPolys = [];
    ctx.beginPath();
    for (const poly of geoRings(feat.geometry)) {
      const sp = projectPoly(poly, zone.proj, zone.toScreen, state.view);
      screenPolys.push(sp);
      tracePoly(ctx, sp);
    }

    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.12;
    ctx.fillStyle = pickColor(COLOCATION_BY_ID[colId]);
    ctx.fill();
    ctx.strokeStyle = !dimmed && filtering ? (isLight() ? 'rgba(30,107,2,0.55)' : 'rgba(82,230,25,0.45)') : countyStroke;
    ctx.lineWidth = !dimmed && filtering ? 0.8 : 0.35;
    ctx.stroke();
    ctx.restore();

    state.hitPolys.push({ kind: 'county', id: fips, rec, inScenario, screenPolys });
    if (fips === state.selectedFips) selectedSp = screenPolys;
    if (state.hovered?.id === fips) hoveredSp = screenPolys;
  }

  // State borders
  ctx.strokeStyle = isLight() ? 'rgba(43,44,46,0.42)' : 'rgba(196,217,200,0.32)';
  ctx.lineWidth = 0.9;
  for (const feat of state.usStatesGeo.features) {
    const zone = zones[zoneForState(feat.properties.st)];
    if (!zone) continue;
    ctx.beginPath();
    for (const poly of geoRings(feat.geometry)) {
      tracePoly(ctx, projectPoly(poly, zone.proj, zone.toScreen, state.view));
    }
    ctx.stroke();
  }

  // Optional AgSTAR pins
  if (state.overlayAgstar && state.agstarByFips.size) {
    for (const ag of state.agstarByFips.values()) {
      if (!ag.activeCount || !Number.isFinite(ag.lat) || !Number.isFinite(ag.lon)) continue;
      if (filtering && !state.matchedSet.has(normalizeCountyFips(ag.fips))) continue;
      const zone = zones[zoneForState(ag.state)];
      if (!zone) continue;
      const [sx, sy] = projectPoint(ag.lon, ag.lat, zone.proj, zone.toScreen, state.view);
      if (sx < -10 || sx > W + 10 || sy < -10 || sy > H + 10) continue;
      const r = Math.min(7.5, 2.2 + Math.sqrt(ag.activeCount) * 1.15);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = isLight() ? 'rgba(176,114,26,0.22)' : 'rgba(232,160,32,0.24)';
      ctx.fill();
      ctx.strokeStyle = isLight() ? '#8F570A' : '#F4B942';
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
  }

  if (hoveredSp) {
    ctx.beginPath();
    for (const sp of hoveredSp) tracePoly(ctx, sp);
    ctx.strokeStyle = colors.ink;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  if (selectedSp) {
    ctx.beginPath();
    for (const sp of selectedSp) tracePoly(ctx, sp);
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }
}

function renderLegend() {
  const bar = $('legend-bar');
  bar.replaceChildren();
  for (const item of COLOCATION_CLASSES) {
    const btn = el('button', undefined, 'legend-item');
    btn.type = 'button';
    if (state.legendFilter === item.id) btn.classList.add('active');
    const sw = el('span', undefined, 'legend-swatch');
    sw.style.background = pickColor(item);
    btn.append(sw, el('span', item.shortLabel));
    btn.title = item.rule;
    btn.addEventListener('click', () => {
      state.legendFilter = state.legendFilter === item.id ? null : item.id;
      renderLegend();
      renderMap();
    });
    bar.append(btn);
  }
  bar.append(el('span', state.legendFilter ? 'Filtered (click to clear)' : 'Click swatch to isolate class', 'legend-hint'));
}

function makeKv(k, v, cls = '') {
  const d = el('div', undefined, 'kv');
  d.append(el('span', k, 'k'), el('span', v, cls ? `v ${cls}` : 'v'));
  return d;
}

function makePill(text, color = null, extra = '') {
  const p = el('span', undefined, extra ? `pill ${extra}` : 'pill');
  if (color) {
    const dot = el('span', undefined, 'dot');
    dot.style.background = color;
    p.append(dot);
  }
  p.append(el('span', text));
  return p;
}

function findRepZip(fips) {
  for (const [zip, rec] of state.biogasZctaByCode.entries()) {
    if (rec.fips === fips && state.coolingZctaByCode.has(zip)) return zip;
  }
  return null;
}

function renderInspector() {
  const panel = $('inspector');
  panel.replaceChildren();
  const cRec = state.joinedCountyByFips.get(state.selectedFips);
  if (!cRec) {
    const h = el('div', undefined, 'loc-header');
    h.append(el('div', '3-Layer Scenario Inspector', 'eyebrow'), el('div', 'Select a county on the map', 'loc-name'));
    panel.append(h);
    return;
  }

  const header = el('div', undefined, 'loc-header');
  header.append(
    el('div', `${cRec.namelsad}, ${cRec.state}`, 'loc-name'),
    el('div', `FIPS ${cRec.fips} · ${cRec.lat.toFixed(3)}, ${cRec.lon.toFixed(3)}`, 'loc-meta')
  );
  const badges = el('div', undefined, 'badge-row');
  const colMeta = COLOCATION_BY_ID[cRec.colocation.id];
  if (colMeta) badges.append(makePill(colMeta.label, pickColor(colMeta)));
  if (hasActiveFilter()) {
    badges.append(
      state.matchedSet.has(cRec.fips)
        ? makePill('Matches Scenario', null, 'ok')
        : makePill('Outside Filter', null, 'licence')
    );
  }
  header.append(badges);
  if (cRec.colocation.rationale) header.append(el('div', cRec.colocation.rationale, 'card-note'));
  panel.append(header);

  // Card 1: Cooling
  const coolCard = el('div', undefined, 'layer-card');
  const cHead = el('div', undefined, 'layer-card-head');
  cHead.append(el('h3', '1. Cooling Siting'), makePill(cRec.coolingSource === 'nasa' ? 'NASA MERRA-2' : 'NOAA GHCNh', null, 'licence'));
  coolCard.append(cHead);
  if (cRec.coolingRec) {
    const cmp = el('div', undefined, 'crop-compare');
    for (const [ck, cl] of [['lettuce', 'Lettuce (18 C Td)'], ['tomato', 'Tomato (20 C Td)']]) {
      const cd = cRec.coolingRec[ck];
      const cm = COOLING_CLASS_BY_ID[cd?.cls];
      const box = el('div', undefined, 'crop-box');
      box.append(el('span', cl, 'cb-title'));
      const line = el('span', undefined, 'cb-cls');
      const dot = el('span', undefined, 'dot');
      dot.style.width = '8px';
      dot.style.height = '8px';
      dot.style.borderRadius = '50%';
      dot.style.background = pickColor(cm);
      dot.style.flexShrink = '0';
      line.append(dot, el('span', cm?.shortLabel || cd?.cls || 'N/A'));
      box.append(line, el('span', `${fmtPct(cd?.shares?.pe)} pad-eff · ${cd?.shift2035 ? '2035 shift' : 'stable'}`, 'loc-meta'));
      cmp.append(box);
    }
    coolCard.append(cmp);
    const ac = cRec.coolingCrop;
    const kv = el('div', undefined, 'kv-grid');
    kv.append(
      makeKv('Cooling demand', `${fmtInt(ac?.med?.cd)} h/yr`),
      makeKv('Heating hours', `${fmtInt(ac?.med?.heat)} h/yr`),
      makeKv('Pad-ineffective', `${fmtInt(ac?.med?.pi)} h/yr`),
      makeKv('0.4% DB / WB', `${fmt1(ac?.ex?.db04)} C / ${fmt1(ac?.ex?.wb04)} C`)
    );
    coolCard.append(kv);
    if (cRec.station) {
      coolCard.append(el('div', `Station: ${cRec.station.icao || cRec.station.id} (${cRec.station.name})`, 'loc-meta mono'));
    }
  }
  panel.append(coolCard);

  // Card 2: Biogas
  const bioCard = el('div', undefined, 'layer-card');
  const bHead = el('div', undefined, 'layer-card-head');
  bHead.append(el('h3', '2. Biogas Feedstock'), makePill('Public Domain', null, 'licence'));
  bioCard.append(bHead);
  if (cRec.biogas) {
    const b = cRec.biogas;
    const tm = BIOGAS_TIER_BY_ID[b.tier];
    const row = el('div', undefined, 'badge-row');
    row.append(makePill(tm?.label || b.tier, pickColor(tm)));
    if (b.wetSuppressed) row.append(makePill('(D) range', null, 'odbl'));
    bioCard.append(row);

    const wMin = fmt2(b.wetMwe);
    const wMax = fmt2(b.wetMaxMwe);
    const wetStr = b.wetSuppressed && b.wetMaxMwe > b.wetMwe && wMax !== wMin ? `${wMin} to ${wMax} MWe` : `${wMin} MWe`;
    const kv = el('div', undefined, 'kv-grid');
    kv.append(
      makeKv('Wet manure CHP', wetStr, b.wetMwe >= 1.0 ? 'accent' : ''),
      makeKv('CHP thermal heat', `${fmt2(b.wetMwth)} MWth (45%)`),
      makeKv('Combined + BT23', `${fmt2(b.combinedMwe)} MWe`),
      makeKv('AgSTAR digesters', `${fmtInt(b.agstarActive)} active`)
    );
    bioCard.append(kv);
  } else {
    bioCard.append(el('div', 'USDA NASS biogas covers the 50 US states and DC.', 'card-note'));
  }
  panel.append(bioCard);

  // Card 3: Greenhouse Inventory
  const ghCard = el('div', undefined, 'layer-card');
  const gHead = el('div', undefined, 'layer-card-head');
  gHead.append(el('h3', '3. Greenhouse Inventory'), makePill('USDA 2022', null, 'licence'));
  ghCard.append(gHead);
  if (cRec.nassProtected) {
    const kv = el('div', undefined, 'kv-grid');
    kv.append(
      makeKv('USDA 2022 protected', fmtSqft(cRec.nassProtected.disclosedSqft), cRec.nassProtected.disclosedSqft >= 1_000_000 ? 'accent' : ''),
      makeKv('Metric area', `${fmtInt(cRec.nassProtected.disclosedM2)} m2`)
    );
    ghCard.append(kv);
  } else {
    ghCard.append(el('div', 'No county-level protected area reported in USDA 2022.', 'card-note'));
  }
  panel.append(ghCard);

  // Open in solitary explorers
  const repZip = findRepZip(cRec.fips);
  const links = buildDeepLinks({ zip: repZip, state: cRec.state, coolingSource: cRec.coolingSource, station: cRec.station });
  const aRow = el('div', undefined, 'action-links');
  if (links.evaluator) {
    const a1 = el('a', `${links.evaluatorLabel} ->`, 'action-link primary');
    a1.href = links.evaluator;
    aRow.append(a1);
  }
  const a2 = el('a', 'Cooling Map ->', 'action-link');
  a2.href = links.coolingMap;
  const a3 = el('a', 'Biogas Map ->', 'action-link');
  a3.href = links.biogasMap;
  const a4 = el('a', cRec.ghSmoke ? 'GH Footprints ->' : 'Greenhouse Atlas ->', 'action-link');
  a4.href = cRec.ghSmoke ? `../greenhouses/?smoke=${cRec.fips}` : `../greenhouses/?fips=${cRec.fips}`;
  aRow.append(a2, a3, a4);
  panel.append(aRow);
}

function renderShortlist() {
  const body = $('shortlist-body');
  body.replaceChildren();
  const top = state.matchedList.slice(0, 25);
  if (!top.length) {
    const tr = document.createElement('tr');
    const td = el('td', 'No US counties match the current combination of filters. Relax one criterion above.');
    td.colSpan = 8;
    tr.append(td);
    body.append(tr);
    return;
  }
  top.forEach((c, idx) => {
    const tr = el('tr', undefined, 'clickable');
    tr.append(
      el('td', String(idx + 1), 'mono'),
      el('td', `${c.namelsad}, ${c.state}`),
      el('td', COLOCATION_BY_ID[c.colocation.id]?.shortLabel || c.colocation.id, 'mono'),
      el('td', COOLING_CLASS_BY_ID[c.coolingCrop?.cls]?.shortLabel || 'N/A', 'mono'),
      el('td', fmtInt(c.coolingCrop?.med?.heat), 'num'),
      el('td', c.biogas ? fmt2(c.biogas.wetMwe) : 'N/A', 'num'),
      el('td', c.biogas ? fmt2(c.biogas.wetMwth) : 'N/A', 'num'),
      el('td', c.nassProtected ? fmtSqft(c.nassProtected.disclosedSqft) : '0 sq ft', 'num')
    );
    tr.addEventListener('click', () => {
      state.selectedFips = c.fips;
      renderMap();
      renderInspector();
    });
    body.append(tr);
  });
}

function syncControlsFromCriteria() {
  $('f-crop').value = state.criteria.crop;
  $('f-cooling').value = state.criteria.coolingFilter;
  $('f-biogas-min').value = String(state.criteria.minBiogasMwe);
  $('f-biogas-stream').value = state.criteria.biogasStream;
  $('f-gh-min').value = String(state.criteria.minProtectedSqft);
  $('f-stable2035').checked = Boolean(state.criteria.stable2035Only);
  $('f-req-agstar').checked = Boolean(state.criteria.requireAgstar);
  $('f-state').value = state.criteria.stateFilter || 'ALL';

  for (const b of $('preset-chips').querySelectorAll('button[data-preset]')) {
    b.setAttribute('aria-pressed', String(b.dataset.preset === state.activePreset));
  }
}

function readCriteriaFromControls() {
  state.activePreset = '';
  state.criteria = {
    crop: $('f-crop').value,
    coolingFilter: $('f-cooling').value,
    minBiogasMwe: Number($('f-biogas-min').value) || 0,
    biogasStream: $('f-biogas-stream').value,
    minProtectedSqft: Number($('f-gh-min').value) || 0,
    stable2035Only: $('f-stable2035').checked,
    requireAgstar: $('f-req-agstar').checked,
    stateFilter: $('f-state').value || 'ALL',
  };
  for (const b of $('preset-chips').querySelectorAll('button[data-preset]')) {
    b.setAttribute('aria-pressed', 'false');
  }
  refreshAll();
}

function refreshAll() {
  rebuildAndFilter();
  if (state.matchedList.length && !state.matchedSet.has(state.selectedFips) && hasActiveFilter()) {
    state.selectedFips = state.matchedList[0].fips;
  }
  renderMap();
  renderInspector();
  renderShortlist();
}

function applyPreset(presetKey) {
  if (!PRESETS[presetKey]) return;
  state.activePreset = presetKey;
  state.criteria = { ...PRESETS[presetKey] };
  syncControlsFromCriteria();
  refreshAll();
}

function exportCsv() {
  const csv = formatScenarioCsv(state.matchedList, { crop: state.criteria.crop });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `opencea-scenario-${state.criteria.crop}-${state.matchedList.length}counties.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function ensureGridLoaded() {
  if (state.gridCells || state.gridLoading) return;
  state.gridLoading = true;
  try {
    const r = await fetch('../evaluator/map/data/grid-national.json');
    if (r.ok) {
      const doc = await r.json();
      state.gridCells = doc.cells || {};
      if (state.coolingSource === 'nasa') refreshAll();
    }
  } finally {
    state.gridLoading = false;
  }
}

function handleSearch(raw) {
  const q = String(raw || '').trim();
  const statusEl = $('search-status');
  if (!q) { statusEl.textContent = ''; return; }
  if (/^\d{3,5}$/.test(q)) {
    const zip = normalizeZip5(q);
    const zRec = state.biogasZctaByCode.get(zip);
    if (!zRec || !state.joinedCountyByFips.has(zRec.fips)) {
      statusEl.textContent = `ZIP ${zip} not found.`;
      statusEl.className = 'search-status error';
      return;
    }
    state.selectedFips = zRec.fips;
    const c = state.joinedCountyByFips.get(zRec.fips);
    statusEl.textContent = `ZIP ${zip} -> ${c.namelsad}, ${c.state}`;
    statusEl.className = 'search-status';
    renderMap();
    renderInspector();
    return;
  }
  const norm = q.toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = norm.split(' ');
  let stF = null;
  if (parts.length >= 2 && STATE_NAMES[parts[parts.length - 1].toUpperCase()]) stF = parts.pop().toUpperCase();
  const nq = parts.join(' ');
  const hits = [];
  for (const c of state.joinedCountyByFips.values()) {
    if (stF && c.state !== stF) continue;
    const cn = c.name.toLowerCase();
    if (cn === nq) hits.unshift(c);
    else if (cn.startsWith(nq) || c.namelsad.toLowerCase().includes(nq)) hits.push(c);
  }
  if (!hits.length) {
    statusEl.textContent = `No county matched "${q}".`;
    statusEl.className = 'search-status error';
    return;
  }
  state.selectedFips = hits[0].fips;
  statusEl.textContent = `Selected ${hits[0].namelsad}, ${hits[0].state}`;
  statusEl.className = 'search-status';
  renderMap();
  renderInspector();
}

function hitTest(mx, my) {
  for (let i = state.hitPolys.length - 1; i >= 0; i--) {
    const item = state.hitPolys[i];
    for (const sp of item.screenPolys) {
      if (pointInPoly(mx, my, sp)) return item;
    }
  }
  return null;
}

function showTooltip(hit, cx, cy) {
  const tt = $('map-tooltip');
  if (!hit?.rec) { tt.hidden = true; return; }
  const r = hit.rec;
  tt.replaceChildren();
  tt.append(
    el('div', `${r.namelsad}, ${r.state}`, 'tt-title'),
    el('div', `${COOLING_CLASS_BY_ID[r.coolingCrop?.cls]?.shortLabel || 'N/A'} · ${r.biogas ? `${fmt2(r.biogas.wetMwe)} MWe` : 'No NASS'}`, 'tt-row'),
    el('div', `Heat: ${fmtInt(r.coolingCrop?.med?.heat)} h/yr · USDA: ${r.nassProtected ? fmtSqft(r.nassProtected.disclosedSqft) : '0'}`, 'tt-row')
  );
  const wr = $('canvas-wrap').getBoundingClientRect();
  let x = cx - wr.left + 14;
  let y = cy - wr.top + 14;
  if (x + 275 > wr.width) x = Math.max(8, cx - wr.left - 275);
  if (y + 80 > wr.height) y = Math.max(8, cy - wr.top - 80);
  tt.style.left = `${x}px`;
  tt.style.top = `${y}px`;
  tt.hidden = false;
}

function zoomBy(factor, cx, cy) {
  const nz = Math.max(0.85, Math.min(20, state.view.zoom * factor));
  const ratio = nz / state.view.zoom;
  state.view.panX = cx - (cx - state.view.panX) * ratio;
  state.view.panY = cy - (cy - state.view.panY) * ratio;
  state.view.zoom = nz;
  renderMap();
}

function bindEvents() {
  $('theme-toggle').addEventListener('click', () => {
    state.theme = isLight() ? 'dark' : 'light';
    localStorage.setItem('opencea-theme', state.theme);
    applyTheme();
    renderLegend();
    renderMap();
    renderInspector();
  });

  $('preset-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-preset]');
    if (btn) applyPreset(btn.dataset.preset);
  });

  for (const id of ['f-crop', 'f-cooling', 'f-biogas-min', 'f-biogas-stream', 'f-gh-min', 'f-stable2035', 'f-req-agstar', 'f-state']) {
    $(id).addEventListener('change', readCriteriaFromControls);
  }

  $('ov-agstar').addEventListener('change', (e) => {
    state.overlayAgstar = e.target.checked;
    renderMap();
  });

  $('source-toggle').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-source]');
    if (!btn) return;
    state.coolingSource = btn.dataset.source;
    for (const b of $('source-toggle').querySelectorAll('button[data-source]')) {
      b.setAttribute('aria-pressed', String(b.dataset.source === state.coolingSource));
    }
    if (state.coolingSource === 'nasa' && !state.gridCells) {
      $('map-loading').textContent = 'Loading NASA POWER MERRA-2 grid...';
      $('map-loading').hidden = false;
      await ensureGridLoaded();
      $('map-loading').hidden = true;
    }
    refreshAll();
  });

  $('btn-export-csv').addEventListener('click', exportCsv);
  $('btn-reset-filters').addEventListener('click', () => applyPreset('overview'));
  $('search-form').addEventListener('submit', (e) => { e.preventDefault(); handleSearch($('search-input').value); });
  $('btn-zoom-in').addEventListener('click', () => zoomBy(1.35, state.canvasW * 0.5, state.canvasH * 0.5));
  $('btn-zoom-out').addEventListener('click', () => zoomBy(1 / 1.35, state.canvasW * 0.5, state.canvasH * 0.5));
  $('btn-zoom-reset').addEventListener('click', () => { resetView(); renderMap(); });

  const canvas = $('map-canvas');
  canvas.addEventListener('mousedown', (e) => {
    state.dragging = true;
    state.dragMoved = false;
    state.dragStart = { x: e.clientX, y: e.clientY, panX: state.view.panX, panY: state.view.panY };
    canvas.classList.add('dragging');
  });
  window.addEventListener('mousemove', (e) => {
    if (state.dragging) {
      const dx = e.clientX - state.dragStart.x;
      const dy = e.clientY - state.dragStart.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) state.dragMoved = true;
      state.view.panX = state.dragStart.panX + dx;
      state.view.panY = state.dragStart.panY + dy;
      $('map-tooltip').hidden = true;
      renderMap();
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    if (mx < 0 || my < 0 || mx > rect.width || my > rect.height) {
      if (state.hovered) { state.hovered = null; $('map-tooltip').hidden = true; renderMap(); }
      return;
    }
    const hit = hitTest(mx, my);
    const changed = hit?.id !== state.hovered?.id;
    state.hovered = hit;
    canvas.style.cursor = hit ? 'pointer' : 'grab';
    showTooltip(hit, e.clientX, e.clientY);
    if (changed) renderMap();
  });
  window.addEventListener('mouseup', () => {
    if (!state.dragging) return;
    state.dragging = false;
    canvas.classList.remove('dragging');
  });
  canvas.addEventListener('click', (e) => {
    if (state.dragMoved) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);
    if (!hit) return;
    state.selectedFips = hit.id;
    renderMap();
    renderInspector();
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });
  window.addEventListener('resize', () => { resizeCanvas(); renderMap(); });
}

async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} loading ${url}`);
  return r.json();
}

async function init() {
  applyTheme();
  bindEvents();
  resizeCanvas();

  const [usStates, usCounties, stationsDoc, zctaIdx, biogasMetrics, agstarDoc, biogasZcta, nass2022, ghCountyRollups] =
    await Promise.all([
      fetchJson('../evaluator/map/data/us-states.geojson'),
      fetchJson('../evaluator/map/data/us-counties.geojson'),
      fetchJson('../evaluator/map/data/stations-national.json'),
      fetchJson('../evaluator/map/data/zcta-index.json'),
      fetchJson('../data/biogas-slim/counties-metrics.json'),
      fetchJson('../biogas/data/agstar-summary.json'),
      fetchJson('../biogas/data/zcta-lookup.json'),
      fetchJson('../data/greenhouses/nass-2022.json'),
      fetchJson('../data/greenhouses/smoke/county-rollups.json'),
    ]);

  state.usStatesGeo = usStates;
  state.usCountiesGeo = usCounties;
  state.stations = stationsDoc.stations || {};

  for (const f of usCounties.features) {
    const fips = normalizeCountyFips(f.properties.f);
    if (fips) state.countyFeatureByFips.set(fips, f);
  }
  for (const row of zctaIdx.rows || []) {
    const z = normalizeZip5(row[0]);
    if (z) state.coolingZctaByCode.set(z, { zcta: z, state: row[1] });
  }
  for (const [fips, props] of Object.entries(biogasMetrics.byFips || {})) {
    state.biogasByFips.set(normalizeCountyFips(fips), props);
  }
  const agList = Array.isArray(agstarDoc.counties) ? agstarDoc.counties : Object.values(agstarDoc.counties || {});
  for (const ag of agList) {
    const fips = normalizeCountyFips(ag?.fips);
    if (fips) state.agstarByFips.set(fips, ag);
  }
  const bLen = (biogasZcta.z || []).length;
  for (let i = 0; i < bLen; i++) {
    const z = normalizeZip5(biogasZcta.z[i]);
    if (z) state.biogasZctaByCode.set(z, { st: biogasZcta.st[i], fips: normalizeCountyFips(biogasZcta.fips[i]) });
  }
  for (const [fips, rec] of Object.entries(nass2022.counties || {})) {
    state.nassByFips.set(normalizeCountyFips(fips), rec);
  }
  for (const [fips, rec] of Object.entries(ghCountyRollups.byCountyFips || {})) {
    state.ghSmokeByFips.set(normalizeCountyFips(fips), rec);
  }

  const stSel = $('f-state');
  Object.keys(STATE_NAMES)
    .sort((a, b) => STATE_NAMES[a].localeCompare(STATE_NAMES[b]))
    .forEach((st) => {
      const opt = document.createElement('option');
      opt.value = st;
      opt.textContent = `${STATE_NAMES[st]} (${st})`;
      stSel.append(opt);
    });

  const params = new URLSearchParams(window.location.search);
  const qPreset = (params.get('preset') || '').trim().toLowerCase();
  const qFips = normalizeCountyFips(params.get('fips'));
  if (qPreset && PRESETS[qPreset]) {
    state.activePreset = qPreset;
    state.criteria = { ...PRESETS[qPreset] };
  }
  if (qFips && state.countyFeatureByFips.has(qFips)) {
    state.selectedFips = qFips;
  }

  syncControlsFromCriteria();
  $('map-loading').hidden = true;
  renderLegend();
  refreshAll();

  setTimeout(() => ensureGridLoaded(), 800);
}

init().catch((err) => {
  console.error('Scenario Modeler init error:', err);
  $('map-loading').hidden = false;
  $('map-loading').textContent = `Scenario Modeler failed to load: ${err.message}`;
});
