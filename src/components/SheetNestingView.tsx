import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Download,
  Layers,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from 'lucide-react';
import {
  buildIndividualSheetDxf,
  buildMasterNestingDxf,
  triggerDownload,
} from '../cad/exporters';
import { NestedSheetItem, WallModelData } from '../cad/types';

interface SheetNestingViewProps {
  model: WallModelData;
  onInspectSegment: (segmentIndex: number) => void;
}

function buildItemSvgPath(item: NestedSheetItem, sheetW: number): string {
  const { seg, ox, oy, flipWavyUp } = item;
  const { yLocal, z, backPts, maxZ } = seg;
  const parts: string[] = [];

  // Map CAD Y (0 at bottom, sheetW at top) to SVG Y (0 at top, sheetW at bottom)
  const toSvgY = (cadY: number) => sheetW - cadY;

  if (flipWavyUp) {
    for (let i = 0; i < backPts.length; i++) {
      const [by, bz] = backPts[i];
      const cmd = i === 0 ? 'M' : 'L';
      parts.push(`${cmd}${(ox + by).toFixed(1)},${toSvgY(oy + bz).toFixed(1)}`);
    }
    for (let idx = yLocal.length - 1; idx >= 0; idx -= 2) {
      const px = ox + yLocal[idx];
      const py = oy + z[idx];
      parts.push(`L${px.toFixed(1)},${toSvgY(py).toFixed(1)}`);
    }
    // Ensure idx 0 is included
    parts.push(`L${(ox + yLocal[0]).toFixed(1)},${toSvgY(oy + z[0]).toFixed(1)}`);
  } else {
    const backY = oy + maxZ;
    for (let i = 0; i < backPts.length; i++) {
      const [by, bz] = backPts[i];
      const cmd = i === 0 ? 'M' : 'L';
      parts.push(`${cmd}${(ox + by).toFixed(1)},${toSvgY(backY - bz).toFixed(1)}`);
    }
    for (let idx = yLocal.length - 1; idx >= 0; idx -= 2) {
      const px = ox + yLocal[idx];
      const py = backY - z[idx];
      parts.push(`L${px.toFixed(1)},${toSvgY(py).toFixed(1)}`);
    }
    parts.push(
      `L${(ox + yLocal[0]).toFixed(1)},${toSvgY(backY - z[0]).toFixed(1)}`
    );
  }
  parts.push('Z');
  return parts.join(' ');
}

export const SheetNestingView: React.FC<SheetNestingViewProps> = ({
  model,
  onInspectSegment,
}) => {
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);
  const [selectedPartCode, setSelectedPartCode] = useState<string | null>(null);
  const [hoveredPartCode, setHoveredPartCode] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showMargins, setShowMargins] = useState(true);
  const [showEngraving, setShowEngraving] = useState(true);
  const [showOrientationTint, setShowOrientationTint] = useState(true);

  const safeSheetIdx = Math.min(selectedSheetIdx, Math.max(0, model.sheets.length - 1));
  const activeSheet = model.sheets[safeSheetIdx];
  const { sheetL, sheetW, sheetMargin, partGap } = model.params;

  const renderedItems = useMemo(() => {
    if (!activeSheet) return [];
    return activeSheet.items.map((item) => ({
      item,
      pathD: buildItemSvgPath(item, sheetW),
    }));
  }, [activeSheet, sheetW]);

  const activePartItem = useMemo(() => {
    if (!activeSheet) return null;
    const targetCode = hoveredPartCode || selectedPartCode;
    if (!targetCode) return null;
    return activeSheet.items.find((it) => it.seg.code === targetCode) || null;
  }, [activeSheet, hoveredPartCode, selectedPartCode]);

  const handleDownloadCurrentSheet = () => {
    const dxf = buildIndividualSheetDxf(model, safeSheetIdx);
    const numSheets = model.sheets.length;
    const fname = `sheet_${String(safeSheetIdx + 1).padStart(2, '0')}_of_${String(numSheets).padStart(2, '0')}_${Math.round(sheetL)}x${Math.round(sheetW)}mm.dxf`;
    triggerDownload(new Blob([dxf], { type: 'application/dxf' }), fname);
  };

  const handleDownloadMasterNest = () => {
    const dxf = buildMasterNestingDxf(model);
    const fname = `nesting_layout_${Math.round(sheetL)}x${Math.round(sheetW)}mm_${model.sheets.length}_sheets.dxf`;
    triggerDownload(new Blob([dxf], { type: 'application/dxf' }), fname);
  };

  const pad = 95;
  const vbW = sheetL + pad * 2;
  const vbH = sheetW + pad * 2;

  return (
    <div className="h-full w-full flex bg-[#F4F4F1] text-zinc-900 overflow-hidden">
      {/* Left Sheet Manifest Column */}
      <aside className="w-72 shrink-0 border-r border-zinc-200 bg-white flex flex-col">
        <div className="px-5 py-4 border-b border-zinc-200">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-zinc-900">
              Nested CNC Sheets
            </h2>
            <span className="text-xs font-mono tabular-nums text-zinc-500">
              {model.sheets.length} total
            </span>
          </div>
          <p className="text-xs font-mono tabular-nums text-zinc-500 mt-1">
            {Math.round(sheetL)} × {Math.round(sheetW)} mm · {model.stats.averageUtilizationPct.toFixed(1)}% avg yield
          </p>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100">
          {model.sheets.map((sheet) => {
            const isSelected = sheet.sheetIndex === safeSheetIdx;
            const firstCode = sheet.items[0]?.seg.code ?? '—';
            const lastCode = sheet.items[sheet.items.length - 1]?.seg.code ?? '—';
            const codeRange =
              sheet.items.length <= 1 ? firstCode : `${firstCode} – ${lastCode}`;

            return (
              <button
                key={sheet.sheetIndex}
                type="button"
                onClick={() => {
                  setSelectedSheetIdx(sheet.sheetIndex);
                  setSelectedPartCode(null);
                }}
                className={`w-full text-left px-5 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-600 ${
                  isSelected
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white text-zinc-900 hover:bg-zinc-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold font-mono tabular-nums">
                    Sheet {String(sheet.sheetIndex + 1).padStart(2, '0')} /{' '}
                    {String(model.sheets.length).padStart(2, '0')}
                  </span>
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      isSelected ? 'text-amber-300' : 'text-zinc-600'
                    }`}
                  >
                    {sheet.utilizationPct.toFixed(1)}%
                  </span>
                </div>
                <div
                  className={`mt-1 flex items-center justify-between text-[11px] font-mono tabular-nums ${
                    isSelected ? 'text-zinc-300' : 'text-zinc-500'
                  }`}
                >
                  <span className="truncate">{codeRange}</span>
                  <span className="shrink-0 ml-2">{sheet.items.length} pcs</span>
                </div>
                <div
                  className={`mt-2 h-1 w-full rounded-full overflow-hidden ${
                    isSelected ? 'bg-zinc-700' : 'bg-zinc-100'
                  }`}
                >
                  <div
                    className={`h-full rounded-full ${
                      isSelected ? 'bg-amber-400' : 'bg-zinc-800'
                    }`}
                    style={{ width: `${Math.min(100, sheet.utilizationPct)}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        <div className="p-4 border-t border-zinc-200 bg-zinc-50/70 flex flex-col gap-2">
          <button
            type="button"
            onClick={handleDownloadCurrentSheet}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Sheet {String(safeSheetIdx + 1).padStart(2, '0')} DXF
          </button>
          <button
            type="button"
            onClick={handleDownloadMasterNest}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 hover:bg-zinc-100 rounded-md transition-colors whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            Download Master Layout DXF
          </button>
        </div>
      </aside>

      {/* Main Sheet CAD Canvas */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Toolbar */}
        <div className="px-6 py-3 bg-white border-b border-zinc-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 text-xs">
            <span className="font-semibold text-zinc-900 font-mono tabular-nums">
              Sheet {String(safeSheetIdx + 1).padStart(2, '0')} of{' '}
              {String(model.sheets.length).padStart(2, '0')}
            </span>
            <span aria-hidden="true" className="text-zinc-300">|</span>
            <span className="text-zinc-600 font-mono tabular-nums">
              {activeSheet?.items.length ?? 0} interlocked parts · {Math.round(sheetMargin)} mm margin · {Math.round(partGap)} mm kerf gap
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-md">
              <button
                type="button"
                onClick={() => setShowMargins((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showMargins
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Margins
              </button>
              <button
                type="button"
                onClick={() => setShowEngraving((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showEngraving
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Engraving IDs
              </button>
              <button
                type="button"
                onClick={() => setShowOrientationTint((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showOrientationTint
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Alternating Tint
              </button>
            </div>

            <div className="flex items-center border border-zinc-200 rounded-md bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
                aria-label="Zoom out"
                className="p-1.5 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Reset zoom"
                className="px-2 py-1 text-[11px] font-mono tabular-nums text-zinc-700 hover:bg-zinc-50 border-x border-zinc-200"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                aria-label="Zoom in"
                className="p-1.5 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {model.hasOversizedWarning && (
          <div className="px-6 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
            <span>
              Maximum relief depth ({Math.round(model.params.maxDepth)} mm) exceeds usable sheet width ({Math.round(sheetW - 2 * sheetMargin)} mm). Increase sheet width or reduce max depth for clean nesting.
            </span>
          </div>
        )}

        {/* Interactive SVG CAD Viewport */}
        <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-[#EEEDE9]">
          <div
            className="bg-white border border-zinc-200 shadow-xs transition-transform duration-150 origin-center"
            style={{
              width: `${Math.round(92 * zoom)}%`,
              maxWidth: zoom === 1 ? '1080px' : 'none',
            }}
          >
            <svg
              viewBox={`${-pad} ${-pad} ${vbW} ${vbH}`}
              className="w-full h-auto block"
              role="img"
              aria-label={`CNC sheet nesting layout for sheet ${safeSheetIdx + 1}`}
            >
              {/* Subtle drafting grid */}
              <defs>
                <pattern
                  id="cadGrid100"
                  width="100"
                  height="100"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 100 0 L 0 0 0 100"
                    fill="none"
                    stroke="#ECECE8"
                    strokeWidth="1.5"
                  />
                </pattern>
              </defs>

              {/* Raw Stock Sheet Perimeter (SHEET_BOUNDARY) */}
              <rect
                x={0}
                y={0}
                width={sheetL}
                height={sheetW}
                fill="url(#cadGrid100)"
                stroke="#3F3F46"
                strokeWidth="3.5"
              />

              {/* Usable Margin Inset */}
              {showMargins && (
                <rect
                  x={sheetMargin}
                  y={sheetMargin}
                  width={Math.max(0, sheetL - 2 * sheetMargin)}
                  height={Math.max(0, sheetW - 2 * sheetMargin)}
                  fill="none"
                  stroke="#A1A1AA"
                  strokeWidth="2"
                  strokeDasharray="16 10"
                />
              )}

              {/* Nested Slats */}
              {renderedItems.map(({ item, pathD }) => {
                const isHovered = hoveredPartCode === item.seg.code;
                const isSelected = selectedPartCode === item.seg.code;
                const fill = item.oversized
                  ? '#FEE2E2'
                  : isSelected
                    ? '#FDE68A'
                    : isHovered
                      ? '#FEF3C7'
                      : showOrientationTint
                        ? item.flipWavyUp
                          ? '#E9DEC9'
                          : '#D8C7AB'
                        : '#F7F5F0';

                return (
                  <g
                    key={item.seg.code}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredPartCode(item.seg.code)}
                    onMouseLeave={() => setHoveredPartCode(null)}
                    onClick={() => setSelectedPartCode(item.seg.code)}
                  >
                    <path
                      d={pathD}
                      fill={fill}
                      stroke={isSelected || isHovered ? '#B45309' : '#18181B'}
                      strokeWidth={isSelected || isHovered ? '4' : '2.4'}
                      strokeLinejoin="round"
                    />
                    {showEngraving &&
                      item.seg.engraveYs.map((ey, idx) => {
                        const tx = item.ox + ey;
                        const cadTy = item.flipWavyUp
                          ? item.oy + 28
                          : item.oy + item.seg.maxZ - 26;
                        const svgTy = sheetW - cadTy;
                        return (
                          <text
                            key={idx}
                            x={tx}
                            y={svgTy}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontSize="24"
                            fontFamily="JetBrains Mono, monospace"
                            fontWeight="600"
                            fill="#15803D"
                            className="pointer-events-none select-none"
                          >
                            {item.seg.code}
                          </text>
                        );
                      })}
                  </g>
                );
              })}

              {/* Millimeter Dimension Callouts */}
              <g
                stroke="#71717A"
                strokeWidth="2"
                fill="#52525B"
                fontFamily="JetBrains Mono, monospace"
                fontSize="28"
              >
                {/* Bottom X length dimension */}
                <line x1={0} y1={sheetW + 46} x2={sheetL} y2={sheetW + 46} />
                <line x1={0} y1={sheetW + 28} x2={0} y2={sheetW + 62} />
                <line x1={sheetL} y1={sheetW + 28} x2={sheetL} y2={sheetW + 62} />
                <text
                  x={sheetL / 2}
                  y={sheetW + 40}
                  textAnchor="middle"
                  stroke="none"
                >
                  {Math.round(sheetL)} mm (Sheet Length)
                </text>

                {/* Left Y width dimension */}
                <line x1={-46} y1={0} x2={-46} y2={sheetW} />
                <line x1={-62} y1={0} x2={-28} y2={0} />
                <line x1={-62} y1={sheetW} x2={-28} y2={sheetW} />
                <text
                  x={-56}
                  y={sheetW / 2}
                  textAnchor="middle"
                  stroke="none"
                  transform={`rotate(-90, -56, ${sheetW / 2})`}
                >
                  {Math.round(sheetW)} mm (Sheet Width)
                </text>

                {/* Top annotation header */}
                <text
                  x={0}
                  y={-28}
                  textAnchor="start"
                  stroke="none"
                  fontSize="30"
                  fontWeight="600"
                  fill="#18181B"
                >
                  SHEET {String(safeSheetIdx + 1).padStart(2, '0')}/
                  {String(model.sheets.length).padStart(2, '0')} ·{' '}
                  {activeSheet?.items.length ?? 0} PARTS ·{' '}
                  {activeSheet?.utilizationPct.toFixed(1) ?? '0.0'}% YIELD
                </text>
              </g>
            </svg>
          </div>
        </div>

        {/* Bottom Part Inspection Readout Strip */}
        <div className="px-6 py-3 bg-white border-t border-zinc-200 flex items-center justify-between gap-4 text-xs">
          {activePartItem ? (
            <>
              <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-zinc-700">
                <span className="font-semibold text-zinc-900">
                  {activePartItem.seg.code}
                </span>
                <span aria-hidden="true" className="text-zinc-300">·</span>
                <span>
                  Length {activePartItem.seg.yLocal[activePartItem.seg.yLocal.length - 1].toFixed(0)} mm
                </span>
                <span aria-hidden="true" className="text-zinc-300">·</span>
                <span>
                  Depth {activePartItem.seg.minZ.toFixed(1)}–{activePartItem.seg.maxZ.toFixed(1)} mm
                </span>
                <span aria-hidden="true" className="text-zinc-300">·</span>
                <span>
                  {activePartItem.flipWavyUp ? 'Wavy Up (+Y)' : 'Interlocked Flip (-Y)'}
                </span>
                <span aria-hidden="true" className="text-zinc-300">·</span>
                <span>
                  Cut perimeter {(activePartItem.seg.perimeterMm / 1000).toFixed(2)} m
                </span>
              </div>
              <button
                type="button"
                onClick={() => onInspectSegment(activePartItem.seg.index)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-800 hover:text-amber-950 bg-amber-50 hover:bg-amber-100 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Inspect Profile
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <div className="flex items-center justify-between w-full text-zinc-500">
              <span>
                Hover or click any nested slat on the sheet to inspect its exact CNC cutting profile, kerf placement, and engraving ID.
              </span>
              <span className="font-mono text-[11px] text-zinc-400 whitespace-nowrap ml-4">
                Units: mm ($INSUNITS = 4)
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
