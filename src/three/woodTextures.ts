import * as THREE from 'three';
import { MATERIAL_FINISHES, MaterialFinishId } from '../cad/types';

export interface ProceduralWoodMapSet {
  albedo: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function createWoodTextures(
  finishId: MaterialFinishId,
  maxAnisotropy: number
): ProceduralWoodMapSet {
  const finish = MATERIAL_FINISHES[finishId];
  const size = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const [br, bg, bb] = hexToRgb(finish.baseColor);
  const [gr, gg, gb] = hexToRgb(finish.grainColor);

  const rand = seededRand(
    finishId === 'birch' ? 101 : finishId === 'oak' ? 202 : finishId === 'walnut' ? 303 : 404
  );

  // Base fill
  ctx.fillStyle = finish.baseColor;
  ctx.fillRect(0, 0, size, size);

  const baseRoughByte = Math.round(finish.roughness * 255);
  rCtx.fillStyle = `rgb(${baseRoughByte},${baseRoughByte},${baseRoughByte})`;
  rCtx.fillRect(0, 0, size, size);

  const isCharcoal = finishId === 'charcoal';

  // Organic wood grain / fiber streaks along Y (vertical slat height)
  const streakCount = isCharcoal ? 160 : 280;
  for (let i = 0; i < streakCount; i++) {
    const x = rand() * size;
    const width = isCharcoal ? 0.8 + rand() * 2.2 : 1.0 + rand() * 4.5;
    const alpha = isCharcoal ? 0.05 + rand() * 0.08 : 0.07 + rand() * 0.16;
    const t = rand();
    const r = Math.round(br + (gr - br) * t);
    const g = Math.round(bg + (gg - bg) * t);
    const b = Math.round(bb + (gb - bb) * t);

    ctx.strokeStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    const amp = isCharcoal ? 1.5 : 3.5 + rand() * 6.0;
    const freq = 0.008 + rand() * 0.015;
    const phase = rand() * Math.PI * 2;
    ctx.moveTo(x, 0);
    for (let y = 0; y <= size; y += 32) {
      const dx = Math.sin(y * freq + phase) * amp;
      ctx.lineTo(x + dx, y);
    }
    ctx.stroke();

    // Matching subtle roughness variation
    const rv = Math.max(40, Math.min(245, Math.round(baseRoughByte + (t - 0.5) * 44)));
    rCtx.strokeStyle = `rgba(${rv},${rv},${rv},${(alpha * 0.9).toFixed(3)})`;
    rCtx.lineWidth = width;
    rCtx.stroke();
  }

  // Subtle growth-ring cathedral bands for birch/oak/walnut
  if (!isCharcoal) {
    for (let i = 0; i < 18; i++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const rx = 20 + rand() * 55;
      const ry = 140 + rand() * 220;
      ctx.strokeStyle = `rgba(${gr},${gg},${gb},0.08)`;
      ctx.lineWidth = 1.5 + rand() * 2.5;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else {
    // Subtle mineral fiber flecks for Valchromat MDF
    for (let i = 0; i < 900; i++) {
      const fx = rand() * size;
      const fy = rand() * size;
      const lum = rand() > 0.5 ? 72 : 34;
      ctx.fillStyle = `rgba(${lum},${lum},${lum + 2},0.16)`;
      ctx.fillRect(fx, fy, 1.5, 1.5);
    }
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = maxAnisotropy;
  albedo.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;
  roughnessMap.needsUpdate = true;

  return {
    albedo,
    roughnessMap,
    dispose: () => {
      albedo.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.5
  );
  grad.addColorStop(0, 'rgba(20, 20, 24, 0.34)');
  grad.addColorStop(0.55, 'rgba(20, 20, 24, 0.14)');
  grad.addColorStop(1, 'rgba(20, 20, 24, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
