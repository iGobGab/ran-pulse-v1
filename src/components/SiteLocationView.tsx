import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  CheckCircle2,
  Clock,
  Database,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileUp,
  History,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  SiteLocationDirectoryResponse,
  SiteLocationInputRow,
  SiteLocationPreviewResponse,
  SiteLocationRecord,
  SiteLocationUploadBatch,
} from '../../shared/types';
import { ApiError, ranApi, type IdentityOption } from '../api/client';
import {
  gridToRecordsByKnownColumns,
  parseDelimitedGrid,
  readSpreadsheetFileToGrid,
} from '../utils/spreadsheetParser';
import { AccessDeniedPanel } from './AccessDeniedPanel';
import { SiteLocationVerifyMapModal } from './SiteLocationVerifyMapModal';

interface SiteLocationViewProps {
  actor: IdentityOption;
}

const SLIMS_COLUMNS = [
  'TRANS_DATE',
  'DATE_TIME',
  'LOCATION_ID',
  'LOCATION_CODE',
  'LOCATION_NAME_TH',
  'LOCATION_NAME_EN',
  'LATITUDE_WGS84',
  'LONGITUDE_WGS84',
  'TUMBOL',
  'AMPHUR',
  'PROVINCE',
  'NETWORK_REGION',
  'REGION',
  'SITE_CODE',
  'SITE_NAME_TH',
  'SITE_NAME_EN',
  'ACTIVITY',
  'SYSTEM',
  'SITE_TYPE',
  'STATION_TYPE',
  'MSC',
  'BSC',
  'MC_ZONE',
  'COMPANY',
  'STATUS',
  'CFMS_DESCRIPTION',
  'BRAND',
  'MODEL',
] as const;

type SlimsColumn = (typeof SLIMS_COLUMNS)[number];

function formatIctDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const ict = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  const dd = String(ict.getUTCDate()).padStart(2, '0');
  const mm = String(ict.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = ict.getUTCFullYear();
  const hh = String(ict.getUTCHours()).padStart(2, '0');
  const min = String(ict.getUTCMinutes()).padStart(2, '0');
  const ss = String(ict.getUTCSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}:${ss} ICT`;
}

function parseSlimsTemplateText(raw: string): SiteLocationInputRow[] {
  const grid = parseDelimitedGrid(raw);
  return gridToRecordsByKnownColumns<Record<string, string>>(grid, SLIMS_COLUMNS).filter(
    (obj) => obj.LOCATION_ID || obj.SITE_CODE || obj.SYSTEM
  ) as unknown as SiteLocationInputRow[];
}

function downloadCsv(filename: string, headers: string[], rows: string[][]) {
  const esc = (val: string) => {
    if (val.includes(',') || val.includes('"') || val.includes('\n')) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };
  const csv =
    '\uFEFF' + [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const EMPTY_FORM: Record<SlimsColumn, string> = {
  TRANS_DATE: '',
  DATE_TIME: '',
  LOCATION_ID: '',
  LOCATION_CODE: '',
  LOCATION_NAME_TH: '',
  LOCATION_NAME_EN: '',
  LATITUDE_WGS84: '',
  LONGITUDE_WGS84: '',
  TUMBOL: '',
  AMPHUR: '',
  PROVINCE: 'กรุงเทพมหานคร',
  NETWORK_REGION: 'BKK',
  REGION: 'BKK',
  SITE_CODE: '',
  SITE_NAME_TH: '',
  SITE_NAME_EN: '',
  ACTIVITY: 'Colocated',
  SYSTEM: '4G1800',
  SITE_TYPE: 'Node B',
  STATION_TYPE: 'Micro',
  MSC: '',
  BSC: '',
  MC_ZONE: 'MNM-AREA1 (Bangkok-ST2)',
  COMPANY: 'AWN',
  STATUS: 'On Service',
  CFMS_DESCRIPTION: '',
  BRAND: 'Huawei',
  MODEL: '',
};

export function SiteLocationView({ actor }: SiteLocationViewProps) {
  const [data, setData] = useState<SiteLocationDirectoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<ApiError | null>(null);

  // Filters
  const [region, setRegion] = useState('ALL');
  const [province, setProvince] = useState('ALL');
  const [system, setSystem] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');

  // Upload / Paste / Preview state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showUploadPanel, setShowUploadPanel] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [stagedFile, setStagedFile] = useState<{
    name: string;
    sizeBytes: number;
    rowCount: number;
  } | null>(null);
  const [parsingFile, setParsingFile] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [uploadFileName, setUploadFileName] = useState('v_slims_pws_radio_upload.csv');
  const [uploadSourceType, setUploadSourceType] =
    useState<SiteLocationUploadBatch['sourceType']>('TEMPLATE_UPLOAD');
  const [parsedRows, setParsedRows] = useState<SiteLocationInputRow[]>([]);
  const [preview, setPreview] = useState<SiteLocationPreviewResponse | null>(null);
  const [previewFilter, setPreviewFilter] = useState<'ALL' | 'INVALID' | 'INSERT' | 'UPDATE'>('ALL');
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [tablePage, setTablePage] = useState(1);
  const TABLE_PAGE_SIZE = 50;

  const canManage =
    actor.permissions.length === 0 || actor.permissions.includes('site_location:manage');

  // Prevent browser (Edge/Chrome) from navigating to / opening dropped files anywhere on this page
  useEffect(() => {
    const preventWindowDrop = (ev: globalThis.DragEvent) => {
      ev.preventDefault();
    };
    window.addEventListener('dragover', preventWindowDrop);
    window.addEventListener('drop', preventWindowDrop);
    return () => {
      window.removeEventListener('dragover', preventWindowDrop);
      window.removeEventListener('drop', preventWindowDrop);
    };
  }, []);

  // Manual Add / Edit Modal & Full Detail Drawer
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<SlimsColumn, string>>({ ...EMPTY_FORM });
  const [savingForm, setSavingForm] = useState(false);
  const [detailRecord, setDetailRecord] = useState<SiteLocationRecord | null>(null);

  // Post-Update Map Verification Modal
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [verifyInitialRecord, setVerifyInitialRecord] = useState<SiteLocationRecord | null>(null);
  const [verifyUpsertSummary, setVerifyUpsertSummary] = useState<{
    batchId: string;
    insertedCount: number;
    updatedCount: number;
    uploadedBy: string;
  } | null>(null);

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [verifyRecords, setVerifyRecords] = useState<SiteLocationRecord[]>([]);
  const [loadingVerifyMap, setLoadingVerifyMap] = useState(false);

  const loadLocations = useCallback(async () => {
    setLoading(true);
    setAccessError(null);
    try {
      const res = await ranApi.getSiteLocations(actor.userId, {
        region,
        province,
        system,
        status,
        search,
        page: tablePage,
        pageSize: TABLE_PAGE_SIZE,
      });
      setData(res);
    } catch (err) {
      setAccessError(err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err)));
    } finally {
      setLoading(false);
    }
  }, [actor.userId, region, province, system, status, search, tablePage]);

  useEffect(() => {
    setTablePage(1);
  }, [region, province, system, status, search]);

  useEffect(() => {
    loadLocations();
  }, [loadLocations]);

  const openVerifyMapModal = async (
    initialRec: SiteLocationRecord | null,
    summary: typeof verifyUpsertSummary = null
  ) => {
    setVerifyUpsertSummary(summary);
    setVerifyInitialRecord(initialRec);
    setLoadingVerifyMap(true);
    setShowVerifyModal(true);
    try {
      const allRes = await ranApi.getSiteLocations(actor.userId, {
        region,
        province,
        system,
        status,
        search,
        all: true,
      });
      setVerifyRecords(allRes.records);
    } catch {
      setVerifyRecords(data?.records ?? []);
    } finally {
      setLoadingVerifyMap(false);
    }
  };

  const runPreview = async (
    rows: SiteLocationInputRow[],
    fileName: string,
    sourceType: SiteLocationUploadBatch['sourceType']
  ) => {
    if (rows.length === 0) {
      setBanner({
        type: 'error',
        message: 'ไม่พบแถวข้อมูลที่ตรงกับคอลัมน์ v_slims_pws_radio (ต้องมี LOCATION_ID, SITE_CODE, SYSTEM)',
      });
      return;
    }
    setPreviewing(true);
    setBanner(null);
    try {
      const res = await ranApi.previewSiteLocationsUpsert(actor.userId, rows);
      setParsedRows(rows);
      setUploadFileName(fileName);
      setUploadSourceType(sourceType);
      setPreview(res);
      setPreviewFilter(res.invalidCount > 0 ? 'INVALID' : 'ALL');
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Preview failed.',
      });
    } finally {
      setPreviewing(false);
    }
  };

  const stageFileForUpload = async (file: File) => {
    setParsingFile(true);
    setBanner(null);
    setPreview(null);
    try {
      const grid = await readSpreadsheetFileToGrid(file);
      const rows = gridToRecordsByKnownColumns<Record<string, string>>(grid, SLIMS_COLUMNS).filter(
        (obj) => obj.LOCATION_ID || obj.SITE_CODE || obj.SYSTEM
      ) as unknown as SiteLocationInputRow[];

      if (rows.length === 0) {
        setStagedFile(null);
        setParsedRows([]);
        setBanner({
          type: 'error',
          message: `อ่านไฟล์ "${file.name}" แล้วไม่พบแถวข้อมูลที่ตรงกับคอลัมน์ v_slims_pws_radio (ต้องมี LOCATION_ID, SITE_CODE, SYSTEM)`,
        });
        return;
      }

      setStagedFile({
        name: file.name,
        sizeBytes: file.size,
        rowCount: rows.length,
      });
      setParsedRows(rows);
      setUploadFileName(file.name);
      setUploadSourceType('TEMPLATE_UPLOAD');
      setShowUploadPanel(true);

      // Automatically run dry-run preview so user sees exact INSERT/UPDATE counts immediately
      if (canManage) {
        await runPreview(rows, file.name, 'TEMPLATE_UPLOAD');
      }
    } catch (err) {
      setStagedFile(null);
      setParsedRows([]);
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : `ไม่สามารถอ่านไฟล์ "${file.name}" ได้`,
      });
    } finally {
      setParsingFile(false);
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await stageFileForUpload(file);
    e.target.value = '';
  };

  const handleDropFile = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await stageFileForUpload(file);
  };

  const handleRemoveStagedFile = () => {
    setStagedFile(null);
    setParsedRows([]);
    setPreview(null);
  };

  const handlePastePreview = async () => {
    const rows = parseSlimsTemplateText(pasteText);
    setStagedFile(null);
    await runPreview(rows, 'excel_clipboard_paste.tsv', 'EXCEL_PASTE');
  };

  const handleCommitUpsert = async () => {
    if (parsedRows.length === 0) return;
    setCommitting(true);
    setBanner(null);
    try {
      const res = await ranApi.upsertSiteLocations(actor.userId, {
        rows: parsedRows,
        fileName: uploadFileName,
        sourceType: uploadSourceType,
      });
      setPreview(null);
      setParsedRows([]);
      setStagedFile(null);
      setPasteText('');
      setShowUploadPanel(false);
      setBanner({
        type: 'success',
        message: `Upsert สำเร็จ (${res.batch.batchId}): Insert ${res.insertedCount} รายการ, Update ${res.updatedCount} รายการ — บันทึกผู้แก้ไขโดย ${res.batch.uploadedBy} เวลา ${formatIctDateTime(res.batch.uploadedAt)}`,
      });
      await loadLocations();
      // Open Map Verification UI automatically after Upsert
      await openVerifyMapModal(res.recordsAffected[0] ?? null, {
        batchId: res.batch.batchId,
        insertedCount: res.insertedCount,
        updatedCount: res.updatedCount,
        uploadedBy: res.batch.uploadedBy,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Upsert failed.',
      });
    } finally {
      setCommitting(false);
    }
  };

  const handleDownloadValidationReport = (errorsOnly: boolean) => {
    if (!preview) return;
    const targetRows = errorsOnly
      ? preview.rows.filter((r) => r.action === 'INVALID')
      : preview.rows;
    const headers = [
      'ROW_NO',
      'VALIDATION_STATUS',
      'ACTION',
      'ERROR_CAUSE',
      'CHANGED_FIELDS',
      ...SLIMS_COLUMNS,
    ];
    const rows = targetRows.map((r) => [
      String(r.rowIndex),
      r.action === 'INVALID' ? 'ERROR' : 'PASS',
      r.action,
      r.error || '',
      r.changedFields.join('; '),
      ...SLIMS_COLUMNS.map((col) =>
        String((r.row as unknown as Record<string, unknown>)[col] ?? '')
      ),
    ]);
    const baseName = uploadFileName.replace(/\.[^.]+$/, '');
    const suffix = errorsOnly ? 'error_rows' : 'validation_report';
    downloadCsv(`${baseName}_${suffix}.csv`, headers, rows);
  };

  const handleDownloadTemplate = () => {
    const sampleSource = (data?.records ?? []).slice(0, 4);
    const rows = sampleSource.map((rec) =>
      SLIMS_COLUMNS.map((col) => String(rec[col] ?? ''))
    );
    downloadCsv('v_slims_pws_radio_template.csv', [...SLIMS_COLUMNS], rows);
  };

  const handleExportAll = async () => {
    if (!data) return;
    const allRes = await ranApi.getSiteLocations(actor.userId, {
      region,
      province,
      system,
      status,
      search,
      all: true,
    });
    const headers = [...SLIMS_COLUMNS, 'LAST_ACTION', 'UPDATED_BY', 'UPDATED_AT_ICT'];
    const rows = allRes.records.map((rec) => [
      ...SLIMS_COLUMNS.map((col) => String(rec[col] ?? '')),
      rec.lastAction,
      rec.updatedBy,
      formatIctDateTime(rec.updatedAt),
    ]);
    downloadCsv('v_slims_pws_radio_export.csv', headers, rows);
  };

  const openAddModal = () => {
    setEditingKey(null);
    setFormValues({ ...EMPTY_FORM });
    setShowFormModal(true);
  };

  const openEditModal = (rec: SiteLocationRecord) => {
    setEditingKey(rec.recordKey);
    const next: Record<SlimsColumn, string> = { ...EMPTY_FORM };
    for (const col of SLIMS_COLUMNS) {
      next[col] = String(rec[col] ?? '');
    }
    setFormValues(next);
    setShowFormModal(true);
  };

  const handleSaveManual = async (e: FormEvent) => {
    e.preventDefault();
    setSavingForm(true);
    setBanner(null);
    try {
      const res = await ranApi.upsertSiteLocations(actor.userId, {
        rows: [formValues as unknown as SiteLocationInputRow],
        fileName: editingKey ? `manual_update_${formValues.SITE_CODE}` : `manual_insert_${formValues.SITE_CODE}`,
        sourceType: 'MANUAL_ENTRY',
      });
      setShowFormModal(false);
      setBanner({
        type: 'success',
        message: `${res.insertedCount > 0 ? 'เพิ่มข้อมูลใหม่ (INSERT)' : 'อัปเดตข้อมูล (UPDATE)'} Site ${formValues.SITE_CODE} (${formValues.SYSTEM}) สำเร็จ โดย ${res.batch.uploadedBy} เวลา ${formatIctDateTime(res.batch.uploadedAt)}`,
      });
      await loadLocations();
      await openVerifyMapModal(res.recordsAffected[0] ?? null, {
        batchId: res.batch.batchId,
        insertedCount: res.insertedCount,
        updatedCount: res.updatedCount,
        uploadedBy: res.batch.uploadedBy,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Save failed.',
      });
    } finally {
      setSavingForm(false);
    }
  };

  const handleDeleteRecord = async (rec: SiteLocationRecord) => {
    setBanner(null);
    try {
      await ranApi.deleteSiteLocation(actor.userId, rec.recordKey);
      setBanner({
        type: 'success',
        message: `ลบ Site ${rec.SITE_CODE} (${rec.SYSTEM}, Location ${rec.LOCATION_ID}) และบันทึก Audit Log เรียบร้อยแล้ว`,
      });
      if (detailRecord?.recordKey === rec.recordKey) setDetailRecord(null);
      await loadLocations();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Delete failed.',
      });
    }
  };

  if (accessError) {
    return (
      <AccessDeniedPanel
        error={accessError}
        actor={actor}
        suggestedRoles="RF Engineer, Data Engineer, or Administrator"
      />
    );
  }

  if (loading && !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-14 bg-[#0B172C] border border-[#1C3254] rounded-lg" />
        <div className="h-96 bg-[#0B172C] border border-[#1C3254] rounded-lg" />
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <Database className="w-5 h-5 text-[#B2D235]" />
            Site Location Master — <span className="font-mono text-[#B2D235]">v_slims_pws_radio</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            จัดการข้อมูลพิกัด Site Location ครบทั้ง 28 คอลัมน์ · รองรับ Upload Template / Paste จาก Excel แบบ Atomic Insert &amp; Update (Key: <span className="font-mono text-slate-300">LOCATION_ID + SITE_CODE + SYSTEM</span>) พร้อมบันทึก User &amp; Date/Time ทุกครั้ง
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingVerifyMap}
            onClick={() => openVerifyMapModal(data.records[0] ?? null, null)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#B2D235] bg-[#11271F] border border-[#B2D235]/50 hover:bg-[#193A2E] rounded-md cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <MapPin className="w-3.5 h-3.5" />
            {loadingVerifyMap
              ? 'Loading Map...'
              : `Verify on Map (${(data.pagination?.total ?? data.summary.totalRecords).toLocaleString()})`}
          </button>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#10203B] border border-[#223C68] hover:border-[#B2D235] rounded-md cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#B2D235]" />
            Download Template CSV
          </button>
          <button
            type="button"
            onClick={() => setShowUploadPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            {showUploadPanel ? 'Close Upload Panel' : 'Upload Template (Insert / Update)'}
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-sky-300 bg-[#0F2341] border border-sky-400/40 hover:border-sky-300 rounded-md cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Site
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
            banner.type === 'success'
              ? 'bg-[#11271F] border-[#B2D235]/40 text-[#D4F060]'
              : 'bg-[#271222] border-rose-500/40 text-rose-200'
          }`}
        >
          {banner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#B2D235] mt-0.5" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
          )}
          <span>{banner.message}</span>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-4">
          <div className="text-[11px] text-slate-400">Total Records</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-white">
            {data.summary.totalRecords.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {data.summary.uniqueLocations} Locations · {data.summary.uniqueSites} Sites
          </div>
        </div>
        <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-4">
          <div className="text-[11px] text-slate-400">On Service</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#B2D235]">
            {data.summary.onServiceCount.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Active Radio Sites</div>
        </div>
        <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-4">
          <div className="text-[11px] text-slate-400">Regions Covered</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-sky-300">
            {data.summary.regionsCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {data.filters.regions.join(', ') || '—'}
          </div>
        </div>
        <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-4 lg:col-span-2">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#B2D235]" />
            Latest Update Lineage (User &amp; Date/Time)
          </div>
          <div className="mt-1 text-sm font-semibold text-white truncate">
            {data.summary.lastUpdatedBy || '—'}
          </div>
          <div className="text-xs font-mono text-[#B2D235] mt-0.5">
            {formatIctDateTime(data.summary.lastUpdatedAt)}
          </div>
        </div>
      </div>

      {/* Upload / Paste / Dry-Run Upsert Panel */}
      {showUploadPanel && (
        <div className="bg-[#0B172C] border border-[#B2D235]/40 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#B2D235]" />
                Add File เพื่อ Upload Template (`v_slims_pws_radio`) — รองรับ `.xlsx`, `.csv`, `.tsv`
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                ลากไฟล์มาวางในกรอบด้านล่าง หรือกดปุ่ม <strong className="text-white">Add File</strong> เพื่อเพิ่มไฟล์ (รองรับทั้งตารางแนวนอนปกติและแบบแนวตั้ง Transposed)
              </p>
            </div>
          </div>

          {!canManage && (
            <div className="p-3 rounded-md bg-[#221E12] border border-amber-400/50 text-amber-200 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 text-amber-300 mt-0.5" />
              <span>
                บัญชีปัจจุบัน <strong>{actor.displayName} ({actor.role})</strong> มีสิทธิ์ดูข้อมูลอย่างเดียว (Read-Only) ไม่สามารถ Upload/Upsert ได้ — กรุณาเข้าสู่ระบบด้วย{' '}
                <span className="font-mono text-white">RF_ENGINEER</span>,{' '}
                <span className="font-mono text-white">DATA_ENGINEER</span> หรือ{' '}
                <span className="font-mono text-white">ADMINISTRATOR</span>
              </span>
            </div>
          )}

          {/* Hidden File Input supporting .xlsx, .csv, .tsv */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={handleFileUpload}
            className="hidden"
          />

          {/* Interactive Drag & Drop + Add File Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingFile(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingFile(false);
            }}
            onDrop={handleDropFile}
            className={`rounded-lg border-2 border-dashed p-5 transition-colors ${
              isDraggingFile
                ? 'border-[#B2D235] bg-[#132920]'
                : 'border-[#254270] bg-[#071122] hover:border-[#B2D235]/60'
            }`}
          >
            {!stagedFile ? (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3 text-center sm:text-left">
                  <div className="p-3 rounded-lg bg-[#102442] text-[#B2D235] shrink-0">
                    <FileUp className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-white">
                      {parsingFile
                        ? 'กำลังอ่านไฟล์และตรวจสอบคอลัมน์ v_slims_pws_radio...'
                        : 'ลากไฟล์ Excel (.xlsx) หรือ CSV (.csv) มาวางที่นี่ เพื่อเพิ่มไฟล์สำหรับอัปโหลด'}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      ไฟล์จะถูกเพิ่มเข้าคิวอัปโหลดและแสดงตัวอย่าง INSERT / UPDATE ก่อนบันทึกลงตารางจริง
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={parsingFile}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  Add File (.xlsx / .csv)
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2.5 rounded-lg bg-[#11271F] border border-[#B2D235]/40 text-[#B2D235] shrink-0">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {stagedFile.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-300 mt-0.5">
                      {(stagedFile.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                      <span className="text-[#B2D235] font-semibold">
                        {stagedFile.rowCount} records ready
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-300 bg-[#102442] border border-sky-400/40 hover:border-sky-300 rounded cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Change File
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveStagedFile}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-rose-300 bg-[#271222] border border-rose-500/40 rounded cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Remove
                  </button>
                  {!preview && (
                    <button
                      type="button"
                      disabled={previewing || !canManage}
                      onClick={() => runPreview(parsedRows, stagedFile.name, 'TEMPLATE_UPLOAD')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] disabled:opacity-40 rounded cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {previewing ? 'Checking...' : 'Upload & Preview'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-300">
                หรือคัดลอกข้อมูลจาก Excel (Tab / Comma separated) มาวางเพื่อตรวจสอบก่อน Upsert:
              </span>
              <button
                type="button"
                disabled={!pasteText.trim() || previewing || !canManage}
                onClick={handlePastePreview}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] disabled:opacity-40 rounded cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${previewing ? 'animate-spin' : ''}`} />
                Preview Insert / Update
              </button>
            </div>
            <textarea
              rows={3}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="วางข้อมูลจาก Excel ที่มีหัวคอลัมน์ LOCATION_ID, SITE_CODE, SYSTEM, LOCATION_NAME_TH, LATITUDE_WGS84, LONGITUDE_WGS84, ..."
              className="w-full p-3 text-xs font-mono bg-[#071122] border border-[#1E355C] rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
            />
          </div>

          {/* Dry-Run Preview Results */}
          {preview && (
            <div className="border border-[#1C3254] rounded-lg overflow-hidden bg-[#081327]">
              <div className="px-4 py-3 border-b border-[#182C50] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
                  <span className="text-slate-300">
                    File: <strong className="text-white">{uploadFileName}</strong>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#11271F] text-[#B2D235] border border-[#B2D235]/40">
                    INSERT: {preview.insertCount}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#221E12] text-amber-300 border border-amber-400/40">
                    UPDATE: {preview.updateCount}
                  </span>
                  {preview.invalidCount > 0 && (
                    <span className="px-2 py-0.5 rounded bg-[#271222] text-rose-300 border border-rose-500/40">
                      ERROR: {preview.invalidCount}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadValidationReport(false)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border cursor-pointer ${
                      preview.invalidCount > 0
                        ? 'bg-[#221E12] text-amber-200 border-amber-400/50 hover:bg-amber-400/20'
                        : 'bg-[#10203B] text-sky-300 border-sky-400/40 hover:border-sky-300'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Validation Report ({preview.totalRows})
                  </button>
                  {preview.invalidCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleDownloadValidationReport(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-[#271222] text-rose-200 border border-rose-500/50 hover:bg-rose-950/60 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download Error Rows ({preview.invalidCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPreview(null);
                      setParsedRows([]);
                    }}
                    className="px-3 py-1.5 text-xs text-slate-300 bg-[#10203B] border border-[#223C68] rounded hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={committing || preview.insertCount + preview.updateCount === 0}
                    onClick={handleCommitUpsert}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] disabled:opacity-40 rounded cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {committing
                      ? 'Committing...'
                      : `Confirm Upsert (${preview.insertCount} Insert / ${preview.updateCount} Update)`}
                  </button>
                </div>
              </div>

              {/* Filter Bar for Preview Rows */}
              <div className="px-4 py-2 bg-[#071122] border-b border-[#182C50] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="inline-flex items-center gap-1">
                  {(
                    [
                      { key: 'ALL', label: `All (${preview.totalRows})` },
                      { key: 'INVALID', label: `Error (${preview.invalidCount})` },
                      { key: 'INSERT', label: `Pass · Insert (${preview.insertCount})` },
                      { key: 'UPDATE', label: `Pass · Update (${preview.updateCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setPreviewFilter(f.key)}
                      className={`px-2.5 py-1 rounded font-mono cursor-pointer ${
                        previewFilter === f.key
                          ? 'bg-[#16315B] text-[#B2D235] font-bold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <span className="font-mono text-slate-400">
                  Showing up to 100 rows in preview · Use Download Validation Report for full CSV
                </span>
              </div>

              <div className="overflow-x-auto max-h-64">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0B172C] text-slate-400 border-b border-[#182C50] sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Row #</th>
                      <th className="py-2 px-3">Validation / Action</th>
                      <th className="py-2 px-3">Composite Key (LOC_ID | SITE | SYS)</th>
                      <th className="py-2 px-3">Site Name (TH)</th>
                      <th className="py-2 px-3">Province</th>
                      <th className="py-2 px-3">Cause / Changed Fields</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#152847]">
                    {preview.rows
                      .filter((r) => previewFilter === 'ALL' || r.action === previewFilter)
                      .slice(0, 100)
                      .map((r) => (
                      <tr key={r.rowIndex}>
                        <td className="py-2 px-3 font-mono text-slate-400">{r.rowIndex}</td>
                        <td className="py-2 px-3 font-mono font-semibold whitespace-nowrap">
                          <span
                            className={
                              r.action === 'INSERT'
                                ? 'text-[#B2D235]'
                                : r.action === 'UPDATE'
                                  ? 'text-amber-300'
                                  : 'text-rose-400'
                            }
                          >
                            {r.action === 'INVALID' ? 'ERROR (INVALID)' : `PASS (${r.action})`}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-mono text-white">{r.recordKey}</td>
                        <td className="py-2 px-3 text-slate-200 max-w-[220px] truncate">
                          {r.row.SITE_NAME_TH || r.row.LOCATION_NAME_TH || '—'}
                        </td>
                        <td className="py-2 px-3 text-slate-300">{r.row.PROVINCE || '—'}</td>
                        <td
                          className={`py-2 px-3 font-mono text-[11px] ${
                            r.error ? 'text-rose-300' : 'text-slate-300'
                          }`}
                        >
                          {r.error
                            ? r.error
                            : r.action === 'INSERT'
                              ? 'New site record'
                              : r.changedFields.length > 0
                                ? `Changed: ${r.changedFields.join(', ')}`
                                : 'Refresh metadata & timestamp'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Filter Bar + Table */}
      <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#182C50] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Site Code, Location ID, Name..."
                className="h-8 pl-8 pr-3 text-xs bg-[#071122] border border-[#223C68] rounded text-slate-100 placeholder:text-slate-500 w-60 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
              />
            </div>

            <select
              aria-label="Filter Region"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="h-8 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded text-slate-100"
            >
              <option value="ALL">All Regions</option>
              {data.filters.regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter Province"
              value={province}
              onChange={(e) => setProvince(e.target.value)}
              className="h-8 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded text-slate-100"
            >
              <option value="ALL">All Provinces</option>
              {data.filters.provinces.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter System"
              value={system}
              onChange={(e) => setSystem(e.target.value)}
              className="h-8 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded text-slate-100"
            >
              <option value="ALL">All Systems</option>
              {data.filters.systems.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter Status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-8 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded text-slate-100"
            >
              <option value="ALL">All Statuses</option>
              {data.filters.statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleExportAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#10203B] border border-[#223C68] hover:border-[#B2D235] rounded cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV ({(data.pagination?.total ?? data.records.length).toLocaleString()})
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#081327] border-b border-[#1C3254] text-slate-300 font-medium">
                <th className="py-2.5 px-4">LOCATION_ID / CODE</th>
                <th className="py-2.5 px-3">SITE_CODE / SYSTEM</th>
                <th className="py-2.5 px-3">LOCATION &amp; SITE NAME (TH / EN)</th>
                <th className="py-2.5 px-3">WGS84 (LAT, LNG)</th>
                <th className="py-2.5 px-3">PROVINCE / REGION</th>
                <th className="py-2.5 px-3">TYPE / STATUS</th>
                <th className="py-2.5 px-3">UPDATED BY &amp; DATE_TIME</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152847]">
              {data.records.map((rec) => (
                <tr key={rec.recordKey} className="hover:bg-[#102242]/60">
                  <td className="py-3 px-4 font-mono whitespace-nowrap">
                    <div className="font-semibold text-white">{rec.LOCATION_ID}</div>
                    <div className="text-[11px] text-slate-400">{rec.LOCATION_CODE}</div>
                  </td>
                  <td className="py-3 px-3 font-mono whitespace-nowrap">
                    <div className="font-bold text-[#B2D235]">{rec.SITE_CODE}</div>
                    <div className="text-[11px] text-sky-300">{rec.SYSTEM}</div>
                  </td>
                  <td className="py-3 px-3 max-w-[260px]">
                    <div className="font-medium text-white truncate" title={rec.SITE_NAME_TH}>
                      {rec.SITE_NAME_TH || rec.LOCATION_NAME_TH}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate" title={rec.SITE_NAME_EN}>
                      {rec.SITE_NAME_EN || rec.LOCATION_NAME_EN}
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-[11px] text-slate-200 whitespace-nowrap">
                    {rec.LATITUDE_WGS84.toFixed(6)}, {rec.LONGITUDE_WGS84.toFixed(6)}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="text-slate-100">{rec.PROVINCE}</div>
                    <div className="text-[11px] text-slate-400">
                      {rec.AMPHUR} · <span className="font-mono text-sky-300">{rec.REGION}</span>
                    </div>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="text-slate-200">
                      {rec.SITE_TYPE} / {rec.STATION_TYPE}
                    </div>
                    <div className="font-mono text-[11px] text-[#B2D235]">{rec.STATUS}</div>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold ${
                          rec.lastAction === 'INSERT'
                            ? 'bg-[#11271F] text-[#B2D235]'
                            : 'bg-[#221E12] text-amber-300'
                        }`}
                      >
                        {rec.lastAction}
                      </span>
                      <span className="text-white font-medium">{rec.updatedBy}</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                      {formatIctDateTime(rec.updatedAt)}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        title="Verify on Map & Zoom"
                        onClick={() => openVerifyMapModal(rec, null)}
                        className="p-1.5 text-[#B2D235] hover:text-white bg-[#11271F] rounded cursor-pointer"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="View all 28 columns"
                        onClick={() => setDetailRecord(rec)}
                        className="p-1.5 text-slate-300 hover:text-white bg-[#10203B] rounded cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Edit / Update"
                        onClick={() => openEditModal(rec)}
                        className="p-1.5 text-sky-300 hover:text-white bg-[#10203B] rounded cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Delete record"
                        onClick={() => handleDeleteRecord(rec)}
                        className="p-1.5 text-rose-400 hover:text-rose-200 bg-[#271222] rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {data.records.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    ไม่พบข้อมูล Site Location ที่ตรงกับเงื่อนไขการค้นหา
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Server-Side Table Pagination */}
        {(data.pagination?.totalPages ?? 1) > 1 && (
          <div className="px-4 py-3 border-t border-[#182C50] bg-[#081327] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
            <span className="font-mono">
              Showing {((tablePage - 1) * TABLE_PAGE_SIZE + 1).toLocaleString()}–
              {Math.min(
                tablePage * TABLE_PAGE_SIZE,
                data.pagination?.total ?? data.records.length
              ).toLocaleString()}{' '}
              of {(data.pagination?.total ?? data.records.length).toLocaleString()} records
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={tablePage <= 1}
                onClick={() => setTablePage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded bg-[#10203B] border border-[#223C68] disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <span className="font-mono">
                Page {tablePage} / {data.pagination?.totalPages ?? 1}
              </span>
              <button
                type="button"
                disabled={tablePage >= (data.pagination?.totalPages ?? 1)}
                onClick={() =>
                  setTablePage((p) =>
                    Math.min(data.pagination?.totalPages ?? 1, p + 1)
                  )
                }
                className="px-3 py-1 rounded bg-[#10203B] border border-[#223C68] disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Upload & Upsert Batch History */}
      <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#182C50] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <History className="w-4 h-4 text-sky-300" />
            Upload &amp; Upsert Batch History (User &amp; Date/Time Audit)
          </h2>
          <span className="text-xs font-mono text-slate-400">{data.uploadHistory.length} batches</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#081327] border-b border-[#1C3254] text-slate-300">
                <th className="py-2.5 px-5">Batch ID</th>
                <th className="py-2.5 px-4">File / Source</th>
                <th className="py-2.5 px-4 text-right">Insert / Update / Skipped</th>
                <th className="py-2.5 px-4">Updated By (User)</th>
                <th className="py-2.5 px-5 text-right">Date / Time (ICT)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152847]">
              {data.uploadHistory.map((b) => (
                <tr key={b.batchId}>
                  <td className="py-2.5 px-5 font-mono text-white font-semibold">{b.batchId}</td>
                  <td className="py-2.5 px-4">
                    <div className="text-slate-100 font-mono">{b.fileName}</div>
                    <div className="text-[11px] text-slate-400">{b.sourceType}</div>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    <span className="text-[#B2D235]">+{b.insertedCount} ins</span> ·{' '}
                    <span className="text-amber-300">~{b.updatedCount} upd</span> ·{' '}
                    <span className="text-slate-400">{b.skippedCount} skip</span>
                  </td>
                  <td className="py-2.5 px-4 text-white font-medium">{b.uploadedBy}</td>
                  <td className="py-2.5 px-5 text-right font-mono text-slate-300 whitespace-nowrap">
                    {formatIctDateTime(b.uploadedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Server-Side Table Pagination */}
        {(data.pagination?.totalPages ?? 1) > 1 && (
          <div className="px-4 py-3 border-t border-[#182C50] bg-[#081327] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
            <span className="font-mono">
              Showing {((tablePage - 1) * TABLE_PAGE_SIZE + 1).toLocaleString()}–
              {Math.min(
                tablePage * TABLE_PAGE_SIZE,
                data.pagination?.total ?? data.records.length
              ).toLocaleString()}{' '}
              of {(data.pagination?.total ?? data.records.length).toLocaleString()} records
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={tablePage <= 1}
                onClick={() => setTablePage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded bg-[#10203B] border border-[#223C68] disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <span className="font-mono">
                Page {tablePage} / {data.pagination?.totalPages ?? 1}
              </span>
              <button
                type="button"
                disabled={tablePage >= (data.pagination?.totalPages ?? 1)}
                onClick={() =>
                  setTablePage((p) =>
                    Math.min(data.pagination?.totalPages ?? 1, p + 1)
                  )
                }
                className="px-3 py-1 rounded bg-[#10203B] border border-[#223C68] disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Full 28-Column Detail Modal */}
      {detailRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-[#0B172C] border border-[#223C68] rounded-lg max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#182C50] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Full Record (`v_slims_pws_radio`):{' '}
                  <span className="font-mono text-[#B2D235]">
                    {detailRecord.SITE_CODE} ({detailRecord.SYSTEM})
                  </span>
                </h3>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                  Last {detailRecord.lastAction} by {detailRecord.updatedBy} ·{' '}
                  {formatIctDateTime(detailRecord.updatedAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRecord(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {SLIMS_COLUMNS.map((col) => (
                <div key={col} className="bg-[#081327] border border-[#182C50] rounded p-2.5">
                  <div className="font-mono text-[10px] text-slate-400">{col}</div>
                  <div className="text-slate-100 mt-0.5 break-words">
                    {String(detailRecord[col] ?? '') || '—'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Manual Insert / Update Modal */}
      {showFormModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveManual}
            className="bg-[#0B172C] border border-[#223C68] rounded-lg max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-[#182C50] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {editingKey ? 'Update Site Location Record' : 'Insert New Site Location Record'} (`v_slims_pws_radio`)
                </h3>
                <p className="text-[11px] text-slate-400">
                  บันทึกโดยอัตโนมัติในชื่อ: <span className="text-[#B2D235]">{actor.displayName} ({actor.role})</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
              {SLIMS_COLUMNS.filter((c) => c !== 'TRANS_DATE' && c !== 'DATE_TIME').map((col) => {
                const isKeyField = col === 'LOCATION_ID' || col === 'SITE_CODE' || col === 'SYSTEM';
                return (
                  <div key={col}>
                    <label className="block font-mono text-[11px] text-slate-300 mb-1">
                      {col}
                      {isKeyField && <span className="text-[#B2D235] ml-1">*</span>}
                    </label>
                    <input
                      type="text"
                      required={isKeyField}
                      disabled={Boolean(editingKey && isKeyField)}
                      value={formValues[col]}
                      onChange={(e) =>
                        setFormValues((prev) => ({ ...prev, [col]: e.target.value }))
                      }
                      className="w-full h-8 px-2.5 text-xs bg-[#071122] text-slate-100 border border-[#223C68] rounded focus:outline-none focus:ring-2 focus:ring-[#B2D235] disabled:opacity-60"
                    />
                  </div>
                );
              })}
            </div>

            <div className="px-5 py-3.5 border-t border-[#182C50] flex items-center justify-end gap-2 bg-[#081327]">
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="px-4 py-2 text-xs text-slate-300 bg-[#10203B] border border-[#223C68] rounded hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingForm}
                className="px-4 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded cursor-pointer disabled:opacity-50"
              >
                {savingForm ? 'Saving...' : editingKey ? 'Save Update' : 'Insert Record'}
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Post-Update Interactive Map Verification Modal */}
      {showVerifyModal && (
        <SiteLocationVerifyMapModal
          records={verifyRecords.length > 0 ? verifyRecords : data.records}
          initialRecord={verifyInitialRecord}
          upsertSummary={verifyUpsertSummary}
          onClose={() => setShowVerifyModal(false)}
          onEditRecord={(rec) => openEditModal(rec)}
        />
      )}
    </div>
  );
}
