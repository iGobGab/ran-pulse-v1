import type { PermissionCode, RbacRole } from '../shared/types.ts';

export const ALL_PERMISSIONS: Array<{
  code: PermissionCode;
  label: string;
  scope: string;
}> = [
  { code: 'overview:read', label: 'Executive Overview', scope: 'Read' },
  { code: 'area_cell:read', label: 'Area, Event & Cell KPI', scope: 'Read' },
  { code: 'rca:read', label: 'RCA Evidence & Drafts', scope: 'Read' },
  { code: 'rca:draft', label: 'Run AI RCA & Draft Plan', scope: 'Operational' },
  { code: 'rca:approve', label: 'Approve / Reject RCA (SoD)', scope: 'Governance' },
  { code: 'rca:dispatch_ticket', label: 'Dispatch Approved OM Ticket', scope: 'Operational' },
  { code: 'noc:acknowledge', label: 'Acknowledge / Escalate Case', scope: 'Operational' },
  { code: 'serving_cell:read', label: 'View Serving Cell & Boundary Map', scope: 'Read' },
  { code: 'serving_cell:manage', label: 'Edit Polygons & Sync Serving Cell Master', scope: 'Operational' },
  { code: 'site_location:read', label: 'View Site Locations (v_slims_pws_radio)', scope: 'Read' },
  { code: 'site_location:manage', label: 'Upload & Upsert Site Locations', scope: 'Operational' },
  { code: 'dataops:read', label: 'Data Ops, Jobs & Quarantine', scope: 'Read' },
  { code: 'dataops:retry_reprocess', label: 'Retry Batch / Reprocess Quarantine', scope: 'Operational' },
  { code: 'mapping:test', label: 'Dry-run Schema Mapping Test', scope: 'Operational' },
  { code: 'mapping:publish', label: 'Publish Schema Mapping (SoD)', scope: 'Governance' },
  { code: 'admin:users_read', label: 'View Users & Permission Matrix', scope: 'Admin' },
  { code: 'admin:users_manage', label: 'Create / Edit / Disable Users', scope: 'Admin' },
  { code: 'admin:roles_manage', label: 'Manage Role Permissions Matrix', scope: 'Admin' },
  { code: 'admin:mode_manage', label: 'Admin Mode (Live / Test & Switch User)', scope: 'Admin' },
  { code: 'audit:read', label: 'View Security Audit Trail', scope: 'Admin' },
];

// Strictly enforces Blueprint Section 10.1 RBAC Table (Default Deny + Least Privilege + SoD)
export const ROLE_PERMISSION_MATRIX: Record<RbacRole, PermissionCode[]> = {
  MANAGEMENT: [
    'overview:read',
    'area_cell:read',
    'rca:read',
    'rca:approve',
    'serving_cell:read',
    'site_location:read',
    'audit:read',
  ],
  RF_ENGINEER: [
    'overview:read',
    'area_cell:read',
    'rca:read',
    'rca:draft',
    'serving_cell:read',
    'serving_cell:manage',
    'site_location:read',
    'site_location:manage',
  ],
  NOC: [
    'overview:read',
    'area_cell:read',
    'rca:read',
    'noc:acknowledge',
    'serving_cell:read',
    'site_location:read',
  ],
  OM: [
    'overview:read',
    'area_cell:read',
    'rca:read',
    'rca:dispatch_ticket',
    'serving_cell:read',
    'site_location:read',
  ],
  DATA_ENGINEER: [
    'overview:read',
    'serving_cell:read',
    'serving_cell:manage',
    'site_location:read',
    'site_location:manage',
    'dataops:read',
    'dataops:retry_reprocess',
    'mapping:test',
    'mapping:publish',
  ],
  APPROVER: [
    'overview:read',
    'area_cell:read',
    'rca:read',
    'rca:approve',
    'serving_cell:read',
    'site_location:read',
    'mapping:publish',
    'audit:read',
  ],
  ADMINISTRATOR: [
    'overview:read',
    'area_cell:read',
    'rca:read',
    'serving_cell:read',
    'site_location:read',
    'site_location:manage',
    'dataops:read',
    'admin:users_read',
    'admin:users_manage',
    'admin:roles_manage',
    'admin:mode_manage',
    'audit:read',
  ],
};

export function cloneRolePermissionMatrix(): Record<RbacRole, PermissionCode[]> {
  return Object.fromEntries(
    (Object.keys(ROLE_PERMISSION_MATRIX) as RbacRole[]).map((role) => [
      role,
      [...ROLE_PERMISSION_MATRIX[role]],
    ])
  ) as Record<RbacRole, PermissionCode[]>;
}

export function roleHasPermission(
  role: RbacRole,
  permission: PermissionCode,
  matrix: Record<RbacRole, PermissionCode[]> = ROLE_PERMISSION_MATRIX
): boolean {
  const perms = matrix[role];
  if (!perms) return false;
  return perms.includes(permission);
}

export const ROLE_DESCRIPTIONS: Record<RbacRole, { label: string; summary: string }> = {
  MANAGEMENT: {
    label: 'Management',
    summary: 'Executive Overview, approved reports & policy-level approval. Cannot alter mappings or KPIs.',
  },
  RF_ENGINEER: {
    label: 'RF Engineer',
    summary: 'Full KPI/Alarm/Event drill-down & Agentic AI RCA drafting. Cannot self-approve own drafts.',
  },
  NOC: {
    label: 'NOC Operator',
    summary: 'Hourly monitoring, alert triage, and case escalation. Read-only on KPI definitions & mappings.',
  },
  OM: {
    label: 'OM Field Ops',
    summary: 'Dispatches approved OM field tickets and reviews approved MML drafts. No live MML execution.',
  },
  DATA_ENGINEER: {
    label: 'Data Engineer',
    summary: 'Monitors watermarks, retries failed batches, reprocesses quarantine & tests schema mappings (SoD on publish).',
  },
  APPROVER: {
    label: 'Approver (HITL)',
    summary: 'Reviews RCA evidence & audit logs; approves, rejects, or requests revision (SoD enforced).',
  },
  ADMINISTRATOR: {
    label: 'Administrator',
    summary: 'Manages user accounts, roles, and security audit logs. Does not hold automatic business approval rights.',
  },
};
