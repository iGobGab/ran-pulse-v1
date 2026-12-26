import { useEffect, useState } from 'react';
import { BookOpen, Check, Copy, Database, Download, FileCode2 } from 'lucide-react';
import type { SopDocument } from '../../shared/types';
import { ranApi } from '../api/client';

export function SpecsBlueprintView() {
  const [tab, setTab] = useState<'openapi' | 'postgres' | 'sop'>('openapi');
  const [openapiYaml, setOpenapiYaml] = useState('');
  const [postgresSql, setPostgresSql] = useState('');
  const [sops, setSops] = useState<SopDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    ranApi
      .getSpecs()
      .then((res) => {
        setOpenapiYaml(res.openapiYaml);
        setPostgresSql(res.postgresSchemaSql);
        setSops(res.sopDocuments);
      })
      .finally(() => setLoading(false));
  }, []);

  const currentCode = tab === 'openapi' ? openapiYaml : postgresSql;
  const currentFilename = tab === 'openapi' ? 'openapi.yaml' : 'postgresql_schema.sql';

  const handleCopy = async () => {
    await navigator.clipboard.writeText(currentCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([currentCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = currentFilename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white tracking-tight">
            API Contract (OpenAPI 3.1) &amp; PostgreSQL Canonical Schema
          </h1>
          <p className="text-sm text-slate-300 mt-0.5">
            Production Intranet specifications implementing Steps 5 &amp; 6 of the Blueprint + Vendor-Scoped SOP RAG Corpus
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-[#071122] border border-[#1C3254] rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('openapi')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'openapi' ? 'bg-[#16315B] text-[#B2D235] shadow-xs' : 'text-slate-300 hover:text-white'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            OpenAPI 3.1 (.yaml)
          </button>
          <button
            type="button"
            onClick={() => setTab('postgres')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'postgres' ? 'bg-[#16315B] text-[#B2D235] shadow-xs' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            PostgreSQL Schema (.sql)
          </button>
          <button
            type="button"
            onClick={() => setTab('sop')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'sop' ? 'bg-[#16315B] text-[#B2D235] shadow-xs' : 'text-slate-300 hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            RAN SOP Corpus ({sops.length})
          </button>
        </div>
      </div>

      {/* Key Architectural Guarantees Strip */}
      <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg grid grid-cols-1 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#182C50] text-xs">
        <div className="p-4">
          <div className="font-semibold text-white">Ratio-of-Sums Roll-Up</div>
          <p className="text-slate-300 mt-1">
            Stores raw numerator/denominator counters in <span className="font-mono">cell_kpi_hourly</span> &amp; computes MV roll-ups accurately.
          </p>
        </div>
        <div className="p-4">
          <div className="font-semibold text-white">Idempotent Upsert &amp; Partitions</div>
          <p className="text-slate-300 mt-1">
            Range-partitioned by <span className="font-mono">period_start</span> with unique key <span className="font-mono">(cell_id, period_start, rat, version)</span>.
          </p>
        </div>
        <div className="p-4">
          <div className="font-semibold text-white">DB-Level SoD Constraints</div>
          <p className="text-slate-300 mt-1">
            <span className="font-mono">CHECK (approved_by &lt;&gt; created_by)</span> enforced on both <span className="font-mono">rca_case</span> and <span className="font-mono">schema_mapping</span>.
          </p>
        </div>
        <div className="p-4">
          <div className="font-semibold text-white">Zero Live MML Execution</div>
          <p className="text-slate-300 mt-1">
            No OpenAPI endpoint exists to run MML on network elements or edit ingestion checkpoints directly.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="h-96 bg-[#0B172C] border border-[#1C3254] rounded-lg animate-pulse" />
      ) : tab === 'sop' ? (
        <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg divide-y divide-[#182C50]">
          {sops.map((doc) => (
            <div key={doc.sopId} className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-semibold text-sky-300">{doc.sopId}</span>
                  <span className="text-slate-400 mx-2">·</span>
                  <span className="text-sm font-semibold text-white">{doc.title}</span>
                </div>
                <span className="font-mono text-xs text-slate-300">
                  Vendor: {doc.vendor} · RAT: {doc.rat} · {doc.category}
                </span>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed">{doc.content}</p>
              {doc.mmlTemplates.length > 0 && (
                <pre className="p-3 rounded bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto">
                  {doc.mmlTemplates.join('\n')}
                </pre>
              )}
              <ul className="list-disc pl-4 space-y-1 text-xs text-slate-300">
                {doc.guardrails.map((g, idx) => (
                  <li key={idx}>{g}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-900 text-slate-200 flex items-center justify-between text-xs font-mono">
            <span>/docs/{currentFilename}</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </button>
            </div>
          </div>
          <pre className="p-5 bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto max-h-[640px] leading-relaxed">
            {currentCode}
          </pre>
        </div>
      )}
    </div>
  );
}
