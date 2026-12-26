import { useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Layers } from 'lucide-react';
import type { GeoHierarchyState, GeoInfographicNode, RegionCode } from '../../shared/types';

type MapMetricMode = 'traffic_delta' | 'sum_traffic' | 'users' | 'congested';

interface TrafficInfographicMapProps {
  geo: GeoHierarchyState;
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
  onSelectRegion,
  onSelectProvince,
  onSelectDistrict,
  compact = false,
}: TrafficInfographicMapProps) {
  const [metricMode, setMetricMode] = useState<MapMetricMode>('traffic_delta');
  const [hoveredId, setHoveredId] = useState<string | null>(null);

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

        {/* Interactive Metric Switcher */}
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
        {/* Left: SVG Boundary Infographic Map */}
        <div className={`${compact ? 'xl:col-span-6' : 'lg:col-span-6'} p-4 flex flex-col justify-between bg-[#071122]`}>
          <div className="relative w-full">
            <svg
              viewBox={geo.infographicViewBox}
              className={`w-full ${compact ? 'h-[310px]' : 'h-[370px]'} select-none`}
              role="img"
              aria-label={geo.infographicTitleTh}
            >
              {/* Subtle GIS Latitude/Longitude Grid */}
              <defs>
                <pattern id="aisGeoGrid" width="32" height="32" patternUnits="userSpaceOnUse">
                  <path
                    d="M 32 0 L 0 0 0 32"
                    fill="none"
                    stroke="#132545"
                    strokeWidth="0.7"
                  />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#aisGeoGrid)" rx="8" />

              {geo.infographicNodes.map((node) => {
                const isSelected =
                  (node.level === 'DISTRICT' && geo.selectedDistrict === node.id) ||
                  hoveredId === node.id;
                const style = getPolygonFill(
                  node,
                  metricMode,
                  geo.compareParams.growthAlertPct,
                  maxTrafficTb,
                  node.level === 'DISTRICT' && geo.selectedDistrict === node.id
                );

                const primaryMetricText =
                  metricMode === 'sum_traffic'
                    ? `${node.sumTrafficAfterTb.toFixed(0)} TB`
                    : metricMode === 'users'
                      ? `${node.usersDeltaPct >= 0 ? '+' : ''}${node.usersDeltaPct.toFixed(1)}%`
                      : metricMode === 'congested'
                        ? `${node.congestedSectors} cong`
                        : `${node.trafficDeltaPct >= 0 ? '+' : ''}${node.trafficDeltaPct.toFixed(1)}%`;

                return (
                  <g
                    key={node.id}
                    onClick={() => handleNodeClick(node)}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    className="cursor-pointer transition-opacity"
                  >
                    <path
                      d={node.svgPath}
                      fill={style.fill}
                      stroke={isSelected ? '#B2D235' : style.stroke}
                      strokeWidth={isSelected ? 2.4 : 1.3}
                      className="transition-colors duration-150"
                    />
                    <text
                      x={node.labelX}
                      y={node.labelY - 5}
                      textAnchor="middle"
                      fill="#F1F5F9"
                      fontSize={node.level === 'REGION' ? '11.5' : '10'}
                      fontWeight="700"
                    >
                      {node.nameTh.length > 16 ? `${node.nameTh.slice(0, 15)}…` : node.nameTh}
                    </text>
                    <text
                      x={node.labelX}
                      y={node.labelY + 10}
                      textAnchor="middle"
                      fill={
                        node.trafficDeltaPct >= geo.compareParams.growthAlertPct
                          ? '#FDE047'
                          : '#B2D235'
                      }
                      fontSize="10.5"
                      fontFamily="'IBM Plex Mono', monospace"
                      fontWeight="700"
                    >
                      {primaryMetricText}
                    </text>
                    {node.level === 'REGION' && (
                      <text
                        x={node.labelX}
                        y={node.labelY + 23}
                        textAnchor="middle"
                        fill="#94A3B8"
                        fontSize="9"
                        fontFamily="'IBM Plex Mono', monospace"
                      >
                        {node.sumTrafficAfterTb.toFixed(0)} TB
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Legend & Hovered Node Telemetry Bar */}
          <div className="mt-3 pt-3 border-t border-[#182C50] flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-3 text-slate-400">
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
