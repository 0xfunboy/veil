# VEIL — social game development alpha

**v0.1.0 · Browser multiplayer with human players, fictional AI characters,
customizable avatars and a ten-minute cooperative mystery.**

VEIL combines a new TypeScript multiplayer application with selected AIR3
avatar/animation code, a GoonersBot-derived social-memory package and the
self-hosted VRM Avatar Maker. The first release is a runnable development alpha,
with a deterministic keyless character mode and optional external inference.

## Quickstart

Install **Node.js 24 or later** and run these commands from the repository root:

```sh
npm ci
npm run build
npm start
```

Open **[http://127.0.0.1:8787](http://127.0.0.1:8787)**. No API key is required.
Create a local profile and enter a room. Keep the terminal running while you play.
Stop the server with Ctrl+C so its persistent stores close cleanly.

For development with live client/server updates:

```sh
npm run dev
```

Open **[http://127.0.0.1:5173](http://127.0.0.1:5173)**. Vite proxies the local
API and WebSocket connection to the server on port 8787.

To test multiplayer, open a second browser or a private/incognito window and
create a **different profile**. Ordinary tabs in the same browser share the
saved session; a second connection for that profile can replace the first.
Join the same room in both sessions.

The default server listens on the local machine. For another device on your
network, configure `HOST`, the appropriate frontend origin and your network
access deliberately. A remote deployment needs HTTPS/WSS and a running Node
server; a static website host alone cannot run the multiplayer backend.

## What is included

| Feature | v0.1.0 implementation |
| --- | --- |
| Rooms | Rooftop, Listening Lounge and After Dark templates, plus persistent user-created/hosted rooms. Hosted rooms have owner controls; invitation-only/private access lists are not implemented. |
| Multiplayer | Authoritative WebSocket room state, validated movement, chat, gestures, reconnect behavior and private role cards. |
| Avatars | Six AIR3 looks using **one anatomical base**, with source animation, hair/wardrobe options and appearance controls. They are not six independently modeled bodies. |
| Character Studio | Complete self-hosted `ffunch/vrm-avatar-maker` web editor, with body/face/hair/clothes/accessory authoring and a host handoff for exported VRM. Its code and assets have their own retained MIT/CC0 notices. |
| Imports and collection | Self-contained GLB/VRM upload, structural/resource validation, wear, owner listing and free claims. Imported model capabilities depend on its rig, clips and expressions. |
| Social profiles | Persistent local profiles, mutual human friendship requests and separate AI-character following. |
| Episode | **Blackout at the Rooftop**: ten-minute phases, six clue cards, symbol proposals, voting, deterministic result and host-controlled cast reveal. |
| Mystery mode | Room-local aliases and opaque participant IDs; origin labels remain out of unrevealed participant projections and agent context. Disclosed rooms show the cast directly. |
| Memory | Per-room/person/character facts, provenance, correction/removal, independent standing and heat, lexical retrieval and optional embeddings. English and selected Italian declarations/commands are recognized. |
| Dialogue | Deterministic local templates by default; optional OpenAI-compatible or Ollama generation. Provider failure falls back to local dialogue. |
| Audio | Optional browser read-aloud, disclosed/revealed-room P2P voice signaling, and avatar runtime hooks for timed mouth cues or real audio amplitude. Full voice interoperability is not verified in this release. |

After Dark currently changes ambience and room metadata; it does not include an
explicit-content asset pack or generator. Collection items and claims are free
prototype operations; no payment service or real-money economy is active.

## Playing and creating

Use the room directory to choose a room. The host can start the episode; collect
your private clue, share information, propose a symbol order during assembly and
vote during the decision phase. The server controls timing and checks the
result. Social connection and memory actions become available after the reveal
or in a disclosed room, avoiding an identity leak through different action
responses. Mystery mode controls protocol disclosure; it cannot guarantee that
players will be unable to infer identity from conversation or prior familiarity.

In the 3D view, click the floor or use **WASD/arrow keys** to move, click an
avatar to select it, right-drag to orbit and scroll to zoom. Touch gestures are
supported. Open **Avatar → Character Studio** to author a model, or import a
self-contained `.glb`/`.vrm` of up to 30 MB. The server rejects unsupported
external resources, compressed formats or resource budgets; see the server
documentation for the exact supported subset.

Memory examples include `Remember drink: jasmine tea`, `Mi piace il jazz`,
`Ricordati che preferisco gli enigmi`, `Correggi drink: coffee` and
`Dimentica che Mi piace il jazz`. Removal is also available in the memory panel.
Direct addresses such as `Mara, ricordati che ...` or `@Mara Mi piace il jazz`
work when Mara is the selected responding character.
Facts belong to a particular character in a particular room. The responding
character can change between turns, so another character does not automatically
inherit the fact. See [Cortex extraction](docs/CORTEX_EXTRACTION.md) for exact
commands, scope and provenance behavior.

## Optional model configuration

Copy `.env.example` to `.env` and choose the adapters you actually want to run.
The project launch scripts load the optional `.env` file with Node's native
environment-file support. Keep credentials in that server-side file or your
deployment environment; never place them in `VITE_*` variables or public assets.

Example for an already installed local Ollama model:

```dotenv
VEIL_LLM_PROVIDER=ollama
VEIL_LLM_BASE_URL=http://127.0.0.1:11434
VEIL_LLM_MODEL=your-installed-chat-model
```

For an OpenAI-compatible server, set `VEIL_LLM_PROVIDER=openai`, its base URL
including `/v1`, its model name and `VEIL_LLM_API_KEY` when required. Both base
URL and model are needed to enable generation. There is no default paid model.
The `VEIL_EMBEDDINGS_*` settings independently enable embeddings; lexical memory
retrieval remains available without them. Model installation, provider access
and live model quality are separate from the keyless demo.

General configuration includes `PORT` (8787), `HOST` (`127.0.0.1`),
`VEIL_DATA_DIR` (`./data`) and `VEIL_ALLOWED_ORIGINS`. Full adapter settings are
documented in [Cortex extraction](docs/CORTEX_EXTRACTION.md).

## Persistence and architecture

The browser renders with React/Three.js and sends intentions to a TypeScript
Node server. The server owns membership, timing, card permissions, proposals,
votes and disclosure. It is a small `ws` server; this version does not use
Colyseus.

Use **one server process per data directory**. Profiles, hashed sessions,
friendships, follows, inventory/listings and room definitions persist in
`data/veil.json`; Cortex persists in `data/cortex.json`; imported assets live in
`data/assets/`. Writes use atomic file replacement. Positions, room chat and
active episode state are transient. Cortex uses a writer lock: after a hard
kill, verify that the recorded process is no longer running before removing a
stale lock. Back up the entire data directory when moving an installation.

Local bearer sessions are a development identity mechanism, not full account
recovery or cross-device authentication. Distributed storage, production
authentication and operational scaling remain follow-on work.

## Verification and current limits

```sh
npm run typecheck
npm test
npm run build
```

The automated suites cover server/API/WebSocket behavior, episode logic, asset
validation, scoped memory and source-avatar CPU rig behavior. They do not
establish production load capacity or rendered visual quality.

**The available QA browser had WebGL disabled.** The text-mode interface was
tested; the actual 3D room appearance, GPU shader execution, frame rate and
creator GUI-to-VRM export were not visually verified there. Use a WebGL 2-capable
browser to review the 3D experience. CPU rig tests use the real source geometry
and animation with placeholder texture objects, so they are not rendered-image
tests.

Realistic speech synchronization still needs a complete audio and
phoneme/viseme timing pipeline. `attachAudio`/amplitude can drive a simple jaw
response; word-boundary or text cues are approximations. No realistic-lipsync
benchmark or voice end-to-end claim is made. Voice currently needs a disclosed
or revealed room; a homogeneous SFU/TTS path and production STUN/TURN deployment
are not included.

Also deferred: payments, private room access lists, furniture collision and
line-of-sight interaction, automatic avatar LOD, a complete moderation operation,
and native packaging. **No Steam executable/depot or Android APK/AAB has been
built or approved.** This is the first development alpha, not a finished
production service.

## Project guide

| Path | Purpose |
| --- | --- |
| `apps/client` | Browser interface and application integration. |
| `apps/server` | Authoritative HTTP/WebSocket server and episode. |
| `packages/shared` | Message contracts, validation schemas and authored clues. |
| `packages/avatar-runtime` | AIR3 extraction plus new multi-actor/room/import adapters. |
| `packages/cortex` | GoonersBot-derived memory, standing/heat and new provider adapters. |
| `apps/client/public/avatar-studio` | Integrated VRM Avatar Maker and asset notices. |

Read [release notes](docs/RELEASE_NOTES.md), [validation results](docs/VALIDATION.md),
[packaging instructions](docs/PACKAGING.md), [server contract](docs/SERVER.md),
[AIR3 extraction](docs/AIR3_EXTRACTION.md), [Cortex extraction](docs/CORTEX_EXTRACTION.md)
and [stack/distribution plan](docs/STACK_AND_DISTRIBUTION.md).
Original source and asset terms are retained separately; consult
[third-party notices](THIRD_PARTY_NOTICES.md) and the notices beside each
extracted component. This repository is not offered under one blanket license
that overrides those terms.
