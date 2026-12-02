/** Two cascaded, exactly integrated low-pass filters. Both stages are convex
 * combinations, so a normalized collection of weights stays normalized and
 * cannot overshoot. Retargeting keeps the visible weight and its velocity.
 * This also makes the result independent of render-frame partitioning. */
export function stepMotionWeight(state, target, delta, timeConstant = .20) {
  const dt = Math.max(0, Number.isFinite(delta) ? delta : 0);
  const tau = Math.max(.001, Number.isFinite(timeConstant) ? timeConstant : .20);
  const wanted = Math.max(0, Math.min(1, Number.isFinite(target) ? target : 0));
  const value = Number.isFinite(state.weight) ? state.weight : 0;
  const drive = Number.isFinite(state.drive) ? state.drive : value;
  const x = dt / tau, decay = Math.exp(-x);
  state.weight = wanted + (value - wanted + (drive - wanted) * x) * decay;
  state.drive = wanted + (drive - wanted) * decay;
  return state.weight;
}

/** Zero velocity and acceleration at both ends of an authored transition. */
export function smootherStep(value) {
  const t = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return t * t * t * (t * (t * 6 - 15) + 10);
}
