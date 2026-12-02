import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {mkdirSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import type {Asset,Store} from './store.js';

export const MAX_ASSET_BYTES=30*1024*1024;
const allowedExtensions=new Set(['VRM','VRMC_vrm','VRMC_springBone','VRMC_materials_mtoon','VRMC_node_constraint','VRMC_materials_hdr_emissiveMultiplier','KHR_materials_unlit','KHR_materials_pbrSpecularGlossiness','KHR_materials_emissive_strength','KHR_materials_clearcoat','KHR_materials_transmission','KHR_materials_ior','KHR_materials_specular','KHR_materials_sheen','KHR_materials_volume','KHR_materials_iridescence','KHR_materials_anisotropy','KHR_texture_transform','KHR_mesh_quantization','EXT_texture_webp']);

function dimensions(bytes:Buffer):[number,number]{
  if(bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return[bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
  if(bytes.length>=28&&bytes.subarray(0,12).equals(Buffer.from('ab4b5458203230bb0d0a1a0a','hex')))return[bytes.readUInt32LE(20),bytes.readUInt32LE(24)];
  if(bytes.length>=30&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'){
    const type=bytes.toString('ascii',12,16);
    if(type==='VP8X')return[1+bytes.readUIntLE(24,3),1+bytes.readUIntLE(27,3)];
    if(type==='VP8L'&&bytes[20]===0x2f){const bits=bytes.readUInt32LE(21);return[(bits&0x3fff)+1,((bits>>>14)&0x3fff)+1];}
    if(type==='VP8 '&&bytes.length>=30)return[bytes.readUInt16LE(26)&0x3fff,bytes.readUInt16LE(28)&0x3fff];
  }
  if(bytes.length>=4&&bytes[0]===0xff&&bytes[1]===0xd8){
    let offset=2;
    while(offset+4<bytes.length){
      if(bytes[offset]!==0xff){offset++;continue;}
      const marker=bytes[offset+1];if(marker===0xd9||marker===0xda)break;
      if(marker===0xd8||marker===0x01||(marker>=0xd0&&marker<=0xd7)){offset+=2;continue;}
      const length=bytes.readUInt16BE(offset+2);if(length<2||offset+2+length>bytes.length)break;
      if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&length>=7)return[bytes.readUInt16BE(offset+7),bytes.readUInt16BE(offset+5)];
      offset+=length+2;
    }
  }
  throw new Error('Embedded images must be valid PNG, JPEG, WebP or KTX2');
}

export function inspectGLB(bytes:Buffer){
  if(bytes.length<20||bytes.length>MAX_ASSET_BYTES)throw new Error('Avatar must be a GLB or VRM of at most 30 MB');
  if(bytes.readUInt32LE(0)!==0x46546c67||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)throw new Error('Invalid GLB 2.0 header');
  let offset=12;let document:any;let binary:Buffer=Buffer.alloc(0);let chunks=0;
  while(offset<bytes.length){
    if(offset+8>bytes.length)throw new Error('Truncated GLB chunk');
    const length=bytes.readUInt32LE(offset),type=bytes.readUInt32LE(offset+4);offset+=8;
    if(length%4||offset+length>bytes.length)throw new Error('Invalid GLB chunk bounds');
    if(type===0x4e4f534a){if(document||chunks!==0||length>8*1024*1024)throw new Error('Invalid JSON chunk');document=JSON.parse(bytes.toString('utf8',offset,offset+length).replace(/\0+$/g,''));}
    else if(type===0x004e4942){if(binary.length)throw new Error('Multiple binary chunks');binary=bytes.subarray(offset,offset+length);}
    else throw new Error('Unsupported GLB chunk');
    offset+=length;chunks++;
  }
  if(!document||document.asset?.version!=='2.0')throw new Error('Unsupported glTF version');
  const pending=[{value:document,depth:0}];let entries=0;
  while(pending.length){
    const {value,depth}=pending.pop()!;if(depth>48||++entries>150000)throw new Error('Avatar JSON complexity exceeds budget');
    if(!value||typeof value!=='object')continue;
    for(const [key,child] of Object.entries(value)){
      if(key==='__proto__'||key==='constructor'||key==='prototype')throw new Error('Unsafe metadata key');
      if(key==='uri'&&(typeof child!=='string'||!/^data:(image\/(png|jpeg|webp|ktx2)|application\/octet-stream);base64,[A-Za-z0-9+/=]+$/.test(child)))throw new Error('External URLs and file paths are not allowed in avatars');
      if(child&&typeof child==='object')pending.push({value:child,depth:depth+1});
    }
  }
  for(const extension of document.extensionsUsed??[])if(!allowedExtensions.has(extension))throw new Error(`Unsupported extension: ${String(extension).slice(0,64)}`);
  const nodes=document.nodes??[],meshes=document.meshes??[],views=document.bufferViews??[],accessors=document.accessors??[];
  if(!Array.isArray(nodes)||nodes.length>512||meshes.length>64||accessors.length>2048||views.length>4096)throw new Error('Avatar node or accessor budget exceeded');
  const visiting=new Set<number>(),visited=new Set<number>();
  const visit=(index:number)=>{if(!Number.isInteger(index)||index<0||index>=nodes.length)throw new Error('Invalid node reference');if(visiting.has(index))throw new Error('Cyclic node hierarchy');if(visited.has(index))return;visiting.add(index);for(const child of nodes[index].children??[])visit(child);visiting.delete(index);visited.add(index);};
  nodes.forEach((_:unknown,index:number)=>visit(index));
  const buffers=(document.buffers??[]).map((b:any,i:number)=>{
    const value=b.uri?Buffer.from(b.uri.split(',')[1],'base64'):i===0?binary:Buffer.alloc(0);
    if(!Number.isInteger(b.byteLength)||b.byteLength<0||b.byteLength>value.length)throw new Error('Invalid buffer length');return value;
  });
  if(buffers.length>8)throw new Error('Too many buffers');
  for(const view of views){const source=buffers[view.buffer];if(!source||!Number.isInteger(view.byteLength)||view.byteLength<0||!Number.isInteger(view.byteOffset??0)||(view.byteOffset??0)<0||(view.byteOffset??0)+view.byteLength>source.length)throw new Error('Buffer view exceeds asset bounds');}
  let accessorBytes=0;
  const widths:Record<string,number>={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16};
  const components:Record<string,number>={'5120':1,'5121':1,'5122':2,'5123':2,'5125':4,'5126':4};
  for(const accessor of accessors){
    if(!Number.isInteger(accessor.count)||accessor.count<0||accessor.count>2000000||!widths[accessor.type]||!components[accessor.componentType])throw new Error('Invalid accessor');
    accessorBytes+=accessor.count*widths[accessor.type]*components[accessor.componentType];
    if(accessor.bufferView!==undefined){const view=views[accessor.bufferView];const element=widths[accessor.type]*components[accessor.componentType],stride=view?.byteStride??element,last=(accessor.byteOffset??0)+Math.max(0,accessor.count-1)*stride+(accessor.count?element:0);if(!view||!Number.isInteger(accessor.byteOffset??0)||(accessor.byteOffset??0)<0||stride<element||last>view.byteLength)throw new Error('Accessor exceeds buffer view');}
  }
  if(accessorBytes>160*1024*1024)throw new Error('Decoded geometry exceeds 160 MB');
  let triangles=0,primitives=0;
  for(const mesh of meshes)for(const primitive of mesh.primitives??[]){
    primitives++;const accessor=accessors[primitive.indices??primitive.attributes?.POSITION];
    if(!accessor)throw new Error('Invalid primitive accessor');
    if((primitive.mode??4)!==4)throw new Error('Avatar geometry must use triangle primitives');
    triangles+=accessor.count/3;
  }
  if(!primitives||primitives>128||triangles>300000)throw new Error('Avatar must have 1–128 primitives and at most 300,000 triangles');
  let instancedTriangles=0;for(const node of nodes)if(node.mesh!==undefined){const mesh=meshes[node.mesh];if(!mesh)throw new Error('Invalid mesh reference');for(const primitive of mesh.primitives??[]){const accessor=accessors[primitive.indices??primitive.attributes?.POSITION];instancedTriangles+=accessor.count/3;}}
  if(instancedTriangles>300000)throw new Error('Instanced geometry exceeds the triangle budget');
  for(const skin of document.skins??[])if(!Array.isArray(skin.joints)||skin.joints.length>256)throw new Error('Skeleton exceeds 256 joints');
  const images=document.images??[];if(images.length>24)throw new Error('Avatar exceeds 24 images');let pixels=0;
  for(const image of images){
    const view=views[image.bufferView];
    const data=image.uri?Buffer.from(image.uri.split(',')[1],'base64'):view?buffers[view.buffer].subarray(view.byteOffset??0,(view.byteOffset??0)+view.byteLength):undefined;
    if(!data)throw new Error('Invalid image storage');const [w,h]=dimensions(data);if(!w||!h||w>4096||h>4096)throw new Error('Texture dimensions must be at most 4096 x 4096');pixels+=w*h;
  }
  if(pixels>64*1024*1024)throw new Error('Total decoded texture budget exceeded');
  const format=document.extensions?.VRMC_vrm||document.extensions?.VRM?'vrm':'glb';
  return {format:format as 'glb'|'vrm',triangles:Math.ceil(triangles),nodes:nodes.length};
}

export function saveAsset(store:Store,directory:string,ownerId:string,bytes:Buffer,metadata:{name:string;credit:string;license:string}){
  const info=inspectGLB(bytes),id=createHash('sha256').update(bytes).digest('hex');
  let asset=store.data.assets.find(a=>a.id===id);
  if(!asset){asset={id,...info,...metadata,ownerId,bytes:bytes.length,createdAt:Date.now()};mkdirSync(directory,{recursive:true});const file=join(directory,`${id}.glb`);writeFileSync(`${file}.tmp`,bytes,{mode:0o600});renameSync(`${file}.tmp`,file);store.data.assets.push(asset);}
  const profile=store.profile(ownerId)!;if(!profile.inventory.includes(`asset:${id}`))profile.inventory.push(`asset:${id}`);store.save();return asset;
}
export function assetSignature(store:Store,id:string){return createHmac('sha256',store.data.secret).update(`asset:${id}`).digest('hex');}
export function assetURL(store:Store,id:string){return `/api/assets/${id}?sig=${assetSignature(store,id)}`;}
export function verifyAssetSignature(store:Store,id:string,signature:string){if(!/^[a-f0-9]{64}$/.test(signature))return false;return timingSafeEqual(Buffer.from(assetSignature(store,id),'hex'),Buffer.from(signature,'hex'));}
export function publicAsset(store:Store,asset:Asset){return {id:asset.id,name:asset.name,credit:asset.credit,license:asset.license,format:asset.format,bytes:asset.bytes,triangles:asset.triangles,nodes:asset.nodes,modelUrl:assetURL(store,asset.id)};}
