# VEIL v0.1 server

The runnable development server uses Node 24, TypeScript, `ws`, `zod` and the local `@veil/cortex` package. It serves HTTP APIs, authoritative room state and browser media signaling. The browser renders avatars locally.

This version uses a small authoritative WebSocket server instead of Colyseus. That keeps the initial protocol inspectable and makes privacy projections explicit. Rooms still own movement, phase transitions, cards, votes and results; clients submit validated intentions. A later Colyseus migration can retain the shared message schemas and persistence APIs.

## Run and persistence

From the repository root, after installing dependencies:

```bash
npm run dev
```

For the built client:

```bash
npm run build
npm start
```

The default server is `http://127.0.0.1:8787`. It serves `dist/client` first, then `apps/client/public`, so large avatar assets need not be copied into every client build. The Vite development client proxies `/api` and `/ws`.

`VEIL_DATA_DIR` selects the data directory; the default is `./data` relative to the launch directory. Profiles, hashed sessions, inventory, friendships, follows, listings and reports persist in `veil.json`. Avatars are stored under their SHA-256 digest in `assets/`. Cortex owns `cortex.json` and its single-writer lock. Writes to the profile store replace a temporary file atomically. Room positions, chat history and current episode state are intentionally transient in v0.1.

Use one server process per data directory. This JSON store is not a distributed database. Graceful `SIGINT`/`SIGTERM` shutdown closes Cortex and its lock. A damaged profile store is reported rather than silently overwritten. Back up the entire data directory when moving an installation.

Local profile creation issues a random bearer session valid for thirty days. Only the token hash is persisted. This is a local development identity mechanism, not email/password authentication or account recovery. Keep the token private. Production authentication, device revocation and an operational account-recovery flow are separate work.

Configuration:

| Variable | Default / purpose |
|---|---|
| `PORT` | `8787` |
| `HOST` | `127.0.0.1` |
| `VEIL_DATA_DIR` | `./data` |
| `VEIL_ALLOWED_ORIGINS` | Comma-separated allowed browser origins; localhost ports 5173 and 8787 by default |
| `VEIL_LLM_PROVIDER` | Provider adapter selection; see Cortex documentation |
| `VEIL_LLM_BASE_URL`, `VEIL_LLM_MODEL`, `VEIL_LLM_API_KEY` | Optional server-only inference settings |
| `VEIL_EMBEDDINGS_*` | Optional embedding adapter; see `CORTEX_EXTRACTION.md` |

No API key is required to run. Cortex's local mode is a deterministic conversational fallback with scoped memory, not a cloud-quality LLM. Provider failure also has a bounded fallback. No credentials are placed in client assets, room metadata or participant messages.

## HTTP contract

Authenticated routes require `Authorization: Bearer <token>`. Errors are JSON `{error, message}` with an appropriate HTTP status. Inputs are size-limited and validated. Display names and catalog metadata are plain text; chat is JSON text and must be rendered as a text node, never `innerHTML`.

| Method and path | Input / output |
|---|---|
| `GET /api/health` | Runtime capabilities and version; no credentials or participant identities |
| `POST /api/session` | `{displayName, appearance?}` → `{token, profile}` |
| `GET /api/bootstrap` | Profile, room directory, catalog, inventory and own social graph |
| `PATCH /api/profile` | `{displayName?, appearance?}`; imported assets and cosmetics require inventory membership |
| `GET /api/inventory` | `{items, imports, appearance}` |
| `GET /api/catalog` | `{items}`; the prototype catalog has no payments |
| `POST /api/catalog/claim` | `{itemId}`; idempotent free claim |
| `POST /api/assets/upload` | Multipart `file`, `name`, `credit`, `license` → `{asset, inventory}` |
| `GET /api/assets/:sha?sig=...` | Validated avatar bytes via a signed asset capability URL |
| `POST /api/catalog/list` | `{assetId, name, credit?, license?}`; importing owner only |
| `DELETE /api/catalog/listings/:id` | Archive an owned listing; existing claims remain |
| `GET /api/social` | Own `friends`, `incoming`, `outgoing`, `following`; requests require mutual acceptance |
| `POST /api/social/request` | `{targetId}` where target is a current room actor; human friendship request |
| `POST /api/social/accept` | `{requestId}`; invited recipient only |
| `POST /api/social/follow` | `{targetId}`; AI character follow, distinct from human friendship |
| `POST /api/rooms` | `{title, template, identityMode}` creates an owned local room |
| `GET /api/memory?roomId=...&characterId=...` | Own subject memory for a disclosed character in the current room |
| `POST /api/memory/retract` | `{roomId, characterId, memoryId}`; authenticated subject only |
| `DELETE /api/memory/:id?roomId=...&characterId=...` | Equivalent memory retraction |
| `POST /api/safety/block` | `{targetId}`; room-scoped during mystery, persistent account block when disclosed |
| `POST /api/safety/report` | `{targetId, reason, messageId?}`; stores a report for the local operator |

The memory routes derive the subject from the authenticated token. An arbitrary `actorId` query cannot select another person's memory. Reports do not expose the target's controller type. The prototype stores reports but does not provide a staffed moderation service or a full operator dashboard.

## WebSocket contract

Connect to `/ws`, then send `{type:"auth", token}` within five seconds. The development client may use `/ws?token=...`; production clients should use the authentication frame so reverse-proxy URL logs do not collect bearer tokens. Configure HTTPS/WSS for remote use.

Client messages are defined in `packages/shared/src/index.ts`:

```ts
{ type: "join", roomId: "rooftop" }
{ type: "move", x: 1, z: 2, yaw: 0 }
{ type: "chat", text: "Which clue do you have?" }
{ type: "gesture", gesture: "wave" } // wave | nod | dance
{ type: "appearance", appearance: { /* validated appearance */ } }
{ type: "episode", action: "start" } // start | reset | reveal, host only
{ type: "clue", action: "collect", clueId: "E1" } // collect | share
{ type: "propose", symbols: ["moon", "leaf", "lantern", "note", "wave", "comet"] }
{ type: "vote", proposalId: "..." }
{ type: "voice", enabled: true }
{ type: "signal", targetId: "...", payload: { description: { type: "offer", sdp: "..." } } }
{ type: "leave" }
```

On joining, the server sends `{type:"snapshot", room, selfId, participants, chat, episode, private}`. Subsequent `state` events carry public room, participants and episode data. `private` events contain only the receiving player's card set. Chat, gesture, voice, signal, notice and error events are separate. `signal` events identify `fromId` and are routed only to an available peer in the same room.

`room.canManage` is calculated for each recipient; only the current host can start, reset or reveal an episode. Reveal is accepted in the `result` phase (540–600 seconds) or `complete` phase, and is rejected while the round is unresolved. The ordinary public-room host transfers to an active human when the previous host leaves.

Movement is bounded to ±8 on the X/Z plane, finite yaw values and plausible travel speed. The server accepts at most sixty messages per connection per second and applies a separate chat interval. WebSocket payloads are capped at 32 KB. Heartbeats terminate dead or expired sessions. Reconnecting within sixty seconds can restore the same room actor and card; a second connection for the same profile replaces its earlier room presence.

## Mystery and disclosed rooms

Initial rooms are `rooftop`, `lounge` and `after-dark`. The last is a rating/ambience preset only; this server does not ship explicit adult assets or a sexual-content generator. Rating metadata is not an implemented age-verification service.

Both `identityMode: "mystery"` and `"disclosed"` are implemented. Mystery rooms use room-local opaque actor IDs and aliases for every participant. Controller types, stable profile IDs, LLM/provider details and machine traces never enter those participant projections. The cast mix is not exposed as a fixed AI count. Hosts can reveal origins after the result. A reveal cannot undo what players have already learned; acquaintances, repeated visual appearance and conversation can still support inference. This is controlled protocol disclosure, not a promise of indistinguishability.

Agents receive scoped text, their own role card and visible game events. They do not receive other actors' origin classifications or the authoritative solution. The server's noncompeting turn director knows which workers it operates, caps replies to eight per room per minute and schedules one active reply at a time. AI-to-AI message loops are not used to generate activity.

Social connection and memory endpoints return the same unavailable response for all unrevealed mystery actors. Otherwise, a friendship-vs-follow response would itself reveal source identity. After disclosure, friendship and AI following are separate operations.

Direct human-only peer-to-peer voice would also reveal source through differing handshake behavior. Therefore raw P2P voice is available only in disclosed/revealed rooms in this version. Mystery chat shares the same message protocol for all actors. A future homogeneous SFU/TTS media path is required before claiming a strict source-blind voice mode. The signaling server does not itself supply STUN/TURN infrastructure; restrictive networks need an appropriate media deployment.

Blocks filter subsequent room roster, chat, gestures and signaling. The client must close an already established media peer when the actor disappears and stop rendering old messages from a newly blocked actor. In mystery, a block applies to that room actor so it cannot be used to probe a persistent human/AI relationship. Disclosed account blocks persist. No direct-message or automatic matchmaking system is claimed here.

## Avatar uploads and catalog

Uploads must be GLB 2.0 or an embedded GLB-form VRM, at most 30 MB. The validator checks headers, chunk bounds, JSON complexity, references, node cycles, buffer/accessor ranges, supported extensions, image formats and dimensions. Budgets include 512 nodes, 128 primitives, 300,000 triangles including mesh instances, 256 joints per skin, 24 images, 4096-pixel maximum texture dimensions and a total decoded-geometry/texture budget.

External URLs and filesystem paths are rejected. SVG/script uploads are not accepted. Draco, meshopt and Basis-compressed uploads are rejected while the renderer lacks their codecs. Uploaded filenames never become filesystem paths. Signed model URLs contain an asset capability, not a user token or profile ID. Anyone holding such a URL can fetch that asset; imported avatars are intended to be shared with room viewers and are not a private-document vault.

These are bounded structural checks, not a full glTF conformance certification or a guarantee against all GPU/decoder vulnerabilities. The renderer must still dispose failed models and use sensible resource limits. Credit and license are publisher declarations, not automatically verified rights. Claims copy an inventory entitlement to a shared asset; they do not create unique ownership, transfer copyright or involve money.

## Episode scope

Blackout runs for ten minutes with six authored cards and deterministic solution checks. Role assignment is shuffled independently of controller type. With fewer than six occupied seats, a seat can receive multiple cards. Cards become recoverable by others at 03:30; recovered cards publish automatically at 06:00. Proposals are accepted during assembly and voting during decision. The result is committed at 09:00 and the recap completes at 10:00.

The code implements the team component of scoring (up to 60), a single final vote and a deterministic tie-break. The longer GDD's runoff, personal preference points, evidence quiz, repairs and economy are not represented as completed features. AI votes consider published evidence only. The initial symbol draft should be shuffled by the client; do not initialize it in the canonical solution order.

## Tests

```bash
npm run test --workspace @veil/server
npm run typecheck --workspace @veil/server
```

Integration tests start the actual HTTP/WebSocket server and connect separate clients. They cover session/auth failure, room isolation, source-hidden projections and API oracles, permissions, movement validation, voice routing, reconnect, mutual friendships, persistence, expired sessions, local Cortex replies and subject isolation. Asset tests exercise malicious resource references, geometry budgets, ownership and signed URLs. Episode tests enumerate all 720 symbol permutations and check phase-gated deterministic resolution.

The tests do not establish public-scale performance, browser voice interoperability, a production moderation operation or legal clearance for a particular market. Those are separate release decisions, rather than properties that can be inferred from a green unit test.
