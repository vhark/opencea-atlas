/* US Greenhouse Cooling Siting Map interactive static viewer.
 * Zero runtime dependencies, zero build step, zero CDN scripts.
 * Supports dual weather bases:
 *  - Ground stations (NOAA NCEI GHCNh FM15 METAR observations, default)
 *  - Gridded reanalysis (NASA POWER MERRA-2 0.5 deg x 0.625 deg grid)
 * Renders US county/station overview or native MERRA-2 grid in overview mode and simplified
 * 2020 Census ZCTA5 polygons in state mode on an HTML5 Canvas Albers Equal-Area Conic projection. */

import {SITING_CLASSES, SITING_CLASS_BY_ID, MODEL_VERSION, studentT90} from '../src/siting-map.js';

const $ = id => document.getElementById(id);
const DEG = Math.PI / 180;
const HALF_LAT = 0.25;
const HALF_LON = 0.3125;

const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida',
  GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana',
  IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine',
  MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
  MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', PR: 'Puerto Rico',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas',
  UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
  WI: 'Wisconsin', WY: 'Wyoming',
};

const TREND_METRICS = [
  {key: 'pi', label: 'Pad-ineffective', unit: 'h/yr', maxVal: 8760},
  {key: 'pe', label: 'Pad-effective', unit: 'h/yr', maxVal: 8760},
  {key: 'cdh', label: 'Cooling deg-h', unit: '°C-h/yr', maxVal: Infinity},
  {key: 'wb20', label: 'Wet-bulb >20 °C', unit: 'h/yr', maxVal: 8760},
];

const state = {
  theme: 'dark',
  source: 'ghcnh', // 'ghcnh' (ground stations, default) | 'nasa' (MERRA-2 grid)
  crop: 'lettuce',
  layer: 'class',
  region: 'ALL',
  trendMetric: 'pi',
  filterClass: null,
  selectedZip: null,
  selectedCellId: null,
  selectedStationId: null,
  selectedCounty: null,
  hoveredItem: null,
  manifest: null,
  grid: null,
  stations: null,
  validation: null,
  zctaIndex: null,
  zctaByCode: new Map(),
  zctasByState: new Map(),
  zctasByCell: new Map(),
  zctasByStation: new Map(),
  usStatesGeo: null,
  usCountiesGeo: null,
  stateGeos: new Map(),
  // Canvas view state
  view: {zoom: 1, panX: 0, panY: 0},
  dragging: false,
  dragMoved: false,
  dragStart: {x: 0, y: 0, panX: 0, panY: 0},
  hitItems: [],
  stationHitItems: [],
  stateHitItems: [],
  canvasWidth: 800,
  canvasHeight: 520,
  dpr: 1,
};

const fmtInt = v => (Number.isFinite(v) ? Math.round(v).toLocaleString('en-US') : 'N/A');
const fmt1 = v => (Number.isFinite(v) ? v.toLocaleString('en-US', {maximumFractionDigits: 1, minimumFractionDigits: 1}) : 'N/A');
const fmt2 = v => (Number.isFinite(v) ? v.toLocaleString('en-US', {maximumFractionDigits: 2, minimumFractionDigits: 2}) : 'N/A');
const fmtPct = v => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : 'N/A');
const fmtSigned1 = v => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${fmt1(v)}` : 'N/A');
const fmtSigned2 = v => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${fmt2(v)}` : 'N/A');

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}

function isGhcnh() {
  return state.source === 'ghcnh' && Boolean(state.stations);
}

function activeDataset() {
  return isGhcnh() ? state.stations : state.grid;
}

function recordForZcta(rec, src = state.source) {
  if (!rec) return null;
  if (src === 'ghcnh' && state.stations) {
    return rec.stationId ? state.stations.stations[rec.stationId] || null : null;
  }
  return rec.gridId ? state.grid?.cells?.[rec.gridId] || null : null;
}

/* ---- Pure-JS Albers Equal-Area Conic Projection ---- */
function makeAlbers(lat1Deg, lat2Deg, lon0Deg, lat0Deg, wrapAntimeridian = false) {
  const phi1 = lat1Deg * DEG;
  const phi2 = lat2Deg * DEG;
  const phi0 = lat0Deg * DEG;
  const lam0 = lon0Deg * DEG;
  const n = 0.5 * (Math.sin(phi1) + Math.sin(phi2));
  const C = Math.cos(phi1) ** 2 + 2 * n * Math.sin(phi1);
  const rho0 = Math.sqrt(Math.max(0, C - 2 * n * Math.sin(phi0))) / n;

  return function project(lonDeg, latDeg) {
    let lon = lonDeg;
    if (wrapAntimeridian && lon > 0) lon -= 360;
    const phi = latDeg * DEG;
    const theta = n * (lon * DEG - lam0);
    const rho = Math.sqrt(Math.max(0, C - 2 * n * Math.sin(phi))) / n;
    return [rho * Math.sin(theta), rho0 - rho * Math.cos(theta)];
  };
}

const PROJ_CONUS = makeAlbers(29.5, 45.5, -96, 37.5, false);
const PROJ_AK = makeAlbers(55, 65, -154, 50, true);
const PROJ_HI = makeAlbers(8, 18, -157, 13, false);
const PROJ_PR = makeAlbers(17.5, 19, -66.5, 18.2, false);

function zoneForState(st) {
  if (st === 'AK') return 'AK';
  if (st === 'HI') return 'HI';
  if (st === 'PR') return 'PR';
  return 'CONUS';
}

function zoneForCoords(lat, lon) {
  if (lat > 50 || (lon < -129 && lat > 45)) return 'AK';
  if (lat < 24 && lon < -140) return 'HI';
  if (lat < 20 && lon > -70) return 'PR';
  return 'CONUS';
}

function geoRings(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function cellPolygonCoords(lat, lon) {
  const s = lat - HALF_LAT;
  const n = lat + HALF_LAT;
  const w = lon - HALF_LON;
  const e = lon + HALF_LON;
  return [[[[w, s], [e, s], [e, n], [w, n], [w, s]]]];
}

/* ---- Color helpers ---- */
function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function lerpStops(t, stops) {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = hexToRgb(stops[idx]);
  const b = hexToRgb(stops[idx + 1]);
  const r = Math.round(a[0] + (b[0] - a[0]) * frac);
  const g = Math.round(a[1] + (b[1] - a[1]) * frac);
  const bl = Math.round(a[2] + (b[2] - a[2]) * frac);
  return `rgb(${r},${g},${bl})`;
}

const RAMPS = {
  dark: {
    pe: ['#17281B', '#265326', '#3A821B', '#4DB405', '#52E619'],
    pi: ['#1B2D24', '#395A42', '#A68729', '#D96B2F', '#E04452'],
    wb20: ['#182A38', '#2E5E82', '#9D8C34', '#D97236', '#DC3E4E'],
    shift: ['#3B8AC4', '#2A556B', '#233322', '#C28229', '#E04452'],
  },
  light: {
    pe: ['#E6EDE4', '#B9DBA9', '#7CC05C', '#4A9C23', '#286C09'],
    pi: ['#E7ECE7', '#C8D8B8', '#E4BD57', '#D6753B', '#B82A3E'],
    wb20: ['#E4EDF3', '#9CC2DC', '#DFC15A', '#D1743B', '#B52B3F'],
    shift: ['#2B6EA6', '#7BAED0', '#DDDCD6', '#D48A2D', '#C23545'],
  },
};

const LAYER_CONFIG = {
  class: {label: 'Siting class', unit: ''},
  pe: {label: 'Pad-effective hours/yr', unit: 'h/yr', min: 0, max: 3500},
  pi: {label: 'Pad-ineffective hours/yr', unit: 'h/yr', min: 0, max: 6500},
  shift: {label: '2035 linear trend (PI slope)', unit: 'h/yr per yr', min: -60, max: 60},
  wb20: {label: 'Wet-bulb >20 °C hours/yr', unit: 'h/yr', min: 0, max: 6500},
};

function classColor(classId) {
  const cls = SITING_CLASS_BY_ID[classId];
  if (!cls) return '#666666';
  return state.theme === 'light' ? cls.colorLight : cls.colorDark;
}

function cellMetricValue(cellData, layer) {
  if (!cellData) return null;
  const c = cellData[state.crop];
  if (!c) return null;
  if (layer === 'pe') return c.med.pe;
  if (layer === 'pi') return c.med.pi;
  if (layer === 'wb20') return c.med.wb20;
  if (layer === 'shift') return c.tr.pi ? c.tr.pi.slope : 0;
  return c.cls;
}

function cellFillColor(cellData) {
  if (!cellData) return state.theme === 'light' ? '#E4E1DC' : '#142114';
  const c = cellData[state.crop];
  if (state.layer === 'class') {
    const base = classColor(c.cls);
    if (state.filterClass && c.cls !== state.filterClass) {
      return state.theme === 'light' ? 'rgba(180,180,175,0.28)' : 'rgba(40,56,42,0.32)';
    }
    return base;
  }
  const cfg = LAYER_CONFIG[state.layer];
  const val = cellMetricValue(cellData, state.layer);
  const t = (val - cfg.min) / (cfg.max - cfg.min);
  return lerpStops(t, RAMPS[state.theme][state.layer]);
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/* ---- Geometry projection & hit testing ---- */
function computeProjBounds(features, projector) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const feat of features) {
    for (const poly of geoRings(feat.geometry)) {
      for (const ring of poly) {
        for (const [lon, lat] of ring) {
          const [x, y] = projector(lon, lat);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }
  return {minX, maxX, minY, maxY};
}

function fitToBox(bounds, boxX, boxY, boxW, boxH, padFrac = 0.06) {
  const dx = Math.max(1e-9, bounds.maxX - bounds.minX);
  const dy = Math.max(1e-9, bounds.maxY - bounds.minY);
  const usableW = boxW * (1 - 2 * padFrac);
  const usableH = boxH * (1 - 2 * padFrac);
  const scale = Math.min(usableW / dx, usableH / dy);
  const midX = 0.5 * (bounds.minX + bounds.maxX);
  const midY = 0.5 * (bounds.minY + bounds.maxY);
  const cx = boxX + boxW * 0.5;
  const cy = boxY + boxH * 0.5;
  return (px, py) => [cx + (px - midX) * scale, cy - (py - midY) * scale];
}

function projectPointToScreen(lon, lat, projector, toScreen, view) {
  const [px, py] = projector(lon, lat);
  const [sx0, sy0] = toScreen(px, py);
  return [sx0 * view.zoom + view.panX, sy0 * view.zoom + view.panY];
}

function projectPolyToScreen(polyCoords, projector, toScreen, view) {
  const rings = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const ring of polyCoords) {
    const pts = [];
    for (let i = 0; i < ring.length; i++) {
      const [px, py] = projector(ring[i][0], ring[i][1]);
      const [sx0, sy0] = toScreen(px, py);
      const sx = sx0 * view.zoom + view.panX;
      const sy = sy0 * view.zoom + view.panY;
      pts.push([sx, sy]);
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    rings.push(pts);
  }
  return {rings, bbox: [minX, minY, maxX, maxY]};
}

function pointInScreenRing(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > py) !== (yj > py)) && px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInScreenPoly(px, py, sp) {
  const [x0, y0, x1, y1] = sp.bbox;
  if (px < x0 || px > x1 || py < y0 || py > y1) return false;
  if (!sp.rings.length || !pointInScreenRing(px, py, sp.rings[0])) return false;
  for (let h = 1; h < sp.rings.length; h++) {
    if (pointInScreenRing(px, py, sp.rings[h])) return false;
  }
  return true;
}

function tracePoly(ctx, sp) {
  for (const ring of sp.rings) {
    if (!ring.length) continue;
    ctx.moveTo(ring[0][0], ring[0][1]);
    for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i][0], ring[i][1]);
    ctx.closePath();
  }
}

/* ---- Canvas rendering ---- */
function resizeCanvas() {
  const wrap = $('canvas-wrap');
  const canvas = $('map-canvas');
  const rect = wrap.getBoundingClientRect();
  state.dpr = Math.min(window.devicePixelRatio || 1, 2);
  state.canvasWidth = Math.max(300, Math.round(rect.width));
  state.canvasHeight = Math.max(300, Math.round(rect.height));
  canvas.width = Math.round(state.canvasWidth * state.dpr);
  canvas.height = Math.round(state.canvasHeight * state.dpr);
}

function hasNonConusLoaded() {
  const sts = state.manifest?.states || [];
  return sts.includes('AK') || sts.includes('HI') || sts.includes('PR');
}

function renderMap() {
  if (!state.grid || !state.usStatesGeo) return;
  const canvas = $('map-canvas');
  const ctx = canvas.getContext('2d');
  const W = state.canvasWidth;
  const H = state.canvasHeight;
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

  const bg = cssVar('--ground') || '#0D1A0D';
  const panel = cssVar('--panel') || '#12200F';
  const line = cssVar('--line') || '#233A1A';
  const lineStrong = cssVar('--line-2') || '#2F4B22';
  const ink = cssVar('--ink') || '#C4D9C8';
  const ink3 = cssVar('--ink-3') || '#6E7F68';
  const accent = cssVar('--accent') || '#52E619';
  const warn = cssVar('--warn') || '#E8A020';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  state.hitItems = [];
  state.stationHitItems = [];
  state.stateHitItems = [];

  if (state.region === 'ALL') {
    renderOverview(ctx, W, H, {bg, panel, line, lineStrong, ink, ink3, accent, warn});
  } else {
    renderStateView(ctx, W, H, {bg, panel, line, lineStrong, ink, ink3, accent, warn});
  }
}

function renderOverview(ctx, W, H, colors) {
  const showInsets = hasNonConusLoaded();
  const conusFeatures = state.usStatesGeo.features.filter(f => zoneForState(f.properties.st) === 'CONUS');
  const akFeatures = state.usStatesGeo.features.filter(f => f.properties.st === 'AK');
  const hiFeatures = state.usStatesGeo.features.filter(f => f.properties.st === 'HI');
  const prFeatures = state.usStatesGeo.features.filter(f => f.properties.st === 'PR');

  const mainH = showInsets ? H * 0.79 : H;
  const conusBounds = computeProjBounds(conusFeatures, PROJ_CONUS);
  const zones = {
    CONUS: {
      proj: PROJ_CONUS,
      toScreen: fitToBox(conusBounds, 0, 0, W, mainH, 0.045),
      box: null,
    },
  };

  if (showInsets) {
    const insetY = H * 0.805;
    const insetH = H * 0.18;
    const gap = 10;
    const akW = W * 0.30;
    const hiW = W * 0.24;
    const prW = W * 0.20;
    const startX = 12;
    if (akFeatures.length) {
      zones.AK = {
        proj: PROJ_AK,
        toScreen: fitToBox(computeProjBounds(akFeatures, PROJ_AK), startX, insetY, akW, insetH, 0.08),
        box: {x: startX, y: insetY, w: akW, h: insetH, label: 'AK'},
      };
    }
    if (hiFeatures.length) {
      const x = startX + akW + gap;
      zones.HI = {
        proj: PROJ_HI,
        toScreen: fitToBox(computeProjBounds(hiFeatures, PROJ_HI), x, insetY, hiW, insetH, 0.1),
        box: {x, y: insetY, w: hiW, h: insetH, label: 'HI'},
      };
    }
    if (prFeatures.length) {
      const x = W - prW - 12;
      zones.PR = {
        proj: PROJ_PR,
        toScreen: fitToBox(computeProjBounds(prFeatures, PROJ_PR), x, insetY, prW, insetH, 0.12),
        box: {x, y: insetY, w: prW, h: insetH, label: 'PR'},
      };
    }
  }

  const loadedSet = new Set(state.manifest.states);

  // 1. Draw inset frame backgrounds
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

  // 2. Draw base state polygons
  for (const feat of state.usStatesGeo.features) {
    const st = feat.properties.st;
    const zName = zoneForState(st);
    const z = zones[zName];
    if (!z) continue;
    const isLoaded = loadedSet.has(st);
    const screenPolys = geoRings(feat.geometry).map(p => projectPolyToScreen(p, z.proj, z.toScreen, state.view));
    ctx.beginPath();
    for (const sp of screenPolys) tracePoly(ctx, sp);
    ctx.fillStyle = isLoaded
      ? (state.theme === 'light' ? '#E4E0D8' : '#162716')
      : (state.theme === 'light' ? '#EBE8E3' : '#101D10');
    ctx.fill('evenodd');
    state.stateHitItems.push({kind: 'state', st, name: feat.properties.name, loaded: isLoaded, polys: screenPolys});
  }

  if (isGhcnh() && state.usCountiesGeo) {
    // 3a. Ground-station national overview: 3,221 US+PR counties shaded by nearest NOAA GHCNh station
    const countyStroke = state.theme === 'light' ? 'rgba(255,255,255,0.28)' : 'rgba(13,26,13,0.34)';
    for (const feat of state.usCountiesGeo.features) {
      const p = feat.properties;
      const z = zones[zoneForState(p.st)];
      if (!z) continue;
      const stData = state.stations.stations[p.s];
      if (!stData) continue;
      const screenPolys = geoRings(feat.geometry).map(poly => projectPolyToScreen(poly, z.proj, z.toScreen, state.view));

      ctx.beginPath();
      for (const sp of screenPolys) tracePoly(ctx, sp);
      ctx.fillStyle = cellFillColor(stData);
      ctx.fill('evenodd');
      ctx.strokeStyle = countyStroke;
      ctx.lineWidth = Math.max(0.3, 0.45 * Math.min(state.view.zoom, 2));
      ctx.stroke();

      if (state.layer === 'shift' && stData[state.crop].shift2035) {
        ctx.strokeStyle = colors.ink;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      state.hitItems.push({
        kind: 'county',
        id: p.f,
        county: p,
        station: stData,
        polys: screenPolys,
      });
    }

    // 4a. Crisp state outlines on top of counties
    for (const item of state.stateHitItems) {
      ctx.beginPath();
      for (const sp of item.polys) tracePoly(ctx, sp);
      ctx.strokeStyle = item.loaded ? (state.theme === 'light' ? 'rgba(43,44,46,0.68)' : 'rgba(196,217,200,0.58)') : colors.lineStrong;
      ctx.lineWidth = item.loaded ? 1.05 : 0.7;
      ctx.stroke();
    }

    // 5a. Plot qualifying NOAA ground-station markers (precision dots)
    const dotR = Math.max(1.5, Math.min(3.3, 1.65 * Math.sqrt(state.view.zoom)));
    const dotFill = state.theme === 'light' ? 'rgba(20,24,20,0.58)' : 'rgba(244,250,244,0.68)';
    const dotRing = state.theme === 'light' ? 'rgba(255,255,255,0.65)' : 'rgba(13,26,13,0.75)';
    for (const stData of Object.values(state.stations.stations)) {
      const zName = stData.state ? zoneForState(stData.state) : zoneForCoords(stData.lat, stData.lon);
      const z = zones[zName];
      if (!z) continue;
      const [sx, sy] = projectPointToScreen(stData.lon, stData.lat, z.proj, z.toScreen, state.view);
      if (sx < -10 || sx > W + 10 || sy < -10 || sy > H + 10) continue;

      const isSel = state.selectedStationId === stData.id;
      const isHov = state.hoveredItem?.kind === 'station' && state.hoveredItem.id === stData.id;
      const r = isSel ? dotR + 2.4 : isHov ? dotR + 1.5 : dotR;

      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = isSel ? colors.accent : isHov ? '#FFFFFF' : dotFill;
      ctx.fill();
      ctx.strokeStyle = isSel || isHov ? (state.theme === 'light' ? '#111111' : '#0D1A0D') : dotRing;
      ctx.lineWidth = isSel || isHov ? 1.6 : 0.65;
      ctx.stroke();

      state.stationHitItems.push({kind: 'station', id: stData.id, station: stData, sx, sy, r: Math.max(5.5, r + 3)});
    }

    // Highlight hovered/selected county
    const drawCountyOutline = (fips, strokeColor, lw) => {
      const found = state.hitItems.find(h => h.kind === 'county' && h.id === fips);
      if (!found) return;
      ctx.beginPath();
      for (const sp of found.polys) tracePoly(ctx, sp);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lw;
      ctx.stroke();
    };
    if (state.hoveredItem?.kind === 'county') drawCountyOutline(state.hoveredItem.id, colors.ink, 1.8);
    if (state.selectedCounty?.f) drawCountyOutline(state.selectedCounty.f, state.theme === 'light' ? '#111111' : '#FFFFFF', 2.2);
  } else {
    // 3b. NASA POWER gridded overview: native 0.5 deg x 0.625 deg MERRA-2 cells
    const cells = Object.values(state.grid.cells);
    for (const cell of cells) {
      const zName = cell.states.length === 1 ? zoneForState(cell.states[0]) : zoneForCoords(cell.lat, cell.lon);
      const z = zones[zName];
      if (!z) continue;
      const polyCoords = cellPolygonCoords(cell.lat, cell.lon)[0];
      const sp = projectPolyToScreen(polyCoords, z.proj, z.toScreen, state.view);

      ctx.beginPath();
      tracePoly(ctx, sp);
      ctx.fillStyle = cellFillColor(cell);
      ctx.fill();

      ctx.strokeStyle = state.theme === 'light' ? 'rgba(255,255,255,0.42)' : 'rgba(13,26,13,0.48)';
      ctx.lineWidth = Math.max(0.5, 0.7 * Math.min(state.view.zoom, 2));
      ctx.stroke();

      if (state.layer === 'shift' && cell[state.crop].shift2035) {
        ctx.strokeStyle = colors.ink;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      state.hitItems.push({kind: 'cell', id: cell.id, cell, polys: [sp]});
    }

    for (const item of state.stateHitItems) {
      ctx.beginPath();
      for (const sp of item.polys) tracePoly(ctx, sp);
      ctx.strokeStyle = item.loaded ? colors.ink : colors.lineStrong;
      ctx.lineWidth = item.loaded ? 1.25 : 0.75;
      ctx.stroke();
    }

    const drawHighlight = (cellId, strokeColor, lw) => {
      const found = state.hitItems.find(h => h.id === cellId);
      if (!found) return;
      ctx.beginPath();
      for (const sp of found.polys) tracePoly(ctx, sp);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lw;
      ctx.stroke();
    };
    if (state.hoveredItem?.kind === 'cell') drawHighlight(state.hoveredItem.id, colors.ink, 2);
    if (state.selectedCellId) drawHighlight(state.selectedCellId, colors.accent, 2.5);
  }
}

function makeStateProjector(st, geo) {
  if (st === 'AK') return PROJ_AK;
  if (st === 'HI') return PROJ_HI;
  if (st === 'PR') return PROJ_PR;
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const feat of geo.features) {
    for (const poly of geoRings(feat.geometry)) {
      for (const ring of poly) {
        for (const [lon, lat] of ring) {
          if (lon < minLon) minLon = lon;
          if (lon > maxLon) maxLon = lon;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
      }
    }
  }
  const lon0 = 0.5 * (minLon + maxLon);
  const lat0 = 0.5 * (minLat + maxLat);
  const span = Math.max(0.5, maxLat - minLat);
  const lat1 = minLat + span / 6;
  const lat2 = maxLat - span / 6;
  return makeAlbers(lat1, lat2, lon0, lat0, false);
}

function renderStateView(ctx, W, H, colors) {
  const geo = state.stateGeos.get(state.region);
  if (!geo) return;

  const proj = makeStateProjector(state.region, geo);
  const bounds = computeProjBounds(geo.features, proj);
  const toScreen = fitToBox(bounds, 0, 0, W, H, 0.065);

  // Subtle state backdrop outline
  const stateOutline = state.usStatesGeo.features.find(f => f.properties.st === state.region);
  if (stateOutline) {
    const outlinePolys = geoRings(stateOutline.geometry).map(p => projectPolyToScreen(p, proj, toScreen, state.view));
    ctx.beginPath();
    for (const sp of outlinePolys) tracePoly(ctx, sp);
    ctx.fillStyle = state.theme === 'light' ? '#E9E6E0' : '#112011';
    ctx.fill('evenodd');
    ctx.strokeStyle = colors.lineStrong;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Draw ZCTA5 polygons
  const strokeThin = state.theme === 'light' ? 'rgba(43,44,46,0.22)' : 'rgba(13,26,13,0.45)';
  const servingStationIds = new Set();
  for (const feat of geo.features) {
    const zcta = feat.properties.z;
    const zRec = state.zctaByCode.get(zcta);
    const dataObj = isGhcnh()
      ? (zRec?.stationId ? state.stations.stations[zRec.stationId] : null)
      : state.grid.cells[feat.properties.g];
    if (isGhcnh() && zRec?.stationId) servingStationIds.add(zRec.stationId);
    const screenPolys = geoRings(feat.geometry).map(p => projectPolyToScreen(p, proj, toScreen, state.view));

    ctx.beginPath();
    for (const sp of screenPolys) tracePoly(ctx, sp);
    ctx.fillStyle = cellFillColor(dataObj);
    ctx.fill('evenodd');
    ctx.strokeStyle = strokeThin;
    ctx.lineWidth = Math.max(0.35, Math.min(1.0, 0.55 * state.view.zoom));
    ctx.stroke();

    if (state.layer === 'shift' && dataObj?.[state.crop]?.shift2035) {
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    state.hitItems.push({
      kind: 'zcta',
      id: zcta,
      gridId: feat.properties.g,
      stationId: zRec?.stationId || null,
      dataObj,
      polys: screenPolys,
    });
  }

  if (isGhcnh()) {
    // Also include stations physically inside this state
    for (const stData of Object.values(state.stations.stations)) {
      if (stData.state === state.region) servingStationIds.add(stData.id);
    }

    // Draw selected-ZIP-to-station connector line so spatial inheritance is unmistakable
    const selRec = state.selectedZip ? state.zctaByCode.get(state.selectedZip) : null;
    const selStation = selRec?.stationId ? state.stations.stations[selRec.stationId] : null;
    if (selRec && selStation) {
      const [zx, zy] = projectPointToScreen(selRec.lon, selRec.lat, proj, toScreen, state.view);
      const [sx, sy] = projectPointToScreen(selStation.lon, selStation.lat, proj, toScreen, state.view);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(zx, zy);
      ctx.lineTo(sx, sy);
      ctx.strokeStyle = state.theme === 'light' ? '#111111' : '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // Plot NOAA ground station pins in state view
    for (const sid of servingStationIds) {
      const stData = state.stations.stations[sid];
      if (!stData) continue;
      const [sx, sy] = projectPointToScreen(stData.lon, stData.lat, proj, toScreen, state.view);
      if (sx < -20 || sx > W + 20 || sy < -20 || sy > H + 20) continue;
      const isAssigned = selStation?.id === sid || state.selectedStationId === sid;
      const isHov = state.hoveredItem?.kind === 'station' && state.hoveredItem.id === sid;
      const r = isAssigned ? 5.2 : isHov ? 4.4 : 3.2;

      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = isAssigned ? colors.accent : (state.theme === 'light' ? '#1E241E' : '#F4FAF4');
      ctx.fill();
      ctx.strokeStyle = isAssigned ? (state.theme === 'light' ? '#111111' : '#0D1A0D') : (state.theme === 'light' ? '#FFFFFF' : '#0D1A0D');
      ctx.lineWidth = isAssigned ? 2 : 1.25;
      ctx.stroke();

      if (isAssigned || isHov) {
        const tag = stData.icao || stData.id;
        ctx.font = '600 10.5px "IBM Plex Mono", monospace';
        const tw = ctx.measureText(tag).width + 8;
        const lx = Math.min(W - tw - 4, sx + 8);
        const ly = Math.max(16, sy - 6);
        ctx.fillStyle = colors.panel;
        ctx.strokeStyle = isAssigned ? colors.accent : colors.ink;
        ctx.lineWidth = 1;
        ctx.fillRect(lx, ly - 11, tw, 15);
        ctx.strokeRect(lx, ly - 11, tw, 15);
        ctx.fillStyle = colors.ink;
        ctx.fillText(tag, lx + 4, ly);
      }

      state.stationHitItems.push({kind: 'station', id: stData.id, station: stData, sx, sy, r: Math.max(7, r + 3)});
    }
  } else if (state.selectedZip) {
    // Show native MERRA-2 grid cell footprint for selected ZCTA in NASA mode
    const rec = state.zctaByCode.get(state.selectedZip);
    const cell = rec ? state.grid.cells[rec.gridId] : null;
    if (cell) {
      const cellSp = projectPolyToScreen(cellPolygonCoords(cell.lat, cell.lon)[0], proj, toScreen, state.view);
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      tracePoly(ctx, cellSp);
      ctx.strokeStyle = state.theme === 'light' ? 'rgba(43,44,46,0.72)' : 'rgba(196,217,200,0.75)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Highlight hovered and selected ZCTAs
  const drawZctaOutline = (zcta, color, lw) => {
    const item = state.hitItems.find(h => h.id === zcta);
    if (!item) return;
    ctx.beginPath();
    for (const sp of item.polys) tracePoly(ctx, sp);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.stroke();
  };
  if (state.hoveredItem?.kind === 'zcta') drawZctaOutline(state.hoveredItem.id, colors.ink, 1.8);
  if (state.selectedZip) {
    drawZctaOutline(state.selectedZip, state.theme === 'light' ? '#111111' : '#FFFFFF', 2.4);
  }
}

/* ---- Legend ---- */
function renderLegend() {
  const container = $('map-legend');
  container.replaceChildren();

  if (state.layer === 'class') {
    const wrap = el('div', undefined, 'legend-categorical');
    const counts = Object.fromEntries(SITING_CLASSES.map(c => [c.id, 0]));
    let unitWord = 'ZCTAs';
    if (state.region === 'ALL') {
      if (isGhcnh()) {
        unitWord = 'stations';
        for (const st of Object.values(state.stations.stations)) {
          counts[st[state.crop].cls]++;
        }
      } else {
        unitWord = 'cells';
        for (const cell of Object.values(state.grid.cells)) {
          counts[cell[state.crop].cls]++;
        }
      }
    } else {
      for (const z of state.zctasByState.get(state.region) || []) {
        const recObj = recordForZcta(z);
        if (recObj) counts[recObj[state.crop].cls]++;
      }
    }

    for (const cls of SITING_CLASSES) {
      const btn = el('button', undefined, 'legend-chip');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(state.filterClass === cls.id));
      const sw = el('span', undefined, 'legend-swatch');
      sw.style.background = classColor(cls.id);
      btn.append(sw, el('span', cls.label), el('span', `${fmtInt(counts[cls.id])} ${unitWord}`, 'legend-count'));
      btn.addEventListener('click', () => {
        state.filterClass = state.filterClass === cls.id ? null : cls.id;
        renderLegend();
        renderMap();
      });
      wrap.append(btn);
    }
    container.append(wrap);
    return;
  }

  const cfg = LAYER_CONFIG[state.layer];
  const stops = RAMPS[state.theme][state.layer];
  const wrap = el('div', undefined, 'legend-continuous');
  const head = el('div', undefined, 'legend-continuous-head');
  head.append(
    el('span', `${cfg.label} (${cfg.unit})`),
    el('span', state.layer === 'shift' ? 'Bold outline = trend-flagged 2035 linear class shift (single-series 90% CI)' : '10-year median (2016-2025)')
  );
  const ramp = el('div', undefined, 'legend-ramp');
  ramp.style.background = `linear-gradient(to right, ${stops.join(', ')})`;
  const ticks = el('div', undefined, 'legend-ticks');
  const mid = 0.5 * (cfg.min + cfg.max);
  const fmtTick = v => (state.layer === 'shift' && v > 0 ? `+${fmtInt(v)}` : fmtInt(v));
  ticks.append(el('span', fmtTick(cfg.min)), el('span', fmtTick(mid)), el('span', `${fmtTick(cfg.max)}+`));
  wrap.append(head, ramp, ticks);
  container.append(wrap);
}

/* ---- Inline SVG 2016-2025 Sparkline + 2035 OLS Extrapolation ---- */
function renderSparklineSvg(cropObj, metricKey) {
  const meta = TREND_METRICS.find(m => m.key === metricKey) || TREND_METRICS[0];
  const years = activeDataset().years; // [2016..2025]
  const vals = cropObj.yr[metricKey] || [];
  const qualFlags = cropObj.yr.q || null;
  const tr = cropObj.tr[metricKey];
  if (!vals.length || !tr) return el('p', 'Trend data unavailable.', 'help');

  const W = 420;
  const H = 188;
  const padL = 48;
  const padR = 16;
  const padT = 14;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xYear = yr => padL + ((yr - 2016) / (2035 - 2016)) * plotW;

  // Compute exact qualifying-year mean and Sxx so CI/PI curves are exact for 8, 9, or 10 qualifying years
  const activeYrs = [];
  for (let i = 0; i < years.length; i++) {
    if (!qualFlags || qualFlags[i] === 1) activeYrs.push(years[i]);
  }
  const nActive = activeYrs.length >= 3 ? activeYrs.length : years.length;
  const usedYrs = activeYrs.length >= 3 ? activeYrs : years;
  const tMean = usedYrs.reduce((a, b) => a + b, 0) / nActive;
  const sxx = usedYrs.reduce((a, y) => a + (y - tMean) ** 2, 0) || 82.5;
  const df = Math.max(1, nActive - 2);
  const tCrit = studentT90(df) || 1.8595;
  const s = tr.se * Math.sqrt(sxx);
  const firstActiveYr = usedYrs[0];
  const lastActiveYr = usedYrs[usedYrs.length - 1];

  const clampY = v => Math.max(0, Math.min(meta.maxVal, v));
  const futureYears = [];
  for (let yr = lastActiveYr; yr <= 2035; yr++) {
    const x = yr - tMean;
    const meanVal = tr.f25 + tr.slope * (yr - lastActiveYr);
    let ciLo, ciHi, piLo, piHi;
    if (yr === 2035) {
      ciLo = tr.ciLo;
      ciHi = tr.ciHi;
      piLo = tr.piLo;
      piHi = tr.piHi;
    } else {
      const ciHw = tCrit * s * Math.sqrt(1 / nActive + (x * x) / sxx);
      const piHw = tCrit * s * Math.sqrt(1 + 1 / nActive + (x * x) / sxx);
      ciLo = clampY(meanVal - ciHw);
      ciHi = clampY(meanVal + ciHw);
      piLo = clampY(meanVal - piHw);
      piHi = clampY(meanVal + piHw);
    }
    futureYears.push({yr, meanVal: clampY(meanVal), ciLo, ciHi, piLo, piHi});
  }

  let yMax = Math.max(
    10,
    ...vals.filter(Number.isFinite),
    tr.f16,
    tr.f25,
    tr.p35,
    ...futureYears.map(p => p.piHi)
  );
  const mag = 10 ** Math.floor(Math.log10(yMax));
  yMax = Math.ceil(yMax / (mag / 2)) * (mag / 2);
  if (meta.maxVal < Infinity && yMax > meta.maxVal) yMax = meta.maxVal;

  const yPos = v => padT + plotH * (1 - Math.max(0, Math.min(yMax, v)) / yMax);

  const svgNS = 'http://www.w3.org/2000/svg';
  const sEl = (tag, attrs = {}) => {
    const node = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };

  const accent = cssVar('--accent') || '#52E619';
  const warn = cssVar('--warn') || '#E8A020';
  const ink = cssVar('--ink') || '#C4D9C8';
  const ink3 = cssVar('--ink-3') || '#6E7F68';
  const line = cssVar('--line') || '#233A1A';

  const svg = sEl('svg', {viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${meta.label} 2016-2025 annual series and 2035 linear extrapolation`});

  for (let i = 0; i <= 4; i++) {
    const val = (yMax * i) / 4;
    const y = yPos(val);
    svg.append(sEl('line', {x1: padL, x2: W - padR, y1: y, y2: y, stroke: line, 'stroke-width': 1}));
    const lbl = sEl('text', {x: padL - 6, y: y + 3, 'text-anchor': 'end', fill: ink3, 'font-size': 9});
    lbl.textContent = val >= 10000 ? `${(val / 1000).toFixed(0)}k` : fmtInt(val);
    svg.append(lbl);
  }

  const xSplit = xYear(lastActiveYr);
  svg.append(sEl('line', {
    x1: xSplit, x2: xSplit, y1: padT, y2: H - padB,
    stroke: ink3, 'stroke-width': 1, 'stroke-dasharray': '3 3', opacity: 0.65,
  }));

  // 90% single-year prediction interval polygon
  const piPts = [
    ...futureYears.map(p => `${xYear(p.yr).toFixed(1)},${yPos(p.piHi).toFixed(1)}`),
    ...futureYears.slice().reverse().map(p => `${xYear(p.yr).toFixed(1)},${yPos(p.piLo).toFixed(1)}`),
  ].join(' ');
  svg.append(sEl('polygon', {points: piPts, fill: warn, opacity: state.theme === 'light' ? 0.16 : 0.14}));

  // 90% mean trend confidence interval polygon
  const ciPts = [
    ...futureYears.map(p => `${xYear(p.yr).toFixed(1)},${yPos(p.ciHi).toFixed(1)}`),
    ...futureYears.slice().reverse().map(p => `${xYear(p.yr).toFixed(1)},${yPos(p.ciLo).toFixed(1)}`),
  ].join(' ');
  svg.append(sEl('polygon', {points: ciPts, fill: warn, opacity: state.theme === 'light' ? 0.30 : 0.28}));

  // OLS fitted segment
  svg.append(sEl('line', {
    x1: xYear(firstActiveYr), y1: yPos(tr.f16),
    x2: xYear(lastActiveYr), y2: yPos(tr.f25),
    stroke: warn, 'stroke-width': 1.6,
  }));

  // OLS extrapolated segment
  svg.append(sEl('line', {
    x1: xYear(lastActiveYr), y1: yPos(tr.f25),
    x2: xYear(2035), y2: yPos(tr.p35),
    stroke: warn, 'stroke-width': 1.8, 'stroke-dasharray': '5 3',
  }));

  // Observed polyline over qualifying years
  const obsPts = [];
  for (let i = 0; i < years.length; i++) {
    if (qualFlags && qualFlags[i] !== 1) continue;
    obsPts.push(`${xYear(years[i]).toFixed(1)},${yPos(vals[i]).toFixed(1)}`);
  }
  if (obsPts.length >= 2) {
    svg.append(sEl('polyline', {points: obsPts.join(' '), fill: 'none', stroke: accent, 'stroke-width': 1.8}));
  }

  years.forEach((yr, i) => {
    const isQual = !qualFlags || qualFlags[i] === 1;
    const circle = isQual
      ? sEl('circle', {cx: xYear(yr), cy: yPos(vals[i]), r: 2.8, fill: accent})
      : sEl('circle', {cx: xYear(yr), cy: yPos(vals[i]), r: 2.8, fill: 'none', stroke: ink3, 'stroke-width': 1.2});
    const title = sEl('title');
    title.textContent = isQual
      ? `${yr}: ${fmt1(vals[i])} ${meta.unit}`
      : `${yr}: ${fmt1(vals[i])} ${meta.unit} (incomplete station year <85%, excluded from median and OLS)`;
    circle.append(title);
    svg.append(circle);
  });

  // Projected 2035 endpoint dot
  const p35Dot = sEl('circle', {cx: xYear(2035), cy: yPos(tr.p35), r: 3.4, fill: warn, stroke: ink, 'stroke-width': 1});
  const p35Title = sEl('title');
  p35Title.textContent = `2035 linear extrapolation: ${fmt1(tr.p35)} ${meta.unit} (90% CI ${fmt1(tr.ciLo)} to ${fmt1(tr.ciHi)}; 90% PI ${fmt1(tr.piLo)} to ${fmt1(tr.piHi)})`;
  p35Dot.append(p35Title);
  svg.append(p35Dot);

  for (const yr of [2016, 2020, 2025, 2030, 2035]) {
    const lbl = sEl('text', {x: xYear(yr), y: H - 9, 'text-anchor': 'middle', fill: ink3, 'font-size': 9.5});
    lbl.textContent = String(yr);
    svg.append(lbl);
  }

  const obsLbl = sEl('text', {x: padL + 4, y: padT + 10, fill: accent, 'font-size': 8.5});
  obsLbl.textContent = isGhcnh() ? `Observed (${nActive}/10 complete yrs)` : 'Observed 2016-2025';
  const extLbl = sEl('text', {x: xSplit + 6, y: padT + 10, fill: warn, 'font-size': 8.5});
  extLbl.textContent = 'OLS to 2035 (90% CI / 90% PI)';
  svg.append(obsLbl, extLbl);

  return svg;
}

/* ---- Detail Inspector ---- */
function renderInspector() {
  const box = $('inspector-content');
  box.replaceChildren();

  if (state.selectedZip) {
    const rec = state.zctaByCode.get(state.selectedZip);
    const dataObj = recordForZcta(rec);
    if (rec && dataObj) {
      renderLocationInspector(box, {zcta: rec, county: null, dataObj});
      return;
    }
  }

  if (isGhcnh() && state.selectedStationId) {
    const stData = state.stations?.stations?.[state.selectedStationId];
    if (stData) {
      renderLocationInspector(box, {zcta: null, county: state.selectedCounty, dataObj: stData});
      return;
    }
  }

  if (!isGhcnh() && state.selectedCellId) {
    const cell = state.grid?.cells?.[state.selectedCellId];
    if (cell) {
      renderLocationInspector(box, {zcta: null, county: null, dataObj: cell});
      return;
    }
  }

  renderOverviewInspector(box);
}

function renderOverviewInspector(box) {
  const regionLabel = state.region === 'ALL'
    ? (state.manifest.scope === 'national' ? 'United States (50 states + DC + PR)' : `Prototype: ${state.manifest.states.join(' + ')}`)
    : `${STATE_NAMES[state.region] || state.region} (${state.region})`;

  const header = el('div', undefined, 'inspector-header');
  const subText = isGhcnh()
    ? (state.region === 'ALL'
      ? `${fmtInt(Object.keys(state.stations.stations).length)} NOAA NCEI GHCNh ground stations covering ${fmtInt(state.zctaIndex.count)} ZCTAs (median distance ${fmt1(state.manifest.compute.ghcnh?.distanceStatsKm?.p50)} km).`
      : `${fmtInt((state.zctasByState.get(state.region) || []).length)} Census 2020 ZCTAs mapped to nearest qualifying NOAA GHCNh airport stations.`)
    : (state.region === 'ALL'
      ? `${fmtInt(Object.keys(state.grid.cells).length)} native MERRA-2 grid cells covering ${fmtInt(state.zctaIndex.count)} ZCTAs.`
      : `${fmtInt((state.zctasByState.get(state.region) || []).length)} Census 2020 ZCTAs mapped to native MERRA-2 cells.`);

  header.append(
    el('span', isGhcnh() ? 'GROUND STATIONS SUMMARY' : 'GRIDDED REANALYSIS SUMMARY', 'eyebrow'),
    el('h2', regionLabel),
    el('p', subText, 'inspector-sub')
  );
  box.append(header);

  const counts = Object.fromEntries(SITING_CLASSES.map(c => [c.id, 0]));
  let total = 0;
  let shiftCount = 0;
  const zctas = state.region === 'ALL' ? [...state.zctaByCode.values()] : (state.zctasByState.get(state.region) || []);
  for (const z of zctas) {
    const recObj = recordForZcta(z);
    if (!recObj) continue;
    counts[recObj[state.crop].cls]++;
    total++;
    if (recObj[state.crop].shift2035) shiftCount++;
  }

  const dist = el('div', undefined, 'dist-list');
  for (const cls of SITING_CLASSES) {
    const count = counts[cls.id];
    const pct = total ? (count / total) * 100 : 0;
    const row = el('div', undefined, 'dist-row');
    const head = el('div', undefined, 'dist-row-head');
    const left = el('span');
    const sw = el('span', undefined, 'legend-swatch');
    sw.style.background = classColor(cls.id);
    left.append(sw, document.createTextNode(cls.label));
    head.append(left, el('span', `${fmtInt(count)} ZCTAs (${pct.toFixed(1)}%)`, 'mono'));
    const track = el('div', undefined, 'dist-track');
    const fill = el('div', undefined, 'dist-fill');
    fill.style.width = `${pct}%`;
    fill.style.background = classColor(cls.id);
    track.append(fill);
    row.append(head, track);
    dist.append(row);
  }
  box.append(dist);

  const shiftNote = el(
    'p',
    `Trend-flagged (2035 linear extrapolation): ${fmtInt(shiftCount)} of ${fmtInt(total)} ZCTAs (${total ? ((shiftCount / total) * 100).toFixed(1) : '0.0'}%). Single-series 90% CI on PI or CDH slope excludes zero; no multi-site multiplicity adjustment.`,
    'inspector-sub'
  );
  box.append(shiftNote);

  const benchList = state.validation?.ghcnh?.knownLocationsComparison || state.validation?.knownLocations || [];
  const loadedBenchmarks = benchList.filter(loc => state.zctaByCode.has(loc.zip));
  if (loadedBenchmarks.length) {
    const benchWrap = el('div', undefined, 'trend-block');
    benchWrap.append(
      el('span', 'QUICK INSPECT BENCHMARKS', 'eyebrow'),
      el('p', 'Select a benchmark ZIP to jump straight to its ZCTA polygon, ground-station vs grid metrics, and 2035 trend.', 'help')
    );
    const picks = el('div', undefined, 'benchmark-picks');
    for (const loc of loadedBenchmarks) {
      const btn = el('button', `${loc.name} (${loc.zip})`);
      btn.type = 'button';
      btn.addEventListener('click', () => locateZipCode(loc.zip));
      picks.append(btn);
    }
    benchWrap.append(picks);
    box.append(benchWrap);
  }
}

function renderLocationInspector(box, {zcta, county, dataObj}) {
  const groundMode = isGhcnh();
  const c = dataObj[state.crop];
  const otherCrop = state.crop === 'lettuce' ? 'tomato' : 'lettuce';
  const otherC = dataObj[otherCrop];
  const cls = SITING_CLASS_BY_ID[c.cls];
  const otherCls = SITING_CLASS_BY_ID[otherC.cls];
  const col = classColor(c.cls);

  // Header
  const header = el('div', undefined, 'inspector-header');
  const titleRow = el('div', undefined, 'inspector-title-row');
  if (zcta) {
    const cityStr = zcta.city ? `${zcta.city}, ${zcta.state}` : (STATE_NAMES[zcta.state] || zcta.state);
    titleRow.append(el('h2', `ZIP ${zcta.zcta} · ${cityStr}`), el('span', zcta.tz, 'badge'));
    header.append(
      titleRow,
      el('p', `ZIP coords: ${fmt2(zcta.lat)}°N, ${fmt2(zcta.lon)}°E (${zcta.coordSource})`, 'inspector-sub')
    );
    if (groundMode) {
      header.append(
        el(
          'p',
          `Nearest NOAA station: ${dataObj.icao} (${dataObj.name}) · ${fmt1(dataObj.elevM)} m elev · ${fmt1(zcta.stationDistKm)} km from ZIP`,
          'inspector-sub'
        ),
        el(
          'p',
          `Record: ${fmt1(dataObj.validPct)}% valid hours (${dataObj.qualYrs}/10 complete yrs) · ${fmt1(dataObj.obsPPct)}% direct station pressure`,
          'inspector-sub'
        )
      );
      if (zcta.stationDistKm > 50) {
        header.append(
          el(
            'p',
            `Station separation is ${fmt1(zcta.stationDistKm)} km (>50 km). Check terrain elevation against ${fmt1(dataObj.elevM)} m and compare with the gridded reanalysis layer below.`,
            'distance-warn'
          )
        );
      }
    } else {
      header.append(
        el('p', `MERRA-2 cell ${dataObj.lat}°N, ${dataObj.lon}°E (0.5° × 0.625° · ${fmt1(zcta.gridDistKm)} km from ZIP)`, 'inspector-sub')
      );
    }
  } else if (groundMode) {
    const titleStr = county
      ? `${county.n}, ${county.st} (${dataObj.icao})`
      : `${dataObj.icao} · ${dataObj.name}`;
    titleRow.append(el('h2', titleStr), el('span', dataObj.tz, 'badge'));
    header.append(
      titleRow,
      el('p', `NOAA GHCNh ${dataObj.id} · ${fmt2(dataObj.lat)}°N, ${fmt2(dataObj.lon)}°E · ${fmt1(dataObj.elevM)} m elev`, 'inspector-sub'),
      el(
        'p',
        county
          ? `Nearest station ${fmt1(county.d)} km from county center · ${fmt1(dataObj.validPct)}% valid (${dataObj.qualYrs}/10 yrs) · ${fmt1(dataObj.obsPPct)}% direct pressure`
          : `Covers ${fmtInt(dataObj.zctaCount)} ZCTAs · ${fmt1(dataObj.validPct)}% valid (${dataObj.qualYrs}/10 yrs) · ${fmt1(dataObj.obsPPct)}% direct pressure`,
        'inspector-sub'
      )
    );
    if (county && county.d > 50) {
      header.append(
        el(
          'p',
          `Nearest qualifying station is ${fmt1(county.d)} km from county center (>50 km). Compare with NASA POWER MERRA-2 for local terrain screening.`,
          'distance-warn'
        )
      );
    }
    const drillStates = county ? [county.st] : (dataObj.states || []);
    if (drillStates.length) {
      const drillRow = el('div', undefined, 'quick-regions');
      for (const st of drillStates) {
        const drillBtn = el('button', `View ${STATE_NAMES[st] || st} ZCTA5 map`);
        drillBtn.type = 'button';
        drillBtn.addEventListener('click', () => selectRegion(st));
        drillRow.append(drillBtn);
      }
      header.append(drillRow);
    }
  } else {
    titleRow.append(el('h2', `MERRA-2 cell ${dataObj.lat}°N, ${dataObj.lon}°E`), el('span', dataObj.tz, 'badge'));
    const sts = dataObj.states.map(s => STATE_NAMES[s] || s).join(', ');
    header.append(
      titleRow,
      el('p', `States: ${sts} · Covers ${fmtInt(dataObj.zctaCount)} ZCTAs`, 'inspector-sub')
    );
    if (dataObj.states.length) {
      const drillRow = el('div', undefined, 'quick-regions');
      for (const st of dataObj.states) {
        const drillBtn = el('button', `View ${STATE_NAMES[st] || st} ZCTA5 map`);
        drillBtn.type = 'button';
        drillBtn.addEventListener('click', () => selectRegion(st));
        drillRow.append(drillBtn);
      }
      header.append(drillRow);
    }
  }
  box.append(header);

  // Siting class callout (full-border tinted box, zero side stripe)
  const callout = el('div', undefined, 'class-callout');
  callout.style.borderColor = `color-mix(in srgb, ${col} 48%, var(--hairline))`;
  callout.style.background = `color-mix(in srgb, ${col} 10%, var(--panel))`;
  const callHead = el('div', undefined, 'class-callout-head');
  const sw = el('span', undefined, 'legend-swatch');
  sw.style.background = col;
  const shiftPill = el(
    'span',
    c.shift2035
      ? `Trend-flagged 2035: ${SITING_CLASS_BY_ID[c.cls2025]?.shortLabel} -> ${SITING_CLASS_BY_ID[c.cls2035]?.shortLabel}`
      : '2035 linear class: unchanged',
    `shift-pill${c.shift2035 ? ' shifted' : ''}`
  );
  callHead.append(sw, el('strong', cls.label), shiftPill);
  callout.append(
    callHead,
    el('p', `Typical fit: ${cls.structureFit}.`),
    el('p', cls.summary)
  );
  box.append(callout);

  // Site Evaluator deep-link CTA
  const repZip = zcta
    ? zcta.zcta
    : groundMode
      ? (state.zctasByStation.get(dataObj.id)?.[0]?.zcta || null)
      : (state.zctasByCell.get(dataObj.id)?.[0]?.zcta || null);
  if (repZip) {
    const cta = el('div', undefined, 'cta-callout');
    if (groundMode) {
      const iemCode = dataObj.iem || dataObj.icao;
      const link = el('a', `Open ZIP ${repZip} in Site Evaluator (IEM ${iemCode}) ↗`, 'primary-link');
      link.href = `../?zip=${encodeURIComponent(repZip)}&provider=iem&station=${encodeURIComponent(iemCode)}`;
      const secLink = el('a', `Or open with NASA POWER MERRA-2 grid ↗`, 'cta-secondary-link');
      secLink.href = `../?zip=${encodeURIComponent(repZip)}&provider=nasa`;
      cta.append(
        link,
        el('p', `Pre-selects ZIP ${repZip} and nearest live ASOS/AWOS airport station (${iemCode}, matching ${dataObj.icao}) for ground-level hourly observations.`, 'cta-note'),
        secLink
      );
    } else {
      const link = el('a', `Open ZIP ${repZip} in Site Evaluator (NASA POWER) ↗`, 'primary-link');
      link.href = `../?zip=${encodeURIComponent(repZip)}&provider=nasa`;
      cta.append(
        link,
        el('p', 'The Site Evaluator defaults to Open-Meteo ERA5-Land (~0.1°) unless NASA POWER is selected. This link pre-selects NASA POWER so gridded reanalysis matches this view.', 'cta-note')
      );
    }
    box.append(cta);
  }

  // Ground vs Gridded cross-check box when a ZCTA is selected
  if (zcta && state.stations && state.grid) {
    const altSrc = groundMode ? 'nasa' : 'ghcnh';
    const altObj = recordForZcta(zcta, altSrc);
    if (altObj) {
      const altC = altObj[state.crop];
      const altCls = SITING_CLASS_BY_ID[altC.cls];
      const diverged = altC.cls !== c.cls;
      const cmpBox = el('div', undefined, `source-compare-box${diverged ? ' diverged' : ''}`);
      const titleText = groundMode
        ? `NASA POWER MERRA-2 grid (${altObj.lat}°N, ${altObj.lon}°E): `
        : `NOAA GHCNh ground station (${altObj.icao}, ${fmt1(altObj.elevM)} m, ${fmt1(zcta.stationDistKm)} km): `;
      cmpBox.append(
        el('strong', titleText),
        document.createTextNode(
          `${altCls.label} (CD ${fmtInt(altC.med.cd)} h, PE ${fmtInt(altC.med.pe)} h, PI ${fmtInt(altC.med.pi)} h, 0.4% WB ${fmt1(altC.ex.wb04)} °C).` +
          (diverged ? ' Class differs between ground instruments and the ~55 km reanalysis grid.' : '')
        )
      );
      box.append(cmpBox);
    }
  }

  // 10-year metrics table
  const m = c.med;
  const tbl = el('table', undefined, 'metrics-mini-table');
  const tbody = el('tbody');
  const rows = [
    ['Cooling demand (10-yr median)', `${fmt1(m.cd)} h/yr`],
    ['Pad-effective (PE)', `${fmt1(m.pe)} h/yr (${fmtPct(c.shares.pe)})`],
    ['Pad-marginal (PM)', `${fmt1(m.pm)} h/yr`],
    ['Pad-ineffective (PI)', `${fmt1(m.pi)} h/yr (${fmtPct(c.shares.pi)})`],
    ['PI cause split (Temp / Moisture)', `${fmt1(m.tf)} / ${fmt1(m.mf)} h/yr`],
    ['Passive vent cool-dry', `${fmt1(m.pv)} h/yr`],
    ['Heating weather', `${fmt1(m.heat)} h/yr`],
    ['Cooling degree-hours (CDH)', `${fmtInt(m.cdh)} °C-h/yr`],
    ['Wet-bulb >20 °C', `${fmt1(m.wb20)} h/yr`],
    ['0.4% dry-bulb (coincident WB)', `${fmt2(c.ex.db04)} °C (${fmt2(c.ex.wbAtDb04)} °C)`],
    ['0.4% wet-bulb', `${fmt2(c.ex.wb04)} °C`],
  ];
  for (const [label, value] of rows) {
    const tr = el('tr');
    tr.append(el('td', label), el('td', value));
    tbody.append(tr);
  }
  tbl.append(tbody);
  box.append(tbl);

  // Other crop band comparison
  const otherLabel = otherCrop === 'lettuce' ? 'Cool leafy greens (22/18 °C)' : 'Warm fruiting crop (26/20 °C)';
  const cmp = el('div', undefined, 'crop-compare-box');
  cmp.append(
    el('strong', `${otherLabel}: `),
    document.createTextNode(`${otherCls.label} (PI ${fmt1(otherC.med.pi)} h/yr, PE ${fmt1(otherC.med.pe)} h/yr).`)
  );
  box.append(cmp);

  // Sparkline + OLS 2035 extrapolation block
  const trendBlock = el('div', undefined, 'trend-block');
  const tHead = el('div', undefined, 'trend-head');
  tHead.append(el('h3', '2016-2025 annual trend & 2035 OLS'));
  const tabs = el('div', undefined, 'trend-metric-tabs');
  for (const tm of TREND_METRICS) {
    const btn = el('button', tm.label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(state.trendMetric === tm.key));
    btn.addEventListener('click', () => {
      state.trendMetric = tm.key;
      renderInspector();
    });
    tabs.append(btn);
  }
  tHead.append(tabs);
  trendBlock.append(tHead);

  const sparkWrap = el('div', undefined, 'sparkline-wrap');
  sparkWrap.append(renderSparklineSvg(c, state.trendMetric));
  trendBlock.append(sparkWrap);

  const activeMetric = TREND_METRICS.find(tm => tm.key === state.trendMetric) || TREND_METRICS[0];
  const tr = c.tr[state.trendMetric];
  if (tr) {
    const dl = el('dl', undefined, 'trend-stats');
    const statItems = [
      ['OLS slope (2016-2025)', `${fmtSigned2(tr.slope)} ± ${fmt2(tr.se)} ${activeMetric.unit}/yr`],
      ['5-yr shift (late vs early)', `${fmtSigned1(tr.d5)} ${activeMetric.unit}`],
      ['2035 OLS central (90% CI)', `${fmt1(tr.p35)} (${fmt1(tr.ciLo)} to ${fmt1(tr.ciHi)})`],
      ['2035 single-year 90% PI', `${fmt1(tr.piLo)} to ${fmt1(tr.piHi)} ${activeMetric.unit}`],
      ['Single-series 90% CI != 0', tr.sig90 ? 'Yes (excludes zero)' : 'No (includes zero)'],
      ['OLS class 2025 -> 2035', `${SITING_CLASS_BY_ID[c.cls2025]?.shortLabel} -> ${SITING_CLASS_BY_ID[c.cls2035]?.shortLabel}`],
    ];
    for (const [k, v] of statItems) {
      const wrap = el('div');
      wrap.append(el('dt', k), el('dd', v));
      dl.append(wrap);
    }
    trendBlock.append(dl);
  }

  trendBlock.append(
    el(
      'p',
      groundMode
        ? 'Linear trend extrapolation from 2016-2025 surface station observations, not a climate model.'
        : 'Linear trend extrapolation from 2016-2025 reanalysis, not a climate model.',
      'trend-disclaimer'
    )
  );
  box.append(trendBlock);
}

/* ---- Validation & Provenance section ---- */
function renderValidationSection() {
  if (!state.validation || !state.manifest) return;
  $('manifest-version').textContent = `Model ${state.manifest.modelVersion}`;

  // Ground vs Gridded 12-city comparison table
  const ghcnhVal = state.validation.ghcnh;
  const cmpBlock = $('ground-vs-grid-block');
  if (ghcnhVal?.knownLocationsComparison?.length) {
    cmpBlock.hidden = false;
    const agree = ghcnhVal.sourceAgreementVsNasa?.[state.crop];
    const dpSens = ghcnhVal.tomatoDewPointSensitivity;
    $('ground-vs-grid-summary').textContent =
      `Across all ${fmtInt(state.zctaIndex.count)} US ZCTAs for ${state.crop === 'lettuce' ? 'cool leafy greens' : 'warm fruiting crops'}, ` +
      `ground-level NOAA GHCNh stations and NASA POWER MERRA-2 agree on ${fmt1(agree?.agreementPct)}% of ZCTAs ` +
      `(${fmtInt(agree?.differentClassZctas)} ZCTAs differ, concentrated in mountains, coastal marine layers, and irrigated valleys).` +
      (state.crop === 'tomato' && dpSens
        ? ` Raising tomato maxDewPointC from the ${dpSens.defaultMaxDewPointC} °C supply-air ceiling to ${dpSens.vpdEquivalentMaxDewPointC} °C (~0.8 kPa VPD equivalent at 26 °C) flips ${fmtInt(dpSens.zctasFlipped)} of ${fmtInt(state.zctaIndex.count)} ZCTAs (${fmt1(dpSens.zctasFlippedPct)}%).`
        : '');

    const cTbl = el('table');
    const cHead = el('thead');
    const chr = el('tr');
    for (const col of ['City (ZIP)', 'NOAA station (Elev)', 'GHCNh class', 'NASA MERRA-2 class', 'GHCNh CD / PI', 'NASA CD / PI', '0.4% DB / WB (GHCNh vs NASA)']) {
      const th = el('th', col);
      th.scope = 'col';
      chr.append(th);
    }
    cHead.append(chr);
    const cBody = el('tbody');
    for (const loc of ghcnhVal.knownLocationsComparison) {
      const cr = loc.crops[state.crop];
      const tr = el('tr');
      const gCls = SITING_CLASS_BY_ID[cr.ghcnhClass]?.shortLabel || cr.ghcnhClass;
      const nCls = SITING_CLASS_BY_ID[cr.nasaClass]?.shortLabel || cr.nasaClass;
      tr.append(
        el('td', `${loc.name} (${loc.zip})`, 'row-name'),
        el('td', `${loc.icao} (${fmtInt(loc.stationElevM)} m)`),
        el('td', gCls),
        el('td', cr.classDiffers ? `${nCls} *` : nCls),
        el('td', `${fmtInt(cr.ghcnhCd)} / ${fmtInt(cr.ghcnhPi)} h`),
        el('td', `${fmtInt(cr.nasaCd)} / ${fmtInt(cr.nasaPi)} h`),
        el('td', `${fmt1(cr.ghcnhDb04)}/${fmt1(cr.ghcnhWb04)} vs ${fmt1(cr.nasaDb04)}/${fmt1(cr.nasaWb04)} °C`)
      );
      cBody.append(tr);
    }
    cTbl.append(cHead, cBody);
    $('comparison-table').replaceChildren(cTbl);
  } else {
    cmpBlock.hidden = true;
  }

  // Hindcast plausibility check (follows active source!)
  const activeHindcast = isGhcnh() && ghcnhVal?.hindcast
    ? ghcnhVal.hindcast
    : state.validation.hindcast;
  const hc = activeHindcast?.[state.crop];
  if (hc) {
    $('hindcast-eyebrow').textContent = isGhcnh()
      ? '2006-2015 to 2025 ground-station plausibility check (NOAA GHCNh)'
      : '2006-2015 to 2025 reanalysis plausibility check (NASA POWER MERRA-2)';
    $('hindcast-desc').textContent = activeHindcast.method +
      ' Wide prediction intervals reflect year-to-year weather variability; this is a plausibility check, not a calibrated climate forecast.';

    const kpis = $('hindcast-summary');
    kpis.replaceChildren();
    const cards = [
      ['Pad-ineffective MAE / bias', `${fmt1(hc.padIneffectiveMAEHours)} h`, `Bias ${fmtSigned1(hc.padIneffectiveBiasHours)} h · RMSE ${fmt1(hc.padIneffectiveRMSEHours)} h (${hc.sitesCount} sites)`],
      ['PI inside 90% PI band', `${hc.padIneffectiveInsidePI90Count} / ${hc.sitesCount} (${fmt1(hc.padIneffectiveInsidePI90Pct)}%)`, `CDH inside 90% PI: ${hc.cdhInsidePI90Count}/${hc.sitesCount} (${fmt1(hc.cdhInsidePI90Pct)}%)`],
      ['2025 class agreement', `${hc.classAgreement2025Count} / ${hc.sitesCount}`, 'OLS 2006-2015 vs observed 2025'],
    ];
    for (const [label, value, sub] of cards) {
      const card = el('div', undefined, 'kpi-card');
      card.append(el('div', label, 'kpi-label'), el('div', value, 'kpi-value'), el('div', sub, 'kpi-sub'));
      kpis.append(card);
    }

    const tbl = el('table');
    const thead = el('thead');
    const htr = el('tr');
    for (const col of ['Site (ZIP)', 'OLS 2025 PI', '90% PI band', 'Obs 2025 PI', 'Error', 'PI / CDH in 90%', 'Class match']) {
      const th = el('th', col);
      th.scope = 'col';
      htr.append(th);
    }
    thead.append(htr);
    const tbody = el('tbody');
    for (const row of hc.rows) {
      const tr = el('tr');
      const siteTag = row.icao ? `${row.name} (${row.icao})` : `${row.name} (${row.zip})`;
      tr.append(
        el('td', siteTag, 'row-name'),
        el('td', `${fmt1(row.piProjected2025)} h`),
        el('td', `${fmt1(row.piPI90Low)} to ${fmt1(row.piPI90High)}`),
        el('td', `${fmtInt(row.piObserved2025)} h`),
        el('td', `${fmtSigned1(row.piError)} h`),
        el('td', `${row.piInsidePI90 ? 'Yes' : 'No'} / ${row.cdhInsidePI90 ? 'Yes' : 'No'}`),
        el('td', row.classMatch2025 ? 'Match' : `${SITING_CLASS_BY_ID[row.predictedClass2025]?.shortLabel} vs ${SITING_CLASS_BY_ID[row.observedClass2025]?.shortLabel}`)
      );
      tbody.append(tr);
    }
    tbl.append(thead, tbody);
    $('hindcast-table').replaceChildren(tbl);
  }

  // Engine & manifest details
  const m = state.manifest;
  const dl = $('manifest-engine');
  dl.replaceChildren();
  const gInfo = m.compute.ghcnh;
  const entries = [
    ['Model version', m.modelVersion],
    ['Scope', `${m.scope} (${m.states.length} states + DC + PR, ${fmtInt(m.compute.totalZctas)} ZCTAs)`],
    ['src/physics.js SHA-256', m.engine.physicsSha256.slice(0, 24) + '...'],
    ['NOAA GHCNh ground stations', gInfo ? `${fmtInt(gInfo.qualifyingStations)} stations (median ${fmt1(gInfo.distanceStatsKm?.p50)} km, ${fmt1(gInfo.distanceStatsKm?.within50kmPct)}% <=50 km)` : 'Not loaded'],
    ['NASA MERRA-2 grid cells', `${fmtInt(m.compute.uniqueCells)} cells (0.5° × 0.625° continuous coverage)`],
    ['Generated (UTC)', m.generatedAt.slice(0, 19).replace('T', ' ') + 'Z'],
  ];
  for (const [k, v] of entries) {
    const wrap = el('div');
    wrap.append(el('dt', k), el('dd', v));
    dl.append(wrap);
  }

  const srcTbl = el('table');
  const sHead = el('thead');
  const shr = el('tr');
  for (const col of ['Source', 'Publisher', 'Vintage', 'Licence']) {
    const th = el('th', col);
    th.scope = 'col';
    shr.append(th);
  }
  sHead.append(shr);
  const sBody = el('tbody');
  for (const src of m.sources) {
    const tr = el('tr');
    const nameTd = el('td', undefined, 'row-name');
    if (src.url && /^https?:\/\//.test(src.url)) {
      const a = el('a', src.name);
      a.href = src.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      nameTd.append(a);
    } else {
      nameTd.textContent = src.name;
    }
    tr.append(nameTd, el('td', src.publisher), el('td', src.vintage), el('td', src.licence));
    sBody.append(tr);
  }
  srcTbl.append(sHead, sBody);
  $('manifest-sources').replaceChildren(srcTbl);
}

/* ---- State & region switching ---- */
async function loadStateGeo(st) {
  if (state.stateGeos.has(st)) return state.stateGeos.get(st);
  const resp = await fetch(`./data/states/${encodeURIComponent(st)}.geojson`);
  if (!resp.ok) throw new Error(`Could not load geometry for ${st} (${resp.status}).`);
  const geo = await resp.json();
  state.stateGeos.set(st, geo);
  return geo;
}

function resetViewTransform() {
  state.view = {zoom: 1, panX: 0, panY: 0};
}

function updateSourceNote() {
  const elNote = $('source-note');
  if (!elNote) return;
  if (isGhcnh()) {
    const g = state.manifest?.compute?.ghcnh;
    elNote.textContent = g
      ? `${fmtInt(g.qualifyingStations)} US+PR ASOS/AWOS airport stations (FM15 METAR, FMH-1 water-reference dew point, measured station pressure). Median ZCTA distance ${fmt1(g.distanceStatsKm?.p50)} km.`
      : 'Real 2 m NOAA surface station observations with surveyed elevations and measured station pressure.';
  } else {
    elNote.textContent = `${fmtInt(Object.keys(state.grid?.cells || {}).length)} native 0.5° × 0.625° (~55 km) MERRA-2 grid cells. Continuous coverage over remote terrain; cell elevation can diverge from valley floor.`;
  }
}

function updateStageHeader() {
  const isAll = state.region === 'ALL';
  $('back-overview').hidden = isAll;
  $('state-select').value = state.region;
  const ds = activeDataset();
  if (isAll) {
    if (isGhcnh()) {
      $('stage-resolution').textContent = 'NOAA NCEI GHCNh ground stations';
      $('stage-subtitle').textContent = `${fmtInt(Object.keys(state.stations.stations).length)} stations · 3,221 counties · ${ds.crops[state.crop].label}`;
    } else {
      $('stage-resolution').textContent = 'Native 0.5° × 0.625° MERRA-2 grid';
      $('stage-subtitle').textContent = `${fmtInt(Object.keys(state.grid.cells).length)} cells · ${ds.crops[state.crop].label}`;
    }
  } else {
    const count = (state.zctasByState.get(state.region) || []).length;
    $('stage-resolution').textContent = `2020 ZCTA5 · ${STATE_NAMES[state.region] || state.region}`;
    $('stage-subtitle').textContent = `${fmtInt(count)} ZCTAs · ${isGhcnh() ? 'NOAA GHCNh stations' : 'MERRA-2 grid'} · ${ds.crops[state.crop].label}`;
  }
  for (const btn of $('quick-regions').querySelectorAll('button')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.region === state.region));
  }
}

async function selectRegion(region, {keepSelection = false} = {}) {
  const loading = $('map-loading');
  if (region !== 'ALL') {
    loading.textContent = `Loading ${STATE_NAMES[region] || region} ZCTA5 boundaries...`;
    loading.hidden = false;
    try {
      await loadStateGeo(region);
    } finally {
      loading.hidden = true;
    }
  }
  state.region = region;
  if (!keepSelection) {
    state.selectedZip = null;
    state.selectedCellId = null;
    state.selectedStationId = null;
    state.selectedCounty = null;
  }
  state.hoveredItem = null;
  $('map-tooltip').hidden = true;
  resetViewTransform();
  updateStageHeader();
  renderLegend();
  renderMap();
  renderInspector();
}

async function locateZipCode(rawInput) {
  const status = $('zip-search-status');
  status.className = 'search-status';
  const code = String(rawInput ?? '').trim();
  if (!/^\d{5}$/.test(code)) {
    status.className = 'search-status error';
    status.textContent = 'Enter a 5-digit US ZIP code (leading zeros preserved).';
    return;
  }
  const rec = state.zctaByCode.get(code);
  if (!rec) {
    status.className = 'search-status error';
    status.textContent = state.manifest.scope === 'prototype'
      ? `ZIP ${code} is outside the ${state.manifest.states.join(' + ')} prototype dataset.`
      : `ZIP ${code} is not a 2020 Census ZCTA5 polygon.`;
    return;
  }
  $('zip-search').value = code;
  status.textContent = `Located ${code} (${rec.city ? `${rec.city}, ` : ''}${rec.state}).`;
  state.selectedZip = code;
  state.selectedCellId = rec.gridId;
  state.selectedStationId = rec.stationId || null;
  state.selectedCounty = null;
  if (state.region !== rec.state) {
    await selectRegion(rec.state, {keepSelection: true});
  } else {
    renderMap();
    renderInspector();
  }
}

/* ---- Exports (CSV & GeoJSON) ---- */
function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], {type: mimeType});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function downloadCsv() {
  const zctas = state.region === 'ALL' ? [...state.zctaByCode.values()] : (state.zctasByState.get(state.region) || []);
  const groundMode = isGhcnh();
  const header = groundMode
    ? [
        'zcta', 'state', 'city', 'lat', 'lon', 'timezone', 'coord_source',
        'station_id', 'icao', 'iem_station', 'station_name', 'station_elev_m', 'station_dist_km',
        'station_valid_pct', 'station_obs_pressure_pct', 'crop',
        'siting_class', 'siting_label',
        'cooling_demand_h', 'pad_effective_h', 'pad_marginal_h', 'pad_ineffective_h',
        'pad_temp_fail_h', 'pad_moist_fail_h', 'passive_vent_h', 'heating_h',
        'cooling_degree_h', 'wet_bulb_gt20_h',
        'design_db_04_c', 'coincident_wb_04_c', 'design_wb_04_c',
        'pi_slope_h_per_yr', 'pi_2035_proj_h', 'pi_2035_ci90_h', 'pi_2035_pi90_h',
        'class_2025_ols', 'class_2035_ols', 'trend_flagged_2035',
      ]
    : [
        'zcta', 'state', 'city', 'lat', 'lon', 'timezone', 'coord_source',
        'grid_id', 'grid_lat', 'grid_lon', 'grid_dist_km', 'crop',
        'siting_class', 'siting_label',
        'cooling_demand_h', 'pad_effective_h', 'pad_marginal_h', 'pad_ineffective_h',
        'pad_temp_fail_h', 'pad_moist_fail_h', 'passive_vent_h', 'heating_h',
        'cooling_degree_h', 'wet_bulb_gt20_h',
        'design_db_04_c', 'coincident_wb_04_c', 'design_wb_04_c',
        'pi_slope_h_per_yr', 'pi_2035_proj_h', 'pi_2035_ci90_h', 'pi_2035_pi90_h',
        'class_2025_ols', 'class_2035_ols', 'trend_flagged_2035',
      ];
  const lines = [header.join(',')];
  for (const z of zctas) {
    const obj = recordForZcta(z);
    if (!obj) continue;
    const c = obj[state.crop];
    const cls = SITING_CLASS_BY_ID[c.cls];
    const prefix = groundMode
      ? [z.zcta, z.state, z.city, z.lat, z.lon, z.tz, z.coordSource, obj.id, obj.icao, obj.iem, obj.name, obj.elevM, z.stationDistKm, obj.validPct, obj.obsPPct, state.crop]
      : [z.zcta, z.state, z.city, z.lat, z.lon, z.tz, z.coordSource, obj.id, obj.lat, obj.lon, z.gridDistKm, state.crop];
    lines.push([
      ...prefix,
      c.cls, cls.label,
      c.med.cd, c.med.pe, c.med.pm, c.med.pi,
      c.med.tf, c.med.mf, c.med.pv, c.med.heat,
      c.med.cdh, c.med.wb20,
      c.ex.db04, c.ex.wbAtDb04, c.ex.wb04,
      c.tr.pi?.slope, c.tr.pi?.p35, c.tr.pi?.ci90, c.tr.pi?.pi90,
      c.cls2025, c.cls2035, c.shift2035,
    ].map(csvCell).join(','));
  }
  const tag = state.region === 'ALL' ? state.manifest.scope : state.region.toLowerCase();
  triggerDownload(`us-greenhouse-cooling-siting-${state.source}-${tag}-${state.crop}.csv`, lines.join('\n') + '\n', 'text/csv;charset=utf-8');
}

function downloadGeojson() {
  const groundMode = isGhcnh();
  if (state.region !== 'ALL' && state.stateGeos.has(state.region)) {
    const base = state.stateGeos.get(state.region);
    const enriched = {
      type: 'FeatureCollection',
      metadata: {
        product: 'US Greenhouse Cooling Siting Map',
        weatherSource: groundMode ? 'NOAA NCEI GHCNh surface stations' : 'NASA POWER MERRA-2 reanalysis',
        modelVersion: MODEL_VERSION,
        crop: state.crop,
        state: state.region,
        trendDisclaimer: 'Linear trend extrapolation from 2016-2025 observations/reanalysis, not a climate model.',
      },
      features: base.features.map(f => {
        const z = state.zctaByCode.get(f.properties.z);
        const obj = recordForZcta(z) || state.grid.cells[f.properties.g];
        const c = obj[state.crop];
        return {
          type: 'Feature',
          properties: {
            zcta: f.properties.z,
            state: z?.state || state.region,
            city: z?.city || '',
            ...(groundMode
              ? {stationId: obj.id, icao: obj.icao, stationElevM: obj.elevM, stationDistKm: z?.stationDistKm ?? null}
              : {gridId: obj.id, gridLat: obj.lat, gridLon: obj.lon, gridDistKm: z?.gridDistKm ?? null}),
            sitingClass: c.cls,
            sitingLabel: SITING_CLASS_BY_ID[c.cls]?.label,
            padEffectiveHours: c.med.pe,
            padMarginalHours: c.med.pm,
            padIneffectiveHours: c.med.pi,
            coolingDemandHours: c.med.cd,
            highWetBulbHours: c.med.wb20,
            piSlopePerYr: c.tr.pi?.slope ?? null,
            trendFlagged2035: c.shift2035,
          },
          geometry: f.geometry,
        };
      }),
    };
    triggerDownload(
      `us-greenhouse-cooling-siting-${state.source}-${state.region.toLowerCase()}-${state.crop}.geojson`,
      JSON.stringify(enriched),
      'application/geo+json;charset=utf-8'
    );
    return;
  }

  if (groundMode) {
    const stationsFc = {
      type: 'FeatureCollection',
      metadata: {
        product: 'US Greenhouse Cooling Siting Map (NOAA NCEI GHCNh ground stations)',
        modelVersion: MODEL_VERSION,
        crop: state.crop,
        scope: state.manifest.scope,
        trendDisclaimer: 'Linear trend extrapolation from 2016-2025 surface station observations, not a climate model.',
      },
      features: Object.values(state.stations.stations).map(st => {
        const c = st[state.crop];
        return {
          type: 'Feature',
          properties: {
            stationId: st.id,
            icao: st.icao,
            iemStation: st.iem,
            name: st.name,
            state: st.state,
            elevM: st.elevM,
            timezone: st.tz,
            validPct: st.validPct,
            obsPressurePct: st.obsPPct,
            zctaCount: st.zctaCount,
            sitingClass: c.cls,
            sitingLabel: SITING_CLASS_BY_ID[c.cls]?.label,
            padEffectiveHours: c.med.pe,
            padMarginalHours: c.med.pm,
            padIneffectiveHours: c.med.pi,
            coolingDemandHours: c.med.cd,
            highWetBulbHours: c.med.wb20,
            piSlopePerYr: c.tr.pi?.slope ?? null,
            trendFlagged2035: c.shift2035,
          },
          geometry: {type: 'Point', coordinates: [st.lon, st.lat]},
        };
      }),
    };
    triggerDownload(
      `us-greenhouse-cooling-siting-stations-${state.manifest.scope}-${state.crop}.geojson`,
      JSON.stringify(stationsFc),
      'application/geo+json;charset=utf-8'
    );
    return;
  }

  const cellsFc = {
    type: 'FeatureCollection',
    metadata: {
      product: 'US Greenhouse Cooling Siting Map (native MERRA-2 grid)',
      modelVersion: MODEL_VERSION,
      crop: state.crop,
      scope: state.manifest.scope,
      trendDisclaimer: 'Linear trend extrapolation from 2016-2025 reanalysis, not a climate model.',
    },
    features: Object.values(state.grid.cells).map(cell => {
      const c = cell[state.crop];
      return {
        type: 'Feature',
        properties: {
          gridId: cell.id,
          gridLat: cell.lat,
          gridLon: cell.lon,
          timezone: cell.tz,
          states: cell.states,
          zctaCount: cell.zctaCount,
          sitingClass: c.cls,
          sitingLabel: SITING_CLASS_BY_ID[c.cls]?.label,
          padEffectiveHours: c.med.pe,
          padMarginalHours: c.med.pm,
          padIneffectiveHours: c.med.pi,
          coolingDemandHours: c.med.cd,
          highWetBulbHours: c.med.wb20,
          piSlopePerYr: c.tr.pi?.slope ?? null,
          trendFlagged2035: c.shift2035,
        },
        geometry: {type: 'Polygon', coordinates: cellPolygonCoords(cell.lat, cell.lon)[0]},
      };
    }),
  };
  triggerDownload(
    `us-greenhouse-cooling-siting-grid-${state.manifest.scope}-${state.crop}.geojson`,
    JSON.stringify(cellsFc),
    'application/geo+json;charset=utf-8'
  );
}

/* ---- Pointer / Tooltip / Zoom interaction ---- */
function findHitAt(mx, my) {
  // Check station pins first so users can hover/click ground instruments directly
  let bestStation = null;
  let bestDist = Infinity;
  for (const item of state.stationHitItems) {
    const d = Math.hypot(mx - item.sx, my - item.sy);
    if (d <= item.r && d < bestDist) {
      bestDist = d;
      bestStation = item;
    }
  }
  if (bestStation) return bestStation;

  for (let i = state.hitItems.length - 1; i >= 0; i--) {
    const item = state.hitItems[i];
    for (const sp of item.polys) {
      if (pointInScreenPoly(mx, my, sp)) return item;
    }
  }
  if (state.region === 'ALL') {
    for (let i = state.stateHitItems.length - 1; i >= 0; i--) {
      const item = state.stateHitItems[i];
      for (const sp of item.polys) {
        if (pointInScreenPoly(mx, my, sp)) return item;
      }
    }
  }
  return null;
}

function updateTooltip(hit, mx, my) {
  const tip = $('map-tooltip');
  if (!hit) {
    tip.hidden = true;
    return;
  }
  tip.replaceChildren();
  if (hit.kind === 'station') {
    const st = hit.station;
    const c = st[state.crop];
    const cls = SITING_CLASS_BY_ID[c.cls];
    tip.append(
      el('div', `${st.icao} · ${st.name} (${st.state})`, 'tt-title'),
      el('div', `${cls.label} · Elev ${fmtInt(st.elevM)} m · ${fmt1(st.validPct)}% valid`, 'tt-meta'),
      el('div', `PE ${fmt1(c.med.pe)} h · PI ${fmt1(c.med.pi)} h · 0.4% WB ${fmt1(c.ex.wb04)} °C`, 'tt-meta')
    );
  } else if (hit.kind === 'county') {
    const st = hit.station;
    const c = st[state.crop];
    const cls = SITING_CLASS_BY_ID[c.cls];
    tip.append(
      el('div', `${hit.county.n}, ${hit.county.st}`, 'tt-title'),
      el('div', `${cls.label} (via ${st.icao}, ${fmt1(hit.county.d)} km)`, 'tt-meta'),
      el('div', `PE ${fmt1(c.med.pe)} h · PI ${fmt1(c.med.pi)} h · Elev ${fmtInt(st.elevM)} m`, 'tt-meta')
    );
  } else if (hit.kind === 'zcta') {
    const rec = state.zctaByCode.get(hit.id);
    const c = hit.dataObj?.[state.crop];
    const cls = c ? SITING_CLASS_BY_ID[c.cls] : null;
    const cityStr = rec?.city ? `${rec.city}, ${rec.state}` : (rec?.state || state.region);
    const srcNote = isGhcnh() && hit.dataObj ? ` · ${hit.dataObj.icao} (${fmt1(rec?.stationDistKm)} km)` : '';
    tip.append(
      el('div', `ZIP ${hit.id} · ${cityStr}`, 'tt-title'),
      el('div', (cls ? cls.label : 'No data') + srcNote, 'tt-meta'),
      el('div', c ? `PE ${fmt1(c.med.pe)} h · PI ${fmt1(c.med.pi)} h · Twb>20: ${fmt1(c.med.wb20)} h` : '', 'tt-meta')
    );
  } else if (hit.kind === 'cell') {
    const c = hit.cell[state.crop];
    const cls = SITING_CLASS_BY_ID[c.cls];
    tip.append(
      el('div', `MERRA-2 ${hit.cell.lat}°N, ${hit.cell.lon}°E (${hit.cell.states.join('/')})`, 'tt-title'),
      el('div', `${cls.label} · ${fmtInt(hit.cell.zctaCount)} ZCTAs`, 'tt-meta'),
      el('div', `PE ${fmt1(c.med.pe)} h · PI ${fmt1(c.med.pi)} h · Slope ${fmtSigned1(c.tr.pi?.slope)} h/yr`, 'tt-meta')
    );
  } else if (hit.kind === 'state') {
    tip.append(
      el('div', `${hit.name} (${hit.st})`, 'tt-title'),
      el('div', hit.loaded ? 'Click to open 2020 ZCTA5 map' : `Not loaded in ${state.manifest.scope} dataset`, 'tt-meta')
    );
  }
  tip.hidden = false;
  const pad = 14;
  const left = mx + pad + tip.offsetWidth > state.canvasWidth ? Math.max(8, mx - tip.offsetWidth - pad) : mx + pad;
  const top = my + pad + tip.offsetHeight > state.canvasHeight ? Math.max(8, my - tip.offsetHeight - pad) : my + pad;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function zoomAround(factor, cx, cy) {
  const prevZoom = state.view.zoom;
  const nextZoom = Math.max(1, Math.min(18, prevZoom * factor));
  if (nextZoom === prevZoom) return;
  const ratio = nextZoom / prevZoom;
  state.view.panX = cx - (cx - state.view.panX) * ratio;
  state.view.panY = cy - (cy - state.view.panY) * ratio;
  state.view.zoom = nextZoom;
  renderMap();
}

function bindCanvasEvents() {
  const canvas = $('map-canvas');

  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    state.dragging = true;
    state.dragMoved = false;
    state.dragStart = {x: e.clientX, y: e.clientY, panX: state.view.panX, panY: state.view.panY};
    canvas.classList.add('dragging');
  });

  canvas.addEventListener('pointermove', e => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (state.dragging) {
      const dx = e.clientX - state.dragStart.x;
      const dy = e.clientY - state.dragStart.y;
      if (Math.hypot(dx, dy) > 4) state.dragMoved = true;
      state.view.panX = state.dragStart.panX + dx;
      state.view.panY = state.dragStart.panY + dy;
      $('map-tooltip').hidden = true;
      renderMap();
      return;
    }

    const hit = findHitAt(mx, my);
    const prevKey = state.hoveredItem ? `${state.hoveredItem.kind}:${state.hoveredItem.id || state.hoveredItem.st}` : null;
    const nextKey = hit ? `${hit.kind}:${hit.id || hit.st}` : null;
    state.hoveredItem = hit;
    canvas.classList.toggle('interactive', Boolean(hit && (hit.kind !== 'state' || hit.loaded)));
    updateTooltip(hit, mx, my);
    if (prevKey !== nextKey && hit?.kind !== 'state') renderMap();
  });

  canvas.addEventListener('pointerup', e => {
    if (!state.dragging) return;
    state.dragging = false;
    canvas.classList.remove('dragging');
    if (state.dragMoved) return;

    const rect = canvas.getBoundingClientRect();
    const hit = findHitAt(e.clientX - rect.left, e.clientY - rect.top);
    if (!hit) return;

    if (hit.kind === 'station') {
      state.selectedStationId = hit.id;
      state.selectedZip = null;
      state.selectedCounty = null;
      renderMap();
      renderInspector();
    } else if (hit.kind === 'county') {
      state.selectedCounty = hit.county;
      state.selectedStationId = hit.station.id;
      state.selectedZip = null;
      renderMap();
      renderInspector();
    } else if (hit.kind === 'zcta') {
      state.selectedZip = hit.id;
      state.selectedCellId = hit.gridId;
      state.selectedStationId = hit.stationId;
      state.selectedCounty = null;
      renderMap();
      renderInspector();
    } else if (hit.kind === 'cell') {
      state.selectedCellId = hit.id;
      state.selectedZip = null;
      state.selectedCounty = null;
      renderMap();
      renderInspector();
    } else if (hit.kind === 'state' && hit.loaded) {
      selectRegion(hit.st);
    }
  });

  canvas.addEventListener('dblclick', e => {
    if (state.region !== 'ALL') return;
    const rect = canvas.getBoundingClientRect();
    const hit = findHitAt(e.clientX - rect.left, e.clientY - rect.top);
    if (hit?.kind === 'county' && hit.county.st) {
      selectRegion(hit.county.st);
    } else if (hit?.kind === 'station' && hit.station.state) {
      selectRegion(hit.station.state);
    } else if (hit?.kind === 'cell' && hit.cell.states.length) {
      selectRegion(hit.cell.states[0]);
    } else if (hit?.kind === 'state' && hit.loaded) {
      selectRegion(hit.st);
    }
  });

  canvas.addEventListener('pointerleave', () => {
    if (state.dragging) return;
    state.hoveredItem = null;
    $('map-tooltip').hidden = true;
    renderMap();
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.28 : 1 / 1.28;
    zoomAround(factor, e.clientX - rect.left, e.clientY - rect.top);
  }, {passive: false});

  canvas.addEventListener('keydown', e => {
    if (e.key === '+' || e.key === '=') zoomAround(1.3, state.canvasWidth / 2, state.canvasHeight / 2);
    else if (e.key === '-') zoomAround(1 / 1.3, state.canvasWidth / 2, state.canvasHeight / 2);
    else if (e.key === '0') { resetViewTransform(); renderMap(); }
  });
}

/* ---- Controls & Theme ---- */
function updateCropNote() {
  const c = activeDataset()?.crops?.[state.crop];
  if (!c) return;
  const dpSens = state.validation?.ghcnh?.tomatoDewPointSensitivity;
  $('crop-note').textContent = state.crop === 'tomato'
    ? `Day ${c.dayTargetC} °C / night ${c.nightTargetC} °C (±${c.tempToleranceC} °C), VPD ${c.vpdMin}-${c.vpdMax} kPa, max dew point ${c.maxDewPointC} °C (matches ${c.nightTargetC} °C night floor with ~1.5 °C transpiration buffer${dpSens ? `; raising to ${dpSens.vpdEquivalentMaxDewPointC} °C flips ${fmt1(dpSens.zctasFlippedPct)}% of ZCTAs` : ''}).`
    : `Day ${c.dayTargetC} °C / night ${c.nightTargetC} °C (±${c.tempToleranceC} °C), VPD ${c.vpdMin}-${c.vpdMax} kPa, max dew point ${c.maxDewPointC} °C, 80% pad effectiveness, 2.8 °C pad margin.`;
}

function setTheme(theme) {
  state.theme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = state.theme;
  $('theme-toggle').textContent = state.theme === 'light' ? 'Instrument dark' : 'Archive light';
  $('brand-logo').src = new URL(`../assets/logo-${state.theme === 'light' ? 'black' : 'white'}.png`, import.meta.url).href;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = state.theme === 'light' ? '#F3F0ED' : '#0D1A0D';
  renderLegend();
  renderMap();
  renderInspector();
}

function setSource(src) {
  state.source = src === 'nasa' || !state.stations ? 'nasa' : 'ghcnh';
  for (const b of $('source-toggle').querySelectorAll('button[data-source]')) {
    b.setAttribute('aria-pressed', String(b.dataset.source === state.source));
  }
  state.filterClass = null;
  if (!state.selectedZip) {
    state.selectedCellId = null;
    state.selectedStationId = null;
    state.selectedCounty = null;
  }
  updateSourceNote();
  updateCropNote();
  updateStageHeader();
  renderLegend();
  renderMap();
  renderInspector();
  renderValidationSection();
}

function bindControls() {
  $('theme-toggle').addEventListener('click', () => {
    setTheme(state.theme === 'light' ? 'dark' : 'light');
  });

  for (const btn of $('source-toggle').querySelectorAll('button[data-source]')) {
    btn.addEventListener('click', () => setSource(btn.dataset.source));
  }

  for (const btn of $('crop-toggle').querySelectorAll('button[data-crop]')) {
    btn.addEventListener('click', () => {
      state.crop = btn.dataset.crop;
      for (const b of $('crop-toggle').querySelectorAll('button[data-crop]')) {
        b.setAttribute('aria-pressed', String(b.dataset.crop === state.crop));
      }
      updateCropNote();
      updateStageHeader();
      renderLegend();
      renderMap();
      renderInspector();
      renderValidationSection();
    });
  }

  $('layer-select').addEventListener('change', () => {
    state.layer = $('layer-select').value;
    state.filterClass = null;
    renderLegend();
    renderMap();
  });

  $('state-select').addEventListener('change', () => {
    selectRegion($('state-select').value);
  });

  $('back-overview').addEventListener('click', () => selectRegion('ALL'));
  $('zoom-in').addEventListener('click', () => zoomAround(1.35, state.canvasWidth / 2, state.canvasHeight / 2));
  $('zoom-out').addEventListener('click', () => zoomAround(1 / 1.35, state.canvasWidth / 2, state.canvasHeight / 2));
  $('zoom-reset').addEventListener('click', () => { resetViewTransform(); renderMap(); });

  $('zip-search-form').addEventListener('submit', e => {
    e.preventDefault();
    locateZipCode($('zip-search').value);
  });

  $('download-csv').addEventListener('click', downloadCsv);
  $('download-geojson').addEventListener('click', downloadGeojson);

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeCanvas();
      renderMap();
    }, 80);
  });
}

/* ---- Boot ---- */
async function init() {
  resizeCanvas();
  bindCanvasEvents();
  bindControls();

  const fetchJsonOptional = url =>
    fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);

  const [manifest, grid, zctaIndex, validation, usStatesGeo, stations, usCountiesGeo] = await Promise.all([
    fetch('./data/manifest.json').then(r => { if (!r.ok) throw new Error('Missing map/data/manifest.json'); return r.json(); }),
    fetch('./data/grid-national.json').then(r => { if (!r.ok) throw new Error('Missing map/data/grid-national.json'); return r.json(); }),
    fetch('./data/zcta-index.json').then(r => { if (!r.ok) throw new Error('Missing map/data/zcta-index.json'); return r.json(); }),
    fetch('./data/validation.json').then(r => { if (!r.ok) throw new Error('Missing map/data/validation.json'); return r.json(); }),
    fetch('./data/us-states.geojson').then(r => { if (!r.ok) throw new Error('Missing map/data/us-states.geojson'); return r.json(); }),
    fetchJsonOptional('./data/stations-national.json'),
    fetchJsonOptional('./data/us-counties.geojson'),
  ]);

  state.manifest = manifest;
  state.grid = grid;
  state.zctaIndex = zctaIndex;
  state.validation = validation;
  state.usStatesGeo = usStatesGeo;
  state.stations = stations;
  state.usCountiesGeo = usCountiesGeo;
  state.source = stations ? (manifest.defaultSource || 'ghcnh') : 'nasa';

  if (!stations) {
    $('src-ghcnh').disabled = true;
    $('src-ghcnh').setAttribute('aria-pressed', 'false');
    $('src-nasa').setAttribute('aria-pressed', 'true');
  }

  // Unpack compact columnar ZCTA index preserving leading-zero 5-digit strings
  const cols = zctaIndex.columns;
  const sidIdx = cols.indexOf('stationId');
  const sdistIdx = cols.indexOf('stationDistKm');
  for (const row of zctaIndex.rows) {
    const rec = {
      zcta: String(row[0]).padStart(5, '0'),
      state: row[1],
      city: row[2],
      lat: row[3],
      lon: row[4],
      tz: zctaIndex.timezones[row[5]],
      gridId: row[6],
      gridDistKm: row[7],
      coordSource: zctaIndex.coordSources[row[8]],
      stationId: sidIdx !== -1 ? row[sidIdx] : null,
      stationDistKm: sdistIdx !== -1 ? row[sdistIdx] : null,
    };
    state.zctaByCode.set(rec.zcta, rec);
    if (!state.zctasByState.has(rec.state)) state.zctasByState.set(rec.state, []);
    state.zctasByState.get(rec.state).push(rec);
    if (!state.zctasByCell.has(rec.gridId)) state.zctasByCell.set(rec.gridId, []);
    state.zctasByCell.get(rec.gridId).push(rec);
    if (rec.stationId) {
      if (!state.zctasByStation.has(rec.stationId)) state.zctasByStation.set(rec.stationId, []);
      state.zctasByStation.get(rec.stationId).push(rec);
    }
  }

  const isProto = manifest.scope !== 'national';
  $('scope-badge').textContent = isProto
    ? `Prototype: ${manifest.states.join(' + ')}`
    : `National: ${manifest.states.length} states & territories`;
  const gCount = stations ? Object.keys(stations.stations).length : 0;
  $('scope-summary').textContent = stations
    ? `${fmtInt(manifest.compute.totalZctas)} ZCTAs · ${fmtInt(gCount)} NOAA GHCNh ground stations + ${fmtInt(manifest.compute.uniqueCells)} MERRA-2 cells · 2016-2025 + 2035 OLS`
    : `${fmtInt(manifest.compute.totalZctas)} ZCTAs · ${fmtInt(manifest.compute.uniqueCells)} MERRA-2 cells · 2016-2025 + 2035 OLS · Model ${manifest.modelVersion}`;

  const stateSelect = $('state-select');
  for (const st of manifest.states) {
    const count = (state.zctasByState.get(st) || []).length;
    const opt = el('option', `${STATE_NAMES[st] || st} (${st}) · ${fmtInt(count)} ZCTAs`);
    opt.value = st;
    stateSelect.append(opt);
  }

  const quick = $('quick-regions');
  const pillRegions = isProto ? ['ALL', ...manifest.states] : ['ALL', 'CO', 'CA', 'AZ', 'FL', 'TX', 'WA'].filter(r => r === 'ALL' || manifest.states.includes(r));
  for (const reg of pillRegions) {
    const label = reg === 'ALL' ? 'US Overview' : `${STATE_NAMES[reg] || reg} (ZCTAs)`;
    const btn = el('button', label);
    btn.type = 'button';
    btn.dataset.region = reg;
    btn.setAttribute('aria-pressed', String(reg === 'ALL'));
    btn.addEventListener('click', () => selectRegion(reg));
    quick.append(btn);
  }

  $('map-loading').hidden = true;
  for (const b of $('source-toggle').querySelectorAll('button[data-source]')) {
    b.setAttribute('aria-pressed', String(b.dataset.source === state.source));
  }
  updateSourceNote();
  updateCropNote();
  updateStageHeader();
  renderLegend();
  renderMap();
  renderInspector();
  renderValidationSection();

  // Optional direct query parameter (?zip=XXXXX, ?state=CO, ?source=nasa|ghcnh)
  const params = new URLSearchParams(window.location.search);
  const qSource = (params.get('source') || '').trim().toLowerCase();
  if (qSource === 'nasa' || qSource === 'ghcnh') setSource(qSource);
  const qZip = (params.get('zip') || '').trim();
  const qState = (params.get('state') || '').trim().toUpperCase();
  if (/^\d{5}$/.test(qZip) && state.zctaByCode.has(qZip)) {
    await locateZipCode(qZip);
  } else if (qState && manifest.states.includes(qState)) {
    await selectRegion(qState);
  }
}

init().catch(err => {
  $('map-loading').hidden = false;
  $('map-loading').textContent = `Map failed to load: ${err.message}. Serve this repository over HTTP.`;
});
