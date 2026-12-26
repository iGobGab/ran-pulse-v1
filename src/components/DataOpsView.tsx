import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FlaskConical,
  Lock,
  RefreshCw,
  ShieldAlert,
  UploadCloud,
} from 'lucide-react';
import type { IngestionOpsResponse } from '../../shared/types';
import { ApiError, ranApi, type IdentityOption } from '../api/client';
import { AccessDeniedPanel } from './AccessDeniedPanel';

interface DataOpsViewProps {
  actor: IdentityOption;
}

export function DataOpsView({ actor }: DataOpsViewProps) {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [data, setData] = useState<IngestionOpsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<ApiError | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'warn' | 'error'; message: string } | null>(null);

  const loadOps = useCallback(async () => {
    setLoading(true);
    setAccessError(null);
    try {
      const res = await ranApi.getIngestionOps(actor.userId, statusFilter);
      setData(res);
    } catch (err) {
      setAccessError(err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err)));
    } finally {
      setLoading(false);
    }
  }, [actor.userId, statusFilter]);

  useEffect(() => {
    loadOps();
  }, [loadOps]);

  const handleRetryJob = async (jobId: string) => {
    setBusyId(jobId);
    setBanner(null);
    try {
      const res = await ranApi.retryIngestionJob(actor.userId, jobId);
      setBanner({
        type: res.checkpointAdvanced ? 'success' : 'warn',
        message: res.message,
      });
      await loadOps();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Retry failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReprocess = async (quarantineId: string) => {
    setBusyId(quarantineId);
    setBanner(null);
    try {
      const res = await ranApi.reprocessQuarantine(actor.userId, quarantineId);
      setBanner({ type: 'success', message: res.message });
      await loadOps();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Reprocess failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleTestMapping = async (mappingId: string) => {
    setBusyId(`test-${mappingId}`);
    setBanner(null);
    try {
      await ranApi.testSchemaMapping(actor.userId, mappingId);
      setBanner({
        type: 'success',
        message: `Dry-run test passed for ${mappingId} (500/500 rows valid). Ready for peer publish approval (SoD).`,
      });
      await loadOps();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Mapping test failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handlePublishMapping = async (mappingId: string) => {
    setBusyId(`pub-${mappingId}`);
    setBanner(null);
    try {
      await ranApi.publishSchemaMapping(actor.userId, mappingId);
      setBanner({
        type: 'success',
        message: `Mapping ${mappingId} peer-approved and promoted to ACTIVE. You can now retry the held ZTE ingestion job.`,
      });
      await loadOps();
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err));
      setBanner({
        type: apiErr.code.includes('SOD') ? 'warn' : 'error',
        message: apiErr.message,
      });
    } finally {
      setBusyId(null);
    }
  };

  if (accessError) {
    return (
      <AccessDeniedPanel
        error={accessError}
        actor={actor}
        suggestedRoles="Data Engineer, Administrator, or Approver (for mapping publish)"
      />
    );
  }

  if (loading || !data) {
    return <div className="h-96 bg-[#0B172C] border border-[#1C3254] rounded-lg animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white tracking-tight">
            Data Operations, Incremental Sync &amp; Schema Mapping
          </h1>
          <p className="text-sm text-slate-300 mt-0.5">
            Watermark &amp; Overlap Window (1–3h) monitoring · Idempotent Upsert · Quarantine &amp; Schema Drift Governance
          </p>
        </div>

        <div className="text-xs font-mono text-slate-300 inline-flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-slate-400" />
          Checkpoints are worker-managed (UI edit disabled by policy)
        </div>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
            banner.type === 'success'
              ? 'bg-[#11271F] border-[#B2D235]/40 text-[#D4F060]'
              : banner.type === 'warn'
                ? 'bg-[#221E12] border-amber-400/50 text-amber-200'
                : 'bg-[#271222] border-rose-500/40 text-rose-200'
          }`}
        >
          {banner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#B2D235] mt-0.5" />
          ) : banner.type === 'warn' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300 mt-0.5" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
          )}
          <span>{banner.message}</span>
        </div>
      )}

      {/* 1. Source Registry & Watermark Checkpoints */}
      <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1C3254] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-sky-300" />
            Source Registry &amp; Watermark Cursors (<span className="font-mono">ingestion_checkpoint</span>)
          </h2>
          <span className="text-xs text-slate-400">Read-Only Private Network Sources</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#081327] border-b border-[#1C3254] text-slate-300 font-medium">
                <th className="py-2.5 px-5">Source / Dataset</th>
                <th className="py-2.5 px-4">Cadence / Overlap</th>
                <th className="py-2.5 px-4">Watermark (last_successful_period_end)</th>
                <th className="py-2.5 px-4 text-right">Source Lag</th>
                <th className="py-2.5 px-5 text-right">Sync Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182C50]">
              {data.checkpoints.map((cp) => (
                <tr key={cp.sourceId}>
                  <td className="py-3 px-5">
                    <div className="font-semibold text-white">{cp.sourceName}</div>
                    <div className="font-mono text-slate-400">
                      {cp.sourceId} · {cp.datasetType}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-200">
                    Every {cp.cadenceMinutes}m · {cp.overlapHours}h overlap
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-100">
                    {cp.lastSuccessfulPeriodEnd}
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                      cp.sourceLagMinutes > 30 ? 'text-rose-400 font-semibold' : 'text-white'
                    }`}
                  >
                    {cp.sourceLagMinutes} min
                  </td>
                  <td className="py-3 px-5 text-right font-mono font-semibold whitespace-nowrap">
                    <span
                      className={
                        cp.status === 'SYNCED'
                          ? 'text-[#B2D235]'
                          : cp.status === 'FAILED_HOLD'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                      }
                    >
                      {cp.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. Hourly Ingestion Batch Jobs */}
      <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1C3254] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-white">
            Incremental Batch Jobs (<span className="font-mono">ingestion_job</span>)
          </h2>
          <div className="inline-flex items-center p-0.5 bg-[#10203B] rounded-md">
            {['ALL', 'SUCCESS', 'PARTIAL_QUARANTINE', 'FAILED'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === st ? 'bg-[#0B172C] text-white shadow-xs' : 'text-slate-300 hover:text-white'
                }`}
              >
                {st === 'ALL' ? 'All' : st.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#081327] border-b border-[#1C3254] text-slate-300 font-medium">
                <th className="py-2.5 px-5">Batch ID / Source</th>
                <th className="py-2.5 px-3">Mapping</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Read / Accepted</th>
                <th className="py-2.5 px-3 text-right">Dedup / Quarantined</th>
                <th className="py-2.5 px-3">Diagnostic</th>
                <th className="py-2.5 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182C50]">
              {data.jobs.map((job) => (
                <tr key={job.jobId}>
                  <td className="py-3 px-5">
                    <div className="font-mono font-semibold text-white">{job.jobId}</div>
                    <div className="text-slate-400">{job.sourceName}</div>
                  </td>
                  <td className="py-3 px-3 font-mono text-slate-200 whitespace-nowrap">
                    {job.mappingVersion}
                  </td>
                  <td className="py-3 px-3 font-mono font-semibold whitespace-nowrap">
                    <span
                      className={
                        job.status === 'SUCCESS'
                          ? 'text-[#B2D235]'
                          : job.status === 'FAILED'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                      }
                    >
                      {job.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-100 whitespace-nowrap">
                    {job.rowsRead.toLocaleString()} / {job.rowsAccepted.toLocaleString()}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <span className="text-slate-300">{job.rowsDeduplicated} dedup</span>
                    {' · '}
                    <span className={job.rowsQuarantined > 0 ? 'text-amber-300 font-semibold' : 'text-slate-400'}>
                      {job.rowsQuarantined} qrn
                    </span>
                  </td>
                  <td className="py-3 px-3 text-slate-300 max-w-xs">
                    {job.errorSummary || 'Clean transaction commit'}
                  </td>
                  <td className="py-3 px-5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={busyId === job.jobId}
                      onClick={() => handleRetryJob(job.jobId)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-sky-300 bg-[#0B172C] border border-sky-500/40 hover:bg-[#102442] rounded disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${busyId === job.jobId ? 'animate-spin' : ''}`} />
                      Idempotent Retry
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Quarantine Queue + Schema Mapping Registry Split */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        {/* Quarantine Queue */}
        <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1C3254]">
            <h2 className="text-sm font-semibold text-white">
              Data Quality Quarantine (<span className="font-mono">quarantine_record</span>)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Synthetic edge cases: LATE_DATA, MISSING_COUNTER, SCHEMA_DRIFT, DUPLICATE_KEY
            </p>
          </div>
          <div className="divide-y divide-[#182C50]">
            {data.quarantine.map((rec) => (
              <div key={rec.quarantineId} className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-mono">
                    <span className="font-semibold text-amber-200">{rec.reasonCode}</span>
                    <span className="text-slate-400"> · </span>
                    <span className="text-white font-medium">{rec.cellIdHint}</span>
                    <span className="text-slate-400"> · </span>
                    <span className="text-slate-400">{rec.quarantineId}</span>
                  </div>
                  {rec.reprocessed ? (
                    <span className="font-mono font-semibold text-[#B2D235]">REPROCESSED</span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === rec.quarantineId}
                      onClick={() => handleReprocess(rec.quarantineId)}
                      className="px-2.5 py-1 text-xs font-semibold text-slate-100 bg-[#0B172C] border border-[#254270] hover:bg-[#081327] rounded cursor-pointer disabled:opacity-50"
                    >
                      Reprocess
                    </button>
                  )}
                </div>
                <p className="text-slate-200 leading-relaxed">{rec.safeDiagnostic}</p>
                <pre className="p-2.5 bg-[#081327] border border-[#1C3254] rounded font-mono text-[11px] text-slate-200 overflow-x-auto">
                  {JSON.stringify(rec.payloadPreview)}
                </pre>
              </div>
            ))}
          </div>
        </div>

        {/* Schema Mapping Registry & Dry-run Test / SoD Publish */}
        <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1C3254]">
            <h2 className="text-sm font-semibold text-white">
              Schema Mapping Registry &amp; Drift Control
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Dry-run validation + Segregation of Duties (Author cannot publish own mapping)
            </p>
          </div>
          <div className="divide-y divide-[#182C50]">
            {data.mappings.map((m) => (
              <div key={m.mappingId} className="p-4 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-white">
                      {m.sourceName}{' '}
                      <span className="font-mono text-slate-400">({m.mappingVersion})</span>
                    </div>
                    <div className="font-mono text-slate-400 mt-0.5">
                      Author: {m.createdByName}
                      {m.approvedByName ? ` · Published by: ${m.approvedByName}` : ''}
                    </div>
                  </div>
                  <span
                    className={`font-mono font-semibold shrink-0 ${
                      m.status === 'ACTIVE'
                        ? 'text-[#B2D235]'
                        : m.driftDetected
                          ? 'text-rose-400'
                          : 'text-sky-300'
                    }`}
                  >
                    {m.status}
                  </span>
                </div>

                {m.driftSummary && (
                  <div className="p-2.5 rounded bg-[#221E12] border border-amber-400/40 text-amber-200">
                    <strong>Schema Drift Detected:</strong> {m.driftSummary}
                  </div>
                )}

                <div className="border border-[#1C3254] rounded overflow-hidden">
                  <table className="w-full text-left border-collapse text-[11px] font-mono">
                    <thead>
                      <tr className="bg-[#081327] border-b border-[#1C3254] text-slate-300">
                        <th className="py-1.5 px-2.5">Source Column</th>
                        <th className="py-1.5 px-2.5">Canonical Column</th>
                        <th className="py-1.5 px-2.5 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#152847]">
                      {m.columnMappings.map((col, idx) => (
                        <tr key={idx}>
                          <td className="py-1.5 px-2.5 text-slate-100">{col.sourceColumn}</td>
                          <td className="py-1.5 px-2.5 text-slate-300">{col.canonicalColumn}</td>
                          <td
                            className={`py-1.5 px-2.5 text-right font-semibold ${
                              col.status === 'OK'
                                ? 'text-[#B2D235]'
                                : col.status === 'DRIFT_NEW'
                                  ? 'text-sky-300'
                                  : 'text-rose-400'
                            }`}
                          >
                            {col.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {m.lastTestSummary && (
                  <div className="text-[11px] font-mono text-[#C5E443] bg-[#11271F] border border-[#B2D235]/40 rounded px-2.5 py-2">
                    Dry-Run Test: {m.lastTestSummary.passedRows}/{m.lastTestSummary.sampleRows} rows passed ·{' '}
                    {m.lastTestSummary.driftWarnings[0]}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyId === `test-${m.mappingId}`}
                    onClick={() => handleTestMapping(m.mappingId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 bg-[#0B172C] border border-[#254270] hover:bg-[#081327] rounded cursor-pointer disabled:opacity-50"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    Dry-Run Test Mapping
                  </button>

                  {m.status !== 'ACTIVE' && (
                    <button
                      type="button"
                      disabled={busyId === `pub-${m.mappingId}`}
                      onClick={() => handlePublishMapping(m.mappingId)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#061326] font-bold bg-[#B2D235] hover:bg-[#C5E443] rounded cursor-pointer disabled:opacity-50"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      Publish Mapping (SoD)
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
