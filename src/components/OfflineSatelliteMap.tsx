import { useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  Check,
  Layers,
  Maximize2,
  PenTool,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CellInventory,
  LatLngPoint,
  LocationBoundaryZone,
  ServingCellMatch,
} from '../../shared/types';

// Bangkok Metro Offline Satellite Extent (WGS84)
const BASE_BOUNDS = {
  minLat: 13.645,
  maxLat: 13.945,
  minLng: 100.485,
  maxLng: 100.785,
};

const SVG_W = 860;
const SVG_H = 520;

interface OfflineSatelliteMapProps {
  zones: LocationBoundaryZone[];
  activeZoneId: string | null;
  allCells: CellInventory[];
  matchedCells: ServingCellMatch[];
  activePolygon: LatLngPoint[];
  drawMode: boolean;
  onStartDraw: () => void;
  onCancelDraw: () => void;
  onPolygonChange: (poly: LatLngPoint[]) => void;
  onFinishDraw: (poly: LatLngPoint[]) => void;
  onSelectZone: (zoneId: string) => void;
}

// Project a cell azimuth wedge (60-deg beam) into SVG coordinates
function buildAzimuthWedgePath(
  cx: number,
  cy: number,
  azimuthDeg: number,
  radiusPx: number
): string {
  const halfAngle = 28;
  const startRad = ((azimuthDeg - halfAngle - 90) * Math.PI) / 180;
  const endRad = ((azimuthDeg + halfAngle - 90) * Math.PI) / 180;
  const x1 = cx + radiusPx * Math.cos(startRad);
  const y1 = cy + radiusPx * Math.sin(startRad);
  const x2 = cx + radiusPx * Math.cos(endRad);
  const y2 = cy + radiusPx * Math.sin(endRad);
  return `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radiusPx} ${radiusPx} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
}

export function OfflineSatelliteMap({
  zones,
  activeZoneId,
  allCells,
  matchedCells,
  activePolygon,
  drawMode,
  onStartDraw,
  onCancelDraw,
  onPolygonChange,
  onFinishDraw,
  onSelectZone,
}: OfflineSatelliteMapProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [cursorGeo, setCursorGeo] = useState<LatLngPoint | null>(null);
  const [cursorSvg, setCursorSvg] = useState<{ x: number; y: number } | null>(null);

  // Offline Map Layers
  const [satelliteLayer, setSatelliteLayer] = useState(true);
  const [showSectors, setShowSectors] = useState(true);
  const [showTransitCorridors, setShowTransitCorridors] = useState(true);
  const [showLabels, setShowLabels] = useState(true);

  const includedCellIds = useMemo(
    () => new Set(matchedCells.filter((m) => m.included).map((m) => m.cellId)),
    [matchedCells]
  );

  // Convert WGS84 Lat/Lng <-> SVG world coordinates (0..SVG_W, 0..SVG_H)
  const geoToWorld = (lat: number, lng: number) => ({
    x: ((lng - BASE_BOUNDS.minLng) / (BASE_BOUNDS.maxLng - BASE_BOUNDS.minLng)) * SVG_W,
    y: ((BASE_BOUNDS.maxLat - lat) / (BASE_BOUNDS.maxLat - BASE_BOUNDS.minLat)) * SVG_H,
  });

  const worldToGeo = (wx: number, wy: number): LatLngPoint => ({
    lat: Number(
      (BASE_BOUNDS.maxLat - (wy / SVG_H) * (BASE_BOUNDS.maxLat - BASE_BOUNDS.minLat)).toFixed(5)
    ),
    lng: Number(
      (BASE_BOUNDS.minLng + (wx / SVG_W) * (BASE_BOUNDS.maxLng - BASE_BOUNDS.minLng)).toFixed(5)
    ),
  });

  const screenToWorld = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * SVG_W;
    const sy = ((clientY - rect.top) / rect.height) * SVG_H;
    return {
      x: (sx - pan.x) / zoom,
      y: (sy - pan.y) / zoom,
    };
  };

  const handleMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    const world = screenToWorld(e.clientX, e.clientY);
    setCursorSvg(world);
    setCursorGeo(worldToGeo(world.x, world.y));

    if (dragging && !drawMode) {
      setPan({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y,
      });
    }
  };

  const handleMouseDown = (e: MouseEvent<SVGSVGElement>) => {
    if (drawMode) {
      const world = screenToWorld(e.clientX, e.clientY);
      const geo = worldToGeo(world.x, world.y);
      onPolygonChange([...activePolygon, geo]);
      return;
    }
    setDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseUp = () => setDragging(false);

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Offline Satellite Landmarks: Chao Phraya River, Major Highways, Rail Corridors, Airports
  const chaoPhrayaPath = useMemo(() => {
    const pts = [
      { lat: 13.945, lng: 100.512 },
      { lat: 13.865, lng: 100.498 },
      { lat: 13.805, lng: 100.514 },
      { lat: 13.758, lng: 100.493 },
      { lat: 13.720, lng: 100.512 },
      { lat: 13.688, lng: 100.538 },
      { lat: 13.662, lng: 100.544 },
      { lat: 13.645, lng: 100.592 },
    ].map((p) => geoToWorld(p.lat, p.lng));
    return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  }, []);

  const expresswayPaths = useMemo(() => {
    const lines = [
      // Chalerm Maha Nakhon + Bangna Expressway
      [
        { lat: 13.925, lng: 100.598 },
        { lat: 13.812, lng: 100.558 },
        { lat: 13.763, lng: 100.555 },
        { lat: 13.728, lng: 100.556 },
        { lat: 13.670, lng: 100.608 },
        { lat: 13.660, lng: 100.750 },
      ],
      // Sukhumvit & Rama 9 Corridor
      [
        { lat: 13.752, lng: 100.495 },
        { lat: 13.745, lng: 100.535 },
        { lat: 13.738, lng: 100.562 },
        { lat: 13.715, lng: 100.595 },
        { lat: 13.670, lng: 100.608 },
      ],
      // Motorway 7 to Suvarnabhumi
      [
        { lat: 13.750, lng: 100.565 },
        { lat: 13.736, lng: 100.648 },
        { lat: 13.722, lng: 100.748 },
        { lat: 13.692, lng: 100.750 },
      ],
    ];
    return lines.map((line) =>
      line
        .map((p, i) => {
          const w = geoToWorld(p.lat, p.lng);
          return `${i === 0 ? 'M' : 'L'} ${w.x.toFixed(1)} ${w.y.toFixed(1)}`;
        })
        .join(' ')
    );
  }, []);

  // Urban satellite texture tiles (procedural deterministic blocks for authentic orthophoto feel)
  const urbanBlocks = useMemo(() => {
    const blocks: Array<{ x: number; y: number; w: number; h: number; fill: string }> = [];
    const palette = ['#26322b', '#2c3830', '#1f2b25', '#343d36', '#2a332d', '#3a4139'];
    for (let i = 0; i < 110; i++) {
      const rx = ((i * 73 + 17) % 820) + 12;
      const ry = ((i * 47 + 29) % 480) + 12;
      const rw = 18 + ((i * 19) % 44);
      const rh = 12 + ((i * 23) % 32);
      blocks.push({
        x: rx,
        y: ry,
        w: rw,
        h: rh,
        fill: palette[i % palette.length],
      });
    }
    return blocks;
  }, []);

  const bkkRunway = geoToWorld(13.692, 100.750);
  const dmkRunway = geoToWorld(13.913, 100.605);

  const activePolyPointsStr = activePolygon
    .map((p) => {
      const w = geoToWorld(p.lat, p.lng);
      return `${w.x.toFixed(1)},${w.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="bg-[#0B172C] border border-[#1C3254] rounded-lg overflow-hidden flex flex-col">
      {/* Map Control Toolbar */}
      <div className="px-4 py-2.5 border-b border-[#182C50] bg-[#081327] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {!drawMode ? (
            <button
              type="button"
              onClick={onStartDraw}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] rounded-md cursor-pointer"
            >
              <PenTool className="w-3.5 h-3.5" />
              Draw Polygon on Satellite Map
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={activePolygon.length < 3}
                onClick={() => onFinishDraw(activePolygon)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#061326] bg-[#B2D235] hover:bg-[#C5E443] disabled:opacity-50 rounded-md cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                Finish Polygon ({activePolygon.length} pts)
              </button>
              <button
                type="button"
                disabled={activePolygon.length === 0}
                onClick={() => onPolygonChange(activePolygon.slice(0, -1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#10203B] border border-[#223C68] hover:border-slate-400 rounded-md disabled:opacity-40 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo
              </button>
              <button
                type="button"
                onClick={onCancelDraw}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-300 bg-[#231222] border border-rose-500/40 hover:bg-rose-950/60 rounded-md cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Cancel
              </button>
            </>
          )}
        </div>

        {/* Layer Toggles & Zoom */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setSatelliteLayer((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border font-medium cursor-pointer ${
              satelliteLayer
                ? 'bg-[#12264A] text-[#B2D235] border-[#B2D235]/50'
                : 'bg-[#071122] text-slate-300 border-[#223C68]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            {satelliteLayer ? 'Satellite (Offline)' : 'Vector GIS'}
          </button>

          <button
            type="button"
            onClick={() => setShowSectors((v) => !v)}
            className={`px-2.5 py-1.5 rounded border font-medium cursor-pointer ${
              showSectors
                ? 'bg-[#12264A] text-[#B2D235] border-[#B2D235]/40'
                : 'bg-[#071122] text-slate-400 border-[#223C68]'
            }`}
          >
            Sector Beams
          </button>

          <button
            type="button"
            onClick={() => setShowTransitCorridors((v) => !v)}
            className={`px-2.5 py-1.5 rounded border font-medium cursor-pointer ${
              showTransitCorridors
                ? 'bg-[#12264A] text-sky-300 border-sky-400/40'
                : 'bg-[#071122] text-slate-400 border-[#223C68]'
            }`}
          >
            OSM Layers
          </button>

          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`px-2.5 py-1.5 rounded border font-medium cursor-pointer ${
              showLabels
                ? 'bg-[#12264A] text-white border-[#2A4A80]'
                : 'bg-[#071122] text-slate-400 border-[#223C68]'
            }`}
          >
            Labels
          </button>

          <div className="inline-flex items-center border border-[#223C68] rounded bg-[#071122] overflow-hidden ml-1">
            <button
              type="button"
              aria-label="Zoom In"
              onClick={() => setZoom((z) => Math.min(3.2, Number((z * 1.25).toFixed(2))))}
              className="p-1.5 hover:bg-[#132647] text-slate-200 cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Zoom Out"
              onClick={() => setZoom((z) => Math.max(0.8, Number((z / 1.25).toFixed(2))))}
              className="p-1.5 hover:bg-[#132647] text-slate-200 border-l border-[#1E355C] cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reset View"
              onClick={handleResetView}
              className="p-1.5 hover:bg-[#132647] text-slate-200 border-l border-[#1E355C] cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Offline Satellite Canvas */}
      <div className="relative select-none overflow-hidden bg-[#18221e]">
        {drawMode && (
          <div className="absolute top-3 left-3 z-10 px-3 py-1.5 rounded bg-[#081327]/95 border border-[#B2D235]/60 text-[#D4F060] text-xs font-medium pointer-events-none">
            Draw Mode Active: Click anywhere on the offline satellite map to place boundary vertices (min 3 points).
          </div>
        )}

        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          onMouseMove={handleMouseMove}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className={`w-full h-[460px] block ${drawMode ? 'cursor-crosshair' : dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        >
          <defs>
            <radialGradient id="sat-urban-glow" cx="35%" cy="55%" r="55%">
              <stop offset="0%" stopColor="#353f38" />
              <stop offset="55%" stopColor="#212d27" />
              <stop offset="100%" stopColor="#16211c" />
            </radialGradient>
            <pattern id="sat-grid" width="86" height="52" patternUnits="userSpaceOnUse">
              <path
                d="M 86 0 L 0 0 0 52"
                fill="none"
                stroke={satelliteLayer ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.35)'}
                strokeWidth="0.8"
              />
            </pattern>
          </defs>

          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Offline Basemap Surface */}
            <rect
              width={SVG_W}
              height={SVG_H}
              fill={satelliteLayer ? 'url(#sat-urban-glow)' : '#f1f5f9'}
            />

            {/* Procedural Satellite Urban/Vegetation Orthophoto Blocks */}
            {satelliteLayer &&
              urbanBlocks.map((b, idx) => (
                <rect
                  key={idx}
                  x={b.x}
                  y={b.y}
                  width={b.w}
                  height={b.h}
                  rx="2"
                  fill={b.fill}
                  opacity="0.65"
                />
              ))}

            {/* Coordinate Graticule */}
            <rect width={SVG_W} height={SVG_H} fill="url(#sat-grid)" />

            {/* Chao Phraya River */}
            <path
              d={chaoPhrayaPath}
              fill="none"
              stroke={satelliteLayer ? '#132f3f' : '#bae6fd'}
              strokeWidth="14"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Airport Runways (BKK Suvarnabhumi & DMK Don Mueang) */}
            <g opacity={satelliteLayer ? 0.85 : 0.7}>
              <rect
                x={bkkRunway.x - 16}
                y={bkkRunway.y - 24}
                width="5"
                height="48"
                fill={satelliteLayer ? '#64748b' : '#475569'}
                transform={`rotate(14 ${bkkRunway.x} ${bkkRunway.y})`}
              />
              <rect
                x={bkkRunway.x + 8}
                y={bkkRunway.y - 24}
                width="5"
                height="48"
                fill={satelliteLayer ? '#64748b' : '#475569'}
                transform={`rotate(14 ${bkkRunway.x} ${bkkRunway.y})`}
              />
              <rect
                x={dmkRunway.x - 4}
                y={dmkRunway.y - 22}
                width="6"
                height="44"
                fill={satelliteLayer ? '#64748b' : '#475569'}
                transform={`rotate(22 ${dmkRunway.x} ${dmkRunway.y})`}
              />
            </g>

            {/* Primary Road & Expressway Skeleton */}
            {expresswayPaths.map((d, idx) => (
              <path
                key={idx}
                d={d}
                fill="none"
                stroke={satelliteLayer ? 'rgba(226,232,240,0.28)' : '#cbd5e1'}
                strokeWidth="2.2"
                strokeDasharray={idx === 1 ? '6 3' : undefined}
              />
            ))}

            {/* Existing Open-Source OSM / Saved Mass Transportation Polygons */}
            {showTransitCorridors &&
              zones.map((z) => {
                const isSelected = z.zoneId === activeZoneId && !drawMode;
                const pts = z.polygon
                  .map((p) => {
                    const w = geoToWorld(p.lat, p.lng);
                    return `${w.x.toFixed(1)},${w.y.toFixed(1)}`;
                  })
                  .join(' ');
                const centroid = z.polygon.reduce(
                  (acc, p) => {
                    const w = geoToWorld(p.lat, p.lng);
                    return { x: acc.x + w.x / z.polygon.length, y: acc.y + w.y / z.polygon.length };
                  },
                  { x: 0, y: 0 }
                );

                return (
                  <g
                    key={z.zoneId}
                    onClick={(e) => {
                      if (drawMode) return;
                      e.stopPropagation();
                      onSelectZone(z.zoneId);
                    }}
                    className={drawMode ? '' : 'cursor-pointer'}
                  >
                    <polygon
                      points={pts}
                      fill={
                        isSelected
                          ? 'rgba(16, 185, 129, 0.28)'
                          : satelliteLayer
                            ? 'rgba(56, 189, 248, 0.14)'
                            : 'rgba(15, 118, 110, 0.12)'
                      }
                      stroke={isSelected ? '#34d399' : satelliteLayer ? '#38bdf8' : '#0f766e'}
                      strokeWidth={isSelected ? 2.4 : 1.2}
                    />
                    {showLabels && (
                      <text
                        x={centroid.x}
                        y={centroid.y - 6}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="600"
                        fontFamily="IBM Plex Mono"
                        fill={satelliteLayer ? '#e2e8f0' : '#0f172a'}
                        className="pointer-events-none"
                      >
                        {z.routeCode || z.nameEn.slice(0, 12)}
                      </text>
                    )}
                  </g>
                );
              })}

            {/* Cell Sites + Directional RF Azimuth Wedges */}
            {showSectors &&
              allCells.map((cell) => {
                const pos = geoToWorld(cell.lat, cell.lng);
                const isMatched = includedCellIds.has(cell.cellId);
                const wedgePath = buildAzimuthWedgePath(
                  pos.x,
                  pos.y,
                  cell.sectorAzimuth,
                  isMatched ? 22 : 14
                );

                return (
                  <g key={cell.cellId} className="pointer-events-none">
                    <path
                      d={wedgePath}
                      fill={
                        isMatched
                          ? cell.rat === '5G'
                            ? 'rgba(16, 185, 129, 0.55)'
                            : 'rgba(250, 204, 21, 0.55)'
                          : satelliteLayer
                            ? 'rgba(148, 163, 184, 0.25)'
                            : 'rgba(100, 116, 139, 0.22)'
                      }
                      stroke={
                        isMatched
                          ? cell.rat === '5G'
                            ? '#34d399'
                            : '#facc15'
                          : 'rgba(148,163,184,0.45)'
                      }
                      strokeWidth={isMatched ? 1.2 : 0.7}
                    />
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={isMatched ? 3.5 : 2.2}
                      fill={isMatched ? '#10b981' : '#94a3b8'}
                      stroke="#0f172a"
                      strokeWidth="0.8"
                    />
                    {showLabels && isMatched && (
                      <text
                        x={pos.x + 6}
                        y={pos.y + 3}
                        fontSize="8.5"
                        fontWeight="600"
                        fontFamily="IBM Plex Mono"
                        fill={satelliteLayer ? '#fef08a' : '#065f46'}
                      >
                        {cell.cellId}
                      </text>
                    )}
                  </g>
                );
              })}

            {/* Active Working Polygon (Drawn or Imported) */}
            {activePolygon.length > 0 && (
              <g className="pointer-events-none">
                {activePolygon.length >= 3 ? (
                  <polygon
                    points={activePolyPointsStr}
                    fill="rgba(52, 211, 153, 0.24)"
                    stroke="#34d399"
                    strokeWidth="2.4"
                    strokeDasharray={drawMode ? '5 3' : undefined}
                  />
                ) : (
                  <polyline
                    points={activePolyPointsStr}
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="2.4"
                    strokeDasharray="5 3"
                  />
                )}

                {drawMode && cursorSvg && activePolygon.length > 0 && (
                  <line
                    x1={geoToWorld(
                      activePolygon[activePolygon.length - 1].lat,
                      activePolygon[activePolygon.length - 1].lng
                    ).x}
                    y1={geoToWorld(
                      activePolygon[activePolygon.length - 1].lat,
                      activePolygon[activePolygon.length - 1].lng
                    ).y}
                    x2={cursorSvg.x}
                    y2={cursorSvg.y}
                    stroke="#a7f3d0"
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                  />
                )}

                {activePolygon.map((p, idx) => {
                  const w = geoToWorld(p.lat, p.lng);
                  return (
                    <g key={idx}>
                      <circle cx={w.x} cy={w.y} r="4.5" fill="#10b981" stroke="#ffffff" strokeWidth="1.5" />
                      <text
                        x={w.x}
                        y={w.y - 8}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontFamily="IBM Plex Mono"
                        fill="#ffffff"
                      >
                        V{idx + 1}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}
          </g>
        </svg>
      </div>

      {/* Offline GIS Coordinate & Legend Footer */}
      <div className="px-4 py-2 bg-[#081327] border-t border-[#182C50] text-slate-300 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex items-center gap-4">
          <span>
            Cursor WGS84:{' '}
            {cursorGeo ? `${cursorGeo.lat.toFixed(5)}°N, ${cursorGeo.lng.toFixed(5)}°E` : '13.74500°N, 100.54000°E'}
          </span>
          <span>Zoom: {(zoom * 100).toFixed(0)}%</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-[#B2D235]">■ 5G Serving Beam</span>
          <span className="text-amber-300">■ 4G/3G Serving Beam</span>
          <span className="text-sky-300">□ OSM Boundary</span>
        </div>
      </div>
    </div>
  );
}
