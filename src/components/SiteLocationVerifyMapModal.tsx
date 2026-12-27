import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
  Edit3,
  MapPin,
  Search,
  Server,
  X,
} from 'lucide-react';
import type { LatLngPoint, SiteLocationRecord } from '../../shared/types';
import { TileGisMap, type BasemapMode, type MapPointItem } from './TileGisMap';

interface SiteLocationVerifyMapModalProps {
  records: SiteLocationRecord[];
  initialRecord?: SiteLocationRecord | null;
  upsertSummary?: {
    batchId: string;
    insertedCount: number;
    updatedCount: number;
    uploadedBy: string;
  } | null;
  onClose: () => void;
  onEditRecord: (rec: SiteLocationRecord) => void;
}

export function SiteLocationVerifyMapModal({
  records,
  initialRecord,
  upsertSummary,
  onClose,
  onEditRecord,
}: SiteLocationVerifyMapModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [actionFilter, setActionFilter] = useState<'ALL' | 'INSERT' | 'UPDATE'>('ALL');
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('OSM');
  const [qgisWmsUrl, setQgisWmsUrl] = useState('http://localhost:8081/cgi-bin/qgis_mapserv.fcgi');
  const [qgisWmsLayers, setQgisWmsLayers] = useState('thailand_basemap');

  const [selectedRecord, setSelectedRecord] = useState<SiteLocationRecord | null>(
    initialRecord || records[0] || null
  );

  const [mapCenter, setMapCenter] = useState<LatLngPoint>(() =>
    initialRecord && Number.isFinite(initialRecord.LATITUDE_WGS84)
      ? { lat: initialRecord.LATITUDE_WGS84, lng: initialRecord.LONGITUDE_WGS84 }
      : { lat: 13.7563, lng: 100.5018 }
  );
  const [mapZoom, setMapZoom] = useState<number>(initialRecord ? 15 : 6.2);
  const [copiedId, setCopiedId] = useState(false);

  // Filter records by search (site_code, site_name, lat, long) and action
  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (actionFilter !== 'ALL' && r.lastAction !== actionFilter) return false;
      if (!q) return true;
      const latStr = r.LATITUDE_WGS84.toFixed(6);
      const lngStr = r.LONGITUDE_WGS84.toFixed(6);
      return (
        r.SITE_CODE.toLowerCase().includes(q) ||
        r.LOCATION_CODE.toLowerCase().includes(q) ||
        r.LOCATION_ID.toLowerCase().includes(q) ||
        r.SITE_NAME_EN.toLowerCase().includes(q) ||
        r.SITE_NAME_TH.toLowerCase().includes(q) ||
        r.LOCATION_NAME_EN.toLowerCase().includes(q) ||
        r.LOCATION_NAME_TH.toLowerCase().includes(q) ||
        latStr.includes(q) ||
        lngStr.includes(q) ||
        `${latStr},${lngStr}`.includes(q.replace(/\s+/g, ''))
      );
    });
  }, [records, searchQuery, actionFilter]);

  const mapPoints = useMemo<MapPointItem[]>(() => {
    return filteredRecords.map((r) => {
      const key = `${r.LOCATION_ID}__${r.SITE_CODE}__${r.SYSTEM}`;
      return {
        id: key,
        label: `${r.SITE_CODE} (${r.SYSTEM})`,
        sublabel: r.SITE_NAME_TH || r.SITE_NAME_EN,
        lat: r.LATITUDE_WGS84,
        lng: r.LONGITUDE_WGS84,
        color: r.lastAction === 'INSERT' ? '#38bdf8' : '#a3e635',
      };
    });
  }, [filteredRecords]);

  const selectedKey = selectedRecord
    ? `${selectedRecord.LOCATION_ID}__${selectedRecord.SITE_CODE}__${selectedRecord.SYSTEM}`
    : null;

  const recordLookup = useMemo(() => {
    const map = new Map<string, SiteLocationRecord>();
    for (const r of filteredRecords) {
      map.set(`${r.LOCATION_ID}__${r.SITE_CODE}__${r.SYSTEM}`, r);
    }
    return map;
  }, [filteredRecords]);

  const focusRecord = (rec: SiteLocationRecord, targetZoom = 16) => {
    setSelectedRecord(rec);
    setMapCenter({ lat: rec.LATITUDE_WGS84, lng: rec.LONGITUDE_WGS84 });
    setMapZoom(targetZoom);
  };

  const handleSearchEnter = () => {
    const q = searchQuery.trim();
    if (!q) return;
    // Direct "lat, lng" coordinate jump
    const coordMatch = q.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (coordMatch) {
      const lat = Number(coordMatch[1]);
      const lng = Number(coordMatch[2]);
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        setMapCenter({ lat, lng });
        setMapZoom(16);
        return;
      }
    }
    if (filteredRecords.length > 0) {
      focusRecord(filteredRecords[0], 16);
    }
  };

  const handleCopyCoords = (rec: SiteLocationRecord) => {
    navigator.clipboard?.writeText(`${rec.LATITUDE_WGS84.toFixed(6)}, ${rec.LONGITUDE_WGS84.toFixed(6)}`);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
      <div className="flex h-[92vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/70 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-lime-500/15 text-lime-400">
              <MapPin className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Verify Site Location Map (Street-Level & QGIS WMS Engine)
              </h2>
              <p className="text-xs text-slate-400">
                ค้นหาด้วย <span className="text-sky-300">site_code, site_name, lat, long</span> ·
                แสดงผล {filteredRecords.length.toLocaleString()} / {records.length.toLocaleString()} sites
              </p>
            </div>
          </div>

          {upsertSummary && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              <span>
                Batch {upsertSummary.batchId}: +{upsertSummary.insertedCount} Insert ·{' '}
                {upsertSummary.updatedCount} Update ({upsertSummary.uploadedBy})
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 bg-slate-900/90 px-5 py-2.5">
          <div className="relative flex-1 min-w-[260px]">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSearchEnter();
              }}
              placeholder="ค้นหา site_code, site_name, หรือพิกัด 13.7465, 100.5347 แล้วกด Enter เพื่อ Zoom..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1">
            {(['ALL', 'INSERT', 'UPDATE'] as const).map((act) => (
              <button
                key={act}
                type="button"
                onClick={() => setActionFilter(act)}
                className={`rounded px-2.5 py-1 text-[11px] font-medium ${
                  actionFilter === act
                    ? 'bg-lime-500/20 text-lime-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {act}
              </button>
            ))}
          </div>

          {basemapMode === 'QGIS_WMS' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Server className="h-3.5 w-3.5 text-sky-400" />
              <input
                type="text"
                value={qgisWmsUrl}
                onChange={(e) => setQgisWmsUrl(e.target.value)}
                placeholder="QGIS Server WMS URL"
                className="w-56 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-200"
              />
              <input
                type="text"
                value={qgisWmsLayers}
                onChange={(e) => setQgisWmsLayers(e.target.value)}
                placeholder="WMS Layers"
                className="w-32 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-200"
              />
            </div>
          )}
        </div>

        {/* Main Split Body */}
        <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
          {/* Interactive Tile GIS Map */}
          <div className="relative h-full min-h-[380px] p-3 lg:col-span-8">
            <TileGisMap
              center={mapCenter}
              zoom={mapZoom}
              onViewChange={(c, z) => {
                setMapCenter(c);
                setMapZoom(z);
              }}
              basemapMode={basemapMode}
              onBasemapModeChange={setBasemapMode}
              qgisWmsUrl={qgisWmsUrl}
              qgisWmsLayers={qgisWmsLayers}
              points={mapPoints}
              selectedPointId={selectedKey}
              onSelectPoint={(pt) => {
                const rec = recordLookup.get(pt.id);
                if (rec) focusRecord(rec, Math.max(mapZoom, 15));
              }}
              height="100%"
            />
          </div>

          {/* Right Panel: Selected Site & Search Results */}
          <div className="flex flex-col border-l border-slate-800 bg-slate-950/60 lg:col-span-4 overflow-hidden">
            {selectedRecord ? (
              <div className="border-b border-slate-800 bg-slate-900/70 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-lime-300">
                        {selectedRecord.SITE_CODE}
                      </span>
                      <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                        {selectedRecord.SYSTEM}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          selectedRecord.lastAction === 'INSERT'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {selectedRecord.lastAction}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-medium text-white">
                      {selectedRecord.SITE_NAME_TH || selectedRecord.SITE_NAME_EN}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {selectedRecord.TUMBOL} · {selectedRecord.AMPHUR} · {selectedRecord.PROVINCE} (
                      {selectedRecord.REGION})
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200">
                  <span>
                    {selectedRecord.LATITUDE_WGS84.toFixed(6)},{' '}
                    {selectedRecord.LONGITUDE_WGS84.toFixed(6)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyCoords(selectedRecord)}
                    className="ml-auto inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    {copiedId ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    {copiedId ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => focusRecord(selectedRecord, 17)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/25"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    Zoom Street (17x)
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditRecord(selectedRecord)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-lime-500/40 bg-lime-500/15 px-3 py-1.5 text-xs font-medium text-lime-300 hover:bg-lime-500/25"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    แก้ไข Site นี้
                  </button>
                </div>
              </div>
            ) : (
              <div className="border-b border-slate-800 p-4 text-xs text-slate-400">
                คลิกจุดบนแผนที่หรือเลือกรายการด้านล่างเพื่อตรวจสอบพิกัด
              </div>
            )}

            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <span>Matched Sites ({filteredRecords.length.toLocaleString()})</span>
              <span>Showing top 120</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
              {filteredRecords.slice(0, 120).map((rec) => {
                const key = `${rec.LOCATION_ID}__${rec.SITE_CODE}__${rec.SYSTEM}`;
                const isSel = key === selectedKey;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => focusRecord(rec, 16)}
                    className={`w-full px-4 py-2.5 text-left transition hover:bg-slate-800/50 ${
                      isSel ? 'bg-sky-500/10 border-l-2 border-l-sky-400' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-white">
                        {rec.SITE_CODE}{' '}
                        <span className="text-[10px] font-normal text-sky-400">{rec.SYSTEM}</span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {rec.LATITUDE_WGS84.toFixed(5)}, {rec.LONGITUDE_WGS84.toFixed(5)}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-slate-300">
                      {rec.SITE_NAME_TH || rec.SITE_NAME_EN}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {rec.PROVINCE} · {rec.AMPHUR} · {rec.TUMBOL}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
