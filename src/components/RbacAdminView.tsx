import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Edit3,
  KeyRound,
  Lock,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { AppUser, PermissionCode, RbacAdminResponse, RbacRole } from '../../shared/types';
import { ApiError, ranApi, type IdentityOption } from '../api/client';
import { AccessDeniedPanel } from './AccessDeniedPanel';

interface RbacAdminViewProps {
  actor: IdentityOption;
  onUsersChanged: () => void;
}

const ALL_ROLES: RbacRole[] = [
  'MANAGEMENT',
  'RF_ENGINEER',
  'NOC',
  'OM',
  'DATA_ENGINEER',
  'APPROVER',
  'ADMINISTRATOR',
];

const MANDATORY_ADMIN_PERMS: PermissionCode[] = [
  'admin:users_read',
  'admin:users_manage',
  'admin:roles_manage',
  'admin:mode_manage',
];

type MgmtTab = 'users' | 'roles' | 'audit';

function getTeamGroup(user: AppUser): string {
  if (user.isTestAccount && user.department.startsWith('Sandbox QA')) {
    return 'Sandbox QA (Test Accounts)';
  }
  return user.department || 'Unassigned';
}

export function RbacAdminView({ actor, onUsersChanged }: RbacAdminViewProps) {
  const [activeTab, setActiveTab] = useState<MgmtTab>('users');
  const [data, setData] = useState<RbacAdminResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<ApiError | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // User filters & Team tabs
  const [selectedTeam, setSelectedTeam] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<RbacRole | 'ALL'>('ALL');
  const [accountTypeFilter, setAccountTypeFilter] = useState<'ALL' | 'PROD' | 'TEST'>('ALL');
  const [auditOutcomeFilter, setAuditOutcomeFilter] = useState<string>('ALL');

  // New user form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<RbacRole>('RF_ENGINEER');
  const [department, setDepartment] = useState('RAN Planning & Optimization');
  const [authProvider, setAuthProvider] = useState<AppUser['authProvider']>('SSO_AD');
  const [isTestAccount, setIsTestAccount] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Edit user modal
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editRole, setEditRole] = useState<RbacRole>('RF_ENGINEER');
  const [editAuthProvider, setEditAuthProvider] = useState<AppUser['authProvider']>('SSO_AD');
  const [editIsTest, setEditIsTest] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Role permission editing busy indicator
  const [savingRole, setSavingRole] = useState<string | null>(null);

  const loadAdmin = useCallback(async () => {
    setLoading(true);
    setAccessError(null);
    try {
      const res = await ranApi.getRbacAdmin(actor.userId);
      setData(res);
    } catch (err) {
      setAccessError(err instanceof ApiError ? err : new ApiError(500, 'ERROR', String(err)));
    } finally {
      setLoading(false);
    }
  }, [actor.userId]);

  useEffect(() => {
    loadAdmin();
  }, [loadAdmin]);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setBanner(null);
    try {
      const created = await ranApi.createUser(actor.userId, {
        username: newUsername.trim(),
        password: isTestAccount ? undefined : newPassword,
        email,
        displayName,
        role,
        department,
        authProvider,
        isTestAccount,
      });
      setNewUsername('');
      setNewPassword('');
      setEmail('');
      setDisplayName('');
      setIsTestAccount(false);
      setShowAddForm(false);
      setBanner({
        type: 'success',
        message: `Provisioned ${created.displayName} (@${created.username} · ${created.role}${created.isTestAccount ? ' · TEST Passwordless' : ''}) and logged to audit_log.`,
      });
      await loadAdmin();
      onUsersChanged();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to create user.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (u: AppUser) => {
    setEditingUser(u);
    setEditUsername(u.username);
    setEditPassword('');
    setEditDisplayName(u.displayName);
    setEditEmail(u.email);
    setEditDepartment(u.department);
    setEditRole(u.role);
    setEditAuthProvider(u.authProvider);
    setEditIsTest(Boolean(u.isTestAccount));
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingEdit(true);
    setBanner(null);
    try {
      const updated = await ranApi.updateUser(actor.userId, editingUser.userId, {
        username: editUsername.trim(),
        password: editIsTest ? undefined : editPassword || undefined,
        displayName: editDisplayName,
        email: editEmail,
        department: editDepartment,
        role: editRole,
        authProvider: editAuthProvider,
        isTestAccount: editIsTest,
      });
      setEditingUser(null);
      setEditPassword('');
      setBanner({
        type: 'success',
        message: `อัปเดตข้อมูลผู้ใช้ ${updated.displayName} (@${updated.username} · ${updated.role}) เรียบร้อยแล้ว`,
      });
      await loadAdmin();
      onUsersChanged();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update user.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleUser = async (userId: string, nextEnabled: boolean) => {
    setBanner(null);
    try {
      const updated = await ranApi.updateUser(actor.userId, userId, { isEnabled: nextEnabled });
      setBanner({
        type: 'success',
        message: `${updated.displayName} is now ${updated.isEnabled ? 'Enabled' : 'Disabled'}.`,
      });
      await loadAdmin();
      onUsersChanged();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update user.',
      });
    }
  };

  const handleRoleChange = async (userId: string, nextRole: RbacRole) => {
    setBanner(null);
    try {
      const updated = await ranApi.updateUser(actor.userId, userId, { role: nextRole });
      setBanner({
        type: 'success',
        message: `Updated role for ${updated.displayName} to ${updated.role}.`,
      });
      await loadAdmin();
      onUsersChanged();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update role.',
      });
    }
  };

  const handleDeleteUser = async (u: AppUser) => {
    setBanner(null);
    try {
      await ranApi.deleteUser(actor.userId, u.userId);
      setBanner({
        type: 'success',
        message: `ลบบัญชี ${u.displayName} (${u.role}) และบันทึก Audit Log เรียบร้อยแล้ว`,
      });
      await loadAdmin();
      onUsersChanged();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete user.',
      });
    }
  };

  const handleToggleRolePermission = async (targetRole: RbacRole, permCode: PermissionCode) => {
    if (!data) return;
    if (targetRole === 'ADMINISTRATOR' && MANDATORY_ADMIN_PERMS.includes(permCode)) {
      return;
    }
    const current = data.permissionMatrix[targetRole] ?? [];
    const next = current.includes(permCode)
      ? current.filter((p) => p !== permCode)
      : [...current, permCode];

    setSavingRole(`${targetRole}:${permCode}`);
    setBanner(null);
    try {
      await ranApi.updateRolePermissions(actor.userId, targetRole, next);
      setBanner({
        type: 'success',
        message: `อัปเดตสิทธิ์ "${permCode}" ของ Role ${targetRole} สำเร็จ (มีผลทันทีกับ RBAC Backend)`,
      });
      await loadAdmin();
      onUsersChanged();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update role permissions.',
      });
    } finally {
      setSavingRole(null);
    }
  };

  const handleResetRoles = async () => {
    setSavingRole('RESET');
    setBanner(null);
    try {
      await ranApi.resetRolePermissions(actor.userId);
      setBanner({
        type: 'success',
        message: 'รีเซ็ต Role Permission Matrix กลับเป็นค่ามาตรฐาน Blueprint Section 10.1 เรียบร้อยแล้ว',
      });
      await loadAdmin();
      onUsersChanged();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to reset roles.',
      });
    } finally {
      setSavingRole(null);
    }
  };

  if (accessError) {
    return (
      <AccessDeniedPanel
        error={accessError}
        actor={actor}
        suggestedRoles="Administrator (Thongchai V.)"
      />
    );
  }

  if (loading && !data) {
    return <div className="h-96 bg-[#0B172C] border border-[#1C3254] rounded-lg animate-pulse" />;
  }

  if (!data) return null;

  // Build Team tabs dynamically from user departments
  const teamCounts = new Map<string, number>();
  for (const u of data.users) {
    const team = getTeamGroup(u);
    teamCounts.set(team, (teamCounts.get(team) ?? 0) + 1);
  }
  const teamTabs = Array.from(teamCounts.entries()).sort((a, b) => {
    if (a[0] === 'Sandbox QA (Test Accounts)') return 1;
    if (b[0] === 'Sandbox QA (Test Accounts)') return -1;
    return a[0].localeCompare(b[0]);
  });

  const allTeamNames = Array.from(
    new Set(data.users.map((u) => u.department).filter(Boolean))
  ).sort();

  const filteredUsers = data.users.filter((u) => {
    if (selectedTeam !== 'ALL' && getTeamGroup(u) !== selectedTeam) return false;
    if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
    if (accountTypeFilter === 'PROD' && u.isTestAccount) return false;
    if (accountTypeFilter === 'TEST' && !u.isTestAccount) return false;
    if (searchQuery.trim()) {
      const hay = `${u.username} ${u.displayName} ${u.email} ${u.department} ${u.role}`.toLowerCase();
      if (!hay.includes(searchQuery.trim().toLowerCase())) return false;
    }
    return true;
  });

  const filteredAudits =
    auditOutcomeFilter === 'ALL'
      ? data.auditLogs
      : data.auditLogs.filter((l) => l.outcome === auditOutcomeFilter);

  return (
    <div className="space-y-6">
      {/* Header + Sub-tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <Users className="w-5 h-5 text-[#B2D235]" />
            User Management &amp; Role Governance
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            จัดการบัญชีผู้ใช้งาน (Create / Edit / Enable-Disable / Delete) · กำหนดสิทธิ์แยกตาม Role แบบ Real-Time · ตรวจสอบ Security Audit Trail
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-[#071122] border border-[#1C3254] rounded-lg">
            {(
              [
                { key: 'users', label: `Users (${data.users.length})`, icon: Users },
                { key: 'roles', label: 'Role & Permissions', icon: KeyRound },
                { key: 'audit', label: `Audit Trail (${data.auditLogs.length})`, icon: Shield },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveTab(t.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === t.key
                      ? 'bg-[#16315B] text-[#B2D235]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'users' && (
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md whitespace-nowrap cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {showAddForm ? 'Close Form' : 'Provision User'}
            </button>
          )}
        </div>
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

      {/* =================================================================== */}
      {/* TAB 1: USERS DIRECTORY MANAGEMENT                                   */}
      {/* =================================================================== */}
      {activeTab === 'users' && (
        <div className="space-y-5">
          {showAddForm && (
            <form
              onSubmit={handleCreateUser}
              className="bg-[#0B172C] border border-[#B2D235]/40 rounded-lg p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-white">Provision New User Account</div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isTestAccount}
                    onChange={(e) => {
                      setIsTestAccount(e.target.checked);
                      if (e.target.checked) setNewPassword('');
                    }}
                    className="accent-[#B2D235]"
                  />
                  <span>
                    <strong className="text-amber-300">Test Account</strong> (ไม่ต้องระบุ Password · แสดงใน Admin Mode)
                  </span>
                </label>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    Username*
                  </label>
                  <input
                    required
                    type="text"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder={isTestAccount ? 'e.g. test_rf_02' : 'e.g. siriporn'}
                    className="w-full h-9 px-3 text-xs font-mono bg-[#071122] text-slate-100 placeholder:text-slate-500 border border-[#254270] rounded-md focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    Password {isTestAccount ? '(ไม่ต้องระบุ)' : '*'}
                  </label>
                  <input
                    required={!isTestAccount}
                    disabled={isTestAccount}
                    type="password"
                    value={isTestAccount ? '' : newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={isTestAccount ? 'Passwordless (Test User)' : 'อย่างน้อย 4 ตัวอักษร'}
                    className="w-full h-9 px-3 text-xs bg-[#071122] text-slate-100 placeholder:text-slate-500 border border-[#254270] rounded-md focus:outline-none focus:ring-2 focus:ring-[#B2D235] disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    Display Name*
                  </label>
                  <input
                    required
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Siriporn N."
                    className="w-full h-9 px-3 text-xs bg-[#071122] text-slate-100 placeholder:text-slate-500 border border-[#254270] rounded-md focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    Intranet Email*
                  </label>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="siriporn.n@telco-intranet.local"
                    className="w-full h-9 px-3 text-xs bg-[#071122] text-slate-100 placeholder:text-slate-500 border border-[#254270] rounded-md focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">RBAC Role</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as RbacRole)}
                    className="w-full h-9 px-3 text-xs bg-[#071122] text-slate-100 border border-[#254270] rounded-md focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                  >
                    {ALL_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    Team / Department*
                  </label>
                  <input
                    required
                    list="ran-team-options"
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="เลือก Team หรือพิมพ์ชื่อใหม่"
                    className="w-full h-9 px-3 text-xs bg-[#071122] text-slate-100 placeholder:text-slate-500 border border-[#254270] rounded-md focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                  />
                  <datalist id="ran-team-options">
                    {allTeamNames.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    Auth Provider
                  </label>
                  <select
                    value={authProvider}
                    onChange={(e) => setAuthProvider(e.target.value as AppUser['authProvider'])}
                    className="w-full h-9 px-3 text-xs bg-[#071122] text-slate-100 border border-[#254270] rounded-md"
                  >
                    <option value="SSO_AD">SSO_AD</option>
                    <option value="LDAP">LDAP</option>
                    <option value="LOCAL">LOCAL</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-9 px-4 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : 'Create Account'}
                </button>
              </div>
            </form>
          )}

          {/* Team Tabs Bar */}
          <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-2.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedTeam('ALL')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                selectedTeam === 'ALL'
                  ? 'bg-[#B2D235] text-[#061326]'
                  : 'bg-[#081327] text-slate-300 border border-[#1C3254] hover:text-white'
              }`}
            >
              All Teams ({data.users.length})
            </button>
            {teamTabs.map(([teamName, count]) => (
              <button
                key={teamName}
                type="button"
                onClick={() => setSelectedTeam(teamName)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  selectedTeam === teamName
                    ? 'bg-[#B2D235] text-[#061326] font-bold'
                    : 'bg-[#081327] text-slate-300 border border-[#1C3254] hover:border-[#B2D235]/50 hover:text-white'
                }`}
              >
                {teamName} ({count})
              </button>
            ))}
          </div>

          {/* User Directory Card */}
          <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1C3254] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search user, email, department..."
                    className="h-8 pl-8 pr-3 text-xs bg-[#071122] border border-[#223C68] rounded text-slate-100 placeholder:text-slate-500 w-56 focus:outline-none focus:ring-2 focus:ring-[#B2D235]"
                  />
                </div>
                <select
                  aria-label="Filter Role"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as RbacRole | 'ALL')}
                  className="h-8 px-2.5 text-xs bg-[#071122] border border-[#223C68] rounded text-slate-100"
                >
                  <option value="ALL">All Roles</option>
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <div className="inline-flex items-center p-0.5 bg-[#071122] border border-[#1C3254] rounded">
                  {(
                    [
                      { id: 'ALL', label: 'All' },
                      { id: 'PROD', label: 'Production' },
                      { id: 'TEST', label: 'Test Accounts' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAccountTypeFilter(f.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer ${
                        accountTypeFilter === f.id
                          ? 'bg-[#16315B] text-[#B2D235]'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              <span className="text-xs font-mono text-slate-400">
                Showing {filteredUsers.length} of {data.users.length} users
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#081327] border-b border-[#1C3254] text-slate-300 font-medium">
                    <th className="py-2.5 px-5">User / Email</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Department</th>
                    <th className="py-2.5 px-3">Auth</th>
                    <th className="py-2.5 px-3">Assigned Role</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#182C50]">
                  {filteredUsers.map((u) => (
                    <tr key={u.userId} className="hover:bg-[#102242]/50">
                      <td className="py-3 px-5">
                        <div className="font-semibold text-white flex items-center gap-2">
                          <span>{u.displayName}</span>
                          <span className="font-mono text-[11px] text-[#B2D235]">@{u.username}</span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {u.email}{' '}
                          {u.isTestAccount && (
                            <span className="text-amber-300/90">· No Password</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold ${
                            u.isTestAccount
                              ? 'bg-[#221E12] text-amber-300 border border-amber-400/30'
                              : 'bg-[#102442] text-sky-300 border border-sky-400/30'
                          }`}
                        >
                          {u.isTestAccount ? 'TEST' : 'PROD'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-200">{u.department}</td>
                      <td className="py-3 px-3 font-mono text-slate-300">{u.authProvider}</td>
                      <td className="py-3 px-3">
                        <select
                          aria-label={`Role for ${u.displayName}`}
                          value={u.role}
                          onChange={(e) => handleRoleChange(u.userId, e.target.value as RbacRole)}
                          className="h-8 px-2 text-xs font-mono bg-[#071122] border border-[#254270] rounded text-slate-100"
                        >
                          {ALL_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3 font-mono font-semibold">
                        <span className={u.isEnabled ? 'text-[#B2D235]' : 'text-rose-400'}>
                          {u.isEnabled ? 'ENABLED' : 'DISABLED'}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            title="Edit user details"
                            onClick={() => openEditModal(u)}
                            className="p-1.5 text-sky-300 hover:text-white bg-[#10203B] rounded cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleUser(u.userId, !u.isEnabled)}
                            className={`px-2.5 py-1 text-xs font-semibold rounded border cursor-pointer ${
                              u.isEnabled
                                ? 'text-rose-400 border-rose-500/40 hover:bg-[#271222]'
                                : 'text-[#B2D235] border-[#B2D235]/40 hover:bg-[#11271F]'
                            }`}
                          >
                            {u.isEnabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            title="Delete user"
                            disabled={u.userId === actor.userId}
                            onClick={() => handleDeleteUser(u)}
                            className="p-1.5 text-rose-400 hover:text-rose-200 bg-[#271222] rounded cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: INTERACTIVE ROLE & PERMISSION MATRIX EDITOR                  */}
      {/* =================================================================== */}
      {activeTab === 'roles' && (
        <div className="space-y-5">
          {/* Role Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
            {ALL_ROLES.map((r) => {
              const userCount = data.users.filter((u) => u.role === r && !u.isTestAccount).length;
              const permCount = data.permissionMatrix[r]?.length ?? 0;
              return (
                <div
                  key={r}
                  className="bg-[#0B172C] border border-[#1C3254] rounded-lg p-3.5 space-y-1"
                >
                  <div className="font-mono text-[11px] font-bold text-[#B2D235] truncate">{r}</div>
                  <div className="text-lg font-bold font-mono text-white">{permCount} perms</div>
                  <div className="text-[11px] text-slate-400">{userCount} prod user(s)</div>
                </div>
              );
            })}
          </div>

          <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1C3254] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#B2D235]" />
                  Interactive Role-Based Permission Matrix (Click to Grant / Revoke)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  การแก้ไขมีผลกับ Backend RBAC Middleware ทันที (สิทธิ์หลักของ Administrator ถูกล็อกไว้เพื่อป้องกันการล็อกตัวเองออก)
                </p>
              </div>
              <button
                type="button"
                disabled={savingRole === 'RESET'}
                onClick={handleResetRoles}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#10203B] border border-[#223C68] hover:border-[#B2D235] rounded cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Default Matrix
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#081327] border-b border-[#1C3254] text-slate-300 font-medium">
                    <th className="py-2.5 px-5">Permission Capability</th>
                    <th className="py-2.5 px-3">Scope</th>
                    {ALL_ROLES.map((r) => (
                      <th key={r} className="py-2.5 px-2 text-center font-mono text-[11px]">
                        {r.replace('_', ' ')}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#182C50]">
                  {data.allPermissions.map((perm) => (
                    <tr key={perm.code} className="hover:bg-[#102242]/40">
                      <td className="py-2.5 px-5">
                        <div className="font-medium text-white">{perm.label}</div>
                        <div className="font-mono text-[11px] text-slate-400">{perm.code}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">{perm.scope}</td>
                      {ALL_ROLES.map((r) => {
                        const allowed = data.permissionMatrix[r]?.includes(perm.code);
                        const locked =
                          r === 'ADMINISTRATOR' && MANDATORY_ADMIN_PERMS.includes(perm.code);
                        const isBusy = savingRole === `${r}:${perm.code}`;
                        return (
                          <td key={r} className="py-2.5 px-2 text-center">
                            <button
                              type="button"
                              disabled={locked || isBusy}
                              title={
                                locked
                                  ? 'Locked mandatory Administrator IAM permission'
                                  : `Toggle ${perm.code} for ${r}`
                              }
                              onClick={() => handleToggleRolePermission(r, perm.code)}
                              className={`w-7 h-7 inline-flex items-center justify-center rounded border transition-colors ${
                                locked
                                  ? 'bg-[#11271F] border-[#B2D235]/50 text-[#B2D235] cursor-not-allowed opacity-80'
                                  : allowed
                                    ? 'bg-[#11271F] border-[#B2D235]/60 text-[#B2D235] hover:bg-[#193A2E] cursor-pointer'
                                    : 'bg-[#071122] border-[#1E355C] text-slate-600 hover:border-slate-400 hover:text-slate-300 cursor-pointer'
                              }`}
                            >
                              {locked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : allowed ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <span>—</span>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: IMMUTABLE SECURITY AUDIT TRAIL                               */}
      {/* =================================================================== */}
      {activeTab === 'audit' && (
        <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1C3254] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Security &amp; Governance Audit Trail (<span className="font-mono">audit_log</span>)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Records RBAC denials, SoD blocks, Site Location upserts, User/Role updates, and Admin Mode switches
              </p>
            </div>
            <div className="inline-flex items-center p-0.5 bg-[#071122] border border-[#1C3254] rounded">
              {['ALL', 'ALLOWED', 'DENIED', 'SOD_BLOCKED', 'ERROR'].map((oc) => (
                <button
                  key={oc}
                  type="button"
                  onClick={() => setAuditOutcomeFilter(oc)}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded cursor-pointer ${
                    auditOutcomeFilter === oc
                      ? 'bg-[#16315B] text-[#B2D235] font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {oc}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#081327] border-b border-[#1C3254] text-slate-300 font-medium">
                  <th className="py-2.5 px-5">Timestamp (UTC)</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Action / Target</th>
                  <th className="py-2.5 px-4">Outcome</th>
                  <th className="py-2.5 px-5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#182C50]">
                {filteredAudits.slice(0, 40).map((log) => (
                  <tr key={log.auditId}>
                    <td className="py-2.5 px-5 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {log.createdAt.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="font-medium text-white">{log.actorName}</span>
                      <span className="font-mono text-slate-400"> · {log.actorRole}</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-100 whitespace-nowrap">
                      {log.action} ({log.objectId})
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold whitespace-nowrap">
                      <span
                        className={
                          log.outcome === 'ALLOWED'
                            ? 'text-[#B2D235]'
                            : log.outcome === 'SOD_BLOCKED'
                              ? 'text-amber-300'
                              : 'text-rose-400'
                        }
                      >
                        {log.outcome}
                      </span>
                    </td>
                    <td className="py-2.5 px-5 text-slate-200">{log.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-[#0B172C] border border-[#223C68] rounded-lg max-w-lg w-full overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-[#182C50] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Edit User — <span className="font-mono text-[#B2D235]">{editingUser.userId}</span>
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">Username*</label>
                  <input
                    required
                    type="text"
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    className="w-full h-9 px-3 font-mono bg-[#071122] text-slate-100 border border-[#254270] rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">
                    {editIsTest ? 'Password (ไม่ต้องระบุ)' : 'Reset Password (Optional)'}
                  </label>
                  <input
                    type="password"
                    disabled={editIsTest}
                    value={editIsTest ? '' : editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder={
                      editIsTest ? 'Test Account ไม่ต้องใส่รหัสผ่าน' : 'เว้นว่างหากใช้รหัสเดิม'
                    }
                    className="w-full h-9 px-3 bg-[#071122] text-slate-100 placeholder:text-slate-500 border border-[#254270] rounded-md disabled:opacity-50"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-300 mb-1">Display Name</label>
                <input
                  required
                  type="text"
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="w-full h-9 px-3 bg-[#071122] text-slate-100 border border-[#254270] rounded-md"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">Email</label>
                <input
                  required
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full h-9 px-3 bg-[#071122] text-slate-100 border border-[#254270] rounded-md"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">RBAC Role</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as RbacRole)}
                    className="w-full h-9 px-3 bg-[#071122] text-slate-100 border border-[#254270] rounded-md"
                  >
                    {ALL_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Auth Provider</label>
                  <select
                    value={editAuthProvider}
                    onChange={(e) => setEditAuthProvider(e.target.value as AppUser['authProvider'])}
                    className="w-full h-9 px-3 bg-[#071122] text-slate-100 border border-[#254270] rounded-md"
                  >
                    <option value="SSO_AD">SSO_AD</option>
                    <option value="LDAP">LDAP</option>
                    <option value="LOCAL">LOCAL</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-slate-300 mb-1">Department</label>
                <input
                  required
                  type="text"
                  value={editDepartment}
                  onChange={(e) => setEditDepartment(e.target.value)}
                  className="w-full h-9 px-3 bg-[#071122] text-slate-100 border border-[#254270] rounded-md"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-slate-300 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editIsTest}
                  onChange={(e) => setEditIsTest(e.target.checked)}
                  className="accent-[#B2D235]"
                />
                <span>Test Account (visible in Admin Mode Test User Switcher)</span>
              </label>
            </div>

            <div className="px-5 py-3.5 border-t border-[#182C50] flex items-center justify-end gap-2 bg-[#081327]">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 text-xs text-slate-300 bg-[#10203B] border border-[#223C68] rounded cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded cursor-pointer disabled:opacity-50"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
