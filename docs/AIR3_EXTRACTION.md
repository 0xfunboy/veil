# AIR3 extraction and VEIL runtime adaptation

Extraction date: 2026-11-23. Input: the user-supplied `airewardrop-dapp-main` archive. The supplied original directory remains untouched. A commit ID for this uploaded archive was not independently established; it must not be conflated with the separate earlier audit of the public `air3live` repository.

## Extracted material

Source code prefix: `src/projects/air3/solana/live/avatar/runtime/`.

Source asset prefix: `public/assets/projects/air3/live/air3/`.

| Original component | Destination / use |
| --- | --- |
| `air3-avatar.mjs` | `packages/avatar-runtime/src/vendor/air3/`; skeletal animation, source corrective skeleton synchronization and up to twelve skin influences |
| `air3-face.mjs`, `air3-attention.mjs` | Facial cues, explicit emotions, blinking, gaze and bounded head attention |
| `air3-talk-shoulders.mjs`, `air3-talk-posture.mjs`, `motion-blending.mjs` | Continuous idle/talk transition and posture corrections |
| `air3-locomotion.mjs`, `motion/accad-female1.mjs` | Recorded ACCAD walking capture and source retarget sampler |
| `air3-stage-motion.mjs`, `air3-walk-path.mjs` | The two-bone IK solver is reused for VEIL gestures; the original monitor navigation controller is not activated |
| `air3-hair.mjs`, `air3-hair-wardrobe.mjs` | Source short hairstyle and available wavy ponytail, tint and hair response |
| `air3-clothing.mjs`, `air3-footwear.mjs`, `air3-garment-mask.mjs` | Source interchangeable wardrobe and body draw masking; the initial UI exposes the supplied top/hair options |
| `avatar-materials.mjs` | Source PBR material reconstruction, modified for a world-owned shared texture cache |
| `studio-rendering.mjs` | Its authored softbox PMREM environment; original trading/studio UI and screens are not used |
| `LICENSE.AIR3.md` | Preserved in the vendor directory and beside the public asset notice |
| `models/`, `textures/`, `hair/`, `footwear/`, `clothing/` | `apps/client/public/assets/air3/`: 29 original asset/manifest files, 61,184,729 bytes before added notices |

`packages/avatar-runtime/SOURCE_MANIFEST.json` contains the SHA256 and size of each of 47 source files at extraction. For the modified material module, `sourceSha256` deliberately identifies the uploaded original. The modification is recorded below. Asset bytes are copied unchanged; no copyrighted third-party anatomy or textures have been synthesized or substituted.

Not extracted: `.env` files, credentials, private keys, blockchain programs, trading code, project branding screens, or narration recordings. The source manifests mention some items not present in the upload. Those references are preserved for attribution but do not make the missing files available in VEIL. In particular, the Artemis noncommercial hairstyle and Shoes Test assets are not exposed by VEIL.

## Code modifications and new code

The copied `avatar-materials.mjs` has a prominent dated adaptation notice. It accepts `sharedTextureCache`, caches fully configured texture promises by URL/color-space/repeat/quality, avoids disposing shared source maps when replacing actor materials, and defers shared-map cleanup to the world factory. Its PBR shader reconstruction is retained.

New VEIL modules are `avatars.mjs`, `index.mjs`, `presets.mjs`, `rooms.mjs`, `audio.mjs` and `navigation.mjs`. The adapter creates one source GLTF template per world, uses Three's skeleton clone utility for independent actor bones, and shares immutable original geometry and textures. Body geometry is cloned because wardrobe masking changes its index; brow geometry is cloned because the source face controller modifies its positions. Each actor owns its mutable material instances, facial state, animation mixer and generated wardrobe. Source maps are released by the factory after actors are removed. Imported VRM instances own their own parsed rig resources.

The room module creates new, open compositions with stone/wood materials, soft seating, perimeter furniture, plants, lights, glass railings and a city silhouette. It does not copy AIR3 trading monitors or logos. The launch templates are rooftop, lounge and after-dark. After-dark is an atmospheric lounge variant without explicit content assets. A gallery composition exists for future room instances.

The runtime accepts server snapshots and interpolates presentation only. It does not invent controller identity, expose account identifiers, determine role disclosure, or authorize room access. Human disclosure and agent observation filtering remain server/UI responsibilities.

For local movement, a click stores a destination rather than emitting one distant position. `navigation.mjs` produces incremental requests from the latest authoritative position at approximately six requests per second, targeting 1.65 m/s and capping each step at .32 m. The cap fits even the server's .35 m tolerance when delayed packets arrive together. Server acceptance, room bounds and any future collision system remain authoritative. Server snapshots advance the displayed walk; a disconnected client does not pretend the requested destination was reached.

## Supported animation and limits

The supplied main GLB contains `MH_Idle01_UE`, `MH_Idle02_UE`, `MH_Idle03_UE`, `MH_Talk`, `MH_Talk01`, `MH_Talk02` and `MH_Talk03`. AIR3 walking uses the extracted ACCAD capture sampler. Movement distance and heading come from the server snapshot; the runtime samples the capture at a speed related to observed movement. Network interpolation can still produce foot sliding. It does not implement full contact-aware navigation or collision avoidance against furniture.

Structural inspection of the supplied base GLB measured 21,666,344 bytes, 267,252 triangles, 1,317 nodes and three skins. The source adapter addresses 342 body bones and seven skinned primitives. CPU evaluation of the initial idle pose gives an approximately 1.752-metre bounding height; the presentation wrapper normalizes this to 1.76 metres. The source is forward-facing along approximately +Z, consistent with `yaw = atan2(deltaX, deltaZ)`.

Wave/cheer/dance gestures in the VEIL adapter are procedural overlays using the supplied two-bone IK solver. They are not presented as newly captured motion. Imported VRM posture, gait and gestures are procedural normalized-humanoid poses. Embedded plain-GLB animation clips are used when available.

AIR3 facial animation uses source skeletal articulation with 29 small correctives. Source metadata explicitly states `rigLogicParity: false`. The browser material profile also does not reproduce Unreal's full subsurface scattering, hair scattering or eye-occlusion graph. The accurate description is a supplied human asset adapted to WebGL, with source-aware facial articulation; it is not MetaHuman engine parity.

`setSpeech(id, state)` supports recognizer-provided timed mouth cues and an audio-clock callback, weighted cues, or a real audio amplitude fallback. With no cues or amplitude, a speaking flag changes body gestures but does not fabricate a mouth timeline. Browser TTS word-boundary vowel cues, if supplied by the application, are approximate. The runtime does not perform speech recognition, phoneme alignment or TTS. Lip synchronization depends on the application supplying real timing. VRM uses available `aa`, `ih`, `ou`, `ee`, `oh` expressions, blinking and look-at; unsupported expressions or plain GLB facial rigs are reported in diagnostics.

`attachAudio(id, media, options)` reads a real Web Audio PCM envelope from a local/remote MediaStream, or a supported media element. It is analyser-only by default and does not echo a microphone or duplicate VoiceMesh playback. The returned detach function disconnects analysis without stopping the owner's media tracks. Real amplitude drives the source jaw or VRM `aa`; this does not manufacture phonetic alignment. Explicit `audible: true` opts into audio routing and is unnecessary for the normal VoiceMesh integration.

The six AIR3 presets are material, hair, garment and size variations of **one supplied anatomical base**. The separately integrated `avatar-studio` editor and uploaded VRM files supply broader anatomy/hair/clothes choices. Neither the runtime nor its presets imply six separate human scans.

## Imported files

Only server-registered same-origin `/api/assets/…` model URLs are accepted. The loading manager permits the exact model URL and embedded `data:`/`blob:` images, and rejects additional network resources. The server is responsible for file budgets, file validation, metadata sanitation, rights declarations, ownership and signed asset access. The runtime scales finite visible geometry to a presentation height of 1.76 metres, multiplied by the selected scale.

No Draco, Meshopt or KTX2 decoder is configured. Unsupported compressed imports should be rejected by the upload API with a clear message, not silently accepted as compatible. VRM0 is rotated using `VRMUtils.rotateVRM0`; VRM1 exported by the integrated creator is the primary path.

## Attribution and release questions

| Item | Preserved evidence | Attribution / status |
| --- | --- | --- |
| AIR3 code | `src/vendor/air3/LICENSE.AIR3.md` | Copyright 2026 0xfunboy; source-available noncommercial license v1.1. The user authorized adaptation of their supplied sources for this local prototype. Commercial distribution needs the owner's appropriate permission record. |
| Main human anatomy, source textures, source idle/talk captures | Supplied GLB metadata and original source structure | Supplied by the user; no independent complete upstream asset-license chain was provided. Preserve creator/engine rights records before a public commercial release. Local prototype work proceeds under the user's authorization. |
| Wavy White Ponytail (With Bones) | `hair/manifest.json` | zHairezt, CC BY 4.0. Source: https://sketchfab.com/3d-models/wavy-white-ponytail-with-bones-d3e0ba8904504d6fb5e247346a4e93de . Source fitting/tint modifications are retained. |
| Boot | `footwear/assets-manifest.json` | Aquateknica, CC BY 4.0. Source: https://sketchfab.com/3d-models/boot-bddd4acad797461f9ac8156bbaf1c4bf . Source optimized geometry and texture extraction are retained. |
| Off Shoulder Top | `air3-clothing.mjs` and `clothing/crop-top.json` | DaaGHrii, CC BY 4.0 according to supplied source attribution. Source fit, skin binding, crop and material reconstruction are retained. An original public source URL was not supplied in that metadata; do not invent one. |
| ACCAD Female 1 motion | `motion/accad-female1.mjs` | ACCAD / The Ohio State University Open Motion Project, CC BY 3.0 according to extracted metadata. Source: https://accad.osu.edu/research/motion-lab/mocap-system-and-data . Source retargeting is retained. |
| Three.js | npm `three` 0.186.1 | MIT; dependency notice retained in the dependency distribution. |
| three-vrm | npm `@pixiv/three-vrm` 3.5.5 | MIT; dependency notice retained in the dependency distribution. |

The full avatar creator integration has its own MIT code license, per-item CC0 asset register and modification notice in `apps/client/public/avatar-studio/`. It is separately integrated; no license terms in this document replace those notices.

## Verification scope

The runtime entrypoint imports successfully in Node and all 23 runtime `.mjs` modules pass syntax checking. The full project type check and production build also pass. `packages/avatar-runtime/test/assets.test.mjs` verifies source-byte retention, packaging completeness, GLB structure and required textures/attribution. `rig-cpu.test.mjs` parses the actual supplied GLB and steps three independently cloned rigs through 180 frames of talk, idle and recorded walking, verifies independent facial state, shared immutable geometry, isolated body masks, finite skeleton transforms and metre-scale head height. It also exercises all seven extended-skin shader patches against installed Three shader chunks. `audio-navigation.test.mjs` verifies controlled PCM-envelope response/silence/default-muted routing and a long destination broken into progressive requests within the server movement budget. All eight tests pass.

The CPU rig tests explicitly replace image decoding with empty texture objects. They are not GPU rendering or shader compilation tests. During application browser QA, the managed browser reported its GL renderer as disabled and WebGL context creation failed. Therefore actual appearance, PBR/shadows, GPU memory lifecycle and frame rate could not be visually verified in that environment. The application handles unavailable WebGL with its text interface; that interface is not evidence of rendered 3D. Review the runtime in a WebGL-capable browser before making visual-quality or production-performance claims.

Targets for multiple participants remain device-dependent. The initial visual baseline is three actors, with six a later measured target. `getDiagnostics()` exposes current FPS, draw calls, triangles and resource counts. No benchmark is inferred from successful compilation.

Packaging must include `textures/data/` and its three required PNG files. A broad directory ignore named `data/` would wrongly omit those maps; exclude only the server persistence path. A missing map causes an explicit material load error, not a fake avatar fallback.
