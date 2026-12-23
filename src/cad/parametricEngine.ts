import {
  NestedSheet,
  NestedSheetItem,
  Point2D,
  SlatSegment,
  WallModelData,
  WallParams,
  WaveSource,
} from './types';

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

const TWO_PI = 2.0 * Math.PI;

/**
 * Evaluates the summed decaying concentric ripple field at (xMm, yMm)
 * where coordinates are relative to the center of the panel (0, 0) and +Y is up.
 */
export function evaluateWaveFieldAt(
  xMm: number,
  yMm: number,
  wavePoints: WaveSource[]
): number {
  if (wavePoints.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < wavePoints.length; i++) {
    const wp = wavePoints[i];
    if (wp.intensity === 0) continue;
    const dx = xMm - wp.x;
    const dy = yMm - wp.y;
    const dist = Math.hypot(dx, dy);
    const wavelength = Math.max(80, wp.wavelength);
    const falloff = Math.max(120, wp.falloff);
    const env = Math.exp(-dist / falloff);
    total += wp.intensity * Math.cos((TWO_PI * dist) / wavelength + wp.phase * TWO_PI) * env;
  }
  return total;
}

/**
 * Exact port of get_back_edge_points().
 * Returns ordered (y_local, z_back) vertices along a slat segment's back edge
 * including 45-degree beveled French cleat receiver notches.
 */
export function getBackEdgePoints(
  segLen: number,
  cleatYs: number[],
  cleatDepth: number,
  cleatFlat: number,
  cleatBevel: number
): Point2D[] {
  const pts: Point2D[] = [[0.0, 0.0]];
  for (const yb of cleatYs) {
    const topY = yb + cleatFlat + cleatBevel;
    if (yb > 10.0 && topY < segLen - 10.0) {
      pts.push([yb, 0.0]);
      pts.push([yb, cleatDepth]);
      pts.push([yb + cleatFlat, cleatDepth]);
      pts.push([topY, 0.0]);
    }
  }
  pts.push([segLen, 0.0]);
  return pts;
}

function linspace(start: number, end: number, count: number): Float64Array {
  const arr = new Float64Array(count);
  if (count <= 1) {
    arr[0] = start;
    return arr;
  }
  const step = (end - start) / (count - 1);
  for (let i = 0; i < count; i++) {
    arr[i] = i === count - 1 ? end : start + i * step;
  }
  return arr;
}

function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

function computeSegmentAreaAndPerimeter(
  yLocal: Float64Array,
  z: Float64Array,
  backPts: Point2D[]
): { areaMm2: number; perimeterMm: number } {
  let frontArea = 0;
  let frontPerim = 0;
  for (let i = 0; i < yLocal.length - 1; i++) {
    const dy = yLocal[i + 1] - yLocal[i];
    const dz = z[i + 1] - z[i];
    frontArea += 0.5 * (z[i] + z[i + 1]) * dy;
    frontPerim += Math.hypot(dy, dz);
  }

  let backCutArea = 0;
  let backPerim = 0;
  for (let i = 0; i < backPts.length - 1; i++) {
    const [y0, z0] = backPts[i];
    const [y1, z1] = backPts[i + 1];
    const dy = y1 - y0;
    const dz = z1 - z0;
    backCutArea += 0.5 * (z0 + z1) * dy;
    backPerim += Math.hypot(dy, dz);
  }

  const endCapStart = Math.abs(z[0] - backPts[0][1]);
  const endCapEnd = Math.abs(z[z.length - 1] - backPts[backPts.length - 1][1]);

  return {
    areaMm2: Math.max(0, frontArea - backCutArea),
    perimeterMm: frontPerim + backPerim + endCapStart + endCapEnd,
  };
}

/**
 * Exact port of pack_segments_into_sheets() using alternating wave-to-wave interlocking nesting.
 */
export function packSegmentsIntoSheets(
  segments: SlatSegment[],
  sheetL: number,
  sheetW: number,
  margin: number,
  partGap: number
): { sheets: NestedSheet[]; hasOversizedWarning: boolean } {
  const sheets: NestedSheet[] = [];
  const remaining = [...segments];
  const usableY0 = margin;
  const usableY1 = sheetW - margin;
  const usableSpanY = usableY1 - usableY0;
  const sheetArea = Math.max(1, sheetL * sheetW);
  let hasOversizedWarning = false;

  while (remaining.length > 0) {
    const sheetItems: NestedSheetItem[] = [];
    let prevTopProfile: Float64Array | null = null;
    let prevUp = true;

    let idx = 0;
    while (idx < remaining.length) {
      const seg = remaining[idx];
      const z = seg.z;
      const maxZ = seg.maxZ;
      const segLen = seg.yLocal[seg.yLocal.length - 1];
      const usableX0 = Math.max(margin, (sheetL - segLen) / 2.0);

      if (prevTopProfile === null) {
        const oy = usableY0;
        const topProf = new Float64Array(z.length);
        let maxTop = -Infinity;
        for (let k = 0; k < z.length; k++) {
          const val = oy + z[k];
          topProf[k] = val;
          if (val > maxTop) maxTop = val;
        }
        if (maxTop <= usableY1 || maxZ > usableSpanY) {
          const oversized = maxTop > usableY1;
          if (oversized) hasOversizedWarning = true;
          sheetItems.push({ seg, ox: usableX0, oy, flipWavyUp: true, oversized });
          prevTopProfile = topProf;
          prevUp = true;
          remaining.splice(idx, 1);
          if (oversized) break;
          continue;
        }
        idx += 1;
      } else {
        if (prevUp) {
          let maxSum = -Infinity;
          for (let k = 0; k < z.length; k++) {
            const sum = prevTopProfile[k] + z[k];
            if (sum > maxSum) maxSum = sum;
          }
          const reqBackY = maxSum + partGap;
          const oy = reqBackY - maxZ;
          if (reqBackY <= usableY1) {
            sheetItems.push({ seg, ox: usableX0, oy, flipWavyUp: false });
            const flatProf = new Float64Array(z.length);
            flatProf.fill(reqBackY);
            prevTopProfile = flatProf;
            prevUp = false;
            remaining.splice(idx, 1);
            continue;
          }
          idx += 1;
        } else {
          let maxPrev = -Infinity;
          for (let k = 0; k < prevTopProfile.length; k++) {
            if (prevTopProfile[k] > maxPrev) maxPrev = prevTopProfile[k];
          }
          const oy = maxPrev + partGap;
          const topProf = new Float64Array(z.length);
          let maxTop = -Infinity;
          for (let k = 0; k < z.length; k++) {
            const val = oy + z[k];
            topProf[k] = val;
            if (val > maxTop) maxTop = val;
          }
          if (maxTop <= usableY1) {
            sheetItems.push({ seg, ox: usableX0, oy, flipWavyUp: true });
            prevTopProfile = topProf;
            prevUp = true;
            remaining.splice(idx, 1);
            continue;
          }
          idx += 1;
        }
      }
    }

    if (sheetItems.length === 0 && remaining.length > 0) {
      const seg = remaining.shift()!;
      const segLen = seg.yLocal[seg.yLocal.length - 1];
      const usableX0 = Math.max(margin, (sheetL - segLen) / 2.0);
      hasOversizedWarning = true;
      sheetItems.push({ seg, ox: usableX0, oy: usableY0, flipWavyUp: true, oversized: true });
    }

    let usedAreaMm2 = 0;
    for (const item of sheetItems) {
      usedAreaMm2 += item.seg.areaMm2;
    }

    sheets.push({
      sheetIndex: sheets.length,
      items: sheetItems,
      usedAreaMm2,
      utilizationPct: Math.min(100, (usedAreaMm2 / sheetArea) * 100),
    });
  }

  return { sheets, hasOversizedWarning };
}

/**
 * Evaluates the complete parametric wall model from WallParams using the
 * user-authored decaying concentric ripple sources, normalized strictly inside the panel.
 */
export function computeWallModel(rawParams: WallParams): WallModelData {
  const wallW = Math.max(400, Math.min(15000, rawParams.wallW));
  const wallH = Math.max(400, Math.min(8000, rawParams.wallH));
  const areaW = Math.max(wallW, Math.min(25000, rawParams.areaW));
  const areaH = Math.max(wallH, Math.min(16000, rawParams.areaH));
  const slatThick = Math.max(6, Math.min(60, rawParams.slatThick));
  const slatGap = Math.max(2, Math.min(80, rawParams.slatGap));
  const minDepth = Math.max(15, Math.min(300, rawParams.minDepth));
  const maxDepth = Math.max(minDepth + 10, Math.min(600, rawParams.maxDepth));
  const sheetL = Math.max(600, Math.min(4500, rawParams.sheetL));
  const sheetW = Math.max(400, Math.min(2500, rawParams.sheetW));
  const sheetMargin = Math.max(5, Math.min(80, rawParams.sheetMargin));
  const partGap = Math.max(4, Math.min(60, rawParams.partGap));
  const cleatDepth = Math.max(10, Math.min(Math.max(12, minDepth - 10), rawParams.cleatDepth));
  const useCleats = rawParams.useCleats;
  const wavePoints = rawParams.wavePoints;

  const params: WallParams = {
    wallW,
    wallH,
    areaW,
    areaH,
    slatThick,
    slatGap,
    minDepth,
    maxDepth,
    sheetL,
    sheetW,
    sheetMargin,
    partGap,
    useCleats,
    cleatDepth,
    wavePoints,
  };

  const pitch = slatThick + slatGap;
  const nSlats = Math.max(1, Math.floor((wallW + slatGap) / pitch));
  const actualW = nSlats * slatThick + (nSlats - 1) * slatGap;
  const xOffset = (wallW - actualW) / 2.0;

  const usableSheetL = Math.max(200, sheetL - 2.0 * sheetMargin);
  const nSplits = Math.max(1, Math.ceil(wallH / usableSheetL));
  const segH = wallH / nSplits;

  const ptsPerSeg = Math.max(61, Math.round(segH / 10.0) + 1);
  const ySegLocal = linspace(0.0, segH, ptsPerSeg);

  const totalYCount = nSplits * (ptsPerSeg - 1) + 1;
  const yVals = new Float64Array(totalYCount);
  for (let s = 0; s < nSplits; s++) {
    const offset = s * (ptsPerSeg - 1);
    const limit = s === nSplits - 1 ? ptsPerSeg : ptsPerSeg - 1;
    for (let k = 0; k < limit; k++) {
      yVals[offset + k] = ySegLocal[k] + s * segH;
    }
  }

  // Evaluate decaying concentric ripple field centered on the panel (0, 0)
  const rawGrid: Float64Array[] = new Array(nSlats);
  let rawMin = Infinity;
  let rawMax = -Infinity;
  const halfW = wallW * 0.5;
  const halfH = wallH * 0.5;

  for (let i = 0; i < nSlats; i++) {
    const xCentered = xOffset + i * pitch + slatThick * 0.5 - halfW;
    const row = new Float64Array(totalYCount);
    for (let j = 0; j < totalYCount; j++) {
      const yCentered = yVals[j] - halfH;
      const val = evaluateWaveFieldAt(xCentered, yCentered, wavePoints);
      row[j] = val;
      if (val < rawMin) rawMin = val;
      if (val > rawMax) rawMax = val;
    }
    rawGrid[i] = row;
  }

  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
    rawMin = 0;
    rawMax = 0;
  }

  const rawRange = rawMax - rawMin;
  const depthRange = maxDepth - minDepth;
  const flatMid = minDepth + depthRange * 0.5;
  const zGrid: Float64Array[] = new Array(nSlats);

  for (let i = 0; i < nSlats; i++) {
    const src = rawGrid[i];
    const dst = new Float64Array(totalYCount);
    if (rawRange < 1e-6) {
      dst.fill(flatMid);
    } else {
      for (let j = 0; j < totalYCount; j++) {
        dst[j] = minDepth + ((src[j] - rawMin) / rawRange) * depthRange;
      }
    }
    zGrid[i] = dst;
  }

  const cleatFlat = 35.0;
  const cleatBevel = cleatDepth;

  let localCleatYs: number[];
  let localEngraveYs: number[];
  if (segH >= 1800.0) {
    localCleatYs = [
      round1(segH * 0.125),
      round1(segH * 0.5 - 25.0),
      round1(segH * 0.875 - 50.0),
    ];
    localEngraveYs = [150.0, round1(segH * 0.5), round1(segH - 150.0)];
  } else {
    localCleatYs = [round1(segH * 0.2), round1(segH * 0.8 - 50.0)];
    localEngraveYs = [120.0, round1(segH - 120.0)];
  }

  const cleatYsFull: number[] = [];
  for (let s = 0; s < nSplits; s++) {
    for (const cy of localCleatYs) {
      cleatYsFull.push(round1(s * segH + cy));
    }
  }

  const backPtsSeg: Point2D[] = useCleats
    ? getBackEdgePoints(segH, localCleatYs, cleatDepth, cleatFlat, cleatBevel)
    : [
        [0.0, 0.0],
        [segH, 0.0],
      ];

  const backPtsFull: Point2D[] = useCleats
    ? getBackEdgePoints(wallH, cleatYsFull, cleatDepth, cleatFlat, cleatBevel)
    : [
        [0.0, 0.0],
        [wallH, 0.0],
      ];

  const segments: SlatSegment[] = [];
  const step = ptsPerSeg - 1;
  let totalAreaMm2 = 0;
  let totalPerimMm = 0;

  for (let i = 0; i < nSlats; i++) {
    const slatNum = i + 1;
    const zRow = zGrid[i];
    for (let s = 0; s < nSplits; s++) {
      const start = s * step;
      const zSeg = zRow.slice(start, start + ptsPerSeg);
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let k = 0; k < zSeg.length; k++) {
        if (zSeg[k] < minZ) minZ = zSeg[k];
        if (zSeg[k] > maxZ) maxZ = zSeg[k];
      }
      const code =
        nSplits === 1
          ? `SLAT-${pad3(slatNum)}`
          : `SLAT-${pad3(slatNum)}-P${s + 1}`;
      const { areaMm2, perimeterMm } = computeSegmentAreaAndPerimeter(
        ySegLocal,
        zSeg,
        backPtsSeg
      );
      totalAreaMm2 += areaMm2;
      totalPerimMm += perimeterMm;

      segments.push({
        index: segments.length,
        slat: slatNum,
        part: s + 1,
        code,
        yLocal: ySegLocal,
        z: zSeg,
        minZ,
        maxZ,
        areaMm2,
        perimeterMm,
        backPts: backPtsSeg,
        engraveYs: localEngraveYs,
      });
    }
  }

  const { sheets, hasOversizedWarning } = packSegmentsIntoSheets(
    segments,
    sheetL,
    sheetW,
    sheetMargin,
    partGap
  );

  const numSheets = sheets.length;
  const totalSheetAreaMm2 = numSheets * sheetL * sheetW;
  const averageUtilizationPct =
    totalSheetAreaMm2 > 0 ? (totalAreaMm2 / totalSheetAreaMm2) * 100 : 0;

  const yIntervalsApprox = yVals.length + (useCleats ? cleatYsFull.length * 3 : 0);
  const estimatedTriangles =
    nSlats * (4 + yIntervalsApprox * 8 + (useCleats ? cleatYsFull.length * 2 : 0)) +
    (useCleats ? cleatYsFull.length * 12 : 0);

  return {
    params,
    pitch,
    nSlats,
    actualW,
    xOffset,
    usableSheetL,
    nSplits,
    segH,
    ptsPerSeg,
    ySegLocal,
    yVals,
    zGrid,
    rawMinInPanel: rawMin,
    rawMaxInPanel: rawMax,
    cleatFlat,
    cleatBevel,
    localCleatYs,
    localEngraveYs,
    cleatYsFull,
    backPtsFull,
    segments,
    sheets,
    hasOversizedWarning,
    stats: {
      totalParts: segments.length,
      numSheets,
      averageUtilizationPct,
      totalProfileAreaM2: totalAreaMm2 / 1e6,
      totalVolumeM3: (totalAreaMm2 * slatThick) / 1e9,
      totalCutLengthM: totalPerimMm / 1000,
      estimatedTriangles,
    },
  };
}
