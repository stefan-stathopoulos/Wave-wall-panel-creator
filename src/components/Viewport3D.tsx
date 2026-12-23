import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ArrowUpRight, X } from 'lucide-react';
import {
  CameraPreset,
  MATERIAL_FINISHES,
  MaterialFinishId,
  WallModelData,
} from '../cad/types';
import {
  buildSingleSegmentHighlightGeometry,
  buildWallGeometries,
  BuiltWallGeometries,
} from '../three/wallMeshBuilder';
import {
  createContactShadowTexture,
  createWoodTextures,
  ProceduralWoodMapSet,
} from '../three/woodTextures';

interface Viewport3DProps {
  model: WallModelData;
  materialId: MaterialFinishId;
  explodedFactor: number; // 0 to 1
  showBackingWall: boolean;
  wireframe: boolean;
  cameraPreset: CameraPreset;
  cameraPresetTrigger: number;
  highlightedSegmentIndex: number | null;
  onHighlightSlat: (slatIndex: number | null) => void;
  onOpenSlatProfile: (slatIndex: number) => void;
}

const _targetCamPos = new THREE.Vector3();
const _targetControlsPos = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function computePresetPose(
  preset: CameraPreset,
  wallW: number,
  wallH: number,
  maxD: number,
  outPos: THREE.Vector3,
  outTarget: THREE.Vector3
): void {
  const span = Math.max(wallW, wallH * 1.45, 2.2);
  const dist = span * 1.08;
  const midY = wallH * 0.5;
  outTarget.set(0, midY, maxD * 0.35);

  switch (preset) {
    case 'front':
      outPos.set(0, midY, dist * 1.05);
      break;
    case 'side':
      outPos.set(wallW * 0.62 + dist * 0.52, midY * 0.96, maxD + dist * 0.38);
      break;
    case 'rear':
      outPos.set(-wallW * 0.42, midY * 1.06, -dist * 0.92);
      outTarget.set(0, midY, 0);
      break;
    case 'top':
      outPos.set(0, wallH + dist * 0.85, maxD + dist * 0.48);
      break;
    case 'perspective':
    default:
      outPos.set(dist * 0.56, midY + dist * 0.14, dist * 0.88);
      break;
  }
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  model,
  materialId,
  explodedFactor,
  showBackingWall,
  wireframe,
  cameraPreset,
  cameraPresetTrigger,
  highlightedSegmentIndex,
  onHighlightSlat,
  onOpenSlatProfile,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [hoveredSlat, setHoveredSlat] = useState<{
    code: string;
    maxZ: number;
    slatIdx: number;
  } | null>(null);

  // Mutable scene handles so React updates never recreate the WebGL context
  const sceneStateRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    isSoftwareGl: boolean;
    maxAnisotropy: number;
    wallRoot: THREE.Group;
    slatsMesh: THREE.Mesh;
    highlightMesh: THREE.Mesh;
    highlightGeo: THREE.BufferGeometry | null;
    cleatsMesh: THREE.Mesh;
    splitLines: THREE.LineSegments;
    backingMesh: THREE.Mesh;
    plinthMesh: THREE.Mesh;
    shadowPlane: THREE.Mesh;
    floorPlane: THREE.Mesh;
    keyLight: THREE.DirectionalLight;
    slatMaterial: THREE.MeshStandardMaterial;
    cleatMaterial: THREE.MeshStandardMaterial;
    woodMaps: ProceduralWoodMapSet | null;
    builtGeos: BuiltWallGeometries | null;
    currentExploded: number;
    targetExploded: number;
    animatingCamera: boolean;
    camTargetPos: THREE.Vector3;
    ctrlTargetPos: THREE.Vector3;
    requestRender: () => void;
    modelRef: WallModelData;
    onHighlightSlatRef: (slatIndex: number | null) => void;
  } | null>(null);

  // Keep latest callbacks/data in refs
  useEffect(() => {
    if (sceneStateRef.current) {
      sceneStateRef.current.modelRef = model;
      sceneStateRef.current.onHighlightSlatRef = onHighlightSlat;
    }
  }, [model, onHighlightSlat]);

  // One-time Three.js initialization
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setContextLost(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    // Architectural studio gallery backdrop
    const bgHex = 0xeeede9;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.Fog(bgHex, 14, 34);

    // Procedural RoomEnvironment studio reflections on every device
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.52;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 80);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.minDistance = 0.8;
    controls.maxDistance = 24;
    controls.maxPolarAngle = Math.PI * 0.498;

    // 3-Point Warm/Cool Architectural Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xf3f7ff, 0xd8d1c7, 0.68);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e4, 1.85);
    keyLight.position.set(5.5, 6.8, 6.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -5.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -5.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.018;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdce8fa, 0.62);
    fillLight.position.set(-5.0, 3.2, 4.2);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffead2, 0.58);
    rimLight.position.set(-2.5, 4.5, -5.5);
    scene.add(rimLight);

    // Studio floor plane
    const floorGeo = new THREE.PlaneGeometry(50, 50);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xe6e5e0,
      roughness: 0.88,
      metalness: 0.02,
    });
    const floorPlane = new THREE.Mesh(floorGeo, floorMat);
    floorPlane.rotation.x = -Math.PI / 2;
    floorPlane.position.y = -0.004;
    floorPlane.receiveShadow = true;
    scene.add(floorPlane);

    // Subtle architectural floor scale grid
    const gridHelper = new THREE.GridHelper(24, 48, 0xd1cfc8, 0xdddbd5);
    gridHelper.position.y = -0.002;
    const gridMat = gridHelper.material as THREE.Material;
    gridMat.transparent = true;
    gridMat.opacity = 0.55;
    scene.add(gridHelper);

    // Grounded soft radial contact shadow plane
    const contactTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.001;
    scene.add(shadowPlane);

    // Wall assembly group
    const wallRoot = new THREE.Group();
    scene.add(wallRoot);

    const slatMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.02,
    });

    const cleatMaterial = new THREE.MeshStandardMaterial({
      color: 0x7b8088,
      roughness: 0.32,
      metalness: 0.55,
    });

    const slatsMesh = new THREE.Mesh(new THREE.BufferGeometry(), slatMaterial);
    slatsMesh.castShadow = true;
    slatsMesh.receiveShadow = true;
    wallRoot.add(slatsMesh);

    const highlightMaterial = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.55,
      roughness: 0.28,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const highlightMesh = new THREE.Mesh(new THREE.BufferGeometry(), highlightMaterial);
    highlightMesh.visible = false;
    highlightMesh.renderOrder = 2;
    wallRoot.add(highlightMesh);

    const cleatsMesh = new THREE.Mesh(new THREE.BufferGeometry(), cleatMaterial);
    cleatsMesh.castShadow = true;
    cleatsMesh.receiveShadow = true;
    wallRoot.add(cleatsMesh);

    const splitLineMat = new THREE.LineBasicMaterial({
      color: 0xb45309,
      transparent: true,
      opacity: 0.72,
    });
    const splitLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      splitLineMat
    );
    wallRoot.add(splitLines);

    // Architectural studio backing wall & subtle steel plinth
    const backingMat = new THREE.MeshStandardMaterial({
      color: 0xd9d7d1,
      roughness: 0.9,
      metalness: 0.0,
    });
    const backingMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.08), backingMat);
    backingMesh.receiveShadow = true;
    wallRoot.add(backingMesh);

    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x26262a,
      roughness: 0.38,
      metalness: 0.45,
    });
    const plinthMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.022, 0.14), plinthMat);
    plinthMesh.receiveShadow = true;
    wallRoot.add(plinthMesh);

    // On-demand render scheduler with software-WebGL fence pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const st = sceneStateRef.current;
        let needsAnotherFrame = false;

        if (st) {
          // Smoothly damp exploded view separation
          if (Math.abs(st.currentExploded - st.targetExploded) > 0.0008) {
            st.currentExploded = isSoftwareGl
              ? st.targetExploded
              : THREE.MathUtils.damp(st.currentExploded, st.targetExploded, 8.5, dt);
            needsAnotherFrame = !isSoftwareGl;
          } else {
            st.currentExploded = st.targetExploded;
          }

          const ex = st.currentExploded;
          st.slatsMesh.position.z = ex * 0.42;
          st.highlightMesh.position.z = ex * 0.42;
          st.cleatsMesh.position.z = ex * 0.14;
          st.backingMesh.position.z = -0.042 - ex * 0.18;
          st.splitLines.position.z = ex * 0.42;

          // Smoothly damp camera preset transitions
          if (st.animatingCamera) {
            if (isSoftwareGl) {
              camera.position.copy(st.camTargetPos);
              controls.target.copy(st.ctrlTargetPos);
              st.animatingCamera = false;
            } else {
              camera.position.x = THREE.MathUtils.damp(
                camera.position.x,
                st.camTargetPos.x,
                7.5,
                dt
              );
              camera.position.y = THREE.MathUtils.damp(
                camera.position.y,
                st.camTargetPos.y,
                7.5,
                dt
              );
              camera.position.z = THREE.MathUtils.damp(
                camera.position.z,
                st.camTargetPos.z,
                7.5,
                dt
              );
              controls.target.x = THREE.MathUtils.damp(
                controls.target.x,
                st.ctrlTargetPos.x,
                7.5,
                dt
              );
              controls.target.y = THREE.MathUtils.damp(
                controls.target.y,
                st.ctrlTargetPos.y,
                7.5,
                dt
              );
              controls.target.z = THREE.MathUtils.damp(
                controls.target.z,
                st.ctrlTargetPos.z,
                7.5,
                dt
              );

              const distPos = camera.position.distanceTo(st.camTargetPos);
              const distTgt = controls.target.distanceTo(st.ctrlTargetPos);
              if (distPos < 0.008 && distTgt < 0.008) {
                camera.position.copy(st.camTargetPos);
                controls.target.copy(st.ctrlTargetPos);
                st.animatingCamera = false;
              } else {
                needsAnotherFrame = true;
              }
            }
          }
        }

        const controlsMoved = controls.update();
        if (controlsMoved && !isSoftwareGl) {
          needsAnotherFrame = true;
        }

        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsAnotherFrame) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    // Cancel camera animation immediately when user grabs the viewport
    const handleControlsStart = () => {
      if (sceneStateRef.current) {
        sceneStateRef.current.animatingCamera = false;
      }
    };
    const handleControlsChange = () => requestRender();
    controls.addEventListener('start', handleControlsStart);
    controls.addEventListener('change', handleControlsChange);

    // Context lost/restored safety
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // Lightweight throttled raycasting onto the slats plane to inspect exact slat ID
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const hitPoint = new THREE.Vector3();
    const wallPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    let lastHoverTs = 0;

    const resolveSlatFromPoint = (m: WallModelData, xMm: number, yMm: number) => {
      if (xMm < m.xOffset || xMm > m.xOffset + m.actualW || yMm < 0 || yMm > m.params.wallH) {
        return null;
      }
      const slatIdx = Math.floor((xMm - m.xOffset) / m.pitch);
      if (slatIdx < 0 || slatIdx >= m.nSlats) return null;
      const partIdx = Math.min(m.nSplits - 1, Math.floor(yMm / m.segH));
      const seg = m.segments[slatIdx * m.nSplits + partIdx];
      if (!seg) return null;
      return { code: seg.code, maxZ: seg.maxZ, slatIdx: seg.index };
    };

    const pickSlatAtEvent = (e: PointerEvent, exactMeshHit = false) => {
      const st = sceneStateRef.current;
      if (!st) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNdc, camera);
      const m = st.modelRef;

      if (exactMeshHit) {
        const hits = raycaster.intersectObject(st.slatsMesh, false);
        if (hits.length > 0) {
          const p = hits[0].point;
          const xMm = p.x * 1000 + m.params.wallW * 0.5;
          const yMm = p.y * 1000;
          return resolveSlatFromPoint(m, xMm, yMm);
        }
        return null;
      }

      const planeZ = st.slatsMesh.position.z + m.params.minDepth * 0.001;
      wallPlane.constant = -planeZ;
      if (!raycaster.ray.intersectPlane(wallPlane, hitPoint)) return null;
      const xMm = hitPoint.x * 1000 + m.params.wallW * 0.5;
      const yMm = hitPoint.y * 1000;
      return resolveSlatFromPoint(m, xMm, yMm);
    };

    let pointerDownPos = { x: 0, y: 0 };
    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const handlePointerMove = (e: PointerEvent) => {
      if (e.buttons !== 0) return;
      const now = performance.now();
      if (now - lastHoverTs < 60) return;
      lastHoverTs = now;
      const picked = pickSlatAtEvent(e, false);
      setHoveredSlat((prev) => {
        if (!picked && !prev) return prev;
        if (picked && prev && picked.code === prev.code) return prev;
        return picked;
      });
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved > 5) return;
      const picked = pickSlatAtEvent(e, true) || pickSlatAtEvent(e, false);
      if (sceneStateRef.current?.onHighlightSlatRef) {
        sceneStateRef.current.onHighlightSlatRef(picked ? picked.slatIdx : null);
      }
    };
    const handlePointerLeave = () => setHoveredSlat(null);

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);

    // ResizeObserver for crisp container fitting
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cw = Math.max(1, entry.contentRect.width);
        const ch = Math.max(1, entry.contentRect.height);
        camera.aspect = cw / ch;
        camera.updateProjectionMatrix();
        renderer.setSize(cw, ch);
        requestRender();
      }
    });
    ro.observe(container);

    // Initial camera pose
    const initW = model.params.wallW * 0.001;
    const initH = model.params.wallH * 0.001;
    const initD = model.params.maxDepth * 0.001;
    computePresetPose(
      'perspective',
      initW,
      initH,
      initD,
      _targetCamPos,
      _targetControlsPos
    );
    camera.position.copy(_targetCamPos);
    controls.target.copy(_targetControlsPos);
    controls.update();

    sceneStateRef.current = {
      renderer,
      scene,
      camera,
      controls,
      isSoftwareGl,
      maxAnisotropy,
      wallRoot,
      slatsMesh,
      highlightMesh,
      highlightGeo: null,
      cleatsMesh,
      splitLines,
      backingMesh,
      plinthMesh,
      shadowPlane,
      floorPlane,
      keyLight,
      slatMaterial,
      cleatMaterial,
      woodMaps: null,
      builtGeos: null,
      currentExploded: 0,
      targetExploded: 0,
      animatingCamera: false,
      camTargetPos: _targetCamPos.clone(),
      ctrlTargetPos: _targetControlsPos.clone(),
      requestRender,
      modelRef: model,
      onHighlightSlatRef: onHighlightSlat,
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('start', handleControlsStart);
      controls.removeEventListener('change', handleControlsChange);
      controls.dispose();

      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointerleave', handlePointerLeave);

      sceneStateRef.current?.builtGeos?.dispose();
      sceneStateRef.current?.highlightGeo?.dispose();
      sceneStateRef.current?.woodMaps?.dispose();
      slatsMesh.geometry.dispose();
      highlightMesh.geometry.dispose();
      cleatsMesh.geometry.dispose();
      splitLines.geometry.dispose();
      backingMesh.geometry.dispose();
      plinthMesh.geometry.dispose();
      floorGeo.dispose();
      shadowGeo.dispose();
      contactTex.dispose();
      slatMaterial.dispose();
      highlightMaterial.dispose();
      cleatMaterial.dispose();
      splitLineMat.dispose();
      backingMat.dispose();
      plinthMat.dispose();
      floorMat.dispose();
      shadowMat.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneStateRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rebuild parametric geometry when wall model changes
  useEffect(() => {
    const st = sceneStateRef.current;
    if (!st) return;

    const prevGeos = st.builtGeos;
    const nextGeos = buildWallGeometries(model);
    st.builtGeos = nextGeos;

    st.slatsMesh.geometry = nextGeos.slatsGeometry;
    if (nextGeos.cleatsGeometry) {
      st.cleatsMesh.geometry = nextGeos.cleatsGeometry;
      st.cleatsMesh.visible = true;
    } else {
      st.cleatsMesh.visible = false;
    }

    if (nextGeos.splitLinesGeometry) {
      st.splitLines.geometry = nextGeos.splitLinesGeometry;
      st.splitLines.visible = true;
    } else {
      st.splitLines.visible = false;
    }

    prevGeos?.dispose();

    // Update architectural backing wall, plinth & contact shadow proportions
    const wM = nextGeos.wallWidthM;
    const hM = nextGeos.wallHeightM;
    const dM = nextGeos.maxDepthM;

    st.backingMesh.scale.set(wM + 0.45, hM + 0.28, 1);
    st.backingMesh.position.set(0, (hM + 0.28) * 0.5, -0.042 - st.currentExploded * 0.18);

    st.plinthMesh.scale.set(wM + 0.12, 1, Math.max(1.2, (dM + 0.08) / 0.14));
    st.plinthMesh.position.set(0, 0.011, dM * 0.35);

    st.shadowPlane.scale.set(wM * 1.35 + 1.2, dM * 5.2 + 1.8, 1);
    st.shadowPlane.position.set(0, 0.001, dM * 0.65);

    // Tighten shadow frustum around current wall dimensions
    const bound = Math.max(wM, hM) * 0.78 + 1.2;
    st.keyLight.shadow.camera.left = -bound;
    st.keyLight.shadow.camera.right = bound;
    st.keyLight.shadow.camera.top = bound;
    st.keyLight.shadow.camera.bottom = -bound;
    st.keyLight.shadow.camera.updateProjectionMatrix();

    st.requestRender();
  }, [model]);

  // Update procedural wood material finish & wireframe state
  useEffect(() => {
    const st = sceneStateRef.current;
    if (!st) return;

    const prevMaps = st.woodMaps;
    const nextMaps = createWoodTextures(materialId, st.maxAnisotropy);
    st.woodMaps = nextMaps;

    const finish = MATERIAL_FINISHES[materialId];
    st.slatMaterial.map = nextMaps.albedo;
    st.slatMaterial.roughnessMap = nextMaps.roughnessMap;
    st.slatMaterial.roughness = finish.roughness;
    st.slatMaterial.wireframe = wireframe;
    st.slatMaterial.needsUpdate = true;

    st.cleatMaterial.color.set(finish.cleatColor);
    st.cleatMaterial.wireframe = wireframe;
    st.cleatMaterial.needsUpdate = true;

    prevMaps?.dispose();
    st.requestRender();
  }, [materialId, wireframe]);

  // Update backing wall visibility & exploded target
  useEffect(() => {
    const st = sceneStateRef.current;
    if (!st) return;
    st.backingMesh.visible = showBackingWall;
    st.targetExploded = explodedFactor;
    st.requestRender();
  }, [showBackingWall, explodedFactor]);

  // Smooth camera preset transitions
  useEffect(() => {
    const st = sceneStateRef.current;
    if (!st || cameraPresetTrigger === 0) return;

    computePresetPose(
      cameraPreset,
      model.params.wallW * 0.001,
      model.params.wallH * 0.001,
      model.params.maxDepth * 0.001,
      st.camTargetPos,
      st.ctrlTargetPos
    );
    st.animatingCamera = true;
    st.requestRender();
  }, [cameraPreset, cameraPresetTrigger, model.params.wallW, model.params.wallH, model.params.maxDepth]);

  // Update 3D highlight mesh whenever selected slat or model changes
  useEffect(() => {
    const st = sceneStateRef.current;
    if (!st) return;

    const prevHighlight = st.highlightGeo;
    if (highlightedSegmentIndex === null || !model.segments[highlightedSegmentIndex]) {
      st.highlightMesh.visible = false;
      st.highlightGeo = null;
      prevHighlight?.dispose();
      st.requestRender();
      return;
    }

    const nextHighlight = buildSingleSegmentHighlightGeometry(model, highlightedSegmentIndex);
    st.highlightGeo = nextHighlight;
    if (nextHighlight) {
      st.highlightMesh.geometry = nextHighlight;
      st.highlightMesh.position.z = st.slatsMesh.position.z;
      st.highlightMesh.visible = true;
    } else {
      st.highlightMesh.visible = false;
    }
    prevHighlight?.dispose();
    st.requestRender();
  }, [highlightedSegmentIndex, model]);

  const highlightedSeg =
    highlightedSegmentIndex !== null ? model.segments[highlightedSegmentIndex] ?? null : null;

  let highlightedSheetNumber = 1;
  if (highlightedSeg) {
    for (const s of model.sheets) {
      if (s.items.some((it) => it.seg.code === highlightedSeg.code)) {
        highlightedSheetNumber = s.sheetIndex + 1;
        break;
      }
    }
  }

  if (contextLost) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#EEEDE9] text-zinc-800 p-8 text-center">
        <p className="text-base font-semibold">3D WebGL Viewport Unavailable</p>
        <p className="text-sm text-zinc-600 mt-1 max-w-md">
          Your browser paused the 3D rendering context. Switch to Sheet Nesting or Slat Profiles to inspect all 2D CNC profiles and export STL/DXF files.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden select-none">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Quiet top-left architectural readout (zero pills, zero backdrop-filter) */}
      <div className="pointer-events-none absolute top-4 left-5 z-10 flex flex-col gap-0.5">
        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-zinc-700">
          <span className="font-semibold text-zinc-900">
            {Math.round(model.params.wallW)} × {Math.round(model.params.wallH)} mm
          </span>
          <span aria-hidden="true" className="text-zinc-400">·</span>
          <span>{model.nSlats} slats</span>
          <span aria-hidden="true" className="text-zinc-400">·</span>
          <span>{model.stats.numSheets} sheets</span>
          {model.nSplits > 1 && (
            <>
              <span aria-hidden="true" className="text-zinc-400">·</span>
              <span className="text-amber-700 font-medium">
                {model.nSplits}-part vertical split
              </span>
            </>
          )}
        </div>
        <div className="text-[11px] text-zinc-500">
          {hoveredSlat ? (
            <span className="font-mono tabular-nums text-zinc-800">
              {hoveredSlat.code} — Peak relief {hoveredSlat.maxZ.toFixed(1)} mm (click to highlight)
            </span>
          ) : (
            <span>Drag to orbit · Scroll to zoom · Click any slat to highlight</span>
          )}
        </div>
      </div>

      {/* Selected Slat Action Card (solid white, top-right, zero backdrop-filter) */}
      {highlightedSeg && (
        <div className="absolute top-4 right-5 z-10 w-64 bg-white border border-zinc-200 rounded-lg shadow-md p-3.5 flex flex-col gap-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold font-mono text-zinc-900">
                {highlightedSeg.code}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-500 mt-0.5">
                Peak {highlightedSeg.maxZ.toFixed(1)} mm · Sheet {String(highlightedSheetNumber).padStart(2, '0')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onHighlightSlat(null)}
              aria-label="Clear slat selection"
              className="p-1 text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 rounded transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-zinc-600 pt-2 border-t border-zinc-100">
            <span>Len {highlightedSeg.yLocal[highlightedSeg.yLocal.length - 1].toFixed(0)} mm</span>
            <span aria-hidden="true" className="text-zinc-300">·</span>
            <span>Cut {(highlightedSeg.perimeterMm / 1000).toFixed(2)} m</span>
          </div>
          <button
            type="button"
            onClick={() => onOpenSlatProfile(highlightedSeg.index)}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-md transition-colors whitespace-nowrap"
          >
            Open Slat Preview
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
