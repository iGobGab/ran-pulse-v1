import fs from 'fs';
import path from 'path';
import type {
  AdminModeEvent,
  AppMode,
  AppUser,
  AuditLogEntry,
  ManagedPolygon,
  PermissionCode,
  PolygonUploadVersion,
  RbacRole,
  SiteLocationRecord,
  SiteLocationUploadBatch,
} from '../shared/types.ts';

export interface PersistedAppState {
  version: number;
  savedAt: string;
  managedPolygons: ManagedPolygon[];
  polygonUploadVersions: PolygonUploadVersion[];
  polygonFieldHeaders: string[];
  masterSiteFields: string[];
  siteLocations: SiteLocationRecord[];
  siteUploadHistory: SiteLocationUploadBatch[];
  users: AppUser[];
  passwordHashes: Array<[string, string]>;
  sessions: Array<[string, string]>;
  rolePermissions: Record<RbacRole, PermissionCode[]>;
  auditLogs: AuditLogEntry[];
  adminMode: {
    mode: AppMode;
    updatedAt: string;
    updatedBy: string;
    impersonatedUserId: string | null;
    modeHistory: AdminModeEvent[];
  };
  nextAuditId: number;
}

function resolveDataDir(): string {
  const configured = process.env.RAN_DATA_DIR?.trim();
  if (configured) return path.resolve(configured);
  // Railway Volumes are commonly mounted at /data when present
  if (process.env.RAILWAY_ENVIRONMENT && fs.existsSync('/data')) {
    return '/data';
  }
  return path.resolve(process.cwd(), '.data');
}

export function getPersistenceFilePath(): string {
  return path.join(resolveDataDir(), 'ran-pulse-state.json');
}

export function loadPersistedState(): Partial<PersistedAppState> | null {
  // Do not read/write disk during Vercel serverless ephemeral runs unless explicitly enabled
  if (process.env.VERCEL && !process.env.RAN_DATA_DIR) return null;
  try {
    const filePath = getPersistenceFilePath();
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as Partial<PersistedAppState>;
  } catch (err) {
    console.warn('[persistence] Failed to load persisted state, using defaults:', err);
    return null;
  }
}

let writeTimer: ReturnType<typeof setTimeout> | null = null;

export function schedulePersistState(snapshotFn: () => PersistedAppState): void {
  if (process.env.VERCEL && !process.env.RAN_DATA_DIR) return;
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    writeTimer = null;
    try {
      const filePath = getPersistenceFilePath();
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const data = JSON.stringify(snapshotFn());
      const tmpPath = `${filePath}.tmp`;
      fs.writeFileSync(tmpPath, data, 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch (err) {
      console.warn('[persistence] Failed to save state:', err);
    }
  }, 250);
}
