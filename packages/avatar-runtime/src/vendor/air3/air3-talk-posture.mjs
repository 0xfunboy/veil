import * as THREE from 'three';
import { ACCAD_MOTION } from './motion/accad-female1.mjs';

const RAD = Math.PI / 180;
const angle = vector => Math.atan2(vector.z, vector.y);
const softLimit = (value, reference, range) => reference + range * Math.tanh((value-reference)/range);

/** Preserve the captured conversation gestures while keeping the same upright
 * sagittal alignment as the recorded walk. This is an additive pitch layer,
 * not a replacement talk animation. Local arm/hand tracks and body dimensions
 * are untouched. Navigation supplies its upper-body blend so walking bypasses
 * the layer, including speech that arrives while the presenter is travelling.
 */
export class Air3TalkPosture {
  constructor(root, bones, forward, { enabled = true } = {}) {
    this.root=root; this.bones=bones; this.enabled=enabled;
    this.pelvis=bones.get('pelvis'); this.spine=bones.get('spine_01');
    this.neck=bones.get('neck_01'); this.head=bones.get('head');
    this.forward=forward.clone(); this.inverse=new THREE.Matrix4();
    this.pointA=new THREE.Vector3();this.pointB=new THREE.Vector3();this.direction=new THREE.Vector3();
    this.rootRotation=new THREE.Quaternion();this.parentRotation=new THREE.Quaternion();
    this.rotation=new THREE.Quaternion();this.localDelta=new THREE.Quaternion();this.right=new THREE.Vector3();
    this.rows=[this.spine,this.neck,this.head].filter(Boolean).map(node=>({node,base:new THREE.Quaternion()}));
    this.ready=!!this.pelvis&&this.rows.length===3;this.applied=false;this.weight=0;
    this.reference=this.ready?this.calibrateWalkingReference():{torso:0,neck:0,face:0};
    this.before={...this.reference};this.after={...this.reference};
  }

  localPoint(node,out){return node.getWorldPosition(out).applyMatrix4(this.inverse);}
  measure(){
    this.root.updateWorldMatrix(true,true);this.inverse.copy(this.root.matrixWorld).invert();
    const torso=angle(this.localPoint(this.neck,this.pointA).sub(this.localPoint(this.pelvis,this.pointB)));
    const neck=angle(this.localPoint(this.head,this.pointA).sub(this.localPoint(this.neck,this.pointB)));
    this.head.getWorldQuaternion(this.rotation);this.direction.copy(this.forward).applyQuaternion(this.rotation).transformDirection(this.inverse);
    const face=Math.atan2(-this.direction.y,Math.hypot(this.direction.x,this.direction.z));
    return {torso,neck,face};
  }

  calibrateWalkingReference(){
    const saved=[...this.bones.values()].map(node=>({node,position:node.position.clone(),quaternion:node.quaternion.clone(),scale:node.scale.clone()}));
    const clip=ACCAD_MOTION.clips.walk, total={torso:0,neck:0,face:0};let samples=0;
    for(let frame=0;frame<clip.pelvis.length-1;frame++){
      for(const [name,rest] of Object.entries(ACCAD_MOTION.rest)){
        const node=this.bones.get(name);if(!node)continue;
        node.position.fromArray(rest.position);node.quaternion.fromArray(rest.quaternion);node.scale.fromArray(rest.scale);
      }
      ACCAD_MOTION.bones.forEach((name,index)=>this.bones.get(name)?.quaternion.fromArray(clip.quaternions[index][frame]));
      const pose=this.measure();for(const key of Object.keys(total))total[key]+=pose[key];samples++;
    }
    for(const row of saved){row.node.position.copy(row.position);row.node.quaternion.copy(row.quaternion);row.node.scale.copy(row.scale);}
    this.root.updateWorldMatrix(true,true);
    return Object.fromEntries(Object.entries(total).map(([key,value])=>[key,value/samples]));
  }

  restore(){
    if(!this.applied)return;
    for(const row of this.rows)row.node.quaternion.copy(row.base);
    this.applied=false;
  }

  pitch(node,radians){
    if(Math.abs(radians)<1e-9)return;
    this.root.getWorldQuaternion(this.rootRotation);this.right.set(1,0,0).applyQuaternion(this.rootRotation);
    node.parent.getWorldQuaternion(this.parentRotation);
    this.rotation.setFromAxisAngle(this.right,radians);
    this.localDelta.copy(this.parentRotation).invert().multiply(this.rotation).multiply(this.parentRotation);
    node.quaternion.premultiply(this.localDelta).normalize();node.updateWorldMatrix(false,true);
  }

  apply(talkWeight,upperBodyTravelWeight=0){
    this.weight=this.enabled&&this.ready?THREE.MathUtils.clamp(talkWeight,0,1)*(1-THREE.MathUtils.clamp(upperBodyTravelWeight,0,1)):0;
    if(this.weight<.00001)return;
    for(const row of this.rows)row.base.copy(row.node.quaternion);
    this.before=this.measure();
    // Rotate the torso at its base, leaving the original articulations and
    // expressive sideways twists intact. Work after the stage pelvis overlay:
    // correcting before it would reintroduce the stand/talk posture mismatch.
    let current=this.before.torso;
    this.pitch(this.spine,(softLimit(current,this.reference.torso,2*RAD)-current)*this.weight);
    current=this.measure().neck;
    this.pitch(this.neck,(softLimit(current,this.reference.neck,3*RAD)-current)*this.weight);
    current=this.measure().face;
    this.pitch(this.head,(softLimit(current,this.reference.face,6*RAD)-current)*this.weight);
    this.after=this.measure();this.applied=true;
  }

  diagnostics(){
    const degrees=pose=>Object.fromEntries(Object.entries(pose).map(([key,value])=>[key,value/RAD]));
    return {enabled:this.enabled,ready:this.ready,weight:this.weight,reference:'Mean posture of the original ACCAD Female 1 walking cycle',
      referenceDegrees:degrees(this.reference),beforeDegrees:degrees(this.before),afterDegrees:degrees(this.after),
      method:'Additive sagittal posture correction; original gestures retained; bypassed by upper-body walking blend'};
  }
}
