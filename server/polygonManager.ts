import type {
  CellInventory,
  LatLngPoint,
  ManagedPolygon,
  PolygonFieldMappingRule,
  PolygonLayerGroup,
  PolygonSpatialMatchRow,
  SiteLocationRecord,
} from '../shared/types.ts';
import {
  computePolygonAreaSqKm,
  distancePointToPolygonMeters,
  findServingCellsForPolygon,
  isPointInPolygon,
} from './spatialServingCell.ts';

export const DEFAULT_POLYGON_FIELD_HEADERS = [
  'PROVINCE',
  'DISTRICT',
  'SUBDISTRICT',
  'REGION',
  'NETWORK_REGION',
  'MC_ZONE',
  'CORRIDOR_CODE',
];

export const MASTER_SITE_TARGET_FIELDS = [
  'PROVINCE',
  'AMPHUR',
  'TUMBOL',
  'REGION',
  'NETWORK_REGION',
  'MC_ZONE',
  'LOCATION_CODE',
  'CFMS_DESCRIPTION',
  'STATUS',
];

export function createInitialManagedPolygons(): ManagedPolygon[] {
  const seeds: Array<{
    polygonId: string;
    name: string;
    layerGroup: PolygonLayerGroup;
    isActive: boolean;
    bufferMeters: number;
    polygon: LatLngPoint[];
    attributes: Record<string, string>;
  }> = [
    {
      polygonId: 'poly-sub-pathumwan',
      name: 'แขวงปทุมวัน (Pathum Wan Subdistrict)',
      layerGroup: 'SUBDISTRICT',
      isActive: true,
      bufferMeters: 0,
      polygon: [
        { lat: 13.7510, lng: 100.5260 },
        { lat: 13.7510, lng: 100.5480 },
        { lat: 13.7365, lng: 100.5480 },
        { lat: 13.7365, lng: 100.5260 },
      ],
      attributes: {
        PROVINCE: 'กรุงเทพมหานคร',
        DISTRICT: 'ปทุมวัน',
        SUBDISTRICT: 'ปทุมวัน',
        REGION: 'BMA',
        NETWORK_REGION: 'BKK',
        MC_ZONE: 'MNM-AREA1 (Bangkok-ST1)',
        CORRIDOR_CODE: 'BKK-PAT-01',
      },
    },
    {
      polygonId: 'poly-sub-silom',
      name: 'แขวงสีลม (Silom Subdistrict)',
      layerGroup: 'SUBDISTRICT',
      isActive: true,
      bufferMeters: 0,
      polygon: [
        { lat: 13.7330, lng: 100.5140 },
        { lat: 13.7330, lng: 100.5385 },
        { lat: 13.7195, lng: 100.5385 },
        { lat: 13.7195, lng: 100.5140 },
      ],
      attributes: {
        PROVINCE: 'กรุงเทพมหานคร',
        DISTRICT: 'บางรัก',
        SUBDISTRICT: 'สีลม',
        REGION: 'BMA',
        NETWORK_REGION: 'BKK',
        MC_ZONE: 'MNM-AREA1 (Bangkok-ST2)',
        CORRIDOR_CODE: 'BKK-SLM-01',
      },
    },
    {
      polygonId: 'poly-sub-chomphon',
      name: 'แขวงจอมพล (Chom Phon / Mo Chit)',
      layerGroup: 'SUBDISTRICT',
      isActive: true,
      bufferMeters: 0,
      polygon: [
        { lat: 13.8190, lng: 100.5440 },
        { lat: 13.8190, lng: 100.5690 },
        { lat: 13.7960, lng: 100.5690 },
        { lat: 13.7960, lng: 100.5440 },
      ],
      attributes: {
        PROVINCE: 'กรุงเทพมหานคร',
        DISTRICT: 'จตุจักร',
        SUBDISTRICT: 'จอมพล',
        REGION: 'BMA',
        NETWORK_REGION: 'BKK',
        MC_ZONE: 'MNM-AREA1 (Bangkok-ST2)',
        CORRIDOR_CODE: 'BKK-CTJ-01',
      },
    },
    {
      polygonId: 'poly-sub-phranakhon',
      name: 'แขวงพระบรมมหาราชวัง (Museum Siam)',
      layerGroup: 'SUBDISTRICT',
      isActive: true,
      bufferMeters: 0,
      polygon: [
        { lat: 13.7580, lng: 100.4860 },
        { lat: 13.7580, lng: 100.5020 },
        { lat: 13.7390, lng: 100.5020 },
        { lat: 13.7390, lng: 100.4860 },
      ],
      attributes: {
        PROVINCE: 'กรุงเทพมหานคร',
        DISTRICT: 'พระนคร',
        SUBDISTRICT: 'พระบรมมหาราชวัง',
        REGION: 'BMA',
        NETWORK_REGION: 'BKK',
        MC_ZONE: 'MNM-AREA1 (Bangkok-ST2)',
        CORRIDOR_CODE: 'BKK-PNK-01',
      },
    },
    {
      polygonId: 'poly-sub-bangsaen',
      name: 'ต.แสนสุข (หาดบางแสน ชลบุรี)',
      layerGroup: 'SUBDISTRICT',
      isActive: true,
      bufferMeters: 0,
      polygon: [
        { lat: 13.3050, lng: 100.8950 },
        { lat: 13.3050, lng: 100.9380 },
        { lat: 13.2650, lng: 100.9380 },
        { lat: 13.2650, lng: 100.8950 },
      ],
      attributes: {
        PROVINCE: 'ชลบุรี',
        DISTRICT: 'เมืองชลบุรี',
        SUBDISTRICT: 'แสนสุข',
        REGION: 'ER',
        NETWORK_REGION: 'ER',
        MC_ZONE: 'MNM-ER1 (Chonburi)',
        CORRIDOR_CODE: 'ER-CBI-01',
      },
    },
    {
      polygonId: 'poly-exp-chalerm',
      name: 'ทางพิเศษเฉลิมมหานคร (ดินแดง – บางนา)',
      layerGroup: 'EXPRESSWAY',
      isActive: true,
      bufferMeters: 600,
      polygon: [
        { lat: 13.7670, lng: 100.5495 },
        { lat: 13.7655, lng: 100.5605 },
        { lat: 13.6710, lng: 100.6140 },
        { lat: 13.6690, lng: 100.6010 },
      ],
      attributes: {
        PROVINCE: 'กรุงเทพมหานคร',
        DISTRICT: 'คลองเตย / บางนา',
        SUBDISTRICT: 'แนวทางด่วน',
        REGION: 'BMA',
        NETWORK_REGION: 'BKK',
        MC_ZONE: 'MNM-EXP-01',
        CORRIDOR_CODE: 'EXP-1',
      },
    },
    {
      polygonId: 'poly-bts-green',
      name: 'BTS สายสีเขียว (หมอชิต – สยาม – บางนา)',
      layerGroup: 'MASS_TRANSIT',
      isActive: true,
      bufferMeters: 500,
      polygon: [
        { lat: 13.8060, lng: 100.5490 },
        { lat: 13.8050, lng: 100.5585 },
        { lat: 13.7420, lng: 100.5465 },
        { lat: 13.6680, lng: 100.6120 },
        { lat: 13.6660, lng: 100.6000 },
        { lat: 13.7410, lng: 100.5315 },
      ],
      attributes: {
        PROVINCE: 'กรุงเทพมหานคร',
        DISTRICT: 'จตุจักร – ปทุมวัน – บางนา',
        SUBDISTRICT: 'แนวรถไฟฟ้า BTS',
        REGION: 'BMA',
        NETWORK_REGION: 'BKK',
        MC_ZONE: 'MNM-BTS-G',
        CORRIDOR_CODE: 'BTS-G',
      },
    },
    {
      polygonId: 'poly-custom-archive',
      name: 'พื้นที่ทดสอบ (Inactive Draft Zone)',
      layerGroup: 'CUSTOM',
      isActive: false,
      bufferMeters: 300,
      polygon: [
        { lat: 13.7800, lng: 100.5000 },
        { lat: 13.7800, lng: 100.5150 },
        { lat: 13.7680, lng: 100.5150 },
        { lat: 13.7680, lng: 100.5000 },
      ],
      attributes: {
        PROVINCE: 'กรุงเทพมหานคร',
        DISTRICT: 'ดุสิต',
        SUBDISTRICT: 'ดุสิต',
        REGION: 'BMA',
        NETWORK_REGION: 'BKK',
        MC_ZONE: 'DRAFT',
        CORRIDOR_CODE: 'DRAFT-01',
      },
    },
  ];

  return seeds.map((s) => ({
    ...s,
    areaSqKm: computePolygonAreaSqKm(s.polygon),
    sourceType: 'SEED',
    updatedBy: 'Nattapon S. (DATA_ENGINEER)',
    updatedAt: '2026-12-26T09:00:00.000Z',
  }));
}

/**
 * Spatial Join: Match Site Locations (site_code) & Cells (cell_name) against Active Polygons
 * (supports exact containment OR bufferMeters for Expressway / Mass Transit serving-cell discovery).
 */
export function runPolygonSpatialMapping(params: {
  polygons: ManagedPolygon[];
  sites: SiteLocationRecord[];
  cells: CellInventory[];
  targetScope: 'SITES' | 'CELLS' | 'BOTH';
  bufferOverrideMeters?: number;
  fieldMappings: PolygonFieldMappingRule[];
  limit?: number;
}): PolygonSpatialMatchRow[] {
  const activePolygons = params.polygons.filter((p) => p.isActive && p.polygon.length >= 3);
  if (activePolygons.length === 0) return [];

  // Precompute bounding boxes for fast O(1) rejection across 50k+ sites
  const polyBoxes = activePolygons.map((p) => {
    const bufDeg = ((params.bufferOverrideMeters ?? p.bufferMeters) / 111000) + 0.002;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const pt of p.polygon) {
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lng < minLng) minLng = pt.lng;
      if (pt.lng > maxLng) maxLng = pt.lng;
    }
    return {
      poly: p,
      bufMeters: params.bufferOverrideMeters ?? p.bufferMeters,
      minLat: minLat - bufDeg,
      maxLat: maxLat + bufDeg,
      minLng: minLng - bufDeg,
      maxLng: maxLng + bufDeg,
    };
  });

  const results: PolygonSpatialMatchRow[] = [];
  const cap = params.limit ?? 500;

  if (params.targetScope === 'SITES' || params.targetScope === 'BOTH') {
    for (const site of params.sites) {
      if (!site.LATITUDE_WGS84 || !site.LONGITUDE_WGS84) continue;
      const pt: LatLngPoint = { lat: site.LATITUDE_WGS84, lng: site.LONGITUDE_WGS84 };

      let bestMatch: {
        poly: ManagedPolygon;
        matchType: PolygonSpatialMatchRow['matchType'];
        distanceMeters: number;
      } | null = null;

      for (const box of polyBoxes) {
        if (
          pt.lat < box.minLat ||
          pt.lat > box.maxLat ||
          pt.lng < box.minLng ||
          pt.lng > box.maxLng
        ) {
          continue;
        }
        const inside = isPointInPolygon(pt, box.poly.polygon);
        if (inside) {
          bestMatch = { poly: box.poly, matchType: 'INSIDE_POLYGON', distanceMeters: 0 };
          break;
        }
        if (box.bufMeters > 0) {
          const d = distancePointToPolygonMeters(pt, box.poly.polygon);
          if (d <= box.bufMeters && (!bestMatch || d < bestMatch.distanceMeters)) {
            bestMatch = { poly: box.poly, matchType: 'BUFFER_PROXIMITY', distanceMeters: d };
          }
        }
      }

      if (bestMatch) {
        const proposedUpdates = params.fieldMappings
          .filter((m) => m.polygonField && m.targetField)
          .map((m) => {
            const newValue = String(bestMatch!.poly.attributes[m.polygonField] ?? '').trim();
            const oldValue = String(
              (site as unknown as Record<string, unknown>)[m.targetField] ?? ''
            ).trim();
            return { targetField: m.targetField, oldValue, newValue };
          })
          .filter((u) => u.newValue !== '');

        results.push({
          targetType: 'SITE',
          targetId: site.SITE_CODE,
          recordKey: site.recordKey,
          locationId: site.LOCATION_ID,
          system: site.SYSTEM,
          lat: site.LATITUDE_WGS84,
          lng: site.LONGITUDE_WGS84,
          matchedPolygonId: bestMatch.poly.polygonId,
          matchedPolygonName: bestMatch.poly.name,
          matchedLayerGroup: bestMatch.poly.layerGroup,
          matchType: bestMatch.matchType,
          distanceMeters: bestMatch.distanceMeters,
          proposedUpdates,
        });

        if (results.length >= cap) break;
      }
    }
  }

  if (
    (params.targetScope === 'CELLS' || params.targetScope === 'BOTH') &&
    results.length < cap
  ) {
    for (const box of polyBoxes) {
      const cellMatches = findServingCellsForPolygon(
        params.cells,
        box.poly.polygon,
        box.bufMeters
      );
      for (const cm of cellMatches) {
        const proposedUpdates = params.fieldMappings
          .filter((m) => m.polygonField && m.targetField)
          .map((m) => ({
            targetField: m.targetField,
            oldValue: '',
            newValue: String(box.poly.attributes[m.polygonField] ?? '').trim(),
          }))
          .filter((u) => u.newValue !== '');

        results.push({
          targetType: 'CELL',
          targetId: cm.cellId,
          recordKey: cm.cellId,
          system: `${cm.rat} (${cm.frequencyBand})`,
          lat: cm.lat,
          lng: cm.lng,
          matchedPolygonId: box.poly.polygonId,
          matchedPolygonName: box.poly.name,
          matchedLayerGroup: box.poly.layerGroup,
          matchType:
            cm.assignmentType === 'MANUAL' ? 'BUFFER_PROXIMITY' : cm.assignmentType,
          distanceMeters: cm.distanceMeters,
          proposedUpdates,
        });

        if (results.length >= cap) break;
      }
      if (results.length >= cap) break;
    }
  }

  return results;
}
