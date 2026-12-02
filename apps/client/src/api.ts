const KEY = 'veil.session.v1';
export const sessionToken = () => localStorage.getItem(KEY) || '';
export const saveSession = (token: string) => localStorage.setItem(KEY, token);
export const clearSession = () => localStorage.removeItem(KEY);

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = sessionToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, { ...init, headers });
  const data = await response.json().catch(() => ({ error: response.statusText }));
  if (!response.ok) {
    const error = new Error(data.message || data.error?.message || data.error || 'The request could not be completed.');
    Object.assign(error, { status: response.status, code: data.code });
    throw error;
  }
  return data;
}

export const post = <T = any>(path: string, body: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });

export type Appearance = {
  preset?: string; avatarId?: string; assetId?: string; hat?: string; modelUrl?: string; format?: string;
  color?: string; accent?: string; scale?: number;
  hairColor?: string; outfitColor?: string; skinTone?: string;
  hairStyle?: string; outfitStyle?: string;
};
export type Participant = {
  id: string; displayName: string; appearance: Appearance;
  position: { x: number; z: number; yaw?: number };
  identity?: 'human' | 'ai'; roleId?: string; speaking?: boolean;
};
export type ChatMessage = {
  id: string; actorId?: string; senderId?: string; displayName?: string; name?: string;
  text: string; timestamp?: number | string; createdAt?: number | string; kind?: string;
};
export type Room = { id: string; title: string; template?: string; description?: string; identityMode?: string; rating?: string; occupancy?: number; capacity?: number; revealed?: boolean; canManage?: boolean; voiceAvailable?: boolean };

export class RoomConnection {
  private socket?: WebSocket;
  private timer?: number;
  private closed = false;
  private roomId = 'rooftop';
  constructor(private receive: (data: any) => void, private status: (s: string) => void) {}
  connect(roomId: string) {
    clearTimeout(this.timer);
    this.roomId = roomId;
    this.closed = false;
    this.status('Connecting');
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const previous = this.socket;
    const socket = new WebSocket(`${protocol}//${location.host}/ws?token=${encodeURIComponent(sessionToken())}`);
    this.socket = socket;
    previous?.close();
    socket.onopen = () => { if(this.socket===socket&&!this.closed) socket.send(JSON.stringify({type:'join',roomId:this.roomId})); };
    socket.onmessage = e => {
      if(this.socket!==socket||this.closed)return;
      try { const data=JSON.parse(e.data);if(data.type==='snapshot')this.status('Connected');this.receive(data); }
      catch { /* Ignore malformed transport messages. */ }
    };
    socket.onerror = () => { if(this.socket===socket&&!this.closed)this.status('Connection interrupted'); };
    socket.onclose = () => {
      if(this.socket!==socket||this.closed)return;
      this.status('Reconnecting');
      this.timer = window.setTimeout(() => this.connect(this.roomId), 1800);
    };
  }
  join(roomId: string) { this.roomId = roomId; this.send({ type: 'join', roomId }); }
  send(data: unknown) { if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(data)); }
  close() { this.closed = true; clearTimeout(this.timer); this.socket?.close(); }
}
