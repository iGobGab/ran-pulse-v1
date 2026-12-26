import type {
  AdminModeStateResponse,
  AppMode,
  AppUser,
  AreaKpiResponse,
  AuthLoginResponse,
  AuthMeResponse,
  CellDetailResponse,
  IngestionOpsResponse,
  NetworkOverviewResponse,
  PermissionCode,
  RbacAdminResponse,
  RbacRole,
  RcaCase,
  SchemaMapping,
  SiteLocationDirectoryResponse,
  SiteLocationInputRow,
  SiteLocationPreviewResponse,
  SiteLocationRecord,
  SiteLocationUploadBatch,
  SiteLocationUpsertResponse,
  SopDocument,
} from '../../shared/types';

// Typed API Client Layer — Switchable to Intranet FastAPI via VITE_API_BASE_URL
const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/v1';

export class ApiError extends Error {
  status: number;
  code: string;
  requiredPermission?: string;

  constructor(status: number, code: string, message: string, requiredPermission?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.requiredPermission = requiredPermission;
  }
}

export interface IdentityOption {
  userId: string;
  username: string;
  displayName: string;
  email: string;
  role: RbacRole;
  department: string;
  isEnabled: boolean;
  isTestAccount?: boolean;
  passwordRequired?: boolean;
  permissions: PermissionCode[];
}

const TOKEN_STORAGE_KEY = 'ran_pulse_auth_token';

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

async function apiFetch<T>(
  path: string,
  actorUserId: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Actor-User-Id': actorUserId,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.code || 'REQUEST_FAILED',
      data.message || `Request failed with status ${res.status}`,
      data.requiredPermission
    );
  }
  return data as T;
}

export const ranApi = {
  login: async (username: string, password?: string): Promise<AuthLoginResponse> => {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: password ?? '' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(
        res.status,
        data.code || 'LOGIN_FAILED',
        data.message || 'Authentication failed.'
      );
    }
    return data as AuthLoginResponse;
  },

  getMe: async (): Promise<AuthMeResponse> => {
    const token = getAuthToken();
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(res.status, data.code || 'SESSION_INVALID', data.message || 'Session invalid.');
    }
    return data as AuthMeResponse;
  },

  logout: async (): Promise<void> => {
    const token = getAuthToken();
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).catch(() => {});
    setAuthToken(null);
  },

  getIdentities: async (): Promise<{ identities: IdentityOption[] }> => {
    const res = await fetch(`${API_BASE}/auth/identities`);
    if (!res.ok) throw new ApiError(res.status, 'DISCOVERY_ERROR', 'Failed to load RBAC identities.');
    return res.json();
  },

  getSpecs: async (): Promise<{
    openapiYaml: string;
    postgresSchemaSql: string;
    sopDocuments: SopDocument[];
  }> => {
    const res = await fetch(`${API_BASE}/specs`);
    if (!res.ok) throw new ApiError(res.status, 'SPEC_ERROR', 'Failed to load OpenAPI and PostgreSQL specs.');
    return res.json();
  },

  getNetworkOverview: (
    actorUserId: string,
    params:
      | string
      | {
          rat?: string;
          region?: string;
          province?: string;
          district?: string;
          beforePreset?: string;
          afterPreset?: string;
          startHour?: number;
          endHour?: number;
          growthAlertPct?: number;
        } = 'ALL'
  ) => {
    const qs = new URLSearchParams();
    if (typeof params === 'string') {
      qs.set('rat', params);
    } else {
      qs.set('rat', params.rat ?? 'ALL');
      if (params.region && params.region !== 'ALL') qs.set('region', params.region);
      if (params.province && params.province !== 'ALL') qs.set('province', params.province);
      if (params.district && params.district !== 'ALL') qs.set('district', params.district);
      if (params.beforePreset) qs.set('beforePreset', params.beforePreset);
      if (params.afterPreset) qs.set('afterPreset', params.afterPreset);
      if (params.startHour !== undefined) qs.set('startHour', String(params.startHour));
      if (params.endHour !== undefined) qs.set('endHour', String(params.endHour));
      if (params.growthAlertPct !== undefined) {
        qs.set('growthAlertPct', String(params.growthAlertPct));
      }
    }
    return apiFetch<NetworkOverviewResponse>(`/network/overview?${qs.toString()}`, actorUserId);
  },

  getAreaKpi: (
    actorUserId: string,
    areaId: string,
    params: { rat?: string; health?: string; search?: string; page?: number; pageSize?: number }
  ) => {
    const qs = new URLSearchParams();
    if (params.rat && params.rat !== 'ALL') qs.set('rat', params.rat);
    if (params.health && params.health !== 'ALL') qs.set('health', params.health);
    if (params.search) qs.set('search', params.search);
    qs.set('page', String(params.page ?? 1));
    qs.set('pageSize', String(params.pageSize ?? 8));
    return apiFetch<AreaKpiResponse>(`/areas/${encodeURIComponent(areaId)}/kpi?${qs.toString()}`, actorUserId);
  },

  getCellDetail: (actorUserId: string, cellId: string) =>
    apiFetch<CellDetailResponse>(`/cells/${encodeURIComponent(cellId)}/kpi`, actorUserId),

  analyzeCellRca: (actorUserId: string, cellId: string, notes?: string) =>
    apiFetch<RcaCase>('/rca/analyze', actorUserId, {
      method: 'POST',
      body: JSON.stringify({ cellId, notes }),
    }),

  submitRcaDecision: (
    actorUserId: string,
    caseId: string,
    decision: 'APPROVE' | 'REJECT' | 'REQUEST_REVISION' | 'DISPATCH_TICKET',
    comment: string
  ) =>
    apiFetch<RcaCase>(`/rca/cases/${encodeURIComponent(caseId)}/decision`, actorUserId, {
      method: 'POST',
      body: JSON.stringify({ decision, comment }),
    }),

  getIngestionOps: (actorUserId: string, status: string = 'ALL') =>
    apiFetch<IngestionOpsResponse>(`/ingestion/jobs?status=${encodeURIComponent(status)}`, actorUserId),

  retryIngestionJob: (actorUserId: string, jobId: string) =>
    apiFetch<{ job: unknown; checkpointAdvanced: boolean; message: string }>(
      `/ingestion/jobs/${encodeURIComponent(jobId)}/retry`,
      actorUserId,
      { method: 'POST' }
    ),

  reprocessQuarantine: (actorUserId: string, quarantineId: string) =>
    apiFetch<{ record: unknown; message: string }>(
      `/ingestion/quarantine/${encodeURIComponent(quarantineId)}/reprocess`,
      actorUserId,
      { method: 'POST' }
    ),

  testSchemaMapping: (actorUserId: string, mappingId: string) =>
    apiFetch<SchemaMapping>(`/mappings/${encodeURIComponent(mappingId)}/test`, actorUserId, {
      method: 'POST',
    }),

  publishSchemaMapping: (actorUserId: string, mappingId: string) =>
    apiFetch<SchemaMapping>(`/mappings/${encodeURIComponent(mappingId)}/publish`, actorUserId, {
      method: 'POST',
    }),

  getRbacAdmin: (actorUserId: string) => apiFetch<RbacAdminResponse>('/admin/users', actorUserId),

  createUser: (
    actorUserId: string,
    body: {
      username: string;
      password?: string;
      email: string;
      displayName: string;
      role: RbacRole;
      department: string;
      authProvider?: AppUser['authProvider'];
      isTestAccount?: boolean;
    }
  ) =>
    apiFetch<AppUser>('/admin/users', actorUserId, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateUser: (
    actorUserId: string,
    userId: string,
    body: {
      username?: string;
      password?: string;
      displayName?: string;
      email?: string;
      department?: string;
      authProvider?: AppUser['authProvider'];
      role?: RbacRole;
      isEnabled?: boolean;
      isTestAccount?: boolean;
    }
  ) =>
    apiFetch<AppUser>(`/admin/users/${encodeURIComponent(userId)}`, actorUserId, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteUser: (actorUserId: string, userId: string) =>
    apiFetch<{ deleted: AppUser }>(`/admin/users/${encodeURIComponent(userId)}`, actorUserId, {
      method: 'DELETE',
    }),

  updateRolePermissions: (actorUserId: string, role: RbacRole, permissions: PermissionCode[]) =>
    apiFetch<{
      role: RbacRole;
      permissions: PermissionCode[];
      permissionMatrix: Record<RbacRole, PermissionCode[]>;
    }>(`/admin/roles/${encodeURIComponent(role)}/permissions`, actorUserId, {
      method: 'PUT',
      body: JSON.stringify({ permissions }),
    }),

  resetRolePermissions: (actorUserId: string) =>
    apiFetch<{ permissionMatrix: Record<RbacRole, PermissionCode[]> }>(
      '/admin/roles/reset',
      actorUserId,
      { method: 'POST' }
    ),

  // Site Location Master (`v_slims_pws_radio`)
  getSiteLocations: (
    actorUserId: string,
    params: {
      region?: string;
      province?: string;
      system?: string;
      status?: string;
      search?: string;
    } = {}
  ) => {
    const qs = new URLSearchParams();
    if (params.region && params.region !== 'ALL') qs.set('region', params.region);
    if (params.province && params.province !== 'ALL') qs.set('province', params.province);
    if (params.system && params.system !== 'ALL') qs.set('system', params.system);
    if (params.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params.search) qs.set('search', params.search);
    const query = qs.toString();
    return apiFetch<SiteLocationDirectoryResponse>(
      `/site-locations${query ? `?${query}` : ''}`,
      actorUserId
    );
  },

  previewSiteLocationsUpsert: (actorUserId: string, rows: SiteLocationInputRow[]) =>
    apiFetch<SiteLocationPreviewResponse>('/site-locations/preview', actorUserId, {
      method: 'POST',
      body: JSON.stringify({ rows }),
    }),

  upsertSiteLocations: (
    actorUserId: string,
    body: {
      rows: SiteLocationInputRow[];
      fileName?: string;
      sourceType?: SiteLocationUploadBatch['sourceType'];
    }
  ) =>
    apiFetch<SiteLocationUpsertResponse>('/site-locations/upsert', actorUserId, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteSiteLocation: (actorUserId: string, recordKey: string) =>
    apiFetch<{ deleted: SiteLocationRecord }>(
      `/site-locations/${encodeURIComponent(recordKey)}`,
      actorUserId,
      { method: 'DELETE' }
    ),

  // Admin Mode (Live vs Test Mode + Switch User)
  getAdminMode: (actorUserId: string, realAdminId?: string) =>
    apiFetch<AdminModeStateResponse>('/admin/mode', actorUserId, {
      headers: realAdminId ? { 'X-Real-Admin-Id': realAdminId } : undefined,
    }),

  setAdminMode: (actorUserId: string, mode: AppMode, realAdminId?: string) =>
    apiFetch<AdminModeStateResponse>('/admin/mode', actorUserId, {
      method: 'PUT',
      headers: realAdminId ? { 'X-Real-Admin-Id': realAdminId } : undefined,
      body: JSON.stringify({ mode }),
    }),

  impersonateUser: (actorUserId: string, targetUserId: string | null, realAdminId?: string) =>
    apiFetch<AdminModeStateResponse>('/admin/impersonate', actorUserId, {
      method: 'POST',
      headers: realAdminId ? { 'X-Real-Admin-Id': realAdminId } : undefined,
      body: JSON.stringify({ targetUserId }),
    }),

  getServingCellZones: (actorUserId: string, category: string = 'ALL') =>
    apiFetch<import('../../shared/types').ServingCellDirectoryResponse>(
      `/serving-cells/zones?category=${encodeURIComponent(category)}`,
      actorUserId
    ),

  spatialSearchServingCells: (
    actorUserId: string,
    body: {
      polygon: import('../../shared/types').LatLngPoint[];
      bufferMeters: number;
      existingCellIds?: string[];
    }
  ) =>
    apiFetch<{
      areaSqKm: number;
      bufferMeters: number;
      matchedCount: number;
      matches: import('../../shared/types').ServingCellMatch[];
    }>('/serving-cells/spatial-search', actorUserId, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createServingCellZone: (
    actorUserId: string,
    body: {
      nameTh: string;
      nameEn?: string;
      category: import('../../shared/types').MassTransitCategory;
      sourceType: 'OSM_OPEN_SOURCE' | 'DRAWN_POLYGON' | 'IMPORTED_POLYGON';
      routeCode?: string;
      bufferMeters: number;
      polygon: import('../../shared/types').LatLngPoint[];
      servingCellIds: string[];
    }
  ) =>
    apiFetch<import('../../shared/types').LocationBoundaryZone>('/serving-cells/zones', actorUserId, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  syncServingCellZone: (
    actorUserId: string,
    zoneId: string,
    body: {
      servingCellIds: string[];
      polygon?: import('../../shared/types').LatLngPoint[];
      bufferMeters?: number;
    }
  ) =>
    apiFetch<import('../../shared/types').LocationBoundaryZone>(
      `/serving-cells/zones/${encodeURIComponent(zoneId)}/sync`,
      actorUserId,
      {
        method: 'PUT',
        body: JSON.stringify(body),
      }
    ),

  getSampleEventTemplate: (actorUserId: string) =>
    apiFetch<{
      templateName: string;
      rows: import('../../shared/types').EventTemplateRow[];
      activityLocationTypes: string[];
      activityCellTypeRules: Array<{
        cellType: import('../../shared/types').ActivityCellType;
        condition: 'Validate cell in pms' | 'Not validate cell in pms';
      }>;
    }>('/serving-cells/event-template/sample', actorUserId),

  mergeEventTemplate: (
    actorUserId: string,
    body: {
      templateRows: import('../../shared/types').EventTemplateRow[];
      zoneId?: string;
      polygon?: import('../../shared/types').LatLngPoint[];
      bufferMeters?: number;
    }
  ) =>
    apiFetch<import('../../shared/types').EventTemplateMergeResponse>(
      '/serving-cells/event-template/merge',
      actorUserId,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  syncEventTemplateMaster: (
    actorUserId: string,
    body: {
      zoneId?: string;
      activityName: string;
      finalCellNames: string[];
    }
  ) =>
    apiFetch<{
      syncedAt: string;
      activityName: string;
      totalFinalCells: number;
      activeInventoryCellsSynced: number;
      zone: import('../../shared/types').LocationBoundaryZone | null;
    }>('/serving-cells/event-template/sync', actorUserId, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
