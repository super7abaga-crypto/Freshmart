/** The maths behind the 3D product viewer, kept free of Three.js and the DOM so it can be tested. */

export const MAX_PITCH = (60 * Math.PI) / 180;
export const MIN_ZOOM = 0.55;
export const MAX_ZOOM = 2.8;

/** Keep a horizontal angle in -180..180 degrees, so a full turn never drifts to infinity. */
export function wrapYaw(radians: number): number {
  const turn = Math.PI * 2;
  const wrapped = ((radians + Math.PI) % turn + turn) % turn - Math.PI;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

/** Vertical inspection stops short of the poles, so the product never flips upside down. */
export function clampPitch(radians: number): number {
  return Math.min(MAX_PITCH, Math.max(-MAX_PITCH, radians));
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** A drag turns the model: the sensitivity is radians per CSS pixel. */
export function applyDrag(
  yaw: number,
  pitch: number,
  dx: number,
  dy: number,
  sensitivity = 0.0095
): { yaw: number; pitch: number } {
  return {
    yaw: wrapYaw(yaw + dx * sensitivity),
    pitch: clampPitch(pitch + dy * sensitivity),
  };
}

/** Pinching or scrolling multiplies the zoom by how much closer the fingers got. */
export function zoomFromPinch(startZoom: number, startDistance: number, currentDistance: number): number {
  if (!Number.isFinite(startDistance) || startDistance <= 0) return clampZoom(startZoom);
  if (!Number.isFinite(currentDistance) || currentDistance <= 0) return clampZoom(startZoom);
  return clampZoom(startZoom * (startDistance / currentDistance));
}

/** Scrolling zooms by a factor per notch: up is closer, down is further away. */
export function zoomFromWheel(zoom: number, deltaY: number): number {
  return clampZoom(zoom * Math.exp(-deltaY * 0.0015));
}

/** The camera distance that fits a sphere of this radius into the vertical field of view. */
export function fitDistance(radius: number, fovDegrees: number, fill = 1.18): number {
  const safeRadius = Math.max(0.05, radius);
  const half = (Math.min(170, Math.max(10, fovDegrees)) * Math.PI) / 360;
  return (safeRadius * fill) / Math.sin(half);
}

/** How far the idle turn moves in this frame, in radians. */
export function idleTurn(speed: number, deltaSeconds: number): number {
  const step = Math.max(0, Math.min(0.1, deltaSeconds));
  return Math.max(0, speed) * step;
}
