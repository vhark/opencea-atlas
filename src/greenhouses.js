/* Solitary Greenhouse Atlas Explorer (/greenhouses/).
 * Focused exclusively on protected-production inventory:
 *  - Nationwide USDA 2022 Census UNDER PROTECTION SQ FT (2,443 matched counties, Public Domain)
 *  - Lake County OH (39085) & Lancaster County PA (42071) Overture/OSM footprints,
 *    clustered operations, and 60 cm NAIP RGB + CIR aerial chips (ODbL-1.0 smoke preview). */

import {
  PROTECTED_AREA_TIERS,
  PROTECTED_TIER_BY_ID,
  OPERATION_SIZE_CLASSES,
  OPERATION_SIZE_BY_ID,
  normalizeZip5,
  normalizeCountyFips,
  classifyProtectedSqft,
  buildChipUrls,
} from './atlas-model.js';

import {
  STATE_NAMES,
  makeAlbers,
  zoneForState,
  projForState,
  geoRings,
  computeProjBounds,
  fitToBox,
  projectPoint,
  projectPoly,
  tracePoly,
  pointInPoly,
  buildNationalZones,
} from './projection.js';

const $ = (id) => document.getElementById(id);

const SMOKE_COUNTIES = {
  '39085': { fips: '39085', name: 'Lake County, OH', state: 'OH', shortLabel: 'Lake OH' },
  '42071': { fips: '42071', name: 'Lancaster County, PA', state: 'PA', shortLabel: 'Lancaster PA' },
};

const state = {
  theme: localStorage.getItem('opencea-theme') === 'light' ? 'light' : 'dark',
  scope: 'ALL',         // 'ALL' | 'STATE' | 'SMOKE'
  activeState: 'ALL',
  smokeFips: null,
  osmFilter: 'all',     // 'all' | 'confirmed'
  legendFilter: null,
  selectedFips: '06053', // Monterey County, CA (top US protected-area county) or Fresno
  selectedOpId: null,
  selectedBldgId: null,
  hovered: null,

  // Datasets
  usStatesGeo: null,
  usCountiesGeo: null,
  countyByFips: new Map(),
  nassByFips: new Map(),
  ghSmokeByFips: new Map(),
  ghSmokeZctaByCode: new Map(),
  ghOperations: [],
  ghBuildings: [],
  ghBuildingsByOp: new Map(),
  ghValidationByFips: new Map(),
  biogasZctaByCode: new Map(),
  stateGeos: new Map(),

  // Viewport
  view: { zoom: 1, panX: 0, panY: 0 },
  dragging: false,
  dragMoved: false,
  dragStart: { x: 0, y: 0, panX: 0, panY: 0 },
  canvasW: 800,
  canvasH: 550,
  dpr: 1,
  hitPolys: [],
  hitPoints: [],
};

const fmtInt = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('en-US') : 'N/A');
const fmt2 = (v) => (Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'N/A');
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
  if (!entry) return isLight() ? '#E5E1D9' : '#162414';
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

function filteredSmokeOps(fips) {
  return state.ghOperations.filter((o) => {
    if (o.properties.county_fips !== fips) return false;
    if (state.osmFilter === 'confirmed' && !(o.properties.osm_confirmed_buildings > 0)) return false;
    return true;
  });
}

function filteredSmokeBldgs(fips) {
  return state.ghBuildings.filter((b) => {
    if (b.properties.county_fips !== fips) return false;
    if (state.osmFilter === 'confirmed' && !b.properties.osm_greenhouse) return false;
    return true;
  });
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
    lineStrong: cssVar('--line-2') || '#2F4B22',
    ink: cssVar('--ink') || '#C4D9C8',
    ink3: cssVar('--ink-3') || '#6E7F68',
    accent: cssVar('--accent') || '#52E619',
    warn: cssVar('--warn') || '#E8A020',
  };

  ctx.fillStyle = colors.ground;
  ctx.fillRect(0, 0, W, H);

  state.hitPolys = [];
  state.hitPoints = [];

  if (state.scope === 'SMOKE' && state.smokeFips) {
    renderSmokeCounty(ctx, W, H, colors);
  } else if (state.scope === 'STATE' && state.activeState !== 'ALL') {
    renderStateCounties(ctx, W, H, colors);
  } else {
    renderNationalCounties(ctx, W, H, colors);
  }
}

function renderNationalCounties(ctx, W, H, colors) {
  const zones = buildNationalZones(state.usStatesGeo, W, H, false);
  const countyStroke = isLight() ? 'rgba(43,44,46,0.16)' : 'rgba(13,26,13,0.45)';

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
    if (feat.properties.st === 'PR') continue;
    const fips = normalizeCountyFips(feat.properties.f);
    const zone = zones[zoneForState(feat.properties.st)];
    if (!zone) continue;

    const nass = state.nassByFips.get(fips) || null;
    const tierId = classifyProtectedSqft(nass?.disclosedSqft, nass?.hasSuppression);
    const dimmed = state.legendFilter && tierId !== state.legendFilter;
    const screenPolys = [];

    ctx.beginPath();
    for (const poly of geoRings(feat.geometry)) {
      const sp = projectPoly(poly, zone.proj, zone.toScreen, state.view);
      screenPolys.push(sp);
      tracePoly(ctx, sp);
    }

    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.14;
    ctx.fillStyle = pickColor(PROTECTED_TIER_BY_ID[tierId]);
    ctx.fill();
    ctx.strokeStyle = countyStroke;
    ctx.lineWidth = 0.35;
    ctx.stroke();
    ctx.restore();

    state.hitPolys.push({ kind: 'county', id: fips, feat, nass, tierId, screenPolys });
    if (fips === state.selectedFips) selectedSp = screenPolys;
    if (state.hovered?.kind === 'county' && state.hovered.id === fips) hoveredSp = screenPolys;
  }

  // State borders
  ctx.strokeStyle = isLight() ? 'rgba(43,44,46,0.45)' : 'rgba(196,217,200,0.34)';
  ctx.lineWidth = 0.9;
  for (const feat of state.usStatesGeo.features) {
    if (feat.properties.st === 'PR') continue;
    const zone = zones[zoneForState(feat.properties.st)];
    if (!zone) continue;
    ctx.beginPath();
    for (const poly of geoRings(feat.geometry)) {
      tracePoly(ctx, projectPoly(poly, zone.proj, zone.toScreen, state.view));
    }
    ctx.stroke();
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

  // Highlight Lake OH and Lancaster PA smoke counties
  for (const [fips, meta] of Object.entries(SMOKE_COUNTIES)) {
    const feat = state.countyByFips.get(fips);
    if (!feat) continue;
    const [sx, sy] = projectPoint(feat.properties.lon, feat.properties.lat, zones.CONUS.proj, zones.CONUS.toScreen, state.view);
    ctx.beginPath();
    ctx.arc(sx, sy, 9.5, 0, Math.PI * 2);
    ctx.fillStyle = isLight() ? 'rgba(176,114,26,0.22)' : 'rgba(232,160,32,0.24)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = colors.warn;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = colors.warn;
    ctx.fill();

    const tag = `${meta.shortLabel} (Footprints)`;
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    const tw = ctx.measureText(tag).width;
    const lx = fips === '39085' ? sx - tw - 16 : sx + 12;
    const ly = fips === '39085' ? sy - 14 : sy + 4;
    ctx.fillStyle = colors.panel;
    ctx.strokeStyle = colors.warn;
    ctx.lineWidth = 1;
    ctx.fillRect(lx - 4, ly - 10, tw + 8, 15);
    ctx.strokeRect(lx - 4, ly - 10, tw + 8, 15);
    ctx.fillStyle = colors.warn;
    ctx.fillText(tag, lx, ly + 1);

    state.hitPoints.push({ kind: 'smoke_county', id: fips, x: sx, y: sy, r: 12, label: meta.name });
  }
}

function renderStateCounties(ctx, W, H, colors) {
  const st = state.activeState;
  const stCounties = state.usCountiesGeo.features.filter((f) => f.properties.st === st);
  if (!stCounties.length) return;
  const proj = projForState(st);
  const toScreen = fitToBox(computeProjBounds(stCounties, proj), 0, 0, W, H, 0.06);
  const strokeCol = isLight() ? 'rgba(43,44,46,0.32)' : 'rgba(196,217,200,0.28)';

  let selectedSp = null;
  let hoveredSp = null;

  for (const feat of stCounties) {
    const fips = normalizeCountyFips(feat.properties.f);
    const nass = state.nassByFips.get(fips) || null;
    const tierId = classifyProtectedSqft(nass?.disclosedSqft, nass?.hasSuppression);
    const dimmed = state.legendFilter && tierId !== state.legendFilter;
    const screenPolys = [];

    ctx.beginPath();
    for (const poly of geoRings(feat.geometry)) {
      const sp = projectPoly(poly, proj, toScreen, state.view);
      screenPolys.push(sp);
      tracePoly(ctx, sp);
    }

    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.14;
    ctx.fillStyle = pickColor(PROTECTED_TIER_BY_ID[tierId]);
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();

    state.hitPolys.push({ kind: 'county', id: fips, feat, nass, tierId, screenPolys });
    if (fips === state.selectedFips) selectedSp = screenPolys;
    if (state.hovered?.kind === 'county' && state.hovered.id === fips) hoveredSp = screenPolys;
  }

  // If OH or PA, show clickable smoke operations overlay
  if (st === 'OH' || st === 'PA') {
    for (const op of state.ghOperations) {
      if (op.properties.state !== st) continue;
      const [sx, sy] = projectPoint(op.properties.centroid_lon, op.properties.centroid_lat, proj, toScreen, state.view);
      ctx.beginPath();
      ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = colors.warn;
      ctx.fill();
      ctx.strokeStyle = colors.ground;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      state.hitPoints.push({ kind: 'smoke_county', id: op.properties.county_fips, x: sx, y: sy, r: 7, label: op.properties.county_name });
    }
  }

  if (hoveredSp) {
    ctx.beginPath();
    for (const sp of hoveredSp) tracePoly(ctx, sp);
    ctx.strokeStyle = colors.ink;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
  if (selectedSp) {
    ctx.beginPath();
    for (const sp of selectedSp) tracePoly(ctx, sp);
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }
}

function renderSmokeCounty(ctx, W, H, colors) {
  const fips = state.smokeFips;
  const countyFeat = state.countyByFips.get(fips);
  if (!countyFeat) return;
  const st = countyFeat.properties.st;
  const proj = makeAlbers(
    countyFeat.properties.lat - 0.3,
    countyFeat.properties.lat + 0.3,
    countyFeat.properties.lon,
    countyFeat.properties.lat,
    false
  );
  const ops = filteredSmokeOps(fips);
  const bldgs = filteredSmokeBldgs(fips);
  const bounds = computeProjBounds([countyFeat, ...ops], proj);
  const toScreen = fitToBox(bounds, 0, 0, W, H, 0.08);

  // County outline
  ctx.beginPath();
  for (const poly of geoRings(countyFeat.geometry)) {
    tracePoly(ctx, projectPoly(poly, proj, toScreen, state.view));
  }
  ctx.fillStyle = colors.panel;
  ctx.fill();
  ctx.strokeStyle = colors.lineStrong;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // ZCTA5 backdrop inside county
  const stGeo = state.stateGeos.get(st);
  if (stGeo) {
    for (const zFeat of stGeo.features) {
      const zip = normalizeZip5(zFeat.properties.z);
      const bRec = state.biogasZctaByCode.get(zip);
      if (bRec?.fips !== fips && !state.ghSmokeZctaByCode.has(zip)) continue;
      ctx.beginPath();
      for (const poly of geoRings(zFeat.geometry)) {
        tracePoly(ctx, projectPoly(poly, proj, toScreen, state.view));
      }
      const hasGh = state.ghSmokeZctaByCode.has(zip);
      ctx.fillStyle = hasGh
        ? (isLight() ? 'rgba(61,139,4,0.08)' : 'rgba(82,230,25,0.08)')
        : (isLight() ? 'rgba(43,44,46,0.025)' : 'rgba(196,217,200,0.025)');
      ctx.fill();
      ctx.strokeStyle = isLight() ? 'rgba(43,44,46,0.22)' : 'rgba(196,217,200,0.2)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
  }

  // Real Overture/OSM building footprints
  for (const b of bldgs) {
    const p = b.properties;
    const isSel = p.candidate_id === state.selectedBldgId || p.operation_id === state.selectedOpId;
    const screenPolys = [];
    ctx.beginPath();
    for (const poly of geoRings(b.geometry)) {
      const sp = projectPoly(poly, proj, toScreen, state.view);
      screenPolys.push(sp);
      tracePoly(ctx, sp);
    }
    ctx.fillStyle = isSel ? colors.accent : (isLight() ? 'rgba(61,139,4,0.55)' : 'rgba(82,230,25,0.55)');
    ctx.fill();
    ctx.strokeStyle = isSel ? colors.ink : colors.accent;
    ctx.lineWidth = isSel ? 2.0 : 1.0;
    ctx.stroke();
    state.hitPolys.push({ kind: 'building', id: p.candidate_id, building: b, screenPolys });
  }

  // Clustered operation markers
  for (const op of ops) {
    const p = op.properties;
    const sz = OPERATION_SIZE_BY_ID[p.size_class] || OPERATION_SIZE_BY_ID.medium;
    const dimmed = state.legendFilter && p.size_class !== state.legendFilter;
    const isSel = p.operation_id === state.selectedOpId;
    const isHov = state.hovered?.kind === 'operation' && state.hovered.id === p.operation_id;
    const [sx, sy] = projectPoint(p.centroid_lon, p.centroid_lat, proj, toScreen, state.view);

    if (state.view.zoom >= 2.2) {
      ctx.beginPath();
      for (const poly of geoRings(op.geometry)) {
        tracePoly(ctx, projectPoly(poly, proj, toScreen, state.view));
      }
      ctx.strokeStyle = pickColor(sz);
      ctx.lineWidth = isSel ? 2.2 : 1.1;
      ctx.stroke();
    }

    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.16;
    const r = sz.radius + (isSel ? 3 : isHov ? 2 : 0);
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fillStyle = pickColor(sz);
    ctx.fill();
    ctx.strokeStyle = isSel ? colors.ink : colors.ground;
    ctx.lineWidth = isSel ? 2.4 : 1.4;
    ctx.stroke();
    ctx.restore();

    state.hitPoints.push({ kind: 'operation', id: p.operation_id, op, x: sx, y: sy, r: r + 4 });
  }

  ctx.fillStyle = colors.ink3;
  ctx.font = '500 10px "IBM Plex Mono", monospace';
  ctx.fillText(
    `${SMOKE_COUNTIES[fips]?.name} · ${ops.length} clustered ops · ${bldgs.length} Overture/OSM footprints · Scroll to zoom`,
    14,
    H - 12
  );
}

function hitTest(mx, my) {
  for (let i = state.hitPoints.length - 1; i >= 0; i--) {
    const pt = state.hitPoints[i];
    if ((mx - pt.x) ** 2 + (my - pt.y) ** 2 <= pt.r * pt.r) return pt;
  }
  for (let i = state.hitPolys.length - 1; i >= 0; i--) {
    const item = state.hitPolys[i];
    for (const sp of item.screenPolys) {
      if (pointInPoly(mx, my, sp)) return item;
    }
  }
  return null;
}

function renderLegend() {
  const bar = $('legend-bar');
  bar.replaceChildren();
  const entries = state.scope === 'SMOKE' ? OPERATION_SIZE_CLASSES : PROTECTED_AREA_TIERS;
  for (const item of entries) {
    const btn = el('button', undefined, 'legend-item');
    btn.type = 'button';
    if (state.legendFilter === item.id) btn.classList.add('active');
    const sw = el('span', undefined, 'legend-swatch');
    sw.style.background = pickColor(item);
    btn.append(sw, el('span', item.shortLabel || item.label));
    btn.title = item.summary || item.label;
    btn.addEventListener('click', () => {
      state.legendFilter = state.legendFilter === item.id ? null : item.id;
      renderLegend();
      renderMap();
    });
    bar.append(btn);
  }
  bar.append(el('span', state.legendFilter ? 'Filtered (click to clear)' : 'Click swatch to isolate', 'legend-hint'));
}

function updateHeader() {
  const isSmoke = state.scope === 'SMOKE' && Boolean(state.smokeFips);
  $('osm-filter').hidden = !isSmoke;
  $('smoke-banner').hidden = !isSmoke;
  $('btn-back-us').hidden = state.scope === 'ALL';

  for (const b of $('scope-tabs').querySelectorAll('button[data-scope]')) {
    const activeKey = isSmoke ? `SMOKE:${state.smokeFips}` : 'ALL';
    b.setAttribute('aria-pressed', String(b.dataset.scope === activeKey && state.scope !== 'STATE'));
  }

  if (isSmoke) {
    const meta = SMOKE_COUNTIES[state.smokeFips];
    $('stage-title').textContent = `${meta.name} (${meta.fips}) · Building Footprints & 60 cm NAIP Chips`;
    $('stage-subtitle').textContent = 'Dot color shows total footprint area. Select a dot or roof to inspect the aerial imagery.';
  } else if (state.scope === 'STATE') {
    $('stage-title').textContent = `${STATE_NAMES[state.activeState] || state.activeState} · USDA 2022 Protected Area`;
    $('stage-subtitle').textContent = 'County-level 2022 USDA Census square footage under protection across 11 crop series';
  } else {
    $('stage-title').textContent = 'USDA 2022 Protected Production Area (All US Counties)';
    $('stage-subtitle').textContent = 'Click any county to inspect crop breakdown · Click amber markers for Lake OH & Lancaster PA footprints';
  }
}

function makeKv(k, v, cls = '') {
  const d = el('div', undefined, 'kv');
  d.append(el('span', k, 'k'), el('span', v, cls ? `v ${cls}` : 'v'));
  return d;
}

function renderInspector() {
  const panel = $('inspector');
  panel.replaceChildren();

  const fips = state.selectedFips;
  const countyFeat = fips ? state.countyByFips.get(fips) : null;
  const nass = fips ? state.nassByFips.get(fips) : null;
  const smokeCounty = fips ? state.ghSmokeByFips.get(fips) : null;
  const val = fips ? state.ghValidationByFips.get(fips) : null;

  let opFeat = state.selectedOpId ? state.ghOperations.find((o) => o.properties.operation_id === state.selectedOpId) : null;
  let bldgFeat = state.selectedBldgId ? state.ghBuildings.find((b) => b.properties.candidate_id === state.selectedBldgId) : null;
  if (opFeat && !bldgFeat) {
    bldgFeat = (state.ghBuildingsByOp.get(opFeat.properties.operation_id) || [])[0] || null;
  }

  if (!countyFeat) {
    const h = el('div', undefined, 'loc-header');
    h.append(el('div', 'Facility & County Inspector', 'eyebrow'), el('div', 'Select a county or greenhouse', 'loc-name'));
    panel.append(h);
    return;
  }

  const p = countyFeat.properties;
  const header = el('div', undefined, 'loc-header');
  const tRow = el('div', undefined, 'loc-title-row');
  tRow.append(el('div', `${p.n} County, ${p.st}`, 'loc-name'));
  if (state.scope === 'ALL') {
    const stBtn = el('button', `Zoom ${p.st}`);
    stBtn.type = 'button';
    stBtn.addEventListener('click', () => enterStateScope(p.st));
    tRow.append(stBtn);
  }
  header.append(tRow, el('div', `FIPS ${fips} · ${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`, 'loc-meta'));

  const badges = el('div', undefined, 'badge-row');
  const tierId = classifyProtectedSqft(nass?.disclosedSqft, nass?.hasSuppression);
  const tierMeta = PROTECTED_TIER_BY_ID[tierId];
  const pill = el('span', undefined, 'pill');
  const dot = el('span', undefined, 'dot');
  dot.style.background = pickColor(tierMeta);
  pill.append(dot, el('span', tierMeta?.label || tierId));
  badges.append(pill);
  if (smokeCounty) badges.append(el('span', 'Smoke Footprints (ODbL-1.0)', 'pill odbl'));
  header.append(badges);
  panel.append(header);

  // 1. Operation + 60 cm NAIP RGB/CIR Aerial Chips (when inspecting a smoke footprint)
  if (opFeat || bldgFeat) {
    const opP = opFeat?.properties || null;
    const bP = bldgFeat?.properties || null;
    const opBldgs = opP ? (state.ghBuildingsByOp.get(opP.operation_id) || []) : (bldgFeat ? [bldgFeat] : []);

    const card = el('div', undefined, 'layer-card');
    const head = el('div', undefined, 'layer-card-head');
    head.append(
      el('h3', opP ? `Operation ${opP.operation_id}` : 'Building Footprint'),
      el('span', opP?.osm_confirmed_buildings > 0 ? 'Source match' : 'Candidate', opP?.osm_confirmed_buildings > 0 ? 'pill' : 'pill odbl')
    );
    card.append(head);

    if (opP) {
      const kv = el('div', undefined, 'kv-grid');
      kv.append(
        makeKv('Cluster total area', `${fmtSqft(opP.total_area_sqft)} (${fmtInt(opP.total_area_m2)} m2)`, 'accent'),
        makeKv('Size class', `${opP.size_class} (${opP.building_count} bldg${opP.building_count === 1 ? '' : 's'})`),
        makeKv('ZCTA5', opP.zcta5 || 'N/A'),
        makeKv('Structure type', opP.is_smoke_placeholder ? 'Unverified (untrained classifier)' : opP.dominant_type)
      );
      card.append(kv);
    }

    if (bP?.candidate_id === 'ov_e2e89b37-ad5e-4c6f-9ff3-0e931a853a83') {
      card.append(el('p', 'Source review: this roof shares an edge with a separate 59 m² polygon tagged as a greenhouse. The tagged area lies outside the selected footprint.', 'card-note'));
    }

    if (bP) {
      const chips = buildChipUrls(bP);
      if (chips) {
        const pair = el('div', undefined, 'chip-pair');
        const figRgb = el('figure', undefined, 'chip-figure');
        const imgRgb = document.createElement('img');
        imgRgb.src = chips.rgb;
        imgRgb.alt = `NAIP ${chips.year} ${chips.gsdCm} cm RGB`;
        figRgb.append(imgRgb, el('figcaption', `NAIP ${chips.year} · ${chips.gsdCm} cm RGB`));

        const figCir = el('figure', undefined, 'chip-figure');
        const imgCir = document.createElement('img');
        imgCir.src = chips.cir;
        imgCir.alt = `NAIP ${chips.year} ${chips.gsdCm} cm Color-IR`;
        figCir.append(imgCir, el('figcaption', `NAIP ${chips.year} · ${chips.gsdCm} cm Color-IR`));
        pair.append(figRgb, figCir);
        card.append(pair);

        card.append(
          el(
            'div',
            `Footprint: ${fmtSqft(bP.footprint_area_sqft)} (${fmtInt(bP.footprint_area_m2)} m2) · rect ${fmt2(bP.rectangularity)} · aspect ${fmt2(bP.aspect_ratio)} · ${bP.naip_item_id}`,
            'card-note mono'
          )
        );
      }
      if (opBldgs.length > 1) {
        const bRow = el('div', undefined, 'action-links');
        opBldgs.forEach((bItem, idx) => {
          const btn = el('button', `Bldg ${idx + 1} (${fmtSqft(bItem.properties.footprint_area_sqft)})`);
          btn.type = 'button';
          if (bItem.properties.candidate_id === bP.candidate_id) btn.classList.add('active');
          btn.addEventListener('click', () => {
            state.selectedBldgId = bItem.properties.candidate_id;
            renderInspector();
            renderMap();
          });
          bRow.append(btn);
        });
        card.append(bRow);
      }
    }
    panel.append(card);
  }

  // 2. USDA 2022 Protected Production Area Card
  const usdaCard = el('div', undefined, 'layer-card');
  const uHead = el('div', undefined, 'layer-card-head');
  uHead.append(el('h3', 'USDA 2022 Protected Area'), el('span', 'Public Domain', 'pill licence'));
  usdaCard.append(uHead);

  if (nass) {
    const ha = (nass.disclosedM2 || 0) / 10000;
    const kv = el('div', undefined, 'kv-grid');
    kv.append(
      makeKv('Disclosed under cover', fmtSqft(nass.disclosedSqft), nass.disclosedSqft >= 1_000_000 ? 'accent' : ''),
      makeKv('Metric area', `${fmtInt(nass.disclosedM2)} m2 (${fmt2(ha)} ha)`)
    );
    usdaCard.append(kv);

    const cats = Object.entries(nass.categoriesSqft || {})
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1]);
    if (cats.length && nass.disclosedSqft > 0) {
      const bars = el('div', undefined, 'bar-list');
      for (const [k, v] of cats.slice(0, 5)) {
        const pct = Math.min(100, (v / nass.disclosedSqft) * 100);
        const row = el('div', undefined, 'bar-row');
        const meta = el('div', undefined, 'bar-meta');
        meta.append(el('span', k.replaceAll('_', ' ')), el('span', `${fmtSqft(v)} (${pct.toFixed(0)}%)`));
        const track = el('div', undefined, 'bar-track');
        const fill = el('div', undefined, 'bar-fill');
        fill.style.width = `${Math.max(2, pct)}%`;
        track.append(fill);
        row.append(meta, track);
        bars.append(row);
      }
      usdaCard.append(bars);
    }

    if (nass.hasSuppression && nass.suppressedCategories?.length) {
      usdaCard.append(
        el(
          'div',
          `USDA (D) disclosure-suppressed categories: ${nass.suppressedCategories.join(', ')}. True county total is higher than the disclosed floor.`,
          'loc-meta'
        )
      );
    }
  } else {
    usdaCard.append(el('div', 'No protected-production square footage reported for this county in USDA NASS 2022 Census.', 'card-note'));
  }
  panel.append(usdaCard);

  // 3. Smoke-county summary card & CTA
  if (smokeCounty) {
    const sCard = el('div', undefined, 'callout warn');
    sCard.append(
      el('div', `Greenhouse Atlas Smoke Rollup (${smokeCounty.operationCount} ops / ${smokeCounty.buildingCount} bldgs)`, 'callout-title'),
      el(
        'div',
        `Total smoke footprint area: ${fmtSqft(smokeCounty.totalAreaSqft)} (${smokeCounty.osmConfirmedBuildings} source matches).${val ? ` Ratio vs USDA disclosed: ${fmt2(val.atlasToUsdaDisclosedRatio)}x (plumbing check only; untrained head).` : ''}`
      )
    );
    if (state.scope !== 'SMOKE' || state.smokeFips !== fips) {
      const btn = el('button', `Open ${p.n} Footprints & 60 cm NAIP Chips`, 'active');
      btn.type = 'button';
      btn.addEventListener('click', () => enterSmokeCounty(fips));
      sCard.append(btn);
    }
    panel.append(sCard);
  }

  // Quiet cross-link to Scenario Modeler
  const links = el('div', undefined, 'action-links');
  const aScen = el('a', 'Inspect Cooling + Biogas in Scenario Modeler ->', 'action-link');
  aScen.href = `../scenario/?fips=${encodeURIComponent(fips)}`;
  links.append(aScen);
  panel.append(links);
}

function renderTopTable() {
  const body = $('top-table-body');
  body.replaceChildren();
  const rows = [];
  for (const [fips, nass] of state.nassByFips.entries()) {
    const feat = state.countyByFips.get(fips);
    if (!feat || !(nass.disclosedSqft > 0)) continue;
    const topCat = Object.entries(nass.categoriesSqft || {}).sort((a, b) => b[1] - a[1])[0];
    rows.push({ fips, feat, nass, topCat });
  }
  rows.sort((a, b) => b.nass.disclosedSqft - a.nass.disclosedSqft);

  rows.slice(0, 15).forEach((r, idx) => {
    const tr = el('tr', undefined, 'clickable');
    const isSmoke = Boolean(SMOKE_COUNTIES[r.fips]);
    tr.append(
      el('td', String(idx + 1), 'mono'),
      el('td', `${r.feat.properties.n} County, ${r.feat.properties.st}`),
      el('td', isSmoke ? 'USDA + Smoke Footprints' : 'USDA 2022', 'mono'),
      el('td', fmtSqft(r.nass.disclosedSqft), 'num'),
      el('td', fmt2((r.nass.disclosedM2 || 0) / 10000), 'num'),
      el('td', r.topCat ? `${r.topCat[0].replaceAll('_', ' ')} (${fmtSqft(r.topCat[1])})` : 'N/A'),
      el('td', r.nass.hasSuppression ? `${r.nass.suppressedCategories.length} series` : 'None', 'mono')
    );
    tr.addEventListener('click', () => {
      state.selectedFips = r.fips;
      state.selectedOpId = null;
      state.selectedBldgId = null;
      if (state.scope !== 'ALL') {
        state.scope = 'ALL';
        state.smokeFips = null;
        state.activeState = 'ALL';
        $('state-select').value = 'ALL';
        resetView();
        updateHeader();
        renderLegend();
      }
      renderMap();
      renderInspector();
    });
    body.append(tr);
  });
}

async function ensureStateGeo(st) {
  if (state.stateGeos.has(st)) return state.stateGeos.get(st);
  const resp = await fetch(`../evaluator/map/data/states/${encodeURIComponent(st)}.geojson`);
  if (!resp.ok) throw new Error(`Could not load ${st} geometry`);
  const geo = await resp.json();
  state.stateGeos.set(st, geo);
  return geo;
}

function enterNationalScope() {
  state.scope = 'ALL';
  state.activeState = 'ALL';
  state.smokeFips = null;
  state.selectedOpId = null;
  state.selectedBldgId = null;
  state.legendFilter = null;
  $('state-select').value = 'ALL';
  resetView();
  updateHeader();
  renderLegend();
  renderMap();
  renderInspector();
}

function enterStateScope(st) {
  if (st === 'ALL') return enterNationalScope();
  state.scope = 'STATE';
  state.activeState = st;
  state.smokeFips = null;
  state.selectedOpId = null;
  state.selectedBldgId = null;
  state.legendFilter = null;
  $('state-select').value = st;
  resetView();
  updateHeader();
  renderLegend();
  renderMap();
  renderInspector();
}

function selectBestSmokeOp(fips) {
  const ops = filteredSmokeOps(fips).sort((a, b) => {
    const aOsm = (a.properties.osm_confirmed_buildings || 0) > 0 ? 1 : 0;
    const bOsm = (b.properties.osm_confirmed_buildings || 0) > 0 ? 1 : 0;
    if (bOsm !== aOsm) return bOsm - aOsm;
    return (b.properties.total_area_m2 || 0) - (a.properties.total_area_m2 || 0);
  });
  if (ops.length) {
    state.selectedOpId = ops[0].properties.operation_id;
    const bldgs = (state.ghBuildingsByOp.get(state.selectedOpId) || []).filter(
      (b) => state.osmFilter !== 'confirmed' || b.properties.osm_greenhouse
    );
    state.selectedBldgId = bldgs[0]?.properties?.candidate_id || null;
  } else {
    state.selectedOpId = null;
    state.selectedBldgId = null;
  }
}

async function enterSmokeCounty(fips) {
  const meta = SMOKE_COUNTIES[fips];
  if (!meta) return;
  $('map-loading').textContent = `Loading ${meta.name} footprints & ZCTA backdrop...`;
  $('map-loading').hidden = false;
  try {
    await ensureStateGeo(meta.state);
    state.scope = 'SMOKE';
    state.smokeFips = fips;
    state.activeState = meta.state;
    state.selectedFips = fips;
    state.legendFilter = null;
    selectBestSmokeOp(fips);
    $('state-select').value = meta.state;
    resetView();
    updateHeader();
    renderLegend();
    renderMap();
    renderInspector();
  } finally {
    $('map-loading').hidden = true;
  }
}

function handleSearch(raw) {
  const q = String(raw || '').trim();
  const statusEl = $('search-status');
  if (!q) { statusEl.textContent = ''; return; }

  if (/^\d{3,5}$/.test(q)) {
    const zip = normalizeZip5(q);
    const zRec = state.biogasZctaByCode.get(zip);
    if (!zRec) {
      statusEl.textContent = `ZIP ${zip} not found.`;
      statusEl.className = 'search-status error';
      return;
    }
    statusEl.textContent = `ZIP ${zip} -> ${zRec.st} (FIPS ${zRec.fips})`;
    statusEl.className = 'search-status';
    state.selectedFips = zRec.fips;
    if (SMOKE_COUNTIES[zRec.fips]) {
      enterSmokeCounty(zRec.fips);
    } else {
      enterStateScope(zRec.st);
    }
    return;
  }

  const norm = q.toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = norm.split(' ');
  let stFilter = null;
  if (parts.length >= 2 && STATE_NAMES[parts[parts.length - 1].toUpperCase()]) {
    stFilter = parts.pop().toUpperCase();
  }
  const nameQ = parts.join(' ');
  const matches = [];
  for (const [fips, feat] of state.countyByFips.entries()) {
    if (feat.properties.st === 'PR') continue;
    if (stFilter && feat.properties.st !== stFilter) continue;
    const cn = feat.properties.n.toLowerCase();
    if (cn === nameQ) matches.unshift(fips);
    else if (cn.startsWith(nameQ) || cn.includes(nameQ)) matches.push(fips);
  }
  if (!matches.length) {
    statusEl.textContent = `No county matched "${q}".`;
    statusEl.className = 'search-status error';
    return;
  }
  const fips = matches[0];
  const feat = state.countyByFips.get(fips);
  state.selectedFips = fips;
  statusEl.textContent = `Selected ${feat.properties.n} County, ${feat.properties.st}`;
  statusEl.className = 'search-status';
  if (SMOKE_COUNTIES[fips]) {
    enterSmokeCounty(fips);
  } else {
    if (state.scope !== 'ALL') enterNationalScope();
    state.selectedFips = fips;
    renderMap();
    renderInspector();
  }
}

function showTooltip(hit, cx, cy) {
  const tt = $('map-tooltip');
  if (!hit) { tt.hidden = true; return; }
  tt.replaceChildren();
  if (hit.kind === 'smoke_county') {
    tt.append(
      el('div', `${hit.label} (Smoke Test)`, 'tt-title'),
      el('div', 'Click to view Overture/OSM footprints & 60 cm NAIP chips', 'tt-row')
    );
  } else if (hit.kind === 'operation') {
    const p = hit.op.properties;
    tt.append(
      el('div', `Operation ${p.operation_id} (${p.size_class})`, 'tt-title'),
      el('div', `${p.building_count} bldgs · ${fmtSqft(p.total_area_sqft)} · ${p.osm_confirmed_buildings} OSM`, 'tt-row')
    );
  } else if (hit.kind === 'building') {
    const p = hit.building.properties;
    tt.append(
      el('div', `Building Footprint (${p.osm_greenhouse ? 'Source match' : 'Candidate'})`, 'tt-title'),
      el('div', `${fmtSqft(p.footprint_area_sqft)} · Click for NAIP RGB/CIR`, 'tt-row')
    );
  } else if (hit.kind === 'county') {
    const p = hit.feat.properties;
    tt.append(
      el('div', `${p.n} County, ${p.st}`, 'tt-title'),
      el('div', `USDA 2022: ${hit.nass ? fmtSqft(hit.nass.disclosedSqft) : 'No record'}${hit.nass?.hasSuppression ? ' (+ (D) suppressed)' : ''}`, 'tt-row')
    );
  } else {
    tt.hidden = true;
    return;
  }

  const wrapRect = $('canvas-wrap').getBoundingClientRect();
  let x = cx - wrapRect.left + 14;
  let y = cy - wrapRect.top + 14;
  if (x + 275 > wrapRect.width) x = Math.max(8, cx - wrapRect.left - 275);
  if (y + 80 > wrapRect.height) y = Math.max(8, cy - wrapRect.top - 80);
  tt.style.left = `${x}px`;
  tt.style.top = `${y}px`;
  tt.hidden = false;
}

function zoomBy(factor, cx, cy) {
  const nz = Math.max(0.85, Math.min(28, state.view.zoom * factor));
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

  $('scope-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-scope]');
    if (!btn) return;
    const sc = btn.dataset.scope;
    if (sc === 'ALL') enterNationalScope();
    else if (sc.startsWith('SMOKE:')) enterSmokeCounty(sc.split(':')[1]);
  });

  $('osm-filter').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-osm]');
    if (!btn) return;
    state.osmFilter = btn.dataset.osm;
    for (const b of $('osm-filter').querySelectorAll('button[data-osm]')) {
      b.setAttribute('aria-pressed', String(b.dataset.osm === state.osmFilter));
    }
    if (state.smokeFips) selectBestSmokeOp(state.smokeFips);
    renderMap();
    renderInspector();
  });

  $('search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    handleSearch($('search-input').value);
  });

  $('state-select').addEventListener('change', (e) => enterStateScope(e.target.value));
  $('btn-back-us').addEventListener('click', () => enterNationalScope());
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
    const changed = hit?.id !== state.hovered?.id || hit?.kind !== state.hovered?.kind;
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
    if (hit.kind === 'smoke_county') {
      enterSmokeCounty(hit.id);
    } else if (hit.kind === 'operation') {
      state.selectedOpId = hit.id;
      const bldgs = (state.ghBuildingsByOp.get(hit.id) || []).filter(
        (b) => state.osmFilter !== 'confirmed' || b.properties.osm_greenhouse
      );
      state.selectedBldgId = bldgs[0]?.properties?.candidate_id || null;
      renderMap();
      renderInspector();
    } else if (hit.kind === 'building') {
      state.selectedBldgId = hit.id;
      state.selectedOpId = hit.building.properties.operation_id;
      renderMap();
      renderInspector();
    } else if (hit.kind === 'county') {
      state.selectedFips = hit.id;
      state.selectedOpId = null;
      state.selectedBldgId = null;
      renderMap();
      renderInspector();
    }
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

  const [usStates, usCounties, nass2022, ghCountyRollups, ghZctaRollups, ghOps, ghBldgs, ghVal, biogasZcta] =
    await Promise.all([
      fetchJson('../evaluator/map/data/us-states.geojson'),
      fetchJson('../evaluator/map/data/us-counties.geojson'),
      fetchJson('../data/greenhouses/nass-2022.json'),
      fetchJson('../data/greenhouses/smoke/county-rollups.json'),
      fetchJson('../data/greenhouses/smoke/zcta-rollups.json'),
      fetchJson('../data/greenhouses/smoke/operations.geojson'),
      fetchJson('../data/greenhouses/smoke/buildings.geojson'),
      fetchJson('../data/greenhouses/smoke/validation.json'),
      fetchJson('../biogas/data/zcta-lookup.json'),
    ]);

  state.usStatesGeo = usStates;
  state.usCountiesGeo = usCounties;
  for (const f of usCounties.features) {
    const fips = normalizeCountyFips(f.properties.f);
    if (fips) state.countyByFips.set(fips, f);
  }

  let matchedCount = 0;
  let totalSqft = 0;
  for (const [fips, rec] of Object.entries(nass2022.counties || {})) {
    const nf = normalizeCountyFips(fips);
    state.nassByFips.set(nf, rec);
    if (state.countyByFips.has(nf)) {
      matchedCount += 1;
      totalSqft += rec.disclosedSqft || 0;
    }
  }
  $('stat-counties').textContent = fmtInt(matchedCount);
  $('stat-sqft').textContent = totalSqft >= 1_000_000_000
    ? `${(totalSqft / 1_000_000_000).toFixed(2)}B`
    : `${(totalSqft / 1_000_000).toFixed(0)}M`;

  for (const [fips, rec] of Object.entries(ghCountyRollups.byCountyFips || {})) {
    state.ghSmokeByFips.set(normalizeCountyFips(fips), rec);
  }
  for (const [zip, rec] of Object.entries(ghZctaRollups.byZcta5 || {})) {
    state.ghSmokeZctaByCode.set(normalizeZip5(zip), rec);
  }
  state.ghOperations = ghOps.features || [];
  state.ghBuildings = ghBldgs.features || [];
  for (const b of state.ghBuildings) {
    const opId = b.properties.operation_id;
    if (!state.ghBuildingsByOp.has(opId)) state.ghBuildingsByOp.set(opId, []);
    state.ghBuildingsByOp.get(opId).push(b);
  }
  for (const v of ghVal.countiesCompared || []) {
    state.ghValidationByFips.set(normalizeCountyFips(v.countyFips), v);
  }

  const bLen = (biogasZcta.z || []).length;
  for (let i = 0; i < bLen; i++) {
    const zip = normalizeZip5(biogasZcta.z[i]);
    if (zip) state.biogasZctaByCode.set(zip, { st: biogasZcta.st[i], fips: normalizeCountyFips(biogasZcta.fips[i]) });
  }

  // State dropdown (50 states + DC)
  const stSelect = $('state-select');
  Object.keys(STATE_NAMES)
    .filter((s) => s !== 'PR')
    .sort((a, b) => STATE_NAMES[a].localeCompare(STATE_NAMES[b]))
    .forEach((st) => {
      const opt = document.createElement('option');
      opt.value = st;
      opt.textContent = `${STATE_NAMES[st]} (${st})`;
      stSelect.append(opt);
    });

  // Default to #1 USDA county if 06053 present, else 06019
  if (!state.countyByFips.has(state.selectedFips)) state.selectedFips = '06019';

  $('map-loading').hidden = true;
  updateHeader();
  renderLegend();
  renderTopTable();

  const params = new URLSearchParams(window.location.search);
  const qSmoke = normalizeCountyFips(params.get('smoke'));
  const qFips = normalizeCountyFips(params.get('fips'));
  const qState = (params.get('state') || '').trim().toUpperCase();

  if (qSmoke && SMOKE_COUNTIES[qSmoke]) {
    await enterSmokeCounty(qSmoke);
  } else if (qState && STATE_NAMES[qState] && qState !== 'PR') {
    enterStateScope(qState);
  } else {
    if (qFips && state.countyByFips.has(qFips)) state.selectedFips = qFips;
    renderMap();
    renderInspector();
  }
}

init().catch((err) => {
  console.error('Greenhouse Atlas init error:', err);
  $('map-loading').hidden = false;
  $('map-loading').textContent = `Greenhouse Atlas failed to load: ${err.message}`;
});
