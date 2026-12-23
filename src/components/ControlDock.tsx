import React, { useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import {
  CameraPreset,
  DEFAULT_WALL_PARAMS,
  MATERIAL_FINISHES,
  MaterialFinishId,
  SavedPresetRecord,
  SHEET_PRESETS,
  WallParams,
} from '../cad/types';
import { PresetControls } from './PresetControls';

type DockTab = 'dimensions' | 'cnc' | 'view';

interface ControlDockProps {
  params: WallParams;
  onChangeParams: (next: Partial<WallParams>) => void;
  onResetParams: () => void;
  materialId: MaterialFinishId;
  onChangeMaterial: (id: MaterialFinishId) => void;
  explodedFactor: number;
  onChangeExploded: (v: number) => void;
  showBackingWall: boolean;
  onToggleBackingWall: () => void;
  wireframe: boolean;
  onToggleWireframe: () => void;
  cameraPreset: CameraPreset;
  onSelectCameraPreset: (preset: CameraPreset) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  savedPresets: SavedPresetRecord[];
  onSavePreset: (name: string) => void;
  onLoadPreset: (preset: SavedPresetRecord) => void;
  onDeletePreset: (id: string) => void;
  onImportParams: (params: WallParams, label?: string) => void;
}

interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  onChange: (value: number) => void;
}

const SliderControl: React.FC<SliderControlProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}) => {
  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <label className="text-[11px] font-medium text-zinc-600 truncate">
          {label}
        </label>
        <div className="flex items-baseline gap-0.5 shrink-0">
          <input
            type="number"
            value={Number(value.toFixed(2))}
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
};

const CAMERA_OPTIONS: { id: CameraPreset; label: string }[] = [
  { id: 'perspective', label: 'Perspective' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side Relief' },
  { id: 'rear', label: 'Rear Cleats' },
  { id: 'top', label: 'Top Wave' },
];

export const ControlDock: React.FC<ControlDockProps> = ({
  params,
  onChangeParams,
  onResetParams,
  materialId,
  onChangeMaterial,
  explodedFactor,
  onChangeExploded,
  showBackingWall,
  onToggleBackingWall,
  wireframe,
  onToggleWireframe,
  cameraPreset,
  onSelectCameraPreset,
  collapsed,
  onToggleCollapsed,
  savedPresets,
  onSavePreset,
  onLoadPreset,
  onDeletePreset,
  onImportParams,
}) => {
  const [activeTab, setActiveTab] = useState<DockTab>('dimensions');

  const isDefault =
    params.wallW === DEFAULT_WALL_PARAMS.wallW &&
    params.wallH === DEFAULT_WALL_PARAMS.wallH &&
    params.areaW === DEFAULT_WALL_PARAMS.areaW &&
    params.areaH === DEFAULT_WALL_PARAMS.areaH &&
    params.slatThick === DEFAULT_WALL_PARAMS.slatThick &&
    params.slatGap === DEFAULT_WALL_PARAMS.slatGap &&
    params.minDepth === DEFAULT_WALL_PARAMS.minDepth &&
    params.maxDepth === DEFAULT_WALL_PARAMS.maxDepth &&
    JSON.stringify(params.wavePoints) ===
      JSON.stringify(DEFAULT_WALL_PARAMS.wavePoints);

  return (
    <div
      className="fixed bottom-4 left-1/2 z-20 w-[min(940px,95vw)] transition-transform duration-200 ease-out pointer-events-none"
      style={{
        transform: collapsed
          ? 'translate(-50%, calc(100% - 22px))'
          : 'translate(-50%, 0)',
      }}
    >
      {/* Top Collapse Handle */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={onToggleCollapsed}
          title="Toggle controls (H)"
          className="pointer-events-auto flex items-center gap-1.5 px-3.5 py-1 text-[11px] font-medium text-zinc-700 bg-white border border-b-0 border-zinc-200 rounded-t-md hover:text-zinc-900 hover:bg-zinc-50 transition-colors whitespace-nowrap"
        >
          {collapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Show Controls
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide Controls
            </>
          )}
        </button>
      </div>

      {/* Main Solid Architectural Dock Surface (No backdrop-filter over WebGL) */}
      <div className="pointer-events-auto bg-white border border-zinc-200 rounded-lg shadow-lg">
        {/* Dock Tab Row */}
        <div className="px-4 py-2 border-b border-zinc-100 rounded-t-lg flex items-center justify-between gap-4 bg-zinc-50/80">
          <div className="flex items-center gap-1 p-0.5 bg-zinc-200/70 rounded-md">
            {(
              [
                ['dimensions', 'Wall & Wave'],
                ['cnc', 'CNC Sheet & Cleats'],
                ['view', 'Finish & Camera'],
              ] as [DockTab, string][]
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tabId
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2.5">
            <PresetControls
              params={params}
              savedPresets={savedPresets}
              onSavePreset={onSavePreset}
              onLoadPreset={onLoadPreset}
              onDeletePreset={onDeletePreset}
              onImportParams={onImportParams}
              placement="up"
              align="right"
            />

            {!isDefault && (
              <button
                type="button"
                onClick={onResetParams}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-900 rounded hover:bg-zinc-200/60 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Dock Panel Content */}
        <div className="px-5 py-4 rounded-b-lg">
          {activeTab === 'dimensions' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-5 gap-y-3">
              <SliderControl
                label="Wall Width"
                value={params.wallW}
                min={800}
                max={10000}
                step={50}
                unit="mm"
                onChange={(wallW) => onChangeParams({ wallW })}
              />
              <SliderControl
                label="Wall Height"
                value={params.wallH}
                min={800}
                max={5000}
                step={50}
                unit="mm"
                onChange={(wallH) => onChangeParams({ wallH })}
              />
              <SliderControl
                label="Slat Thickness"
                value={params.slatThick}
                min={9}
                max={40}
                step={1}
                unit="mm"
                onChange={(slatThick) => onChangeParams({ slatThick })}
              />
              <SliderControl
                label="Slat Gap"
                value={params.slatGap}
                min={4}
                max={50}
                step={1}
                unit="mm"
                onChange={(slatGap) => onChangeParams({ slatGap })}
              />
              <SliderControl
                label="Min Depth"
                value={params.minDepth}
                min={25}
                max={Math.max(30, params.maxDepth - 20)}
                step={5}
                unit="mm"
                onChange={(minDepth) => onChangeParams({ minDepth })}
              />
              <SliderControl
                label="Max Depth"
                value={params.maxDepth}
                min={Math.min(480, params.minDepth + 20)}
                max={500}
                step={5}
                unit="mm"
                onChange={(maxDepth) => onChangeParams({ maxDepth })}
              />
            </div>
          )}

          {activeTab === 'cnc' && (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-5 gap-y-3 items-end">
                <SliderControl
                  label="Sheet Length"
                  value={params.sheetL}
                  min={1200}
                  max={3660}
                  step={10}
                  unit="mm"
                  onChange={(sheetL) => onChangeParams({ sheetL })}
                />
                <SliderControl
                  label="Sheet Width"
                  value={params.sheetW}
                  min={600}
                  max={2100}
                  step={10}
                  unit="mm"
                  onChange={(sheetW) => onChangeParams({ sheetW })}
                />
                <SliderControl
                  label="Sheet Margin"
                  value={params.sheetMargin}
                  min={5}
                  max={50}
                  step={1}
                  unit="mm"
                  onChange={(sheetMargin) => onChangeParams({ sheetMargin })}
                />
                <SliderControl
                  label="Part Kerf Gap"
                  value={params.partGap}
                  min={6}
                  max={35}
                  step={1}
                  unit="mm"
                  onChange={(partGap) => onChangeParams({ partGap })}
                />
                <SliderControl
                  label="Cleat Depth"
                  value={params.cleatDepth}
                  min={12}
                  max={Math.max(14, Math.min(30, params.minDepth - 10))}
                  step={1}
                  unit="mm"
                  onChange={(cleatDepth) => onChangeParams({ cleatDepth })}
                />
                <div className="flex items-center justify-between gap-2 pb-1">
                  <span className="text-[11px] font-medium text-zinc-600">
                    French Cleats
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={params.useCleats}
                    onClick={() =>
                      onChangeParams({ useCleats: !params.useCleats })
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
                      params.useCleats ? 'bg-zinc-900' : 'bg-zinc-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        params.useCleats ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-100">
                <span className="text-[11px] text-zinc-400 mr-1">
                  Stock Presets:
                </span>
                {SHEET_PRESETS.map((sp) => {
                  const active =
                    params.sheetL === sp.sheetL && params.sheetW === sp.sheetW;
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() =>
                        onChangeParams({
                          sheetL: sp.sheetL,
                          sheetW: sp.sheetW,
                        })
                      }
                      className={`px-2.5 py-1 text-[11px] font-mono tabular-nums rounded transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-zinc-900 text-white'
                          : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                      }`}
                    >
                      {sp.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'view' && (
            <div className="flex flex-wrap items-center justify-between gap-5">
              {/* Material Finishes */}
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] font-medium text-zinc-500">
                  Material
                </span>
                <div className="flex items-center gap-1.5">
                  {(Object.keys(MATERIAL_FINISHES) as MaterialFinishId[]).map(
                    (id) => {
                      const fin = MATERIAL_FINISHES[id];
                      const active = materialId === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onChangeMaterial(id)}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                            active
                              ? 'border-zinc-900 bg-zinc-900 text-white'
                              : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300'
                          }`}
                        >
                          <span
                            className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                            style={{ backgroundColor: fin.baseColor }}
                          />
                          {fin.name}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              {/* Camera Presets */}
              <div className="flex items-center gap-1 p-0.5 bg-zinc-100 rounded-md">
                {CAMERA_OPTIONS.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => onSelectCameraPreset(cam.id)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                      cameraPreset === cam.id
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>

              {/* Exploded Assembly + Display Toggles */}
              <div className="flex items-center gap-4">
                <div className="w-32">
                  <SliderControl
                    label="Exploded View"
                    value={Math.round(explodedFactor * 100)}
                    min={0}
                    max={100}
                    step={1}
                    unit="%"
                    onChange={(pct) => onChangeExploded(pct / 100)}
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleBackingWall}
                    className={`px-2.5 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                      showBackingWall
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    Back Wall
                  </button>
                  <button
                    type="button"
                    onClick={onToggleWireframe}
                    className={`px-2.5 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                      wireframe
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    Wireframe
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
