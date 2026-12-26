import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  FlaskConical,
  History,
  Radio,
  RotateCcw,
  Shield,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import type { AdminModeStateResponse, AppMode, AppUser, RbacRole } from '../../shared/types';
import { ApiError, ranApi, type IdentityOption } from '../api/client';
import { AccessDeniedPanel } from './AccessDeniedPanel';

interface AdminModeViewProps {
  realActor: IdentityOption;
  effectiveActor: IdentityOption;
  onModeStateChanged: (nextState: AdminModeStateResponse) => void;
}

const ROLE_ORDER: RbacRole[] = [
  'MANAGEMENT',
  'RF_ENGINEER',
  'NOC',
  'OM',
  'DATA_ENGINEER',
  'APPROVER',
  'ADMINISTRATOR',
];

const ROLE_SUMMARIES: Record<RbacRole, string> = {
  MANAGEMENT: 'Executive Overview, KPI reports & policy approval.',
  RF_ENGINEER: 'Area/Cell KPI, Agentic AI RCA drafting, Serving Cell & Site Location management.',
  NOC: '24/7 hourly monitoring, alert triage & case acknowledgement.',
  OM: 'Field Ops ticket dispatch after HITL approval.',
  DATA_ENGINEER: 'Data Ops, watermarks, quarantine reprocess, schema mapping & Site Location upload.',
  APPROVER: 'HITL review, RCA approval & peer schema mapping publish (SoD).',
  ADMINISTRATOR: 'User & Role Management, Security Audit Trail & Admin Mode control.',
};

function formatIct(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const ict = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  return `${String(ict.getUTCDate()).padStart(2, '0')}/${String(ict.getUTCMonth() + 1).padStart(
    2,
    '0'
  )}/${ict.getUTCFullYear()} ${String(ict.getUTCHours()).padStart(2, '0')}:${String(
    ict.getUTCMinutes()
  ).padStart(2, '0')}:${String(ict.getUTCSeconds()).padStart(2, '0')} ICT`;
}

export function AdminModeView({
  realActor,
  effectiveActor,
  onModeStateChanged,
}: AdminModeViewProps) {
  const [state, setState] = useState<AdminModeStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadModeState = useCallback(async () => {
    setLoading(true);
    setAccessError(null);
    try {
      const res = await ranApi.getAdminMode(effectiveActor.userId, realActor.userId);
      setState(res);
      onModeStateChanged(res);
    } catch (err) {
      setAccessError(err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err)));
    } finally {
      setLoading(false);
    }
  }, [effectiveActor.userId, realActor.userId, onModeStateChanged]);

  useEffect(() => {
    loadModeState();
  }, [loadModeState]);

  const handleSetMode = async (nextMode: AppMode) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await ranApi.setAdminMode(effectiveActor.userId, nextMode, realActor.userId);
      setState(res);
      onModeStateChanged(res);
      setBanner({
        type: 'success',
        message:
          nextMode === 'TEST'
            ? 'เปิดใช้งาน TEST MODE เรียบร้อย — สามารถ Switch User ไปเป็น Test Account ในทุก Role ได้ทันที'
            : 'กลับสู่ LIVE MODE เรียบร้อย — ยกเลิกการ Switch User และกลับสู่บัญชี Admin จริงแล้ว',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to switch mode.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleImpersonate = async (targetUser: AppUser | null) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await ranApi.impersonateUser(
        effectiveActor.userId,
        targetUser ? targetUser.userId : null,
        realActor.userId
      );
      setState(res);
      onModeStateChanged(res);
      setBanner({
        type: 'success',
        message: targetUser
          ? `Switch User สำเร็จ — กำลังทดสอบระบบในฐานะ "${targetUser.displayName}" (${targetUser.role}) สามารถกด Switch Back กลับมาเป็น Admin ได้ทุกเมื่อ`
          : `Switch Back สำเร็จ — กลับสู่บัญชี Administrator จริง (${realActor.displayName}) แล้ว`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Impersonation failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  if (accessError) {
    return (
      <AccessDeniedPanel
        error={accessError}
        actor={realActor}
        suggestedRoles="Administrator (Thongchai V.)"
      />
    );
  }

  if (loading && !state) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-28 bg-[#0B172C] border border-[#1C3254] rounded-lg" />
        <div className="h-72 bg-[#0B172C] border border-[#1C3254] rounded-lg" />
      </div>
    );
  }

  if (!state) return null;

  const isTestMode = state.mode === 'TEST';
  const isImpersonating = Boolean(state.impersonatedUserId);

  const sortedTestUsers = [...state.testUsers].sort((a, b) => {
    if (a.isEnabled !== b.isEnabled) return a.isEnabled ? -1 : 1;
    return ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role);
  });

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#B2D235]" />
            Admin Mode — Live Mode / Test Mode &amp; Role Impersonation
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            เฉพาะผู้ดูแลระบบ (ADMINISTRATOR) เท่านั้น · แยกโหมดการทำงานจริง (Live Mode) ออกจากโหมดทดสอบสิทธิ์ (Test Mode) พร้อมสลับผู้ใช้ทดสอบครบทุก Role และสลับกลับได้ทันที
          </p>
        </div>

        {isImpersonating && (
          <button
            type="button"
            disabled={busy}
            onClick={() => handleImpersonate(null)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md cursor-pointer whitespace-nowrap self-start"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Switch Back to Admin ({realActor.displayName})
          </button>
        )}
      </div>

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

      {/* Mode Switcher Panel (Live Mode vs Test Mode) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* LIVE MODE Card */}
        <div
          className={`rounded-lg border p-5 transition-colors ${
            !isTestMode
              ? 'bg-[#0E231D] border-[#B2D235]'
              : 'bg-[#0B172C] border-[#1C3254] opacity-85 hover:opacity-100'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className={`p-2 rounded-md ${
                  !isTestMode ? 'bg-[#B2D235]/20 text-[#B2D235]' : 'bg-[#10203B] text-slate-400'
                }`}
              >
                <Radio className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white flex items-center gap-2">
                  LIVE MODE
                  {!isTestMode && (
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-[#B2D235] text-[#061326]">
                      ACTIVE
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-400 mt-0.5">
                  โหมดปฏิบัติการจริง — บังคับใช้สิทธิ์ตามบัญชีที่ล็อกอินจริงเท่านั้น
                </div>
              </div>
            </div>

            {isTestMode && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSetMode('LIVE')}
                className="px-3.5 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                Switch to Live Mode
              </button>
            )}
          </div>

          <ul className="mt-4 space-y-1.5 text-xs text-slate-300 list-disc pl-5">
            <li>ปิดการสลับผู้ใช้จำลอง (Impersonation Disabled)</li>
            <li>ทุกคำสั่งทำงานภายใต้บัญชีจริง: <span className="font-mono text-white">{realActor.displayName} ({realActor.role})</span></li>
            <li>บันทึกประวัติการเปลี่ยนโหมดทุกครั้งใน <span className="font-mono">audit_log</span></li>
          </ul>
        </div>

        {/* TEST MODE Card */}
        <div
          className={`rounded-lg border p-5 transition-colors ${
            isTestMode
              ? 'bg-[#221D10] border-amber-400'
              : 'bg-[#0B172C] border-[#1C3254] opacity-85 hover:opacity-100'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className={`p-2 rounded-md ${
                  isTestMode ? 'bg-amber-400/20 text-amber-300' : 'bg-[#10203B] text-slate-400'
                }`}
              >
                <FlaskConical className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white flex items-center gap-2">
                  TEST MODE
                  {isTestMode && (
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-amber-400 text-[#061326]">
                      ACTIVE
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-400 mt-0.5">
                  โหมดทดสอบสิทธิ์ — Admin สามารถ Switch User ไปเป็น Test Account ในทุก Role
                </div>
              </div>
            </div>

            {!isTestMode && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSetMode('TEST')}
                className="px-3.5 py-2 text-xs font-bold text-[#061326] bg-amber-400 hover:bg-amber-300 rounded-md cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                Enable Test Mode
              </button>
            )}
          </div>

          <ul className="mt-4 space-y-1.5 text-xs text-slate-300 list-disc pl-5">
            <li>สลับบัญชีทดสอบได้ครบทุก 7 Roles + Disabled User เพื่อตรวจสอบ RBAC และ SoD</li>
            <li>มีแถบแจ้งเตือนสีอำพันด้านบนและปุ่ม <strong className="text-amber-300">Switch Back to Admin</strong> ตลอดเวลา</li>
            <li>สถานะล่าสุด: <span className="font-mono text-slate-200">{state.updatedBy}</span> · {formatIct(state.updatedAt)}</li>
          </ul>
        </div>
      </div>

      {/* Test User Switcher Grid */}
      <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-[#182C50] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-300" />
              Test User Switcher (All Roles)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {isTestMode
                ? 'เลือก Test User ที่ต้องการสลับไปทดสอบมุมมองและสิทธิ์ของ Role นั้นๆ ได้ทันที'
                : 'เปิดใช้งาน TEST MODE ด้านบนก่อน จึงจะสามารถ Switch User ไปทดสอบ Role ต่างๆ ได้'}
            </p>
          </div>

          <div className="text-xs font-mono text-slate-300">
            Active Viewing As:{' '}
            <span className={isImpersonating ? 'text-amber-300 font-bold' : 'text-[#B2D235] font-bold'}>
              {effectiveActor.displayName} ({effectiveActor.role})
            </span>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {sortedTestUsers.map((tu) => {
            const isActiveTarget = state.impersonatedUserId === tu.userId;
            return (
              <div
                key={tu.userId}
                className={`rounded-lg border p-4 flex flex-col justify-between gap-3 transition-colors ${
                  isActiveTarget
                    ? 'bg-[#221D10] border-amber-400'
                    : 'bg-[#081327] border-[#1C3254]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#B2D235]">
                      {tu.role}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold ${
                        tu.isEnabled
                          ? 'bg-[#11271F] text-[#B2D235]'
                          : 'bg-[#271222] text-rose-400'
                      }`}
                    >
                      {tu.isEnabled ? 'TEST' : 'DISABLED'}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-white">{tu.displayName}</div>
                  <div className="text-[11px] font-mono text-slate-400 truncate">{tu.email}</div>
                  <p className="text-[11px] text-slate-400 leading-relaxed pt-1">
                    {tu.isEnabled
                      ? ROLE_SUMMARIES[tu.role]
                      : 'ใช้ทดสอบ Default Deny (HTTP 403 ACCOUNT_DISABLED) ทุกหน้าจอ'}
                  </p>
                </div>

                {isActiveTarget ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleImpersonate(null)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Switch Back to Admin
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!isTestMode || busy}
                    onClick={() => handleImpersonate(tu)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-200 bg-[#142544] border border-amber-400/40 hover:bg-amber-400 hover:text-[#061326] disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    Switch to {tu.role.replace('_', ' ')}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Mode & Impersonation Audit History */}
      <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#182C50] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <History className="w-4 h-4 text-sky-300" />
            Admin Mode &amp; User Switch History
          </h2>
          <span className="text-xs font-mono text-slate-400">{state.modeHistory.length} events</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#081327] border-b border-[#1C3254] text-slate-300">
                <th className="py-2.5 px-5">Timestamp (ICT)</th>
                <th className="py-2.5 px-4">Real Admin</th>
                <th className="py-2.5 px-4">Action</th>
                <th className="py-2.5 px-5">Target Test User</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152847]">
              {state.modeHistory.map((ev) => (
                <tr key={ev.eventId}>
                  <td className="py-2.5 px-5 font-mono text-slate-300 whitespace-nowrap">
                    {formatIct(ev.timestamp)}
                  </td>
                  <td className="py-2.5 px-4 text-white font-medium">{ev.adminName}</td>
                  <td className="py-2.5 px-4 font-mono font-semibold">
                    <span
                      className={
                        ev.action.includes('TEST') || ev.action === 'IMPERSONATE_START'
                          ? 'text-amber-300'
                          : 'text-[#B2D235]'
                      }
                    >
                      {ev.action}
                    </span>
                  </td>
                  <td className="py-2.5 px-5 text-slate-200">
                    {ev.targetDisplayName ? (
                      <span className="inline-flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-amber-300" />
                        {ev.targetDisplayName}{' '}
                        <span className="font-mono text-slate-400">({ev.targetRole})</span>
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
              {state.modeHistory.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-400">
                    ยังไม่มีประวัติการสลับโหมดในเซสชันนี้
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
