import * as THREE from 'three';

const TAU = Math.PI * 2;
const positive = value => (value % TAU + TAU) % TAU;
const right = yaw => new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));

/** Forward-only, tangent-continuous walking arcs. Every heading change has an
 * associated travelled distance: there is no pivot or in-place turn pose. */
function arcStraightArc(start, startYaw, goal, goalYaw, radius, firstSign, lastSign) {
  const a = start.clone().addScaledVector(right(startYaw), firstSign * radius);
  const b = goal.clone().addScaledVector(right(goalYaw), lastSign * radius);
  const delta = b.clone().sub(a), distance = Math.hypot(delta.x, delta.z);
  if (distance < 1e-7 || (firstSign !== lastSign && distance < 2 * radius)) return null;
  const straightYaw = Math.atan2(delta.x, delta.z)
    + (firstSign === lastSign ? 0 : Math.asin(2 * firstSign * radius / distance));
  const p = a.clone().addScaledVector(right(straightYaw), -firstSign * radius);
  const q = b.clone().addScaledVector(right(straightYaw), -lastSign * radius);
  const firstAngle = positive(firstSign * (straightYaw - startYaw));
  const lastAngle = positive(lastSign * (goalYaw - straightYaw));
  const straight = p.distanceTo(q), points = [];
  const push = (point, heading) => { point.heading = heading; points.push(point); };
  push(start.clone(), startYaw);
  const arc = (center, initialYaw, angle, sign) => {
    const samples = Math.max(1, Math.ceil(angle * radius / .025));
    for (let i = 1; i <= samples; i++) {
      const yaw = initialYaw + sign * angle * i / samples;
      push(center.clone().addScaledVector(right(yaw), -sign * radius), yaw);
    }
  };
  arc(a, startYaw, firstAngle, firstSign);
  const samples = Math.max(1, Math.ceil(straight / .025));
  for (let i = 1; i <= samples; i++) push(p.clone().lerp(q, i / samples), straightYaw);
  arc(b, straightYaw, lastAngle, lastSign);
  points.at(-1).copy(goal); points.at(-1).heading = goalYaw;
  return { points, length: radius * (firstAngle + lastAngle) + straight, radius,
    type: `${firstSign > 0 ? 'R' : 'L'}S${lastSign > 0 ? 'R' : 'L'}` };
}

export function clearWalkingPoint(point, layout, clearance = .24) {
  const { center, halfSize } = layout.desk;
  if (Math.abs(point.x-center[0]) < halfSize[0]+clearance && Math.abs(point.z-center[2]) < halfSize[2]+clearance) return false;
  // Keep the body inside the studio and in front of the physical display bases.
  if ((point.x / 5.3) ** 2 + ((point.z + .1) / 3.7) ** 2 > 1 || point.z < -2.85) return false;
  for (const screen of Object.values(layout.monitorTargets)) {
    if (Math.abs(point.x-screen[0]) < .59+clearance && Math.abs(point.z-screen[2]) < .42+clearance) return false;
  }
  return true;
}

function candidates(start, startYaw, goal, goalYaw, layout) {
  const paths = [];
  for (const radius of [.65, .8, .55]) for (const first of [-1, 1]) for (const last of [-1, 1]) {
    const path = arcStraightArc(start, startYaw, goal, goalYaw, radius, first, last);
    if (path && path.points.every(point => clearWalkingPoint(point, layout))) paths.push(path);
  }
  return paths.sort((a,b) => a.length-b.length);
}

export function planWalkingPath(start, startYaw, goal, goalYaw, layout) {
  const direct = candidates(start, startYaw, goal, goalYaw, layout)[0];
  if (direct) return direct;
  // The existing aisle provides safe intermediate poses when a direct curve
  // would intersect the desk. These are navigation anchors, not animation poses.
  const alternatives = [];
  for (const [x,z,yaw] of [[-1.7,-.6,-1.2],[-1.7,-.6,1.2],[-.8,-1.3,0],[.8,-1.25,1.2],[.8,-1.25,-1.2],[-1.8,.5,Math.PI]]) {
    const middle = new THREE.Vector3(x, start.y, z);
    const first = candidates(start, startYaw, middle, yaw, layout)[0];
    const last = candidates(middle, yaw, goal, goalYaw, layout)[0];
    if (first && last) alternatives.push({ points: [...first.points, ...last.points.slice(1)], length: first.length+last.length,
      radius: Math.min(first.radius,last.radius), type: `${first.type}/${last.type}` });
  }
  alternatives.sort((a,b) => a.length-b.length);
  return alternatives[0] || null;
}
