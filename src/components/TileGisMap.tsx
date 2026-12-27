import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LatLngPoint } from '../../shared/types';
import { Layers, Maximize2, Minus, Plus, RotateCcw } from 'lucide-react';

export type BasemapMode = 'OSM' | 'QGIS_WMS' | 'SATELLITE' | 'OFFLINE_VECTOR';

export interface MapPointItem {
  id: string;
  label: string;
  sublabel?: string;
  lat: number;
  lng: number;
  color?: string;
  highlighted?: boolean;
  size?: number;
}

export interface MapPolygonItem {
  polygonId: string;
  name: string;
  isActive: boolean;
  isLine?: boolean;
  bufferMeters?: number;
  polygon: LatLngPoint[];
  strokeColor?: string;
  fillColor?: string;
}

export interface TileGisMapProps {
  center: LatLngPoint;
  zoom: number;
  onViewChange?: (center: LatLngPoint, zoom: number) => void;
  basemapMode?: BasemapMode;
  onBasemapModeChange?: (mode: BasemapMode) => void;
  qgisWmsUrl?: string;
  qgisWmsLayers?: string;
  points?: MapPointItem[];
  selectedPointId?: string | null;
  onSelectPoint?: (point: MapPointItem) => void;
  polygons?: MapPolygonItem[];
  selectedPolygonId?: string | null;
  onSelectPolygon?: (polygonId: string) => void;
  labelMinZoom?: number;
  interactionMode?: 'PAN' | 'DRAW_POLYGON' | 'EDIT_VERTICES';
  draftVertices?: LatLngPoint[];
  draftIsLine?: boolean;
  draftBufferMeters?: number;
  onDraftVerticesChange?: (next: LatLngPoint[]) => void;
  height?: number | string;
  showBasemapSwitcher?: boolean;
}

const TILE_SIZE = 256;
const MAX_MERCATOR_LAT = 85.05112878;

function clampLat(lat: number): number {
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

function latLngToWorldPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const clamped = clampLat(lat);
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin((clamped * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldPxToLatLng(wx: number, wy: number, zoom: number): LatLngPoint {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (wx / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * wy) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

function tileToEpsg3857Bbox(tx: number, ty: number, z: number): string {
  const n = Math.pow(2, z);
  const originShift = 20037508.342789244;
  const tileSpan = (2 * originShift) / n;
  const minX = -originShift + tx * tileSpan;
  const maxX = minX + tileSpan;
  const maxY = originShift - ty * tileSpan;
  const minY = maxY - tileSpan;
  return `${minX.toFixed(2)},${minY.toFixed(2)},${maxX.toFixed(2)},${maxY.toFixed(2)}`;
}

// Thailand simplified outline for Offline Vector fallback
const THAILAND_OUTLINE: LatLngPoint[] = [
  { lat: 20.46, lng: 99.88 },
  { lat: 20.36, lng: 100.45 },
  { lat: 19.65, lng: 100.48 },
  { lat: 18.8, lng: 101.25 },
  { lat: 17.85, lng: 101.55 },
  { lat: 18.18, lng: 103.3 },
  { lat: 17.4, lng: 104.78 },
  { lat: 15.9, lng: 105.45 },
  { lat: 14.35, lng: 105.15 },
  { lat: 14.2, lng: 103.1 },
  { lat: 12.6, lng: 102.55 },
  { lat: 11.65, lng: 102.9 },
  { lat: 12.65, lng: 101.25 },
  { lat: 13.45, lng: 100.58 },
  { lat: 13.05, lng: 100.0 },
  { lat: 11.75, lng: 99.78 },
  { lat: 9.15, lng: 99.95 },
  { lat: 7.45, lng: 100.42 },
  { lat: 6.2, lng: 102.08 },
  { lat: 5.65, lng: 101.15 },
  { lat: 6.65, lng: 99.9 },
  { lat: 8.15, lng: 98.3 },
  { lat: 10.45, lng: 98.55 },
  { lat: 13.3, lng: 99.18 },
  { lat: 15.25, lng: 98.25 },
  { lat: 17.9, lng: 97.75 },
  { lat: 19.8, lng: 97.95 },
  { lat: 20.46, lng: 99.88 },
];

export const TileGisMap: React.FC<TileGisMapProps> = ({
  center,
  zoom,
  onViewChange,
  basemapMode = 'OSM',
  onBasemapModeChange,
  qgisWmsUrl = 'http://localhost:8081/cgi-bin/qgis_mapserv.fcgi',
  qgisWmsLayers = 'thailand_basemap',
  points = [],
  selectedPointId,
  onSelectPoint,
  polygons = [],
  selectedPolygonId,
  onSelectPolygon,
  labelMinZoom = 8.5,
  interactionMode = 'PAN',
  draftVertices = [],
  draftIsLine = false,
  draftBufferMeters = 0,
  onDraftVerticesChange,
  height = 520,
  showBasemapSwitcher = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tileCacheRef = useRef<Map<string, HTMLImageElement | 'ERROR' | 'LOADING'>>(new Map());
  const [canvasSize, setCanvasSize] = useState({ width: 900, height: 520 });
  const [hoverPoint, setHoverPoint] = useState<{ item: MapPointItem; x: number; y: number } | null>(null);
  const [cursorLatLng, setCursorLatLng] = useState<LatLngPoint | null>(null);

  const [internalCenter, setInternalCenter] = useState<LatLngPoint>(center);
  const [internalZoom, setInternalZoom] = useState<number>(zoom);

  useEffect(() => {
    setInternalCenter(center);
  }, [center.lat, center.lng]);

  useEffect(() => {
    setInternalZoom(zoom);
  }, [zoom]);

  const activeCenter = onViewChange ? center : internalCenter;
  const activeZoom = onViewChange ? zoom : internalZoom;

  const updateView = useCallback(
    (nextCenter: LatLngPoint, nextZoom: number) => {
      const clampedZoom = Math.max(4, Math.min(18.5, Number(nextZoom.toFixed(2))));
      const clampedCenter = {
        lat: clampLat(nextCenter.lat),
        lng: ((nextCenter.lng + 540) % 360) - 180,
      };
      if (onViewChange) {
        onViewChange(clampedCenter, clampedZoom);
      } else {
        setInternalCenter(clampedCenter);
        setInternalZoom(clampedZoom);
      }
    },
    [onViewChange]
  );

  // Drag state
  const dragRef = useRef<{
    type: 'NONE' | 'PAN' | 'VERTEX';
    startX: number;
    startY: number;
    startCenter: LatLngPoint;
    vertexIdx: number;
    moved: boolean;
  }>({
    type: 'NONE',
    startX: 0,
    startY: 0,
    startCenter: center,
    vertexIdx: -1,
    moved: false,
  });

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(280, Math.floor(entry.contentRect.height));
        setCanvasSize({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const buildTileUrl = useCallback(
    (tx: number, ty: number, z: number): string | null => {
      if (basemapMode === 'OFFLINE_VECTOR') return null;
      if (basemapMode === 'OSM') {
        const sub = ['a', 'b', 'c'][(tx + ty) % 3];
        return `https://${sub}.tile.openstreetmap.org/${z}/${tx}/${ty}.png`;
      }
      if (basemapMode === 'SATELLITE') {
        return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
      }
      if (basemapMode === 'QGIS_WMS') {
        const base = qgisWmsUrl.trim();
        if (!base) return null;
        const sep = base.includes('?') ? '&' : '?';
        const bbox = tileToEpsg3857Bbox(tx, ty, z);
        return `${base}${sep}SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${encodeURIComponent(
          qgisWmsLayers || 'thailand_basemap'
        )}&STYLES=&FORMAT=image/png&TRANSPARENT=true&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX=${bbox}`;
      }
      return null;
    },
    [basemapMode, qgisWmsUrl, qgisWmsLayers]
  );

  // Trigger re-render when tiles finish loading
  const [tileTick, setTileTick] = useState(0);

  const screenToLatLng = useCallback(
    (sx: number, sy: number): LatLngPoint => {
      const centerWorld = latLngToWorldPx(activeCenter.lat, activeCenter.lng, activeZoom);
      const wx = centerWorld.x - canvasSize.width / 2 + sx;
      const wy = centerWorld.y - canvasSize.height / 2 + sy;
      return worldPxToLatLng(wx, wy, activeZoom);
    },
    [activeCenter, activeZoom, canvasSize]
  );

  const latLngToScreen = useCallback(
    (lat: number, lng: number): { x: number; y: number } => {
      const centerWorld = latLngToWorldPx(activeCenter.lat, activeCenter.lng, activeZoom);
      const ptWorld = latLngToWorldPx(lat, lng, activeZoom);
      return {
        x: ptWorld.x - centerWorld.x + canvasSize.width / 2,
        y: ptWorld.y - centerWorld.y + canvasSize.height / 2,
      };
    },
    [activeCenter, activeZoom, canvasSize]
  );

  // Meters per pixel at current center latitude & zoom
  const metersPerPixel = useMemo(() => {
    const latRad = (activeCenter.lat * Math.PI) / 180;
    return (156543.03392 * Math.cos(latRad)) / Math.pow(2, activeZoom);
  }, [activeCenter.lat, activeZoom]);

  // Main Canvas Draw Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvasSize.width * dpr;
    canvas.height = canvasSize.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Background
    ctx.fillStyle = basemapMode === 'OFFLINE_VECTOR' ? '#07101f' : '#0b1424';
    ctx.fillRect(0, 0, canvasSize.width, canvasSize.height);

    const tileZoom = Math.max(4, Math.min(18, Math.floor(activeZoom)));
    const scaleFactor = Math.pow(2, activeZoom - tileZoom);
    const centerTileWorld = latLngToWorldPx(activeCenter.lat, activeCenter.lng, tileZoom);
    const topLeftTileX = centerTileWorld.x - canvasSize.width / (2 * scaleFactor);
    const topLeftTileY = centerTileWorld.y - canvasSize.height / (2 * scaleFactor);

    // 2. Slippy Tiles / QGIS Server WMS Tiles
    if (basemapMode !== 'OFFLINE_VECTOR') {
      const startTx = Math.floor(topLeftTileX / TILE_SIZE);
      const endTx = Math.floor((topLeftTileX + canvasSize.width / scaleFactor) / TILE_SIZE);
      const startTy = Math.floor(topLeftTileY / TILE_SIZE);
      const endTy = Math.floor((topLeftTileY + canvasSize.height / scaleFactor) / TILE_SIZE);
      const maxTileIdx = Math.pow(2, tileZoom) - 1;

      for (let tx = startTx; tx <= endTx; tx++) {
        for (let ty = startTy; ty <= endTy; ty++) {
          if (ty < 0 || ty > maxTileIdx) continue;
          const normTx = ((tx % (maxTileIdx + 1)) + (maxTileIdx + 1)) % (maxTileIdx + 1);
          const url = buildTileUrl(normTx, ty, tileZoom);
          if (!url) continue;

          const cacheKey = `${basemapMode}:${tileZoom}:${normTx}:${ty}:${qgisWmsUrl}:${qgisWmsLayers}`;
          const cached = tileCacheRef.current.get(cacheKey);
          const dx = (tx * TILE_SIZE - topLeftTileX) * scaleFactor;
          const dy = (ty * TILE_SIZE - topLeftTileY) * scaleFactor;
          const dw = TILE_SIZE * scaleFactor + 0.6;
          const dh = TILE_SIZE * scaleFactor + 0.6;

          if (!cached) {
            tileCacheRef.current.set(cacheKey, 'LOADING');
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
              tileCacheRef.current.set(cacheKey, img);
              setTileTick((t) => t + 1);
            };
            img.onerror = () => {
              tileCacheRef.current.set(cacheKey, 'ERROR');
            };
            img.src = url;
          } else if (cached instanceof HTMLImageElement) {
            ctx.save();
            if (basemapMode === 'OSM') {
              ctx.filter = 'brightness(0.84) contrast(1.06) saturate(0.85)';
            }
            ctx.drawImage(cached, dx, dy, dw, dh);
            ctx.restore();
          }
        }
      }
    }

    // 3. Offline Vector Grid & Thailand Outline (always drawn in OFFLINE_VECTOR, subtle grid otherwise)
    if (basemapMode === 'OFFLINE_VECTOR') {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1;
      for (let lat = 5; lat <= 21; lat += 1) {
        const p1 = latLngToScreen(lat, 97);
        const p2 = latLngToScreen(lat, 106);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
      for (let lng = 97; lng <= 106; lng += 1) {
        const p1 = latLngToScreen(5, lng);
        const p2 = latLngToScreen(21, lng);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }

      ctx.beginPath();
      THAILAND_OUTLINE.forEach((pt, idx) => {
        const sp = latLngToScreen(pt.lat, pt.lng);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // 4. Polygons & Buffer Halos (collect labels for zoom-aware decluttered pass)
    const labelCandidates: Array<{
      text: string;
      cx: number;
      cy: number;
      isSelected: boolean;
      isActive: boolean;
    }> = [];

    for (const poly of polygons) {
      if (poly.polygon.length < 3) continue;
      const isSelected = poly.polygonId === selectedPolygonId;
      const stroke = poly.strokeColor || (poly.isActive ? '#34d399' : '#64748b');
      const fill =
        poly.fillColor ||
        (poly.isActive
          ? isSelected
            ? 'rgba(16, 185, 129, 0.28)'
            : 'rgba(16, 185, 129, 0.14)'
          : 'rgba(100, 116, 139, 0.10)');

      const screenPts = poly.polygon.map((pt) => latLngToScreen(pt.lat, pt.lng));

      // Rounded Buffer Frame (smooth capsule/rounded buffer for lines & polygons)
      if (poly.bufferMeters && poly.bufferMeters > 0) {
        const bufferPx = Math.min(240, (poly.bufferMeters / metersPerPixel) * 2);
        if (bufferPx >= 4) {
          ctx.save();
          ctx.beginPath();
          screenPts.forEach((sp, i) => {
            if (i === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          if (!poly.isLine) ctx.closePath();
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          // Outer rounded buffer border
          ctx.strokeStyle = isSelected
            ? 'rgba(250, 204, 21, 0.85)'
            : poly.isActive
              ? 'rgba(250, 204, 21, 0.45)'
              : 'rgba(148, 163, 184, 0.25)';
          ctx.lineWidth = bufferPx + 3;
          ctx.stroke();
          // Inner translucent buffer fill
          ctx.strokeStyle = isSelected
            ? 'rgba(250, 204, 21, 0.24)'
            : poly.isActive
              ? 'rgba(250, 204, 21, 0.16)'
              : 'rgba(148, 163, 184, 0.08)';
          ctx.lineWidth = Math.max(2, bufferPx - 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.save();
      ctx.beginPath();
      screenPts.forEach((sp, i) => {
        if (i === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      if (!poly.isLine) {
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (!poly.isActive) {
        ctx.setLineDash([6, 4]);
      }
      if (isSelected) {
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 10;
      }
      ctx.strokeStyle = isSelected ? '#facc15' : stroke;
      ctx.lineWidth = isSelected ? (poly.isLine ? 4 : 3.2) : poly.isLine ? 2.5 : 1.8;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();

      // Collect label at centroid for zoom-aware decluttered rendering
      const cx = screenPts.reduce((acc, p) => acc + p.x, 0) / screenPts.length;
      const cy = screenPts.reduce((acc, p) => acc + p.y, 0) / screenPts.length;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const sp of screenPts) {
        if (sp.x < minX) minX = sp.x;
        if (sp.x > maxX) maxX = sp.x;
        if (sp.y < minY) minY = sp.y;
        if (sp.y > maxY) maxY = sp.y;
      }
      const boxSize = Math.max(maxX - minX, maxY - minY);
      if (
        cx > -100 &&
        cx < canvasSize.width + 100 &&
        cy > -40 &&
        cy < canvasSize.height + 40 &&
        (isSelected || (activeZoom >= labelMinZoom && boxSize >= 24))
      ) {
        labelCandidates.push({
          text: poly.name,
          cx,
          cy,
          isSelected,
          isActive: poly.isActive,
        });
      }
    }

    // Draw labels (selected always on top, skip overlapping labels)
    labelCandidates.sort((a, b) => Number(b.isSelected) - Number(a.isSelected));
    const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const lbl of labelCandidates) {
      if (!lbl.text) continue;
      const w = ctx.measureText(lbl.text).width + 12;
      const h = 18;
      const x1 = lbl.cx - w / 2;
      const y1 = lbl.cy - 10;
      const x2 = x1 + w;
      const y2 = y1 + h;

      if (!lbl.isSelected) {
        const overlaps = placedBoxes.some(
          (b) => !(x2 + 4 < b.x1 || x1 - 4 > b.x2 || y2 + 4 < b.y1 || y1 - 4 > b.y2)
        );
        if (overlaps) continue;
      }
      placedBoxes.push({ x1, y1, x2, y2 });
      ctx.fillStyle = lbl.isSelected ? 'rgba(15, 23, 42, 0.92)' : 'rgba(15, 23, 42, 0.8)';
      ctx.fillRect(x1, y1, w, h);
      if (lbl.isSelected) {
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1;
        ctx.strokeRect(x1, y1, w, h);
      }
      ctx.fillStyle = lbl.isSelected ? '#facc15' : lbl.isActive ? '#e2e8f0' : '#94a3b8';
      ctx.fillText(lbl.text, lbl.cx, lbl.cy + 3);
    }

    // 5. Points (50,000+ fast canvas rendering with viewport culling)
    const pad = 20;
    let selectedItem: MapPointItem | null = null;
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
      if (pt.id === selectedPointId) {
        selectedItem = pt;
        continue;
      }
      const sp = latLngToScreen(pt.lat, pt.lng);
      if (sp.x < -pad || sp.x > canvasSize.width + pad || sp.y < -pad || sp.y > canvasSize.height + pad) {
        continue;
      }
      ctx.beginPath();
      const radius = pt.size ?? (activeZoom >= 13 ? 4.5 : activeZoom >= 9 ? 3.2 : 2.1);
      ctx.arc(sp.x, sp.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = pt.color || (pt.highlighted ? '#38bdf8' : '#84cc16');
      ctx.fill();
      if (activeZoom >= 12) {
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.75)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Draw selected point on top
    if (selectedItem) {
      const sp = latLngToScreen(selectedItem.lat, selectedItem.lng);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 6. Draft Polygon / Line / Edit Vertices Overlay
    if (draftVertices.length > 0 && (interactionMode === 'DRAW_POLYGON' || interactionMode === 'EDIT_VERTICES')) {
      const dScreen = draftVertices.map((pt) => latLngToScreen(pt.lat, pt.lng));
      if (draftBufferMeters > 0) {
        const bufferPx = Math.min(240, (draftBufferMeters / metersPerPixel) * 2);
        if (bufferPx >= 4) {
          ctx.save();
          ctx.beginPath();
          dScreen.forEach((sp, i) => {
            if (i === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          if (!draftIsLine && dScreen.length >= 3) ctx.closePath();
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
          ctx.lineWidth = bufferPx;
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.save();
      ctx.beginPath();
      dScreen.forEach((sp, i) => {
        if (i === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      if (!draftIsLine && dScreen.length >= 3) ctx.closePath();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      if (!draftIsLine && dScreen.length >= 3) ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = draftIsLine ? 3.2 : 2.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();

      // Vertex handles
      dScreen.forEach((sp, idx) => {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = idx === 0 ? '#a3e635' : '#38bdf8';
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    }
  }, [
    activeCenter,
    activeZoom,
    basemapMode,
    buildTileUrl,
    canvasSize,
    draftVertices,
    draftIsLine,
    draftBufferMeters,
    interactionMode,
    latLngToScreen,
    metersPerPixel,
    points,
    polygons,
    qgisWmsLayers,
    qgisWmsUrl,
    labelMinZoom,
    selectedPointId,
    selectedPolygonId,
    tileTick,
  ]);

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.8 : -0.8;
    updateView(activeCenter, activeZoom + delta);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (interactionMode === 'EDIT_VERTICES' && draftVertices.length > 0) {
      for (let i = 0; i < draftVertices.length; i++) {
        const sp = latLngToScreen(draftVertices[i].lat, draftVertices[i].lng);
        if (Math.hypot(sp.x - sx, sp.y - sy) <= 10) {
          dragRef.current = {
            type: 'VERTEX',
            startX: sx,
            startY: sy,
            startCenter: activeCenter,
            vertexIdx: i,
            moved: false,
          };
          return;
        }
      }
    }

    dragRef.current = {
      type: 'PAN',
      startX: sx,
      startY: sy,
      startCenter: activeCenter,
      vertexIdx: -1,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    setCursorLatLng(screenToLatLng(sx, sy));

    if (dragRef.current.type === 'VERTEX' && onDraftVerticesChange) {
      const nextPt = screenToLatLng(sx, sy);
      const next = draftVertices.map((v, idx) => (idx === dragRef.current.vertexIdx ? nextPt : v));
      dragRef.current.moved = true;
      onDraftVerticesChange(next);
      return;
    }

    if (dragRef.current.type === 'PAN') {
      const dx = sx - dragRef.current.startX;
      const dy = sy - dragRef.current.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        dragRef.current.moved = true;
      }
      const startWorld = latLngToWorldPx(
        dragRef.current.startCenter.lat,
        dragRef.current.startCenter.lng,
        activeZoom
      );
      const nextCenter = worldPxToLatLng(startWorld.x - dx, startWorld.y - dy, activeZoom);
      updateView(nextCenter, activeZoom);
      return;
    }

    // Hover hit test for points
    let found: MapPointItem | null = null;
    for (let i = points.length - 1; i >= 0; i--) {
      const pt = points[i];
      const sp = latLngToScreen(pt.lat, pt.lng);
      if (Math.hypot(sp.x - sx, sp.y - sy) <= 8) {
        found = pt;
        break;
      }
    }
    setHoverPoint(found ? { item: found, x: sx, y: sy } : null);
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    const wasType = dragRef.current.type;
    dragRef.current.type = 'NONE';

    if (wasMoved || wasType === 'VERTEX') return;

    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const clickLatLng = screenToLatLng(sx, sy);

    if (
      (interactionMode === 'DRAW_POLYGON' || interactionMode === 'EDIT_VERTICES') &&
      onDraftVerticesChange
    ) {
      onDraftVerticesChange([...draftVertices, clickLatLng]);
      return;
    }

    // Check point click
    for (let i = points.length - 1; i >= 0; i--) {
      const pt = points[i];
      const sp = latLngToScreen(pt.lat, pt.lng);
      if (Math.hypot(sp.x - sx, sp.y - sy) <= 10) {
        onSelectPoint?.(pt);
        return;
      }
    }

    // Check polygon click (ray cast in screen space)
    if (onSelectPolygon) {
      for (const poly of polygons) {
        if (poly.polygon.length < 3) continue;
        const pts = poly.polygon.map((p) => latLngToScreen(p.lat, p.lng));
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const xi = pts[i].x;
          const yi = pts[i].y;
          const xj = pts[j].x;
          const yj = pts[j].y;
          const intersect =
            yi > sy !== yj > sy && sx < ((xj - xi) * (sy - yi)) / (yj - yi + 1e-12) + xi;
          if (intersect) inside = !inside;
        }
        if (inside) {
          onSelectPolygon(poly.polygonId);
          return;
        }
      }
    }
  };

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className="relative w-full overflow-hidden rounded-xl border border-slate-800 bg-[#07101f] select-none"
    >
      <canvas
        ref={canvasRef}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          dragRef.current.type = 'NONE';
          setHoverPoint(null);
        }}
        className={`block h-full w-full ${
          interactionMode === 'DRAW_POLYGON'
            ? 'cursor-crosshair'
            : interactionMode === 'EDIT_VERTICES'
              ? 'cursor-pointer'
              : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Basemap Switcher */}
      {showBasemapSwitcher && onBasemapModeChange && (
        <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-950/85 p-1 backdrop-blur">
          <Layers className="ml-1.5 mr-1 h-3.5 w-3.5 text-sky-400" />
          {(
            [
              { id: 'OSM', label: 'Street (OSM)' },
              { id: 'QGIS_WMS', label: 'QGIS WMS' },
              { id: 'SATELLITE', label: 'Satellite' },
              { id: 'OFFLINE_VECTOR', label: 'Offline Vector' },
            ] as Array<{ id: BasemapMode; label: string }>
          ).map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onBasemapModeChange(b.id)}
              className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                basemapMode === b.id
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
      )}

      {/* Zoom Controls */}
      <div className="absolute right-3 top-3 flex flex-col gap-1 rounded-lg border border-slate-700/80 bg-slate-950/85 p-1 backdrop-blur">
        <button
          type="button"
          title="Zoom In"
          onClick={() => updateView(activeCenter, activeZoom + 1)}
          className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Zoom Out"
          onClick={() => updateView(activeCenter, activeZoom - 1)}
          className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Reset Thailand View"
          onClick={() => updateView({ lat: 13.7563, lng: 100.5018 }, 6)}
          className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Zoom Bangkok Street"
          onClick={() => updateView({ lat: 13.7465, lng: 100.5347 }, 13)}
          className="rounded p-1.5 text-slate-300 hover:bg-slate-800"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>

      {/* Hover Tooltip */}
      {hoverPoint && (
        <div
          style={{ left: Math.min(hoverPoint.x + 12, canvasSize.width - 210), top: Math.max(8, hoverPoint.y - 44) }}
          className="pointer-events-none absolute z-10 rounded-lg border border-slate-700 bg-slate-950/95 px-2.5 py-1.5 text-xs shadow-lg"
        >
          <div className="font-mono font-semibold text-lime-300">{hoverPoint.item.label}</div>
          {hoverPoint.item.sublabel && <div className="text-[11px] text-slate-300">{hoverPoint.item.sublabel}</div>}
          <div className="font-mono text-[10px] text-slate-400">
            {hoverPoint.item.lat.toFixed(5)}, {hoverPoint.item.lng.toFixed(5)}
          </div>
        </div>
      )}

      {/* Bottom Status Bar */}
      <div className="pointer-events-none absolute bottom-2 left-3 right-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
        <div className="rounded bg-slate-950/80 px-2 py-0.5 font-mono border border-slate-800">
          Zoom: {activeZoom.toFixed(1)} · Center: {activeCenter.lat.toFixed(5)}, {activeCenter.lng.toFixed(5)}
          {cursorLatLng ? ` · Cursor: ${cursorLatLng.lat.toFixed(5)}, ${cursorLatLng.lng.toFixed(5)}` : ''}
        </div>
        <div className="rounded bg-slate-950/80 px-2 py-0.5 font-mono border border-slate-800">
          Points: {points.length.toLocaleString()} · Polygons: {polygons.length} · Engine: {basemapMode}
        </div>
      </div>
    </div>
  );
};
