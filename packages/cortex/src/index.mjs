import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { analyzeScene, observeStanding, observeHeat, socialSnapshot } from './social.mjs';
import { boundedText, containsSensitive, redactSecrets } from './privacy.mjs';
import { rankMemories, validVector, jaccard } from './retrieval.mjs';
import { createEnvironmentAdapters } from './providers.mjs';
import { PERSONAS, normalizePersona, isRecall, decideCortex, planReply, promptFor, localReply } from './planner.mjs';

export { createEnvironmentAdapters, PERSONAS };
export { jaccard, cosineSimilarity, validVector } from './retrieval.mjs';
export { analyzeScene, scoreTurn, bandFor, decayedStanding, decayedHeat } from './social.mjs';

const copy = value => structuredClone(value);
const digest = text => createHash('sha256').update(text).digest('hex');
const keyOf = scope => JSON.stringify([scope.roomId, scope.actorId, scope.characterId]);
const sameScope = (a, b) => a.roomId === b.roomId && a.actorId === b.actorId && a.characterId === b.characterId;
function scopeOf(input) {
  const scope = {};
  for (const key of ['roomId', 'actorId', 'characterId']) {
    if (typeof input?.[key] !== 'string' || !/^[a-zA-Z0-9._:@-]{1,128}$/.test(input[key])) throw new TypeError(`A stable ${key} is required`);
    scope[key] = input[key];
  }
  return scope;
}
function sourceId(input) {
  const id = input.messageId ?? randomUUID();
  if (typeof id !== 'string' || !/^[a-zA-Z0-9._:@-]{1,160}$/.test(id)) throw new TypeError('Invalid messageId');
  return id;
}
function safeKey(value) {
  const key = String(value || '').toLowerCase().replace(/[^\p{L}\p{N}_: -]/gu, '').trim().slice(0, 100);
  if (!key) throw new TypeError('A memory key is required');
  return key;
}
function freshScope(scope) {
  return { ...scope, displayName: 'Guest', aliases: [], messages: [], seen: {}, memories: [], replies: [], standing: null, heat: null, epoch: 0, sequence: 0 };
}
function withoutVerifiedAddress(text, characterId, persona) {
  const name = persona?.name ?? PERSONAS[characterId]?.name;
  if (typeof name !== 'string' || !name.trim() || name.length > 60) return text;
  const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A plain name needs a vocative delimiter; an explicit @mention may use a space.
  const prefix = new RegExp(`^(?:@${escaped}(?:\\s*[,：:]\\s*|\\s+)|${escaped}\\s*[,：:]\\s*)`, 'iu');
  return text.replace(prefix, '');
}
function declaration(text) {
  const explicit = text.match(/^(?:\/(?:remember|ricorda)\s+|remember(?: that)?\s+|ricorda(?:ti)?(?: che)?\s+)(.+)$/i);
  if (explicit) {
    const keyed = explicit[1].match(/^([\p{L}\p{N}_ -]{1,50})\s*[:=]\s*(.{1,800})$/u);
    return { key: keyed ? safeKey(keyed[1]) : `declared:${digest(explicit[1]).slice(0, 16)}`, text: keyed ? keyed[2] : explicit[1], category: 'declared', explicit: true };
  }
  const preference = text.match(/^I (?:really )?(like|love|prefer|enjoy)\s+([^.!?\n]{2,120})[.!]?$/i);
  if (preference) return { key: `interest:${safeKey(preference[2])}`, text: `I ${preference[1].toLowerCase()} ${preference[2]}`, category: 'interest', explicit: false };
  const italian = text.match(/^(mi piace|mi piacciono|preferisco|adoro|amo)\s+([^.!?\n]{2,120})[.!]?$/i);
  if (italian) {
    const category = italian[1].toLowerCase() === 'preferisco' ? 'preference' : 'interest';
    return { key: `${category}:${safeKey(italian[2])}`, text: `${italian[1][0].toUpperCase()}${italian[1].slice(1).toLowerCase()} ${italian[2]}`, category, explicit: false };
  }
  return null;
}
function mutationCommand(text) {
  const correction = text.match(/^(?:\/correct|\/?correggi(?: (?:il )?ricordo)?)\s+(.{1,160}?)\s*:\s*(.+)$/i);
  if (correction) return { action: 'correct', target: correction[1].trim(), text: correction[2] };
  const retraction = text.match(/^(?:\/forget|\/?dimentica(?: (?:il )?ricordo)?|\/?cancella(?: (?:il )?ricordo)?|\/?elimina(?: (?:il )?ricordo)?)\s+(.{1,800})$/i);
  if (retraction) return { action: 'retract', target: retraction[1].trim() };
  return null;
}
function mutationTarget(scope, command) {
  const normalize = value => value.normalize('NFKC').toLocaleLowerCase('it').replace(/[.!?]+$/u, '').trim();
  const target = command.target, textTarget = target.replace(/^che\s+/i, '');
  const key = `fact:${digest(safeKey(target)).slice(0, 24)}`;
  const matches = scope.memories.filter(memory => memory.status === 'active' && (
    memory.id === target || memory.key === key ||
    (command.action === 'retract' && normalize(memory.text) === normalize(textTarget))
  ));
  if (matches.length !== 1) throw new Error('Identify one active memory in this scope by its ID, declared key, or exact text');
  return matches[0].id;
}
function safeGameContext(value) {
  if (typeof value === 'string') return redactSecrets(value.slice(0, 1_200));
  if (!value || typeof value !== 'object') return '';
  const allowed = ['roomName', 'title', 'phase', 'objective', 'publicObjective', 'publicClue', 'clue', 'topic', 'roundId'];
  return allowed.filter(key => typeof value[key] === 'string').map(key => `${key}: ${redactSecrets(value[key].slice(0, 250))}`).join('\n').slice(0, 1_200);
}

/** Single-writer, durable JSON storage for a local demo. Authentication belongs to the server. */
export class CortexStore {
  #state; #file; #lock; #closed = false; #poisoned = false; #clock; #embedding; #llm;
  #queues = new Map(); #embeddingDimensions = 0; #embeddingCooldown = 0; #llmCooldown = 0;
  constructor(filePath = ':memory:', options = {}) {
    this.#clock = options.clock || Date.now;
    const adapters = createEnvironmentAdapters(options.env || process.env);
    this.#embedding = options.embedding === null ? undefined : (options.embedding || adapters.embedding);
    this.#llm = options.llm === null ? undefined : (options.llm || adapters.llm);
    this.#embeddingDimensions = this.#embedding?.dimensions || 0;
    this.#state = { version: 1, scopes: {} };
    if (filePath !== ':memory:') {
      this.#file = resolve(filePath); this.#lock = `${this.#file}.lock`;
      mkdirSync(dirname(this.#file), { recursive: true });
      let fd;
      try { fd = openSync(this.#lock, 'wx', 0o600); }
      catch (error) {
        if (error.code === 'EEXIST') throw new Error('Cortex store already has a writer. Close it before opening another instance.');
        throw error;
      }
      writeFileSync(fd, JSON.stringify({ pid: process.pid })); closeSync(fd);
      try {
        if (existsSync(this.#file)) {
          const raw = readFileSync(this.#file, 'utf8');
          if (raw.length > 50_000_000) throw new Error('Cortex store exceeds local demo limit');
          const value = JSON.parse(raw);
          if (value.version !== 1 || !value.scopes || typeof value.scopes !== 'object' || Array.isArray(value.scopes)) throw new Error('Unsupported Cortex store format');
          for (const [key, scope] of Object.entries(value.scopes)) {
            if (key !== keyOf(scopeOf(scope)) || !Array.isArray(scope.memories) || !Array.isArray(scope.messages) || !Array.isArray(scope.replies) || !scope.seen) throw new Error('Invalid Cortex scope');
            if (scope.memories.some(memory => !sameScope(memory, scope))) throw new Error('Memory ownership mismatch in stored data');
          }
          this.#state = value;
        }
      } catch (error) { unlinkSync(this.#lock); throw error; }
    }
  }
  #now() {
    const value = Number(this.#clock());
    if (!Number.isFinite(value)) throw new Error('Invalid clock');
    return value;
  }
  #assertOpen() { if (this.#closed || this.#poisoned) throw new Error('Cortex store is closed or persistence failed'); }
  #get(input, create = false) {
    this.#assertOpen();
    const scope = scopeOf(input), key = keyOf(scope);
    if (!this.#state.scopes[key] && create) {
      if (Object.keys(this.#state.scopes).length >= 10_000) throw new Error('Local demo scope limit reached');
      this.#state.scopes[key] = freshScope(scope);
    }
    return this.#state.scopes[key] || null;
  }
  #persist() {
    this.#assertOpen();
    if (!this.#file) return;
    const temporary = `${this.#file}.${randomUUID()}.tmp`;
    let fd;
    try {
      fd = openSync(temporary, 'wx', 0o600);
      writeFileSync(fd, JSON.stringify(this.#state)); fsyncSync(fd); closeSync(fd); fd = undefined;
      renameSync(temporary, this.#file);
    } catch (error) {
      if (fd !== undefined) closeSync(fd);
      try { unlinkSync(temporary); } catch { /* the temporary file may not exist */ }
      this.#poisoned = true;
      throw new Error('Cortex persistence failed; reopen the store before continuing', { cause: error });
    }
  }
  #source(scope, id) {
    const message = scope.messages.find(m => m.id === id);
    if (!message || message.redacted || message.retracted) throw new Error('Memory provenance must reference an available message from this exact scope');
    return message;
  }
  #remember(scope, input, now) {
    const source = this.#source(scope, input.sourceMessageId);
    const text = boundedText(input.text, 800);
    if (!text || containsSensitive(input.text) || text !== input.text.trim()) return { type: 'skipped', reason: 'sensitive_or_empty' };
    // Hash caller keys too: a key derived from a preference must not retain erased prose.
    const key = `fact:${digest(safeKey(input.key)).slice(0, 24)}`;
    const category = ['declared', 'interest', 'preference', 'skill', 'goal', 'episode'].includes(input.category) ? input.category : 'declared';
    const existing = scope.memories.find(m => m.status === 'active' && m.key === key);
    if (existing?.text === text) {
      if (!existing.provenance.some(p => p.messageId === source.id)) existing.provenance.push({ messageId: source.id, at: now, source: 'actor_declaration' });
      existing.updatedAt = now;
      return { type: 'reinforced', memoryId: existing.id };
    }
    if (scope.memories.filter(m => m.status === 'active').length >= 300) throw new Error('Active memory limit reached; remove a memory first');
    if (existing) this.#retire(scope, existing, 'superseded', now);
    const memory = { id: randomUUID(), roomId: scope.roomId, actorId: scope.actorId, characterId: scope.characterId,
      key, category, text, status: 'active', revision: 1, confidence: .9, salience: .7,
      provenance: [{ messageId: source.id, at: now, source: 'actor_declaration' }],
      createdAt: now, updatedAt: now, lastUsedAt: null, useCount: 0, embedding: null };
    scope.memories.push(memory); scope.epoch += 1;
    return { type: existing ? 'superseded' : 'remembered', memoryId: memory.id };
  }
  #retire(scope, memory, status, now) {
    memory.status = status; memory.text = null; memory.key = `removed:${memory.id}`; memory.embedding = null; memory.revision += 1; memory.updatedAt = now;
    for (const p of memory.provenance) {
      const message = scope.messages.find(m => m.id === p.messageId);
      if (message) { message.text = '[Memory removed or corrected]'; message.retracted = true; message.changes = []; }
    }
    scope.replies = []; scope.epoch += 1;
  }
  recordMessage(input) {
    const scope = this.#get(input, true), now = this.#now(), id = sourceId(input);
    if (Object.hasOwn(scope.seen, id)) {
      const old = scope.messages.find(m => m.id === id);
      return { messageId: id, duplicate: true, changes: copy(old?.changes || []), ...socialSnapshot(scope, now) };
    }
    if (Object.keys(scope.seen).length >= 10_000) throw new Error('Local demo message ledger limit reached');
    const original = boundedText(input.text);
    if (!original) throw new TypeError('Message text is required');
    const memoryText = withoutVerifiedAddress(original, scope.characterId, input.persona);
    // Resolve mutation targets before changing the transcript or relationship state.
    const mutation = mutationCommand(memoryText);
    const targetMemoryId = mutation ? mutationTarget(scope, mutation) : null;
    if (mutation?.action === 'correct' && (containsSensitive(mutation.text) || boundedText(mutation.text, 800) !== mutation.text.trim())) throw new Error('Sensitive or empty correction rejected');
    const displayName = redactSecrets(String(input.displayName || scope.displayName).slice(0, 80));
    if (displayName !== scope.displayName) { scope.aliases = [...new Set([...scope.aliases, scope.displayName])].filter(n => n !== 'Guest').slice(-10); scope.displayName = displayName; }
    const scene = analyzeScene(original, input.signal);
    const message = { id, text: original, speaker: 'actor', createdAt: now, redacted: original !== input.text.trim(), changes: [] };
    scope.messages.push(message); scope.messages = scope.messages.slice(-120);
    // Even a reserved JavaScript property name is an ordinary opaque message ID.
    Object.defineProperty(scope.seen, id, { value: now, enumerable: true, configurable: true, writable: true });
    scope.standing = observeStanding(scope.standing, original, scene, now);
    scope.heat = observeHeat(scope.heat, original, scene, now);
    // Automatic extraction only handles narrow self-declarations, never other people's claims.
    const candidate = !message.redacted ? declaration(memoryText) : null;
    if (candidate) message.changes.push(this.#remember(scope, { ...candidate, sourceMessageId: id }, now));
    if (mutation?.action === 'correct') message.changes.push(this.#correct(scope, targetMemoryId, mutation.text, id, now));
    if (mutation?.action === 'retract') {
      message.changes.push(this.#retract(scope, targetMemoryId, now));
      // Natural-language erasure requests can repeat the fact being erased.
      message.text = '[Memory removed on request]'; message.redacted = true;
    }
    this.#persist();
    return { messageId: id, duplicate: false, changes: copy(message.changes), ...socialSnapshot(scope, now) };
  }
  remember(input) {
    const scope = this.#get(input);
    if (!scope) throw new Error('No observed message for this scope');
    const result = this.#remember(scope, input, this.#now()); this.#persist(); return copy(result);
  }
  #correct(scope, memoryId, text, sourceMessageId, now) {
    const memory = scope.memories.find(m => m.id === memoryId && m.status === 'active' && sameScope(m, scope));
    if (!memory) throw new Error('Active memory not found in this scope');
    const source = this.#source(scope, sourceMessageId);
    if (memory.provenance.some(p => p.messageId === source.id)) throw new Error('A correction requires a new source message');
    const cleaned = boundedText(text, 800);
    if (!cleaned || cleaned !== text.trim() || containsSensitive(text)) throw new Error('Sensitive or empty correction rejected');
    const key = memory.key;
    this.#retire(scope, memory, 'superseded', now);
    memory.status = 'active'; memory.text = cleaned; memory.key = key;
    memory.provenance = [{ messageId: source.id, at: now, source: 'actor_correction' }];
    return { type: 'corrected', memoryId: memory.id, revision: memory.revision };
  }
  correctMemory(input) {
    const scope = this.#get(input); if (!scope) throw new Error('Scope not found');
    const result = this.#correct(scope, input.memoryId, input.text, input.sourceMessageId, this.#now()); this.#persist(); return copy(result);
  }
  #retract(scope, id, now) {
    const memory = scope.memories.find(m => m.id === id && sameScope(m, scope));
    if (!memory) throw new Error('Memory not found in this scope');
    if (memory.status !== 'retracted') this.#retire(scope, memory, 'retracted', now);
    return { type: 'retracted', memoryId: id };
  }
  retractMemory(input) {
    const scope = this.#get(input); if (!scope) throw new Error('Scope not found');
    const result = this.#retract(scope, input.memoryId, this.#now()); this.#persist(); return result;
  }
  forgetAll(input) {
    const scope = this.#get(input); if (!scope) return { removed: 0 };
    const active = scope.memories.filter(m => m.status === 'active');
    for (const memory of scope.memories) this.#retire(scope, memory, 'retracted', this.#now());
    scope.messages = []; scope.replies = []; scope.standing = null; scope.heat = null; scope.aliases = []; scope.displayName = 'Guest';
    scope.epoch += 1; this.#persist(); return { removed: active.length };
  }
  inspect(input) {
    const scope = this.#get(input), now = this.#now();
    if (!scope) return { ...scopeOf(input), displayName: null, aliases: [], messages: [], memories: [], replies: [], ...socialSnapshot(null, now) };
    return copy({ ...scopeOf(input), displayName: scope.displayName, aliases: scope.aliases, messages: scope.messages,
      memories: scope.memories.map(({ embedding, ...memory }) => ({ ...memory, hasEmbedding: Boolean(embedding) })),
      replies: scope.replies, ...socialSnapshot(scope, now) });
  }
  async retrieve(input) {
    const scope = this.#get(input); if (!scope) return { memories: [], method: 'lexical', warnings: [] };
    const query = boundedText(input.query ?? input.text ?? '', 4_000), now = this.#now(), epoch = scope.epoch;
    const candidates = scope.memories.filter(m => m.status === 'active' && sameScope(m, scope));
    const warnings = []; let vector = null;
    const embeddingKey = this.#embedding?.name || 'custom';
    if (candidates.length && this.#embedding && now >= this.#embeddingCooldown) {
      try {
        const missing = candidates.filter(m => !m.embedding || m.embedding.key !== embeddingKey || !validVector(m.embedding.vector, this.#embeddingDimensions)).slice(0, 30);
        const result = await this.#embedding.embed([query, ...missing.map(m => m.text)]);
        const dimensions = this.#embeddingDimensions || result?.[0]?.length;
        if (!Array.isArray(result) || result.length !== missing.length + 1 || !result.every(v => validVector(v, dimensions))) throw new Error('dimension_mismatch');
        this.#assertOpen();
        if (scope.epoch === epoch) {
          this.#embeddingDimensions = dimensions; vector = result[0];
          missing.forEach((memory, i) => { memory.embedding = { key: embeddingKey, vector: result[i + 1] }; });
          this.#persist();
        } else warnings.push('memory_changed_during_retrieval');
      } catch (error) {
        warnings.push(error.message === 'dimension_mismatch' ? 'embedding_dimensions_invalid' : 'embedding_unavailable');
        this.#embeddingCooldown = now + 30_000;
      }
    }
    this.#assertOpen();
    const live = scope.memories.filter(m => m.status === 'active' && sameScope(m, scope));
    return { memories: copy(rankMemories(live, query, this.#now(), vector, embeddingKey, isRecall(query))), method: vector ? 'hybrid' : 'lexical', warnings };
  }
  respond(input) {
    const key = keyOf(scopeOf(input)), previous = this.#queues.get(key) || Promise.resolve();
    const result = previous.catch(() => {}).then(() => this.#respond(input));
    const tail = result.catch(() => {});
    this.#queues.set(key, tail); tail.finally(() => { if (this.#queues.get(key) === tail) this.#queues.delete(key); });
    return result;
  }
  async #respond(input) {
    const record = this.recordMessage(input), scope = this.#get(input);
    const text = scope.messages.find(m => m.id === record.messageId)?.text || '[Previous message unavailable]';
    const scene = analyzeScene(text, input.signal), social = socialSnapshot(scope, this.#now());
    const retrieval = await this.retrieve({ ...scopeOf(input), query: text });
    const memories = scene.memoryPolicy === 'avoid_callbacks' ? [] : retrieval.memories;
    const cortex = decideCortex({ text, scene, memories, changes: record.changes });
    const planner = planReply({ cortex, scene, ...social, memories });
    const persona = normalizePersona(input.characterId, input.persona);
    const gameContext = safeGameContext(input.gameContext);
    const history = [...scope.messages, ...scope.replies.map(reply => ({ ...reply, speaker: 'character' }))]
      .sort((a, b) => a.createdAt - b.createdAt).slice(-12);
    const context = { persona, text, displayName: scope.displayName, history, memories, cortex, planner, gameContext,
      changes: record.changes, sequence: scope.sequence, previous: scope.replies.slice(-5) };
    const epoch = scope.epoch; let reply, mode = 'local';
    if (this.#llm && this.#now() >= this.#llmCooldown && !record.changes.length) {
      try {
        const generated = await this.#llm.generate(promptFor(context));
        if (typeof generated !== 'string' || !generated.trim()) throw new Error('empty_reply');
        const candidate = redactSecrets(generated.trim()).slice(0, planner.maxChars);
        if (candidate === '[Sensitive content omitted]' || scope.replies.slice(-3).some(r => jaccard(candidate, r.text) > .9)) throw new Error('unusable_reply');
        if (scope.epoch === epoch) { reply = candidate; mode = 'llm'; }
      } catch { this.#llmCooldown = this.#now() + 15_000; }
    }
    this.#assertOpen();
    // A correction during an in-flight generation must not resurrect removed text.
    if (scope.epoch !== epoch) {
      context.memories = []; context.changes = [{ type: 'corrected' }];
      reply = undefined; mode = 'local';
    }
    reply ||= localReply(context).slice(0, planner.maxChars);
    const used = context.memories.filter(m => m.memory.text && reply.toLowerCase().includes(m.memory.text.toLowerCase()));
    for (const usedMemory of used) {
      const memory = scope.memories.find(m => m.id === usedMemory.memory.id && m.status === 'active');
      if (memory) { memory.lastUsedAt = this.#now(); memory.useCount += 1; }
    }
    scope.sequence += 1; scope.replies.push({ id: randomUUID(), text: reply, createdAt: this.#now(), sourceMessageId: record.messageId });
    scope.replies = scope.replies.slice(-12); this.#persist();
    return { text: reply, mode, messageId: record.messageId, cortex, planner, scene,
      memoryIds: used.map(m => m.memory.id), retrievedMemoryIds: context.memories.map(m => m.memory.id),
      provenance: { sourceMessageId: record.messageId, memories: used.map(m => ({ memoryId: m.memory.id, sources: m.memory.provenance })), generation: mode },
      standing: social.standing, heat: social.heat, retrieval: { method: retrieval.method, warnings: retrieval.warnings } };
  }
  close() {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#lock) { try { unlinkSync(this.#lock); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
  }
}
