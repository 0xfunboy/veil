/** Incremental request in world metres, from the latest authoritative position. */
export function nextNavigationStep(current, target, dt, speed = 1.65) {
  if (![current?.x, current?.z, target?.x, target?.z, dt].every(Number.isFinite)) return null;
  const x = Math.min(8, Math.max(-8, target.x)), z = Math.min(8, Math.max(-8, target.z));
  const dx = x - current.x, dz = z - current.z, distance = Math.hypot(dx, dz);
  if (distance < .025) return null;
  // Stay below the server's .35 m slack even if delayed packets arrive together.
  const step = Math.min(distance, .32, Math.max(0, speed) * Math.min(.25, Math.max(0, dt)));
  if (!step) return null;
  return { x: current.x + dx / distance * step, z: current.z + dz / distance * step };
}
