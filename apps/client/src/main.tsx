import React, {useCallback,useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createWorld} from '@veil/avatar-runtime';
import {api,post,sessionToken,saveSession,clearSession,RoomConnection,type Participant,type Appearance,type Room,type ChatMessage} from './api';
import {Icon} from './icons';
import {VoiceMesh} from './voice';
import './styles.css';

const PRESETS=[
  {id:'aura',name:'Aura',color:'#c49b75',hair:'#392824',accent:'#bf8c64'},
  {id:'ember',name:'Ember',color:'#c9785e',hair:'#6b3029',accent:'#b65245'},
  {id:'nova',name:'Nova',color:'#b6b4cc',hair:'#c8c1b5',accent:'#7b8fae'},
  {id:'sage',name:'Sage',color:'#83998c',hair:'#27201e',accent:'#5e8076'},
  {id:'onyx',name:'Onyx',color:'#9c7d71',hair:'#141619',accent:'#31394b'},
  {id:'lumen',name:'Lumen',color:'#d6c69d',hair:'#b28e52',accent:'#b2955c'}
];
const ROOM_COPY:Record<string,{eyebrow:string,text:string,icon:string}>= {
  rooftop:{eyebrow:'GOLDEN HOUR',text:'A skyline. A mixed cast. A little mystery.',icon:'globe'},
  lounge:{eyebrow:'STAY A LITTLE LONGER',text:'A quieter corner for familiar faces.',icon:'sound'},
  'after-dark':{eyebrow:'AFTER HOURS · 18+',text:'Low lights, late conversations.',icon:'moon'}
};
const INITIAL_ROOMS:Room[]=[{id:'rooftop',title:'The Rooftop',identityMode:'mystery',capacity:6},{id:'lounge',title:'The Lounge',identityMode:'disclosed',capacity:6},{id:'after-dark',title:'After Dark',identityMode:'mystery',capacity:6}];
const INITIAL_PROPOSAL=['moon','leaf','lantern','note','wave','comet'];
const SYMBOL_ICONS:Record<string,string>={lantern:'✧',wave:'≈',comet:'☄',leaf:'❧',moon:'☾',note:'♫'};
type Panel='rooms'|'people'|'wardrobe'|'market'|'memory'|'settings'|null;
const errText=(e:any)=>e?.message||'Something went wrong. Please try again.';

function App(){
  const canvas=useRef<HTMLCanvasElement>(null),world=useRef<any>(null),connection=useRef<RoomConnection|null>(null),voice=useRef<VoiceMesh|null>(null);
  const [profile,setProfile]=useState<any>(null),[name,setName]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false),[graphicsError,setGraphicsError]=useState(false);
  const [rooms,setRooms]=useState<Room[]>(INITIAL_ROOMS),[room,setRoom]=useState<Room>(INITIAL_ROOMS[0]);
  const [participants,setParticipants]=useState<Participant[]>([]),[selfId,setSelfId]=useState(''),[messages,setMessages]=useState<ChatMessage[]>([]);
  const [episode,setEpisode]=useState<any>(null),[privateState,setPrivateState]=useState<any>(null),[panel,setPanel]=useState<Panel>('rooms');
  const [chat,setChat]=useState(''),[status,setStatus]=useState('Your place is waiting'),[toast,setToast]=useState('');
  const [appearance,setAppearance]=useState<Appearance>({avatarId:'aura',hairColor:'espresso',hairStyle:'wavy',skinTone:'natural',color:'#bf8c64',accent:'#e6b566',scale:1,hat:'none',outfitStyle:'original'}),[social,setSocial]=useState<any>({friends:[],incoming:[],following:[]});
  const [inventory,setInventory]=useState<any>({items:[],imports:[]}),[catalog,setCatalog]=useState<any[]>([]),[memory,setMemory]=useState<any>(null);
  const [creator,setCreator]=useState(false),[sound,setSound]=useState(false),[mic,setMic]=useState(false),[quality,setQuality]=useState('balanced');
  const [selectedActor,setSelectedActor]=useState<string|null>(null),[showEpisode,setShowEpisode]=useState(false),[proposal,setProposal]=useState(INITIAL_PROPOSAL);
  const [importName,setImportName]=useState('My avatar'),[importCredit,setImportCredit]=useState(''),[importLicense,setImportLicense]=useState('');
  const [now,setNow]=useState(Date.now()),[worldStatus,setWorldStatus]=useState('Preparing the world');
  const creatorFrame=useRef<HTMLIFrameElement>(null),chatEnd=useRef<HTMLDivElement>(null),inputFile=useRef<HTMLInputElement>(null);
  const currentRoom=useRef(room),currentSelf=useRef(selfId),soundRef=useRef(sound),actorRef=useRef(participants),toastTimer=useRef<number>(0);
  currentRoom.current=room;currentSelf.current=selfId;soundRef.current=sound;actorRef.current=participants;
  const notify=useCallback((text:string)=>{setToast(text);clearTimeout(toastTimer.current);toastTimer.current=window.setTimeout(()=>setToast(''),5500);},[]);
  const send=useCallback((data:unknown)=>connection.current?.send(data),[]);
  const unlocked=room.identityMode==='disclosed'||room.revealed||episode?.revealed;
  const ownActor=participants.find(p=>p.id===selfId);

  useEffect(()=>{
    if(!canvas.current)return;
    let w:any;
    try { w=createWorld({canvas:canvas.current,onMove:(x:number,z:number)=>{const p=actorRef.current.find(a=>a.id===currentSelf.current)?.position;send({type:'move',x,z,yaw:p?Math.atan2(x-p.x,z-p.z):0});},onSelect:(id:string)=>{setSelectedActor(id);setPanel('people');},onStatus:(s:any)=>setWorldStatus(typeof s==='string'?s:s?.message||'Loading avatar'),onReady:()=>setReady(true)}); } catch { setGraphicsError(true);setReady(true);return; }
    world.current=w;w.ready?.then(()=>setReady(true)).catch((e:Error)=>notify(`3D loading: ${e.message}`));
    return()=>w.dispose();
  },[send,notify]);
  useEffect(()=>{world.current?.setRoom(room.template||room.id);},[room.id,room.template]);
  useEffect(()=>{world.current?.setLocalActor(selfId);voice.current?.setSelf(selfId);},[selfId]);
  useEffect(()=>{voice.current?.prune(participants.map(p=>p.id));},[participants]);
  useEffect(()=>{setProposal([...INITIAL_PROPOSAL]);},[episode?.id]);
  useEffect(()=>{
    if(participants.length)world.current?.syncActors(participants);
    else if(!profile)world.current?.syncActors([{id:'preview',displayName:'Your avatar',position:{x:0,z:0,yaw:0},appearance}]);
  },[participants,appearance,profile,ready]);
  useEffect(()=>{const t=window.setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t);},[]);
  useEffect(()=>{chatEnd.current?.scrollIntoView({block:'nearest',behavior:'smooth'});},[messages.length]);

  const speak=useCallback((message:ChatMessage)=>{
    if(!soundRef.current||!('speechSynthesis'in window))return;
    const id=message.actorId||message.senderId;
    const utterance=new SpeechSynthesisUtterance(message.text);
    utterance.lang='en-US';utterance.rate=1.02;
    utterance.onstart=()=>world.current?.setSpeech(id,{phase:'playing',duration:Math.max(1,message.text.length/14)});
    utterance.onboundary=e=>{const word=message.text.slice(e.charIndex,e.charIndex+(e.charLength||8)).toLowerCase();const vowel=word.match(/[aeiou]/)?.[0];const cue=({a:'D',e:'C',i:'C',o:'E',u:'F'} as Record<string,string>)[vowel||'']||'B';world.current?.setSpeech(id,{phase:'playing',mouthCue:cue});};
    const end=()=>world.current?.setSpeech(id,{phase:'idle'});utterance.onend=end;utterance.onerror=end;
    if(speechSynthesis.pending)return;
    speechSynthesis.speak(utterance);
  },[]);

  const receive=useCallback((m:any)=>{
    if(m.type==='snapshot'){
      setRoom(m.room);setParticipants(m.participants||[]);setSelfId(m.selfId);setMessages(m.chat||[]);setEpisode(m.episode);setPrivateState(m.privateState||m.private||m.ownClue||null);setStatus('Connected');
    }else if(m.type==='state'){
      if(m.participants)setParticipants(m.participants);if(m.episode!==undefined)setEpisode(m.episode);if(m.room)setRoom(m.room);if(m.privateState||m.private)setPrivateState(m.privateState||m.private);
    }else if(m.type==='chat'){
      setMessages(old=>old.some(c=>c.id===m.message.id)?old:[...old,m.message].slice(-100));speak(m.message);
    }else if(m.type==='error')notify(m.message||m.code);
    else if(m.type==='gesture')world.current?.gesture(m.actorId,m.gesture);
    else if(m.type==='signal')voice.current?.receive(m.fromId||m.actorId||m.senderId,m.payload);
    else if(m.type==='voice'&&!m.enabled)voice.current?.removePeer(m.actorId);
    else if(m.type==='private'||m.type==='clue')setPrivateState(m.privateState||m.private||m.clue||m);
    else if(m.type==='notice')notify(m.message);
    else if(m.type==='social')void refreshSocial();
  },[speak,notify]);

  const connect=useCallback((chosenRoom='rooftop')=>{
    connection.current?.close();voice.current?.stop();
    connection.current=new RoomConnection(receive,setStatus);
    voice.current=new VoiceMesh(send,notify,(id,stream)=>world.current?.attachAudio(id,stream));
    connection.current.connect(chosenRoom);
  },[receive,send,notify]);
  useEffect(()=>{
    if(!sessionToken())return;
    api('/api/bootstrap').then(b=>{setProfile(b.profile);setAppearance(b.profile.appearance||{preset:'aura'});if(b.rooms)setRooms(b.rooms);if(b.social)setSocial(b.social);if(b.catalog)setCatalog(b.catalog.items||b.catalog);connect(new URLSearchParams(location.search).get('room')||'rooftop');}).catch(()=>clearSession());
    return()=>{connection.current?.close();voice.current?.stop();};
  },[connect]);

  async function enter(e:React.FormEvent){
    e.preventDefault();if(!name.trim())return;setBusy(true);
    try{const s=await post('/api/session',{displayName:name.trim(),appearance});saveSession(s.token);setProfile(s.profile);const b=await api('/api/bootstrap');if(b.rooms)setRooms(b.rooms);connect(new URLSearchParams(location.search).get('room')||'rooftop');notify('Welcome to VEIL. Click the floor to move.');}
    catch(e){notify(errText(e));}finally{setBusy(false);}
  }
  function join(next:Room){voice.current?.stop();setMic(false);window.speechSynthesis?.cancel();setMessages([]);setRoom(next);setPrivateState(null);setMemory(null);setSelectedActor(null);connection.current?.join(next.id);setShowEpisode(false);}
  async function refreshSocial(){try{setSocial(await api('/api/social'));}catch(e){notify(errText(e));}}
  async function refreshWardrobe(){try{const [inv,cat]=await Promise.all([api('/api/inventory'),api('/api/catalog')]);setInventory(inv);setCatalog(cat.items||[]);}catch(e){notify(errText(e));}}
  async function openPanel(next:Panel){setPanel(p=>p===next?null:next);if(next==='people')void refreshSocial();if(next==='wardrobe'||next==='market')void refreshWardrobe();if(next==='memory')void loadMemory();}
  async function changeLook(change:Appearance){
    const merged={...appearance,...change};
    const next:Appearance={avatarId:merged.avatarId||merged.preset||'aura',color:merged.color||merged.outfitColor||'#bf8c64',accent:merged.accent||'#e6b566',scale:merged.scale||1,hat:merged.hat||'none',hairColor:merged.hairColor||'espresso',hairStyle:merged.hairStyle||'wavy',skinTone:merged.skinTone||'natural',outfitStyle:merged.outfitStyle||'original',...(merged.assetId?{assetId:merged.assetId}:{})};setAppearance(next);world.current?.previewAppearance(next,selfId||'preview');
    if(!profile)return;
    try{const r=await api('/api/profile',{method:'PATCH',body:JSON.stringify({appearance:next})});if(r.profile)setProfile(r.profile);send({type:'appearance',appearance:next});}
    catch(e){notify(errText(e));}
  }
  async function loadMemory(characterId?:string){
    try{const character=characterId||participants.find(p=>p.identity==='ai')?.id;const q=new URLSearchParams({roomId:room.id});if(character)q.set('characterId',character);const r=await api(`/api/memory?${q}`);setMemory({...r.memory,roomCharacterId:character});}
    catch(e){setMemory({unavailable:errText(e)});}
  }
  async function uploadAvatar(file:Blob,avatarName:string,credit:string,license:string){
    if(file.size>30*1024*1024)throw new Error('Choose a self-contained GLB or VRM under 30 MB.');
    if(!credit.trim()||!license.trim())throw new Error('Add the creator and actual license in Import credits before choosing a file.');
    const form=new FormData();form.append('file',file,file instanceof File?file.name:`${avatarName||'avatar'}.vrm`);form.append('name',avatarName||'My avatar');form.append('credit',credit);form.append('license',license);
    const result=await api('/api/assets/upload',{method:'POST',body:form});
    const a=result.asset;await changeLook({avatarId:'imported',assetId:a.id||a.sha||a.sha256});await refreshWardrobe();notify('Your avatar is ready and equipped.');return a;
  }
  useEffect(()=>{
    if(!creator)return;
    let started=false,uploading=false;
    const onMessage=async(e:MessageEvent)=>{
      if(e.origin!==location.origin||e.source!==creatorFrame.current?.contentWindow||e.data?.version!==1)return;
      const m=e.data;
      if(m.type==='avatar-handoff:ready'&&!started){started=true;creatorFrame.current?.contentWindow?.postMessage({type:'avatar-handoff:start',version:1,label:'VEIL',name:profile?.displayName||'My avatar'},location.origin);}
      if(m.type==='avatar-handoff:avatar'&&!uploading){
        uploading=true;
        try{if(!(m.vrm instanceof ArrayBuffer))throw new Error('The creator returned an invalid avatar.');await uploadAvatar(new Blob([m.vrm],{type:'model/gltf-binary'}),String(m.name||'My avatar').slice(0,60),'MakeHuman community / VRM Avatar Maker','CC0-1.0');creatorFrame.current?.contentWindow?.postMessage({type:'avatar-handoff:received',version:1,ok:true},location.origin);setTimeout(()=>setCreator(false),800);}
        catch(e){uploading=false;creatorFrame.current?.contentWindow?.postMessage({type:'avatar-handoff:received',version:1,ok:false,error:errText(e)},location.origin);notify(errText(e));}
      }
    };
    window.addEventListener('message',onMessage);return()=>window.removeEventListener('message',onMessage);
  },[creator,profile?.displayName,appearance]);

  function submitChat(e:React.FormEvent){e.preventDefault();const text=chat.trim();if(!text)return;send({type:'chat',text});setChat('');}
  async function toggleMic(){
    if(mic){voice.current?.stop();setMic(false);return;}
    if(!unlocked){notify('Live voice opens after the reveal. You can chat throughout the mystery.');return;}
    try{const enabled=await voice.current?.enable(participants.filter(p=>p.identity==='human').map(p=>p.id));if(enabled){setMic(true);notify('Microphone on. Headphones work best.');}}catch(e){voice.current?.stop();setMic(false);notify(errText(e));}
  }
  function toggleSound(){const next=!sound;setSound(next);if(!next)window.speechSynthesis?.cancel();else notify('Browser read-aloud enabled. Voice quality depends on your device.');}
  async function connectPerson(p:Participant){try{await post(p.identity==='ai'?'/api/social/follow':'/api/social/request',{targetId:p.id});notify(p.identity==='ai'?`You are following ${p.displayName}.`:'Connection request sent.');void refreshSocial();}catch(e){notify(errText(e));}}
  async function claim(item:any){try{await post('/api/catalog/claim',{itemId:item.id});await refreshWardrobe();notify('Added to your collection.');}catch(e){notify(errText(e));}}
  async function publish(asset:any){try{await post('/api/catalog/list',{assetId:asset.id||asset.sha,name:asset.name});await refreshWardrobe();notify('Your avatar is now in the community collection.');}catch(e){notify(errText(e));}}
  async function blockPerson(p:Participant){try{await post('/api/safety/block',{targetId:p.id});voice.current?.removePeer(p.id);setMessages(old=>old.filter(m=>(m.actorId||m.senderId)!==p.id));setParticipants(old=>old.filter(a=>a.id!==p.id));setSelectedActor(null);notify('Participant blocked. Their messages and voice are hidden.');}catch(e){notify(errText(e));}}
  async function reportPerson(p:Participant){try{await post('/api/safety/report',{targetId:p.id,reason:'Requested review from the participant panel'});notify('Report recorded for the server operator.');}catch(e){notify(errText(e));}}
  async function invite(){try{const u=new URL(location.href);u.searchParams.set('room',room.id);await navigator.clipboard.writeText(u.toString());notify('Room link copied. Share it with a friend.');}catch{notify(`Invite a friend to this page and choose ${room.title}.`);}}

  const copy=ROOM_COPY[room.template||room.id]||ROOM_COPY.rooftop;
  const selected=participants.find(p=>p.id===selectedActor);
  const phase=episode?.phase||'lobby';
  const ends=Number(episode?.endsAt||episode?.phaseEndsAt||0),remaining=ends?Math.max(0,Math.ceil((ends-now)/1000)):Math.max(0,600-Number(episode?.elapsedSeconds||0));
  const timeLabel=`${Math.floor(remaining/60)}:${String(remaining%60).padStart(2,'0')}`;
  const facts=(memory?.memories||memory?.items||memory?.facts||[]).filter((f:any)=>!f.status||f.status==='active');

  return <main className={`game ${!profile?'welcome-mode':''}`}>
    <canvas ref={canvas} className="world-canvas" aria-label="Interactive 3D social room. Click the floor to move your avatar."/>
    {graphicsError&&<div className="graphics-fallback"><div className="fallback-skyline"><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/></div><div className="graphics-notice"><Icon name="globe" size={24}/><strong>You're in text mode</strong><span>This browser cannot start WebGL. Chat and rooms still work.<br/>Open VEIL in a browser with hardware acceleration for the 3D world.</span>{profile&&<div className="text-room-people">{participants.map(p=><button key={p.id} onClick={()=>{setPanel('people');setSelectedActor(p.id);}}><span>{p.displayName.slice(0,1)}</span><small>{p.displayName}</small></button>)}</div>}</div></div>}
    <div className="scene-vignette"/>
    <header className="topbar">
      <a className="brand" href="#" onClick={e=>e.preventDefault()} aria-label="VEIL home"><span className="brand-symbol">V</span><span>VEIL</span><span className="alpha-tag">EARLY ACCESS</span></a>
      <div className="location-pill"><span className="tiny-orbit"/><span>{room.title}</span><span className="location-divider"/><span className="muted">{room.identityMode==='mystery'&&!unlocked?'Masquerade':'Open social'}</span></div>
      <div className="top-actions"><button className="icon-button" aria-label="Open settings" title="Settings" onClick={()=>openPanel('settings')}><Icon name="settings"/></button><div className="user-chip"><span className="avatar-dot" style={{background:PRESETS.find(p=>p.id===(appearance.avatarId||appearance.preset))?.color||'#be9570'}}>{(profile?.displayName||name||'V').slice(0,1).toUpperCase()}</span><span>{profile?.displayName||'Your next chapter'}</span></div></div>
    </header>

    {!profile?<section className="welcome-panel">
      <span className="eyebrow">A SOCIAL WORLD WITH A LITTLE MYSTERY</span>
      <h1>Make the<br/>night <em>yours.</em></h1>
      <p>Interesting strangers. Familiar faces.<br/>A place to become someone unforgettable.</p>
      <form onSubmit={enter} className="entry-form"><label htmlFor="display-name">What should we call you?</label><input id="display-name" autoComplete="nickname" maxLength={28} placeholder="Your name in VEIL" value={name} onChange={e=>setName(e.target.value)} required/><button className="button primary" disabled={busy||!name.trim()}>{busy?'Finding your place…':'Step inside'}<Icon name="sparkle" size={18}/></button></form>
      <div className="welcome-note"><span className="mini-faces"><i>A</i><i>N</i><i>V</i></span><span>A mixed cast of people and AI characters.<br/>Ages 18+. Your character, your pace.</span></div>
      <div className="welcome-footer"><span>01 / THE ROOFTOP</span><span>GOLDEN HOUR COLLECTION</span></div>
    </section>:<>
      <nav className="rail" aria-label="Game navigation">
        {([['rooms','rooms','Spaces'],['people','people','People'],['wardrobe','wardrobe','Avatar'],['market','shop','Collection'],['memory','memory','Memories']] as const).map(([id,icon,label])=><button key={id} className={`rail-item ${panel===id?'active':''}`} onClick={()=>openPanel(id)} aria-label={label} aria-pressed={panel===id}><Icon name={icon}/><span>{label}</span></button>)}
        <div className="rail-bottom"><button className="rail-item" onClick={invite} aria-label="Invite a friend"><Icon name="link"/><span>Invite</span></button></div>
      </nav>

      {panel&&<aside className="side-panel" aria-label={`${panel} panel`}>
        <div className="panel-top"><span className="eyebrow">YOUR WORLD</span><button className="icon-button" aria-label="Close panel" onClick={()=>setPanel(null)}><Icon name="close" size={18}/></button></div>
        {panel==='rooms'&&<><h2>Find your<br/><em>kind of night.</em></h2><p className="panel-description">Different spaces. New possibilities.</p><div className="room-list">{rooms.map(r=>{const c=ROOM_COPY[r.template||r.id]||ROOM_COPY.rooftop;return <button key={r.id} className={`room-card room-${r.template||r.id} ${r.id===room.id?'selected':''}`} onClick={()=>join(r)}><span className="room-art"><Icon name={c.icon} size={28}/><i/><i/><i/></span><span className="room-card-copy"><small>{c.eyebrow}</small><strong>{r.title}</strong><span>{r.id===room.id?`${participants.length} in this space`:`${r.identityMode==='mystery'?'Mixed-cast mystery':'Open social'}`}</span></span>{r.id===room.id&&<span className="room-current"><Icon name="check" size={13}/></span>}</button>;})}</div><div className="room-caption"><Icon name="sparkle" size={18}/><p>{copy.text}</p></div><button className="button secondary full" onClick={async()=>{try{const r=await post('/api/rooms',{title:`${profile.displayName}'s night`,template:'lounge',identityMode:'disclosed'});const next=r.room||r;setRooms(old=>[...old,next]);join(next);}catch(e){notify(errText(e));}}}>Create your own room</button></>}

        {panel==='people'&&<><h2>Good company.</h2><p className="panel-description">{unlocked?'Make a connection. Keep the conversation going.':'Meet the cast. Connections open after the reveal.'}</p><div className="participant-list">{participants.map((p,i)=><div key={p.id} className={`person-row ${selectedActor===p.id?'chosen':''}`}><button className="person-main" onClick={()=>{setSelectedActor(p.id);world.current?.focusActor(p.id);}}><span className="person-avatar" style={{background:PRESETS[i%6].color}}>{p.displayName.slice(0,1)}</span><span><strong>{p.displayName}{p.id===selfId?' · you':''}</strong><small>{p.identity?(p.identity==='ai'?'AI character':'Human player'):'Behind the veil'}</small></span></button>{p.id!==selfId&&<button className="icon-button" aria-label={`Connect with ${p.displayName}`} onClick={()=>connectPerson(p)}><Icon name="people" size={17}/></button>}</div>)}</div>{selected&&selected.id!==selfId&&<div className="selected-person"><strong>{selected.displayName}</strong><p className="small muted">A new story starts with a hello.</p><button className="button secondary full" onClick={()=>{setChat(`@${selected.displayName} `);document.getElementById('chat-input')?.focus();}}>Say hello</button><div className="participant-actions"><button className="text-button" onClick={()=>blockPerson(selected)}>Block participant</button><button className="text-button" onClick={()=>reportPerson(selected)}>Report participant</button></div></div>}<h3 className="section-title">YOUR CONNECTIONS</h3>{(social.incoming||[]).map((r:any)=><div className="request-row" key={r.id}><span>{r.from?.displayName||r.displayName||r.fromName||'Friend request'}</span><button className="small-button" onClick={async()=>{try{await post('/api/social/accept',{requestId:r.id});await refreshSocial();notify('You are now friends.');}catch(e){notify(errText(e));}}}>Accept</button></div>)}{!(social.friends||[]).length?<p className="empty-copy">Your next favourite person might be in this room.</p>:(social.friends||[]).map((f:any)=><div key={f.id||f.profileId} className="connection-row"><Icon name="people" size={17}/><span>{f.displayName||f.name}</span></div>)}{(social.following||[]).map((f:any)=><div key={f.id||f.characterId} className="connection-row"><Icon name="sparkle" size={17}/><span>{f.displayName||f.name||f.characterId}</span><small>Following</small></div>)}</>}

        {panel==='wardrobe'&&<><h2>Entirely <em>you.</em></h2><p className="panel-description">Choose a look, or build a character from the ground up.</p><button className="creator-card" onClick={()=>setCreator(true)}><Icon name="sparkle" size={26}/><strong>Character Studio</strong><span>Body, face, hair, clothes & accessories</span><b>Create your avatar</b></button><h3 className="section-title">AIR3 LOOKS</h3><div className="preset-grid">{PRESETS.map(p=><button key={p.id} className={`preset ${appearance.avatarId===p.id?'active':''}`} onClick={()=>changeLook({avatarId:p.id,assetId:undefined,hairColor:({aura:'espresso',ember:'copper',nova:'black',sage:'chestnut',onyx:'black',lumen:'blonde'} as Record<string,string>)[p.id],color:p.accent})}><span className="preset-figure" style={{'--skin':p.color,'--hair':p.hair,'--outfit':p.accent} as React.CSSProperties}><i/><b/></span><span>{p.name}</span></button>)}</div><div className="color-controls"><label>Outfit<input type="color" value={appearance.color||'#bf8c64'} onChange={e=>changeLook({color:e.target.value})}/></label><label>Accent<input type="color" value={appearance.accent||'#e6b566'} onChange={e=>changeLook({accent:e.target.value})}/></label></div><label className="field-label">Hair colour<select value={appearance.hairColor||'espresso'} onChange={e=>changeLook({hairColor:e.target.value})}>{['blonde','copper','auburn','chestnut','dark-brown','espresso','black'].map(c=><option key={c} value={c}>{c.replace('-',' ')}</option>)}</select></label><label className="field-label">Hair style<select value={appearance.hairStyle||'wavy'} onChange={e=>changeLook({hairStyle:e.target.value})}><option value="wavy">Soft waves</option><option value="legacy">Classic</option></select></label><label className="field-label">Skin tone<select value={appearance.skinTone||'natural'} onChange={e=>changeLook({skinTone:e.target.value})}><option value="natural">Natural</option><option value="warm">Warm</option><option value="deep">Deep</option></select></label><label className="field-label">Outfit style<select value={appearance.outfitStyle||'original'} onChange={e=>changeLook({outfitStyle:e.target.value})}><option value="original">Original</option><option value="crop">Crop top</option></select></label><h3 className="section-title">YOUR AVATARS</h3>{(inventory.imports||[]).map((a:any)=><div className="import-row" key={a.id||a.sha}><span><strong>{a.name||'Imported avatar'}</strong><small>{a.format?.toUpperCase()||'VRM / GLB'}</small></span><button className="small-button" onClick={()=>changeLook({avatarId:'imported',assetId:a.id||a.sha})}>Wear</button><button className="icon-button" aria-label={`Share ${a.name} in collection`} onClick={()=>publish(a)}><Icon name="shop" size={17}/></button></div>)}<button className="button secondary full" onClick={()=>inputFile.current?.click()}><Icon name="upload" size={17}/>Import GLB / VRM</button><input ref={inputFile} type="file" accept=".glb,.vrm" hidden onChange={async e=>{const f=e.target.files?.[0];if(f){setBusy(true);try{await uploadAvatar(f,importName||f.name,importCredit,importLicense);}catch(e){notify(errText(e));}finally{setBusy(false);}}e.target.value='';}}/><details className="import-details"><summary>Import credits</summary><label className="field-label">Avatar name<input value={importName} maxLength={60} onChange={e=>setImportName(e.target.value)}/></label><label className="field-label">Creator / attribution<input value={importCredit} maxLength={200} onChange={e=>setImportCredit(e.target.value)}/></label><label className="field-label">License<input placeholder="Actual usage license" value={importLicense} maxLength={100} onChange={e=>setImportLicense(e.target.value)}/></label><p className="small muted">Self-contained GLB or VRM, up to 30 MB. Include the actual creator and usage terms.</p></details></>}

        {panel==='market'&&<>
          <h2>The collection.</h2><p className="panel-description">Find a signature look. Share something you made.</p>
          <div className="collection-note">COMMUNITY PREVIEW · FREE CLAIMS</div>
          <div className="catalog-grid">{catalog.map((item:any,i)=>{
            const owned=(inventory.items||[]).includes(item.id);
            return <article className="catalog-card" key={item.id}>
              <div className={`catalog-art catalog-tone-${i%4}`}><Icon name={item.kind==='avatar'?'people':item.kind==='emote'?'sparkle':'wardrobe'} size={38}/></div>
              <small>{item.kind||'COLLECTIBLE'}</small><h3>{item.name||item.title}</h3><p>{item.description||item.credit||'A new detail for your story.'}</p>
              <div className="catalog-bottom"><span>{owned?'Collected':'Free'}</span>
                <button className="small-button" onClick={()=>owned&&item.appearance?changeLook({...item.appearance,...(item.appearance.avatarId&&item.appearance.avatarId!=='imported'?{assetId:undefined}:{})}):claim(item)}>{owned&&item.appearance?'Wear':owned?'Collected':'Collect'}</button>
              </div>
              {item.credit&&<small className="catalog-credit">{item.credit}</small>}
            </article>;
          })}</div>
          {!catalog.length&&<p className="empty-copy">The first pieces are being prepared. Your own creations can join them.</p>}
          <p className="small muted">This alpha supports collecting and sharing. Payments, scarcity and resale are not active.</p>
        </>}

        {panel==='memory'&&<><h2>Little things<br/><em>remembered.</em></h2><p className="panel-description">See what a character remembers about your conversations in this space.</p>{!unlocked?<div className="empty-state"><Icon name="eye" size={30}/><p>Memories open after the reveal.</p><small>During a mystery, every character stays behind the same veil.</small></div>:<><label className="field-label">Character<select value={memory?.roomCharacterId||participants.find(p=>p.identity==='ai')?.id||''} onChange={e=>loadMemory(e.target.value)}>{participants.filter(p=>p.identity==='ai').map(p=><option key={p.id} value={p.id}>{p.displayName}</option>)}</select></label>{memory?.unavailable?<p className="empty-copy">{memory.unavailable}</p>:<><div className="memory-meters"><div><small>Familiarity</small><strong>{memory?.standing?.band||memory?.relationship?.band||'New acquaintance'}</strong></div><div><small>Current mood</small><strong>{Number(memory?.heat?.value||memory?.heat||0)>20?'A little tense':'At ease'}</strong></div></div>{facts.length?facts.map((f:any)=><article className="memory-card" key={f.id}><small>{f.kind||f.category||'CONVERSATION'}</small><p>{f.text||f.content||f.value}</p><button className="text-button" onClick={async()=>{try{await post('/api/memory/retract',{roomId:room.id,characterId:memory.roomCharacterId,memoryId:f.id});await loadMemory(memory.roomCharacterId);notify('Memory removed.');}catch(e){notify(errText(e));}}}>Forget this</button></article>):<p className="empty-copy">A blank page, for now. Tell a character something you would like them to remember.</p>}</>}</>}</>}

        {panel==='settings'&&<><h2>Your pace.</h2><p className="panel-description">Make yourself comfortable.</p><div className="setting-row"><span><strong>Read chat aloud</strong><small>Uses your device's browser voice</small></span><button className={`toggle ${sound?'on':''}`} aria-label="Read chat aloud" aria-pressed={sound} onClick={toggleSound}><i/></button></div><label className="field-label">Graphics<select value={quality} onChange={e=>{setQuality(e.target.value);world.current?.setQuality(e.target.value);}}><option value="balanced">Balanced</option><option value="low">Low power</option></select></label><div className="setting-info"><Icon name="globe"/><div><strong>{status}</strong><p>VEIL development alpha 0.1</p><small>AIRewardrop S.A.</small></div></div><div className="alpha-notes"><h3>About this first edition</h3><p>Characters use local demo dialogue unless a model provider is configured. Browser read-aloud uses approximate mouth animation.</p><p>Live voice currently connects nearby or compatible networks directly. A TURN/SFU service is needed for reliable internet-wide voice.</p><p>After Dark is an adult room category; no explicit content is bundled.</p></div><button className="button secondary full" onClick={()=>{voice.current?.stop();connection.current?.close();clearSession();location.reload();}}><Icon name="exit" size={17}/>Leave this identity</button></>}
      </aside>}

      <section className="room-heading"><span className="eyebrow">{copy.eyebrow}</span><h1>{room.title}</h1><p>{participants.length} in this space <span>·</span> {unlocked?'A place to connect':'People & AI. Discover the cast.'}</p></section>

      <section className="chat-panel" aria-label="Room chat"><div className="chat-heading"><span><Icon name="chat" size={18}/>In the room</span><span className="chat-count">{participants.length}</span></div><div className="messages" role="log" aria-live="polite">{!messages.length&&<div className="chat-empty"><Icon name="sparkle" size={24}/><p>A good night starts<br/>with a simple hello.</p></div>}{messages.map((m,i)=>{const p=participants.find(p=>p.id===(m.actorId||m.senderId));const me=p?.id===selfId;return <article key={m.id||i} className={`chat-message ${me?'own':''}`}><div className="message-meta"><strong>{m.displayName||m.name||p?.displayName||'The room'}</strong>{p?.identity==='ai'&&<span className="ai-label">AI</span>}<time>{m.timestamp||m.createdAt?new Date(m.timestamp||m.createdAt!).toLocaleTimeString('en',{hour:'2-digit',minute:'2-digit'}):''}</time></div><p>{m.text}</p></article>;})}<div ref={chatEnd}/></div><form className="chat-input-wrap" onSubmit={submitChat}><input id="chat-input" aria-label="Message the room" placeholder="Say something…" value={chat} maxLength={800} onChange={e=>setChat(e.target.value)}/><button className="send-button" aria-label="Send message" disabled={!chat.trim()}><Icon name="send" size={18}/></button></form><div className="chat-footnote">Be curious. Leave room for others.</div></section>

      <footer className="bottom-bar"><div className="movement-hint"><span className="keycap">CLICK</span><span>to move</span><span className="hint-divider"/><span>Drag to look around</span></div><div className="action-dock"><button className={`dock-button ${mic?'enabled':''}`} onClick={toggleMic} aria-label={mic?'Mute microphone':'Enable microphone'} title={unlocked?'Live voice':'Voice opens after the reveal'}><Icon name={mic?'mic':'mute'}/><span>{mic?'Mic on':'Mic off'}</span></button><button className={`dock-button ${sound?'enabled':''}`} onClick={toggleSound} aria-label="Toggle chat read-aloud"><Icon name="sound"/><span>Sound</span></button><div className="dock-separator"/><button className="dock-button" onClick={()=>{world.current?.gesture(selfId,'wave');send({type:'gesture',gesture:'wave'});}}><span className="gesture-icon">✋</span><span>Wave</span></button><button className="dock-button" onClick={()=>{world.current?.gesture(selfId,'dance');send({type:'gesture',gesture:'dance'});}}><Icon name="sparkle"/><span>Dance</span></button></div><button className="episode-chip" onClick={()=>setShowEpisode(!showEpisode)}><span className="episode-icon"><Icon name="play" size={18}/></span><span><small>TONIGHT'S STORY</small><strong>Blackout at the Rooftop</strong></span><span className="episode-time">{phase==='lobby'?'PLAY':timeLabel}</span></button></footer>
    </>}

    {!ready&&<div className="loading-pill"><span className="spinner"/><span>{worldStatus}</span></div>}
    {toast&&<div className="toast" role="status"><Icon name="sparkle" size={18}/><span>{toast}</span><button className="icon-button" aria-label="Dismiss notification" onClick={()=>setToast('')}><Icon name="close" size={15}/></button></div>}

    {showEpisode&&profile&&<div className="modal-backdrop" onClick={()=>setShowEpisode(false)}>
      <section className="episode-modal" role="dialog" aria-modal="true" aria-label="Blackout at the Rooftop" onClick={e=>e.stopPropagation()}>
        <button className="modal-close icon-button" aria-label="Close episode" onClick={()=>setShowEpisode(false)}><Icon name="close"/></button>
        <span className="eyebrow">A TEN-MINUTE SOCIAL MYSTERY</span><h2>Blackout at<br/><em>the Rooftop.</em></h2>
        <p className="episode-intro">The lights went out. Six symbols hold the key. Everyone has a piece of the story.</p>
        <div className="phase-strip"><span>{phase.replaceAll('_',' ')}</span><strong>{timeLabel}</strong></div>
        {phase==='lobby'?<>
          <p>Gather the cast, recover your clues, and decide on a code together.</p>
          {room.canManage?<button className="button primary" onClick={()=>send({type:'episode',action:'start'})}>Start the story<Icon name="play" size={18}/></button>:<p className="small muted">Waiting for the room host to start.</p>}
        </>:<>
          <div className="clue-grid">{(episode?.clues||[]).map((c:any)=><article className="clue-card" key={c.id}><small>{c.id}</small><p>{c.text}</p></article>)}</div>
          {(privateState?.clues||[]).map((clue:any)=>{
            const collected=privateState.collected?.includes(clue.id),available=['exploration','discussion','assembly','decision'].includes(phase);
            return <article className="private-clue" key={clue.id}><small>YOUR PRIVATE CARD · {clue.title}</small><p>{clue.text}</p>
              <button className="small-button" disabled={!available||collected} onClick={()=>send({type:'clue',action:'collect',clueId:clue.id})}>{collected?'Collected':phase==='briefing'?'Opens after briefing':'Collect clue'}</button>
              <button className="small-button" disabled={!available||!collected} onClick={()=>send({type:'clue',action:'share',clueId:clue.id})}>Share with the room</button>
            </article>;
          })}
          <h3>Your proposed sequence</h3><p className="small muted">Click a symbol to move it to the end. Submissions open during assembly; voting follows.</p>
          <div className="symbol-row">{proposal.map(s=><button key={s} onClick={()=>setProposal(old=>[...old.filter(x=>x!==s),s])}><strong>{SYMBOL_ICONS[s]}</strong><span>{s[0].toUpperCase()+s.slice(1)}</span></button>)}</div>
          <button className="button secondary" disabled={phase!=='assembly'} onClick={()=>send({type:'propose',symbols:proposal})}>Submit sequence</button>
          {(episode?.proposals||[]).map((p:any)=><div className="proposal-row" key={p.id}><span>{p.symbols.join(' · ')}</span><button className="small-button" disabled={phase!=='decision'} onClick={()=>send({type:'vote',proposalId:p.id})}>Vote</button></div>)}
          {episode?.result&&<article className="round-result"><h3>{episode.result.success?'The lights are back.':'A mystery for another night.'}</h3><p>Team score: <strong>{episode.result.teamScore} / 60</strong></p><p>{episode.result.symbols?.join(' · ')||'No sequence received a vote.'}</p></article>}
          {room.canManage&&['result','complete'].includes(phase)&&!unlocked&&<button className="button primary" onClick={()=>send({type:'episode',action:'reveal'})}>Reveal the cast</button>}
          {room.canManage&&phase==='complete'&&<button className="button secondary" onClick={()=>send({type:'episode',action:'reset'})}>Prepare another round</button>}
        </>}
        <p className="small muted episode-caption">The server keeps the rules. Characters see only the clues available to them.</p>
      </section>
    </div>}


    {creator&&<div className="creator-overlay" role="dialog" aria-modal="true" aria-label="Character Studio"><header><div><span className="brand-symbol">V</span><strong>Character Studio</strong><small>Create it. Wear it. Make it yours.</small></div><button className="button secondary" onClick={()=>setCreator(false)}><Icon name="close" size={17}/>Back to the room</button></header>{graphicsError&&<div className="creator-graphics-note">This browser has no WebGL. The 3D editor requires an accelerated browser; you can still import an existing GLB or VRM.</div>}<iframe ref={creatorFrame} title="VEIL Character Studio" src={`/avatar-studio/editor/index.html?host=${encodeURIComponent(location.origin)}`} allow="camera"/></div>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<App/>);
