import * as THREE from 'three';
import { WallModelData } from '../cad/types';

export interface BuiltWallGeometries {
  slatsGeometry: THREE.BufferGeometry;
  cleatsGeometry: THREE.BufferGeometry | null;
  splitLinesGeometry: THREE.BufferGeometry | null;
  wallWidthM: number;
  wallHeightM: number;
  maxDepthM: number;
  dispose: () => void;
}

const MM_TO_M = 0.001;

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
  return ys[lo] + ((x - xs[lo]) / span) * (ys[hi] - ys[lo]);
}

/**
 * Builds high-precision Three.js BufferGeometries matching the exact STL coordinates
 * of the parametric wave wall slats and wall-mounted French cleat rails.
 * Centered on X = 0, bottom-grounded at Y = 0, back plane at Z = 0, relief extending +Z.
 */
export function buildWallGeometries(model: WallModelData): BuiltWallGeometries {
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
    nSplits,
    segH,
    params,
  } = model;
  const { slatThick, wallW, wallH, maxDepth, useCleats, cleatDepth } = params;

  // Subsample slightly for real-time 3D smoothness when walls are gigantic, while keeping all cleat corners exact
  const targetStepMm = wallH > 3200 ? 22 : 16;
  const ySet = new Set<number>();
  ySet.add(0);
  ySet.add(wallH);
  let lastAdded = -9999;
  for (let i = 0; i < yVals.length; i++) {
    const y = yVals[i];
    if (y - lastAdded >= targetStepMm || i === yVals.length - 1) {
      ySet.add(Math.round(y * 100) / 100);
      lastAdded = y;
    }
  }
  for (let i = 0; i < backPtsFull.length; i++) {
    ySet.add(Math.round(backPtsFull[i][0] * 100) / 100);
  }
  const allYs = Array.from(ySet).sort((a, b) => a - b);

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

  // Precompute valid vertical intervals
  const intervals: { j: number; ya: number; yb: number; zba: number; zbb: number }[] = [];
  for (let j = 0; j < allYs.length - 1; j++) {
    const ya = allYs[j];
    const yb = allYs[j + 1];
    if (yb - ya < 1e-4) continue;
    intervals.push({
      j,
      ya,
      yb,
      zba: evalBackZ(ya + 1e-3),
      zbb: evalBackZ(yb - 1e-3),
    });
  }

  const mCount = intervals.length;
  const trisPerSlat = 4 + mCount * 8 + (useCleats ? cleatYsFull.length * 2 : 0);
  const totalSlatTris = nSlats * trisPerSlat;

  const positions = new Float32Array(totalSlatTris * 9);
  const uvs = new Float32Array(totalSlatTris * 6);
  const colors = new Float32Array(totalSlatTris * 9);

  const halfW = wallW * 0.5;
  let pPtr = 0;
  let uvPtr = 0;
  let cPtr = 0;

  let curR = 1;
  let curG = 1;
  let curB = 1;

  const pushTri = (
    x0: number,
    y0: number,
    z0: number,
    u0: number,
    v0: number,
    x1: number,
    y1: number,
    z1: number,
    u1: number,
    v1: number,
    x2: number,
    y2: number,
    z2: number,
    u2: number,
    v2: number
  ) => {
    positions[pPtr++] = (x0 - halfW) * MM_TO_M;
    positions[pPtr++] = y0 * MM_TO_M;
    positions[pPtr++] = z0 * MM_TO_M;

    positions[pPtr++] = (x1 - halfW) * MM_TO_M;
    positions[pPtr++] = y1 * MM_TO_M;
    positions[pPtr++] = z1 * MM_TO_M;

    positions[pPtr++] = (x2 - halfW) * MM_TO_M;
    positions[pPtr++] = y2 * MM_TO_M;
    positions[pPtr++] = z2 * MM_TO_M;

    uvs[uvPtr++] = u0;
    uvs[uvPtr++] = v0;
    uvs[uvPtr++] = u1;
    uvs[uvPtr++] = v1;
    uvs[uvPtr++] = u2;
    uvs[uvPtr++] = v2;

    colors[cPtr++] = curR;
    colors[cPtr++] = curG;
    colors[cPtr++] = curB;
    colors[cPtr++] = curR;
    colors[cPtr++] = curG;
    colors[cPtr++] = curB;
    colors[cPtr++] = curR;
    colors[cPtr++] = curG;
    colors[cPtr++] = curB;
  };

  const pushQuad = (
    ax: number,
    ay: number,
    az: number,
    au: number,
    av: number,
    bx: number,
    by: number,
    bz: number,
    bu: number,
    bv: number,
    cx: number,
    cy: number,
    cz: number,
    cu: number,
    cv: number,
    dx: number,
    dy: number,
    dz: number,
    du: number,
    dv: number
  ) => {
    pushTri(ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv);
    pushTri(ax, ay, az, au, av, cx, cy, cz, cu, cv, dx, dy, dz, du, dv);
  };

  const zFrontAll = new Float64Array(allYs.length);
  const uvScale = 1 / 650; // Natural wood grain repeat ~650mm

  for (let i = 0; i < nSlats; i++) {
    const x0 = xOffset + i * pitch;
    const x1 = x0 + slatThick;
    const zRow = zGrid[i];

    // Subtle per-slat natural timber board variation
    const hash = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    const frac = hash - Math.floor(hash);
    const shade = 0.94 + frac * 0.11;
    curR = shade;
    curG = shade * (0.985 + frac * 0.02);
    curB = shade * (0.965 + frac * 0.03);

    const uvSeed = frac * 0.7;

    for (let k = 0; k < allYs.length; k++) {
      zFrontAll[k] = interp1D(allYs[k], yVals, zRow);
    }

    // Bottom & Top end caps
    const zStart = zFrontAll[0];
    const zEnd = zFrontAll[allYs.length - 1];
    pushQuad(
      x0, 0, 0, 0, 0,
      x1, 0, 0, slatThick * uvScale, 0,
      x1, 0, zStart, slatThick * uvScale, zStart * uvScale,
      x0, 0, zStart, 0, zStart * uvScale
    );
    pushQuad(
      x0, wallH, 0, 0, 0,
      x0, wallH, zEnd, 0, zEnd * uvScale,
      x1, wallH, zEnd, slatThick * uvScale, zEnd * uvScale,
      x1, wallH, 0, slatThick * uvScale, 0
    );

    for (let k = 0; k < mCount; k++) {
      const { j, ya, yb, zba, zbb } = intervals[k];
      const zfa = zFrontAll[j];
      const zfb = zFrontAll[j + 1];

      const va = ya * uvScale;
      const vb = yb * uvScale;

      // Back face
      pushQuad(
        x0, ya, zba, uvSeed, va,
        x0, yb, zbb, uvSeed, vb,
        x1, yb, zbb, uvSeed + slatThick * uvScale, vb,
        x1, ya, zba, uvSeed + slatThick * uvScale, va
      );

      // Front wavy edge (slightly darker/richer ply edge tone)
      const prevR = curR;
      const prevG = curG;
      const prevB = curB;
      curR = prevR * 0.94;
      curG = prevG * 0.92;
      curB = prevB * 0.9;
      pushQuad(
        x0, ya, zfa, uvSeed, va,
        x1, ya, zfa, uvSeed + slatThick * uvScale, va,
        x1, yb, zfb, uvSeed + slatThick * uvScale, vb,
        x0, yb, zfb, uvSeed, vb
      );
      curR = prevR;
      curG = prevG;
      curB = prevB;

      // Left broad face (shows full wood grain sheet face)
      pushQuad(
        x0, ya, zba, uvSeed + zba * uvScale, va,
        x0, ya, zfa, uvSeed + zfa * uvScale, va,
        x0, yb, zfb, uvSeed + zfb * uvScale, vb,
        x0, yb, zbb, uvSeed + zbb * uvScale, vb
      );

      // Right broad face
      pushQuad(
        x1, ya, zba, uvSeed + zba * uvScale, va,
        x1, yb, zbb, uvSeed + zbb * uvScale, vb,
        x1, yb, zfb, uvSeed + zfb * uvScale, vb,
        x1, ya, zfa, uvSeed + zfa * uvScale, va
      );
    }

    if (useCleats) {
      for (let c = 0; c < cleatYsFull.length; c++) {
        const yb = cleatYsFull[c];
        pushQuad(
          x0, yb, 0, 0, 0,
          x0, yb, cleatDepth, cleatDepth * uvScale, 0,
          x1, yb, cleatDepth, cleatDepth * uvScale, slatThick * uvScale,
          x1, yb, 0, 0, slatThick * uvScale
        );
      }
    }
  }

  const slatsGeometry = new THREE.BufferGeometry();
  slatsGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(positions.subarray(0, pPtr), 3)
  );
  slatsGeometry.setAttribute(
    'uv',
    new THREE.BufferAttribute(uvs.subarray(0, uvPtr), 2)
  );
  slatsGeometry.setAttribute(
    'color',
    new THREE.BufferAttribute(colors.subarray(0, cPtr), 3)
  );
  slatsGeometry.computeVertexNormals();
  slatsGeometry.computeBoundingBox();
  slatsGeometry.computeBoundingSphere();

  // Build wall-mounted French cleat rails geometry
  let cleatsGeometry: THREE.BufferGeometry | null = null;
  if (useCleats && cleatYsFull.length > 0) {
    const railTris = cleatYsFull.length * 12;
    const cPos = new Float32Array(railTris * 9);
    const cUv = new Float32Array(railTris * 6);
    let cp = 0;
    let cu = 0;

    const pushRailTri = (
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
      cPos[cp++] = (x0 - halfW) * MM_TO_M;
      cPos[cp++] = y0 * MM_TO_M;
      cPos[cp++] = z0 * MM_TO_M;
      cPos[cp++] = (x1 - halfW) * MM_TO_M;
      cPos[cp++] = y1 * MM_TO_M;
      cPos[cp++] = z1 * MM_TO_M;
      cPos[cp++] = (x2 - halfW) * MM_TO_M;
      cPos[cp++] = y2 * MM_TO_M;
      cPos[cp++] = z2 * MM_TO_M;
      cUv[cu++] = x0 * uvScale;
      cUv[cu++] = y0 * uvScale;
      cUv[cu++] = x1 * uvScale;
      cUv[cu++] = y1 * uvScale;
      cUv[cu++] = x2 * uvScale;
      cUv[cu++] = y2 * uvScale;
    };

    const pushRailQuad = (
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
      pushRailTri(ax, ay, az, bx, by, bz, cx, cy, cz);
      pushRailTri(ax, ay, az, cx, cy, cz, dx, dy, dz);
    };

    for (let c = 0; c < cleatYsFull.length; c++) {
      const yb = cleatYsFull[c];
      const yc0 = yb + 5.0;
      const yc1 = yb + cleatFlat;
      const yc2 = yb + cleatFlat + cleatBevel;

      pushRailQuad(0, yc0, 0, 0, yc2, 0, wallW, yc2, 0, wallW, yc0, 0);
      pushRailQuad(0, yc0, 0, wallW, yc0, 0, wallW, yc0, cleatDepth, 0, yc0, cleatDepth);
      pushRailQuad(0, yc0, cleatDepth, wallW, yc0, cleatDepth, wallW, yc1, cleatDepth, 0, yc1, cleatDepth);
      pushRailQuad(0, yc1, cleatDepth, wallW, yc1, cleatDepth, wallW, yc2, 0, 0, yc2, 0);
      pushRailQuad(0, yc0, 0, 0, yc0, cleatDepth, 0, yc1, cleatDepth, 0, yc2, 0);
      pushRailQuad(wallW, yc0, 0, wallW, yc2, 0, wallW, yc1, cleatDepth, wallW, yc0, cleatDepth);
    }

    cleatsGeometry = new THREE.BufferGeometry();
    cleatsGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(cPos.subarray(0, cp), 3)
    );
    cleatsGeometry.setAttribute(
      'uv',
      new THREE.BufferAttribute(cUv.subarray(0, cu), 2)
    );
    cleatsGeometry.computeVertexNormals();
    cleatsGeometry.computeBoundingBox();
    cleatsGeometry.computeBoundingSphere();
  }

  // Optional horizontal split-seam indicator lines when wallH > usableSheetL
  let splitLinesGeometry: THREE.BufferGeometry | null = null;
  if (nSplits > 1) {
    const pts: number[] = [];
    const padX = (halfW + 120) * MM_TO_M;
    const zFront = (maxDepth + 35) * MM_TO_M;
    for (let s = 1; s < nSplits; s++) {
      const yM = s * segH * MM_TO_M;
      pts.push(-padX, yM, zFront, padX, yM, zFront);
    }
    splitLinesGeometry = new THREE.BufferGeometry();
    splitLinesGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(pts, 3)
    );
  }

  return {
    slatsGeometry,
    cleatsGeometry,
    splitLinesGeometry,
    wallWidthM: wallW * MM_TO_M,
    wallHeightM: wallH * MM_TO_M,
    maxDepthM: maxDepth * MM_TO_M,
    dispose: () => {
      slatsGeometry.dispose();
      cleatsGeometry?.dispose();
      splitLinesGeometry?.dispose();
    },
  };
}

/**
 * Builds a slightly inflated BufferGeometry matching a single slat segment
 * so it can be rendered as an unmistakable selection highlight without Z-fighting.
 */
export function buildSingleSegmentHighlightGeometry(
  model: WallModelData,
  segmentIndex: number
): THREE.BufferGeometry | null {
  const seg = model.segments[segmentIndex];
  if (!seg) return null;

  const { xOffset, pitch, segH, nSplits, slatThick, wallW, wallH } = {
    xOffset: model.xOffset,
    pitch: model.pitch,
    segH: model.segH,
    nSplits: model.nSplits,
    slatThick: model.params.slatThick,
    wallW: model.params.wallW,
    wallH: model.params.wallH,
  };
  const { yVals, zGrid, cleatYsFull, cleatFlat, cleatBevel, backPtsFull, params } = model;
  const { useCleats, cleatDepth } = params;

  const slatIdx = seg.slat - 1;
  const partIdx = seg.part - 1;
  const yMin = partIdx * segH;
  const yMax = partIdx === nSplits - 1 ? wallH : (partIdx + 1) * segH;
  const zRow = zGrid[slatIdx];
  if (!zRow) return null;

  // Inflate slightly in mm to avoid coplanar Z-fighting without touching adjacent slats
  const pad = Math.min(2.0, Math.max(0.6, model.params.slatGap * 0.35));
  const x0 = xOffset + slatIdx * pitch - pad;
  const x1 = xOffset + slatIdx * pitch + slatThick + pad;
  const halfW = wallW * 0.5;

  const ySet = new Set<number>();
  ySet.add(yMin);
  ySet.add(yMax);
  const stepMm = wallH > 3200 ? 22 : 16;
  let last = -9999;
  for (let i = 0; i < yVals.length; i++) {
    const y = yVals[i];
    if (y > yMin && y < yMax && y - last >= stepMm) {
      ySet.add(Math.round(y * 100) / 100);
      last = y;
    }
  }
  for (let i = 0; i < backPtsFull.length; i++) {
    const by = backPtsFull[i][0];
    if (by > yMin && by < yMax) {
      ySet.add(Math.round(by * 100) / 100);
    }
  }
  const segYs = Array.from(ySet).sort((a, b) => a - b);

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

  const intervals: { ya: number; yb: number; zba: number; zbb: number; zfa: number; zfb: number }[] = [];
  for (let j = 0; j < segYs.length - 1; j++) {
    const ya = segYs[j];
    const yb = segYs[j + 1];
    if (yb - ya < 1e-4) continue;
    intervals.push({
      ya,
      yb,
      zba: evalBackZ(ya + 1e-3) - pad,
      zbb: evalBackZ(yb - 1e-3) - pad,
      zfa: interp1D(ya, yVals, zRow) + pad,
      zfb: interp1D(yb, yVals, zRow) + pad,
    });
  }

  const totalTris = 4 + intervals.length * 8;
  const positions = new Float32Array(totalTris * 9);
  let pPtr = 0;

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number
  ) => {
    positions[pPtr++] = (ax - halfW) * MM_TO_M;
    positions[pPtr++] = ay * MM_TO_M;
    positions[pPtr++] = az * MM_TO_M;
    positions[pPtr++] = (bx - halfW) * MM_TO_M;
    positions[pPtr++] = by * MM_TO_M;
    positions[pPtr++] = bz * MM_TO_M;
    positions[pPtr++] = (cx - halfW) * MM_TO_M;
    positions[pPtr++] = cy * MM_TO_M;
    positions[pPtr++] = cz * MM_TO_M;
  };

  const pushQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number
  ) => {
    pushTri(ax, ay, az, bx, by, bz, cx, cy, cz);
    pushTri(ax, ay, az, cx, cy, cz, dx, dy, dz);
  };

  if (intervals.length > 0) {
    const first = intervals[0];
    const lastInt = intervals[intervals.length - 1];
    // Bottom cap
    pushQuad(x0, first.ya - pad, first.zba, x1, first.ya - pad, first.zba, x1, first.ya - pad, first.zfa, x0, first.ya - pad, first.zfa);
    // Top cap
    pushQuad(x0, lastInt.yb + pad, lastInt.zbb, x0, lastInt.yb + pad, lastInt.zfb, x1, lastInt.yb + pad, lastInt.zfb, x1, lastInt.yb + pad, lastInt.zbb);
  }

  for (const it of intervals) {
    const { ya, yb, zba, zbb, zfa, zfb } = it;
    // Back
    pushQuad(x0, ya, zba, x0, yb, zbb, x1, yb, zbb, x1, ya, zba);
    // Front wavy edge
    pushQuad(x0, ya, zfa, x1, ya, zfa, x1, yb, zfb, x0, yb, zfb);
    // Left
    pushQuad(x0, ya, zba, x0, ya, zfa, x0, yb, zfb, x0, yb, zbb);
    // Right
    pushQuad(x1, ya, zba, x1, yb, zbb, x1, yb, zfb, x1, ya, zfa);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, pPtr), 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

