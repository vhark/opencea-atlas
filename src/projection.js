/* Pure-JS Albers Equal-Area Conic projection & canvas geometry helpers
 * shared across OpenCEA Atlas explorers (zero runtime dependencies). */

const DEG = Math.PI / 180;

export const STATE_NAMES = Object.freeze({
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
});

export function makeAlbers(lat1Deg, lat2Deg, lon0Deg, lat0Deg, wrapAntimeridian = false) {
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

export const PROJ_CONUS = makeAlbers(29.5, 45.5, -96, 37.5, false);
export const PROJ_AK = makeAlbers(55, 65, -154, 50, true);
export const PROJ_HI = makeAlbers(8, 18, -157, 13, false);
export const PROJ_PR = makeAlbers(17.5, 19, -66.5, 18.2, false);

export function zoneForState(st) {
  if (st === 'AK') return 'AK';
  if (st === 'HI') return 'HI';
  if (st === 'PR') return 'PR';
  return 'CONUS';
}

export function projForState(st) {
  if (st === 'AK') return PROJ_AK;
  if (st === 'HI') return PROJ_HI;
  if (st === 'PR') return PROJ_PR;
  return PROJ_CONUS;
}

export function geoRings(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

export function computeProjBounds(features, projector) {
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
  return { minX, maxX, minY, maxY };
}

export function fitToBox(bounds, boxX, boxY, boxW, boxH, padFrac = 0.05) {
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

export function projectPoint(lon, lat, projector, toScreen, view) {
  const [px, py] = projector(lon, lat);
  const [sx0, sy0] = toScreen(px, py);
  return [sx0 * view.zoom + view.panX, sy0 * view.zoom + view.panY];
}

export function projectPoly(polyCoords, projector, toScreen, view) {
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
  return { rings, bbox: [minX, minY, maxX, maxY] };
}

export function tracePoly(ctx, sp) {
  for (const ring of sp.rings) {
    if (!ring.length) continue;
    ctx.moveTo(ring[0][0], ring[0][1]);
    for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i][0], ring[i][1]);
    ctx.closePath();
  }
}

export function pointInRing(px, py, ring) {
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

export function pointInPoly(px, py, sp) {
  const [x0, y0, x1, y1] = sp.bbox;
  if (px < x0 || px > x1 || py < y0 || py > y1) return false;
  if (!sp.rings.length || !pointInRing(px, py, sp.rings[0])) return false;
  for (let h = 1; h < sp.rings.length; h++) {
    if (pointInRing(px, py, sp.rings[h])) return false;
  }
  return true;
}

export function buildNationalZones(usStatesGeo, W, H, includePr = true) {
  const conusStates = usStatesGeo.features.filter((f) => zoneForState(f.properties.st) === 'CONUS');
  const akStates = usStatesGeo.features.filter((f) => f.properties.st === 'AK');
  const hiStates = usStatesGeo.features.filter((f) => f.properties.st === 'HI');
  const prStates = includePr ? usStatesGeo.features.filter((f) => f.properties.st === 'PR') : [];

  const mainH = H * 0.80;
  const zones = {
    CONUS: {
      proj: PROJ_CONUS,
      toScreen: fitToBox(computeProjBounds(conusStates, PROJ_CONUS), 0, 0, W, mainH, 0.04),
      box: null,
    },
  };

  const insetY = H * 0.815;
  const insetH = H * 0.17;
  const startX = 12;
  const gap = 10;
  const akW = W * 0.28;
  const hiW = W * 0.22;
  const prW = W * 0.19;

  if (akStates.length) {
    zones.AK = {
      proj: PROJ_AK,
      toScreen: fitToBox(computeProjBounds(akStates, PROJ_AK), startX, insetY, akW, insetH, 0.08),
      box: { x: startX, y: insetY, w: akW, h: insetH, label: 'AK' },
    };
  }
  if (hiStates.length) {
    const x = startX + akW + gap;
    zones.HI = {
      proj: PROJ_HI,
      toScreen: fitToBox(computeProjBounds(hiStates, PROJ_HI), x, insetY, hiW, insetH, 0.1),
      box: { x, y: insetY, w: hiW, h: insetH, label: 'HI' },
    };
  }
  if (prStates.length) {
    const x = W - prW - 12;
    zones.PR = {
      proj: PROJ_PR,
      toScreen: fitToBox(computeProjBounds(prStates, PROJ_PR), x, insetY, prW, insetH, 0.12),
      box: { x, y: insetY, w: prW, h: insetH, label: 'PR' },
    };
  }
  return zones;
}
