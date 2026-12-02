export interface Appearance {
  avatarId?: string; color?: string; accent?: string; scale?: number; hat?: string;
  assetId?: string; modelUrl?: string; format?: 'glb' | 'vrm';
  hairColor?: 'blonde' | 'copper' | 'auburn' | 'chestnut' | 'dark-brown' | 'espresso' | 'black';
  hairStyle?: 'wavy' | 'legacy'; skinTone?: 'natural' | 'warm' | 'deep'; outfitStyle?: 'original' | 'crop';
}
export interface ActorState {
  id: string; displayName: string; appearance?: Appearance;
  position: { x: number; z: number; yaw: number }; speech?: SpeechState;
  [key: string]: unknown;
}
export interface SpeechState {
  phase?: 'idle' | 'playing'; active?: boolean; text?: string; amplitude?: number; mouthCue?: string; mouthWeights?: Record<string, number>;
  mouthCues?: Array<{ start: number; end: number; value: string }>; elapsed?: number; duration?: number;
  getElapsed?: () => number; emotion?: string | { name: string; intensity?: number };
}
export interface World {
  ready: Promise<World>;
  syncActors(actors: ActorState[]): void;
  setRoom(room: string | { id: string; template?: string }): void;
  setLocalActor(id: string | null): void;
  previewAppearance(appearance: Appearance, actorId?: string): Promise<boolean>;
  setSpeech(id: string, speech: SpeechState): void;
  attachAudio(id: string, media: MediaStream | HTMLMediaElement, options?: { audible?: boolean }): () => void;
  gesture(id: string, type?: 'wave' | 'cheer' | 'dance' | string): void;
  focusActor(id: string): boolean;
  setQuality(quality: 'balanced' | 'low'): void;
  resize(): void;
  getScreenPositions(): Array<{ id: string; x: number; y: number; visible: boolean }>;
  getDiagnostics(): { fps: number; actors: number; loading: number; room: string; drawCalls: number; triangles: number; textures: number; geometries: number; errors: string[]; [key: string]: unknown };
  dispose(): void;
}
export function createWorld(options: {
  canvas: HTMLCanvasElement; assetBase?: string; quality?: 'balanced' | 'low';
  onMove?: (x: number, z: number) => void; onSelect?: (actorId: string) => void;
  onStatus?: (message: string) => void; onReady?: () => void;
}): World;
export const APPEARANCE_PRESETS: ReadonlyArray<Appearance & { id: string; name: string }>;
export const ROOMS: ReadonlyArray<{ id: string; name: string; description: string }>;
export const ROOM_ANCHORS: Readonly<Record<string, { x: number; z: number }>>;
export function normalizeAppearance(appearance?: Appearance, seed?: number): Appearance;
