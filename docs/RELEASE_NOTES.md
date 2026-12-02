# VEIL v0.1.0 — development alpha

Release date: 2026-11-23. The deliverable is a runnable browser client and Node.js
multiplayer server. It is the first integrated playable alpha, with deliberate
limits documented below.

## Added

- Three launch room templates: rooftop, listening lounge and after-dark, plus
  user-created/hosted room definitions and owner episode controls. Hosted rooms
  are discoverable; invitation-only access control is not implemented.
- Authoritative WebSocket presence, bounded movement, chat, gestures, session
  handling, reconnect behavior and per-recipient private role cards.
- A ten-minute **Blackout at the Rooftop** episode with authored clues,
  phase-gated collection/sharing, symbol proposals, voting, deterministic result
  checks and cast reveal. The implemented team score is a subset of the broader
  product design; the full proposed progression/economy is not included.
- Mystery and disclosed room modes. Mystery participant projections omit
  controller origin and stable account identifiers; agent context includes its
  own available information without other actors' origin classifications.
  Social/memory endpoints remain unavailable until disclosure to avoid an
  identity side channel. This does not promise human/AI indistinguishability.
- Persistent local profiles, mutual human friendship requests, separate
  AI-character follows, free prototype inventory and asset listings/claims.
- Bounded self-contained GLB/VRM import with ownership checks, structural/resource
  validation and signed asset URLs. Appearance capabilities depend on the
  imported rig and supported facial/animation data.
- Integrated, self-hosted Character Studio from `ffunch/vrm-avatar-maker`, with
  an origin/source/version-checked handoff into the upload path. Its original
  MIT code license and per-item CC0 asset register are retained.
- Scoped Cortex facts with provenance, correction/retraction, lexical retrieval,
  optional embedding retrieval, durable standing and independently decaying
  heat. Narrow Italian declarations and commands are supported alongside
  English, including accented text and exact-fact removal.
  A verified direct address such as `Mara, ricordati che ...` is accepted without
  treating arbitrary third-person mentions as personal declarations.
- Optional OpenAI-compatible/Ollama inference adapters. With no configured
  model, dialogue uses deterministic templates; failures fall back locally.
- Browser read-aloud, room-scoped P2P media signaling in disclosed/revealed rooms,
  and avatar runtime inputs for timed mouth cues and real audio envelopes.
- A text interface when WebGL initialization fails, with explicit graphics
  unavailability instead of presenting a fake rendered scene.

## Source reuse and new implementation

| Component | Inherited/extracted | New VEIL work |
| --- | --- | --- |
| AIR3 | Supplied human GLB/textures, source skeletal/face/attention controllers, idle/talk captures, ACCAD walking sampler, hair/wardrobe and selected rendering helpers. | Multi-actor resource ownership, presentation/interpolation, room compositions, server snapshot adapter, procedural gestures, imports and audio-envelope integration. |
| GoonersBot | Selected standing/heat logic, token/Jaccard/cosine functions and credential detection patterns; architectural memory/planning concepts. | Triple-scoped JSON persistence, opaque identities, provenance/erasure, queueing, compact decision/reply-plan contract, bilingual parser additions and optional HTTP provider adapters. |
| VRM Avatar Maker | Complete editor and bundled asset collection, with retained upstream licenses/credits. | Self-hosting, VEIL host handoff, application upload/inventory integration and documented integration changes. |
| Multiplayer game | No Telegram, trading or blockchain application was imported. | React interface, `ws` server, schemas, episode, social graph, catalog/inventory and identity projections. |

The six AIR3 presets are variations of **one anatomical base**. The integrated
creator and imported models provide a separate route to different anatomy.
AIR3 reuse is documented against the supplied source archive; no unverified
commit identity is attributed to it. Source mappings, modification notices and
attribution records are retained with the components.

## Runtime and persistence

Node.js 24 or later is required by the application. A clean launch is:

```sh
npm ci
npm run build
npm start
```

The built application is served at `http://127.0.0.1:8787`; development uses
`npm run dev` and the client at `http://127.0.0.1:5173`. Optional configuration
is described in `.env.example` and the root README. No external model account
is needed for the local template mode.

JSON persistence is intended for one server writer per data directory. Profiles,
social relationships, inventory, room definitions and memory survive restart;
room chat, positions and active episodes do not. Session tokens are local
development credentials; complete account recovery and cross-device identity
are not implemented. Graceful shutdown releases Cortex's file lock.

## Validation scope

Run `npm run typecheck`, `npm test` and `npm run build` from the root. Automated
tests exercise real HTTP/WebSocket clients, episode rules, source-hidden
projections, asset access/validation, persistence, memory isolation and deletion,
provider fallback, and real-source CPU rig stepping. The release's final
verification command output is the authority for the aggregate test count.
The final assembled run passed **36 tests**, the TypeScript check and the
production build. See [VALIDATION.md](VALIDATION.md) for the exact scope and
browser observations.

The available browser exposed a disabled WebGL renderer. Browser QA therefore
verified the text/interface path, not the actual rendered avatar/room quality.
The source rig tests use actual geometry and animation buffers with empty
texture objects and run on the CPU. They do not establish GPU shader execution,
material quality, shadow quality, frame rate or memory behavior on a real GPU.

The following remain unverified end to end in this environment:

- Full creator GUI editing → VRM export → upload → rendered avatar.
- Multi-device microphone/voice playback and audiovisual synchronization.
- Live third-party model latency, quality and conversation consistency.
- Sustained room capacity, low-tier mobile performance and public-scale load.

The audio-envelope hook is a real signal input but remains a simple amplitude
fallback. Browser speech word-boundary cues are approximate. A complete
audio/phoneme/viseme pipeline and measured synchronization are future work.

## Known limits and deferred work

- **Rendering:** no automatic mesh LOD or complete collision/line-of-sight
  system. Procedural gestures and imported humanoid gait are not new motion
  capture. Source facial support is not Unreal/MetaHuman engine parity.
- **Voice:** no deployed SFU/TURN service or uniform human/AI media path for
  undisclosed mystery rooms. Raw P2P voice is limited to disclosed/revealed rooms.
- **AI:** deterministic keyless replies are limited templates, not an LLM;
  character memories are intentionally separate. Provider configuration does
  not by itself verify model quality or factual behavior.
- **Economy:** claims/listings are free. Payments, paid subscriptions, creator
  revenue sharing and anti-fraud operations are not implemented.
- **Operations:** the JSON store is not a horizontally scalable database.
  Production authentication, account recovery, private room access lists,
  operational dashboards and a staffed moderation service are separate work.
- **Content:** After Dark is an ambience preset without an explicit-content
  asset pack or generation pipeline.
- **Distribution:** Electron/Steam and Capacitor/Android are documented paths.
  No desktop executable, Steam upload, APK/AAB, signing or store approval is
  included in v0.1.0.

See [SERVER.md](SERVER.md), [AIR3_EXTRACTION.md](AIR3_EXTRACTION.md),
[CORTEX_EXTRACTION.md](CORTEX_EXTRACTION.md) and
[STACK_AND_DISTRIBUTION.md](STACK_AND_DISTRIBUTION.md) for implementation detail.
Component/source licenses remain in their own files and are indexed by the
root third-party notices.
