/** Small-room WebRTC voice. The authoritative server only relays same-room signaling. */
export class VoiceMesh {
  private peers = new Map<string, RTCPeerConnection>();
  private streams = new Map<string, HTMLAudioElement>();
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();
  private audioHooks = new Map<string, () => void>();
  private generation = 0;
  private local?: MediaStream;
  private self = '';
  private enabled = false;
  constructor(private send: (event: unknown) => void, private onError: (text: string) => void, private attachAudio?: (id: string, stream: MediaStream) => (() => void) | undefined) {}
  setSelf(id: string) { this.self = id; }
  get active() { return this.enabled; }
  async enable(participantIds: string[]) {
    const generation = ++this.generation;
    const stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
    if (generation !== this.generation) { stream.getTracks().forEach(t=>t.stop()); return false; }
    this.local = stream;
    this.observe(this.self, stream);
    this.enabled = true;
    this.send({type:'voice',enabled:true});
    for (const id of participantIds.filter(id=>id!==this.self)) {
      const pc = this.peer(id);
      for(const track of this.local.getTracks()) if(!pc.getSenders().some(s=>s.track===track))pc.addTrack(track,this.local);
      await this.offer(id);
    }
    return true;
  }
  private observe(id: string, stream: MediaStream) {
    this.audioHooks.get(id)?.();
    const detach = this.attachAudio?.(id, stream);
    if (detach) this.audioHooks.set(id, detach);
  }
  private peer(id: string) {
    let pc=this.peers.get(id);
    if(pc)return pc;
    // TURN is configured by the deployment through bootstrap in a later release.
    // No third-party signaling or public STUN provider is contacted implicitly.
    pc=new RTCPeerConnection({iceServers:[]});
    this.peers.set(id,pc);
    pc.onicecandidate=e=>{if(e.candidate){const c=e.candidate.toJSON();this.send({type:'signal',targetId:id,payload:{candidate:{candidate:c.candidate,sdpMid:c.sdpMid,sdpMLineIndex:c.sdpMLineIndex}}});}};
    pc.ontrack=e=>{
      let audio=this.streams.get(id);
      if(!audio){audio=new Audio();audio.autoplay=true;this.streams.set(id,audio);}
      audio.srcObject=e.streams[0]||new MediaStream([e.track]);
      this.observe(id, audio.srcObject as MediaStream);
      audio.play().catch(()=>this.onError('Your browser paused voice. Enable sound and try again.'));
    };
    if(this.local)for(const track of this.local.getTracks())pc.addTrack(track,this.local);
    return pc;
  }
  removePeer(id: string) {
    this.peers.get(id)?.close(); this.peers.delete(id); this.pendingIce.delete(id);
    const audio=this.streams.get(id); if(audio){audio.pause();audio.srcObject=null;this.streams.delete(id);}
    this.audioHooks.get(id)?.(); this.audioHooks.delete(id);
  }
  prune(participantIds: string[]) {
    const present=new Set(participantIds);
    for(const id of this.peers.keys())if(!present.has(id))this.removePeer(id);
  }
  private async offer(id:string) {
    const pc=this.peer(id);
    if(pc.signalingState!=='stable')return;
    await pc.setLocalDescription(await pc.createOffer());
    this.send({type:'signal',targetId:id,payload:{description:pc.localDescription?.toJSON()}});
  }
  async receive(id:string,payload:any) {
    try {
      const pc=this.peer(id);
      if(payload.description){
        const d=payload.description as RTCSessionDescriptionInit;
        if(d.type==='offer'&&pc.signalingState!=='stable'){
          if(this.self.localeCompare(id)<0)return;
          await pc.setLocalDescription({type:'rollback'});
        }
        await pc.setRemoteDescription(d);
        for(const c of this.pendingIce.get(id)||[])await pc.addIceCandidate(c);
        this.pendingIce.delete(id);
        if(d.type==='offer'){
          await pc.setLocalDescription(await pc.createAnswer());
          this.send({type:'signal',targetId:id,payload:{description:pc.localDescription?.toJSON()}});
        }
      }else if(payload.candidate){
        if(pc.remoteDescription)await pc.addIceCandidate(payload.candidate);
        else this.pendingIce.set(id,[...(this.pendingIce.get(id)||[]),payload.candidate].slice(-64));
      }
    }catch{this.onError('Voice could not connect. Text chat is still available.');}
  }
  stop() {
    const wasEnabled=this.enabled; ++this.generation;
    this.enabled=false; this.local?.getTracks().forEach(t=>t.stop());this.local=undefined;
    for(const id of this.peers.keys())this.removePeer(id);
    for(const detach of this.audioHooks.values())detach();this.audioHooks.clear();
    if(wasEnabled)this.send({type:'voice',enabled:false});
  }
}
