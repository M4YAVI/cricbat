import { STEP, type Path } from "./physics";

/** Fielder movement model: reaction, then acceleration up to a sprint. */
export const SPRINT = 7.3; // m/s
export const ACCEL = 6.5; // m/s^2
export const STAND_REACH = 0.85;
export const DIVE_REACH = 2.0;
export const JUMP = 2.45;
export const THROW_V = 29; // m/s average over a flat throw

export function timeTo(dist: number, v = SPRINT, a = ACCEL): number {
  if (dist <= 0) return 0;
  const da = (v * v) / (2 * a);
  return dist < da ? Math.sqrt((2 * dist) / a) : v / a + (dist - da) / v;
}

export interface Runner { x: number; z: number; react: number; busy: number }
export interface Intercept { i: number; t: number; x: number; z: number }

/** Earliest point on the ball's path, from sample `from`, that this fielder can get to. Null = beaten to the rope. */
export function intercept(P: Path, f: Runner, from = 0, v = SPRINT): Intercept | null {
  const stop = P.rope >= 0 ? P.rope : P.p.length - 1;
  const wait = f.react + f.busy;
  for (let i = from + 2; i <= stop; i += 2) {
    const q = P.p[i];
    if (q.y > JUMP) continue;
    const need = wait + timeTo(Math.hypot(q.x - f.x, q.z - f.z) - STAND_REACH, v);
    if (need <= (i - from) * STEP) return { i, t: (i - from) * STEP, x: q.x, z: q.z };
  }
  if (P.rope >= 0) return null;
  const q = P.p[stop];
  return { i: stop, t: wait + timeTo(Math.hypot(q.x - f.x, q.z - f.z) - STAND_REACH, v), x: q.x, z: q.z };
}

/** Chance of holding a catch: easy when set underneath it, hard at full stretch or off a flat rocket. */
export function catchChance(o: { dive: boolean; speed: number; running: boolean; close: boolean }): number {
  let c = o.dive ? 0.62 : o.running ? 0.92 : 0.98;
  c -= Math.max(0, o.speed - 24) * 0.014;
  if (o.close) c -= 0.06;
  return Math.max(0.2, c);
}

/** Chance of stopping a ground ball cleanly. */
export function stopChance(o: { dive: boolean; speed: number }): number {
  return Math.max(0.35, (o.dive ? 0.84 : 0.985) - Math.max(0, o.speed - 22) * 0.012);
}
