import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {WebSocketServer,WebSocket} from 'ws';
import {z} from 'zod';
import {randomInt,randomUUID} from 'node:crypto';
import {createReadStream,existsSync,statSync,realpathSync} from 'node:fs';
import {join,resolve,extname,sep,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {CortexStore} from '@veil/cortex';
import {appearanceSchema,clientMessageSchema,mixedRoomNotice,CLUES,type Appearance,type Participant,type ChatMessage,type IdentityMode,type RoomTemplate} from '@veil/shared';
import {Store,type Profile,type StoredRoom} from './store.js';
import {Episode,cluePasses} from './episode.js';
import {saveAsset,publicAsset,assetURL,verifyAssetSignature,MAX_ASSET_BYTES} from './assets.js';

type Actor={id:string;profileId:string;alias:string;position:{x:number;z:number;yaw:number};socket?:WebSocket;speaking:boolean;lastMove:number;disconnectedAt?:number;appearance?:Appearance};
type Room={id:string;title:string;template:RoomTemplate;identityMode:IdentityMode;ownerId?:string;capacity:number;actors:Map<string,Actor>;chat:ChatMessage[];episode:Episode;agentBusy:boolean;agentTurns:number[];nextAgent:number;lastAgentAt:number;blocks:Map<string,Set<string>>};
type Connection={socket:WebSocket;token?:string;profileId?:string;roomId?:string;actorId?:string;lastChat:number;windowAt:number;messages:number;alive:boolean};
export type ServerOptions={dataDir?:string;port?:number;host?:string;clock?:()=>number;enableAgents?:boolean;roundDurationMs?:number;allowedOrigins?:string[];staticRoot?:string;publicRoot?:string;cortexOptions?:ConstructorParameters<typeof CortexStore>[1]};
class APIError extends Error{constructor(readonly status:number,readonly code:string,message:string){super(message);}}
const textSchema=z.string().trim().min(1).max(40).refine(s=>!/[<>\x00-\x1f]/.test(s),'Use plain text without markup');
const assetText=z.string().trim().min(1).max(300).refine(s=>!/[<>\x00-\x1f]/.test(s),'Use plain text');
const MASKS=['Amber Finch','Velvet Fox','Copper Swan','Indigo Hare','Silver Lynx','Golden Owl','Jade Heron','Quiet Falcon','Pearl Robin','Cobalt Wren','Coral Kite','Moss Raven'];
const CATALOG=[
  ...['aura','ember','nova','sage','onyx','lumen'].map((id,i)=>({id:`avatar:${id}`,kind:'avatar',name:id[0].toUpperCase()+id.slice(1),description:'A curated VEIL character palette.',price:0,currency:'prototype',credit:'VEIL palette; see bundled asset notices',license:'Bundled assets retain their original licenses',appearance:{avatarId:id,color:['#78a89b','#c9826e','#9e8bc9','#7fa879','#5b6578','#d6b779'][i]}})),
  ...['halo','cap','beanie'].map(hat=>({id:`hat:${hat}`,kind:'cosmetic',name:`${hat[0].toUpperCase()+hat.slice(1)} accessory`,description:'A free prototype accessory.',price:0,currency:'prototype',credit:'VEIL procedural accessory',license:'Project license',appearance:{hat}})),
];

export async function createVeilServer(options:ServerOptions={}){
  const now=options.clock??Date.now;
  const dataDir=resolve(options.dataDir??process.env.VEIL_DATA_DIR??'data');
  const store=new Store(join(dataDir,'veil.json'));
  const cortex=new CortexStore(join(dataDir,'cortex.json'),{clock:now,...options.cortexOptions});
  const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
  const staticRoot=options.staticRoot??join(root,'dist/client'),publicRoot=options.publicRoot??join(root,'apps/client/public');
  const assetsDir=join(dataDir,'assets');
  const connections=new Map<WebSocket,Connection>(),rooms=new Map<string,Room>();
  const timers=new Set<ReturnType<typeof setTimeout>>();
  let stopped=false;
  const later=(fn:()=>void,delay:number)=>{const t=setTimeout(()=>{timers.delete(t);if(!stopped)fn();},delay);timers.add(t);return t;};
  const send=(socket:WebSocket,event:unknown)=>{if(socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify(event));};
  const error=(socket:WebSocket,code:string,message:string)=>send(socket,{type:'error',code,message});
  const clean=(value:string,max=800)=>value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'').slice(0,max);
  function profileView(profile:Profile){return{id:profile.id,displayName:profile.displayName,appearance:resolvedAppearance(profile),createdAt:profile.createdAt,inventory:profile.inventory};}
  function resolvedAppearance(profile:Profile){
    const appearance={...profile.appearance};
    const asset=appearance.assetId&&store.data.assets.find(a=>a.id===appearance.assetId);
    return asset?{...appearance,modelUrl:assetURL(store,asset.id),format:asset.format}:appearance;
  }
  function hasOrigin(room:Room){return room.identityMode==='disclosed'||room.episode.revealed;}
  function isBlocked(room:Room,viewer:Actor,target:Actor){return viewer.id!==target.id&&(room.blocks.get(viewer.profileId)?.has(target.id)||room.blocks.get(target.profileId)?.has(viewer.id)||store.data.blocks.some(([a,b])=>(a===viewer.profileId&&b===target.profileId)||(a===target.profileId&&b===viewer.profileId)));}
  function actorView(room:Room,actor:Actor):Participant{
    const profile=store.profile(actor.profileId)!;
    const clue=CLUES.find(c=>(room.episode.assignments.get(actor.id)??[]).includes(c.id));
    return{id:actor.id,displayName:hasOrigin(room)?profile.displayName:actor.alias,appearance:actor.appearance??resolvedAppearance(profile),position:actor.position,...(clue?{roleId:clue.roleId}:{}),...(hasOrigin(room)?{identity:profile.origin}:{}),speaking:actor.speaking};
  }
  function roomView(room:Room,profileId?:string){return{id:room.id,title:room.title,template:room.template,identityMode:room.identityMode,rating:'18+',notice:mixedRoomNotice,capacity:room.capacity,memberCount:room.actors.size,canManage:room.ownerId===profileId,revealed:room.episode.revealed,voiceAvailable:hasOrigin(room)};}
  function broadcast(room:Room,event:unknown){for(const actor of room.actors.values())if(actor.socket)send(actor.socket,event);}
  function broadcastFrom(room:Room,source:Actor,event:unknown){for(const viewer of room.actors.values())if(viewer.socket&&!isBlocked(room,viewer,source))send(viewer.socket,event);}
  function visibleMessages(room:Room,observer:Actor){return room.chat.filter(m=>{const sender=room.actors.get(m.senderId);return !room.blocks.get(observer.profileId)?.has(m.senderId)&&(!sender||!isBlocked(room,observer,sender));});}
  function state(room:Room){for(const actor of room.actors.values())if(actor.socket)send(actor.socket,{type:'state',participants:[...room.actors.values()].filter(a=>!isBlocked(room,actor,a)).map(a=>actorView(room,a)),episode:room.episode.public(now()),room:roomView(room,actor.profileId)});}
  function privateState(room:Room,actor:Actor){if(actor.socket)send(actor.socket,{type:'private',private:room.episode.private(actor.id)});}
  function snapshot(room:Room,actor:Actor){if(actor.socket)send(actor.socket,{type:'snapshot',room:roomView(room,actor.profileId),selfId:actor.id,participants:[...room.actors.values()].filter(a=>!isBlocked(room,actor,a)).map(a=>actorView(room,a)),chat:room.chat.filter(m=>{const author=room.actors.get(m.senderId);return !room.blocks.get(actor.profileId)?.has(m.senderId)&&(!author||!isBlocked(room,actor,author));}),episode:room.episode.public(now()),private:room.episode.private(actor.id)});}
  function aliasFor(room:Room){const available=MASKS.filter(name=>![...room.actors.values()].some(a=>a.alias===name));return available[randomInt(available.length)]??`Guest ${randomInt(1000,9999)}`;}
  function newActor(room:Room,profile:Profile,socket?:WebSocket){const angle=randomInt(0,360)*Math.PI/180;const actor:Actor={id:randomUUID(),profileId:profile.id,alias:aliasFor(room),position:{x:Math.cos(angle)*2.6,z:Math.sin(angle)*2.6,yaw:angle+Math.PI},socket,speaking:false,lastMove:now()};if(profile.origin==='ai'&&room.identityMode==='mystery'){const variant=randomInt(6);actor.appearance=appearanceSchema.parse({...profile.appearance,avatarId:['aura','ember','nova','sage','onyx','lumen'][variant],color:['#78a89b','#c9826e','#9e8bc9','#7fa879','#5b6578','#d6b779'][variant],hairColor:['blonde','copper','auburn','chestnut','dark-brown','black'][randomInt(6)]});}room.actors.set(actor.id,actor);return actor;}
  const npcs=['Mara','Niko'].map((name,i)=>store.data.profiles.find(p=>p.origin==='ai'&&p.displayName===name)??store.createProfile(name,{avatarId:i?'ember':'sage',color:i?'#b78770':'#7fa88c',hairColor:i?'espresso':'auburn',skinTone:i?'warm':'natural'},'ai'));
  function addRoom(config:{id:string;title:string;template:RoomTemplate;identityMode:IdentityMode;ownerId?:string}){
    const room:Room={...config,capacity:config.template==='rooftop'?6:12,actors:new Map(),chat:[],episode:new Episode(options.roundDurationMs),agentBusy:false,agentTurns:[],nextAgent:0,lastAgentAt:0,blocks:new Map()};
    const count=config.identityMode==='mystery'?randomInt(1,3):2;for(let i=0;i<count;i++)newActor(room,npcs[i]);rooms.set(room.id,room);return room;
  }
  addRoom({id:'rooftop',title:'The Rooftop',template:'rooftop',identityMode:'mystery'});
  addRoom({id:'lounge',title:'The Listening Lounge',template:'lounge',identityMode:'disclosed'});
  addRoom({id:'after-dark',title:'After Dark',template:'after-dark',identityMode:'mystery'});
  for(const room of store.data.rooms)addRoom(room);

  function current(connection:Connection){const room=connection.roomId&&rooms.get(connection.roomId),actor=room&&connection.actorId&&room.actors.get(connection.actorId);if(!room||!actor)throw new APIError(409,'JOIN_FIRST','Join a room first');return{room,actor};}
  function socialTarget(profileId:string,targetId:string,roomId?:string){
    const candidates=[...rooms.values()].filter(r=>(!roomId||r.id===roomId)&&[...r.actors.values()].some(a=>a.profileId===profileId&&a.socket));
    const room=candidates.find(r=>r.actors.has(targetId));
    if(!room)throw new APIError(404,'TARGET_UNAVAILABLE','That participant is not in your current room');
    if(!hasOrigin(room))throw new APIError(409,'CONNECTIONS_AFTER_REVEAL','Connections and memory open after the reveal or in a disclosed room');
    const actor=room.actors.get(targetId)!,viewer=[...room.actors.values()].find(a=>a.profileId===profileId)!;if(isBlocked(room,viewer,actor))throw new APIError(403,'BLOCKED','Connections with this participant are blocked');return{room,actor,profile:store.profile(actor.profileId)!};
  }
  function validateAppearance(profile:Profile,value:unknown){
    const appearance=appearanceSchema.parse(value);
    if(appearance.avatarId==='imported'&&!appearance.assetId)throw new APIError(400,'ASSET_REQUIRED','Choose an imported avatar first');
    if(appearance.assetId&&!profile.inventory.includes(`asset:${appearance.assetId}`))throw new APIError(403,'ASSET_NOT_OWNED','Claim or import that avatar first');
    if(appearance.hat!=='none'&&!profile.inventory.includes(`hat:${appearance.hat}`))throw new APIError(403,'ITEM_NOT_OWNED','Claim that accessory first');
    return appearance;
  }
  function social(profile:Profile){
    const summary=(id:string)=>{const p=store.profile(id);return p?{id:p.id,displayName:p.displayName,appearance:resolvedAppearance(p)}:null;};
    const incoming=store.data.requests.filter(r=>r.to===profile.id).map(r=>({id:r.id,from:summary(r.from),createdAt:r.createdAt}));
    const outgoing=store.data.requests.filter(r=>r.from===profile.id).map(r=>({id:r.id,to:summary(r.to),createdAt:r.createdAt}));
    return{friends:store.data.friends.filter(p=>p.includes(profile.id)).map(p=>summary(p.find(id=>id!==profile.id)!)),incoming,outgoing,requests:incoming,following:store.data.follows.filter(p=>p[0]===profile.id).map(p=>summary(p[1]))};
  }
  function inventory(profile:Profile){return{items:profile.inventory,imports:store.data.assets.filter(a=>profile.inventory.includes(`asset:${a.id}`)).map(a=>publicAsset(store,a)),appearance:resolvedAppearance(profile)};}
  function catalog(){return{items:[...CATALOG,...store.data.listings.filter(l=>!l.archived).map(l=>({id:l.id,kind:'avatar',name:l.name,description:'Community avatar shared under the stated license.',assetId:l.assetId,credit:l.credit,license:l.license,price:0,currency:'prototype',appearance:{avatarId:'imported',assetId:l.assetId},modelUrl:assetURL(store,l.assetId)}))]};}

  function addChat(room:Room,actor:Actor,text:string){
    const message:ChatMessage={id:randomUUID(),senderId:actor.id,displayName:actorView(room,actor).displayName,text:clean(text),timestamp:now()};
    room.chat.push(message);if(room.chat.length>80)room.chat.shift();for(const viewer of room.actors.values())if(viewer.socket&&!isBlocked(room,viewer,actor))send(viewer.socket,{type:'chat',message});return message;
  }
  async function respond(room:Room,speaker:Actor,message:ChatMessage){
    if(options.enableAgents===false||room.agentBusy)return;
    room.agentTurns=room.agentTurns.filter(t=>now()-t<60000);
    if(room.agentTurns.length>=8||now()-room.lastAgentAt<2500)return;
    const candidates=[...room.actors.values()].filter(a=>store.profile(a.profileId)?.origin==='ai'&&!isBlocked(room,speaker,a));if(!candidates.length)return;
    const actor=candidates.find(a=>message.text.toLowerCase().includes(actorView(room,a).displayName.toLowerCase()))??candidates[room.nextAgent++%candidates.length],character=store.profile(actor.profileId)!;
    room.agentBusy=true;room.lastAgentAt=now();room.agentTurns.push(now());
    try{
      const result=await cortex.respond({roomId:room.id,actorId:speaker.profileId,characterId:character.id,text:message.text,displayName:message.displayName,messageId:message.id,persona:{name:actorView(room,actor).displayName,style:'Warm, concise, playful. Leave space for other guests.',bio:'You are a fictional rooftop party character. Do not invent evidence or claim to be a real human.',privateObjective:'Invite another participant to contribute; prefer a welcoming atmosphere.'},gameContext:JSON.stringify({phase:room.episode.phase(now()),clues:CLUES.filter(c=>room.episode.published.has(c.id)),recent:visibleMessages(room,speaker).filter(m=>visibleMessages(room,actor).some(a=>a.id===m.id)).slice(-8).map(m=>({name:m.displayName,text:m.text})),roleClues:room.episode.private(actor.id).clues})});
      if(stopped||!room.actors.has(speaker.id)){room.agentBusy=false;return;}
      // Use the same public event shape for every controller; no provider/debug metadata.
      later(()=>{if(room.actors.has(actor.id))addChat(room,actor,result.text.slice(0,420));room.agentBusy=false;},700+randomInt(0,700));
    }catch{
      if(room.actors.has(actor.id))addChat(room,actor,'I lost my train of thought for a moment. What would you like to explore together?');room.agentBusy=false;
    }
  }

  const origins=options.allowedOrigins??(process.env.VEIL_ALLOWED_ORIGINS??'http://localhost:5173,http://127.0.0.1:5173,http://localhost:8787,http://127.0.0.1:8787').split(',');
  function originAllowed(request:IncomingMessage){const origin=request.headers.origin;if(!origin)return true;if(origins.includes(origin))return true;try{return new URL(origin).host===request.headers.host;}catch{return false;}}
  function json(response:ServerResponse,status:number,value:unknown){response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});response.end(JSON.stringify(value));}
  async function readBody(request:IncomingMessage,limit=32768){const parts:Buffer[]=[];let size=0;for await(const chunk of request){size+=chunk.length;if(size>limit)throw new APIError(413,'BODY_TOO_LARGE','Request exceeds the size limit');parts.push(Buffer.from(chunk));}return Buffer.concat(parts);}
  async function jsonBody(request:IncomingMessage){try{return JSON.parse((await readBody(request)).toString('utf8'));}catch(error){if(error instanceof APIError)throw error;throw new APIError(400,'INVALID_JSON','Expected a JSON body');}}
  function authorized(request:IncomingMessage){const value=request.headers.authorization;const token=value?.startsWith('Bearer ')?value.slice(7):undefined;const profile=store.authenticate(token,now());if(!profile)throw new APIError(401,'UNAUTHORIZED','Session expired or missing. Create a local profile or restore your saved session.');return profile;}
  const sessionLimits=new Map<string,number[]>();
  function publishProfile(profile:Profile){for(const room of rooms.values())if([...room.actors.values()].some(a=>a.profileId===profile.id))state(room);}
  function staticFile(requestPath:string,response:ServerResponse,method='GET'){
    let decoded:string;try{decoded=decodeURIComponent(requestPath);}catch{return false;}
    if(decoded.split('/').some(part=>part.startsWith('.')||part.includes('\\')))return false;
    for(const directory of [staticRoot,publicRoot]){
      const file=resolve(directory,`.${decoded==='/'?'/index.html':decoded}`);
      if(!file.startsWith(resolve(directory)+sep)||!existsSync(file)||!statSync(file).isFile())continue;
      if(!realpathSync(file).startsWith(realpathSync(directory)+sep))continue;
      const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.glb':'model/gltf-binary','.vrm':'model/gltf-binary','.wasm':'application/wasm','.woff2':'font/woff2','.mp3':'audio/mpeg','.wav':'audio/wav','.ktx2':'image/ktx2'};
      response.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':extname(file)==='.html'?'no-cache':'public, max-age=3600','X-Frame-Options':'SAMEORIGIN'});
      if(method==='HEAD'){response.end();return true;}
      createReadStream(file).on('error',()=>response.destroy()).pipe(response);return true;
    }
    return false;
  }
  async function route(request:IncomingMessage,response:ServerResponse){
    if(!originAllowed(request))throw new APIError(403,'ORIGIN_DENIED','This origin is not allowed');
    if(request.headers.origin){response.setHeader('Access-Control-Allow-Origin',request.headers.origin);response.setHeader('Vary','Origin');}
    if(request.method==='OPTIONS'){response.writeHead(204,{'Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization','Access-Control-Max-Age':'600'});response.end();return;}
    const url=new URL(request.url??'/',`http://${request.headers.host??'localhost'}`),path=url.pathname,method=request.method;
    if(path==='/api/health'&&(method==='GET'||method==='HEAD')){json(response,200,{ok:true,version:'0.1.0',persistence:'atomic-json',capabilities:{multiplayer:true,avatars:true,memory:true,voice:'disclosed-or-revealed-rooms',payments:false,ai:process.env.VEIL_LLM_API_KEY||process.env.VEIL_LLM_BASE_URL?'provider-configured':'local-fallback'}});return;}
    if(path==='/api/session'&&method==='POST'){
      const address=request.socket.remoteAddress??'local',times=(sessionLimits.get(address)??[]).filter(t=>now()-t<3600000);
      if(times.length>=30)throw new APIError(429,'RATE_LIMIT','Too many local profiles created from this connection');times.push(now());sessionLimits.set(address,times);
      const body=z.object({displayName:textSchema,appearance:appearanceSchema.optional(),adultConfirmed:z.boolean().optional()}).strict().parse(await jsonBody(request));
      if(body.appearance?.assetId||body.appearance?.hat&&body.appearance.hat!=='none')throw new APIError(400,'INVALID_APPEARANCE','Claim or import assets after creating your profile');
      const profile=store.createProfile(body.displayName,body.appearance);json(response,201,{token:store.issue(profile.id,now()),profile:profileView(profile)});return;
    }
    const assetMatch=path.match(/^\/api\/assets\/([a-f0-9]{64})$/);
    if(assetMatch&&(method==='GET'||method==='HEAD')){
      const id=assetMatch[1];if(!verifyAssetSignature(store,id,url.searchParams.get('sig')??''))throw new APIError(403,'ASSET_TOKEN','Invalid asset access token');
      const asset=store.data.assets.find(a=>a.id===id),file=join(assetsDir,`${id}.glb`);if(!asset||!existsSync(file))throw new APIError(404,'NOT_FOUND','Asset not found');
      response.writeHead(200,{'Content-Type':'model/gltf-binary','X-Content-Type-Options':'nosniff','Cache-Control':'private, max-age=3600','Content-Length':asset.bytes});
      if(method==='HEAD'){response.end();return;}
      createReadStream(file).on('error',()=>response.destroy()).pipe(response);return;
    }
    if(!path.startsWith('/api/')){if((method==='GET'||method==='HEAD')&&staticFile(path,response,method))return;json(response,404,{error:'NOT_FOUND',message:'Run the web development server or build the client before starting production.'});return;}
    const profile=authorized(request);
    if(path==='/api/bootstrap'&&method==='GET'){json(response,200,{profile:profileView(profile),rooms:[...rooms.values()].map(r=>roomView(r,profile.id)),catalog:catalog().items,social:social(profile),inventory:inventory(profile),capabilities:{voice:'disclosed-or-revealed-rooms',payments:false,agentMode:process.env.VEIL_LLM_API_KEY||process.env.VEIL_LLM_BASE_URL?'provider-configured':'local-fallback'}});return;}
    if(path==='/api/profile'&&method==='PATCH'){
      const body=z.object({displayName:textSchema.optional(),appearance:appearanceSchema.optional()}).strict().parse(await jsonBody(request));
      if(body.appearance)profile.appearance=validateAppearance(profile,body.appearance);if(body.displayName)profile.displayName=body.displayName;store.save();publishProfile(profile);json(response,200,{profile:profileView(profile)});return;
    }
    if(path==='/api/inventory'&&method==='GET'){json(response,200,inventory(profile));return;}
    if(path==='/api/catalog'&&method==='GET'){json(response,200,catalog());return;}
    if(path==='/api/catalog/claim'&&method==='POST'){
      const {itemId}=z.object({itemId:z.string().min(1).max(100)}).strict().parse(await jsonBody(request));
      const item=catalog().items.find(i=>i.id===itemId);if(!item)throw new APIError(404,'NOT_FOUND','Catalog item not found');
      if(!profile.inventory.includes(itemId))profile.inventory.push(itemId);
      if('assetId'in item&&!profile.inventory.includes(`asset:${item.assetId}`))profile.inventory.push(`asset:${item.assetId}`);
      store.save();json(response,200,{inventory:inventory(profile)});return;
    }
    if(path==='/api/assets/upload'&&method==='POST'){
      if(store.data.assets.filter(a=>a.ownerId===profile.id).length>=20)throw new APIError(429,'ASSET_LIMIT','The local prototype allows twenty imported assets per profile');
      const contentType=request.headers['content-type']??'';if(!contentType.startsWith('multipart/form-data;'))throw new APIError(400,'MULTIPART_REQUIRED','Send file, name, credit and license using FormData');
      const bytes=await readBody(request,MAX_ASSET_BYTES+1024*1024);
      let form:FormData;try{form=await new Request('http://localhost/upload',{method:'POST',headers:{'Content-Type':contentType},body:bytes}).formData();}catch{throw new APIError(400,'INVALID_MULTIPART','Could not read the upload');}
      const file=form.get('file');if(!file||typeof file==='string'||file.size>MAX_ASSET_BYTES)throw new APIError(400,'INVALID_FILE','Select one GLB or VRM file of at most 30 MB');
      if(form.getAll('file').length!==1)throw new APIError(400,'INVALID_FILE','Upload one file at a time');
      const metadata=z.object({name:textSchema,credit:assetText,license:assetText}).parse({name:form.get('name')??file.name.replace(/\.(glb|vrm)$/i,''),credit:form.get('credit'),license:form.get('license')});
      let asset;try{asset=saveAsset(store,assetsDir,profile.id,Buffer.from(await file.arrayBuffer()),metadata);}catch(e){throw new APIError(400,'INVALID_ASSET',e instanceof Error?e.message:'Invalid avatar');}
      json(response,201,{asset:publicAsset(store,asset),inventory:inventory(profile)});return;
    }
    if(path==='/api/catalog/list'&&method==='POST'){
      const body=z.object({assetId:z.string().regex(/^[a-f0-9]{64}$/),name:textSchema,credit:assetText.optional(),license:assetText.optional()}).strict().parse(await jsonBody(request));
      const asset=store.data.assets.find(a=>a.id===body.assetId&&a.ownerId===profile.id);if(!asset)throw new APIError(403,'NOT_OWNER','Only the importing owner can publish this asset');
      const existing=store.data.listings.find(l=>l.assetId===asset.id&&l.ownerId===profile.id&&!l.archived);
      const listing=existing??{id:`listing:${randomUUID()}`,name:body.name,assetId:asset.id,ownerId:profile.id,credit:body.credit??asset.credit,license:body.license??asset.license,createdAt:now()};
      if(!existing)store.data.listings.push(listing);store.save();json(response,201,{listing:catalog().items.find(i=>i.id===listing.id)});return;
    }
    if(path.startsWith('/api/catalog/listings/')&&method==='DELETE'){
      const id=decodeURIComponent(path.slice('/api/catalog/listings/'.length));const listing=store.data.listings.find(l=>l.id===id&&l.ownerId===profile.id);
      if(!listing)throw new APIError(403,'NOT_OWNER','You can only archive your own listings');listing.archived=true;store.save();json(response,200,{ok:true});return;
    }
    if(path==='/api/social'&&method==='GET'){json(response,200,social(profile));return;}
    if(path==='/api/social/request'&&method==='POST'){
      const {targetId}=z.object({targetId:z.string().max(100)}).strict().parse(await jsonBody(request));const target=socialTarget(profile.id,targetId).profile;
      if(target.id===profile.id)throw new APIError(400,'SELF_REQUEST','You cannot add yourself');
      if(target.origin!=='human')throw new APIError(409,'USE_FOLLOW','Follow this AI character instead of sending a human friendship request');
      if(!store.data.friends.some(pair=>pair.includes(profile.id)&&pair.includes(target.id))&&!store.data.requests.some(r=>r.from===profile.id&&r.to===target.id))store.data.requests.push({id:randomUUID(),from:profile.id,to:target.id,createdAt:now()});
      store.save();json(response,200,social(profile));return;
    }
    if(path==='/api/social/accept'&&method==='POST'){
      const {requestId}=z.object({requestId:z.string().max(100)}).strict().parse(await jsonBody(request));
      const invitation=store.data.requests.find(r=>r.id===requestId&&r.to===profile.id);if(!invitation)throw new APIError(403,'INVITATION_UNAVAILABLE','Only the invited person can accept this request');
      if(store.data.blocks.some(([a,b])=>(a===invitation.from&&b===invitation.to)||(b===invitation.from&&a===invitation.to)))throw new APIError(403,'BLOCKED','This connection is blocked');
      if(!store.data.friends.some(p=>p.includes(invitation.from)&&p.includes(invitation.to)))store.data.friends.push([invitation.from,invitation.to].sort() as [string,string]);
      store.data.requests=store.data.requests.filter(r=>!(r.from===invitation.from&&r.to===invitation.to)&&!(r.from===invitation.to&&r.to===invitation.from));store.save();json(response,200,social(profile));return;
    }
    if(path==='/api/social/follow'&&method==='POST'){
      const {targetId}=z.object({targetId:z.string().max(100)}).strict().parse(await jsonBody(request));const target=socialTarget(profile.id,targetId).profile;
      if(target.origin!=='ai')throw new APIError(409,'USE_FRIEND_REQUEST','Use a mutual friendship request for this person');
      if(!store.data.follows.some(p=>p[0]===profile.id&&p[1]===target.id))store.data.follows.push([profile.id,target.id]);store.save();json(response,200,social(profile));return;
    }
    if(path==='/api/rooms'&&method==='POST'){
      if(store.data.rooms.filter(r=>r.ownerId===profile.id).length>=5)throw new APIError(429,'ROOM_LIMIT','The local prototype allows five owned rooms');
      const body=z.object({title:textSchema,template:z.enum(['rooftop','lounge','after-dark']),identityMode:z.enum(['mystery','disclosed'])}).strict().parse(await jsonBody(request));
      const config:StoredRoom={id:`room-${randomUUID()}`,...body,ownerId:profile.id};store.data.rooms.push(config);store.save();json(response,201,{room:roomView(addRoom(config),profile.id)});return;
    }
    if((path==='/api/safety/block'||path==='/api/safety/report')&&method==='POST'){
      const body=z.object({targetId:z.string().max(100),reason:z.string().trim().min(3).max(500).optional(),messageId:z.string().max(100).optional()}).strict().parse(await jsonBody(request));
      const room=[...rooms.values()].find(r=>r.actors.has(body.targetId)&&[...r.actors.values()].some(a=>a.profileId===profile.id&&a.socket));
      if(!room)throw new APIError(404,'TARGET_UNAVAILABLE','Select a participant in your room');const target=room.actors.get(body.targetId)!;
      if(target.profileId===profile.id)throw new APIError(400,'SELF_ACTION','Select another participant');
      if(path.endsWith('/block')){
        const blocked=room.blocks.get(profile.id)??new Set<string>();blocked.add(target.id);room.blocks.set(profile.id,blocked);
        if(hasOrigin(room)&&!store.data.blocks.some(p=>p[0]===profile.id&&p[1]===target.profileId)){store.data.blocks.push([profile.id,target.profileId]);store.save();}
        state(room);json(response,200,{ok:true,scope:hasOrigin(room)?'account':'room',message:hasOrigin(room)?'Blocked across chat, voice and connections':'Blocked for this room without revealing their source'});return;
      }
      if(!body.reason)throw new APIError(400,'REASON_REQUIRED','Add a short reason for this report');
      const evidence=body.messageId&&room.chat.find(m=>m.id===body.messageId&&m.senderId===target.id);
      if(body.messageId&&!evidence)throw new APIError(400,'EVIDENCE_UNAVAILABLE','That message does not belong to this participant in this room');
      const report={id:randomUUID(),reporterId:profile.id,targetProfileId:target.profileId,roomId:room.id,reason:clean(body.reason,500),...(evidence?{messageId:evidence.id,messageText:evidence.text}:{}),createdAt:now()};store.data.reports.push(report);store.save();json(response,201,{reportId:report.id,message:'Report saved for the local operator. This prototype has no live moderation team.'});return;
    }
    if(path==='/api/memory'&&method==='GET'){
      const target=socialTarget(profile.id,url.searchParams.get('characterId')??'',url.searchParams.get('roomId')??undefined);
      if(target.profile.origin!=='ai')throw new APIError(400,'CHARACTER_REQUIRED','Select a disclosed AI character');
      const memory=cortex.inspect({roomId:target.room.id,actorId:profile.id,characterId:target.profile.id});
      const {actorId:_,characterId:__,...visible}=memory;
      json(response,200,{memory:{...visible,memories:memory.memories.map(({actorId,characterId,...m})=>m)}});return;
    }
    if((path==='/api/memory/retract'&&method==='POST')||(path.startsWith('/api/memory/')&&method==='DELETE')){
      const body=method==='POST'?z.object({roomId:z.string().max(100),characterId:z.string().max(100),memoryId:z.string().max(100)}).strict().parse(await jsonBody(request)):{roomId:url.searchParams.get('roomId')??'',characterId:url.searchParams.get('characterId')??'',memoryId:path.slice('/api/memory/'.length)};
      const target=socialTarget(profile.id,body.characterId,body.roomId);if(target.profile.origin!=='ai')throw new APIError(400,'CHARACTER_REQUIRED','Select a disclosed AI character');
      const result=cortex.retractMemory({roomId:target.room.id,actorId:profile.id,characterId:target.profile.id,memoryId:body.memoryId});json(response,200,{result});return;
    }
    json(response,404,{error:'NOT_FOUND',message:'Unknown API route'});
  }

  const server=createServer((request,response)=>{route(request,response).catch((cause)=>{
    if(response.headersSent){response.end();return;}
    if(cause instanceof APIError)json(response,cause.status,{error:cause.code,message:cause.message});
    else if(cause instanceof z.ZodError)json(response,400,{error:'VALIDATION',message:'Invalid request fields',issues:cause.issues.map(i=>({path:i.path,message:i.message}))});
    else{console.error('[veil] request failed',cause instanceof Error?cause.message:'unknown error');json(response,500,{error:'INTERNAL',message:'The request could not be completed'});}
  });});
  server.requestTimeout=45000;server.headersTimeout=15000;
  const wss=new WebSocketServer({noServer:true,maxPayload:32768});
  server.on('upgrade',(request,socket,head)=>{
    const url=new URL(request.url??'/',`http://${request.headers.host??'localhost'}`);
    if(url.pathname!=='/ws'||!originAllowed(request)){socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');socket.destroy();return;}
    wss.handleUpgrade(request,socket,head,(ws)=>wss.emit('connection',ws,request));
  });
  function leave(connection:Connection,disconnected=false){
    if(!connection.roomId||!connection.actorId)return;
    const room=rooms.get(connection.roomId),actor=room?.actors.get(connection.actorId);
    if(room&&actor&&actor.socket===connection.socket){
      if(disconnected){actor.socket=undefined;actor.speaking=false;actor.disconnectedAt=now();}
      else room.actors.delete(actor.id);
      state(room);
    }
    connection.roomId=undefined;connection.actorId=undefined;
  }
  function joinRoom(connection:Connection,roomId:string){
    const room=rooms.get(roomId);if(!room)throw new APIError(404,'ROOM_NOT_FOUND','Room not found');
    const existing=[...room.actors.values()].find(a=>a.profileId===connection.profileId);
    if(!existing&&room.actors.size>=room.capacity)throw new APIError(409,'ROOM_FULL','This room is full. Try another room.');
    if(connection.roomId===roomId&&existing?.socket===connection.socket){snapshot(room,existing);return;}
    leave(connection);
    for(const other of connections.values())if(other!==connection&&other.profileId===connection.profileId&&other.roomId)leave(other);
    const profile=store.profile(connection.profileId!)!;
    const actor=existing??newActor(room,profile,connection.socket);actor.socket=connection.socket;actor.disconnectedAt=undefined;room.actors.set(actor.id,actor);
    connection.roomId=room.id;connection.actorId=actor.id;if(!room.ownerId)room.ownerId=profile.id;
    snapshot(room,actor);state(room);
  }
  function handle(connection:Connection,input:unknown){
    const message=clientMessageSchema.parse(input);
    if(message.type==='auth'){
      const profile=store.authenticate(message.token,now());if(!profile)throw new APIError(401,'UNAUTHORIZED','Invalid or expired session');
      if(connection.profileId&&connection.profileId!==profile.id)throw new APIError(403,'REAUTH_DENIED','Open a new connection to change identity');
      connection.token=message.token;connection.profileId=profile.id;send(connection.socket,{type:'authenticated',profile:profileView(profile)});return;
    }
    if(!connection.profileId||!store.authenticate(connection.token,now()))throw new APIError(401,'UNAUTHORIZED','Authenticate with a current session first');
    if(message.type==='ping'){send(connection.socket,{type:'pong',timestamp:now()});return;}
    if(message.type==='join'){joinRoom(connection,message.roomId);return;}
    if(message.type==='leave'){leave(connection);send(connection.socket,{type:'left'});return;}
    const {room,actor}=current(connection),profile=store.profile(connection.profileId)!;
    switch(message.type){
      case'move':{
        const dt=Math.max(0.016,Math.min(1,(now()-actor.lastMove)/1000)),distance=Math.hypot(message.x-actor.position.x,message.z-actor.position.z),maxDistance=8*dt+0.35;
        if(distance>maxDistance)throw new APIError(400,'MOVE_TOO_FAST','Move continuously within the room bounds');
        actor.position={x:message.x,z:message.z,yaw:message.yaw};actor.lastMove=now();break;
      }
      case'chat':{
        if(now()-connection.lastChat<650)throw new APIError(429,'CHAT_RATE','Please leave a moment between messages');connection.lastChat=now();
        const chat=addChat(room,actor,message.text);void respond(room,actor,chat);break;
      }
      case'appearance':profile.appearance=validateAppearance(profile,message.appearance);store.save();publishProfile(profile);break;
      case'clue':if(message.action==='collect')room.episode.collect(actor.id,message.clueId,now());else room.episode.share(actor.id,message.clueId,now());privateState(room,actor);state(room);break;
      case'propose':room.episode.propose(actor.id,message.symbols,now());state(room);break;
      case'vote':room.episode.vote(actor.id,message.proposalId,now());state(room);break;
      case'episode':{
        if(room.ownerId!==profile.id)throw new APIError(403,'HOST_ONLY','Only this room’s host can control the episode');
        if(message.action==='start'){room.episode.start([...room.actors.keys()],now());for(const a of room.actors.values())privateState(room,a);}
        if(message.action==='reset'){if(!['complete','lobby'].includes(room.episode.phase(now())))throw new APIError(409,'ROUND_ACTIVE','Finish the round before resetting it');room.episode=new Episode(options.roundDurationMs);}
        if(message.action==='reveal'){if(!['result','complete'].includes(room.episode.phase(now())))throw new APIError(409,'ROUND_ACTIVE','Origins can be revealed after the result');room.episode.revealed=true;broadcast(room,{type:'notice',message:'The round has ended. Character origins are now disclosed.'});}
        state(room);break;
      }
      case'signal':{
        if(!hasOrigin(room))throw new APIError(409,'VOICE_AFTER_REVEAL','Live voice opens after the reveal or in a disclosed room');
        const target=room.actors.get(message.targetId);if(!target?.socket||target.id===actor.id||isBlocked(room,actor,target))throw new APIError(404,'PEER_UNAVAILABLE','That voice peer is not available in this room');
        send(target.socket,{type:'signal',fromId:actor.id,payload:message.payload});break;
      }
      case'voice':if(!hasOrigin(room))throw new APIError(409,'VOICE_AFTER_REVEAL','Live voice opens after the reveal or in a disclosed room');actor.speaking=message.enabled;broadcastFrom(room,actor,{type:'voice',actorId:actor.id,enabled:message.enabled});break;
      case'gesture':broadcastFrom(room,actor,{type:'gesture',actorId:actor.id,gesture:message.gesture});break;
    }
  }
  wss.on('connection',(socket,request)=>{
    const connection:Connection={socket,lastChat:0,windowAt:now(),messages:0,alive:true};connections.set(socket,connection);
    socket.on('close',()=>{leave(connection,true);connections.delete(socket);});socket.on('error',()=>{});socket.on('pong',()=>{connection.alive=true;});
    const url=new URL(request.url??'/ws',`http://${request.headers.host??'localhost'}`),token=url.searchParams.get('token');
    if(token){const profile=store.authenticate(token,now());if(profile){connection.token=token;connection.profileId=profile.id;}else{socket.close(4003,'Invalid session');return;}}
    send(socket,{type:'ready',authenticated:!!connection.profileId});
    later(()=>{if(!connection.profileId)socket.close(4003,'Authentication timeout');},5000);
    socket.on('message',(bytes,isBinary)=>{
      if(isBinary){error(socket,'TEXT_ONLY','Send JSON text messages');return;}
      if(now()-connection.windowAt>1000){connection.windowAt=now();connection.messages=0;}
      if(++connection.messages>60){error(socket,'RATE_LIMIT','Too many messages');return;}
      try{handle(connection,JSON.parse(bytes.toString()));}catch(cause){
        if(cause instanceof APIError){error(socket,cause.code,cause.message);if(cause.status===401)socket.close(4003,'Session expired');}
        else if(cause instanceof z.ZodError||cause instanceof SyntaxError)error(socket,'VALIDATION','Invalid message shape or size');
        else error(socket,'ACTION_REJECTED',cause instanceof Error?cause.message:'Action rejected');
      }
    });
  });

  const heartbeat=setInterval(()=>{for(const connection of connections.values()){if(!connection.alive||!store.authenticate(connection.token,now())){connection.socket.terminate();continue;}connection.alive=false;connection.socket.ping();}},30000);

  const interval=setInterval(()=>{
    for(const room of rooms.values()){
      for(const actor of room.actors.values())if(actor.disconnectedAt&&now()-actor.disconnectedAt>60000)room.actors.delete(actor.id);
      if(['rooftop','lounge','after-dark'].includes(room.id)&&![...room.actors.values()].some(a=>a.profileId===room.ownerId&&a.socket))room.ownerId=[...room.actors.values()].find(a=>a.socket)?.profileId;
      const active=[...room.actors.values()].filter(a=>a.socket||store.profile(a.profileId)?.origin==='ai');
      room.episode.tick(now(),active.map(a=>a.id));
      // Agents collect only their own cards; no hidden answer is supplied to their model.
      for(const actor of active)if(store.profile(actor.profileId)?.origin==='ai'&&room.episode.elapsed(now())>=75&&room.episode.elapsed(now())<540){
        for(const id of room.episode.assignments.get(actor.id)??[]){try{room.episode.collect(actor.id,id,now());if(room.episode.elapsed(now())>=245)room.episode.share(actor.id,id,now());}catch{}}
        if(room.episode.phase(now())==='decision'&&room.episode.proposals.length&&!room.episode.votes.has(actor.id)){
          // Vote on public evidence only; ties use the first public proposal in v0.1.
          const proposal=room.episode.proposals.find(p=>[...room.episode.published].every(id=>cluePasses(id,p.symbols)))??room.episode.proposals[0];room.episode.votes.set(actor.id,proposal.id);
        }
      }
      if([...room.actors.values()].some(a=>a.socket))state(room);
    }
  },150);
  await new Promise<void>((resolvePromise,reject)=>{server.once('error',reject);server.listen(options.port??Number(process.env.PORT??8787),options.host??process.env.HOST??'127.0.0.1',()=>{server.off('error',reject);resolvePromise();});});
  const address=server.address();const port=typeof address==='object'&&address?address.port:8787;
  return{server,wss,store,rooms,cortex,port,url:`http://127.0.0.1:${port}`,close:async()=>{if(stopped)return;stopped=true;clearInterval(interval);clearInterval(heartbeat);for(const timer of timers)clearTimeout(timer);for(const connection of connections.values())connection.socket.terminate();await new Promise<void>(resolveClose=>wss.close(()=>resolveClose()));await new Promise<void>(resolveClose=>server.close(()=>resolveClose()));cortex.close();store.save();}};
}
