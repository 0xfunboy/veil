import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CortexStore, createEnvironmentAdapters, cosineSimilarity } from '../src/index.mjs';

const scope = { roomId: 'room-a', actorId: 'actor-a', characterId: 'mara' };
const options = { env: {} };
function temporary(t) { const dir = mkdtempSync(join(tmpdir(), 'veil-cortex-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return join(dir, 'memory.json'); }
function remember(store, text = 'Remember that I like chess', id = 'm1', target = scope) {
  const receipt = store.recordMessage({ ...target, text, messageId: id, displayName: 'Robin' });
  return receipt.changes[0].memoryId;
}

test('persistent memory uses actor ID, survives restart and display-name changes', async t => {
  const path = temporary(t); let store = new CortexStore(path, options);
  remember(store); store.close(); store = new CortexStore(path, options); t.after(() => store.close());
  store.recordMessage({ ...scope, text: 'Hello again', displayName: 'Different name', messageId: 'm2' });
  const snapshot = store.inspect(scope);
  assert.equal(snapshot.displayName, 'Different name'); assert.deepEqual(snapshot.aliases, ['Robin']);
  assert.equal(snapshot.memories[0].text, 'I like chess');
  const reply = await store.respond({ ...scope, text: 'What do you remember about me?' });
  assert.match(reply.text, /I like chess/); assert.equal(reply.mode, 'local'); assert.equal(reply.memoryIds.length, 1);
});

test('room, actor and character isolation precede semantic similarity', async t => {
  let embedded = [];
  const embedding = { name: 'test', dimensions: 3, async embed(texts) { embedded.push(...texts); return texts.map(() => [1, 0, 0]); } };
  const store = new CortexStore(':memory:', { ...options, embedding }); t.after(() => store.close());
  remember(store, 'Remember that I like chess', 'a');
  const others = [ { ...scope, roomId: 'room-b' }, { ...scope, actorId: 'actor-b' }, { ...scope, characterId: 'ivo' } ];
  for (let i = 0; i < others.length; i++) remember(store, `Remember private unique topic ${i}`, `other${i}`, others[i]);
  const result = await store.retrieve({ ...scope, query: 'What do you remember about me?' });
  assert.equal(result.memories.length, 1); assert.equal(result.memories[0].memory.text, 'I like chess');
  assert.ok(embedded.every(text => !text.includes('private unique')));
  assert.equal(store.inspect({ ...scope, actorId: 'unknown' }).memories.length, 0);
});

test('equal display names do not merge people', t => {
  const store = new CortexStore(':memory:', options); t.after(() => store.close());
  remember(store);
  store.recordMessage({ ...scope, actorId: 'another-robin', displayName: 'Robin', text: 'Hi' });
  assert.equal(store.inspect({ ...scope, actorId: 'another-robin' }).memories.length, 0);
});

test('correction replaces prose, retains memory identity and requires fresh provenance', t => {
  const path = temporary(t), store = new CortexStore(path, options); t.after(() => store.close());
  const id = remember(store, 'Remember drink: jasmine tea');
  assert.throws(() => store.correctMemory({ ...scope, memoryId: id, text: 'I prefer coffee', sourceMessageId: 'm1' }), /new source/);
  store.recordMessage({ ...scope, text: 'My preferred drink is coffee', messageId: 'correction' });
  const receipt = store.correctMemory({ ...scope, memoryId: id, text: 'I prefer coffee', sourceMessageId: 'correction' });
  assert.equal(receipt.revision, 2);
  const active = store.inspect(scope).memories.find(m => m.status === 'active');
  assert.equal(active.id, id); assert.equal(active.text, 'I prefer coffee');
  assert.equal(active.provenance[0].messageId, 'correction');
  assert.ok(!readFileSync(path, 'utf8').includes('jasmine tea'));
});

test('retraction removes source text and prevents same-message replay after restart', t => {
  const path = temporary(t); let store = new CortexStore(path, options);
  const id = remember(store, 'Remember that I enjoy violetwood puzzles');
  store.retractMemory({ ...scope, memoryId: id }); store.close();
  assert.ok(!readFileSync(path, 'utf8').includes('violetwood'));
  store = new CortexStore(path, options); t.after(() => store.close());
  const replay = store.recordMessage({ ...scope, text: 'Remember that I enjoy violetwood puzzles', messageId: 'm1' });
  assert.equal(replay.duplicate, true); assert.equal(store.inspect(scope).memories.filter(m => m.status === 'active').length, 0);
});

test('memory mutation cannot target another actor or invent provenance', t => {
  const store = new CortexStore(':memory:', options); t.after(() => store.close());
  const id = remember(store);
  const other = { ...scope, actorId: 'actor-b' };
  store.recordMessage({ ...other, text: 'Hi', messageId: 'b1' });
  assert.throws(() => store.retractMemory({ ...other, memoryId: id }), /not found/);
  assert.throws(() => store.remember({ ...scope, key: 'test', text: 'invented', sourceMessageId: 'b1' }), /provenance/);
  assert.throws(() => store.inspect({ actorId: 'actor-a', characterId: 'mara' }), /roomId/);
});

test('negative standing decays slowly, heat quickly, earned warmth persists', t => {
  let now = 1_000_000;
  const store = new CortexStore(':memory:', { ...options, clock: () => now }); t.after(() => store.close());
  store.recordMessage({ ...scope, text: 'You are useless', messageId: 'conflict' });
  const before = store.inspect(scope); assert.equal(before.standing.rapport, -10); assert.ok(before.heat.value > 0);
  now += 20 * 60_000;
  const cool = store.inspect(scope); assert.equal(cool.heat.value, 0); assert.ok(cool.standing.rapport < -9);
  now += 2 * 86_400_000;
  assert.ok(store.inspect(scope).standing.rapport > -8);
  const friendScope = { ...scope, actorId: 'kind-actor' };
  for (let i = 0; i < 20; i++) store.recordMessage({ ...friendScope, text: 'Thanks', messageId: `thanks-${i}` });
  assert.equal(store.inspect(friendScope).standing.friend, true);
  const rapport = store.inspect(friendScope).standing.rapport;
  now += 40 * 86_400_000;
  assert.equal(store.inspect(friendScope).standing.rapport, rapport);
  store.recordMessage({ ...friendScope, text: 'You are useless', messageId: 'falling-out' });
  assert.equal(store.inspect(friendScope).standing.friend, false); assert.equal(store.inspect(friendScope).standing.rapport, 10);
});

test('playful teasing does not count as conflict or accumulate heat', t => {
  const store = new CortexStore(':memory:', options); t.after(() => store.close());
  store.recordMessage({ ...scope, text: 'You are useless, just joking', messageId: 'joke' });
  const result = store.inspect(scope); assert.equal(result.standing.rapport, 0); assert.equal(result.standing.conflicts, 0); assert.equal(result.heat.value, 0);
});

test('embedding outage retains useful lexical recall and exposes no provider secrets', async t => {
  const store = new CortexStore(':memory:', { ...options, embedding: { name: 'broken', dimensions: 3, async embed() { throw new Error('SECRET_TOKEN=not-for-output'); } } });
  t.after(() => store.close()); remember(store);
  const result = await store.retrieve({ ...scope, query: 'chess' });
  assert.equal(result.method, 'lexical'); assert.equal(result.memories.length, 1); assert.deepEqual(result.warnings, ['embedding_unavailable']);
  assert.ok(!JSON.stringify(result).includes('SECRET_TOKEN'));
});

test('embedding dimension mismatch and invalid numbers fall back deterministically', async t => {
  const store = new CortexStore(':memory:', { ...options, embedding: { dimensions: 3, async embed(texts) { return texts.map(() => [1, 0]); } } });
  t.after(() => store.close()); remember(store);
  const result = await store.retrieve({ ...scope, query: 'chess' });
  assert.equal(result.memories.length, 1); assert.deepEqual(result.warnings, ['embedding_dimensions_invalid']);
  assert.equal(cosineSimilarity([1, NaN], [1, 0]), 0); assert.equal(cosineSimilarity([1, 0], [1, 0, 0]), 0);
});

test('secret-bearing messages never become memories or provider prompt content', async t => {
  const path = temporary(t); let sent = '';
  const store = new CortexStore(path, { ...options, llm: { async generate({ user }) { sent = user; return 'Let us continue with the clues.'; } } }); t.after(() => store.close());
  const token = 'sk-abcdefghijklmnopqrstuvwx123456';
  await store.respond({ ...scope, text: `Remember API_KEY=${token}` });
  assert.equal(store.inspect(scope).memories.length, 0);
  assert.ok(!sent.includes(token)); assert.ok(!readFileSync(path, 'utf8').includes(token));
});

test('LLM is optional, fallback is playable, and serious support overrides banter', async t => {
  const store = new CortexStore(':memory:', { ...options, llm: { async generate() { throw new Error('unavailable'); } } }); t.after(() => store.close());
  const reply = await store.respond({ ...scope, text: 'I am grieving and overwhelmed, roast me', persona: { name: 'Mara', style: 'playful' } });
  assert.equal(reply.mode, 'local'); assert.equal(reply.planner.roastBudget, 'none'); assert.equal(reply.planner.memoryUseMode, 'none');
  assert.match(reply.text, /pause the game/);
});

test('an in-flight response cannot restore a retracted memory', async t => {
  let complete, entered;
  const ready = new Promise(resolve => { entered = resolve; });
  const store = new CortexStore(':memory:', { ...options, llm: { async generate() { entered(); return new Promise(resolve => { complete = resolve; }); } } }); t.after(() => store.close());
  const id = remember(store, 'Remember that I like nightglass chess');
  const pending = store.respond({ ...scope, text: 'What do you remember about me?', messageId: 'recall' });
  await ready; store.retractMemory({ ...scope, memoryId: id }); complete('You like nightglass chess.');
  const reply = await pending;
  assert.equal(reply.mode, 'local'); assert.ok(!reply.text.includes('nightglass')); assert.equal(reply.memoryIds.length, 0);
  assert.ok(!JSON.stringify(store.inspect(scope)).includes('nightglass'));
});

test('public context whitelist drops hidden cast metadata', async t => {
  let captured;
  const store = new CortexStore(':memory:', { ...options, llm: { async generate(prompt) { captured = prompt; return 'Which clue changed your mind?'; } } }); t.after(() => store.close());
  await store.respond({ ...scope, text: 'What is the clue?', gameContext: { phase: 'discussion', publicClue: 'A blue ribbon', actors: [{ kind: 'human', id: 'secret-id' }], secretAnswer: 'hidden culprit' } });
  assert.match(captured.user, /A blue ribbon/); assert.ok(!captured.user.includes('secret-id')); assert.ok(!captured.user.includes('hidden culprit'));
});

test('single-writer lock and corrupt-state refusal preserve stored data', t => {
  const path = temporary(t), first = new CortexStore(path, options);
  assert.throws(() => new CortexStore(path, options), /already has a writer/);
  first.close(); writeFileSync(path, 'broken json');
  assert.throws(() => new CortexStore(path, options)); assert.equal(readFileSync(path, 'utf8'), 'broken json');
});

test('OpenAI-compatible and Ollama adapters build correct bounded requests', async () => {
  const requests = [];
  const fetcher = async (url, opts) => {
    requests.push({ url, opts, body: JSON.parse(opts.body) });
    return { ok: true, async text() { return JSON.stringify(url.endsWith('/embeddings') ? { data: [{ index: 0, embedding: [1, 0] }] } : url.endsWith('/api/embed') ? { embeddings: [[1, 0]] } : url.endsWith('/api/chat') ? { message: { content: 'Ollama reply' } } : { choices: [{ message: { content: 'OpenAI reply' } }] }); } };
  };
  const adapters = createEnvironmentAdapters({ VEIL_LLM_BASE_URL: 'http://localhost:1234/v1', VEIL_LLM_MODEL: 'test-chat', VEIL_EMBEDDINGS_BASE_URL: 'http://localhost:1234/v1', VEIL_EMBEDDINGS_MODEL: 'test-embed', VEIL_EMBEDDINGS_DIMENSIONS: '2' }, { fetcher });
  assert.equal(await adapters.llm.generate({ system: 'System', user: 'Hello' }), 'OpenAI reply');
  assert.deepEqual(await adapters.embedding.embed(['chess']), [[1, 0]]);
  assert.equal(requests[0].url, 'http://localhost:1234/v1/chat/completions');
  assert.equal(requests[1].url, 'http://localhost:1234/v1/embeddings');
  const ollama = createEnvironmentAdapters({ VEIL_LLM_PROVIDER: 'ollama', VEIL_LLM_BASE_URL: 'http://localhost:11434', VEIL_LLM_MODEL: 'local', VEIL_EMBEDDINGS_PROVIDER: 'ollama', VEIL_EMBEDDINGS_BASE_URL: 'http://localhost:11434', VEIL_EMBEDDINGS_MODEL: 'local-embed' }, { fetcher });
  assert.equal(await ollama.llm.generate({ system: 'System', user: 'Hello' }), 'Ollama reply');
  assert.deepEqual(await ollama.embedding.embed(['chess']), [[1, 0]]);
  assert.equal(requests[2].body.stream, false); assert.ok(requests.every(r => r.opts.signal && r.opts.redirect === 'error'));
});

test('opaque reserved message IDs remain idempotent across persistence', t => {
  const path = temporary(t); let store = new CortexStore(path, options);
  store.recordMessage({ ...scope, text: 'Thanks', messageId: '__proto__' });
  store.close(); store = new CortexStore(path, options); t.after(() => store.close());
  const duplicate = store.recordMessage({ ...scope, text: 'Thanks', messageId: '__proto__' });
  assert.equal(duplicate.duplicate, true); assert.equal(duplicate.standing.interactions, 1);
});

test('changed embedding dimensions refresh cached vectors after reopening', async t => {
  const path = temporary(t);
  let store = new CortexStore(path, { ...options, embedding: { name: 'same-model', dimensions: 2, async embed(texts) { return texts.map(() => [1, 0]); } } });
  remember(store); await store.retrieve({ ...scope, query: 'chess' }); store.close();
  let batch;
  store = new CortexStore(path, { ...options, embedding: { name: 'same-model', dimensions: 3, async embed(texts) { batch = texts; return texts.map(() => [1, 0, 0]); } } }); t.after(() => store.close());
  const result = await store.retrieve({ ...scope, query: 'chess' });
  assert.deepEqual(batch, ['chess', 'I like chess']); assert.equal(result.memories[0].semantic, 1);
});

test('queued turns keep prior character dialogue and forgetAll clears only its scope', async t => {
  const prompts = [];
  const store = new CortexStore(':memory:', { ...options, llm: { async generate(prompt) { prompts.push(JSON.parse(prompt.user)); return prompts.length === 1 ? 'Look at the silver frame.' : 'The frame was my first observation.'; } } }); t.after(() => store.close());
  const first = store.respond({ ...scope, text: 'What did you notice?', messageId: 'first' });
  const second = store.respond({ ...scope, text: 'Which frame?', messageId: 'second' });
  await Promise.all([first, second]);
  assert.ok(prompts[1].history.some(h => h.speaker === 'character' && h.text === 'Look at the silver frame.'));
  remember(store, 'Remember that I like chess', 'private');
  const elsewhere = { ...scope, roomId: 'another-room' };
  remember(store, 'Remember that I like astronomy', 'elsewhere', elsewhere);
  assert.equal(store.forgetAll(scope).removed, 1);
  const cleared = store.inspect(scope);
  assert.equal(cleared.messages.length, 0); assert.equal(cleared.replies.length, 0); assert.equal(cleared.standing.interactions, 0);
  assert.equal(store.inspect(elsewhere).memories[0].text, 'I like astronomy');
  assert.equal(store.recordMessage({ ...scope, text: 'Remember that I like chess', messageId: 'private' }).duplicate, true);
});

test('Italian first-person preferences and explicit reminders retain accented prose', async t => {
  const store = new CortexStore(':memory:', options); t.after(() => store.close());
  for (const [i, text] of ['Mi piace il jazz', 'Preferisco il caffè', 'Ricordati che vivo per gli enigmi', 'Mi piacciono i romanzi'].entries()) {
    store.recordMessage({ ...scope, messageId: `italian-${i}`, text });
  }
  store.recordMessage({ ...scope, messageId: 'third-party', text: 'A Luca piace il jazz' });
  store.recordMessage({ ...scope, messageId: 'negated', text: 'Non mi piace il calcio' });
  const memories = store.inspect(scope).memories;
  assert.equal(memories.length, 4);
  assert.equal(memories.find(m => m.category === 'preference').text, 'Preferisco il caffè');
  assert.ok(memories.some(m => m.text === 'vivo per gli enigmi'));
  const reply = await store.respond({ ...scope, text: 'Cosa sai di me?' });
  assert.equal(reply.cortex.intents[0], 'recall'); assert.equal(reply.memoryIds.length, 2);
});

test('Italian correction by declared key and natural exact-text retraction persist', t => {
  const path = temporary(t), store = new CortexStore(path, options); t.after(() => store.close());
  store.recordMessage({ ...scope, messageId: 'drink', text: 'Ricordati bevanda: tè al gelsomino' });
  const id = store.inspect(scope).memories[0].id;
  const changed = store.recordMessage({ ...scope, messageId: 'new-drink', text: 'Correggi bevanda: preferisco il caffè' });
  assert.equal(changed.changes[0].type, 'corrected'); assert.equal(changed.changes[0].memoryId, id);
  assert.ok(!readFileSync(path, 'utf8').includes('gelsomino'));
  const removed = store.recordMessage({ ...scope, messageId: 'forget-drink', text: 'Dimentica che preferisco il caffè' });
  assert.equal(removed.changes[0].type, 'retracted');
  assert.equal(store.inspect(scope).memories.filter(m => m.status === 'active').length, 0);
  assert.ok(!readFileSync(path, 'utf8').includes('caffè'));
});

test('Italian memory commands retain scope isolation and invalid commands do not change standing', t => {
  const store = new CortexStore(':memory:', options); t.after(() => store.close());
  const id = remember(store, 'Mi piace il jazz');
  const other = { ...scope, actorId: 'actor-b' };
  store.recordMessage({ ...other, messageId: 'hello-b', text: 'Ciao' });
  assert.throws(() => store.recordMessage({ ...other, messageId: 'bad-delete', text: `Cancella il ricordo ${id}` }), /one active memory/);
  assert.equal(store.inspect(other).standing.interactions, 1);
  const result = store.recordMessage({ ...scope, messageId: 'delete-own', text: `/dimentica ${id}` });
  assert.equal(result.changes[0].type, 'retracted');
});

test('verified character addresses allow declarations while preserving original provenance', async t => {
  const store = new CortexStore(':memory:', options); t.after(() => store.close());
  const selected = { ...scope, characterId: 'npc-opaque-id', persona: { name: 'Mara' } };
  const text = 'Mara, ricordati che preferisco le serate tranquille. Mi piace il jazz.';
  const result = await store.respond({ ...selected, messageId: 'addressed', text });
  assert.equal(result.cortex.intents[0], 'acknowledge_memory');
  store.recordMessage({ ...selected, messageId: 'mentioned', text: '@Mara Mi piace il jazz' });
  store.recordMessage({ ...selected, messageId: 'wrong-name', text: 'Niko, ricordati che preferisco la montagna' });
  store.recordMessage({ ...selected, messageId: 'third-person', text: 'A Mara piace il jazz' });
  const snapshot = store.inspect(selected);
  assert.equal(snapshot.memories.length, 2);
  assert.equal(snapshot.memories[0].text, 'preferisco le serate tranquille. Mi piace il jazz.');
  assert.equal(snapshot.memories[0].provenance[0].messageId, 'addressed');
  assert.equal(snapshot.messages.find(m => m.id === 'addressed').text, text);
  assert.ok(!snapshot.memories.some(m => m.text.includes('montagna')));
});
