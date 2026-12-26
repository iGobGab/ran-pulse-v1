-- =============================================================================
-- RAN Network & Event Monitoring + Agentic AI (RCA & Optimization)
-- Canonical Local PostgreSQL Schema (Intranet Production Target)
-- Blueprint Version: Merged v1.1 (Sections 9.2, 10.1, 11, 12)
-- Database Engine: PostgreSQL 16+ (Optional Extensions: pgcrypto, postgis, vector)
-- Timezone Policy: Store TIMESTAMPTZ (UTC); render in Asia/Bangkok (ICT, UTC+7)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- Optional extensions for Intranet Spatial / Episodic Memory (Section 8.2 & 9):
-- CREATE EXTENSION IF NOT EXISTS postgis;
-- CREATE EXTENSION IF NOT EXISTS vector;

-- -----------------------------------------------------------------------------
-- 1. ENUMERATIONS
-- -----------------------------------------------------------------------------
CREATE TYPE rat_type AS ENUM ('3G', '4G', '5G');
CREATE TYPE vendor_type AS ENUM ('Huawei', 'ZTE', 'Ericsson', 'Nokia');
CREATE TYPE health_status AS ENUM ('HEALTHY', 'DEGRADED', 'CRITICAL');
CREATE TYPE job_status AS ENUM ('RUNNING', 'SUCCESS', 'PARTIAL_QUARANTINE', 'FAILED');
CREATE TYPE quarantine_reason AS ENUM (
  'LATE_DATA',
  'DUPLICATE_KEY',
  'MISSING_COUNTER',
  'SCHEMA_DRIFT',
  'RANGE_VIOLATION'
);
CREATE TYPE mapping_status AS ENUM ('DRAFT', 'TESTED', 'PENDING_PUBLISH', 'ACTIVE', 'ROLLED_BACK');
CREATE TYPE rca_case_status AS ENUM (
  'DETECTED',
  'TRIAGING',
  'RCA_READY',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'REVISION_REQUESTED',
  'DISPATCHED',
  'VERIFIED'
);
CREATE TYPE rbac_role AS ENUM (
  'MANAGEMENT',
  'RF_ENGINEER',
  'NOC',
  'OM',
  'DATA_ENGINEER',
  'APPROVER',
  'ADMINISTRATOR'
);

-- -----------------------------------------------------------------------------
-- 2. TOPOLOGY, AREA / EVENT MAP & CELL INVENTORY
-- -----------------------------------------------------------------------------
CREATE TABLE area_event_map (
  area_id             VARCHAR(64) PRIMARY KEY,
  area_name           VARCHAR(160) NOT NULL,
  region              VARCHAR(64) NOT NULL DEFAULT 'Bangkok_Metro',
  event_name          VARCHAR(180),
  event_type          VARCHAR(64) NOT NULL DEFAULT 'NORMAL', -- NORMAL | CONCERT | EXHIBITION | FESTIVAL
  is_active_event     BOOLEAN NOT NULL DEFAULT FALSE,
  event_start_at      TIMESTAMPTZ,
  event_end_at        TIMESTAMPTZ,
  expected_crowd_k    INTEGER,
  latitude            NUMERIC(9, 6),
  longitude           NUMERIC(9, 6),
  -- geom             GEOMETRY(Polygon, 4326), -- Enable with PostGIS
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE cell_inventory (
  cell_id             VARCHAR(64) PRIMARY KEY,
  site_id             VARCHAR(64) NOT NULL,
  area_id             VARCHAR(64) NOT NULL REFERENCES area_event_map(area_id),
  rat                 rat_type NOT NULL,
  vendor              vendor_type NOT NULL,
  frequency_band      VARCHAR(32) NOT NULL,  -- e.g., L2100, L1800, N2600, U2100
  sector_azimuth      SMALLINT CHECK (sector_azimuth BETWEEN 0 AND 359),
  max_tx_power_dbm    NUMERIC(5, 2),
  pci                 INTEGER,
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_cell_inventory_area_rat ON cell_inventory (area_id, rat);
CREATE INDEX idx_cell_inventory_vendor ON cell_inventory (vendor, rat);

-- -----------------------------------------------------------------------------
-- 3. KPI DEFINITION & GOVERNANCE (RATIO-OF-SUMS FORMULAS)
-- -----------------------------------------------------------------------------
CREATE TABLE kpi_definition (
  kpi_def_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kpi_code            VARCHAR(64) NOT NULL,  -- CSSR, DCR, PRB_UTIL, DL_THPUT_MBPS
  rat                 rat_type NOT NULL,
  vendor              vendor_type NOT NULL,
  formula_expression  TEXT NOT NULL,         -- e.g., '100.0 * SUM(rrc_setup_succ) / NULLIF(SUM(rrc_setup_att), 0)'
  unit                VARCHAR(24) NOT NULL,  -- '%', 'Mbps', 'dBm'
  version             VARCHAR(16) NOT NULL,  -- e.g., 'v1.2'
  warn_threshold      NUMERIC(10, 4),
  crit_threshold      NUMERIC(10, 4),
  comparator          VARCHAR(8) NOT NULL CHECK (comparator IN ('LT', 'GT')),
  approved_by         VARCHAR(64) NOT NULL,
  effective_from      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (kpi_code, rat, vendor, version)
);

-- -----------------------------------------------------------------------------
-- 4. CANONICAL HOURLY FACT TABLE (PARTITIONED + RAW COUNTERS + DERIVED KPI)
-- NOTE: Stores BOTH raw numerator/denominator counters AND derived cell KPIs
-- so Area/Event/Network roll-ups strictly use Ratio-of-Sums (never AVG of %).
-- -----------------------------------------------------------------------------
CREATE TABLE cell_kpi_hourly (
  cell_id                   VARCHAR(64) NOT NULL REFERENCES cell_inventory(cell_id),
  rat                       rat_type NOT NULL,
  period_start              TIMESTAMPTZ NOT NULL,
  period_end                TIMESTAMPTZ NOT NULL,
  kpi_definition_version    VARCHAR(16) NOT NULL DEFAULT 'v1.2',

  -- Raw Counters (Mandatory for accurate Ratio-of-Sums roll-up across Cells/Areas)
  cssr_numerator            BIGINT NOT NULL CHECK (cssr_numerator >= 0),
  cssr_denominator          BIGINT NOT NULL CHECK (cssr_denominator >= 0),
  dcr_numerator             BIGINT NOT NULL CHECK (dcr_numerator >= 0),
  dcr_denominator           BIGINT NOT NULL CHECK (dcr_denominator >= 0),
  prb_used_sum              NUMERIC(14, 2) NOT NULL CHECK (prb_used_sum >= 0),
  prb_avail_sum             NUMERIC(14, 2) NOT NULL CHECK (prb_avail_sum > 0),
  dl_volume_mbit            NUMERIC(16, 4) NOT NULL CHECK (dl_volume_mbit >= 0),
  dl_active_time_sec        NUMERIC(14, 4) NOT NULL CHECK (dl_active_time_sec > 0),
  active_users_avg          INTEGER NOT NULL DEFAULT 0,

  -- Derived Cell-Level KPIs (Generated / Verified during ingestion)
  cssr_pct                  NUMERIC(6, 3) NOT NULL CHECK (cssr_pct BETWEEN 0 AND 100),
  dcr_pct                   NUMERIC(6, 3) NOT NULL CHECK (dcr_pct BETWEEN 0 AND 100),
  prb_util_pct              NUMERIC(6, 3) NOT NULL CHECK (prb_util_pct BETWEEN 0 AND 100),
  dl_throughput_mbps        NUMERIC(8, 3) NOT NULL CHECK (dl_throughput_mbps >= 0),
  health                    health_status NOT NULL,

  -- Timestamp Semantics & Lineage (Blueprint Section 9)
  source_timestamp          TIMESTAMPTZ NOT NULL,
  source_updated_at         TIMESTAMPTZ NOT NULL,
  ingested_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  mapping_version           VARCHAR(24) NOT NULL,
  batch_id                  UUID NOT NULL,

  -- Idempotency Unique Key (Blueprint Section 9.1)
  PRIMARY KEY (cell_id, period_start, rat, kpi_definition_version),
  CHECK (period_end > period_start)
) PARTITION BY RANGE (period_start);

-- Example Monthly Partitions
CREATE TABLE cell_kpi_hourly_2026_12 PARTITION OF cell_kpi_hourly
  FOR VALUES FROM ('2026-12-01 00:00:00+00') TO ('2027-01-01 00:00:00+00');

CREATE TABLE cell_kpi_hourly_2027_01 PARTITION OF cell_kpi_hourly
  FOR VALUES FROM ('2027-01-01 00:00:00+00') TO ('2027-02-01 00:00:00+00');

-- Composite Indexes (Blueprint Section 12)
CREATE INDEX idx_cell_kpi_hourly_cell_period ON cell_kpi_hourly (cell_id, period_start DESC);
CREATE INDEX idx_cell_kpi_hourly_rat_period  ON cell_kpi_hourly (rat, period_start DESC);
CREATE INDEX idx_cell_kpi_hourly_health      ON cell_kpi_hourly (health, period_start DESC);

-- -----------------------------------------------------------------------------
-- 5. ALARM LOG & CONFIG TIMELINE
-- -----------------------------------------------------------------------------
CREATE TABLE alarm_log (
  alarm_id            VARCHAR(64) PRIMARY KEY,
  cell_id             VARCHAR(64) NOT NULL REFERENCES cell_inventory(cell_id),
  vendor              vendor_type NOT NULL,
  alarm_code          VARCHAR(48) NOT NULL,  -- e.g., ALM-26529 (VSWR), ALM-26522 (RTWP)
  alarm_name          VARCHAR(160) NOT NULL,
  severity            VARCHAR(16) NOT NULL CHECK (severity IN ('CRITICAL', 'MAJOR', 'MINOR', 'WARNING')),
  measured_value      VARCHAR(64),
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  raised_at           TIMESTAMPTZ NOT NULL,
  cleared_at          TIMESTAMPTZ
);

CREATE INDEX idx_alarm_log_cell_active ON alarm_log (cell_id, is_active, raised_at DESC);

-- -----------------------------------------------------------------------------
-- 6. HOURLY INCREMENTAL INGESTION, CHECKPOINT, MAPPING & QUARANTINE
-- -----------------------------------------------------------------------------
CREATE TABLE ingestion_source (
  source_id           VARCHAR(64) PRIMARY KEY,
  source_name         VARCHAR(120) NOT NULL,
  vendor              vendor_type NOT NULL,
  dataset_type        VARCHAR(32) NOT NULL CHECK (dataset_type IN ('PM_HOURLY', 'FM_ALARM', 'CM_CONFIG')),
  cadence_minutes     INTEGER NOT NULL DEFAULT 60,
  overlap_hours       SMALLINT NOT NULL DEFAULT 2 CHECK (overlap_hours BETWEEN 1 AND 6),
  is_read_only        BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_read_only = TRUE),
  enabled             BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE schema_mapping (
  mapping_id          VARCHAR(64) PRIMARY KEY,
  source_id           VARCHAR(64) NOT NULL REFERENCES ingestion_source(source_id),
  mapping_version     VARCHAR(24) NOT NULL,
  status              mapping_status NOT NULL DEFAULT 'DRAFT',
  column_map_json     JSONB NOT NULL,
  drift_detected      BOOLEAN NOT NULL DEFAULT FALSE,
  drift_details       JSONB,
  created_by          VARCHAR(64) NOT NULL,
  approved_by         VARCHAR(64),
  published_at        TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Segregation of Duties (Blueprint Section 10.1): Author cannot publish own mapping
  CONSTRAINT chk_mapping_sod CHECK (approved_by IS NULL OR approved_by <> created_by)
);

CREATE TABLE ingestion_job (
  job_id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id           VARCHAR(64) NOT NULL REFERENCES ingestion_source(source_id),
  dataset_type        VARCHAR(32) NOT NULL,
  window_start        TIMESTAMPTZ NOT NULL,
  window_end          TIMESTAMPTZ NOT NULL,
  status              job_status NOT NULL,
  mapping_version     VARCHAR(24) NOT NULL,
  rows_read           INTEGER NOT NULL DEFAULT 0,
  rows_accepted       INTEGER NOT NULL DEFAULT 0,
  rows_quarantined    INTEGER NOT NULL DEFAULT 0,
  rows_deduplicated   INTEGER NOT NULL DEFAULT 0,
  retry_count         SMALLINT NOT NULL DEFAULT 0,
  error_summary       TEXT,
  started_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at         TIMESTAMPTZ
);

CREATE INDEX idx_ingestion_job_source_time ON ingestion_job (source_id, started_at DESC);

CREATE TABLE ingestion_checkpoint (
  source_id                    VARCHAR(64) PRIMARY KEY REFERENCES ingestion_source(source_id),
  dataset_type                 VARCHAR(32) NOT NULL,
  last_successful_period_end   TIMESTAMPTZ NOT NULL,
  last_success_job_id          UUID REFERENCES ingestion_job(job_id),
  source_lag_minutes           INTEGER NOT NULL DEFAULT 0,
  lock_holder                  VARCHAR(128), -- Job lock to prevent overlapping schedules
  lock_expires_at              TIMESTAMPTZ,
  updated_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE staging_cell_kpi (
  staging_id          BIGSERIAL PRIMARY KEY,
  batch_id            UUID NOT NULL REFERENCES ingestion_job(job_id),
  raw_payload         JSONB NOT NULL,
  validation_status   VARCHAR(24) NOT NULL CHECK (validation_status IN ('PENDING', 'VALID', 'QUARANTINED')),
  ingested_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE quarantine_record (
  quarantine_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id            UUID NOT NULL REFERENCES ingestion_job(job_id),
  source_id           VARCHAR(64) NOT NULL REFERENCES ingestion_source(source_id),
  cell_id_hint        VARCHAR(64),
  period_start_hint   TIMESTAMPTZ,
  reason_code         quarantine_reason NOT NULL,
  safe_diagnostic     TEXT NOT NULL,
  payload             JSONB NOT NULL,
  reprocessed         BOOLEAN NOT NULL DEFAULT FALSE,
  reprocessed_at      TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_quarantine_reprocessed ON quarantine_record (reprocessed, reason_code, created_at DESC);

-- -----------------------------------------------------------------------------
-- 7. AGENTIC AI RCA CASES & HUMAN-IN-THE-LOOP (HITL) GOVERNANCE
-- -----------------------------------------------------------------------------
CREATE TABLE rca_case (
  case_id               VARCHAR(64) PRIMARY KEY,
  area_id               VARCHAR(64) NOT NULL REFERENCES area_event_map(area_id),
  cell_id               VARCHAR(64) NOT NULL REFERENCES cell_inventory(cell_id),
  period_start          TIMESTAMPTZ NOT NULL,
  status                rca_case_status NOT NULL DEFAULT 'DETECTED',
  fault_category        VARCHAR(48) NOT NULL, -- HARDWARE_FAULT | CAPACITY_CONGESTION | RF_OPTIMIZATION | MULTI_FACTOR
  primary_cause         TEXT NOT NULL,
  secondary_cause       TEXT,
  triage_model          VARCHAR(64) NOT NULL,
  synthesis_model       VARCHAR(64) NOT NULL,
  triage_json           JSONB NOT NULL,
  tool_trace_json       JSONB NOT NULL,
  sop_citations         JSONB NOT NULL,
  short_term_action     JSONB NOT NULL,       -- { actionType, prohibitRfTuning, mmlDraft, ticketDraft, vendorSyntaxValid }
  long_term_plan        JSONB NOT NULL,
  -- Episodic Memory Embedding (Optional pgvector for Section 8.2):
  -- case_embedding     VECTOR(768),
  created_by            VARCHAR(64) NOT NULL, -- User or AI_PIPELINE actor who initiated draft
  approved_by           VARCHAR(64),
  decision_comment      TEXT,
  decided_at            TIMESTAMPTZ,
  post_check_due_at     TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Database-level Segregation of Duties: Creator cannot approve own RCA draft
  CONSTRAINT chk_rca_no_self_approval CHECK (approved_by IS NULL OR approved_by <> created_by)
);

CREATE INDEX idx_rca_case_status_time ON rca_case (status, created_at DESC);
CREATE INDEX idx_rca_case_cell ON rca_case (cell_id, period_start DESC);

-- -----------------------------------------------------------------------------
-- 8. RBAC USERS, PERMISSIONS & IMMUTABLE AUDIT LOG
-- -----------------------------------------------------------------------------
CREATE TABLE app_user (
  user_id             VARCHAR(64) PRIMARY KEY,
  email               VARCHAR(180) UNIQUE NOT NULL,
  display_name        VARCHAR(120) NOT NULL,
  role                rbac_role NOT NULL,
  department          VARCHAR(80) NOT NULL,
  auth_provider       VARCHAR(32) NOT NULL DEFAULT 'SSO_AD', -- SSO_AD | LDAP | LOCAL
  is_enabled          BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at       TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE role_permission (
  role                rbac_role NOT NULL,
  permission_code     VARCHAR(80) NOT NULL, -- e.g. 'overview:read', 'rca:approve', 'mapping:publish'
  PRIMARY KEY (role, permission_code)
);

CREATE TABLE audit_log (
  audit_id            BIGSERIAL PRIMARY KEY,
  actor_user_id       VARCHAR(64) NOT NULL,
  actor_role          rbac_role NOT NULL,
  action              VARCHAR(80) NOT NULL,
  object_type         VARCHAR(64) NOT NULL,
  object_id           VARCHAR(128) NOT NULL,
  outcome             VARCHAR(24) NOT NULL CHECK (outcome IN ('ALLOWED', 'DENIED', 'SOD_BLOCKED', 'ERROR')),
  reason              TEXT,
  source_ip           INET,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_log_time ON audit_log (created_at DESC);
CREATE INDEX idx_audit_log_actor ON audit_log (actor_user_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 9. MATERIALIZED VIEW FOR EXECUTIVE OVERVIEW (RATIO-OF-SUMS ROLL-UP)
-- Refresh asynchronously after each hourly batch commit (CONCURRENTLY).
-- -----------------------------------------------------------------------------
CREATE MATERIALIZED VIEW mv_network_overview_hourly AS
SELECT
  k.period_start,
  k.rat,
  COUNT(*) AS total_cells,
  COUNT(*) FILTER (WHERE k.health = 'HEALTHY')  AS healthy_cells,
  COUNT(*) FILTER (WHERE k.health = 'DEGRADED') AS degraded_cells,
  COUNT(*) FILTER (WHERE k.health = 'CRITICAL') AS critical_cells,
  ROUND(100.0 * SUM(k.cssr_numerator) / NULLIF(SUM(k.cssr_denominator), 0), 3) AS cssr_ratio_pct,
  ROUND(100.0 * SUM(k.dcr_numerator)  / NULLIF(SUM(k.dcr_denominator), 0), 3)  AS dcr_ratio_pct,
  ROUND(100.0 * SUM(k.prb_used_sum)   / NULLIF(SUM(k.prb_avail_sum), 0), 3)    AS prb_weighted_pct,
  ROUND(SUM(k.dl_volume_mbit)         / NULLIF(SUM(k.dl_active_time_sec), 0), 3) AS dl_thput_weighted_mbps,
  MAX(k.ingested_at) AS latest_ingested_at
FROM cell_kpi_hourly k
GROUP BY k.period_start, k.rat;

CREATE UNIQUE INDEX idx_mv_network_overview_pk
  ON mv_network_overview_hourly (period_start, rat);

-- -----------------------------------------------------------------------------
-- 10. SERVING CELL MANAGEMENT & MASS TRANSPORTATION BOUNDARIES (POSTGIS)
-- Supports OpenStreetMap (OSM) location groups, offline drawn polygons,
-- imported GeoJSON/WKT polygons, and master data sync for area KPI roll-ups.
-- -----------------------------------------------------------------------------
CREATE TYPE mass_transit_category AS ENUM (
  'MAIN_ROAD',
  'EXPRESSWAY',
  'TRANSIT_RAIL_LINE',
  'INTERCITY_RAIL_LINE',
  'TOLL_PLAZA',
  'TRANSIT_STATION',
  'RAILWAY_STATION',
  'BUS_TERMINAL',
  'FERRY_PIER',
  'AIRPORT'
);

CREATE TABLE location_boundary (
  zone_id             VARCHAR(64) PRIMARY KEY,
  name_th             VARCHAR(180) NOT NULL,
  name_en             VARCHAR(180) NOT NULL,
  category            mass_transit_category NOT NULL,
  source_type         VARCHAR(32) NOT NULL CHECK (source_type IN ('OSM_OPEN_SOURCE', 'DRAWN_POLYGON', 'IMPORTED_POLYGON')),
  osm_ref             VARCHAR(64),
  route_code          VARCHAR(32),
  buffer_meters       INTEGER NOT NULL DEFAULT 250 CHECK (buffer_meters BETWEEN 0 AND 5000),
  boundary_geojson    JSONB NOT NULL,
  -- Enable with PostGIS for ST_Intersects / ST_DWithin spatial serving-cell discovery:
  -- boundary_geom    GEOMETRY(Polygon, 4326),
  area_sq_km          NUMERIC(10, 4) NOT NULL DEFAULT 0,
  updated_by          VARCHAR(64) NOT NULL,
  master_synced_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE serving_cell_master (
  zone_id             VARCHAR(64) NOT NULL REFERENCES location_boundary(zone_id) ON DELETE CASCADE,
  cell_id             VARCHAR(64) NOT NULL REFERENCES cell_inventory(cell_id),
  assignment_type     VARCHAR(24) NOT NULL CHECK (assignment_type IN ('INSIDE_POLYGON', 'BEAM_INTERSECT', 'BUFFER_PROXIMITY', 'MANUAL')),
  distance_meters     INTEGER NOT NULL DEFAULT 0,
  overlap_score_pct   NUMERIC(5, 2) NOT NULL DEFAULT 100.00,
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  synced_by           VARCHAR(64) NOT NULL,
  synced_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (zone_id, cell_id)
);

CREATE INDEX idx_serving_cell_master_cell ON serving_cell_master (cell_id, is_active);
CREATE INDEX idx_location_boundary_cat ON location_boundary (category);

-- -----------------------------------------------------------------------------
-- 11. SITE LOCATION MASTER (SLIMS PWS RADIO — v_slims_pws_radio)
-- Supports template upload with atomic Insert/Update (ON CONFLICT DO UPDATE)
-- and full update lineage (updated_by, updated_at, last_action).
-- -----------------------------------------------------------------------------
CREATE TABLE v_slims_pws_radio (
  trans_date          VARCHAR(32),
  date_time           VARCHAR(32),
  location_id         VARCHAR(32) NOT NULL,
  location_code       VARCHAR(32),
  location_name_th    VARCHAR(255),
  location_name_en    VARCHAR(255),
  latitude_wgs84      NUMERIC(10, 6),
  longitude_wgs84     NUMERIC(10, 6),
  tumbol              VARCHAR(120),
  amphur              VARCHAR(120),
  province            VARCHAR(120),
  network_region      VARCHAR(32),
  region              VARCHAR(32),
  site_code           VARCHAR(64) NOT NULL,
  site_name_th        VARCHAR(255),
  site_name_en        VARCHAR(255),
  activity            VARCHAR(64),
  system              VARCHAR(32) NOT NULL,
  site_type           VARCHAR(64),
  station_type        VARCHAR(64),
  msc                 VARCHAR(64),
  bsc                 VARCHAR(64),
  mc_zone             VARCHAR(128),
  company             VARCHAR(64),
  status              VARCHAR(32),
  cfms_description    TEXT,
  brand               VARCHAR(64),
  model               VARCHAR(64),
  -- Audit & Lineage Columns
  updated_by_user_id  VARCHAR(64) NOT NULL,
  updated_by_name     VARCHAR(120) NOT NULL,
  updated_by_role     rbac_role NOT NULL,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_action         VARCHAR(16) NOT NULL CHECK (last_action IN ('INSERT', 'UPDATE')),
  PRIMARY KEY (location_id, site_code, system)
);

CREATE INDEX idx_slims_pws_radio_region_prov ON v_slims_pws_radio (region, province);
CREATE INDEX idx_slims_pws_radio_site_code ON v_slims_pws_radio (site_code);
CREATE INDEX idx_slims_pws_radio_updated_at ON v_slims_pws_radio (updated_at DESC);

