import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const projectRoot = path.resolve(packageRoot, '../..');
const assets = path.join(projectRoot, 'apps/client/public/assets/air3');
const manifest = JSON.parse(await readFile(path.join(packageRoot, 'SOURCE_MANIFEST.json'), 'utf8'));
const glb = async filename => {
  const bytes = await readFile(filename);
  assert.equal(bytes.readUInt32LE(0), 0x46546c67, 'GLB magic');
  assert.equal(bytes.readUInt32LE(4), 2, 'GLB version');
  assert.equal(bytes.readUInt32LE(8), bytes.length, 'GLB declared length');
  assert.equal(bytes.readUInt32LE(16), 0x4e4f534a, 'first GLB chunk is JSON');
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
};

test('supplied assets retain their source bytes and all files in the extraction manifest exist', async () => {
  let originalAssets = 0;
  for (const row of manifest.files) {
    const filename = path.join(row.destination.startsWith('apps/') ? projectRoot : packageRoot, row.destination);
    const bytes = await readFile(filename);
    if (row.destination === 'src/vendor/air3/avatar-materials.mjs') continue; // documented shared-cache adaptation
    assert.equal(createHash('sha256').update(bytes).digest('hex'), row.sourceSha256, row.destination);
    if (row.destination.startsWith('apps/')) originalAssets++;
  }
  assert.equal(originalAssets, 29);
});

test('AIR3 base GLB external image references resolve inside the packaged asset directory', async () => {
  const filename = path.join(assets, 'models/AIR3-runtime.glb');
  const document = await glb(filename);
  assert.equal(document.scenes[0].extras.air3.profile, 'browser-geometry-with-skeletal-animation');
  for (const image of document.images) if (image.uri) {
    assert.doesNotMatch(image.uri, /^(https?:|\/|file:)/);
    const target = path.resolve(path.dirname(filename), image.uri);
    assert.ok(target.startsWith(assets + path.sep), 'asset reference must stay inside bundle');
    await access(target);
  }
  assert.ok(document.animations.some(clip => /idle/i.test(clip.name)));
  assert.ok(document.animations.some(clip => /talk/i.test(clip.name)));
  assert.equal(document.scenes[0].extras.air3.sourceCorrectiveCount, 29);
  assert.equal(document.scenes[0].extras.air3.rigLogicParity, false);
});

test('reconstructed material profile has all required maps, including source data textures', async () => {
  const names = ['FaceBeautyColor.webp','FaceBeautyORM.png','HairColorCoverage.webp','HairAnisotropy.png',
    'BrowsColorCoverage.webp','BrowsAnisotropy.png','LashesCoverage.png','EyeColor.webp','EyeNormal.png',
    'MouthColor.webp','MouthORM.png','ClothWeave.png','../Hair_S_UpdoBuns_CardsAtlas_Attribute.png','../data/FaceEyeLipstickMask.png'];
  for (const name of names) await access(path.resolve(assets, 'textures/render', name));
});

test('shipped replacement wardrobe GLBs have usable meshes and preserved attribution metadata', async () => {
  for (const name of ['hair/wavy.glb','clothing/crop-top.glb','footwear/boot.glb']) {
    const document = await glb(path.join(assets, name));
    assert.ok(document.meshes.length > 0, name);
    assert.ok(document.buffers[0].byteLength > 0, name);
  }
  const hair = JSON.parse(await readFile(path.join(assets, 'hair/manifest.json'), 'utf8'));
  assert.equal(hair.styles.wavy.attribution.author, 'zHairezt');
  const boot = JSON.parse(await readFile(path.join(assets, 'footwear/assets-manifest.json'), 'utf8'));
  assert.match(boot.assets.find(a => a.id === 'boot').license.license, /CC-BY-4.0/);
});
