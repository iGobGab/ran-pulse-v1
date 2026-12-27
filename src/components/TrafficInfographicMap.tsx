import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Layers } from 'lucide-react';
import type {
  GeoHierarchyState,
  GeoInfographicNode,
  LatLngPoint,
  ManagedPolygon,
  RegionCode,
} from '../../shared/types';
import { TileGisMap, type BasemapMode, type MapPolygonItem } from './TileGisMap';
import {
  fetchOpenSourceBoundary,
  filterDistrictsForProvince,
  filterSubdistrictsForDistrict,
  findMatchingManagedPolygon,
  getRegionForProvincePolygon,
} from '../utils/osmBoundaryLoader';

const REGION_PALETTE: Record<RegionCode, { fill: string; stroke: string }> = {
  N: { fill: '#1D4ED8', stroke: '#60A5FA' }, // ภาคเหนือ - น้ำเงิน/ฟ้า
  NE: { fill: '#0F766E', stroke: '#2DD4BF' }, // ภาคตะวันออกเฉียงเหนือ - เขียวอมฟ้า
  CR: { fill: '#6D28D9', stroke: '#A78BFA' }, // ภาคกลาง - ม่วง
  ER: { fill: '#B45309', stroke: '#FBBF24' }, // ภาคตะวันออก - ส้ม/อำพัน
  BMA: { fill: '#4D7C0F', stroke: '#B2D235' }, // กทม.และปริมณฑล - เขียว AIS Lime
  SR: { fill: '#9D174D', stroke: '#F472B6' }, // ภาคใต้ - ชมพูบานเย็น
};

function getKpiSeverityFill(
  node: GeoInfographicNode | null | undefined,
  mode: MapMetricMode,
  growthAlertPct: number,
  maxTrafficTb: number
): { fill: string; stroke: string } {
  // No KPI issue / unmatched healthy area -> Green
  if (!node) return { fill: '#14532D', stroke: '#22C55E' };

  if (mode === 'congested') {
    if (node.congestedSectors >= 4) return { fill: '#7F1D1D', stroke: '#FB7185' };
    if (node.congestedSectors >= 1) return { fill: '#78350F', stroke: '#FBBF24' };
    return { fill: '#14532D', stroke: '#22C55E' };
  }
  if (mode === 'sum_traffic') {
    const ratio = maxTrafficTb > 0 ? node.sumTrafficAfterTb / maxTrafficTb : 0;
    if (ratio >= 0.8) return { fill: '#7F1D1D', stroke: '#FB7185' };
    if (ratio >= 0.55) return { fill: '#78350F', stroke: '#FBBF24' };
    return { fill: '#14532D', stroke: '#22C55E' };
  }
  if (mode === 'users') {
    if (node.usersDeltaPct >= growthAlertPct * 1.4) return { fill: '#7F1D1D', stroke: '#FB7185' };
    if (node.usersDeltaPct >= growthAlertPct) return { fill: '#78350F', stroke: '#FBBF24' };
    return { fill: '#14532D', stroke: '#22C55E' };
  }
  // Default: severity by health + traffic_delta (Normal -> Green)
  if (node.health === 'CRITICAL' || node.trafficDeltaPct >= growthAlertPct * 1.4) {
    return { fill: '#7F1D1D', stroke: '#FB7185' };
  }
  if (node.health === 'DEGRADED' || node.trafficDeltaPct >= growthAlertPct || node.congestedSectors >= 2) {
    return { fill: '#78350F', stroke: '#FBBF24' };
  }
  return { fill: '#14532D', stroke: '#22C55E' };
}

type MapMetricMode = 'traffic_delta' | 'sum_traffic' | 'users' | 'congested';

interface TrafficInfographicMapProps {
  geo: GeoHierarchyState;
  managedPolygons?: ManagedPolygon[];
  onSelectRegion: (region: RegionCode | 'ALL') => void;
  onSelectProvince: (provinceId: string | 'ALL') => void;
  onSelectDistrict: (districtId: string | 'ALL') => void;
  compact?: boolean;
}

function getPolygonFill(
  node: GeoInfographicNode,
  mode: MapMetricMode,
  growthAlertPct: number,
  maxTrafficTb: number,
  isSelected: boolean
): { fill: string; stroke: string } {
  if (isSelected) {
    return { fill: '#2B5329', stroke: '#B2D235' };
  }
  if (mode === 'congested') {
    if (node.congestedSectors >= 5) return { fill: '#7F1D1D', stroke: '#FB7185' };
    if (node.congestedSectors >= 2) return { fill: '#78350F', stroke: '#FBBF24' };
    if (node.congestedSectors >= 1) return { fill: '#1E3A5F', stroke: '#38BDF8' };
    return { fill: '#102442', stroke: '#23426F' };
  }
  if (mode === 'sum_traffic') {
    const ratio = maxTrafficTb > 0 ? node.sumTrafficAfterTb / maxTrafficTb : 0;
    if (ratio >= 0.78) return { fill: '#1F4B32', stroke: '#B2D235' };
    if (ratio >= 0.52) return { fill: '#183C4F', stroke: '#38BDF8' };
    if (ratio >= 0.28) return { fill: '#132E52', stroke: '#2A558A' };
    return { fill: '#0E203D', stroke: '#1E3860' };
  }
  if (mode === 'users') {
    if (node.usersDeltaPct >= growthAlertPct) return { fill: '#1F4B32', stroke: '#B2D235' };
    if (node.usersDeltaPct >= growthAlertPct * 0.5) return { fill: '#163D59', stroke: '#38BDF8' };
    if (node.usersDeltaPct >= 0) return { fill: '#112B4D', stroke: '#26497A' };
    return { fill: '#1B253A', stroke: '#334155' };
  }
  // Default: traffic_delta (Before vs After %)
  if (node.trafficDeltaPct >= growthAlertPct * 1.4) return { fill: '#6C2232', stroke: '#FB7185' };
  if (node.trafficDeltaPct >= growthAlertPct) return { fill: '#574014', stroke: '#FBBF24' };
  if (node.trafficDeltaPct >= growthAlertPct * 0.5) return { fill: '#1F4B32', stroke: '#B2D235' };
  if (node.trafficDeltaPct >= 0) return { fill: '#15385A', stroke: '#38BDF8' };
  return { fill: '#11223E', stroke: '#29426B' };
}

export function TrafficInfographicMap({
  geo,
  managedPolygons = [],
  onSelectRegion,
  onSelectProvince,
  onSelectDistrict,
  compact = false,
}: TrafficInfographicMapProps) {
  const [metricMode, setMetricMode] = useState<MapMetricMode>('traffic_delta');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('OSM');
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [labelField, setLabelField] = useState<string>('NAME_METRIC');
  const [resolvedGeoms, setResolvedGeoms] = useState<
    Record<string, { pts: LatLngPoint[]; source: 'CUSTOM' | 'OSM'; attrs?: Record<string, string> }>
  >({});
  const [mapCenter, setMapCenter] = useState<LatLngPoint>({ lat: 13.7563, lng: 100.5018 });
  const [mapZoom, setMapZoom] = useState<number>(5.6);

  const sortedNodes = useMemo(() => {
    return [...geo.infographicNodes].sort((a, b) => {
      if (metricMode === 'sum_traffic') return b.sumTrafficAfterTb - a.sumTrafficAfterTb;
      if (metricMode === 'users') return b.usersDeltaPct - a.usersDeltaPct;
      if (metricMode === 'congested') return b.congestedSectors - a.congestedSectors;
      return b.trafficDeltaPct - a.trafficDeltaPct;
    });
  }, [geo.infographicNodes, metricMode]);

  const maxTrafficTb = useMemo(
    () => Math.max(1, ...geo.infographicNodes.map((n) => n.sumTrafficAfterTb)),
    [geo.infographicNodes]
  );

  const hoveredNode =
    geo.infographicNodes.find((n) => n.id === hoveredId) ?? sortedNodes[0] ?? null;

  const selectedRegionObj = geo.regions.find((r) => r.code === geo.selectedRegion);
  const selectedProvinceObj = geo.provinces.find((p) => p.id === geo.selectedProvince);
  const selectedDistrictObj = geo.districts.find((d) => d.id === geo.selectedDistrict);

  // Uploaded Polygons per exact 4-level hierarchy rule:
  // 1. Overview (ALL) -> All PROVINCE polygons colored by Region
  // 2. Region         -> All PROVINCE polygons in Region colored by KPI severity (Green = Normal)
  // 3. Province       -> All DISTRICT polygons in Province colored by KPI severity (Green = Normal)
  // 4. District       -> All SUBDISTRICT polygons in District colored by KPI severity (Green = Normal)
  const customHierarchyItems = useMemo(() => {
    const activeProvinces = managedPolygons.filter(
      (p) => p.isActive && p.layerGroup === 'PROVINCE' && p.polygon.length >= 3
    );

    if (geo.selectedDistrict !== 'ALL' && selectedDistrictObj) {
      const subs = filterSubdistrictsForDistrict(
        managedPolygons,
        selectedDistrictObj.nameTh,
        selectedDistrictObj.nameEn,
        selectedProvinceObj?.nameTh,
        selectedProvinceObj?.nameEn
      );
      if (subs.length > 0) {
        const refNode =
          geo.infographicNodes.find((n) => n.id === geo.selectedDistrict) || null;
        return subs.map((p) => ({
          id: p.polygonId,
          displayTitle: p.attributes.ADM3_TH || p.attributes.SUBDISTRICT || p.name,
          pts: p.polygon,
          attrs: p.attributes,
          kpiNode: refNode,
          regionOverride: null as RegionCode | null,
          drillTarget: null as { level: 'REGION' | 'PROVINCE' | 'DISTRICT'; id: string } | null,
        }));
      }
    }

    if (geo.selectedProvince !== 'ALL' && selectedProvinceObj) {
      const dists = filterDistrictsForProvince(
        managedPolygons,
        selectedProvinceObj.nameTh,
        selectedProvinceObj.nameEn
      );
      if (dists.length > 0) {
        return dists.map((p) => {
          const distName = (p.attributes.ADM2_TH || p.attributes.DISTRICT || p.name).toLowerCase();
          const matchedDistNode =
            geo.infographicNodes.find((n) => {
              const clean = n.nameTh
                .replace(/\(.*?\)/g, '')
                .replace(/^(อ\.|เขต|อำเภอ)/, '')
                .trim()
                .toLowerCase();
              return clean && distName.includes(clean);
            }) || null;
          const matchedDistOption = geo.districts.find((d) =>
            distName.includes(
              d.nameTh
                .replace(/\(.*?\)/g, '')
                .replace(/^(อ\.|เขต|อำเภอ)/, '')
                .trim()
                .toLowerCase()
            )
          );
          return {
            id: p.polygonId,
            displayTitle: p.attributes.ADM2_TH || p.attributes.DISTRICT || p.name,
            pts: p.polygon,
            attrs: p.attributes,
            kpiNode: matchedDistNode,
            regionOverride: null as RegionCode | null,
            drillTarget: matchedDistOption
              ? ({ level: 'DISTRICT', id: matchedDistOption.id } as const)
              : null,
          };
        });
      }
    }

    if (geo.selectedRegion !== 'ALL' && activeProvinces.length > 0) {
      const inRegion = activeProvinces.filter(
        (p) => getRegionForProvincePolygon(p) === geo.selectedRegion
      );
      if (inRegion.length > 0) {
        return inRegion.map((p) => {
          const provName = (p.attributes.ADM1_TH || p.attributes.PROVINCE || p.name).toLowerCase();
          const matchedProvNode =
            geo.infographicNodes.find((n) => {
              const clean = n.nameTh.replace(/\(.*?\)/g, '').replace(/^จ\./, '').trim().toLowerCase();
              return clean && provName.includes(clean);
            }) || null;
          const matchedProvOption = geo.provinces.find((pr) =>
            provName.includes(pr.nameTh.replace(/^จ\./, '').trim().toLowerCase())
          );
          return {
            id: p.polygonId,
            displayTitle: p.attributes.ADM1_TH || p.attributes.PROVINCE || p.name,
            pts: p.polygon,
            attrs: p.attributes,
            kpiNode: matchedProvNode,
            regionOverride: null as RegionCode | null,
            drillTarget: matchedProvOption
              ? ({ level: 'PROVINCE', id: matchedProvOption.id } as const)
              : null,
          };
        });
      }
    }

    if (geo.selectedRegion === 'ALL' && activeProvinces.length > 0) {
      return activeProvinces.map((p) => {
        const reg = getRegionForProvincePolygon(p);
        const regNode =
          (reg && geo.infographicNodes.find((n) => n.id === reg)) || null;
        return {
          id: p.polygonId,
          displayTitle: p.attributes.ADM1_TH || p.attributes.PROVINCE || p.name,
          pts: p.polygon,
          attrs: p.attributes,
          kpiNode: regNode,
          regionOverride: reg,
          drillTarget: reg ? ({ level: 'REGION', id: reg } as const) : null,
        };
      });
    }

    return null;
  }, [
    managedPolygons,
    geo.selectedRegion,
    geo.selectedProvince,
    geo.selectedDistrict,
    geo.infographicNodes,
    geo.provinces,
    geo.districts,
    selectedProvinceObj,
    selectedDistrictObj,
  ]);

  // Auto-fit map when using uploaded hierarchy polygons
  useEffect(() => {
    if (!customHierarchyItems || customHierarchyItems.length === 0) return;
    let fMinLat = Infinity;
    let fMaxLat = -Infinity;
    let fMinLng = Infinity;
    let fMaxLng = -Infinity;
    for (const item of customHierarchyItems) {
      for (const pt of item.pts) {
        if (pt.lat < fMinLat) fMinLat = pt.lat;
        if (pt.lat > fMaxLat) fMaxLat = pt.lat;
        if (pt.lng < fMinLng) fMinLng = pt.lng;
        if (pt.lng > fMaxLng) fMaxLng = pt.lng;
      }
    }
    if (Number.isFinite(fMinLat) && Number.isFinite(fMaxLat)) {
      const span = Math.max(fMaxLat - fMinLat, fMaxLng - fMinLng);
      let z = 5.5;
      if (span < 0.25) z = 11.4;
      else if (span < 0.8) z = 9.8;
      else if (span < 2.2) z = 8.4;
      else if (span < 5.5) z = 7.0;
      setMapCenter({ lat: (fMinLat + fMaxLat) / 2, lng: (fMinLng + fMaxLng) / 2 });
      setMapZoom(z);
    }
  }, [customHierarchyItems]);

  // Fallback OSM Nominatim loader (only runs when no uploaded polygons match current level)
  useEffect(() => {
    if (customHierarchyItems && customHierarchyItems.length > 0) return;
    let cancelled = false;
    const loadBoundaries = async () => {
      const parentNameTh =
        geo.selectedProvince !== 'ALL'
          ? selectedProvinceObj?.nameTh
          : geo.selectedRegion !== 'ALL'
            ? selectedRegionObj?.nameTh
            : undefined;

      const entries = await Promise.all(
        geo.infographicNodes.map(async (node) => {
          const custom = findMatchingManagedPolygon(
            managedPolygons,
            node.level,
            node.nameTh,
            node.id,
            node.nameEn
          );
          if (custom) {
            return [
              node.id,
              { pts: custom.polygon, source: 'CUSTOM' as const, attrs: custom.attributes },
            ] as const;
          }
          const osmPts = await fetchOpenSourceBoundary({
            id: node.id,
            level: node.level,
            nameTh: node.nameTh,
            parentNameTh,
          });
          return [node.id, { pts: osmPts, source: 'OSM' as const }] as const;
        })
      );

      if (cancelled) return;
      const nextMap: Record<
        string,
        { pts: LatLngPoint[]; source: 'CUSTOM' | 'OSM'; attrs?: Record<string, string> }
      > = {};
      let minLat = Infinity;
      let maxLat = -Infinity;
      let minLng = Infinity;
      let maxLng = -Infinity;
      for (const [id, item] of entries) {
        nextMap[id] = item;
        for (const pt of item.pts) {
          if (pt.lat < minLat) minLat = pt.lat;
          if (pt.lat > maxLat) maxLat = pt.lat;
          if (pt.lng < minLng) minLng = pt.lng;
          if (pt.lng > maxLng) maxLng = pt.lng;
        }
      }
      setResolvedGeoms(nextMap);

      const targetPts =
        geo.selectedDistrict !== 'ALL' && nextMap[geo.selectedDistrict]
          ? nextMap[geo.selectedDistrict].pts
          : Object.values(nextMap).flatMap((v) => v.pts);

      if (targetPts.length > 0) {
        let fMinLat = Infinity;
        let fMaxLat = -Infinity;
        let fMinLng = Infinity;
        let fMaxLng = -Infinity;
        for (const pt of targetPts) {
          if (pt.lat < fMinLat) fMinLat = pt.lat;
          if (pt.lat > fMaxLat) fMaxLat = pt.lat;
          if (pt.lng < fMinLng) fMinLng = pt.lng;
          if (pt.lng > fMaxLng) fMaxLng = pt.lng;
        }
        const span = Math.max(fMaxLat - fMinLat, fMaxLng - fMinLng);
        let z = 5.6;
        if (span < 0.25) z = 11.2;
        else if (span < 0.8) z = 9.6;
        else if (span < 2.2) z = 8.2;
        else if (span < 5.5) z = 7.0;
        setMapCenter({ lat: (fMinLat + fMaxLat) / 2, lng: (fMinLng + fMaxLng) / 2 });
        setMapZoom(z);
      }
    };
    void loadBoundaries();
    return () => {
      cancelled = true;
    };
  }, [customHierarchyItems, geo.infographicNodes, geo.selectedRegion, geo.selectedProvince, geo.selectedDistrict, managedPolygons, selectedProvinceObj?.nameTh, selectedRegionObj?.nameTh]);

  const availableAttrFields = useMemo(() => {
    const keys = new Set<string>();
    if (customHierarchyItems) {
      for (const item of customHierarchyItems) {
        for (const k of Object.keys(item.attrs)) keys.add(k);
      }
    } else {
      for (const item of Object.values(resolvedGeoms)) {
        if (item.attrs) {
          for (const k of Object.keys(item.attrs)) keys.add(k);
        }
      }
    }
    return Array.from(keys);
  }, [customHierarchyItems, resolvedGeoms]);

  const tilePolygons = useMemo<MapPolygonItem[]>(() => {
    if (customHierarchyItems && customHierarchyItems.length > 0) {
      return customHierarchyItems.map((item) => {
        const node = item.kpiNode;
        const style = item.regionOverride
          ? REGION_PALETTE[item.regionOverride] || { fill: '#14532D', stroke: '#22C55E' }
          : getKpiSeverityFill(node, metricMode, geo.compareParams.growthAlertPct, maxTrafficTb);
        const primaryMetricText = node
          ? metricMode === 'sum_traffic'
            ? `${node.sumTrafficAfterTb.toFixed(0)} TB`
            : metricMode === 'users'
              ? `${node.usersDeltaPct >= 0 ? '+' : ''}${node.usersDeltaPct.toFixed(1)}%`
              : metricMode === 'congested'
                ? `${node.congestedSectors} cong`
                : `${node.trafficDeltaPct >= 0 ? '+' : ''}${node.trafficDeltaPct.toFixed(1)}%`
          : '';

        let displayName = '';
        if (showLabels) {
          if (labelField === 'NAME_METRIC') {
            displayName = primaryMetricText
              ? `${item.displayTitle} (${primaryMetricText})`
              : item.displayTitle;
          } else if (labelField === 'NAME_ONLY') {
            displayName = item.displayTitle;
          } else if (labelField === 'METRIC_ONLY') {
            displayName = primaryMetricText;
          } else {
            const attrVal = item.attrs[labelField];
            displayName = attrVal || item.displayTitle;
          }
        }

        return {
          polygonId: item.id,
          name: displayName,
          isActive: true,
          polygon: item.pts,
          strokeColor: style.stroke,
          fillColor: `${style.fill}99`,
        };
      });
    }

    return geo.infographicNodes
      .map((node) => {
        const geom = resolvedGeoms[node.id];
        if (!geom || geom.pts.length < 3) return null;
        const isSel = node.level === 'DISTRICT' && geo.selectedDistrict === node.id;
        const style = getPolygonFill(
          node,
          metricMode,
          geo.compareParams.growthAlertPct,
          maxTrafficTb,
          isSel
        );
        const primaryMetricText =
          metricMode === 'sum_traffic'
            ? `${node.sumTrafficAfterTb.toFixed(0)} TB`
            : metricMode === 'users'
              ? `${node.usersDeltaPct >= 0 ? '+' : ''}${node.usersDeltaPct.toFixed(1)}%`
              : metricMode === 'congested'
                ? `${node.congestedSectors} cong`
                : `${node.trafficDeltaPct >= 0 ? '+' : ''}${node.trafficDeltaPct.toFixed(1)}%`;

        let displayName = '';
        if (showLabels) {
          if (labelField === 'NAME_METRIC') {
            displayName = `${node.nameTh} (${primaryMetricText})`;
          } else if (labelField === 'NAME_ONLY') {
            displayName = node.nameTh;
          } else if (labelField === 'METRIC_ONLY') {
            displayName = primaryMetricText;
          } else {
            const attrVal = geom.attrs?.[labelField];
            displayName = attrVal ? `${attrVal} (${primaryMetricText})` : `${node.nameTh} (${primaryMetricText})`;
          }
        }

        return {
          polygonId: node.id,
          name: displayName,
          isActive: true,
          polygon: geom.pts,
          strokeColor: style.stroke,
          fillColor: `${style.fill}99`,
        } as MapPolygonItem;
      })
      .filter((x): x is MapPolygonItem => x !== null);
  }, [
    customHierarchyItems,
    geo.infographicNodes,
    geo.selectedDistrict,
    geo.compareParams.growthAlertPct,
    resolvedGeoms,
    metricMode,
    maxTrafficTb,
    showLabels,
    labelField,
  ]);

  const hasCustomSource = useMemo(
    () =>
      Boolean(customHierarchyItems && customHierarchyItems.length > 0) ||
      Object.values(resolvedGeoms).some((v) => v.source === 'CUSTOM'),
    [customHierarchyItems, resolvedGeoms]
  );

  const handleNodeClick = (node: GeoInfographicNode) => {
    if (node.level === 'REGION') {
      onSelectRegion(node.id as RegionCode);
    } else if (node.level === 'PROVINCE') {
      onSelectProvince(node.id);
    } else if (node.level === 'DISTRICT') {
      onSelectDistrict(geo.selectedDistrict === node.id ? 'ALL' : node.id);
    }
  };

  const handleStepUp = () => {
    if (geo.selectedDistrict !== 'ALL') {
      onSelectDistrict('ALL');
    } else if (geo.selectedProvince !== 'ALL') {
      onSelectProvince('ALL');
    } else if (geo.selectedRegion !== 'ALL') {
      onSelectRegion('ALL');
    }
  };

  const levelChildLabel =
    geo.selectedRegion === 'ALL'
      ? 'ภูมิภาค (Region)'
      : geo.selectedProvince === 'ALL'
        ? 'จังหวัด (Province)'
        : 'อำเภอ / เขต (District)';

  return (
    <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
      {/* Header + Breadcrumb + Metric Switcher */}
      <div className="px-5 py-4 border-b border-[#182C50] flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-white">{geo.infographicTitleTh}</h3>
            {geo.selectedRegion !== 'ALL' && (
              <button
                type="button"
                onClick={handleStepUp}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#C5E443] bg-[#12264A] border border-[#B2D235]/30 rounded hover:bg-[#193463] transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3 h-3" />
                ย้อนระดับขึ้น
              </button>
            )}
          </div>
          {/* Interactive Geographic Drill-down Breadcrumb */}
          <div className="flex items-center gap-1 text-xs text-slate-400 flex-wrap">
            <button
              type="button"
              onClick={() => onSelectRegion('ALL')}
              className={`hover:text-[#B2D235] cursor-pointer ${
                geo.selectedRegion === 'ALL' ? 'text-[#B2D235] font-semibold' : ''
              }`}
            >
              ภาพรวมทั้งประเทศ
            </button>
            {selectedRegionObj && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
                <button
                  type="button"
                  onClick={() => onSelectProvince('ALL')}
                  className={`hover:text-[#B2D235] cursor-pointer ${
                    geo.selectedProvince === 'ALL' ? 'text-[#B2D235] font-semibold' : ''
                  }`}
                >
                  {selectedRegionObj.nameTh}
                </button>
              </>
            )}
            {selectedProvinceObj && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
                <button
                  type="button"
                  onClick={() => onSelectDistrict('ALL')}
                  className={`hover:text-[#B2D235] cursor-pointer ${
                    geo.selectedDistrict === 'ALL' ? 'text-[#B2D235] font-semibold' : ''
                  }`}
                >
                  จ.{selectedProvinceObj.nameTh}
                </button>
              </>
            )}
            {selectedDistrictObj && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
                <span className="text-[#B2D235] font-semibold">{selectedDistrictObj.nameTh}</span>
              </>
            )}
          </div>
        </div>

        {/* Interactive Metric & Label Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-md border border-[#1C3254] bg-[#071122] px-2 py-1 text-[11px]">
            <button
              type="button"
              onClick={() => setShowLabels((v) => !v)}
              className={`rounded px-2 py-0.5 font-semibold cursor-pointer ${
                showLabels
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-800 text-slate-400 border border-slate-700'
              }`}
            >
              Label: {showLabels ? 'ON' : 'OFF'}
            </button>
            {showLabels && (
              <select
                value={labelField}
                onChange={(e) => setLabelField(e.target.value)}
                className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[11px] text-sky-300"
              >
                <option value="NAME_METRIC">Name + Metric</option>
                <option value="NAME_ONLY">Name Only</option>
                <option value="METRIC_ONLY">Metric Only</option>
                {availableAttrFields.map((fk) => (
                  <option key={fk} value={fk}>
                    Field: {fk}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#071122] border border-[#1C3254] rounded-md">
          {(
            [
              { id: 'traffic_delta', label: 'Traffic Δ%' },
              { id: 'sum_traffic', label: 'Sum Traffic' },
              { id: 'users', label: 'Users Δ%' },
              { id: 'congested', label: 'Congested' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMetricMode(m.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                metricMode === m.id
                  ? 'bg-[#B2D235] text-[#061326] font-bold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
          </div>
        </div>
      </div>

      {/* Sum Traffic Before vs After Summary Strip */}
      <div className="px-5 py-3 bg-[#081327] border-b border-[#182C50] grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div>
          <div className="text-slate-400">Before ({geo.compareParams.beforeLabel})</div>
          <div className="mt-0.5 text-base font-bold font-mono tabular-nums text-slate-200">
            {geo.sumTrafficBeforeTb.toLocaleString()} TB
          </div>
        </div>
        <div>
          <div className="text-slate-400">After ({geo.compareParams.afterLabel})</div>
          <div className="mt-0.5 text-base font-bold font-mono tabular-nums text-white">
            {geo.sumTrafficAfterTb.toLocaleString()} TB
          </div>
        </div>
        <div>
          <div className="text-slate-400">Traffic Change (Before → After)</div>
          <div
            className={`mt-0.5 text-base font-bold font-mono tabular-nums ${
              geo.sumTrafficDeltaPct >= geo.compareParams.growthAlertPct
                ? 'text-amber-300'
                : geo.sumTrafficDeltaPct >= 0
                  ? 'text-[#B2D235]'
                  : 'text-sky-300'
            }`}
          >
            {geo.sumTrafficDeltaPct >= 0 ? '+' : ''}
            {geo.sumTrafficDeltaPct.toFixed(1)}%
            <span className="ml-2 text-[11px] font-normal text-slate-400">
              ({geo.sumTrafficAfterTb - geo.sumTrafficBeforeTb >= 0 ? '+' : ''}
              {(geo.sumTrafficAfterTb - geo.sumTrafficBeforeTb).toFixed(1)} TB)
            </span>
          </div>
        </div>
        <div>
          <div className="text-slate-400">
            RRC Users · Window {String(geo.compareParams.startHour).padStart(2, '0')}:00–
            {String(geo.compareParams.endHour).padStart(2, '0')}:59
          </div>
          <div className="mt-0.5 text-base font-bold font-mono tabular-nums text-sky-300">
            {geo.sumUsersAfterK.toLocaleString()}K{' '}
            <span className="text-xs text-[#B2D235]">
              ({geo.sumUsersDeltaPct >= 0 ? '+' : ''}
              {geo.sumUsersDeltaPct.toFixed(1)}%)
            </span>
          </div>
        </div>
      </div>

      {/* Main Split: Boundary Choropleth Infographic + Detailed Sub-Area Breakdown Table */}
      <div className={`grid grid-cols-1 ${compact ? 'xl:grid-cols-12' : 'lg:grid-cols-12'} divide-y lg:divide-y-0 lg:divide-x divide-[#182C50]`}>
        {/* Left: OpenStreetMap / Custom Polygon Boundary Map */}
        <div className={`${compact ? 'xl:col-span-6' : 'lg:col-span-6'} p-4 flex flex-col justify-between bg-[#071122]`}>
          <div className="relative w-full">
            <TileGisMap
              center={mapCenter}
              zoom={mapZoom}
              onViewChange={(c, z) => {
                setMapCenter(c);
                setMapZoom(z);
              }}
              basemapMode={basemapMode}
              onBasemapModeChange={setBasemapMode}
              polygons={tilePolygons}
              selectedPolygonId={geo.selectedDistrict !== 'ALL' ? geo.selectedDistrict : hoveredId}
              onSelectPolygon={(id) => {
                if (customHierarchyItems) {
                  const hit = customHierarchyItems.find((c) => c.id === id);
                  if (hit?.drillTarget?.level === 'REGION') {
                    onSelectRegion(hit.drillTarget.id as RegionCode);
                    return;
                  }
                  if (hit?.drillTarget?.level === 'PROVINCE') {
                    onSelectProvince(hit.drillTarget.id);
                    return;
                  }
                  if (hit?.drillTarget?.level === 'DISTRICT') {
                    onSelectDistrict(hit.drillTarget.id);
                    return;
                  }
                }
                const node = geo.infographicNodes.find((n) => n.id === id);
                if (node) handleNodeClick(node);
              }}
              labelMinZoom={showLabels ? 4 : 99}
              height={compact ? 320 : 380}
            />
          </div>

          {/* Legend & Boundary Source Bar */}
          <div className="mt-3 pt-3 border-t border-[#182C50] flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-3 text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#15385A] border border-[#38BDF8]" />
                Normal
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#1F4B32] border border-[#B2D235]" />
                Growth
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#574014] border border-[#FBBF24]" />
                ≥+{geo.compareParams.growthAlertPct}% Alert
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#6C2232] border border-[#FB7185]" />
                Surge
              </span>
              <span className="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-300">
                {customHierarchyItems && customHierarchyItems.length > 0
                  ? `Source: Uploaded Polygons (${customHierarchyItems.length})`
                  : hasCustomSource
                    ? 'Source: Custom Polygons + OSM'
                    : 'Source: OpenStreetMap (Auto)'}
              </span>
            </div>
            {hoveredNode && (
              <div className="font-mono tabular-nums text-slate-300">
                <span className="text-white font-semibold">{hoveredNode.nameTh}</span> · 4G{' '}
                <span className="text-sky-300">{hoveredNode.sumTraffic4gTb.toFixed(1)}TB</span> · 5G{' '}
                <span className="text-[#B2D235]">{hoveredNode.sumTraffic5gTb.toFixed(1)}TB</span>
              </div>
            )}
          </div>
        </div>

        {/* Right: Sub-Area Sum Traffic & Before/After Breakdown Table */}
        <div className={`${compact ? 'xl:col-span-6' : 'lg:col-span-6'} flex flex-col`}>
          <div className="px-4 py-3 border-b border-[#182C50] flex items-center justify-between gap-2 bg-[#09152B]">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Layers className="w-3.5 h-3.5 text-[#B2D235]" />
              <span>ข้อมูลย่อยระดับ {levelChildLabel}</span>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              {sortedNodes.length} พื้นที่ · คลิกแถวเพื่อเจาะลึก
            </span>
          </div>

          <div className="overflow-x-auto flex-1 max-h-[380px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-[#0B172C] text-slate-400 border-b border-[#182C50]">
                <tr>
                  <th className="py-2.5 px-3 text-left font-medium">{levelChildLabel}</th>
                  <th className="py-2.5 px-2 text-right font-medium">Before</th>
                  <th className="py-2.5 px-2 text-right font-medium">After (TB)</th>
                  <th className="py-2.5 px-2 text-right font-medium">Δ%</th>
                  <th className="py-2.5 px-2 text-right font-medium">4G / 5G</th>
                  <th className="py-2.5 px-3 text-right font-medium">Cong.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152847]">
                {sortedNodes.map((node) => {
                  const isActiveRow =
                    node.level === 'DISTRICT' && geo.selectedDistrict === node.id;
                  const share5gPct =
                    node.sumTrafficAfterTb > 0
                      ? Math.round((node.sumTraffic5gTb / node.sumTrafficAfterTb) * 100)
                      : 0;
                  return (
                    <tr
                      key={node.id}
                      onClick={() => handleNodeClick(node)}
                      onMouseEnter={() => setHoveredId(node.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      className={`cursor-pointer transition-colors ${
                        isActiveRow
                          ? 'bg-[#142B52]'
                          : 'hover:bg-[#102242]'
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-100 leading-tight">
                          {node.nameTh}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          CSSR {node.cssrPct.toFixed(2)}% · PRB {node.prbUtilPct.toFixed(1)}%
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-400">
                        {node.sumTrafficBeforeTb.toFixed(1)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-white">
                        {node.sumTrafficAfterTb.toFixed(1)}
                      </td>
                      <td
                        className={`py-2.5 px-2 text-right font-mono tabular-nums font-semibold ${
                          node.trafficDeltaPct >= geo.compareParams.growthAlertPct * 1.4
                            ? 'text-rose-400'
                            : node.trafficDeltaPct >= geo.compareParams.growthAlertPct
                              ? 'text-amber-300'
                              : node.trafficDeltaPct >= 0
                                ? 'text-[#B2D235]'
                                : 'text-sky-300'
                        }`}
                      >
                        {node.trafficDeltaPct >= 0 ? '+' : ''}
                        {node.trafficDeltaPct.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-2 text-right">
                        <div className="font-mono tabular-nums text-[11px] text-slate-300">
                          {100 - share5gPct}% / <span className="text-[#B2D235]">{share5gPct}%</span>
                        </div>
                        <div className="mt-1 h-1.5 w-16 ml-auto bg-[#152847] rounded-full overflow-hidden flex">
                          <div
                            className="bg-sky-400 h-full"
                            style={{ width: `${100 - share5gPct}%` }}
                          />
                          <div
                            className="bg-[#B2D235] h-full"
                            style={{ width: `${share5gPct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <span
                          className={
                            node.congestedSectors >= 4
                              ? 'text-rose-400 font-semibold'
                              : node.congestedSectors >= 1
                                ? 'text-amber-300 font-semibold'
                                : 'text-slate-400'
                          }
                        >
                          {node.congestedSectors}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
