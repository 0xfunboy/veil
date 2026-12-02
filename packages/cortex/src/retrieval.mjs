/**
 * Jaccard and cosine adapted from GoonersBot src/memory/memoryDeduper.ts and src/rag/types.ts.
 * Copyright (c) 2026 0xfunboy. See ../GOONERSBOT_LICENSE.md.
 * Added finite-number/vector dimension validation. CortexStore owns isolation.
 */
export function tokens(text) {
  return new Set(String(text).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(t => t.length >= 3));
}
export function jaccard(a, b) {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let intersection = 0;
  for (const t of ta) if (tb.has(t)) intersection += 1;
  return intersection / (ta.size + tb.size - intersection);
}
export function validVector(value, dimensions = 0) {
  return Array.isArray(value) && value.length > 0 && value.length <= 16_384 &&
    (!dimensions || value.length === dimensions) && value.every(n => typeof n === 'number' && Number.isFinite(n)) &&
    value.some(n => n !== 0);
}
export function cosineSimilarity(a, b) {
  if (!validVector(a) || !validVector(b, a.length)) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; normA += a[i] * a[i]; normB += b[i] * b[i]; }
  const result = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Number.isFinite(result) ? Math.max(-1, Math.min(1, result)) : 0;
}
export function rankMemories(memories, query, now, queryVector = null, embeddingKey = null, explicitRecall = false) {
  return memories.filter(m => m.status === 'active' && m.text).map(memory => {
    const lexical = jaccard(`${memory.key} ${memory.text}`, query);
    const semantic = queryVector && memory.embedding?.key === embeddingKey ? Math.max(0, cosineSimilarity(queryVector, memory.embedding.vector)) : 0;
    const age = Math.max(0, now - memory.updatedAt) / 86_400_000;
    const freshness = Math.max(.35, Math.exp(-age / 120));
    const cooldown = !explicitRecall && memory.lastUsedAt && now - memory.lastUsedAt < 60_000 ? .15 : 0;
    const relevance = (explicitRecall ? .35 : 0) + Math.max(lexical, semantic) * .7 + memory.salience * .15 * freshness - cooldown;
    return { memory, relevance, lexical, semantic, method: semantic > lexical ? 'semantic' : 'lexical' };
  }).filter(row => explicitRecall || row.lexical > 0 || row.semantic >= .45)
    .sort((x, y) => y.relevance - x.relevance || y.memory.updatedAt - x.memory.updatedAt).slice(0, 4);
}
