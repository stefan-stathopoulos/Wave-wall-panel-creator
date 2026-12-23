import JSZip from 'jszip';
import {
  MATERIAL_FINISHES,
  MaterialFinishId,
  SlatSegment,
  WallModelData,
} from './types';

function writeDxfHeaderAndLayers(out: string[]): void {
  out.push('0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n');
  out.push('0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n5\n');
  const layers: [string, number][] = [
    ['SHEET_BOUNDARY', 8],     // Gray: Sheet stock border
    ['CUT_OUTLINE', 7],        // White/Black: Closed outer CNC cut polyline
    ['ENGRAVE_FRONT_SIDE', 3], // Green: Front/top-face engraved slat ID
    ['ENGRAVE_BACK_SIDE', 5],  // Blue: Back/flip-face engraved slat ID
    ['ANNOTATION', 2],         // Yellow: Sheet numbers & notes
  ];
  for (const [name, color] of layers) {
    out.push(`0\nLAYER\n2\n${name}\n70\n0\n62\n${color}\n6\nCONTINUOUS\n`);
  }
  out.push('0\nENDTAB\n0\nENDSEC\n');
  out.push('0\nSECTION\n2\nENTITIES\n');
}

function drawSegmentHorizontal(
  out: string[],
  ox: number,
  oy: number,
  seg: SlatSegment,
  flipWavyUp: boolean
): void {
  const { yLocal, z, backPts, maxZ, code, engraveYs } = seg;

  out.push('0\nPOLYLINE\n8\nCUT_OUTLINE\n66\n1\n70\n1\n');
  if (flipWavyUp) {
    for (let i = 0; i < backPts.length; i++) {
      const [by, bz] = backPts[i];
      out.push(
        `0\nVERTEX\n8\nCUT_OUTLINE\n10\n${(ox + by).toFixed(3)}\n20\n${(oy + bz).toFixed(3)}\n`
      );
    }
    for (let idx = yLocal.length - 1; idx >= 0; idx--) {
      const px = ox + yLocal[idx];
      const py = oy + z[idx];
      out.push(
        `0\nVERTEX\n8\nCUT_OUTLINE\n10\n${px.toFixed(3)}\n20\n${py.toFixed(3)}\n`
      );
    }
  } else {
    const backY = oy + maxZ;
    for (let i = 0; i < backPts.length; i++) {
      const [by, bz] = backPts[i];
      out.push(
        `0\nVERTEX\n8\nCUT_OUTLINE\n10\n${(ox + by).toFixed(3)}\n20\n${(backY - bz).toFixed(3)}\n`
      );
    }
    for (let idx = yLocal.length - 1; idx >= 0; idx--) {
      const px = ox + yLocal[idx];
      const py = backY - z[idx];
      out.push(
        `0\nVERTEX\n8\nCUT_OUTLINE\n10\n${px.toFixed(3)}\n20\n${py.toFixed(3)}\n`
      );
    }
  }
  out.push('0\nSEQEND\n');

  for (const ey of engraveYs) {
    const tx = ox + ey - 18.0;
    const ty = flipWavyUp ? oy + 24.0 : oy + maxZ - 32.0;
    out.push(
      `0\nTEXT\n8\nENGRAVE_FRONT_SIDE\n10\n${tx.toFixed(3)}\n20\n${ty.toFixed(3)}\n40\n9.0\n1\n${code}\n`
    );
    out.push(
      `0\nTEXT\n8\nENGRAVE_BACK_SIDE\n10\n${tx.toFixed(3)}\n20\n${ty.toFixed(3)}\n40\n9.0\n1\n${code}\n`
    );
  }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Generates sequential 2D R12 DXF cutting profiles with dual-side engraved slat IDs.
 */
export function buildProfilesDxf(model: WallModelData): string {
  const out: string[] = [];
  writeDxfHeaderAndLayers(out);
  const rowStep = model.params.maxDepth + 50.0;
  for (let idx = 0; idx < model.segments.length; idx++) {
    drawSegmentHorizontal(out, 0.0, idx * rowStep, model.segments[idx], true);
  }
  out.push('0\nENDSEC\n0\nEOF\n');
  return out.join('');
}

/**
 * Generates master 4-column interlocking sheet nesting layout R12 DXF.
 */
export function buildMasterNestingDxf(model: WallModelData): string {
  const out: string[] = [];
  writeDxfHeaderAndLayers(out);
  const { sheetL, sheetW } = model.params;
  const numSheets = model.sheets.length;
  const cols = 4;

  for (let sIdx = 0; sIdx < numSheets; sIdx++) {
    const sheet = model.sheets[sIdx];
    const sx = (sIdx % cols) * (sheetL + 200.0);
    const sy = Math.floor(sIdx / cols) * (sheetW + 250.0);

    out.push('0\nPOLYLINE\n8\nSHEET_BOUNDARY\n66\n1\n70\n1\n');
    const boundary: [number, number][] = [
      [sx, sy],
      [sx + sheetL, sy],
      [sx + sheetL, sy + sheetW],
      [sx, sy + sheetW],
    ];
    for (const [bx, by] of boundary) {
      out.push(
        `0\nVERTEX\n8\nSHEET_BOUNDARY\n10\n${bx.toFixed(3)}\n20\n${by.toFixed(3)}\n`
      );
    }
    out.push('0\nSEQEND\n');

    const codesStr = sheet.items.map((it) => it.seg.code).join(', ');
    out.push(
      `0\nTEXT\n8\nANNOTATION\n10\n${sx.toFixed(3)}\n20\n${(sy + sheetW + 25.0).toFixed(3)}\n40\n35.0\n1\nSHEET ${pad2(sIdx + 1)}/${pad2(numSheets)} (${Math.round(sheetL)}x${Math.round(sheetW)}mm) | ${codesStr}\n`
    );

    for (const item of sheet.items) {
      drawSegmentHorizontal(
        out,
        sx + item.ox,
        sy + item.oy,
        item.seg,
        item.flipWavyUp
      );
    }
  }

  out.push('0\nENDSEC\n0\nEOF\n');
  return out.join('');
}

/**
 * Generates an individual CNC-ready R12 DXF file for a single nested sheet.
 */
export function buildIndividualSheetDxf(
  model: WallModelData,
  sheetIndex: number
): string {
  const out: string[] = [];
  writeDxfHeaderAndLayers(out);
  const { sheetL, sheetW } = model.params;
  const sheet = model.sheets[sheetIndex];
  if (sheet) {
    out.push('0\nPOLYLINE\n8\nSHEET_BOUNDARY\n66\n1\n70\n1\n');
    const boundary: [number, number][] = [
      [0.0, 0.0],
      [sheetL, 0.0],
      [sheetL, sheetW],
      [0.0, sheetW],
    ];
    for (const [bx, by] of boundary) {
      out.push(
        `0\nVERTEX\n8\nSHEET_BOUNDARY\n10\n${bx.toFixed(3)}\n20\n${by.toFixed(3)}\n`
      );
    }
    out.push('0\nSEQEND\n');

    for (const item of sheet.items) {
      drawSegmentHorizontal(out, item.ox, item.oy, item.seg, item.flipWavyUp);
    }
  }
  out.push('0\nENDSEC\n0\nEOF\n');
  return out.join('');
}

function interp1D(x: number, xs: Float64Array, ys: Float64Array): number {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const span = xs[hi] - xs[lo];
  if (span <= 1e-9) return ys[lo];
  const t = (x - xs[lo]) / span;
  return ys[lo] + t * (ys[hi] - ys[lo]);
}

/**
 * Exact TypeScript port of build_stl().
 * Produces a watertight binary STL of the complete parametric wall and optional French cleat rails.
 */
export function buildBinaryStl(model: WallModelData): ArrayBuffer {
  const {
    nSlats,
    xOffset,
    pitch,
    yVals,
    zGrid,
    cleatYsFull,
    cleatFlat,
    cleatBevel,
    backPtsFull,
    params,
  } = model;
  const { slatThick, wallW, wallH, useCleats, cleatDepth } = params;

  // Build sorted unique allYs merging yVals (rounded to 4 decimals) + backPtsFull Y positions
  const ySet = new Set<number>();
  for (let i = 0; i < yVals.length; i++) {
    ySet.add(Math.round(yVals[i] * 10000) / 10000);
  }
  for (let i = 0; i < backPtsFull.length; i++) {
    ySet.add(Math.round(backPtsFull[i][0] * 10000) / 10000);
  }
  const allYs = Array.from(ySet).sort((a, b) => a - b);

  // Precompute intervals
  const validIntervals: [number, number, number, number][] = [];
  const evalBackZ = (y: number): number => {
    if (!useCleats) return 0.0;
    for (let k = 0; k < cleatYsFull.length; k++) {
      const yb = cleatYsFull[k];
      if (y > yb && y < yb + cleatFlat) {
        return cleatDepth;
      } else if (y >= yb + cleatFlat && y < yb + cleatFlat + cleatBevel) {
        const t = (y - (yb + cleatFlat)) / cleatBevel;
        return cleatDepth * (1.0 - t);
      }
    }
    return 0.0;
  };

  for (let j = 0; j < allYs.length - 1; j++) {
    const ya = allYs[j];
    const yb = allYs[j + 1];
    if (Math.abs(yb - ya) < 1e-6) continue;
    const zba = evalBackZ(ya + 1e-4);
    const zbb = evalBackZ(yb - 1e-4);
    validIntervals.push([j, ya, yb, zba * 1e6]); // We'll store zba/zbb cleanly below
  }

  // Re-store clean typed arrays for intervals
  const mCount = validIntervals.length;
  const intIdx = new Int32Array(mCount);
  const intYa = new Float64Array(mCount);
  const intYb = new Float64Array(mCount);
  const intZba = new Float64Array(mCount);
  const intZbb = new Float64Array(mCount);
  for (let k = 0; k < mCount; k++) {
    const j = validIntervals[k][0];
    const ya = allYs[j];
    const yb = allYs[j + 1];
    intIdx[k] = j;
    intYa[k] = ya;
    intYb[k] = yb;
    intZba[k] = evalBackZ(ya + 1e-4);
    intZbb[k] = evalBackZ(yb - 1e-4);
  }

  // Exact triangle count
  const trisPerSlat =
    4 + mCount * 8 + (useCleats ? cleatYsFull.length * 2 : 0);
  const cleatRailTris = useCleats ? cleatYsFull.length * 12 : 0;
  const totalTriangles = nSlats * trisPerSlat + cleatRailTris;

  const buffer = new ArrayBuffer(84 + totalTriangles * 50);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  const headerStr = `Binary STL - Parametric Wave Wall ${Math.round(wallW)}x${Math.round(wallH)}mm`;
  for (let i = 0; i < Math.min(80, headerStr.length); i++) {
    bytes[i] = headerStr.charCodeAt(i) & 0x7f;
  }
  view.setUint32(80, totalTriangles, true);

  let offset = 84;
  const writeTri = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number
  ) => {
    const v1x = x1 - x0;
    const v1y = y1 - y0;
    const v1z = z1 - z0;
    const v2x = x2 - x0;
    const v2y = y2 - y0;
    const v2z = z2 - z0;
    let nx = v1y * v2z - v1z * v2y;
    let ny = v1z * v2x - v1x * v2z;
    let nz = v1x * v2y - v1y * v2x;
    const len = Math.hypot(nx, ny, nz);
    if (len > 0) {
      nx /= len;
      ny /= len;
      nz /= len;
    }
    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);
    view.setFloat32(offset + 12, x0, true);
    view.setFloat32(offset + 16, y0, true);
    view.setFloat32(offset + 20, z0, true);
    view.setFloat32(offset + 24, x1, true);
    view.setFloat32(offset + 28, y1, true);
    view.setFloat32(offset + 32, z1, true);
    view.setFloat32(offset + 36, x2, true);
    view.setFloat32(offset + 40, y2, true);
    view.setFloat32(offset + 44, z2, true);
    view.setUint16(offset + 48, 0, true);
    offset += 50;
  };

  const writeQuad = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    dx: number,
    dy: number,
    dz: number
  ) => {
    writeTri(ax, ay, az, bx, by, bz, cx, cy, cz);
    writeTri(ax, ay, az, cx, cy, cz, dx, dy, dz);
  };

  const zFrontAll = new Float64Array(allYs.length);

  for (let i = 0; i < nSlats; i++) {
    const x0 = xOffset + i * pitch;
    const x1 = x0 + slatThick;
    const zRow = zGrid[i];

    for (let k = 0; k < allYs.length; k++) {
      zFrontAll[k] = interp1D(allYs[k], yVals, zRow);
    }

    // Bottom cap (y = 0) & Top cap (y = wallH)
    const zStart = zFrontAll[0];
    const zEnd = zFrontAll[allYs.length - 1];
    writeQuad(x0, 0, 0, x1, 0, 0, x1, 0, zStart, x0, 0, zStart);
    writeQuad(x0, wallH, 0, x0, wallH, zEnd, x1, wallH, zEnd, x1, wallH, 0);

    for (let k = 0; k < mCount; k++) {
      const j = intIdx[k];
      const ya = intYa[k];
      const yb = intYb[k];
      const zba = intZba[k];
      const zbb = intZbb[k];
      const zfa = zFrontAll[j];
      const zfb = zFrontAll[j + 1];

      // Back face
      writeQuad(x0, ya, zba, x0, yb, zbb, x1, yb, zbb, x1, ya, zba);
      // Front wavy face
      writeQuad(x0, ya, zfa, x1, ya, zfa, x1, yb, zfb, x0, yb, zfb);
      // Left side face
      writeQuad(x0, ya, zba, x0, ya, zfa, x0, yb, zfb, x0, yb, zbb);
      // Right side face
      writeQuad(x1, ya, zba, x1, yb, zbb, x1, yb, zfb, x1, ya, zfa);
    }

    if (useCleats) {
      for (let c = 0; c < cleatYsFull.length; c++) {
        const yb = cleatYsFull[c];
        writeQuad(x0, yb, 0, x0, yb, cleatDepth, x1, yb, cleatDepth, x1, yb, 0);
      }
    }
  }

  // Wall-mounted French cleat rails
  if (useCleats) {
    for (let c = 0; c < cleatYsFull.length; c++) {
      const yb = cleatYsFull[c];
      const yc0 = yb + 5.0;
      const yc1 = yb + cleatFlat;
      const yc2 = yb + cleatFlat + cleatBevel;

      writeQuad(0, yc0, 0, 0, yc2, 0, wallW, yc2, 0, wallW, yc0, 0);
      writeQuad(0, yc0, 0, wallW, yc0, 0, wallW, yc0, cleatDepth, 0, yc0, cleatDepth);
      writeQuad(0, yc0, cleatDepth, wallW, yc0, cleatDepth, wallW, yc1, cleatDepth, 0, yc1, cleatDepth);
      writeQuad(0, yc1, cleatDepth, wallW, yc1, cleatDepth, wallW, yc2, 0, 0, yc2, 0);
      writeQuad(0, yc0, 0, 0, yc0, cleatDepth, 0, yc1, cleatDepth, 0, yc2, 0);
      writeQuad(wallW, yc0, 0, wallW, yc2, 0, wallW, yc1, cleatDepth, wallW, yc0, cleatDepth);
    }
  }

  return buffer;
}

/**
 * Generates README_Specs.txt matching the Python script's fabrication summary.
 */
export function buildReadmeSpecs(
  model: WallModelData,
  materialId: MaterialFinishId
): string {
  const { params, actualW, nSlats, nSplits, pitch, cleatYsFull, stats } = model;
  const material = MATERIAL_FINISHES[materialId];
  const estWeightKg = stats.totalVolumeM3 * material.densityKgM3;

  return [
    `PARAMETRIC WAVE WALL (${Math.round(params.wallW)} x ${Math.round(params.wallH)} mm) - FABRICATION SUMMARY`,
    '===================================================================',
    `Target Wall Footprint : ${params.wallW.toFixed(0)} mm (W) x ${params.wallH.toFixed(0)} mm (H)`,
    `Wave Lake Area        : ${params.areaW.toFixed(0)} mm (W) x ${params.areaH.toFixed(0)} mm (H)`,
    `Actual Slat Span      : ${actualW.toFixed(0)} mm (${nSlats} columns, ${nSplits} piece(s) per column)`,
    `Total Cut Parts       : ${stats.totalParts} segments (${model.segH.toFixed(1)} mm segment length)`,
    `Slat Thickness / Gap  : ${params.slatThick.toFixed(0)} mm / ${params.slatGap.toFixed(0)} mm (Pitch: ${pitch.toFixed(0)} mm)`,
    `Relief Depth Range    : ${params.minDepth.toFixed(0)} mm min to ${params.maxDepth.toFixed(0)} mm max`,
    `Wave Center Points    : ${params.wavePoints.length} active source(s)${
      params.wavePoints.length > 0
        ? '\n' +
          params.wavePoints
            .map(
              (wp, i) =>
                `  P${i + 1}: X=${Math.round(wp.x)}mm, Y=${Math.round(wp.y)}mm | Int=${wp.intensity.toFixed(2)} | WL=${Math.round(wp.wavelength)}mm | Falloff=${Math.round(wp.falloff)}mm | Phase=${wp.phase.toFixed(2)}`
            )
            .join('\n')
        : ''
    }`,
    `Sheet Stock Size      : ${params.sheetL.toFixed(0)} mm x ${params.sheetW.toFixed(0)} mm (${stats.numSheets} sheets required)`,
    `Sheet Margin / Gap    : ${params.sheetMargin.toFixed(0)} mm margin / ${params.partGap.toFixed(0)} mm kerf gap`,
    `Average Sheet Yield   : ${stats.averageUtilizationPct.toFixed(1)}% (${stats.totalProfileAreaM2.toFixed(2)} m² cut area)`,
    `Total CNC Cut Length  : ${stats.totalCutLengthM.toFixed(1)} m`,
    `Reference Material    : ${material.name} (${material.densityKgM3} kg/m³ · Est. ${estWeightKg.toFixed(0)} kg net)`,
    `French Cleat Pockets  : ${
      params.useCleats
        ? `Enabled (${Math.round(params.cleatDepth)} mm deep, 45° bevel, ${cleatYsFull.length} horizontal rail(s) at Y = ${cleatYsFull.map((y) => Math.round(y) + 'mm').join(', ')})`
        : 'Disabled'
    }`,
    '',
    'DXF LAYER MAP (UNITS: MILLIMETERS / $INSUNITS = 4)',
    '-------------------------------------------------------------------',
    '  SHEET_BOUNDARY      (ACI 8 / Gray)   : Raw CNC sheet stock perimeter',
    '  CUT_OUTLINE         (ACI 7 / White)  : Closed outer CNC profile cut polyline',
    '  ENGRAVE_FRONT_SIDE  (ACI 3 / Green)  : Front/top-face engraved slat ID',
    '  ENGRAVE_BACK_SIDE   (ACI 5 / Blue)   : Back/flip-face engraved slat ID',
    '  ANNOTATION          (ACI 2 / Yellow) : Sheet indices & part manifests',
    '',
  ].join('\n');
}

/**
 * Bundles STL, Sequential Profiles DXF, Master Nesting Layout DXF,
 * all Individual Sheet DXFs, and README_Specs.txt into a ZIP archive.
 */
export async function buildFullZipPackage(
  model: WallModelData,
  materialId: MaterialFinishId
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const wInt = Math.round(model.params.wallW);
  const hInt = Math.round(model.params.wallH);
  const slInt = Math.round(model.params.sheetL);
  const swInt = Math.round(model.params.sheetW);
  const numSheets = model.sheets.length;

  const stlName = `parametric_wave_wall_${wInt}x${hInt}mm.stl`;
  const profName = `parametric_wave_profiles_${wInt}x${hInt}mm_${model.segments.length}pcs.dxf`;
  const masterNestName = `nesting_layout_${slInt}x${swInt}mm_${numSheets}_sheets.dxf`;

  zip.file(stlName, buildBinaryStl(model));
  zip.file(profName, buildProfilesDxf(model));
  zip.file(masterNestName, buildMasterNestingDxf(model));
  zip.file('README_Specs.txt', buildReadmeSpecs(model, materialId));

  const folder = zip.folder('individual_sheets_dxf');
  if (folder) {
    for (let sIdx = 0; sIdx < numSheets; sIdx++) {
      const fname = `sheet_${pad2(sIdx + 1)}_of_${pad2(numSheets)}_${slInt}x${swInt}mm.dxf`;
      folder.file(fname, buildIndividualSheetDxf(model, sIdx));
    }
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    blob,
    filename: `parametric_wave_wall_${wInt}x${hInt}mm_package.zip`,
  };
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
