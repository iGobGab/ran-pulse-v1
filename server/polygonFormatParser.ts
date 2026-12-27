import type {
  GeoJsonPolygonFeature,
  LatLngPoint,
  ManagedPolygon,
  PolygonSourceFormat,
} from '../shared/types.ts';

export interface ParsedPolygonInput {
  name: string;
  polygon: LatLngPoint[];
  attributes: Record<string, string>;
  geoJsonFeature: GeoJsonPolygonFeature;
}

/**
 * Converts Thailand UTM Zone 47N (EPSG:32647) meters to WGS84 lat/lng
 * when GIS files store projected coordinates instead of degrees.
 */
function normalizeCoordToWgs84(x: number, y: number): LatLngPoint | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (Math.abs(y) <= 90 && Math.abs(x) <= 180) {
    return { lat: y, lng: x };
  }
  // Check Thailand UTM Zone 47N / 48N range (Easting 150k..900k, Northing 500k..2500k)
  if (x >= 150000 && x <= 900000 && y >= 500000 && y <= 2500000) {
    const a = 6378137.0;
    const f = 1 / 298.257223563;
    const e2 = 2 * f - f * f;
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const k0 = 0.9996;
    const zone = 47;
    const lonOrigin = (zone - 1) * 6 - 180 + 3; // 99 deg E
    const xAdj = x - 500000.0;
    const m = y / k0;
    const mu = m / (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256));
    const phi1 =
      mu +
      ((3 * e1) / 2 - (27 * e1 * e1 * e1) / 32) * Math.sin(2 * mu) +
      ((21 * e1 * e1) / 16 - (55 * e1 * e1 * e1 * e1) / 32) * Math.sin(4 * mu) +
      ((151 * e1 * e1 * e1) / 96) * Math.sin(6 * mu);
    const sinPhi1 = Math.sin(phi1);
    const cosPhi1 = Math.cos(phi1);
    const tanPhi1 = Math.tan(phi1);
    const ep2 = e2 / (1 - e2);
    const n1 = a / Math.sqrt(1 - e2 * sinPhi1 * sinPhi1);
    const t1 = tanPhi1 * tanPhi1;
    const c1 = ep2 * cosPhi1 * cosPhi1;
    const r1 = (a * (1 - e2)) / Math.pow(1 - e2 * sinPhi1 * sinPhi1, 1.5);
    const d = xAdj / (n1 * k0);

    const latRad =
      phi1 -
      ((n1 * tanPhi1) / r1) *
        ((d * d) / 2 -
          ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * Math.pow(d, 4)) / 24 +
          ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1) * Math.pow(d, 6)) /
            720);
    const lngRad =
      (d -
        ((1 + 2 * t1 + c1) * Math.pow(d, 3)) / 6 +
        ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * ep2 + 24 * t1 * t1) * Math.pow(d, 5)) / 120) /
      cosPhi1;
    const lat = (latRad * 180) / Math.PI;
    const lng = lonOrigin + (lngRad * 180) / Math.PI;
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  }
  return null;
}

export function toGeoJsonPolygonFeature(
  polygon: LatLngPoint[],
  attributes: Record<string, string>
): GeoJsonPolygonFeature {
  const ring = polygon.map((p) => [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))]);
  if (ring.length >= 3) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([first[0], first[1]]);
    }
  }
  return {
    type: 'Feature',
    properties: { ...attributes },
    geometry: {
      type: 'Polygon',
      coordinates: [ring],
    },
  };
}

export function buildGeoJsonFeatureCollection(
  polygons: Array<{ polygon: LatLngPoint[]; attributes: Record<string, string>; name?: string; polygonId?: string }>
): { type: 'FeatureCollection'; features: GeoJsonPolygonFeature[] } {
  return {
    type: 'FeatureCollection',
    features: polygons.map((p) => {
      const props: Record<string, string> = {
        ...(p.polygonId ? { POLYGON_ID: p.polygonId } : {}),
        ...(p.name ? { NAME: p.name } : {}),
        ...p.attributes,
      };
      return toGeoJsonPolygonFeature(p.polygon, props);
    }),
  };
}

function simplifyLatLngRing(pts: LatLngPoint[], maxPts = 180): LatLngPoint[] {
  if (pts.length <= maxPts) return pts;
  const step = Math.ceil(pts.length / maxPts);
  const out: LatLngPoint[] = [];
  for (let i = 0; i < pts.length; i += step) {
    out.push(pts[i]);
  }
  return out.length >= 3 ? out : pts.slice(0, maxPts);
}

function pickFeatureName(attrs: Record<string, string>, fallback: string): string {
  return (
    attrs.ADM3_TH ||
    attrs.ADM2_TH ||
    attrs.ADM1_TH ||
    attrs.SUBDISTRICT ||
    attrs.TAMBON_T ||
    attrs.TAMBON_E ||
    attrs.DISTRICT ||
    attrs.AMPHOE_T ||
    attrs.PROVINCE ||
    attrs.PROV_NAM_T ||
    attrs.ADM3_EN ||
    attrs.ADM2_EN ||
    attrs.ADM1_EN ||
    attrs.NAME ||
    attrs.name ||
    attrs.Name ||
    attrs.ROUTE_NAME ||
    fallback
  );
}

// ============================================================================
// 1. GeoJSON Parser
// ============================================================================
function parseGeoJson(text: string, baseName: string): ParsedPolygonInput[] {
  const json = JSON.parse(text) as {
    type?: string;
    features?: Array<{
      properties?: Record<string, unknown>;
      geometry?: { type?: string; coordinates?: unknown };
    }>;
    geometry?: { type?: string; coordinates?: unknown };
    properties?: Record<string, unknown>;
  };

  const features =
    json.type === 'FeatureCollection' && Array.isArray(json.features)
      ? json.features
      : json.geometry
        ? [{ properties: json.properties || {}, geometry: json.geometry }]
        : [];

  const results: ParsedPolygonInput[] = [];
  for (let i = 0; i < features.length; i++) {
    const feat = features[i];
    const geom = feat.geometry;
    if (!geom) continue;

    const rings: number[][][] = [];
    if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
      const outer = (geom.coordinates as number[][][])[0];
      if (outer) rings.push(outer);
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      for (const polyCoords of geom.coordinates as number[][][][]) {
        if (polyCoords[0]) rings.push(polyCoords[0]);
      }
    }

    const attrs: Record<string, string> = {};
    if (feat.properties) {
      for (const [k, v] of Object.entries(feat.properties)) {
        if (v !== null && v !== undefined) attrs[k] = String(v).trim();
      }
    }

    for (let rIdx = 0; rIdx < rings.length; rIdx++) {
      const rawPts: LatLngPoint[] = rings[rIdx]
        .filter((c) => Array.isArray(c) && c.length >= 2)
        .map((c) => normalizeCoordToWgs84(Number(c[0]), Number(c[1])))
        .filter((pt): pt is LatLngPoint => pt !== null);
      if (rawPts.length < 3) continue;
      const pts = simplifyLatLngRing(rawPts);

      const name = pickFeatureName(
        attrs,
        rings.length > 1 ? `${baseName}_${i + 1}_${rIdx + 1}` : `${baseName}_${i + 1}`
      );
      results.push({
        name,
        polygon: pts,
        attributes: attrs,
        geoJsonFeature: toGeoJsonPolygonFeature(pts, { NAME: name, ...attrs }),
      });
    }
  }
  return results;
}

// ============================================================================
// 2. ESRI Shapefile (.shp + optional .dbf) Binary Parser
// ============================================================================
function parseDbfRecords(dbfBuffer: Buffer): Array<Record<string, string>> {
  if (dbfBuffer.length < 32) return [];
  const numRecords = dbfBuffer.readUInt32LE(4);
  const headerLength = dbfBuffer.readUInt16LE(8);
  const recordLength = dbfBuffer.readUInt16LE(10);

  const fields: Array<{ name: string; length: number }> = [];
  let offset = 32;
  while (offset + 32 <= headerLength && offset < dbfBuffer.length) {
    if (dbfBuffer[offset] === 0x0d) break;
    const rawName = dbfBuffer.subarray(offset, offset + 11).toString('utf8');
    const name = rawName.replace(/\0.*$/, '').trim();
    const length = dbfBuffer[offset + 16];
    if (name && length > 0) {
      fields.push({ name, length });
    }
    offset += 32;
  }

  const rows: Array<Record<string, string>> = [];
  let recOffset = headerLength;
  for (let r = 0; r < numRecords && recOffset + recordLength <= dbfBuffer.length; r++) {
    const deletedFlag = dbfBuffer[recOffset];
    let pos = recOffset + 1;
    const row: Record<string, string> = {};
    for (const f of fields) {
      const val = dbfBuffer.subarray(pos, pos + f.length).toString('utf8').trim();
      row[f.name] = val;
      pos += f.length;
    }
    if (deletedFlag !== 0x2a) {
      rows.push(row);
    } else {
      rows.push({});
    }
    recOffset += recordLength;
  }
  return rows;
}

function parseShapefile(
  shpBuffer: Buffer,
  baseName: string,
  dbfBuffer?: Buffer
): ParsedPolygonInput[] {
  if (shpBuffer.length < 100 || shpBuffer.readInt32BE(0) !== 9994) {
    throw new Error('ไฟล์ .shp ไม่ถูกต้อง (Invalid ESRI Shapefile header)');
  }
  const dbfRows = dbfBuffer ? parseDbfRecords(dbfBuffer) : [];
  const results: ParsedPolygonInput[] = [];

  let offset = 100;
  let recordIdx = 0;
  while (offset + 8 <= shpBuffer.length) {
    const contentLenWords = shpBuffer.readInt32BE(offset + 4);
    const contentBytes = contentLenWords * 2;
    const recStart = offset + 8;
    const recEnd = recStart + contentBytes;
    if (recEnd > shpBuffer.length) break;

    const shapeType = shpBuffer.readInt32LE(recStart);
    // 5 = Polygon, 15 = PolygonZ, 25 = PolygonM
    if (shapeType === 5 || shapeType === 15 || shapeType === 25) {
      const numParts = shpBuffer.readInt32LE(recStart + 36);
      const numPoints = shpBuffer.readInt32LE(recStart + 40);
      const partsOffset = recStart + 44;
      const pointsOffset = partsOffset + numParts * 4;

      if (numParts > 0 && numPoints >= 3 && pointsOffset + numPoints * 16 <= recEnd) {
        const partIndices: number[] = [];
        for (let p = 0; p < numParts; p++) {
          partIndices.push(shpBuffer.readInt32LE(partsOffset + p * 4));
        }

        const attrs = dbfRows[recordIdx] ? { ...dbfRows[recordIdx] } : {};
        for (let p = 0; p < numParts; p++) {
          const startPt = partIndices[p];
          const endPt = p + 1 < numParts ? partIndices[p + 1] : numPoints;
          const pts: LatLngPoint[] = [];
          for (let ptIdx = startPt; ptIdx < endPt; ptIdx++) {
            const x = shpBuffer.readDoubleLE(pointsOffset + ptIdx * 16);
            const y = shpBuffer.readDoubleLE(pointsOffset + ptIdx * 16 + 8);
            const pt = normalizeCoordToWgs84(x, y);
            if (pt) pts.push(pt);
          }
          if (pts.length >= 3) {
            const simplifiedPts = simplifyLatLngRing(pts);
            const name = pickFeatureName(
              attrs,
              numParts > 1 ? `${baseName}_${recordIdx + 1}_${p + 1}` : `${baseName}_${recordIdx + 1}`
            );
            results.push({
              name,
              polygon: simplifiedPts,
              attributes: attrs,
              geoJsonFeature: toGeoJsonPolygonFeature(simplifiedPts, { NAME: name, ...attrs }),
            });
          }
        }
      }
    }

    offset = recEnd;
    recordIdx += 1;
  }

  return results;
}

// ============================================================================
// 3. MapInfo MIF / TAB Parser
// ============================================================================
function parseMapInfoMifOrTab(
  text: string,
  baseName: string,
  format: 'TAB' | 'MIF',
  companionMidText?: string
): ParsedPolygonInput[] {
  if (format === 'TAB' && !/REGION|PLINE|DATA/i.test(text) && /!table/i.test(text)) {
    throw new Error(
      'ไฟล์ .tab เป็นไฟล์ Metadata ชี้ไปยังไฟล์พิกัด .map/.dat กรุณาอัปโหลดไฟล์ .mif (Export MIF/MID จาก MapInfo/QGIS) หรือ .geojson / .shp แทน'
    );
  }

  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const midRows = companionMidText
    ? companionMidText
        .split(/\r?\n/)
        .filter((l) => l.trim())
        .map((l) => l.split(',').map((c) => c.replace(/^"|"$/g, '').trim()))
    : [];

  // Extract column names if present
  const colNames: string[] = [];
  let inColumns = false;
  let dataStartIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^COLUMNS\s+(\d+)/i.test(line)) {
      inColumns = true;
      continue;
    }
    if (/^DATA$/i.test(line)) {
      inColumns = false;
      dataStartIdx = i + 1;
      break;
    }
    if (inColumns && line) {
      const colMatch = line.match(/^([A-Za-z0-9_]+)/);
      if (colMatch) colNames.push(colMatch[1]);
    }
  }

  const results: ParsedPolygonInput[] = [];
  let featIdx = 0;
  for (let i = dataStartIdx; i < lines.length; i++) {
    const line = lines[i];
    if (/^REGION\s+(\d+)/i.test(line)) {
      const numRings = Number(line.match(/^REGION\s+(\d+)/i)?.[1] || '1');
      let cursor = i + 1;
      for (let r = 0; r < numRings && cursor < lines.length; r++) {
        const numPts = Number(lines[cursor]);
        cursor += 1;
        const pts: LatLngPoint[] = [];
        for (let p = 0; p < numPts && cursor < lines.length; p++) {
          const coords = lines[cursor].split(/\s+/);
          cursor += 1;
          if (coords.length >= 2) {
            const pt = normalizeCoordToWgs84(Number(coords[0]), Number(coords[1]));
            if (pt) pts.push(pt);
          }
        }
        if (pts.length >= 3) {
          const attrs: Record<string, string> = {};
          const rowVals = midRows[featIdx];
          if (rowVals) {
            colNames.forEach((cn, cIdx) => {
              if (rowVals[cIdx] !== undefined) attrs[cn] = rowVals[cIdx];
            });
          }
          const name = pickFeatureName(attrs, `${baseName}_${featIdx + 1}`);
          results.push({
            name,
            polygon: pts,
            attributes: attrs,
            geoJsonFeature: toGeoJsonPolygonFeature(pts, { NAME: name, ...attrs }),
          });
        }
      }
      i = cursor - 1;
      featIdx += 1;
    }
  }
  return results;
}

// ============================================================================
// 4. KML Parser
// ============================================================================
function parseKml(text: string, baseName: string): ParsedPolygonInput[] {
  const results: ParsedPolygonInput[] = [];
  const placemarks = text.match(/<Placemark[\s\S]*?<\/Placemark>/gi) || [text];

  placemarks.forEach((pm, idx) => {
    const nameMatch = pm.match(/<name[^>]*>([\s\S]*?)<\/name>/i);
    const attrs: Record<string, string> = {};

    const simpleDataMatches = pm.matchAll(/<SimpleData\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/SimpleData>/gi);
    for (const m of simpleDataMatches) {
      attrs[m[1].trim()] = m[2].trim();
    }

    const coordMatches = pm.matchAll(/<coordinates[^>]*>([\s\S]*?)<\/coordinates>/gi);
    for (const cm of coordMatches) {
      const pts: LatLngPoint[] = cm[1]
        .trim()
        .split(/\s+/)
        .map((tuple) => tuple.split(','))
        .filter((parts) => parts.length >= 2)
        .map((parts) => ({ lng: Number(parts[0]), lat: Number(parts[1]) }))
        .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng));

      if (pts.length >= 3) {
        const name = nameMatch?.[1]?.trim() || pickFeatureName(attrs, `${baseName}_${idx + 1}`);
        results.push({
          name,
          polygon: pts,
          attributes: attrs,
          geoJsonFeature: toGeoJsonPolygonFeature(pts, { NAME: name, ...attrs }),
        });
      }
    }
  });
  return results;
}

// ============================================================================
// 5. WKT Parser (POLYGON & MULTIPOLYGON)
// ============================================================================
function parseWkt(text: string, baseName: string): ParsedPolygonInput[] {
  const results: ParsedPolygonInput[] = [];
  const polyMatches = text.matchAll(/POLYGON\s*\(\(([^)]+)\)\)/gi);
  let idx = 0;
  for (const m of polyMatches) {
    const pts = m[1]
      .split(',')
      .map((pair) => pair.trim().split(/\s+/))
      .filter((parts) => parts.length >= 2)
      .map((parts) => ({ lng: Number(parts[0]), lat: Number(parts[1]) }))
      .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng));
    if (pts.length >= 3) {
      idx += 1;
      const name = `${baseName}_${idx}`;
      results.push({
        name,
        polygon: pts,
        attributes: {},
        geoJsonFeature: toGeoJsonPolygonFeature(pts, { NAME: name }),
      });
    }
  }
  return results;
}

// ============================================================================
// Unified Multi-Format Entry Point
// ============================================================================
export function detectPolygonFormat(fileName: string, explicitFormat?: string): PolygonSourceFormat {
  if (explicitFormat) {
    const up = explicitFormat.toUpperCase();
    if (up === 'GEOJSON' || up === 'SHP' || up === 'TAB' || up === 'MIF' || up === 'KML' || up === 'WKT') {
      return up;
    }
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.shp')) return 'SHP';
  if (lower.endsWith('.tab')) return 'TAB';
  if (lower.endsWith('.mif')) return 'MIF';
  if (lower.endsWith('.kml')) return 'KML';
  if (lower.endsWith('.wkt')) return 'WKT';
  return 'GEOJSON';
}

export function parsePolygonUpload(params: {
  fileName: string;
  format?: string;
  textContent?: string;
  contentBase64?: string;
  dbfBase64?: string;
  midTextContent?: string;
}): { format: PolygonSourceFormat; items: ParsedPolygonInput[] } {
  const format = detectPolygonFormat(params.fileName, params.format);
  const baseName = params.fileName.replace(/\.(geo)?json$|\.(shp|tab|mif|kml|wkt)$/i, '');

  if (format === 'SHP') {
    if (!params.contentBase64) {
      throw new Error('กรุณาอัปโหลดไฟล์ .shp (Binary)');
    }
    const shpBuf = Buffer.from(params.contentBase64, 'base64');
    const dbfBuf = params.dbfBase64 ? Buffer.from(params.dbfBase64, 'base64') : undefined;
    return { format, items: parseShapefile(shpBuf, baseName, dbfBuf) };
  }

  const text =
    params.textContent ||
    (params.contentBase64 ? Buffer.from(params.contentBase64, 'base64').toString('utf8') : '');
  if (!text.trim()) {
    throw new Error('ไม่พบเนื้อหาข้อมูลในไฟล์ที่อัปโหลด');
  }

  if (format === 'TAB' || format === 'MIF') {
    return {
      format,
      items: parseMapInfoMifOrTab(text, baseName, format, params.midTextContent),
    };
  }
  if (format === 'KML') {
    return { format, items: parseKml(text, baseName) };
  }
  if (format === 'WKT') {
    return { format, items: parseWkt(text, baseName) };
  }
  return { format: 'GEOJSON', items: parseGeoJson(text, baseName) };
}

export function attachGeoJsonToSeedPolygons(polygons: ManagedPolygon[]): ManagedPolygon[] {
  return polygons.map((p) => ({
    ...p,
    sourceFormat: p.sourceFormat || 'SEED',
    geoJsonFeature:
      p.geoJsonFeature || toGeoJsonPolygonFeature(p.polygon, { NAME: p.name, ...p.attributes }),
  }));
}
