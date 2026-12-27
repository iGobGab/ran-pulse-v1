import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  MapPin,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import type {
  AfterPeriodPreset,
  BeforePeriodPreset,
  HealthStatus,
  LocationBoundaryZone,
  ManagedPolygon,
  NetworkOverviewResponse,
  RegionCode,
} from '../../shared/types';
import { ApiError, ranApi, type IdentityOption } from '../api/client';
import { AccessDeniedPanel } from './AccessDeniedPanel';
import { TrafficInfographicMap } from './TrafficInfographicMap';

type OverviewTab = 'executive' | 'traffic' | '4g' | '5g' | 'transport' | 'deep';

interface ExecutiveOverviewProps {
  actor: IdentityOption;
  onSelectArea: (areaId: string, worstCellId?: string | null) => void;
  onOpenServingCellManager: (zoneId?: string) => void;
}

function StatusLabel({ status }: { status: HealthStatus }) {
  if (status === 'CRITICAL') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-400 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        Action Required
      </span>
    );
  }
  if (status === 'DEGRADED') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        Close Monitoring
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B2D235] whitespace-nowrap">
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
      Normal
    </span>
  );
}

// Offline Mass Transit Corridor Map (Dark Blue AIS CI)
function OfflineCorridorMiniMap({
  zones,
  onSelectZone,
}: {
  zones: LocationBoundaryZone[];
  onSelectZone: (zoneId: string) => void;
}) {
  const minLng = 100.47;
  const maxLng = 100.8;
  const minLat = 13.64;
  const maxLat = 13.94;

  const project = (lat: number, lng: number) => ({
    x: ((lng - minLng) / (maxLng - minLng)) * 420 + 20,
    y: ((maxLat - lat) / (maxLat - minLat)) * 310 + 20,
  });

  return (
    <div className="relative bg-[#071122] border border-[#1C3254] rounded-md overflow-hidden">
      <svg viewBox="0 0 460 350" className="w-full h-[290px] block">
        <rect width="460" height="350" fill="#071122" />
        {[70, 140, 210, 280].map((y) => (
          <line key={`h-${y}`} x1="0" y1={y} x2="460" y2={y} stroke="#112342" strokeWidth="1" />
        ))}
        {[92, 184, 276, 368].map((x) => (
          <line key={`v-${x}`} x1={x} y1="0" x2={x} y2="350" stroke="#112342" strokeWidth="1" />
        ))}
        {/* Chao Phraya River */}
        <path
          d="M 105 0 C 110 75, 92 140, 108 195 C 122 238, 86 285, 118 350"
          fill="none"
          stroke="#13335A"
          strokeWidth="12"
          strokeLinecap="round"
        />
        {/* Transit Corridors */}
        {zones.map((z) => {
          const pts = z.polygon
            .map((p) => {
              const pr = project(p.lat, p.lng);
              return `${pr.x.toFixed(1)},${pr.y.toFixed(1)}`;
            })
            .join(' ');
          const cLat = z.polygon.reduce((s, p) => s + p.lat, 0) / Math.max(1, z.polygon.length);
          const cLng = z.polygon.reduce((s, p) => s + p.lng, 0) / Math.max(1, z.polygon.length);
          const cp = project(cLat, cLng);
          const health = z.kpiSummary?.health ?? 'HEALTHY';
          const fill =
            health === 'CRITICAL'
              ? 'rgba(244, 63, 94, 0.34)'
              : health === 'DEGRADED'
                ? 'rgba(245, 158, 11, 0.32)'
                : 'rgba(178, 210, 53, 0.25)';
          const stroke =
            health === 'CRITICAL'
              ? '#FB7185'
              : health === 'DEGRADED'
                ? '#FBBF24'
                : '#B2D235';

          return (
            <g
              key={z.zoneId}
              onClick={() => onSelectZone(z.zoneId)}
              className="cursor-pointer"
            >
              <polygon points={pts} fill={fill} stroke={stroke} strokeWidth="1.6" />
              <circle cx={cp.x} cy={cp.y} r="3.5" fill={stroke} />
              <text
                x={cp.x}
                y={cp.y - 7}
                textAnchor="middle"
                fill="#E2E8F0"
                fontSize="8.5"
                fontWeight="700"
              >
                {z.routeCode || z.nameTh.slice(0, 10)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="px-3 py-2 border-t border-[#182C50] bg-[#0B172C] flex items-center justify-between text-[11px] text-slate-400">
        <span>Offline Corridor GIS · {zones.length} Master Boundaries</span>
        <span className="font-mono text-[#B2D235]">Click boundary to edit</span>
      </div>
    </div>
  );
}

const TOOLTIP_STYLE = {
  backgroundColor: '#0A162D',
  borderColor: '#254270',
  borderRadius: '6px',
  fontSize: '12px',
  color: '#F1F5F9',
};

export function ExecutiveOverview({
  actor,
  onSelectArea,
  onOpenServingCellManager,
}: ExecutiveOverviewProps) {
  const [tab, setTab] = useState<OverviewTab>('executive');
  const [region, setRegion] = useState<RegionCode | 'ALL'>('ALL');
  const [province, setProvince] = useState<string>('ALL');
  const [district, setDistrict] = useState<string>('ALL');

  // Adjustable Before/After Traffic Comparison Parameters
  const [beforePreset, setBeforePreset] = useState<BeforePeriodPreset>('YESTERDAY');
  const [afterPreset, setAfterPreset] = useState<AfterPeriodPreset>('TODAY_DEC26');
  const [startHour, setStartHour] = useState<number>(0);
  const [endHour, setEndHour] = useState<number>(23);
  const [growthAlertPct, setGrowthAlertPct] = useState<number>(10);

  const [data, setData] = useState<NetworkOverviewResponse | null>(null);
  const [managedPolygons, setManagedPolygons] = useState<ManagedPolygon[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<ApiError | null>(null);

  useEffect(() => {
    ranApi
      .getPolygons(actor.userId)
      .then((res) => setManagedPolygons(res.polygons || []))
      .catch(() => {});
  }, [actor.userId]);

  const handleRegionChange = (next: RegionCode | 'ALL') => {
    setRegion(next);
    setProvince('ALL');
    setDistrict('ALL');
  };

  const handleProvinceChange = (next: string) => {
    setProvince(next);
    setDistrict('ALL');
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setAccessError(null);
    ranApi
      .getNetworkOverview(actor.userId, {
        rat: tab === '4g' ? '4G' : tab === '5g' ? '5G' : 'ALL',
        region,
        province,
        district,
        beforePreset,
        afterPreset,
        startHour,
        endHour,
        growthAlertPct,
      })
      .then((res) => {
        if (active) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setAccessError(err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err)));
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [actor.userId, tab, region, province, district, beforePreset, afterPreset, startHour, endHour, growthAlertPct]);

  const rat4g = useMemo(() => data?.ratBreakdown.find((r) => r.rat === '4G'), [data]);
  const rat5g = useMemo(() => data?.ratBreakdown.find((r) => r.rat === '5G'), [data]);
  const rat3g = useMemo(() => data?.ratBreakdown.find((r) => r.rat === '3G'), [data]);

  if (accessError) {
    return (
      <AccessDeniedPanel
        code={accessError.code}
        message={accessError.message}
        requiredPermission={accessError.requiredPermission}
        actorRole={actor.role}
      />
    );
  }

  if (loading && !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-14 bg-[#0B172C] border border-[#1C3254] rounded-lg" />
        <div className="h-28 bg-[#0B172C] border border-[#1C3254] rounded-lg" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 bg-[#0B172C] border border-[#1C3254] rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { geoHierarchy } = data;
  const overallHealth: HealthStatus =
    data.summary.criticalCells > 15 || data.summary.cssrRatioPct < 98.0
      ? 'CRITICAL'
      : data.summary.degradedCells > 0 || data.summary.trafficDeltaYesterdayPct >= growthAlertPct
        ? 'DEGRADED'
        : 'HEALTHY';

  const activeScopeTitle =
    geoHierarchy.selectedDistrict !== 'ALL'
      ? geoHierarchy.districts.find((d) => d.id === geoHierarchy.selectedDistrict)?.nameTh || ''
      : geoHierarchy.selectedProvince !== 'ALL'
        ? `จ.${geoHierarchy.provinces.find((p) => p.id === geoHierarchy.selectedProvince)?.nameTh || ''}`
        : geoHierarchy.selectedRegion !== 'ALL'
          ? geoHierarchy.regions.find((r) => r.code === geoHierarchy.selectedRegion)?.nameTh || ''
          : 'ภาพรวมทั้งประเทศ (Nationwide)';

  return (
    <div className="space-y-5">
      {/* Top Title + Segmented Layer Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            AIS 5G Radio & Traffic Monitoring — {activeScopeTitle}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>New Year Festival 2027</span>
            <span aria-hidden="true">·</span>
            <span>Ratio-of-Sums KPI</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-300">
              {geoHierarchy.compareParams.beforeLabel} vs {geoHierarchy.compareParams.afterLabel}
            </span>
          </div>
        </div>

        {/* Interactive View Tabs */}
        <div className="flex items-center gap-1 p-1 bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-x-auto max-w-full">
          {(
            [
              { id: 'executive', label: 'Executive Summary' },
              { id: 'traffic', label: 'Traffic Infographic' },
              { id: '4g', label: '4G LTE' },
              { id: '5g', label: '5G NR' },
              { id: 'transport', label: 'Main Road & Transit' },
              { id: 'deep', label: 'Multi-KPI Charts' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-[#B2D235] text-[#061326]'
                  : 'text-slate-300 hover:text-white hover:bg-[#132647]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Geographic Hierarchy Selector + Adjustable Before/After Traffic Parameter Bar */}
      <section className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-4 space-y-3">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          {/* Hierarchy Filter: Overview -> Region -> Province -> District */}
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                Region (ภาค)
              </label>
              <select
                value={region}
                onChange={(e) => handleRegionChange(e.target.value as RegionCode | 'ALL')}
                className="w-full h-9 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
              >
                <option value="ALL">ภาพรวม (All Regions)</option>
                {geoHierarchy.regions.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.nameTh} ({r.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                Province (จังหวัด)
              </label>
              <select
                value={province}
                disabled={region === 'ALL'}
                onChange={(e) => handleProvinceChange(e.target.value)}
                className="w-full h-9 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded-md text-slate-100 disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
              >
                <option value="ALL">ทุกจังหวัดในภาค</option>
                {geoHierarchy.provinces.map((p) => (
                  <option key={p.id} value={p.id}>
                    จ.{p.nameTh}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                District (อำเภอ/เขต)
              </label>
              <select
                value={district}
                disabled={province === 'ALL'}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full h-9 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded-md text-slate-100 disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
              >
                <option value="ALL">ทุกอำเภอในจังหวัด</option>
                {geoHierarchy.districts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nameTh}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Adjustable Before / After Comparison Parameters */}
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                Before (Baseline)
              </label>
              <select
                value={beforePreset}
                onChange={(e) => setBeforePreset(e.target.value as BeforePeriodPreset)}
                className="w-full h-9 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
              >
                <option value="YESTERDAY">Yesterday (25 Dec)</option>
                <option value="LAST_WEEK_SAME_DAY">Last Week Same Day</option>
                <option value="WEEKDAY_AVG_7D">7-Day Weekday Avg</option>
                <option value="PRE_FESTIVAL_DEC18">Pre-Festival (18 Dec)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                After (Target)
              </label>
              <select
                value={afterPreset}
                onChange={(e) => setAfterPreset(e.target.value as AfterPeriodPreset)}
                className="w-full h-9 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
              >
                <option value="TODAY_DEC26">Today (26 Dec)</option>
                <option value="EVENT_PEAK_DEC25">Event Peak (25 Dec)</option>
                <option value="NEWYEAR_EVE_DEC31">New Year Eve (31 Dec)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                Hour Window
              </label>
              <select
                value={`${startHour}-${endHour}`}
                onChange={(e) => {
                  const [s, en] = e.target.value.split('-').map(Number);
                  setStartHour(s);
                  setEndHour(en);
                }}
                className="w-full h-9 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded-md text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
              >
                <option value="0-23">00:00–23:59 (Full Day)</option>
                <option value="0-8">00:00–08:59 (Morning)</option>
                <option value="18-22">18:00–22:59 (Peak Hour)</option>
                <option value="9-17">09:00–17:59 (Daytime)</option>
              </select>
            </div>
            <div>
              <label className="flex items-center justify-between text-[11px] font-medium text-slate-400 mb-1">
                <span className="inline-flex items-center gap-1">
                  <SlidersHorizontal className="w-3 h-3 text-[#B2D235]" />
                  Alert Δ%
                </span>
                <span className="font-mono text-[#B2D235]">≥+{growthAlertPct}%</span>
              </label>
              <input
                type="range"
                min={4}
                max={25}
                step={1}
                value={growthAlertPct}
                onChange={(e) => setGrowthAlertPct(Number(e.target.value))}
                className="w-full h-9 accent-[#B2D235] cursor-pointer"
              />
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* TAB 1: EXECUTIVE SUMMARY                                            */}
      {/* =================================================================== */}
      {tab === 'executive' && (
        <div className="space-y-5">
          {/* Top Overview Map: Interactive Geographic Traffic Map (Region -> Province -> District -> Subdistrict) */}
          <TrafficInfographicMap
            geo={geoHierarchy}
            managedPolygons={managedPolygons}
            onSelectRegion={handleRegionChange}
            onSelectProvince={handleProvinceChange}
            onSelectDistrict={setDistrict}
          />

          {/* Executive Health Narrative Banner */}
          <section
            className={`rounded-lg border p-5 flex flex-col lg:flex-row lg:items-center gap-5 ${
              overallHealth === 'CRITICAL'
                ? 'bg-[#251223] border-rose-500/40'
                : overallHealth === 'DEGRADED'
                  ? 'bg-[#221E12] border-amber-400/40'
                  : 'bg-[#0F2323] border-[#B2D235]/40'
            }`}
          >
            <div className="shrink-0">
              <div
                className={`px-4 py-2.5 rounded-md text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap ${
                  overallHealth === 'CRITICAL'
                    ? 'bg-rose-600 text-white'
                    : overallHealth === 'DEGRADED'
                      ? 'bg-amber-400 text-[#061326]'
                      : 'bg-[#B2D235] text-[#061326]'
                }`}
              >
                {overallHealth === 'CRITICAL' ? (
                  <XCircle className="w-4 h-4" />
                ) : overallHealth === 'DEGRADED' ? (
                  <AlertTriangle className="w-4 h-4" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {overallHealth === 'CRITICAL'
                  ? 'Action Required'
                  : overallHealth === 'DEGRADED'
                    ? 'Close Monitoring'
                    : 'Normal'}
              </div>
            </div>

            <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2 text-xs">
              <div className="md:col-span-2 text-sm font-semibold text-white">
                {activeScopeTitle}:{' '}
                {overallHealth === 'HEALTHY'
                  ? 'All 4G/5G network layers are operating within SLA thresholds.'
                  : `Detected ${data.summary.criticalCells} congested sectors & Traffic ${
                      data.summary.trafficDeltaYesterdayPct >= 0 ? '+' : ''
                    }${data.summary.trafficDeltaYesterdayPct.toFixed(1)}% vs ${geoHierarchy.compareParams.beforeLabel}.`}
              </div>
              <div className="text-slate-300">
                <span className="font-semibold text-white">Connect & stay connected:</span> 4G CSSR{' '}
                <span className="font-mono text-[#B2D235]">{rat4g?.cssrRatioPct.toFixed(2)}%</span> · 5G
                CSSR <span className="font-mono text-[#B2D235]">{rat5g?.cssrRatioPct.toFixed(2)}%</span>{' '}
                · DCR <span className="font-mono text-sky-300">{data.summary.dcrRatioPct.toFixed(2)}%</span>
              </div>
              <div className="text-slate-300">
                <span className="font-semibold text-white">Traffic Before → After:</span>{' '}
                <span className="font-mono text-slate-200">
                  {geoHierarchy.sumTrafficBeforeTb.toLocaleString()} TB →{' '}
                  {geoHierarchy.sumTrafficAfterTb.toLocaleString()} TB
                </span>{' '}
                (
                <span className="font-mono text-[#B2D235] font-semibold">
                  {geoHierarchy.sumTrafficDeltaPct >= 0 ? '+' : ''}
                  {geoHierarchy.sumTrafficDeltaPct.toFixed(1)}%
                </span>
                )
              </div>
            </div>
          </section>

          {/* 3x3 Network Health Matrix (4G LTE / 5G NR / Main Roads) */}
          <section className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#182C50] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Network Health Matrix — {activeScopeTitle}
              </h2>
              <span className="text-xs font-mono text-slate-400">
                {data.summary.totalCells.toLocaleString()} Sectors Monitored
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#081327] text-slate-400 border-b border-[#182C50]">
                  <tr>
                    <th className="py-2.5 px-5 text-left font-medium w-44">Network Layer</th>
                    <th className="py-2.5 px-4 text-left font-medium">Accessibility (CSSR)</th>
                    <th className="py-2.5 px-4 text-left font-medium">Retainability (DCR)</th>
                    <th className="py-2.5 px-4 text-left font-medium">
                      Congestion & Traffic Growth
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152847]">
                  <tr className="hover:bg-[#0E1E3B]">
                    <td className="py-3.5 px-5">
                      <div className="font-semibold text-sky-300">4G LTE</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {rat4g?.totalCells.toLocaleString()} sectors
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <StatusLabel
                          status={(rat4g?.cssrRatioPct ?? 99.8) < 98.5 ? 'CRITICAL' : 'HEALTHY'}
                        />
                        <span className="text-base font-bold font-mono tabular-nums text-white">
                          {rat4g?.cssrRatioPct.toFixed(2)}%
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        RRC × E-RAB · VoLTE 99.94%
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <StatusLabel
                          status={(rat4g?.dcrRatioPct ?? 0.1) > 1.5 ? 'CRITICAL' : 'HEALTHY'}
                        />
                        <span className="text-base font-bold font-mono tabular-nums text-white">
                          {rat4g?.dcrRatioPct.toFixed(2)}%
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        E-RAB Data Drop · VoLTE Drop 0.02%
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <span className="text-base font-bold font-mono tabular-nums text-sky-300">
                          {rat4g?.trafficTb.toLocaleString()} TB
                        </span>
                        <span className="font-mono font-semibold text-[#B2D235]">
                          {rat4g && rat4g.trafficDeltaPct >= 0 ? '+' : ''}
                          {rat4g?.trafficDeltaPct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        PRB DL {rat4g?.prbWeightedPct.toFixed(1)}% · DL Speed{' '}
                        {rat4g?.dlThroughputMbps.toFixed(1)} Mbps
                      </div>
                    </td>
                  </tr>

                  <tr className="hover:bg-[#0E1E3B]">
                    <td className="py-3.5 px-5">
                      <div className="font-semibold text-[#B2D235]">5G NR (NSA + SA)</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {rat5g?.totalCells.toLocaleString()} sectors
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <StatusLabel
                          status={(rat5g?.cssrRatioPct ?? 99.7) < 98.5 ? 'DEGRADED' : 'HEALTHY'}
                        />
                        <span className="text-base font-bold font-mono tabular-nums text-white">
                          {rat5g?.cssrRatioPct.toFixed(2)}%
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        SgNB Add 99.84% · SA RRC 99.72%
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <StatusLabel
                          status={(rat5g?.dcrRatioPct ?? 0.1) > 1.2 ? 'DEGRADED' : 'HEALTHY'}
                        />
                        <span className="text-base font-bold font-mono tabular-nums text-white">
                          {rat5g?.dcrRatioPct.toFixed(2)}%
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        NSA Drop 0.04% · SA Drop 0.02%
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <span className="text-base font-bold font-mono tabular-nums text-[#B2D235]">
                          {rat5g?.trafficTb.toLocaleString()} TB
                        </span>
                        <span className="font-mono font-semibold text-[#B2D235]">
                          {rat5g && rat5g.trafficDeltaPct >= 0 ? '+' : ''}
                          {rat5g?.trafficDeltaPct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        PRB DL {rat5g?.prbWeightedPct.toFixed(1)}% · DL Speed{' '}
                        {rat5g?.dlThroughputMbps.toFixed(1)} Mbps
                      </div>
                    </td>
                  </tr>

                  <tr className="hover:bg-[#0E1E3B]">
                    <td className="py-3.5 px-5">
                      <div className="font-semibold text-amber-300">Main Roads & Transit</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {data.transportZones.length} Master Polygons
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusLabel
                        status={
                          data.transportZones.some((z) => z.kpiSummary?.health === 'CRITICAL')
                            ? 'DEGRADED'
                            : 'HEALTHY'
                        }
                      />
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Expressways · BTS/MRT · Airports · Piers
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-mono tabular-nums text-slate-200 font-semibold">
                        {data.transportZones.reduce((s, z) => s + z.servingCellIds.length, 0)} Synced
                        Serving Cells
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Live from Serving Cell Master Data
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenServingCellManager()}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B2D235] hover:text-[#D1F052] cursor-pointer"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        Manage Serving Cells & Event Template
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Bottom Split: Congested Sectors by Hour + Active Event / Needs Attention */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-[#0B172C] border border-[#1C3254] rounded-lg p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">Congested Sectors by Hour</h3>
                  <p className="text-xs text-slate-400">
                    4G LTE (Cyan) vs 5G NR (AIS Lime) sectors exceeding 85% PRB utilization
                  </p>
                </div>
              </div>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.hourlyTrend}>
                    <CartesianGrid stroke="#16294A" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="hourLabel" stroke="#64748B" fontSize={11} />
                    <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Bar dataKey="congested4g" name="4G Congested" stackId="a" fill="#38BDF8" radius={[2, 2, 0, 0]} />
                    <Bar dataKey="congested5g" name="5G Congested" stackId="a" fill="#B2D235" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 bg-[#0B172C] border border-[#1C3254] rounded-lg p-5 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-white">Needs Attention (Event & Culprit)</h3>
                <span className="text-xs font-mono text-amber-300">
                  {data.areas.filter((a) => a.health !== 'HEALTHY').length} Zones
                </span>
              </div>
              <div className="space-y-2.5 flex-1">
                {data.areas.map((area) => (
                  <button
                    key={area.areaId}
                    type="button"
                    onClick={() => onSelectArea(area.areaId, area.worstCellId)}
                    className="w-full text-left p-3 rounded-md bg-[#081327] border border-[#1A3054] hover:border-[#B2D235]/60 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">
                        {area.areaName} — {area.eventName}
                      </span>
                      <StatusLabel status={area.health} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono text-slate-400">
                      <span>
                        CSSR {area.cssrRatioPct.toFixed(2)}% · PRB {area.prbWeightedPct.toFixed(1)}%
                      </span>
                      <span className="text-[#B2D235]">RCA Drill-down →</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: DEDICATED TRAFFIC MONITORING INFOGRAPHIC                     */}
      {/* =================================================================== */}
      {tab === 'traffic' && (
        <div className="space-y-5">
          <TrafficInfographicMap
            geo={geoHierarchy}
            managedPolygons={managedPolygons}
            onSelectRegion={handleRegionChange}
            onSelectProvince={handleProvinceChange}
            onSelectDistrict={setDistrict}
          />

          {/* Before vs After Bar Comparison across Active Geographic Nodes */}
          <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Sum Traffic Comparison (Before vs After) — {activeScopeTitle}
                </h3>
                <p className="text-xs text-slate-400">
                  Comparing {geoHierarchy.compareParams.beforeLabel} (Slate Blue) against{' '}
                  {geoHierarchy.compareParams.afterLabel} (AIS Lime)
                </p>
              </div>
              <div className="font-mono text-xs text-[#B2D235]">
                Alert Threshold: ≥+{growthAlertPct}%
              </div>
            </div>
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={geoHierarchy.infographicNodes}>
                  <CartesianGrid stroke="#16294A" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="nameTh" stroke="#94A3B8" fontSize={11} />
                  <YAxis stroke="#94A3B8" fontSize={11} unit=" TB" />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar
                    dataKey="sumTrafficBeforeTb"
                    name={`Before (${geoHierarchy.compareParams.beforeLabel})`}
                    fill="#335C8E"
                    radius={[3, 3, 0, 0]}
                  />
                  <Bar
                    dataKey="sumTrafficAfterTb"
                    name={`After (${geoHierarchy.compareParams.afterLabel})`}
                    fill="#B2D235"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3 & 4: 4G LTE / 5G NR 3-COLUMN BENTO OVERVIEW                   */}
      {/* =================================================================== */}
      {(tab === '4g' || tab === '5g') && (
        <div className="space-y-5">
          {/* 3 Pillar KPI Cards (Accessibility / Retainability / Utilization & Traffic) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">
                  Accessibility · {tab === '4g' ? '4G LTE' : '5G NR'}
                </span>
                <StatusLabel
                  status={
                    ((tab === '4g' ? rat4g?.cssrRatioPct : rat5g?.cssrRatioPct) ?? 99.5) < 98.5
                      ? 'DEGRADED'
                      : 'HEALTHY'
                  }
                />
              </div>
              <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-white">
                {(tab === '4g' ? rat4g?.cssrRatioPct : rat5g?.cssrRatioPct)?.toFixed(2)}%
              </div>
              <div className="mt-2 text-xs text-slate-400">
                {tab === '4g'
                  ? 'RRC 99.94% · E-RAB 99.91% · VoLTE 99.96%'
                  : 'NSA SgNB Add 99.84% · SA RRC 99.72% · VoNR 99.95%'}
              </div>
            </div>

            <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">
                  Retainability · {tab === '4g' ? '4G LTE' : '5G NR'}
                </span>
                <StatusLabel status="HEALTHY" />
              </div>
              <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-white">
                {(tab === '4g' ? rat4g?.dcrRatioPct : rat5g?.dcrRatioPct)?.toFixed(2)}%
              </div>
              <div className="mt-2 text-xs text-slate-400">
                {tab === '4g'
                  ? 'E-RAB Drop 0.04% · RRC Drop 0.06% · VoLTE Drop 0.01%'
                  : 'NSA Drop 0.04% · SA Drop 0.02% · VoNR Drop 0.05%'}
              </div>
            </div>

            <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">
                  Utilization & Traffic · {activeScopeTitle}
                </span>
                <span className="font-mono text-xs font-semibold text-[#B2D235]">
                  {((tab === '4g' ? rat4g?.trafficDeltaPct : rat5g?.trafficDeltaPct) ?? 0) >= 0
                    ? '+'
                    : ''}
                  {(tab === '4g' ? rat4g?.trafficDeltaPct : rat5g?.trafficDeltaPct)?.toFixed(1)}%
                </span>
              </div>
              <div className="mt-2 text-3xl font-bold font-mono tabular-nums text-[#B2D235]">
                {(tab === '4g' ? rat4g?.trafficTb : rat5g?.trafficTb)?.toLocaleString()} TB
              </div>
              <div className="mt-2 text-xs font-mono text-slate-400">
                PRB DL {(tab === '4g' ? rat4g?.prbWeightedPct : rat5g?.prbWeightedPct)?.toFixed(1)}% ·
                Speed {(tab === '4g' ? rat4g?.dlThroughputMbps : rat5g?.dlThroughputMbps)?.toFixed(1)}{' '}
                Mbps
              </div>
            </div>
          </div>

          {/* Embedded Traffic Infographic Map (Compact) + RRC User Trend & Top Sectors */}
          <TrafficInfographicMap
            geo={geoHierarchy}
            managedPolygons={managedPolygons}
            onSelectRegion={handleRegionChange}
            onSelectProvince={handleProvinceChange}
            onSelectDistrict={setDistrict}
            compact
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* RRC User Trend */}
            <div className="lg:col-span-5 bg-[#0B172C] border border-[#1C3254] rounded-lg p-5">
              <h3 className="text-sm font-semibold text-white mb-1">
                {tab === '4g' ? '4G LTE' : '5G NR'} RRC User Trend ({activeScopeTitle})
              </h3>
              <p className="text-xs text-slate-400 mb-3">
                After ({geoHierarchy.compareParams.afterLabel}) vs Before (
                {geoHierarchy.compareParams.beforeLabel})
              </p>
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.hourlyTrend}>
                    <CartesianGrid stroke="#16294A" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="hourLabel" stroke="#64748B" fontSize={11} />
                    <YAxis stroke="#64748B" fontSize={11} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Line
                      type="monotone"
                      dataKey="rrcUsersPrevDayK"
                      name="Before Baseline"
                      stroke="#64748B"
                      strokeDasharray="4 4"
                      dot={false}
                      strokeWidth={1.8}
                    />
                    <Line
                      type="monotone"
                      dataKey="rrcUsersK"
                      name="After Target"
                      stroke={tab === '4g' ? '#38BDF8' : '#B2D235'}
                      dot={false}
                      strokeWidth={2.4}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Top 10 Traffic Sectors */}
            <div className="lg:col-span-7 bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#182C50] flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">
                  Top Traffic {tab === '4g' ? '4G' : '5G'} Sectors
                </h3>
                <span className="text-xs font-mono text-slate-400">Click row for RCA</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#081327] text-slate-400 border-b border-[#182C50]">
                    <tr>
                      <th className="py-2 px-3 text-left">#</th>
                      <th className="py-2 px-3 text-left">Sector & Location</th>
                      <th className="py-2 px-3 text-right">Traffic GB</th>
                      <th className="py-2 px-3 text-right">Δ Before</th>
                      <th className="py-2 px-3 text-right">PRB %</th>
                      <th className="py-2 px-3 text-right">Users</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#152847]">
                    {data.topTrafficSectors.map((row) => (
                      <tr
                        key={row.cellId}
                        onClick={() => onSelectArea(row.areaId, row.cellId)}
                        className="hover:bg-[#102242] cursor-pointer"
                      >
                        <td className="py-2 px-3 font-mono text-slate-400">{row.rank}</td>
                        <td className="py-2 px-3">
                          <div className="font-mono font-semibold text-white flex items-center gap-2">
                            <span>{row.cellId}</span>
                            {row.roadBadge && (
                              <span className="text-[10px] font-sans text-sky-300">
                                {row.roadBadge}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate max-w-[230px]">
                            {row.locationLabelTh}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-white font-semibold">
                          {row.trafficGb.toFixed(1)}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                            row.deltaYesterdayPct >= 0 ? 'text-[#B2D235]' : 'text-sky-300'
                          }`}
                        >
                          {row.deltaYesterdayPct >= 0 ? '+' : ''}
                          {row.deltaYesterdayPct.toFixed(1)}%
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono tabular-nums ${
                            row.prbUtilPct >= 85 ? 'text-rose-400 font-semibold' : 'text-slate-300'
                          }`}
                        >
                          {row.prbUtilPct.toFixed(1)}%
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-300">
                          {row.sectorUsers}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 5: MAIN ROAD & MASS TRANSIT                                     */}
      {/* =================================================================== */}
      {tab === 'transport' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-4">
            <OfflineCorridorMiniMap
              zones={data.transportZones}
              onSelectZone={(zoneId) => onOpenServingCellManager(zoneId)}
            />
            <button
              type="button"
              onClick={() => onOpenServingCellManager()}
              className="w-full py-2.5 px-4 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md transition-colors cursor-pointer"
            >
              Open Serving Cell Management & Event Excel Template
            </button>
          </div>

          <div className="lg:col-span-7 bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#182C50] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Mass Transportation & Main Road Corridors ({data.transportZones.length})
              </h3>
              <span className="text-xs text-slate-400">Synced with Serving Cell Master Data</span>
            </div>
            <div className="divide-y divide-[#152847]">
              {data.transportZones.map((zone) => {
                const kpi = zone.kpiSummary;
                const barColor =
                  kpi?.health === 'CRITICAL'
                    ? 'bg-rose-500'
                    : kpi?.health === 'DEGRADED'
                      ? 'bg-amber-400'
                      : 'bg-[#B2D235]';
                return (
                  <div
                    key={zone.zoneId}
                    onClick={() => onOpenServingCellManager(zone.zoneId)}
                    className="p-4 hover:bg-[#102242] cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="px-2 py-0.5 text-[11px] font-mono font-bold bg-[#13294B] text-[#B2D235] border border-[#244577] rounded shrink-0">
                          {zone.routeCode || zone.category.slice(0, 4)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {zone.nameTh}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {zone.categoryLabelTh} · {zone.servingCellIds.length} Serving Cells ·{' '}
                            {zone.areaSqKm.toFixed(2)} km²
                          </div>
                        </div>
                      </div>
                      <StatusLabel status={kpi?.health ?? 'HEALTHY'} />
                    </div>
                    <div className="mt-2.5 h-1.5 w-full bg-[#152847] rounded-full overflow-hidden">
                      <div
                        className={`h-full ${barColor}`}
                        style={{ width: `${Math.min(100, Math.max(15, kpi?.prbWeightedPct ?? 45))}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono text-slate-400">
                      <span>
                        CSSR {kpi?.cssrRatioPct.toFixed(2)}% · DCR {kpi?.dcrRatioPct.toFixed(2)}% ·
                        PRB {kpi?.prbWeightedPct.toFixed(1)}%
                      </span>
                      <span className="text-[#B2D235]">
                        {kpi?.trafficGb.toFixed(1)} GB (
                        {kpi && kpi.trafficDeltaPct >= 0 ? '+' : ''}
                        {kpi?.trafficDeltaPct.toFixed(1)}%)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 6: MULTI-KPI DUAL-AXIS CHARTS (3G / 4G / 5G)                    */}
      {/* =================================================================== */}
      {tab === 'deep' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-5">
            <h3 className="text-sm font-semibold text-white mb-1">
              DL Traffic Volume (GB) vs CSSR (%)
            </h3>
            <p className="text-xs text-slate-400 mb-3">
              Dual-axis hourly telemetry · Threshold CSSR ≥ 98.0%
            </p>
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.hourlyTrend}>
                  <CartesianGrid stroke="#16294A" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="hourLabel" stroke="#64748B" fontSize={11} />
                  <YAxis yAxisId="left" stroke="#38BDF8" fontSize={11} />
                  <YAxis yAxisId="right" orientation="right" domain={[90, 100]} stroke="#B2D235" fontSize={11} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <ReferenceLine yAxisId="right" y={98} stroke="#F59E0B" strokeDasharray="4 4" />
                  <Bar yAxisId="left" dataKey="dlTrafficGb" name="DL Traffic (GB)" fill="#1D4E89" radius={[2, 2, 0, 0]} />
                  <Line yAxisId="right" type="monotone" dataKey="cssrRatioPct" name="CSSR (%)" stroke="#B2D235" strokeWidth={2.2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-5">
            <h3 className="text-sm font-semibold text-white mb-1">
              PRB Utilization (%) vs DL User Throughput (Mbps)
            </h3>
            <p className="text-xs text-slate-400 mb-3">
              Capacity saturation curve · PRB Alert ≥ 85.0% · 3G Layer {rat3g?.trafficTb.toFixed(1)} TB
            </p>
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.hourlyTrend}>
                  <CartesianGrid stroke="#16294A" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="hourLabel" stroke="#64748B" fontSize={11} />
                  <YAxis yAxisId="left" domain={[0, 100]} stroke="#F59E0B" fontSize={11} />
                  <YAxis yAxisId="right" orientation="right" stroke="#38BDF8" fontSize={11} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <ReferenceLine yAxisId="left" y={85} stroke="#FB7185" strokeDasharray="4 4" />
                  <Bar yAxisId="left" dataKey="prbWeightedPct" name="PRB Util (%)" fill="#223F6D" radius={[2, 2, 0, 0]} />
                  <Line yAxisId="right" type="monotone" dataKey="dlThroughputMbps" name="DL Throughput (Mbps)" stroke="#38BDF8" strokeWidth={2.2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
