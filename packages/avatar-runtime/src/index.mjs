import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AvatarFactory } from './avatars.mjs';
import { buildRoom } from './rooms.mjs';
import { createAudioEnvelope } from './audio.mjs';
import { nextNavigationStep } from './navigation.mjs';
import { createStudioEnvironment } from './vendor/air3/studio-rendering.mjs';
import { APPEARANCE_PRESETS, ROOMS, ROOM_ANCHORS, normalizeAppearance, stableSeed } from './presets.mjs';

export { APPEARANCE_PRESETS, ROOMS, ROOM_ANCHORS, normalizeAppearance };

function normalizeActor(input) {
  const id = String(input.id ?? input.actorId);
  const finite = (v, fallback = 0) => Number.isFinite(v) ? v : fallback;
  return { ...input, id, displayName: String(input.displayName || input.name || 'Guest'),
    appearance: normalizeAppearance(input.appearance, stableSeed(id)),
    position: { x: THREE.MathUtils.clamp(finite(input.position?.x ?? input.x), -8, 8),
      z: THREE.MathUtils.clamp(finite(input.position?.z ?? input.z), -8, 8), yaw: finite(input.position?.yaw ?? input.heading) } };
}

/** Browser-only renderer. Server snapshots remain the authority for actor positions. */
export function createWorld({ canvas, assetBase = '/assets/air3', onMove = (x, z) => {}, onSelect = actorId => {},
  onStatus = message => {}, onReady = () => {}, quality = 'balanced' } = {}) {
  if (!canvas?.getContext) throw new TypeError('createWorld requires an HTML canvas');
  let disposed = false, localId = null, selectedId = null, frame = 0, currentRoom = 'rooftop';
  let lastFrame = performance.now(), fpsTime = lastFrame, frameCount = 0, fps = 0;
  let navigationGoal = null, navigationMode = null, lastMoveRequest = 0;
  const errors = [], actors = new Map(), desired = new Map(), pending = new Map(), pendingSpeech = new Map();
  const audioBindings = new Map(), elementSources = new WeakMap(); let audioContext = null;
  const status = message => { if (!disposed) onStatus(message); };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(39, 1, .08, 100);
  camera.position.set(.2, 3.15, 8.2);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.03; renderer.shadowMap.enabled = quality !== 'low'; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, quality === 'low' ? 1 : 1.5));
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.05, 0); controls.enableDamping = true; controls.dampingFactor = .07;
  controls.minDistance = 2.1; controls.maxDistance = 23; controls.minPolarAngle = .25; controls.maxPolarAngle = Math.PI * .48;
  controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }; controls.update();
  const ambient = new THREE.HemisphereLight('#dfe9f2', '#8c7460', 1.1); scene.add(ambient);
  const key = new THREE.DirectionalLight('#fff0dd', 2.7); key.position.set(-3.5, 7.5, 6);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.camera.left = key.shadow.camera.bottom = -10;
  key.shadow.camera.right = key.shadow.camera.top = 10; key.shadow.camera.near = .1; key.shadow.camera.far = 30;
  key.shadow.normalBias = .018; key.shadow.bias = -.00015; key.shadow.radius = 3; scene.add(key);
  const fill = new THREE.DirectionalLight('#b6d6f5', .85); fill.position.set(6, 4, 1); scene.add(fill);
  const rim = new THREE.DirectionalLight('#f4d6ad', 1.3); rim.position.set(1, 5, -5); scene.add(rim);
  let environment;
  try { environment = createStudioEnvironment(renderer, { environmentSize: quality === 'low' ? 128 : 256 }); scene.environment = environment.texture; scene.environmentIntensity = .6; }
  catch (error) { errors.push(`Environment: ${error.message}`); }
  let room = buildRoom(scene, currentRoom);
  status('Loading the original AIR3 avatar…');
  const factory = new AvatarFactory({ renderer, camera, assetBase, quality, onStatus: status });
  const ready = factory.templatePromise.then(() => { status('Avatar assets ready'); onReady(); return api; }).catch(error => {
    errors.push(error.message); status(`Avatar loading failed: ${error.message}`); throw error;
  });
  // A caller may subscribe after mount; avoid an unhandled browser rejection.
  ready.catch(() => {});

  function updateRings() {
    for (const actor of actors.values()) actor.ring.visible = actor.id === localId || actor.id === selectedId || (actor.audioFrame?.phase || actor.speech.phase) === 'playing';
  }
  function ensureActor(state) {
    if (pending.has(state.id) || disposed) return;
    const ticket = {}; pending.set(state.id, ticket);
    status(`Preparing ${state.displayName}…`);
    factory.create(state).then(actor => {
      if (disposed || pending.get(state.id) !== ticket || !desired.has(state.id)) { actor.dispose(); return; }
      pending.delete(state.id);
      const latest = desired.get(state.id);
      if (latest.appearance.modelUrl !== state.appearance.modelUrl) { actor.dispose(); ensureActor(latest); return; }
      actors.set(state.id, actor); actor.sync(latest); scene.add(actor.root);
      if (JSON.stringify(latest.appearance) !== JSON.stringify(state.appearance)) actor.setAppearance(latest.appearance).catch(recordError);
      if (pendingSpeech.has(state.id)) actor.setSpeech(pendingSpeech.get(state.id));
      updateRings(); status(`${actors.size} avatar${actors.size === 1 ? '' : 's'} ready`);
    }).catch(error => {
      if (pending.get(state.id) === ticket) pending.delete(state.id);
      if (disposed) return;
      recordError(error); status(`Could not load ${state.displayName}: ${error.message}`);
    });
  }
  function recordError(error) { errors.push(String(error?.message || error)); if (errors.length > 20) errors.shift(); }
  function syncActors(input = []) {
    if (disposed) return;
    const rows = (Array.isArray(input) ? input : Object.values(input)).filter(Boolean).map(normalizeActor);
    const incoming = new Set(rows.map(s => s.id));
    for (const [id, actor] of actors) if (!incoming.has(id)) {
      actor.dispose(); actors.delete(id); pendingSpeech.delete(id); audioBindings.get(id)?.dispose(); audioBindings.delete(id);
    }
    for (const id of desired.keys()) if (!incoming.has(id)) { desired.delete(id); pending.delete(id); }
    for (const state of rows) {
      const previous = desired.get(state.id); desired.set(state.id, state);
      let actor = actors.get(state.id);
      if (actor && previous?.appearance.modelUrl !== state.appearance.modelUrl) { actor.dispose(); actors.delete(state.id); actor = null; }
      if (!actor) { ensureActor(state); continue; }
      actor.sync(state);
      if (JSON.stringify(previous?.appearance) !== JSON.stringify(state.appearance)) actor.setAppearance(state.appearance).catch(recordError);
      if (state.speech && typeof state.speech === 'object') actor.setSpeech(state.speech);
    }
    updateRings();
  }
  function resize() {
    if (disposed) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    renderer.setSize(Math.round(width), Math.round(height), false);
    camera.aspect = width / height; camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize); observer.observe(canvas); resize();
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2(), pickPoint = new THREE.Vector3();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let down = null;
  const pointerDown = e => { if (e.button === 0) down = { x: e.clientX, y: e.clientY, at: performance.now() }; };
  const pointerUp = e => {
    if (!down || e.button !== 0) return;
    const start = down; down = null;
    if (Math.hypot(start.x - e.clientX, start.y - e.clientY) > 6 || performance.now() - start.at > 600) return;
    const rect = canvas.getBoundingClientRect();
    pointer.set((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    let closest = null, distance = Infinity;
    for (const actor of actors.values()) {
      const p = actor.root.position, scale = actor.appearance.scale;
      const box = new THREE.Box3(new THREE.Vector3(p.x - .28, 0, p.z - .24), new THREE.Vector3(p.x + .28, 1.85 * scale, p.z + .24));
      const hit = raycaster.ray.intersectBox(box, pickPoint);
      if (hit && camera.position.distanceToSquared(hit) < distance) { closest = actor.id; distance = camera.position.distanceToSquared(hit); }
    }
    if (closest) { navigationGoal = null; selectedId = closest; updateRings(); onSelect(closest); return; }
    if (raycaster.ray.intersectPlane(floorPlane, pickPoint) && Math.abs(pickPoint.x) <= 8 && Math.abs(pickPoint.z) <= 8) {
      selectedId = null; updateRings(); navigationGoal = { x: pickPoint.x, z: pickPoint.z }; navigationMode = 'click';
    }
  };
  const contextMenu = e => e.preventDefault();
  canvas.addEventListener('pointerdown', pointerDown); canvas.addEventListener('pointerup', pointerUp); canvas.addEventListener('contextmenu', contextMenu);
  const lostContext = e => { e.preventDefault(); status('Graphics context lost. Reload this page to resume.'); recordError('WebGL context lost'); };
  canvas.addEventListener('webglcontextlost', lostContext);
  const keys = new Set();
  const keyDown = e => {
    if (e.target?.closest?.('input,textarea,select,[contenteditable="true"]') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (['w','a','s','d','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) { keys.add(e.key); e.preventDefault(); }
  };
  const keyUp = e => { keys.delete(e.key); if (!keys.size && navigationMode === 'keyboard') navigationGoal = null; };
  const blur = () => { keys.clear(); navigationGoal = null; };
  window.addEventListener('keydown', keyDown); window.addEventListener('keyup', keyUp); window.addEventListener('blur', blur);
  const keyboardDirection = new THREE.Vector3(), cameraForward = new THREE.Vector3(), cameraRight = new THREE.Vector3();
  function tick(now) {
    if (disposed) return;
    frame = requestAnimationFrame(tick);
    const dt = Math.min(.05, Math.max(0, (now - lastFrame) / 1000)); lastFrame = now;
    controls.update();
    if (localId && now - lastMoveRequest > 160) {
      const actor = actors.get(localId);
      if (actor) {
        const authoritative = desired.get(localId)?.position || actor.target;
        if (keys.size) {
          camera.getWorldDirection(cameraForward); cameraForward.y = 0; cameraForward.normalize(); cameraRight.crossVectors(cameraForward, Y_AXIS).normalize();
          keyboardDirection.set(0, 0, 0);
          if (keys.has('w') || keys.has('ArrowUp')) keyboardDirection.add(cameraForward);
          if (keys.has('s') || keys.has('ArrowDown')) keyboardDirection.sub(cameraForward);
          if (keys.has('d') || keys.has('ArrowRight')) keyboardDirection.add(cameraRight);
          if (keys.has('a') || keys.has('ArrowLeft')) keyboardDirection.sub(cameraRight);
          navigationMode = 'keyboard';
          if (keyboardDirection.lengthSq()) {
            keyboardDirection.normalize().multiplyScalar(1.5);
            navigationGoal = { x: authoritative.x + keyboardDirection.x, z: authoritative.z + keyboardDirection.z };
          } else navigationGoal = null;
        }
        if (navigationGoal) {
          const seconds = lastMoveRequest ? (now - lastMoveRequest) / 1000 : .16;
          const step = nextNavigationStep(authoritative, navigationGoal, seconds);
          if (step) { onMove(step.x, step.z); lastMoveRequest = now; }
          else navigationGoal = null;
        }
      }
    }
    for (const actor of actors.values()) {
      const audio = audioBindings.get(actor.id); if (audio) actor.audioFrame = audio.sample(now);
      actor.update(dt, now);
    }
    if (audioBindings.size) updateRings();
    renderer.render(scene, camera); frameCount++;
    if (now - fpsTime > 1000) { fps = Math.round(frameCount * 1000 / (now - fpsTime)); frameCount = 0; fpsTime = now; }
  }
  const Y_AXIS = new THREE.Vector3(0, 1, 0);
  const api = {
    ready, syncActors, resize,
    setRoom(id) {
      const value = typeof id === 'object' ? id.template || id.id : id;
      if (disposed || value === currentRoom) return;
      navigationGoal = null; keys.clear();
      currentRoom = String(value || 'rooftop'); room.dispose(); room = buildRoom(scene, currentRoom);
      const night = room.id === 'after-dark' || room.id === 'rooftop';
      key.intensity = night ? 2.7 : 3.0; fill.intensity = night ? .85 : 1.0;
      rim.color.set(room.id === 'after-dark' ? '#c4b0f5' : '#f4d6ad');
    },
    setLocalActor(id) { localId = id == null ? null : String(id); navigationGoal = null; updateRings(); },
    previewAppearance(appearance, id = localId) {
      if (!id) return Promise.resolve(false);
      const state = desired.get(String(id)); if (!state) return Promise.resolve(false);
      const next = normalizeAppearance({ ...state.appearance, ...appearance }, stableSeed(id));
      if (next.modelUrl !== state.appearance.modelUrl) { syncActors([...desired.values()].map(a => a.id === id ? { ...a, appearance: next } : a)); return Promise.resolve(true); }
      return actors.get(String(id))?.setAppearance(next).then(() => true) || Promise.resolve(false);
    },
    setSpeech(id, speech) { id = String(id); pendingSpeech.set(id, speech); actors.get(id)?.setSpeech(speech); updateRings(); },
    attachAudio(id, media, options = {}) {
      id = String(id); if (disposed) return () => {};
      try {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) throw new Error('Web Audio is unavailable');
        audioContext ||= new Context();
        audioBindings.get(id)?.dispose();
        const envelope = createAudioEnvelope(audioContext, media, { ...options, elementSources });
        audioBindings.set(id, envelope); audioContext.resume().catch(recordError);
        return () => {
          envelope.dispose();
          if (audioBindings.get(id) === envelope) { audioBindings.delete(id); const actor = actors.get(id); if (actor) actor.audioFrame = null; updateRings(); }
        };
      } catch (error) { recordError(error); status(`Audio animation unavailable: ${error.message}`); return () => {}; }
    },
    gesture(id, type = 'wave') { actors.get(String(id))?.gesture(type); },
    focusActor(id) {
      const actor = actors.get(String(id)); if (!actor) return false;
      const offset = camera.position.clone().sub(controls.target).normalize().multiplyScalar(3.3);
      controls.target.copy(actor.root.position).add(new THREE.Vector3(0, 1.16, 0));
      camera.position.copy(controls.target).add(offset); controls.update(); return true;
    },
    setQuality(next) {
      quality = next === 'low' ? 'low' : 'balanced'; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, quality === 'low' ? 1 : 1.5));
      renderer.shadowMap.enabled = quality !== 'low'; resize();
    },
    getScreenPositions() {
      const rect = canvas.getBoundingClientRect();
      return [...actors.values()].map(actor => {
        const p = actor.root.position.clone(); p.y = 1.76 * actor.appearance.scale + .3; p.project(camera);
        return { id: actor.id, x: (p.x + 1) * rect.width / 2, y: (1 - p.y) * rect.height / 2, visible: p.z > -1 && p.z < 1 };
      });
    },
    getDiagnostics() {
      return { renderer: renderer.capabilities.isWebGL2 ? 'WebGL2' : 'WebGL', quality, fps, actors: actors.size,
        loading: pending.size, room: room.id, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
        textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, errors: [...errors],
        capabilities: [...actors.values()].map(a => ({ id: a.id, ...a.capabilities, warnings: [...a.warnings] })),
        performanceNote: 'Live measurements for this device and view; no production capacity guarantee.' };
    },
    dispose() {
      if (disposed) return; disposed = true; cancelAnimationFrame(frame); observer.disconnect(); controls.dispose();
      canvas.removeEventListener('pointerdown', pointerDown); canvas.removeEventListener('pointerup', pointerUp);
      canvas.removeEventListener('contextmenu', contextMenu); canvas.removeEventListener('webglcontextlost', lostContext);
      window.removeEventListener('keydown', keyDown); window.removeEventListener('keyup', keyUp); window.removeEventListener('blur', blur);
      for (const actor of actors.values()) actor.dispose(); actors.clear(); desired.clear(); pending.clear(); pendingSpeech.clear();
      for (const audio of audioBindings.values()) audio.dispose(); audioBindings.clear(); audioContext?.close().catch(() => {});
      room.dispose(); factory.dispose(); environment?.dispose(); key.shadow.map?.dispose(); renderer.dispose();
    },
  };
  frame = requestAnimationFrame(tick);
  return api;
}
