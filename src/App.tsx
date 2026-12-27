/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Database,
  FileCode2,
  FlaskConical,
  Layers,
  LogOut,
  MapPin,
  Menu,
  Radio,
  RadioTower,
  RotateCcw,
  Shield,
  Sliders,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import type { AdminModeStateResponse, AppMode, AuthLoginResponse } from '../shared/types';
import { getAuthToken, ranApi, setAuthToken, type IdentityOption } from './api/client';
import { Ais5gLogo } from './components/Ais5gLogo';
import { LoginView } from './components/LoginView';
import { RanAssistantChat } from './components/RanAssistantChat';

const ExecutiveOverview = lazy(() =>
  import('./components/ExecutiveOverview').then((m) => ({ default: m.ExecutiveOverview }))
);
const AreaCellRcaView = lazy(() =>
  import('./components/AreaCellRcaView').then((m) => ({ default: m.AreaCellRcaView }))
);
const ServingCellManagementView = lazy(() =>
  import('./components/ServingCellManagementView').then((m) => ({
    default: m.ServingCellManagementView,
  }))
);
const SiteLocationView = lazy(() =>
  import('./components/SiteLocationView').then((m) => ({ default: m.SiteLocationView }))
);
const PolygonManagementView = lazy(() =>
  import('./components/PolygonManagementView').then((m) => ({
    default: m.PolygonManagementView,
  }))
);
const DataOpsView = lazy(() =>
  import('./components/DataOpsView').then((m) => ({ default: m.DataOpsView }))
);
const RbacAdminView = lazy(() =>
  import('./components/RbacAdminView').then((m) => ({ default: m.RbacAdminView }))
);
const AdminModeView = lazy(() =>
  import('./components/AdminModeView').then((m) => ({ default: m.AdminModeView }))
);
const SpecsBlueprintView = lazy(() =>
  import('./components/SpecsBlueprintView').then((m) => ({ default: m.SpecsBlueprintView }))
);

type ScreenKey =
  | 'overview'
  | 'rca'
  | 'serving-cells'
  | 'site-locations'
  | 'polygon-management'
  | 'dataops'
  | 'user-management'
  | 'admin-mode'
  | 'specs';

const NAV_ITEMS: Array<{
  key: ScreenKey;
  label: string;
  section: 'Operations' | 'Governance & Admin';
  icon: typeof Activity;
}> = [
  { key: 'overview', label: 'Network & Traffic Monitor', section: 'Operations', icon: Activity },
  { key: 'rca', label: 'Area, Event & Cell RCA', section: 'Operations', icon: Bot },
  {
    key: 'serving-cells',
    label: 'Serving Cell Management',
    section: 'Operations',
    icon: MapPin,
  },
  {
    key: 'site-locations',
    label: 'Site Location (SLIMS)',
    section: 'Operations',
    icon: RadioTower,
  },
  {
    key: 'polygon-management',
    label: 'Polygon Management',
    section: 'Operations',
    icon: Layers,
  },
  { key: 'dataops', label: 'Data Ops & Mapping', section: 'Operations', icon: Database },
  {
    key: 'user-management',
    label: 'User Management',
    section: 'Governance & Admin',
    icon: Users,
  },
  {
    key: 'admin-mode',
    label: 'Admin Mode',
    section: 'Governance & Admin',
    icon: Sliders,
  },
  { key: 'specs', label: 'API & DB Blueprint', section: 'Governance & Admin', icon: FileCode2 },
];

export default function App() {
  const [screen, setScreen] = useState<ScreenKey>('overview');
  const [selectedAreaId, setSelectedAreaId] = useState<string>('ALL');
  const [selectedCellId, setSelectedCellId] = useState<string | null>('BKK002L21_2');
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);

  const [authChecking, setAuthChecking] = useState(true);
  const [signedInUser, setSignedInUser] = useState<IdentityOption | null>(null);
  const [identities, setIdentities] = useState<IdentityOption[]>([]);

  const [appMode, setAppMode] = useState<AppMode>('LIVE');
  const [impersonatedUserId, setImpersonatedUserId] = useState<string | null>(null);
  const [switchingBanner, setSwitchingBanner] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const loadIdentities = useCallback(() => {
    ranApi
      .getIdentities()
      .then((res) => {
        setIdentities(res.identities);
      })
      .catch(() => {});
  }, []);

  // Restore active session on page load
  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    ranApi
      .getMe()
      .then((res) => {
        setSignedInUser(res.user);
        if (res.adminMode) {
          setAppMode(res.adminMode.mode);
          setImpersonatedUserId(res.adminMode.impersonatedUserId);
        } else {
          setAppMode('LIVE');
          setImpersonatedUserId(null);
        }
        loadIdentities();
      })
      .catch(() => {
        setAuthToken(null);
        setSignedInUser(null);
      })
      .finally(() => {
        setAuthChecking(false);
      });
  }, [loadIdentities]);

  const handleLoginSuccess = useCallback(
    (auth: AuthLoginResponse) => {
      setSignedInUser(auth.user);
      setScreen('overview');
      setAppMode('LIVE');
      setImpersonatedUserId(null);
      loadIdentities();
      if (auth.user.role === 'ADMINISTRATOR' && auth.user.isEnabled) {
        ranApi
          .getAdminMode(auth.user.userId, auth.user.userId)
          .then((res) => {
            setAppMode(res.mode);
            setImpersonatedUserId(res.impersonatedUserId);
          })
          .catch(() => {});
      }
    },
    [loadIdentities]
  );

  const handleLogout = async () => {
    await ranApi.logout();
    setSignedInUser(null);
    setAppMode('LIVE');
    setImpersonatedUserId(null);
    setScreen('overview');
  };

  const handleModeStateChanged = useCallback((next: AdminModeStateResponse) => {
    setAppMode(next.mode);
    setImpersonatedUserId(next.impersonatedUserId);
  }, []);

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#060E1E] flex items-center justify-center text-slate-300 text-xs font-mono">
        Verifying authenticated session...
      </div>
    );
  }

  if (!signedInUser) {
    return <LoginView onLoginSuccess={handleLoginSuccess} />;
  }

  // Keep signedInUser metadata synced with latest directory updates
  const realActor: IdentityOption =
    identities.find((i) => i.userId === signedInUser.userId) ?? signedInUser;

  const isRealAdmin = realActor.role === 'ADMINISTRATOR' && realActor.isEnabled;

  const impersonatedActor =
    isRealAdmin && appMode === 'TEST' && impersonatedUserId
      ? identities.find((i) => i.userId === impersonatedUserId) ?? null
      : null;

  const effectiveActor: IdentityOption = impersonatedActor ?? realActor;
  const isImpersonating = Boolean(impersonatedActor);

  const testAccounts = identities.filter((i) => i.isTestAccount);

  const handleQuickSwitchTestUser = async (targetId: string | null) => {
    if (!isRealAdmin) return;
    setSwitchingBanner(true);
    try {
      const res = await ranApi.impersonateUser(effectiveActor.userId, targetId, realActor.userId);
      handleModeStateChanged(res);
    } finally {
      setSwitchingBanner(false);
    }
  };

  const handleQuickExitToLive = async () => {
    if (!isRealAdmin) return;
    setSwitchingBanner(true);
    try {
      const res = await ranApi.setAdminMode(effectiveActor.userId, 'LIVE', realActor.userId);
      handleModeStateChanged(res);
    } finally {
      setSwitchingBanner(false);
    }
  };

  const currentNav = NAV_ITEMS.find((n) => n.key === screen)!;

  const handleDrillDownToArea = (areaId: string, worstCellId?: string | null) => {
    setSelectedAreaId(areaId);
    if (worstCellId) {
      setSelectedCellId(worstCellId);
    }
    setScreen('rca');
  };

  const handleOpenServingCellManager = (zoneId?: string) => {
    setSelectedZoneId(zoneId ?? null);
    setScreen('serving-cells');
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#081327] text-slate-200 select-none">
      {/* AIS Brand Logo */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-[#182C50] shrink-0">
        <button
          type="button"
          onClick={() => {
            setScreen('overview');
            setMobileNavOpen(false);
          }}
          className="flex items-center text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B2D235] rounded"
        >
          <Ais5gLogo className="h-9 w-auto" />
        </button>
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
        {(['Operations', 'Governance & Admin'] as const).map((group) => (
          <div key={group} className="space-y-1">
            <div className="px-2.5 text-[11px] font-medium text-slate-400">{group}</div>
            {NAV_ITEMS.filter((item) => item.section === group).map((item) => {
              const Icon = item.icon;
              const isActive = screen === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setScreen(item.key);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[#12264A] text-[#C5E443] border border-[#B2D235]/40'
                      : 'text-slate-300 border border-transparent hover:bg-[#0E1E3B] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#B2D235]' : 'text-slate-400'}`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.key === 'admin-mode' && isRealAdmin && (
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold shrink-0 ${
                        appMode === 'TEST'
                          ? 'bg-amber-400 text-[#061326]'
                          : 'bg-[#11271F] text-[#B2D235] border border-[#B2D235]/40'
                      }`}
                    >
                      {appMode}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Authenticated Session Panel */}
      <div className="p-4 border-t border-[#182C50] bg-[#060F20] space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-300">
          <span className="flex items-center gap-1.5 min-w-0">
            <UserCircle2 className="w-4 h-4 text-[#B2D235] shrink-0" />
            <span className="truncate">
              {isImpersonating ? 'Viewing as Test User' : 'Signed-In User'}
            </span>
          </span>
          <span
            className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
              appMode === 'TEST'
                ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                : 'bg-[#11271F] text-[#B2D235] border border-[#B2D235]/30'
            }`}
          >
            {appMode}
          </span>
        </div>

        <div
          className={`p-2.5 rounded-md border text-xs space-y-0.5 ${
            isImpersonating
              ? 'bg-[#221D10] border-amber-400/40'
              : 'bg-[#0C1C38] border-[#223C68]'
          }`}
        >
          <div className="font-semibold text-white truncate">{effectiveActor.displayName}</div>
          <div className="font-mono text-[11px] text-[#B2D235] truncate">
            @{effectiveActor.username} · {effectiveActor.role}
          </div>
          {isImpersonating && (
            <div className="text-[10px] text-amber-300/90 pt-0.5">
              Real Admin: {realActor.displayName}
            </div>
          )}
        </div>

        {isImpersonating && (
          <button
            type="button"
            disabled={switchingBanner}
            onClick={() => handleQuickSwitchTestUser(null)}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Switch Back to Admin
          </button>
        )}

        <button
          type="button"
          onClick={handleLogout}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 bg-[#0B172C] border border-[#223C68] hover:border-rose-400/60 hover:text-rose-300 rounded-md transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#060E1E] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-[#182C50] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full shadow-2xl">{sidebarContent}</div>
          <div className="flex-1 bg-slate-950/70" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-14 bg-[#0A162D] border-b border-[#182C50] px-4 lg:px-8 flex items-center justify-between gap-6 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 text-slate-300 hover:text-white cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-400 truncate">
              <span className="text-[#B2D235] font-semibold hidden sm:inline whitespace-nowrap">
                AIS RAN Pulse
              </span>
              <span className="text-slate-600 hidden sm:inline">/</span>
              <span className="text-slate-100 font-semibold truncate">{currentNav.label}</span>
            </div>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs font-mono text-slate-300 whitespace-nowrap shrink-0">
            {appMode === 'TEST' ? (
              <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                <FlaskConical className="w-3.5 h-3.5" />
                MODE: TEST
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-semibold text-[#B2D235]">
                <Radio className="w-3.5 h-3.5" />
                MODE: LIVE
              </span>
            )}
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>Asia/Bangkok (UTC+7)</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>Last Sync 21:15 ICT</span>
          </div>

          <div className="shrink-0 flex items-center gap-2">
            {isRealAdmin && (
              <button
                type="button"
                onClick={() => setScreen('admin-mode')}
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                  appMode === 'TEST'
                    ? 'bg-[#221D10] text-amber-300 border-amber-400/50 hover:bg-amber-400/20'
                    : 'bg-[#10203B] text-slate-200 border-[#223C68] hover:border-[#B2D235]'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                Admin Mode
              </button>
            )}
            <button
              type="button"
              onClick={() => setScreen(screen === 'specs' ? 'overview' : 'specs')}
              className="px-4 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {screen === 'specs' ? 'Back to Dashboard' : 'API & DB Specs'}
            </button>
          </div>
        </header>

        {/* Persistent Admin TEST MODE Bar */}
        {isRealAdmin && appMode === 'TEST' && (
          <div className="bg-[#231D0F] border-b border-amber-400/50 px-4 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-amber-200">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400 text-[#061326] font-mono font-bold text-[11px]">
                <FlaskConical className="w-3 h-3" />
                ADMIN TEST MODE
              </span>
              {isImpersonating ? (
                <span>
                  Viewing as:{' '}
                  <strong className="text-white">
                    {effectiveActor.displayName} (@{effectiveActor.username} · {effectiveActor.role})
                  </strong>{' '}
                  <span className="text-amber-300/80">
                    · Real Admin: {realActor.displayName}
                  </span>
                </span>
              ) : (
                <span>Test Mode Active — เลือก Test User เพื่อสลับ Role ทดสอบได้เลย</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Quick switch test user role"
                disabled={switchingBanner}
                value={impersonatedUserId ?? ''}
                onChange={(e) => handleQuickSwitchTestUser(e.target.value || null)}
                className="h-8 px-2.5 text-xs bg-[#0B172C] border border-amber-400/50 rounded text-slate-100"
              >
                <option value="">Admin (Self: {realActor.displayName})</option>
                {testAccounts.map((t) => (
                  <option key={t.userId} value={t.userId}>
                    {t.displayName} (@{t.username}) — {t.role}
                    {!t.isEnabled ? ' (DISABLED)' : ''}
                  </option>
                ))}
              </select>

              {isImpersonating && (
                <button
                  type="button"
                  disabled={switchingBanner}
                  onClick={() => handleQuickSwitchTestUser(null)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Switch Back to Admin
                </button>
              )}

              <button
                type="button"
                disabled={switchingBanner}
                onClick={handleQuickExitToLive}
                className="px-3 py-1.5 text-xs font-semibold text-amber-200 bg-[#0B172C] border border-amber-400/40 hover:bg-amber-400/15 rounded cursor-pointer whitespace-nowrap"
              >
                Exit to Live Mode
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace Viewport */}
        <main className="flex-1 p-4 lg:p-7 max-w-[1440px] w-full mx-auto">
          <Suspense
            fallback={
              <div className="h-64 bg-[#0B172C] border border-[#1C3254] rounded-lg animate-pulse" />
            }
          >
            {screen === 'overview' && (
              <ExecutiveOverview
                actor={effectiveActor}
                onSelectArea={handleDrillDownToArea}
                onOpenServingCellManager={handleOpenServingCellManager}
              />
            )}
            {screen === 'rca' && (
              <AreaCellRcaView
                actor={effectiveActor}
                initialAreaId={selectedAreaId}
                initialCellId={selectedCellId}
              />
            )}
            {screen === 'serving-cells' && (
              <ServingCellManagementView actor={effectiveActor} initialZoneId={selectedZoneId} />
            )}
            {screen === 'site-locations' && <SiteLocationView actor={effectiveActor} />}
            {screen === 'polygon-management' && (
              <PolygonManagementView
                currentUser={effectiveActor}
                hasPermission={(perm) => effectiveActor.permissions.includes(perm)}
              />
            )}
            {screen === 'dataops' && <DataOpsView actor={effectiveActor} />}
            {screen === 'user-management' && (
              <RbacAdminView actor={effectiveActor} onUsersChanged={loadIdentities} />
            )}
            {screen === 'admin-mode' && (
              <AdminModeView
                realActor={realActor}
                effectiveActor={effectiveActor}
                onModeStateChanged={handleModeStateChanged}
              />
            )}
            {screen === 'specs' && <SpecsBlueprintView />}
          </Suspense>
        </main>
      </div>

      <RanAssistantChat
        actorUserId={effectiveActor.userId}
        onNavigateRca={(areaId, cellId) => handleDrillDownToArea(areaId, cellId)}
        onNavigateServingCells={(zoneId) => handleOpenServingCellManager(zoneId)}
        onNavigateSiteLocations={() => setScreen('site-locations')}
      />
    </div>
  );
}
