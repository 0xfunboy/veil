import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// VEIL room composition. Uses the original AIR3 material/lighting approach,
// with new geometry and no project logos, trading screens or remote assets.
const C = c => new THREE.Color(c);
function material(color, roughness = .7, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}
function box(group, size, pos, mat, radius = .04) {
  const geometry = radius ? new RoundedBoxGeometry(...size, 2, radius) : new THREE.BoxGeometry(...size);
  const mesh = new THREE.Mesh(geometry, mat); mesh.position.set(...pos);
  mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); return mesh;
}
function cylinder(group, r, height, pos, mat, rTop = r) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, r, height, 36), mat);
  mesh.position.set(...pos); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); return mesh;
}
function grainTexture(type = 'wood') {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = type === 'wood' ? '#a28a6c' : '#afaaa0'; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 160; i++) {
    const x = (i * 29.71) % 256;
    ctx.strokeStyle = `rgba(${type === 'wood' ? '43,28,17' : '55,48,42'},${.025 + (i % 5) * .012})`;
    ctx.lineWidth = (i % 3) + .4; ctx.beginPath(); ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + Math.sin(i) * 9, 80, x + Math.cos(i) * 12, 150, x + 5, 256); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(3, 3); return tex;
}
function sofa(group, x, z, yaw, cloth, wood) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yaw; group.add(g);
  box(g, [2.9, .22, 1.03], [0, .24, 0], wood, .08);
  box(g, [2.72, .25, .9], [0, .48, .03], cloth, .12);
  box(g, [2.84, .72, .27], [0, .73, -.44], cloth, .12);
  box(g, [.23, .5, 1.05], [-1.4, .6, 0], cloth, .09);
  box(g, [.23, .5, 1.05], [1.4, .6, 0], cloth, .09);
  for (const px of [-1.15, 1.15]) for (const pz of [-.32, .32]) cylinder(g, .045, .2, [px, .1, pz], wood);
  const cushion = material('#bdb09b');
  box(g, [.55, .55, .19], [-.85, .8, -.20], cushion, .12).rotation.z = -.14;
  box(g, [.5, .5, .2], [.87, .78, -.20], cushion, .12).rotation.z = .18;
}
function plant(group, x, z, size = 1) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(size); group.add(g);
  cylinder(g, .32, .6, [0, .3, 0], material('#a1937d'), .4);
  cylinder(g, .03, 1.25, [0, 1.13, 0], material('#4c4430'));
  const leaf = material('#435842', .83);
  for (let i = 0; i < 12; i++) {
    const angle = i * 2.399; const r = .25 + (i % 3) * .1;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), leaf);
    mesh.scale.set(.10, .38, .025); mesh.position.set(Math.cos(angle) * r, .95 + (i % 5) * .19, Math.sin(angle) * r);
    mesh.rotation.set(.45 * Math.cos(angle), angle, -.7 * Math.sin(angle)); mesh.castShadow = true; g.add(mesh);
  }
}
function lightStrip(group, start, length, color = '#f5d297', axis = 'x') {
  const m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4, roughness: .5 });
  const size = axis === 'x' ? [length, .018, .018] : [.018, .018, length];
  const line = box(group, size, start, m, 0); line.castShadow = false;
}
function sign(group, text, x, y, z, color = '#e6d6b9', width = 2.6) {
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 256;
  const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, 1024, 256); ctx.fillStyle = color;
  ctx.font = '300 125px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 512, 130);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 4), m); mesh.position.set(x, y, z); group.add(mesh);
}
function skyline(group, night = true) {
  const wall = material(night ? '#172435' : '#b5b7b4', .85);
  const lit = new THREE.MeshBasicMaterial({ color: night ? '#d5b773' : '#dfe7e9', toneMapped: false });
  for (let i = 0; i < 22; i++) {
    const x = -22 + i * 2; const h = 2.2 + ((i * 7) % 9) * .65; const z = -14 - (i % 3) * 1.5;
    box(group, [1.1 + (i % 4) * .28, h, 1.4], [x, h / 2 - .3, z], wall, .025);
    if (night) for (let j = 0; j < Math.floor(h / .55); j++) for (let k = 0; k < 2; k++) {
      if ((i + j * 3 + k) % 4 === 0) continue;
      const win = box(group, [.18, .15, .015], [x - .28 + k * .55, j * .55 + .4, z + .72], lit, 0); win.castShadow = false;
    }
  }
}
function art(group, x, z, palette, rotation = 0) {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 640;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = palette[0]; ctx.fillRect(0, 0, 512, 640);
  ctx.fillStyle = palette[1]; ctx.beginPath(); ctx.arc(240, 250, 165, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = palette[2]; ctx.fillRect(70, 320, 310, 185); ctx.fillStyle = palette[3]; ctx.fillRect(300, 75, 65, 440);
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group(); g.position.set(x, 2.1, z); g.rotation.y = rotation; group.add(g);
  box(g, [2, 2.5, .09], [0, 0, 0], material('#605649'), .015);
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 2.35), new THREE.MeshStandardMaterial({ map: tex, roughness: .9 }));
  pic.position.z = .055; g.add(pic);
}

export function buildRoom(scene, id = 'rooftop') {
  const template = /gallery/.test(id) ? 'gallery' : /after|dark|noir/.test(id) ? 'after-dark' : /lounge|salon|atrium/.test(id) ? 'lounge' : 'rooftop';
  const night = template === 'rooftop' || template === 'after-dark';
  const group = new THREE.Group(); group.name = `VEIL / ${template}`; scene.add(group);
  const dark = material(night ? '#2c2e36' : '#534d43', .7);
  const stone = material(night ? '#716b60' : '#c7beb0', .65); stone.map = grainTexture('stone');
  const timber = material('#72583d', .65); timber.map = grainTexture('wood');
  const brass = material('#aa8b51', .28, .78);
  const cloth = material(template === 'after-dark' ? '#51465a' : night ? '#626467' : '#827661', .9);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), stone); floor.rotation.x = -Math.PI / 2; floor.position.y = -.025; floor.receiveShadow = true; group.add(floor);
  const seam = material(night ? '#494945' : '#a7a092', .8);
  for (let x = -9; x <= 9; x += 1.5) box(group, [.009, .003, 20], [x, -.021, 0], seam, 0);
  for (let z = -9; z <= 9; z += 1.5) box(group, [20, .003, .009], [0, -.02, z], seam, 0);
  // The center remains open for movement; all hard furniture is on the perimeter.
  const rug = material(night ? '#353943' : '#a4937b', 1);
  const rugMesh = new THREE.Mesh(new THREE.CircleGeometry(4.9, 80), rug); rugMesh.rotation.x = -Math.PI / 2; rugMesh.position.y = -.014; group.add(rugMesh);
  const ring = new THREE.Mesh(new THREE.RingGeometry(4.86, 4.91, 80), brass); ring.rotation.x = -Math.PI / 2; ring.position.y = -.012; group.add(ring);
  sofa(group, -6, -.4, Math.PI / 2, cloth, dark); sofa(group, 6, -.4, -Math.PI / 2, cloth, dark);
  for (const x of [-5.7, 5.7]) {
    cylinder(group, .55, .08, [x, .66, 2.25], material('#d1c3aa', .32)); cylinder(group, .15, .62, [x, .32, 2.25], brass);
    cylinder(group, .08, .2, [x, .8, 2.25], material('#d8c9a8'));
  }
  plant(group, -6.7, -5.7, 1.1); plant(group, 6.7, -5.7, 1.3); plant(group, -6.7, 4.9, .9); plant(group, 6.7, 4.9, 1.05);
  box(group, [3.5, 1.12, .8], [4.8, .56, -6.3], timber, .06);
  box(group, [3.65, .09, 1], [4.8, 1.16, -6.3], material('#24282c', .27), .03);
  for (let i = 0; i < 5; i++) cylinder(group, .055, .24 + (i % 2) * .09, [3.7 + i * .4, 1.3, -6.3], material(['#b98d52', '#536c62', '#d3c6aa'][i % 3], .25));
  lightStrip(group, [4.8, 1.08, -5.9], 3.5);

  if (template === 'rooftop') {
    skyline(group, true);
    const glass = new THREE.MeshPhysicalMaterial({ color: '#bed5db', roughness: .1, metalness: .05, transmission: .08, transparent: true, opacity: .19, depthWrite: false });
    box(group, [17.5, 1.12, .025], [0, .6, -8.4], glass, 0);
    box(group, [.025, 1.12, 16.5], [-8.5, .6, -.15], glass, 0);
    box(group, [.025, 1.12, 16.5], [8.5, .6, -.15], glass, 0);
    box(group, [17.5, .045, .045], [0, 1.18, -8.4], brass, .01);
    lightStrip(group, [0, .08, -8.3], 17.3); lightStrip(group, [-8.35, .08, 0], 16, '#b9c8df', 'z'); lightStrip(group, [8.35, .08, 0], 16, '#b9c8df', 'z');
    for (const x of [-7.3, 7.3]) {
      cylinder(group, .045, 3.6, [x, 1.8, -4], brass);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(.36, .28, 32, 1, true), material('#bfb3a2')); shade.position.set(x, 3.5, -4); group.add(shade);
      const point = new THREE.PointLight('#ffc988', 12, 7, 2); point.position.set(x, 3.2, -4); group.add(point);
    }
    sign(group, 'VEIL', 0, 1.85, -7.9, '#dac59c', 2.1);
  } else {
    box(group, [19, 5, .3], [0, 2.5, -8.5], material(template === 'after-dark' ? '#27232d' : '#d4cbbc'), .02);
    // Open central window; side panels and vertical oak battens add depth.
    for (const x of [-6.5, 6.5]) for (let i = 0; i < 10; i++) box(group, [.065, 4.2, .12], [x - .9 + i * .2, 2.2, -8.27], timber, .01);
    box(group, [8.2, 3.55, .09], [0, 2.2, -8.23], material(night ? '#101925' : '#798d97'), .04);
    for (const x of [-4.1, 0, 4.1]) box(group, [.065, 3.6, .12], [x, 2.2, -8.12], brass, .01);
    for (const y of [.4, 4]) box(group, [8.3, .07, .13], [0, y, -8.12], brass, .01);
    lightStrip(group, [0, 4.55, -8.1], 18, template === 'after-dark' ? '#c09ae0' : '#ffe4b8');
    for (const x of [-8.5, 8.5]) {
      box(group, [.3, 5, 18], [x, 2.5, .2], material(night ? '#312c36' : '#b7aa95'), .03);
      for (const z of [-5, 0, 5]) { box(group, [.17, 2.8, .12], [x + (x > 0 ? -.22 : .22), 2.2, z], brass, .01); }
    }
    sign(group, 'V E I L', 0, 3.1, -8.01, night ? '#d7badb' : '#e9dfc8', 3.2);
    cylinder(group, 1.05, .10, [0, .74, -6.3], material('#a79a80', .32)); cylinder(group, .32, .7, [0, .35, -6.3], brass);
    const vase = new THREE.Mesh(new THREE.SphereGeometry(.2, 24, 16), material('#b2a388', .24)); vase.scale.y = 1.5; vase.position.set(0, 1.06, -6.3); group.add(vase);
    const glow = new THREE.PointLight(template === 'after-dark' ? '#bd7fd0' : '#ffdda8', 22, 12, 2); glow.position.set(0, 3, -5); group.add(glow);
    if (template === 'gallery') {
      art(group, -5.8, -8.02, ['#d6c8ad', '#253e4c', '#b97750', '#eee2c6']);
      art(group, 5.8, -8.02, ['#b8bfba', '#d8c291', '#323d4a', '#a55c46']);
      cylinder(group, .7, 1.05, [-5.5, .52, 4.5], material('#c8bfad'));
      const sculpture = new THREE.Mesh(new THREE.TorusKnotGeometry(.38, .09, 80, 12), brass); sculpture.position.set(-5.5, 1.65, 4.5); group.add(sculpture);
    }
  }
  scene.background = C(night ? '#111d2c' : '#b4c2c8'); scene.fog = new THREE.Fog(scene.background, 22, 62);
  return { id: template, root: group, floor,
    dispose() {
      const geometries = new Set(), materials = new Set(), textures = new Set();
      group.traverse(n => { if (n.geometry) geometries.add(n.geometry); for (const m of Array.isArray(n.material) ? n.material : n.material ? [n.material] : []) { materials.add(m); for (const v of Object.values(m)) if (v?.isTexture) textures.add(v); } });
      for (const g of geometries) g.dispose(); for (const m of materials) m.dispose(); for (const t of textures) t.dispose(); group.removeFromParent();
    }
  };
}
