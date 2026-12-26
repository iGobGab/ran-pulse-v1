import type {
  CellInventory,
  LatLngPoint,
  LocationBoundaryZone,
  MassTransitCategory,
  ServingCellMatch,
} from '../shared/types.ts';

export const MASS_TRANSIT_CATEGORIES: Array<{
  code: MassTransitCategory;
  labelTh: string;
  labelEn: string;
}> = [
  { code: 'MAIN_ROAD', labelTh: 'ถนนเส้นหลัก', labelEn: 'Main Roads' },
  { code: 'EXPRESSWAY', labelTh: 'ทางด่วน', labelEn: 'Expressways' },
  { code: 'TRANSIT_RAIL_LINE', labelTh: 'เส้นทางรถไฟฟ้า', labelEn: 'Rapid Transit Lines' },
  { code: 'INTERCITY_RAIL_LINE', labelTh: 'เส้นทางรถไฟ', labelEn: 'Intercity Rail Lines' },
  { code: 'TOLL_PLAZA', labelTh: 'ด่านทางด่วน', labelEn: 'Toll Plazas' },
  { code: 'TRANSIT_STATION', labelTh: 'สถานีรถไฟฟ้า', labelEn: 'BTS / MRT Stations' },
  { code: 'RAILWAY_STATION', labelTh: 'สถานีรถไฟ', labelEn: 'Railway Stations' },
  { code: 'BUS_TERMINAL', labelTh: 'สถานีขนส่ง', labelEn: 'Bus Terminals' },
  { code: 'FERRY_PIER', labelTh: 'ท่าเรือโดยสาร', labelEn: 'Ferry Piers' },
  { code: 'AIRPORT', labelTh: 'สนามบิน', labelEn: 'Airports' },
];

export function getCategoryLabelTh(cat: MassTransitCategory): string {
  return MASS_TRANSIT_CATEGORIES.find((c) => c.code === cat)?.labelTh ?? cat;
}

// Haversine distance in meters
export function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Ray-casting point-in-polygon
export function isPointInPolygon(pt: LatLngPoint, polygon: LatLngPoint[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lng;
    const yi = polygon[i].lat;
    const xj = polygon[j].lng;
    const yj = polygon[j].lat;

    const intersect =
      yi > pt.lat !== yj > pt.lat &&
      pt.lng < ((xj - xi) * (pt.lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// Approximate shortest distance from point to polygon boundary segments in meters
export function distancePointToPolygonMeters(pt: LatLngPoint, polygon: LatLngPoint[]): number {
  if (polygon.length === 0) return Infinity;
  if (isPointInPolygon(pt, polygon)) return 0;

  let minDist = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    // Project pt onto segment ab in local equirectangular space
    const cosLat = Math.cos((pt.lat * Math.PI) / 180);
    const ax = a.lng * cosLat;
    const ay = a.lat;
    const bx = b.lng * cosLat;
    const by = b.lat;
    const px = pt.lng * cosLat;
    const py = pt.lat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0) {
      t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    }
    const closest: LatLngPoint = {
      lat: a.lat + t * (b.lat - a.lat),
      lng: a.lng + t * (b.lng - a.lng),
    };
    const d = haversineMeters(pt, closest);
    if (d < minDist) minDist = d;
  }
  return Math.round(minDist);
}

// Compute polygon area in sq km via spherical Shoelace formula
export function computePolygonAreaSqKm(polygon: LatLngPoint[]): number {
  if (polygon.length < 3) return 0;
  const meanLat = polygon.reduce((s, p) => s + p.lat, 0) / polygon.length;
  const metersPerDegLat = 111132;
  const metersPerDegLng = 111320 * Math.cos((meanLat * Math.PI) / 180);

  let area = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % polygon.length];
    const x1 = p1.lng * metersPerDegLng;
    const y1 = p1.lat * metersPerDegLat;
    const x2 = p2.lng * metersPerDegLng;
    const y2 = p2.lat * metersPerDegLat;
    area += x1 * y2 - x2 * y1;
  }
  return Number((Math.abs(area) / 2 / 1_000_000).toFixed(3));
}

// Project a cell's antenna boresight point (e.g. 550m along sectorAzimuth)
function projectBeamPoint(lat: number, lng: number, azimuthDeg: number, distMeters: number): LatLngPoint {
  const rad = (azimuthDeg * Math.PI) / 180;
  const dLat = (distMeters * Math.cos(rad)) / 111132;
  const dLng = (distMeters * Math.sin(rad)) / (111320 * Math.cos((lat * Math.PI) / 180));
  return { lat: lat + dLat, lng: lng + dLng };
}

// Spatial Serving Cell Discovery: Point-in-Polygon + Sector Azimuth Beam Intersect + Buffer
export function findServingCellsForPolygon(
  cells: CellInventory[],
  polygon: LatLngPoint[],
  bufferMeters: number,
  currentlySelectedIds?: Set<string>
): ServingCellMatch[] {
  const results: ServingCellMatch[] = [];

  for (const cell of cells) {
    const pt: LatLngPoint = { lat: cell.lat, lng: cell.lng };
    const inside = isPointInPolygon(pt, polygon);
    const dist = inside ? 0 : distancePointToPolygonMeters(pt, polygon);

    // Check 350m and 700m boresight beam footprint along sectorAzimuth
    const beamNear = projectBeamPoint(cell.lat, cell.lng, cell.sectorAzimuth, 350);
    const beamFar = projectBeamPoint(cell.lat, cell.lng, cell.sectorAzimuth, 750);
    const beamHits =
      !inside &&
      (isPointInPolygon(beamNear, polygon) ||
        isPointInPolygon(beamFar, polygon) ||
        distancePointToPolygonMeters(beamNear, polygon) <= Math.max(180, bufferMeters * 0.5));

    const withinBuffer = dist <= bufferMeters;
    const manuallySelected = currentlySelectedIds?.has(cell.cellId) ?? false;

    if (inside || beamHits || withinBuffer || manuallySelected) {
      let assignmentType: ServingCellMatch['assignmentType'] = 'MANUAL';
      let overlapScorePct = 45;

      if (inside) {
        assignmentType = 'INSIDE_POLYGON';
        overlapScorePct = 98;
      } else if (beamHits) {
        assignmentType = 'BEAM_INTERSECT';
        overlapScorePct = Math.max(68, Math.round(92 - dist / 45));
      } else if (withinBuffer) {
        assignmentType = 'BUFFER_PROXIMITY';
        overlapScorePct = Math.max(52, Math.round(85 - (dist / Math.max(bufferMeters, 1)) * 35));
      }

      results.push({
        cellId: cell.cellId,
        siteId: cell.siteId,
        rat: cell.rat,
        vendor: cell.vendor,
        frequencyBand: cell.frequencyBand,
        sectorAzimuth: cell.sectorAzimuth,
        lat: cell.lat,
        lng: cell.lng,
        locationLabelTh: cell.locationLabelTh,
        assignmentType,
        distanceMeters: dist,
        overlapScorePct,
        included: currentlySelectedIds ? currentlySelectedIds.has(cell.cellId) : true,
      });
    }
  }

  return results.sort((a, b) => b.overlapScorePct - a.overlapScorePct || a.distanceMeters - b.distanceMeters);
}

// Initial Open-Source (OpenStreetMap) Mass Transportation Location Groups (All 10 Categories!)
export function createInitialTransportZones(cells: CellInventory[]): LocationBoundaryZone[] {
  const rawDefs: Array<{
    zoneId: string;
    nameTh: string;
    nameEn: string;
    category: MassTransitCategory;
    osmRef: string;
    routeCode: string;
    bufferMeters: number;
    polygon: LatLngPoint[];
  }> = [
    {
      zoneId: 'osm-road-sukhumvit',
      nameTh: 'ถนนสุขุมวิท (สยาม – ราชประสงค์ – อโศก)',
      nameEn: 'Sukhumvit Main Road (Siam - Ratchaprasong - Asok)',
      category: 'MAIN_ROAD',
      osmRef: 'osm:way/4821931',
      routeCode: 'Rd.No. 3',
      bufferMeters: 450,
      polygon: [
        { lat: 13.7495, lng: 100.5290 },
        { lat: 13.7480, lng: 100.5635 },
        { lat: 13.7355, lng: 100.5630 },
        { lat: 13.7425, lng: 100.5290 },
      ],
    },
    {
      zoneId: 'osm-exp-chalermmahanakhon',
      nameTh: 'ทางพิเศษเฉลิมมหานคร (ดินแดง – บางนา)',
      nameEn: 'Chalerm Maha Nakhon Expressway (Din Daeng - Bangna)',
      category: 'EXPRESSWAY',
      osmRef: 'osm:relation/291840',
      routeCode: 'EXP-1',
      bufferMeters: 600,
      polygon: [
        { lat: 13.7670, lng: 100.5495 },
        { lat: 13.7655, lng: 100.5605 },
        { lat: 13.6710, lng: 100.6140 },
        { lat: 13.6690, lng: 100.6010 },
      ],
    },
    {
      zoneId: 'osm-bts-sukhumvit',
      nameTh: 'เส้นทางรถไฟฟ้า BTS สายสีเขียว (หมอชิต – อโศก – บางนา)',
      nameEn: 'BTS Sukhumvit Green Line Corridor',
      category: 'TRANSIT_RAIL_LINE',
      osmRef: 'osm:relation/318922',
      routeCode: 'BTS-G',
      bufferMeters: 500,
      polygon: [
        { lat: 13.8060, lng: 100.5490 },
        { lat: 13.8050, lng: 100.5585 },
        { lat: 13.7420, lng: 100.5465 },
        { lat: 13.6680, lng: 100.6120 },
        { lat: 13.6660, lng: 100.6000 },
        { lat: 13.7410, lng: 100.5315 },
      ],
    },
    {
      zoneId: 'osm-rail-north',
      nameTh: 'เส้นทางรถไฟสายเหนือ (บางซื่อ – ดอนเมือง)',
      nameEn: 'SRT Northern Intercity Rail (Bang Sue - Don Mueang)',
      category: 'INTERCITY_RAIL_LINE',
      osmRef: 'osm:relation/614902',
      routeCode: 'SRT-N',
      bufferMeters: 700,
      polygon: [
        { lat: 13.9220, lng: 100.5940 },
        { lat: 13.9200, lng: 100.6070 },
        { lat: 13.8020, lng: 100.5480 },
        { lat: 13.8040, lng: 100.5360 },
      ],
    },
    {
      zoneId: 'osm-toll-dindaeng',
      nameTh: 'ด่านเก็บค่าผ่านทางดินแดง (ทางพิเศษเฉลิมมหานคร)',
      nameEn: 'Din Daeng Expressway Toll Plaza',
      category: 'TOLL_PLAZA',
      osmRef: 'osm:node/88294101',
      routeCode: 'TOLL-DD',
      bufferMeters: 550,
      polygon: [
        { lat: 13.7675, lng: 100.5505 },
        { lat: 13.7675, lng: 100.5610 },
        { lat: 13.7585, lng: 100.5610 },
        { lat: 13.7585, lng: 100.5505 },
      ],
    },
    {
      zoneId: 'osm-stn-bts-siam',
      nameTh: 'สถานีรถไฟฟ้า BTS สยาม – ชิดลม (Interchange)',
      nameEn: 'BTS Siam & Chit Lom Transit Interchange',
      category: 'TRANSIT_STATION',
      osmRef: 'osm:way/1148209',
      routeCode: 'BTS-CEN',
      bufferMeters: 450,
      polygon: [
        { lat: 13.7485, lng: 100.5310 },
        { lat: 13.7485, lng: 100.5455 },
        { lat: 13.7418, lng: 100.5455 },
        { lat: 13.7418, lng: 100.5310 },
      ],
    },
    {
      zoneId: 'osm-rstn-aphiwat',
      nameTh: 'สถานีกลางกรุงเทพอภิวัฒน์ (บางซื่อ)',
      nameEn: 'Krung Thep Aphiwat Central Railway Terminal',
      category: 'RAILWAY_STATION',
      osmRef: 'osm:way/78910421',
      routeCode: 'SRT-BGS',
      bufferMeters: 600,
      polygon: [
        { lat: 13.8095, lng: 100.5365 },
        { lat: 13.8095, lng: 100.5485 },
        { lat: 13.7995, lng: 100.5485 },
        { lat: 13.7995, lng: 100.5365 },
      ],
    },
    {
      zoneId: 'osm-bus-mochit2',
      nameTh: 'สถานีขนส่งผู้โดยสารกรุงเทพ (จตุจักร / หมอชิต 2)',
      nameEn: 'Bangkok Bus Terminal Chatuchak (Mo Chit 2)',
      category: 'BUS_TERMINAL',
      osmRef: 'osm:way/5120983',
      routeCode: 'BUS-MC2',
      bufferMeters: 650,
      polygon: [
        { lat: 13.8180, lng: 100.5440 },
        { lat: 13.8180, lng: 100.5565 },
        { lat: 13.8080, lng: 100.5565 },
        { lat: 13.8080, lng: 100.5440 },
      ],
    },
    {
      zoneId: 'osm-pier-sathorn',
      nameTh: 'ท่าเรือสาทร (ตากสิน) – แม่น้ำเจ้าพระยา',
      nameEn: 'Sathorn Central Express Boat Pier',
      category: 'FERRY_PIER',
      osmRef: 'osm:node/33910824',
      routeCode: 'PIER-CEN',
      bufferMeters: 600,
      polygon: [
        { lat: 13.7235, lng: 100.5095 },
        { lat: 13.7235, lng: 100.5215 },
        { lat: 13.7145, lng: 100.5215 },
        { lat: 13.7145, lng: 100.5095 },
      ],
    },
    {
      zoneId: 'osm-air-bkk',
      nameTh: 'ท่าอากาศยานสุวรรณภูมิ (BKK)',
      nameEn: 'Suvarnabhumi International Airport (BKK)',
      category: 'AIRPORT',
      osmRef: 'osm:way/23890112',
      routeCode: 'BKK',
      bufferMeters: 900,
      polygon: [
        { lat: 13.7025, lng: 100.7390 },
        { lat: 13.7025, lng: 100.7615 },
        { lat: 13.6815, lng: 100.7615 },
        { lat: 13.6815, lng: 100.7390 },
      ],
    },
    {
      zoneId: 'osm-air-dmk',
      nameTh: 'ท่าอากาศยานดอนเมือง (DMK)',
      nameEn: 'Don Mueang International Airport (DMK)',
      category: 'AIRPORT',
      osmRef: 'osm:way/23890441',
      routeCode: 'DMK',
      bufferMeters: 900,
      polygon: [
        { lat: 13.9240, lng: 100.5945 },
        { lat: 13.9240, lng: 100.6145 },
        { lat: 13.9040, lng: 100.6145 },
        { lat: 13.9040, lng: 100.5945 },
      ],
    },
  ];

  return rawDefs.map((def) => {
    const matches = findServingCellsForPolygon(cells, def.polygon, def.bufferMeters);
    return {
      zoneId: def.zoneId,
      nameTh: def.nameTh,
      nameEn: def.nameEn,
      category: def.category,
      categoryLabelTh: getCategoryLabelTh(def.category),
      sourceType: 'OSM_OPEN_SOURCE',
      osmRef: def.osmRef,
      routeCode: def.routeCode,
      bufferMeters: def.bufferMeters,
      polygon: def.polygon,
      areaSqKm: computePolygonAreaSqKm(def.polygon),
      servingCellIds: matches.map((m) => m.cellId),
      masterSyncedAt: '2026-12-25T14:00:00.000Z',
      updatedBy: 'OSM GIS Sync (Nattapon S.)',
    };
  });
}
