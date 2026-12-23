export interface WaveSource {
  id: string;
  x: number;           // X coordinate relative to panel center (mm)
  y: number;           // Y coordinate relative to panel center (mm), +Y is up
  intensity: number;   // Wave amplitude weight (0.0 to 5.0)
  wavelength: number;  // Distance between concentric crests (mm)
  falloff: number;     // Exponential decay radius (mm)
  phase: number;       // Phase shift in cycles (0.0 to 1.0)
}

export interface WallParams {
  wallW: number;        // Panel width in mm
  wallH: number;        // Panel height in mm
  areaW: number;        // Surrounding lake / wave area width in mm (>= wallW)
  areaH: number;        // Surrounding lake / wave area height in mm (>= wallH)
  slatThick: number;    // Slat thickness in mm
  slatGap: number;      // Gap between slats in mm
  minDepth: number;     // Minimum relief protrusion depth in mm
  maxDepth: number;     // Maximum relief protrusion depth in mm
  sheetL: number;       // CNC sheet stock length in mm
  sheetW: number;       // CNC sheet stock width in mm
  sheetMargin: number;  // Perimeter margin on sheet in mm
  partGap: number;      // Gap / kerf clearance between nested parts in mm
  useCleats: boolean;   // Include rear French cleat pockets & rails
  cleatDepth: number;   // French cleat pocket depth in mm
  wavePoints: WaveSource[]; // Decaying concentric ripple centers
}

export interface SavedPresetRecord {
  id: string;
  name: string;
  savedAt: string;      // ISO timestamp
  params: WallParams;
}

export type MaterialFinishId = 'birch' | 'oak' | 'walnut' | 'charcoal';

export interface MaterialFinish {
  id: MaterialFinishId;
  name: string;
  subtitle: string;
  baseColor: string;
  grainColor: string;
  edgeColor: string;
  cleatColor: string;
  roughness: number;
  densityKgM3: number;
}

export const MATERIAL_FINISHES: Record<MaterialFinishId, MaterialFinish> = {
  birch: {
    id: 'birch',
    name: 'Baltic Birch',
    subtitle: '18mm Multi-Ply Veneer',
    baseColor: '#DFC7A7',
    grainColor: '#BE9B6E',
    edgeColor: '#C8A97E',
    cleatColor: '#A88962',
    roughness: 0.62,
    densityKgM3: 680,
  },
  oak: {
    id: 'oak',
    name: 'White Oak',
    subtitle: 'Quarter-Sawn Architectural Timber',
    baseColor: '#C7A274',
    grainColor: '#9A7245',
    edgeColor: '#B28A5B',
    cleatColor: '#8B6840',
    roughness: 0.56,
    densityKgM3: 740,
  },
  walnut: {
    id: 'walnut',
    name: 'American Walnut',
    subtitle: 'Oiled Dark Hardwood',
    baseColor: '#6D4B37',
    grainColor: '#472D1E',
    edgeColor: '#5B3D2B',
    cleatColor: '#8A7E72',
    roughness: 0.48,
    densityKgM3: 640,
  },
  charcoal: {
    id: 'charcoal',
    name: 'Valchromat Black',
    subtitle: 'Through-Dyed Architectural MDF',
    baseColor: '#36373B',
    grainColor: '#25262A',
    edgeColor: '#2E2F33',
    cleatColor: '#9E9B95',
    roughness: 0.72,
    densityKgM3: 780,
  },
};

export const DEFAULT_WAVE_POINTS: WaveSource[] = [
  {
    id: 'wp-1',
    x: -1750,
    y: 420,
    intensity: 2.2,
    wavelength: 950,
    falloff: 2900,
    phase: 0.0,
  },
  {
    id: 'wp-2',
    x: 1350,
    y: -680,
    intensity: 1.8,
    wavelength: 1180,
    falloff: 3200,
    phase: 0.25,
  },
  {
    id: 'wp-3',
    x: 120,
    y: 1650,
    intensity: 1.4,
    wavelength: 820,
    falloff: 2400,
    phase: 0.5,
  },
];

export const DEFAULT_WALL_PARAMS: WallParams = {
  wallW: 5000,
  wallH: 2400,
  areaW: 8000,
  areaH: 4500,
  slatThick: 18,
  slatGap: 12,
  minDepth: 50,
  maxDepth: 250,
  sheetL: 2440,
  sheetW: 1220,
  sheetMargin: 15,
  partGap: 14,
  useCleats: true,
  cleatDepth: 18,
  wavePoints: DEFAULT_WAVE_POINTS,
};

export interface SheetPreset {
  id: string;
  label: string;
  sheetL: number;
  sheetW: number;
}

export const SHEET_PRESETS: SheetPreset[] = [
  { id: '8x4', label: '2440 × 1220 mm (8×4 ft)', sheetL: 2440, sheetW: 1220 },
  { id: '10x4', label: '3050 × 1220 mm (10×4 ft)', sheetL: 3050, sheetW: 1220 },
  { id: 'euro', label: '2500 × 1250 mm (Euro Birch)', sheetL: 2500, sheetW: 1250 },
  { id: 'metric', label: '2400 × 1200 mm (Metric)', sheetL: 2400, sheetW: 1200 },
];

export type Point2D = [number, number];

export interface SlatSegment {
  index: number;
  slat: number;          // 1-based column index
  part: number;          // 1-based vertical split part index
  code: string;          // SLAT-001 or SLAT-001-P1
  yLocal: Float64Array;  // Local length coordinates along slat
  z: Float64Array;       // Front wave relief depth along yLocal
  minZ: number;
  maxZ: number;
  areaMm2: number;       // Exact 2D cut profile area
  perimeterMm: number;   // Exact 2D cut perimeter
  backPts: Point2D[];    // Back edge vertices with French cleat pockets
  engraveYs: number[];   // Y coordinates for front/back engraved IDs
}

export interface NestedSheetItem {
  seg: SlatSegment;
  ox: number;            // X placement origin on sheet (mm)
  oy: number;            // Y placement origin on sheet (mm)
  flipWavyUp: boolean;   // True = wavy front faces +Y, False = interlocked flip
  oversized?: boolean;
}

export interface NestedSheet {
  sheetIndex: number;    // 0-based
  items: NestedSheetItem[];
  usedAreaMm2: number;
  utilizationPct: number;
}

export interface WallModelStats {
  totalParts: number;
  numSheets: number;
  averageUtilizationPct: number;
  totalProfileAreaM2: number;
  totalVolumeM3: number;
  totalCutLengthM: number;
  estimatedTriangles: number;
}

export interface WallModelData {
  params: WallParams;
  pitch: number;
  nSlats: number;
  actualW: number;
  xOffset: number;
  usableSheetL: number;
  nSplits: number;
  segH: number;
  ptsPerSeg: number;
  ySegLocal: Float64Array;
  yVals: Float64Array;
  zGrid: Float64Array[]; // zGrid[slatIdx][yIdx]
  rawMinInPanel: number;
  rawMaxInPanel: number;
  cleatFlat: number;
  cleatBevel: number;
  localCleatYs: number[];
  localEngraveYs: number[];
  cleatYsFull: number[];
  backPtsFull: Point2D[];
  segments: SlatSegment[];
  sheets: NestedSheet[];
  hasOversizedWarning: boolean;
  stats: WallModelStats;
}

export type WorkspaceTab = 'wavefield' | '3d' | 'nesting' | 'profiles' | 'specs';
export type CameraPreset = 'perspective' | 'front' | 'side' | 'rear' | 'top';
