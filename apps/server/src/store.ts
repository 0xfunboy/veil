import {mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {appearanceSchema,type Appearance} from '@veil/shared';
export type Profile={id:string;displayName:string;appearance:Appearance;createdAt:number;inventory:string[];origin:'human'|'ai'};
export type Asset={id:string;name:string;credit:string;license:string;ownerId:string;format:'glb'|'vrm';bytes:number;triangles:number;nodes:number;createdAt:number};
export type Listing={id:string;name:string;assetId:string;ownerId:string;credit:string;license:string;createdAt:number;archived?:boolean};
export type FriendRequest={id:string;from:string;to:string;createdAt:number};
export type StoredRoom={id:string;title:string;template:'rooftop'|'lounge'|'after-dark';identityMode:'mystery'|'disclosed';ownerId:string};
export type Database={version:1;secret:string;profiles:Profile[];sessions:{hash:string;profileId:string;expiresAt:number}[];assets:Asset[];listings:Listing[];requests:FriendRequest[];friends:[string,string][];follows:[string,string][];rooms:StoredRoom[];blocks:[string,string][];reports:{id:string;reporterId:string;targetProfileId?:string;roomId:string;reason:string;messageId?:string;messageText?:string;createdAt:number}[]};
export const tokenHash=(token:string)=>createHash('sha256').update(token).digest('hex');
/** Atomic single-process persistence; this is deliberately not a multi-instance database. */
export class Store{
  data:Database;
  constructor(readonly file:string){
    mkdirSync(dirname(file),{recursive:true});
    try{this.data=JSON.parse(readFileSync(file,'utf8')) as Database;if(this.data.version!==1||!Array.isArray(this.data.profiles))throw new Error('Unsupported data format');}
    catch(error:any){if(error.code!=='ENOENT')throw error;this.data={version:1,secret:randomBytes(32).toString('hex'),profiles:[],sessions:[],assets:[],listings:[],requests:[],friends:[],follows:[],rooms:[],blocks:[],reports:[]};this.save();}
    this.data.blocks??=[];this.data.reports??=[];
  }
  save(){const temporary=`${this.file}.tmp`;writeFileSync(temporary,JSON.stringify(this.data),{mode:0o600});renameSync(temporary,this.file);}
  profile(id:string){return this.data.profiles.find(p=>p.id===id);}
  createProfile(displayName:string,appearance:unknown={},origin:'human'|'ai'='human'){
    const profile:Profile={id:randomUUID(),displayName,appearance:appearanceSchema.parse(appearance),createdAt:Date.now(),inventory:['avatar:aura','avatar:ember','avatar:nova','avatar:sage','avatar:onyx','avatar:lumen'],origin};
    this.data.profiles.push(profile);this.save();return profile;
  }
  issue(profileId:string,now=Date.now()){
    const token=randomBytes(32).toString('base64url');this.data.sessions=this.data.sessions.filter(s=>s.expiresAt>now);this.data.sessions.push({hash:tokenHash(token),profileId,expiresAt:now+30*86400000});this.save();return token;
  }
  authenticate(token:string|undefined,now=Date.now()){
    if(!token||token.length>200)return undefined;
    const session=this.data.sessions.find(s=>s.hash===tokenHash(token)&&s.expiresAt>now);
    const profile=session&&this.profile(session.profileId);return profile?.origin==='human'?profile:undefined;
  }
}
