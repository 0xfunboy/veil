# VEIL avatar runtime

Browser-only Three.js renderer extracted from the user-supplied AIR3 dApp and adapted for multiple independently animated actors. The source avatar is a real skeletal human model, with its original source geometry and textures. It is not a placeholder.

```js
import { createWorld } from '@veil/avatar-runtime';

const world = createWorld({
  canvas: document.querySelector('canvas'),
  onMove: (x, z) => room.send({ type: 'move', x, z }),
  onSelect: id => showProfile(id),
  onStatus: message => showLoading(message),
});

world.setRoom('rooftop');
world.setLocalActor('participant-1');
world.syncActors([{
  id: 'participant-1', displayName: 'Alex',
  position: { x: 0, z: 0, yaw: 0 },
  appearance: { avatarId: 'aura', color: '#e4d3b5', accent: '#d4ad69', scale: 1 },
}]);

// Feed actual audio envelope or recognizer timing when available.
world.setSpeech('participant-1', {
  phase: 'playing', amplitude: .45,
  mouthCues: [{ start: 0, end: .14, value: 'D' }, { start: .14, end: .28, value: 'F' }],
  getElapsed: () => audio.currentTime,
});
// Cleanup on route unmount.
world.dispose();
```

`syncActors` consumes complete server snapshots. It interpolates movement for rendering, preserves server positions as targets, and removes actors missing from the next snapshot. It does not determine room permissions, social relationships, controller identity, objectives, or chat.

Click-to-walk stores a local destination and sends progressive position requests about six times per second, using the most recent server position. Walking requests target 1.65 metres/second and are capped at .32 metres each, below the server's .35-metre movement tolerance even if packets arrive together. A destination is not sent as one long jump. The server remains responsible for accepting movement; the visual actor does not advance without authoritative updates. Selecting another avatar, switching rooms, or releasing movement keys stops the corresponding walk request.

## Controls

- Click an avatar to select it.
- Click the floor to request movement; WASD and arrow keys request movement while an input is not focused.
- Right-drag to orbit, middle-drag to pan, wheel to zoom.
- Touch-drag orbits; a short tap selects or moves; two fingers zoom/pan.

## Rendering and animation

- AIR3: seven supplied idle/talk captures, source twelve-weight skinning adapter, skeletal face articulation and 29 source corrective shapes, source gaze/blinking, ACCAD recorded walking, source hair response, and procedural IK gestures.
- Six AIR3 presets change wardrobe, color, hair and presentation scale. They share **one anatomical base**. Imported VRM models provide different anatomy and authoring choices.
- VRM0/VRM1: `@pixiv/three-vrm`, normalized humanoid posture, procedural gait/gestures, available `aa/ih/ou/ee/oh`, blink and look-at expressions. This is not motion-capture retargeting for arbitrary VRM rigs.
- Plain GLB: embedded animations and supported jaw/blink morphs are used when present. A model without these features remains visible but cannot acquire unsupported facial animation.
- Timed mouth cues follow the supplied audio clock. Audio amplitude is a simple jaw fallback. Browser speech word boundaries or text-derived vowel cues are approximations, not phoneme recognition or measured audiovisual synchronization.

Model URLs must be registered, same-origin `/api/assets/…` URLs. External texture and buffer references are blocked in the imported model loader. The server validates the self-contained file before registration. Draco, Meshopt and KTX2 codec setup is not included in this runtime.

## API

See `src/index.d.ts` for the complete interface. `ready` means the heavy source template has loaded; individual actor/wardrobe loads continue asynchronously and are reported through `onStatus` and `getDiagnostics().loading`.

`getDiagnostics()` reports actual live FPS, draw calls, triangles and resident renderer resources for the current device/view. No production capacity or mobile frame-rate claim is implied. `setQuality('low')` reduces pixel ratio and turns off shadows; it does not decimate anatomy or change asset licenses.

### Real voice envelope

```js
// VoiceMesh retains playback ownership. The analyser is silent by default.
const detach = world.attachAudio(participantId, audioMediaStream);
// Call on stream replacement, peer departure, microphone stop or voice disconnect.
detach();
```

`attachAudio(id, MediaStream | HTMLMediaElement, { audible?: boolean })` returns an idempotent detach function. It samples actual PCM energy and drives a smoothed jaw envelope, including VRM `aa`, with a brief silence hangover. This is amplitude-driven articulation, not phoneme recognition. Other supplied timed cues can continue to define mouth shapes. A raw `MediaStream` is the preferred input for local microphones and remote WebRTC voice. Analyser-only media-element support uses `captureStream` where available and requires playing audio; unsupported browsers should pass the underlying stream. `{ audible: true }` explicitly asks the runtime to route sound and is unnecessary when another component already plays the stream. Detaching never stops media tracks; their owner must stop them. `world.dispose()` closes the runtime's own AudioContext and disconnects analysers.

## Verification

```sh
node --test packages/avatar-runtime/test/*.test.mjs
```

Eight checks pass in the supplied development environment: packaging/provenance/GLB structure, three independent real-source rigs stepping through talk/idle/walk, shader-patch compatibility with installed Three chunks, a controlled PCM-envelope test, and progressive navigation against the server movement budget. The rig tests use the actual model and animation buffers with empty texture objects in place of image decoding; they execute on the CPU. The audio test uses controlled PCM samples and an analyser stub; live browser media capture remains a separate test. They do not claim browser rendering, animation quality, network voice, performance, or GPU disposal has been tested.

The managed browser reported a disabled WebGL renderer during project QA. Consequently, 3D visuals and GPU performance remain unverified there; the application supplies an honest text interface when WebGL is unavailable. A WebGL-capable browser is required to review the actual avatar/room presentation.

Source mapping, licenses and implementation limitations: `../../docs/AIR3_EXTRACTION.md`. Original source notices: `src/vendor/air3/LICENSE.AIR3.md` and public asset manifests.
