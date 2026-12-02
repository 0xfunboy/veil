# VEIL stack and distribution plan

Decision record, 2026-11-23. Official platform documentation was checked on that
date. Statements about future work below are implementation choices and targets,
not shipped capabilities or measured benchmarks.

## Decision for the first release

Continue with **TypeScript, React, Three.js and a Node.js room server**, preserving
the useful AIR3 avatar code and extracted GoonersBot memory package. Ship the
first playable development alpha in the browser. Add a desktop shell for a
subsequent Steam build and an Android shell once the same client has passed
mobile performance and input testing.

This choice follows the existing implementation: the browser renders avatars
and rooms, the server owns multiplayer state, and model inference is an optional
server-side service. A language migration would not directly improve character
art, animation retargeting, conversational quality or the social game loop.
Measure the limiting component before replacing it.

**Current distribution status:** this repository contains the browser/server
development project. This task has not built, signed, uploaded or approved a
Windows/macOS/Linux installer, Steam depot, APK or Android App Bundle. Electron
and Capacitor below are concrete follow-on paths; they are not existing release
artifacts.

## Current modules and responsibilities

| Module | Responsibility | Keep independent of |
| --- | --- | --- |
| `apps/client` | React interface, room rendering, movement/input, avatar presentation and chat. | Provider credentials and authoritative game answers. |
| `packages/avatar-runtime` | Reused/adapted AIR3 avatar loading, animation and expression behavior. | Account storage and room scoring. |
| `apps/client/public/avatar-studio` | Integrated character-creation assets and workflow. | The server's authorization decisions. |
| `packages/shared` | Typed message/schema contracts and common game data. | Renderer and database details. |
| `apps/server` | Sessions, room membership, WebSocket events, game phases, friends/inventory and authorized memory routes. | Browser-only graphics objects. |
| `packages/cortex` | GoonersBot-derived scoped memory, standing/heat, retrieval, planning and optional inference adapters. | Telegram, avatar rendering and the user-interface framework. |

The root runtime currently targets Node.js 24 or later. Dependency versions in
the lockfile are the reproducible implementation baseline. Do not independently
upgrade Three.js, the VRM loader and avatar-runtime dependencies without
checking their interaction.

Three.js's current `WebGLRenderer` requires WebGL 2; it no longer provides a
WebGL 1 path. Feature-detect the renderer and provide a clear unsupported-device
screen. Treat WebGPU as a separately evaluated future rendering path, not an
assumption about every player's device. [S1]

## Practical first-release scope

The first target is a small online social room with a complete round: join,
move, speak in text, inspect clues, discuss, vote, reveal and connect afterward.
The server already provides the foundation for several room templates,
fictional agents, profile persistence, free prototype inventory and social
connections. Keep the scope centered on making that experience repeatable and
reliable.

Before distributing the alpha beyond development testers, verify these
engineering outcomes on the actual build:

| Area | First-release acceptance target |
| --- | --- |
| Multiplayer | Two independent browser sessions join one server, observe the same room/round state and recover cleanly from disconnects. |
| AI integration | Keyless mode remains playable and is accurately described; configured inference is tested separately for latency, quality and failure recovery. |
| Social continuity | Profiles survive a server restart; friendship actions resolve against the right participant; room/character memories remain isolated. |
| Mystery protocol | Private cast metadata and hidden answers stay on the server until the designed reveal. |
| Avatar behavior | Every bundled avatar loads, walks/idles predictably and returns to a neutral expression after speaking. Imported models fail visibly when unsupported. |
| Rendering | Select an explicit low-tier reference phone and integrated-GPU laptop; target 30 fps on the phone and 60 fps on the laptop in the planned room capacity. These are targets, not achieved measurements. |
| Audio | Permission denial, mute/unmute, device change and interrupted playback have usable states. Assess phoneme/viseme quality with actual audio; mouth motion alone does not demonstrate realistic lipsync. |
| Persistence | Graceful shutdown closes JSON writers; backups and restoration are exercised. A public multi-instance deployment first needs a transactional shared store. |
| Client delivery | Loading progress, retry, reconnection, browser back behavior and missing-asset errors work without a developer console. |

For realistic presentation, spend the next art pass on a consistent rig,
correct proportions, skin/hair materials, eyes, lighting, contact shadows,
animation transitions and calibrated expression strengths. Pick one avatar
pipeline and one polished room before multiplying asset types. Raw polygon
count is a poor substitute for those details.

Normalize imported assets at ingestion: scale, facing direction, skeleton,
material limits, texture sizes, expression names and animation compatibility.
An arbitrary GLB is not automatically a fully rigged conversational avatar.
Keep model provenance and the existing source/asset notices with the asset
catalog; this document does not revisit the project's separate distribution
rights decisions.

## Why not change engine now?

The comparison below is an engineering judgment for this product and the code
already present, not a universal ranking of engines.

| Option | Strong fit | Tradeoff for VEIL | Decision |
| --- | --- | --- | --- |
| TypeScript + Three.js | Browser UI, shareable room links, existing AIR3/VRM integration and one language across client/server contracts. | The team must build gameplay tools, animation integration and asset budgets deliberately. | Use for the first release. |
| C++ + Unreal Engine | High-fidelity native environments and an established cinematic/character workflow. | Existing web UI and Three.js avatar code would need integration or replacement. Epic's documented browser delivery path includes Pixel Streaming: a packaged remote UE application sends rendered video/audio through WebRTC. That adds a remote rendering workload to operate. [S2] | Consider for a later native premium experience or bounded streamed showcase. |
| C# + Unity | A broad game-editor workflow, animation tooling and native client targets, with a supported Web build path. | C# gameplay and engine scenes would be a client rewrite; browser download, memory, shader and device testing remain necessary. Unity 6.3 documentation lists WebGL 2/WebAssembly requirements and platform-specific browser compatibility. [S3] | Reasonable if the team already has substantial Unity content and expertise; no rewrite justified by this alpha. |
| Godot + GDScript/C++ | An engine-led workflow and native/web exports. | Godot's documented web export uses WebAssembly/WebGL 2 and the Compatibility renderer. Godot 4 C# projects currently cannot export to the web. Threaded exports add cross-origin isolation requirements. [S4] | Viable for a new engine-centered project; use GDScript/C++ if browser export is a requirement. |

For the Unreal option, remote rendering cost and stream latency are an
architectural inference from the documented deployment model. A room with
independent viewpoints needs a deliberate rendering/session design; there is
no assumption that one streamed video produces independent free-camera
multiplayer for every viewer.

Changing the programming language does not automatically make a model remember
better or animate more naturally. Those outcomes depend on the data model,
inference, rigging and motion pipeline. Retain those contracts even if a future
client uses another engine.

## When Rust or Go would become useful

Keep the current TypeScript server while the team is learning which social
interactions retain players. Profile event-loop delay, room update time, memory
per connection, outbound bytes, provider latency and database contention under
representative concurrent rooms.

If a measured hotspot remains after ordinary fixes, use **Go** for an isolated
connection/session service or **Rust** for a tightly bounded CPU/memory-sensitive
service. Those are possible designs, not a claim that either automatically
outperforms the current server for this workload. Candidate boundaries include
movement fan-out, interest management, voice-related processing or offline asset
validation. Keep the HTTP/WebSocket protocol and persistent identity contract
stable while replacing one component.

Before a language rewrite, the likely structural upgrades are a transactional
database, separated inference jobs, bounded queues/backpressure, connection
limits, asset delivery and observability. Cortex's JSON adapter is explicitly a
single-writer development store. Its ownership/provenance semantics must survive
a future database adapter; an embedding index alone is not the authority for
who can retrieve a fact.

## Browser distribution first

The repository currently provides these root commands:

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run build
npm start
```

`npm run build` builds the browser client. `npm start` runs the Node server;
the current server can serve the built `dist/client` output. The development
server and production serving configuration are separate concerns. Pin the
Node version used in CI and deployment to a supported version compatible with
the root package.

For an online test deployment, put the application behind HTTPS, support
WebSocket upgrades, configure the known frontend origin, persist the server's
data directory and keep inference keys on the server. Serve static models and
textures with cache/version rules so a new client build does not mix incompatible
assets. A static-only host cannot run the authoritative multiplayer server.

The first acquisition surface should remain a room URL: a person can open an
invitation, create or restore a profile, and enter the round. An eventual desktop
or Android client should resolve the same room invitation into the same backend,
not split the community into separate lobbies.

## Desktop and Steam path: Electron

Electron packages web code with Chromium and Node.js for Windows, macOS and
Linux. That provides a reuse path for the existing client; it is not a native
engine conversion. Electron's documentation separates executable packaging,
signing, publishing and updating. [S5] [S6]

Implement a future `apps/desktop` with the following boundaries:

1. Package the built client and versioned assets locally. Connect the same
   authenticated network protocol to the hosted VEIL backend.
2. Keep Node integration disabled in the renderer, enable context isolation and
   sandboxing, and expose only narrowly typed desktop functions through a
   preload bridge. Treat chat, imported models and room content as untrusted
   application data. These choices follow Electron's official guidance. [S7]
3. Add room deep links, app lifecycle handling, microphone permission handling,
   keyboard shortcuts and an explicit disconnected/offline state. Do not bundle
   server credentials or a production memory database in the installer.
4. Build and test each intended OS/architecture. Start with a Windows test build
   if that matches the audience; add macOS/Linux only after their actual builds
   pass. A working browser client is not evidence of a working desktop package.
5. Add a small optional Steam platform adapter for selected features such as
   invitations or achievements. Evaluate its native bridge, Electron ABI
   compatibility, overlays and account linking on the actual target build.
   The core game and its identity should remain usable without that adapter.
6. Configure the Steam application launch executable, OS-specific depots and
   private test branch; upload the packaged files with SteamPipe. Valve documents
   this executable/depot workflow. Shipping on Steam is a separate distribution
   step, not the output of `vite build`. [S8]

Use one update authority for the Steam package: deliver its bundled application
through Steam's build/depot flow, while retaining compatibility with versioned
server APIs. Direct-download Electron distribution may have its own update
mechanism. Avoid two updaters competing to replace the same installation.

No native Steam integration, platform binary or store approval is claimed by
the current repository. The initial online backend remains necessary for a
multiplayer game regardless of the desktop distribution channel.

## Android path: Capacitor

Capacitor provides an Android native runtime with a bridge between JavaScript
and Java/Kotlin. Its installation flow copies a built web bundle into the native
project through synchronization. That is a practical way to reuse the Three.js
client while adding targeted native functions. [S9] [S10]

Implement a future `apps/mobile` or equivalent platform directory only after
the browser client is usable on the selected phone:

1. Build the client, configure Capacitor's `webDir` to the client output and add
   the Android project. Synchronize the compiled assets before opening/building
   the native project.
2. Make the API/WebSocket endpoint configurable. A WebView's local origin is
   different from the public website; allow only the intended native origins
   and authenticate requests on the server.
3. Add deliberate touch controls, safe-area layouts, keyboard-resize behavior,
   Android back navigation, app-pause/resume and reconnection. Stop or reduce
   unnecessary rendering when backgrounded.
4. Test microphone permissions, audio output changes, interruptions, headset
   removal and network switching on physical devices. Select a low graphics
   preset and measure sustained frame rate/heat, not only a short launch test.
5. Use a small native plugin surface only where needed, such as validated deep
   links or platform storage. Keep provider secrets and room authority off the
   device. Add durable account linking before promising seamless cross-device
   identity; a browser's local guest session is not automatically an Android
   account.
6. Produce an installable internal APK for device testing, then a signed release
   artifact using the Android toolchain. A future store submission and its
   acceptance are separate work. Neither artifact has been produced here.

Capacitor does not turn the renderer into a native Unreal/Unity game or remove
WebView/GPU limits. If mobile profiling eventually proves that the experience
needs a different renderer, preserve the backend, identity, social graph and
Cortex contracts and replace the client deliberately.

## Suggested delivery order

| Milestone | Deliverable | Decision it resolves |
| --- | --- | --- |
| 1. Browser development alpha | One tested online build and reproducible server setup. | Does the social round work with several real people? |
| 2. Visual and conversation pass | One polished avatar pipeline, one polished room, evaluated inference and audio behavior. | Does the experience justify returning with friends? |
| 3. Hosted closed alpha | Operational persistence, reconnection, instrumentation and invitation flow. | Can the service support repeat sessions reliably? |
| 4. Desktop test package | Packaged client and private distribution tests. | Does installation improve access/retention for the target audience? |
| 5. Android device alpha | Capacitor package tested on the chosen device tiers. | Is the phone experience good enough to distribute? |
| 6. Store-specific release work | Final platform adapters, signing, assets and submission. | Is each channel ready on its own measured merits? |

These are sequential validation goals. They do not assign dates, promise
approvals or imply that the current alpha already meets them.

## Official sources

All accessed 2026-11-23. Version-specific limitations should be checked again
when selecting the actual build toolchain.

- **[S1]** [Three.js, WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html)
- **[S2]** [Epic Games, Pixel Streaming](https://dev.epicgames.com/documentation/en-us/unreal-engine/pixel-streaming-in-unreal-engine)
- **[S3]** [Unity 6.3 LTS, Web browser compatibility](https://docs.unity.com/en-us/engine/6000.3/manual/platform-specific/webgl/intro/browsercompatibility)
- **[S4]** [Godot stable, Exporting for the Web](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html)
- **[S5]** [Electron, Introduction](https://www.electronjs.org/docs/latest)
- **[S6]** [Electron, Distribution Overview](https://www.electronjs.org/docs/latest/tutorial/distribution-overview)
- **[S7]** [Electron, Security](https://www.electronjs.org/docs/latest/tutorial/security)
- **[S8]** [Valve, Uploading to Steam](https://partner.steamgames.com/doc/sdk/uploading)
- **[S9]** [Capacitor, Android](https://capacitorjs.com/docs/android)
- **[S10]** [Capacitor, Installing Capacitor](https://capacitorjs.com/docs/getting-started)
