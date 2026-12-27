import type { LatLngPoint, ManagedPolygon, RegionCode } from '../../shared/types';

// Real WGS84 Thailand Region polygons (for instant, accurate 6-region display on OSM)
export const THAILAND_REGION_POLYGONS_WGS84: Record<RegionCode, LatLngPoint[]> = {
  N: [
    { lat: 20.46, lng: 99.85 },
    { lat: 20.25, lng: 100.55 },
    { lat: 19.45, lng: 101.28 },
    { lat: 17.75, lng: 101.18 },
    { lat: 16.45, lng: 101.35 },
    { lat: 15.25, lng: 100.35 },
    { lat: 15.25, lng: 99.15 },
    { lat: 16.85, lng: 98.45 },
    { lat: 18.65, lng: 97.68 },
    { lat: 19.95, lng: 98.15 },
  ],
  NE: [
    { lat: 18.42, lng: 101.35 },
    { lat: 18.45, lng: 103.85 },
    { lat: 17.45, lng: 104.85 },
    { lat: 15.55, lng: 105.62 },
    { lat: 14.32, lng: 105.25 },
    { lat: 14.18, lng: 102.65 },
    { lat: 14.65, lng: 101.25 },
    { lat: 16.35, lng: 101.35 },
    { lat: 17.65, lng: 101.22 },
  ],
  CR: [
    { lat: 15.25, lng: 99.18 },
    { lat: 15.25, lng: 100.45 },
    { lat: 14.75, lng: 101.25 },
    { lat: 14.08, lng: 100.85 },
    { lat: 13.45, lng: 100.05 },
    { lat: 12.65, lng: 99.55 },
    { lat: 10.95, lng: 99.38 },
    { lat: 11.45, lng: 98.95 },
    { lat: 13.85, lng: 98.55 },
  ],
  ER: [
    { lat: 14.18, lng: 101.05 },
    { lat: 14.15, lng: 102.85 },
    { lat: 12.65, lng: 102.68 },
    { lat: 11.68, lng: 102.88 },
    { lat: 12.65, lng: 101.15 },
    { lat: 13.42, lng: 100.85 },
  ],
  BMA: [
    { lat: 14.12, lng: 100.28 },
    { lat: 14.12, lng: 100.92 },
    { lat: 13.52, lng: 100.92 },
    { lat: 13.52, lng: 100.28 },
  ],
  SR: [
    { lat: 10.85, lng: 99.35 },
    { lat: 9.25, lng: 99.95 },
    { lat: 7.45, lng: 100.48 },
    { lat: 6.25, lng: 102.08 },
    { lat: 5.65, lng: 101.15 },
    { lat: 6.65, lng: 99.85 },
    { lat: 8.15, lng: 98.28 },
    { lat: 10.45, lng: 98.55 },
  ],
};

// Known Thai Province centroids for fast fallback if OSM Nominatim is offline/rate-limited
const PROVINCE_CENTROIDS: Record<string, LatLngPoint> = {
  กรุงเทพมหานคร: { lat: 13.7563, lng: 100.5018 },
  นนทบุรี: { lat: 13.8621, lng: 100.5144 },
  ปทุมธานี: { lat: 14.0208, lng: 100.525 },
  สมุทรปราการ: { lat: 13.5991, lng: 100.5998 },
  เชียงใหม่: { lat: 18.7883, lng: 98.9853 },
  เชียงราย: { lat: 19.9105, lng: 99.8406 },
  พิษณุโลก: { lat: 16.8211, lng: 100.2659 },
  เพชรบูรณ์: { lat: 16.419, lng: 101.1591 },
  ตาก: { lat: 16.8839, lng: 99.1258 },
  ขอนแก่น: { lat: 16.4322, lng: 102.8236 },
  นครราชสีมา: { lat: 14.9799, lng: 102.0978 },
  อุดรธานี: { lat: 17.4138, lng: 102.7872 },
  อุบลราชธานี: { lat: 15.2287, lng: 104.8564 },
  ชลบุรี: { lat: 13.3611, lng: 100.9847 },
  ระยอง: { lat: 12.6814, lng: 101.2816 },
  พระนครศรีอยุธยา: { lat: 14.3532, lng: 100.5689 },
  ภูเก็ต: { lat: 7.8804, lng: 98.3923 },
  สงขลา: { lat: 7.0087, lng: 100.4747 },
  สุราษฎร์ธานี: { lat: 9.1382, lng: 99.3217 },
  นครศรีธรรมราช: { lat: 8.4304, lng: 99.9631 },
};

const osmBoundaryCache = new Map<string, LatLngPoint[]>();

function simplifyRing(coords: number[][], maxPts = 70): LatLngPoint[] {
  const step = Math.max(1, Math.floor(coords.length / maxPts));
  const pts: LatLngPoint[] = [];
  for (let i = 0; i < coords.length; i += step) {
    const c = coords[i];
    if (Array.isArray(c) && c.length >= 2) {
      const lng = Number(c[0]);
      const lat = Number(c[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        pts.push({ lat, lng });
      }
    }
  }
  return pts;
}

function makeOctagonAround(center: LatLngPoint, radiusDegLat: number, radiusDegLng: number): LatLngPoint[] {
  const pts: LatLngPoint[] = [];
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI * 2) / 8;
    pts.push({
      lat: Number((center.lat + Math.sin(ang) * radiusDegLat).toFixed(5)),
      lng: Number((center.lng + Math.cos(ang) * radiusDegLng).toFixed(5)),
    });
  }
  return pts;
}

/**
 * Matches an uploaded/custom polygon from Polygon Management first.
 */
export function findMatchingManagedPolygon(
  managedPolygons: ManagedPolygon[],
  level: 'REGION' | 'PROVINCE' | 'DISTRICT' | 'SUBDISTRICT',
  nameTh: string,
  codeOrId: string,
  nameEn?: string
): ManagedPolygon | null {
  const cleanTh = nameTh
    .replace(/\(.*?\)/g, '')
    .replace(/^(จ\.|อ\.|ต\.|แขวง|เขต|จังหวัด|อำเภอ|ตำบล)/, '')
    .trim()
    .toLowerCase();
  const cleanEn = (nameEn || '').replace(/\(.*?\)/g, '').trim().toLowerCase();
  const cleanId = codeOrId.toLowerCase();

  return (
    managedPolygons.find((p) => {
      if (!p.isActive || p.polygon.length < 3) return false;
      if (p.layerGroup !== level) return false;
      const pName = p.name.toLowerCase();
      if (
        (cleanTh && pName.includes(cleanTh)) ||
        (cleanEn && pName.includes(cleanEn)) ||
        pName === cleanId
      ) {
        return true;
      }
      return Object.values(p.attributes).some((v) => {
        const val = v.toLowerCase();
        return (
          (cleanTh && (val === cleanTh || val.includes(cleanTh))) ||
          (cleanEn && (val === cleanEn || val.includes(cleanEn))) ||
          val === cleanId
        );
      });
    }) || null
  );
}

/**
 * Loads real boundary GeoJSON from OpenStreetMap Nominatim when no custom polygon exists.
 * Caches results in memory and falls back to Thailand WGS84 geometry if offline.
 */
export async function fetchOpenSourceBoundary(params: {
  id: string;
  level: 'REGION' | 'PROVINCE' | 'DISTRICT' | 'SUBDISTRICT';
  nameTh: string;
  parentNameTh?: string;
}): Promise<LatLngPoint[]> {
  const cacheKey = `${params.level}:${params.id}:${params.nameTh}`;
  const cached = osmBoundaryCache.get(cacheKey);
  if (cached) return cached;

  if (params.level === 'REGION') {
    const regionPoly = THAILAND_REGION_POLYGONS_WGS84[params.id as RegionCode];
    if (regionPoly) {
      osmBoundaryCache.set(cacheKey, regionPoly);
      return regionPoly;
    }
  }

  const cleanName = params.nameTh.replace(/\(.*?\)/g, '').replace(/^(จ\.|อ\.|ต\.|แขวง|เขต)/, '').trim();
  const cleanParent = (params.parentNameTh || '')
    .replace(/\(.*?\)/g, '')
    .replace(/^(จ\.|อ\.|ต\.|แขวง|เขต)/, '')
    .trim();
  const query =
    params.level === 'PROVINCE'
      ? `จังหวัด${cleanName}, Thailand`
      : params.level === 'DISTRICT'
        ? `อำเภอ${cleanName}, ${cleanParent}, Thailand`
        : `${cleanName}, ${cleanParent}, Thailand`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
      query
    )}&format=geojson&polygon_geojson=1&limit=5`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);

    if (res.ok) {
      const json = (await res.json()) as {
        features?: Array<{
          bbox?: [number, number, number, number];
          geometry?: { type?: string; coordinates?: unknown };
        }>;
      };
      const features = json.features || [];
      const polyFeat =
        features.find(
          (f) => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon'
        ) || features[0];
      const feat = polyFeat;
      const geom = feat?.geometry;
      if (geom?.type === 'Polygon' && Array.isArray(geom.coordinates)) {
        const outer = (geom.coordinates as number[][][])[0];
        if (outer) {
          const pts = simplifyRing(outer);
          if (pts.length >= 3) {
            osmBoundaryCache.set(cacheKey, pts);
            return pts;
          }
        }
      } else if (geom?.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
        // Pick largest ring
        const polys = geom.coordinates as number[][][][];
        let bestOuter: number[][] = [];
        for (const poly of polys) {
          if (poly[0] && poly[0].length > bestOuter.length) bestOuter = poly[0];
        }
        const pts = simplifyRing(bestOuter);
        if (pts.length >= 3) {
          osmBoundaryCache.set(cacheKey, pts);
          return pts;
        }
      } else if (feat?.bbox && feat.bbox.length === 4) {
        const [minLng, minLat, maxLng, maxLat] = feat.bbox;
        const pts = [
          { lat: minLat, lng: minLng },
          { lat: maxLat, lng: minLng },
          { lat: maxLat, lng: maxLng },
          { lat: minLat, lng: maxLng },
        ];
        osmBoundaryCache.set(cacheKey, pts);
        return pts;
      }
    }
  } catch {
    // Offline or Nominatim timeout — fall back cleanly below
  }

  // Deterministic WGS84 fallback around known Thailand province centroid
  const matchedProvKey = Object.keys(PROVINCE_CENTROIDS).find(
    (k) => cleanName.includes(k) || (params.parentNameTh && params.parentNameTh.includes(k))
  );
  const baseCenter = matchedProvKey
    ? PROVINCE_CENTROIDS[matchedProvKey]
    : { lat: 13.7563, lng: 100.5018 };
  const radius = params.level === 'PROVINCE' ? 0.35 : params.level === 'DISTRICT' ? 0.12 : 0.04;
  const fallback = makeOctagonAround(baseCenter, radius, radius * 1.1);
  osmBoundaryCache.set(cacheKey, fallback);
  return fallback;
}

/**
 * Fetches a named administrative boundary from OpenStreetMap Nominatim with full attributes
 * so it can be imported directly into Polygon Management.
 */
export async function fetchOsmPolygonWithAttributes(params: {
  queryName: string;
  layerGroup: string;
  parentContext?: string;
}): Promise<{
  name: string;
  polygon: LatLngPoint[];
  attributes: Record<string, string>;
}> {
  const cleanName = params.queryName.trim();
  const q = params.parentContext?.trim()
    ? `${cleanName}, ${params.parentContext.trim()}, Thailand`
    : `${cleanName}, Thailand`;

  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
    q
  )}&format=geojson&polygon_geojson=1&addressdetails=1&limit=5`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(`OpenStreetMap Nominatim HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    features?: Array<{
      properties?: {
        osm_type?: string;
        osm_id?: number;
        display_name?: string;
        name?: string;
        address?: Record<string, string>;
      };
      geometry?: { type?: string; coordinates?: unknown };
    }>;
  };

  const features = json.features || [];
  const feat = features.find(
    (f) => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon'
  );
  if (!feat || !feat.geometry) {
    throw new Error(`ไม่พบขอบเขต Polygon ของ "${cleanName}" ใน OpenStreetMap`);
  }

  let pts: LatLngPoint[] = [];
  if (feat.geometry.type === 'Polygon' && Array.isArray(feat.geometry.coordinates)) {
    const outer = (feat.geometry.coordinates as number[][][])[0];
    if (outer) pts = simplifyRing(outer, 140);
  } else if (feat.geometry.type === 'MultiPolygon' && Array.isArray(feat.geometry.coordinates)) {
    let bestOuter: number[][] = [];
    for (const poly of feat.geometry.coordinates as number[][][][]) {
      if (poly[0] && poly[0].length > bestOuter.length) bestOuter = poly[0];
    }
    pts = simplifyRing(bestOuter, 140);
  }

  if (pts.length < 3) {
    throw new Error(`พิกัด Polygon ของ "${cleanName}" มีน้อยกว่า 3 จุด`);
  }

  const props = feat.properties || {};
  const addr = props.address || {};
  const attrs: Record<string, string> = {
    SOURCE: 'OpenStreetMap',
    ...(props.osm_id ? { OSM_ID: `${props.osm_type || 'rel'}/${props.osm_id}` } : {}),
    ...(addr.state || addr.province ? { PROVINCE: addr.state || addr.province } : {}),
    ...(addr.county || addr.district || addr.city_district
      ? { DISTRICT: addr.county || addr.district || addr.city_district }
      : {}),
    ...(addr.suburb || addr.town || addr.village
      ? { SUBDISTRICT: addr.suburb || addr.town || addr.village }
      : {}),
    ...(addr.country ? { COUNTRY: addr.country } : {}),
  };

  return {
    name: props.name || cleanName,
    polygon: pts,
    attributes: attrs,
  };
}

// Official AIS 77 Thailand Provinces -> RegionCode (BMA=BKK, N=NR, NE=NER, CR, ER, SR)
const PROVINCE_REGION_LOOKUP: Array<{ region: RegionCode; keywords: string[] }> = [
  {
    region: 'BMA', // BKK (4 provinces)
    keywords: [
      'กรุงเทพ', 'bangkok',
      'นนทบุรี', 'nonthaburi',
      'ปทุมธานี', 'pathum thani',
      'สมุทรปราการ', 'samut prakan',
    ],
  },
  {
    region: 'CR', // Central Region (13 provinces)
    keywords: [
      'อ่างทอง', 'ang thong',
      'กาญจนบุรี', 'kanchanaburi',
      'ลพบุรี', 'lop buri', 'lopburi',
      'นครปฐม', 'nakhon pathom',
      'เพชรบุรี', 'phetchaburi',
      'พระนครศรีอยุธยา', 'ayutthaya',
      'ประจวบคีรีขันธ์', 'prachuap khiri khan',
      'ราชบุรี', 'ratchaburi',
      'สมุทรสาคร', 'samut sakhon',
      'สมุทรสงคราม', 'samut songkhram',
      'สระบุรี', 'saraburi',
      'สิงห์บุรี', 'sing buri',
      'สุพรรณบุรี', 'suphan buri',
    ],
  },
  {
    region: 'ER', // Eastern Region (8 provinces)
    keywords: [
      'ฉะเชิงเทรา', 'chachoengsao',
      'จันทบุรี', 'chanthaburi',
      'ชลบุรี', 'chon buri', 'chonburi',
      'นครนายก', 'nakhon nayok',
      'ปราจีนบุรี', 'prachin buri', 'prachinburi',
      'ระยอง', 'rayong',
      'สระแก้ว', 'sa kaeo',
      'ตราด', 'trat',
    ],
  },
  {
    region: 'NE', // NER - Northeastern Region (20 provinces)
    keywords: [
      'อำนาจเจริญ', 'amnat charoen',
      'บึงกาฬ', 'bueng kan',
      'บุรีรัมย์', 'buri ram', 'buriram',
      'ชัยภูมิ', 'chaiyaphum',
      'กาฬสินธุ์', 'kalasin',
      'ขอนแก่น', 'khon kaen',
      'เลย', 'loei',
      'มหาสารคาม', 'maha sarakham',
      'มุกดาหาร', 'mukdahan',
      'นครพนม', 'nakhon phanom',
      'นครราชสีมา', 'nakhon ratchasima',
      'หนองบัวลำภู', 'nong bua lam phu',
      'หนองคาย', 'nong khai',
      'ร้อยเอ็ด', 'roi et',
      'สกลนคร', 'sakon nakhon',
      'ศรีสะเกษ', 'si sa ket', 'sisaket',
      'สุรินทร์', 'surin',
      'อุบลราชธานี', 'ubon ratchathani',
      'อุดรธานี', 'udon thani',
      'ยโสธร', 'yasothon',
    ],
  },
  {
    region: 'N', // NR - Northern Region (18 provinces, includes Chai Nat)
    keywords: [
      'ชัยนาท', 'chai nat',
      'เชียงใหม่', 'chiang mai',
      'เชียงราย', 'chiang rai',
      'กำแพงเพชร', 'kamphaeng phet',
      'ลำปาง', 'lampang',
      'ลำพูน', 'lamphun',
      'แม่ฮ่องสอน', 'mae hong son',
      'นครสวรรค์', 'nakhon sawan',
      'น่าน', 'nan',
      'พะเยา', 'phayao',
      'เพชรบูรณ์', 'phetchabun',
      'พิจิตร', 'phichit',
      'พิษณุโลก', 'phitsanulok',
      'แพร่', 'phrae',
      'สุโขทัย', 'sukhothai',
      'ตาก', 'tak',
      'อุทัยธานี', 'uthai thani',
      'อุตรดิตถ์', 'uttaradit',
    ],
  },
  {
    region: 'SR', // Southern Region (14 provinces)
    keywords: [
      'ชุมพร', 'chumphon',
      'กระบี่', 'krabi',
      'นครศรีธรรมราช', 'nakhon si thammarat',
      'นราธิวาส', 'narathiwat',
      'ปัตตานี', 'pattani',
      'พังงา', 'phangnga', 'phang-nga',
      'พัทลุง', 'phatthalung',
      'ภูเก็ต', 'phuket',
      'ระนอง', 'ranong',
      'สตูล', 'satun',
      'สงขลา', 'songkhla',
      'สุราษฎร์ธานี', 'surat thani',
      'ตรัง', 'trang',
      'ยะลา', 'yala',
    ],
  },
];

function cleanThaiGeoLabel(raw?: string): string {
  return (raw || '')
    .replace(/\(.*?\)/g, '')
    .replace(/^(จ\.|อ\.|ต\.|แขวง|เขต|จังหวัด|อำเภอ|ตำบล|เมือง)/, '')
    .trim()
    .toLowerCase();
}

export function getRegionForProvincePolygon(poly: ManagedPolygon): RegionCode | null {
  const haystack = [poly.name, ...Object.values(poly.attributes)]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  for (const entry of PROVINCE_REGION_LOOKUP) {
    if (entry.keywords.some((kw) => haystack.includes(kw))) {
      return entry.region;
    }
  }
  return null;
}

export function filterDistrictsForProvince(
  managedPolygons: ManagedPolygon[],
  provNameTh: string,
  provNameEn?: string
): ManagedPolygon[] {
  const th = cleanThaiGeoLabel(provNameTh);
  const en = (provNameEn || '').replace(/\(.*?\)/g, '').trim().toLowerCase();
  return managedPolygons.filter((p) => {
    if (!p.isActive || p.layerGroup !== 'DISTRICT' || p.polygon.length < 3) return false;
    const allText = [p.name, ...Object.values(p.attributes)].filter(Boolean).join(' ').toLowerCase();
    return Boolean((th && allText.includes(th)) || (en && allText.includes(en)));
  });
}

export function filterSubdistrictsForProvince(
  managedPolygons: ManagedPolygon[],
  provNameTh: string,
  provNameEn?: string
): ManagedPolygon[] {
  const th = cleanThaiGeoLabel(provNameTh);
  const en = (provNameEn || '').replace(/\(.*?\)/g, '').trim().toLowerCase();
  return managedPolygons.filter((p) => {
    if (!p.isActive || p.layerGroup !== 'SUBDISTRICT' || p.polygon.length < 3) return false;
    const allText = [p.name, ...Object.values(p.attributes)].filter(Boolean).join(' ').toLowerCase();
    return Boolean((th && allText.includes(th)) || (en && allText.includes(en)));
  });
}

export function filterSubdistrictsForDistrict(
  managedPolygons: ManagedPolygon[],
  distNameTh: string,
  distNameEn?: string,
  provNameTh?: string,
  provNameEn?: string
): ManagedPolygon[] {
  const dThFull = (distNameTh || '')
    .replace(/\(.*?\)/g, '')
    .replace(/^(อ\.|เขต|อำเภอ)/, '')
    .trim()
    .toLowerCase();
  const dThShort = cleanThaiGeoLabel(distNameTh);
  const dEn = (distNameEn || '').replace(/\(.*?\)/g, '').trim().toLowerCase();
  const pTh = cleanThaiGeoLabel(provNameTh);
  const pEn = (provNameEn || '').replace(/\(.*?\)/g, '').trim().toLowerCase();

  return managedPolygons.filter((p) => {
    if (!p.isActive || p.layerGroup !== 'SUBDISTRICT' || p.polygon.length < 3) return false;
    const allText = [p.name, ...Object.values(p.attributes)].filter(Boolean).join(' ').toLowerCase();
    if (pTh || pEn) {
      const provOk = Boolean((pTh && allText.includes(pTh)) || (pEn && allText.includes(pEn)));
      if (!provOk) return false;
    }
    return Boolean(
      (dThFull && allText.includes(dThFull)) ||
        (dThShort && allText.includes(dThShort)) ||
        (dEn && allText.includes(dEn))
    );
  });
}
