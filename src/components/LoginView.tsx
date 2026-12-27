import { useEffect, useState, type FormEvent } from 'react';
import {
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Lock,
  LogIn,
  ShieldAlert,
  User,
} from 'lucide-react';
import type { AuthLoginResponse } from '../../shared/types';
import { ApiError, ranApi, setAuthToken, type IdentityOption } from '../api/client';
import { Ais5gLogo } from './Ais5gLogo';

interface LoginViewProps {
  onLoginSuccess: (auth: AuthLoginResponse) => void;
}

const DEFAULT_CREDENTIAL_HINTS: Record<string, string> = {
  admin: 'admin123',
  somchai: 'rf1234',
  pranee: 'app1234',
  nattapon: 'de1234',
  wichai: 'mgmt1234',
  kanya: 'noc1234',
  anucha: 'om1234',
};

export function LoginView({ onLoginSuccess }: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoLoginEnabled, setDemoLoginEnabled] = useState(true);
  const [identities, setIdentities] = useState<IdentityOption[]>([]);

  useEffect(() => {
    ranApi.getAuthConfig().then((cfg) => {
      setDemoLoginEnabled(cfg.demoLoginEnabled);
      if (cfg.demoLoginEnabled) {
        setUsername((prev) => prev || 'admin');
        ranApi
          .getIdentities()
          .then((res) => setIdentities(res.identities))
          .catch(() => {});
      }
    });
  }, []);

  const matchedAccount = identities.find(
    (u) =>
      u.username.toLowerCase() === username.trim().toLowerCase() ||
      u.email.toLowerCase() === username.trim().toLowerCase()
  );
  const isMatchedTestUser = Boolean(matchedAccount?.isTestAccount);

  const prodAccounts = identities.filter((u) => !u.isTestAccount && u.isEnabled);
  const testAccounts = identities.filter((u) => u.isTestAccount);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const auth = await ranApi.login(username.trim(), isMatchedTestUser ? '' : password);
      setAuthToken(auth.token);
      onLoginSuccess(auth);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ไม่สามารถเข้าสู่ระบบได้');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickTestLogin = async (testUser: IdentityOption) => {
    setUsername(testUser.username);
    setPassword('');
    setError(null);
    setSubmitting(true);
    try {
      const auth = await ranApi.login(testUser.username, '');
      setAuthToken(auth.token);
      onLoginSuccess(auth);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ไม่สามารถเข้าสู่ระบบได้');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060E1E] text-slate-100 flex items-center justify-center p-4">
      <div
        className={`w-full ${
          demoLoginEnabled
            ? 'max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch'
            : 'max-w-md'
        }`}
      >
        {/* Left: Primary Login Card */}
        <div
          className={`${
            demoLoginEnabled ? 'lg:col-span-6' : ''
          } bg-[#0B172C] border border-[#1C3254] rounded-xl p-7 lg:p-9 flex flex-col justify-between shadow-2xl`}
        >
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <Ais5gLogo className="h-10 w-auto" />
              <span className="px-2.5 py-1 rounded font-mono text-[10px] font-bold bg-[#11271F] text-[#B2D235] border border-[#B2D235]/40">
                RBAC PROTECTED
              </span>
            </div>

            <div>
              <h1 className="text-2xl font-bold text-white tracking-tight">
                Sign in to RAN Pulse
              </h1>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                RAN Network &amp; Event Monitoring · Agentic AI RCA · SLIMS Site Location Governance
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-[#271222] border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1.5">
                  Username หรือ Email
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="เช่น admin, somchai, หรือ test_rf"
                    className="w-full h-10 pl-9 pr-3 text-sm bg-[#071122] text-white placeholder:text-slate-500 border border-[#223C68] rounded-md focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-slate-200">Password</label>
                  {isMatchedTestUser && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-amber-300">
                      <FlaskConical className="w-3 h-3" />
                      Test User ไม่ต้องระบุ Password
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required={!isMatchedTestUser}
                    disabled={isMatchedTestUser}
                    value={isMatchedTestUser ? '' : password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      isMatchedTestUser
                        ? 'ไม่จำเป็นต้องกรอกรหัสผ่านสำหรับ Test Account'
                        : 'กรอกรหัสผ่านของคุณ'
                    }
                    className="w-full h-10 pl-9 pr-10 text-sm bg-[#071122] text-white placeholder:text-slate-500 border border-[#223C68] rounded-md focus:outline-none focus:ring-2 focus:ring-[#B2D235] disabled:opacity-55 disabled:cursor-not-allowed"
                  />
                  {!isMatchedTestUser && (
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 inline-flex items-center justify-center gap-2 text-sm font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md transition-colors cursor-pointer disabled:opacity-50"
              >
                <LogIn className="w-4 h-4" />
                {submitting
                  ? 'กำลังตรวจสอบสิทธิ์...'
                  : isMatchedTestUser
                    ? `Sign In as ${matchedAccount?.displayName} (No Password)`
                    : 'Sign In'}
              </button>
            </form>
          </div>

          <div className="pt-6 mt-6 border-t border-[#182C50] text-[11px] font-mono text-slate-400 flex items-center justify-between">
            <span>Default-Deny RBAC + Audit Log</span>
            <span>Asia/Bangkok (UTC+7)</span>
          </div>
        </div>

        {/* Right: Account Directory & Quick Login Reference (Demo/QA Mode Only) */}
        {demoLoginEnabled && (
        <div className="lg:col-span-6 bg-[#081327] border border-[#1C3254] rounded-xl p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-5">
            {/* Production Accounts */}
            <div>
              <h2 className="text-xs font-semibold text-white flex items-center gap-2 mb-2.5">
                <KeyRound className="w-4 h-4 text-[#B2D235]" />
                Production Accounts (ต้องระบุ Username + Password)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {prodAccounts.map((u) => {
                  const hintPwd = DEFAULT_CREDENTIAL_HINTS[u.username];
                  return (
                    <button
                      key={u.userId}
                      type="button"
                      onClick={() => {
                        setUsername(u.username);
                        setPassword(hintPwd || '');
                        setError(null);
                      }}
                      className="text-left p-2.5 rounded-lg bg-[#0B172C] border border-[#1C3254] hover:border-[#B2D235] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">
                          {u.displayName}
                        </span>
                        <span className="font-mono text-[10px] text-[#B2D235] shrink-0">
                          {u.role}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-400 flex items-center justify-between">
                        <span>user: {u.username}</span>
                        {hintPwd && <span className="text-slate-500">pw: {hintPwd}</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Test Accounts (Passwordless) */}
            <div>
              <h2 className="text-xs font-semibold text-amber-300 flex items-center gap-2 mb-1">
                <FlaskConical className="w-4 h-4" />
                Test Accounts — ไม่ต้องระบุ Password (1-Click Sign In)
              </h2>
              <p className="text-[11px] text-slate-400 mb-2.5">
                คลิกเพื่อเข้าสู่ระบบทดสอบในแต่ละ Role ได้ทันทีโดยไม่ต้องใส่รหัสผ่าน (หรือพิมพ์ Username ด้านซ้ายแล้วกด Sign In ได้เลย)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {testAccounts.map((t) => (
                  <button
                    key={t.userId}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleQuickTestLogin(t)}
                    className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                      t.isEnabled
                        ? 'bg-[#17160F] border-amber-400/30 hover:border-amber-300'
                        : 'bg-[#1F121B] border-rose-500/30 hover:border-rose-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">
                        {t.displayName}
                      </span>
                      <span
                        className={`font-mono text-[10px] shrink-0 ${
                          t.isEnabled ? 'text-amber-300' : 'text-rose-400'
                        }`}
                      >
                        {t.isEnabled ? t.role : 'DISABLED'}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-400 flex items-center justify-between">
                      <span>user: {t.username}</span>
                      <span className="text-amber-300/80">No password</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-400 bg-[#0B172C] border border-[#182C50] rounded-lg p-3">
            Tip: เข้าระบบด้วย <span className="font-mono text-[#B2D235]">admin / admin123</span> เพื่อจัดการ{' '}
            <strong className="text-white">User Management</strong> (แก้ไข Username/Password ของทุกบัญชี) และ{' '}
            <strong className="text-white">Admin Mode</strong> (สลับ Live/Test Mode และ Switch User)
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
