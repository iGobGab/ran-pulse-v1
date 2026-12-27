import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  History,
  Layers,
  MapPin,
  PenTool,
  Plus,
  Radio,
  RefreshCw,
  Save,
  ShieldAlert,
  Sliders,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import type {
  LatLngPoint,
  ManagedPolygon,
  PolygonFieldMappingRule,
  PolygonLayerGroup,
  PolygonSpatialMatchRow,
  PolygonUploadVersion,
  RbacRole,
} from '../../shared/types';
import { ranApi, ApiError } from '../api/client';
import {
  TileGisMap,
  type BasemapMode,
  type MapPointItem,
  type MapPolygonItem,
} from './TileGisMap';
import { fetchOsmPolygonWithAttributes } from '../utils/osmBoundaryLoader';

interface PolygonManagementViewProps {
  currentUser: { userId: string; role: RbacRole; displayName: string };
  hasPermission: (perm: 'serving_cell:read' | 'serving_cell:manage' | 'site_location:manage') => boolean;
}

const LAYER_GROUPS: PolygonLayerGroup[] = [
  'SUBDISTRICT',
  'DISTRICT',
  'PROVINCE',
  'REGION',
  'EXPRESSWAY',
  'MASS_TRANSIT',
  'EVENT_AREA',
  'CUSTOM',
];

const LAYER_COLORS: Record<PolygonLayerGroup, { stroke: string; fill: string }> = {
  SUBDISTRICT: { stroke: '#34d399', fill: 'rgba(52, 211, 153, 0.16)' },
  DISTRICT: { stroke: '#2dd4bf', fill: 'rgba(45, 212, 191, 0.16)' },
  PROVINCE: { stroke: '#38bdf8', fill: 'rgba(56, 189, 248, 0.16)' },
  REGION: { stroke: '#818cf8', fill: 'rgba(129, 140, 248, 0.16)' },
  EXPRESSWAY: { stroke: '#f59e0b', fill: 'rgba(245, 158, 11, 0.20)' },
  MASS_TRANSIT: { stroke: '#ec4899', fill: 'rgba(236, 72, 153, 0.20)' },
  EVENT_AREA: { stroke: '#a3e635', fill: 'rgba(163, 230, 53, 0.18)' },
  CUSTOM: { stroke: '#c084fc', fill: 'rgba(192, 132, 252, 0.16)' },
};

function getPolygonCenter(pts: LatLngPoint[]): LatLngPoint {
  if (!pts.length) return { lat: 13.7563, lng: 100.5018 };
  const sum = pts.reduce((acc, p) => ({ lat: acc.lat + p.lat, lng: acc.lng + p.lng }), {
    lat: 0,
    lng: 0,
  });
  return { lat: sum.lat / pts.length, lng: sum.lng / pts.length };
}

function parseWktPolygon(wkt: string): LatLngPoint[] {
  const match = wkt.match(/POLYGON\s*\(\(([^)]+)\)\)/i);
  if (!match) return [];
  return match[1]
    .split(',')
    .map((pair) => pair.trim().split(/\s+/))
    .filter((parts) => parts.length >= 2)
    .map((parts) => ({ lng: Number(parts[0]), lat: Number(parts[1]) }))
    .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng));
}

export function PolygonManagementView({
  currentUser,
  hasPermission,
}: PolygonManagementViewProps) {
  const canManagePolygons = hasPermission('serving_cell:manage');
  const canApplyMaster = hasPermission('site_location:manage');

  const [subTab, setSubTab] = useState<'EDITOR' | 'SPATIAL_MAP' | 'BUFFER_SERVING'>('EDITOR');
  const [polygons, setPolygons] = useState<ManagedPolygon[]>([]);
  const [uploadVersions, setUploadVersions] = useState<PolygonUploadVersion[]>([]);
  const [fieldHeaders, setFieldHeaders] = useState<string[]>([]);
  const [masterSiteFields, setMasterSiteFields] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [showOsmImporter, setShowOsmImporter] = useState(false);
  const [osmQueryInput, setOsmQueryInput] = useState('เชียงใหม่');
  const [osmParentContext, setOsmParentContext] = useState('');
  const [osmImporting, setOsmImporting] = useState(false);
  const [importElapsedSec, setImportElapsedSec] = useState(0);
  const [importStageText, setImportStageText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Map View Layer Controls (Dropdown Add/Remove + Show/Hide)
  const [mapLayerIds, setMapLayerIds] = useState<string[] | null>(null);
  const [hiddenLayerIds, setHiddenLayerIds] = useState<Record<string, boolean>>({});
  const [layerDropdownId, setLayerDropdownId] = useState<string>('');

  // Filters & Selection (Table -> Field -> Value Filter)
  const [layerFilter, setLayerFilter] = useState<string>('ALL');
  const [uploadTableName, setUploadTableName] = useState<string>('');
  const [filterField, setFilterField] = useState<string>('ALL_FIELDS');
  const [filterFieldValue, setFilterFieldValue] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [searchText, setSearchText] = useState('');
  const [selectedPolygonId, setSelectedPolygonId] = useState<string | null>(null);

  // Map View & Drawing State
  const [mapCenter, setMapCenter] = useState<LatLngPoint>({ lat: 13.7563, lng: 100.5318 });
  const [mapZoom, setMapZoom] = useState<number>(11.5);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('OSM');
  const [qgisWmsUrl, setQgisWmsUrl] = useState('http://localhost:8081/cgi-bin/qgis_mapserv.fcgi');
  const [showMapLabels, setShowMapLabels] = useState<boolean>(false);
  const [labelField, setLabelField] = useState<string>('NAME');
  const [labelMinZoom, setLabelMinZoom] = useState<number>(8.5);
  const [interactionMode, setInteractionMode] = useState<'PAN' | 'DRAW_POLYGON' | 'EDIT_VERTICES'>('PAN');
  const [draftVertices, setDraftVertices] = useState<LatLngPoint[]>([]);

  // Form State for New/Edit Polygon or Line
  const [editName, setEditName] = useState('');
  const [editLayerGroup, setEditLayerGroup] = useState<PolygonLayerGroup>('SUBDISTRICT');
  const [editGeometryType, setEditGeometryType] = useState<'POLYGON' | 'LINE'>('POLYGON');
  const [editBufferMeters, setEditBufferMeters] = useState(0);
  const [editIsActive, setEditIsActive] = useState(true);
  const [editAttributes, setEditAttributes] = useState<Record<string, string>>({});
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldScope, setNewFieldScope] = useState<'BOTH' | 'POLYGON' | 'MASTER'>('BOTH');

  // Spatial Mapping State
  const [targetScope, setTargetScope] = useState<'SITES' | 'CELLS' | 'BOTH'>('BOTH');
  const [mappingRules, setMappingRules] = useState<PolygonFieldMappingRule[]>([
    { polygonField: 'PROVINCE', targetField: 'PROVINCE' },
    { polygonField: 'DISTRICT', targetField: 'AMPHUR' },
    { polygonField: 'SUBDISTRICT', targetField: 'TUMBOL' },
    { polygonField: 'REGION', targetField: 'REGION' },
  ]);
  const [spatialMatches, setSpatialMatches] = useState<PolygonSpatialMatchRow[]>([]);
  const [mappingLoading, setMappingLoading] = useState(false);

  // Buffer Serving Cell State
  const [bufferPolyId, setBufferPolyId] = useState<string>('');
  const [bufferRadiusMeters, setBufferRadiusMeters] = useState<number>(500);
  const [bufferMatches, setBufferMatches] = useState<PolygonSpatialMatchRow[]>([]);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await ranApi.getPolygons(currentUser.userId);
      setPolygons(res.polygons);
      setUploadVersions(res.uploadVersions || []);
      setFieldHeaders(res.fieldHeaders);
      setMasterSiteFields(res.masterSiteFields);
      setMapLayerIds((prev) => (prev === null ? res.polygons.map((p) => p.polygonId) : prev));
      setLayerDropdownId((prev) => prev || res.polygons[0]?.polygonId || '');
      if (res.polygons.length > 0) {
        const first = res.polygons[0];
        setSelectedPolygonId((prev) => {
          if (prev) return prev;
          setEditName(first.name);
          setEditLayerGroup(first.layerGroup);
          setEditBufferMeters(first.bufferMeters);
          setEditIsActive(first.isActive);
          setEditAttributes({ ...first.attributes });
          return first.polygonId;
        });
      }
      const transportPoly = res.polygons.find(
        (p) => p.layerGroup === 'EXPRESSWAY' || p.layerGroup === 'MASS_TRANSIT'
      );
      if (transportPoly) {
        setBufferPolyId((prev) => {
          if (prev) return prev;
          setBufferRadiusMeters(transportPoly.bufferMeters || 500);
          return transportPoly.polygonId;
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ไม่สามารถโหลดข้อมูล Polygon ได้');
    } finally {
      setLoading(false);
    }
  }, [currentUser.userId]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const selectedPolygon = useMemo(
    () => polygons.find((p) => p.polygonId === selectedPolygonId) || null,
    [polygons, selectedPolygonId]
  );

  const fitMapToPolygon = useCallback((poly: ManagedPolygon) => {
    if (!poly.polygon.length) return;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const pt of poly.polygon) {
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lng < minLng) minLng = pt.lng;
      if (pt.lng > maxLng) maxLng = pt.lng;
    }
    const center = { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
    const span = Math.max(maxLat - minLat, maxLng - minLng);
    let targetZoom = 14.5;
    if (span > 1.5) targetZoom = 8.5;
    else if (span > 0.5) targetZoom = 10.5;
    else if (span > 0.15) targetZoom = 12.0;
    else if (span > 0.05) targetZoom = 13.2;
    else if (span > 0.015) targetZoom = 14.2;
    else targetZoom = 15.2;
    setMapCenter(center);
    setMapZoom(targetZoom);
  }, []);

  const selectPolygon = useCallback(
    (poly: ManagedPolygon) => {
      setSelectedPolygonId(poly.polygonId);
      setEditName(poly.name);
      setEditLayerGroup(poly.layerGroup);
      setEditGeometryType(
        poly.geometryType ||
          (poly.layerGroup === 'EXPRESSWAY' || poly.layerGroup === 'MASS_TRANSIT' ? 'LINE' : 'POLYGON')
      );
      setEditBufferMeters(poly.bufferMeters);
      setEditIsActive(poly.isActive);
      setEditAttributes({ ...poly.attributes });
      setInteractionMode('PAN');
      setDraftVertices([]);
      setMapLayerIds((prev) => {
        if (prev === null) return prev;
        return prev.includes(poly.polygonId) ? prev : [...prev, poly.polygonId];
      });
      setHiddenLayerIds((prev) => (prev[poly.polygonId] ? { ...prev, [poly.polygonId]: false } : prev));
      fitMapToPolygon(poly);
    },
    [fitMapToPolygon]
  );

  const handleCancelEdit = () => {
    setInteractionMode('PAN');
    setDraftVertices([]);
    setErrorMsg(null);
    if (selectedPolygon) {
      setEditName(selectedPolygon.name);
      setEditLayerGroup(selectedPolygon.layerGroup);
      setEditBufferMeters(selectedPolygon.bufferMeters);
      setEditIsActive(selectedPolygon.isActive);
      setEditAttributes({ ...selectedPolygon.attributes });
      setSuccessMsg(`ยกเลิกการแก้ไขและคืนค่าเดิมของ "${selectedPolygon.name}" แล้ว`);
    } else {
      setEditName('');
      setEditBufferMeters(0);
      setEditAttributes({});
    }
  };

  const customTableNames = useMemo(() => {
    const names = new Set<string>();
    for (const p of polygons) {
      if (p.tableName && !LAYER_GROUPS.includes(p.tableName as PolygonLayerGroup)) {
        names.add(p.tableName);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [polygons]);

  const tablePolygonsForFilter = useMemo(
    () =>
      layerFilter === 'ALL'
        ? polygons
        : polygons.filter((p) => p.layerGroup === layerFilter || p.tableName === layerFilter),
    [polygons, layerFilter]
  );

  const tableFilterFields = useMemo(() => {
    const keys = new Set<string>();
    for (const p of tablePolygonsForFilter) {
      for (const k of Object.keys(p.attributes)) keys.add(k);
    }
    return Array.from(keys);
  }, [tablePolygonsForFilter]);

  const distinctFilterValues = useMemo(() => {
    if (filterField === 'ALL_FIELDS') return [];
    const vals = new Set<string>();
    for (const p of tablePolygonsForFilter) {
      const v = p.attributes[filterField];
      if (v && v.trim()) vals.add(v.trim());
    }
    return Array.from(vals).sort((a, b) => a.localeCompare(b));
  }, [tablePolygonsForFilter, filterField]);

  const filteredPolygons = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return polygons.filter((p) => {
      if (layerFilter !== 'ALL' && p.layerGroup !== layerFilter && p.tableName !== layerFilter) {
        return false;
      }
      if (statusFilter === 'ACTIVE' && !p.isActive) return false;
      if (statusFilter === 'INACTIVE' && p.isActive) return false;
      if (filterField !== 'ALL_FIELDS' && filterFieldValue !== 'ALL') {
        if ((p.attributes[filterField] || '').trim() !== filterFieldValue) return false;
      }
      if (!q) return true;
      if (filterField !== 'ALL_FIELDS') {
        return (
          (p.attributes[filterField] || '').toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q)
        );
      }
      return (
        p.name.toLowerCase().includes(q) ||
        p.polygonId.toLowerCase().includes(q) ||
        Object.values(p.attributes).some((v) => v.toLowerCase().includes(q))
      );
    });
  }, [polygons, layerFilter, statusFilter, filterField, filterFieldValue, searchText]);

  // Sync Edit panel & Map Zoom whenever Search / Layer Filter / Status Filter changes
  useEffect(() => {
    if (interactionMode === 'DRAW_POLYGON') return;
    if (filteredPolygons.length === 0) {
      if (selectedPolygonId !== null) {
        setSelectedPolygonId(null);
        setEditName('');
        setEditBufferMeters(0);
        setEditAttributes({});
      }
      return;
    }
    const stillVisible = filteredPolygons.find((p) => p.polygonId === selectedPolygonId);
    if (!stillVisible) {
      selectPolygon(filteredPolygons[0]);
    }
  }, [filteredPolygons, selectedPolygonId, interactionMode, selectPolygon]);

  // Dynamic Field Headers for the selected Table (LayerGroup) & active Polygon
  const activeTableFieldHeaders = useMemo(() => {
    const keys = new Set<string>();
    const tablePolygons = polygons.filter((p) => p.layerGroup === editLayerGroup);
    for (const p of tablePolygons) {
      for (const k of Object.keys(p.attributes)) {
        keys.add(k);
      }
    }
    for (const k of Object.keys(editAttributes)) {
      keys.add(k);
    }
    if (keys.size === 0) {
      const defaultsByTable: Record<PolygonLayerGroup, string[]> = {
        SUBDISTRICT: ['PROVINCE', 'DISTRICT', 'SUBDISTRICT', 'REGION', 'MC_ZONE'],
        DISTRICT: ['PROVINCE', 'DISTRICT', 'REGION', 'NETWORK_REGION'],
        PROVINCE: ['PROVINCE', 'REGION', 'NETWORK_REGION'],
        REGION: ['REGION', 'NETWORK_REGION'],
        EXPRESSWAY: ['CORRIDOR_CODE', 'PROVINCE', 'DISTRICT', 'REGION'],
        MASS_TRANSIT: ['CORRIDOR_CODE', 'PROVINCE', 'DISTRICT', 'REGION'],
        EVENT_AREA: ['EVENT_NAME', 'PROVINCE', 'DISTRICT', 'MC_ZONE'],
        CUSTOM: fieldHeaders,
      };
      for (const k of defaultsByTable[editLayerGroup] || fieldHeaders) {
        keys.add(k);
      }
    }
    return Array.from(keys);
  }, [polygons, editLayerGroup, editAttributes, fieldHeaders]);

  const handleToggleActive = async (poly: ManagedPolygon) => {
    if (!canManagePolygons) return;
    setErrorMsg(null);
    try {
      const res = await ranApi.updatePolygon(currentUser.userId, poly.polygonId, {
        isActive: !poly.isActive,
      });
      setPolygons(res.directory.polygons);
      if (selectedPolygonId === poly.polygonId) {
        setEditIsActive(res.polygon.isActive);
      }
      setSuccessMsg(
        `อัปเดตสถานะ "${poly.name}" เป็น ${!poly.isActive ? 'ACTIVE' : 'INACTIVE'} เรียบร้อย`
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'เปลี่ยนสถานะไม่สำเร็จ');
    }
  };

  const handleImportFromOsm = async () => {
    if (!canManagePolygons) return;
    const names = osmQueryInput
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) {
      setErrorMsg('กรุณาระบุชื่อจังหวัด / อำเภอ / ตำบล ที่ต้องการดึงจาก OpenStreetMap');
      return;
    }

    const targetTable =
      layerFilter !== 'ALL' ? (layerFilter as PolygonLayerGroup) : editLayerGroup;
    setOsmImporting(true);
    setErrorMsg(null);
    setSuccessMsg(`กำลังดึงขอบเขตจาก OpenStreetMap (${names.join(', ')})...`);

    let importedCount = 0;
    let lastPoly: ManagedPolygon | null = null;
    try {
      for (const name of names) {
        const fetched = await fetchOsmPolygonWithAttributes({
          queryName: name,
          layerGroup: targetTable,
          parentContext: osmParentContext,
        });
        const res = await ranApi.createPolygon(currentUser.userId, {
          name: fetched.name,
          layerGroup: targetTable,
          geometryType: 'POLYGON',
          isActive: true,
          bufferMeters: 0,
          polygon: fetched.polygon,
          attributes: fetched.attributes,
          sourceType: 'GEOJSON_IMPORT',
        });
        importedCount += 1;
        lastPoly = res.polygon;
        setPolygons(res.directory.polygons);
        setFieldHeaders(res.directory.fieldHeaders);
        setMapLayerIds((prev) =>
          prev === null
            ? [res.polygon.polygonId]
            : Array.from(new Set([...prev, res.polygon.polygonId]))
        );
      }

      if (lastPoly) {
        selectPolygon(lastPoly);
      }
      setShowOsmImporter(false);
      setSuccessMsg(
        `ดึงขอบเขตจาก OpenStreetMap สำเร็จ ${importedCount} รายการเข้า Table ${targetTable}`
      );
    } catch (err) {
      setSuccessMsg(null);
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'ดึงข้อมูลจาก OpenStreetMap ไม่สำเร็จ'
      );
    } finally {
      setOsmImporting(false);
    }
  };

  const handleStartDrawNew = (shape: 'POLYGON' | 'LINE' = 'POLYGON') => {
    setInteractionMode('DRAW_POLYGON');
    setDraftVertices([]);
    setSelectedPolygonId(null);
    setEditName('');
    setEditGeometryType(shape);
    if (layerFilter !== 'ALL') {
      setEditLayerGroup(layerFilter as PolygonLayerGroup);
    }
    setEditBufferMeters(shape === 'LINE' ? 500 : 0);
    setEditIsActive(true);
    setEditAttributes({});
    setSuccessMsg(
      shape === 'LINE'
        ? 'โหมดวาด Line ใหม่: คลิกบนแผนที่เพื่อวางจุดแนวเส้นอย่างน้อย 2 จุด'
        : 'โหมดวาด Polygon ใหม่: คลิกบนแผนที่เพื่อวางจุดขอบเขตอย่างน้อย 3 จุด'
    );
  };

  const handleClearPolygons = async () => {
    if (!canManagePolygons) return;
    const target = layerFilter === 'ALL' ? 'ALL' : layerFilter;
    setErrorMsg(null);
    try {
      const dir = await ranApi.clearPolygons(currentUser.userId, target);
      setPolygons(dir.polygons);
      setUploadVersions(dir.uploadVersions || []);
      setFieldHeaders(dir.fieldHeaders || []);
      setLayerFilter('ALL');
      setFilterField('ALL_FIELDS');
      setFilterFieldValue('ALL');
      setSearchText('');
      setSelectedPolygonId(null);
      setEditName('');
      setEditBufferMeters(0);
      setEditAttributes({});
      setDraftVertices([]);
      setInteractionMode('PAN');
      setLayerDropdownId(dir.polygons[0]?.polygonId || '');
      setMapLayerIds(dir.polygons.map((p) => p.polygonId));
      setSuccessMsg(
        target === 'ALL'
          ? 'ล้างข้อมูล Polygon และรีเซ็ต Dropdown List ทั้งหมดเรียบร้อย พร้อมอัปโหลดใหม่'
          : `ล้างข้อมูลใน Table ${target} และอัปเดต Dropdown List เรียบร้อย`
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ล้างข้อมูลไม่สำเร็จ');
    }
  };

  const handleStartEditVertices = () => {
    if (!selectedPolygon) return;
    setInteractionMode('EDIT_VERTICES');
    setDraftVertices([...selectedPolygon.polygon]);
    setSuccessMsg(
      'โหมดแก้ไขจุด: ลากจุดสีฟ้าเพื่อขยับพิกัด หรือคลิกบนแผนที่เพื่อเพิ่มจุดใหม่'
    );
  };

  const handleSavePolygon = async () => {
    if (!canManagePolygons) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      if (interactionMode === 'DRAW_POLYGON') {
        const minPts = editGeometryType === 'LINE' ? 2 : 3;
        if (!editName.trim()) {
          setErrorMsg('กรุณาระบุชื่อ Polygon / Line ก่อน Submit');
          return;
        }
        if (draftVertices.length < minPts) {
          setErrorMsg(
            `กรุณาวาดจุดบนแผนที่อย่างน้อย ${minPts} จุด (${editGeometryType === 'LINE' ? 'Line' : 'Polygon'})`
          );
          return;
        }
        const res = await ranApi.createPolygon(currentUser.userId, {
          name: editName.trim(),
          layerGroup: editLayerGroup,
          geometryType: editGeometryType,
          isActive: editIsActive,
          bufferMeters: editBufferMeters,
          polygon: draftVertices,
          attributes: editAttributes,
          sourceType: 'DRAWN',
        });
        setPolygons(res.directory.polygons);
        setUploadVersions(res.directory.uploadVersions || []);
        setFieldHeaders(res.directory.fieldHeaders);
        setSelectedPolygonId(res.polygon.polygonId);
        if (layerFilter !== 'ALL' && layerFilter !== res.polygon.layerGroup) {
          setLayerFilter(res.polygon.layerGroup);
        }
        setFilterFieldValue('ALL');
        setSearchText('');
        setLayerDropdownId(res.polygon.polygonId);
        setMapLayerIds((prev) =>
          prev === null ? [res.polygon.polygonId] : Array.from(new Set([...prev, res.polygon.polygonId]))
        );
        setInteractionMode('PAN');
        setDraftVertices([]);
        fitMapToPolygon(res.polygon);
        setSuccessMsg(`เพิ่ม ${editGeometryType} "${res.polygon.name}" เรียบร้อย`);
        return;
      }

      if (!selectedPolygon) return;
      const minPts = editGeometryType === 'LINE' ? 2 : 3;
      const updatedVertices =
        interactionMode === 'EDIT_VERTICES' && draftVertices.length >= minPts
          ? draftVertices
          : selectedPolygon.polygon;

      const res = await ranApi.updatePolygon(currentUser.userId, selectedPolygon.polygonId, {
        name: editName.trim() || selectedPolygon.name,
        layerGroup: editLayerGroup,
        geometryType: editGeometryType,
        isActive: editIsActive,
        bufferMeters: editBufferMeters,
        polygon: updatedVertices,
        attributes: editAttributes,
      });
      setPolygons(res.directory.polygons);
      setFieldHeaders(res.directory.fieldHeaders);
      setInteractionMode('PAN');
      setDraftVertices([]);
      setSuccessMsg(`บันทึกการแก้ไข "${res.polygon.name}" เรียบร้อย`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'บันทึก Polygon ไม่สำเร็จ');
    }
  };

  const handleDeletePolygon = async (poly: ManagedPolygon) => {
    if (!canManagePolygons) return;
    setErrorMsg(null);
    try {
      const dir = await ranApi.deletePolygon(currentUser.userId, poly.polygonId);
      setPolygons(dir.polygons);
      if (selectedPolygonId === poly.polygonId) {
        setSelectedPolygonId(dir.polygons[0]?.polygonId || null);
      }
      setSuccessMsg(`ลบ Polygon "${poly.name}" เรียบร้อย`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'ลบ Polygon ไม่สำเร็จ');
    }
  };

  const handleAddFieldHeader = async () => {
    if (!canManagePolygons || !newFieldName.trim()) return;
    setErrorMsg(null);
    try {
      const dir = await ranApi.addPolygonField(currentUser.userId, {
        fieldName: newFieldName.trim(),
        scope: newFieldScope,
      });
      const normalizedName = newFieldName.trim().toUpperCase().replace(/\s+/g, '_');
      setFieldHeaders(dir.fieldHeaders);
      setMasterSiteFields(dir.masterSiteFields);
      setEditAttributes((prev) => ({
        ...prev,
        [normalizedName]: prev[normalizedName] ?? '',
      }));
      setNewFieldName('');
      setSuccessMsg(`เพิ่ม Field Header "${normalizedName}" เรียบร้อย`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'เพิ่ม Field Header ไม่สำเร็จ');
    }
  };

  // Multi-format Import (.geojson, .shp + .dbf, .tab, .mif + .mid, .kml, .wkt) -> stored as GeoJSON with Version
  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

  useEffect(() => {
    if (!importing) {
      setImportElapsedSec(0);
      return;
    }
    const id = setInterval(() => setImportElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [importing]);

  const handleImportPolygonFiles = async (files: File[]) => {
    if (!canManagePolygons || files.length === 0) return;
    const totalKb = Math.round(files.reduce((acc, f) => acc + f.size, 0) / 1024);
    const estText = totalKb < 1024 ? 'ปกติ ~1-2 วินาที' : totalKb < 10240 ? 'ปกติ ~2-5 วินาที' : 'ปกติ ~5-15 วินาที';
    setImporting(true);
    setImportElapsedSec(0);
    setErrorMsg(null);
    setSuccessMsg(null);
    setImportStageText(
      `กำลังอ่านไฟล์ ${files.map((f) => f.name).join(', ')} (${totalKb.toLocaleString()} KB · ${estText})`
    );
    try {
      const shpFiles = files.filter((f) => f.name.toLowerCase().endsWith('.shp'));
      const mifFiles = files.filter((f) => f.name.toLowerCase().endsWith('.mif'));
      const geoFiles = files.filter((f) => /\.(geojson|json|kml|wkt)$/i.test(f.name));
      const primaryTargets = [...shpFiles, ...mifFiles, ...geoFiles];
      if (primaryTargets.length === 0) {
        throw new Error('ไม่พบไฟล์ .shp / .geojson / .mif / .kml / .wkt ในรายการที่เลือก');
      }

      let totalImported = 0;
      let latestRes: Awaited<ReturnType<typeof ranApi.importPolygonFile>> | null = null;

      for (const primaryFile of primaryTargets) {
        const lower = primaryFile.name.toLowerCase();
        if (lower.includes('adm0') || lower.includes('admin0')) continue; // skip country outline

        const baseNoExt = lower.replace(/\.[^.]+$/, '');
        const dbfFile = files.find(
          (f) => f.name.toLowerCase() === `${baseNoExt}.dbf`
        );
        const midFile = files.find(
          (f) => f.name.toLowerCase() === `${baseNoExt}.mid`
        );

        let inferredLayer: PolygonLayerGroup = editLayerGroup;
        let inferredTable = uploadTableName.trim() || undefined;
        if (lower.includes('adm1') || lower.includes('admin1') || lower.includes('prov')) {
          inferredLayer = 'PROVINCE';
          if (!inferredTable) inferredTable = 'TH_PROVINCE';
        } else if (lower.includes('adm2') || lower.includes('admin2') || lower.includes('dist') || lower.includes('amphoe')) {
          inferredLayer = 'DISTRICT';
          if (!inferredTable) inferredTable = 'TH_DISTRICT';
        } else if (lower.includes('adm3') || lower.includes('admin3') || lower.includes('subd') || lower.includes('tambon')) {
          inferredLayer = 'SUBDISTRICT';
          if (!inferredTable) inferredTable = 'TH_SUBDISTRICT';
        }

        const isBinary = lower.endsWith('.shp');
        const contentBase64 = isBinary ? await fileToBase64(primaryFile) : undefined;
        const textContent = isBinary ? undefined : await primaryFile.text();
        const dbfBase64 = dbfFile ? await fileToBase64(dbfFile) : undefined;
        const midTextContent = midFile ? await midFile.text() : undefined;

        setImportStageText(
          `กำลังอัปโหลด ${primaryFile.name} → Table ${inferredTable || inferredLayer} (${totalKb.toLocaleString()} KB)`
        );
        const res = await ranApi.importPolygonFile(currentUser.userId, {
          fileName: primaryFile.name,
          contentBase64,
          textContent,
          dbfBase64,
          midTextContent,
          layerGroup: inferredLayer,
          tableName: inferredTable,
          bufferMeters: editBufferMeters,
        });
        latestRes = res;
        totalImported += res.importedCount;
      }

      if (!latestRes) {
        throw new Error('ไม่มีไฟล์ขอบเขตที่นำเข้าได้');
      }
      const res = { ...latestRes, importedCount: totalImported };

      const nextPolys = res.directory?.polygons || [];
      setPolygons(nextPolys);
      setUploadVersions(res.directory?.uploadVersions || []);
      setFieldHeaders(res.directory?.fieldHeaders || []);
      setMapLayerIds((prev) => {
        const existing = new Set(prev ?? nextPolys.map((p) => p.polygonId));
        for (const p of nextPolys.slice(0, res.importedCount)) {
          existing.add(p.polygonId);
        }
        return Array.from(existing);
      });
      if (nextPolys.length > 0) {
        selectPolygon(nextPolys[0]);
      }
      setSuccessMsg(
        `นำเข้า ${res.importedCount} Polygon (${res.version.sourceFormat}) → แปลงเก็บเป็น GeoJSON เวอร์ชัน ${res.version.versionLabel} เรียบร้อย`
      );
    } catch (err) {
      setSuccessMsg(null);
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? `นำเข้าไฟล์ไม่สำเร็จ: ${err.message}`
            : 'รูปแบบไฟล์ไม่ถูกต้อง'
      );
    } finally {
      setImporting(false);
    }
  };

  // Run Spatial Mapping Dry-Run
  const handleRunSpatialMap = async () => {
    setMappingLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await ranApi.spatialMapPolygons(currentUser.userId, {
        targetScope,
        fieldMappings: mappingRules,
        limit: 2000,
      });
      setSpatialMatches(res.matches);
      setSuccessMsg(
        `คำนวณ Spatial Join สำเร็จ: พบ ${res.siteMatches} sites และ ${res.cellMatches} cells จาก ${res.matchedPolygons} active polygons`
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'คำนวณ Spatial Mapping ไม่สำเร็จ');
    } finally {
      setMappingLoading(false);
    }
  };

  // Apply Spatial Mapping to Master Table
  const handleApplyToMaster = async () => {
    if (!canApplyMaster) return;
    setMappingLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await ranApi.applyPolygonsToMaster(currentUser.userId, {
        fieldMappings: mappingRules,
      });
      setMasterSiteFields(res.masterSiteFields);
      setSuccessMsg(
        `อัปเดต Master Table (v_slims_pws_radio) สำเร็จ: แก้ไข ${res.updatedFieldCount} ฟิลด์ ใน ${res.updatedSitesCount} sites โดย ${res.updatedBy}`
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'อัปเดต Master Table ไม่สำเร็จ');
    } finally {
      setMappingLoading(false);
    }
  };

  // Run Buffer Serving Cell Lookup (Expressway / Mass Transit)
  const handleRunBufferServing = async () => {
    if (!bufferPolyId) return;
    setMappingLoading(true);
    setErrorMsg(null);
    try {
      const res = await ranApi.spatialMapPolygons(currentUser.userId, {
        polygonIds: [bufferPolyId],
        targetScope: 'BOTH',
        bufferOverrideMeters: bufferRadiusMeters,
        includeInactive: true,
        limit: 1000,
      });
      setBufferMatches(res.matches);
      const poly = polygons.find((p) => p.polygonId === bufferPolyId);
      if (poly) setMapCenter(getPolygonCenter(poly.polygon));
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'คำนวณ Buffer Serving Cell ไม่สำเร็จ');
    } finally {
      setMappingLoading(false);
    }
  };

  const exportMatchesCsv = (rows: PolygonSpatialMatchRow[], filename: string) => {
    const header = [
      'TARGET_TYPE',
      'TARGET_ID',
      'SYSTEM',
      'LAT',
      'LNG',
      'POLYGON_NAME',
      'LAYER_GROUP',
      'MATCH_TYPE',
      'DISTANCE_M',
      'PROPOSED_UPDATES',
    ];
    const lines = [header.join(',')];
    for (const r of rows) {
      const updStr = r.proposedUpdates
        .map((u) => `${u.targetField}:${u.oldValue}->${u.newValue}`)
        .join(' | ');
      lines.push(
        [
          r.targetType,
          `"${r.targetId}"`,
          `"${r.system || ''}"`,
          r.lat.toFixed(6),
          r.lng.toFixed(6),
          `"${r.matchedPolygonName}"`,
          r.matchedLayerGroup,
          r.matchType,
          r.distanceMeters,
          `"${updStr}"`,
        ].join(',')
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeMapLayerIds = useMemo(
    () => mapLayerIds ?? polygons.map((p) => p.polygonId),
    [mapLayerIds, polygons]
  );

  const mapPolygons = useMemo<MapPolygonItem[]>(() => {
    const inViewSet = new Set(activeMapLayerIds);
    return polygons
      .filter((p) => {
        if (subTab === 'BUFFER_SERVING') return true;
        return inViewSet.has(p.polygonId) && !hiddenLayerIds[p.polygonId];
      })
      .map((p) => {
        const colors = LAYER_COLORS[p.layerGroup] || LAYER_COLORS.CUSTOM;
        const isBufferTarget = subTab === 'BUFFER_SERVING' && p.polygonId === bufferPolyId;
        const displayLabel =
          !showMapLabels || labelField === 'NONE'
            ? ''
            : labelField === 'NAME'
              ? p.name
              : p.attributes[labelField] || p.name;
        return {
          polygonId: p.polygonId,
          name: displayLabel,
          isActive: p.isActive,
          isLine:
            p.geometryType === 'LINE' ||
            p.layerGroup === 'EXPRESSWAY' ||
            p.layerGroup === 'MASS_TRANSIT',
          bufferMeters: isBufferTarget ? bufferRadiusMeters : p.bufferMeters,
          polygon: p.polygon,
          strokeColor: colors.stroke,
          fillColor: colors.fill,
        };
      });
  }, [
    polygons,
    subTab,
    bufferPolyId,
    bufferRadiusMeters,
    activeMapLayerIds,
    hiddenLayerIds,
    showMapLabels,
    labelField,
  ]);

  const mapPoints = useMemo<MapPointItem[]>(() => {
    const source = subTab === 'BUFFER_SERVING' ? bufferMatches : spatialMatches;
    return source.map((m) => ({
      id: `${m.targetType}:${m.recordKey}`,
      label: `${m.targetId} (${m.targetType})`,
      sublabel: `${m.matchedPolygonName} · ${m.matchType} (${m.distanceMeters}m)`,
      lat: m.lat,
      lng: m.lng,
      color: m.targetType === 'CELL' ? '#38bdf8' : '#a3e635',
    }));
  }, [subTab, bufferMatches, spatialMatches]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-white">
            <Layers className="h-5 w-5 text-lime-400" />
            Polygon Management & Spatial Master Mapping
          </h1>
          <p className="text-xs text-slate-400">
            จัดการ Polygon (Active/Inactive), วาด/แก้ไขจุดบนแผนที่, อ่านและเพิ่ม Field Headers, จับคู่{' '}
            <span className="font-mono text-sky-300">site_code</span> /{' '}
            <span className="font-mono text-sky-300">cell_name</span> และ Buffer Serving Cell
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'EDITOR', label: '1. Polygons & Map Editor', icon: PenTool },
              { id: 'SPATIAL_MAP', label: '2. Spatial Master Mapping', icon: MapPin },
              { id: 'BUFFER_SERVING', label: '3. Expressway / Transit Buffer', icon: Radio },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  subTab === t.id
                    ? 'bg-lime-500/20 text-lime-300 border border-lime-500/40'
                    : 'border border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => void loadDirectory()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Role Permission Info */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-2 text-[11px] text-slate-300">
        <div>
          สิทธิ์ปัจจุบัน: <span className="font-mono font-semibold text-sky-300">{currentUser.role}</span>{' '}
          {canManagePolygons ? (
            <span className="text-emerald-300">· สามารถจัดการ/นำเข้า Polygon และ Sync Master ได้</span>
          ) : (
            <span className="text-amber-300">· ดูข้อมูลได้อย่างเดียว (Read-Only)</span>
          )}
        </div>
        <div className="text-slate-400">
          Role ที่จัดการ Polygon ได้: <span className="font-mono text-lime-300">RF_ENGINEER</span>,{' '}
          <span className="font-mono text-lime-300">DATA_ENGINEER</span>{' '}
          <span className="text-slate-500">(ปรับสิทธิ์ได้ที่ User Management หรือสลับใน Admin Mode)</span>
        </div>
      </div>

      {/* Alerts */}
      {importing && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
          <div className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 animate-spin text-sky-400" />
            <span>{importStageText}</span>
          </div>
          <span className="font-mono font-semibold text-sky-300">
            Elapsed: {importElapsedSec}s (Timeout 45s)
          </span>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* TAB 1: POLYGONS & MAP EDITOR */}
      {subTab === 'EDITOR' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Left: Step-by-step Table -> Field -> Filter & Add Row */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 xl:col-span-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Polygons ({filteredPolygons.length}/{polygons.length})
              </span>
              {canManagePolygons && polygons.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearPolygons()}
                  className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[10px] text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3 w-3" />
                  {layerFilter === 'ALL' ? 'Clear All (8 Tables)' : `Clear ${layerFilter}`}
                </button>
              )}
            </div>

            {/* Step 1: Select Table & Import / Draw */}
            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-sky-300">
                1. เลือก Table ของ Polygon & เพิ่มข้อมูล (Upload / Draw)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={layerFilter}
                  onChange={(e) => {
                    const next = e.target.value;
                    setLayerFilter(next);
                    setFilterField('ALL_FIELDS');
                    setFilterFieldValue('ALL');
                    if (LAYER_GROUPS.includes(next as PolygonLayerGroup)) {
                      setEditLayerGroup(next as PolygonLayerGroup);
                    }
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="ALL">
                    {polygons.length === 0 ? 'ยังไม่มี Table ที่มีข้อมูล (0)' : `All Active Tables (${polygons.length})`}
                  </option>
                  {customTableNames.map((tn) => {
                    const cnt = polygons.filter((p) => p.tableName === tn).length;
                    if (cnt === 0) return null;
                    return (
                      <option key={`tbl-${tn}`} value={tn}>
                        📁 {tn} ({cnt})
                      </option>
                    );
                  })}
                  {LAYER_GROUPS.map((lg) => {
                    const cnt = polygons.filter((p) => p.layerGroup === lg).length;
                    if (cnt === 0) return null;
                    return (
                      <option key={lg} value={lg}>
                        {lg} ({cnt})
                      </option>
                    );
                  })}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="ALL">All Status</option>
                  <option value="ACTIVE">Active Only</option>
                  <option value="INACTIVE">Inactive Only</option>
                </select>
              </div>

              {canManagePolygons && (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={uploadTableName}
                    onChange={(e) => setUploadTableName(e.target.value)}
                    placeholder="ตั้งชื่อ Table ก่อน Upload (เช่น TH_PROVINCE, BKK_DISTRICT — ว่างไว้ใช้ชื่อไฟล์)"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-lime-200 placeholder:text-slate-500"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                  <label
                    title="รองรับ .geojson, .json, .shp (+ .dbf), .mif/.tab (+ .mid), .kml, .wkt"
                    className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1.5 text-[11px] font-medium text-sky-300 ${
                      importing ? 'opacity-60 cursor-wait' : 'cursor-pointer hover:bg-sky-500/25'
                    }`}
                  >
                    <Upload className={`h-3 w-3 ${importing ? 'animate-bounce' : ''}`} />
                    {importing ? 'Importing...' : 'Upload File'}
                    <input
                      type="file"
                      multiple
                      disabled={importing}
                      accept=".geojson,.json,.shp,.dbf,.tab,.mif,.mid,.kml,.wkt"
                      className="hidden"
                      onChange={(e) => {
                        const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
                        e.target.value = '';
                        if (selectedFiles.length > 0) {
                          void handleImportPolygonFiles(selectedFiles);
                        }
                      }}
                    />
                  </label>
                  <label
                    title="เลือกทั้งโฟลเดอร์ (เช่น tha_admin_boundaries) เพื่อจัดแยก PROVINCE / DISTRICT / SUBDISTRICT อัตโนมัติ"
                    className={`inline-flex items-center justify-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1.5 text-[11px] font-medium text-sky-300 ${
                      importing ? 'opacity-60 cursor-wait' : 'cursor-pointer hover:bg-sky-500/20'
                    }`}
                  >
                    <Layers className="h-3 w-3" />
                    Folder
                    <input
                      type="file"
                      multiple
                      disabled={importing}
                      {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                      className="hidden"
                      onChange={(e) => {
                        const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
                        e.target.value = '';
                        if (selectedFiles.length > 0) {
                          void handleImportPolygonFiles(selectedFiles);
                        }
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => handleStartDrawNew('POLYGON')}
                    className="inline-flex items-center gap-1 rounded-lg bg-lime-500 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-lime-400"
                  >
                    <Plus className="h-3 w-3" />
                    Draw Polygon
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartDrawNew('LINE')}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-amber-400"
                  >
                    <Plus className="h-3 w-3" />
                    Draw Line
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowOsmImporter((v) => !v)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    Import from OpenStreetMap (Overpass/Nominatim)
                  </button>
                  </div>
                </div>
              )}

              {showOsmImporter && canManagePolygons && (
                <div className="mt-2 space-y-2 rounded-lg border border-emerald-500/30 bg-slate-900/90 p-2.5">
                  <div className="text-[11px] font-semibold text-emerald-300">
                    ดึงขอบเขตจริงจาก OpenStreetMap เข้า Table{' '}
                    <span className="font-mono text-white">
                      {layerFilter !== 'ALL' ? layerFilter : editLayerGroup}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={osmQueryInput}
                    onChange={(e) => setOsmQueryInput(e.target.value)}
                    placeholder="ชื่อพื้นที่ (คั่นด้วย , เช่น เชียงใหม่, หางดง, แม่แฝก)"
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={osmParentContext}
                    onChange={(e) => setOsmParentContext(e.target.value)}
                    placeholder="จังหวัด/อำเภออ้างอิง (ไม่บังคับ เช่น เชียงใหม่)"
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-200"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowOsmImporter(false)}
                      className="flex-1 rounded border border-slate-700 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={osmImporting}
                      onClick={() => void handleImportFromOsm()}
                      className="flex-1 rounded bg-emerald-500 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {osmImporting ? 'Fetching OSM...' : 'Fetch & Save'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Select Field & Value to Filter */}
            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-lime-300">
                2. เลือก Field เพื่อ Filter สำหรับแสดงบนแผนที่ / แก้ไข
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={filterField}
                  onChange={(e) => {
                    setFilterField(e.target.value);
                    setFilterFieldValue('ALL');
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-sky-300"
                >
                  <option value="ALL_FIELDS">All Fields</option>
                  {tableFilterFields.map((fh) => (
                    <option key={fh} value={fh}>
                      {fh}
                    </option>
                  ))}
                </select>
                <select
                  value={filterFieldValue}
                  disabled={filterField === 'ALL_FIELDS'}
                  onChange={(e) => setFilterFieldValue(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200 disabled:opacity-40"
                >
                  <option value="ALL">All Values ({distinctFilterValues.length})</option>
                  {distinctFilterValues.map((val) => (
                    <option key={val} value={val}>
                      {val}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={
                  filterField === 'ALL_FIELDS'
                    ? 'ค้นหาชื่อ Polygon หรือค่า Attribute...'
                    : `ค้นหาในฟิลด์ ${filterField}...`
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
              />
            </div>

            <div className="max-h-[360px] space-y-1.5 overflow-y-auto pr-1">
              {filteredPolygons.map((poly) => {
                const isSel = poly.polygonId === selectedPolygonId;
                return (
                  <div
                    key={poly.polygonId}
                    onClick={() => selectPolygon(poly)}
                    className={`cursor-pointer rounded-xl border p-2.5 transition ${
                      isSel
                        ? 'border-sky-500/60 bg-sky-500/10'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="truncate text-xs font-semibold text-white">{poly.name}</div>
                      <button
                        type="button"
                        disabled={!canManagePolygons}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleActive(poly);
                        }}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          poly.isActive
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {poly.isActive ? 'ACTIVE' : 'INACTIVE'}
                      </button>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                      <span>
                        {poly.layerGroup} · {poly.polygon.length} pts · {poly.areaSqKm} km²
                      </span>
                      {poly.bufferMeters > 0 && (
                        <span className="text-amber-300">Buffer {poly.bufferMeters}m</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Polygon Attribute & Field Header Editor */}
            <div className="border-t border-slate-800 pt-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  {interactionMode === 'DRAW_POLYGON'
                    ? 'New Drawn Polygon'
                    : selectedPolygon
                      ? `Edit: ${selectedPolygon.name}`
                      : 'Polygon Attributes'}
                </span>
                {selectedPolygon && canManagePolygons && interactionMode !== 'DRAW_POLYGON' && (
                  <button
                    type="button"
                    onClick={() => void handleDeletePolygon(selectedPolygon)}
                    className="inline-flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="ชื่อ Polygon"
                  className="col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
                <select
                  value={editLayerGroup}
                  onChange={(e) => setEditLayerGroup(e.target.value as PolygonLayerGroup)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
                >
                  {LAYER_GROUPS.map((lg) => (
                    <option key={lg} value={lg}>
                      {lg}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={editBufferMeters}
                  onChange={(e) => setEditBufferMeters(Math.max(0, Number(e.target.value)))}
                  placeholder="Buffer (m)"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>

              {/* Dynamic Field Headers & Values (synced to selected Table / LayerGroup) */}
              <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/70 p-2">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase text-slate-400">
                  <span>
                    {editLayerGroup} Field Headers ({activeTableFieldHeaders.length})
                  </span>
                </div>
                {activeTableFieldHeaders.map((fh) => (
                  <div key={fh} className="grid grid-cols-12 items-center gap-1.5">
                    <span className="col-span-5 truncate font-mono text-[10px] text-sky-300">{fh}</span>
                    <input
                      type="text"
                      value={editAttributes[fh] || ''}
                      onChange={(e) =>
                        setEditAttributes((prev) => ({ ...prev, [fh]: e.target.value }))
                      }
                      placeholder={`ค่า ${fh}`}
                      className="col-span-6 rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-200"
                    />
                    <button
                      type="button"
                      title={`ลบฟิลด์ ${fh} ออกจาก Polygon นี้`}
                      onClick={() =>
                        setEditAttributes((prev) => {
                          const next = { ...prev };
                          delete next[fh];
                          return next;
                        })
                      }
                      className="col-span-1 text-center text-xs text-slate-500 hover:text-rose-400"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>

              {/* Add New Field Header */}
              {canManagePolygons && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newFieldName}
                    onChange={(e) => setNewFieldName(e.target.value)}
                    placeholder="เพิ่ม Field ใหม่ (เช่น ZONE_TIER)"
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white"
                  />
                  <select
                    value={newFieldScope}
                    onChange={(e) =>
                      setNewFieldScope(e.target.value as 'BOTH' | 'POLYGON' | 'MASTER')
                    }
                    className="rounded-lg border border-slate-700 bg-slate-950 px-1.5 py-1 text-[10px] text-slate-300"
                  >
                    <option value="BOTH">Polygon + Master</option>
                    <option value="POLYGON">Polygon Only</option>
                    <option value="MASTER">Master Only</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleAddFieldHeader()}
                    className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[11px] text-sky-300 hover:bg-sky-500/25"
                  >
                    + Field
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  Cancel
                </button>
                {canManagePolygons && (
                  <button
                    type="button"
                    onClick={() => void handleSavePolygon()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Submit
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Interactive Map Canvas with Draw / Vertex Edit */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 xl:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {canManagePolygons && selectedPolygon && interactionMode === 'PAN' && (
                  <button
                    type="button"
                    onClick={handleStartEditVertices}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/25"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit / Add Vertices on Map
                  </button>
                )}
                {(interactionMode === 'DRAW_POLYGON' || interactionMode === 'EDIT_VERTICES') && (
                  <>
                    <span className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs text-amber-300">
                      {interactionMode === 'DRAW_POLYGON'
                        ? `Drawing (${draftVertices.length} pts)`
                        : `Editing Vertices (${draftVertices.length} pts)`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDraftVertices((prev) => prev.slice(0, -1))}
                      disabled={draftVertices.length === 0}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      Undo Point
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInteractionMode('PAN');
                        setDraftVertices([]);
                      }}
                      className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMapLabels((v) => !v)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    showMapLabels
                      ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-300'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  Label: {showMapLabels ? 'ON' : 'OFF'}
                </button>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
                  <span>Label Field:</span>
                  <select
                    value={labelField}
                    onChange={(e) => setLabelField(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-sky-300"
                  >
                    <option value="NAME">NAME (Polygon Name)</option>
                    {fieldHeaders.map((fh) => (
                      <option key={fh} value={fh}>
                        {fh}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
                  <span>Show Label Zoom:</span>
                  <select
                    value={labelMinZoom}
                    onChange={(e) => setLabelMinZoom(Number(e.target.value))}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-lime-300"
                  >
                    <option value={4}>Always (Zoom 4+)</option>
                    <option value={7}>Province (Zoom 7+)</option>
                    <option value={8.5}>Auto (Zoom 8.5+)</option>
                    <option value={10.5}>District (Zoom 10.5+)</option>
                    <option value={12.5}>Street (Zoom 12.5+)</option>
                  </select>
                </div>

                {basemapMode === 'QGIS_WMS' && (
                  <input
                    type="text"
                    value={qgisWmsUrl}
                    onChange={(e) => setQgisWmsUrl(e.target.value)}
                    placeholder="QGIS Server WMS URL"
                    className="w-56 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-[11px] text-slate-200"
                  />
                )}
              </div>
            </div>

            <TileGisMap
              center={mapCenter}
              zoom={mapZoom}
              onViewChange={(c, z) => {
                setMapCenter(c);
                setMapZoom(z);
              }}
              basemapMode={basemapMode}
              onBasemapModeChange={setBasemapMode}
              qgisWmsUrl={qgisWmsUrl}
              labelMinZoom={labelMinZoom}
              polygons={mapPolygons}
              selectedPolygonId={selectedPolygonId}
              onSelectPolygon={(id) => {
                const p = polygons.find((item) => item.polygonId === id);
                if (p) selectPolygon(p);
              }}
              interactionMode={interactionMode}
              draftVertices={draftVertices}
              draftIsLine={editGeometryType === 'LINE'}
              draftBufferMeters={editBufferMeters}
              onDraftVerticesChange={setDraftVertices}
              height={460}
            />

            {/* Map View Layer Dropdown (Add/Remove + Show/Hide) */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold text-slate-300">
                    Map View Layers ({activeMapLayerIds.length}):
                  </span>
                  <select
                    value={layerDropdownId}
                    onChange={(e) => setLayerDropdownId(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100"
                  >
                    {polygons.map((p) => (
                      <option key={p.polygonId} value={p.polygonId}>
                        [{p.layerGroup}] {p.name} ({p.isActive ? 'ACTIVE' : 'INACTIVE'})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!layerDropdownId}
                    onClick={() => {
                      if (!layerDropdownId) return;
                      setMapLayerIds((prev) => {
                        const cur = prev ?? polygons.map((p) => p.polygonId);
                        return cur.includes(layerDropdownId) ? cur : [...cur, layerDropdownId];
                      });
                      setHiddenLayerIds((prev) => ({ ...prev, [layerDropdownId]: false }));
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-lime-500/40 bg-lime-500/15 px-2.5 py-1 text-[11px] font-semibold text-lime-300 hover:bg-lime-500/25"
                  >
                    <Plus className="h-3 w-3" />
                    Add Layer
                  </button>
                  <button
                    type="button"
                    disabled={!layerDropdownId}
                    onClick={() => {
                      if (!layerDropdownId) return;
                      setMapLayerIds((prev) =>
                        (prev ?? polygons.map((p) => p.polygonId)).filter(
                          (id) => id !== layerDropdownId
                        )
                      );
                    }}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20"
                  >
                    Remove Layer
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMapLayerIds(polygons.map((p) => p.polygonId));
                      setHiddenLayerIds({});
                    }}
                    className="rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-300 hover:bg-slate-800"
                  >
                    Show All
                  </button>
                  <button
                    type="button"
                    onClick={() => setMapLayerIds([])}
                    className="rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-400 hover:bg-slate-800"
                  >
                    Clear Map
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {activeMapLayerIds.map((id) => {
                  const p = polygons.find((item) => item.polygonId === id);
                  if (!p) return null;
                  const isHidden = Boolean(hiddenLayerIds[id]);
                  return (
                    <div
                      key={id}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] ${
                        isHidden
                          ? 'border-slate-800 bg-slate-900/50 text-slate-500'
                          : 'border-sky-500/35 bg-sky-500/10 text-sky-200'
                      }`}
                    >
                      <button
                        type="button"
                        title={isHidden ? 'Show Layer' : 'Hide Layer'}
                        onClick={() =>
                          setHiddenLayerIds((prev) => ({ ...prev, [id]: !prev[id] }))
                        }
                        className="hover:text-white"
                      >
                        {isHidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3 text-lime-400" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => selectPolygon(p)}
                        className="font-medium hover:underline"
                      >
                        {p.name}
                      </button>
                      <button
                        type="button"
                        title="Remove from Map"
                        onClick={() =>
                          setMapLayerIds((prev) =>
                            (prev ?? polygons.map((item) => item.polygonId)).filter((x) => x !== id)
                          )
                        }
                        className="ml-0.5 text-slate-400 hover:text-rose-400"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
                {activeMapLayerIds.length === 0 && (
                  <span className="text-[11px] text-slate-500">
                    ยังไม่มี Layer บนแผนที่ — เลือกจาก Dropdown ด้านบนแล้วกด Add Layer
                  </span>
                )}
              </div>
            </div>

            {/* Upload Version History & GeoJSON Download */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                  <History className="h-3.5 w-3.5 text-sky-400" />
                  Polygon Upload Versions (Stored as GeoJSON · {uploadVersions.length})
                </span>
                <span className="text-[10px] text-slate-400">
                  รองรับ .geojson, .shp (+ .dbf), .mif/.tab (+ .mid), .kml, .wkt
                </span>
              </div>
              <div className="max-h-36 overflow-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-slate-900 text-[10px] uppercase text-slate-400">
                    <tr>
                      <th className="px-2.5 py-1.5">Version</th>
                      <th className="px-2.5 py-1.5">File Name / Format</th>
                      <th className="px-2.5 py-1.5">Count</th>
                      <th className="px-2.5 py-1.5">Uploaded By</th>
                      <th className="px-2.5 py-1.5">Date & Time</th>
                      <th className="px-2.5 py-1.5 text-right">GeoJSON</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {uploadVersions.map((ver) => (
                      <tr key={ver.versionId} className="hover:bg-slate-900/50">
                        <td className="px-2.5 py-1.5 font-mono font-semibold text-lime-300">
                          {ver.versionLabel}
                        </td>
                        <td className="px-2.5 py-1.5 text-slate-200">
                          {ver.fileName}{' '}
                          <span className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[9px] text-sky-300">
                            {ver.sourceFormat}
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5 font-mono text-slate-300">{ver.polygonCount}</td>
                        <td className="px-2.5 py-1.5 text-slate-300">{ver.uploadedBy}</td>
                        <td className="px-2.5 py-1.5 font-mono text-slate-400">
                          {new Date(ver.uploadedAt).toLocaleString('th-TH')}
                        </td>
                        <td className="px-2.5 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              void ranApi.downloadPolygonVersion(
                                currentUser.userId,
                                ver.versionId,
                                `${ver.fileName.replace(/\.[^.]+$/, '')}_${ver.versionLabel}.geojson`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300 hover:bg-sky-500/25"
                          >
                            <Download className="h-3 w-3" />
                            Download
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SPATIAL MASTER MAPPING (site_code / cell_name) */}
      {subTab === 'SPATIAL_MAP' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 xl:col-span-5">
            <h2 className="text-sm font-semibold text-white">
              Spatial Field Mapping Rules (Polygon → Master Table)
            </h2>
            <p className="text-xs text-slate-400">
              จับคู่พื้นที่ Active Polygons (เช่น Subdistrict / Province / Region) เข้ากับ{' '}
              <span className="font-mono text-sky-300">site_code</span> และ{' '}
              <span className="font-mono text-sky-300">cell_name</span> แล้วอัปเดตลงตาราง Master{' '}
              <span className="font-mono text-lime-300">v_slims_pws_radio</span>
            </p>

            <div>
              <label className="mb-1 block text-xs text-slate-300">Target Scope</label>
              <select
                value={targetScope}
                onChange={(e) => setTargetScope(e.target.value as 'SITES' | 'CELLS' | 'BOTH')}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              >
                <option value="BOTH">Both Sites (site_code) & Serving Cells (cell_name)</option>
                <option value="SITES">Sites Only (v_slims_pws_radio)</option>
                <option value="CELLS">Serving Cells Only (CELLS Inventory)</option>
              </select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                <span>Mapping Rules</span>
                <button
                  type="button"
                  onClick={() =>
                    setMappingRules((prev) => [
                      ...prev,
                      {
                        polygonField: fieldHeaders[0] || 'REGION',
                        targetField: masterSiteFields[0] || 'REGION',
                      },
                    ])
                  }
                  className="text-sky-400 hover:text-sky-300"
                >
                  + Add Rule
                </button>
              </div>
              {mappingRules.map((rule, idx) => (
                <div key={idx} className="grid grid-cols-11 items-center gap-1.5">
                  <select
                    value={rule.polygonField}
                    onChange={(e) =>
                      setMappingRules((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, polygonField: e.target.value } : r))
                      )
                    }
                    className="col-span-5 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-sky-300"
                  >
                    {fieldHeaders.map((fh) => (
                      <option key={fh} value={fh}>
                        {fh}
                      </option>
                    ))}
                  </select>
                  <span className="col-span-1 text-center text-xs text-slate-500">→</span>
                  <select
                    value={rule.targetField}
                    onChange={(e) =>
                      setMappingRules((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, targetField: e.target.value } : r))
                      )
                    }
                    className="col-span-4 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-lime-300"
                  >
                    {masterSiteFields.map((mf) => (
                      <option key={mf} value={mf}>
                        {mf}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setMappingRules((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 text-rose-400 hover:text-rose-300"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={mappingLoading}
                onClick={() => void handleRunSpatialMap()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/25"
              >
                <Sliders className="h-3.5 w-3.5" />
                Dry-Run Spatial Join
              </button>
              {canApplyMaster && (
                <button
                  type="button"
                  disabled={mappingLoading}
                  onClick={() => void handleApplyToMaster()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-lime-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-lime-400"
                >
                  <Save className="h-3.5 w-3.5" />
                  Apply Update to Master
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/70 p-4 xl:col-span-7">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-white">
                Matched Sites & Cells ({spatialMatches.length.toLocaleString()})
              </span>
              {spatialMatches.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportMatchesCsv(spatialMatches, 'spatial-master-mapping.csv')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              )}
            </div>

            <div className="max-h-[480px] overflow-auto rounded-xl border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-950 text-[11px] uppercase text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">site_code / cell_name</th>
                    <th className="px-3 py-2">Matched Polygon</th>
                    <th className="px-3 py-2">Match</th>
                    <th className="px-3 py-2">Proposed Master Updates</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {spatialMatches.slice(0, 250).map((m, i) => (
                    <tr key={`${m.recordKey}-${i}`} className="hover:bg-slate-800/40">
                      <td className="px-3 py-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            m.targetType === 'CELL'
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'bg-lime-500/20 text-lime-300'
                          }`}
                        >
                          {m.targetType}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-white">
                        {m.targetId}
                        {m.system && <div className="text-[10px] text-slate-400">{m.system}</div>}
                      </td>
                      <td className="px-3 py-2 text-slate-200">
                        {m.matchedPolygonName}
                        <div className="text-[10px] text-slate-500">{m.matchedLayerGroup}</div>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-300">
                        {m.matchType} ({m.distanceMeters}m)
                      </td>
                      <td className="px-3 py-2 text-[11px]">
                        {m.proposedUpdates.length === 0 ? (
                          <span className="text-slate-500">-</span>
                        ) : (
                          m.proposedUpdates.map((u, idx) => (
                            <div key={idx} className="font-mono">
                              <span className="text-sky-300">{u.targetField}</span>:{' '}
                              <span className="text-slate-500">{u.oldValue || '∅'}</span> →{' '}
                              <span className="text-emerald-300">{u.newValue}</span>
                            </div>
                          ))
                        )}
                      </td>
                    </tr>
                  ))}
                  {spatialMatches.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        กดปุ่ม Dry-Run Spatial Join เพื่อดูผลลัพธ์การจับคู่พิกัดกับ Polygon
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: EXPRESSWAY / MASS TRANSIT BUFFER SERVING CELLS */}
      {subTab === 'BUFFER_SERVING' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 xl:col-span-5">
            <h2 className="text-sm font-semibold text-white">
              Expressway & Mass Transit Buffer Serving Cell Finder
            </h2>
            <p className="text-xs text-slate-400">
              เลือก Polygon แนวทางด่วน (Expressway) หรือรถไฟฟ้า (Mass Transit) แล้วกำหนดระยะ Buffer
              เพื่อค้นหา Serving Cell (<span className="font-mono text-sky-300">cell_name</span>) และ{' '}
              <span className="font-mono text-lime-300">site_code</span> ในรัศมี
            </p>

            <div>
              <label className="mb-1 block text-xs text-slate-300">เลือก Polygon เป้าหมาย</label>
              <select
                value={bufferPolyId}
                onChange={(e) => setBufferPolyId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              >
                {polygons.map((p) => (
                  <option key={p.polygonId} value={p.polygonId}>
                    [{p.layerGroup}] {p.name} ({p.isActive ? 'ACTIVE' : 'INACTIVE'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-slate-300">
                <span>Buffer Radius (เมตร)</span>
                <span className="font-mono font-bold text-amber-300">{bufferRadiusMeters} m</span>
              </div>
              <input
                type="range"
                min={0}
                max={3000}
                step={50}
                value={bufferRadiusMeters}
                onChange={(e) => setBufferRadiusMeters(Number(e.target.value))}
                className="w-full accent-amber-400"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={mappingLoading}
                onClick={() => void handleRunBufferServing()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                <Radio className="h-3.5 w-3.5" />
                Find Serving Cells in Buffer
              </button>
              {bufferMatches.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportMatchesCsv(bufferMatches, 'buffer-serving-cells.csv')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
              )}
            </div>

            <div className="max-h-[340px] overflow-auto rounded-xl border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-950 text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">cell_name / site_code</th>
                    <th className="px-3 py-2">Match</th>
                    <th className="px-3 py-2">Dist (m)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {bufferMatches.map((m, i) => (
                    <tr key={`${m.recordKey}-${i}`}>
                      <td className="px-3 py-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            m.targetType === 'CELL'
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'bg-lime-500/20 text-lime-300'
                          }`}
                        >
                          {m.targetType}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 font-mono text-white">{m.targetId}</td>
                      <td className="px-3 py-1.5 text-[11px] text-slate-300">{m.matchType}</td>
                      <td className="px-3 py-1.5 font-mono text-amber-300">{m.distanceMeters}</td>
                    </tr>
                  ))}
                  {bufferMatches.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                        กด Find Serving Cells in Buffer เพื่อคำนวณ
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 xl:col-span-7">
            <TileGisMap
              center={mapCenter}
              zoom={mapZoom}
              onViewChange={(c, z) => {
                setMapCenter(c);
                setMapZoom(z);
              }}
              basemapMode={basemapMode}
              onBasemapModeChange={setBasemapMode}
              qgisWmsUrl={qgisWmsUrl}
              polygons={mapPolygons}
              selectedPolygonId={bufferPolyId}
              points={mapPoints}
              height={580}
            />
          </div>
        </div>
      )}
    </div>
  );
}
