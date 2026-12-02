export const APPEARANCE_PRESETS = Object.freeze([
  { id: 'aura', name: 'Aura', color: '#e4d3b5', accent: '#d4ad69', hairColor: 'espresso', hairStyle: 'wavy', skinTone: 'natural', outfitStyle: 'crop', scale: 1 },
  { id: 'ember', name: 'Ember', color: '#aa5a47', accent: '#f5b084', hairColor: 'copper', hairStyle: 'wavy', skinTone: 'warm', outfitStyle: 'original', scale: 1.03 },
  { id: 'nova', name: 'Nova', color: '#526a98', accent: '#9ab9f3', hairColor: 'black', hairStyle: 'legacy', skinTone: 'natural', outfitStyle: 'crop', scale: .97 },
  { id: 'sage', name: 'Sage', color: '#657969', accent: '#b6d3b2', hairColor: 'chestnut', hairStyle: 'wavy', skinTone: 'warm', outfitStyle: 'original', scale: 1 },
  { id: 'onyx', name: 'Onyx', color: '#34333d', accent: '#c4a4db', hairColor: 'black', hairStyle: 'legacy', skinTone: 'deep', outfitStyle: 'crop', scale: 1.04 },
  { id: 'lumen', name: 'Lumen', color: '#d2c8b7', accent: '#e8cc85', hairColor: 'blonde', hairStyle: 'wavy', skinTone: 'natural', outfitStyle: 'original', scale: .96 },
]);
export const ROOMS = Object.freeze([
  { id: 'rooftop', name: 'The Rooftop', description: 'City lights, open sky and late conversations.' },
  { id: 'lounge', name: 'The Lounge', description: 'Warm stone, soft seating and a place to meet.' },
  { id: 'after-dark', name: 'After Dark', description: 'A quieter room in violet and amber.' },
  { id: 'gallery', name: 'The Gallery', description: 'Sculpture, daylight and a little perspective.' },
]);
export const ROOM_ANCHORS = Object.freeze({
  center: { x: 0, z: 0 }, window: { x: 0, z: -4.8 }, lounge: { x: -4.3, z: 0 },
  bar: { x: 4.4, z: -3.2 }, entrance: { x: 0, z: 5.4 },
});
const HAIR = new Set(['blonde', 'copper', 'auburn', 'chestnut', 'dark-brown', 'espresso', 'black']);
const HEX = /^#[a-f\d]{6}$/i;
export function normalizeAppearance(input = {}, seed = 0) {
  const p = APPEARANCE_PRESETS.find(x => x.id === (input.avatarId || input.preset)) || APPEARANCE_PRESETS[Math.abs(seed) % APPEARANCE_PRESETS.length];
  return { ...p, ...input, avatarId: input.avatarId || p.id,
    color: HEX.test(input.color || input.outfitColor) ? (input.color || input.outfitColor) : p.color,
    accent: HEX.test(input.accent) ? input.accent : p.accent,
    hairColor: HAIR.has(input.hairColor) ? input.hairColor : p.hairColor,
    hairStyle: ['wavy', 'legacy'].includes(input.hairStyle) ? input.hairStyle : p.hairStyle,
    skinTone: ['natural', 'warm', 'deep'].includes(input.skinTone) ? input.skinTone : p.skinTone,
    outfitStyle: ['original', 'crop'].includes(input.outfitStyle) ? input.outfitStyle : p.outfitStyle,
    scale: Number.isFinite(input.scale) ? Math.min(1.2, Math.max(.8, input.scale)) : p.scale,
  };
}
export function stableSeed(value) { let n = 0; for (const c of String(value)) n = ((n << 5) - n + c.charCodeAt(0)) | 0; return Math.abs(n); }
