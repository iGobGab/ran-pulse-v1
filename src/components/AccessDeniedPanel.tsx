import { ShieldAlert } from 'lucide-react';
import type { ApiError, IdentityOption } from '../api/client';

interface AccessDeniedPanelProps {
  error?: ApiError;
  actor?: IdentityOption | null;
  suggestedRoles?: string;
  code?: string;
  message?: string;
  requiredPermission?: string;
  actorRole?: string;
}

export function AccessDeniedPanel({
  error,
  actor,
  suggestedRoles,
  code,
  message,
  requiredPermission,
  actorRole,
}: AccessDeniedPanelProps) {
  const status = error?.status ?? 403;
  const errCode = error?.code ?? code ?? 'RBAC_FORBIDDEN';
  const errMessage =
    error?.message ?? message ?? 'You do not have permission to access this resource.';
  const reqPerm = error?.requiredPermission ?? requiredPermission;
  const roleLabel = actor?.role ?? actorRole ?? 'NONE';

  return (
    <div className="bg-[#0B172C] border border-rose-500/40 rounded-lg p-8 max-w-2xl mx-auto my-8">
      <div className="flex items-start gap-4">
        <div className="p-2.5 rounded-md bg-rose-500/15 text-rose-400 shrink-0">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <div className="space-y-3 min-w-0">
          <div>
            <p className="text-xs font-mono text-rose-400 font-medium">
              HTTP {status} · {errCode}
            </p>
            <h2 className="text-lg font-semibold text-white mt-1">
              Access Denied by Backend RBAC (Default Deny)
            </h2>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">{errMessage}</p>

          <div className="pt-3 border-t border-[#182C50] text-xs text-slate-400 space-y-1.5 font-mono">
            <div>
              Current Identity:{' '}
              <span className="text-white font-medium">{actor?.displayName || roleLabel}</span> (
              {roleLabel}
              {actor ? ` · ${actor.isEnabled ? 'Enabled' : 'Disabled'}` : ''})
            </div>
            {reqPerm && (
              <div>
                Required Permission:{' '}
                <span className="text-[#B2D235] font-medium">{reqPerm}</span>
              </div>
            )}
            <div>Audit Record: Logged to immutable security audit_log table.</div>
          </div>

          {suggestedRoles && (
            <p className="text-xs text-slate-400 pt-1">
              Switch the simulated identity in the left sidebar to test authorized access (
              {suggestedRoles}).
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
