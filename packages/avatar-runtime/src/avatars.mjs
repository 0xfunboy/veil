import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { Air3AvatarRig } from './vendor/air3/air3-avatar.mjs';
import { Air3MocapLocomotion } from './vendor/air3/air3-locomotion.mjs';
import { solveTwoBoneIK } from './vendor/air3/air3-stage-motion.mjs';
import { applyAvatarMaterials } from './vendor/air3/avatar-materials.mjs';
import { createAir3Hair } from './vendor/air3/air3-hair.mjs';
import { createHairWardrobe } from './vendor/air3/air3-hair-wardrobe.mjs';
import { createClothingController } from './vendor/air3/air3-clothing.mjs';
import { createFootwearController } from './vendor/air3/air3-footwear.mjs';
import { normalizeAppearance, stableSeed } from './presets.mjs';

const clamp = THREE.MathUtils.clamp;
const Y = new THREE.Vector3(0, 1, 0);
const MOUTH_TO_VRM = { A: null, B: 'ih', C: 'ee', D: 'aa', E: 'oh', F: 'ou', G: 'ih', H: 'aa', X: null };
const EXPRESSIONS = ['aa', 'ih', 'ou', 'ee', 'oh'];

function resources(root) {
  const geometries = new Set(), materials = new Set(), textures = new Set(), skeletons = new Set();
  root.traverse(n => {
    if (n.geometry) geometries.add(n.geometry);
    if (n.skeleton) skeletons.add(n.skeleton);
    for (const m of n.material ? (Array.isArray(n.material) ? n.material : [n.material]) : []) {
      materials.add(m); for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
    }
  });
  return { geometries, materials, textures, skeletons };
}
function disposeResources(r, { textures = true, geometryFilter = () => true } = {}) {
  for (const g of r.geometries) if (geometryFilter(g)) g.dispose();
  for (const m of r.materials) m.dispose();
  for (const s of r.skeletons) s.dispose();
  if (textures) for (const t of r.textures) t.dispose();
}
function normalizeModel(root, group, targetHeight = 1.76) {
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3();
  root.traverse(n => { if (n.isMesh && n.visible) bounds.union(new THREE.Box3().setFromObject(n, true)); });
  if (bounds.isEmpty() || !Number.isFinite(bounds.max.y) || bounds.max.y - bounds.min.y < .01) throw new Error('Avatar has no finite visible geometry');
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  root.position.x -= center.x; root.position.y -= bounds.min.y; root.position.z -= center.z;
  group.scale.setScalar(targetHeight / size.y); group.add(root);
  return targetHeight / size.y;
}
function createLabel(text) {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 96;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, depthWrite: false, depthTest: false, transparent: true, toneMapped: false });
  const sprite = new THREE.Sprite(material); sprite.scale.set(1.6, .3, 1); sprite.position.y = 2.08; sprite.renderOrder = 100;
  const update = value => {
    ctx.clearRect(0, 0, 512, 96); ctx.fillStyle = 'rgba(14,20,30,.72)';
    ctx.beginPath(); ctx.roundRect(24, 18, 464, 58, 29); ctx.fill();
    ctx.font = '500 31px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#f5f1e8';
    ctx.fillText(String(value).slice(0, 28), 256, 48, 426); texture.needsUpdate = true;
  };
  update(text);
  return { sprite, update, dispose() { texture.dispose(); material.dispose(); } };
}

/** Independent animation state; preserve immutable source buffers and maps. */
export function cloneAir3Template(template) {
  const root = cloneSkeleton(template.scene);
  root.traverse(n => {
    if (!n.isMesh) return;
    if (n.name.startsWith('brows__') || n.name === 'body__root_mesh') n.geometry = n.geometry.clone();
    n.material = Array.isArray(n.material) ? n.material.map(m => m.clone()) : n.material.clone();
    n.castShadow = n.receiveShadow = true;
  });
  return { ...template, scene: root };
}

/** Fetch the heavy AIR3 template once per world. Clones share immutable geometry/maps. */
export class AvatarFactory {
  constructor({ renderer, camera, assetBase = '/assets/air3', quality = 'balanced', onStatus = () => {} }) {
    this.renderer = renderer; this.camera = camera; this.assetBase = assetBase.replace(/\/$/, ''); this.quality = quality;
    this.onStatus = onStatus; this.textures = new Map(); this.disposed = false;
    this.loader = new GLTFLoader(); this.template = null;
    this.templatePromise = this.loader.loadAsync(`${this.assetBase}/models/AIR3-runtime.glb`).then(gltf => {
      if (this.disposed) { disposeResources(resources(gltf.scene)); throw new Error('World was disposed'); }
      this.template = gltf; this.templateResources = resources(gltf.scene);
      return gltf;
    });
  }
  async create(state) {
    const appearance = normalizeAppearance(state.appearance, stableSeed(state.id));
    const actor = new Actor(state, appearance);
    try {
      if (appearance.modelUrl) await this.loadImported(actor, appearance);
      else await this.loadAir3(actor, appearance);
      actor.root.add(actor.presentation); actor.loaded = true;
      actor.capabilities = Object.freeze({ ...actor.capabilities });
      return actor;
    } catch (error) { actor.dispose(); throw error; }
  }
  async loadAir3(actor, appearance) {
    const template = await this.templatePromise;
    if (this.disposed) throw new Error('World was disposed');
    // Brows deform on CPU and the body index is masked by interchangeable clothes.
    // Every other source geometry and every original texture remains shared.
    const gltf = cloneAir3Template(template), root = gltf.scene;
    actor.model = root; actor.kind = 'air3';
    actor.sharedGeometry = this.templateResources.geometries;
    actor.materials = await applyAvatarMaterials(gltf, { renderer: this.renderer, assetBase: this.assetBase,
      quality: this.quality, sharedTextureCache: this.textures });
    const hair = createAir3Hair(root, { quality: this.quality });
    actor.legacyHair = hair;
    actor.rig = new Air3AvatarRig(gltf);
    actor.rig.setCameraTarget(this.camera);
    actor.rig.setEmotion('warm', .22);
    actor.baseScale = normalizeModel(root, actor.presentation);
    actor.locomotion = new Air3MocapLocomotion(actor.rig);
    actor.locomotion.setClip('walk');
    actor.rig.setBodyPoseLayer(() => {
      actor.locomotion.apply(actor.walkWeight, actor.walkWeight * .85);
      actor.applyAir3Gesture();
      return actor.walkWeight;
    });
    // Optional clothing failures do not replace the real avatar with a placeholder.
    const wardrobe = await Promise.allSettled([
      createHairWardrobe(root, { renderer: this.renderer, quality: this.quality, legacyHair: hair,
        assetBase: this.assetBase, style: appearance.hairStyle, color: appearance.hairColor }),
      createClothingController({ avatarRoot: root, rig: actor.rig, assetBase: `${this.assetBase}/clothing/` }),
      createFootwearController({ avatarRoot: root, rig: actor.rig, assetBase: `${this.assetBase}/footwear/` }),
    ]);
    ['hair', 'clothing', 'footwear'].forEach((key, i) => {
      if (wardrobe[i].status === 'fulfilled') actor[key] = wardrobe[i].value;
      else actor.warnings.push(`${key}: ${wardrobe[i].reason.message}`);
    });
    actor.capabilities = { model: 'AIR3 supplied skeletal avatar', facialRig: true, lipSync: 'skeletal cues or audio amplitude',
      animation: 'supplied idle/talk captures and ACCAD walking capture', customization: 'material and wardrobe variants of one anatomical base',
      imported: false };
    await actor.setAppearance(appearance);
  }
  async loadImported(actor, appearance) {
    const url = new URL(appearance.modelUrl, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/assets/')) throw new Error('Only registered same-origin avatar assets are supported');
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(value => {
      if (/^(blob:|data:)/.test(value)) return value;
      const candidate = new URL(value, location.href);
      if (candidate.href === url.href) return candidate.href;
      throw new Error('Imported avatars must contain all textures and buffers; external resources are blocked');
    });
    const loader = new GLTFLoader(manager).register(parser => new VRMLoaderPlugin(parser));
    const gltf = await loader.loadAsync(url.href);
    actor.model = gltf.scene; actor.vrm = gltf.userData.vrm || null; actor.kind = actor.vrm ? 'vrm' : 'glb';
    if (actor.vrm) {
      VRMUtils.rotateVRM0(actor.vrm);
      actor.vrm.humanoid.autoUpdateHumanBones = true;
      actor.vrm.lookAt && (actor.vrm.lookAt.target = this.camera);
      actor.captureHumanoidRest();
      actor.applyHumanoidPose(0, 0);
      actor.vrm.update(0);
    }
    actor.model.traverse(n => { if (n.isMesh) { n.castShadow = n.receiveShadow = true; n.frustumCulled = false; } });
    actor.baseScale = normalizeModel(actor.model, actor.presentation);
    actor.morphs = [];
    actor.model.traverse(n => {
      if (!n.isMesh || !n.morphTargetDictionary) return;
      const entries = Object.entries(n.morphTargetDictionary);
      const jaw = entries.find(([name]) => /^(jawopen|mouthopen|viseme_aa|aa|a)$/i.test(name));
      const blink = entries.find(([name]) => /^(blink|eyesclosed|eyeblink)$/i.test(name));
      if (jaw || blink) actor.morphs.push({ mesh: n, jaw: jaw?.[1], blink: blink?.[1] });
    });
    if (gltf.animations.length && !actor.vrm) {
      actor.mixer = new THREE.AnimationMixer(actor.model);
      actor.idleClip = gltf.animations.find(c => /idle/i.test(c.name)) || gltf.animations[0];
      actor.walkClip = gltf.animations.find(c => /walk/i.test(c.name));
      actor.activeAction = actor.mixer.clipAction(actor.idleClip).play();
    }
    actor.capabilities = { model: actor.vrm ? 'Imported VRM humanoid' : 'Imported GLB', imported: true,
      facialRig: !!actor.vrm?.expressionManager || actor.morphs.some(m => m.jaw !== undefined),
      lipSync: actor.vrm?.expressionManager ? 'VRM aa/ih/ou/ee/oh expressions' : actor.morphs.some(m => m.jaw !== undefined) ? 'supported jaw morph, audio amplitude' : 'unsupported by this model',
      animation: actor.vrm ? 'procedural humanoid posture, gait and gestures' : gltf.animations.length ? 'embedded animation clips' : 'no compatible skeletal animation',
      customization: 'source model anatomy; full editor export or another model required for topology changes' };
    actor.presentation.scale.setScalar(actor.baseScale * appearance.scale);
  }
  dispose() {
    this.disposed = true;
    if (this.templateResources) disposeResources(this.templateResources);
    for (const promise of this.textures.values()) promise.then(t => t.dispose()).catch(() => {});
    this.textures.clear();
  }
}

export class Actor {
  constructor(state, appearance) {
    this.id = state.id; this.state = state; this.appearance = appearance; this.kind = 'loading';
    this.root = new THREE.Group(); this.root.name = `Actor ${state.id}`; this.presentation = new THREE.Group();
    this.target = new THREE.Vector3(); this.root.position.set(state.position.x, 0, state.position.z); this.target.copy(this.root.position);
    this.root.rotation.y = state.position.yaw || 0; this.targetYaw = this.root.rotation.y;
    this.walkWeight = 0; this.speed = 0; this.time = stableSeed(this.id) % 37; this.gaitPhase = 0;
    this.speech = { phase: 'idle', amplitude: 0 }; this.speechReceivedAt = performance.now();
    this.loaded = false; this.disposed = false; this.warnings = []; this.capabilities = {};
    this.label = createLabel(state.displayName || 'Guest'); this.root.add(this.label.sprite);
    const ringMaterial = new THREE.MeshBasicMaterial({ color: appearance.accent, transparent: true, opacity: .7, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(.32, .35, 48), ringMaterial); this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = .022; this.ring.visible = false; this.root.add(this.ring);
  }
  sync(state) {
    if (state.displayName !== this.state.displayName) this.label.update(state.displayName || 'Guest');
    this.state = state;
    this.target.set(clamp(state.position.x, -8, 8), 0, clamp(state.position.z, -8, 8));
    this.targetYaw = state.position.yaw || 0;
  }
  async setAppearance(input) {
    const next = normalizeAppearance(input, stableSeed(this.id)); this.appearance = next;
    this.ring.material.color.set(next.accent);
    this.presentation.scale.setScalar((this.baseScale || 1) * next.scale);
    this.label.sprite.position.y = 1.76 * next.scale + .30;
    if (this.kind !== 'air3') return;
    const serial = this.appearanceSerial = (this.appearanceSerial || 0) + 1;
    const changes = [this.hair?.setStyle(next.hairStyle), this.hair?.setColor(next.hairColor), this.clothing?.setStyle(next.outfitStyle)];
    const results = await Promise.allSettled(changes);
    for (const result of results) if (result.status === 'rejected') this.warnings.push(result.reason.message);
    if (this.disposed || serial !== this.appearanceSerial) return;
    this.model.traverse(n => {
      if (!n.isMesh) return;
      for (const m of Array.isArray(n.material) ? n.material : [n.material]) {
        if (!m.color) continue;
        m.userData.veilBaseColor ||= m.color.clone();
        const surface = m.userData.air3Surface || '';
        if (m.userData.air3Cotton || /shirt|skirt|cloth/.test(surface) || /cotton|shirt|skirt/i.test(m.name)) m.color.set(next.color);
        else if (/skin/.test(surface)) {
          m.color.copy(m.userData.veilBaseColor);
          if (next.skinTone === 'warm') m.color.multiply(new THREE.Color('#e1bb9c'));
          if (next.skinTone === 'deep') m.color.multiply(new THREE.Color('#a47856'));
        }
      }
    });
  }
  setSpeech(speech) {
    const phase = speech.phase || (speech.active ? 'playing' : 'idle');
    this.speech = { amplitude: 0, ...speech, phase }; this.speechReceivedAt = performance.now();
  }
  speechAt(now) {
    const state = { ...this.speech }; const age = Math.max(0, (now - this.speechReceivedAt) / 1000);
    const elapsed = typeof state.getElapsed === 'function' ? state.getElapsed() : (state.elapsed || 0) + age;
    if (Array.isArray(state.mouthCues)) {
      const cue = state.mouthCues.find(c => elapsed >= c.start && elapsed < c.end);
      state.mouthCue = cue?.value || 'X';
    }
    if (state.duration && elapsed > state.duration) state.phase = 'idle';
    if (this.audioFrame) { state.phase = this.audioFrame.phase; state.amplitude = this.audioFrame.amplitude; }
    // Only actual input amplitude/cues animate the mouth. A speaking badge alone
    // does not fabricate phonetic timing; idle/talk gestures still communicate turns.
    state.amplitude = clamp(Number(state.amplitude) || 0, 0, 1);
    state.bodyGestures = this.walkWeight < .3;
    return state;
  }
  gesture(type = 'wave') { this.gestureState = { type, start: this.time, duration: type === 'dance' ? 4 : 2.3 }; }
  applyAir3Gesture() {
    if (!this.gestureState || !this.rig) return;
    const age = this.time - this.gestureState.start, duration = this.gestureState.duration;
    if (age > duration) { this.gestureState = null; return; }
    const weight = Math.min(1, age / .32, (duration - age) / .35) * (1 - this.walkWeight);
    const bones = this.rig.bodyBones; const right = this.gestureState.type !== 'cheer' ? ['r'] : ['r', 'l'];
    this.root.updateMatrixWorld(true);
    for (const side of right) {
      const sign = side === 'r' ? -1 : 1;
      const local = new THREE.Vector3(sign * (.38 + Math.sin(age * 10) * .07), 1.61, .20);
      const pole = new THREE.Vector3(sign * .68, 1.28, .17);
      local.applyMatrix4(this.root.matrixWorld); pole.applyMatrix4(this.root.matrixWorld);
      solveTwoBoneIK(bones.get(`upperarm_${side}`), bones.get(`lowerarm_${side}`), bones.get(`hand_${side}`), local, pole, { weight });
    }
    if (this.gestureState.type === 'dance') {
      const pelvis = bones.get('pelvis'); if (pelvis) pelvis.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(Y, Math.sin(age * 5) * .12 * weight));
    }
  }
  captureHumanoidRest() {
    this.humanBones = new Map();
    for (const name of ['hips','spine','chest','head','neck','leftUpperArm','leftLowerArm','rightUpperArm','rightLowerArm','leftUpperLeg','leftLowerLeg','rightUpperLeg','rightLowerLeg','leftHand','rightHand']) {
      const bone = this.vrm.humanoid.getNormalizedBoneNode(name);
      if (bone) this.humanBones.set(name, { bone, q: bone.quaternion.clone(), p: bone.position.clone() });
    }
  }
  applyHumanoidPose(dt, speed) {
    if (!this.humanBones) return;
    for (const { bone, q, p } of this.humanBones.values()) { bone.quaternion.copy(q); bone.position.copy(p); }
    const rotate = (name, x, y, z) => { const row = this.humanBones.get(name); if (row) row.bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z))); };
    this.gaitPhase += dt * (4.4 + Math.min(speed, 2) * 2);
    const gait = Math.sin(this.gaitPhase) * .34 * this.walkWeight;
    rotate('leftUpperArm', -gait * .55, 0, -1.25); rotate('rightUpperArm', gait * .55, 0, 1.25);
    rotate('leftLowerArm', -.11, 0, -.10); rotate('rightLowerArm', -.11, 0, .10);
    rotate('leftUpperLeg', gait, 0, 0); rotate('rightUpperLeg', -gait, 0, 0);
    rotate('leftLowerLeg', Math.max(0, -gait) * 1.3, 0, 0); rotate('rightLowerLeg', Math.max(0, gait) * 1.3, 0, 0);
    rotate('chest', Math.sin(this.time * 1.45) * .006, Math.sin(this.time * .43) * .012, 0);
    if (this.gestureState) {
      const age = this.time - this.gestureState.start;
      if (age > this.gestureState.duration) this.gestureState = null;
      else {
        const amount = Math.min(1, age / .3, (this.gestureState.duration - age) / .3);
        rotate('rightUpperArm', 0, 0, -2.15 * amount); rotate('rightLowerArm', 0, Math.sin(age * 10) * .30 * amount, -.75 * amount);
        if (this.gestureState.type === 'cheer') { rotate('leftUpperArm', 0, 0, 2.15 * amount); rotate('leftLowerArm', 0, 0, .75 * amount); }
      }
    }
  }
  update(dt, now) {
    if (this.disposed || !this.loaded) return;
    this.time += dt;
    const distance = this.root.position.distanceTo(this.target);
    const step = Math.min(distance, dt * Math.min(2.2, .6 + distance * 4.8));
    const desiredSpeed = distance > .018 ? step / Math.max(dt, .001) : 0;
    this.speed = THREE.MathUtils.damp(this.speed, desiredSpeed, 10, dt);
    if (distance > .006) this.root.position.lerp(this.target, step / distance);
    this.walkWeight = THREE.MathUtils.damp(this.walkWeight, this.speed > .06 ? Math.min(1, this.speed / .55) : 0, 9, dt);
    const yawDelta = Math.atan2(Math.sin(this.targetYaw - this.root.rotation.y), Math.cos(this.targetYaw - this.root.rotation.y));
    this.root.rotation.y += yawDelta * (1 - Math.exp(-9 * dt));
    const speech = this.speechAt(now);
    if (this.rig) {
      this.locomotion.advance(dt, this.speed / Math.max(.1, this.locomotion.referenceWalkSpeed));
      this.rig.setSpeech(speech); this.rig.update(dt);
      if (this.hair) this.hair.update(dt); else this.legacyHair?.update(dt);
      this.clothing?.update(dt); this.footwear?.update(dt);
    } else if (this.vrm) {
      this.applyHumanoidPose(dt, this.speed);
      const manager = this.vrm.expressionManager;
      if (manager) {
        for (const name of EXPRESSIONS) manager.setValue(name, 0);
        const open = speech.phase === 'playing';
        if (open && speech.mouthWeights) {
          const weights = Object.fromEntries(EXPRESSIONS.map(name => [name, 0]));
          for (const [cue, value] of Object.entries(speech.mouthWeights)) { const key = MOUTH_TO_VRM[cue] || (EXPRESSIONS.includes(cue) ? cue : null); if (key) weights[key] += Number(value) || 0; }
          for (const [key, value] of Object.entries(weights)) manager.setValue(key, clamp(value, 0, 1));
        } else if (open && speech.mouthCue) {
          const key = MOUTH_TO_VRM[speech.mouthCue]; if (key) manager.setValue(key, .35 + speech.amplitude * .45);
        } else manager.setValue('aa', open ? speech.amplitude * .65 : 0);
        const blinkAge = this.time % 4.9;
        manager.setValue('blink', blinkAge < .16 ? Math.sin(blinkAge / .16 * Math.PI) : 0);
      }
      this.vrm.update(dt);
    } else {
      if (this.mixer) {
        const clip = this.walkWeight > .35 && this.walkClip ? this.walkClip : this.idleClip;
        const action = this.mixer.clipAction(clip);
        if (action !== this.activeAction) { action.reset().play(); this.activeAction.crossFadeTo(action, .25, false); this.activeAction = action; }
        this.mixer.update(dt);
      }
      for (const { mesh, jaw, blink } of this.morphs || []) {
        if (jaw !== undefined) mesh.morphTargetInfluences[jaw] = speech.phase === 'playing' ? speech.amplitude * .65 : 0;
        if (blink !== undefined) { const t = this.time % 4.9; mesh.morphTargetInfluences[blink] = t < .16 ? Math.sin(t / .16 * Math.PI) : 0; }
      }
    }
    this.ring.material.opacity = speech.phase === 'playing' ? .9 : .48;
  }
  dispose() {
    if (this.disposed) return; this.disposed = true; this.appearanceSerial++;
    this.rig?.dispose(); this.mixer?.stopAllAction(); this.mixer?.uncacheRoot(this.model);
    this.hair?.dispose(); if (!this.hair) this.legacyHair?.dispose(); this.clothing?.dispose(); this.footwear?.dispose();
    if (this.model) disposeResources(resources(this.model), { textures: this.kind !== 'air3', geometryFilter: g => !this.sharedGeometry?.has(g) });
    this.materials?.dispose(); this.label.dispose(); this.ring.geometry.dispose(); this.ring.material.dispose(); this.root.removeFromParent();
  }
}
