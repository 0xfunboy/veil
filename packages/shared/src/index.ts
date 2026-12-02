import { z } from 'zod';
export const ROOM_BOUNDS = 8;
export const MAX_CHAT_LENGTH = 800;
export const AVATAR_IDS = ['aura','ember','nova','sage','onyx','lumen','imported'] as const;
export const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const appearanceSchema = z.object({
  avatarId:z.enum(AVATAR_IDS).default('aura'),color:hexColor.default('#78a89b'),accent:hexColor.default('#e6b566'),
  scale:z.number().finite().min(0.8).max(1.2).default(1),hat:z.enum(['none','halo','cap','beanie']).default('none'),
  hairColor:z.enum(['blonde','copper','auburn','chestnut','dark-brown','espresso','black']).default('chestnut'),
  hairStyle:z.enum(['wavy','legacy']).default('wavy'),skinTone:z.enum(['natural','warm','deep']).default('natural'),
  outfitStyle:z.enum(['original','crop']).default('original'),assetId:z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();
export type Appearance = z.infer<typeof appearanceSchema>;
export type Position = {x:number;z:number;yaw:number};
export type IdentityMode = 'mystery'|'disclosed';
export type RoomTemplate = 'rooftop'|'lounge'|'after-dark';
export type Participant = {id:string;displayName:string;appearance:Appearance & {modelUrl?:string;format?:'glb'|'vrm'};position:Position;roleId?:string;identity?:'human'|'ai';speaking?:boolean};
export const SYMBOLS = ['lantern','wave','comet','leaf','moon','note'] as const;
export const CLUES = [
  {id:'E1',roleId:'R1',title:'The curator',text:'Leaf appears before Note.'},
  {id:'E2',roleId:'R2',title:'The lighting designer',text:'Comet appears before Moon.'},
  {id:'E3',roleId:'R3',title:'The sound designer',text:'Lantern appears before Wave.'},
  {id:'E4',roleId:'R4',title:'The photographer',text:'Lantern and Leaf are not adjacent.'},
  {id:'E5',roleId:'R5',title:'The botanist',text:'Leaf and Note are not adjacent.'},
  {id:'E6',roleId:'R6',title:'The archivist',text:'Comet is exactly two positions after Lantern.'},
] as const;
export const positionSchema=z.object({x:z.number().finite().min(-8).max(8),z:z.number().finite().min(-8).max(8),yaw:z.number().finite().min(-Math.PI*4).max(Math.PI*4)}).strict();
const id=z.string().min(1).max(100);
export const clientMessageSchema=z.discriminatedUnion('type',[
  z.object({type:z.literal('auth'),token:z.string().min(20).max(200)}).strict(),
  z.object({type:z.literal('join'),roomId:id}).strict(),z.object({type:z.literal('leave')}).strict(),
  z.object({type:z.literal('move'),x:positionSchema.shape.x,z:positionSchema.shape.z,yaw:positionSchema.shape.yaw}).strict(),
  z.object({type:z.literal('chat'),text:z.string().trim().min(1).max(800)}).strict(),
  z.object({type:z.literal('appearance'),appearance:appearanceSchema}).strict(),
  z.object({type:z.literal('clue'),action:z.enum(['collect','share']),clueId:z.enum(['E1','E2','E3','E4','E5','E6'])}).strict(),
  z.object({type:z.literal('propose'),symbols:z.array(z.enum(SYMBOLS)).length(6)}).strict(),
  z.object({type:z.literal('vote'),proposalId:id}).strict(),
  z.object({type:z.literal('episode'),action:z.enum(['start','reset','reveal'])}).strict(),
  z.object({type:z.literal('signal'),targetId:id,payload:z.object({description:z.object({type:z.enum(['offer','answer']),sdp:z.string().max(18000)}).strict().optional(),candidate:z.object({candidate:z.string().max(2000),sdpMid:z.string().nullable().optional(),sdpMLineIndex:z.number().int().min(0).max(32).nullable().optional()}).strict().nullable().optional()}).strict()}).strict(),
  z.object({type:z.literal('voice'),enabled:z.boolean()}).strict(),z.object({type:z.literal('ping')}).strict(),
  z.object({type:z.literal('gesture'),gesture:z.enum(['wave','nod','dance'])}).strict(),
]);
export type ClientMessage=z.infer<typeof clientMessageSchema>;
export type ChatMessage={id:string;senderId:string;displayName:string;text:string;timestamp:number};
export const mixedRoomNotice='A mixed-character game: some characters may be AI controlled. Origin is hidden in mystery rooms. Fictional roles and goals are part of play.';
