import {
  DEFAULT_WALL_PARAMS,
  DEFAULT_WAVE_POINTS,
  SavedPresetRecord,
  WallParams,
  WaveSource,
} from './types';

export const ACTIVE_PARAMS_STORAGE_KEY = 'wavewall_studio_params_v2';
export const SAVED_PRESETS_STORAGE_KEY = 'wavewall_studio_saved_presets_v1';

function toFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeWavePoint(raw: unknown, idx: number): WaveSource | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id =
    typeof obj.id === 'string' && obj.id.trim().length > 0
      ? obj.id
      : `wp-${Date.now()}-${idx}`;
  return {
    id,
    x: toFiniteNumber(obj.x, 0),
    y: toFiniteNumber(obj.y, 0),
    intensity: Math.max(0, Math.min(5, toFiniteNumber(obj.intensity, 1.5))),
    wavelength: Math.max(80, Math.min(4000, toFiniteNumber(obj.wavelength, 950))),
    falloff: Math.max(120, Math.min(12000, toFiniteNumber(obj.falloff, 2800))),
    phase: ((toFiniteNumber(obj.phase, 0) % 1) + 1) % 1,
  };
}

/**
 * Safely migrates and sanitizes any raw parameter object (from localStorage or JSON import).
 */
export function normalizeWallParams(raw: unknown): WallParams {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_WALL_PARAMS,
      wavePoints: DEFAULT_WAVE_POINTS.map((wp) => ({ ...wp })),
    };
  }
  const obj = raw as Record<string, unknown>;
  const wallW = Math.max(400, Math.min(15000, toFiniteNumber(obj.wallW, DEFAULT_WALL_PARAMS.wallW)));
  const wallH = Math.max(400, Math.min(8000, toFiniteNumber(obj.wallH, DEFAULT_WALL_PARAMS.wallH)));
  const areaW = Math.max(wallW, Math.min(25000, toFiniteNumber(obj.areaW, Math.max(wallW * 1.6, DEFAULT_WALL_PARAMS.areaW))));
  const areaH = Math.max(wallH, Math.min(16000, toFiniteNumber(obj.areaH, Math.max(wallH * 1.8, DEFAULT_WALL_PARAMS.areaH))));
  const minDepth = Math.max(15, Math.min(300, toFiniteNumber(obj.minDepth, DEFAULT_WALL_PARAMS.minDepth)));
  const maxDepth = Math.max(minDepth + 10, Math.min(600, toFiniteNumber(obj.maxDepth, DEFAULT_WALL_PARAMS.maxDepth)));

  let wavePoints: WaveSource[];
  if (Array.isArray(obj.wavePoints)) {
    wavePoints = obj.wavePoints
      .map((p, i) => normalizeWavePoint(p, i))
      .filter((p): p is WaveSource => p !== null);
  } else {
    wavePoints = DEFAULT_WAVE_POINTS.map((wp) => ({ ...wp }));
  }

  return {
    wallW,
    wallH,
    areaW,
    areaH,
    slatThick: Math.max(6, Math.min(60, toFiniteNumber(obj.slatThick, DEFAULT_WALL_PARAMS.slatThick))),
    slatGap: Math.max(2, Math.min(80, toFiniteNumber(obj.slatGap, DEFAULT_WALL_PARAMS.slatGap))),
    minDepth,
    maxDepth,
    sheetL: Math.max(600, Math.min(4500, toFiniteNumber(obj.sheetL, DEFAULT_WALL_PARAMS.sheetL))),
    sheetW: Math.max(400, Math.min(2500, toFiniteNumber(obj.sheetW, DEFAULT_WALL_PARAMS.sheetW))),
    sheetMargin: Math.max(5, Math.min(80, toFiniteNumber(obj.sheetMargin, DEFAULT_WALL_PARAMS.sheetMargin))),
    partGap: Math.max(4, Math.min(60, toFiniteNumber(obj.partGap, DEFAULT_WALL_PARAMS.partGap))),
    useCleats: typeof obj.useCleats === 'boolean' ? obj.useCleats : DEFAULT_WALL_PARAMS.useCleats,
    cleatDepth: Math.max(10, Math.min(Math.max(12, minDepth - 10), toFiniteNumber(obj.cleatDepth, DEFAULT_WALL_PARAMS.cleatDepth))),
    wavePoints,
  };
}

export function loadActiveParams(): WallParams {
  try {
    const rawV2 = localStorage.getItem(ACTIVE_PARAMS_STORAGE_KEY);
    if (rawV2) return normalizeWallParams(JSON.parse(rawV2));
    // Migrate seamlessly from v1 if present
    const rawV1 = localStorage.getItem('wavewall_studio_params_v1');
    if (rawV1) return normalizeWallParams(JSON.parse(rawV1));
  } catch {
    // Ignore parse/storage errors
  }
  return normalizeWallParams(DEFAULT_WALL_PARAMS);
}

export function saveActiveParams(params: WallParams): void {
  try {
    localStorage.setItem(ACTIVE_PARAMS_STORAGE_KEY, JSON.stringify(params));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedPresets(): SavedPresetRecord[] {
  try {
    const raw = localStorage.getItem(SAVED_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        id: typeof item.id === 'string' ? item.id : `preset-${idx}`,
        name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : 'Untitled Preset',
        savedAt: typeof item.savedAt === 'string' ? item.savedAt : new Date().toISOString(),
        params: normalizeWallParams(item.params),
      }));
  } catch {
    return [];
  }
}

export function persistSavedPresets(presets: SavedPresetRecord[]): void {
  try {
    localStorage.setItem(SAVED_PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors
  }
}

export function createPresetRecord(name: string, params: WallParams): SavedPresetRecord {
  return {
    id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || `Saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    savedAt: new Date().toISOString(),
    params: normalizeWallParams(params),
  };
}

export function exportParamsToJson(params: WallParams, label?: string): void {
  const payload = {
    format: 'wavewall-studio-params',
    version: 2,
    name: label?.trim() || undefined,
    exportedAt: new Date().toISOString(),
    params,
  };
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const slug = (label?.trim() || `wavewall_${Math.round(params.wallW)}x${Math.round(params.wallH)}mm`)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug || 'wavewall_params'}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function parseImportedParamsJson(text: string): {
  params: WallParams | null;
  name?: string;
  error?: string;
} {
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') {
      return { params: null, error: 'JSON file does not contain a valid parameter object.' };
    }
    const obj = parsed as Record<string, unknown>;
    const rawParams = obj.params && typeof obj.params === 'object' ? obj.params : obj;
    const pObj = rawParams as Record<string, unknown>;
    if (
      typeof pObj.wallW !== 'number' &&
      typeof pObj.wallH !== 'number' &&
      !Array.isArray(pObj.wavePoints)
    ) {
      return {
        params: null,
        error: 'Unrecognized file format. Expected WaveWall Studio parameters JSON.',
      };
    }
    return {
      params: normalizeWallParams(rawParams),
      name: typeof obj.name === 'string' ? obj.name : undefined,
    };
  } catch {
    return { params: null, error: 'Could not parse JSON file.' };
  }
}
