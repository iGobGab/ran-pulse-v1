import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FileUp,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  ActivityCellType,
  EventTemplateMergeResponse,
  EventTemplateRow,
  LatLngPoint,
  LocationBoundaryZone,
  MassTransitCategory,
  ServingCellDirectoryResponse,
  ServingCellMatch,
} from '../../shared/types';
import { ApiError, ranApi, type IdentityOption } from '../api/client';
import { AccessDeniedPanel } from './AccessDeniedPanel';
import { OfflineSatelliteMap } from './OfflineSatelliteMap';

interface ServingCellManagementViewProps {
  actor: IdentityOption;
  initialZoneId?: string | null;
}

type WorkspaceMode = 'osm_map' | 'event_template';
type TemplateSheetTab = 'ROP_Activity_Add' | 'Activity Location Type' | 'Activity Cell Type';

const SAMPLE_IMPORT_GEOJSON = JSON.stringify(
  {
    type: 'Feature',
    properties: {
      name_th: 'สถานีรถไฟฟ้า BTS อโศก – MRT สุขุมวิท (Imported Polygon)',
      route_code: 'BTS-ASK',
    },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [100.5535, 13.7435],
          [100.5645, 13.7435],
          [100.5645, 13.7335],
          [100.5535, 13.7335],
          [100.5535, 13.7435],
        ],
      ],
    },
  },
  null,
  2
);

const EXCEL_TEMPLATE_HEADERS = [
  'Activity Name*',
  'Purpose*',
  'Region*',
  'Start Activity Date* (DD/MM/YYYY)',
  'Stop Activity Date* (DD/MM/YYYY)',
  'Owner*',
  'Cell Name*',
  'Activity Location*',
  'Activity Cell Type*',
  'Activity Location Type*',
  'Sitecode',
  'Province',
];

function parseImportedPolygon(rawText: string): {
  polygon: LatLngPoint[];
  suggestedName?: string;
  suggestedCode?: string;
} {
  const trimmed = rawText.trim();
  if (!trimmed) throw new Error('กรุณาวางข้อมูล GeoJSON หรือ WKT Polygon ก่อนนำเข้า');

  if (trimmed.toUpperCase().startsWith('POLYGON')) {
    const match = trimmed.match(/POLYGON\s*\(\((.+)\)\)/i);
    if (!match) throw new Error('รูปแบบ WKT ไม่ถูกต้อง (ต้องเป็น POLYGON((lng lat, ...)))');
    const pairs = match[1].split(',').map((s) => s.trim().split(/\s+/).map(Number));
    const polygon = pairs
      .filter((p) => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      .map(([lng, lat]) => ({ lat, lng }));
    if (polygon.length < 3) throw new Error('WKT Polygon ต้องมีอย่างน้อย 3 จุด');
    return { polygon };
  }

  const parsed = JSON.parse(trimmed);
  let coords: unknown;
  let props: Record<string, unknown> = {};

  if (parsed?.type === 'FeatureCollection' && Array.isArray(parsed.features) && parsed.features[0]) {
    const feat = parsed.features[0];
    props = feat.properties || {};
    coords = feat.geometry?.coordinates?.[0];
  } else if (parsed?.type === 'Feature') {
    props = parsed.properties || {};
    coords = parsed.geometry?.coordinates?.[0];
  } else if (parsed?.type === 'Polygon') {
    coords = parsed.coordinates?.[0];
  }

  if (!Array.isArray(coords) || coords.length < 3) {
    throw new Error('ไม่พบพิกัด Polygon ที่ถูกต้องใน GeoJSON');
  }

  const polygon: LatLngPoint[] = coords
    .map((pt: unknown) => {
      if (Array.isArray(pt) && pt.length >= 2) {
        return { lng: Number(pt[0]), lat: Number(pt[1]) };
      }
      return null;
    })
    .filter((p): p is LatLngPoint => Boolean(p && Number.isFinite(p.lat) && Number.isFinite(p.lng)));

  if (polygon.length >= 4) {
    const first = polygon[0];
    const last = polygon[polygon.length - 1];
    if (first.lat === last.lat && first.lng === last.lng) {
      polygon.pop();
    }
  }

  if (polygon.length < 3) throw new Error('Polygon ต้องมีอย่างน้อย 3 จุดที่ไม่ซ้ำกัน');

  return {
    polygon,
    suggestedName: typeof props.name_th === 'string' ? props.name_th : undefined,
    suggestedCode: typeof props.route_code === 'string' ? props.route_code : undefined,
  };
}

// Parse CSV or Tab-separated Excel paste matching ROP_Activity_Add columns
function parseEventTemplateText(raw: string): EventTemplateRow[] {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];
  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const rows: EventTemplateRow[] = [];

  lines.forEach((line, idx) => {
    const cols = line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (idx === 0 && (cols[0]?.toLowerCase().includes('activity name') || cols[6]?.toLowerCase().includes('cell name'))) {
      return;
    }
    const cellName = cols[6] || cols[0] || '';
    if (!cellName) return;

    const rawType = (cols[8] || 'Existing Cell').trim();
    const cellType: ActivityCellType =
      rawType.toLowerCase().includes('temp')
        ? 'Temp Cell'
        : rawType.toLowerCase().includes('new')
          ? 'New Cell'
          : 'Existing Cell';

    rows.push({
      rowNo: rows.length + 1,
      activityName: cols[0] || 'Newyear_2027_Event',
      purpose: cols[1] || 'Newyear2027',
      region: cols[2] || 'BMA',
      startDate: cols[3] || '26/12/2026',
      stopDate: cols[4] || '04/01/2027',
      owner: cols[5] || 'RAN Planning',
      cellName,
      activityLocation: cols[7] || 'Event Area',
      activityCellType: cellType,
      activityLocationType: cols[9] || 'Countdown Festival',
      sitecode: cols[10] || cellName.slice(0, 5),
      province: cols[11] || '-',
    });
  });

  return rows;
}

function downloadCsvFile(filename: string, headers: string[], rows: string[][]) {
  const escapeCell = (v: string) => {
    if (v.includes(',') || v.includes('"') || v.includes('\n')) {
      return `"${v.replace(/"/g, '""')}"`;
    }
    return v;
  };
  const content =
    '\uFEFF' +
    [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ServingCellManagementView({
  actor,
  initialZoneId,
}: ServingCellManagementViewProps) {
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('osm_map');
  const [directory, setDirectory] = useState<ServingCellDirectoryResponse | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<MassTransitCategory | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(initialZoneId ?? null);

  // OSM & Satellite Map state
  const [drawMode, setDrawMode] = useState(false);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [draftPolygon, setDraftPolygon] = useState<LatLngPoint[]>([]);
  const [draftNameTh, setDraftNameTh] = useState('');
  const [draftNameEn, setDraftNameEn] = useState('');
  const [draftRouteCode, setDraftRouteCode] = useState('');
  const [draftCategory, setDraftCategory] = useState<MassTransitCategory>('TRANSIT_STATION');
  const [draftSourceType, setDraftSourceType] = useState<
    'OSM_OPEN_SOURCE' | 'DRAWN_POLYGON' | 'IMPORTED_POLYGON'
  >('DRAWN_POLYGON');
  const [bufferMeters, setBufferMeters] = useState(450);

  const [matches, setMatches] = useState<ServingCellMatch[]>([]);
  const [computedAreaSqKm, setComputedAreaSqKm] = useState<number>(0);
  const [searchingSpatial, setSearchingSpatial] = useState(false);
  const [savingMaster, setSavingMaster] = useState(false);

  // GeoJSON / WKT Importer
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [manualAddCellId, setManualAddCellId] = useState('');

  // Event Area Excel Template (`ROP_Activity_Add`) + Additive Auto-Gen Merge state
  const [templateSheetTab, setTemplateSheetTab] = useState<TemplateSheetTab>('ROP_Activity_Add');
  const [templateRows, setTemplateRows] = useState<EventTemplateRow[]>([]);
  const [templatePasteText, setTemplatePasteText] = useState('');
  const [templateZoneId, setTemplateZoneId] = useState<string>('osm-stn-bts-siam');
  const [templateBufferMeters, setTemplateBufferMeters] = useState<number>(550);
  const [mergeResult, setMergeResult] = useState<EventTemplateMergeResponse | null>(null);
  const [mergingTemplate, setMergingTemplate] = useState(false);
  const [syncingTemplate, setSyncingTemplate] = useState(false);

  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<ApiError | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setAccessError(null);
    try {
      const res = await ranApi.getServingCellZones(actor.userId, 'ALL');
      setDirectory(res);
      if (res.zones.length > 0) {
        if (!selectedZoneId) {
          setSelectedZoneId(initialZoneId || res.zones[0].zoneId);
        }
        setTemplateZoneId((prev) =>
          res.zones.some((z) => z.zoneId === prev) ? prev : res.zones[0].zoneId
        );
      }
    } catch (err) {
      setAccessError(err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err)));
    } finally {
      setLoading(false);
    }
  }, [actor.userId, initialZoneId, selectedZoneId]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  useEffect(() => {
    if (initialZoneId) {
      setSelectedZoneId(initialZoneId);
      setIsCreatingNew(false);
    }
  }, [initialZoneId]);

  const activeZone: LocationBoundaryZone | null =
    !isCreatingNew && directory
      ? directory.zones.find((z) => z.zoneId === selectedZoneId) ?? directory.zones[0] ?? null
      : null;

  const runSpatialDiscovery = useCallback(
    async (polygon: LatLngPoint[], buffer: number, existingIds: string[] = []) => {
      if (polygon.length < 3) return;
      setSearchingSpatial(true);
      try {
        const res = await ranApi.spatialSearchServingCells(actor.userId, {
          polygon,
          bufferMeters: buffer,
          existingCellIds: existingIds,
        });
        setMatches(res.matches);
        setComputedAreaSqKm(res.areaSqKm);
      } catch (err) {
        if (err instanceof ApiError) {
          setFeedback({ type: 'error', message: err.message });
        }
      } finally {
        setSearchingSpatial(false);
      }
    },
    [actor.userId]
  );

  useEffect(() => {
    if (activeZone && !drawMode && !isCreatingNew) {
      setDraftPolygon(activeZone.polygon);
      setBufferMeters(activeZone.bufferMeters);
      setComputedAreaSqKm(activeZone.areaSqKm);
      runSpatialDiscovery(activeZone.polygon, activeZone.bufferMeters, activeZone.servingCellIds);
    }
  }, [activeZone?.zoneId, drawMode, isCreatingNew, runSpatialDiscovery]);

  // Run Additive Merge (User Template Base + System Auto-Gen Spatial Additions)
  const executeTemplateMerge = useCallback(
    async (rows: EventTemplateRow[], zoneId: string, buffer: number) => {
      if (rows.length === 0) return;
      setMergingTemplate(true);
      try {
        const merged = await ranApi.mergeEventTemplate(actor.userId, {
          templateRows: rows,
          zoneId,
          bufferMeters: buffer,
        });
        setMergeResult(merged);
      } catch (err) {
        setFeedback({
          type: 'error',
          message: err instanceof ApiError ? err.message : String(err),
        });
      } finally {
        setMergingTemplate(false);
      }
    },
    [actor.userId]
  );

  // Auto-load sample Event Template on first switch to Event Template tab
  const handleLoadSampleTemplate = useCallback(async () => {
    setFeedback(null);
    try {
      const sample = await ranApi.getSampleEventTemplate(actor.userId);
      setTemplateRows(sample.rows);
      await executeTemplateMerge(sample.rows, templateZoneId, templateBufferMeters);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : String(err),
      });
    }
  }, [actor.userId, executeTemplateMerge, templateBufferMeters, templateZoneId]);

  useEffect(() => {
    if (workspaceMode === 'event_template' && templateRows.length === 0 && !accessError) {
      handleLoadSampleTemplate();
    }
  }, [workspaceMode, templateRows.length, accessError, handleLoadSampleTemplate]);

  const handleStartNewPolygon = () => {
    setFeedback(null);
    setIsCreatingNew(true);
    setDrawMode(true);
    setDraftSourceType('DRAWN_POLYGON');
    setDraftPolygon([]);
    setDraftNameTh('');
    setDraftNameEn('');
    setDraftRouteCode('');
    setMatches([]);
    setComputedAreaSqKm(0);
  };

  const handleFinishDraw = async (poly: LatLngPoint[]) => {
    setDrawMode(false);
    setDraftPolygon(poly);
    await runSpatialDiscovery(poly, bufferMeters, isCreatingNew ? [] : activeZone?.servingCellIds);
  };

  const handleImportPolygonSubmit = async () => {
    setImportError(null);
    setFeedback(null);
    try {
      const { polygon, suggestedName, suggestedCode } = parseImportedPolygon(importText);
      setIsCreatingNew(true);
      setDrawMode(false);
      setDraftSourceType('IMPORTED_POLYGON');
      setDraftPolygon(polygon);
      if (suggestedName) setDraftNameTh(suggestedName);
      if (suggestedCode) setDraftRouteCode(suggestedCode);
      setShowImportPanel(false);
      await runSpatialDiscovery(polygon, bufferMeters, []);
      setFeedback({
        type: 'success',
        message: `นำเข้า Polygon สำเร็จ (${polygon.length} จุดพิกัด) — ค้นหา Serving Cell อัตโนมัติเรียบร้อยแล้ว`,
      });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleGeoFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setImportText(String(reader.result || ''));
      setImportError(null);
    };
    reader.readAsText(file);
  };

  const handleTemplateFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseEventTemplateText(text);
    if (parsed.length === 0) {
      setFeedback({
        type: 'error',
        message: 'ไม่พบแถวข้อมูล Serving Cell ในไฟล์ที่อัปโหลด กรุณาใช้รูปแบบคอลัมน์ ROP_Activity_Add',
      });
      return;
    }
    setTemplateRows(parsed);
    await executeTemplateMerge(parsed, templateZoneId, templateBufferMeters);
    setFeedback({
      type: 'success',
      message: `นำเข้า User Template "${file.name}" (${parsed.length} rows) และรวมกับ System Auto-Gen เรียบร้อยแล้ว`,
    });
  };

  const handleTemplatePasteApply = async () => {
    const parsed = parseEventTemplateText(templatePasteText);
    if (parsed.length === 0) {
      setFeedback({
        type: 'error',
        message: 'ไม่พบข้อมูลที่วางจาก Excel กรุณาคัดลอกแถวจากชีต ROP_Activity_Add',
      });
      return;
    }
    setTemplateRows(parsed);
    setTemplatePasteText('');
    await executeTemplateMerge(parsed, templateZoneId, templateBufferMeters);
    setFeedback({
      type: 'success',
      message: `วางข้อมูลจาก Excel สำเร็จ (${parsed.length} rows) และผสานกับ System Auto-Gen เรียบร้อยแล้ว`,
    });
  };

  const handleDownloadBlankTemplate = () => {
    const sampleRows = templateRows.map((r) => [
      r.activityName,
      r.purpose,
      r.region,
      r.startDate,
      r.stopDate,
      r.owner,
      r.cellName,
      r.activityLocation,
      r.activityCellType,
      r.activityLocationType,
      r.sitecode || '',
      r.province || '',
    ]);
    downloadCsvFile('ROP_Activity_Add_Template.csv', EXCEL_TEMPLATE_HEADERS, sampleRows);
  };

  const handleExportFinalMergedList = () => {
    if (!mergeResult) return;
    const includedRows = mergeResult.mergedList.filter((m) => m.included);
    const headers = [...EXCEL_TEMPLATE_HEADERS, 'List Source', 'PMS Validation'];
    const rows = includedRows.map((m) => [
      m.activityName,
      mergeResult.activitySummary.purpose,
      m.region,
      mergeResult.activitySummary.dateRange.split('–')[0]?.trim() || '26/12/2026',
      mergeResult.activitySummary.dateRange.split('–')[1]?.trim() || '04/01/2027',
      mergeResult.activitySummary.owner,
      m.cellName,
      m.activityLocation,
      m.activityCellType,
      m.activityLocationType,
      m.sitecode,
      m.province,
      m.source,
      m.pmsValidationStatus,
    ]);
    downloadCsvFile('Final_Serving_Cell_Merged_List.csv', headers, rows);
  };

  const handleToggleAutoGenRow = (cellName: string) => {
    if (!mergeResult) return;
    setMergeResult({
      ...mergeResult,
      mergedList: mergeResult.mergedList.map((entry) =>
        entry.cellName === cellName && entry.source === 'SYSTEM_AUTO_GEN'
          ? { ...entry, included: !entry.included }
          : entry
      ),
    });
  };

  const handleSyncEventTemplateToMaster = async () => {
    if (!mergeResult) return;
    const finalCellNames = mergeResult.mergedList.filter((m) => m.included).map((m) => m.cellName);
    setSyncingTemplate(true);
    setFeedback(null);
    try {
      const res = await ranApi.syncEventTemplateMaster(actor.userId, {
        zoneId: templateZoneId,
        activityName: mergeResult.activitySummary.activityName,
        finalCellNames,
      });
      await loadDirectory();
      setFeedback({
        type: 'success',
        message: `บันทึก Final Serving List สำเร็จ (${res.totalFinalCells} cells รวม User Template + Auto-Gen · Synced ${res.activeInventoryCellsSynced} active inventory cells)`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : String(err),
      });
    } finally {
      setSyncingTemplate(false);
    }
  };

  const handleToggleMatch = (cellId: string) => {
    setMatches((prev) =>
      prev.map((m) => (m.cellId === cellId ? { ...m, included: !m.included } : m))
    );
  };

  const handleManualAddCell = () => {
    if (!manualAddCellId || !directory) return;
    const existing = matches.find((m) => m.cellId === manualAddCellId);
    if (existing) {
      setMatches((prev) =>
        prev.map((m) => (m.cellId === manualAddCellId ? { ...m, included: true } : m))
      );
      setManualAddCellId('');
      return;
    }
    const cell = directory.allCells.find((c) => c.cellId === manualAddCellId);
    if (!cell) return;
    setMatches((prev) => [
      {
        cellId: cell.cellId,
        siteId: cell.siteId,
        rat: cell.rat,
        vendor: cell.vendor,
        frequencyBand: cell.frequencyBand,
        sectorAzimuth: cell.sectorAzimuth,
        lat: cell.lat,
        lng: cell.lng,
        locationLabelTh: cell.locationLabelTh,
        assignmentType: 'MANUAL',
        distanceMeters: 0,
        overlapScorePct: 100,
        included: true,
      },
      ...prev,
    ]);
    setManualAddCellId('');
  };

  const handleSaveOrSyncMaster = async () => {
    const selectedCellIds = matches.filter((m) => m.included).map((m) => m.cellId);
    if (draftPolygon.length < 3) {
      setFeedback({ type: 'error', message: 'กรุณาวาดหรือนำเข้า Polygon อย่างน้อย 3 จุดก่อนบันทึก' });
      return;
    }
    setSavingMaster(true);
    setFeedback(null);
    try {
      if (isCreatingNew) {
        if (!draftNameTh.trim()) {
          setFeedback({ type: 'error', message: 'กรุณาระบุชื่อพื้นที่ / เส้นทางก่อนสร้าง Boundary ใหม่' });
          setSavingMaster(false);
          return;
        }
        const created = await ranApi.createServingCellZone(actor.userId, {
          nameTh: draftNameTh.trim(),
          nameEn: draftNameEn.trim() || draftNameTh.trim(),
          category: draftCategory,
          sourceType: draftSourceType,
          routeCode: draftRouteCode.trim() || undefined,
          bufferMeters,
          polygon: draftPolygon,
          servingCellIds: selectedCellIds,
        });
        setIsCreatingNew(false);
        setSelectedZoneId(created.zoneId);
        await loadDirectory();
        setFeedback({
          type: 'success',
          message: `สร้างพื้นที่ "${created.nameTh}" และอัปเดต Serving Cell Master Data (${created.servingCellIds.length} cells) สำเร็จ`,
        });
      } else if (activeZone) {
        const updated = await ranApi.syncServingCellZone(actor.userId, activeZone.zoneId, {
          servingCellIds: selectedCellIds,
          polygon: draftPolygon,
          bufferMeters,
        });
        await loadDirectory();
        setFeedback({
          type: 'success',
          message: `อัปเดต Master Data ของ "${updated.nameTh}" สำเร็จ (${updated.servingCellIds.length} Serving Cells) — KPI บนหน้า Monitoring อัปเดตแล้ว`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : String(err),
      });
    } finally {
      setSavingMaster(false);
    }
  };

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

  if (loading && !directory) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-14 bg-[#0B172C] border border-[#1C3254] rounded-lg" />
        <div className="h-[520px] bg-[#0B172C] border border-[#1C3254] rounded-lg" />
      </div>
    );
  }

  if (!directory) return null;

  const filteredZones = directory.zones.filter((z) => {
    if (selectedCategory !== 'ALL' && z.category !== selectedCategory) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        z.nameTh.toLowerCase().includes(q) ||
        z.nameEn.toLowerCase().includes(q) ||
        (z.routeCode || '').toLowerCase().includes(q) ||
        z.categoryLabelTh.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const includedCount = matches.filter((m) => m.included).length;

  return (
    <div className="space-y-5">
      {/* Page Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Serving Cell Management — OSM Mass Transit & Event Excel Template
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            จัดการขอบเขตขนส่งมวลชน 10 กลุ่ม, วาด/นำเข้า Polygon บน Offline Satellite Map และผสาน
            User Event Template (`ROP_Activity_Add`) + System Auto-Gen
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0B172C] border border-[#1C3254] rounded-lg">
          <button
            type="button"
            onClick={() => setWorkspaceMode('osm_map')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              workspaceMode === 'osm_map'
                ? 'bg-[#B2D235] text-[#061326]'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            OSM Transit & Offline Satellite Map
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceMode('event_template')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              workspaceMode === 'event_template'
                ? 'bg-[#B2D235] text-[#061326]'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Event Area Template (ROP_Activity_Add) + Auto-Gen
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-[#11271F] border-[#B2D235]/50 text-[#D4F060]'
              : 'bg-[#2A1220] border-rose-500/50 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#B2D235]" />
            ) : (
              <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline opacity-80 hover:opacity-100 cursor-pointer"
          >
            ปิด
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODE 2: EVENT AREA EXCEL TEMPLATE (ROP_Activity_Add) + AUTO-GEN MERGE */}
      {/* ===================================================================== */}
      {workspaceMode === 'event_template' && (
        <div className="space-y-5">
          {/* Top Merge Formula & Upload Bar */}
          <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-[#B2D235]" />
                  Event Area Serving Cell Template (`ROP_Activity_Add`) + Additive Auto-Gen Merge
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Final Serving List ใช้รายการจาก <strong className="text-white">User Template เป็นฐานตั้งต้น 100%</strong>{' '}
                  แล้ว <strong className="text-[#B2D235]">Add เพิ่ม</strong> ด้วยรายการที่ระบบคำนวณอัตโนมัติ (System Auto-Gen) จากขอบเขตพื้นที่
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadBlankTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#12264A] border border-[#234375] hover:border-[#B2D235] rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#B2D235]" />
                  Download Excel CSV Template
                </button>
                <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#12264A] border border-[#234375] hover:border-[#B2D235] rounded-md cursor-pointer whitespace-nowrap">
                  <FileUp className="w-3.5 h-3.5 text-sky-300" />
                  Upload User CSV/TSV
                  <input
                    type="file"
                    accept=".csv,.tsv,.txt"
                    onChange={handleTemplateFileUpload}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleLoadSampleTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Load Sample Newyear 2027
                </button>
              </div>
            </div>

            {/* Excel Sheet Reference Tabs (Matches User's 3 Excel Sheets) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#182C50]">
              <div className="flex items-center gap-1 p-1 bg-[#071122] border border-[#1C3254] rounded-md">
                {(
                  [
                    'ROP_Activity_Add',
                    'Activity Location Type',
                    'Activity Cell Type',
                  ] as TemplateSheetTab[]
                ).map((sheet) => (
                  <button
                    key={sheet}
                    type="button"
                    onClick={() => setTemplateSheetTab(sheet)}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      templateSheetTab === sheet
                        ? 'bg-[#16315B] text-[#B2D235] font-semibold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Sheet: {sheet}
                  </button>
                ))}
              </div>

              {/* System Auto-Gen Spatial Source Selector */}
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="text-slate-400">Auto-Gen Boundary:</span>
                <select
                  value={templateZoneId}
                  onChange={(e) => {
                    const nextZone = e.target.value;
                    setTemplateZoneId(nextZone);
                    executeTemplateMerge(templateRows, nextZone, templateBufferMeters);
                  }}
                  className="h-8 px-2.5 bg-[#071122] border border-[#223C68] rounded text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                >
                  {directory.zones.map((z) => (
                    <option key={z.zoneId} value={z.zoneId}>
                      {z.routeCode ? `[${z.routeCode}] ` : ''}
                      {z.nameTh}
                    </option>
                  ))}
                </select>
                <span className="text-slate-400 font-mono">Buffer {templateBufferMeters}m</span>
                <input
                  type="range"
                  min={150}
                  max={1500}
                  step={50}
                  value={templateBufferMeters}
                  onChange={(e) => {
                    const nextBuf = Number(e.target.value);
                    setTemplateBufferMeters(nextBuf);
                    executeTemplateMerge(templateRows, templateZoneId, nextBuf);
                  }}
                  className="w-24 accent-[#B2D235] cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Sheet 2: Activity Location Type Reference */}
          {templateSheetTab === 'Activity Location Type' && mergeResult && (
            <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-5">
              <h3 className="text-sm font-semibold text-white mb-1">
                Master Lookup: Activity Location Type ({mergeResult.activityLocationTypes.length} Types)
              </h3>
              <p className="text-xs text-slate-400 mb-4">
                ค่ามาตรฐานสำหรับคอลัมน์ <span className="font-mono text-[#B2D235]">Activity Location Type*</span> ในไฟล์ Template
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 text-xs">
                {mergeResult.activityLocationTypes.map((t, i) => (
                  <div
                    key={t}
                    className="px-3 py-2 rounded bg-[#081327] border border-[#182C50] text-slate-200 flex items-center justify-between"
                  >
                    <span>{t}</span>
                    <span className="font-mono text-[10px] text-slate-500">{i + 1}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sheet 3: Activity Cell Type Validation Rules */}
          {templateSheetTab === 'Activity Cell Type' && mergeResult && (
            <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#182C50]">
                <h3 className="text-sm font-semibold text-white">
                  PMS Validation Condition Rules (Sheet: Activity Cell Type)
                </h3>
                <p className="text-xs text-slate-400">
                  กำหนดเงื่อนไขการตรวจสอบชื่อ Cell กับระบบ PMS ตามประเภทของ Cell ในงาน Event
                </p>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-[#081327] text-slate-400 border-b border-[#182C50]">
                  <tr>
                    <th className="py-2.5 px-5 text-left">Activity Cell Type</th>
                    <th className="py-2.5 px-5 text-left">Condition Validate Cell Type</th>
                    <th className="py-2.5 px-5 text-left">System Merge Behavior</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152847]">
                  {mergeResult.activityCellTypeRules.map((rule) => (
                    <tr key={rule.cellType}>
                      <td className="py-3 px-5 font-semibold text-white">{rule.cellType}</td>
                      <td className="py-3 px-5 font-mono text-[#B2D235]">{rule.condition}</td>
                      <td className="py-3 px-5 text-slate-300">
                        {rule.cellType === 'Existing Cell'
                          ? 'Cross-checks Cell Name against active PMS/Inventory before master sync.'
                          : 'Accepted directly into Final Serving List without blocking on PMS inventory lookup (for Mobile COW / Newly built cells).'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Sheet 1: ROP_Activity_Add + Final Merged Serving List */}
          {templateSheetTab === 'ROP_Activity_Add' && (
            <div className="space-y-5">
              {/* Paste from Excel Box */}
              <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-semibold text-slate-200">
                    Paste rows directly from Excel (`ROP_Activity_Add` — Tab or Comma separated)
                  </span>
                  <button
                    type="button"
                    onClick={handleTemplatePasteApply}
                    disabled={!templatePasteText.trim()}
                    className="px-3 py-1.5 text-xs font-semibold text-[#061326] bg-[#B2D235] disabled:opacity-40 rounded hover:bg-[#C5E443] cursor-pointer"
                  >
                    Parse & Merge with Auto-Gen
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={templatePasteText}
                  onChange={(e) => setTemplatePasteText(e.target.value)}
                  placeholder="คัดลอกแถวจาก Excel (Activity Name, Purpose, Region, Start Date, Stop Date, Owner, Cell Name, Activity Location, Activity Cell Type, Activity Location Type, Sitecode, Province) มาวางที่นี่..."
                  className="w-full p-2.5 text-xs font-mono bg-[#071122] border border-[#1E355C] rounded text-slate-200 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                />
              </div>

              {/* Merge Summary Equation Cards */}
              {mergeResult && (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                    <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-4">
                      <div className="text-[11px] text-slate-400">1. User Template Base</div>
                      <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-white">
                        {mergeResult.counts.userTemplateBase}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Preserved 100% ({mergeResult.counts.overlapBoth} also in GIS)
                      </div>
                    </div>

                    <div className="bg-[#0B172C] border border-[#B2D235]/40 rounded-lg p-4">
                      <div className="text-[11px] text-[#B2D235] font-medium flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        2. System Auto-Gen Added
                      </div>
                      <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#B2D235]">
                        +{mergeResult.counts.systemAutoGenAdded}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Added from Spatial Polygon & Beam
                      </div>
                    </div>

                    <div className="bg-[#0F243F] border border-sky-400/40 rounded-lg p-4">
                      <div className="text-[11px] text-sky-300 font-medium">
                        = Final Serving Cell List
                      </div>
                      <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-white">
                        {mergeResult.mergedList.filter((m) => m.included).length}
                      </div>
                      <div className="text-[11px] text-slate-300 mt-0.5">
                        Selected for Master Sync
                      </div>
                    </div>

                    <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-4">
                      <div className="text-[11px] text-slate-400">PMS Validated</div>
                      <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#B2D235]">
                        {mergeResult.counts.pmsValidated}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Existing Cell verified in PMS
                      </div>
                    </div>

                    <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-4">
                      <div className="text-[11px] text-slate-400">Temp / New Cell Rule</div>
                      <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-sky-300">
                        {mergeResult.counts.pmsSkippedByRule}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Bypass PMS check per Sheet 3
                      </div>
                    </div>
                  </div>

                  {/* Final Merged Serving Cell Table */}
                  <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-[#182C50] flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold text-white">
                          Final Serving Cell List ({mergeResult.mergedList.filter((m) => m.included).length}{' '}
                          Cells Ready)
                        </h3>
                        <div className="text-[11px] text-slate-400 font-mono">
                          Activity: {mergeResult.activitySummary.activityName} ·{' '}
                          {mergeResult.activitySummary.dateRange} · Owner:{' '}
                          {mergeResult.activitySummary.owner}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleExportFinalMergedList}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#12264A] border border-[#234375] hover:border-[#B2D235] rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export Final Excel CSV
                        </button>
                        <button
                          type="button"
                          onClick={handleSyncEventTemplateToMaster}
                          disabled={syncingTemplate || mergingTemplate}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {syncingTemplate ? 'Syncing...' : 'Sync Final List to Master Data'}
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-[#081327] text-slate-400 border-b border-[#182C50]">
                          <tr>
                            <th className="py-2.5 px-3 text-center w-12">Use</th>
                            <th className="py-2.5 px-3 text-left">Cell Name*</th>
                            <th className="py-2.5 px-3 text-left">Source Provenance</th>
                            <th className="py-2.5 px-3 text-left">Activity Location*</th>
                            <th className="py-2.5 px-3 text-left">Location Type*</th>
                            <th className="py-2.5 px-3 text-left">Cell Type*</th>
                            <th className="py-2.5 px-3 text-left">PMS Validation</th>
                            <th className="py-2.5 px-3 text-left">Site / Province</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#152847]">
                          {mergeResult.mergedList.map((row) => {
                            const isBase = row.source === 'USER_TEMPLATE' || row.source === 'BOTH';
                            return (
                              <tr
                                key={row.cellName}
                                className={
                                  row.source === 'SYSTEM_AUTO_GEN'
                                    ? 'bg-[#0C1F2F]/60 hover:bg-[#112A42]'
                                    : 'hover:bg-[#102242]'
                                }
                              >
                                <td className="py-2.5 px-3 text-center">
                                  <input
                                    type="checkbox"
                                    checked={row.included}
                                    disabled={isBase}
                                    title={
                                      isBase
                                        ? 'User Template Base (Locked)'
                                        : 'Toggle System Auto-Gen addition'
                                    }
                                    onChange={() => handleToggleAutoGenRow(row.cellName)}
                                    className="accent-[#B2D235] cursor-pointer disabled:opacity-70"
                                  />
                                </td>
                                <td className="py-2.5 px-3 font-mono font-semibold text-white">
                                  {row.cellName}
                                  <div className="text-[10px] text-slate-400 font-normal">
                                    {row.rat} · {row.vendor}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  {row.source === 'USER_TEMPLATE' && (
                                    <span className="font-mono text-[11px] font-semibold text-sky-300">
                                      USER TEMPLATE (Base)
                                    </span>
                                  )}
                                  {row.source === 'BOTH' && (
                                    <span className="font-mono text-[11px] font-semibold text-[#B2D235]">
                                      TEMPLATE + AUTO-GEN
                                    </span>
                                  )}
                                  {row.source === 'SYSTEM_AUTO_GEN' && (
                                    <span className="font-mono text-[11px] font-semibold text-amber-300">
                                      + SYSTEM AUTO-GEN ({row.autoGenMatchType?.replace('_', ' ')})
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-slate-200 max-w-[220px] truncate">
                                  {row.activityLocation}
                                </td>
                                <td className="py-2.5 px-3 text-slate-300">
                                  {row.activityLocationType}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-slate-200">
                                  {row.activityCellType}
                                </td>
                                <td className="py-2.5 px-3">
                                  {row.pmsValidationStatus === 'VALIDATED' && (
                                    <span className="text-[#B2D235] font-medium">
                                      Validated in PMS
                                    </span>
                                  )}
                                  {row.pmsValidationStatus === 'SKIPPED_BY_RULE' && (
                                    <span className="text-sky-300 font-medium">
                                      Skip PMS ({row.activityCellType})
                                    </span>
                                  )}
                                  {row.pmsValidationStatus === 'NOT_FOUND_IN_PMS' && (
                                    <span className="text-rose-400 font-medium">
                                      Not Found in PMS
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-slate-300 font-mono">
                                  {row.sitecode} · {row.province}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODE 1: OSM MASS TRANSPORTATION (10 GROUPS) & OFFLINE SATELLITE MAP   */}
      {/* ===================================================================== */}
      {workspaceMode === 'osm_map' && (
        <div className="space-y-4">
          {/* 10 Open-Source Mass Transportation Category Filter Bar */}
          <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                selectedCategory === 'ALL'
                  ? 'bg-[#B2D235] text-[#061326] font-bold'
                  : 'text-slate-300 hover:bg-[#132647]'
              }`}
            >
              ทั้งหมด ({directory.zones.length})
            </button>
            {directory.categories.map((cat) => (
              <button
                key={cat.code}
                type="button"
                onClick={() => setSelectedCategory(cat.code)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  selectedCategory === cat.code
                    ? 'bg-[#B2D235] text-[#061326] font-bold'
                    : 'text-slate-300 hover:bg-[#132647]'
                }`}
              >
                {cat.labelTh} ({cat.count})
              </button>
            ))}
          </div>

          {/* Main 12-Col Workspace: Left Zone List + Right Offline Satellite Map & Serving Cell Table */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Left Sidebar: Location Groups Directory */}
            <div className="xl:col-span-4 bg-[#0B172C] border border-[#1C3254] rounded-lg flex flex-col overflow-hidden">
              <div className="p-3.5 border-b border-[#182C50] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#B2D235]" />
                    Open-Source Location Groups
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowImportPanel((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-300 bg-[#102442] border border-[#224375] rounded hover:border-sky-400 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      Import
                    </button>
                    <button
                      type="button"
                      onClick={handleStartNewPolygon}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#061326] bg-[#B2D235] rounded hover:bg-[#C5E443] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Draw
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ค้นหาเส้นทาง, สถานี, สนามบิน..."
                    className="w-full h-8 pl-8 pr-3 text-xs bg-[#071122] border border-[#1E355C] rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                  />
                </div>
              </div>

              {/* GeoJSON / WKT Importer Collapsible */}
              {showImportPanel && (
                <div className="p-3.5 border-b border-[#182C50] bg-[#081327] space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">Import Polygon (GeoJSON / WKT)</span>
                    <button
                      type="button"
                      onClick={() => setImportText(SAMPLE_IMPORT_GEOJSON)}
                      className="text-[11px] text-[#B2D235] hover:underline cursor-pointer"
                    >
                      Load BTS Asok Sample
                    </button>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-sky-300 cursor-pointer hover:underline">
                    <FileUp className="w-3.5 h-3.5" />
                    Choose .geojson / .json / .wkt file
                    <input
                      type="file"
                      accept=".geojson,.json,.wkt,.txt"
                      onChange={handleGeoFileUpload}
                      className="hidden"
                    />
                  </label>
                  <textarea
                    rows={4}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder="วาง GeoJSON Polygon หรือ WKT POLYGON((lng lat, ...))"
                    className="w-full p-2 text-[11px] font-mono bg-[#060E1E] border border-[#1E355C] rounded text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                  />
                  {importError && <div className="text-[11px] text-rose-400">{importError}</div>}
                  <button
                    type="button"
                    onClick={handleImportPolygonSubmit}
                    className="w-full py-1.5 text-xs font-bold text-[#061326] bg-[#B2D235] rounded hover:bg-[#C5E443] cursor-pointer"
                  >
                    Import & Discover Serving Cells
                  </button>
                </div>
              )}

              {/* Zones List */}
              <div className="divide-y divide-[#152847] max-h-[640px] overflow-y-auto flex-1">
                {filteredZones.map((zone) => {
                  const isActive = !isCreatingNew && activeZone?.zoneId === zone.zoneId;
                  return (
                    <button
                      key={zone.zoneId}
                      type="button"
                      onClick={() => {
                        setIsCreatingNew(false);
                        setDrawMode(false);
                        setSelectedZoneId(zone.zoneId);
                      }}
                      className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                        isActive ? 'bg-[#12264A]' : 'hover:bg-[#0E1E3B]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">
                          {zone.nameTh}
                        </span>
                        <span className="font-mono text-[11px] text-[#B2D235] shrink-0">
                          {zone.servingCellIds.length} cells
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          {zone.categoryLabelTh} · {zone.areaSqKm.toFixed(2)} km²
                        </span>
                        <span className="font-mono">
                          CSSR {zone.kpiSummary?.cssrRatioPct.toFixed(2)}%
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Workspace: Offline Satellite Map + Serving Cell Master Editor */}
            <div className="xl:col-span-8 space-y-4">
              <OfflineSatelliteMap
                zones={directory.zones}
                activeZoneId={activeZone?.zoneId ?? null}
                allCells={directory.allCells}
                matchedCells={matches}
                activePolygon={draftPolygon}
                drawMode={drawMode}
                onStartDraw={handleStartNewPolygon}
                onCancelDraw={() => {
                  setDrawMode(false);
                  if (isCreatingNew && activeZone) {
                    setIsCreatingNew(false);
                  }
                }}
                onPolygonChange={setDraftPolygon}
                onFinishDraw={handleFinishDraw}
                onSelectZone={(id) => {
                  setIsCreatingNew(false);
                  setDrawMode(false);
                  setSelectedZoneId(id);
                }}
              />

              {/* Serving Cell Discovery & Master Data Sync Panel */}
              <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                      <Database className="w-4 h-4 text-[#B2D235]" />
                      {isCreatingNew
                        ? 'Create New Boundary & Assign Serving Cells'
                        : `Serving Cell Master Data — ${activeZone?.nameTh || ''}`}
                    </h3>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      Area: {computedAreaSqKm.toFixed(2)} km² · Selected: {includedCount} Serving
                      Cells · Buffer: {bufferMeters}m
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveOrSyncMaster}
                    disabled={savingMaster || searchingSpatial}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingMaster
                      ? 'Saving...'
                      : isCreatingNew
                        ? 'Create Zone & Sync Master'
                        : 'Update Serving Cell Master Data'}
                  </button>
                </div>

                {isCreatingNew && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-md bg-[#081327] border border-[#182C50]">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        ชื่อพื้นที่ / เส้นทาง (TH)*
                      </label>
                      <input
                        type="text"
                        value={draftNameTh}
                        onChange={(e) => setDraftNameTh(e.target.value)}
                        placeholder="เช่น สถานีรถไฟฟ้า BTS อโศก"
                        className="w-full h-8 px-2.5 text-xs bg-[#060E1E] border border-[#223C68] rounded text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Mass Transit Group
                      </label>
                      <select
                        value={draftCategory}
                        onChange={(e) => setDraftCategory(e.target.value as MassTransitCategory)}
                        className="w-full h-8 px-2.5 text-xs bg-[#060E1E] border border-[#223C68] rounded text-white"
                      >
                        {directory.categories.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.labelTh}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Route / Station Code
                      </label>
                      <input
                        type="text"
                        value={draftRouteCode}
                        onChange={(e) => setDraftRouteCode(e.target.value)}
                        placeholder="BTS-ASK"
                        className="w-full h-8 px-2.5 text-xs bg-[#060E1E] border border-[#223C68] rounded text-white font-mono"
                      />
                    </div>
                  </div>
                )}

                {/* Spatial Buffer & Manual Cell Add Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-slate-400">Spatial Buffer:</span>
                    <input
                      type="range"
                      min={100}
                      max={1500}
                      step={50}
                      value={bufferMeters}
                      onChange={(e) => setBufferMeters(Number(e.target.value))}
                      className="w-32 accent-[#B2D235] cursor-pointer"
                    />
                    <span className="font-mono text-[#B2D235]">{bufferMeters}m</span>
                    <button
                      type="button"
                      onClick={() =>
                        runSpatialDiscovery(
                          draftPolygon,
                          bufferMeters,
                          matches.filter((m) => m.included).map((m) => m.cellId)
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-200 bg-[#12264A] border border-[#234375] rounded hover:border-[#B2D235] cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Re-scan
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={manualAddCellId}
                      onChange={(e) => setManualAddCellId(e.target.value)}
                      className="h-8 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded text-slate-200"
                    >
                      <option value="">+ Manual Add Cell...</option>
                      {directory.allCells.map((c) => (
                        <option key={c.cellId} value={c.cellId}>
                          {c.cellId} ({c.rat}) — {c.locationLabelTh}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleManualAddCell}
                      disabled={!manualAddCellId}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#17335E] hover:bg-[#1E427A] disabled:opacity-40 rounded cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </div>

                {/* Matched Serving Cells Table */}
                <div className="overflow-x-auto border border-[#182C50] rounded-md">
                  <table className="w-full text-xs">
                    <thead className="bg-[#081327] text-slate-400 border-b border-[#182C50]">
                      <tr>
                        <th className="py-2 px-3 text-center w-10">Sync</th>
                        <th className="py-2 px-3 text-left">Cell ID</th>
                        <th className="py-2 px-3 text-left">RAT / Vendor</th>
                        <th className="py-2 px-3 text-left">Spatial Match</th>
                        <th className="py-2 px-3 text-right">Distance</th>
                        <th className="py-2 px-3 text-right">Overlap</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#152847]">
                      {matches.map((m) => (
                        <tr key={m.cellId} className="hover:bg-[#102242]">
                          <td className="py-2 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={m.included}
                              onChange={() => handleToggleMatch(m.cellId)}
                              className="accent-[#B2D235] cursor-pointer"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-mono font-semibold text-white">{m.cellId}</div>
                            <div className="text-[11px] text-slate-400">{m.locationLabelTh}</div>
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-300">
                            {m.rat} · {m.vendor} · {m.sectorAzimuth}°
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-sky-300">
                            {m.assignmentType.replace('_', ' ')}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-300">
                            {m.distanceMeters}m
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-[#B2D235] font-semibold">
                            {m.overlapScorePct}%
                          </td>
                        </tr>
                      ))}
                      {matches.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-400">
                            วาด Polygon บนแผนที่ หรือนำเข้า GeoJSON เพื่อค้นหา Serving Cell อัตโนมัติ
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
