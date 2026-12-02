# VEIL v0.1.0 validation record

Date: 2026-11-23. Environment: Node.js 24.22.3, Linux, pinned npm lockfile.
These results describe the assembled development alpha. They are not a
production certification or a performance benchmark.

## Automated verification

| Check | Observed result |
| --- | --- |
| `npm run typecheck` | Passed; no TypeScript errors. |
| `npm test` | **36 passed, 0 failed, 0 skipped.** |
| Server integration subset | 5 passed using real HTTP requests and WebSocket clients. |
| Cortex subset | 23 passed. |
| Avatar/runtime subset | 8 passed. |
| `npm run build` | Passed with Vite 8.3.8; 64 transformed modules. |
| Built-client JavaScript | 1,625,279 bytes; the build reports approximately 498 KB gzip. |
| Production HTTP smoke check | 8 paths returned HTTP 200 with nonempty bodies and expected content types. |

The bundle-size warning is retained: the main JavaScript chunk exceeds the
configured 1,600 KB warning threshold. Code splitting and avatar LOD remain
optimization work; changing a warning threshold would not solve download cost.

The server tests cover authentication, simultaneous clients, room isolation,
hidden-origin projections, host permissions, movement bounds, reconnects,
friendship persistence, signed assets and ownership, episode scoring,
actual local Cortex responses, scoped memory, blocking and report persistence.

Cortex tests cover stable identity across name changes/restarts, room/person/
character isolation, provenance, corrections/retractions, replay and in-flight
erasure, standing/heat decay, embedding fallback and dimensions, secret
redaction, optional provider requests, writer locking, Italian commands and
verified character-address parsing. Provider HTTP requests use test doubles;
live model latency or quality is not established by these tests.

The avatar tests validate source hashes, model/image dependency paths,
wardrobe attribution, three independently stepping real-source rigs,
installed Three shader patch compatibility, measured PCM/silence response
without microphone echo, and incremental navigation within server movement
limits. CPU rig tests replace image decoding with empty texture objects;
the source geometry, skeletons and motion buffers are real.

## Production-serving smoke check

A separate server instance with an empty temporary data directory served:

- The compiled application entry HTML and its generated JavaScript bundle.
- The embedded creator's editor HTML and JavaScript.
- The creator's compressed base model and vendored Three.js module.
- The AIR3 base GLB and a required face normal texture.

This checks the important `dist/client` plus `apps/client/public` fallback
layout used by `npm start`. It does not demonstrate that a browser rendered
those bytes. The temporary test instance was closed cleanly.

## Browser observations

The development preview was exercised through the browser interface:

- Local profile creation and restoration after a page reload.
- Entering the mystery rooftop, with masked participant names, and switching
  to the disclosed Listening Lounge.
- Sending an Italian message and receiving a character response.
- Viewing the persisted facts `Mi piace il jazz` and
  `preferisco le serate tranquille.` in Mara's memory panel.
- Selecting the Ember appearance and seeing its corresponding hair/outfit
  control values.
- Claiming the Cap accessory and receiving the collected/Wear state.
- Starting the episode and receiving assigned private clue cards, a running
  briefing timer and correctly disabled phase-specific controls.
- Creating a hosted room and observing its room title and participants.
- Opening the embedded Character Studio and its explicit graphics warning.

Source hot reloads during integration exposed a stale connection lifecycle
issue. The client now captures the relevant socket, ignores callbacks from
superseded sockets and clears old reconnect timers. The final browser pass
used a fresh client connection and completed the interactions listed above.
Two ordinary tabs sharing one profile are still not two independent players;
use separate browser profiles or an incognito window.

## Explicitly unverified

**The available browser reports a disabled WebGL renderer.** The text fallback
and interface work, but the following require a graphics-enabled device:

- Actual 3D room/avatar appearance, PBR/shadow execution and visual animation
  continuity under networking.
- Creator editing/export followed by an uploaded VRM rendering in a room.
- GPU frame rate, memory consumption, loading time and sustained mobile heat.

Also unverified here: real microphone-to-peer playback and audiovisual
synchronization; external LLM/embedding service operation; production traffic;
Docker image execution; Windows/macOS/Linux installers; Steam integration;
Android APK/AAB builds. No paid marketplace transaction was implemented or run.

The first alpha provides working browser/server source and testable component
boundaries. Realistic phoneme-based lipsync, reduced-poly avatar variants,
internet-wide voice infrastructure, transactional shared storage, durable
cross-device accounts and store packaging remain subsequent development work.
