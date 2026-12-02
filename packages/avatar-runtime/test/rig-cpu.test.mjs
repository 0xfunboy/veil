import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { cloneAir3Template } from '../src/avatars.mjs';
import { Air3AvatarRig } from '../src/vendor/air3/air3-avatar.mjs';
import { Air3MocapLocomotion } from '../src/vendor/air3/air3-locomotion.mjs';

// This is CPU-only testing of the ACTUAL supplied GLB and animation buffers.
// Empty texture objects replace image decoding; no GPU/image quality is tested.
async function sourceTemplate() {
  const loader = new GLTFLoader();
  loader.register(parser => {
    parser.loadTextureImage = async index => {
      const texture = new THREE.Texture(); texture.name = `CPU-only image placeholder ${index}`;
      parser.associations.set(texture, { textures: index }); return texture;
    };
    return { name: 'VEIL_TEST_CPU_GEOMETRY_ONLY' };
  });
  const bytes = await readFile(new URL('../../../apps/client/public/assets/air3/models/AIR3-runtime.glb', import.meta.url));
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}

test('three real AIR3 clones retain independent bones and facial state during talk/idle/walk', async () => {
  const template = await sourceTemplate();
  const clones = Array.from({ length: 3 }, () => cloneAir3Template(template));
  const rigs = clones.map(gltf => new Air3AvatarRig(gltf));
  const [talk, idle, walking] = rigs;
  assert.equal(talk.bodyBones.size, 342);
  assert.ok(rigs.every(rig => rig.face.ready && rig.extendedMeshes === 7));
  assert.notEqual(talk.bodyBones.get('head'), idle.bodyBones.get('head'));
  const bodyA = clones[0].scene.getObjectByName('body__root_mesh');
  const bodyB = clones[1].scene.getObjectByName('body__root_mesh');
  assert.notEqual(bodyA.geometry, bodyB.geometry, 'mutable wardrobe masks must be actor-local');
  let shared = 0;
  clones[0].scene.traverse(n => {
    if (!n.isMesh || n.name.startsWith('brows__') || n.name === 'body__root_mesh') return;
    const sibling = clones[1].scene.getObjectByName(n.name);
    assert.equal(n.geometry, sibling.geometry, `immutable geometry is shared: ${n.name}`); shared++;
    assert.notEqual(n.material, sibling.material, `material is actor-local: ${n.name}`);
  });
  assert.ok(shared > 4);
  talk.setSpeech({ phase: 'playing', mouthCue: 'D', amplitude: .7 });
  idle.setSpeech({ phase: 'idle', amplitude: 0 });
  const walk = new Air3MocapLocomotion(walking); assert.ok(walk.ready); walk.setClip('walk');
  walking.setBodyPoseLayer(() => { walk.apply(1, .85); return 1; });
  for (let frame = 0; frame < 180; frame++) {
    walk.advance(1 / 60, 1);
    for (const rig of rigs) rig.update(1 / 60);
  }
  assert.ok(talk.face.currentPose.jaw > .2, 'supplied jaw articulation receives the cue');
  assert.ok(idle.face.currentPose.jaw < .0001, 'a speaking neighbor must not animate this mouth');
  assert.ok(walk.time > 0);
  for (const rig of rigs) {
    for (const bone of rig.bodyBones.values()) assert.ok(bone.matrixWorld.elements.every(Number.isFinite), bone.name);
    const head = rig.bodyBones.get('head').getWorldPosition(new THREE.Vector3());
    assert.ok(head.y > 1 && head.y < 2, `source metre units preserved: head.y=${head.y}`);
    assert.equal(rig.diagnostics().preservedSkinInfluences, 12);
  }
  const jawBefore = idle.root.getObjectByName('face__FACIAL_C_Jaw').quaternion.clone();
  talk.setSpeech({ phase: 'playing', mouthCue: 'F', amplitude: .5 }); talk.update(.1);
  assert.ok(idle.root.getObjectByName('face__FACIAL_C_Jaw').quaternion.equals(jawBefore));
  for (const rig of rigs) rig.dispose();
});

test('extended skin shader patch composes against the installed Three shader chunks', async () => {
  const gltf = cloneAir3Template(await sourceTemplate());
  const rig = new Air3AvatarRig(gltf);
  let checked = 0;
  gltf.scene.traverse(n => {
    if (!n.isMesh || !n.userData.air3ExtendedSkinning) return;
    const shader = { vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader, uniforms: {} };
    n.material.onBeforeCompile(shader, null);
    assert.match(shader.vertexShader, /air3SkinMatrix/);
    assert.match(shader.vertexShader, /attribute vec4 weights_1/);
    assert.doesNotMatch(shader.vertexShader, /#include <skinning_vertex>/);
    assert.ok(typeof n.material.customProgramCacheKey() === 'string'); checked++;
  });
  assert.equal(checked, 7); rig.dispose();
});
