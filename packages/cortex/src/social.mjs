/**
 * Adapted from GoonersBot src/social/standingService.ts,
 * src/storage/repositories/socialStanding.ts and src/services/heat.ts.
 * Copyright (c) 2026 0xfunboy. See ../GOONERSBOT_LICENSE.md and ../NOTICE.md.
 * Changes: transport-neutral IDs, injected clock, pure state updates, fractional
 * negative decay, bounded de-escalation tone instead of hostile reply directives.
 */
export const DAY_MS = 86_400_000;
const WARMTH_RE = /\b(grazie|grazie mille|sei (un |il )?(grande|mito|top|forte|bravo|carino|gentile|tesoro)|ti voglio bene|adoro|bravissimo|ottimo lavoro|sei simpatico|mi piaci|thanks|thank you|good bot|love you)\b/i;
const DEFENDS_BOT_RE = /\b(lascialo stare|lasciatelo stare|non e colpa sua|ha ragione (il bot|lui)|non merita|difendo|leave (him|it) alone|he'?s right)\b/i;
const APOLOGY_RE = /\b(scusa|scusami|sorry|my bad|i was joking|jk|peace|let'?s calm down)\b/i;
const HOSTILITY_RE = /\b(fuck you|shut up|useless|trash bot|stupid bot|sei inutile|fai schifo|stai zitto)\b/i;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
export function analyzeScene(text, supplied = undefined) {
  const allowed = new Set(['casual', 'gratitude', 'banter', 'conflict', 'support', 'practical_help', 'celebration']);
  let situation = supplied && allowed.has(supplied.situation) ? supplied.situation : 'casual';
  if (/\b(grieving|grief|overwhelmed|mourning|my .* died|feeling unsafe|in distress)\b/i.test(text)) situation = 'support';
  else if (WARMTH_RE.test(text)) situation = 'gratitude';
  else if (/\b(jk|just joking|roast me|let'?s joke|scherzavo)\b/i.test(text)) situation = 'banter';
  else if (HOSTILITY_RE.test(text)) situation = 'conflict';
  else if (/\b(congratulations|we won|ho vinto|we did it)\b/i.test(text)) situation = 'celebration';
  const humorAllowed = !['support', 'conflict', 'practical_help'].includes(situation);
  return { situation, humorAllowed, addressed: true, memoryPolicy: situation === 'support' ? 'avoid_callbacks' : 'eligible' };
}
export function scoreTurn({ message, socialSignal, addressed = true }) {
  const situation = socialSignal?.situation ?? 'casual';
  const humorAllowed = socialSignal?.humorAllowed ?? true;
  if (situation === 'support') return { delta: 0, conflict: false };
  if (DEFENDS_BOT_RE.test(message)) return { delta: 8, conflict: false };
  if (situation === 'gratitude' || WARMTH_RE.test(message)) return { delta: 6, conflict: false };
  if (situation === 'conflict' && !humorAllowed) return { delta: -10, conflict: true };
  if (situation === 'banter' || humorAllowed) return { delta: 0, conflict: false };
  return { delta: addressed ? 2 : 0, conflict: false };
}
export function bandFor(doc) {
  if (doc.friend) return 'friend';
  if (doc.rapport >= 10) return 'warm';
  if (doc.rapport > -10) return 'neutral';
  if (doc.rapport > -40) return 'prickly';
  return 'hostile';
}
export function decayedStanding(doc, now) {
  if (!doc) return 0;
  if (doc.rapport >= 0) return doc.rapport;
  return Math.min(0, doc.rapport + Math.max(0, now - doc.updatedAt) / DAY_MS);
}
export function qualifiesAsFriend(doc, now) {
  return doc.rapport >= 40 && doc.interactions >= 20 &&
    (doc.lastConflictAt === null || now - doc.lastConflictAt >= 30 * DAY_MS);
}
export function observeStanding(existing, text, scene, now) {
  const score = scoreTurn({ message: text, socialSignal: scene });
  const repeated = score.conflict && existing?.lastConflictAt != null && now - existing.lastConflictAt < 3_600_000;
  const delta = repeated ? -18 : score.delta;
  const doc = {
    rapport: clamp(decayedStanding(existing, now) + delta, -100, 100),
    friend: existing?.friend ?? false,
    interactions: (existing?.interactions ?? 0) + 1,
    conflicts: (existing?.conflicts ?? 0) + Number(score.conflict),
    lastConflictAt: score.conflict ? now : (existing?.lastConflictAt ?? null),
    friendSince: existing?.friendSince ?? null,
    firstSeenAt: existing?.firstSeenAt ?? now,
    updatedAt: now,
  };
  if (score.conflict && doc.friend) { doc.friend = false; doc.friendSince = null; doc.rapport = 10; }
  else if (!doc.friend && qualifiesAsFriend(doc, now)) { doc.friend = true; doc.friendSince = now; }
  return doc;
}
export function decayedHeat(doc, now, decayPerMinute = 3) {
  return doc ? Math.max(0, doc.value - Math.max(0, now - doc.updatedAt) / 60_000 * decayPerMinute) : 0;
}
export function observeHeat(existing, text, scene, now) {
  let delta = -3;
  if (APOLOGY_RE.test(text) || scene.situation === 'gratitude') delta -= 18;
  if (scene.situation === 'conflict') delta += 32;
  return { value: clamp(decayedHeat(existing, now) + delta, 0, 100), updatedAt: now };
}
export function socialSnapshot(scope, now) {
  const standing = scope?.standing ?? { rapport: 0, friend: false, interactions: 0, conflicts: 0, lastConflictAt: null, friendSince: null, firstSeenAt: now, updatedAt: now };
  const result = { ...standing, rapport: decayedStanding(standing, now) };
  return { standing: { ...result, band: bandFor(result) }, heat: { value: decayedHeat(scope?.heat, now), updatedAt: scope?.heat?.updatedAt ?? now } };
}
