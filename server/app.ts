import './loadEnv.ts';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  AdminModeEvent,
  AdminModeStateResponse,
  AppMode,
  AppUser,
  AreaKpiResponse,
  AreaOverviewRow,
  AuditLogEntry,
  CellDetailResponse,
  CellHourlyPoint,
  EventTemplateRow,
  FreshnessMeta,
  HealthStatus,
  ImpactedCellRow,
  IngestionOpsResponse,
  LatLngPoint,
  LocationBoundaryZone,
  MaeExecutionDispatch,
  ManagedPolygon,
  MassTransitCategory,
  NetworkOverviewResponse,
  PermissionCode,
  PolygonDirectoryResponse,
  PolygonFieldMappingRule,
  PolygonLayerGroup,
  PolygonUploadVersion,
  RatBreakdown,
  RatType,
  RbacAdminResponse,
  RbacRole,
  RcaCase,
  ServingCellDirectoryResponse,
  SiteLocationDirectoryResponse,
  SiteLocationInputRow,
  SiteLocationPreviewResponse,
  SiteLocationPreviewRow,
  SiteLocationRecord,
  SiteLocationUploadBatch,
  SiteLocationUpsertResponse,
  TopTrafficSectorRow,
} from '../shared/types.ts';
import { runMultiModelAgenticRca } from './agenticRca.ts';
import {
  ACTIVITY_CELL_TYPE_RULES,
  ACTIVITY_LOCATION_TYPES,
  buildGeoHierarchyState,
  mergeEventTemplateWithAutoGen,
  SAMPLE_EVENT_TEMPLATE_ROWS,
} from './geoHierarchy.ts';
import {
  ALARMS,
  AREAS,
  CELLS,
  CONFIG_CHANGES,
  DEFAULT_PROD_PASSWORDS,
  evaluateBreachedRules,
  INITIAL_AUDIT_LOGS,
  INITIAL_CHECKPOINTS,
  INITIAL_HOURLY_KPI,
  INITIAL_JOBS,
  INITIAL_MAPPINGS,
  INITIAL_QUARANTINE,
  INITIAL_RCA_CASES,
  INITIAL_USERS,
  RAN_SOP_GUIDE,
} from './mockData.ts';
import {
  ALL_PERMISSIONS,
  cloneRolePermissionMatrix,
  ROLE_PERMISSION_MATRIX,
  roleHasPermission,
} from './rbac.ts';
import {
  buildSiteLocationKey,
  diffSiteLocationFields,
  INITIAL_SITE_LOCATIONS,
  INITIAL_SITE_UPLOAD_HISTORY,
  normalizeSiteLocationRow,
  SLIMS_PWS_RADIO_COLUMNS,
} from './siteLocations.ts';
import {
  computePolygonAreaSqKm,
  createInitialTransportZones,
  findServingCellsForPolygon,
  getCategoryLabelTh,
  MASS_TRANSIT_CATEGORIES,
} from './spatialServingCell.ts';
import {
  createInitialManagedPolygons,
  DEFAULT_POLYGON_FIELD_HEADERS,
  MASTER_SITE_TARGET_FIELDS,
  runPolygonSpatialMapping,
} from './polygonManager.ts';
import {
  attachGeoJsonToSeedPolygons,
  buildGeoJsonFeatureCollection,
  parsePolygonUpload,
  toGeoJsonPolygonFeature,
} from './polygonFormatParser.ts';
import {
  getPersistenceFilePath,
  loadPersistedState,
  schedulePersistState,
} from './persistence.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(plain: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(plain, salt, 32);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

const initialPasswordHashes = new Map<string, string>();
for (const u of INITIAL_USERS) {
  if (!u.isTestAccount) {
    const adminEnvPwd =
      u.username === 'admin' ? process.env.ADMIN_INITIAL_PASSWORD?.trim() : undefined;
    const defaultPwd = adminEnvPwd || DEFAULT_PROD_PASSWORDS[u.username] || 'ran1234';
    initialPasswordHashes.set(u.userId, hashPassword(defaultPwd));
  }
}

function isDemoLoginEnabled(): boolean {
  if (process.env.ENABLE_DEMO_LOGIN !== undefined) {
    return process.env.ENABLE_DEMO_LOGIN.toLowerCase() !== 'false';
  }
  return process.env.NODE_ENV !== 'production';
}

function isHeaderActorFallbackAllowed(): boolean {
  if (process.env.ALLOW_HEADER_ACTOR !== undefined) {
    return process.env.ALLOW_HEADER_ACTOR.toLowerCase() === 'true';
  }
  return process.env.NODE_ENV !== 'production';
}

// In-memory Synthetic Mock Store (Strict Cloud Boundary: Synthetic Mock Data Only)
const state = {
  hourlyKpi: [...INITIAL_HOURLY_KPI],
  rcaCases: [...INITIAL_RCA_CASES],
  checkpoints: INITIAL_CHECKPOINTS.map((c) => ({ ...c })),
  jobs: INITIAL_JOBS.map((j) => ({ ...j })),
  quarantine: INITIAL_QUARANTINE.map((q) => ({ ...q })),
  mappings: INITIAL_MAPPINGS.map((m) => ({ ...m, columnMappings: [...m.columnMappings] })),
  users: INITIAL_USERS.map((u) => ({ ...u })),
  passwordHashes: initialPasswordHashes,
  sessions: new Map<string, string>(), // Bearer token -> real userId
  rolePermissions: cloneRolePermissionMatrix(),
  auditLogs: INITIAL_AUDIT_LOGS.map((a) => ({ ...a })),
  zones: createInitialTransportZones(CELLS),
  managedPolygons: [] as ManagedPolygon[],
  polygonUploadVersions: [] as PolygonUploadVersion[],
  polygonFieldHeaders: [...DEFAULT_POLYGON_FIELD_HEADERS],
  masterSiteFields: [...MASTER_SITE_TARGET_FIELDS],
  siteLocations: INITIAL_SITE_LOCATIONS.map((s) => ({ ...s })),
  siteUploadHistory: INITIAL_SITE_UPLOAD_HISTORY.map((b) => ({ ...b })),
  adminMode: {
    mode: 'LIVE' as AppMode,
    updatedAt: '2026-12-26T07:00:00.000Z',
    updatedBy: 'Thongchai V. (ADMINISTRATOR)',
    impersonatedUserId: null as string | null,
    modeHistory: [] as AdminModeEvent[],
  },
  nextAuditId: 1005,
};

const persisted = loadPersistedState();
if (persisted) {
  if (Array.isArray(persisted.managedPolygons)) state.managedPolygons = persisted.managedPolygons;
  if (Array.isArray(persisted.polygonUploadVersions)) {
    state.polygonUploadVersions = persisted.polygonUploadVersions;
  }
  if (Array.isArray(persisted.polygonFieldHeaders)) {
    state.polygonFieldHeaders = persisted.polygonFieldHeaders;
  }
  if (Array.isArray(persisted.masterSiteFields)) {
    state.masterSiteFields = persisted.masterSiteFields;
  }
  if (Array.isArray(persisted.siteLocations)) state.siteLocations = persisted.siteLocations;
  if (Array.isArray(persisted.siteUploadHistory)) {
    state.siteUploadHistory = persisted.siteUploadHistory;
  }
  if (Array.isArray(persisted.users)) state.users = persisted.users;
  if (Array.isArray(persisted.passwordHashes)) {
    state.passwordHashes = new Map(persisted.passwordHashes);
  }
  if (Array.isArray(persisted.sessions)) {
    state.sessions = new Map(persisted.sessions);
  }
  if (persisted.rolePermissions) state.rolePermissions = persisted.rolePermissions;
  if (Array.isArray(persisted.auditLogs)) state.auditLogs = persisted.auditLogs;
  if (persisted.adminMode) state.adminMode = persisted.adminMode;
  if (typeof persisted.nextAuditId === 'number') state.nextAuditId = persisted.nextAuditId;
}

function persistCurrentState(): void {
  schedulePersistState(() => ({
    version: 1,
    savedAt: new Date().toISOString(),
    managedPolygons: state.managedPolygons,
    polygonUploadVersions: state.polygonUploadVersions,
    polygonFieldHeaders: state.polygonFieldHeaders,
    masterSiteFields: state.masterSiteFields,
    siteLocations: state.siteLocations,
    siteUploadHistory: state.siteUploadHistory,
    users: state.users,
    passwordHashes: Array.from(state.passwordHashes.entries()),
    sessions: Array.from(state.sessions.entries()),
    rolePermissions: state.rolePermissions,
    auditLogs: state.auditLogs,
    adminMode: state.adminMode,
    nextAuditId: state.nextAuditId,
  }));
}

function recordAudit(entry: Omit<AuditLogEntry, 'auditId' | 'createdAt'>): void {
  state.auditLogs.unshift({
    ...entry,
    auditId: state.nextAuditId++,
    createdAt: new Date().toISOString(),
  });
  if (state.auditLogs.length > 200) {
    state.auditLogs.length = 200;
  }
}

function getFreshnessMeta(): FreshnessMeta {
  const maxLag = Math.max(...state.checkpoints.map((c) => c.sourceLagMinutes));
  const latestEnd =
    state.checkpoints
      .map((c) => c.lastSuccessfulPeriodEnd)
      .sort()
      .at(-1) || '2026-12-25T14:00:00.000Z';

  return {
    environment: 'MOCK',
    timezone: 'Asia/Bangkok (ICT, UTC+7)',
    lastSyncAt: '2026-12-25T14:15:07.000Z',
    sourceLagMinutes: maxLag,
    periodStart: '2026-12-25T13:00:00.000Z',
    periodEnd: latestEnd,
    dataSourceNotice: 'Synthetic Mock Data Only — Intranet Production Data Isolated',
  };
}

// Ratio-of-Sums KPI Aggregation (Blueprint Section 9 — NEVER average percentages!)
function aggregateRatioOfSums(points: CellHourlyPoint[]): {
  cssrRatioPct: number;
  dcrRatioPct: number;
  prbWeightedPct: number;
  dlThroughputMbps: number;
  trafficGb: number;
  activeUsers: number;
} {
  let cssrNum = 0;
  let cssrDen = 0;
  let dcrNum = 0;
  let dcrDen = 0;
  let prbUsed = 0;
  let prbAvail = 0;
  let dlVolMbit = 0;
  let dlTime = 0;
  let activeUsers = 0;

  for (const p of points) {
    cssrNum += p.cssrNumerator;
    cssrDen += p.cssrDenominator;
    dcrNum += p.dcrNumerator;
    dcrDen += p.dcrDenominator;
    prbUsed += p.prbUsedSum;
    prbAvail += p.prbAvailSum;
    dlVolMbit += p.dlVolumeMbit;
    dlTime += p.dlActiveTimeSec;
    activeUsers += p.activeUsersAvg;
  }

  return {
    cssrRatioPct: cssrDen > 0 ? Number(((100 * cssrNum) / cssrDen).toFixed(2)) : 0,
    dcrRatioPct: dcrDen > 0 ? Number(((100 * dcrNum) / dcrDen).toFixed(2)) : 0,
    prbWeightedPct: prbAvail > 0 ? Number(((100 * prbUsed) / prbAvail).toFixed(1)) : 0,
    dlThroughputMbps: dlTime > 0 ? Number((dlVolMbit / dlTime).toFixed(1)) : 0,
    trafficGb: Number((dlVolMbit / 8000).toFixed(1)),
    activeUsers,
  };
}

function getLatestPointsByCell(): Map<string, CellHourlyPoint> {
  const map = new Map<string, CellHourlyPoint>();
  for (const point of state.hourlyKpi) {
    const existing = map.get(point.cellId);
    if (!existing || point.periodStart > existing.periodStart) {
      map.set(point.cellId, point);
    }
  }
  return map;
}

// Enrich a LocationBoundaryZone with live Ratio-of-Sums KPI computed from its synced servingCellIds
function enrichZoneWithKpi(
  zone: LocationBoundaryZone,
  latestMap: Map<string, CellHourlyPoint>
): LocationBoundaryZone {
  const pts = zone.servingCellIds
    .map((id) => latestMap.get(id))
    .filter((p): p is CellHourlyPoint => Boolean(p));

  const agg = aggregateRatioOfSums(pts);
  const criticalCount = pts.filter((p) => p.health === 'CRITICAL').length;
  const degradedCount = pts.filter((p) => p.health === 'DEGRADED').length;
  const congestedCount = pts.filter((p) => p.prbUtilPct > 85).length;

  let health: HealthStatus = 'HEALTHY';
  if (criticalCount > 0) health = 'CRITICAL';
  else if (degradedCount > 0) health = 'DEGRADED';

  // Deterministic traffic delta vs yesterday for transport corridor ranking
  const hash = zone.zoneId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const trafficDeltaPct = Number((((hash % 17) - 3) * 0.9 + (criticalCount > 0 ? 5.2 : 0.8)).toFixed(1));

  return {
    ...zone,
    kpiSummary: {
      totalCells: pts.length,
      cssrRatioPct: agg.cssrRatioPct,
      dcrRatioPct: agg.dcrRatioPct,
      prbWeightedPct: agg.prbWeightedPct,
      dlThroughputMbps: agg.dlThroughputMbps,
      trafficGb: Number((agg.trafficGb * 6.5).toFixed(1)),
      activeUsers: agg.activeUsers,
      trafficDeltaPct,
      congestedCount,
      health,
    },
  };
}

interface AuthenticatedRequest extends Request {
  actor?: AppUser;
}

const SESSION_HMAC_SECRET =
  process.env.SESSION_SECRET?.trim() ||
  process.env.ADMIN_INITIAL_PASSWORD?.trim() ||
  'ran-pulse-v1-stateless-session-secret';

function createSessionToken(userId: string): string {
  const exp = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 days
  const payload = `v1.${userId}.${exp}`;
  const sig = crypto
    .createHmac('sha256', SESSION_HMAC_SECRET)
    .update(payload)
    .digest('hex')
    .slice(0, 32);
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  const [, userId, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!userId || !Number.isFinite(exp) || Date.now() > exp) return null;
  const expected = crypto
    .createHmac('sha256', SESSION_HMAC_SECRET)
    .update(`v1.${userId}.${expStr}`)
    .digest('hex')
    .slice(0, 32);
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  return userId;
}

function resolveSessionUser(req: Request): AppUser | undefined {
  const authHeader = req.header('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const uid = state.sessions.get(token) || verifySessionToken(token);
    if (uid) {
      return state.users.find((u) => u.userId === uid);
    }
  }
  return undefined;
}

// Default-Deny RBAC Middleware (Blueprint Sections 10.1 & 12.1)
function requirePermission(permission: PermissionCode) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const sessionUser = resolveSessionUser(req);
    let actor: AppUser | undefined;

    if (sessionUser) {
      // If real Admin is in TEST MODE and actively impersonating a test user, apply that test user's RBAC
      if (
        sessionUser.role === 'ADMINISTRATOR' &&
        sessionUser.isEnabled &&
        state.adminMode.mode === 'TEST' &&
        state.adminMode.impersonatedUserId
      ) {
        actor = state.users.find((u) => u.userId === state.adminMode.impersonatedUserId);
      } else {
        actor = sessionUser;
      }
    } else if (isHeaderActorFallbackAllowed()) {
      const actorHeader = req.header('X-Actor-User-Id');
      if (actorHeader) {
        actor = state.users.find((u) => u.userId === actorHeader);
      }
    }

    if (!actor) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        message: 'Authentication required. Please log in to continue.',
      });
      return;
    }

    if (!actor.isEnabled) {
      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: `${req.method} ${req.path}`,
        objectType: 'endpoint',
        objectId: req.path,
        outcome: 'DENIED',
        reason: 'Account disabled in RBAC directory (Default Deny).',
      });
      res.status(403).json({
        code: 'ACCOUNT_DISABLED',
        message: `Access Denied: Account "${actor.displayName}" is disabled in the RBAC directory.`,
        requiredPermission: permission,
      });
      return;
    }

    if (!roleHasPermission(actor.role, permission, state.rolePermissions)) {
      const allowedRoles = (Object.keys(state.rolePermissions) as RbacRole[]).filter((r) =>
        roleHasPermission(r, permission, state.rolePermissions)
      );
      const allowedRolesText =
        allowedRoles.length > 0 ? allowedRoles.join(', ') : 'ไม่มี Role ใดได้รับสิทธิ์นี้';
      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: `${req.method} ${req.path}`,
        objectType: 'endpoint',
        objectId: req.path,
        outcome: 'DENIED',
        reason: `Role ${actor.role} lacks required permission "${permission}" (Allowed roles: ${allowedRolesText}).`,
      });
      res.status(403).json({
        code: 'RBAC_FORBIDDEN',
        message: `Access Denied: Role ${actor.role} does not have permission "${permission}". ต้องใช้ Role: ${allowedRolesText}`,
        requiredPermission: permission,
        allowedRoles,
      });
      return;
    }

    req.actor = actor;
    next();
  };
}

// Middleware for Admin Mode endpoints: validates the real signed-in Admin identity
function requireRealAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const sessionUser = resolveSessionUser(req);
  const headerAdmin = isHeaderActorFallbackAllowed()
    ? state.users.find(
        (u) => u.userId === (req.header('X-Real-Admin-Id') || req.header('X-Actor-User-Id'))
      )
    : undefined;
  const admin = sessionUser ?? headerAdmin;

  if (!admin) {
    res.status(401).json({
      code: 'AUTH_REQUIRED',
      message: 'Valid authenticated Administrator identity is required.',
    });
    return;
  }

  if (!admin.isEnabled) {
    res.status(403).json({
      code: 'ACCOUNT_DISABLED',
      message: `Access Denied: Account "${admin.displayName}" is disabled.`,
      requiredPermission: 'admin:mode_manage',
    });
    return;
  }

  if (
    admin.role !== 'ADMINISTRATOR' ||
    !roleHasPermission(admin.role, 'admin:mode_manage', state.rolePermissions)
  ) {
    recordAudit({
      actorUserId: admin.userId,
      actorName: admin.displayName,
      actorRole: admin.role,
      action: `${req.method} ${req.path}`,
      objectType: 'admin_mode',
      objectId: req.path,
      outcome: 'DENIED',
      reason: `Role ${admin.role} is not authorized to access Admin Mode (Administrator only).`,
    });
    res.status(403).json({
      code: 'ADMIN_MODE_FORBIDDEN',
      message: `Access Denied: Admin Mode (Live/Test & Switch User) is restricted to ADMINISTRATOR accounts only.`,
      requiredPermission: 'admin:mode_manage',
    });
    return;
  }

  req.actor = admin;
  next();
}

function buildAreaOverviewRows(latestMap: Map<string, CellHourlyPoint>, ratFilter?: string): AreaOverviewRow[] {
  return AREAS.map((area) => {
    const areaCells = CELLS.filter(
      (c) => c.areaId === area.areaId && (!ratFilter || ratFilter === 'ALL' || c.rat === ratFilter)
    );
    const points = areaCells
      .map((c) => latestMap.get(c.cellId))
      .filter((p): p is CellHourlyPoint => Boolean(p));

    const agg = aggregateRatioOfSums(points);
    const healthyCells = points.filter((p) => p.health === 'HEALTHY').length;
    const degradedCells = points.filter((p) => p.health === 'DEGRADED').length;
    const criticalCells = points.filter((p) => p.health === 'CRITICAL').length;

    let health: HealthStatus = 'HEALTHY';
    if (criticalCells > 0) health = 'CRITICAL';
    else if (degradedCells > 0) health = 'DEGRADED';

    const worstPoint = [...points].sort((a, b) => {
      const rank = { CRITICAL: 3, DEGRADED: 2, HEALTHY: 1 };
      if (rank[b.health] !== rank[a.health]) return rank[b.health] - rank[a.health];
      return a.cssrPct - b.cssrPct;
    })[0];

    const areaCellIds = new Set(areaCells.map((c) => c.cellId));
    const activeAlarmsCount = ALARMS.filter((a) => a.isActive && areaCellIds.has(a.cellId)).length;
    const openRcaCasesCount = state.rcaCases.filter(
      (c) => c.areaId === area.areaId && !['VERIFIED', 'REJECTED'].includes(c.status)
    ).length;

    const deltaMap: Record<string, number> = {
      Ratchaprasong_Zone: 14.8,
      Siam_Commercial: 6.4,
      Bangna_Exhibition: 11.2,
      Silom_CBD: 1.9,
    };

    return {
      areaId: area.areaId,
      areaName: area.areaName,
      eventName: area.eventName,
      eventType: area.eventType,
      isActiveEvent: area.isActiveEvent,
      expectedCrowdK: area.expectedCrowdK,
      totalCells: areaCells.length,
      healthyCells,
      degradedCells,
      criticalCells,
      health,
      cssrRatioPct: agg.cssrRatioPct,
      dcrRatioPct: agg.dcrRatioPct,
      prbWeightedPct: agg.prbWeightedPct,
      dlThroughputMbps: agg.dlThroughputMbps,
      trafficGb: Number((agg.trafficGb * 8).toFixed(1)),
      trafficDeltaPct: deltaMap[area.areaId] ?? 2.4,
      worstCellId: worstPoint && worstPoint.health !== 'HEALTHY' ? worstPoint.cellId : null,
      activeAlarmsCount,
      openRcaCasesCount,
    };
  });
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '150mb' }));

  // Auto-persist state to disk (Railway Volume / .data) after any successful write API call
  app.use('/api', (req, res, next) => {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
      res.on('finish', () => {
        if (res.statusCode < 400) {
          persistCurrentState();
        }
      });
    }
    next();
  });

  // CORS middleware (supports Hybrid Vercel Frontend -> Railway Backend via CORS_ORIGIN)
  const allowedOrigins = (process.env.CORS_ORIGIN || '*')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.use((req, res, next) => {
    const origin = req.header('Origin');
    if (allowedOrigins.includes('*')) {
      res.setHeader('Access-Control-Allow-Origin', origin || '*');
    } else if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type,Authorization,X-Actor-User-Id,X-Real-Admin-Id'
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Cloud Healthcheck endpoint (Railway / Docker / Uptime monitors)
  app.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'ran-pulse',
      mode: state.adminMode.mode,
      environment: process.env.NODE_ENV || 'development',
      uptimeSec: Math.round(process.uptime()),
      persistenceFile: getPersistenceFilePath(),
      counts: {
        polygons: state.managedPolygons.length,
        siteLocations: state.siteLocations.length,
        users: state.users.length,
      },
      timestamp: new Date().toISOString(),
    });
  });

  // ===========================================================================
  // AUTHENTICATION (LOGIN / SESSION / LOGOUT) & DIRECTORY DISCOVERY
  // Test Accounts do NOT require password (passwordless QA login).
  // ===========================================================================
  app.post('/api/v1/auth/login', (req, res) => {
    const rawIdentifier = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawIdentifier) {
      res.status(400).json({
        code: 'USERNAME_REQUIRED',
        message: 'กรุณาระบุ Username หรือ Email เพื่อเข้าสู่ระบบ',
      });
      return;
    }

    const user = state.users.find(
      (u) => u.username.toLowerCase() === rawIdentifier || u.email.toLowerCase() === rawIdentifier
    );

    if (!user) {
      res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        message: 'ไม่พบบัญชีผู้ใช้งานนี้ หรือรหัสผ่านไม่ถูกต้อง',
      });
      return;
    }

    if (!user.isEnabled) {
      recordAudit({
        actorUserId: user.userId,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'AUTH_LOGIN_DENIED',
        objectType: 'auth_session',
        objectId: user.username,
        outcome: 'DENIED',
        reason: 'Login attempt blocked: account is disabled.',
      });
      res.status(403).json({
        code: 'ACCOUNT_DISABLED',
        message: `บัญชี "${user.displayName}" (${user.username}) ถูกปิดการใช้งานในระบบ RBAC`,
      });
      return;
    }

    // Production accounts require password verification; Test accounts are passwordless
    if (!user.isTestAccount) {
      const storedHash = state.passwordHashes.get(user.userId);
      if (!password || !storedHash || !verifyPassword(password, storedHash)) {
        recordAudit({
          actorUserId: user.userId,
          actorName: user.displayName,
          actorRole: user.role,
          action: 'AUTH_LOGIN_FAILED',
          objectType: 'auth_session',
          objectId: user.username,
          outcome: 'DENIED',
          reason: 'Invalid password provided during login.',
        });
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          message: 'Username หรือ Password ไม่ถูกต้อง',
        });
        return;
      }
    }

    const token = createSessionToken(user.userId);
    state.sessions.set(token, user.userId);
    user.lastLoginAt = new Date().toISOString();

    recordAudit({
      actorUserId: user.userId,
      actorName: user.displayName,
      actorRole: user.role,
      action: 'AUTH_LOGIN_SUCCESS',
      objectType: 'auth_session',
      objectId: user.username,
      outcome: 'ALLOWED',
      reason: user.isTestAccount
        ? `Authenticated test account "${user.username}" without password (passwordless QA).`
        : `Authenticated production account "${user.username}" (${user.role}).`,
    });

    res.json({
      token,
      user: {
        ...user,
        passwordRequired: !user.isTestAccount,
        permissions: state.rolePermissions[user.role] ?? [],
      },
    });
  });

  app.get('/api/v1/auth/me', (req, res) => {
    const user = resolveSessionUser(req);
    if (!user) {
      res.status(401).json({ code: 'SESSION_INVALID', message: 'Session expired or invalid.' });
      return;
    }
    if (!user.isEnabled) {
      res.status(403).json({ code: 'ACCOUNT_DISABLED', message: 'Account has been disabled.' });
      return;
    }
    const isAdmin =
      user.role === 'ADMINISTRATOR' &&
      roleHasPermission(user.role, 'admin:mode_manage', state.rolePermissions);

    res.json({
      user: {
        ...user,
        passwordRequired: !user.isTestAccount,
        permissions: state.rolePermissions[user.role] ?? [],
      },
      adminMode: isAdmin
        ? {
            mode: state.adminMode.mode,
            updatedAt: state.adminMode.updatedAt,
            updatedBy: state.adminMode.updatedBy,
            impersonatedUserId: state.adminMode.impersonatedUserId,
            testUsers: state.users.filter((u) => Boolean(u.isTestAccount)),
            modeHistory: state.adminMode.modeHistory,
          }
        : null,
    });
  });

  app.post('/api/v1/auth/logout', (req, res) => {
    const authHeader = req.header('Authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const uid = state.sessions.get(token);
      if (uid) {
        const user = state.users.find((u) => u.userId === uid);
        state.sessions.delete(token);
        if (user?.role === 'ADMINISTRATOR') {
          state.adminMode.impersonatedUserId = null;
        }
        if (user) {
          recordAudit({
            actorUserId: user.userId,
            actorName: user.displayName,
            actorRole: user.role,
            action: 'AUTH_LOGOUT',
            objectType: 'auth_session',
            objectId: user.username,
            outcome: 'ALLOWED',
            reason: `User "${user.username}" signed out.`,
          });
        }
      }
    }
    res.json({ ok: true });
  });

  app.get('/api/v1/auth/config', (_req, res) => {
    res.json({
      demoLoginEnabled: isDemoLoginEnabled(),
      environment: process.env.NODE_ENV || 'development',
    });
  });

  app.get('/api/v1/auth/identities', (req, res) => {
    // In hardened production mode (ENABLE_DEMO_LOGIN=false), require authenticated session
    if (!isDemoLoginEnabled() && !resolveSessionUser(req)) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        message: 'Directory listing requires authentication when demo login is disabled.',
      });
      return;
    }
    res.json({
      identities: state.users.map((u) => ({
        userId: u.userId,
        username: u.username,
        displayName: u.displayName,
        email: u.email,
        role: u.role,
        department: u.department,
        isEnabled: u.isEnabled,
        isTestAccount: Boolean(u.isTestAccount),
        passwordRequired: !u.isTestAccount,
        permissions: state.rolePermissions[u.role] ?? [],
      })),
    });
  });

  app.get('/api/v1/specs', (_req, res) => {
    try {
      const openapiPath = path.resolve(__dirname, '..', 'docs', 'openapi.yaml');
      const sqlPath = path.resolve(__dirname, '..', 'docs', 'postgresql_schema.sql');
      const openapiYaml = fs.readFileSync(openapiPath, 'utf-8');
      const postgresSchemaSql = fs.readFileSync(sqlPath, 'utf-8');
      res.json({
        openapiYaml,
        postgresSchemaSql,
        sopDocuments: RAN_SOP_GUIDE,
      });
    } catch {
      res.status(500).json({ code: 'SPEC_READ_ERROR', message: 'Failed to load architecture specifications.' });
    }
  });

  // ===========================================================================
  // SCREEN 1: EXECUTIVE SUMMARY + 4G LTE + 5G NR + MAIN ROAD OVERVIEW
  // ===========================================================================
  app.get('/api/v1/network/overview', requirePermission('overview:read'), (req, res) => {
    const ratParam = String(req.query.rat || 'ALL').toUpperCase();
    const validRats = ['ALL', '3G', '4G', '5G'];
    const ratFilter = validRats.includes(ratParam) ? ratParam : 'ALL';

    const latestMap = getLatestPointsByCell();
    const filteredCells = CELLS.filter((c) => ratFilter === 'ALL' || c.rat === ratFilter);
    const latestPoints = filteredCells
      .map((c) => latestMap.get(c.cellId))
      .filter((p): p is CellHourlyPoint => Boolean(p));

    const summaryAgg = aggregateRatioOfSums(latestPoints);
    const ratBreakdown: RatBreakdown[] = (['3G', '4G', '5G'] as RatType[]).map((rat) => {
      const ratCells = CELLS.filter((c) => c.rat === rat);
      const pts = ratCells
        .map((c) => latestMap.get(c.cellId))
        .filter((p): p is CellHourlyPoint => Boolean(p));
      const agg = aggregateRatioOfSums(pts);
      return {
        rat,
        totalCells: pts.length,
        healthyCells: pts.filter((p) => p.health === 'HEALTHY').length,
        degradedCells: pts.filter((p) => p.health === 'DEGRADED').length,
        criticalCells: pts.filter((p) => p.health === 'CRITICAL').length,
        cssrRatioPct: agg.cssrRatioPct,
        dcrRatioPct: agg.dcrRatioPct,
        prbWeightedPct: agg.prbWeightedPct,
        dlThroughputMbps: agg.dlThroughputMbps,
        trafficTb: Number(((agg.trafficGb * 24) / 1000).toFixed(2)),
        trafficDeltaPct: rat === '5G' ? 5.8 : rat === '4G' ? 3.1 : -1.2,
        rrcUsersK: Number((agg.activeUsers / 100).toFixed(1)),
      };
    });

    const allowedCellIds = new Set(filteredCells.map((c) => c.cellId));
    const groupedByPeriod = new Map<string, CellHourlyPoint[]>();
    for (const pt of state.hourlyKpi) {
      if (!allowedCellIds.has(pt.cellId)) continue;
      const arr = groupedByPeriod.get(pt.periodStart) ?? [];
      arr.push(pt);
      groupedByPeriod.set(pt.periodStart, arr);
    }

    const hourlyTrend = Array.from(groupedByPeriod.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([periodStart, pts], idx) => {
        const agg = aggregateRatioOfSums(pts);
        const rrcK = Number((agg.activeUsers / 100).toFixed(2));
        return {
          periodStart,
          hourLabel: pts[0]?.hourLabel || '',
          cssrRatioPct: agg.cssrRatioPct,
          dcrRatioPct: agg.dcrRatioPct,
          prbWeightedPct: agg.prbWeightedPct,
          dlThroughputMbps: agg.dlThroughputMbps,
          rrcUsersK: rrcK,
          rrcUsersPrevDayK: Number((rrcK * (0.94 + (idx % 3) * 0.015)).toFixed(2)),
          congested4g: pts.filter((p) => p.rat === '4G' && p.prbUtilPct > 85).length,
          congested5g: pts.filter((p) => p.rat === '5G' && p.prbUtilPct > 85).length,
          dlTrafficGb: Number((agg.trafficGb * 3.2).toFixed(1)),
        };
      });

    const areas = buildAreaOverviewRows(latestMap, ratFilter);

    // Top 10 Traffic Sectors (Reference Images 1, 2, 3)
    const allSectorRows: TopTrafficSectorRow[] = filteredCells
      .map((cell) => {
        const pt = latestMap.get(cell.cellId)!;
        const area = AREAS.find((a) => a.areaId === cell.areaId)!;
        const trafficGb = Number(((pt.dlVolumeMbit / 8000) * 14).toFixed(1));
        const deltaYesterdayPct = cell.isCulpritScenario
          ? cell.cellId === 'BKK002L21_2'
            ? 112.4
            : cell.cellId === 'BKK003L18_3'
              ? 48.6
              : 74.2
          : Number((((cell.pci % 21) - 5) * 2.1).toFixed(1));

        return {
          rank: 0,
          cellId: cell.cellId,
          locationLabelTh: cell.locationLabelTh,
          roadBadge: cell.roadBadge,
          areaId: cell.areaId,
          areaName: area.areaName,
          rat: cell.rat,
          vendor: cell.vendor,
          trafficGb,
          deltaYesterdayPct,
          sectorUsers: pt.activeUsersAvg,
          prbUtilPct: pt.prbUtilPct,
          cssrPct: pt.cssrPct,
          dcrPct: pt.dcrPct,
          health: pt.health,
        };
      })
      .sort((a, b) => b.trafficGb - a.trafficGb)
      .map((row, idx) => ({ ...row, rank: idx + 1 }));

    const topTrafficSectors = allSectorRows.slice(0, 10);
    const congestedSectors = allSectorRows
      .filter((r) => r.prbUtilPct >= 75 || r.health !== 'HEALTHY')
      .sort((a, b) => b.prbUtilPct - a.prbUtilPct)
      .slice(0, 10)
      .map((r, i) => ({ ...r, rank: i + 1 }));

    const transportZones = state.zones.map((z) => enrichZoneWithKpi(z, latestMap));

    // Geographic Hierarchy (Overview -> Region -> Province -> District) + Adjustable Before/After Traffic Compare
    const { geoHierarchy, scopeKpi } = buildGeoHierarchyState({
      region: typeof req.query.region === 'string' ? req.query.region : 'ALL',
      province: typeof req.query.province === 'string' ? req.query.province : 'ALL',
      district: typeof req.query.district === 'string' ? req.query.district : 'ALL',
      beforePreset: typeof req.query.beforePreset === 'string' ? req.query.beforePreset : 'YESTERDAY',
      afterPreset: typeof req.query.afterPreset === 'string' ? req.query.afterPreset : 'TODAY_DEC26',
      startHour: req.query.startHour !== undefined ? Number(req.query.startHour) : 0,
      endHour: req.query.endHour !== undefined ? Number(req.query.endHour) : 23,
      growthAlertPct: req.query.growthAlertPct !== undefined ? Number(req.query.growthAlertPct) : 10,
    });

    const isGeoFiltered =
      geoHierarchy.selectedRegion !== 'ALL' ||
      geoHierarchy.selectedProvince !== 'ALL' ||
      geoHierarchy.selectedDistrict !== 'ALL';

    // Scale 4G / 5G / 3G RAT cards coherently with selected Region / Province / District scope
    const scopedRatBreakdown: RatBreakdown[] = ratBreakdown.map((rb) => {
      if (rb.rat === '4G') {
        return {
          ...rb,
          totalCells: Math.max(rb.totalCells, Math.round(scopeKpi.totalSectors * 0.62)),
          cssrRatioPct: Number(Math.min(99.96, scopeKpi.cssrRatioPct + 0.08).toFixed(2)),
          dcrRatioPct: Number(Math.max(0.03, scopeKpi.dcrRatioPct * 0.88).toFixed(2)),
          prbWeightedPct: Number(Math.min(96, scopeKpi.prbWeightedPct + 1.4).toFixed(1)),
          dlThroughputMbps: Number(Math.max(8, scopeKpi.dlThroughputMbps * 0.78).toFixed(1)),
          trafficTb: scopeKpi.traffic4gTb,
          trafficDeltaPct: Number((scopeKpi.trafficDeltaPct * 0.92).toFixed(1)),
          rrcUsersK: Number((scopeKpi.rrcUsersK * 0.64).toFixed(1)),
        };
      }
      if (rb.rat === '5G') {
        return {
          ...rb,
          totalCells: Math.max(rb.totalCells, Math.round(scopeKpi.totalSectors * 0.34)),
          cssrRatioPct: Number(Math.min(99.92, scopeKpi.cssrRatioPct - 0.04).toFixed(2)),
          dcrRatioPct: Number(Math.max(0.02, scopeKpi.dcrRatioPct * 0.76).toFixed(2)),
          prbWeightedPct: Number(Math.max(18, scopeKpi.prbWeightedPct - 6.2).toFixed(1)),
          dlThroughputMbps: Number(Math.max(24, scopeKpi.dlThroughputMbps * 2.1).toFixed(1)),
          trafficTb: scopeKpi.traffic5gTb,
          trafficDeltaPct: Number((scopeKpi.trafficDeltaPct * 1.18).toFixed(1)),
          rrcUsersK: Number((scopeKpi.rrcUsersK * 0.36).toFixed(1)),
        };
      }
      return {
        ...rb,
        totalCells: Math.max(rb.totalCells, Math.round(scopeKpi.totalSectors * 0.04)),
        trafficTb: Number((scopeKpi.totalTrafficTb * 0.025).toFixed(2)),
        trafficDeltaPct: -1.4,
      };
    });

    const payload: NetworkOverviewResponse = {
      meta: getFreshnessMeta(),
      summary: {
        totalCells: scopeKpi.totalSectors,
        healthyCells: Math.max(0, scopeKpi.totalSectors - scopeKpi.congestedSectors * 3),
        degradedCells: scopeKpi.congestedSectors * 2,
        criticalCells: scopeKpi.congestedSectors,
        activeEventsCount: AREAS.filter((a) => a.isActiveEvent).length,
        activeAlarmsCount: ALARMS.filter((a) => a.isActive).length,
        pendingApprovalCases: state.rcaCases.filter((c) => c.status === 'PENDING_APPROVAL').length,
        cssrRatioPct: isGeoFiltered ? scopeKpi.cssrRatioPct : summaryAgg.cssrRatioPct,
        dcrRatioPct: isGeoFiltered ? scopeKpi.dcrRatioPct : summaryAgg.dcrRatioPct,
        prbWeightedPct: isGeoFiltered ? scopeKpi.prbWeightedPct : summaryAgg.prbWeightedPct,
        dlThroughputMbps: isGeoFiltered ? scopeKpi.dlThroughputMbps : summaryAgg.dlThroughputMbps,
        totalTrafficTb: scopeKpi.totalTrafficTb,
        trafficDeltaYesterdayPct: scopeKpi.trafficDeltaPct,
        rrcUsersDeltaYesterdayPct: scopeKpi.usersDeltaPct,
        rrcUsersDeltaLastSatPct: Number((scopeKpi.usersDeltaPct + 2.4).toFixed(1)),
      },
      ratBreakdown: scopedRatBreakdown,
      hourlyTrend,
      areas,
      topTrafficSectors,
      congestedSectors,
      transportZones,
      geoHierarchy,
    };

    res.json(payload);
  });

  // ===========================================================================
  // SERVING CELL MANAGEMENT & MASS TRANSPORTATION BOUNDARY APIs
  // ===========================================================================
  app.get('/api/v1/serving-cells/zones', requirePermission('serving_cell:read'), (req, res) => {
    const categoryFilter = String(req.query.category || 'ALL').toUpperCase();
    const latestMap = getLatestPointsByCell();
    const enrichedAll = state.zones.map((z) => enrichZoneWithKpi(z, latestMap));

    const filteredZones =
      categoryFilter === 'ALL'
        ? enrichedAll
        : enrichedAll.filter((z) => z.category === categoryFilter);

    const categories = MASS_TRANSIT_CATEGORIES.map((c) => ({
      code: c.code,
      labelTh: c.labelTh,
      labelEn: c.labelEn,
      count: enrichedAll.filter((z) => z.category === c.code).length,
    }));

    const payload: ServingCellDirectoryResponse = {
      meta: getFreshnessMeta(),
      categories,
      zones: filteredZones,
      allCells: CELLS,
    };
    res.json(payload);
  });

  app.post('/api/v1/serving-cells/spatial-search', requirePermission('serving_cell:read'), (req, res) => {
    const rawPoly = Array.isArray(req.body?.polygon) ? req.body.polygon : [];
    const bufferMeters = Math.min(5000, Math.max(0, Number(req.body?.bufferMeters ?? 400)));
    const existingIds = Array.isArray(req.body?.existingCellIds)
      ? new Set<string>(req.body.existingCellIds.map(String))
      : undefined;

    const polygon: LatLngPoint[] = rawPoly
      .map((p: { lat?: unknown; lng?: unknown }) => ({
        lat: Number(p?.lat),
        lng: Number(p?.lng),
      }))
      .filter((p: LatLngPoint) => Number.isFinite(p.lat) && Number.isFinite(p.lng));

    if (polygon.length < 3) {
      res.status(400).json({
        code: 'INVALID_POLYGON',
        message: 'Polygon requires at least 3 valid WGS84 (lat, lng) vertices.',
      });
      return;
    }

    const matches = findServingCellsForPolygon(CELLS, polygon, bufferMeters, existingIds);
    const areaSqKm = computePolygonAreaSqKm(polygon);
    res.json({
      areaSqKm,
      bufferMeters,
      matchedCount: matches.length,
      matches,
    });
  });

  app.post(
    '/api/v1/serving-cells/zones',
    requirePermission('serving_cell:manage'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const nameTh = typeof req.body?.nameTh === 'string' ? req.body.nameTh.trim() : '';
      const nameEn =
        typeof req.body?.nameEn === 'string' && req.body.nameEn.trim()
          ? req.body.nameEn.trim()
          : nameTh;
      const category = String(req.body?.category || 'MAIN_ROAD') as MassTransitCategory;
      const sourceType = String(req.body?.sourceType || 'DRAWN_POLYGON') as LocationBoundaryZone['sourceType'];
      const routeCode = typeof req.body?.routeCode === 'string' ? req.body.routeCode.trim().slice(0, 16) : 'CUSTOM';
      const bufferMeters = Math.min(5000, Math.max(0, Number(req.body?.bufferMeters ?? 400)));
      const rawPoly = Array.isArray(req.body?.polygon) ? req.body.polygon : [];
      const rawCellIds = Array.isArray(req.body?.servingCellIds) ? req.body.servingCellIds : [];

      const polygon: LatLngPoint[] = rawPoly
        .map((p: { lat?: unknown; lng?: unknown }) => ({
          lat: Number(p?.lat),
          lng: Number(p?.lng),
        }))
        .filter((p: LatLngPoint) => Number.isFinite(p.lat) && Number.isFinite(p.lng));

      if (nameTh.length < 2 || polygon.length < 3) {
        res.status(400).json({
          code: 'INVALID_ZONE_PAYLOAD',
          message: 'Please provide a location name and a valid polygon with at least 3 vertices.',
        });
        return;
      }

      const validCellSet = new Set(CELLS.map((c) => c.cellId));
      const servingCellIds = Array.from(
        new Set<string>(rawCellIds.map(String).filter((id: string) => validCellSet.has(id)))
      );

      const zoneId = `custom-${Date.now().toString().slice(-6)}`;
      const newZone: LocationBoundaryZone = {
        zoneId,
        nameTh,
        nameEn,
        category: MASS_TRANSIT_CATEGORIES.some((c) => c.code === category) ? category : 'MAIN_ROAD',
        categoryLabelTh: getCategoryLabelTh(category),
        sourceType: ['OSM_OPEN_SOURCE', 'DRAWN_POLYGON', 'IMPORTED_POLYGON'].includes(sourceType)
          ? sourceType
          : 'DRAWN_POLYGON',
        routeCode: routeCode || 'CUSTOM',
        bufferMeters,
        polygon,
        areaSqKm: computePolygonAreaSqKm(polygon),
        servingCellIds,
        masterSyncedAt: new Date().toISOString(),
        updatedBy: `${actor.displayName} (${actor.role})`,
      };

      state.zones.unshift(newZone);
      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'SERVING_CELL_ZONE_CREATED',
        objectType: 'location_boundary',
        objectId: zoneId,
        outcome: 'ALLOWED',
        reason: `Created ${sourceType} boundary "${nameTh}" with ${servingCellIds.length} synced serving cells.`,
      });

      const latestMap = getLatestPointsByCell();
      res.status(201).json(enrichZoneWithKpi(newZone, latestMap));
    }
  );

  app.put(
    '/api/v1/serving-cells/zones/:zoneId/sync',
    requirePermission('serving_cell:manage'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const { zoneId } = req.params;
      const zone = state.zones.find((z) => z.zoneId === zoneId);
      if (!zone) {
        res.status(404).json({ code: 'NOT_FOUND', message: `Location zone "${zoneId}" not found.` });
        return;
      }

      const validCellSet = new Set(CELLS.map((c) => c.cellId));
      const rawCellIds = Array.isArray(req.body?.servingCellIds) ? req.body.servingCellIds : [];
      zone.servingCellIds = Array.from(
        new Set<string>(rawCellIds.map(String).filter((id: string) => validCellSet.has(id)))
      );

      if (Array.isArray(req.body?.polygon) && req.body.polygon.length >= 3) {
        const nextPoly: LatLngPoint[] = req.body.polygon
          .map((p: { lat?: unknown; lng?: unknown }) => ({
            lat: Number(p?.lat),
            lng: Number(p?.lng),
          }))
          .filter((p: LatLngPoint) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
        if (nextPoly.length >= 3) {
          zone.polygon = nextPoly;
          zone.areaSqKm = computePolygonAreaSqKm(nextPoly);
        }
      }

      if (typeof req.body?.bufferMeters === 'number') {
        zone.bufferMeters = Math.min(5000, Math.max(0, req.body.bufferMeters));
      }

      zone.masterSyncedAt = new Date().toISOString();
      zone.updatedBy = `${actor.displayName} (${actor.role})`;

      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'SERVING_CELL_MASTER_SYNCED',
        objectType: 'serving_cell_master',
        objectId: zone.zoneId,
        outcome: 'ALLOWED',
        reason: `Synced ${zone.servingCellIds.length} serving cells to master data for "${zone.nameTh}".`,
      });

      const latestMap = getLatestPointsByCell();
      res.json(enrichZoneWithKpi(zone, latestMap));
    }
  );

  // ===========================================================================
  // EVENT AREA EXCEL TEMPLATE (ROP_Activity_Add) + ADDITIVE AUTO-GEN MERGE APIs
  // Final Serving List = User Template Base (preserved) + System Auto-Gen Additions
  // ===========================================================================
  app.get(
    '/api/v1/serving-cells/event-template/sample',
    requirePermission('serving_cell:read'),
    (_req, res) => {
      res.json({
        templateName: 'Cluster_Support_Newyear2027_ROP_Activity_Add',
        rows: SAMPLE_EVENT_TEMPLATE_ROWS,
        activityLocationTypes: ACTIVITY_LOCATION_TYPES,
        activityCellTypeRules: ACTIVITY_CELL_TYPE_RULES,
      });
    }
  );

  app.post(
    '/api/v1/serving-cells/event-template/merge',
    requirePermission('serving_cell:read'),
    (req, res) => {
      const rawRows = Array.isArray(req.body?.templateRows)
        ? (req.body.templateRows as EventTemplateRow[])
        : [];
      const zoneId = typeof req.body?.zoneId === 'string' ? req.body.zoneId : undefined;
      const rawPolygon = Array.isArray(req.body?.polygon) ? req.body.polygon : [];
      const bufferMeters = Math.min(5000, Math.max(0, Number(req.body?.bufferMeters ?? 450)));

      const zone = zoneId ? state.zones.find((z) => z.zoneId === zoneId) : undefined;
      const effectivePolygon: LatLngPoint[] =
        rawPolygon.length >= 3
          ? rawPolygon
              .map((p: { lat?: unknown; lng?: unknown }) => ({
                lat: Number(p?.lat),
                lng: Number(p?.lng),
              }))
              .filter((p: LatLngPoint) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
          : zone?.polygon ?? [];

      const autoGenMatches =
        effectivePolygon.length >= 3
          ? findServingCellsForPolygon(CELLS, effectivePolygon, bufferMeters)
          : [];

      const merged = mergeEventTemplateWithAutoGen(
        rawRows,
        autoGenMatches,
        CELLS,
        zone ? { nameTh: zone.nameTh, routeCode: zone.routeCode } : undefined
      );

      res.json(merged);
    }
  );

  app.post(
    '/api/v1/serving-cells/event-template/sync',
    requirePermission('serving_cell:manage'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const zoneId = typeof req.body?.zoneId === 'string' ? req.body.zoneId : '';
      const activityName = String(req.body?.activityName || 'Event_Cluster').trim();
      const finalCellNames: string[] = Array.isArray(req.body?.finalCellNames)
        ? Array.from(new Set(req.body.finalCellNames.map(String).filter(Boolean)))
        : [];

      if (finalCellNames.length === 0) {
        res.status(400).json({
          code: 'EMPTY_SERVING_LIST',
          message: 'Final serving cell list must contain at least one cell.',
        });
        return;
      }

      const zone = state.zones.find((z) => z.zoneId === zoneId);
      const validInvSet = new Set(CELLS.map((c) => c.cellId));
      const matchedInvIds = finalCellNames.filter((id) => validInvSet.has(id));

      if (zone) {
        zone.servingCellIds = Array.from(new Set([...zone.servingCellIds, ...matchedInvIds]));
        zone.masterSyncedAt = new Date().toISOString();
        zone.updatedBy = `${actor.displayName} (${actor.role})`;
      }

      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'EVENT_TEMPLATE_SERVING_SYNCED',
        objectType: 'serving_cell_master',
        objectId: zone?.zoneId || activityName,
        outcome: 'ALLOWED',
        reason: `Synced Final Event Serving List (${finalCellNames.length} total cells; ${matchedInvIds.length} in active RAN inventory) for "${activityName}".`,
      });

      const latestMap = getLatestPointsByCell();
      res.json({
        syncedAt: new Date().toISOString(),
        activityName,
        totalFinalCells: finalCellNames.length,
        activeInventoryCellsSynced: matchedInvIds.length,
        zone: zone ? enrichZoneWithKpi(zone, latestMap) : null,
      });
    }
  );

  // ===========================================================================
  // SCREEN 2: AREA / EVENT & CELL DRILL-DOWN (Server-side Filtering & Pagination)
  // ===========================================================================
  app.get('/api/v1/areas/:areaId/kpi', requirePermission('area_cell:read'), (req, res) => {
    const { areaId } = req.params;
    const ratFilter = String(req.query.rat || 'ALL').toUpperCase();
    const healthFilter = String(req.query.health || 'ALL').toUpperCase();
    const search = String(req.query.search || '').trim().toLowerCase();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(50, Math.max(5, parseInt(String(req.query.pageSize || '10'), 10) || 10));

    const latestMap = getLatestPointsByCell();
    const areaRows = buildAreaOverviewRows(latestMap);
    const areaRow =
      areaId === 'ALL'
        ? {
            areaId: 'ALL',
            areaName: 'All Monitored Bangkok Areas',
            eventName: '2 Active Major Events',
            eventType: 'NORMAL' as const,
            isActiveEvent: true,
            expectedCrowdK: AREAS.reduce((s, a) => s + a.expectedCrowdK, 0),
            totalCells: CELLS.length,
            healthyCells: Array.from(latestMap.values()).filter((p) => p.health === 'HEALTHY').length,
            degradedCells: Array.from(latestMap.values()).filter((p) => p.health === 'DEGRADED').length,
            criticalCells: Array.from(latestMap.values()).filter((p) => p.health === 'CRITICAL').length,
            health: 'CRITICAL' as const,
            ...aggregateRatioOfSums(Array.from(latestMap.values())),
            trafficDeltaPct: 3.4,
            worstCellId: 'BKK002L21_2',
            activeAlarmsCount: ALARMS.filter((a) => a.isActive).length,
            openRcaCasesCount: state.rcaCases.length,
          }
        : areaRows.find((a) => a.areaId === areaId);

    if (!areaRow) {
      res.status(404).json({ code: 'NOT_FOUND', message: `Area "${areaId}" not found.` });
      return;
    }

    const matchingCells: ImpactedCellRow[] = CELLS.filter((cell) => {
      if (areaId !== 'ALL' && cell.areaId !== areaId) return false;
      if (ratFilter !== 'ALL' && cell.rat !== ratFilter) return false;
      const latest = latestMap.get(cell.cellId);
      if (!latest) return false;
      if (healthFilter !== 'ALL' && latest.health !== healthFilter) return false;
      if (search) {
        const hay = `${cell.cellId} ${cell.siteId} ${cell.vendor} ${cell.frequencyBand} ${cell.locationLabelTh} ${cell.areaId}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
      .map((cell) => {
        const latest = latestMap.get(cell.cellId)!;
        const areaInfo = AREAS.find((a) => a.areaId === cell.areaId)!;
        const { breachedRules } = evaluateBreachedRules(latest);
        const latestCase = state.rcaCases.find((c) => c.cellId === cell.cellId) ?? null;

        return {
          cellId: cell.cellId,
          siteId: cell.siteId,
          areaId: cell.areaId,
          areaName: areaInfo.areaName,
          rat: cell.rat,
          vendor: cell.vendor,
          frequencyBand: cell.frequencyBand,
          locationLabelTh: cell.locationLabelTh,
          cssrPct: latest.cssrPct,
          dcrPct: latest.dcrPct,
          prbUtilPct: latest.prbUtilPct,
          dlThroughputMbps: latest.dlThroughputMbps,
          activeUsersAvg: latest.activeUsersAvg,
          health: latest.health,
          activeAlarmsCount: ALARMS.filter((a) => a.isActive && a.cellId === cell.cellId).length,
          breachedRules,
          latestRcaCaseId: latestCase?.caseId ?? null,
          latestRcaStatus: latestCase?.status ?? null,
        };
      })
      .sort((a, b) => {
        const rank = { CRITICAL: 3, DEGRADED: 2, HEALTHY: 1 };
        if (rank[b.health] !== rank[a.health]) return rank[b.health] - rank[a.health];
        return b.prbUtilPct - a.prbUtilPct;
      });

    const total = matchingCells.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const offset = (page - 1) * pageSize;
    const paged = matchingCells.slice(offset, offset + pageSize);

    const payload: AreaKpiResponse = {
      meta: getFreshnessMeta(),
      area: areaRow,
      cells: paged,
      pagination: { page, pageSize, total, totalPages },
    };

    res.json(payload);
  });

  app.get('/api/v1/cells/:cellId/kpi', requirePermission('area_cell:read'), (req, res) => {
    const { cellId } = req.params;
    const cell = CELLS.find((c) => c.cellId === cellId);
    if (!cell) {
      res.status(404).json({ code: 'NOT_FOUND', message: `Cell "${cellId}" not found.` });
      return;
    }

    const area = AREAS.find((a) => a.areaId === cell.areaId)!;
    const series = state.hourlyKpi
      .filter((p) => p.cellId === cellId)
      .sort((a, b) => a.periodStart.localeCompare(b.periodStart));
    const latestKpi = series[series.length - 1];
    const { breachedRules } = evaluateBreachedRules(latestKpi);

    const payload: CellDetailResponse = {
      meta: getFreshnessMeta(),
      cell,
      area,
      latestKpi,
      breachedRules,
      hourlySeries: series,
      alarms: ALARMS.filter((a) => a.cellId === cellId),
      configChanges: CONFIG_CHANGES.filter((c) => c.cellId === cellId),
      rcaCases: state.rcaCases.filter((c) => c.cellId === cellId),
    };

    res.json(payload);
  });

  // ===========================================================================
  // AGENTIC AI RCA PIPELINE & HITL APPROVAL (SoD Enforced)
  // ===========================================================================
  app.get('/api/v1/rca/cases', requirePermission('rca:read'), (req, res) => {
    const statusFilter = String(req.query.status || 'ALL').toUpperCase();
    const items =
      statusFilter === 'ALL'
        ? state.rcaCases
        : state.rcaCases.filter((c) => c.status === statusFilter);
    res.json({ items, total: items.length });
  });

  app.post('/api/v1/rca/analyze', requirePermission('rca:draft'), async (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const cellId = typeof req.body?.cellId === 'string' ? req.body.cellId.trim() : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 500) : undefined;

    const cell = CELLS.find((c) => c.cellId === cellId);
    if (!cell) {
      res.status(400).json({ code: 'INVALID_CELL', message: `Cell "${cellId}" does not exist in inventory.` });
      return;
    }

    const area = AREAS.find((a) => a.areaId === cell.areaId)!;
    const series = state.hourlyKpi
      .filter((p) => p.cellId === cellId)
      .sort((a, b) => a.periodStart.localeCompare(b.periodStart));
    const latestKpi = series[series.length - 1];

    try {
      const rcaCase = await runMultiModelAgenticRca({
        cell,
        area,
        latestKpi,
        recentSeries: series,
        actorUserId: actor.userId,
        actorDisplayName: `${actor.displayName} (${actor.role})`,
        notes,
      });

      state.rcaCases.unshift(rcaCase);
      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'AGENTIC_RCA_EXECUTED',
        objectType: 'rca_case',
        objectId: rcaCase.caseId,
        outcome: 'ALLOWED',
        reason: `Multi-Model AI RCA completed for ${cellId} (${rcaCase.faultCategory}). Placed in PENDING_APPROVAL.`,
      });

      res.status(201).json(rcaCase);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Agentic AI RCA execution failed.';
      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'AGENTIC_RCA_EXECUTED',
        objectType: 'cell',
        objectId: cellId,
        outcome: 'ERROR',
        reason: message,
      });
      res.status(502).json({
        code: 'AI_PIPELINE_ERROR',
        message,
      });
    }
  });

  app.post('/api/v1/rca/cases/:caseId/decision', (req: AuthenticatedRequest, res) => {
    const decision = String(req.body?.decision || '').toUpperCase();
    const requiredPerm: PermissionCode =
      decision === 'DISPATCH_TICKET' ? 'rca:dispatch_ticket' : 'rca:approve';

    requirePermission(requiredPerm)(req, res, () => {
      const actor = req.actor!;
      const { caseId } = req.params;
      const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';

      if (!['APPROVE', 'REJECT', 'REQUEST_REVISION', 'DISPATCH_TICKET'].includes(decision)) {
        res.status(400).json({ code: 'INVALID_DECISION', message: 'Unsupported HITL decision type.' });
        return;
      }
      if (comment.length < 3) {
        res.status(400).json({
          code: 'COMMENT_REQUIRED',
          message: 'Please provide an engineering review comment (min 3 characters) for audit traceability.',
        });
        return;
      }

      const rcaCase = state.rcaCases.find((c) => c.caseId === caseId);
      if (!rcaCase) {
        res.status(404).json({ code: 'NOT_FOUND', message: `RCA Case "${caseId}" not found.` });
        return;
      }

      if (decision === 'APPROVE' && rcaCase.createdBy === actor.userId) {
        recordAudit({
          actorUserId: actor.userId,
          actorName: actor.displayName,
          actorRole: actor.role,
          action: 'RCA_SELF_APPROVAL_ATTEMPT',
          objectType: 'rca_case',
          objectId: rcaCase.caseId,
          outcome: 'SOD_BLOCKED',
          reason: 'Segregation of Duties violation: Creator cannot approve their own RCA draft.',
        });
        res.status(403).json({
          code: 'SOD_SELF_APPROVAL_BLOCKED',
          message:
            'Segregation of Duties (SoD): You cannot approve an RCA draft that you created. Switch to an Approver or Management user.',
        });
        return;
      }

      if (decision === 'DISPATCH_TICKET' && rcaCase.status !== 'APPROVED') {
        res.status(400).json({
          code: 'APPROVAL_REQUIRED_BEFORE_DISPATCH',
          message: 'HITL Safety Gate: OM Field Ticket can only be dispatched after Approver sign-off.',
        });
        return;
      }

      const nextStatusMap: Record<string, RcaCase['status']> = {
        APPROVE: 'APPROVED',
        REJECT: 'REJECTED',
        REQUEST_REVISION: 'REVISION_REQUESTED',
        DISPATCH_TICKET: 'DISPATCHED',
      };

      rcaCase.status = nextStatusMap[decision];
      rcaCase.approvedBy = decision === 'APPROVE' ? actor.userId : rcaCase.approvedBy;
      rcaCase.approvedByName =
        decision === 'APPROVE' ? `${actor.displayName} (${actor.role})` : rcaCase.approvedByName;
      rcaCase.decisionComment = comment;
      rcaCase.decidedAt = new Date().toISOString();

      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: `RCA_${decision}`,
        objectType: 'rca_case',
        objectId: rcaCase.caseId,
        outcome: 'ALLOWED',
        reason: comment,
      });

      res.json(rcaCase);
    });
  });

  // Send Email to Operation Team with MAE MML API Payload
  app.post('/api/v1/rca/cases/:caseId/send-operation-email', (req: AuthenticatedRequest, res) => {
    const authUser = resolveSessionUser(req) ??
      state.users.find((u) => u.userId === req.header('X-Actor-User-Id'));

    if (!authUser) {
      res.status(401).json({ code: 'AUTH_REQUIRED', message: 'Authentication required.' });
      return;
    }

    const actor =
      authUser.role === 'ADMINISTRATOR' &&
      authUser.isEnabled &&
      state.adminMode.mode === 'TEST' &&
      state.adminMode.impersonatedUserId
        ? state.users.find((u) => u.userId === state.adminMode.impersonatedUserId) ?? authUser
        : authUser;

    if (!actor.isEnabled) {
      res.status(403).json({ code: 'ACCOUNT_DISABLED', message: 'Account is disabled.' });
      return;
    }

    const canSend =
      roleHasPermission(actor.role, 'rca:draft', state.rolePermissions) ||
      roleHasPermission(actor.role, 'rca:approve', state.rolePermissions) ||
      roleHasPermission(actor.role, 'rca:dispatch_ticket', state.rolePermissions);

    if (!canSend) {
      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'POST /api/v1/rca/cases/:caseId/send-operation-email',
        objectType: 'rca_case',
        objectId: req.params.caseId,
        outcome: 'DENIED',
        reason: `Role ${actor.role} cannot send Operation Team MAE email.`,
      });
      res.status(403).json({
        code: 'RBAC_FORBIDDEN',
        message: `Access Denied: Role ${actor.role} does not have permission to send Operation Team email.`,
      });
      return;
    }

    const { caseId } = req.params;
    const rcaCase = state.rcaCases.find((c) => c.caseId === caseId);
    if (!rcaCase) {
      res.status(404).json({ code: 'NOT_FOUND', message: `RCA Case "${caseId}" not found.` });
      return;
    }

    if (!['APPROVED', 'DISPATCHED'].includes(rcaCase.status)) {
      res.status(400).json({
        code: 'APPROVAL_REQUIRED_BEFORE_MAE_EMAIL',
        message: 'HITL Gate: RCA Case must be APPROVED before emailing Operation Team for MAE MML execution.',
      });
      return;
    }

    if (rcaCase.shortTermAction.prohibitRfTuning || !rcaCase.shortTermAction.mmlDraft) {
      res.status(400).json({
        code: 'HARDWARE_GUARDRAIL_LOCKED',
        message:
          'SOP Safety Guardrail: RF parameter change via MAE is prohibited for active hardware/VSWR faults (or no MML draft exists). Dispatch OM Field Ticket instead.',
      });
      return;
    }

    const recipientEmail =
      typeof req.body?.recipientEmail === 'string' && req.body.recipientEmail.includes('@')
        ? req.body.recipientEmail.trim()
        : 'anucha.r@telco-intranet.local';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

    const mmlCommands = rcaCase.shortTermAction.mmlDraft
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('/*'));

    const dispatchId = `MAE-REQ-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(
      Math.floor(100 + Math.random() * 899)
    )}`;
    const maeEndpoint = 'https://mae-northbound.telco-intranet.local/api/v2/mml/execute';
    const maeApiPayload = {
      neName: rcaCase.cellId,
      vendor: rcaCase.vendor,
      mmlCommands,
      dryRun: false,
      changeTicketRef: rcaCase.caseId,
    };

    const subject = `[ACTION REQUIRED][MAE MML Change] ${rcaCase.cellId} (${rcaCase.vendor} ${rcaCase.rat}) — ${rcaCase.caseId}`;
    const emailBody = [
      `Dear Operation Team (${recipientEmail}),`,
      '',
      `HITL Approver (${rcaCase.approvedByName || 'Approver'}) has approved the MML remediation for ${rcaCase.cellId}.`,
      `Please review and execute the MAE Northbound API below to apply the parameter change:`,
      '',
      `• Case ID: ${rcaCase.caseId}`,
      `• Fault Category: ${rcaCase.faultCategory}`,
      `• MAE Endpoint: POST ${maeEndpoint}`,
      `• Payload:\n${JSON.stringify(maeApiPayload, null, 2)}`,
      note ? `\n• Engineer Note: ${note}` : '',
      '',
      `Sent by: ${actor.displayName} (${actor.role})`,
    ]
      .filter(Boolean)
      .join('\n');

    const dispatch: MaeExecutionDispatch = {
      dispatchId,
      caseId: rcaCase.caseId,
      cellId: rcaCase.cellId,
      vendor: rcaCase.vendor,
      recipientEmail,
      ccEmails: ['noc-24x7@telco-intranet.local', 'ran-governance@telco-intranet.local'],
      subject,
      emailBody,
      maeEndpoint,
      maeApiPayload,
      status: 'EMAIL_SENT_PENDING_OP',
      sentBy: `${actor.displayName} (${actor.role})`,
      sentAt: new Date().toISOString(),
      executedBy: null,
      executedAt: null,
      maeResponseCode: null,
      maeResponseMessage: null,
    };

    rcaCase.maeDispatch = dispatch;

    recordAudit({
      actorUserId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      action: 'MAE_OPERATION_EMAIL_SENT',
      objectType: 'rca_case',
      objectId: rcaCase.caseId,
      outcome: 'ALLOWED',
      reason: `Sent MAE MML execution email (${dispatchId}) to Operation Team (${recipientEmail}) for ${rcaCase.cellId}.`,
    });

    res.json(rcaCase);
  });

  // Operation Team executes MAE API to apply MML value change in MAE
  app.post(
    '/api/v1/rca/cases/:caseId/execute-mae',
    requirePermission('rca:dispatch_ticket'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const { caseId } = req.params;
      const rcaCase = state.rcaCases.find((c) => c.caseId === caseId);
      if (!rcaCase) {
        res.status(404).json({ code: 'NOT_FOUND', message: `RCA Case "${caseId}" not found.` });
        return;
      }

      if (!rcaCase.maeDispatch) {
        res.status(400).json({
          code: 'OPERATION_EMAIL_REQUIRED',
          message: 'Please send the Operation Team email first before executing the MAE MML API.',
        });
        return;
      }

      if (rcaCase.shortTermAction.prohibitRfTuning) {
        res.status(400).json({
          code: 'HARDWARE_GUARDRAIL_LOCKED',
          message: 'Blocked by SOP Safety Guardrail: RF tuning MML cannot be executed on MAE while VSWR/RTWP alarm is active.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const cmdCount = rcaCase.maeDispatch.maeApiPayload.mmlCommands.length;
      rcaCase.maeDispatch.status = 'MAE_EXECUTED';
      rcaCase.maeDispatch.executedBy = `${actor.displayName} (${actor.role})`;
      rcaCase.maeDispatch.executedAt = nowIso;
      rcaCase.maeDispatch.maeResponseCode = '200 OK (MAE_COMMITTED)';
      rcaCase.maeDispatch.maeResponseMessage = `Executed ${cmdCount} MML command(s) on ${rcaCase.vendor} MAE for NE ${rcaCase.cellId}. Parameter value updated successfully.`;
      rcaCase.status = 'DISPATCHED';
      rcaCase.decidedAt = nowIso;

      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'MAE_MML_API_EXECUTED',
        objectType: 'mae_api',
        objectId: rcaCase.maeDispatch.dispatchId,
        outcome: 'ALLOWED',
        reason: `Operation Team (${actor.displayName}) executed MAE API (${cmdCount} MML commands) for ${rcaCase.cellId}.`,
      });

      res.json(rcaCase);
    }
  );

  // ===========================================================================
  // SCREEN 3: DATA OPERATIONS & SCHEMA MAPPING
  // ===========================================================================
  app.get('/api/v1/ingestion/jobs', requirePermission('dataops:read'), (req, res) => {
    const statusFilter = String(req.query.status || 'ALL').toUpperCase();
    const filteredJobs =
      statusFilter === 'ALL' ? state.jobs : state.jobs.filter((j) => j.status === statusFilter);

    const payload: IngestionOpsResponse = {
      meta: getFreshnessMeta(),
      checkpoints: state.checkpoints,
      jobs: filteredJobs,
      quarantine: state.quarantine,
      mappings: state.mappings,
    };
    res.json(payload);
  });

  app.post(
    '/api/v1/ingestion/jobs/:jobId/retry',
    requirePermission('dataops:retry_reprocess'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const { jobId } = req.params;
      const job = state.jobs.find((j) => j.jobId === jobId);
      if (!job) {
        res.status(404).json({ code: 'NOT_FOUND', message: `Ingestion job "${jobId}" not found.` });
        return;
      }

      const mappingForSource = state.mappings.find(
        (m) => m.sourceId === job.sourceId && m.driftDetected
      );
      job.retryCount += 1;
      job.finishedAt = new Date().toISOString();

      if (mappingForSource && mappingForSource.status !== 'ACTIVE') {
        job.status = 'FAILED';
        job.errorSummary =
          'Retry held safely: Mapping v2.0.0-draft is not yet peer-approved and published. Checkpoint unchanged.';
        recordAudit({
          actorUserId: actor.userId,
          actorName: actor.displayName,
          actorRole: actor.role,
          action: 'INGESTION_JOB_RETRY_HELD',
          objectType: 'ingestion_job',
          objectId: job.jobId,
          outcome: 'ALLOWED',
          reason: 'Idempotent retry blocked by unresolved schema drift; watermark preserved.',
        });
        res.json({
          job,
          checkpointAdvanced: false,
          message:
            'Idempotent retry executed: 0 duplicate rows created. Schema mapping v2.0.0-draft must be tested & peer-published before watermark can advance.',
        });
        return;
      }

      job.status = 'SUCCESS';
      job.rowsAccepted = job.rowsRead;
      job.rowsDeduplicated += 12;
      job.rowsQuarantined = 0;
      job.errorSummary = null;

      const cp = state.checkpoints.find((c) => c.sourceId === job.sourceId);
      if (cp) {
        cp.lastSuccessfulPeriodEnd = job.windowEnd;
        cp.lastSuccessJobId = job.jobId;
        cp.sourceLagMinutes = 8;
        cp.status = 'SYNCED';
      }

      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'INGESTION_JOB_RETRY_SUCCESS',
        objectType: 'ingestion_job',
        objectId: job.jobId,
        outcome: 'ALLOWED',
        reason: `Idempotent upsert completed (${job.rowsDeduplicated} overlap keys deduplicated). Watermark advanced to ${job.windowEnd}.`,
      });

      res.json({
        job,
        checkpointAdvanced: true,
        message: `Batch ${job.jobId} succeeded with idempotent upsert (0 duplicates). Checkpoint advanced safely.`,
      });
    }
  );

  app.post(
    '/api/v1/ingestion/quarantine/:quarantineId/reprocess',
    requirePermission('dataops:retry_reprocess'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const { quarantineId } = req.params;
      const rec = state.quarantine.find((q) => q.quarantineId === quarantineId);
      if (!rec) {
        res.status(404).json({ code: 'NOT_FOUND', message: `Quarantine record "${quarantineId}" not found.` });
        return;
      }

      if (rec.reasonCode === 'SCHEMA_DRIFT') {
        const zteMap = state.mappings.find((m) => m.sourceId === rec.sourceId);
        if (zteMap && zteMap.status !== 'ACTIVE') {
          res.status(400).json({
            code: 'MAPPING_NOT_ACTIVE',
            message:
              'Cannot reprocess SCHEMA_DRIFT row until Mapping v2.0.0-draft is tested and peer-published (SoD).',
          });
          return;
        }
      }

      rec.reprocessed = true;
      rec.reprocessedAt = new Date().toISOString();

      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'QUARANTINE_REPROCESSED',
        objectType: 'quarantine_record',
        objectId: rec.quarantineId,
        outcome: 'ALLOWED',
        reason: `Reconciled ${rec.reasonCode} for ${rec.cellIdHint} into canonical cell_kpi_hourly via idempotent upsert.`,
      });

      res.json({ record: rec, message: `Quarantine record ${rec.quarantineId} validated and merged.` });
    }
  );

  app.post('/api/v1/mappings/:mappingId/test', requirePermission('mapping:test'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const { mappingId } = req.params;
    const mapping = state.mappings.find((m) => m.mappingId === mappingId);
    if (!mapping) {
      res.status(404).json({ code: 'NOT_FOUND', message: `Mapping "${mappingId}" not found.` });
      return;
    }

    mapping.status = mapping.status === 'ACTIVE' ? 'ACTIVE' : 'TESTED';
    mapping.lastTestSummary = {
      testedAt: new Date().toISOString(),
      sampleRows: 500,
      passedRows: 500,
      driftWarnings: mapping.driftDetected
        ? ['Mapped renamed upstream field NR_PRB_DL_USED_V2 -> prb_used_sum successfully (0 null denominators).']
        : ['Schema 100% aligned with canonical table.'],
      compatible: true,
    };

    recordAudit({
      actorUserId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      action: 'MAPPING_DRY_RUN_TEST',
      objectType: 'schema_mapping',
      objectId: mapping.mappingId,
      outcome: 'ALLOWED',
      reason: 'Dry-run validation passed 500/500 synthetic sample rows.',
    });

    res.json(mapping);
  });

  app.post(
    '/api/v1/mappings/:mappingId/publish',
    requirePermission('mapping:publish'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const { mappingId } = req.params;
      const mapping = state.mappings.find((m) => m.mappingId === mappingId);
      if (!mapping) {
        res.status(404).json({ code: 'NOT_FOUND', message: `Mapping "${mappingId}" not found.` });
        return;
      }

      if (mapping.status === 'DRAFT') {
        res.status(400).json({
          code: 'TEST_REQUIRED',
          message: 'Run Dry-Run Mapping Test before requesting publish approval.',
        });
        return;
      }

      if (mapping.createdBy === actor.userId) {
        recordAudit({
          actorUserId: actor.userId,
          actorName: actor.displayName,
          actorRole: actor.role,
          action: 'MAPPING_SELF_PUBLISH_ATTEMPT',
          objectType: 'schema_mapping',
          objectId: mapping.mappingId,
          outcome: 'SOD_BLOCKED',
          reason: 'Segregation of Duties violation: Author cannot publish their own schema mapping.',
        });
        res.status(403).json({
          code: 'SOD_SELF_PUBLISH_BLOCKED',
          message:
            'Segregation of Duties (SoD): Data Engineer who authored this mapping cannot publish it. Switch to Approver (Pranee W.) to publish.',
        });
        return;
      }

      mapping.status = 'ACTIVE';
      mapping.driftDetected = false;
      mapping.driftSummary = null;
      mapping.approvedBy = actor.userId;
      mapping.approvedByName = `${actor.displayName} (${actor.role})`;
      mapping.publishedAt = new Date().toISOString();
      mapping.columnMappings = mapping.columnMappings.map((c) => ({ ...c, status: 'OK' }));

      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'MAPPING_PUBLISHED',
        objectType: 'schema_mapping',
        objectId: mapping.mappingId,
        outcome: 'ALLOWED',
        reason: `Peer-approved and published mapping ${mapping.mappingVersion} for ${mapping.sourceName}.`,
      });

      res.json(mapping);
    }
  );

  // ===========================================================================
  // SCREEN 4: SITE LOCATION MASTER MANAGEMENT (Table: v_slims_pws_radio)
  // ===========================================================================
  app.get('/api/v1/site-locations', requirePermission('site_location:read'), (req, res) => {
    const regionFilter = String(req.query.region || 'ALL').trim();
    const provinceFilter = String(req.query.province || 'ALL').trim();
    const systemFilter = String(req.query.system || 'ALL').trim();
    const statusFilter = String(req.query.status || 'ALL').trim();
    const search = String(req.query.search || '').trim().toLowerCase();

    const filtered = state.siteLocations.filter((row) => {
      if (regionFilter !== 'ALL' && row.REGION !== regionFilter) return false;
      if (provinceFilter !== 'ALL' && row.PROVINCE !== provinceFilter) return false;
      if (systemFilter !== 'ALL' && row.SYSTEM !== systemFilter) return false;
      if (statusFilter !== 'ALL' && row.STATUS !== statusFilter) return false;
      if (search) {
        const hay = [
          row.LOCATION_ID,
          row.LOCATION_CODE,
          row.LOCATION_NAME_TH,
          row.LOCATION_NAME_EN,
          String(row.LATITUDE_WGS84),
          String(row.LONGITUDE_WGS84),
          `${row.LATITUDE_WGS84},${row.LONGITUDE_WGS84}`,
          row.SITE_CODE,
          row.SITE_NAME_TH,
          row.SITE_NAME_EN,
          row.TUMBOL,
          row.AMPHUR,
          row.PROVINCE,
          row.MC_ZONE,
          row.BRAND,
          row.MODEL,
          row.updatedBy,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const sortedRecords = [...filtered].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const latest = [...state.siteLocations].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    )[0];

    const returnAll = String(req.query.all || 'false').toLowerCase() === 'true';
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(500, Math.max(10, parseInt(String(req.query.pageSize || '50'), 10) || 50));
    const total = sortedRecords.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const pagedRecords = returnAll
      ? sortedRecords
      : sortedRecords.slice((page - 1) * pageSize, page * pageSize);

    const payload: SiteLocationDirectoryResponse = {
      meta: getFreshnessMeta(),
      tableName: 'v_slims_pws_radio',
      columns: [...SLIMS_PWS_RADIO_COLUMNS],
      summary: {
        totalRecords: state.siteLocations.length,
        uniqueLocations: new Set(state.siteLocations.map((r) => r.LOCATION_ID)).size,
        uniqueSites: new Set(state.siteLocations.map((r) => r.SITE_CODE)).size,
        onServiceCount: state.siteLocations.filter(
          (r) => r.STATUS.toLowerCase() === 'on service'
        ).length,
        regionsCount: new Set(state.siteLocations.map((r) => r.REGION).filter(Boolean)).size,
        lastUpdatedAt: latest?.updatedAt ?? null,
        lastUpdatedBy: latest?.updatedBy ?? null,
      },
      filters: {
        regions: Array.from(new Set(state.siteLocations.map((r) => r.REGION).filter(Boolean))).sort(),
        provinces: Array.from(new Set(state.siteLocations.map((r) => r.PROVINCE).filter(Boolean))).sort(),
        systems: Array.from(new Set(state.siteLocations.map((r) => r.SYSTEM).filter(Boolean))).sort(),
        statuses: Array.from(new Set(state.siteLocations.map((r) => r.STATUS).filter(Boolean))).sort(),
      },
      records: pagedRecords,
      pagination: returnAll
        ? { page: 1, pageSize: total || 1, total, totalPages: 1 }
        : { page, pageSize, total, totalPages },
      uploadHistory: state.siteUploadHistory,
    };

    res.json(payload);
  });

  app.post(
    '/api/v1/site-locations/preview',
    requirePermission('site_location:manage'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const rawRows = Array.isArray(req.body?.rows)
        ? (req.body.rows as SiteLocationInputRow[])
        : [];
      if (rawRows.length === 0) {
        res.status(400).json({
          code: 'EMPTY_TEMPLATE',
          message: 'Please provide at least one row matching v_slims_pws_radio columns.',
        });
        return;
      }

      const existingMap = new Map(state.siteLocations.map((r) => [r.recordKey, r]));
      const seenInBatch = new Map<string, SiteLocationRecord>();
      const nowIso = new Date().toISOString();

      let insertCount = 0;
      let updateCount = 0;
      let invalidCount = 0;

      const validateRow = (row: SiteLocationInputRow): string | null => {
        const locId = String(row?.LOCATION_ID ?? '').trim();
        const siteCode = String(row?.SITE_CODE ?? '').trim();
        const system = String(row?.SYSTEM ?? '').trim();
        const missing: string[] = [];
        if (!locId) missing.push('LOCATION_ID');
        if (!siteCode) missing.push('SITE_CODE');
        if (!system) missing.push('SYSTEM');
        if (missing.length > 0) {
          return `Missing required key field(s): ${missing.join(', ')}`;
        }
        const latRaw = String(row?.LATITUDE_WGS84 ?? '').trim();
        if (latRaw !== '') {
          const lat = Number(latRaw);
          if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
            return `Invalid LATITUDE_WGS84 "${latRaw}" (must be -90 to 90)`;
          }
        }
        const lngRaw = String(row?.LONGITUDE_WGS84 ?? '').trim();
        if (lngRaw !== '') {
          const lng = Number(lngRaw);
          if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
            return `Invalid LONGITUDE_WGS84 "${lngRaw}" (must be -180 to 180)`;
          }
        }
        return null;
      };

      const previewRows: SiteLocationPreviewRow[] = rawRows.map((row, idx) => {
        const locId = String(row?.LOCATION_ID ?? '').trim();
        const siteCode = String(row?.SITE_CODE ?? '').trim();
        const system = String(row?.SYSTEM ?? '').trim();
        const validationError = validateRow(row);

        if (validationError) {
          invalidCount++;
          return {
            rowIndex: idx + 1,
            recordKey: `${locId}|${siteCode}|${system}`,
            action: 'INVALID',
            error: validationError,
            changedFields: [],
            row,
          };
        }

        const key = buildSiteLocationKey(locId, siteCode, system);
        const existing = seenInBatch.get(key) ?? existingMap.get(key);
        const normalized = normalizeSiteLocationRow(row, existing, actor, nowIso);
        seenInBatch.set(key, normalized);

        if (existing) {
          updateCount++;
          return {
            rowIndex: idx + 1,
            recordKey: key,
            action: 'UPDATE',
            changedFields: diffSiteLocationFields(existing, normalized),
            row,
          };
        }

        insertCount++;
        return {
          rowIndex: idx + 1,
          recordKey: key,
          action: 'INSERT',
          changedFields: [],
          row,
        };
      });

      const payload: SiteLocationPreviewResponse = {
        totalRows: rawRows.length,
        insertCount,
        updateCount,
        invalidCount,
        rows: previewRows,
      };
      res.json(payload);
    }
  );

  app.post(
    '/api/v1/site-locations/upsert',
    requirePermission('site_location:manage'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const rawRows = Array.isArray(req.body?.rows)
        ? (req.body.rows as SiteLocationInputRow[])
        : [];
      const fileName =
        typeof req.body?.fileName === 'string' && req.body.fileName.trim()
          ? req.body.fileName.trim()
          : 'v_slims_pws_radio_upload.csv';
      const sourceType = (
        ['TEMPLATE_UPLOAD', 'EXCEL_PASTE', 'MANUAL_ENTRY'].includes(String(req.body?.sourceType))
          ? String(req.body.sourceType)
          : 'TEMPLATE_UPLOAD'
      ) as SiteLocationUploadBatch['sourceType'];

      if (rawRows.length === 0) {
        res.status(400).json({
          code: 'EMPTY_TEMPLATE',
          message: 'At least one valid site location row is required to upsert.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const indexMap = new Map(state.siteLocations.map((r, i) => [r.recordKey, i]));
      let insertedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const affected: SiteLocationRecord[] = [];

      for (const row of rawRows) {
        const locId = String(row?.LOCATION_ID ?? '').trim();
        const siteCode = String(row?.SITE_CODE ?? '').trim();
        const system = String(row?.SYSTEM ?? '').trim();
        const latRaw = String(row?.LATITUDE_WGS84 ?? '').trim();
        const lngRaw = String(row?.LONGITUDE_WGS84 ?? '').trim();
        const latBad =
          latRaw !== '' && (!Number.isFinite(Number(latRaw)) || Number(latRaw) < -90 || Number(latRaw) > 90);
        const lngBad =
          lngRaw !== '' && (!Number.isFinite(Number(lngRaw)) || Number(lngRaw) < -180 || Number(lngRaw) > 180);

        if (!locId || !siteCode || !system || latBad || lngBad) {
          skippedCount++;
          continue;
        }

        const key = buildSiteLocationKey(locId, siteCode, system);
        const existingIdx = indexMap.get(key);
        const existing = existingIdx !== undefined ? state.siteLocations[existingIdx] : undefined;
        const normalized = normalizeSiteLocationRow(row, existing, actor, nowIso);

        if (existingIdx !== undefined) {
          state.siteLocations[existingIdx] = normalized;
          updatedCount++;
        } else {
          state.siteLocations.push(normalized);
          indexMap.set(key, state.siteLocations.length - 1);
          insertedCount++;
        }
        if (affected.length < 200) {
          affected.push(normalized);
        }
      }

      const batch: SiteLocationUploadBatch = {
        batchId: `SLIMS-${nowIso.slice(0, 10).replace(/-/g, '')}-${String(
          Math.floor(100 + Math.random() * 899)
        )}`,
        fileName,
        sourceType,
        totalRows: rawRows.length,
        insertedCount,
        updatedCount,
        skippedCount,
        uploadedBy: `${actor.displayName} (${actor.role})`,
        uploadedByUserId: actor.userId,
        uploadedByRole: actor.role,
        uploadedAt: nowIso,
      };
      state.siteUploadHistory.unshift(batch);

      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'SITE_LOCATION_UPSERT',
        objectType: 'v_slims_pws_radio',
        objectId: batch.batchId,
        outcome: 'ALLOWED',
        reason: `Upserted v_slims_pws_radio via ${sourceType} (${fileName}): ${insertedCount} inserted, ${updatedCount} updated, ${skippedCount} skipped.`,
      });

      const payload: SiteLocationUpsertResponse = {
        batch,
        insertedCount,
        updatedCount,
        skippedCount,
        recordsAffected: affected,
      };
      res.status(200).json(payload);
    }
  );

  app.delete(
    '/api/v1/site-locations/:recordKey',
    requirePermission('site_location:manage'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const recordKey = decodeURIComponent(req.params.recordKey);
      const idx = state.siteLocations.findIndex((r) => r.recordKey === recordKey);
      if (idx === -1) {
        res.status(404).json({
          code: 'NOT_FOUND',
          message: `Site location record "${recordKey}" not found.`,
        });
        return;
      }

      const [removed] = state.siteLocations.splice(idx, 1);
      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'SITE_LOCATION_DELETED',
        objectType: 'v_slims_pws_radio',
        objectId: removed.recordKey,
        outcome: 'ALLOWED',
        reason: `Deleted site ${removed.SITE_CODE} (${removed.SYSTEM}) at Location ID ${removed.LOCATION_ID}.`,
      });

      res.json({ deleted: removed });
    }
  );

  // ===========================================================================
  // SCREEN 5: USER & ROLE MANAGEMENT (RBAC ADMIN & AUDIT)
  // ===========================================================================
  app.get('/api/v1/admin/users', requirePermission('admin:users_read'), (_req, res) => {
    const payload: RbacAdminResponse = {
      meta: getFreshnessMeta(),
      users: state.users,
      permissionMatrix: state.rolePermissions,
      allPermissions: ALL_PERMISSIONS,
      auditLogs: state.auditLogs,
    };
    res.json(payload);
  });

  app.post('/api/v1/admin/users', requirePermission('admin:users_manage'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
    const rawUsername =
      typeof req.body?.username === 'string' && req.body.username.trim()
        ? req.body.username.trim().toLowerCase()
        : email.split('@')[0]?.replace(/[^a-z0-9._-]/g, '') || '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role = String(req.body?.role || '') as RbacRole;
    const department = typeof req.body?.department === 'string' ? req.body.department.trim() : '';
    const authProvider = (
      ['SSO_AD', 'LDAP', 'LOCAL'].includes(String(req.body?.authProvider))
        ? String(req.body.authProvider)
        : 'SSO_AD'
    ) as AppUser['authProvider'];
    const isTestAccount = Boolean(req.body?.isTestAccount);

    if (
      !email.includes('@') ||
      rawUsername.length < 2 ||
      displayName.length < 2 ||
      !state.rolePermissions[role] ||
      department.length < 2
    ) {
      res.status(400).json({
        code: 'INVALID_USER_PAYLOAD',
        message: 'Provide valid username, email, displayName, RBAC role, and department.',
      });
      return;
    }

    if (!isTestAccount && password.length < 4) {
      res.status(400).json({
        code: 'PASSWORD_REQUIRED',
        message: 'กรุณาระบุ Password อย่างน้อย 4 ตัวอักษรสำหรับบัญชี Production (สำหรับ Test Account ไม่ต้องระบุ Password)',
      });
      return;
    }

    if (state.users.some((u) => u.email === email)) {
      res.status(409).json({ code: 'DUPLICATE_EMAIL', message: 'A user with this email already exists.' });
      return;
    }
    if (state.users.some((u) => u.username.toLowerCase() === rawUsername)) {
      res.status(409).json({ code: 'DUPLICATE_USERNAME', message: `Username "${rawUsername}" already exists.` });
      return;
    }

    const newUser: AppUser = {
      userId: `${isTestAccount ? 'test' : 'usr'}-${role.toLowerCase()}-${Date.now().toString().slice(-4)}`,
      username: rawUsername,
      email,
      displayName,
      role,
      department,
      authProvider,
      isEnabled: true,
      isTestAccount,
      passwordRequired: !isTestAccount,
      lastLoginAt: new Date().toISOString(),
    };

    state.users.push(newUser);
    if (!isTestAccount) {
      state.passwordHashes.set(newUser.userId, hashPassword(password));
    }

    recordAudit({
      actorUserId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      action: 'USER_PROVISIONED',
      objectType: 'app_user',
      objectId: newUser.userId,
      outcome: 'ALLOWED',
      reason: `Provisioned ${newUser.displayName} (@${newUser.username}, ${isTestAccount ? 'TEST passwordless' : 'PROD'}) with role ${newUser.role}.`,
    });

    res.status(201).json(newUser);
  });

  app.patch(
    '/api/v1/admin/users/:userId',
    requirePermission('admin:users_manage'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const { userId } = req.params;
      const target = state.users.find((u) => u.userId === userId);
      if (!target) {
        res.status(404).json({ code: 'NOT_FOUND', message: `User "${userId}" not found.` });
        return;
      }

      if (typeof req.body?.username === 'string' && req.body.username.trim().length >= 2) {
        const nextUsername = req.body.username.trim().toLowerCase();
        if (state.users.some((u) => u.userId !== userId && u.username.toLowerCase() === nextUsername)) {
          res.status(409).json({
            code: 'DUPLICATE_USERNAME',
            message: `Username "${nextUsername}" is already in use.`,
          });
          return;
        }
        target.username = nextUsername;
      }
      if (typeof req.body?.displayName === 'string' && req.body.displayName.trim().length >= 2) {
        target.displayName = req.body.displayName.trim();
      }
      if (typeof req.body?.email === 'string' && req.body.email.includes('@')) {
        const nextEmail = req.body.email.trim().toLowerCase();
        if (state.users.some((u) => u.userId !== userId && u.email === nextEmail)) {
          res.status(409).json({ code: 'DUPLICATE_EMAIL', message: 'Email is already assigned to another user.' });
          return;
        }
        target.email = nextEmail;
      }
      if (typeof req.body?.department === 'string' && req.body.department.trim().length >= 2) {
        target.department = req.body.department.trim();
      }
      if (['SSO_AD', 'LDAP', 'LOCAL'].includes(String(req.body?.authProvider))) {
        target.authProvider = req.body.authProvider as AppUser['authProvider'];
      }
      if (typeof req.body?.isTestAccount === 'boolean') {
        target.isTestAccount = req.body.isTestAccount;
        target.passwordRequired = !req.body.isTestAccount;
        if (req.body.isTestAccount) {
          state.passwordHashes.delete(target.userId);
        }
      }
      const nextRole =
        typeof req.body?.role === 'string' && state.rolePermissions[req.body.role as RbacRole]
          ? (req.body.role as RbacRole)
          : target.role;
      const nextEnabled =
        typeof req.body?.isEnabled === 'boolean' ? req.body.isEnabled : target.isEnabled;

      const activeProdAdmins = state.users.filter(
        (u) => u.role === 'ADMINISTRATOR' && u.isEnabled && !u.isTestAccount
      );
      if (
        target.role === 'ADMINISTRATOR' &&
        !target.isTestAccount &&
        activeProdAdmins.length <= 1 &&
        (nextRole !== 'ADMINISTRATOR' || !nextEnabled)
      ) {
        res.status(400).json({
          code: 'LAST_ADMIN_PROTECTED',
          message:
            'ไม่สามารถเปลี่ยน Role หรือปิดการใช้งาน Administrator คนสุดท้ายได้ — หากต้องการทดสอบ Role อื่นชั่วคราว ให้ใช้เมนู Admin Mode -> Test Mode -> Switch User แทนครับ',
        });
        return;
      }

      target.isEnabled = nextEnabled;
      target.role = nextRole;

      let passwordUpdated = false;
      if (!target.isTestAccount && typeof req.body?.password === 'string' && req.body.password.length > 0) {
        if (req.body.password.length < 4) {
          res.status(400).json({
            code: 'WEAK_PASSWORD',
            message: 'Password ต้องมีอย่างน้อย 4 ตัวอักษร',
          });
          return;
        }
        state.passwordHashes.set(target.userId, hashPassword(req.body.password));
        passwordUpdated = true;
      } else if (!target.isTestAccount && !state.passwordHashes.has(target.userId)) {
        // Ensure promoted PROD user always has a password set
        state.passwordHashes.set(target.userId, hashPassword('ran1234'));
      }

      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: target.isEnabled ? 'USER_UPDATED' : 'USER_DISABLED',
        objectType: 'app_user',
        objectId: target.userId,
        outcome: 'ALLOWED',
        reason: `Updated ${target.displayName} (@${target.username}, role=${target.role}, enabled=${target.isEnabled}${passwordUpdated ? ', password_reset=true' : ''}).`,
      });

      res.json(target);
    }
  );

  app.delete(
    '/api/v1/admin/users/:userId',
    requirePermission('admin:users_manage'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const { userId } = req.params;
      if (userId === actor.userId) {
        res.status(400).json({
          code: 'SELF_DELETE_BLOCKED',
          message: 'You cannot delete your own active account.',
        });
        return;
      }
      const idx = state.users.findIndex((u) => u.userId === userId);
      if (idx === -1) {
        res.status(404).json({ code: 'NOT_FOUND', message: `User "${userId}" not found.` });
        return;
      }
      const target = state.users[idx];
      const activeAdmins = state.users.filter(
        (u) => u.role === 'ADMINISTRATOR' && u.isEnabled && !u.isTestAccount
      );
      if (
        target.role === 'ADMINISTRATOR' &&
        !target.isTestAccount &&
        activeAdmins.length <= 1
      ) {
        res.status(400).json({
          code: 'LAST_ADMIN_PROTECTED',
          message: 'Cannot delete the last enabled production Administrator account.',
        });
        return;
      }

      state.users.splice(idx, 1);
      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'USER_DELETED',
        objectType: 'app_user',
        objectId: target.userId,
        outcome: 'ALLOWED',
        reason: `Deleted user "${target.displayName}" (${target.role}).`,
      });

      res.json({ deleted: target });
    }
  );

  app.put(
    '/api/v1/admin/roles/:role/permissions',
    requirePermission('admin:roles_manage'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const role = String(req.params.role || '') as RbacRole;
      if (!state.rolePermissions[role]) {
        res.status(404).json({ code: 'INVALID_ROLE', message: `RBAC role "${role}" does not exist.` });
        return;
      }

      const validPermSet = new Set(ALL_PERMISSIONS.map((p) => p.code));
      const requested = Array.isArray(req.body?.permissions)
        ? Array.from(
            new Set<PermissionCode>(
              req.body.permissions
                .map(String)
                .filter((code: string): code is PermissionCode =>
                  validPermSet.has(code as PermissionCode)
                )
            )
          )
        : [];

      // Safety lock: prevent Administrator from stripping own core IAM permissions
      if (role === 'ADMINISTRATOR') {
        const mandatory: PermissionCode[] = [
          'admin:users_read',
          'admin:users_manage',
          'admin:roles_manage',
          'admin:mode_manage',
        ];
        for (const m of mandatory) {
          if (!requested.includes(m)) requested.push(m);
        }
      }

      state.rolePermissions[role] = requested;
      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'ROLE_PERMISSIONS_UPDATED',
        objectType: 'role_permission',
        objectId: role,
        outcome: 'ALLOWED',
        reason: `Updated ${role} permission matrix (${requested.length} permissions active).`,
      });

      res.json({
        role,
        permissions: state.rolePermissions[role],
        permissionMatrix: state.rolePermissions,
      });
    }
  );

  app.post(
    '/api/v1/admin/roles/reset',
    requirePermission('admin:roles_manage'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      state.rolePermissions = cloneRolePermissionMatrix();
      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'ROLE_PERMISSIONS_RESET',
        objectType: 'role_permission',
        objectId: 'ALL_ROLES',
        outcome: 'ALLOWED',
        reason: 'Restored default Blueprint Section 10.1 RBAC Permission Matrix.',
      });
      res.json({ permissionMatrix: state.rolePermissions });
    }
  );

  // ===========================================================================
  // SCREEN 6: ADMIN MODE (LIVE vs TEST MODE + TEST USER IMPERSONATION)
  // ===========================================================================
  function buildAdminModeResponse(): AdminModeStateResponse {
    return {
      mode: state.adminMode.mode,
      updatedAt: state.adminMode.updatedAt,
      updatedBy: state.adminMode.updatedBy,
      impersonatedUserId: state.adminMode.impersonatedUserId,
      testUsers: state.users.filter((u) => Boolean(u.isTestAccount)),
      modeHistory: state.adminMode.modeHistory,
    };
  }

  app.get('/api/v1/admin/mode', requireRealAdmin, (_req, res) => {
    res.json(buildAdminModeResponse());
  });

  app.put('/api/v1/admin/mode', requireRealAdmin, (req: AuthenticatedRequest, res) => {
    const admin = req.actor!;
    const nextMode = String(req.body?.mode || '').toUpperCase() as AppMode;
    if (nextMode !== 'LIVE' && nextMode !== 'TEST') {
      res.status(400).json({
        code: 'INVALID_MODE',
        message: 'Mode must be either "LIVE" or "TEST".',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    state.adminMode.mode = nextMode;
    state.adminMode.updatedAt = nowIso;
    state.adminMode.updatedBy = `${admin.displayName} (${admin.role})`;

    if (nextMode === 'LIVE') {
      state.adminMode.impersonatedUserId = null;
    }

    state.adminMode.modeHistory.unshift({
      eventId: `MODE-${Date.now().toString().slice(-6)}`,
      timestamp: nowIso,
      adminUserId: admin.userId,
      adminName: admin.displayName,
      action: nextMode === 'TEST' ? 'SWITCH_TO_TEST_MODE' : 'SWITCH_TO_LIVE_MODE',
      targetUserId: null,
      targetDisplayName: null,
      targetRole: null,
    });
    if (state.adminMode.modeHistory.length > 50) state.adminMode.modeHistory.length = 50;

    recordAudit({
      actorUserId: admin.userId,
      actorName: admin.displayName,
      actorRole: admin.role,
      action: nextMode === 'TEST' ? 'ADMIN_MODE_TEST_ENABLED' : 'ADMIN_MODE_LIVE_ENABLED',
      objectType: 'admin_mode',
      objectId: nextMode,
      outcome: 'ALLOWED',
      reason:
        nextMode === 'TEST'
          ? 'Administrator switched environment to TEST MODE (Test User Switcher enabled).'
          : 'Administrator returned environment to LIVE MODE (Impersonation cleared).',
    });

    res.json(buildAdminModeResponse());
  });

  app.post('/api/v1/admin/impersonate', requireRealAdmin, (req: AuthenticatedRequest, res) => {
    const admin = req.actor!;
    const targetUserId =
      req.body?.targetUserId === null || req.body?.targetUserId === ''
        ? null
        : String(req.body?.targetUserId);

    const nowIso = new Date().toISOString();

    if (targetUserId === null) {
      const prevId = state.adminMode.impersonatedUserId;
      const prevUser = state.users.find((u) => u.userId === prevId) ?? null;
      state.adminMode.impersonatedUserId = null;
      state.adminMode.updatedAt = nowIso;
      state.adminMode.updatedBy = `${admin.displayName} (${admin.role})`;

      state.adminMode.modeHistory.unshift({
        eventId: `IMP-${Date.now().toString().slice(-6)}`,
        timestamp: nowIso,
        adminUserId: admin.userId,
        adminName: admin.displayName,
        action: 'IMPERSONATE_STOP',
        targetUserId: prevUser?.userId ?? null,
        targetDisplayName: prevUser?.displayName ?? null,
        targetRole: prevUser?.role ?? null,
      });

      recordAudit({
        actorUserId: admin.userId,
        actorName: admin.displayName,
        actorRole: admin.role,
        action: 'ADMIN_IMPERSONATE_STOP',
        objectType: 'app_user',
        objectId: admin.userId,
        outcome: 'ALLOWED',
        reason: `Administrator switched back from "${prevUser?.displayName ?? 'Test User'}" to real Admin account.`,
      });

      res.json(buildAdminModeResponse());
      return;
    }

    if (state.adminMode.mode !== 'TEST') {
      res.status(400).json({
        code: 'TEST_MODE_REQUIRED',
        message: 'Switch to TEST MODE first before impersonating a Test User.',
      });
      return;
    }

    const target = state.users.find((u) => u.userId === targetUserId);
    if (!target) {
      res.status(404).json({ code: 'USER_NOT_FOUND', message: `Test user "${targetUserId}" not found.` });
      return;
    }

    state.adminMode.impersonatedUserId = target.userId;
    state.adminMode.updatedAt = nowIso;
    state.adminMode.updatedBy = `${admin.displayName} (${admin.role})`;

    state.adminMode.modeHistory.unshift({
      eventId: `IMP-${Date.now().toString().slice(-6)}`,
      timestamp: nowIso,
      adminUserId: admin.userId,
      adminName: admin.displayName,
      action: 'IMPERSONATE_START',
      targetUserId: target.userId,
      targetDisplayName: target.displayName,
      targetRole: target.role,
    });
    if (state.adminMode.modeHistory.length > 50) state.adminMode.modeHistory.length = 50;

    recordAudit({
      actorUserId: admin.userId,
      actorName: admin.displayName,
      actorRole: admin.role,
      action: 'ADMIN_IMPERSONATE_START',
      objectType: 'app_user',
      objectId: target.userId,
      outcome: 'ALLOWED',
      reason: `Administrator switched to test user "${target.displayName}" (${target.role}) in TEST MODE.`,
    });

    res.json(buildAdminModeResponse());
  });

  // ===========================================================================
  // POLYGON MANAGEMENT, DYNAMIC ATTRIBUTE HEADERS & SPATIAL MASTER MAPPING
  // ===========================================================================
  function buildPolygonDirectory(): PolygonDirectoryResponse {
    const layerCounts: Record<string, number> = {};
    let activePolygons = 0;
    let inactivePolygons = 0;
    for (const p of state.managedPolygons) {
      layerCounts[p.layerGroup] = (layerCounts[p.layerGroup] || 0) + 1;
      if (p.isActive) activePolygons += 1;
      else inactivePolygons += 1;
    }
    return {
      polygons: state.managedPolygons,
      fieldHeaders: state.polygonFieldHeaders,
      masterSiteFields: state.masterSiteFields,
      uploadVersions: state.polygonUploadVersions.map((v) => ({
        ...v,
        geojsonFeatureCollection: { type: 'FeatureCollection' as const, features: [] },
      })),
      summary: {
        totalPolygons: state.managedPolygons.length,
        activePolygons,
        inactivePolygons,
        layerCounts,
      },
    };
  }

  app.post('/api/v1/polygons/import', requirePermission('serving_cell:manage'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;

    const body = req.body as {
      fileName?: string;
      format?: string;
      textContent?: string;
      contentBase64?: string;
      dbfBase64?: string;
      midTextContent?: string;
      layerGroup?: PolygonLayerGroup;
      tableName?: string;
      bufferMeters?: number;
      skipDirectory?: boolean;
    };

    const fileName = (body.fileName || '').trim();
    if (!fileName) {
      res.status(400).json({ code: 'INVALID_FILE', message: 'กรุณาระบุชื่อไฟล์ที่อัปโหลด' });
      return;
    }

    try {
      const parsed = parsePolygonUpload({
        fileName,
        format: body.format,
        textContent: body.textContent,
        contentBase64: body.contentBase64,
        dbfBase64: body.dbfBase64,
        midTextContent: body.midTextContent,
      });

      if (parsed.items.length === 0) {
        res.status(400).json({
          code: 'NO_POLYGONS_FOUND',
          message: `ไม่พบข้อมูล Polygon ในไฟล์ "${fileName}" (${parsed.format})`,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const versionNum = state.polygonUploadVersions.length + 1;
      const versionId = `VER-${String(versionNum).padStart(4, '0')}`;
      const versionLabel = `v${versionNum}`;
      const layerGroup = body.layerGroup || 'CUSTOM';
      const tableName =
        (body.tableName || '').trim() ||
        fileName.replace(/\.(geo)?json$|\.(shp|tab|mif|kml|wkt)$/i, '') ||
        layerGroup;
      const bufferMeters = Number.isFinite(Number(body.bufferMeters))
        ? Math.max(0, Number(body.bufferMeters))
        : 0;

      const createdPolygons: ManagedPolygon[] = [];
      for (let i = 0; i < Math.min(parsed.items.length, 1500); i++) {
        const item = parsed.items[i];
        for (const k of Object.keys(item.attributes)) {
          if (!state.polygonFieldHeaders.includes(k)) {
            state.polygonFieldHeaders.push(k);
          }
        }
        const poly: ManagedPolygon = {
          polygonId: `POLY-${Date.now().toString().slice(-6)}-${i + 1}`,
          name: item.name,
          layerGroup,
          tableName,
          isActive: true,
          bufferMeters,
          polygon: item.polygon,
          areaSqKm: computePolygonAreaSqKm(item.polygon),
          attributes: item.attributes,
          sourceType: 'GEOJSON_IMPORT',
          sourceFormat: parsed.format,
          uploadVersionId: versionId,
          updatedBy: `${actor.displayName} (${actor.role})`,
          updatedAt: nowIso,
        };
        state.managedPolygons.unshift(poly);
        createdPolygons.push(poly);
      }

      const versionEntry: PolygonUploadVersion = {
        versionId,
        versionLabel,
        fileName,
        sourceFormat: parsed.format,
        layerGroup,
        tableName,
        polygonCount: createdPolygons.length,
        uploadedBy: `${actor.displayName} (${actor.role})`,
        uploadedByUserId: actor.userId,
        uploadedByRole: actor.role,
        uploadedAt: nowIso,
        geojsonFeatureCollection: buildGeoJsonFeatureCollection(createdPolygons),
      };
      state.polygonUploadVersions.unshift(versionEntry);

      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'POLYGON_IMPORT_VERSION',
        objectType: 'polygon_upload_version',
        objectId: versionId,
        outcome: 'ALLOWED',
        reason: `Imported ${createdPolygons.length} polygons from "${fileName}" (${parsed.format}) as ${versionLabel} (stored as GeoJSON).`,
      });

      res.status(201).json(
        body.skipDirectory
          ? {
              version: {
                ...versionEntry,
                geojsonFeatureCollection: { type: 'FeatureCollection' as const, features: [] },
              },
              importedCount: createdPolygons.length,
            }
          : {
              version: {
                ...versionEntry,
                geojsonFeatureCollection: { type: 'FeatureCollection' as const, features: [] },
              },
              importedCount: createdPolygons.length,
              directory: buildPolygonDirectory(),
            }
      );
    } catch (err) {
      res.status(400).json({
        code: 'PARSE_ERROR',
        message: err instanceof Error ? err.message : 'ไม่สามารถแปลงไฟล์ Polygon ได้',
      });
    }
  });

  app.get('/api/v1/polygons/versions/:versionId/download', requirePermission('serving_cell:read'), (req, res) => {

    const ver = state.polygonUploadVersions.find((v) => v.versionId === req.params.versionId);
    if (!ver) {
      res.status(404).json({ code: 'VERSION_NOT_FOUND', message: `Version "${req.params.versionId}" not found.` });
      return;
    }

    const base = ver.fileName.replace(/\.[^.]+$/, '');
    const outFile = `${base}_${ver.versionLabel}.geojson`;
    res.setHeader('Content-Type', 'application/geo+json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(outFile)}"`);
    res.send(JSON.stringify(ver.geojsonFeatureCollection, null, 2));
  });

  app.get('/api/v1/polygons', requirePermission('serving_cell:read'), (_req, res) => {
    res.json(buildPolygonDirectory());
  });

  app.post('/api/v1/polygons', requirePermission('serving_cell:manage'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;

    const body = req.body as {
      name?: string;
      layerGroup?: PolygonLayerGroup;
      geometryType?: 'POLYGON' | 'LINE';
      isActive?: boolean;
      bufferMeters?: number;
      polygon?: LatLngPoint[];
      attributes?: Record<string, string>;
      sourceType?: 'DRAWN' | 'GEOJSON_IMPORT' | 'SEED';
    };

    const name = (body.name || '').trim();
    const polygon = Array.isArray(body.polygon) ? body.polygon : [];
    const geometryType = body.geometryType === 'LINE' ? 'LINE' : 'POLYGON';
    const minPts = geometryType === 'LINE' ? 2 : 3;
    if (!name) {
      res.status(400).json({ code: 'INVALID_INPUT', message: 'กรุณาระบุชื่อ Polygon / Line' });
      return;
    }
    if (polygon.length < minPts) {
      res.status(400).json({
        code: 'INVALID_POLYGON',
        message: `${geometryType === 'LINE' ? 'Line' : 'Polygon'} ต้องมีจุดพิกัดอย่างน้อย ${minPts} จุด`,
      });
      return;
    }

    const cleanAttrs: Record<string, string> = {};
    if (body.attributes && typeof body.attributes === 'object') {
      for (const [k, v] of Object.entries(body.attributes)) {
        const key = k.trim();
        if (!key) continue;
        cleanAttrs[key] = String(v ?? '').trim();
        if (!state.polygonFieldHeaders.includes(key)) {
          state.polygonFieldHeaders.push(key);
        }
      }
    }

    const nowIso = new Date().toISOString();
    const newPoly: ManagedPolygon = {
      polygonId: `POLY-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`,
      name,
      layerGroup: body.layerGroup || 'CUSTOM',
      geometryType,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
      bufferMeters: Number.isFinite(Number(body.bufferMeters)) ? Math.max(0, Number(body.bufferMeters)) : 0,
      polygon,
      areaSqKm: geometryType === 'LINE' ? 0 : computePolygonAreaSqKm(polygon),
      attributes: cleanAttrs,
      sourceType: body.sourceType || 'DRAWN',
      sourceFormat: 'DRAWN',
      geoJsonFeature: toGeoJsonPolygonFeature(polygon, { NAME: name, ...cleanAttrs }),
      updatedBy: `${actor.displayName} (${actor.role})`,
      updatedAt: nowIso,
    };

    state.managedPolygons.unshift(newPoly);

    recordAudit({
      actorUserId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      action: 'POLYGON_CREATE',
      objectType: 'managed_polygon',
      objectId: newPoly.polygonId,
      outcome: 'ALLOWED',
      reason: `Created polygon "${newPoly.name}" (${newPoly.layerGroup}, ${newPoly.polygon.length} vertices, buffer=${newPoly.bufferMeters}m).`,
    });

    res.status(201).json({
      polygon: newPoly,
      directory: buildPolygonDirectory(),
    });
  });

  app.patch('/api/v1/polygons/:polygonId', requirePermission('serving_cell:manage'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;

    const poly = state.managedPolygons.find((p) => p.polygonId === req.params.polygonId);
    if (!poly) {
      res.status(404).json({ code: 'NOT_FOUND', message: `Polygon "${req.params.polygonId}" not found.` });
      return;
    }

    const body = req.body as {
      name?: string;
      layerGroup?: PolygonLayerGroup;
      geometryType?: 'POLYGON' | 'LINE';
      isActive?: boolean;
      bufferMeters?: number;
      polygon?: LatLngPoint[];
      attributes?: Record<string, string>;
    };

    if (typeof body.name === 'string' && body.name.trim()) poly.name = body.name.trim();
    if (body.layerGroup) poly.layerGroup = body.layerGroup;
    if (body.geometryType === 'LINE' || body.geometryType === 'POLYGON') {
      poly.geometryType = body.geometryType;
    }
    if (typeof body.isActive === 'boolean') poly.isActive = body.isActive;
    if (body.bufferMeters !== undefined && Number.isFinite(Number(body.bufferMeters))) {
      poly.bufferMeters = Math.max(0, Number(body.bufferMeters));
    }
    if (Array.isArray(body.polygon)) {
      const minPts = poly.geometryType === 'LINE' ? 2 : 3;
      if (body.polygon.length < minPts) {
        res.status(400).json({
          code: 'INVALID_POLYGON',
          message: `${poly.geometryType === 'LINE' ? 'Line' : 'Polygon'} ต้องมีจุดพิกัดอย่างน้อย ${minPts} จุด`,
        });
        return;
      }
      poly.polygon = body.polygon;
      poly.areaSqKm = poly.geometryType === 'LINE' ? 0 : computePolygonAreaSqKm(body.polygon);
    }
    if (body.attributes && typeof body.attributes === 'object') {
      const nextAttrs: Record<string, string> = {};
      for (const [k, v] of Object.entries(body.attributes)) {
        const key = k.trim();
        if (!key) continue;
        nextAttrs[key] = String(v ?? '').trim();
        if (!state.polygonFieldHeaders.includes(key)) {
          state.polygonFieldHeaders.push(key);
        }
      }
      poly.attributes = nextAttrs;
    }

    poly.updatedBy = `${actor.displayName} (${actor.role})`;
    poly.updatedAt = new Date().toISOString();

    recordAudit({
      actorUserId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      action: 'POLYGON_UPDATE',
      objectType: 'managed_polygon',
      objectId: poly.polygonId,
      outcome: 'ALLOWED',
      reason: `Updated polygon "${poly.name}" (active=${poly.isActive}, buffer=${poly.bufferMeters}m, vertices=${poly.polygon.length}).`,
    });

    res.json({
      polygon: poly,
      directory: buildPolygonDirectory(),
    });
  });

  app.post('/api/v1/polygons/clear', requirePermission('serving_cell:manage'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const target = ((req.body as { layerGroup?: string })?.layerGroup || 'ALL').trim();
    const beforeCount = state.managedPolygons.length;
    if (target === 'ALL') {
      state.managedPolygons = [];
      state.polygonUploadVersions = [];
      state.polygonFieldHeaders = [...DEFAULT_POLYGON_FIELD_HEADERS];
    } else {
      state.managedPolygons = state.managedPolygons.filter(
        (p) => (p.tableName || p.layerGroup) !== target && p.layerGroup !== target
      );
    }
    const removedCount = beforeCount - state.managedPolygons.length;
    recordAudit({
      actorUserId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      action: 'POLYGON_CLEAR',
      objectType: 'managed_polygon',
      objectId: target,
      outcome: 'ALLOWED',
      reason: `Cleared ${removedCount} polygons from ${target}.`,
    });
    res.json(buildPolygonDirectory());
  });

  app.delete('/api/v1/polygons/:polygonId', requirePermission('serving_cell:manage'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;

    const idx = state.managedPolygons.findIndex((p) => p.polygonId === req.params.polygonId);
    if (idx < 0) {
      res.status(404).json({ code: 'NOT_FOUND', message: `Polygon "${req.params.polygonId}" not found.` });
      return;
    }
    const [removed] = state.managedPolygons.splice(idx, 1);

    recordAudit({
      actorUserId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      action: 'POLYGON_DELETE',
      objectType: 'managed_polygon',
      objectId: removed.polygonId,
      outcome: 'ALLOWED',
      reason: `Deleted polygon "${removed.name}".`,
    });

    res.json(buildPolygonDirectory());
  });

  app.post('/api/v1/polygons/fields', requirePermission('serving_cell:manage'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;

    const fieldName = typeof req.body?.fieldName === 'string' ? req.body.fieldName.trim().toUpperCase().replace(/\s+/g, '_') : '';
    const scope = (req.body?.scope as 'POLYGON' | 'MASTER' | 'BOTH') || 'BOTH';
    if (!fieldName) {
      res.status(400).json({ code: 'INVALID_FIELD', message: 'กรุณาระบุชื่อ Field Header' });
      return;
    }

    if ((scope === 'POLYGON' || scope === 'BOTH') && !state.polygonFieldHeaders.includes(fieldName)) {
      state.polygonFieldHeaders.push(fieldName);
    }
    if ((scope === 'MASTER' || scope === 'BOTH') && !state.masterSiteFields.includes(fieldName)) {
      state.masterSiteFields.push(fieldName);
    }

    recordAudit({
      actorUserId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      action: 'POLYGON_FIELD_REGISTER',
      objectType: 'polygon_schema',
      objectId: fieldName,
      outcome: 'ALLOWED',
      reason: `Added field "${fieldName}" to ${scope}.`,
    });

    res.json(buildPolygonDirectory());
  });

  app.post('/api/v1/polygons/spatial-map', requirePermission('serving_cell:read'), (req, res) => {

    const body = req.body as {
      polygonIds?: string[];
      targetScope?: 'SITES' | 'CELLS' | 'BOTH';
      bufferOverrideMeters?: number;
      fieldMappings?: PolygonFieldMappingRule[];
      includeInactive?: boolean;
      limit?: number;
    };

    const selectedPolygons = state.managedPolygons.filter((p) => {
      if (!body.includeInactive && !p.isActive) return false;
      if (Array.isArray(body.polygonIds) && body.polygonIds.length > 0) {
        return body.polygonIds.includes(p.polygonId);
      }
      return true;
    });

    const matches = runPolygonSpatialMapping({
      polygons: selectedPolygons,
      sites: state.siteLocations,
      cells: CELLS,
      targetScope: body.targetScope || 'BOTH',
      bufferOverrideMeters: body.bufferOverrideMeters,
      fieldMappings: Array.isArray(body.fieldMappings) ? body.fieldMappings : [],
      limit: body.limit || 2000,
    });

    const siteMatches = matches.filter((m) => m.targetType === 'SITE').length;
    const cellMatches = matches.filter((m) => m.targetType === 'CELL').length;

    res.json({
      matchedPolygons: selectedPolygons.length,
      siteMatches,
      cellMatches,
      totalMatches: matches.length,
      matches,
    });
  });

  app.post('/api/v1/polygons/apply-to-master', requirePermission('site_location:manage'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;

    const body = req.body as {
      polygonIds?: string[];
      bufferOverrideMeters?: number;
      fieldMappings?: PolygonFieldMappingRule[];
    };

    const fieldMappings = Array.isArray(body.fieldMappings) ? body.fieldMappings : [];
    if (fieldMappings.length === 0) {
      res.status(400).json({
        code: 'NO_FIELD_MAPPING',
        message: 'กรุณากำหนดอย่างน้อย 1 กฎการจับคู่ฟิลด์ (Polygon Field → Master Table Field)',
      });
      return;
    }

    const selectedPolygons = state.managedPolygons.filter((p) => {
      if (!p.isActive) return false;
      if (Array.isArray(body.polygonIds) && body.polygonIds.length > 0) {
        return body.polygonIds.includes(p.polygonId);
      }
      return true;
    });

    const matches = runPolygonSpatialMapping({
      polygons: selectedPolygons,
      sites: state.siteLocations,
      cells: CELLS,
      targetScope: 'SITES',
      bufferOverrideMeters: body.bufferOverrideMeters,
      fieldMappings,
      limit: state.siteLocations.length + 100,
    });

    // Register any new custom master fields
    for (const rule of fieldMappings) {
      const target = rule.targetField.trim();
      if (target && !state.masterSiteFields.includes(target)) {
        state.masterSiteFields.push(target);
      }
    }

    const siteMap = new Map<string, SiteLocationRecord>();
    for (const site of state.siteLocations) {
      siteMap.set(buildSiteLocationKey(site.LOCATION_ID, site.SITE_CODE, site.SYSTEM), site);
    }

    const nowIso = new Date().toISOString();
    let updatedSitesCount = 0;
    let updatedFieldCount = 0;

    for (const match of matches) {
      if (match.proposedUpdates.length === 0) continue;
      const site = siteMap.get(match.recordKey);
      if (!site) continue;

      let changed = false;
      for (const upd of match.proposedUpdates) {
        const tf = upd.targetField;
        if (tf in site && tf !== 'customFields') {
          const rec = site as unknown as Record<string, unknown>;
          if (typeof rec[tf] === 'string' && rec[tf] !== upd.newValue) {
            rec[tf] = upd.newValue;
            changed = true;
            updatedFieldCount += 1;
          }
        } else {
          if (!site.customFields) site.customFields = {};
          if (site.customFields[tf] !== upd.newValue) {
            site.customFields[tf] = upd.newValue;
            changed = true;
            updatedFieldCount += 1;
          }
        }
      }

      if (changed) {
        site.updatedBy = `${actor.displayName} (${actor.role})`;
        site.updatedByUserId = actor.userId;
        site.updatedByRole = actor.role;
        site.updatedAt = nowIso;
        site.lastAction = 'UPDATE';
        updatedSitesCount += 1;
      }
    }

    recordAudit({
      actorUserId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      action: 'POLYGON_APPLY_TO_MASTER',
      objectType: 'v_slims_pws_radio',
      objectId: `sites:${updatedSitesCount}`,
      outcome: 'ALLOWED',
      reason: `Spatial master update applied ${updatedFieldCount} field changes across ${updatedSitesCount} site records.`,
    });

    res.json({
      updatedSitesCount,
      updatedFieldCount,
      totalMatchedSites: matches.length,
      masterSiteFields: state.masterSiteFields,
      updatedBy: `${actor.displayName} (${actor.role})`,
      updatedAt: nowIso,
    });
  });

  // ===========================================================================
  // AI RAN ASSISTANT CHAT (KPI, ROOT CAUSE, SITE LOCATION, SERVING CELL)
  // ===========================================================================
  app.post('/api/v1/chat/ask', requirePermission('overview:read'), async (req: AuthenticatedRequest, res) => {
    const rawMsg = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!rawMsg) {
      res.status(400).json({ code: 'EMPTY_MESSAGE', message: 'กรุณาระบุคำถามที่ต้องการค้นหา' });
      return;
    }

    const q = rawMsg.toLowerCase();
    const tokens: string[] = q
      .replace(/[^\p{L}\p{N}_.-]+/gu, ' ')
      .split(/\s+/)
      .filter((t: string) => t.length >= 2);

    const latestMap = new Map<string, CellHourlyPoint>();
    for (const pt of state.hourlyKpi) {
      const existing = latestMap.get(pt.cellId);
      if (!existing || pt.periodStart > existing.periodStart) {
        latestMap.set(pt.cellId, pt);
      }
    }
    const areaRows = buildAreaOverviewRows(latestMap);

    // 1. Match Areas & Regions KPI
    const matchedAreas = areaRows.filter(
      (a) =>
        tokens.some(
          (t: string) =>
            a.areaName.toLowerCase().includes(t) ||
            a.eventName.toLowerCase().includes(t) ||
            a.areaId.toLowerCase().includes(t)
        ) ||
        q.includes('kpi') ||
        q.includes('traffic') ||
        q.includes('congest') ||
        q.includes('ภาพรวม') ||
        q.includes('ปัญหา')
    );

    // 2. Match Cells
    const matchedCells = CELLS.filter((c) =>
      tokens.some(
        (t: string) =>
          c.cellId.toLowerCase().includes(t) ||
          c.siteId.toLowerCase().includes(t) ||
          c.areaId.toLowerCase().includes(t) ||
          c.vendor.toLowerCase().includes(t) ||
          c.rat.toLowerCase().includes(t)
      )
    ).slice(0, 8);

    // 3. Match RCA Cases
    const matchedRca = state.rcaCases.filter(
      (r) =>
        tokens.some(
          (t: string) =>
            r.caseId.toLowerCase().includes(t) ||
            r.cellId.toLowerCase().includes(t) ||
            r.areaId.toLowerCase().includes(t) ||
            r.faultCategory.toLowerCase().includes(t) ||
            r.primaryCause.toLowerCase().includes(t)
        ) ||
        q.includes('root cause') ||
        q.includes('rca') ||
        q.includes('สาเหตุ') ||
        q.includes('alarm')
    );

    // 4. Match Site Locations (v_slims_pws_radio)
    const matchedSites = state.siteLocations
      .filter((s) =>
        tokens.some(
          (t: string) =>
            s.SITE_CODE.toLowerCase().includes(t) ||
            s.LOCATION_CODE.toLowerCase().includes(t) ||
            s.SITE_NAME_TH.toLowerCase().includes(t) ||
            s.SITE_NAME_EN.toLowerCase().includes(t) ||
            s.PROVINCE.toLowerCase().includes(t) ||
            s.AMPHUR.toLowerCase().includes(t) ||
            s.TUMBOL.toLowerCase().includes(t) ||
            s.REGION.toLowerCase().includes(t) ||
            s.SYSTEM.toLowerCase().includes(t)
        )
      )
      .slice(0, 8);

    // 5. Match Serving Zones & Managed Polygons
    const matchedZones = state.zones.filter((z) =>
      tokens.some(
        (t: string) =>
          z.nameTh.toLowerCase().includes(t) ||
          z.nameEn.toLowerCase().includes(t) ||
          z.zoneId.toLowerCase().includes(t) ||
          z.servingCellIds.some((cid) => cid.toLowerCase().includes(t))
      )
    );

    const matchedPolygons = state.managedPolygons
      .filter((p) =>
        tokens.some(
          (t: string) =>
            p.name.toLowerCase().includes(t) ||
            p.layerGroup.toLowerCase().includes(t) ||
            Object.values(p.attributes).some((v) => v.toLowerCase().includes(t))
        )
      )
      .slice(0, 6);

    // Build deterministic grounded Thai answer
    const sections: string[] = [];

    if (matchedAreas.length > 0 && (q.includes('kpi') || q.includes('traffic') || q.includes('congest') || q.includes('ภาพรวม') || matchedRca.length === 0)) {
      const topAreas = [...matchedAreas].sort((a, b) => a.cssrRatioPct - b.cssrRatioPct).slice(0, 4);
      sections.push(
        `📊 **สรุป KPI & Traffic รายพื้นที่ (${topAreas.length} พื้นที่):**\n` +
          topAreas
            .map(
              (a) =>
                `• **${a.areaName}** (${a.health}) — CSSR: \`${a.cssrRatioPct.toFixed(2)}%\`, DCR: \`${a.dcrRatioPct.toFixed(2)}%\`, PRB: \`${a.prbWeightedPct.toFixed(1)}%\`, Traffic: \`${(a.trafficGb / 1024).toFixed(2)} TB\` (${a.trafficDeltaPct >= 0 ? '+' : ''}${a.trafficDeltaPct.toFixed(1)}%)`
            )
            .join('\n')
      );
    }

    if (matchedRca.length > 0) {
      sections.push(
        `🔍 **ผลการวิเคราะห์ Root Cause (${matchedRca.length} เคส):**\n` +
          matchedRca
            .slice(0, 4)
            .map(
              (r) =>
                `• **${r.cellId}** [${r.caseId}] — **${r.faultCategory}**\n  ↳ ${r.primaryCause}\n  ↳ แนวทางแก้ไข: ${r.shortTermAction.summary} (Status: \`${r.status}\`)`
            )
            .join('\n')
      );
    }

    if (matchedSites.length > 0) {
      sections.push(
        `📡 **ข้อมูล Site Location (\`v_slims_pws_radio\`, พบ ${matchedSites.length} รายการ):**\n` +
          matchedSites
            .map(
              (s) =>
                `• **${s.SITE_CODE}** (${s.SYSTEM}) — ${s.SITE_NAME_TH || s.SITE_NAME_EN}\n  ↳ ${s.TUMBOL} · ${s.AMPHUR} · ${s.PROVINCE} (${s.REGION}) | พิกัด: \`${s.LATITUDE_WGS84.toFixed(5)}, ${s.LONGITUDE_WGS84.toFixed(5)}\` | สถานะ: \`${s.STATUS}\``
            )
            .join('\n')
      );
    }

    if (matchedZones.length > 0 || matchedCells.length > 0 || matchedPolygons.length > 0) {
      const zoneLines = matchedZones.map(
        (z) =>
          `• โซน **${z.nameTh}** (${z.category}, Buffer ${z.bufferMeters}m) — Serving Cells (${z.servingCellIds.length}): \`${z.servingCellIds.slice(0, 6).join(', ')}\``
      );
      const cellLines = matchedCells.map((c) => {
        const pt = latestMap.get(c.cellId);
        return `• Cell **${c.cellId}** (${c.vendor} ${c.rat}, Azimuth ${c.sectorAzimuth}°) — PRB: \`${pt ? pt.prbUtilPct.toFixed(1) : '-'}%\`, CSSR: \`${pt ? pt.cssrPct.toFixed(2) : '-'}%\`, Health: \`${pt?.health || 'HEALTHY'}\``;
      });
      const polyLines = matchedPolygons.map(
        (p) =>
          `• Polygon **${p.name}** [${p.layerGroup}] — ${p.isActive ? 'ACTIVE' : 'INACTIVE'}, Buffer ${p.bufferMeters}m`
      );
      sections.push(
        `🎯 **ข้อมูล Serving Cell & Polygon Boundary:**\n` +
          [...zoneLines, ...cellLines, ...polyLines].slice(0, 8).join('\n')
      );
    }

    if (sections.length === 0) {
      sections.push(
        `ไม่พบข้อมูลที่ตรงกับ "${rawMsg}" โดยตรง — ลองถามด้วย:\n` +
          `• ชื่อพื้นที่/KPI เช่น *"สรุป KPI และพื้นที่ที่ Congested"* หรือ *"KPI เชียงใหม่ / สีลม"*\n` +
          `• Root Cause / Cell เช่น *"Root cause ของ BKK004N26_1"*\n` +
          `• พิกัด Site Location เช่น *"หา site_code SDABA"* หรือ *"Site ในกรุงเทพ"*\n` +
          `• Serving Cell เช่น *"Serving cell แนวรถไฟฟ้า BTS / ทางด่วน"*`
      );
    }

    let finalAnswer = sections.join('\n\n');
    let usedLlm = false;

    // Optional Gemini synthesis when GEMINI_API_KEY is configured
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (apiKey && apiKey !== 'MY_GEMINI_API_KEY' && sections.length > 0) {
      try {
        const { GoogleGenAI } = await import('@google/genai');
        const ai = new GoogleGenAI({ apiKey });
        const modelId = process.env.GEMINI_TRIAGE_MODEL || 'gemini-2.5-flash';
        const prompt = `คุณคือ AIS RAN Pulse Assistant ตอบคำถามผู้ใช้เป็นภาษาไทยอย่างกระชับ ชัดเจน โดยอ้างอิงเฉพาะข้อมูลจริงด้านล่างนี้เท่านั้น (ห้ามแต่งตัวเลขเพิ่ม):\n\nคำถาม: ${rawMsg}\n\nข้อมูลจากระบบ:\n${finalAnswer}`;
        const result = await Promise.race([
          ai.models.generateContent({ model: modelId, contents: prompt }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
        ]);
        if (result && typeof result.text === 'string' && result.text.trim()) {
          finalAnswer = result.text.trim();
          usedLlm = true;
        }
      } catch {
        // Keep deterministic grounded answer cleanly
      }
    }

    res.json({
      answer: finalAnswer,
      usedLlm,
      references: {
        areas: matchedAreas.slice(0, 4).map((a) => ({ areaId: a.areaId, areaName: a.areaName, health: a.health })),
        rcaCases: matchedRca.slice(0, 4).map((r) => ({ caseId: r.caseId, cellId: r.cellId, areaId: r.areaId })),
        sites: matchedSites.slice(0, 5).map((s) => ({ siteCode: s.SITE_CODE, system: s.SYSTEM, province: s.PROVINCE })),
        zones: matchedZones.slice(0, 4).map((z) => ({ zoneId: z.zoneId, zoneName: z.nameTh })),
      },
      timestamp: new Date().toISOString(),
    });
  });

  // Ensure unknown /api/* routes return JSON 404 instead of falling through to Vite SPA HTML
  app.use('/api', (req, res) => {
    res.status(404).json({
      code: 'API_NOT_FOUND',
      message: `API endpoint "${req.method} ${req.originalUrl}" not found.`,
    });
  });

  // Global JSON Error Handler (ensures 413 Payload Too Large, malformed JSON, etc. always return structured cause)
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const e = err as { type?: string; status?: number; statusCode?: number; message?: string };
    const status = e?.status || e?.statusCode || 500;
    if (e?.type === 'entity.too.large' || status === 413) {
      res.status(413).json({
        code: 'PAYLOAD_TOO_LARGE',
        message: 'ขนาดข้อมูลที่ส่งขึ้นมามีขนาดใหญ่เกินขีดจำกัดของเซิร์ฟเวอร์ (เกิน 150 MB) กรุณาแบ่งไฟล์เป็นชุดย่อย',
      });
      return;
    }
    if (e instanceof SyntaxError && status === 400) {
      res.status(400).json({
        code: 'INVALID_JSON',
        message: `รูปแบบข้อมูล JSON ไม่ถูกต้อง: ${e.message}`,
      });
      return;
    }
    res.status(status).json({
      code: 'SERVER_ERROR',
      message: e?.message || 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์',
    });
  });

  return app;
}
