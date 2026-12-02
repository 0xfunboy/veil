import {createHash,randomUUID,randomInt} from 'node:crypto';
import {CLUES,SYMBOLS} from '@veil/shared';
export const PHASES=['briefing','exploration','discussion','assembly','decision','result'] as const;
const phaseEnds=[60,240,360,480,540,600];
export function validSymbols(symbols:string[]){return symbols.length===6&&new Set(symbols).size===6&&symbols.every(s=>(SYMBOLS as readonly string[]).includes(s));}
export function cluePasses(id:string,symbols:readonly string[]){const p=(s:string)=>symbols.indexOf(s);return ({E1:p('leaf')<p('note'),E2:p('comet')<p('moon'),E3:p('lantern')<p('wave'),E4:Math.abs(p('lantern')-p('leaf'))!==1,E5:Math.abs(p('leaf')-p('note'))!==1,E6:p('comet')-p('lantern')===2} as Record<string,boolean>)[id]??false;}
export class Episode{
  id=randomUUID();startedAt:number|null=null;revealed=false;
  assignments=new Map<string,string[]>();collected=new Set<string>();published=new Set<string>();
  proposals:{id:string;symbols:string[];authorId:string}[]=[];votes=new Map<string,string>();
  result:{success:boolean;symbols:string[]|null;teamScore:number;selectedProposalId:string|null}|null=null;
  constructor(readonly durationMs=600000){}
  start(actorIds:string[],now:number){
    if(this.startedAt!==null)throw new Error('Episode already started');if(!actorIds.length)throw new Error('No participants');this.startedAt=now;
    const shuffled=[...actorIds];for(let i=shuffled.length-1;i>0;i--){const j=randomInt(i+1);[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}
    CLUES.forEach((clue,i)=>{const actor=shuffled[i%shuffled.length];this.assignments.set(actor,[...(this.assignments.get(actor)??[]),clue.id]);});
  }
  elapsed(now:number){return this.startedAt===null?0:Math.max(0,(now-this.startedAt)/this.durationMs*600);}
  phase(now:number):string{if(this.startedAt===null)return'lobby';const t=this.elapsed(now);return t>=600?'complete':PHASES[phaseEnds.findIndex(end=>t<end)];}
  tick(now:number,activeIds:string[]){
    const elapsed=this.elapsed(now);if(elapsed>=360)this.collected.forEach(id=>this.published.add(id));
    if(elapsed>=540&&!this.result){
      const eligible=new Set([...activeIds,...this.votes.keys()]);
      const counts=this.proposals.map(p=>({...p,votes:[...this.votes.values()].filter(id=>id===p.id).length}));
      const tie=(id:string)=>createHash('sha256').update(this.id+id).digest('hex');counts.sort((a,b)=>b.votes-a.votes||tie(a.id).localeCompare(tie(b.id)));
      const winner=counts[0]?.votes?counts[0]:undefined;const success=!!winner&&CLUES.every(c=>cluePasses(c.id,winner.symbols));
      this.result={success,symbols:winner?.symbols??null,selectedProposalId:winner?.id??null,teamScore:(success?40:0)+(this.published.size===6?10:0)+(winner&&winner.votes>=Math.ceil(eligible.size*2/3)?10:0)};
    }
  }
  collect(actorId:string,clueId:string,now:number){if(this.startedAt===null||this.elapsed(now)<60||this.elapsed(now)>=540)throw new Error('Clues are not available in this phase');if(!(this.assignments.get(actorId)??[]).includes(clueId)&&this.elapsed(now)<210)throw new Error('This clue belongs to another role until recovery opens');this.collected.add(clueId);}
  share(actorId:string,clueId:string,now:number){if(this.startedAt===null||this.elapsed(now)<60||this.elapsed(now)>=540)throw new Error('Clues are not available in this phase');if(!this.collected.has(clueId))throw new Error('Collect this clue first');if(!(this.assignments.get(actorId)??[]).includes(clueId)&&this.elapsed(now)<210)throw new Error('This clue belongs to another role');this.published.add(clueId);}
  propose(actorId:string,symbols:string[],now:number){
    if(this.phase(now)!=='assembly')throw new Error('Proposals open during assembly');if(!validSymbols(symbols))throw new Error('Use each symbol exactly once');
    const duplicate=this.proposals.find(p=>p.symbols.join('|')===symbols.join('|'));if(duplicate)return duplicate;
    if(this.proposals.filter(p=>p.authorId===actorId).length>=2)throw new Error('Two proposals per seat');const proposal={id:randomUUID(),symbols,authorId:actorId};this.proposals.push(proposal);return proposal;
  }
  vote(actorId:string,proposalId:string,now:number){if(this.phase(now)!=='decision')throw new Error('Voting opens during decision');if(!this.proposals.some(p=>p.id===proposalId))throw new Error('Unknown proposal');this.votes.set(actorId,proposalId);}
  public(now:number){return{id:this.id,title:'Blackout at the rooftop',phase:this.phase(now),elapsedSeconds:Math.floor(this.elapsed(now)),durationSeconds:600,startedAt:this.startedAt,phaseEnds,clues:CLUES.filter(c=>this.published.has(c.id)),proposals:this.proposals,voteCount:this.votes.size,result:this.result,revealed:this.revealed};}
  private(actorId:string){return{clues:CLUES.filter(c=>(this.assignments.get(actorId)??[]).includes(c.id)),collected:[...this.collected].filter(c=>(this.assignments.get(actorId)??[]).includes(c))};}
}
