/**
 * Zero-dependency interactive Canvas Albers Equal-Area Conic map viewer
 * for the Grownetics US Biogas Feedstock Map.
 */

import {
  HAUL_CIRCLE_KM2,
  VIABILITY_TIERS,
  classifyBiogasTier,
  getTierById,
} from './biogas-model.js';

const DENSITY_STOPS = [
  { min: 200, label: '>= 200 kWe/100 km2', dark: '#52E619', light: '#1E6B02' },
  { min: 60, label: '60 to 200', dark: '#38A617', light: '#429B04' },
  { min: 15, label: '15 to 60', dark: '#E8A020', light: '#C57F15' },
  { min: 1, label: '1 to 15', dark: '#5D7458', light: '#A89B7A' },
  { min: 0, label: '< 1', dark: '#1A2A17', light: '#DFDCD4' },
];

const EFOM_STOPS = [
  { min: 50000, label: '>= 50k wet t/yr', dark: '#F2B830', light: '#9E5A04' },
  { min: 5000, label: '5k to 50k', dark: '#D68920', light: '#C57F15' },
  { min: 500, label: '500 to 5k', dark: '#8A6728', light: '#C8A35E' },
  { min: 1, label: '1 to 500', dark: '#424E3B', light: '#C9C3B4' },
  { min: 0, label: 'None reported', dark: '#1A2A17', light: '#DFDCD4' },
];

const LAYER_META = {
  wet_manure: {
    label: 'Wet manure headline tier (dairy + swine)',
    mode: 'tier',
    unit: 'MWe',
    getCountyValue: (p) => p.wetMwe,
    getZctaValue: (p) => p.wetMwe,
  },
  all_manure: {
    label: 'All livestock manure (incl. feedlot + poultry)',
    mode: 'tier',
    unit: 'MWe',
    getCountyValue: (p) => p.allManureMwe,
    getZctaValue: (p, countyMap) => {
      const c = countyMap.get(p.fips);
      return c ? c.allManureMwe : p.wetMwe;
    },
  },
  combined: {
    label: 'Combined manure + organic waste (BT23)',
    mode: 'tier',
    unit: 'MWe',
    getCountyValue: (p) => p.combinedMwe,
    getZctaValue: (p) => p.combMwe,
  },
  net_remaining: {
    label: 'Net remaining after existing AgSTAR digesters',
    mode: 'tier',
    unit: 'MWe',
    getCountyValue: (p) => p.netRemainingWetMwe,
    getZctaValue: (p, countyMap) => {
      const c = countyMap.get(p.fips);
      return c ? c.netRemainingWetMwe : p.wetMwe;
    },
  },
  spatial_density: {
    label: '15-mile uniform spatial density (kWe / 100 km2)',
    mode: 'density',
    unit: 'kWe/100 km2',
    getCountyValue: (p) => p.densityKwe100Km2,
    getZctaValue: (p) => p.dens,
  },
  efom_overlay: {
    label: 'Industrial food-waste processors (EPA EFOM overlay)',
    mode: 'efom',
    unit: 'wet t/yr',
    getCountyValue: (p) => p.efomTonsMid,
    getZctaValue: (p) => p.efomT,
  },
};

const STREAM_LABELS = {
  dairy: 'Dairy cows',
  hogs: 'Hogs & pigs',
  feedlot: 'Feedlot beef',
  layers: 'Poultry layers',
  broilers: 'Poultry broilers',
  turkeys: 'Turkeys',
  beef_cows: 'Range beef cows',
};

const CA_BENCHMARKS = [
  { fips: '06107', label: 'Tulare (Hub)' },
  { fips: '06047', label: 'Merced (Hub)' },
  { fips: '06031', label: 'Kings (Hub)' },
  { fips: '06099', label: 'Stanislaus (Hub)' },
  { fips: '06019', label: 'Fresno (Hub)' },
  { fips: '06071', label: 'San Bernardino (Spread)' },
  { fips: '06037', label: 'Los Angeles (Food Waste)' },
  { fips: '06003', label: 'Alpine (Tier 0)' },
];

// ---------------------------------------------------------------------------
// Albers Equal-Area Conic projection (USGS standard + AK/HI national insets)
// ---------------------------------------------------------------------------

const DEG = Math.PI / 180;

function makeAlbers(phi1Deg, phi2Deg, phi0Deg, lam0Deg) {
  const phi1 = phi1Deg * DEG;
  const phi2 = phi2Deg * DEG;
  const phi0 = phi0Deg * DEG;
  const lam0 = lam0Deg * DEG;
  const n = 0.5 * (Math.sin(phi1) + Math.sin(phi2));
  const C = Math.cos(phi1) ** 2 + 2 * n * Math.sin(phi1);
  const rho0 = Math.sqrt(Math.max(0, C - 2 * n * Math.sin(phi0))) / n;

  return (lonDeg, latDeg) => {
    const lon = lonDeg > 0 ? lonDeg - 360 : lonDeg;
    const lam = lon * DEG;
    const phi = latDeg * DEG;
    const theta = n * (lam - lam0);
    const rho = Math.sqrt(Math.max(0, C - 2 * n * Math.sin(phi))) / n;
    const x = rho * Math.sin(theta);
    const y = -(rho0 - rho * Math.cos(theta));
    return [x, y];
  };
}

const CONUS_ALBERS = makeAlbers(29.5, 45.5, 37.5, -96.0);
const AK_ALBERS = makeAlbers(55.0, 65.0, 50.0, -154.0);
const HI_ALBERS = makeAlbers(8.0, 18.0, 13.0, -157.0);

function projectNationalPoint(lon, lat, state) {
  if (state === 'AK') {
    const [ax, ay] = AK_ALBERS(lon, lat);
    // Scale and place Alaska cleanly in bottom-left inset under CONUS
    return [ax * 0.34 - 0.33, ay * 0.34 + 0.245];
  }
  if (state === 'HI') {
    const [hx, hy] = HI_ALBERS(lon, lat);
    return [hx * 0.92 - 0.145, hy * 0.92 + 0.23];
  }
  return CONUS_ALBERS(lon, lat);
}

function createProjector(features, stateScope, totalStatesLoaded) {
  if (stateScope === 'ALL' && totalStatesLoaded > 1) {
    return {
      isNationalComposite: true,
      project: (lon, lat, st) => projectNationalPoint(lon, lat, st),
    };
  }
  if (stateScope === 'AK') {
    return { isNationalComposite: false, project: (lon, lat) => AK_ALBERS(lon, lat) };
  }
  if (stateScope === 'HI') {
    return { isNationalComposite: false, project: (lon, lat) => HI_ALBERS(lon, lat) };
  }

  // Fit local Albers centered on active feature extent
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const f of features) {
    const coords = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of coords) {
      for (const pt of poly[0]) {
        const lon = pt[0] > 0 ? pt[0] - 360 : pt[0];
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (pt[1] < minLat) minLat = pt[1];
        if (pt[1] > maxLat) maxLat = pt[1];
      }
    }
  }
  if (!Number.isFinite(minLon)) {
    return { isNationalComposite: false, project: (lon, lat) => CONUS_ALBERS(lon, lat) };
  }
  const latSpan = Math.max(1.0, maxLat - minLat);
  const phi1 = minLat + latSpan / 6;
  const phi2 = maxLat - latSpan / 6;
  const phi0 = 0.5 * (minLat + maxLat);
  const lam0 = 0.5 * (minLon + maxLon);
  const localProj = makeAlbers(phi1, phi2, phi0, lam0);
  return { isNationalComposite: false, project: (lon, lat) => localProj(lon, lat) };
}

function projectGeometry(geometry, projector, state) {
  const polysRaw = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const polys = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const poly of polysRaw) {
    const rings = [];
    for (const ring of poly) {
      const projRing = new Float64Array(ring.length * 2);
      for (let i = 0; i < ring.length; i += 1) {
        const [x, y] = projector.project(ring[i][0], ring[i][1], state);
        projRing[i * 2] = x;
        projRing[i * 2 + 1] = y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      rings.push(projRing);
    }
    polys.push(rings);
  }
  return { polys, bbox: [minX, minY, maxX, maxY] };
}

function pointInRing(x, y, ring) {
  let inside = false;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i * 2];
    const yi = ring[i * 2 + 1];
    const xj = ring[j * 2];
    const yj = ring[j * 2 + 1];
    const intersect = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInProjectedFeature(x, y, projected) {
  const [minX, minY, maxX, maxY] = projected.bbox;
  if (x < minX || x > maxX || y < minY || y > maxY) return false;
  for (const rings of projected.polys) {
    if (pointInRing(x, y, rings[0])) {
      let inHole = false;
      for (let h = 1; h < rings.length; h += 1) {
        if (pointInRing(x, y, rings[h])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Formatting & escaping helpers
// ---------------------------------------------------------------------------

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(n, decimals = 0) {
  if (!Number.isFinite(Number(n))) return '0';
  return Number(n).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtMwe(mwe) {
  const v = Number(mwe) || 0;
  if (v === 0) return '0.00 MWe';
  if (v < 0.01) return `${fmtNum(v * 1000, 1)} kWe`;
  if (v < 1) return `${fmtNum(v, 3)} MWe`;
  return `${fmtNum(v, 2)} MWe`;
}

function fmtMwth(mwth) {
  const v = Number(mwth) || 0;
  if (v === 0) return '0.00 MWth';
  if (v < 0.01) return `${fmtNum(v * 1000, 1)} kWth`;
  if (v < 1) return `${fmtNum(v, 3)} MWth`;
  return `${fmtNum(v, 2)} MWth`;
}

function fmtPct(rate) {
  return `${(Number(rate || 0) * 100).toFixed(1)}%`;
}

// ---------------------------------------------------------------------------
// Application state
// ---------------------------------------------------------------------------

const state = {
  theme: 'dark',
  layer: 'wet_manure',
  resolution: 'counties', // 'counties' | 'zctas'
  stateScope: 'ALL',
  showAgstar: true,

  manifest: null,
  validation: null,
  agstarSummary: null,
  countiesFc: null,
  statesFc: null,
  zctaLookup: null,
  countyByFips: new Map(),
  stateZctaCache: new Map(),

  projector: null,
  projectedPolys: [], // { feature, id, props, polys, bbox }
  projectedOutlines: [],
  projectedAgstar: [],
  baseBbox: [0, 0, 1, 1],

  // Viewport transform in projected coordinates
  centerX: 0,
  centerY: 0,
  scale: 1,
  minScale: 0.5,
  maxScale: 40,

  hoveredItem: null,
  selectedCountyFips: null,
  selectedZip: null,

  isDragging: false,
  dragMoved: false,
  dragStartX: 0,
  dragStartY: 0,
  dragOriginCenterX: 0,
  dragOriginCenterY: 0,
};

// DOM references
const dom = {
  scopePill: document.getElementById('scope-pill'),
  themeToggle: document.getElementById('theme-toggle'),
  layerSelect: document.getElementById('layer-select'),
  stateSelect: document.getElementById('state-select'),
  resCounties: document.getElementById('res-counties'),
  resZctas: document.getElementById('res-zctas'),
  searchInput: document.getElementById('search-input'),
  searchResults: document.getElementById('search-results'),
  agstarToggle: document.getElementById('agstar-toggle'),
  downloadCsv: document.getElementById('download-csv'),
  downloadGeojson: document.getElementById('download-geojson'),
  mapStage: document.getElementById('map-stage'),
  canvas: document.getElementById('map-canvas'),
  mapStatus: document.getElementById('map-status'),
  tooltip: document.getElementById('map-tooltip'),
  legendItems: document.getElementById('legend-items'),
  legendNote: document.getElementById('legend-note'),
  zoomIn: document.getElementById('zoom-in'),
  zoomOut: document.getElementById('zoom-out'),
  zoomReset: document.getElementById('zoom-reset'),
  inspector: document.getElementById('inspector'),
  validationTableWrap: document.getElementById('validation-table-wrap'),
  validationRecallNote: document.getElementById('validation-recall-note'),
  provenanceList: document.getElementById('provenance-list'),
  footerMeta: document.getElementById('footer-meta'),
};

// ---------------------------------------------------------------------------
// Color scales
// ---------------------------------------------------------------------------

function getColorForValue(val) {
  const isLight = state.theme === 'light';
  const meta = LAYER_META[state.layer];
  if (meta.mode === 'tier') {
    const tier = classifyBiogasTier(val);
    return isLight ? tier.colorLight : tier.colorDark;
  }
  const stops = meta.mode === 'density' ? DENSITY_STOPS : EFOM_STOPS;
  const v = Number(val) || 0;
  for (const s of stops) {
    if (v >= s.min) return isLight ? s.light : s.dark;
  }
  const last = stops[stops.length - 1];
  return isLight ? last.light : last.dark;
}

function getFeatureValue(props) {
  const meta = LAYER_META[state.layer];
  if (state.resolution === 'zctas') {
    return meta.getZctaValue(props, state.countyByFips);
  }
  return meta.getCountyValue(props);
}

function renderLegend() {
  const isLight = state.theme === 'light';
  const meta = LAYER_META[state.layer];
  const parts = [];

  if (meta.mode === 'tier') {
    for (const t of VIABILITY_TIERS) {
      const color = isLight ? t.colorLight : t.colorDark;
      parts.push(
        `<span class="legend-item"><span class="legend-swatch" style="background:${color}"></span>${esc(t.shortLabel)}</span>`
      );
    }
  } else {
    const stops = meta.mode === 'density' ? DENSITY_STOPS : EFOM_STOPS;
    for (const s of stops) {
      const color = isLight ? s.light : s.dark;
      parts.push(
        `<span class="legend-item"><span class="legend-swatch" style="background:${color}"></span>${esc(s.label)}</span>`
      );
    }
  }

  if (state.showAgstar) {
    parts.push(
      `<span class="legend-item"><span class="legend-circle"></span>AgSTAR active digesters</span>`
    );
  }
  dom.legendItems.innerHTML = parts.join('');
}

// ---------------------------------------------------------------------------
// Data loading & projection preparation
// ---------------------------------------------------------------------------

async function fetchJson(url) {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Failed to fetch ${url} (HTTP ${resp.status})`);
  }
  return resp.json();
}

async function ensureStateZctasLoaded(st) {
  if (state.stateZctaCache.has(st)) {
    return state.stateZctaCache.get(st);
  }
  dom.mapStatus.textContent = `Loading ${st} ZCTA5 polygons...`;
  const fc = await fetchJson(`data/states/${encodeURIComponent(st)}.geojson`);
  state.stateZctaCache.set(st, fc);
  return fc;
}

function getVisibleCountyFeatures() {
  if (!state.countiesFc) return [];
  if (state.stateScope === 'ALL') return state.countiesFc.features;
  return state.countiesFc.features.filter((f) => f.properties.state === state.stateScope);
}

async function rebuildProjection(resetView = true) {
  const visibleCounties = getVisibleCountyFeatures();
  const totalStates = state.manifest ? state.manifest.states.length : 1;

  let activeFeatures = visibleCounties;
  if (state.resolution === 'zctas') {
    const targetSt =
      state.stateScope !== 'ALL'
        ? state.stateScope
        : state.manifest.states.length === 1
          ? state.manifest.states[0]
          : null;
    if (targetSt) {
      const zfc = await ensureStateZctasLoaded(targetSt);
      activeFeatures = zfc.features;
    } else {
      // National scope with ZCTA toggled: require selecting a single state first
      state.resolution = 'counties';
      dom.resCounties.setAttribute('aria-pressed', 'true');
      dom.resZctas.setAttribute('aria-pressed', 'false');
      activeFeatures = visibleCounties;
    }
  }

  state.projector = createProjector(visibleCounties, state.stateScope, totalStates);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  state.projectedPolys = activeFeatures.map((f) => {
    const st = f.properties.state || f.properties.st;
    const proj = projectGeometry(f.geometry, state.projector, st);
    if (proj.bbox[0] < minX) minX = proj.bbox[0];
    if (proj.bbox[1] < minY) minY = proj.bbox[1];
    if (proj.bbox[2] > maxX) maxX = proj.bbox[2];
    if (proj.bbox[3] > maxY) maxY = proj.bbox[3];
    return {
      feature: f,
      id: state.resolution === 'zctas' ? f.properties.z : f.properties.fips,
      props: f.properties,
      polys: proj.polys,
      bbox: proj.bbox,
    };
  });

  // State outlines
  const visibleOutlines = state.statesFc
    ? state.statesFc.features.filter(
        (f) => state.stateScope === 'ALL' || f.properties.state === state.stateScope
      )
    : [];
  state.projectedOutlines = visibleOutlines.map((f) =>
    projectGeometry(f.geometry, state.projector, f.properties.state)
  );

  // AgSTAR centroid markers
  state.projectedAgstar = [];
  for (const f of visibleCounties) {
    const p = f.properties;
    if (p.agstarActive > 0) {
      const [x, y] = state.projector.project(p.lon, p.lat, p.state);
      state.projectedAgstar.push({
        fips: p.fips,
        name: p.name,
        state: p.state,
        activeCount: p.agstarActive,
        operationalCount: p.agstarOperational,
        constructionCount: p.agstarConstruction,
        x,
        y,
      });
    }
  }

  state.baseBbox = Number.isFinite(minX) ? [minX, minY, maxX, maxY] : [-0.5, -0.5, 0.5, 0.5];
  if (resetView) {
    fitViewToBbox(state.baseBbox);
  }
  updateStatusOverlay();
  drawMap();
}

function fitViewToBbox(bbox) {
  const rect = dom.mapStage.getBoundingClientRect();
  const w = Math.max(300, rect.width);
  const h = Math.max(300, rect.height);
  const pad = 28;
  const bw = Math.max(1e-6, bbox[2] - bbox[0]);
  const bh = Math.max(1e-6, bbox[3] - bbox[1]);
  const scale = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
  state.centerX = 0.5 * (bbox[0] + bbox[2]);
  state.centerY = 0.5 * (bbox[1] + bbox[3]);
  state.scale = scale;
  state.minScale = scale * 0.65;
  state.maxScale = scale * 28;
}

function zoomToBbox(bbox) {
  const rect = dom.mapStage.getBoundingClientRect();
  const w = Math.max(300, rect.width);
  const h = Math.max(300, rect.height);
  const bw = Math.max(1e-4, bbox[2] - bbox[0]);
  const bh = Math.max(1e-4, bbox[3] - bbox[1]);
  const targetScale = Math.min(state.maxScale, Math.max(state.scale, Math.min(w * 0.25 / bw, h * 0.25 / bh)));
  state.centerX = 0.5 * (bbox[0] + bbox[2]);
  state.centerY = 0.5 * (bbox[1] + bbox[3]);
  state.scale = Math.min(state.maxScale, targetScale);
  drawMap();
}

function updateStatusOverlay() {
  const scopeTxt =
    state.stateScope === 'ALL'
      ? state.manifest.states.length === 1
        ? `${state.manifest.states[0]} Prototype`
        : 'US National (50 States + DC)'
      : `State: ${state.stateScope}`;
  const geomTxt =
    state.resolution === 'zctas'
      ? `${fmtNum(state.projectedPolys.length)} ZCTA5s`
      : `${fmtNum(state.projectedPolys.length)} counties`;
  dom.mapStatus.textContent = `Albers Equal-Area Conic | ${scopeTxt} | ${geomTxt}`;
}

// ---------------------------------------------------------------------------
// Canvas rendering
// ---------------------------------------------------------------------------

function projToScreen(px, py, width, height) {
  return [
    (px - state.centerX) * state.scale + width / 2,
    (py - state.centerY) * state.scale + height / 2,
  ];
}

function screenToProj(sx, sy, width, height) {
  return [
    (sx - width / 2) / state.scale + state.centerX,
    (sy - height / 2) / state.scale + state.centerY,
  ];
}

function drawPolygonPath(ctx, polys, width, height) {
  ctx.beginPath();
  for (const rings of polys) {
    for (const ring of rings) {
      const n = ring.length / 2;
      if (n < 3) continue;
      for (let i = 0; i < n; i += 1) {
        const sx = (ring[i * 2] - state.centerX) * state.scale + width / 2;
        const sy = (ring[i * 2 + 1] - state.centerY) * state.scale + height / 2;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
    }
  }
}

function drawMap() {
  const rect = dom.mapStage.getBoundingClientRect();
  const width = Math.max(1, Math.floor(rect.width));
  const height = Math.max(1, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  if (dom.canvas.width !== Math.floor(width * dpr) || dom.canvas.height !== Math.floor(height * dpr)) {
    dom.canvas.width = Math.floor(width * dpr);
    dom.canvas.height = Math.floor(height * dpr);
  }

  const ctx = dom.canvas.getContext('2d');
  ctx.save();
  ctx.scale(dpr, dpr);

  const isLight = state.theme === 'light';
  const bg = isLight ? '#F3F0ED' : '#0D1A0D';
  const borderCol = isLight ? 'rgba(43, 44, 46, 0.24)' : 'rgba(196, 217, 200, 0.20)';
  const stateOutlineCol = isLight ? 'rgba(43, 44, 46, 0.58)' : 'rgba(196, 217, 200, 0.50)';
  const accentCol = isLight ? '#246B00' : '#52E619';
  const hoverCol = isLight ? '#2B2C2E' : '#FFFFFF';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle national inset labels for AK / HI when in national composite mode
  if (state.projector && state.projector.isNationalComposite) {
    ctx.save();
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillStyle = isLight ? '#7A7C7E' : '#6E7F68';
    const [akx, aky] = projToScreen(-0.42, 0.16, width, height);
    const [hix, hiy] = projToScreen(-0.18, 0.18, width, height);
    ctx.fillText('AK INSET', akx, aky);
    ctx.fillText('HI INSET', hix, hiy);
    ctx.restore();
  }

  // 1. Fill polygons
  ctx.lineWidth = state.resolution === 'zctas' ? 0.5 : 0.75;
  ctx.strokeStyle = borderCol;
  for (const item of state.projectedPolys) {
    const val = getFeatureValue(item.props);
    drawPolygonPath(ctx, item.polys, width, height);
    ctx.fillStyle = getColorForValue(val);
    ctx.fill('evenodd');
    ctx.stroke();
  }

  // 2. State outlines
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = stateOutlineCol;
  for (const outline of state.projectedOutlines) {
    drawPolygonPath(ctx, outline.polys, width, height);
    ctx.stroke();
  }

  // 3. Selected feature highlight
  const selectedId = state.resolution === 'zctas' && state.selectedZip ? state.selectedZip : state.selectedCountyFips;
  if (selectedId) {
    const selItem = state.projectedPolys.find((it) => it.id === selectedId);
    if (selItem) {
      drawPolygonPath(ctx, selItem.polys, width, height);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = accentCol;
      ctx.stroke();
    }
  }

  // 4. Hovered feature highlight
  if (state.hoveredItem) {
    drawPolygonPath(ctx, state.hoveredItem.polys, width, height);
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = hoverCol;
    ctx.stroke();
  }

  // 5. EPA AgSTAR operational/construction digester markers
  if (state.showAgstar && state.projectedAgstar.length > 0) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const m of state.projectedAgstar) {
      const [sx, sy] = projToScreen(m.x, m.y, width, height);
      if (sx < -30 || sx > width + 30 || sy < -30 || sy > height + 30) continue;
      const r = Math.min(20, Math.max(4.5, 3.6 + Math.sqrt(m.activeCount) * 2.1));
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.86)' : 'rgba(13, 26, 13, 0.84)';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = accentCol;
      ctx.stroke();

      if (m.activeCount >= 2 && r >= 6.2) {
        ctx.font = '600 9px "IBM Plex Mono", monospace';
        ctx.fillStyle = isLight ? '#1E6B02' : '#52E619';
        ctx.fillText(String(m.activeCount), sx, sy + 0.5);
      }
    }
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Hover tooltip & Inspector panel rendering
// ---------------------------------------------------------------------------

function showTooltip(item, clientX, clientY) {
  const stageRect = dom.mapStage.getBoundingClientRect();
  const x = clientX - stageRect.left;
  const y = clientY - stageRect.top;
  const p = item.props;
  const meta = LAYER_META[state.layer];
  const val = getFeatureValue(p);

  let html = '';
  if (state.resolution === 'zctas') {
    const county = state.countyByFips.get(p.fips);
    const tier = getTierById(p.tier);
    html = `
      <div class="tt-title">ZIP ${esc(p.z)} (${esc(p.county)}, ${esc(p.st)})</div>
      <div class="tt-row"><span>County headline tier</span><strong>${esc(tier.label)}</strong></div>
      <div class="tt-row"><span>Weighted density</span><strong>${fmtNum(p.dens, 1)} kWe/100 km2</strong></div>
      <div class="tt-row"><span>ZIP EFOM processors</span><strong>${fmtNum(p.efomN)} (${fmtNum(p.efomT, 0)} t/yr)</strong></div>
      ${county && county.agstarActive > 0 ? `<div class="tt-row"><span>County AgSTAR active</span><strong>${county.agstarActive}</strong></div>` : ''}
    `;
  } else {
    const tier = getTierById(p.tier);
    const activeValStr =
      meta.mode === 'tier'
        ? fmtMwe(val)
        : meta.mode === 'density'
          ? `${fmtNum(val, 1)} kWe/100 km2`
          : `${fmtNum(val, 0)} wet t/yr (${p.efomCount} sites)`;
    html = `
      <div class="tt-title">${esc(p.namelsad)}, ${esc(p.state)}</div>
      <div class="tt-row"><span>Headline tier</span><strong>${esc(tier.label)}</strong></div>
      <div class="tt-row"><span>Active layer</span><strong>${esc(activeValStr)}</strong></div>
      <div class="tt-row"><span>Wet manure / Combined</span><strong>${fmtMwe(p.wetMwe)} / ${fmtMwe(p.combinedMwe)}</strong></div>
      <div class="tt-row"><span>AgSTAR active</span><strong>${fmtNum(p.agstarActive)}</strong></div>
      ${p.wetSuppressed ? `<div class="tt-row"><span>NASS (D) flag</span><strong>Suppressed (floor shown)</strong></div>` : ''}
    `;
  }

  dom.tooltip.innerHTML = html;
  dom.tooltip.hidden = false;

  const ttRect = dom.tooltip.getBoundingClientRect();
  let left = x + 14;
  let top = y + 14;
  if (left + ttRect.width > stageRect.width - 8) left = Math.max(8, x - ttRect.width - 14);
  if (top + ttRect.height > stageRect.height - 8) top = Math.max(8, y - ttRect.height - 14);
  dom.tooltip.style.left = `${left}px`;
  dom.tooltip.style.top = `${top}px`;
}

function hideTooltip() {
  dom.tooltip.hidden = true;
}

function renderOverviewInspector() {
  const counties = getVisibleCountyFeatures().map((f) => f.properties);
  const totalWet = counties.reduce((s, c) => s + c.wetMwe, 0);
  const totalComb = counties.reduce((s, c) => s + c.combinedMwe, 0);
  const totalNet = counties.reduce((s, c) => s + c.netRemainingWetMwe, 0);
  const totalAgstar = counties.reduce((s, c) => s + c.agstarActive, 0);
  const totalEfom = counties.reduce((s, c) => s + c.efomCount, 0);

  const tierCounts = Object.fromEntries(VIABILITY_TIERS.map((t) => [t.id, 0]));
  for (const c of counties) {
    tierCounts[c.tier] = (tierCounts[c.tier] || 0) + 1;
  }

  const isLight = state.theme === 'light';
  const scopeTitle =
    state.stateScope === 'ALL'
      ? state.manifest.states.length === 1
        ? `${counties[0]?.stateName || state.manifest.states[0]} Summary`
        : 'United States Summary'
      : `${counties[0]?.stateName || state.stateScope} Summary`;

  // Quick-select chips: CA benchmarks if CA is visible, otherwise top 6 wet-manure hubs
  let quickChips = [];
  if (counties.some((c) => c.state === 'CA') && state.stateScope !== 'ALL' || (state.manifest.states.length === 1 && state.manifest.states[0] === 'CA')) {
    quickChips = CA_BENCHMARKS.filter((b) => state.countyByFips.has(b.fips));
  } else {
    quickChips = [...counties]
      .sort((a, b) => b.wetMwe - a.wetMwe)
      .slice(0, 6)
      .map((c) => ({ fips: c.fips, label: `${c.name}, ${c.state}` }));
  }

  dom.inspector.innerHTML = `
    <div class="inspector-head">
      <div>
        <span class="eyebrow">Scope Overview</span>
        <h2>${esc(scopeTitle)}</h2>
        <div class="inspector-sub">${fmtNum(counties.length)} counties | Click any county or search a 5-digit ZIP</div>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-box primary">
        <div class="kpi-label">Wet Manure (Headline)</div>
        <div class="kpi-val">${fmtMwe(totalWet)}</div>
        <div class="kpi-sub">Dairy + swine confirmed floor</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Combined (Manure + BT23)</div>
        <div class="kpi-val">${fmtMwe(totalComb)}</div>
        <div class="kpi-sub">All livestock + food/sludge/FOG</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Net Remaining Wet</div>
        <div class="kpi-val">${fmtMwe(totalNet)}</div>
        <div class="kpi-sub">${fmtNum(totalAgstar)} active AgSTAR digesters</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">EPA EFOM Overlay</div>
        <div class="kpi-val">${fmtNum(totalEfom)}</div>
        <div class="kpi-sub">Industrial food processors</div>
      </div>
    </div>

    <div class="insp-section">
      <h3>Headline Wet-Manure Tier Distribution</h3>
      <div class="breakdown-list">
        ${VIABILITY_TIERS.map((t) => `
          <div class="breakdown-row">
            <span class="breakdown-dot" style="background:${isLight ? t.colorLight : t.colorDark}"></span>
            <span class="breakdown-name">${esc(t.label)}</span>
            <span class="breakdown-meta">${t.minMwe > 0 ? `>= ${t.minMwe} MWe` : '< 0.06 MWe'}</span>
            <span class="breakdown-val">${fmtNum(tierCounts[t.id] || 0)}</span>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="insp-section">
      <h3>Quick-Inspect Counties</h3>
      <div class="chip-list">
        ${quickChips.map((q) => `<button type="button" class="chip-btn" data-select-fips="${esc(q.fips)}">${esc(q.label)}</button>`).join('')}
      </div>
    </div>

    <div class="callout">
      <div class="callout-title">Thermal Co-Location Note</div>
      Biogas CHP produces ~1.36x as much recoverable thermal energy (45% thermal efficiency, 4.19 kWh_th/m3 CH4) as electricity (33% electrical efficiency, 3.07 kWh_e/m3 CH4), directly applicable to co-located greenhouse heating.
    </div>
  `;

  dom.inspector.querySelectorAll('[data-select-fips]').forEach((btn) => {
    btn.addEventListener('click', () => selectCounty(btn.dataset.selectFips, true));
  });
}

function renderSelectedInspector() {
  const c = state.countyByFips.get(state.selectedCountyFips);
  if (!c) {
    renderOverviewInspector();
    return;
  }

  const isLight = state.theme === 'light';
  const tier = getTierById(c.tier);
  const tierLow = getTierById(c.tierLow);
  const tierHigh = getTierById(c.tierHigh);
  const tierColor = isLight ? tier.colorLight : tier.colorDark;

  // Optional ZIP banner when a 5-digit ZIP was selected
  let zipBannerHtml = '';
  if (state.selectedZip && state.zctaLookup) {
    const zIdx = state.zctaLookup.z.indexOf(state.selectedZip);
    if (zIdx >= 0) {
      const zEfomN = state.zctaLookup.efomN[zIdx];
      const zEfomT = state.zctaLookup.efomT[zIdx];
      const zW = state.zctaLookup.w[zIdx];
      const splits = state.zctaLookup.splits?.[state.selectedZip];
      const splitStr = splits
        ? splits
            .map(([fp, w]) => {
              const sc = state.countyByFips.get(fp);
              return `${sc ? sc.name : fp} (${(w * 100).toFixed(0)}%)`;
            })
            .join(', ')
        : `${c.namelsad} (${(zW * 100).toFixed(0)}%)`;

      zipBannerHtml = `
        <div class="callout accent">
          <div class="callout-title">Selected 5-Digit ZIP (ZCTA5): ${esc(state.selectedZip)}</div>
          <div class="kv-list">
            <div class="kv-row"><span>County overlap (land-area weights)</span><span>${esc(splitStr)}</span></div>
            <div class="kv-row"><span>ZIP industrial food processors (EPA EFOM)</span><span>${fmtNum(zEfomN)} sites</span></div>
            <div class="kv-row"><span>ZIP EFOM excess food midpoint (overlay only)</span><span>${fmtNum(zEfomT, 1)} wet t/yr</span></div>
          </div>
          <div style="margin-top:6px;font-size:11px;color:var(--ink-3);">
            Manure metrics below are reported at primary county scale (${esc(c.namelsad)}, ${esc(c.state)}); ZIP-level food-processor tonnage is shown separately above and never added to BT23 county totals.
          </div>
        </div>
      `;
    }
  }

  // Interval tier explanation (large county spread or (D) suppression)
  let intervalNoticeHtml = '';
  if (c.hasTierInterval) {
    const reasons = [];
    if (c.landKm2 > HAUL_CIRCLE_KM2 && c.uniform15miMwe < c.wetMwe) {
      reasons.push(
        `large land area (${fmtNum(c.landKm2, 0)} km2 vs 1,810 km2 15-mi circle gives ${fmtMwe(c.uniform15miMwe)} uniform vs ${fmtMwe(c.wetMwe)} concentrated)`
      );
    }
    if (c.wetSuppressed && c.wetMaxMwe > c.wetMwe) {
      reasons.push(
        `USDA NASS (D) suppression (${fmtMwe(c.wetMwe)} confirmed floor up to ${fmtMwe(c.wetMaxMwe)} state-residual upper bound)`
      );
    }
    intervalNoticeHtml = `
      <div class="callout warn">
        <div class="callout-title">Interval Viability Tier: ${esc(tierLow.label)} to ${esc(tierHigh.label)}</div>
        ${esc(reasons.join('; ') || 'Tier spans multiple scales across concentration and disclosure bounds.')}
      </div>
    `;
  }

  // Stacked bar streams
  const streams = [
    { key: 'dairy', label: 'Dairy cows (wet)', mwe: c.mweDairy, meta: `${fmtNum(c.dairy)} head`, colorVar: 'var(--stream-dairy)' },
    { key: 'hogs', label: 'Hogs & pigs (wet)', mwe: c.mweHogs, meta: `${fmtNum(c.hogs)} head`, colorVar: 'var(--stream-hogs)' },
    { key: 'feedlot', label: 'Feedlot beef (dry-lot)', mwe: c.mweFeedlot, meta: `${fmtNum(c.feedlot)} head`, colorVar: 'var(--stream-feedlot)' },
    {
      key: 'poultry',
      label: 'Poultry (dry litter)',
      mwe: c.mwePoultry,
      meta: `${fmtNum(c.layers + c.broilers + c.turkeys)} birds`,
      colorVar: 'var(--stream-poultry)',
    },
    { key: 'food', label: 'Food waste (BT23)', mwe: c.mweFood, meta: `${fmtNum(c.bt23FoodTons, 0)} wet t`, colorVar: 'var(--stream-food)' },
    { key: 'sludge', label: 'Biosolids / sludge (BT23)', mwe: c.mweSludge, meta: `${fmtNum(c.bt23SludgeTons, 0)} dry t`, colorVar: 'var(--stream-sludge)' },
    {
      key: 'fog',
      label: c.fogCapped ? 'FOG (BT23, 25% capped)' : 'FOG (BT23)',
      mwe: c.mweFog,
      meta: `${fmtNum(c.bt23FogTons, 0)} dry t`,
      colorVar: 'var(--stream-fog)',
    },
  ];
  const barTotal = Math.max(1e-9, c.combinedMwe);

  // Suppression disclosure section
  let suppressionHtml = '';
  if (c.suppressed && c.suppressed.length > 0) {
    const rows = c.suppressed.map((cat) => {
      const label = STREAM_LABELS[cat] || cat;
      const ops = c.suppressionOps?.[cat] ?? 0;
      const minField = cat === 'beef_cows' ? 'beefCows' : cat;
      const maxField = cat === 'beef_cows' ? null : `${cat}Max`;
      const lo = c[minField] ?? 0;
      const hi = maxField ? c[maxField] : null;
      const boundTxt =
        cat === 'beef_cows'
          ? `Non-collectable (fColl=0), ${fmtNum(ops)} ops`
          : `Floor ${fmtNum(lo)} to <= ${fmtNum(hi)} head (${fmtNum(ops)} ops)`;
      return `<div class="kv-row"><span>${esc(label)} (D)</span><span>${esc(boundTxt)}</span></div>`;
    });
    suppressionHtml = `
      <div class="callout warn">
        <div class="callout-title">USDA NASS (D) Disclosure Suppression Bounds</div>
        <div class="kv-list">
          ${rows.join('')}
          <div class="kv-row"><span>Wet manure MWe range</span><span>${fmtMwe(c.wetMwe)} to ${fmtMwe(c.wetMaxMwe)}</span></div>
          <div class="kv-row"><span>Combined MWe range</span><span>${fmtMwe(c.combinedMwe)} to ${fmtMwe(c.combinedMaxMwe)}</span></div>
        </div>
      </div>
    `;
  }

  // AgSTAR county project detail
  const agDetail = state.agstarSummary?.counties?.[c.fips] || null;
  let agProjectsHtml = '';
  if (agDetail && agDetail.projects && agDetail.projects.length > 0) {
    agProjectsHtml = `
      <div class="project-list">
        ${agDetail.projects
          .map(
            (pr) => `
          <div class="project-item">
            <strong>${esc(pr.name)}</strong>
            <div class="meta">${esc(pr.status)} | ${esc(pr.animalType)} | ${esc(pr.digesterType || 'Digester')}${pr.endUse ? ` | ${esc(pr.endUse)}` : ''}${pr.biogasCuftDay ? ` | ${fmtNum(pr.biogasCuftDay, 0)} cfd` : ''}</div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  dom.inspector.innerHTML = `
    <div class="inspector-head">
      <div>
        <span class="eyebrow">County FIPS ${esc(c.fips)} | ${esc(c.stateName)}</span>
        <h2>${esc(c.namelsad)}, ${esc(c.state)}</h2>
        <div class="inspector-sub">
          Land area: ${fmtNum(c.landKm2, 0)} km2 | Dominant stream: ${esc(c.dominantStream || 'none')}
        </div>
      </div>
      <button type="button" id="clear-selection">Overview</button>
    </div>

    ${zipBannerHtml}

    <div>
      <span class="tier-badge">
        <span class="tier-dot" style="background:${tierColor}"></span>
        ${esc(tier.shortLabel)}
      </span>
      <div class="inspector-sub" style="margin-top:5px;">${esc(tier.scale)}</div>
    </div>

    ${intervalNoticeHtml}

    <div class="kpi-grid">
      <div class="kpi-box primary">
        <div class="kpi-label">Wet Manure (Headline)</div>
        <div class="kpi-val">${fmtMwe(c.wetMwe)}</div>
        <div class="kpi-sub">${fmtMwth(c.wetMwth)} thermal (greenhouse heat)</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">15-mi Catchment Range</div>
        <div class="kpi-val">${fmtMwe(c.uniform15miMwe)}</div>
        <div class="kpi-sub">Uniform 15-mi (${fmtNum(c.densityKwe100Km2, 1)} kWe/100 km2)${c.neighbor15miMwe > c.uniform15miMwe + 0.001 ? ` | w/ neighbors: ${fmtMwe(c.neighbor15miMwe)}` : ''}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Combined (Manure + BT23)</div>
        <div class="kpi-val">${fmtMwe(c.combinedMwe)}</div>
        <div class="kpi-sub">${fmtMwth(c.combinedMwth)} thermal | ${fmtNum(c.ch4Combined)} m3 CH4/yr</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Net Remaining Wet</div>
        <div class="kpi-val">${fmtMwe(c.netRemainingWetMwe)}</div>
        <div class="kpi-sub">After netting ${fmtNum(c.agstarDairyHeads + c.agstarSwineHeads)} AgSTAR heads</div>
      </div>
    </div>

    <div class="insp-section">
      <h3>Feedstock Breakdown (Combined ${fmtMwe(c.combinedMwe)})</h3>
      <div class="stack-bar" aria-label="Feedstock energy share bar">
        ${streams
          .filter((s) => s.mwe > 0)
          .map(
            (s) =>
              `<span class="stack-seg" style="width:${((s.mwe / barTotal) * 100).toFixed(2)}%;background:${s.colorVar}" title="${esc(s.label)}: ${fmtMwe(s.mwe)}"></span>`
          )
          .join('')}
      </div>
      <div class="breakdown-list">
        ${streams
          .map(
            (s) => `
          <div class="breakdown-row">
            <span class="breakdown-dot" style="background:${s.colorVar}"></span>
            <span class="breakdown-name">${esc(s.label)}</span>
            <span class="breakdown-meta">${esc(s.meta)}</span>
            <span class="breakdown-val">${fmtMwe(s.mwe)}</span>
          </div>
        `
          )
          .join('')}
      </div>
      <div class="inspector-sub">
        Range beef cows (non-collectable context, fColl = 0): ${fmtNum(c.beefCows)} head${c.suppressed.includes('beef_cows') ? ' (NASS (D) floor)' : ''}.
      </div>
    </div>

    ${suppressionHtml}

    <div class="insp-section">
      <h3>Existing EPA AgSTAR Digesters (July 2025)</h3>
      <div class="kv-list">
        <div class="kv-row"><span>Operational / Under construction</span><span>${fmtNum(c.agstarOperational)} / ${fmtNum(c.agstarConstruction)}</span></div>
        <div class="kv-row"><span>Historical shutdowns</span><span>${fmtNum(c.agstarShutdown)}</span></div>
        <div class="kv-row"><span>Reported biogas output</span><span>${c.agstarBiogasCfd > 0 ? `${fmtNum(c.agstarBiogasCfd, 0)} cu-ft/day` : 'Not reported'}</span></div>
        <div class="kv-row"><span>AgSTAR dairy / swine head netted</span><span>${fmtNum(c.agstarDairyHeads)} / ${fmtNum(c.agstarSwineHeads)}</span></div>
      </div>
      ${agProjectsHtml}
    </div>

    <div class="insp-section">
      <h3>Independent Cross-Checks &amp; Overlays (Never Summed)</h3>
      <div class="kv-list">
        <div class="kv-row"><span>DOE BT23 Manure_animal (ref only)</span><span>${fmtNum(c.bt23ManureTons, 0)} dry t/yr</span></div>
        <div class="kv-row"><span>EPA EFOM food processors (overlay)</span><span>${fmtNum(c.efomCount)} sites (${fmtNum(c.efomTonsMid, 0)} wet t/yr)</span></div>
        <div class="kv-row"><span>EPA EFOM non-farm AD (WRRF / stand-alone)</span><span>${fmtNum(c.wrrfAdCount)} / ${fmtNum(c.standaloneAdCount)}</span></div>
      </div>
    </div>
  `;

  const clearBtn = document.getElementById('clear-selection');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      state.selectedCountyFips = null;
      state.selectedZip = null;
      renderOverviewInspector();
      drawMap();
    });
  }
}

// ---------------------------------------------------------------------------
// Selection & search
// ---------------------------------------------------------------------------

async function selectCounty(fips, zoom = false) {
  if (!state.countyByFips.has(fips)) return;
  state.selectedCountyFips = fips;
  state.selectedZip = null;
  if (state.resolution === 'zctas') {
    state.resolution = 'counties';
    dom.resCounties.setAttribute('aria-pressed', 'true');
    dom.resZctas.setAttribute('aria-pressed', 'false');
    await rebuildProjection(false);
  }
  renderSelectedInspector();
  if (zoom) {
    const item = state.projectedPolys.find((it) => it.id === fips);
    if (item) zoomToBbox(item.bbox);
    else drawMap();
  } else {
    drawMap();
  }
}

async function selectZip(zip5) {
  if (!state.zctaLookup) return;
  const idx = state.zctaLookup.z.indexOf(zip5);
  if (idx < 0) return;
  const st = state.zctaLookup.st[idx];
  const fips = state.zctaLookup.fips[idx];

  state.selectedZip = zip5;
  state.selectedCountyFips = fips;

  // Switch into that state and ZCTA resolution so the ZIP polygon highlights cleanly
  if (state.manifest.states.length > 1 && state.stateScope !== st) {
    state.stateScope = st;
    dom.stateSelect.value = st;
  }
  state.resolution = 'zctas';
  dom.resCounties.setAttribute('aria-pressed', 'false');
  dom.resZctas.setAttribute('aria-pressed', 'true');
  await rebuildProjection(false);

  const zItem = state.projectedPolys.find((it) => it.id === zip5);
  if (zItem) {
    zoomToBbox(zItem.bbox);
  } else {
    fitViewToBbox(state.baseBbox);
    drawMap();
  }
  renderSelectedInspector();
}

function updateSearchResults() {
  const q = dom.searchInput.value.trim();
  if (!q) {
    dom.searchResults.hidden = true;
    dom.searchResults.innerHTML = '';
    return;
  }

  const matches = [];
  const qLower = q.toLowerCase();
  const isDigits = /^\d+$/.test(q);

  if (isDigits && state.zctaLookup) {
    const zArr = state.zctaLookup.z;
    for (let i = 0; i < zArr.length && matches.length < 10; i += 1) {
      if (zArr[i].startsWith(q)) {
        const fips = state.zctaLookup.fips[i];
        const c = state.countyByFips.get(fips);
        matches.push({
          kind: 'zip',
          id: zArr[i],
          label: `ZIP ${zArr[i]}`,
          meta: `${c ? c.name : fips}, ${state.zctaLookup.st[i]} | EFOM: ${state.zctaLookup.efomN[i]}`,
        });
      }
    }
  }

  // County name or FIPS match
  for (const c of state.countyByFips.values()) {
    if (matches.length >= 12) break;
    if (
      c.name.toLowerCase().includes(qLower) ||
      c.namelsad.toLowerCase().includes(qLower) ||
      `${c.name}, ${c.state}`.toLowerCase().includes(qLower) ||
      c.fips === q
    ) {
      matches.push({
        kind: 'county',
        id: c.fips,
        label: `${c.namelsad}, ${c.state}`,
        meta: `${fmtMwe(c.wetMwe)} wet | FIPS ${c.fips}`,
      });
    }
  }

  if (matches.length === 0) {
    dom.searchResults.innerHTML = `<div class="search-item" style="pointer-events:none;color:var(--ink-3);">No matching county or 5-digit ZIP in loaded scope</div>`;
    dom.searchResults.hidden = false;
    return;
  }

  dom.searchResults.innerHTML = matches
    .map(
      (m) => `
      <button type="button" class="search-item" data-kind="${esc(m.kind)}" data-id="${esc(m.id)}">
        <span>${esc(m.label)}</span>
        <span class="meta">${esc(m.meta)}</span>
      </button>
    `
    )
    .join('');
  dom.searchResults.hidden = false;

  dom.searchResults.querySelectorAll('.search-item[data-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const kind = btn.dataset.kind;
      const id = btn.dataset.id;
      dom.searchResults.hidden = true;
      dom.searchInput.value = kind === 'zip' ? id : btn.querySelector('span').textContent;
      if (kind === 'zip') {
        await selectZip(id);
      } else {
        if (state.resolution === 'zctas') {
          state.resolution = 'counties';
          dom.resCounties.setAttribute('aria-pressed', 'true');
          dom.resZctas.setAttribute('aria-pressed', 'false');
          await rebuildProjection(false);
        }
        selectCounty(id, true);
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Exports (CSV & GeoJSON)
// ---------------------------------------------------------------------------

function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCsv() {
  const rows = getVisibleCountyFeatures().map((f) => f.properties);
  const cols = [
    'fips',
    'name',
    'state',
    'landKm2',
    'tier',
    'tierLow',
    'tierHigh',
    'dominantStream',
    'dairy',
    'dairyMax',
    'hogs',
    'hogsMax',
    'feedlot',
    'layers',
    'broilers',
    'turkeys',
    'beefCows',
    'wetMwe',
    'wetMaxMwe',
    'wetMwth',
    'allManureMwe',
    'organicMwe',
    'combinedMwe',
    'combinedMwth',
    'netRemainingWetMwe',
    'uniform15miMwe',
    'neighbor15miMwe',
    'densityKwe100Km2',
    'bt23FoodTons',
    'bt23SludgeTons',
    'bt23FogTons',
    'fogCapped',
    'bt23ManureTons',
    'agstarActive',
    'agstarOperational',
    'agstarConstruction',
    'agstarShutdown',
    'agstarBiogasCfd',
    'efomCount',
    'efomTonsMid',
    'nonFarmAdCount',
  ];
  const csvEsc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.join(',')];
  for (const r of rows) {
    lines.push(cols.map((k) => csvEsc(r[k])).join(','));
  }
  const tag = state.stateScope === 'ALL' ? state.manifest.scope.toLowerCase() : state.stateScope.toLowerCase();
  triggerDownload(`us-biogas-feedstock-${tag}.csv`, lines.join('\n') + '\n', 'text/csv;charset=utf-8');
}

function exportGeojson() {
  const feats = getVisibleCountyFeatures();
  const fc = { type: 'FeatureCollection', features: feats };
  const tag = state.stateScope === 'ALL' ? state.manifest.scope.toLowerCase() : state.stateScope.toLowerCase();
  triggerDownload(
    `us-biogas-feedstock-${tag}.geojson`,
    JSON.stringify(fc),
    'application/geo+json;charset=utf-8'
  );
}

// ---------------------------------------------------------------------------
// Lower validation & provenance sections
// ---------------------------------------------------------------------------

function renderValidationAndProvenance() {
  if (state.validation) {
    const nat = state.validation.nationalAgstarValidation;
    const scp = state.validation.scopeAgstarValidation;
    const rows = [
      { key: 'dairy', label: 'Dairy (wet slurry)' },
      { key: 'swine', label: 'Swine (wet slurry)' },
      { key: 'feedlot', label: 'Feedlot beef (dry-lot)' },
      { key: 'poultry', label: 'Poultry (dry litter)' },
    ];
    dom.validationTableWrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Dominant Stream (Tier 3+ &gt;= 1 MWe)</th>
            <th class="num">US Tier 3+ Counties</th>
            <th class="num">With AgSTAR</th>
            <th class="num">Presence Rate</th>
            <th class="num">Active Digesters</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map((r) => {
              const d = nat.perStreamTier3PlusAllManure[r.key];
              return `
                <tr>
                  <td class="strong">${esc(r.label)}</td>
                  <td class="num">${fmtNum(d.tier3PlusCounties)}</td>
                  <td class="num">${fmtNum(d.countiesWithActiveAgstar)}</td>
                  <td class="num">${fmtPct(d.presenceRate)}</td>
                  <td class="num">${fmtNum(d.activeDigestersInTier3Plus)}</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    `;
    const rec = nat.operationalDigesterRecall;
    const match = state.validation.agstarMatching.operationalAndConstruction;
    dom.validationRecallNote.textContent =
      `AgSTAR geocoding match: ${match.matched}/${match.total} (${(match.matchRate * 100).toFixed(1)}%). ` +
      `National operational digester recall in Tier 2+ (>= 0.25 MWe): ${rec.inWetTier2PlusConfirmed}/${nat.totalOperationalDigesters} (${fmtPct(rec.inWetTier2PlusConfirmedRate)}) wet manure confirmed, ` +
      `${rec.inAllManureTier2PlusIncludingSuppressionUpper}/${nat.totalOperationalDigesters} (${fmtPct(rec.inAllManureTier2PlusIncludingSuppressionUpperRate)}) all-manure incl. (D) upper bounds. ` +
      `Loaded scope (${state.manifest.scope}): ${scp.totalActiveDigesters} active AgSTAR digesters, ${fmtPct(scp.operationalDigesterRecall.inWetTier2PlusConfirmedRate)} Tier 2+ recall.`;
  }

  if (state.manifest) {
    const families = new Map();
    for (const s of state.manifest.sources || []) {
      const key = s.family || s.filename;
      if (!families.has(key)) {
        families.set(key, s);
      }
    }
    dom.provenanceList.innerHTML = Array.from(families.values())
      .map(
        (s) =>
          `<div>${esc(s.family || s.filename)}: <a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.publisher || s.filename)}</a> (${esc(s.licence || 'Public domain')})</div>`
      )
      .join('');
    dom.footerMeta.textContent =
      `Built ${state.manifest.generatedAtUtc} | Scope: ${state.manifest.scope} (${fmtNum(state.manifest.counts.counties)} counties, ${fmtNum(state.manifest.counts.zctas)} ZCTAs) | Volume basis: 20 C, 1 atm`;
  }
}

// ---------------------------------------------------------------------------
// Canvas pointer & keyboard interactions
// ---------------------------------------------------------------------------

function hitTestCanvas(clientX, clientY) {
  const rect = dom.canvas.getBoundingClientRect();
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;
  const [px, py] = screenToProj(sx, sy, rect.width, rect.height);
  for (let i = state.projectedPolys.length - 1; i >= 0; i -= 1) {
    if (pointInProjectedFeature(px, py, state.projectedPolys[i])) {
      return state.projectedPolys[i];
    }
  }
  return null;
}

function attachEvents() {
  dom.themeToggle.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = state.theme;
    dom.themeToggle.textContent = state.theme === 'dark' ? 'Archive Light' : 'Instrument Dark';
    renderLegend();
    drawMap();
    if (state.selectedCountyFips) renderSelectedInspector();
    else renderOverviewInspector();
  });

  dom.layerSelect.addEventListener('change', () => {
    state.layer = dom.layerSelect.value;
    renderLegend();
    drawMap();
  });

  dom.stateSelect.addEventListener('change', async () => {
    state.stateScope = dom.stateSelect.value;
    if (state.stateScope === 'ALL' && state.manifest.states.length > 1 && state.resolution === 'zctas') {
      state.resolution = 'counties';
      dom.resCounties.setAttribute('aria-pressed', 'true');
      dom.resZctas.setAttribute('aria-pressed', 'false');
    }
    state.selectedCountyFips = null;
    state.selectedZip = null;
    await rebuildProjection(true);
    renderOverviewInspector();
  });

  dom.resCounties.addEventListener('click', async () => {
    if (state.resolution === 'counties') return;
    state.resolution = 'counties';
    dom.resCounties.setAttribute('aria-pressed', 'true');
    dom.resZctas.setAttribute('aria-pressed', 'false');
    await rebuildProjection(false);
  });

  dom.resZctas.addEventListener('click', async () => {
    if (state.resolution === 'zctas') return;
    if (state.stateScope === 'ALL' && state.manifest.states.length > 1) {
      const targetSt = state.selectedCountyFips
        ? state.countyByFips.get(state.selectedCountyFips)?.state
        : state.manifest.states[0];
      state.stateScope = targetSt;
      dom.stateSelect.value = targetSt;
    }
    state.resolution = 'zctas';
    dom.resCounties.setAttribute('aria-pressed', 'false');
    dom.resZctas.setAttribute('aria-pressed', 'true');
    await rebuildProjection(true);
  });

  dom.agstarToggle.addEventListener('change', () => {
    state.showAgstar = dom.agstarToggle.checked;
    renderLegend();
    drawMap();
  });

  dom.downloadCsv.addEventListener('click', exportCsv);
  dom.downloadGeojson.addEventListener('click', exportGeojson);

  dom.searchInput.addEventListener('input', updateSearchResults);
  dom.searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = dom.searchResults.querySelector('.search-item[data-id]');
      if (first) {
        e.preventDefault();
        first.click();
      }
    } else if (e.key === 'Escape') {
      dom.searchResults.hidden = true;
    }
  });
  document.addEventListener('click', (e) => {
    if (!dom.searchResults.contains(e.target) && e.target !== dom.searchInput) {
      dom.searchResults.hidden = true;
    }
  });

  // Zoom controls
  dom.zoomIn.addEventListener('click', () => {
    state.scale = Math.min(state.maxScale, state.scale * 1.45);
    drawMap();
  });
  dom.zoomOut.addEventListener('click', () => {
    state.scale = Math.max(state.minScale, state.scale / 1.45);
    drawMap();
  });
  dom.zoomReset.addEventListener('click', () => {
    fitViewToBbox(state.baseBbox);
    drawMap();
  });

  // Canvas pointer pan, wheel zoom, hover, click
  dom.canvas.addEventListener('pointerdown', (e) => {
    state.isDragging = true;
    state.dragMoved = false;
    state.dragStartX = e.clientX;
    state.dragStartY = e.clientY;
    state.dragOriginCenterX = state.centerX;
    state.dragOriginCenterY = state.centerY;
    dom.canvas.classList.add('dragging');
    dom.canvas.setPointerCapture(e.pointerId);
  });

  dom.canvas.addEventListener('pointermove', (e) => {
    if (state.isDragging) {
      const dx = e.clientX - state.dragStartX;
      const dy = e.clientY - state.dragStartY;
      if (Math.hypot(dx, dy) > 4) state.dragMoved = true;
      state.centerX = state.dragOriginCenterX - dx / state.scale;
      state.centerY = state.dragOriginCenterY - dy / state.scale;
      hideTooltip();
      drawMap();
      return;
    }
    const hit = hitTestCanvas(e.clientX, e.clientY);
    if (hit !== state.hoveredItem) {
      state.hoveredItem = hit;
      drawMap();
    }
    if (hit) showTooltip(hit, e.clientX, e.clientY);
    else hideTooltip();
  });

  dom.canvas.addEventListener('pointerup', (e) => {
    if (!state.isDragging) return;
    state.isDragging = false;
    dom.canvas.classList.remove('dragging');
    dom.canvas.releasePointerCapture(e.pointerId);

    if (!state.dragMoved) {
      const hit = hitTestCanvas(e.clientX, e.clientY);
      if (hit) {
        if (state.resolution === 'zctas') {
          state.selectedZip = hit.props.z;
          state.selectedCountyFips = hit.props.fips;
          renderSelectedInspector();
          drawMap();
        } else {
          selectCounty(hit.props.fips, false);
        }
      }
    }
  });

  dom.canvas.addEventListener('pointerleave', () => {
    if (state.hoveredItem) {
      state.hoveredItem = null;
      drawMap();
    }
    hideTooltip();
  });

  dom.canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = dom.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const [beforeX, beforeY] = screenToProj(sx, sy, rect.width, rect.height);
      const factor = e.deltaY < 0 ? 1.22 : 1 / 1.22;
      const nextScale = Math.min(state.maxScale, Math.max(state.minScale, state.scale * factor));
      state.scale = nextScale;
      // Keep cursor point anchored
      state.centerX = beforeX - (sx - rect.width / 2) / state.scale;
      state.centerY = beforeY - (sy - rect.height / 2) / state.scale;
      drawMap();
    },
    { passive: false }
  );

  window.addEventListener('resize', () => {
    drawMap();
  });
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

async function init() {
  try {
    const [manifest, countiesFc, statesFc, zctaLookup, agstarSummary, validation] = await Promise.all([
      fetchJson('data/manifest.json'),
      fetchJson('data/counties.geojson'),
      fetchJson('data/us-states.geojson'),
      fetchJson('data/zcta-lookup.json'),
      fetchJson('data/agstar-summary.json'),
      fetchJson('data/validation.json'),
    ]);

    state.manifest = manifest;
    state.countiesFc = countiesFc;
    state.statesFc = statesFc;
    state.zctaLookup = zctaLookup;
    state.agstarSummary = agstarSummary;
    state.validation = validation;

    for (const f of countiesFc.features) {
      state.countyByFips.set(f.properties.fips, f.properties);
    }

    // Populate scope pill and state dropdown
    const statesList = manifest.states || [];
    if (statesList.length === 1) {
      const st = statesList[0];
      const stName = countiesFc.features[0]?.properties?.stateName || st;
      dom.scopePill.textContent = `${stName.toUpperCase()} PROTOTYPE: ${fmtNum(manifest.counts.counties)} COUNTIES`;
      dom.stateSelect.innerHTML = `<option value="${esc(st)}">${esc(stName)} (${esc(st)})</option>`;
      state.stateScope = st;
    } else {
      dom.scopePill.textContent = `NATIONAL: ${fmtNum(manifest.counts.counties)} COUNTIES | ${fmtNum(manifest.counts.zctas)} ZCTAS`;
      const stateNameByCode = new Map();
      for (const f of countiesFc.features) {
        stateNameByCode.set(f.properties.state, f.properties.stateName);
      }
      dom.stateSelect.innerHTML =
        `<option value="ALL">All US (${statesList.length} states + DC)</option>` +
        statesList
          .map((st) => `<option value="${esc(st)}">${esc(stateNameByCode.get(st) || st)} (${esc(st)})</option>`)
          .join('');
      state.stateScope = 'ALL';
    }

    attachEvents();
    renderLegend();
    await rebuildProjection(true);
    renderOverviewInspector();
    renderValidationAndProvenance();
  } catch (err) {
    console.error(err);
    dom.mapStatus.textContent = `Load error: ${err.message}`;
    dom.inspector.innerHTML = `
      <div class="callout warn">
        <div class="callout-title">Unable to load dataset</div>
        ${esc(err.message)}. Serve this folder over HTTP (for example <code>npm run serve</code>) rather than opening <code>index.html</code> via <code>file://</code>.
      </div>
    `;
  }
}

init();
