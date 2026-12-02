import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {WebSocket} from 'ws';
import {createVeilServer} from '../src/server.js';
import {inspectGLB} from '../src/assets.js';
import {Episode,cluePasses} from '../src/episode.js';
import {CLUES,SYMBOLS} from '@veil/shared';

const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
class Client{
  ws:WebSocket;events:any[]=[];
  constructor(url:string,token:string){this.ws=new WebSocket(url.replace('http:','ws:')+`/ws?token=${encodeURIComponent(token)}`);this.ws.on('message',b=>this.events.push(JSON.parse(b.toString())));}
  async open(){if(this.ws.readyState!==WebSocket.OPEN)await new Promise<void>((resolve,reject)=>{this.ws.once('open',()=>resolve());this.ws.once('error',reject);});return this;}
  send(message:unknown){this.ws.send(JSON.stringify(message));}
  async next(type:string,predicate:(event:any)=>boolean=()=>true,after=0){const end=Date.now()+4000;while(Date.now()<end){const found=this.events.slice(after).find(e=>e.type===type&&predicate(e));if(found)return found;await pause(10);}throw new Error(`Timed out waiting for ${type}; recent=${JSON.stringify(this.events.slice(-3))}`);}
  close(){this.ws.terminate();}
}
async function request(url:string,path:string,token?:string,body?:unknown,method=body?'POST':'GET'){
  const response=await fetch(url+path,{method,headers:{...(token?{Authorization:`Bearer ${token}`} :{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return {status:response.status,body:await response.json() as any};
}
function glb(document:any,binary=Buffer.alloc(36)){
  const json=Buffer.from(JSON.stringify(document));const padded=Buffer.alloc(Math.ceil(json.length/4)*4,0x20);json.copy(padded);
  const bin=Buffer.alloc(Math.ceil(binary.length/4)*4);binary.copy(bin);
  const result=Buffer.alloc(12+8+padded.length+8+bin.length);result.writeUInt32LE(0x46546c67,0);result.writeUInt32LE(2,4);result.writeUInt32LE(result.length,8);
  result.writeUInt32LE(padded.length,12);result.writeUInt32LE(0x4e4f534a,16);padded.copy(result,20);const b=20+padded.length;result.writeUInt32LE(bin.length,b);result.writeUInt32LE(0x004e4942,b+4);bin.copy(result,b+8);return result;
}
const triangleDocument=()=>({asset:{version:'2.0'},buffers:[{byteLength:36}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3'}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],scenes:[{nodes:[0]}],scene:0});

test('actual clients: authentication, isolated rooms, mystery projection, permissions, friends and restart persistence',async()=>{
  const dataDir=await mkdtemp(join(tmpdir(),'veil-server-'));let clock=Date.now();
  let app=await createVeilServer({dataDir,port:0,clock:()=>clock,enableAgents:false});const clients:Client[]=[];
  try{
    assert.equal((await request(app.url,'/api/bootstrap')).status,401);
    const alice=(await request(app.url,'/api/session',undefined,{displayName:'Alice'})).body;
    const bob=(await request(app.url,'/api/session',undefined,{displayName:'Bob'})).body;
    const eve=(await request(app.url,'/api/session',undefined,{displayName:'Eve'})).body;
    const a=await new Client(app.url,alice.token).open(),b=await new Client(app.url,bob.token).open();clients.push(a,b);
    a.send({type:'join',roomId:'rooftop'});const as=await a.next('snapshot');b.send({type:'join',roomId:'rooftop'});const bs=await b.next('snapshot');
    assert(as.room.canManage);assert.equal(bs.room.canManage,false);
    for(const participant of bs.participants){assert(!('identity'in participant));assert(!('profileId'in participant));assert(!('origin'in participant));assert(!('isBot'in participant));}
    assert(!JSON.stringify(bs).includes(alice.profile.id));assert(!JSON.stringify(bs).includes(bob.profile.id));
    assert(!bs.participants.some((p:any)=>p.displayName==='Mara'||p.displayName==='Niko'||p.displayName==='Alice'));
    for(const target of bs.participants){
      const blocked=await request(app.url,'/api/social/request',bob.token,{targetId:target.id});assert.equal(blocked.status,409);assert.equal(blocked.body.error,'CONNECTIONS_AFTER_REVEAL');
      const memory=await request(app.url,`/api/memory?roomId=rooftop&characterId=${target.id}`,bob.token);assert.equal(memory.status,409);
    }
    a.send({type:'chat',text:'Hello from this room <script>alert(1)</script>'});const delivered=await b.next('chat');assert.equal(delivered.message.senderId,as.selfId);assert.match(delivered.message.text,/<script>/); // Text data, never HTML.
    const before=b.events.length;b.send({type:'episode',action:'start'});assert.equal((await b.next('error',e=>e.code==='HOST_ONLY',before)).code,'HOST_ONLY');
    a.send({type:'episode',action:'start'});const privateCard=await a.next('private');assert(privateCard.private.clues.length);
    const marker=a.events.length;a.send({type:'move',x:999,z:0,yaw:0});await a.next('error',e=>e.code==='VALIDATION',marker);
    const signalMarker=a.events.length;a.send({type:'signal',targetId:bs.selfId,payload:{description:{type:'offer',sdp:'mock'}}});await a.next('error',e=>e.code==='VOICE_AFTER_REVEAL',signalMarker);
    const p=a.events.length;a.send({type:'join',roomId:'lounge'});const al=await a.next('snapshot',e=>e.room.id==='lounge',p);
    const outside=b.events.length;clock+=1000;a.send({type:'chat',text:'Lounge only'});await a.next('chat',e=>e.message.text==='Lounge only');await pause(100);assert(!b.events.slice(outside).some(e=>e.type==='chat'&&e.message.text==='Lounge only'));
    const bmark=b.events.length;b.send({type:'join',roomId:'lounge'});const bl=await b.next('snapshot',e=>e.room.id==='lounge',bmark);
    assert(bl.participants.some((p:any)=>p.identity==='ai'));
    const invite=await request(app.url,'/api/social/request',alice.token,{targetId:bl.selfId});assert.equal(invite.status,200);
    const socialBob=await request(app.url,'/api/social',bob.token);const requestId=socialBob.body.incoming[0].id;
    assert.equal((await request(app.url,'/api/social/accept',eve.token,{requestId})).status,403);
    assert.equal((await request(app.url,'/api/social/accept',bob.token,{requestId})).status,200);
    assert.equal((await request(app.url,'/api/social',alice.token)).body.friends.length,1);
    const npc=bl.participants.find((p:any)=>p.identity==='ai');assert.equal((await request(app.url,'/api/social/follow',bob.token,{targetId:npc.id})).status,200);
    const sig=b.events.length;a.send({type:'signal',targetId:bl.selfId,payload:{description:{type:'offer',sdp:'bounded test'}}});const forwarded=await b.next('signal',()=>true,sig);assert.equal(forwarded.fromId,al.selfId);
    const reconnect=await new Client(app.url,alice.token).open();clients.push(reconnect);reconnect.send({type:'join',roomId:'lounge'});const restored=await reconnect.next('snapshot');assert.equal(restored.selfId,al.selfId);assert(restored.participants.some((p:any)=>p.id===restored.selfId));
    for(const client of clients)client.close();await pause(20);await app.close();
    const disk=await readFile(join(dataDir,'veil.json'),'utf8');assert(!disk.includes(alice.token));assert(!disk.includes(bob.token));
    app=await createVeilServer({dataDir,port:0,clock:()=>clock,enableAgents:false});assert.equal((await request(app.url,'/api/social',alice.token)).body.friends[0].displayName,'Bob');
    clock+=31*86400000;assert.equal((await request(app.url,'/api/bootstrap',alice.token)).status,401);
  }finally{for(const c of clients)c.close();await app.close();await rm(dataDir,{recursive:true,force:true});}
});

test('avatars: reject external resources and oversized geometry; enforce ownership, signed URLs and free claims',async()=>{
  const valid=glb(triangleDocument());assert.equal(inspectGLB(valid).triangles,1);
  const external=triangleDocument() as any;external.images=[{uri:'https://attacker.invalid/texture.png'}];assert.throws(()=>inspectGLB(glb(external)),/External/);
  const oversized=triangleDocument();oversized.accessors[0].count=3000000;assert.throws(()=>inspectGLB(glb(oversized)),/accessor/);
  const compressed=triangleDocument() as any;compressed.extensionsUsed=['KHR_draco_mesh_compression'];assert.throws(()=>inspectGLB(glb(compressed)),/Unsupported extension/);
  const dataDir=await mkdtemp(join(tmpdir(),'veil-assets-')),app=await createVeilServer({dataDir,port:0,enableAgents:false});
  try{
    const a=(await request(app.url,'/api/session',undefined,{displayName:'Creator'})).body,b=(await request(app.url,'/api/session',undefined,{displayName:'Guest'})).body;
    const form=new FormData();form.set('file',new Blob([valid],{type:'model/gltf-binary'}),'triangle.glb');form.set('name','Test geometry');form.set('credit','Test suite');form.set('license','CC0');
    const upload=await fetch(app.url+'/api/assets/upload',{method:'POST',headers:{Authorization:`Bearer ${a.token}`},body:form});assert.equal(upload.status,201);const {asset}=await upload.json() as any;
    assert(!('ownerId'in asset));assert.equal((await fetch(app.url+asset.modelUrl)).status,200);assert.equal((await fetch(app.url+`/api/assets/${asset.id}`)).status,403);
    assert.equal((await request(app.url,'/api/profile',b.token,{appearance:{avatarId:'imported',assetId:asset.id}},'PATCH')).status,403);
    assert.equal((await request(app.url,'/api/catalog/list',b.token,{assetId:asset.id,name:'Stolen'})).status,403);
    const listing=(await request(app.url,'/api/catalog/list',a.token,{assetId:asset.id,name:'Shared triangle'})).body.listing;assert(listing.id);
    assert.equal((await request(app.url,'/api/catalog/claim',b.token,{itemId:listing.id})).status,200);
    assert.equal((await request(app.url,'/api/profile',b.token,{appearance:{avatarId:'imported',assetId:asset.id}},'PATCH')).status,200);
    assert.equal((await request(app.url,`/api/catalog/listings/${encodeURIComponent(listing.id)}`,b.token,undefined,'DELETE')).status,403);
    assert.equal((await request(app.url,`/api/catalog/listings/${encodeURIComponent(listing.id)}`,a.token,undefined,'DELETE')).status,200);
  }finally{await app.close();await rm(dataDir,{recursive:true,force:true});}
});

test('episode is deterministic, source-independent and resolves only after the final phase',()=>{
  const permutations=(list:string[]):string[][]=>list.length?list.flatMap((x,i)=>permutations(list.filter((_,j)=>i!==j)).map(rest=>[x,...rest])):[[]];
  const solutions=permutations([...SYMBOLS]).filter(symbols=>CLUES.every(c=>cluePasses(c.id,symbols)));assert.deepEqual(solutions,[[...SYMBOLS]]);
  const episode=new Episode();episode.start(['a','b','c','d','e','f'],1000);assert.equal(episode.phase(61000),'exploration');
  const owner=[...episode.assignments].find(([,ids])=>ids.includes('E1'))![0];assert.throws(()=>episode.collect(owner==='a'?'b':'a','E1',62000),/another role/);
  for(const [actor,ids] of episode.assignments)for(const id of ids){episode.collect(actor,id,62000);episode.share(actor,id,62000);}
  assert.throws(()=>episode.propose('a',[...SYMBOLS],1000),/assembly/);
  const proposal=episode.propose('a',[...SYMBOLS],361000);for(const actor of ['a','b','c','d'])episode.vote(actor,proposal.id,481000);
  episode.tick(540999,['a','b','c','d','e','f']);assert.equal(episode.result,null);episode.tick(541000,['a','b','c','d','e','f']);const outcome=episode.public(541000).result;assert.equal(outcome?.success,true);assert.equal(outcome?.teamScore,60);
  assert.equal(episode.phase(601000),'complete');assert.throws(()=>episode.share(owner,'E1',601000),/phase/);
});

test('local Cortex reply uses the public chat shape and memory API is self-scoped',async()=>{
  const dataDir=await mkdtemp(join(tmpdir(),'veil-memory-')),app=await createVeilServer({dataDir,port:0,cortexOptions:{llm:null,embedding:null}});const clients:Client[]=[];
  try{
    const a=(await request(app.url,'/api/session',undefined,{displayName:'Ari'})).body,b=(await request(app.url,'/api/session',undefined,{displayName:'Bea'})).body;
    const ca=await new Client(app.url,a.token).open(),cb=await new Client(app.url,b.token).open();clients.push(ca,cb);ca.send({type:'join',roomId:'lounge'});const joined=await ca.next('snapshot');cb.send({type:'join',roomId:'lounge'});await cb.next('snapshot');
    ca.send({type:'chat',text:'Remember that my favorite color is teal.'});const reply=await ca.next('chat',e=>e.message.senderId!==joined.selfId);assert(reply.message.text);assert.deepEqual(Object.keys(reply.message).sort(),['displayName','id','senderId','text','timestamp']);
    const own=await request(app.url,`/api/memory?roomId=lounge&characterId=${reply.message.senderId}`,a.token);assert.equal(own.status,200);assert(own.body.memory.messages.some((m:any)=>m.text.includes('teal')));
    const other=await request(app.url,`/api/memory?roomId=lounge&characterId=${reply.message.senderId}&actorId=${a.profile.id}`,b.token);assert.equal(other.status,200);assert(!JSON.stringify(other.body).includes('teal'));
  }finally{for(const c of clients)c.close();await app.close();await rm(dataDir,{recursive:true,force:true});}
});

test('blocking filters later room traffic and signaling; reports remain private and mystery blocks avoid source oracles',async()=>{
  const dataDir=await mkdtemp(join(tmpdir(),'veil-safety-')),app=await createVeilServer({dataDir,port:0,enableAgents:false});const clients:Client[]=[];
  try{
    const a=(await request(app.url,'/api/session',undefined,{displayName:'Ari'})).body,b=(await request(app.url,'/api/session',undefined,{displayName:'Bea'})).body;
    const ca=await new Client(app.url,a.token).open(),cb=await new Client(app.url,b.token).open();clients.push(ca,cb);ca.send({type:'join',roomId:'lounge'});const sa=await ca.next('snapshot');cb.send({type:'join',roomId:'lounge'});const sb=await cb.next('snapshot');
    const report=await request(app.url,'/api/safety/report',a.token,{targetId:sb.selfId,reason:'Testing the reporting workflow'});assert.equal(report.status,201);assert(report.body.reportId);assert(!JSON.stringify(report.body).includes(b.profile.id));
    const marked=ca.events.length;const blocked=await request(app.url,'/api/safety/block',a.token,{targetId:sb.selfId});assert.equal(blocked.body.scope,'account');
    const filtered=await ca.next('state',e=>!e.participants.some((p:any)=>p.id===sb.selfId),marked);assert(filtered);
    const chatMark=ca.events.length;cb.send({type:'chat',text:'Ari should not receive this'});await cb.next('chat',e=>e.message.text==='Ari should not receive this');await pause(100);assert(!ca.events.slice(chatMark).some(e=>e.type==='chat'));
    const signalMark=cb.events.length;cb.send({type:'signal',targetId:sa.selfId,payload:{description:{type:'offer',sdp:'blocked'}}});await cb.next('error',e=>e.code==='PEER_UNAVAILABLE',signalMark);
    assert.equal((await request(app.url,'/api/social/request',b.token,{targetId:sa.selfId})).body.error,'BLOCKED');
    const next=ca.events.length;ca.send({type:'join',roomId:'rooftop'});const mystery=await ca.next('snapshot',e=>e.room.id==='rooftop',next);const target=mystery.participants.find((p:any)=>p.id!==mystery.selfId);
    const masked=await request(app.url,'/api/safety/block',a.token,{targetId:target.id});assert.equal(masked.body.scope,'room');assert(!('identity'in masked.body));
    assert.equal(app.store.data.reports.length,1);
    for(const c of clients)c.close();await app.close();
    const restarted=await createVeilServer({dataDir,port:0,enableAgents:false});
    try{
      assert.equal(restarted.store.data.reports.length,1);
      assert.equal(restarted.store.data.reports[0].id,report.body.reportId);
      assert.equal(restarted.store.data.reports[0].reason,'Testing the reporting workflow');
      assert(restarted.store.data.blocks.some(([from,to])=>from===a.profile.id&&to===b.profile.id));
    }finally{await restarted.close();}
  }finally{for(const c of clients)c.close();await app.close();await rm(dataDir,{recursive:true,force:true});}
});
