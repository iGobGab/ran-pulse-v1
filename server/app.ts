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
  MassTransitCategory,
  NetworkOverviewResponse,
  PermissionCode,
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
    const defaultPwd = DEFAULT_PROD_PASSWORDS[u.username] || 'ran1234';
    initialPasswordHashes.set(u.userId, hashPassword(defaultPwd));
  }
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

function resolveSessionUser(req: Request): AppUser | undefined {
  const authHeader = req.header('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const uid = state.sessions.get(token);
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
    } else {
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
      recordAudit({
        actorUserId: actor.userId,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: `${req.method} ${req.path}`,
        objectType: 'endpoint',
        objectId: req.path,
        outcome: 'DENIED',
        reason: `Role ${actor.role} lacks required permission "${permission}" (Default Deny).`,
      });
      res.status(403).json({
        code: 'RBAC_FORBIDDEN',
        message: `Access Denied: Role ${actor.role} does not have permission "${permission}".`,
        requiredPermission: permission,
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
  const admin =
    sessionUser ??
    state.users.find(
      (u) => u.userId === (req.header('X-Real-Admin-Id') || req.header('X-Actor-User-Id'))
    );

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
  app.use(express.json({ limit: '10mb' }));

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

    const token = crypto.randomBytes(24).toString('hex');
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

  app.get('/api/v1/auth/identities', (_req, res) => {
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
      records: sortedRecords,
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

      const previewRows: SiteLocationPreviewRow[] = rawRows.map((row, idx) => {
        const locId = String(row?.LOCATION_ID ?? '').trim();
        const siteCode = String(row?.SITE_CODE ?? '').trim();
        const system = String(row?.SYSTEM ?? '').trim();

        if (!locId || !siteCode || !system) {
          invalidCount++;
          return {
            rowIndex: idx + 1,
            recordKey: `${locId}|${siteCode}|${system}`,
            action: 'INVALID',
            error: 'Required key fields missing: LOCATION_ID, SITE_CODE, and SYSTEM are mandatory.',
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
        if (!locId || !siteCode || !system) {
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
          state.siteLocations.unshift(normalized);
          // rebuild indices for subsequent duplicates in same batch
          indexMap.clear();
          state.siteLocations.forEach((r, i) => indexMap.set(r.recordKey, i));
          insertedCount++;
        }
        affected.push(normalized);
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
      if (typeof req.body?.isEnabled === 'boolean') {
        target.isEnabled = req.body.isEnabled;
      }
      if (typeof req.body?.role === 'string' && state.rolePermissions[req.body.role as RbacRole]) {
        target.role = req.body.role as RbacRole;
      }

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

  return app;
}
