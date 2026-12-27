export type RatType = '3G' | '4G' | '5G';
export type VendorType = 'Huawei' | 'ZTE' | 'Ericsson';
export type HealthStatus = 'HEALTHY' | 'DEGRADED' | 'CRITICAL';

export type RbacRole =
  | 'MANAGEMENT'
  | 'RF_ENGINEER'
  | 'NOC'
  | 'OM'
  | 'DATA_ENGINEER'
  | 'APPROVER'
  | 'ADMINISTRATOR';

export type PermissionCode =
  | 'overview:read'
  | 'area_cell:read'
  | 'rca:read'
  | 'rca:draft'
  | 'rca:approve'
  | 'rca:dispatch_ticket'
  | 'noc:acknowledge'
  | 'serving_cell:read'
  | 'serving_cell:manage'
  | 'site_location:read'
  | 'site_location:manage'
  | 'dataops:read'
  | 'dataops:retry_reprocess'
  | 'mapping:test'
  | 'mapping:publish'
  | 'admin:users_read'
  | 'admin:users_manage'
  | 'admin:roles_manage'
  | 'admin:mode_manage'
  | 'audit:read';

export type AppMode = 'LIVE' | 'TEST';

export type RcaCaseStatus =
  | 'DETECTED'
  | 'TRIAGING'
  | 'RCA_READY'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'REVISION_REQUESTED'
  | 'DISPATCHED'
  | 'VERIFIED';

export type FaultCategory =
  | 'HARDWARE_FAULT'
  | 'CAPACITY_CONGESTION'
  | 'RF_OPTIMIZATION'
  | 'MULTI_FACTOR';

export type QuarantineReason =
  | 'LATE_DATA'
  | 'DUPLICATE_KEY'
  | 'MISSING_COUNTER'
  | 'SCHEMA_DRIFT'
  | 'RANGE_VIOLATION';

export type JobStatus = 'RUNNING' | 'SUCCESS' | 'PARTIAL_QUARANTINE' | 'FAILED';
export type MappingStatus = 'DRAFT' | 'TESTED' | 'PENDING_PUBLISH' | 'ACTIVE' | 'ROLLED_BACK';

// 10 Open-Source Mass Transportation Location Group Categories
export type MassTransitCategory =
  | 'MAIN_ROAD'
  | 'EXPRESSWAY'
  | 'TRANSIT_RAIL_LINE'
  | 'INTERCITY_RAIL_LINE'
  | 'TOLL_PLAZA'
  | 'TRANSIT_STATION'
  | 'RAILWAY_STATION'
  | 'BUS_TERMINAL'
  | 'FERRY_PIER'
  | 'AIRPORT';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface FreshnessMeta {
  environment: 'MOCK' | 'INTRANET';
  timezone: string;
  lastSyncAt: string;
  sourceLagMinutes: number;
  periodStart: string;
  periodEnd: string;
  dataSourceNotice: string;
}

export interface AreaEvent {
  areaId: string;
  areaName: string;
  region: string;
  eventName: string;
  eventType: 'NORMAL' | 'CONCERT' | 'EXHIBITION' | 'FESTIVAL';
  isActiveEvent: boolean;
  eventStartAt: string | null;
  eventEndAt: string | null;
  expectedCrowdK: number;
  description: string;
}

export interface CellInventory {
  cellId: string;
  siteId: string;
  areaId: string;
  rat: RatType;
  vendor: VendorType;
  frequencyBand: string;
  sectorAzimuth: number;
  maxTxPowerDbm: number;
  pci: number;
  lat: number;
  lng: number;
  locationLabelTh: string;
  roadBadge?: string;
  isCulpritScenario?: boolean;
}

export interface ServingCellMatch {
  cellId: string;
  siteId: string;
  rat: RatType;
  vendor: VendorType;
  frequencyBand: string;
  sectorAzimuth: number;
  lat: number;
  lng: number;
  locationLabelTh: string;
  assignmentType: 'INSIDE_POLYGON' | 'BEAM_INTERSECT' | 'BUFFER_PROXIMITY' | 'MANUAL';
  distanceMeters: number;
  overlapScorePct: number;
  included: boolean;
}

export interface LocationBoundaryZone {
  zoneId: string;
  nameTh: string;
  nameEn: string;
  category: MassTransitCategory;
  categoryLabelTh: string;
  sourceType: 'OSM_OPEN_SOURCE' | 'DRAWN_POLYGON' | 'IMPORTED_POLYGON';
  osmRef?: string;
  routeCode?: string;
  bufferMeters: number;
  polygon: LatLngPoint[];
  areaSqKm: number;
  servingCellIds: string[];
  masterSyncedAt: string;
  updatedBy: string;
  // Live Ratio-of-Sums KPI computed from current servingCellIds
  kpiSummary?: {
    totalCells: number;
    cssrRatioPct: number;
    dcrRatioPct: number;
    prbWeightedPct: number;
    dlThroughputMbps: number;
    trafficGb: number;
    activeUsers: number;
    trafficDeltaPct: number;
    congestedCount: number;
    health: HealthStatus;
  };
}

export interface CellHourlyPoint {
  cellId: string;
  rat: RatType;
  periodStart: string;
  periodEnd: string;
  hourLabel: string;
  cssrNumerator: number;
  cssrDenominator: number;
  dcrNumerator: number;
  dcrDenominator: number;
  prbUsedSum: number;
  prbAvailSum: number;
  dlVolumeMbit: number;
  dlActiveTimeSec: number;
  activeUsersAvg: number;
  cssrPct: number;
  dcrPct: number;
  prbUtilPct: number;
  dlThroughputMbps: number;
  health: HealthStatus;
  anomalyNote?: string;
  sourceTimestamp: string;
  ingestedAt: string;
  processedAt: string;
  mappingVersion: string;
}

export interface AlarmRecord {
  alarmId: string;
  cellId: string;
  vendor: VendorType;
  alarmCode: string;
  alarmName: string;
  severity: 'CRITICAL' | 'MAJOR' | 'MINOR' | 'WARNING';
  measuredValue: string;
  isActive: boolean;
  raisedAt: string;
  clearedAt: string | null;
}

export interface ConfigChangeEvent {
  changeId: string;
  cellId: string;
  parameter: string;
  oldValue: string;
  newValue: string;
  changedBy: string;
  changedAt: string;
}

export interface SopDocument {
  sopId: string;
  title: string;
  vendor: VendorType | 'ALL';
  rat: RatType | 'ALL';
  category: FaultCategory | 'THRESHOLD_POLICY';
  content: string;
  mmlTemplates: string[];
  guardrails: string[];
}

export interface ToolTraceStep {
  stepIndex: number;
  phase: 'PRE_FILTER' | 'FAST_TRIAGE' | 'TOOL_CALL' | 'SMART_SYNTHESIS' | 'MML_VALIDATOR';
  modelOrTool: string;
  status: 'PASSED' | 'EXECUTED' | 'WARNING' | 'BLOCKED';
  latencyMs: number;
  inputSummary: string;
  outputSummary: string;
}

export interface ShortTermAction {
  actionType: 'OM_FIELD_TICKET' | 'MML_OPTIMIZATION' | 'RF_DIAGNOSTIC_MML';
  prohibitRfTuning: boolean;
  summary: string;
  mmlDraft: string | null;
  omTicketDraft: {
    priority: 'P1_URGENT' | 'P2_HIGH' | 'P3_NORMAL';
    assignedTeam: string;
    title: string;
    checklist: string[];
  } | null;
  vendorSyntaxCheck: {
    vendor: VendorType;
    passed: boolean;
    notes: string;
  };
}

export interface LongTermPlan {
  horizon: string;
  recommendation: string;
  engineeringSteps: string[];
  estimatedImpact: string;
}

export interface MaeExecutionDispatch {
  dispatchId: string;
  caseId: string;
  cellId: string;
  vendor: VendorType;
  recipientEmail: string;
  ccEmails: string[];
  subject: string;
  emailBody: string;
  maeEndpoint: string;
  maeApiPayload: {
    neName: string;
    vendor: VendorType;
    mmlCommands: string[];
    dryRun: boolean;
    changeTicketRef: string;
  };
  status: 'EMAIL_SENT_PENDING_OP' | 'MAE_EXECUTED' | 'MAE_FAILED';
  sentBy: string;
  sentAt: string;
  executedBy: string | null;
  executedAt: string | null;
  maeResponseCode: string | null;
  maeResponseMessage: string | null;
}

export interface RcaCase {
  caseId: string;
  areaId: string;
  areaName: string;
  eventName: string;
  cellId: string;
  vendor: VendorType;
  rat: RatType;
  periodStart: string;
  status: RcaCaseStatus;
  faultCategory: FaultCategory;
  primaryCause: string;
  secondaryCause: string | null;
  evidenceSummary: string;
  triageModel: string;
  synthesisModel: string;
  triageJson: {
    faultCategory: FaultCategory;
    severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
    breachedKpis: string[];
    recommendedTools: string[];
  };
  toolTrace: ToolTraceStep[];
  sopCitations: string[];
  shortTermAction: ShortTermAction;
  longTermPlan: LongTermPlan;
  createdBy: string;
  createdByName: string;
  approvedBy: string | null;
  approvedByName: string | null;
  decisionComment: string | null;
  decidedAt: string | null;
  createdAt: string;
  isLiveAiGenerated: boolean;
  maeDispatch?: MaeExecutionDispatch | null;
}

export interface RatBreakdown {
  rat: RatType;
  totalCells: number;
  healthyCells: number;
  degradedCells: number;
  criticalCells: number;
  cssrRatioPct: number;
  dcrRatioPct: number;
  prbWeightedPct: number;
  dlThroughputMbps: number;
  trafficTb: number;
  trafficDeltaPct: number;
  rrcUsersK: number;
}

export interface AreaOverviewRow {
  areaId: string;
  areaName: string;
  eventName: string;
  eventType: AreaEvent['eventType'];
  isActiveEvent: boolean;
  expectedCrowdK: number;
  totalCells: number;
  healthyCells: number;
  degradedCells: number;
  criticalCells: number;
  health: HealthStatus;
  cssrRatioPct: number;
  dcrRatioPct: number;
  prbWeightedPct: number;
  dlThroughputMbps: number;
  trafficGb: number;
  trafficDeltaPct: number;
  worstCellId: string | null;
  activeAlarmsCount: number;
  openRcaCasesCount: number;
}

export interface TopTrafficSectorRow {
  rank: number;
  cellId: string;
  locationLabelTh: string;
  roadBadge?: string;
  areaId: string;
  areaName: string;
  rat: RatType;
  vendor: VendorType;
  trafficGb: number;
  deltaYesterdayPct: number;
  sectorUsers: number;
  prbUtilPct: number;
  cssrPct: number;
  dcrPct: number;
  health: HealthStatus;
}

export interface NetworkOverviewResponse {
  meta: FreshnessMeta;
  summary: {
    totalCells: number;
    healthyCells: number;
    degradedCells: number;
    criticalCells: number;
    activeEventsCount: number;
    activeAlarmsCount: number;
    pendingApprovalCases: number;
    cssrRatioPct: number;
    dcrRatioPct: number;
    prbWeightedPct: number;
    dlThroughputMbps: number;
    totalTrafficTb: number;
    trafficDeltaYesterdayPct: number;
    rrcUsersDeltaYesterdayPct: number;
    rrcUsersDeltaLastSatPct: number;
  };
  ratBreakdown: RatBreakdown[];
  hourlyTrend: Array<{
    hourLabel: string;
    periodStart: string;
    cssrRatioPct: number;
    dcrRatioPct: number;
    prbWeightedPct: number;
    dlThroughputMbps: number;
    rrcUsersK: number;
    rrcUsersPrevDayK: number;
    congested4g: number;
    congested5g: number;
    dlTrafficGb: number;
  }>;
  areas: AreaOverviewRow[];
  topTrafficSectors: TopTrafficSectorRow[];
  congestedSectors: TopTrafficSectorRow[];
  transportZones: LocationBoundaryZone[];
  geoHierarchy: GeoHierarchyState;
}

export interface ImpactedCellRow {
  cellId: string;
  siteId: string;
  areaId: string;
  areaName: string;
  rat: RatType;
  vendor: VendorType;
  frequencyBand: string;
  locationLabelTh: string;
  cssrPct: number;
  dcrPct: number;
  prbUtilPct: number;
  dlThroughputMbps: number;
  activeUsersAvg: number;
  health: HealthStatus;
  activeAlarmsCount: number;
  breachedRules: string[];
  latestRcaCaseId: string | null;
  latestRcaStatus: RcaCaseStatus | null;
}

export interface AreaKpiResponse {
  meta: FreshnessMeta;
  area: AreaOverviewRow;
  cells: ImpactedCellRow[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface CellDetailResponse {
  meta: FreshnessMeta;
  cell: CellInventory;
  area: AreaEvent;
  latestKpi: CellHourlyPoint;
  breachedRules: string[];
  hourlySeries: CellHourlyPoint[];
  alarms: AlarmRecord[];
  configChanges: ConfigChangeEvent[];
  rcaCases: RcaCase[];
}

export interface IngestionCheckpoint {
  sourceId: string;
  sourceName: string;
  vendor: VendorType;
  datasetType: 'PM_HOURLY' | 'FM_ALARM' | 'CM_CONFIG';
  cadenceMinutes: number;
  overlapHours: number;
  lastSuccessfulPeriodEnd: string;
  lastSuccessJobId: string;
  sourceLagMinutes: number;
  status: 'SYNCED' | 'LAGGING' | 'FAILED_HOLD';
}

export interface IngestionJob {
  jobId: string;
  sourceId: string;
  sourceName: string;
  datasetType: 'PM_HOURLY' | 'FM_ALARM' | 'CM_CONFIG';
  windowStart: string;
  windowEnd: string;
  status: JobStatus;
  mappingVersion: string;
  rowsRead: number;
  rowsAccepted: number;
  rowsQuarantined: number;
  rowsDeduplicated: number;
  retryCount: number;
  errorSummary: string | null;
  startedAt: string;
  finishedAt: string;
}

export interface QuarantineRecord {
  quarantineId: string;
  batchId: string;
  sourceId: string;
  cellIdHint: string;
  periodStartHint: string;
  reasonCode: QuarantineReason;
  safeDiagnostic: string;
  payloadPreview: Record<string, string | number | null>;
  reprocessed: boolean;
  reprocessedAt: string | null;
  createdAt: string;
}

export interface SchemaMapping {
  mappingId: string;
  sourceId: string;
  sourceName: string;
  vendor: VendorType;
  mappingVersion: string;
  status: MappingStatus;
  driftDetected: boolean;
  driftSummary: string | null;
  fieldCount: number;
  columnMappings: Array<{
    sourceColumn: string;
    canonicalColumn: string;
    transform: string;
    status: 'OK' | 'DRIFT_NEW' | 'DRIFT_MISSING';
  }>;
  createdBy: string;
  createdByName: string;
  approvedBy: string | null;
  approvedByName: string | null;
  publishedAt: string | null;
  lastTestSummary?: {
    testedAt: string;
    sampleRows: number;
    passedRows: number;
    driftWarnings: string[];
    compatible: boolean;
  };
}

export interface IngestionOpsResponse {
  meta: FreshnessMeta;
  checkpoints: IngestionCheckpoint[];
  jobs: IngestionJob[];
  quarantine: QuarantineRecord[];
  mappings: SchemaMapping[];
}

export interface AppUser {
  userId: string;
  username: string;
  email: string;
  displayName: string;
  role: RbacRole;
  department: string;
  authProvider: 'SSO_AD' | 'LDAP' | 'LOCAL';
  isEnabled: boolean;
  isTestAccount?: boolean;
  passwordRequired?: boolean;
  lastLoginAt: string;
}

export interface AuthLoginResponse {
  token: string;
  user: AppUser & { permissions: PermissionCode[] };
}

export interface AuthMeResponse {
  user: AppUser & { permissions: PermissionCode[] };
  adminMode: AdminModeStateResponse | null;
}

export interface AuditLogEntry {
  auditId: number;
  actorUserId: string;
  actorName: string;
  actorRole: RbacRole;
  action: string;
  objectType: string;
  objectId: string;
  outcome: 'ALLOWED' | 'DENIED' | 'SOD_BLOCKED' | 'ERROR';
  reason: string;
  createdAt: string;
}

export interface RbacAdminResponse {
  meta: FreshnessMeta;
  users: AppUser[];
  permissionMatrix: Record<RbacRole, PermissionCode[]>;
  allPermissions: Array<{ code: PermissionCode; label: string; scope: string }>;
  auditLogs: AuditLogEntry[];
}

export type GeoScopeLevel = 'OVERVIEW' | 'REGION' | 'PROVINCE' | 'DISTRICT';
export type RegionCode = 'BMA' | 'NE' | 'N' | 'ER' | 'CR' | 'SR';
export type BeforePeriodPreset =
  | 'YESTERDAY'
  | 'LAST_WEEK_SAME_DAY'
  | 'WEEKDAY_AVG_7D'
  | 'PRE_FESTIVAL_DEC18';
export type AfterPeriodPreset = 'TODAY_DEC26' | 'EVENT_PEAK_DEC25' | 'NEWYEAR_EVE_DEC31';

export interface GeoInfographicNode {
  id: string;
  level: 'REGION' | 'PROVINCE' | 'DISTRICT';
  code: string;
  nameTh: string;
  nameEn: string;
  parentRegion: RegionCode;
  parentProvince?: string;
  svgPath: string;
  labelX: number;
  labelY: number;
  sumTrafficBeforeTb: number;
  sumTrafficAfterTb: number;
  sumTraffic4gTb: number;
  sumTraffic5gTb: number;
  trafficDeltaPct: number;
  rrcUsersBeforeK: number;
  rrcUsersAfterK: number;
  usersDeltaPct: number;
  cssrPct: number;
  dcrPct: number;
  prbUtilPct: number;
  congestedSectors: number;
  totalSectors: number;
  health: HealthStatus;
}

export interface GeoHierarchyState {
  activeLevel: GeoScopeLevel;
  selectedRegion: RegionCode | 'ALL';
  selectedProvince: string | 'ALL';
  selectedDistrict: string | 'ALL';
  compareParams: {
    beforePreset: BeforePeriodPreset;
    afterPreset: AfterPeriodPreset;
    beforeLabel: string;
    afterLabel: string;
    startHour: number;
    endHour: number;
    growthAlertPct: number;
  };
  regions: Array<{ code: RegionCode; nameTh: string; nameEn: string }>;
  provinces: Array<{ id: string; region: RegionCode; nameTh: string; nameEn: string }>;
  districts: Array<{
    id: string;
    provinceId: string;
    region: RegionCode;
    nameTh: string;
    nameEn: string;
  }>;
  infographicTitleTh: string;
  infographicSubtitle: string;
  infographicViewBox: string;
  infographicNodes: GeoInfographicNode[];
  sumTrafficBeforeTb: number;
  sumTrafficAfterTb: number;
  sumTrafficDeltaPct: number;
  sumUsersBeforeK: number;
  sumUsersAfterK: number;
  sumUsersDeltaPct: number;
}

export type ActivityCellType = 'Existing Cell' | 'Temp Cell' | 'New Cell';

export interface EventTemplateRow {
  rowNo: number;
  activityName: string;
  purpose: string;
  region: string;
  startDate: string;
  stopDate: string;
  owner: string;
  cellName: string;
  activityLocation: string;
  activityCellType: ActivityCellType;
  activityLocationType: string;
  sitecode?: string;
  province?: string;
}

export interface MergedServingCellEntry {
  cellName: string;
  sitecode: string;
  province: string;
  region: string;
  rat: RatType | 'MULTI';
  vendor: VendorType | 'UNKNOWN';
  activityName: string;
  activityLocation: string;
  activityCellType: ActivityCellType;
  activityLocationType: string;
  pmsValidationRule: 'Validate cell in pms' | 'Not validate cell in pms';
  pmsValidationStatus: 'VALIDATED' | 'SKIPPED_BY_RULE' | 'NOT_FOUND_IN_PMS';
  source: 'USER_TEMPLATE' | 'SYSTEM_AUTO_GEN' | 'BOTH';
  autoGenMatchType?: ServingCellMatch['assignmentType'];
  distanceMeters?: number;
  included: boolean;
}

export interface EventTemplateMergeResponse {
  activitySummary: {
    activityName: string;
    purpose: string;
    region: string;
    dateRange: string;
    owner: string;
    locationCount: number;
  };
  counts: {
    userTemplateBase: number;
    systemAutoGenAdded: number;
    overlapBoth: number;
    finalServingTotal: number;
    pmsValidated: number;
    pmsSkippedByRule: number;
    pmsNotFound: number;
  };
  mergedList: MergedServingCellEntry[];
  activityLocationTypes: string[];
  activityCellTypeRules: Array<{
    cellType: ActivityCellType;
    condition: 'Validate cell in pms' | 'Not validate cell in pms';
  }>;
}

export interface ServingCellDirectoryResponse {
  meta: FreshnessMeta;
  categories: Array<{
    code: MassTransitCategory;
    labelTh: string;
    labelEn: string;
    count: number;
  }>;
  zones: LocationBoundaryZone[];
  allCells: CellInventory[];
}

// =============================================================================
// SITE LOCATION MASTER (Table: v_slims_pws_radio)
// =============================================================================
export interface SiteLocationInputRow {
  TRANS_DATE?: string;
  DATE_TIME?: string;
  LOCATION_ID: string;
  LOCATION_CODE?: string;
  LOCATION_NAME_TH?: string;
  LOCATION_NAME_EN?: string;
  LATITUDE_WGS84?: number | string;
  LONGITUDE_WGS84?: number | string;
  TUMBOL?: string;
  AMPHUR?: string;
  PROVINCE?: string;
  NETWORK_REGION?: string;
  REGION?: string;
  SITE_CODE: string;
  SITE_NAME_TH?: string;
  SITE_NAME_EN?: string;
  ACTIVITY?: string;
  SYSTEM: string;
  SITE_TYPE?: string;
  STATION_TYPE?: string;
  MSC?: string;
  BSC?: string;
  MC_ZONE?: string;
  COMPANY?: string;
  STATUS?: string;
  CFMS_DESCRIPTION?: string;
  BRAND?: string;
  MODEL?: string;
}

export interface SiteLocationRecord {
  recordKey: string; // Composite Upsert Key: LOCATION_ID|SITE_CODE|SYSTEM
  TRANS_DATE: string;
  DATE_TIME: string;
  LOCATION_ID: string;
  LOCATION_CODE: string;
  LOCATION_NAME_TH: string;
  LOCATION_NAME_EN: string;
  LATITUDE_WGS84: number;
  LONGITUDE_WGS84: number;
  TUMBOL: string;
  AMPHUR: string;
  PROVINCE: string;
  NETWORK_REGION: string;
  REGION: string;
  SITE_CODE: string;
  SITE_NAME_TH: string;
  SITE_NAME_EN: string;
  ACTIVITY: string;
  SYSTEM: string;
  SITE_TYPE: string;
  STATION_TYPE: string;
  MSC: string;
  BSC: string;
  MC_ZONE: string;
  COMPANY: string;
  STATUS: string;
  CFMS_DESCRIPTION: string;
  BRAND: string;
  MODEL: string;
  updatedBy: string;
  updatedByUserId: string;
  updatedByRole: RbacRole;
  updatedAt: string;
  lastAction: 'INSERT' | 'UPDATE';
  customFields?: Record<string, string>;
}

export interface SiteLocationUploadBatch {
  batchId: string;
  fileName: string;
  sourceType: 'TEMPLATE_UPLOAD' | 'EXCEL_PASTE' | 'MANUAL_ENTRY' | 'INITIAL_SEED';
  totalRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  uploadedBy: string;
  uploadedByUserId: string;
  uploadedByRole: RbacRole;
  uploadedAt: string;
}

export interface SiteLocationDirectoryResponse {
  meta: FreshnessMeta;
  tableName: 'v_slims_pws_radio';
  columns: string[];
  summary: {
    totalRecords: number;
    uniqueLocations: number;
    uniqueSites: number;
    onServiceCount: number;
    regionsCount: number;
    lastUpdatedAt: string | null;
    lastUpdatedBy: string | null;
  };
  filters: {
    regions: string[];
    provinces: string[];
    systems: string[];
    statuses: string[];
  };
  records: SiteLocationRecord[];
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  uploadHistory: SiteLocationUploadBatch[];
}

export interface SiteLocationPreviewRow {
  rowIndex: number;
  recordKey: string;
  action: 'INSERT' | 'UPDATE' | 'INVALID';
  error?: string;
  changedFields: string[];
  row: SiteLocationInputRow;
}

export interface SiteLocationPreviewResponse {
  totalRows: number;
  insertCount: number;
  updateCount: number;
  invalidCount: number;
  rows: SiteLocationPreviewRow[];
}

export interface SiteLocationUpsertResponse {
  batch: SiteLocationUploadBatch;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  recordsAffected: SiteLocationRecord[];
}

// =============================================================================
// ADMIN MODE (LIVE vs TEST MODE + TEST USER IMPERSONATION)
// =============================================================================
export interface AdminModeEvent {
  eventId: string;
  timestamp: string;
  adminUserId: string;
  adminName: string;
  action:
    | 'SWITCH_TO_TEST_MODE'
    | 'SWITCH_TO_LIVE_MODE'
    | 'IMPERSONATE_START'
    | 'IMPERSONATE_STOP';
  targetUserId: string | null;
  targetDisplayName: string | null;
  targetRole: RbacRole | null;
}

export interface AdminModeStateResponse {
  mode: AppMode;
  updatedAt: string;
  updatedBy: string;
  impersonatedUserId: string | null;
  testUsers: AppUser[];
  modeHistory: AdminModeEvent[];
}

// =============================================================================
// POLYGON MANAGEMENT, DYNAMIC ATTRIBUTES & SPATIAL MASTER MAPPING
// =============================================================================
export type PolygonLayerGroup =
  | 'SUBDISTRICT'
  | 'DISTRICT'
  | 'PROVINCE'
  | 'REGION'
  | 'EXPRESSWAY'
  | 'MASS_TRANSIT'
  | 'EVENT_AREA'
  | 'CUSTOM';

export type PolygonSourceFormat =
  | 'GEOJSON'
  | 'SHP'
  | 'TAB'
  | 'MIF'
  | 'KML'
  | 'WKT'
  | 'DRAWN'
  | 'SEED';

export interface GeoJsonPolygonFeature {
  type: 'Feature';
  properties: Record<string, string>;
  geometry: {
    type: 'Polygon';
    coordinates: number[][][];
  };
}

export interface PolygonUploadVersion {
  versionId: string;
  versionLabel: string;
  fileName: string;
  sourceFormat: PolygonSourceFormat;
  layerGroup: PolygonLayerGroup;
  tableName?: string;
  polygonCount: number;
  uploadedBy: string;
  uploadedByUserId: string;
  uploadedByRole: RbacRole;
  uploadedAt: string;
  geojsonFeatureCollection: {
    type: 'FeatureCollection';
    features: GeoJsonPolygonFeature[];
  };
}

export interface ManagedPolygon {
  polygonId: string;
  name: string;
  layerGroup: PolygonLayerGroup;
  tableName?: string;
  geometryType?: 'POLYGON' | 'LINE';
  isActive: boolean;
  bufferMeters: number;
  polygon: LatLngPoint[];
  areaSqKm: number;
  attributes: Record<string, string>;
  sourceType: 'DRAWN' | 'GEOJSON_IMPORT' | 'SEED';
  sourceFormat?: PolygonSourceFormat;
  uploadVersionId?: string;
  geoJsonFeature?: GeoJsonPolygonFeature;
  updatedBy: string;
  updatedAt: string;
}

export interface PolygonFieldMappingRule {
  polygonField: string;
  targetField: string;
}

export interface PolygonSpatialMatchRow {
  targetType: 'SITE' | 'CELL';
  targetId: string; // site_code or cell_name
  recordKey: string;
  locationId?: string;
  system?: string;
  lat: number;
  lng: number;
  matchedPolygonId: string;
  matchedPolygonName: string;
  matchedLayerGroup: PolygonLayerGroup;
  matchType: 'INSIDE_POLYGON' | 'BEAM_INTERSECT' | 'BUFFER_PROXIMITY';
  distanceMeters: number;
  proposedUpdates: Array<{
    targetField: string;
    oldValue: string;
    newValue: string;
  }>;
}

export interface PolygonDirectoryResponse {
  polygons: ManagedPolygon[];
  fieldHeaders: string[];
  masterSiteFields: string[];
  uploadVersions: PolygonUploadVersion[];
  summary: {
    totalPolygons: number;
    activePolygons: number;
    inactivePolygons: number;
    layerCounts: Record<string, number>;
  };
}
