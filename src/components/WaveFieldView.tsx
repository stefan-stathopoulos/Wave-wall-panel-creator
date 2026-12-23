import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Copy,
  MousePointer2,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_WAVE_POINTS,
  SavedPresetRecord,
  WallModelData,
  WallParams,
  WaveSource,
} from '../cad/types';
import { evaluateWaveFieldAt } from '../cad/parametricEngine';
import { PresetControls } from './PresetControls';

interface WaveFieldViewProps {
  model: WallModelData;
  params: WallParams;
  savedPresets: SavedPresetRecord[];
  onChangeParams: (patch: Partial<WallParams>) => void;
  onSavePreset: (name: string) => void;
  onLoadPreset: (preset: SavedPresetRecord) => void;
  onDeletePreset: (id: string) => void;
  onImportParams: (params: WallParams, label?: string) => void;
  onOpen3D: () => void;
}

interface FieldSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  decimals?: number;
  onChange: (value: number) => void;
}

const FieldSlider: React.FC<FieldSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  decimals = 0,
  onChange,
}) => (
  <div className="flex flex-col gap-1">
    <div className="flex items-baseline justify-between gap-2">
      <label className="text-[11px] font-medium text-zinc-600 truncate">
        {label}
      </label>
      <div className="flex items-baseline gap-0.5 shrink-0">
        <input
          type="number"
          value={Number(value.toFixed(decimals))}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const parsed = parseFloat(e.target.value);
            if (!Number.isNaN(parsed)) {
              onChange(Math.max(min, Math.min(max, parsed)));
            }
          }}
          aria-label={label}
          className="w-16 text-right text-xs font-mono font-semibold tabular-nums text-zinc-900 bg-transparent border-b border-transparent hover:border-zinc-300 focus:border-amber-600 focus:outline-none"
        />
        {unit && (
          <span className="text-[10px] font-mono text-zinc-400">{unit}</span>
        )}
      </div>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      aria-label={label}
      className="cad-slider w-full"
    />
  </div>
);

/**
 * Architectural elevation color ramp:
 * t = 0 (valley) deep slate-blue -> neutral warm sand -> t = 1 (peak) bright cream/amber.
 */
function sampleElevationColor(t: number, insidePanel: boolean): [number, number, number] {
  const c = Math.max(0, Math.min(1, t));
  let r: number;
  let g: number;
  let b: number;

  if (c < 0.35) {
    const k = c / 0.35;
    r = 38 + (82 - 38) * k;
    g = 52 + (98 - 52) * k;
    b = 70 + (116 - 70) * k;
  } else if (c < 0.68) {
    const k = (c - 0.35) / 0.33;
    r = 82 + (208 - 82) * k;
    g = 98 + (192 - 98) * k;
    b = 116 + (166 - 116) * k;
  } else {
    const k = (c - 0.68) / 0.32;
    r = 208 + (248 - 208) * k;
    g = 192 + (222 - 192) * k;
    b = 166 + (168 - 166) * k;
  }

  if (!insidePanel) {
    // Mute outer lake region so the panel crop rectangle reads unmistakably
    const lum = r * 0.299 + g * 0.587 + b * 0.114;
    const mutedR = lum * 0.65 + r * 0.35;
    const mutedG = lum * 0.65 + g * 0.35;
    const mutedB = lum * 0.65 + b * 0.35;
    return [
      Math.round(mutedR * 0.58 + 236 * 0.42),
      Math.round(mutedG * 0.58 + 235 * 0.42),
      Math.round(mutedB * 0.58 + 230 * 0.42),
    ];
  }

  return [Math.round(r), Math.round(g), Math.round(b)];
}

export const WaveFieldView: React.FC<WaveFieldViewProps> = ({
  model,
  params,
  savedPresets,
  onChangeParams,
  onSavePreset,
  onLoadPreset,
  onDeletePreset,
  onImportParams,
  onOpen3D,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(
    params.wavePoints[0]?.id ?? null
  );
  const [interactionMode, setInteractionMode] = useState<'drag' | 'add'>('drag');
  const [showContours, setShowContours] = useState(true);
  const [showSlatGrid, setShowSlatGrid] = useState(true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 900, height: 600 });
  const dragStateRef = useRef<{ id: string } | null>(null);

  // Keep selectedId valid if points change (e.g. preset load or delete)
  useEffect(() => {
    if (selectedId && params.wavePoints.some((wp) => wp.id === selectedId)) {
      return;
    }
    setSelectedId(params.wavePoints[0]?.id ?? null);
  }, [params.wavePoints, selectedId]);

  const selectedPoint = useMemo(
    () => params.wavePoints.find((wp) => wp.id === selectedId) ?? null,
    [params.wavePoints, selectedId]
  );

  // Track available canvas viewport dimensions
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      setStageSize({
        width: Math.max(240, el.clientWidth),
        height: Math.max(200, el.clientHeight),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute fitted lake rectangle inside stage canvas (preserving true mm aspect ratio)
  const layout = useMemo(() => {
    const padX = 76;
    const padY = 66;
    const availW = Math.max(120, stageSize.width - padX * 2);
    const availH = Math.max(120, stageSize.height - padY * 2);
    const scale = Math.min(availW / params.areaW, availH / params.areaH);
    const lakePxW = params.areaW * scale;
    const lakePxH = params.areaH * scale;
    const lakeLeft = (stageSize.width - lakePxW) * 0.5;
    const lakeTop = (stageSize.height - lakePxH) * 0.5;
    const panelPxW = params.wallW * scale;
    const panelPxH = params.wallH * scale;
    const panelLeft = (stageSize.width - panelPxW) * 0.5;
    const panelTop = (stageSize.height - panelPxH) * 0.5;

    return {
      scale,
      lakePxW,
      lakePxH,
      lakeLeft,
      lakeTop,
      panelPxW,
      panelPxH,
      panelLeft,
      panelTop,
      centerX: stageSize.width * 0.5,
      centerY: stageSize.height * 0.5,
    };
  }, [stageSize, params.areaW, params.areaH, params.wallW, params.wallH]);

  const screenToMm = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const xMm = (sx - layout.centerX) / layout.scale;
      const yMm = (layout.centerY - sy) / layout.scale; // +Y up
      return { x: xMm, y: yMm };
    },
    [layout]
  );

  const mmToScreen = useCallback(
    (xMm: number, yMm: number) => ({
      sx: layout.centerX + xMm * layout.scale,
      sy: layout.centerY - yMm * layout.scale,
    }),
    [layout]
  );

  // Render high-contrast ripple elevation heatmap + contours + panel crop + wave markers
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(stageSize.width));
    const ch = Math.max(1, Math.round(stageSize.height));
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    // Subtle studio canvas backdrop
    ctx.fillStyle = '#EEEDE9';
    ctx.fillRect(0, 0, cw, ch);

    // Compute lake heatmap into offscreen pixel buffer for crisp fast rendering
    const sampleW = Math.max(140, Math.min(340, Math.round(layout.lakePxW * 0.45)));
    const sampleH = Math.max(90, Math.min(240, Math.round(layout.lakePxH * 0.45)));
    const offscreen = document.createElement('canvas');
    offscreen.width = sampleW;
    offscreen.height = sampleH;
    const offCtx = offscreen.getContext('2d')!;
    const imgData = offCtx.createImageData(sampleW, sampleH);
    const data = imgData.data;

    const halfAreaW = params.areaW * 0.5;
    const halfAreaH = params.areaH * 0.5;
    const halfWallW = params.wallW * 0.5;
    const halfWallH = params.wallH * 0.5;

    const rawMin = model.rawMinInPanel;
    const rawMax = model.rawMaxInPanel;
    const rawRange = rawMax - rawMin;
    const hasWave = params.wavePoints.length > 0 && rawRange >= 1e-6;
    const contourLevels = 12;

    for (let py = 0; py < sampleH; py++) {
      const yMm = halfAreaH - ((py + 0.5) / sampleH) * params.areaH;
      const inY = Math.abs(yMm) <= halfWallH;
      for (let px = 0; px < sampleW; px++) {
        const xMm = -halfAreaW + ((px + 0.5) / sampleW) * params.areaW;
        const insidePanel = inY && Math.abs(xMm) <= halfWallW;

        let t = 0.5;
        if (hasWave) {
          const val = evaluateWaveFieldAt(xMm, yMm, params.wavePoints);
          // Normalize using panel min/max so the panel occupies the full [0, 1] relief range
          t = Math.max(0, Math.min(1, (val - rawMin) / rawRange));
        }

        let [r, g, b] = sampleElevationColor(t, insidePanel);

        if (showContours && hasWave) {
          const band = (t * contourLevels) % 1;
          if (band < 0.055 || band > 0.945) {
            const darken = insidePanel ? 0.8 : 0.92;
            r = Math.round(r * darken);
            g = Math.round(g * darken);
            b = Math.round(b * darken);
          }
        }

        const idx = (py * sampleW + px) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }

    offCtx.putImageData(imgData, 0, 0);

    // Draw scaled lake bitmap
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      offscreen,
      layout.lakeLeft,
      layout.lakeTop,
      layout.lakePxW,
      layout.lakePxH
    );

    // Subtle slat column lines inside the panel
    if (showSlatGrid && model.nSlats <= 320) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(layout.panelLeft, layout.panelTop, layout.panelPxW, layout.panelPxH);
      ctx.clip();
      ctx.strokeStyle = 'rgba(24, 24, 27, 0.14)';
      ctx.lineWidth = 0.75;
      const stepEvery = model.nSlats > 160 ? 2 : 1;
      for (let i = 0; i < model.nSlats; i += stepEvery) {
        const xCentered =
          model.xOffset + i * model.pitch + params.slatThick * 0.5 - halfWallW;
        const sx = layout.centerX + xCentered * layout.scale;
        ctx.beginPath();
        ctx.moveTo(sx, layout.panelTop);
        ctx.lineTo(sx, layout.panelTop + layout.panelPxH);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Lake perimeter border
    ctx.strokeStyle = '#71717A';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(layout.lakeLeft, layout.lakeTop, layout.lakePxW, layout.lakePxH);

    // Crisp panel crop rectangle border
    ctx.strokeStyle = '#18181B';
    ctx.lineWidth = 2.25;
    ctx.strokeRect(layout.panelLeft, layout.panelTop, layout.panelPxW, layout.panelPxH);

    // Inner amber corner ticks on panel crop boundary
    const tick = Math.min(18, layout.panelPxW * 0.08, layout.panelPxH * 0.1);
    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = 2.5;
    const corners: [number, number, number, number][] = [
      [layout.panelLeft, layout.panelTop, 1, 1],
      [layout.panelLeft + layout.panelPxW, layout.panelTop, -1, 1],
      [layout.panelLeft, layout.panelTop + layout.panelPxH, 1, -1],
      [layout.panelLeft + layout.panelPxW, layout.panelTop + layout.panelPxH, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * tick, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * tick);
      ctx.stroke();
    }

    // Lake & Panel dimension annotations
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#52525B';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      `Lake Area: ${Math.round(params.areaW)} × ${Math.round(params.areaH)} mm`,
      layout.centerX,
      layout.lakeTop - 10
    );

    ctx.fillStyle = '#18181B';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textBaseline = 'top';
    ctx.fillText(
      `Panel Crop: ${Math.round(params.wallW)} × ${Math.round(params.wallH)} mm (${model.nSlats} slats)`,
      layout.centerX,
      layout.panelTop + layout.panelPxH + 8
    );

    // Vertical left lake height label
    ctx.save();
    ctx.translate(layout.lakeLeft - 14, layout.centerY);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#52525B';
    ctx.fillText(`${Math.round(params.areaH)} mm`, 0, 0);
    ctx.restore();

    // Wavelength & falloff guide rings around selected wave center
    if (selectedPoint) {
      const { sx, sy } = mmToScreen(selectedPoint.x, selectedPoint.y);
      ctx.save();
      ctx.beginPath();
      ctx.rect(layout.lakeLeft, layout.lakeTop, layout.lakePxW, layout.lakePxH);
      ctx.clip();

      // Wavelength ring
      ctx.strokeStyle = 'rgba(180, 83, 9, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(sx, sy, selectedPoint.wavelength * layout.scale, 0, Math.PI * 2);
      ctx.stroke();

      // Falloff radius ring
      ctx.strokeStyle = 'rgba(24, 24, 27, 0.35)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.arc(sx, sy, selectedPoint.falloff * layout.scale, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    }

    // Draw wave center markers
    params.wavePoints.forEach((wp, idx) => {
      const { sx, sy } = mmToScreen(wp.x, wp.y);
      const isSelected = wp.id === selectedId;
      const isHovered = wp.id === hoveredId;
      const r = isSelected ? 13 : isHovered ? 12 : 10.5;

      // Subtle outer halo
      if (isSelected || isHovered) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + 5, 0, Math.PI * 2);
        ctx.fillStyle = isSelected
          ? 'rgba(180, 83, 9, 0.22)'
          : 'rgba(24, 24, 27, 0.14)';
        ctx.fill();
      }

      // Marker circle
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? '#B45309' : '#18181B';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      // Index number
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), sx, sy + 0.5);
    });
  }, [
    stageSize,
    layout,
    params,
    model,
    selectedPoint,
    selectedId,
    hoveredId,
    showContours,
    showSlatGrid,
    mmToScreen,
  ]);

  const findPointAtScreen = (clientX: number, clientY: number): WaveSource | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    let closest: WaveSource | null = null;
    let bestDist = 20;
    for (const wp of params.wavePoints) {
      const { sx, sy } = mmToScreen(wp.x, wp.y);
      const d = Math.hypot(px - sx, py - sy);
      if (d <= bestDist) {
        bestDist = d;
        closest = wp;
      }
    }
    return closest;
  };

  const clampToLake = (x: number, y: number) => ({
    x: Math.round(Math.max(-params.areaW * 0.5, Math.min(params.areaW * 0.5, x))),
    y: Math.round(Math.max(-params.areaH * 0.5, Math.min(params.areaH * 0.5, y))),
  });

  const addWavePointAt = (xMm: number, yMm: number) => {
    const clamped = clampToLake(xMm, yMm);
    const next: WaveSource = {
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x: clamped.x,
      y: clamped.y,
      intensity: 1.6,
      wavelength: 950,
      falloff: 2600,
      phase: 0.0,
    };
    onChangeParams({ wavePoints: [...params.wavePoints, next] });
    setSelectedId(next.id);
    setInteractionMode('drag');
  };

  const updateWavePoint = (id: string, patch: Partial<WaveSource>) => {
    onChangeParams({
      wavePoints: params.wavePoints.map((wp) =>
        wp.id === id ? { ...wp, ...patch } : wp
      ),
    });
  };

  const removeWavePoint = (id: string) => {
    const remaining = params.wavePoints.filter((wp) => wp.id !== id);
    onChangeParams({ wavePoints: remaining });
    if (selectedId === id) {
      setSelectedId(remaining[0]?.id ?? null);
    }
  };

  const duplicateWavePoint = (wp: WaveSource) => {
    const offset = clampToLake(wp.x + 450, wp.y - 300);
    const copy: WaveSource = {
      ...wp,
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x: offset.x,
      y: offset.y,
    };
    onChangeParams({ wavePoints: [...params.wavePoints, copy] });
    setSelectedId(copy.id);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const hit = findPointAtScreen(e.clientX, e.clientY);
    if (hit) {
      setSelectedId(hit.id);
      dragStateRef.current = { id: hit.id };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const mm = screenToMm(e.clientX, e.clientY);
    const insideLake =
      Math.abs(mm.x) <= params.areaW * 0.5 &&
      Math.abs(mm.y) <= params.areaH * 0.5;
    if (interactionMode === 'add' && insideLake) {
      addWavePointAt(mm.x, mm.y);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const mm = screenToMm(e.clientX, e.clientY);
    const insideLake =
      Math.abs(mm.x) <= params.areaW * 0.5 &&
      Math.abs(mm.y) <= params.areaH * 0.5;
    setCursorCoords(insideLake ? { x: Math.round(mm.x), y: Math.round(mm.y) } : null);

    if (dragStateRef.current) {
      const clamped = clampToLake(mm.x, mm.y);
      updateWavePoint(dragStateRef.current.id, clamped);
      return;
    }

    const hit = findPointAtScreen(e.clientX, e.clientY);
    setHoveredId(hit?.id ?? null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current) {
      dragStateRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = findPointAtScreen(e.clientX, e.clientY);
    if (hit) return;
    const mm = screenToMm(e.clientX, e.clientY);
    if (
      Math.abs(mm.x) <= params.areaW * 0.5 &&
      Math.abs(mm.y) <= params.areaH * 0.5
    ) {
      addWavePointAt(mm.x, mm.y);
    }
  };

  const canvasCursorClass = dragStateRef.current
    ? 'cursor-grabbing'
    : hoveredId
      ? 'cursor-grab'
      : interactionMode === 'add'
        ? 'cursor-crosshair'
        : 'cursor-default';

  const hasWaveSignal =
    params.wavePoints.length > 0 && model.rawMaxInPanel - model.rawMinInPanel >= 1e-6;

  return (
    <div className="h-full w-full flex bg-[#F4F4F1] text-zinc-900 overflow-hidden">
      {/* Main Lake Ripple Canvas Column */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Toolbar */}
        <div className="px-5 py-2.5 bg-white border-b border-zinc-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 p-0.5 bg-zinc-100 rounded-md">
              <button
                type="button"
                onClick={() => setInteractionMode('drag')}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  interactionMode === 'drag'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <MousePointer2 className="w-3.5 h-3.5" />
                Select / Move
              </button>
              <button
                type="button"
                onClick={() => setInteractionMode('add')}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  interactionMode === 'add'
                    ? 'bg-amber-700 text-white shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Wave Point
              </button>
            </div>

            <div className="hidden lg:flex items-center gap-1 p-0.5 bg-zinc-100 rounded-md">
              <button
                type="button"
                onClick={() => setShowContours((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showContours
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Contours
              </button>
              <button
                type="button"
                onClick={() => setShowSlatGrid((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showSlatGrid
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                Slat Lines
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-zinc-600">
            {cursorCoords && (
              <span className="hidden sm:inline text-zinc-500">
                X {cursorCoords.x} · Y {cursorCoords.y} mm
              </span>
            )}
            <span className="text-zinc-900 font-semibold">
              {hasWaveSignal
                ? `Panel ${params.minDepth.toFixed(0)}–${params.maxDepth.toFixed(0)} mm`
                : `Flat ${((params.minDepth + params.maxDepth) * 0.5).toFixed(0)} mm`}
            </span>
          </div>
        </div>

        {/* Interactive Canvas Stage */}
        <div
          ref={stageRef}
          className="relative flex-1 min-h-0 overflow-hidden bg-[#EEEDE9]"
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => {
              setHoveredId(null);
              setCursorCoords(null);
            }}
            onDoubleClick={handleDoubleClick}
            className={`w-full h-full block touch-none ${canvasCursorClass}`}
          />

          {params.wavePoints.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="bg-white/95 border border-zinc-200 rounded-lg px-5 py-3 text-center shadow-xs">
                <p className="text-sm font-medium text-zinc-900">
                  No wave centers placed yet
                </p>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Switch to Add Wave Point or double-click anywhere inside the lake to drop a ripple source.
                </p>
              </div>
            </div>
          )}

          {/* Elevation Legend Strip */}
          <div className="pointer-events-none absolute bottom-3 left-4 flex items-center gap-2 text-[10px] font-mono tabular-nums text-zinc-600">
            <span>{Math.round(params.minDepth)} mm</span>
            <div
              className="w-28 h-2.5 rounded-xs border border-black/15"
              style={{
                background:
                  'linear-gradient(90deg, rgb(38,52,70) 0%, rgb(82,98,116) 35%, rgb(208,192,166) 68%, rgb(248,222,168) 100%)',
              }}
            />
            <span>{Math.round(params.maxDepth)} mm</span>
          </div>
          <div className="pointer-events-none absolute bottom-3 right-4 text-[11px] text-zinc-500">
            Double-click lake to add · Drag markers to move
          </div>
        </div>
      </div>

      {/* Right Parameter & Wave Source Inspector */}
      <aside className="w-80 shrink-0 border-l border-zinc-200 bg-white flex flex-col overflow-hidden">
        {/* Header + Save / Load Controls */}
        <div className="px-4 py-3 border-b border-zinc-200 flex items-center justify-between gap-2 shrink-0">
          <h2 className="text-sm font-semibold text-zinc-900">Wave Field</h2>
          <PresetControls
            params={params}
            savedPresets={savedPresets}
            onSavePreset={onSavePreset}
            onLoadPreset={onLoadPreset}
            onDeletePreset={onDeletePreset}
            onImportParams={onImportParams}
            placement="down"
            align="right"
          />
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100">
          {/* Lake Area & Panel Size */}
          <section className="px-4 py-3.5 flex flex-col gap-3">
            <div className="text-xs font-semibold text-zinc-900">
              Lake Area & Panel Bounds
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
              <FieldSlider
                label="Area Width"
                value={params.areaW}
                min={params.wallW}
                max={20000}
                step={100}
                unit="mm"
                onChange={(areaW) => onChangeParams({ areaW })}
              />
              <FieldSlider
                label="Area Height"
                value={params.areaH}
                min={params.wallH}
                max={14000}
                step={100}
                unit="mm"
                onChange={(areaH) => onChangeParams({ areaH })}
              />
              <FieldSlider
                label="Panel Width"
                value={params.wallW}
                min={800}
                max={10000}
                step={50}
                unit="mm"
                onChange={(wallW) =>
                  onChangeParams({
                    wallW,
                    areaW: Math.max(params.areaW, wallW),
                  })
                }
              />
              <FieldSlider
                label="Panel Height"
                value={params.wallH}
                min={800}
                max={5000}
                step={50}
                unit="mm"
                onChange={(wallH) =>
                  onChangeParams({
                    wallH,
                    areaH: Math.max(params.areaH, wallH),
                  })
                }
              />
              <FieldSlider
                label="Min Depth"
                value={params.minDepth}
                min={25}
                max={Math.max(30, params.maxDepth - 20)}
                step={5}
                unit="mm"
                onChange={(minDepth) => onChangeParams({ minDepth })}
              />
              <FieldSlider
                label="Max Depth"
                value={params.maxDepth}
                min={Math.min(480, params.minDepth + 20)}
                max={500}
                step={5}
                unit="mm"
                onChange={(maxDepth) => onChangeParams({ maxDepth })}
              />
            </div>
          </section>

          {/* Wave Center Points List */}
          <section className="px-4 py-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-900">
                Wave Centers ({params.wavePoints.length})
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => addWavePointAt(0, 0)}
                  className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeParams({
                      wavePoints: DEFAULT_WAVE_POINTS.map((wp) => ({ ...wp })),
                    });
                    setSelectedId(DEFAULT_WAVE_POINTS[0].id);
                  }}
                  title="Restore default wave points"
                  className="p-1 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {params.wavePoints.length > 0 && (
              <div className="max-h-36 overflow-y-auto flex flex-col gap-1">
                {params.wavePoints.map((wp, idx) => {
                  const isActive = wp.id === selectedId;
                  return (
                    <div
                      key={wp.id}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border transition-colors ${
                        isActive
                          ? 'border-amber-600 bg-amber-50'
                          : 'border-zinc-200 bg-white hover:bg-zinc-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(wp.id)}
                        className="flex-1 flex items-center gap-2 text-left min-w-0"
                      >
                        <span
                          className={`w-5 h-5 rounded-full text-[10px] font-mono font-semibold flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-amber-700 text-white'
                              : 'bg-zinc-900 text-white'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-zinc-700 truncate">
                          ({Math.round(wp.x)}, {Math.round(wp.y)}) · {wp.intensity.toFixed(1)}×
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeWavePoint(wp.id)}
                        aria-label={`Remove wave point ${idx + 1}`}
                        className="p-1 text-zinc-400 hover:text-red-600 rounded transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Selected Wave Source Properties */}
          <section className="px-4 py-3.5 flex flex-col gap-3">
            {selectedPoint ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-900">
                    Point {params.wavePoints.findIndex((p) => p.id === selectedPoint.id) + 1} Settings
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => duplicateWavePoint(selectedPoint)}
                      title="Duplicate wave point"
                      className="p-1 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeWavePoint(selectedPoint.id)}
                      title="Remove wave point"
                      className="p-1 text-zinc-500 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                  <FieldSlider
                    label="X Position"
                    value={selectedPoint.x}
                    min={-Math.round(params.areaW * 0.5)}
                    max={Math.round(params.areaW * 0.5)}
                    step={25}
                    unit="mm"
                    onChange={(x) => updateWavePoint(selectedPoint.id, { x })}
                  />
                  <FieldSlider
                    label="Y Position"
                    value={selectedPoint.y}
                    min={-Math.round(params.areaH * 0.5)}
                    max={Math.round(params.areaH * 0.5)}
                    step={25}
                    unit="mm"
                    onChange={(y) => updateWavePoint(selectedPoint.id, { y })}
                  />
                </div>

                <FieldSlider
                  label="Intensity (Wave Strength)"
                  value={selectedPoint.intensity}
                  min={0}
                  max={5}
                  step={0.05}
                  decimals={2}
                  unit="×"
                  onChange={(intensity) =>
                    updateWavePoint(selectedPoint.id, { intensity })
                  }
                />
                <FieldSlider
                  label="Wavelength"
                  value={selectedPoint.wavelength}
                  min={150}
                  max={3500}
                  step={10}
                  unit="mm"
                  onChange={(wavelength) =>
                    updateWavePoint(selectedPoint.id, { wavelength })
                  }
                />
                <FieldSlider
                  label="Falloff Radius"
                  value={selectedPoint.falloff}
                  min={250}
                  max={10000}
                  step={50}
                  unit="mm"
                  onChange={(falloff) =>
                    updateWavePoint(selectedPoint.id, { falloff })
                  }
                />
                <FieldSlider
                  label="Phase Offset"
                  value={selectedPoint.phase}
                  min={0}
                  max={1}
                  step={0.01}
                  decimals={2}
                  unit="cyc"
                  onChange={(phase) =>
                    updateWavePoint(selectedPoint.id, { phase })
                  }
                />
              </>
            ) : (
              <p className="text-xs text-zinc-500 py-2">
                Select or add a wave center point to edit its intensity, wavelength, falloff, and phase.
              </p>
            )}
          </section>
        </div>

        {/* Bottom CTA to jump straight to 3D Assembly */}
        <div className="p-4 border-t border-zinc-200 bg-zinc-50/70 shrink-0">
          <button
            type="button"
            onClick={onOpen3D}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors whitespace-nowrap"
          >
            Inspect 3D Assembly
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </aside>
    </div>
  );
};
