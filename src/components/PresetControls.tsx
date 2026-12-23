import React, { useEffect, useRef, useState } from 'react';
import { Download, FolderOpen, Save, Trash2, Upload, X } from 'lucide-react';
import { SavedPresetRecord, WallParams } from '../cad/types';
import { exportParamsToJson, parseImportedParamsJson } from '../cad/presetStorage';

interface PresetControlsProps {
  params: WallParams;
  savedPresets: SavedPresetRecord[];
  onSavePreset: (name: string) => void;
  onLoadPreset: (preset: SavedPresetRecord) => void;
  onDeletePreset: (id: string) => void;
  onImportParams: (params: WallParams, label?: string) => void;
  placement?: 'up' | 'down';
  align?: 'left' | 'right';
}

export const PresetControls: React.FC<PresetControlsProps> = ({
  params,
  savedPresets,
  onSavePreset,
  onLoadPreset,
  onDeletePreset,
  onImportParams,
  placement = 'down',
  align = 'right',
}) => {
  const [openMenu, setOpenMenu] = useState<'save' | 'load' | null>(null);
  const [presetName, setPresetName] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [openMenu]);

  const showNotice = (text: string, isError = false) => {
    setFeedback({ text, isError });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 2400);
  };

  const handleConfirmSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    const finalName =
      trimmed ||
      `Wave ${Math.round(params.wallW)}×${Math.round(params.wallH)} (${params.wavePoints.length}pt)`;
    onSavePreset(finalName);
    setPresetName('');
    setOpenMenu(null);
    showNotice(`Saved "${finalName}"`);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = parseImportedParamsJson(text);
      if (result.error || !result.params) {
        showNotice(result.error || 'Invalid JSON file.', true);
        return;
      }
      onImportParams(result.params, result.name);
      setOpenMenu(null);
      showNotice(`Loaded ${file.name}`);
    } catch {
      showNotice('Could not read file.', true);
    }
  };

  const popoverPosClass = `${
    placement === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
  } ${align === 'right' ? 'right-0' : 'left-0'}`;

  return (
    <div ref={containerRef} className="relative flex items-center gap-1.5 shrink-0">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Import parameters JSON file"
      />

      {feedback && (
        <span
          className={`text-[11px] font-medium whitespace-nowrap mr-1 ${
            feedback.isError ? 'text-red-700' : 'text-emerald-700'
          }`}
        >
          {feedback.text}
        </span>
      )}

      <button
        type="button"
        onClick={() => setOpenMenu((m) => (m === 'save' ? null : 'save'))}
        className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
          openMenu === 'save'
            ? 'border-zinc-900 bg-zinc-900 text-white'
            : 'border-zinc-200 bg-white text-zinc-700 hover:text-zinc-900 hover:border-zinc-300'
        }`}
      >
        <Save className="w-3 h-3" />
        Save
      </button>

      <button
        type="button"
        onClick={() => setOpenMenu((m) => (m === 'load' ? null : 'load'))}
        className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
          openMenu === 'load'
            ? 'border-zinc-900 bg-zinc-900 text-white'
            : 'border-zinc-200 bg-white text-zinc-700 hover:text-zinc-900 hover:border-zinc-300'
        }`}
      >
        <FolderOpen className="w-3 h-3" />
        Load{savedPresets.length > 0 ? ` (${savedPresets.length})` : ''}
      </button>

      {openMenu === 'save' && (
        <div
          className={`absolute ${popoverPosClass} z-40 w-72 bg-white border border-zinc-200 rounded-lg shadow-lg p-3.5 flex flex-col gap-3`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-900">
              Save Parameters
            </span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              aria-label="Close save dialog"
              className="p-0.5 text-zinc-400 hover:text-zinc-800 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <form onSubmit={handleConfirmSave} className="flex flex-col gap-2">
            <input
              type="text"
              autoFocus
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder={`Name (e.g. Atrium Ripples)`}
              className="w-full px-2.5 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-md text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-amber-600 focus:bg-white"
            />
            <button
              type="submit"
              className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-md transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              Save to Browser
            </button>
          </form>
          <div className="pt-2 border-t border-zinc-100">
            <button
              type="button"
              onClick={() => {
                exportParamsToJson(params, presetName);
                setOpenMenu(null);
                showNotice('Exported JSON');
              }}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-md transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download JSON File
            </button>
          </div>
        </div>
      )}

      {openMenu === 'load' && (
        <div
          className={`absolute ${popoverPosClass} z-40 w-80 bg-white border border-zinc-200 rounded-lg shadow-lg p-3.5 flex flex-col gap-2.5`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-900">
              Load Saved Parameters
            </span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              aria-label="Close load dialog"
              className="p-0.5 text-zinc-400 hover:text-zinc-800 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {savedPresets.length === 0 ? (
            <p className="text-xs text-zinc-500 py-3 text-center bg-zinc-50 rounded-md border border-dashed border-zinc-200">
              No browser-saved presets yet. Use Save to store your current settings.
            </p>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-zinc-100 border border-zinc-100 rounded-md">
              {savedPresets.map((preset) => (
                <div
                  key={preset.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 hover:bg-zinc-50"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onLoadPreset(preset);
                      setOpenMenu(null);
                      showNotice(`Loaded "${preset.name}"`);
                    }}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="text-xs font-medium text-zinc-900 truncate">
                      {preset.name}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-zinc-500">
                      {Math.round(preset.params.wallW)}×{Math.round(preset.params.wallH)} mm ·{' '}
                      {preset.params.wavePoints.length} pt(s) ·{' '}
                      {new Date(preset.savedAt).toLocaleDateString()}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePreset(preset.id)}
                    aria-label={`Delete preset ${preset.name}`}
                    className="p-1 text-zinc-400 hover:text-red-600 rounded hover:bg-red-50 transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-zinc-100 flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-md transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Import JSON File
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
