import type {
  AlarmRecord,
  AppUser,
  AreaEvent,
  AuditLogEntry,
  CellHourlyPoint,
  CellInventory,
  ConfigChangeEvent,
  HealthStatus,
  IngestionCheckpoint,
  IngestionJob,
  QuarantineRecord,
  RcaCase,
  SchemaMapping,
  SopDocument,
} from '../shared/types.ts';

// Deterministic KPI Threshold Policy (Blueprint Section 3, Step 2)
export const KPI_THRESHOLDS = {
  CSSR_MIN_PCT: 98.0,
  DCR_MAX_PCT: 1.5,
  PRB_MAX_PCT: 85.0,
  THPUT_MIN_MBPS: 8.0,
};

export function evaluateBreachedRules(kpi: {
  cssrPct: number;
  dcrPct: number;
  prbUtilPct: number;
  dlThroughputMbps: number;
}): { health: HealthStatus; breachedRules: string[] } {
  const breached: string[] = [];
  if (kpi.cssrPct < KPI_THRESHOLDS.CSSR_MIN_PCT) {
    breached.push(`CSSR ${kpi.cssrPct.toFixed(2)}% < ${KPI_THRESHOLDS.CSSR_MIN_PCT}%`);
  }
  if (kpi.dcrPct > KPI_THRESHOLDS.DCR_MAX_PCT) {
    breached.push(`DCR ${kpi.dcrPct.toFixed(2)}% > ${KPI_THRESHOLDS.DCR_MAX_PCT}%`);
  }
  if (kpi.prbUtilPct > KPI_THRESHOLDS.PRB_MAX_PCT) {
    breached.push(`PRB Util ${kpi.prbUtilPct.toFixed(1)}% > ${KPI_THRESHOLDS.PRB_MAX_PCT}%`);
  }
  if (kpi.dlThroughputMbps < KPI_THRESHOLDS.THPUT_MIN_MBPS && kpi.prbUtilPct > 80) {
    breached.push(`DL Throughput ${kpi.dlThroughputMbps.toFixed(1)} Mbps < ${KPI_THRESHOLDS.THPUT_MIN_MBPS} Mbps`);
  }

  let health: HealthStatus = 'HEALTHY';
  if (kpi.cssrPct < 95.0 || kpi.dcrPct > 2.5 || kpi.prbUtilPct > 90.0) {
    health = 'CRITICAL';
  } else if (breached.length > 0) {
    health = 'DEGRADED';
  }
  return { health, breachedRules: breached };
}

export const AREAS: AreaEvent[] = [
  {
    areaId: 'Ratchaprasong_Zone',
    areaName: 'Ratchaprasong Zone',
    region: 'Bangkok Central',
    eventName: 'Countdown Concert',
    eventType: 'CONCERT',
    isActiveEvent: true,
    eventStartAt: '2026-12-25T10:00:00+07:00',
    eventEndAt: '2026-12-26T02:00:00+07:00',
    expectedCrowdK: 145,
    description: 'High-density outdoor concert corridor along Ratchadamri Rd. Special event capacity cells active.',
  },
  {
    areaId: 'Siam_Commercial',
    areaName: 'Siam Commercial District',
    region: 'Bangkok Central',
    eventName: 'Normal Peak Hour',
    eventType: 'NORMAL',
    isActiveEvent: false,
    eventStartAt: null,
    eventEndAt: null,
    expectedCrowdK: 68,
    description: 'Dense indoor/outdoor shopping & transit hub with sustained weekday/evening downlink load.',
  },
  {
    areaId: 'Bangna_Exhibition',
    areaName: 'Bangna Exhibition Hall',
    region: 'Bangkok East',
    eventName: 'Tech Expo 2026',
    eventType: 'EXHIBITION',
    isActiveEvent: true,
    eventStartAt: '2026-12-25T09:00:00+07:00',
    eventEndAt: '2026-12-27T20:00:00+07:00',
    expectedCrowdK: 52,
    description: 'Indoor steel-truss convention hall hosting Tech Expo 2026 with multi-layer 5G N2600 + 4G DAS.',
  },
  {
    areaId: 'Silom_CBD',
    areaName: 'Silom Financial CBD',
    region: 'Bangkok Central',
    eventName: 'Normal Business Operation',
    eventType: 'NORMAL',
    isActiveEvent: false,
    eventStartAt: null,
    eventEndAt: null,
    expectedCrowdK: 44,
    description: 'Baseline control district showing nominal 3G/4G/5G performance for ratio-of-sums benchmarking.',
  },
];

export const CELLS: CellInventory[] = [
  // Scenario 1: Ratchaprasong_Zone — Countdown Concert (Culprit: BKK002L21_2 Huawei)
  {
    cellId: 'BKK002L21_2',
    siteId: 'BKK002',
    areaId: 'Ratchaprasong_Zone',
    rat: '4G',
    vendor: 'Huawei',
    frequencyBand: 'L2100',
    sectorAzimuth: 120,
    maxTxPowerDbm: 46,
    pci: 214,
    lat: 13.7448,
    lng: 100.5404,
    locationLabelTh: 'แยกราชประสงค์ – เซ็นทรัลเวิลด์',
    roadBadge: 'BTS-CEN',
    isCulpritScenario: true,
  },
  {
    cellId: 'BKK002L18_1',
    siteId: 'BKK002',
    areaId: 'Ratchaprasong_Zone',
    rat: '4G',
    vendor: 'Huawei',
    frequencyBand: 'L1800',
    sectorAzimuth: 0,
    maxTxPowerDbm: 46,
    pci: 212,
    lat: 13.7462,
    lng: 100.5418,
    locationLabelTh: 'สถานี BTS ชิดลม – ถ.เพลินจิต',
    roadBadge: 'Rd.No. 3',
  },
  {
    cellId: 'BKK002N26_1',
    siteId: 'BKK002',
    areaId: 'Ratchaprasong_Zone',
    rat: '5G',
    vendor: 'Huawei',
    frequencyBand: 'N2600',
    sectorAzimuth: 120,
    maxTxPowerDbm: 49,
    pci: 618,
    lat: 13.7455,
    lng: 100.5396,
    locationLabelTh: 'สกายวอล์กราชประสงค์ 5G',
    roadBadge: 'BTS-G',
  },
  {
    cellId: 'BKK002U21_1',
    siteId: 'BKK002',
    areaId: 'Ratchaprasong_Zone',
    rat: '3G',
    vendor: 'Huawei',
    frequencyBand: 'U2100',
    sectorAzimuth: 120,
    maxTxPowerDbm: 43,
    pci: 108,
    lat: 13.7441,
    lng: 100.5432,
    locationLabelTh: 'ถ.ราชดำริ – ประตูน้ำ',
    roadBadge: 'Rd.No. 3',
  },

  // Scenario 2: Siam_Commercial — Normal Peak Hour (Culprit: BKK003L18_3 Huawei)
  {
    cellId: 'BKK003L18_3',
    siteId: 'BKK003',
    areaId: 'Siam_Commercial',
    rat: '4G',
    vendor: 'Huawei',
    frequencyBand: 'L1800',
    sectorAzimuth: 240,
    maxTxPowerDbm: 46,
    pci: 309,
    lat: 13.7458,
    lng: 100.5342,
    locationLabelTh: 'สถานี BTS สยาม – สยามพารากอน',
    roadBadge: 'BTS-CEN',
    isCulpritScenario: true,
  },
  {
    cellId: 'BKK003L21_3',
    siteId: 'BKK003',
    areaId: 'Siam_Commercial',
    rat: '4G',
    vendor: 'Huawei',
    frequencyBand: 'L2100',
    sectorAzimuth: 240,
    maxTxPowerDbm: 46,
    pci: 310,
    lat: 13.7445,
    lng: 100.5330,
    locationLabelTh: 'สยามสแควร์ – ถ.พระราม 1',
    roadBadge: 'BTS-G',
  },
  {
    cellId: 'BKK003N26_3',
    siteId: 'BKK003',
    areaId: 'Siam_Commercial',
    rat: '5G',
    vendor: 'Huawei',
    frequencyBand: 'N2600',
    sectorAzimuth: 240,
    maxTxPowerDbm: 49,
    pci: 721,
    lat: 13.7468,
    lng: 100.5356,
    locationLabelTh: 'BTS สยาม ชานชาลา 5G',
    roadBadge: 'BTS-CEN',
  },
  {
    cellId: 'BKK003U21_2',
    siteId: 'BKK003',
    areaId: 'Siam_Commercial',
    rat: '3G',
    vendor: 'Huawei',
    frequencyBand: 'U2100',
    sectorAzimuth: 180,
    maxTxPowerDbm: 43,
    pci: 114,
    lat: 13.7429,
    lng: 100.5352,
    locationLabelTh: 'จุฬาฯ – ถ.พญาไท',
    roadBadge: 'Rd.No. 3',
  },

  // Scenario 3: Bangna_Exhibition — Tech Expo 2026 (Culprit: BKK004N26_1 ZTE)
  {
    cellId: 'BKK004N26_1',
    siteId: 'BKK004',
    areaId: 'Bangna_Exhibition',
    rat: '5G',
    vendor: 'ZTE',
    frequencyBand: 'N2600',
    sectorAzimuth: 45,
    maxTxPowerDbm: 49,
    pci: 482,
    lat: 13.6702,
    lng: 100.6088,
    locationLabelTh: 'ไบเทค บางนา – แยกบางนา (Tech Expo)',
    roadBadge: 'EXP-1',
    isCulpritScenario: true,
  },
  {
    cellId: 'BKK004L21_1',
    siteId: 'BKK004',
    areaId: 'Bangna_Exhibition',
    rat: '4G',
    vendor: 'ZTE',
    frequencyBand: 'L2100',
    sectorAzimuth: 45,
    maxTxPowerDbm: 46,
    pci: 480,
    lat: 13.6685,
    lng: 100.6054,
    locationLabelTh: 'สถานี BTS บางนา – ถ.สุขุมวิท',
    roadBadge: 'BTS-G',
  },
  {
    cellId: 'BKK004N07_1',
    siteId: 'BKK004',
    areaId: 'Bangna_Exhibition',
    rat: '5G',
    vendor: 'ZTE',
    frequencyBand: 'N700',
    sectorAzimuth: 45,
    maxTxPowerDbm: 46,
    pci: 484,
    lat: 13.6728,
    lng: 100.6075,
    locationLabelTh: 'ทางด่วนบางนา – ถ.เทพรัตน',
    roadBadge: 'EXP-1',
  },

  // Control Area: Silom_CBD + Mass Transit Hubs
  {
    cellId: 'BKK005L18_1',
    siteId: 'BKK005',
    areaId: 'Silom_CBD',
    rat: '4G',
    vendor: 'Huawei',
    frequencyBand: 'L1800',
    sectorAzimuth: 90,
    maxTxPowerDbm: 46,
    pci: 501,
    lat: 13.7192,
    lng: 100.5152,
    locationLabelTh: 'ท่าเรือสาทร – BTS สะพานตากสิน',
    roadBadge: 'PIER-CEN',
  },
  {
    cellId: 'BKK005N26_1',
    siteId: 'BKK005',
    areaId: 'Silom_CBD',
    rat: '5G',
    vendor: 'ZTE',
    frequencyBand: 'N2600',
    sectorAzimuth: 90,
    maxTxPowerDbm: 49,
    pci: 812,
    lat: 13.7185,
    lng: 100.5168,
    locationLabelTh: 'สะพานตากสิน – ริมแม่น้ำเจ้าพระยา 5G',
    roadBadge: 'PIER-CEN',
  },
  {
    cellId: 'BKK005U21_1',
    siteId: 'BKK005',
    areaId: 'Silom_CBD',
    rat: '3G',
    vendor: 'Huawei',
    frequencyBand: 'U2100',
    sectorAzimuth: 90,
    maxTxPowerDbm: 43,
    pci: 121,
    lat: 13.7392,
    lng: 100.5588,
    locationLabelTh: 'แยกอโศก – ถ.สุขุมวิท',
    roadBadge: 'Rd.No. 3',
  },

  // Additional Mass Transportation Corridor Cells (Airports, Toll Plaza, Rail & Bus Terminals)
  {
    cellId: 'BKK006L21_1',
    siteId: 'BKK006',
    areaId: 'Ratchaprasong_Zone',
    rat: '4G',
    vendor: 'Huawei',
    frequencyBand: 'L2100',
    sectorAzimuth: 180,
    maxTxPowerDbm: 46,
    pci: 241,
    lat: 13.7632,
    lng: 100.5554,
    locationLabelTh: 'ด่านทางด่วนดินแดง – ถ.วิภาวดี',
    roadBadge: 'TOLL-DD',
  },
  {
    cellId: 'BKK006N26_2',
    siteId: 'BKK006',
    areaId: 'Ratchaprasong_Zone',
    rat: '5G',
    vendor: 'Huawei',
    frequencyBand: 'N2600',
    sectorAzimuth: 150,
    maxTxPowerDbm: 49,
    pci: 642,
    lat: 13.7618,
    lng: 100.5568,
    locationLabelTh: 'ทางพิเศษเฉลิมมหานคร ดินแดง 5G',
    roadBadge: 'EXP-1',
  },
  {
    cellId: 'BKK007L18_1',
    siteId: 'BKK007',
    areaId: 'Silom_CBD',
    rat: '4G',
    vendor: 'Huawei',
    frequencyBand: 'L1800',
    sectorAzimuth: 30,
    maxTxPowerDbm: 46,
    pci: 344,
    lat: 13.8042,
    lng: 100.5425,
    locationLabelTh: 'สถานีกลางกรุงเทพอภิวัฒน์ (บางซื่อ)',
    roadBadge: 'SRT-BGS',
  },
  {
    cellId: 'BKK007N26_1',
    siteId: 'BKK007',
    areaId: 'Silom_CBD',
    rat: '5G',
    vendor: 'Huawei',
    frequencyBand: 'N2600',
    sectorAzimuth: 60,
    maxTxPowerDbm: 49,
    pci: 745,
    lat: 13.8128,
    lng: 100.5498,
    locationLabelTh: 'สถานีขนส่งหมอชิต 2 – BTS จตุจักร',
    roadBadge: 'BUS-MC2',
  },
  {
    cellId: 'BKK008L21_1',
    siteId: 'BKK008',
    areaId: 'Bangna_Exhibition',
    rat: '4G',
    vendor: 'ZTE',
    frequencyBand: 'L2100',
    sectorAzimuth: 90,
    maxTxPowerDbm: 46,
    pci: 492,
    lat: 13.6924,
    lng: 100.7501,
    locationLabelTh: 'ท่าอากาศยานสุวรรณภูมิ อาคารผู้โดยสาร',
    roadBadge: 'BKK',
  },
  {
    cellId: 'BKK008N26_1',
    siteId: 'BKK008',
    areaId: 'Bangna_Exhibition',
    rat: '5G',
    vendor: 'ZTE',
    frequencyBand: 'N2600',
    sectorAzimuth: 270,
    maxTxPowerDbm: 49,
    pci: 892,
    lat: 13.6902,
    lng: 100.7485,
    locationLabelTh: 'สุวรรณภูมิ Concourse & SAT-1 5G',
    roadBadge: 'BKK',
  },
  {
    cellId: 'BKK009L18_2',
    siteId: 'BKK009',
    areaId: 'Silom_CBD',
    rat: '4G',
    vendor: 'Huawei',
    frequencyBand: 'L1800',
    sectorAzimuth: 210,
    maxTxPowerDbm: 46,
    pci: 518,
    lat: 13.9135,
    lng: 100.6042,
    locationLabelTh: 'ท่าอากาศยานดอนเมือง Terminal 1-2',
    roadBadge: 'DMK',
  },
  {
    cellId: 'BKK009N26_2',
    siteId: 'BKK009',
    areaId: 'Silom_CBD',
    rat: '5G',
    vendor: 'Huawei',
    frequencyBand: 'N2600',
    sectorAzimuth: 195,
    maxTxPowerDbm: 49,
    pci: 851,
    lat: 13.9102,
    lng: 100.6012,
    locationLabelTh: 'ทางรถไฟสายเหนือ – สถานีดอนเมือง 5G',
    roadBadge: 'SRT-N',
  },
];

// Active & Historical Alarms (Blueprint Section 4)
export const ALARMS: AlarmRecord[] = [
  {
    alarmId: 'ALM-20261225-001',
    cellId: 'BKK002L21_2',
    vendor: 'Huawei',
    alarmCode: 'ALM-26529',
    alarmName: 'RF Unit VSWR Threshold Crossed',
    severity: 'CRITICAL',
    measuredValue: 'VSWR = 1.85 (Threshold <= 1.50)',
    isActive: true,
    raisedAt: '2026-12-25T17:12:00+07:00',
    clearedAt: null,
  },
  {
    alarmId: 'ALM-20261225-002',
    cellId: 'BKK002L21_2',
    vendor: 'Huawei',
    alarmCode: 'ALM-26522',
    alarmName: 'RF Unit RX Channel RTWP/RSSI Unbalanced / High',
    severity: 'MAJOR',
    measuredValue: 'RTWP = -86.4 dBm (Baseline -104 dBm)',
    isActive: true,
    raisedAt: '2026-12-25T17:18:00+07:00',
    clearedAt: null,
  },
  {
    alarmId: 'ALM-20261225-003',
    cellId: 'BKK002N26_1',
    vendor: 'Huawei',
    alarmCode: 'ALM-26235',
    alarmName: 'BBU Optical Module Temperature Warning',
    severity: 'WARNING',
    measuredValue: '68.5 C',
    isActive: false,
    raisedAt: '2026-12-25T14:05:00+07:00',
    clearedAt: '2026-12-25T15:20:00+07:00',
  },
];

export const CONFIG_CHANGES: ConfigChangeEvent[] = [
  {
    changeId: 'CHG-8841',
    cellId: 'BKK004N26_1',
    parameter: 'NR_PCI_MOD3_GROUP / Neighbor Auto-Add',
    oldValue: 'PCI=482 (Static)',
    newValue: 'Temporary Expo Portable Cell BKK099N26_1 Activated Nearby (PCI=482)',
    changedBy: 'Event Deployment Team',
    changedAt: '2026-12-25T15:00:00+07:00',
  },
  {
    changeId: 'CHG-8837',
    cellId: 'BKK003L18_3',
    parameter: 'InterFreqMlbSwitch',
    oldValue: 'OFF (Disabled after maintenance)',
    newValue: 'OFF (Pending RF Approval)',
    changedBy: 'Nightly Baseline Audit',
    changedAt: '2026-12-25T03:30:00+07:00',
  },
];

// RAN_SOP_Guide Knowledge Base (Vendor-scoped RAG corpus — Blueprint Sections 3, 4 & 7)
export const RAN_SOP_GUIDE: SopDocument[] = [
  {
    sopId: 'SOP-HW-001',
    title: 'Hardware Fault & RF Feeder Alarm Protocol (VSWR / RTWP)',
    vendor: 'Huawei',
    rat: 'ALL',
    category: 'HARDWARE_FAULT',
    content:
      'When Active Alarms indicate RF Unit VSWR Threshold Crossed (>1.5) or RTWP High (>-92 dBm) accompanied by sudden CSSR drop (<98%) and DCR spike (>1.5%), root cause is physical RF path degradation (loose jumper, water ingress, or damaged feeder/RRU). RF Engineers MUST NOT adjust TX power, tilt, or handover parameters as software tuning masks physical hardware failure and degrades neighbor cells.',
    mmlTemplates: [
      '/* DO NOT EXECUTE RF PARAMETER TUNING WHILE ACTIVE VSWR/RTWP ALARM EXISTS */',
      'DSP VSWR:CN=0,SRN=60,SN=0;',
      'DSP RRU:CN=0,SRN=60,SN=0;',
    ],
    guardrails: [
      'PROHIBITED: Do not issue MOD PDSCHCFG, MOD CELLOP, or tilt adjustments while VSWR/RTWP alarm is active.',
      'MANDATORY: Dispatch P1 Urgent OM Field Ticket for physical jumper/feeder/RRU inspection.',
      'LONG-TERM: Perform feeder sweep test and provision redundant backup layer for major public events.',
    ],
  },
  {
    sopId: 'SOP-CAP-002',
    title: 'Huawei 4G High PRB Utilization & Inter-Frequency MLB Offloading',
    vendor: 'Huawei',
    rat: '4G',
    category: 'CAPACITY_CONGESTION',
    content:
      'When PRB Utilization exceeds 85% and DL User Throughput drops below 8 Mbps with ZERO active hardware alarms while adjacent co-sector layers (e.g., L2100 or N2600) remain below 65% PRB load, classify as Capacity Congestion. Immediate mitigation is enabling Inter-Frequency Mobility Load Balancing (MLB) to offload excess traffic to adjacent layers without hardware dispatch.',
    mmlTemplates: [
      'LST CELLALGOSWITCH:LocalCellId=3;',
      'MOD CELLALGOSWITCH:LocalCellId=3,MlbAlgoSwitch=InterFreqIdleMlbSwitch-1&InterFreqBlindMlbSwitch-1;',
      'MOD CELLMLB:LocalCellId=3,InterFreqMlbThd=75,LoadOffset=10,InterFreqMlbUeNumThd=35;',
    ],
    guardrails: [
      'Verify adjacent co-sector target layer (L2100/N2600) PRB utilization is <70% before enabling MLB.',
      'All MML commands require Approver HITL sign-off; no automated execution in MVP.',
      'Long-term remediation: Add Carrier (L2600/N2600) or deploy Indoor Small Cell / LampSite.',
    ],
  },
  {
    sopId: 'SOP-RF-003',
    title: 'ZTE 5G NR CSSR/DCR Degradation with Normal PRB (Interference, PCI Conflict & Neighbor Audit)',
    vendor: 'ZTE',
    rat: '5G',
    category: 'RF_OPTIMIZATION',
    content:
      'When 5G NR cell exhibits CSSR < 98% and DCR > 1.5% while PRB Utilization stays normal (<70%) and NO active hardware alarms exist, especially during indoor exhibition or temporary portable cell activation, suspect UL/DL Interference, PCI Collision/Confusion (Mod-3/Mod-30), or Missing Neighbor Relations. Use ZTE-specific NR diagnostic commands (never Huawei LST CELL syntax).',
    mmlTemplates: [
      'SHOW NRDUCELL:CELLID=1,FILTER="PCI,SSB_FREQ,DL_POWER";',
      'SHOW NRCELLRELATION:CELLID=1,CHECK_TYPE=PCI_CONFLICT;',
      'START NRINTERFERENCETRACE:CELLID=1,DURATION=30M,MODE=PRB_RSSI;',
    ],
    guardrails: [
      'STRICT VENDOR SYNTAX: ZTE 5G nodes use SHOW/SET/START NR* commands — never mix Huawei MOD/LST MML.',
      'Verify temporary event portable cells for PCI collision with indoor hall sectors.',
      'Long-term remediation: Perform indoor RF Optimization (SSB beam pattern, Power/Electrical Tilt tuning for exhibition hall geometry).',
    ],
  },
  {
    sopId: 'SOP-POL-004',
    title: 'RAN KPI Pre-Filtering & Ratio-of-Sums Governance Standard',
    vendor: 'ALL',
    rat: 'ALL',
    category: 'THRESHOLD_POLICY',
    content:
      'Standard degradation thresholds: CSSR < 98.0%, DCR > 1.5%, PRB Util > 85.0%. Multi-cell and area roll-ups MUST calculate Ratio-of-Sums from raw counters (SUM(numerator)/SUM(denominator)) and never average pre-computed percentages.',
    mmlTemplates: [],
    guardrails: [
      'Rule-based pre-filtering runs deterministically before AI invocation to control token cost.',
      'Human-in-the-Loop approval is mandatory before dispatching field tickets or queuing MML drafts.',
    ],
  },
];

// Generate 24-hour realistic hourly KPI series ending at 2026-12-25T21:00:00+07:00
function buildHourlySeries(): CellHourlyPoint[] {
  const rows: CellHourlyPoint[] = [];
  const baseEnd = new Date('2026-12-25T14:00:00Z'); // 21:00 ICT (UTC+7)

  for (const cell of CELLS) {
    for (let h = 23; h >= 0; h--) {
      const periodStart = new Date(baseEnd.getTime() - (h + 1) * 3600 * 1000);
      const periodEnd = new Date(baseEnd.getTime() - h * 3600 * 1000);
      const ictHour = (periodStart.getUTCHours() + 7) % 24;
      const hourLabel = `${String(ictHour).padStart(2, '0')}:00`;
      const isPeak = ictHour >= 17 && ictHour <= 22;
      const isLatestWindow = h <= 3;

      // Deterministic pseudo-variation per cell/hour (no Math.random jitter across restarts)
      const seed = (cell.pci * 13 + h * 7) % 19;
      const jitter = (seed - 9) * 0.04;

      let cssrPct = 99.15 + jitter * 0.6;
      let dcrPct = 0.58 + Math.abs(jitter) * 0.4;
      let prbUtilPct = (isPeak ? 61 : 38) + seed * 0.65;
      let dlThroughputMbps = cell.rat === '5G' ? 148 - prbUtilPct * 0.6 : cell.rat === '4G' ? 32 - prbUtilPct * 0.18 : 9.8 - prbUtilPct * 0.03;
      let activeUsersAvg = Math.round((isPeak ? 180 : 65) + seed * 4);
      let anomalyNote: string | undefined;

      // Scenario 1: Ratchaprasong BKK002L21_2 (Huawei) — Hardware VSWR/RTWP degradation starting 17:00 ICT
      if (cell.cellId === 'BKK002L21_2' && isLatestWindow) {
        const severityFactor = h === 0 ? 1.0 : h === 1 ? 0.92 : h === 2 ? 0.78 : 0.55;
        cssrPct = Number((99.1 - 7.9 * severityFactor).toFixed(2)); // hits 91.20% at latest hour
        dcrPct = Number((0.65 + 3.2 * severityFactor).toFixed(2)); // hits 3.85% at latest hour
        prbUtilPct = Number((74.2 + 4.2 * severityFactor).toFixed(1));
        dlThroughputMbps = Number((14.6 - 5.1 * severityFactor).toFixed(1));
        activeUsersAvg = 412;
        if (h === 0) anomalyNote = 'VSWR 1.85 + RTWP -86.4 dBm Active';
      }

      // Scenario 2: Siam Commercial BKK003L18_3 (Huawei) — Capacity Congestion Peak Hour
      if (cell.cellId === 'BKK003L18_3' && h <= 4) {
        const loadFactor = h === 0 ? 1.0 : h === 1 ? 0.95 : h === 2 ? 0.88 : 0.72;
        cssrPct = Number((98.6 - 0.2 * loadFactor).toFixed(2)); // 98.40% (OK)
        dcrPct = Number((0.72 + 0.2 * loadFactor).toFixed(2)); // 0.92% (OK)
        prbUtilPct = Number((78.0 + 14.8 * loadFactor).toFixed(1)); // hits 92.8%
        dlThroughputMbps = Number((11.5 - 7.4 * loadFactor).toFixed(1)); // drops to 4.1 Mbps
        activeUsersAvg = 538;
        if (h === 0) anomalyNote = 'PRB Saturation 92.8% (MLB OFF)';
      }

      // Scenario 3: Bangna Exhibition BKK004N26_1 (ZTE 5G) — Tech Expo RF/PCI Interference
      if (cell.cellId === 'BKK004N26_1' && h <= 5) {
        const rfFactor = h === 0 ? 1.0 : h === 1 ? 0.94 : h === 2 ? 0.86 : 0.68;
        cssrPct = Number((99.2 - 5.1 * rfFactor).toFixed(2)); // hits 94.10%
        dcrPct = Number((0.55 + 2.05 * rfFactor).toFixed(2)); // hits 2.60%
        prbUtilPct = 55.0; // Normal PRB!
        dlThroughputMbps = Number((112.0 - 48.0 * rfFactor).toFixed(1));
        activeUsersAvg = 264;
        if (h === 0) anomalyNote = 'PCI Mod-3 Conflict & Interference Suspected';
      }

      // Clamp values safely
      cssrPct = Math.max(80, Math.min(99.95, Number(cssrPct.toFixed(2))));
      dcrPct = Math.max(0.15, Math.min(12.0, Number(dcrPct.toFixed(2))));
      prbUtilPct = Math.max(12, Math.min(99.5, Number(prbUtilPct.toFixed(1))));
      dlThroughputMbps = Math.max(1.8, Number(dlThroughputMbps.toFixed(1)));

      // Synthesize consistent raw counters so Ratio-of-Sums math is exact!
      const cssrDenominator = 4200 + activeUsersAvg * 12;
      const cssrNumerator = Math.round((cssrPct / 100) * cssrDenominator);
      const dcrDenominator = Math.round(cssrNumerator * 0.88);
      const dcrNumerator = Math.round((dcrPct / 100) * dcrDenominator);
      const prbAvailSum = cell.rat === '5G' ? 273000 : cell.rat === '4G' ? 100000 : 48000;
      const prbUsedSum = Math.round((prbUtilPct / 100) * prbAvailSum);
      const dlActiveTimeSec = 1800 + activeUsersAvg * 2.5;
      const dlVolumeMbit = Number((dlThroughputMbps * dlActiveTimeSec).toFixed(2));

      const { health } = evaluateBreachedRules({
        cssrPct,
        dcrPct,
        prbUtilPct,
        dlThroughputMbps,
      });

      rows.push({
        cellId: cell.cellId,
        rat: cell.rat,
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
        hourLabel,
        cssrNumerator,
        cssrDenominator,
        dcrNumerator,
        dcrDenominator,
        prbUsedSum,
        prbAvailSum,
        dlVolumeMbit,
        dlActiveTimeSec,
        activeUsersAvg,
        cssrPct,
        dcrPct,
        prbUtilPct,
        dlThroughputMbps,
        health,
        anomalyNote,
        sourceTimestamp: new Date(periodEnd.getTime() + 4 * 60 * 1000).toISOString(),
        ingestedAt: new Date(periodEnd.getTime() + 10 * 60 * 1000).toISOString(),
        processedAt: new Date(periodEnd.getTime() + 11 * 60 * 1000).toISOString(),
        mappingVersion: cell.vendor === 'Huawei' ? 'v2.4.1' : 'v1.9.0',
      });
    }
  }

  return rows;
}

export const INITIAL_HOURLY_KPI: CellHourlyPoint[] = buildHourlySeries();

// Pre-seeded RCA Case for Scenario 1 (to demonstrate HITL + SoD immediately, while users can run live AI RCA on any culprit cell!)
export const INITIAL_RCA_CASES: RcaCase[] = [
  {
    caseId: 'RCA-20261225-001',
    areaId: 'Ratchaprasong_Zone',
    areaName: 'Ratchaprasong Zone',
    eventName: 'Countdown Concert',
    cellId: 'BKK002L21_2',
    vendor: 'Huawei',
    rat: '4G',
    periodStart: '2026-12-25T13:00:00.000Z',
    status: 'PENDING_APPROVAL',
    faultCategory: 'HARDWARE_FAULT',
    primaryCause: 'RF Feeder / RRU Hardware Fault (VSWR 1.85 & RTWP -86.4 dBm) during Countdown Concert peak.',
    secondaryCause: 'Elevated event traffic density (412 avg users) amplified call setup failures on degraded RF path.',
    evidenceSummary:
      'CSSR dropped sharply from 99.1% to 91.20% and DCR surged to 3.85% immediately following ALM-26529 (VSWR 1.85) and ALM-26522 (RTWP -86.4 dBm) raised at 17:12 ICT.',
    triageModel: 'gemini-3.5-flash-lite',
    synthesisModel: 'gemini-helium (thinking: high)',
    triageJson: {
      faultCategory: 'HARDWARE_FAULT',
      severity: 'CRITICAL',
      breachedKpis: ['CSSR 91.20% < 98.0%', 'DCR 3.85% > 1.5%'],
      recommendedTools: ['check_active_alarm', 'check_event_context', 'search_ran_sop'],
    },
    toolTrace: [
      {
        stepIndex: 1,
        phase: 'PRE_FILTER',
        modelOrTool: 'Deterministic KPI Rule Engine',
        status: 'PASSED',
        latencyMs: 4,
        inputSummary: 'Cell BKK002L21_2 (CSSR 91.2%, DCR 3.85%, PRB 78.4%)',
        outputSummary: 'Threshold breached: CSSR < 98.0%, DCR > 1.5%. Routed to AI pipeline.',
      },
      {
        stepIndex: 2,
        phase: 'FAST_TRIAGE',
        modelOrTool: 'gemini-3.5-flash-lite',
        status: 'EXECUTED',
        latencyMs: 310,
        inputSummary: 'Cell telemetry JSON + breach vector',
        outputSummary: 'Preliminary classification: HARDWARE_FAULT (CRITICAL). Requested alarm & event tools.',
      },
      {
        stepIndex: 3,
        phase: 'TOOL_CALL',
        modelOrTool: 'check_active_alarm("BKK002L21_2")',
        status: 'EXECUTED',
        latencyMs: 12,
        inputSummary: 'cellId=BKK002L21_2',
        outputSummary: 'Found 2 active alarms: ALM-26529 (VSWR 1.85 CRITICAL), ALM-26522 (RTWP -86.4 dBm MAJOR).',
      },
      {
        stepIndex: 4,
        phase: 'TOOL_CALL',
        modelOrTool: 'check_event_context("Ratchaprasong_Zone")',
        status: 'EXECUTED',
        latencyMs: 9,
        inputSummary: 'areaId=Ratchaprasong_Zone',
        outputSummary: 'Active Event: Countdown Concert (145k expected crowd, outdoor corridor).',
      },
      {
        stepIndex: 5,
        phase: 'TOOL_CALL',
        modelOrTool: 'search_ran_sop(vendor="Huawei", category="HARDWARE_FAULT")',
        status: 'EXECUTED',
        latencyMs: 16,
        inputSummary: 'Vendor-scoped RAG filter: Huawei + HARDWARE_FAULT',
        outputSummary: 'Retrieved SOP-HW-001: Prohibit RF tuning; dispatch urgent OM field ticket.',
      },
      {
        stepIndex: 6,
        phase: 'MML_VALIDATOR',
        modelOrTool: 'Vendor Syntax & Safety Guardrail',
        status: 'PASSED',
        latencyMs: 2,
        inputSummary: 'Huawei HARDWARE_FAULT check',
        outputSummary: 'Verified: RF tuning explicitly blocked; OM P1 Field Ticket structured cleanly.',
      },
    ],
    sopCitations: ['SOP-HW-001 (Huawei Hardware Fault & VSWR/RTWP Protocol)', 'SOP-POL-004 (HITL Governance)'],
    shortTermAction: {
      actionType: 'OM_FIELD_TICKET',
      prohibitRfTuning: true,
      summary: 'ห้ามปรับพารามิเตอร์ RF (ห้ามปรับ Power/Tilt/HO) ออกร่าง Ticket ด่วน P1 ส่งทีม OM ตรวจเช็ก Jumper/Feeder/RRU หน้างานทันที',
      mmlDraft: '/* READ-ONLY DIAGNOSTIC ONLY — RF TUNING PROHIBITED BY SOP-HW-001 */\nDSP VSWR:CN=0,SRN=60,SN=0;\nDSP RRU:CN=0,SRN=60,SN=0;',
      omTicketDraft: {
        priority: 'P1_URGENT',
        assignedTeam: 'OM Field Bangkok Central — Rapid Event Team',
        title: '[P1 Event] BKK002L21_2 VSWR 1.85 & High RTWP (-86.4 dBm) at Ratchaprasong Countdown Concert',
        checklist: [
          'Inspect L2100 sector-2 RF jumper connectors and weatherproofing seal',
          'Measure return loss / VSWR at RRU port and swap faulty jumper or RRU if > 1.50',
          'Verify RTWP drops back below -100 dBm before clearing ticket and requesting 24h post-check',
        ],
      },
      vendorSyntaxCheck: {
        vendor: 'Huawei',
        passed: true,
        notes: 'Diagnostic MML complies with Huawei eNodeB syntax; RF modification commands blocked by hardware guardrail.',
      },
    },
    longTermPlan: {
      horizon: '30–60 Days (Pre-Major Event Readiness)',
      recommendation: 'ตรวจเช็กสาย Feeder ทั้ง Site BKK002 ด้วย SiteMaster Sweep Test และจัดเตรียม Backup Layer / CoW สำหรับอีเวนต์ใหญ่',
      engineeringSteps: [
        'Schedule full RF feeder & antenna sweep audit across all sectors of BKK002',
        'Pre-stage redundant L2600/N2600 backup layer load-balancing policy for Ratchaprasong events',
        'Enable automated VSWR early-warning threshold alert at 1.40 prior to high-crowd events',
      ],
      estimatedImpact: 'Restores CSSR > 99.0% and DCR < 0.8% and eliminates single-sector hardware risk during 100k+ crowd events.',
    },
    createdBy: 'usr-rf-01',
    createdByName: 'Somchai K. (RF Engineer)',
    approvedBy: null,
    approvedByName: null,
    decisionComment: null,
    decidedAt: null,
    createdAt: '2026-12-25T14:12:00.000Z',
    isLiveAiGenerated: false,
  },
];

// Data Operations Synthetic State (Blueprint Sections 9.1, 10 & 11)
export const INITIAL_CHECKPOINTS: IngestionCheckpoint[] = [
  {
    sourceId: 'src-huawei-pm-bkk',
    sourceName: 'Huawei OSS PM Hourly Export (Bangkok)',
    vendor: 'Huawei',
    datasetType: 'PM_HOURLY',
    cadenceMinutes: 60,
    overlapHours: 2,
    lastSuccessfulPeriodEnd: '2026-12-25T14:00:00.000Z',
    lastSuccessJobId: 'job-20261225-2110-hw',
    sourceLagMinutes: 10,
    status: 'SYNCED',
  },
  {
    sourceId: 'src-zte-pm-bkk',
    sourceName: 'ZTE NetNumen PM Hourly Export (East/5G)',
    vendor: 'ZTE',
    datasetType: 'PM_HOURLY',
    cadenceMinutes: 60,
    overlapHours: 3,
    lastSuccessfulPeriodEnd: '2026-12-25T13:00:00.000Z',
    lastSuccessJobId: 'job-20261225-2010-zte',
    sourceLagMinutes: 74,
    status: 'FAILED_HOLD',
  },
  {
    sourceId: 'src-fm-alarm-stream',
    sourceName: 'Multi-Vendor FM Active Alarm Snapshot',
    vendor: 'Huawei',
    datasetType: 'FM_ALARM',
    cadenceMinutes: 15,
    overlapHours: 1,
    lastSuccessfulPeriodEnd: '2026-12-25T14:15:00.000Z',
    lastSuccessJobId: 'job-20261225-2115-fm',
    sourceLagMinutes: 4,
    status: 'SYNCED',
  },
];

export const INITIAL_JOBS: IngestionJob[] = [
  {
    jobId: 'job-20261225-2110-hw',
    sourceId: 'src-huawei-pm-bkk',
    sourceName: 'Huawei OSS PM Hourly Export (Bangkok)',
    datasetType: 'PM_HOURLY',
    windowStart: '2026-12-25T11:00:00.000Z',
    windowEnd: '2026-12-25T14:00:00.000Z',
    status: 'PARTIAL_QUARANTINE',
    mappingVersion: 'v2.4.1',
    rowsRead: 12480,
    rowsAccepted: 12476,
    rowsQuarantined: 2,
    rowsDeduplicated: 2,
    retryCount: 0,
    errorSummary: '2 rows quarantined (LATE_DATA, MISSING_COUNTER); 2 duplicate overlap rows safely upserted.',
    startedAt: '2026-12-25T14:10:02.000Z',
    finishedAt: '2026-12-25T14:10:28.000Z',
  },
  {
    jobId: 'job-20261225-2110-zte',
    sourceId: 'src-zte-pm-bkk',
    sourceName: 'ZTE NetNumen PM Hourly Export (East/5G)',
    datasetType: 'PM_HOURLY',
    windowStart: '2026-12-25T10:00:00.000Z',
    windowEnd: '2026-12-25T14:00:00.000Z',
    status: 'FAILED',
    mappingVersion: 'v1.9.0',
    rowsRead: 6420,
    rowsAccepted: 0,
    rowsQuarantined: 1,
    rowsDeduplicated: 0,
    retryCount: 2,
    errorSummary: 'SCHEMA_DRIFT detected: column "NR_PRB_DL_USED_V2" renamed from "NR_PRB_DL_USED". Checkpoint held safely.',
    startedAt: '2026-12-25T14:10:05.000Z',
    finishedAt: '2026-12-25T14:10:19.000Z',
  },
  {
    jobId: 'job-20261225-2010-zte',
    sourceId: 'src-zte-pm-bkk',
    sourceName: 'ZTE NetNumen PM Hourly Export (East/5G)',
    datasetType: 'PM_HOURLY',
    windowStart: '2026-12-25T10:00:00.000Z',
    windowEnd: '2026-12-25T13:00:00.000Z',
    status: 'SUCCESS',
    mappingVersion: 'v1.9.0',
    rowsRead: 6415,
    rowsAccepted: 6415,
    rowsQuarantined: 0,
    rowsDeduplicated: 1280,
    retryCount: 0,
    errorSummary: null,
    startedAt: '2026-12-25T13:10:01.000Z',
    finishedAt: '2026-12-25T13:10:22.000Z',
  },
  {
    jobId: 'job-20261225-2115-fm',
    sourceId: 'src-fm-alarm-stream',
    sourceName: 'Multi-Vendor FM Active Alarm Snapshot',
    datasetType: 'FM_ALARM',
    windowStart: '2026-12-25T13:15:00.000Z',
    windowEnd: '2026-12-25T14:15:00.000Z',
    status: 'SUCCESS',
    mappingVersion: 'v1.3.0',
    rowsRead: 142,
    rowsAccepted: 142,
    rowsQuarantined: 0,
    rowsDeduplicated: 38,
    retryCount: 0,
    errorSummary: null,
    startedAt: '2026-12-25T14:15:04.000Z',
    finishedAt: '2026-12-25T14:15:07.000Z',
  },
];

// Synthetic Quarantine Records covering all 4 edge cases required in Blueprint Step 1
export const INITIAL_QUARANTINE: QuarantineRecord[] = [
  {
    quarantineId: 'qrn-001',
    batchId: 'job-20261225-2110-hw',
    sourceId: 'src-huawei-pm-bkk',
    cellIdHint: 'BKK002L18_1',
    periodStartHint: '2026-12-25T08:00:00.000Z',
    reasonCode: 'LATE_DATA',
    safeDiagnostic: 'Record arrived 6h past watermark (outside 2h overlap window). Requires explicit late-data reconciliation.',
    payloadPreview: {
      cell_id: 'BKK002L18_1',
      period_start: '2026-12-25T08:00:00Z',
      rrc_setup_succ: 5412,
      rrc_setup_att: 5450,
    },
    reprocessed: false,
    reprocessedAt: null,
    createdAt: '2026-12-25T14:10:15.000Z',
  },
  {
    quarantineId: 'qrn-002',
    batchId: 'job-20261225-2110-hw',
    sourceId: 'src-huawei-pm-bkk',
    cellIdHint: 'BKK003L21_3',
    periodStartHint: '2026-12-25T13:00:00.000Z',
    reasonCode: 'MISSING_COUNTER',
    safeDiagnostic: 'Denominator counter "prb_avail_sum" is NULL/0 — blocked from Ratio-of-Sums division.',
    payloadPreview: {
      cell_id: 'BKK003L21_3',
      period_start: '2026-12-25T13:00:00Z',
      prb_used_sum: 64200,
      prb_avail_sum: null,
    },
    reprocessed: false,
    reprocessedAt: null,
    createdAt: '2026-12-25T14:10:18.000Z',
  },
  {
    quarantineId: 'qrn-003',
    batchId: 'job-20261225-2110-zte',
    sourceId: 'src-zte-pm-bkk',
    cellIdHint: 'BKK004N26_1',
    periodStartHint: '2026-12-25T13:00:00.000Z',
    reasonCode: 'SCHEMA_DRIFT',
    safeDiagnostic: 'Upstream NetNumen export renamed "NR_PRB_DL_USED" to "NR_PRB_DL_USED_V2". Mapping v2.0.0-draft required.',
    payloadPreview: {
      cell_id: 'BKK004N26_1',
      NR_PRB_DL_USED_V2: 150150,
      NR_PRB_DL_AVAIL: 273000,
    },
    reprocessed: false,
    reprocessedAt: null,
    createdAt: '2026-12-25T14:10:19.000Z',
  },
  {
    quarantineId: 'qrn-004',
    batchId: 'job-20261225-2110-hw',
    sourceId: 'src-huawei-pm-bkk',
    cellIdHint: 'BKK005L18_1',
    periodStartHint: '2026-12-25T13:00:00.000Z',
    reasonCode: 'DUPLICATE_KEY',
    safeDiagnostic: 'Conflicting counter payload for same Idempotency Key (cell_id, period_start, 4G, v1.2) within batch.',
    payloadPreview: {
      cell_id: 'BKK005L18_1',
      period_start: '2026-12-25T13:00:00Z',
      duplicate_seq: 2,
      cssr_pct: 99.12,
    },
    reprocessed: false,
    reprocessedAt: null,
    createdAt: '2026-12-25T14:10:21.000Z',
  },
];

export const INITIAL_MAPPINGS: SchemaMapping[] = [
  {
    mappingId: 'map-hw-pm-v241',
    sourceId: 'src-huawei-pm-bkk',
    sourceName: 'Huawei OSS PM Hourly Export (Bangkok)',
    vendor: 'Huawei',
    mappingVersion: 'v2.4.1',
    status: 'ACTIVE',
    driftDetected: false,
    driftSummary: null,
    fieldCount: 14,
    columnMappings: [
      { sourceColumn: 'L.RRC.ConnReq.Succ', canonicalColumn: 'cssr_numerator', transform: 'BIGINT', status: 'OK' },
      { sourceColumn: 'L.RRC.ConnReq.Att', canonicalColumn: 'cssr_denominator', transform: 'BIGINT', status: 'OK' },
      { sourceColumn: 'L.ChMeas.PRB.DL.Used.Avg', canonicalColumn: 'prb_used_sum', transform: 'NUMERIC', status: 'OK' },
      { sourceColumn: 'L.ChMeas.PRB.DL.Avail', canonicalColumn: 'prb_avail_sum', transform: 'NUMERIC > 0', status: 'OK' },
    ],
    createdBy: 'usr-de-01',
    createdByName: 'Nattapon S. (Data Engineer)',
    approvedBy: 'usr-app-01',
    approvedByName: 'Pranee W. (Approver)',
    publishedAt: '2026-12-10T09:00:00.000Z',
  },
  {
    mappingId: 'map-zte-pm-v200',
    sourceId: 'src-zte-pm-bkk',
    sourceName: 'ZTE NetNumen PM Hourly Export (East/5G)',
    vendor: 'ZTE',
    mappingVersion: 'v2.0.0-draft',
    status: 'DRAFT',
    driftDetected: true,
    driftSummary: 'Upstream ZTE column renamed: NR_PRB_DL_USED -> NR_PRB_DL_USED_V2. Test & peer-approve to resume sync.',
    fieldCount: 14,
    columnMappings: [
      { sourceColumn: 'NR_RRC_EST_SUCC', canonicalColumn: 'cssr_numerator', transform: 'BIGINT', status: 'OK' },
      { sourceColumn: 'NR_RRC_EST_ATT', canonicalColumn: 'cssr_denominator', transform: 'BIGINT', status: 'OK' },
      { sourceColumn: 'NR_PRB_DL_USED_V2', canonicalColumn: 'prb_used_sum', transform: 'NUMERIC (Mapped from Drift)', status: 'DRIFT_NEW' },
      { sourceColumn: 'NR_PRB_DL_USED', canonicalColumn: 'prb_used_sum (deprecated)', transform: 'REMOVED', status: 'DRIFT_MISSING' },
    ],
    createdBy: 'usr-de-01',
    createdByName: 'Nattapon S. (Data Engineer)',
    approvedBy: null,
    approvedByName: null,
    publishedAt: null,
  },
];

// 7 RBAC Roles + 1 Disabled Account + Dedicated Passwordless Test Accounts
export const DEFAULT_PROD_PASSWORDS: Record<string, string> = {
  admin: 'admin123',
  somchai: 'rf1234',
  pranee: 'app1234',
  nattapon: 'de1234',
  wichai: 'mgmt1234',
  kanya: 'noc1234',
  anucha: 'om1234',
  contractor: 'old1234',
};

export const INITIAL_USERS: AppUser[] = [
  {
    userId: 'usr-rf-01',
    username: 'somchai',
    email: 'somchai.k@telco-intranet.local',
    displayName: 'Somchai K.',
    role: 'RF_ENGINEER',
    department: 'RAN Planning & Optimization',
    authProvider: 'SSO_AD',
    isEnabled: true,
    passwordRequired: true,
    lastLoginAt: '2026-12-25T13:55:00.000Z',
  },
  {
    userId: 'usr-app-01',
    username: 'pranee',
    email: 'pranee.w@telco-intranet.local',
    displayName: 'Pranee W.',
    role: 'APPROVER',
    department: 'RAN Change Governance',
    authProvider: 'SSO_AD',
    isEnabled: true,
    passwordRequired: true,
    lastLoginAt: '2026-12-25T14:02:00.000Z',
  },
  {
    userId: 'usr-de-01',
    username: 'nattapon',
    email: 'nattapon.s@telco-intranet.local',
    displayName: 'Nattapon S.',
    role: 'DATA_ENGINEER',
    department: 'Network Data Platform',
    authProvider: 'SSO_AD',
    isEnabled: true,
    passwordRequired: true,
    lastLoginAt: '2026-12-25T14:08:00.000Z',
  },
  {
    userId: 'usr-mgmt-01',
    username: 'wichai',
    email: 'wichai.t@telco-intranet.local',
    displayName: 'Wichai T.',
    role: 'MANAGEMENT',
    department: 'VP Network Quality',
    authProvider: 'SSO_AD',
    isEnabled: true,
    passwordRequired: true,
    lastLoginAt: '2026-12-25T13:20:00.000Z',
  },
  {
    userId: 'usr-noc-01',
    username: 'kanya',
    email: 'kanya.p@telco-intranet.local',
    displayName: 'Kanya P.',
    role: 'NOC',
    department: '24/7 National NOC',
    authProvider: 'LDAP',
    isEnabled: true,
    passwordRequired: true,
    lastLoginAt: '2026-12-25T14:10:00.000Z',
  },
  {
    userId: 'usr-om-01',
    username: 'anucha',
    email: 'anucha.r@telco-intranet.local',
    displayName: 'Anucha R.',
    role: 'OM',
    department: 'Field Operations Bangkok',
    authProvider: 'LDAP',
    isEnabled: true,
    passwordRequired: true,
    lastLoginAt: '2026-12-25T13:40:00.000Z',
  },
  {
    userId: 'usr-admin-01',
    username: 'admin',
    email: 'thonchai.v@telco-intranet.local',
    displayName: 'Thongchai V.',
    role: 'ADMINISTRATOR',
    department: 'Platform Security & IAM',
    authProvider: 'SSO_AD',
    isEnabled: true,
    passwordRequired: true,
    lastLoginAt: '2026-12-25T14:05:00.000Z',
  },
  {
    userId: 'usr-disabled-01',
    username: 'contractor',
    email: 'contractor.old@telco-intranet.local',
    displayName: 'Former Contractor (Disabled)',
    role: 'RF_ENGINEER',
    department: 'External Vendor',
    authProvider: 'LOCAL',
    isEnabled: false,
    passwordRequired: true,
    lastLoginAt: '2026-11-30T10:00:00.000Z',
  },
  // Dedicated Test Accounts for Admin Mode & Passwordless QA Login
  {
    userId: 'test-mgmt-01',
    username: 'test_mgmt',
    email: 'test.management@telco-intranet.local',
    displayName: 'Test Management',
    role: 'MANAGEMENT',
    department: 'Sandbox QA — Executive',
    authProvider: 'LOCAL',
    isEnabled: true,
    isTestAccount: true,
    passwordRequired: false,
    lastLoginAt: '2026-12-26T07:00:00.000Z',
  },
  {
    userId: 'test-rf-01',
    username: 'test_rf',
    email: 'test.rf@telco-intranet.local',
    displayName: 'Test RF Engineer',
    role: 'RF_ENGINEER',
    department: 'Sandbox QA — RAN Optimization',
    authProvider: 'LOCAL',
    isEnabled: true,
    isTestAccount: true,
    passwordRequired: false,
    lastLoginAt: '2026-12-26T07:00:00.000Z',
  },
  {
    userId: 'test-noc-01',
    username: 'test_noc',
    email: 'test.noc@telco-intranet.local',
    displayName: 'Test NOC Operator',
    role: 'NOC',
    department: 'Sandbox QA — 24/7 NOC',
    authProvider: 'LOCAL',
    isEnabled: true,
    isTestAccount: true,
    passwordRequired: false,
    lastLoginAt: '2026-12-26T07:00:00.000Z',
  },
  {
    userId: 'test-om-01',
    username: 'test_om',
    email: 'test.om@telco-intranet.local',
    displayName: 'Test OM Field Ops',
    role: 'OM',
    department: 'Sandbox QA — Field Ops',
    authProvider: 'LOCAL',
    isEnabled: true,
    isTestAccount: true,
    passwordRequired: false,
    lastLoginAt: '2026-12-26T07:00:00.000Z',
  },
  {
    userId: 'test-de-01',
    username: 'test_de',
    email: 'test.dataeng@telco-intranet.local',
    displayName: 'Test Data Engineer',
    role: 'DATA_ENGINEER',
    department: 'Sandbox QA — Data Platform',
    authProvider: 'LOCAL',
    isEnabled: true,
    isTestAccount: true,
    passwordRequired: false,
    lastLoginAt: '2026-12-26T07:00:00.000Z',
  },
  {
    userId: 'test-app-01',
    username: 'test_app',
    email: 'test.approver@telco-intranet.local',
    displayName: 'Test Approver (HITL)',
    role: 'APPROVER',
    department: 'Sandbox QA — Governance',
    authProvider: 'LOCAL',
    isEnabled: true,
    isTestAccount: true,
    passwordRequired: false,
    lastLoginAt: '2026-12-26T07:00:00.000Z',
  },
  {
    userId: 'test-admin-01',
    username: 'test_admin',
    email: 'test.admin@telco-intranet.local',
    displayName: 'Test Administrator',
    role: 'ADMINISTRATOR',
    department: 'Sandbox QA — IAM Security',
    authProvider: 'LOCAL',
    isEnabled: true,
    isTestAccount: true,
    passwordRequired: false,
    lastLoginAt: '2026-12-26T07:00:00.000Z',
  },
  {
    userId: 'test-disabled-01',
    username: 'test_disabled',
    email: 'test.disabled@telco-intranet.local',
    displayName: 'Test Disabled User',
    role: 'RF_ENGINEER',
    department: 'Sandbox QA — Default Deny Test',
    authProvider: 'LOCAL',
    isEnabled: false,
    isTestAccount: true,
    passwordRequired: false,
    lastLoginAt: '2026-12-26T07:00:00.000Z',
  },
];

export const INITIAL_AUDIT_LOGS: AuditLogEntry[] = [
  {
    auditId: 1004,
    actorUserId: 'usr-rf-01',
    actorName: 'Somchai K.',
    actorRole: 'RF_ENGINEER',
    action: 'RCA_DRAFT_CREATED',
    objectType: 'rca_case',
    objectId: 'RCA-20261225-001',
    outcome: 'ALLOWED',
    reason: 'Triggered Multi-Model Agentic RCA for BKK002L21_2 (VSWR/RTWP Hardware Fault).',
    createdAt: '2026-12-25T14:12:00.000Z',
  },
  {
    auditId: 1003,
    actorUserId: 'usr-de-01',
    actorName: 'Nattapon S.',
    actorRole: 'DATA_ENGINEER',
    action: 'MAPPING_PUBLISH_ATTEMPT',
    objectType: 'schema_mapping',
    objectId: 'map-zte-pm-v200',
    outcome: 'SOD_BLOCKED',
    reason: 'Segregation of Duties: Author cannot publish their own schema mapping draft.',
    createdAt: '2026-12-25T14:11:10.000Z',
  },
  {
    auditId: 1002,
    actorUserId: 'usr-disabled-01',
    actorName: 'Former Contractor (Disabled)',
    actorRole: 'RF_ENGINEER',
    action: 'GET /api/v1/network/overview',
    objectType: 'endpoint',
    objectId: '/api/v1/network/overview',
    outcome: 'DENIED',
    reason: 'Account disabled in RBAC registry (Default Deny).',
    createdAt: '2026-12-25T13:50:42.000Z',
  },
  {
    auditId: 1001,
    actorUserId: 'usr-admin-01',
    actorName: 'Thongchai V.',
    actorRole: 'ADMINISTRATOR',
    action: 'USER_DISABLED',
    objectType: 'app_user',
    objectId: 'usr-disabled-01',
    outcome: 'ALLOWED',
    reason: 'Revoked access upon contract completion.',
    createdAt: '2026-12-25T12:15:00.000Z',
  },
];
