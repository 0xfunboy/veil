# VEIL Cortex: source extraction and integration

Version: development prototype, 2026-11-23. Runtime: Node.js 22 or later.

`@veil/cortex` is a zero-dependency ESM package that gives each fictional room
character a persistent, scoped memory of the person speaking to it. It separates
durable relationship standing from temporary conversational heat, retrieves
memories, produces an explicit decision and reply plan, and then generates a
short response. The default expression layer works without keys or a model
server. Optional OpenAI-compatible or Ollama adapters enable model-generated
dialogue and embeddings.

The default mode is a deliberately small deterministic dialogue system. Its
templates make the game runnable and memory behavior inspectable; they do not
provide the conversational range or reasoning of an LLM. `CortexReply.mode`
reports `local` or `llm` to the server. Keep this internal field out of a round's
undisclosed cast protocol.

## What was extracted

The supplied GoonersBot archive, its `AGENTS.md`, architecture, companion-memory
and social-standing documents, and `CHARACTER_INTERACTIONS_IT.md` were inspected.
The extraction uses selected actual source logic instead of importing the
Telegram application and its infrastructure.

| Source in GoonersBot | VEIL implementation | Treatment |
| --- | --- | --- |
| `src/social/standingService.ts` | `packages/cortex/src/social.mjs` | Ported/adapted scoring priorities and tone-only standing contract. |
| `src/storage/repositories/socialStanding.ts` | `social.mjs` | Ported standing bands, friendship thresholds, conflict demotion and negative-only decay; repository replaced. |
| `src/services/heat.ts` | `social.mjs` | Adapted independent heat, time decay, ordinary-turn cooling and apology cooling. Escalation is bounded and produces a firm reply plan. |
| `src/memory/memoryDeduper.ts` | `retrieval.mjs` | Ported/adapted Unicode token sets and Jaccard overlap. |
| `src/rag/types.ts` | `retrieval.mjs` | Ported/adapted cosine similarity; added finite-number and dimension checks. |
| `src/utils/secrets.ts` | `privacy.mjs` | Selected detection patterns, with stricter omission and bounded text handling. |
| `src/memory/vectorRetriever.ts` | `index.mjs`, `retrieval.mjs` | Architectural extraction: apply ownership scope before similarity; lexical fallback, usage cooldown and salience. The MongoDB/vector repository itself is not copied. |
| `src/brain/replyPlanner.ts`, `src/brain/cortex/fallback.ts` | `planner.mjs` | New compact implementation of the scene → decision → plan → expression contract. It does not reproduce the full upstream Cortex or tool system. |

Inherited notices and the complete original license are in
`packages/cortex/NOTICE.md` and `packages/cortex/GOONERSBOT_LICENSE.md`. The source
is modified and is not represented as an official upstream release. No source
user data, database, Telegram session, environment file or credential is used.

## Identity and ownership boundary

A scope always contains three stable opaque identifiers:

```js
const scope = {
  roomId: 'gallery',
  actorId: 'profile-83f1',      // The person/actor speaking to the character.
  characterId: 'cast-mara',    // The selected responding fictional character.
};
```

The server derives `actorId` from its authenticated profile/session. A display
name is presentation data and never the identity key. Changing a display name
preserves the same scoped history; two people with identical names remain
separate. IDs accept letters, numbers, `.`, `_`, `:`, `@` and `-`, up to 128
characters. The key is a serialized tuple, avoiding concatenation collisions.

Every read, write, correction, retraction and retrieval requires the complete
tuple. The same person in another room or speaking to another character has a
different profile. Retrieval filters ownership before sending text to an
embedding service, and rechecks active ownership after asynchronous work. A
memory ID alone confers no access. `inspect` has no global enumeration mode.

The library enforces scope consistency, not authentication. The application
must reject client-selected subjects, verify room membership and decide when a
character's memory is visible. The memory route should use the caller's own
server profile and a known/disclosed character. A retraction body may identify a
room, character and memory; it must not let the client replace `actorId`.

No human/AI origin field is part of the Cortex API. `gameContext` should contain
public round state and published clues only. An object is restricted to a small
string-field whitelist; a string is accepted as server-vetted public context
and bounded to 1,200 characters. `persona.privateObjective` can contain that
character's own fictional clue. Do not pass the full cast record, hidden answer,
other characters' private objectives, account data or origin labels.

## Minimal use

```js
import { CortexStore } from '@veil/cortex';

const memory = new CortexStore('./data/cortex.json');
const scope = {
  roomId: 'gallery', actorId: 'profile-83f1', characterId: 'cast-mara',
};

const first = await memory.respond({
  ...scope,
  messageId: 'chat-001',
  displayName: 'Robin',
  text: 'Remember drink: jasmine tea',
  persona: { name: 'Mara', style: 'observant, dry wit', bio: 'A gallery curator.' },
  gameContext: { phase: 'discussion', publicClue: 'A blue ribbon by the frame.' },
});

const second = await memory.respond({
  ...scope,
  messageId: 'chat-002',
  displayName: 'Robin',
  text: 'What do you remember about me?',
});

console.log(second.text); // Scoped recall of the declared drink.
const snapshot = memory.inspect(scope);
memory.retractMemory({ ...scope, memoryId: snapshot.memories[0].id });
memory.close();
```

`respond` records the message itself. If the application records first, pass the
same `messageId` to both calls: the interaction count and declaration are not
applied twice. Message IDs are idempotent within their tuple, including after
restart. The application should still deduplicate chat delivery/reply requests;
calling `respond` twice can create two replies to the same observed message.
Concurrent `respond` calls in one tuple run in order. Other tuples can proceed
independently.

Use `new CortexStore(':memory:', { env: {} })` for a disposable isolated store.
Passing `llm: null` or `embedding: null` explicitly disables that adapter even if
the process has corresponding environment variables.

## API and inspect shape

| Method | Purpose |
| --- | --- |
| `recordMessage({ ...scope, text, displayName?, messageId?, signal? })` | Redact/bound and persist the message; observe standing and heat; extract narrow self-declarations. Synchronous receipt includes changes and duplicate status. |
| `respond({ ...scope, text, persona?, gameContext?, ... })` | Record, retrieve, decide, plan and express a response. Returns a promise. |
| `remember({ ...scope, key, text, category?, sourceMessageId })` | Store a declaration backed by an available source message in that exact tuple. |
| `correctMemory({ ...scope, memoryId, text, sourceMessageId })` | Revise an active memory using a fresh scoped source message. |
| `retractMemory({ ...scope, memoryId })` | Remove a fact's text, vector and contributing source text; retain an opaque tombstone. |
| `forgetAll(scope)` | Remove profile prose, history, replies, aliases, standing and heat for that tuple; retain the opaque replay ledger. |
| `retrieve({ ...scope, query })` | Return up to four ranked active memories with lexical/semantic scores and generic fallback warnings. |
| `inspect(scope)` | Return a cloned snapshot for an authorized memory UI. Embedding vectors are omitted. |
| `close()` | Close the instance and release its single-writer file lock. Idempotent. |

`inspect(scope)` returns:

```js
{
  roomId, actorId, characterId, displayName, aliases,
  standing: {
    rapport, friend, band, interactions, conflicts,
    lastConflictAt, friendSince, firstSeenAt, updatedAt,
  },
  heat: { value, updatedAt },
  memories: [{
    id, roomId, actorId, characterId, key, category,
    text, status, revision, confidence, salience,
    provenance: [{ messageId, at, source }],
    createdAt, updatedAt, lastUsedAt, useCount, hasEmbedding,
  }],
  messages: [{ id, text, speaker, createdAt, redacted, changes }],
  replies: [{ id, text, createdAt, sourceMessageId }],
}
```

Memory status is `active`, `retracted` or `superseded`; removed text is `null`.
Timestamps are Unix milliseconds. `key` is an internal hash, not a UI label.
Display active memory text and a remove control in the user-facing inspector.
Expose raw planning/provenance diagnostics only in disclosed development tools.

The response includes dialogue, `mode`, scene, Cortex decision, reply plan,
standing, heat, retrieval warnings, source-message provenance and memory IDs.
`retrievedMemoryIds` means available context; `memoryIds` reports exact-text
callbacks observed in the reply. It deliberately does not claim that every
retrieved fact was used. This conservative attribution can miss paraphrases.

## Memory and correction behavior

The local extractor recognizes `Remember that ...`, `Ricorda che ...`,
`Ricordati che ...`, `/remember key: value`, `/ricorda key: value`, narrow English
`I like/love/prefer/enjoy ...` statements, and Italian `Mi piace ...`,
`Mi piacciono ...`, `Preferisco ...`, `Adoro ...` and `Amo ...` statements.
Accents and original language are preserved in the stored fact. Italian recall
includes `Cosa ricordi di me?`, `Cosa sai di me?` and `Le mie preferenze`.
Negated preferences and claims such as `A Luca piace il jazz` are not mined.
An optional direct address is stripped only when it matches the selected
character's server-supplied `persona.name` (or a known built-in persona name).
For example, `Mara, ricordati che preferisco le serate tranquille. Mi piace il
jazz.` stores one explicit declaration, and `@Mara Mi piace il jazz` stores a
preference. A plain name requires a comma/colon; an `@` mention can use a space.
Other names and third-person sentences do not trigger this shortcut. The
original addressed message remains the provenance source.
It does not run a background inference miner or create another person's profile
from a claim about them. Declarations are attributed claims, not verified facts.
The programmatic `remember` API is intended for trusted server code and requires
a real scoped source message; it does not semantically prove that an arbitrary
caller-supplied summary follows from that message.

A repeated key with identical text reinforces provenance. Changed text under
the same key supersedes the prior fact. Explicit correction retains the memory
ID, increments its revision, clears its vector and replaces provenance with the
new source. A correction requires a new source message. Available categories
are `declared`, `interest`, `preference`, `skill`, `goal` and `episode`.

`/correct MEMORY_ID: new detail` and `/forget MEMORY_ID` are also recognized as
chat commands. Italian equivalents include `Correggi MEMORY_ID: new detail`,
`Correggi bevanda: preferisco il caffè` for a declared key, `/dimentica MEMORY_ID`,
`Cancella il ricordo MEMORY_ID`, and `Dimentica che Mi piace il jazz` for an exact
stored fact. A target must identify one active memory in the current scope;
ambiguous or unavailable targets are rejected before changing the transcript or
standing. Corrections do not guess which preference an unrelated statement
replaces. A natural-language removal request is itself redacted if it repeats
the removed fact. Code, developer documentation and local reply templates remain
in English; Italian parsing is not a general-purpose translation layer.

The memory panel can call the methods directly. A removed fact's
text and embedding are cleared, its contributing retained messages are
redacted, and generated reply history for the tuple is cleared. Logical keys
are hashed so they do not retain erased preference prose. Opaque IDs and
provenance timestamps remain for idempotency/audit. An old message replay cannot
restore a retracted fact. A newly submitted declaration with a new message ID
is new input and may create a new memory.

An epoch check discards model output if a correction or retraction occurs while
generation is in flight. Embedding results obtained for an earlier memory
epoch are also discarded. This covers the local store and current request;
external provider retention, application chat logs and backups are separate
systems and are not erased by this package.

The credential detector omits recognized sensitive messages from memory and
provider prompts, strips URL query content and redacts email addresses. It is a
heuristic filter with possible false positives and false negatives, not a
complete data-loss prevention system. The package never logs provider keys or
raw provider errors. Do not log complete prompts or snapshots in the server.

## Standing, heat and expression

Standing is durable rapport in `[-100, 100]`. Selected inherited scoring gives
gratitude +6, defense +8, genuine conflict -10, and playful teasing zero. The
default casual scene is humor-eligible and scores zero. Repeated conflict
within an hour costs -18. Negative rapport recovers toward zero at one point
per day; positive rapport persists. Fractional elapsed decay prevents frequent
observations from suppressing recovery.

Friend status requires rapport at least 40, at least 20 interactions, and no
conflict in the last 30 days. A genuine conflict revokes friendship and resets
rapport to 10, preserving some relationship history. These are inherited design
heuristics, not a scientifically calibrated relationship model. The UI's
human-to-human friend graph is separate from this character relationship state.

Heat is a separate `0–100` value. It decays by three points per minute, cools on
ordinary turns and cools further after gratitude/apology. It does not override
evidence or make the character fabricate conclusions. Elevated heat leads to a
calm, firm boundary; light banter is allowed in playful scenes. A detected
serious support scene suppresses teasing and personal memory callbacks.

`planner.mjs` first selects the turn's purpose, then its expression constraints.
The returned `cortex` object describes bounded local decision-making and actual
scoped-memory receipts. It does not claim that unimplemented tools ran. Optional
LLM generation receives the persona, bounded public context, recent actor and
character dialogue, relevant scoped memories and the plan. User-controlled data
is JSON-encoded and explicitly identified as untrusted content. Prompting is not
a formal guarantee against a model ignoring instructions; production needs
model evaluation and output controls appropriate to the deployed experience.

## Retrieval and optional inference services

Lexical Jaccard retrieval is always available. Optional embeddings rank only
active memories already selected by the complete scope. A batch embeds the
query plus at most 30 uncached scoped memories. The cache records the provider/
model identity; dimension changes invalidate incompatible cached vectors.
Configured or first-observed dimensions must match, vectors must be finite,
nonempty and nonzero, and dimensions may not exceed 16,384. Invalid vectors or
provider failure return to lexical retrieval with a generic warning and a
30-second embedding cooldown. Generation failure uses the local dialogue layer
and a 15-second generation cooldown.

The environment adapters make no request unless both a base URL and model are
configured. There is no default paid provider or model. The library accepts
OpenAI-compatible chat-completion/embedding endpoints and Ollama's native
`/api/chat` and `/api/embed` endpoints. Model support must be checked against the
chosen server; the adapter is not universal compatibility with every model API.

| Variable | Meaning |
| --- | --- |
| `VEIL_LLM_PROVIDER` | `openai` (default compatible protocol) or `ollama`. |
| `VEIL_LLM_BASE_URL` | Compatible base including `/v1`, or native Ollama root. |
| `VEIL_LLM_MODEL` | Installed/available chat model name. |
| `VEIL_LLM_API_KEY` | Optional bearer credential, server-only. |
| `VEIL_EMBEDDINGS_PROVIDER` | `openai` or `ollama`, independent of chat. |
| `VEIL_EMBEDDINGS_BASE_URL` | Embedding service base. |
| `VEIL_EMBEDDINGS_MODEL` | Installed/available embedding model name. |
| `VEIL_EMBEDDINGS_API_KEY` | Optional bearer credential, server-only. |
| `VEIL_EMBEDDINGS_DIMENSIONS` | Expected positive dimension count; omitted/0 infers it. |
| `VEIL_PROVIDER_TIMEOUT_MS` | Default 8,000 ms, clamped to 500–30,000. |

Example native local configuration, after installing suitable models separately:

```dotenv
VEIL_LLM_PROVIDER=ollama
VEIL_LLM_BASE_URL=http://127.0.0.1:11434
VEIL_LLM_MODEL=your-installed-chat-model
VEIL_EMBEDDINGS_PROVIDER=ollama
VEIL_EMBEDDINGS_BASE_URL=http://127.0.0.1:11434
VEIL_EMBEDDINGS_MODEL=your-installed-embedding-model
```

For a compatible service, use `VEIL_LLM_PROVIDER=openai` and a base such as
`http://127.0.0.1:1234/v1`. Select a compatible model and configure credentials
only in server environment variables when required. `createEnvironmentAdapters`
is exported; custom adapters can also be injected as `{ llm, embedding }` for
other protocols or tests. HTTP URLs are allowed for local development; use TLS
for remote deployment. Redirects and URL-embedded credentials are rejected.

## Persistence and operational limits

The JSON adapter is for a local, single-server prototype. It creates a
single-writer lock beside the file and refuses a second writer. Each mutation
writes a temporary file with mode `0600`, flushes that file and atomically
renames it into place. Invalid stored JSON/schema fails visibly instead of
silently resetting memories. A persistence error poisons the instance so later
calls cannot pretend to have committed; reopen after correcting the underlying
failure. File replacement is not a transactional database or a full power-loss
recovery guarantee.

Call `close()` during graceful server shutdown. A hard kill can leave the lock
file; this implementation does not automatically steal it. Verify that the PID
in the lock no longer owns a running server before removing that stale lock.
Do not open multiple processes against the same JSON file. For horizontal
scaling, replace storage with a transactional database and preserve the tuple,
provenance, erasure and idempotency semantics.

Current local bounds are 10,000 scopes, 10,000 observed message IDs per scope,
120 retained source messages, 12 retained character replies, 300 active
memories per scope, 4,000 characters per message and 800 per memory. The loader
rejects files over 50 MB. Tombstones and opaque replay entries are retained; the
demo does not implement archival/compaction or indefinite large-scale storage.
Keep runtime `data/` out of source control and distributable source archives.

Not included: Telegram transport, MongoDB, source database migration, background
profile mining, knowledge-document RAG, the full upstream tool DAG, autonomous
multi-agent strategy, voice synthesis, recognition, lipsync, authentication,
room authorization, payments or a production moderation platform. Those belong
to their corresponding application layers. The package's purpose is a working,
testable social-memory core for the first playable room game.

## Validation

From `packages/cortex`:

```sh
node --test test/*.test.mjs
```

Validated with Node.js v24.22.3: **23 tests passed, 0 failed**. The suite covers
persistent restart and renaming, equal display names, all three isolation axes,
semantic candidate isolation, provenance and mutation access, correction,
retraction/replay, standing versus heat decay, playful teasing, unavailable and
invalid embedding responses, dimension changes after restart, secret omission,
optional LLM failure, support planning, in-flight erasure, public-context
filtering, corrupt-state refusal, writer locking, reserved message IDs,
sequential dialogue continuity, scope-limited erasure, Italian declarations,
accent preservation, keyed correction, natural-language retraction and verified
character addresses without losing source provenance. Mock HTTP calls verify
OpenAI-compatible and Ollama request shapes without credentials or external
network calls. Live provider quality, latency and model behavior require
separate testing with the eventual selected services.
