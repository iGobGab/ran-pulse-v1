import type {
  ActivityCellType,
  AfterPeriodPreset,
  BeforePeriodPreset,
  CellInventory,
  EventTemplateMergeResponse,
  EventTemplateRow,
  GeoHierarchyState,
  GeoInfographicNode,
  GeoScopeLevel,
  HealthStatus,
  MergedServingCellEntry,
  RegionCode,
  ServingCellMatch,
} from '../shared/types.ts';

export const REGIONS: Array<{ code: RegionCode; nameTh: string; nameEn: string }> = [
  { code: 'BMA', nameTh: 'กรุงเทพฯ และปริมณฑล', nameEn: 'Bangkok Metro (BMA)' },
  { code: 'NE', nameTh: 'ภาคตะวันออกเฉียงเหนือ', nameEn: 'Northeast Region (NE)' },
  { code: 'N', nameTh: 'ภาคเหนือ', nameEn: 'North Region (N)' },
  { code: 'ER', nameTh: 'ภาคตะวันออก', nameEn: 'East Region (ER)' },
  { code: 'CR', nameTh: 'ภาคกลาง', nameEn: 'Central Region (CR)' },
  { code: 'SR', nameTh: 'ภาคใต้', nameEn: 'South Region (SR)' },
];

interface DistrictSeed {
  id: string;
  provinceId: string;
  region: RegionCode;
  nameTh: string;
  nameEn: string;
  baseTrafficTb: number; // full 24h baseline
  share5g: number;
  baseUsersK: number;
  eventLiftPct: number;
  cssr: number;
  dcr: number;
  prb: number;
  totalSectors: number;
  congestedBase: number;
  svgPath: string;
  labelX: number;
  labelY: number;
}

interface ProvinceSeed {
  id: string;
  region: RegionCode;
  nameTh: string;
  nameEn: string;
  svgPath: string;
  labelX: number;
  labelY: number;
  districts: Omit<DistrictSeed, 'provinceId' | 'region'>[];
}

// Helper to build clean polygonal district tiles inside a 460x400 province canvas when detailed custom polygons aren't hand-coded
function buildDistrictGrid(
  prefix: string,
  items: Array<{
    nameTh: string;
    nameEn: string;
    baseTrafficTb: number;
    share5g: number;
    baseUsersK: number;
    eventLiftPct: number;
    cssr: number;
    dcr: number;
    prb: number;
    totalSectors: number;
    congestedBase: number;
  }>,
): Omit<DistrictSeed, 'provinceId' | 'region'>[] {
  // Organic-looking interlocking district polygons inside 460x400 viewport
  const slots: Array<{ path: string; lx: number; ly: number }> = [
    { path: 'M 75 55 L 220 42 L 240 160 L 145 190 L 58 145 Z', lx: 145, ly: 118 },
    { path: 'M 220 42 L 385 65 L 405 165 L 285 195 L 240 160 Z', lx: 312, ly: 122 },
    { path: 'M 58 145 L 145 190 L 185 285 L 92 318 L 42 232 Z', lx: 112, ly: 235 },
    { path: 'M 145 190 L 240 160 L 285 195 L 270 295 L 185 285 Z', lx: 218, ly: 232 },
    { path: 'M 285 195 L 405 165 L 422 272 L 332 325 L 270 295 Z', lx: 344, ly: 245 },
    { path: 'M 92 318 L 185 285 L 270 295 L 332 325 L 248 378 L 128 368 Z', lx: 215, ly: 338 },
  ];

  return items.map((item, idx) => {
    const slot = slots[idx % slots.length];
    return {
      id: `${prefix}_D${idx + 1}`,
      ...item,
      svgPath: slot.path,
      labelX: slot.lx,
      labelY: slot.ly,
    };
  });
}

// Thailand Nationwide 6-Region Stylized Choropleth Polygons (viewBox 0 0 460 440)
const REGION_SVG_PATHS: Record<RegionCode, { path: string; lx: number; ly: number }> = {
  N: {
    path: 'M 118 20 L 210 28 L 246 76 L 235 152 L 178 175 L 138 158 L 106 105 Z',
    lx: 175,
    ly: 98,
  },
  NE: {
    path: 'M 246 76 L 348 82 L 392 145 L 382 212 L 285 218 L 235 178 L 235 152 Z',
    lx: 315,
    ly: 152,
  },
  CR: {
    path: 'M 138 158 L 178 175 L 235 178 L 245 232 L 195 256 L 146 250 L 126 205 Z',
    lx: 185,
    ly: 212,
  },
  BMA: {
    path: 'M 195 224 L 246 224 L 254 256 L 204 264 Z',
    lx: 226,
    ly: 246,
  },
  ER: {
    path: 'M 246 218 L 315 218 L 342 268 L 298 298 L 254 262 Z',
    lx: 292,
    ly: 256,
  },
  SR: {
    path: 'M 146 258 L 192 262 L 208 326 L 248 386 L 222 424 L 182 414 L 154 345 L 136 298 Z',
    lx: 182,
    ly: 345,
  },
};

export const PROVINCE_SEEDS: ProvinceSeed[] = [
  // ======================== BMA (กรุงเทพฯ และปริมณฑล) ========================
  {
    id: 'BKK',
    region: 'BMA',
    nameTh: 'กรุงเทพมหานคร',
    nameEn: 'Bangkok',
    svgPath: 'M 162 145 L 325 135 L 352 248 L 235 280 L 142 238 Z',
    labelX: 246,
    labelY: 205,
    districts: [
      {
        id: 'BKK_PATHUMWAN',
        nameTh: 'เขตปทุมวัน (ราชประสงค์-สยาม)',
        nameEn: 'Pathum Wan',
        baseTrafficTb: 412,
        share5g: 0.42,
        baseUsersK: 295,
        eventLiftPct: 18.4,
        cssr: 97.42,
        dcr: 1.72,
        prb: 88.6,
        totalSectors: 1420,
        congestedBase: 9,
        svgPath: 'M 155 152 L 245 144 L 256 224 L 166 232 Z',
        labelX: 206,
        labelY: 188,
      },
      {
        id: 'BKK_DINDAENG',
        nameTh: 'เขตดินแดง-พญาไท',
        nameEn: 'Din Daeng',
        baseTrafficTb: 274,
        share5g: 0.36,
        baseUsersK: 198,
        eventLiftPct: 11.2,
        cssr: 98.95,
        dcr: 0.68,
        prb: 82.4,
        totalSectors: 960,
        congestedBase: 4,
        svgPath: 'M 160 66 L 266 58 L 272 144 L 155 152 Z',
        labelX: 214,
        labelY: 108,
      },
      {
        id: 'BKK_CHATUCHAK',
        nameTh: 'เขตจตุจักร-บางซื่อ',
        nameEn: 'Chatuchak',
        baseTrafficTb: 318,
        share5g: 0.35,
        baseUsersK: 224,
        eventLiftPct: 14.6,
        cssr: 99.12,
        dcr: 0.54,
        prb: 79.2,
        totalSectors: 1120,
        congestedBase: 3,
        svgPath: 'M 62 72 L 160 66 L 155 152 L 56 160 Z',
        labelX: 108,
        labelY: 115,
      },
      {
        id: 'BKK_BANGNA',
        nameTh: 'เขตบางนา (ไบเทค)',
        nameEn: 'Bang Na',
        baseTrafficTb: 292,
        share5g: 0.39,
        baseUsersK: 205,
        eventLiftPct: 15.8,
        cssr: 97.86,
        dcr: 1.48,
        prb: 72.8,
        totalSectors: 1040,
        congestedBase: 5,
        svgPath: 'M 256 224 L 392 214 L 406 322 L 270 335 Z',
        labelX: 332,
        labelY: 276,
      },
      {
        id: 'BKK_BANGRAK',
        nameTh: 'เขตบางรัก-สาทร',
        nameEn: 'Bang Rak & Sathon',
        baseTrafficTb: 256,
        share5g: 0.41,
        baseUsersK: 176,
        eventLiftPct: 4.3,
        cssr: 99.64,
        dcr: 0.24,
        prb: 58.2,
        totalSectors: 890,
        congestedBase: 0,
        svgPath: 'M 142 232 L 256 224 L 270 335 L 152 344 Z',
        labelX: 205,
        labelY: 284,
      },
      {
        id: 'BKK_DONMUEANG',
        nameTh: 'เขตดอนเมือง-หลักสี่',
        nameEn: 'Don Mueang',
        baseTrafficTb: 238,
        share5g: 0.34,
        baseUsersK: 168,
        eventLiftPct: 12.9,
        cssr: 99.38,
        dcr: 0.38,
        prb: 76.5,
        totalSectors: 820,
        congestedBase: 2,
        svgPath: 'M 266 58 L 392 64 L 392 214 L 256 224 Z',
        labelX: 328,
        labelY: 140,
      },
    ],
  },
  {
    id: 'NBI',
    region: 'BMA',
    nameTh: 'นนทบุรี',
    nameEn: 'Nonthaburi',
    svgPath: 'M 98 92 L 208 82 L 218 148 L 162 145 L 92 162 Z',
    labelX: 150,
    labelY: 122,
    districts: buildDistrictGrid('NBI', [
      { nameTh: 'อ.เมืองนนทบุรี', nameEn: 'Mueang Nonthaburi', baseTrafficTb: 168, share5g: 0.34, baseUsersK: 118, eventLiftPct: 5.4, cssr: 99.68, dcr: 0.19, prb: 61.2, totalSectors: 620, congestedBase: 0 },
      { nameTh: 'อ.ปากเกร็ด (เมืองทอง)', nameEn: 'Pak Kret', baseTrafficTb: 184, share5g: 0.37, baseUsersK: 126, eventLiftPct: 9.8, cssr: 99.45, dcr: 0.28, prb: 68.5, totalSectors: 670, congestedBase: 1 },
      { nameTh: 'อ.บางใหญ่', nameEn: 'Bang Yai', baseTrafficTb: 122, share5g: 0.31, baseUsersK: 86, eventLiftPct: 4.2, cssr: 99.74, dcr: 0.16, prb: 54.0, totalSectors: 430, congestedBase: 0 },
      { nameTh: 'อ.บางบัวทอง', nameEn: 'Bang Bua Thong', baseTrafficTb: 115, share5g: 0.29, baseUsersK: 81, eventLiftPct: 3.1, cssr: 99.78, dcr: 0.14, prb: 51.8, totalSectors: 405, congestedBase: 0 },
    ]),
  },
  {
    id: 'SPK',
    region: 'BMA',
    nameTh: 'สมุทรปราการ',
    nameEn: 'Samut Prakan',
    svgPath: 'M 235 280 L 352 248 L 404 316 L 282 355 L 218 328 Z',
    labelX: 306,
    labelY: 302,
    districts: buildDistrictGrid('SPK', [
      { nameTh: 'อ.บางพลี (สุวรรณภูมิ)', nameEn: 'Bang Phli (BKK)', baseTrafficTb: 245, share5g: 0.41, baseUsersK: 164, eventLiftPct: 16.2, cssr: 99.28, dcr: 0.42, prb: 79.4, totalSectors: 860, congestedBase: 3 },
      { nameTh: 'อ.เมืองสมุทรปราการ', nameEn: 'Mueang Samut Prakan', baseTrafficTb: 172, share5g: 0.32, baseUsersK: 118, eventLiftPct: 4.8, cssr: 99.66, dcr: 0.21, prb: 60.4, totalSectors: 610, congestedBase: 0 },
      { nameTh: 'อ.พระประแดง', nameEn: 'Phra Pradaeng', baseTrafficTb: 114, share5g: 0.3, baseUsersK: 79, eventLiftPct: 2.6, cssr: 99.75, dcr: 0.15, prb: 52.3, totalSectors: 390, congestedBase: 0 },
      { nameTh: 'อ.บางบ่อ', nameEn: 'Bang Bo', baseTrafficTb: 96, share5g: 0.28, baseUsersK: 66, eventLiftPct: 6.4, cssr: 99.71, dcr: 0.18, prb: 56.1, totalSectors: 340, congestedBase: 0 },
    ]),
  },
  {
    id: 'PTE',
    region: 'BMA',
    nameTh: 'ปทุมธานี',
    nameEn: 'Pathum Thani',
    svgPath: 'M 178 38 L 356 42 L 348 135 L 218 148 L 208 82 Z',
    labelX: 278,
    labelY: 92,
    districts: buildDistrictGrid('PTE', [
      { nameTh: 'อ.คลองหลวง (นวนคร-ธรรมศาสตร์)', nameEn: 'Khlong Luang', baseTrafficTb: 196, share5g: 0.36, baseUsersK: 142, eventLiftPct: 8.6, cssr: 99.58, dcr: 0.24, prb: 66.2, totalSectors: 680, congestedBase: 1 },
      { nameTh: 'อ.ธัญบุรี (รังสิต)', nameEn: 'Thanyaburi', baseTrafficTb: 164, share5g: 0.34, baseUsersK: 116, eventLiftPct: 7.4, cssr: 99.64, dcr: 0.22, prb: 63.1, totalSectors: 560, congestedBase: 0 },
      { nameTh: 'อ.ลำลูกกา', nameEn: 'Lam Luk Ka', baseTrafficTb: 132, share5g: 0.31, baseUsersK: 92, eventLiftPct: 5.1, cssr: 99.72, dcr: 0.17, prb: 55.4, totalSectors: 465, congestedBase: 0 },
      { nameTh: 'อ.เมืองปทุมธานี', nameEn: 'Mueang Pathum Thani', baseTrafficTb: 108, share5g: 0.29, baseUsersK: 75, eventLiftPct: 3.5, cssr: 99.77, dcr: 0.14, prb: 49.8, totalSectors: 380, congestedBase: 0 },
    ]),
  },

  // ======================== NE (ภาคตะวันออกเฉียงเหนือ — Inspired by Reference Map) ========================
  {
    id: 'NMA',
    region: 'NE',
    nameTh: 'นครราชสีมา',
    nameEn: 'Nakhon Ratchasima',
    svgPath: 'M 68 258 L 166 252 L 185 338 L 106 365 L 54 328 Z',
    labelX: 118,
    labelY: 312,
    districts: buildDistrictGrid('NMA', [
      { nameTh: 'อ.ปากช่อง (M6-มิตรภาพ)', nameEn: 'Pak Chong', baseTrafficTb: 162, share5g: 0.32, baseUsersK: 118, eventLiftPct: 11.4, cssr: 99.52, dcr: 0.26, prb: 72.4, totalSectors: 740, congestedBase: 2 },
      { nameTh: 'อ.เมืองนครราชสีมา', nameEn: 'Mueang Korat', baseTrafficTb: 218, share5g: 0.35, baseUsersK: 156, eventLiftPct: 6.2, cssr: 99.78, dcr: 0.15, prb: 62.1, totalSectors: 980, congestedBase: 0 },
      { nameTh: 'อ.สีคิ้ว', nameEn: 'Sikhio', baseTrafficTb: 92, share5g: 0.28, baseUsersK: 68, eventLiftPct: 8.6, cssr: 99.64, dcr: 0.21, prb: 67.2, totalSectors: 420, congestedBase: 1 },
      { nameTh: 'อ.ปักธงชัย (ทล.304)', nameEn: 'Pak Thong Chai', baseTrafficTb: 84, share5g: 0.29, baseUsersK: 62, eventLiftPct: 9.2, cssr: 99.61, dcr: 0.22, prb: 65.8, totalSectors: 390, congestedBase: 1 },
      { nameTh: 'อ.สูงเนิน', nameEn: 'Sung Noen', baseTrafficTb: 76, share5g: 0.27, baseUsersK: 55, eventLiftPct: 5.4, cssr: 99.48, dcr: 0.24, prb: 61.5, totalSectors: 350, congestedBase: 0 },
      { nameTh: 'อ.พิมาย', nameEn: 'Phimai', baseTrafficTb: 68, share5g: 0.25, baseUsersK: 49, eventLiftPct: 3.8, cssr: 99.82, dcr: 0.12, prb: 48.9, totalSectors: 310, congestedBase: 0 },
    ]),
  },
  {
    id: 'BRM',
    region: 'NE',
    nameTh: 'บุรีรัมย์',
    nameEn: 'Buri Ram',
    svgPath: 'M 166 252 L 236 258 L 244 345 L 185 338 Z',
    labelX: 204,
    labelY: 304,
    districts: buildDistrictGrid('BRM', [
      { nameTh: 'อ.เมืองบุรีรัมย์ (ช้างอารีน่า)', nameEn: 'Mueang Buri Ram', baseTrafficTb: 146, share5g: 0.34, baseUsersK: 108, eventLiftPct: 12.6, cssr: 99.71, dcr: 0.18, prb: 68.4, totalSectors: 620, congestedBase: 1 },
      { nameTh: 'อ.นางรอง (ทล.24)', nameEn: 'Nang Rong', baseTrafficTb: 94, share5g: 0.28, baseUsersK: 69, eventLiftPct: 8.8, cssr: 99.79, dcr: 0.14, prb: 61.2, totalSectors: 410, congestedBase: 0 },
      { nameTh: 'อ.ประโคนชัย', nameEn: 'Prakhon Chai', baseTrafficTb: 64, share5g: 0.25, baseUsersK: 46, eventLiftPct: 4.5, cssr: 99.84, dcr: 0.11, prb: 49.5, totalSectors: 290, congestedBase: 0 },
      { nameTh: 'อ.ลำปลายมาศ', nameEn: 'Lam Plai Mat', baseTrafficTb: 58, share5g: 0.24, baseUsersK: 42, eventLiftPct: 3.9, cssr: 99.85, dcr: 0.11, prb: 46.8, totalSectors: 265, congestedBase: 0 },
    ]),
  },
  {
    id: 'KKN',
    region: 'NE',
    nameTh: 'ขอนแก่น',
    nameEn: 'Khon Kaen',
    svgPath: 'M 122 162 L 204 156 L 214 238 L 138 242 Z',
    labelX: 168,
    labelY: 202,
    districts: buildDistrictGrid('KKN', [
      { nameTh: 'อ.เมืองขอนแก่น (ศาลากลาง-เคานต์ดาวน์)', nameEn: 'Mueang Khon Kaen', baseTrafficTb: 204, share5g: 0.36, baseUsersK: 148, eventLiftPct: 9.4, cssr: 99.62, dcr: 0.21, prb: 71.8, totalSectors: 890, congestedBase: 2 },
      { nameTh: 'อ.บ้านไผ่ (ทล.2 / ทล.23)', nameEn: 'Ban Phai', baseTrafficTb: 86, share5g: 0.28, baseUsersK: 63, eventLiftPct: 6.1, cssr: 99.74, dcr: 0.16, prb: 63.5, totalSectors: 380, congestedBase: 0 },
      { nameTh: 'อ.พล (มิตรภาพ)', nameEn: 'Phon', baseTrafficTb: 74, share5g: 0.27, baseUsersK: 54, eventLiftPct: 5.8, cssr: 99.76, dcr: 0.15, prb: 60.4, totalSectors: 340, congestedBase: 0 },
      { nameTh: 'อ.โนนศิลา', nameEn: 'Non Sila', baseTrafficTb: 48, share5g: 0.25, baseUsersK: 35, eventLiftPct: 4.9, cssr: 99.81, dcr: 0.13, prb: 57.2, totalSectors: 225, congestedBase: 0 },
    ]),
  },
  {
    id: 'CPM',
    region: 'NE',
    nameTh: 'ชัยภูมิ',
    nameEn: 'Chaiyaphum',
    svgPath: 'M 54 176 L 122 162 L 138 242 L 68 258 Z',
    labelX: 96,
    labelY: 214,
    districts: buildDistrictGrid('CPM', [
      { nameTh: 'อ.เมืองชัยภูมิ', nameEn: 'Mueang Chaiyaphum', baseTrafficTb: 112, share5g: 0.29, baseUsersK: 82, eventLiftPct: 6.4, cssr: 99.81, dcr: 0.13, prb: 56.8, totalSectors: 480, congestedBase: 0 },
      { nameTh: 'อ.บำเหน็จณรงค์ (ทล.205)', nameEn: 'Bamnet Narong', baseTrafficTb: 78, share5g: 0.27, baseUsersK: 57, eventLiftPct: 8.2, cssr: 99.75, dcr: 0.16, prb: 62.4, totalSectors: 340, congestedBase: 0 },
      { nameTh: 'อ.จัตุรัส (ทล.201)', nameEn: 'Chatturat', baseTrafficTb: 64, share5g: 0.26, baseUsersK: 47, eventLiftPct: 7.1, cssr: 99.78, dcr: 0.14, prb: 59.1, totalSectors: 290, congestedBase: 0 },
      { nameTh: 'อ.ภูเขียว', nameEn: 'Phu Khiao', baseTrafficTb: 58, share5g: 0.24, baseUsersK: 42, eventLiftPct: 4.2, cssr: 99.84, dcr: 0.12, prb: 49.3, totalSectors: 260, congestedBase: 0 },
    ]),
  },
  {
    id: 'UDN',
    region: 'NE',
    nameTh: 'อุดรธานี',
    nameEn: 'Udon Thani',
    svgPath: 'M 142 74 L 236 74 L 238 148 L 146 152 Z',
    labelX: 192,
    labelY: 116,
    districts: buildDistrictGrid('UDN', [
      { nameTh: 'อ.เมืองอุดรธานี', nameEn: 'Mueang Udon Thani', baseTrafficTb: 178, share5g: 0.34, baseUsersK: 132, eventLiftPct: 4.4, cssr: 99.82, dcr: 0.12, prb: 58.6, totalSectors: 760, congestedBase: 0 },
      { nameTh: 'อ.กุมภวาปี (ทล.2)', nameEn: 'Kumphawapi', baseTrafficTb: 82, share5g: 0.27, baseUsersK: 61, eventLiftPct: 5.2, cssr: 99.84, dcr: 0.11, prb: 54.1, totalSectors: 360, congestedBase: 0 },
      { nameTh: 'อ.บ้านดุง', nameEn: 'Ban Dung', baseTrafficTb: 64, share5g: 0.25, baseUsersK: 48, eventLiftPct: 7.6, cssr: 99.79, dcr: 0.14, prb: 56.8, totalSectors: 295, congestedBase: 0 },
      { nameTh: 'อ.หนองหาน', nameEn: 'Nong Han', baseTrafficTb: 56, share5g: 0.24, baseUsersK: 41, eventLiftPct: 3.1, cssr: 99.86, dcr: 0.1, prb: 47.2, totalSectors: 255, congestedBase: 0 },
    ]),
  },
  {
    id: 'LEI',
    region: 'NE',
    nameTh: 'เลย',
    nameEn: 'Loei',
    svgPath: 'M 48 82 L 138 78 L 136 160 L 54 172 Z',
    labelX: 94,
    labelY: 126,
    districts: buildDistrictGrid('LEI', [
      { nameTh: 'อ.เชียงคาน', nameEn: 'Chiang Khan', baseTrafficTb: 74, share5g: 0.3, baseUsersK: 56, eventLiftPct: 11.2, cssr: 99.72, dcr: 0.17, prb: 65.4, totalSectors: 310, congestedBase: 1 },
      { nameTh: 'อ.เมืองเลย', nameEn: 'Mueang Loei', baseTrafficTb: 88, share5g: 0.29, baseUsersK: 64, eventLiftPct: 5.8, cssr: 99.81, dcr: 0.13, prb: 56.2, totalSectors: 380, congestedBase: 0 },
      { nameTh: 'อ.ภูกระดึง', nameEn: 'Phu Kradueng', baseTrafficTb: 52, share5g: 0.26, baseUsersK: 39, eventLiftPct: 12.8, cssr: 99.69, dcr: 0.19, prb: 64.0, totalSectors: 240, congestedBase: 0 },
      { nameTh: 'อ.วังสะพุง', nameEn: 'Wang Saphung', baseTrafficTb: 54, share5g: 0.25, baseUsersK: 40, eventLiftPct: 4.1, cssr: 99.84, dcr: 0.12, prb: 48.6, totalSectors: 250, congestedBase: 0 },
    ]),
  },
  {
    id: 'SRN',
    region: 'NE',
    nameTh: 'สุรินทร์',
    nameEn: 'Surin',
    svgPath: 'M 236 258 L 304 260 L 308 345 L 244 345 Z',
    labelX: 272,
    labelY: 304,
    districts: buildDistrictGrid('SRN', [
      { nameTh: 'อ.เมืองสุรินทร์', nameEn: 'Mueang Surin', baseTrafficTb: 118, share5g: 0.29, baseUsersK: 86, eventLiftPct: 4.6, cssr: 99.8, dcr: 0.14, prb: 54.8, totalSectors: 510, congestedBase: 0 },
      { nameTh: 'อ.ปราสาท (ทล.24)', nameEn: 'Prasat', baseTrafficTb: 72, share5g: 0.26, baseUsersK: 52, eventLiftPct: 6.4, cssr: 99.78, dcr: 0.15, prb: 58.2, totalSectors: 320, congestedBase: 0 },
      { nameTh: 'อ.ศีขรภูมิ (ทล.226)', nameEn: 'Sikhoraphum', baseTrafficTb: 56, share5g: 0.25, baseUsersK: 41, eventLiftPct: 5.2, cssr: 99.58, dcr: 0.34, prb: 57.6, totalSectors: 265, congestedBase: 0 },
      { nameTh: 'อ.สังขะ', nameEn: 'Sangkha', baseTrafficTb: 52, share5g: 0.24, baseUsersK: 38, eventLiftPct: 4.0, cssr: 99.83, dcr: 0.12, prb: 49.1, totalSectors: 245, congestedBase: 0 },
    ]),
  },
  {
    id: 'UBN',
    region: 'NE',
    nameTh: 'อุบลราชธานี',
    nameEn: 'Ubon Ratchathani',
    svgPath: 'M 308 242 L 412 248 L 418 348 L 308 345 Z',
    labelX: 364,
    labelY: 298,
    districts: buildDistrictGrid('UBN', [
      { nameTh: 'อ.เมืองอุบลราชธานี', nameEn: 'Mueang Ubon', baseTrafficTb: 164, share5g: 0.32, baseUsersK: 118, eventLiftPct: 3.4, cssr: 99.84, dcr: 0.11, prb: 53.2, totalSectors: 710, congestedBase: 0 },
      { nameTh: 'อ.วารินชำราบ', nameEn: 'Warin Chamrap', baseTrafficTb: 98, share5g: 0.28, baseUsersK: 72, eventLiftPct: 2.8, cssr: 99.85, dcr: 0.11, prb: 51.4, totalSectors: 420, congestedBase: 0 },
      { nameTh: 'อ.เดชอุดม', nameEn: 'Det Udom', baseTrafficTb: 66, share5g: 0.24, baseUsersK: 48, eventLiftPct: 2.1, cssr: 99.86, dcr: 0.1, prb: 46.8, totalSectors: 295, congestedBase: 0 },
      { nameTh: 'อ.พิบูลมังสาหาร', nameEn: 'Phibun Mangsahan', baseTrafficTb: 60, share5g: 0.24, baseUsersK: 44, eventLiftPct: 3.6, cssr: 99.84, dcr: 0.11, prb: 48.2, totalSectors: 270, congestedBase: 0 },
    ]),
  },
  {
    id: 'SNK',
    region: 'NE',
    nameTh: 'สกลนคร-นครพนม',
    nameEn: 'Sakon Nakhon',
    svgPath: 'M 238 82 L 382 96 L 395 178 L 244 166 Z',
    labelX: 315,
    labelY: 132,
    districts: buildDistrictGrid('SNK', [
      { nameTh: 'อ.เมืองสกลนคร', nameEn: 'Mueang Sakon Nakhon', baseTrafficTb: 96, share5g: 0.27, baseUsersK: 70, eventLiftPct: 2.4, cssr: 99.85, dcr: 0.11, prb: 49.4, totalSectors: 420, congestedBase: 0 },
      { nameTh: 'อ.สว่างแดนดิน (ทล.22)', nameEn: 'Sawang Daen Din', baseTrafficTb: 72, share5g: 0.26, baseUsersK: 52, eventLiftPct: 3.8, cssr: 99.83, dcr: 0.12, prb: 52.1, totalSectors: 320, congestedBase: 0 },
      { nameTh: 'อ.เมืองนครพนม (ริมโขง)', nameEn: 'Mueang Nakhon Phanom', baseTrafficTb: 84, share5g: 0.28, baseUsersK: 62, eventLiftPct: 5.6, cssr: 99.81, dcr: 0.13, prb: 54.6, totalSectors: 365, congestedBase: 0 },
      { nameTh: 'อ.ธาตุพนม', nameEn: 'That Phanom', baseTrafficTb: 52, share5g: 0.25, baseUsersK: 38, eventLiftPct: 6.2, cssr: 99.82, dcr: 0.12, prb: 53.0, totalSectors: 240, congestedBase: 0 },
    ]),
  },
  {
    id: 'ROI',
    region: 'NE',
    nameTh: 'ร้อยเอ็ด-มหาสารคาม',
    nameEn: 'Roi Et & Maha Sarakham',
    svgPath: 'M 214 166 L 336 172 L 328 242 L 214 238 Z',
    labelX: 274,
    labelY: 205,
    districts: buildDistrictGrid('ROI', [
      { nameTh: 'อ.เมืองร้อยเอ็ด (หอโหวด)', nameEn: 'Mueang Roi Et', baseTrafficTb: 118, share5g: 0.29, baseUsersK: 86, eventLiftPct: 4.8, cssr: 99.8, dcr: 0.13, prb: 56.2, totalSectors: 510, congestedBase: 0 },
      { nameTh: 'อ.เมืองมหาสารคาม', nameEn: 'Mueang Maha Sarakham', baseTrafficTb: 108, share5g: 0.3, baseUsersK: 80, eventLiftPct: 2.2, cssr: 99.83, dcr: 0.12, prb: 52.8, totalSectors: 465, congestedBase: 0 },
      { nameTh: 'อ.กันทรวิชัย (มมส.)', nameEn: 'Kantharawichai', baseTrafficTb: 74, share5g: 0.31, baseUsersK: 56, eventLiftPct: -1.8, cssr: 99.88, dcr: 0.09, prb: 45.2, totalSectors: 325, congestedBase: 0 },
      { nameTh: 'อ.สุวรรณภูมิ', nameEn: 'Suwannaphum', baseTrafficTb: 54, share5g: 0.24, baseUsersK: 40, eventLiftPct: 3.2, cssr: 99.85, dcr: 0.11, prb: 48.1, totalSectors: 245, congestedBase: 0 },
    ]),
  },

  // ======================== N (ภาคเหนือ — Matches User's Excel Template North Rows!) ========================
  {
    id: 'CMI',
    region: 'N',
    nameTh: 'เชียงใหม่',
    nameEn: 'Chiang Mai',
    svgPath: 'M 72 48 L 198 44 L 212 162 L 88 174 Z',
    labelX: 142,
    labelY: 110,
    districts: buildDistrictGrid('CMI', [
      { nameTh: 'อ.เมืองเชียงใหม่ (ท่าแพ-นิมมาน)', nameEn: 'Mueang Chiang Mai', baseTrafficTb: 256, share5g: 0.39, baseUsersK: 186, eventLiftPct: 16.8, cssr: 99.48, dcr: 0.28, prb: 76.4, totalSectors: 1080, congestedBase: 3 },
      { nameTh: 'อ.แม่ริม (ม่อนแจ่ม)', nameEn: 'Mae Rim', baseTrafficTb: 94, share5g: 0.31, baseUsersK: 68, eventLiftPct: 14.2, cssr: 99.64, dcr: 0.21, prb: 66.8, totalSectors: 410, congestedBase: 1 },
      { nameTh: 'อ.สันทราย', nameEn: 'San Sai', baseTrafficTb: 112, share5g: 0.32, baseUsersK: 81, eventLiftPct: 7.4, cssr: 99.78, dcr: 0.14, prb: 58.2, totalSectors: 470, congestedBase: 0 },
      { nameTh: 'อ.จอมทอง (ดอยอินทนนท์)', nameEn: 'Chom Thong', baseTrafficTb: 78, share5g: 0.28, baseUsersK: 58, eventLiftPct: 19.4, cssr: 99.42, dcr: 0.32, prb: 74.1, totalSectors: 340, congestedBase: 2 },
    ]),
  },
  {
    id: 'PLK',
    region: 'N',
    nameTh: 'พิษณุโลก',
    nameEn: 'Phitsanulok',
    svgPath: 'M 212 162 L 332 156 L 342 252 L 218 258 Z',
    labelX: 276,
    labelY: 208,
    districts: buildDistrictGrid('PLK', [
      { nameTh: 'อ.เมืองพิษณุโลก (Central Countdown)', nameEn: 'Mueang Phitsanulok', baseTrafficTb: 164, share5g: 0.34, baseUsersK: 120, eventLiftPct: 13.6, cssr: 99.62, dcr: 0.22, prb: 71.2, totalSectors: 680, congestedBase: 2 },
      { nameTh: 'อ.วังทอง (ทล.12)', nameEn: 'Wang Thong', baseTrafficTb: 72, share5g: 0.27, baseUsersK: 52, eventLiftPct: 8.4, cssr: 99.79, dcr: 0.14, prb: 59.6, totalSectors: 315, congestedBase: 0 },
      { nameTh: 'อ.พรหมพิราม', nameEn: 'Phrom Phiram', baseTrafficTb: 54, share5g: 0.25, baseUsersK: 39, eventLiftPct: 4.2, cssr: 99.84, dcr: 0.11, prb: 48.5, totalSectors: 245, congestedBase: 0 },
      { nameTh: 'อ.นครไทย', nameEn: 'Nakhon Thai', baseTrafficTb: 58, share5g: 0.26, baseUsersK: 42, eventLiftPct: 9.1, cssr: 99.76, dcr: 0.16, prb: 56.4, totalSectors: 260, congestedBase: 0 },
    ]),
  },
  {
    id: 'TAK',
    region: 'N',
    nameTh: 'ตาก',
    nameEn: 'Tak',
    svgPath: 'M 52 178 L 166 174 L 168 312 L 62 320 Z',
    labelX: 112,
    labelY: 246,
    districts: buildDistrictGrid('TAK', [
      { nameTh: 'อ.เมืองตาก (ทล.1)', nameEn: 'Mueang Tak', baseTrafficTb: 84, share5g: 0.28, baseUsersK: 61, eventLiftPct: 9.8, cssr: 99.72, dcr: 0.17, prb: 63.4, totalSectors: 360, congestedBase: 0 },
      { nameTh: 'อ.แม่สอด (ทล.105)', nameEn: 'Mae Sot', baseTrafficTb: 112, share5g: 0.3, baseUsersK: 82, eventLiftPct: 7.2, cssr: 99.78, dcr: 0.14, prb: 58.9, totalSectors: 480, congestedBase: 0 },
      { nameTh: 'อ.วังเจ้า', nameEn: 'Wang Chao', baseTrafficTb: 48, share5g: 0.26, baseUsersK: 35, eventLiftPct: 8.6, cssr: 99.79, dcr: 0.14, prb: 57.1, totalSectors: 215, congestedBase: 0 },
      { nameTh: 'อ.บ้านตาก', nameEn: 'Ban Tak', baseTrafficTb: 52, share5g: 0.25, baseUsersK: 38, eventLiftPct: 6.4, cssr: 99.82, dcr: 0.12, prb: 52.4, totalSectors: 230, congestedBase: 0 },
    ]),
  },
  {
    id: 'PBN',
    region: 'N',
    nameTh: 'เพชรบูรณ์ (เขาค้อ)',
    nameEn: 'Phetchabun',
    svgPath: 'M 332 156 L 418 164 L 412 316 L 326 308 Z',
    labelX: 374,
    labelY: 238,
    districts: buildDistrictGrid('PBN', [
      { nameTh: 'อ.เขาค้อ (กังหันลม-ภูทับเบิก)', nameEn: 'Khao Kho', baseTrafficTb: 108, share5g: 0.33, baseUsersK: 84, eventLiftPct: 22.4, cssr: 99.32, dcr: 0.36, prb: 79.8, totalSectors: 420, congestedBase: 3 },
      { nameTh: 'อ.หล่มสัก', nameEn: 'Lom Sak', baseTrafficTb: 86, share5g: 0.28, baseUsersK: 63, eventLiftPct: 10.6, cssr: 99.71, dcr: 0.18, prb: 64.2, totalSectors: 370, congestedBase: 0 },
      { nameTh: 'อ.เมืองเพชรบูรณ์', nameEn: 'Mueang Phetchabun', baseTrafficTb: 96, share5g: 0.29, baseUsersK: 70, eventLiftPct: 6.8, cssr: 99.79, dcr: 0.14, prb: 57.6, totalSectors: 410, congestedBase: 0 },
      { nameTh: 'อ.วิเชียรบุรี', nameEn: 'Wichian Buri', baseTrafficTb: 64, share5g: 0.25, baseUsersK: 47, eventLiftPct: 5.4, cssr: 99.83, dcr: 0.12, prb: 51.2, totalSectors: 280, congestedBase: 0 },
    ]),
  },
  {
    id: 'UTI',
    region: 'N',
    nameTh: 'อุทัยธานี-กำแพงเพชร',
    nameEn: 'Uthai Thani & Kamphaeng Phet',
    svgPath: 'M 168 258 L 326 258 L 322 362 L 164 358 Z',
    labelX: 246,
    labelY: 310,
    districts: buildDistrictGrid('UTI', [
      { nameTh: 'อ.เมืองอุทัยธานี (ทล.333)', nameEn: 'Mueang Uthai Thani', baseTrafficTb: 74, share5g: 0.27, baseUsersK: 54, eventLiftPct: 8.8, cssr: 99.76, dcr: 0.15, prb: 60.8, totalSectors: 325, congestedBase: 0 },
      { nameTh: 'อ.เมืองกำแพงเพชร (ทล.1)', nameEn: 'Mueang Kamphaeng Phet', baseTrafficTb: 104, share5g: 0.28, baseUsersK: 76, eventLiftPct: 9.4, cssr: 99.74, dcr: 0.16, prb: 63.2, totalSectors: 445, congestedBase: 0 },
      { nameTh: 'อ.คลองขลุง', nameEn: 'Khlong Khlung', baseTrafficTb: 62, share5g: 0.25, baseUsersK: 45, eventLiftPct: 7.2, cssr: 99.8, dcr: 0.13, prb: 55.4, totalSectors: 270, congestedBase: 0 },
      { nameTh: 'อ.บ้านไร่', nameEn: 'Ban Rai', baseTrafficTb: 48, share5g: 0.24, baseUsersK: 36, eventLiftPct: 6.1, cssr: 99.82, dcr: 0.12, prb: 51.0, totalSectors: 215, congestedBase: 0 },
    ]),
  },
  {
    id: 'CRI',
    region: 'N',
    nameTh: 'เชียงราย-ลำปาง',
    nameEn: 'Chiang Rai & Lampang',
    svgPath: 'M 198 44 L 354 52 L 348 156 L 212 162 Z',
    labelX: 278,
    labelY: 106,
    districts: buildDistrictGrid('CRI', [
      { nameTh: 'อ.เมืองเชียงราย (หอนาฬิกา)', nameEn: 'Mueang Chiang Rai', baseTrafficTb: 148, share5g: 0.33, baseUsersK: 108, eventLiftPct: 14.4, cssr: 99.64, dcr: 0.2, prb: 68.5, totalSectors: 620, congestedBase: 1 },
      { nameTh: 'อ.แม่ฟ้าหลวง (ดอยตุง)', nameEn: 'Mae Fa Luang', baseTrafficTb: 62, share5g: 0.28, baseUsersK: 46, eventLiftPct: 16.2, cssr: 99.58, dcr: 0.24, prb: 67.1, totalSectors: 275, congestedBase: 1 },
      { nameTh: 'อ.เมืองลำปาง', nameEn: 'Mueang Lampang', baseTrafficTb: 122, share5g: 0.3, baseUsersK: 88, eventLiftPct: 6.2, cssr: 99.81, dcr: 0.13, prb: 56.4, totalSectors: 515, congestedBase: 0 },
      { nameTh: 'อ.แม่สาย', nameEn: 'Mae Sai', baseTrafficTb: 74, share5g: 0.29, baseUsersK: 55, eventLiftPct: 8.8, cssr: 99.76, dcr: 0.15, prb: 60.2, totalSectors: 320, congestedBase: 0 },
    ]),
  },

  // ======================== ER (ภาคตะวันออก — Matches Bangsean Beach Template!) ========================
  {
    id: 'CBI',
    region: 'ER',
    nameTh: 'ชลบุรี (บางแสน-พัทยา)',
    nameEn: 'Chon Buri',
    svgPath: 'M 86 108 L 236 102 L 246 254 L 106 268 Z',
    labelX: 168,
    labelY: 186,
    districts: buildDistrictGrid('CBI', [
      { nameTh: 'อ.เมืองชลบุรี (หาดบางแสน)', nameEn: 'Mueang Chon Buri (Bangsaen)', baseTrafficTb: 248, share5g: 0.4, baseUsersK: 182, eventLiftPct: 19.6, cssr: 99.26, dcr: 0.38, prb: 82.4, totalSectors: 960, congestedBase: 4 },
      { nameTh: 'อ.บางละมุง (พัทยา Countdown)', nameEn: 'Bang Lamung (Pattaya)', baseTrafficTb: 294, share5g: 0.42, baseUsersK: 214, eventLiftPct: 21.8, cssr: 99.18, dcr: 0.44, prb: 84.6, totalSectors: 1140, congestedBase: 5 },
      { nameTh: 'อ.ศรีราชา', nameEn: 'Si Racha', baseTrafficTb: 186, share5g: 0.35, baseUsersK: 134, eventLiftPct: 7.4, cssr: 99.72, dcr: 0.18, prb: 64.2, totalSectors: 720, congestedBase: 0 },
      { nameTh: 'อ.สัตหีบ', nameEn: 'Sattahip', baseTrafficTb: 114, share5g: 0.33, baseUsersK: 82, eventLiftPct: 11.2, cssr: 99.68, dcr: 0.2, prb: 66.8, totalSectors: 460, congestedBase: 1 },
    ]),
  },
  {
    id: 'RYG',
    region: 'ER',
    nameTh: 'ระยอง',
    nameEn: 'Rayong',
    svgPath: 'M 106 268 L 274 254 L 288 358 L 136 364 Z',
    labelX: 200,
    labelY: 312,
    districts: buildDistrictGrid('RYG', [
      { nameTh: 'อ.เมืองระยอง (หาดแม่รำพึง-เสม็ด)', nameEn: 'Mueang Rayong', baseTrafficTb: 168, share5g: 0.35, baseUsersK: 122, eventLiftPct: 13.4, cssr: 99.66, dcr: 0.21, prb: 68.4, totalSectors: 670, congestedBase: 1 },
      { nameTh: 'อ.แกลง', nameEn: 'Klaeng', baseTrafficTb: 86, share5g: 0.29, baseUsersK: 62, eventLiftPct: 9.2, cssr: 99.76, dcr: 0.15, prb: 60.2, totalSectors: 365, congestedBase: 0 },
      { nameTh: 'อ.ปลวกแดง', nameEn: 'Pluak Daeng', baseTrafficTb: 124, share5g: 0.32, baseUsersK: 88, eventLiftPct: 1.8, cssr: 99.84, dcr: 0.11, prb: 54.6, totalSectors: 495, congestedBase: 0 },
      { nameTh: 'อ.บ้านฉาง', nameEn: 'Ban Chang', baseTrafficTb: 74, share5g: 0.31, baseUsersK: 54, eventLiftPct: 5.4, cssr: 99.8, dcr: 0.13, prb: 56.1, totalSectors: 310, congestedBase: 0 },
    ]),
  },
  {
    id: 'CCO',
    region: 'ER',
    nameTh: 'ฉะเชิงเทรา-ปราจีนบุรี',
    nameEn: 'Chachoengsao & Prachin Buri',
    svgPath: 'M 236 68 L 392 78 L 386 218 L 242 214 Z',
    labelX: 316,
    labelY: 146,
    districts: buildDistrictGrid('CCO', [
      { nameTh: 'อ.เมืองฉะเชิงเทรา (วัดหลวงพ่อโสธร)', nameEn: 'Mueang Chachoengsao', baseTrafficTb: 134, share5g: 0.32, baseUsersK: 96, eventLiftPct: 10.8, cssr: 99.71, dcr: 0.18, prb: 64.8, totalSectors: 540, congestedBase: 0 },
      { nameTh: 'อ.บางปะกง (มอเตอร์เวย์ 7)', nameEn: 'Bang Pakong', baseTrafficTb: 112, share5g: 0.33, baseUsersK: 82, eventLiftPct: 9.6, cssr: 99.74, dcr: 0.16, prb: 63.2, totalSectors: 455, congestedBase: 0 },
      { nameTh: 'อ.กบินทร์บุรี (ทล.304)', nameEn: 'Kabin Buri', baseTrafficTb: 88, share5g: 0.28, baseUsersK: 64, eventLiftPct: 11.4, cssr: 99.69, dcr: 0.19, prb: 66.1, totalSectors: 375, congestedBase: 1 },
      { nameTh: 'อ.ศรีมหาโพธิ', nameEn: 'Si Maha Phot', baseTrafficTb: 78, share5g: 0.29, baseUsersK: 56, eventLiftPct: 2.4, cssr: 99.84, dcr: 0.11, prb: 51.8, totalSectors: 325, congestedBase: 0 },
    ]),
  },
  {
    id: 'CTI',
    region: 'ER',
    nameTh: 'จันทบุรี-ตราด',
    nameEn: 'Chanthaburi & Trat',
    svgPath: 'M 274 218 L 414 222 L 406 356 L 288 358 Z',
    labelX: 348,
    labelY: 290,
    districts: buildDistrictGrid('CTI', [
      { nameTh: 'อ.เมืองจันทบุรี', nameEn: 'Mueang Chanthaburi', baseTrafficTb: 104, share5g: 0.3, baseUsersK: 76, eventLiftPct: 8.6, cssr: 99.78, dcr: 0.14, prb: 59.2, totalSectors: 435, congestedBase: 0 },
      { nameTh: 'อ.เกาะช้าง', nameEn: 'Ko Chang', baseTrafficTb: 64, share5g: 0.32, baseUsersK: 48, eventLiftPct: 18.4, cssr: 99.54, dcr: 0.26, prb: 72.6, totalSectors: 265, congestedBase: 1 },
      { nameTh: 'อ.ท่าใหม่', nameEn: 'Tha Mai', baseTrafficTb: 56, share5g: 0.27, baseUsersK: 41, eventLiftPct: 7.4, cssr: 99.81, dcr: 0.13, prb: 54.8, totalSectors: 245, congestedBase: 0 },
      { nameTh: 'อ.เมืองตราด', nameEn: 'Mueang Trat', baseTrafficTb: 58, share5g: 0.28, baseUsersK: 43, eventLiftPct: 6.2, cssr: 99.82, dcr: 0.12, prb: 53.1, totalSectors: 255, congestedBase: 0 },
    ]),
  },

  // ======================== CR (ภาคกลาง) ========================
  {
    id: 'AYA',
    region: 'CR',
    nameTh: 'พระนครศรีอยุธยา',
    nameEn: 'Phra Nakhon Si Ayutthaya',
    svgPath: 'M 148 82 L 298 78 L 306 206 L 154 212 Z',
    labelX: 226,
    labelY: 146,
    districts: buildDistrictGrid('AYA', [
      { nameTh: 'อ.พระนครศรีอยุธยา (อุทยานประวัติศาสตร์)', nameEn: 'Ayutthaya', baseTrafficTb: 158, share5g: 0.34, baseUsersK: 116, eventLiftPct: 11.8, cssr: 99.7, dcr: 0.18, prb: 65.4, totalSectors: 640, congestedBase: 1 },
      { nameTh: 'อ.บางปะอิน (สายเอเชีย)', nameEn: 'Bang Pa-in', baseTrafficTb: 142, share5g: 0.33, baseUsersK: 104, eventLiftPct: 9.2, cssr: 99.74, dcr: 0.16, prb: 63.8, totalSectors: 580, congestedBase: 0 },
      { nameTh: 'อ.วังน้อย (พหลโยธิน)', nameEn: 'Wang Noi', baseTrafficTb: 118, share5g: 0.31, baseUsersK: 86, eventLiftPct: 12.4, cssr: 99.68, dcr: 0.19, prb: 68.1, totalSectors: 475, congestedBase: 1 },
      { nameTh: 'อ.อุทัย', nameEn: 'Uthai', baseTrafficTb: 86, share5g: 0.3, baseUsersK: 62, eventLiftPct: 3.4, cssr: 99.82, dcr: 0.12, prb: 53.2, totalSectors: 355, congestedBase: 0 },
    ]),
  },
  {
    id: 'SRI',
    region: 'CR',
    nameTh: 'สระบุรี (ประตูสู่อีสาน)',
    nameEn: 'Saraburi',
    svgPath: 'M 298 78 L 414 92 L 408 228 L 306 206 Z',
    labelX: 358,
    labelY: 156,
    districts: buildDistrictGrid('SRI', [
      { nameTh: 'อ.แก่งคอย-มวกเหล็ก (มิตรภาพ)', nameEn: 'Kaeng Khoi & Muak Lek', baseTrafficTb: 132, share5g: 0.32, baseUsersK: 96, eventLiftPct: 15.2, cssr: 99.56, dcr: 0.25, prb: 73.6, totalSectors: 530, congestedBase: 2 },
      { nameTh: 'อ.เมืองสระบุรี', nameEn: 'Mueang Saraburi', baseTrafficTb: 118, share5g: 0.31, baseUsersK: 86, eventLiftPct: 8.4, cssr: 99.76, dcr: 0.15, prb: 62.4, totalSectors: 485, congestedBase: 0 },
      { nameTh: 'อ.หนองแค', nameEn: 'Nong Khae', baseTrafficTb: 94, share5g: 0.3, baseUsersK: 68, eventLiftPct: 6.2, cssr: 99.8, dcr: 0.13, prb: 57.2, totalSectors: 390, congestedBase: 0 },
      { nameTh: 'อ.พระพุทธบาท', nameEn: 'Phra Phutthabat', baseTrafficTb: 68, share5g: 0.27, baseUsersK: 50, eventLiftPct: 7.6, cssr: 99.79, dcr: 0.14, prb: 56.0, totalSectors: 285, congestedBase: 0 },
    ]),
  },
  {
    id: 'NPT',
    region: 'CR',
    nameTh: 'นครปฐม-กาญจนบุรี',
    nameEn: 'Nakhon Pathom & Kanchanaburi',
    svgPath: 'M 54 198 L 192 212 L 214 348 L 68 352 Z',
    labelX: 132,
    labelY: 280,
    districts: buildDistrictGrid('NPT', [
      { nameTh: 'อ.เมืองนครปฐม (องค์พระปฐมเจดีย์)', nameEn: 'Mueang Nakhon Pathom', baseTrafficTb: 152, share5g: 0.33, baseUsersK: 110, eventLiftPct: 6.8, cssr: 99.78, dcr: 0.14, prb: 58.6, totalSectors: 615, congestedBase: 0 },
      { nameTh: 'อ.สามพราน', nameEn: 'Sam Phran', baseTrafficTb: 124, share5g: 0.31, baseUsersK: 90, eventLiftPct: 5.4, cssr: 99.8, dcr: 0.13, prb: 56.2, totalSectors: 505, congestedBase: 0 },
      { nameTh: 'อ.เมืองกาญจนบุรี (สะพานข้ามแม่น้ำแคว)', nameEn: 'Mueang Kanchanaburi', baseTrafficTb: 114, share5g: 0.3, baseUsersK: 84, eventLiftPct: 14.6, cssr: 99.64, dcr: 0.21, prb: 67.4, totalSectors: 470, congestedBase: 1 },
      { nameTh: 'อ.ไทรโยค-ศรีสวัสดิ์', nameEn: 'Sai Yok', baseTrafficTb: 72, share5g: 0.27, baseUsersK: 54, eventLiftPct: 16.8, cssr: 99.6, dcr: 0.23, prb: 66.2, totalSectors: 310, congestedBase: 1 },
    ]),
  },
  {
    id: 'PKN',
    region: 'CR',
    nameTh: 'ประจวบคีรีขันธ์ (หัวหิน)',
    nameEn: 'Prachuap Khiri Khan',
    svgPath: 'M 214 226 L 386 228 L 368 364 L 214 348 Z',
    labelX: 298,
    labelY: 294,
    districts: buildDistrictGrid('PKN', [
      { nameTh: 'อ.หัวหิน (หาดหัวหิน-เคานต์ดาวน์)', nameEn: 'Hua Hin', baseTrafficTb: 174, share5g: 0.38, baseUsersK: 128, eventLiftPct: 18.2, cssr: 99.48, dcr: 0.28, prb: 75.4, totalSectors: 690, congestedBase: 2 },
      { nameTh: 'อ.ชะอำ-ปราณบุรี', nameEn: 'Pran Buri', baseTrafficTb: 96, share5g: 0.32, baseUsersK: 71, eventLiftPct: 13.6, cssr: 99.66, dcr: 0.2, prb: 65.8, totalSectors: 395, congestedBase: 0 },
      { nameTh: 'อ.เมืองประจวบฯ', nameEn: 'Mueang Prachuap', baseTrafficTb: 68, share5g: 0.28, baseUsersK: 50, eventLiftPct: 7.4, cssr: 99.78, dcr: 0.14, prb: 56.4, totalSectors: 295, congestedBase: 0 },
      { nameTh: 'อ.บางสะพาน (เพชรเกษม)', nameEn: 'Bang Saphan', baseTrafficTb: 62, share5g: 0.27, baseUsersK: 46, eventLiftPct: 9.8, cssr: 99.74, dcr: 0.16, prb: 61.2, totalSectors: 270, congestedBase: 0 },
    ]),
  },

  // ======================== SR (ภาคใต้) ========================
  {
    id: 'PKT',
    region: 'SR',
    nameTh: 'ภูเก็ต',
    nameEn: 'Phuket',
    svgPath: 'M 68 186 L 182 182 L 194 316 L 78 322 Z',
    labelX: 132,
    labelY: 252,
    districts: buildDistrictGrid('PKT', [
      { nameTh: 'อ.กะทู้ (หาดป่าตอง)', nameEn: 'Kathu (Patong)', baseTrafficTb: 218, share5g: 0.43, baseUsersK: 162, eventLiftPct: 23.4, cssr: 99.22, dcr: 0.42, prb: 83.6, totalSectors: 820, congestedBase: 4 },
      { nameTh: 'อ.เมืองภูเก็ต', nameEn: 'Mueang Phuket', baseTrafficTb: 196, share5g: 0.4, baseUsersK: 144, eventLiftPct: 16.2, cssr: 99.54, dcr: 0.25, prb: 72.8, totalSectors: 760, congestedBase: 1 },
      { nameTh: 'อ.ถลาง (สนามบิน HKT)', nameEn: 'Thalang (HKT Airport)', baseTrafficTb: 148, share5g: 0.39, baseUsersK: 110, eventLiftPct: 17.8, cssr: 99.52, dcr: 0.26, prb: 74.2, totalSectors: 580, congestedBase: 2 },
    ]),
  },
  {
    id: 'SNI',
    region: 'SR',
    nameTh: 'สุราษฎร์ธานี (เกาะสมุย)',
    nameEn: 'Surat Thani',
    svgPath: 'M 148 54 L 328 58 L 336 184 L 154 182 Z',
    labelX: 244,
    labelY: 120,
    districts: buildDistrictGrid('SNI', [
      { nameTh: 'อ.เกาะสมุย (หาดเฉวง)', nameEn: 'Ko Samui', baseTrafficTb: 162, share5g: 0.38, baseUsersK: 118, eventLiftPct: 19.2, cssr: 99.46, dcr: 0.29, prb: 76.1, totalSectors: 640, congestedBase: 2 },
      { nameTh: 'อ.เกาะพะงัน (Full Moon)', nameEn: 'Ko Pha-ngan', baseTrafficTb: 94, share5g: 0.35, baseUsersK: 72, eventLiftPct: 24.6, cssr: 99.18, dcr: 0.45, prb: 82.4, totalSectors: 365, congestedBase: 3 },
      { nameTh: 'อ.เมืองสุราษฎร์ธานี', nameEn: 'Mueang Surat Thani', baseTrafficTb: 144, share5g: 0.32, baseUsersK: 104, eventLiftPct: 6.4, cssr: 99.78, dcr: 0.14, prb: 58.2, totalSectors: 590, congestedBase: 0 },
      { nameTh: 'อ.พุนพิน', nameEn: 'Phunphin', baseTrafficTb: 82, share5g: 0.29, baseUsersK: 60, eventLiftPct: 7.2, cssr: 99.8, dcr: 0.13, prb: 56.4, totalSectors: 350, congestedBase: 0 },
    ]),
  },
  {
    id: 'SKA',
    region: 'SR',
    nameTh: 'สงขลา (หาดใหญ่)',
    nameEn: 'Songkhla',
    svgPath: 'M 218 228 L 392 232 L 404 368 L 224 364 Z',
    labelX: 312,
    labelY: 298,
    districts: buildDistrictGrid('SKA', [
      { nameTh: 'อ.หาดใหญ่ (เซ็นทรัล-เคานต์ดาวน์)', nameEn: 'Hat Yai', baseTrafficTb: 234, share5g: 0.38, baseUsersK: 172, eventLiftPct: 14.8, cssr: 99.58, dcr: 0.24, prb: 73.2, totalSectors: 920, congestedBase: 2 },
      { nameTh: 'อ.เมืองสงขลา (สมิหลา)', nameEn: 'Mueang Songkhla', baseTrafficTb: 126, share5g: 0.33, baseUsersK: 92, eventLiftPct: 8.6, cssr: 99.74, dcr: 0.16, prb: 61.4, totalSectors: 510, congestedBase: 0 },
      { nameTh: 'อ.สะเดา (ด่านนอก)', nameEn: 'Sadao', baseTrafficTb: 98, share5g: 0.31, baseUsersK: 72, eventLiftPct: 12.2, cssr: 99.68, dcr: 0.19, prb: 66.8, totalSectors: 410, congestedBase: 1 },
      { nameTh: 'อ.จะนะ', nameEn: 'Chana', baseTrafficTb: 56, share5g: 0.26, baseUsersK: 41, eventLiftPct: 3.4, cssr: 99.84, dcr: 0.11, prb: 49.2, totalSectors: 245, congestedBase: 0 },
    ]),
  },
];

const BEFORE_PRESET_CONFIG: Record<
  BeforePeriodPreset,
  { label: string; trafficFactor: number; usersFactor: number }
> = {
  YESTERDAY: { label: 'Yesterday (25 Dec)', trafficFactor: 1.0, usersFactor: 1.0 },
  LAST_WEEK_SAME_DAY: { label: 'Last Week Same Day (19 Dec)', trafficFactor: 0.945, usersFactor: 0.955 },
  WEEKDAY_AVG_7D: { label: 'Normal 7-Day Weekday Avg', trafficFactor: 0.915, usersFactor: 0.93 },
  PRE_FESTIVAL_DEC18: { label: 'Pre-Festival Baseline (18 Dec)', trafficFactor: 0.89, usersFactor: 0.91 },
};

const AFTER_PRESET_CONFIG: Record<
  AfterPeriodPreset,
  { label: string; liftMultiplier: number; prbOffset: number; congFactor: number }
> = {
  TODAY_DEC26: { label: 'Today (26 Dec)', liftMultiplier: 1.0, prbOffset: 0, congFactor: 1.0 },
  EVENT_PEAK_DEC25: { label: 'Event Peak (25 Dec)', liftMultiplier: 1.28, prbOffset: 4.2, congFactor: 1.45 },
  NEWYEAR_EVE_DEC31: { label: 'New Year Eve Peak (31 Dec)', liftMultiplier: 1.65, prbOffset: 8.5, congFactor: 2.1 },
};

function computeHourWindowFraction(startHour: number, endHour: number): number {
  const s = Math.max(0, Math.min(23, Math.floor(startHour)));
  const e = Math.max(s, Math.min(23, Math.floor(endHour)));
  // Diurnal curve weights per hour (00..23)
  const weights = [
    0.022, 0.017, 0.014, 0.013, 0.014, 0.019, 0.029, 0.041,
    0.048, 0.051, 0.052, 0.053, 0.056, 0.054, 0.051, 0.052,
    0.055, 0.060, 0.066, 0.071, 0.073, 0.068, 0.051, 0.030,
  ];
  let sum = 0;
  for (let h = s; h <= e; h++) sum += weights[h];
  return Math.max(0.05, Math.min(1.0, sum));
}

function classifyNodeHealth(
  cssr: number,
  dcr: number,
  prb: number,
  deltaPct: number,
  growthAlertPct: number,
  congested: number,
): HealthStatus {
  if (cssr < 98.0 || dcr > 1.5 || prb >= 85 || congested >= 5) return 'CRITICAL';
  if (cssr < 99.45 || dcr > 0.35 || prb >= 74 || deltaPct >= growthAlertPct || congested >= 2) {
    return 'DEGRADED';
  }
  return 'HEALTHY';
}

export function buildGeoHierarchyState(params: {
  region?: string;
  province?: string;
  district?: string;
  beforePreset?: string;
  afterPreset?: string;
  startHour?: number;
  endHour?: number;
  growthAlertPct?: number;
}): {
  geoHierarchy: GeoHierarchyState;
  scopeKpi: {
    cssrRatioPct: number;
    dcrRatioPct: number;
    prbWeightedPct: number;
    dlThroughputMbps: number;
    totalTrafficTb: number;
    traffic4gTb: number;
    traffic5gTb: number;
    trafficDeltaPct: number;
    rrcUsersK: number;
    usersDeltaPct: number;
    totalSectors: number;
    congestedSectors: number;
  };
} {
  const validRegion = REGIONS.find((r) => r.code === params.region)?.code ?? 'ALL';
  const validProvince =
    validRegion !== 'ALL' && params.province && params.province !== 'ALL'
      ? PROVINCE_SEEDS.find((p) => p.id === params.province && p.region === validRegion)?.id ?? 'ALL'
      : 'ALL';
  const validDistrict =
    validProvince !== 'ALL' && params.district && params.district !== 'ALL'
      ? PROVINCE_SEEDS.find((p) => p.id === validProvince)?.districts.find(
          (d) => d.id === params.district,
        )?.id ?? 'ALL'
      : 'ALL';

  const beforePreset: BeforePeriodPreset =
    params.beforePreset && params.beforePreset in BEFORE_PRESET_CONFIG
      ? (params.beforePreset as BeforePeriodPreset)
      : 'YESTERDAY';
  const afterPreset: AfterPeriodPreset =
    params.afterPreset && params.afterPreset in AFTER_PRESET_CONFIG
      ? (params.afterPreset as AfterPeriodPreset)
      : 'TODAY_DEC26';

  const startHour = Number.isFinite(params.startHour)
    ? Math.max(0, Math.min(23, Number(params.startHour)))
    : 0;
  const endHour = Number.isFinite(params.endHour)
    ? Math.max(startHour, Math.min(23, Number(params.endHour)))
    : 23;
  const growthAlertPct = Number.isFinite(params.growthAlertPct)
    ? Math.max(2, Math.min(35, Number(params.growthAlertPct)))
    : 10;

  const beforeCfg = BEFORE_PRESET_CONFIG[beforePreset];
  const afterCfg = AFTER_PRESET_CONFIG[afterPreset];
  const hourFrac = computeHourWindowFraction(startHour, endHour);
  const peakFactor = startHour >= 17 && endHour <= 22 ? 1.18 : 1.0;

  // Evaluate a single district under the selected before/after parameters
  const evalDistrict = (p: ProvinceSeed, d: ProvinceSeed['districts'][number]) => {
    const beforeTb = Number((d.baseTrafficTb * hourFrac * beforeCfg.trafficFactor).toFixed(2));
    const effLiftPct = d.eventLiftPct * afterCfg.liftMultiplier * peakFactor;
    const afterTb = Number(
      (d.baseTrafficTb * hourFrac * (1 + effLiftPct / 100)).toFixed(2),
    );
    const deltaPct = beforeTb > 0 ? Number((((afterTb - beforeTb) / beforeTb) * 100).toFixed(1)) : 0;

    const usersBeforeK = Number((d.baseUsersK * beforeCfg.usersFactor * peakFactor).toFixed(1));
    const usersAfterK = Number(
      (d.baseUsersK * (1 + (effLiftPct * 0.72) / 100) * peakFactor).toFixed(1),
    );
    const usersDeltaPct =
      usersBeforeK > 0 ? Number((((usersAfterK - usersBeforeK) / usersBeforeK) * 100).toFixed(1)) : 0;

    const prb = Math.min(97.5, Number((d.prb + afterCfg.prbOffset * (peakFactor > 1 ? 1.15 : 1)).toFixed(1)));
    const cssr = Math.max(91.0, Number((d.cssr - (afterCfg.prbOffset > 0 ? afterCfg.prbOffset * 0.04 : 0)).toFixed(2)));
    const dcr = Number((d.dcr + (afterCfg.prbOffset > 0 ? afterCfg.prbOffset * 0.03 : 0)).toFixed(2));
    const congested = Math.round(d.congestedBase * afterCfg.congFactor * (peakFactor > 1 ? 1.25 : 1));

    return {
      beforeTb,
      afterTb,
      after4gTb: Number((afterTb * (1 - d.share5g)).toFixed(2)),
      after5gTb: Number((afterTb * d.share5g).toFixed(2)),
      deltaPct,
      usersBeforeK,
      usersAfterK,
      usersDeltaPct,
      cssr,
      dcr,
      prb,
      totalSectors: d.totalSectors,
      congested,
    };
  };

  // Determine active hierarchy level
  let activeLevel: GeoScopeLevel = 'OVERVIEW';
  if (validDistrict !== 'ALL') activeLevel = 'DISTRICT';
  else if (validProvince !== 'ALL') activeLevel = 'PROVINCE';
  else if (validRegion !== 'ALL') activeLevel = 'REGION';

  // Aggregate districts into infographic nodes depending on activeLevel:
  // OVERVIEW -> show 6 Regions
  // REGION -> show Provinces in that Region (ราย region แสดงข้อมูลย่อยรายจังหวัด)
  // PROVINCE / DISTRICT -> show Districts in that Province (รายจังหวัด แสดงข้อมูลย่อยรายอำเภอ)
  const infographicNodes: GeoInfographicNode[] = [];
  let infographicTitleTh = 'ภาพรวม Traffic รายภูมิภาค (ทั้งประเทศ)';
  let infographicSubtitle = 'คลิกที่ภาคเพื่อเจาะลึกข้อมูลรายจังหวัด';
  let infographicViewBox = '0 0 460 440';

  if (validRegion === 'ALL') {
    for (const reg of REGIONS) {
      const regProvs = PROVINCE_SEEDS.filter((p) => p.region === reg.code);
      let beforeTb = 0;
      let afterTb = 0;
      let after4gTb = 0;
      let after5gTb = 0;
      let usersBeforeK = 0;
      let usersAfterK = 0;
      let wCssr = 0;
      let wDcr = 0;
      let wPrb = 0;
      let totalSectors = 0;
      let congested = 0;

      for (const p of regProvs) {
        for (const d of p.districts) {
          const ev = evalDistrict(p, d);
          beforeTb += ev.beforeTb;
          afterTb += ev.afterTb;
          after4gTb += ev.after4gTb;
          after5gTb += ev.after5gTb;
          usersBeforeK += ev.usersBeforeK;
          usersAfterK += ev.usersAfterK;
          wCssr += ev.cssr * ev.totalSectors;
          wDcr += ev.dcr * ev.totalSectors;
          wPrb += ev.prb * ev.totalSectors;
          totalSectors += ev.totalSectors;
          congested += ev.congested;
        }
      }

      const deltaPct = beforeTb > 0 ? Number((((afterTb - beforeTb) / beforeTb) * 100).toFixed(1)) : 0;
      const usersDeltaPct =
        usersBeforeK > 0 ? Number((((usersAfterK - usersBeforeK) / usersBeforeK) * 100).toFixed(1)) : 0;
      const cssr = totalSectors > 0 ? Number((wCssr / totalSectors).toFixed(2)) : 99.8;
      const dcr = totalSectors > 0 ? Number((wDcr / totalSectors).toFixed(2)) : 0.15;
      const prb = totalSectors > 0 ? Number((wPrb / totalSectors).toFixed(1)) : 55.0;

      infographicNodes.push({
        id: reg.code,
        level: 'REGION',
        code: reg.code,
        nameTh: reg.nameTh,
        nameEn: reg.nameEn,
        parentRegion: reg.code,
        svgPath: REGION_SVG_PATHS[reg.code].path,
        labelX: REGION_SVG_PATHS[reg.code].lx,
        labelY: REGION_SVG_PATHS[reg.code].ly,
        sumTrafficBeforeTb: Number(beforeTb.toFixed(1)),
        sumTrafficAfterTb: Number(afterTb.toFixed(1)),
        sumTraffic4gTb: Number(after4gTb.toFixed(1)),
        sumTraffic5gTb: Number(after5gTb.toFixed(1)),
        trafficDeltaPct: deltaPct,
        rrcUsersBeforeK: Number(usersBeforeK.toFixed(1)),
        rrcUsersAfterK: Number(usersAfterK.toFixed(1)),
        usersDeltaPct,
        cssrPct: cssr,
        dcrPct: dcr,
        prbUtilPct: prb,
        congestedSectors: congested,
        totalSectors,
        health: classifyNodeHealth(cssr, dcr, prb, deltaPct, growthAlertPct, congested),
      });
    }
  } else if (validProvince === 'ALL') {
    const regObj = REGIONS.find((r) => r.code === validRegion)!;
    infographicTitleTh = `Traffic รายจังหวัด — ${regObj.nameTh} (${regObj.code})`;
    infographicSubtitle = 'แสดงขอบเขตและปริมาณ Traffic รายจังหวัด · คลิกจังหวัดเพื่อดูรายอำเภอ';
    infographicViewBox = '0 0 460 390';

    const regProvs = PROVINCE_SEEDS.filter((p) => p.region === validRegion);
    for (const p of regProvs) {
      let beforeTb = 0;
      let afterTb = 0;
      let after4gTb = 0;
      let after5gTb = 0;
      let usersBeforeK = 0;
      let usersAfterK = 0;
      let wCssr = 0;
      let wDcr = 0;
      let wPrb = 0;
      let totalSectors = 0;
      let congested = 0;

      for (const d of p.districts) {
        const ev = evalDistrict(p, d);
        beforeTb += ev.beforeTb;
        afterTb += ev.afterTb;
        after4gTb += ev.after4gTb;
        after5gTb += ev.after5gTb;
        usersBeforeK += ev.usersBeforeK;
        usersAfterK += ev.usersAfterK;
        wCssr += ev.cssr * ev.totalSectors;
        wDcr += ev.dcr * ev.totalSectors;
        wPrb += ev.prb * ev.totalSectors;
        totalSectors += ev.totalSectors;
        congested += ev.congested;
      }

      const deltaPct = beforeTb > 0 ? Number((((afterTb - beforeTb) / beforeTb) * 100).toFixed(1)) : 0;
      const usersDeltaPct =
        usersBeforeK > 0 ? Number((((usersAfterK - usersBeforeK) / usersBeforeK) * 100).toFixed(1)) : 0;
      const cssr = totalSectors > 0 ? Number((wCssr / totalSectors).toFixed(2)) : 99.8;
      const dcr = totalSectors > 0 ? Number((wDcr / totalSectors).toFixed(2)) : 0.15;
      const prb = totalSectors > 0 ? Number((wPrb / totalSectors).toFixed(1)) : 55.0;

      infographicNodes.push({
        id: p.id,
        level: 'PROVINCE',
        code: p.id,
        nameTh: p.nameTh,
        nameEn: p.nameEn,
        parentRegion: p.region,
        svgPath: p.svgPath,
        labelX: p.labelX,
        labelY: p.labelY,
        sumTrafficBeforeTb: Number(beforeTb.toFixed(1)),
        sumTrafficAfterTb: Number(afterTb.toFixed(1)),
        sumTraffic4gTb: Number(after4gTb.toFixed(1)),
        sumTraffic5gTb: Number(after5gTb.toFixed(1)),
        trafficDeltaPct: deltaPct,
        rrcUsersBeforeK: Number(usersBeforeK.toFixed(1)),
        rrcUsersAfterK: Number(usersAfterK.toFixed(1)),
        usersDeltaPct,
        cssrPct: cssr,
        dcrPct: dcr,
        prbUtilPct: prb,
        congestedSectors: congested,
        totalSectors,
        health: classifyNodeHealth(cssr, dcr, prb, deltaPct, growthAlertPct, congested),
      });
    }
  } else {
    const prov = PROVINCE_SEEDS.find((p) => p.id === validProvince)!;
    infographicTitleTh = `Traffic รายอำเภอ/เขต — จ.${prov.nameTh}`;
    infographicSubtitle = 'แสดงขอบเขตและปริมาณ Traffic รายอำเภอ · คลิกอำเภอเพื่อกรอง KPI เฉพาะพื้นที่';
    infographicViewBox = '0 0 460 390';

    for (const d of prov.districts) {
      const ev = evalDistrict(prov, d);
      infographicNodes.push({
        id: d.id,
        level: 'DISTRICT',
        code: d.id,
        nameTh: d.nameTh,
        nameEn: d.nameEn,
        parentRegion: prov.region,
        parentProvince: prov.id,
        svgPath: d.svgPath,
        labelX: d.labelX,
        labelY: d.labelY,
        sumTrafficBeforeTb: Number(ev.beforeTb.toFixed(1)),
        sumTrafficAfterTb: Number(ev.afterTb.toFixed(1)),
        sumTraffic4gTb: Number(ev.after4gTb.toFixed(1)),
        sumTraffic5gTb: Number(ev.after5gTb.toFixed(1)),
        trafficDeltaPct: ev.deltaPct,
        rrcUsersBeforeK: ev.usersBeforeK,
        rrcUsersAfterK: ev.usersAfterK,
        usersDeltaPct: ev.usersDeltaPct,
        cssrPct: ev.cssr,
        dcrPct: ev.dcr,
        prbUtilPct: ev.prb,
        congestedSectors: ev.congested,
        totalSectors: ev.totalSectors,
        health: classifyNodeHealth(
          ev.cssr,
          ev.dcr,
          ev.prb,
          ev.deltaPct,
          growthAlertPct,
          ev.congested,
        ),
      });
    }
  }

  // Compute scope KPI roll-up (if district is chosen, isolate that district; otherwise sum infographicNodes)
  const scopedNodes =
    validDistrict !== 'ALL'
      ? infographicNodes.filter((n) => n.id === validDistrict)
      : infographicNodes;

  let sumBefore = 0;
  let sumAfter = 0;
  let sum4g = 0;
  let sum5g = 0;
  let sumUsersBefore = 0;
  let sumUsersAfter = 0;
  let wCssr = 0;
  let wDcr = 0;
  let wPrb = 0;
  let totalSectors = 0;
  let congestedSectors = 0;

  for (const n of scopedNodes) {
    sumBefore += n.sumTrafficBeforeTb;
    sumAfter += n.sumTrafficAfterTb;
    sum4g += n.sumTraffic4gTb;
    sum5g += n.sumTraffic5gTb;
    sumUsersBefore += n.rrcUsersBeforeK;
    sumUsersAfter += n.rrcUsersAfterK;
    wCssr += n.cssrPct * n.totalSectors;
    wDcr += n.dcrPct * n.totalSectors;
    wPrb += n.prbUtilPct * n.totalSectors;
    totalSectors += n.totalSectors;
    congestedSectors += n.congestedSectors;
  }

  const sumDeltaPct =
    sumBefore > 0 ? Number((((sumAfter - sumBefore) / sumBefore) * 100).toFixed(1)) : 0;
  const sumUsersDeltaPct =
    sumUsersBefore > 0
      ? Number((((sumUsersAfter - sumUsersBefore) / sumUsersBefore) * 100).toFixed(1))
      : 0;
  const cssrRatioPct = totalSectors > 0 ? Number((wCssr / totalSectors).toFixed(2)) : 99.65;
  const dcrRatioPct = totalSectors > 0 ? Number((wDcr / totalSectors).toFixed(2)) : 0.22;
  const prbWeightedPct = totalSectors > 0 ? Number((wPrb / totalSectors).toFixed(1)) : 61.5;
  const dlThroughputMbps = Number(Math.max(8.5, 42.5 - prbWeightedPct * 0.31).toFixed(1));

  const provinces = PROVINCE_SEEDS.filter(
    (p) => validRegion === 'ALL' || p.region === validRegion,
  ).map((p) => ({
    id: p.id,
    region: p.region,
    nameTh: p.nameTh,
    nameEn: p.nameEn,
  }));

  const districts = PROVINCE_SEEDS.filter(
    (p) =>
      (validRegion === 'ALL' || p.region === validRegion) &&
      (validProvince === 'ALL' || p.id === validProvince),
  ).flatMap((p) =>
    p.districts.map((d) => ({
      id: d.id,
      provinceId: p.id,
      region: p.region,
      nameTh: d.nameTh,
      nameEn: d.nameEn,
    })),
  );

  return {
    geoHierarchy: {
      activeLevel,
      selectedRegion: validRegion,
      selectedProvince: validProvince,
      selectedDistrict: validDistrict,
      compareParams: {
        beforePreset,
        afterPreset,
        beforeLabel: beforeCfg.label,
        afterLabel: afterCfg.label,
        startHour,
        endHour,
        growthAlertPct,
      },
      regions: REGIONS,
      provinces,
      districts,
      infographicTitleTh,
      infographicSubtitle,
      infographicViewBox,
      infographicNodes,
      sumTrafficBeforeTb: Number(sumBefore.toFixed(1)),
      sumTrafficAfterTb: Number(sumAfter.toFixed(1)),
      sumTrafficDeltaPct: sumDeltaPct,
      sumUsersBeforeK: Number(sumUsersBefore.toFixed(1)),
      sumUsersAfterK: Number(sumUsersAfter.toFixed(1)),
      sumUsersDeltaPct,
    },
    scopeKpi: {
      cssrRatioPct,
      dcrRatioPct,
      prbWeightedPct,
      dlThroughputMbps,
      totalTrafficTb: Number(sumAfter.toFixed(1)),
      traffic4gTb: Number(sum4g.toFixed(1)),
      traffic5gTb: Number(sum5g.toFixed(1)),
      trafficDeltaPct: sumDeltaPct,
      rrcUsersK: Number(sumUsersAfter.toFixed(1)),
      usersDeltaPct: sumUsersDeltaPct,
      totalSectors,
      congestedSectors,
    },
  };
}

// ============================================================================
// Event Area Excel Template (`ROP_Activity_Add`) Reference Lists & Merge Engine
// Matches user's attached Excel template sheets:
//   Sheet 1: ROP_Activity_Add
//   Sheet 2: Activity Location Type
//   Sheet 3: Activity Cell Type
// ============================================================================

export const ACTIVITY_LOCATION_TYPES: string[] = [
  'Transportation',
  'Building',
  'University',
  'Residence',
  'Car Parking',
  'New Year Festival',
  'Tourist',
  'Annual Festival',
  'Songkran Festival',
  'Mainroad',
  'Main Road',
  'Countdown Festival',
  'Countdown',
  'Religion Ceremony',
  'Winter fairs',
  'Concert',
  'Market',
  'Temple',
  'Activity',
  'Shopping Mall',
  'Beach',
  'Historical Park',
  'Zoo',
  'Official Place',
  'Park',
  'River',
  'Canal',
  'Sports Area',
  'Stadium',
  'Exhibition center',
  'Festival',
  'Fair',
  'Conference Forum',
  'Loy Krathong Festival',
  "Children's Day",
  'Chinese New Year',
  "Mother's Day",
  "Father's Day",
  'Labour Day',
];

export const ACTIVITY_CELL_TYPE_RULES: Array<{
  cellType: ActivityCellType;
  condition: 'Validate cell in pms' | 'Not validate cell in pms';
}> = [
  { cellType: 'Existing Cell', condition: 'Validate cell in pms' },
  { cellType: 'Temp Cell', condition: 'Not validate cell in pms' },
  { cellType: 'New Cell', condition: 'Not validate cell in pms' },
];

export const SAMPLE_EVENT_TEMPLATE_ROWS: EventTemplateRow[] = [
  {
    rowNo: 1,
    activityName: 'Newyear_2027_Ratchaprasong_Countdown',
    purpose: 'Newyear2027',
    region: 'BMA',
    startDate: '26/12/2026',
    stopDate: '04/01/2027',
    owner: 'ชัยวัฒน์ พิลึก',
    cellName: 'BKK002L21_2',
    activityLocation: 'Countdown New Year CentralWorld Ratchaprasong',
    activityCellType: 'Existing Cell',
    activityLocationType: 'Countdown Festival',
    sitecode: 'BKK002',
    province: 'กรุงเทพมหานคร',
  },
  {
    rowNo: 2,
    activityName: 'Newyear_2027_Ratchaprasong_Countdown',
    purpose: 'Newyear2027',
    region: 'BMA',
    startDate: '26/12/2026',
    stopDate: '04/01/2027',
    owner: 'ชัยวัฒน์ พิลึก',
    cellName: 'BKK002N26_1',
    activityLocation: 'Countdown New Year CentralWorld Ratchaprasong',
    activityCellType: 'Existing Cell',
    activityLocationType: 'Countdown Festival',
    sitecode: 'BKK002',
    province: 'กรุงเทพมหานคร',
  },
  {
    rowNo: 3,
    activityName: 'Newyear_2027_Ratchaprasong_Countdown',
    purpose: 'Newyear2027',
    region: 'BMA',
    startDate: '26/12/2026',
    stopDate: '04/01/2027',
    owner: 'ชัยวัฒน์ พิลึก',
    cellName: 'BKK002COW_T1',
    activityLocation: 'Countdown New Year CentralWorld (Mobile COW)',
    activityCellType: 'Temp Cell',
    activityLocationType: 'Countdown Festival',
    sitecode: 'BKK002C',
    province: 'กรุงเทพมหานคร',
  },
  {
    rowNo: 4,
    activityName: 'Newyear_2027_Main Road',
    purpose: 'Newyear2027',
    region: 'North',
    startDate: '26/12/2026',
    stopDate: '04/01/2027',
    owner: 'ชัยวัฒน์ พิลึก',
    cellName: 'BATLMN0711',
    activityLocation: 'ทางหลวงแผ่นดินหมายเลข 333',
    activityCellType: 'Existing Cell',
    activityLocationType: 'Main Road',
    sitecode: 'BATLM',
    province: 'อุทัยธานี',
  },
  {
    rowNo: 5,
    activityName: 'Newyear_2027_Main Road',
    purpose: 'Newyear2027',
    region: 'North',
    startDate: '26/12/2026',
    stopDate: '04/01/2027',
    owner: 'บุณฑริก บุญศรี',
    cellName: 'BRSFAU071A',
    activityLocation: 'ทางหลวงแผ่นดินหมายเลข 333',
    activityCellType: 'New Cell',
    activityLocationType: 'Main Road',
    sitecode: 'BRSFA',
    province: 'อุทัยธานี',
  },
  {
    rowNo: 6,
    activityName: 'Newyear_2027_Countdown',
    purpose: 'Newyear2027',
    region: 'North',
    startDate: '26/12/2026',
    stopDate: '04/01/2027',
    owner: 'ชัยวัฒน์ พิลึก',
    cellName: 'CPS1EL2111',
    activityLocation: 'Countdown New Year Central Phitsanulok',
    activityCellType: 'New Cell',
    activityLocationType: 'Countdown',
    sitecode: 'CPS1E',
    province: 'พิษณุโลก',
  },
  {
    rowNo: 7,
    activityName: 'New_Year_2027_Bangsean Beach',
    purpose: 'New_Year_2027',
    region: 'ER',
    startDate: '28/12/2026',
    stopDate: '04/01/2027',
    owner: 'สมชาย กิตติ',
    cellName: 'HWNPMW213A',
    activityLocation: 'Bangsean Beach',
    activityCellType: 'Existing Cell',
    activityLocationType: 'Countdown Festival',
    sitecode: 'HWNPM',
    province: 'ชลบุรี',
  },
];

// Simulated PMS Cell Registry (includes our 22 RAN cells + realistic AIS template cells from screenshots)
const EXTRA_PMS_CELL_INDEX: Record<
  string,
  { sitecode: string; rat: '3G' | '4G' | '5G'; vendor: 'Huawei' | 'ZTE' | 'Ericsson'; province: string }
> = {
  BATLMN0711: { sitecode: 'BATLM', rat: '5G', vendor: 'Huawei', province: 'อุทัยธานี' },
  BATLMN0712: { sitecode: 'BATLM', rat: '5G', vendor: 'Huawei', province: 'อุทัยธานี' },
  BATLMN0713: { sitecode: 'BATLM', rat: '5G', vendor: 'Huawei', province: 'อุทัยธานี' },
  TBKIMN0712: { sitecode: 'TBKIM', rat: '5G', vendor: 'Huawei', province: 'อุทัยธานี' },
  HWNPMW213A: { sitecode: 'HWNPM', rat: '4G', vendor: 'Ericsson', province: 'ชลบุรี' },
  HWNPMW213B: { sitecode: 'HWNPM', rat: '4G', vendor: 'Ericsson', province: 'ชลบุรี' },
  HWNPMW213C: { sitecode: 'HWNPM', rat: '4G', vendor: 'Ericsson', province: 'ชลบุรี' },
  KGMOMW2131: { sitecode: 'KGMOM', rat: '4G', vendor: 'Ericsson', province: 'ชลบุรี' },
};

/**
 * Additive Merge Rule:
 * Final Serving List = User Template Base (100% preserved) + System Auto-Gen Spatial Additions
 */
export function mergeEventTemplateWithAutoGen(
  templateRows: EventTemplateRow[],
  autoGenMatches: ServingCellMatch[],
  inventoryCells: CellInventory[],
  zoneContext?: { nameTh: string; routeCode?: string },
): EventTemplateMergeResponse {
  const invMap = new Map(inventoryCells.map((c) => [c.cellId.toUpperCase(), c]));
  const autoMap = new Map(autoGenMatches.map((m) => [m.cellId.toUpperCase(), m]));

  const mergedMap = new Map<string, MergedServingCellEntry>();
  const locationSet = new Set<string>();

  // 1) User Template Base FIRST (always preserved as baseline!)
  for (const row of templateRows) {
    const cleanCell = row.cellName.trim();
    if (!cleanCell) continue;
    const key = cleanCell.toUpperCase();
    if (row.activityLocation) locationSet.add(row.activityLocation);

    const inv = invMap.get(key);
    const extraPms = EXTRA_PMS_CELL_INDEX[key];
    const autoHit = autoMap.get(key);

    const cellType: ActivityCellType =
      row.activityCellType === 'Temp Cell' || row.activityCellType === 'New Cell'
        ? row.activityCellType
        : 'Existing Cell';

    const pmsRule: 'Validate cell in pms' | 'Not validate cell in pms' =
      cellType === 'Existing Cell' ? 'Validate cell in pms' : 'Not validate cell in pms';

    const pmsStatus: MergedServingCellEntry['pmsValidationStatus'] =
      pmsRule === 'Not validate cell in pms'
        ? 'SKIPPED_BY_RULE'
        : inv || extraPms
          ? 'VALIDATED'
          : 'NOT_FOUND_IN_PMS';

    mergedMap.set(key, {
      cellName: cleanCell,
      sitecode: row.sitecode || inv?.siteId || extraPms?.sitecode || cleanCell.slice(0, 5),
      province: row.province || extraPms?.province || (inv ? 'กรุงเทพมหานคร' : '-'),
      region: row.region || 'BMA',
      rat: inv?.rat ?? extraPms?.rat ?? (cleanCell.includes('N') ? '5G' : '4G'),
      vendor: inv?.vendor ?? extraPms?.vendor ?? 'Huawei',
      activityName: row.activityName || 'Event_Activity',
      activityLocation: row.activityLocation || zoneContext?.nameTh || '-',
      activityCellType: cellType,
      activityLocationType: row.activityLocationType || 'Countdown Festival',
      pmsValidationRule: pmsRule,
      pmsValidationStatus: pmsStatus,
      source: autoHit ? 'BOTH' : 'USER_TEMPLATE',
      autoGenMatchType: autoHit?.assignmentType,
      distanceMeters: autoHit?.distanceMeters,
      included: true,
    });
  }

  // 2) Add System Auto-Gen Spatial Serving Cells that are NOT already in the User Template
  const firstRow = templateRows[0];
  for (const match of autoGenMatches) {
    const key = match.cellId.toUpperCase();
    if (mergedMap.has(key)) continue;

    mergedMap.set(key, {
      cellName: match.cellId,
      sitecode: match.siteId,
      province: 'กรุงเทพมหานคร',
      region: firstRow?.region || 'BMA',
      rat: match.rat,
      vendor: match.vendor,
      activityName: firstRow?.activityName || 'AutoGen_Spatial_Event',
      activityLocation: zoneContext?.nameTh || match.locationLabelTh,
      activityCellType: 'Existing Cell',
      activityLocationType: firstRow?.activityLocationType || 'Transportation',
      pmsValidationRule: 'Validate cell in pms',
      pmsValidationStatus: 'VALIDATED',
      source: 'SYSTEM_AUTO_GEN',
      autoGenMatchType: match.assignmentType,
      distanceMeters: match.distanceMeters,
      included: true,
    });
  }

  const mergedList = Array.from(mergedMap.values());
  const userTemplateBase = mergedList.filter(
    (r) => r.source === 'USER_TEMPLATE' || r.source === 'BOTH',
  ).length;
  const systemAutoGenAdded = mergedList.filter((r) => r.source === 'SYSTEM_AUTO_GEN').length;
  const overlapBoth = mergedList.filter((r) => r.source === 'BOTH').length;

  return {
    activitySummary: {
      activityName: firstRow?.activityName || 'Newyear_2027_Event_Cluster',
      purpose: firstRow?.purpose || 'Newyear2027',
      region: firstRow?.region || 'BMA',
      dateRange: firstRow ? `${firstRow.startDate} – ${firstRow.stopDate}` : '26/12/2026 – 04/01/2027',
      owner: firstRow?.owner || 'RAN Optimization Team',
      locationCount: Math.max(1, locationSet.size),
    },
    counts: {
      userTemplateBase,
      systemAutoGenAdded,
      overlapBoth,
      finalServingTotal: mergedList.length,
      pmsValidated: mergedList.filter((r) => r.pmsValidationStatus === 'VALIDATED').length,
      pmsSkippedByRule: mergedList.filter((r) => r.pmsValidationStatus === 'SKIPPED_BY_RULE').length,
      pmsNotFound: mergedList.filter((r) => r.pmsValidationStatus === 'NOT_FOUND_IN_PMS').length,
    },
    mergedList,
    activityLocationTypes: ACTIVITY_LOCATION_TYPES,
    activityCellTypeRules: ACTIVITY_CELL_TYPE_RULES,
  };
}
