import { useCallback, useEffect, useState } from 'react';
import {
  CartesianGrid,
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
  Bot,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileWarning,
  Loader2,
  Mail,
  Play,
  Search,
  Send,
  Server,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { AreaKpiResponse, CellDetailResponse, RcaCase } from '../../shared/types';
import { ApiError, ranApi, type IdentityOption } from '../api/client';
import { AccessDeniedPanel } from './AccessDeniedPanel';

interface AreaCellRcaViewProps {
  actor: IdentityOption;
  initialAreaId: string;
  initialCellId: string | null;
}

const AREA_OPTIONS = [
  { id: 'ALL', label: 'All Monitored Areas' },
  { id: 'Ratchaprasong_Zone', label: 'Ratchaprasong Zone — Countdown Concert' },
  { id: 'Siam_Commercial', label: 'Siam Commercial — Normal Peak Hour' },
  { id: 'Bangna_Exhibition', label: 'Bangna Exhibition — Tech Expo 2026' },
  { id: 'Silom_CBD', label: 'Silom Financial CBD — Baseline' },
];

export function AreaCellRcaView({ actor, initialAreaId, initialCellId }: AreaCellRcaViewProps) {
  const [areaId, setAreaId] = useState(initialAreaId || 'ALL');
  const [ratFilter, setRatFilter] = useState('ALL');
  const [healthFilter, setHealthFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [areaData, setAreaData] = useState<AreaKpiResponse | null>(null);
  const [selectedCellId, setSelectedCellId] = useState<string>(initialCellId || 'BKK002L21_2');
  const [cellDetail, setCellDetail] = useState<CellDetailResponse | null>(null);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);

  const [loadingArea, setLoadingArea] = useState(true);
  const [loadingCell, setLoadingCell] = useState(false);
  const [accessError, setAccessError] = useState<ApiError | null>(null);

  // Agentic AI RCA execution state
  const [analyzing, setAnalyzing] = useState(false);
  const [rcaNotes, setRcaNotes] = useState('');
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'error' | 'sod';
    message: string;
  } | null>(null);

  // HITL decision state
  const [decisionComment, setDecisionComment] = useState('');
  const [submittingDecision, setSubmittingDecision] = useState(false);
  const [copiedMml, setCopiedMml] = useState(false);

  // Operation Team Email & MAE MML API Execution state
  const [opRecipientEmail, setOpRecipientEmail] = useState('anucha.r@telco-intranet.local');
  const [opEmailNote, setOpEmailNote] = useState('');
  const [sendingOpEmail, setSendingOpEmail] = useState(false);
  const [executingMae, setExecutingMae] = useState(false);

  useEffect(() => {
    setAreaId(initialAreaId || 'ALL');
    setPage(1);
  }, [initialAreaId]);

  useEffect(() => {
    if (initialCellId) setSelectedCellId(initialCellId);
  }, [initialCellId]);

  const loadArea = useCallback(async () => {
    setLoadingArea(true);
    setAccessError(null);
    try {
      const res = await ranApi.getAreaKpi(actor.userId, areaId, {
        rat: ratFilter,
        health: healthFilter,
        search,
        page,
        pageSize: 6,
      });
      setAreaData(res);
    } catch (err) {
      setAccessError(err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err)));
    } finally {
      setLoadingArea(false);
    }
  }, [actor.userId, areaId, ratFilter, healthFilter, search, page]);

  const loadCell = useCallback(
    async (cellIdToLoad: string) => {
      if (!cellIdToLoad) return;
      setLoadingCell(true);
      try {
        const res = await ranApi.getCellDetail(actor.userId, cellIdToLoad);
        setCellDetail(res);
        setSelectedCaseId(res.rcaCases[0]?.caseId ?? null);
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          setAccessError(err);
        }
      } finally {
        setLoadingCell(false);
      }
    },
    [actor.userId]
  );

  useEffect(() => {
    loadArea();
  }, [loadArea]);

  useEffect(() => {
    if (!accessError && selectedCellId) {
      loadCell(selectedCellId);
    }
  }, [selectedCellId, loadCell, accessError]);

  const handleRunAgenticRca = async () => {
    if (!selectedCellId) return;
    setAnalyzing(true);
    setActionBanner(null);
    try {
      const newCase = await ranApi.analyzeCellRca(actor.userId, selectedCellId, rcaNotes || undefined);
      setRcaNotes('');
      setActionBanner({
        type: 'success',
        message: `Agentic AI RCA ${newCase.caseId} completed (${newCase.faultCategory}) via Multi-Model Pipeline and queued for HITL Approval.`,
      });
      await Promise.all([loadCell(selectedCellId), loadArea()]);
      setSelectedCaseId(newCase.caseId);
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err));
      setActionBanner({
        type: apiErr.status === 403 ? 'sod' : 'error',
        message: apiErr.message,
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleHitlDecision = async (
    decision: 'APPROVE' | 'REJECT' | 'REQUEST_REVISION' | 'DISPATCH_TICKET'
  ) => {
    if (!activeCase) return;
    if (decisionComment.trim().length < 3) {
      setActionBanner({
        type: 'error',
        message: 'กรุณาระบุความเห็นการตรวจสอบ (อย่างน้อย 3 ตัวอักษร) เพื่อบันทึกใน Audit Log',
      });
      return;
    }
    setSubmittingDecision(true);
    setActionBanner(null);
    try {
      const updated = await ranApi.submitRcaDecision(
        actor.userId,
        activeCase.caseId,
        decision,
        decisionComment.trim()
      );
      setDecisionComment('');
      setActionBanner({
        type: 'success',
        message: `Case ${updated.caseId} updated to ${updated.status} and recorded in security audit_log.`,
      });
      await Promise.all([loadCell(selectedCellId), loadArea()]);
      setSelectedCaseId(updated.caseId);
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err));
      setActionBanner({
        type: apiErr.code.includes('SOD') || apiErr.status === 403 ? 'sod' : 'error',
        message: apiErr.message,
      });
    } finally {
      setSubmittingDecision(false);
    }
  };

  const handleCopyMml = async (mml: string) => {
    await navigator.clipboard.writeText(mml);
    setCopiedMml(true);
    setTimeout(() => setCopiedMml(false), 1800);
  };

  const handleSendOperationEmail = async () => {
    if (!activeCase) return;
    setSendingOpEmail(true);
    setActionBanner(null);
    try {
      const updated = await ranApi.sendOperationEmail(actor.userId, activeCase.caseId, {
        recipientEmail: opRecipientEmail.trim() || 'anucha.r@telco-intranet.local',
        note: opEmailNote.trim() || undefined,
      });
      setOpEmailNote('');
      setActionBanner({
        type: 'success',
        message: `ส่ง Email พร้อม MAE API Payload ไปยัง Operation Team (${updated.maeDispatch?.recipientEmail}) เรียบร้อยแล้ว [${updated.maeDispatch?.dispatchId}]`,
      });
      await Promise.all([loadCell(selectedCellId), loadArea()]);
      setSelectedCaseId(updated.caseId);
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err));
      setActionBanner({
        type: apiErr.status === 403 ? 'sod' : 'error',
        message: apiErr.message,
      });
    } finally {
      setSendingOpEmail(false);
    }
  };

  const handleExecuteMaeApi = async () => {
    if (!activeCase) return;
    setExecutingMae(true);
    setActionBanner(null);
    try {
      const updated = await ranApi.executeMaeApi(actor.userId, activeCase.caseId);
      setActionBanner({
        type: 'success',
        message: `${updated.maeDispatch?.maeResponseCode}: ${updated.maeDispatch?.maeResponseMessage}`,
      });
      await Promise.all([loadCell(selectedCellId), loadArea()]);
      setSelectedCaseId(updated.caseId);
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err));
      setActionBanner({
        type: apiErr.status === 403 ? 'sod' : 'error',
        message: apiErr.message,
      });
    } finally {
      setExecutingMae(false);
    }
  };

  if (accessError) {
    return (
      <AccessDeniedPanel
        error={accessError}
        actor={actor}
        suggestedRoles="RF Engineer, Approver, Management, NOC, or OM"
      />
    );
  }

  const activeCase: RcaCase | null =
    cellDetail?.rcaCases.find((c) => c.caseId === selectedCaseId) ??
    cellDetail?.rcaCases[0] ??
    null;

  return (
    <div className="space-y-6">
      {/* Header & Server-side Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white tracking-tight">
            Area / Event Drill-Down &amp; Agentic AI RCA
          </h1>
          <p className="text-sm text-slate-300 mt-0.5">
            Rule-based Culprit Cell ranking (Server-side Pagination) · Multi-Model Gemini Triage, Tool Calling, SOP RAG &amp; HITL Approval
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Select Area or Event"
            value={areaId}
            onChange={(e) => {
              setAreaId(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 text-xs font-medium bg-[#0B172C] border border-[#254270] rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {AREA_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter RAT"
            value={ratFilter}
            onChange={(e) => {
              setRatFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 text-xs font-medium bg-[#0B172C] border border-[#254270] rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="ALL">All RATs</option>
            <option value="3G">3G</option>
            <option value="4G">4G</option>
            <option value="5G">5G</option>
          </select>

          <select
            aria-label="Filter Health"
            value={healthFilter}
            onChange={(e) => {
              setHealthFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 text-xs font-medium bg-[#0B172C] border border-[#254270] rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="ALL">All Statuses</option>
            <option value="CRITICAL">Critical Only</option>
            <option value="DEGRADED">Degraded Only</option>
            <option value="HEALTHY">Healthy Only</option>
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search cell, vendor..."
              className="h-9 pl-8 pr-3 text-xs bg-[#0B172C] border border-[#254270] rounded-md text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 w-44"
            />
          </div>
        </div>
      </div>

      {/* Impacted Cell Ranking Table (Server-side Paginated) */}
      <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1C3254] flex items-center justify-between">
          <div className="text-sm font-semibold text-white">
            Impacted Cell Ranking
            {areaData && (
              <span className="text-xs font-normal text-slate-400 ml-2 font-mono">
                · {areaData.pagination.total} matching cells
              </span>
            )}
          </div>
          <div className="text-xs text-slate-400">
            Threshold: CSSR &lt; 98% · DCR &gt; 1.5% · PRB &gt; 85%
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#081327] border-b border-[#1C3254] text-xs font-medium text-slate-300">
                <th className="py-2.5 px-5">Cell ID / Vendor</th>
                <th className="py-2.5 px-3">Area</th>
                <th className="py-2.5 px-3">Health</th>
                <th className="py-2.5 px-3 text-right">CSSR</th>
                <th className="py-2.5 px-3 text-right">DCR</th>
                <th className="py-2.5 px-3 text-right">PRB Util</th>
                <th className="py-2.5 px-3 text-right">DL Thput</th>
                <th className="py-2.5 px-3">Alarms</th>
                <th className="py-2.5 px-5 text-right">RCA Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182C50] text-xs">
              {loadingArea ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    Loading cells from API...
                  </td>
                </tr>
              ) : areaData && areaData.cells.length > 0 ? (
                areaData.cells.map((cell) => {
                  const isSelected = cell.cellId === selectedCellId;
                  return (
                    <tr
                      key={cell.cellId}
                      onClick={() => setSelectedCellId(cell.cellId)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#102442]/70' : 'hover:bg-[#081327]'
                      }`}
                    >
                      <td className="py-3 px-5 whitespace-nowrap">
                        <div className="font-mono font-semibold text-white">{cell.cellId}</div>
                        <div className="text-slate-400">
                          {cell.vendor} · {cell.rat} {cell.frequencyBand}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-200 whitespace-nowrap">{cell.areaName}</td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            cell.health === 'CRITICAL'
                              ? 'text-rose-400'
                              : cell.health === 'DEGRADED'
                                ? 'text-amber-300'
                                : 'text-[#B2D235]'
                          }`}
                        >
                          {cell.health}
                        </span>
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums ${
                          cell.cssrPct < 98 ? 'text-rose-400 font-semibold' : 'text-white'
                        }`}
                      >
                        {cell.cssrPct.toFixed(2)}%
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums ${
                          cell.dcrPct > 1.5 ? 'text-rose-400 font-semibold' : 'text-white'
                        }`}
                      >
                        {cell.dcrPct.toFixed(2)}%
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums ${
                          cell.prbUtilPct > 85 ? 'text-amber-300 font-semibold' : 'text-white'
                        }`}
                      >
                        {cell.prbUtilPct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-white">
                        {cell.dlThroughputMbps.toFixed(1)} Mbps
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-200 whitespace-nowrap">
                        {cell.activeAlarmsCount > 0 ? (
                          <span className="text-rose-400 font-semibold">{cell.activeAlarmsCount} Active</span>
                        ) : (
                          '0 Active'
                        )}
                      </td>
                      <td className="py-3 px-5 text-right font-mono whitespace-nowrap text-slate-200">
                        {cell.latestRcaStatus || 'Not Analyzed'}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    No cells match the current server-side filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Server-side Pagination Bar */}
        {areaData && areaData.pagination.totalPages > 1 && (
          <div className="px-5 py-2.5 border-t border-[#1C3254] bg-[#081327] flex items-center justify-between text-xs text-slate-300">
            <span className="font-mono tabular-nums">
              Page {areaData.pagination.page} of {areaData.pagination.totalPages} ({areaData.pagination.total} cells)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0B172C] border border-[#254270] rounded text-slate-200 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={page >= areaData.pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0B172C] border border-[#254270] rounded text-slate-200 disabled:opacity-40 cursor-pointer"
              >
                Next <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Selected Cell Telemetry + Multi-Model Agentic AI RCA Workspace */}
      {loadingCell || !cellDetail ? (
        <div className="h-80 bg-[#0B172C] border border-[#1C3254] rounded-lg animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Column (5 cols): Hourly KPI Chart + Alarms + Config Timeline */}
          <div className="xl:col-span-5 bg-[#0B172C] border border-[#1C3254] rounded-lg divide-y divide-[#182C50]">
            <div className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-mono text-slate-400">
                    {cellDetail.cell.vendor} · {cellDetail.cell.rat} {cellDetail.cell.frequencyBand} · PCI{' '}
                    {cellDetail.cell.pci}
                  </div>
                  <h2 className="text-lg font-semibold font-mono text-white mt-0.5">
                    {cellDetail.cell.cellId}
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    {cellDetail.area.areaName} — {cellDetail.area.eventName}
                  </p>
                </div>
                <span
                  className={`text-xs font-mono font-semibold ${
                    cellDetail.latestKpi.health === 'CRITICAL'
                      ? 'text-rose-400'
                      : cellDetail.latestKpi.health === 'DEGRADED'
                        ? 'text-amber-300'
                        : 'text-[#B2D235]'
                  }`}
                >
                  {cellDetail.latestKpi.health}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-3 mt-4 pt-4 border-t border-[#1C3254] font-mono tabular-nums text-xs">
                <div>
                  <div className="text-slate-400 font-sans">CSSR</div>
                  <div className={cellDetail.latestKpi.cssrPct < 98 ? 'text-rose-400 font-semibold mt-0.5' : 'text-white font-semibold mt-0.5'}>
                    {cellDetail.latestKpi.cssrPct.toFixed(2)}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 font-sans">DCR</div>
                  <div className={cellDetail.latestKpi.dcrPct > 1.5 ? 'text-rose-400 font-semibold mt-0.5' : 'text-white font-semibold mt-0.5'}>
                    {cellDetail.latestKpi.dcrPct.toFixed(2)}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 font-sans">PRB Util</div>
                  <div className={cellDetail.latestKpi.prbUtilPct > 85 ? 'text-amber-300 font-semibold mt-0.5' : 'text-white font-semibold mt-0.5'}>
                    {cellDetail.latestKpi.prbUtilPct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 font-sans">DL Thput</div>
                  <div className="text-white font-semibold mt-0.5">
                    {cellDetail.latestKpi.dlThroughputMbps.toFixed(1)}M
                  </div>
                </div>
              </div>

              {cellDetail.latestKpi.anomalyNote && (
                <div className="mt-3 p-2.5 rounded-md bg-[#221E12] border border-amber-400/40 text-xs text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300" />
                  <span>Anomaly Marker: {cellDetail.latestKpi.anomalyNote}</span>
                </div>
              )}
            </div>

            {/* Hourly Cell KPI Chart */}
            <div className="p-5">
              <div className="text-xs font-semibold text-slate-100 mb-3">
                24-Hour Cell Telemetry (CSSR % vs PRB Util %)
              </div>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={cellDetail.hourlySeries} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="hourLabel"
                      tick={{ fontSize: 10, fill: '#64748b', fontFamily: 'IBM Plex Mono' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[40, 100]}
                      tick={{ fontSize: 10, fill: '#64748b', fontFamily: 'IBM Plex Mono' }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#fff',
                        borderColor: '#cbd5e1',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontFamily: 'IBM Plex Mono',
                      }}
                    />
                    <ReferenceLine y={98} stroke="#b91c1c" strokeDasharray="3 3" />
                    <ReferenceLine y={85} stroke="#b45309" strokeDasharray="3 3" />
                    <Line type="monotone" dataKey="cssrPct" name="CSSR %" stroke="#1d4ed8" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="prbUtilPct" name="PRB %" stroke="#d97706" strokeWidth={1.75} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Active Alarms & Config Timeline */}
            <div className="p-5 space-y-4">
              <div>
                <div className="text-xs font-semibold text-slate-100">
                  Alarm Log ({cellDetail.alarms.length})
                </div>
                {cellDetail.alarms.length === 0 ? (
                  <p className="text-xs text-slate-400 mt-1.5">
                    No active hardware or RF alarms on this cell.
                  </p>
                ) : (
                  <div className="mt-2 divide-y divide-[#152847]">
                    {cellDetail.alarms.map((alm) => (
                      <div key={alm.alarmId} className="py-2 first:pt-0">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono font-semibold text-rose-400">
                            {alm.alarmCode} · {alm.severity}
                          </span>
                          <span className="font-mono text-slate-400">
                            {alm.isActive ? 'ACTIVE' : 'CLEARED'}
                          </span>
                        </div>
                        <div className="text-xs text-white font-medium mt-0.5">{alm.alarmName}</div>
                        <div className="text-xs font-mono text-slate-300 mt-0.5">{alm.measuredValue}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-[#16294A]">
                <div className="text-xs font-semibold text-slate-100">
                  Recent Config / Event Timeline ({cellDetail.configChanges.length})
                </div>
                {cellDetail.configChanges.length === 0 ? (
                  <p className="text-xs text-slate-400 mt-1.5">
                    No recent parameter changes in last 24 hours.
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {cellDetail.configChanges.map((chg) => (
                      <div key={chg.changeId} className="text-xs">
                        <div className="font-mono text-slate-100 font-medium">{chg.parameter}</div>
                        <div className="text-slate-300">{chg.newValue}</div>
                        <div className="text-slate-400 font-mono">{chg.changedBy}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Column (7 cols): Multi-Model Agentic AI RCA & HITL Approval */}
          <div className="xl:col-span-7 bg-[#0B172C] border border-[#1C3254] rounded-lg divide-y divide-[#182C50]">
            {/* Trigger Bar */}
            <div className="p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Bot className="w-4 h-4 text-sky-300" />
                    Multi-Model Agentic AI RCA Pipeline
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Fast Triage (<span className="font-mono">gemini-3.5-flash-lite</span>) → Tool Calling &amp; SOP RAG → Deep Synthesis (<span className="font-mono">gemini-helium</span>)
                  </p>
                </div>

                <button
                  type="button"
                  disabled={analyzing}
                  onClick={handleRunAgenticRca}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#061326] font-bold bg-[#B2D235] hover:bg-[#C5E443] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {analyzing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Running Multi-Model Agent...
                    </>
                  ) : (
                    <>
                      <Bot className="w-3.5 h-3.5" />
                      Run Agentic AI RCA
                    </>
                  )}
                </button>
              </div>

              <div className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={rcaNotes}
                  onChange={(e) => setRcaNotes(e.target.value)}
                  placeholder="Optional RF Engineer context note before running Agentic RCA..."
                  className="flex-1 h-9 px-3 text-xs bg-[#081327] border border-[#1C3254] rounded-md text-white placeholder:text-slate-400 focus:bg-[#0B172C] focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {actionBanner && (
                <div
                  className={`mt-3 p-3 rounded-md border text-xs flex items-start gap-2.5 ${
                    actionBanner.type === 'success'
                      ? 'bg-[#11271F] border-[#B2D235]/40 text-[#D4F060]'
                      : actionBanner.type === 'sod'
                        ? 'bg-[#221E12] border-amber-400/50 text-amber-200'
                        : 'bg-[#271222] border-rose-500/40 text-rose-200'
                  }`}
                >
                  {actionBanner.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-[#B2D235] mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 shrink-0 text-amber-300 mt-0.5" />
                  )}
                  <span>{actionBanner.message}</span>
                </div>
              )}
            </div>

            {/* Active RCA Case Detail */}
            {!activeCase ? (
              <div className="p-10 text-center space-y-3">
                <Bot className="w-8 h-8 text-slate-300 mx-auto" />
                <div className="text-sm font-semibold text-slate-100">
                  No RCA Analysis Yet for {cellDetail.cell.cellId}
                </div>
                <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                  Click <span className="font-semibold text-slate-200">Run Agentic AI RCA</span> above to execute the real Gemini Multi-Model workflow (Tool Calling + Vendor-Scoped SOP RAG) for this cell.
                  Try <span className="font-mono">BKK003L18_3</span> (Siam Capacity) or{' '}
                  <span className="font-mono">BKK004N26_1</span> (Bangna ZTE 5G RF).
                </p>
              </div>
            ) : (
              <>
                {/* Case Selector & Summary */}
                <div className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-mono">
                      <span className="font-semibold text-white">{activeCase.caseId}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-sky-300 font-semibold">{activeCase.faultCategory}</span>
                      <span className="text-slate-400">·</span>
                      <span
                        className={`font-semibold ${
                          activeCase.status === 'APPROVED' || activeCase.status === 'DISPATCHED'
                            ? 'text-[#B2D235]'
                            : activeCase.status === 'REJECTED'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                        }`}
                      >
                        {activeCase.status}
                      </span>
                    </div>

                    {cellDetail.rcaCases.length > 1 && (
                      <select
                        value={activeCase.caseId}
                        onChange={(e) => setSelectedCaseId(e.target.value)}
                        className="h-7 px-2 text-xs font-mono bg-[#081327] border border-[#1C3254] rounded text-slate-200"
                      >
                        {cellDetail.rcaCases.map((c) => (
                          <option key={c.caseId} value={c.caseId}>
                            {c.caseId} ({c.status})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Primary & Secondary Root Cause */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-400">Primary Root Cause</div>
                    <p className="text-sm font-medium text-white leading-relaxed">
                      {activeCase.primaryCause}
                    </p>
                    {activeCase.secondaryCause && (
                      <p className="text-xs text-slate-300 leading-relaxed">
                        <span className="font-semibold text-slate-200">Secondary Factor:</span>{' '}
                        {activeCase.secondaryCause}
                      </p>
                    )}
                    <p className="text-xs text-slate-300 leading-relaxed pt-1">
                      {activeCase.evidenceSummary}
                    </p>
                  </div>

                  {/* SOP Citations */}
                  <div className="text-xs text-slate-300">
                    <span className="font-semibold text-slate-200">SOP RAG Grounding:</span>{' '}
                    {activeCase.sopCitations.join(' · ')}
                  </div>
                </div>

                {/* Agent Execution Trace */}
                <div className="p-5">
                  <div className="text-xs font-semibold text-slate-100 mb-3">
                    Agentic Execution Trace (Rule-based Pre-filter → Multi-Model → Tools → Guardrail)
                  </div>
                  <div className="divide-y divide-[#152847] border border-[#1C3254] rounded-md overflow-hidden">
                    {activeCase.toolTrace.map((step) => (
                      <div key={step.stepIndex} className="px-3.5 py-2.5 text-xs bg-[#0B172C]">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-mono font-medium text-white truncate">
                            {step.stepIndex}. [{step.phase}] {step.modelOrTool}
                          </div>
                          <span className="font-mono tabular-nums text-slate-400 shrink-0">
                            {step.latencyMs}ms · {step.status}
                          </span>
                        </div>
                        <div className="text-slate-300 mt-1">{step.outputSummary}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 2-Tier Remediation Plan: Short-term Action + Long-term Plan */}
                <div className="p-5 space-y-5">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-sky-300" />
                        Short-Term Action ({activeCase.shortTermAction.actionType})
                      </h3>
                      <span className="text-xs font-mono text-slate-400">
                        Syntax Check ({activeCase.shortTermAction.vendorSyntaxCheck.vendor}):{' '}
                        <strong
                          className={
                            activeCase.shortTermAction.vendorSyntaxCheck.passed
                              ? 'text-[#B2D235]'
                              : 'text-amber-300'
                          }
                        >
                          {activeCase.shortTermAction.vendorSyntaxCheck.passed ? 'VERIFIED' : 'SANITIZED'}
                        </strong>
                      </span>
                    </div>

                    {activeCase.shortTermAction.prohibitRfTuning && (
                      <div className="p-3 rounded-md bg-[#271222] border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2">
                        <FileWarning className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                        <span>
                          <strong>SOP Safety Guardrail Active:</strong> RF parameter tuning is prohibited while active VSWR/RTWP hardware alarms exist.
                        </span>
                      </div>
                    )}

                    <p className="text-sm text-slate-100 leading-relaxed">
                      {activeCase.shortTermAction.summary}
                    </p>

                    {activeCase.shortTermAction.omTicketDraft && (
                      <div className="p-3.5 rounded-md bg-[#081327] border border-[#1C3254] space-y-2 text-xs">
                        <div className="flex items-center justify-between font-mono">
                          <span className="font-semibold text-white">
                            OM Field Ticket Draft · {activeCase.shortTermAction.omTicketDraft.priority}
                          </span>
                          <span className="text-slate-300">
                            {activeCase.shortTermAction.omTicketDraft.assignedTeam}
                          </span>
                        </div>
                        <div className="font-medium text-white">
                          {activeCase.shortTermAction.omTicketDraft.title}
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-slate-200">
                          {activeCase.shortTermAction.omTicketDraft.checklist.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {activeCase.shortTermAction.mmlDraft && (
                      <div className="rounded-md border border-[#1C3254] overflow-hidden">
                        <div className="px-3.5 py-2 bg-slate-900 text-slate-200 flex items-center justify-between text-xs font-mono">
                          <span>
                            {activeCase.vendor} MML Draft (Human Review Only — No Auto-Execute in MVP)
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyMml(activeCase.shortTermAction.mmlDraft!)}
                            className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
                          >
                            {copiedMml ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedMml ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                        <pre className="p-3.5 bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
                          {activeCase.shortTermAction.mmlDraft}
                        </pre>
                      </div>
                    )}
                  </div>

                  {/* Long-term Plan */}
                  <div className="pt-4 border-t border-[#1C3254] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">Long-Term Network Plan</span>
                      <span className="font-mono text-slate-400">{activeCase.longTermPlan.horizon}</span>
                    </div>
                    <p className="text-sm text-slate-100">{activeCase.longTermPlan.recommendation}</p>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-slate-300">
                      {activeCase.longTermPlan.engineeringSteps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ul>
                    <div className="text-xs text-slate-300 pt-1">
                      <span className="font-semibold text-slate-200">Expected Impact:</span>{' '}
                      {activeCase.longTermPlan.estimatedImpact}
                    </div>
                  </div>
                </div>

                {/* Human-in-the-Loop (HITL) Governance & SoD Decision Bar */}
                <div className="p-5 bg-[#081327]/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="font-semibold text-white flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-sky-300" />
                      Human-in-the-Loop (HITL) Approval &amp; SoD Gate
                    </div>
                    <div className="font-mono text-slate-300">
                      Drafted by: <span className="text-white">{activeCase.createdByName}</span>
                      {activeCase.approvedByName && (
                        <>
                          {' · '}Approved by:{' '}
                          <span className="text-[#B2D235] font-medium">{activeCase.approvedByName}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {activeCase.decisionComment && (
                    <div className="text-xs text-slate-200 bg-[#0B172C] border border-[#1C3254] rounded px-3 py-2">
                      <span className="font-semibold">Latest Review Comment:</span> {activeCase.decisionComment}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      value={decisionComment}
                      onChange={(e) => setDecisionComment(e.target.value)}
                      placeholder="Enter engineering review note (required for audit trail)..."
                      className="flex-1 h-9 px-3 text-xs bg-[#0B172C] border border-[#254270] rounded-md text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={submittingDecision}
                      onClick={() => handleHitlDecision('APPROVE')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve Draft
                    </button>

                    <button
                      type="button"
                      disabled={submittingDecision}
                      onClick={() => handleHitlDecision('REQUEST_REVISION')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-200 bg-[#0B172C] border border-amber-300 hover:bg-[#221E12] rounded-md disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Request Revision
                    </button>

                    <button
                      type="button"
                      disabled={submittingDecision}
                      onClick={() => handleHitlDecision('REJECT')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-400 bg-[#0B172C] border border-red-300 hover:bg-[#271222] rounded-md disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </button>

                    <button
                      type="button"
                      disabled={submittingDecision}
                      onClick={() => handleHitlDecision('DISPATCH_TICKET')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-sky-300 bg-[#0B172C] border border-blue-300 hover:bg-[#102442] rounded-md disabled:opacity-50 whitespace-nowrap shrink-0 ml-auto cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Dispatch OM Ticket (OM Role)
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-400">
                    SoD Test Tip: Try clicking Approve while logged in as <strong>Somchai K. (RF Engineer)</strong> who created the draft to observe backend RBAC/SoD blocking, then switch to <strong>Pranee W. (Approver)</strong> to approve.
                  </p>
                </div>

                {/* Operation Team Email & MAE MML API Execution Workflow */}
                <div className="p-5 bg-[#071122] border-t border-[#1C3254] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Server className="w-4 h-4 text-[#B2D235]" />
                      Operation Team Email &amp; MAE MML API Execution Flow
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                        activeCase.maeDispatch?.status === 'MAE_EXECUTED'
                          ? 'bg-[#11271F] text-[#B2D235] border border-[#B2D235]/40'
                          : activeCase.maeDispatch?.status === 'EMAIL_SENT_PENDING_OP'
                            ? 'bg-[#221E12] text-amber-300 border border-amber-400/40'
                            : 'bg-[#10203B] text-slate-300 border border-[#223C68]'
                      }`}
                    >
                      {activeCase.maeDispatch?.status ?? 'NOT_SENT'}
                    </span>
                  </div>

                  {/* 3-Step Flow Stepper */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                    <div
                      className={`p-3 rounded-md border ${
                        ['APPROVED', 'DISPATCHED'].includes(activeCase.status)
                          ? 'bg-[#11271F]/70 border-[#B2D235]/50 text-[#D4F060]'
                          : 'bg-[#0B172C] border-[#1C3254] text-slate-400'
                      }`}
                    >
                      <div className="font-mono text-[10px] font-bold">STEP 1 · HITL GATE</div>
                      <div className="font-semibold text-white mt-0.5">
                        {['APPROVED', 'DISPATCHED'].includes(activeCase.status)
                          ? 'Approved by Governance'
                          : 'Waiting for Approver'}
                      </div>
                    </div>

                    <div
                      className={`p-3 rounded-md border ${
                        activeCase.maeDispatch
                          ? 'bg-[#11271F]/70 border-[#B2D235]/50 text-[#D4F060]'
                          : 'bg-[#0B172C] border-[#1C3254] text-slate-400'
                      }`}
                    >
                      <div className="font-mono text-[10px] font-bold">STEP 2 · EMAIL OPERATION TEAM</div>
                      <div className="font-semibold text-white mt-0.5 truncate">
                        {activeCase.maeDispatch
                          ? `Sent to ${activeCase.maeDispatch.recipientEmail}`
                          : 'Send MML + MAE API Spec'}
                      </div>
                    </div>

                    <div
                      className={`p-3 rounded-md border ${
                        activeCase.maeDispatch?.status === 'MAE_EXECUTED'
                          ? 'bg-[#11271F]/70 border-[#B2D235]/50 text-[#D4F060]'
                          : 'bg-[#0B172C] border-[#1C3254] text-slate-400'
                      }`}
                    >
                      <div className="font-mono text-[10px] font-bold">STEP 3 · EXECUTE MAE API</div>
                      <div className="font-semibold text-white mt-0.5">
                        {activeCase.maeDispatch?.status === 'MAE_EXECUTED'
                          ? 'MAE Value Changed (200 OK)'
                          : 'Operation Team Execute MML'}
                      </div>
                    </div>
                  </div>

                  {activeCase.shortTermAction.prohibitRfTuning || !activeCase.shortTermAction.mmlDraft ? (
                    <div className="p-3 rounded-md bg-[#271222] border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2">
                      <FileWarning className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                      <span>
                        <strong>Blocked by SOP Safety Guardrail:</strong> เคสนี้เป็นปัญหา Hardware/VSWR (หรือไม่มี MML Draft) จึงไม่อนุญาตให้ส่งคำสั่งจูนค่าไปยัง MAE API — กรุณาส่ง <strong>OM Field Ticket</strong> แทน
                      </span>
                    </div>
                  ) : (
                    <>
                      {/* Step 2 Controls: Send Email to Operation Team */}
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                        <div className="md:col-span-4">
                          <label className="block text-[11px] text-slate-300 mb-1">
                            Operation Team Email
                          </label>
                          <input
                            type="email"
                            value={opRecipientEmail}
                            onChange={(e) => setOpRecipientEmail(e.target.value)}
                            placeholder="ran-ops-mae@telco-intranet.local"
                            className="w-full h-9 px-3 text-xs bg-[#0B172C] border border-[#254270] rounded-md text-white focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                          />
                        </div>
                        <div className="md:col-span-5">
                          <label className="block text-[11px] text-slate-300 mb-1">
                            Instruction Note to Operation Team (Optional)
                          </label>
                          <input
                            type="text"
                            value={opEmailNote}
                            onChange={(e) => setOpEmailNote(e.target.value)}
                            placeholder="e.g. Execute during off-peak or verify target cell load < 70%"
                            className="w-full h-9 px-3 text-xs bg-[#0B172C] border border-[#254270] rounded-md text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                          />
                        </div>
                        <div className="md:col-span-3">
                          <button
                            type="button"
                            disabled={
                              sendingOpEmail ||
                              !['APPROVED', 'DISPATCHED'].includes(activeCase.status)
                            }
                            onClick={handleSendOperationEmail}
                            className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] disabled:opacity-40 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            {sendingOpEmail
                              ? 'Sending...'
                              : activeCase.maeDispatch
                                ? 'Resend Op Email'
                                : 'Send Email to Op Team'}
                          </button>
                        </div>
                      </div>

                      {/* Step 3 Controls: Email Preview + Operation Team Execute MAE API */}
                      {activeCase.maeDispatch && (
                        <div className="rounded-lg border border-[#1C3254] bg-[#0B172C] overflow-hidden">
                          <div className="px-4 py-2.5 bg-[#081327] border-b border-[#182C50] flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="font-mono">
                              <span className="text-[#B2D235] font-semibold">
                                {activeCase.maeDispatch.dispatchId}
                              </span>
                              <span className="text-slate-400"> · To: </span>
                              <span className="text-white">{activeCase.maeDispatch.recipientEmail}</span>
                            </div>

                            {activeCase.maeDispatch.status !== 'MAE_EXECUTED' && (
                              <button
                                type="button"
                                disabled={executingMae}
                                onClick={handleExecuteMaeApi}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-sky-600 hover:bg-sky-500 disabled:opacity-50 rounded cursor-pointer whitespace-nowrap"
                              >
                                <Play className="w-3.5 h-3.5" />
                                {executingMae
                                  ? 'Executing MAE API...'
                                  : 'Execute API → Change Value in MAE (OM)'}
                              </button>
                            )}
                          </div>

                          <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                            <div>
                              <div className="text-[11px] font-semibold text-slate-300 mb-1.5">
                                Email Dispatched to Operation Team
                              </div>
                              <pre className="p-3 rounded bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap leading-relaxed max-h-48">
                                {`Subject: ${activeCase.maeDispatch.subject}\n\n${activeCase.maeDispatch.emailBody}`}
                              </pre>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-slate-300 mb-1.5">
                                MAE Northbound API Request ({activeCase.maeDispatch.maeEndpoint})
                              </div>
                              <pre className="p-3 rounded bg-slate-950 text-sky-200 font-mono text-[11px] overflow-x-auto leading-relaxed max-h-48">
                                {JSON.stringify(activeCase.maeDispatch.maeApiPayload, null, 2)}
                              </pre>
                            </div>
                          </div>

                          {activeCase.maeDispatch.status === 'MAE_EXECUTED' && (
                            <div className="px-4 py-2.5 bg-[#11271F] border-t border-[#B2D235]/40 text-xs text-[#D4F060] flex flex-wrap items-center justify-between gap-2">
                              <span>
                                <strong>{activeCase.maeDispatch.maeResponseCode}:</strong>{' '}
                                {activeCase.maeDispatch.maeResponseMessage}
                              </span>
                              <span className="font-mono text-[11px] text-slate-300">
                                Executed by {activeCase.maeDispatch.executedBy}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
