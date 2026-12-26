import type { BowlType, Venue } from "../data/teams";

/* World frame: striker's stumps at z=0, bowler's stumps at z=-20.12. Batter looks down -Z.
   +X is the off side for a right-hander. `hs` (+1 right, -1 left) mirrors everything. */
export const G = 9.81;
export const R_BALL = 0.036;
export const PITCH = 20.12;
export const CREASE = 1.22;
export const CENTRE_Z = -PITCH / 2;

export interface Vec { x: number; y: number; z: number }
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(w: [T, number][]): T => {
  let t = Math.random() * w.reduce((s, x) => s + x[1], 0);
  for (const [v, k] of w) if ((t -= k) <= 0) return v;
  return w[0][0];
};

export interface Delivery {
  name: string;
  kph: number;
  p0: Vec;
  bounce: Vec;
  t1: number;
  v: Vec; // initial
  ax: number;
  v2: Vec; // after bounce
  xs: number; // x at stumps
  ys: number; // y at stumps
  wide: boolean;
  noball: boolean;
  spin: boolean;
  short: boolean;
}

export function planDelivery(type: BowlType, skill: number, venue: Venue, phase: "pp" | "mid" | "death", hs: number, diff: number): Delivery {
  const spin = type === "off" || type === "leg";
  const ctl = 1.35 - skill / 160 - diff * 0.06;
  let name = "", kph = 0, zb = -6, xs = 0.15, turn = 0, ax = 0, e = 0.53;
  if (!spin) {
    kph = type === "fast" ? rnd(134, 150) : rnd(120, 133);
    const kind = pick<string>(
      phase === "death"
        ? [["yorker", 34], ["slower", 20], ["length", 18], ["bouncer", 14], ["full", 14]]
        : phase === "pp"
          ? [["length", 40], ["outswinger", 18], ["inswinger", 16], ["full", 10], ["bouncer", 11], ["yorker", 5]]
          : [["length", 36], ["short", 16], ["slower", 15], ["cutter", 15], ["yorker", 8], ["bouncer", 10]],
    );
    xs = rnd(-0.12, 0.42);
    const sw = venue.swing;
    ax = rnd(-1.4, 1.4) * sw;
    switch (kind) {
      case "yorker": name = "Yorker"; zb = rnd(-2.3, -0.9); xs = rnd(-0.14, 0.2); break;
      case "slower": name = "Slower ball"; kph -= rnd(24, 34); zb = rnd(-7, -4); break;
      case "bouncer": name = "Bouncer"; zb = rnd(-11.8, -10.6); e = 0.6; xs = rnd(-0.35, 0.3); break;
      case "short": name = "Back of a length"; zb = rnd(-9.6, -8.4); break;
      case "outswinger": name = "Outswinger"; ax = rnd(3, 5.5) * sw; zb = rnd(-6.5, -4); xs = rnd(0.05, 0.5); break;
      case "inswinger": name = "Inswinger"; ax = -rnd(3, 5.5) * sw; zb = rnd(-6, -3.6); xs = rnd(-0.12, 0.25); break;
      case "cutter": name = Math.random() < 0.5 ? "Leg cutter" : "Off cutter"; turn = name[0] === "L" ? rnd(1, 2) : -rnd(1, 2); kph -= 9; zb = rnd(-7, -5); break;
      case "full": name = "Full ball"; zb = rnd(-4.2, -2.6); break;
      default: name = "Good length"; zb = rnd(-8, -6); turn = rnd(-0.6, 0.6);
    }
  } else {
    kph = rnd(80, 94);
    const kind = pick<string>(type === "off"
      ? [["Off break", 58], ["Arm ball", 16], ["Doosra", 14], ["Quicker one", 12]]
      : [["Leg break", 54], ["Googly", 22], ["Flipper", 12], ["Top spinner", 12]]);
    name = kind;
    zb = rnd(-6.2, -3);
    xs = rnd(-0.14, 0.4);
    const T = venue.turn * rnd(1.4, 2.7);
    turn = kind === "Off break" || kind === "Googly" ? -T : kind === "Leg break" || kind === "Doosra" ? T : 0;
    ax = -turn * 0.45;
    if (kind === "Quicker one" || kind === "Flipper") { kph += 13; e = 0.4; }
    if (kind === "Top spinner") e = 0.66;
    if (Math.random() < 0.1) zb = rnd(-9, -7.6); // drag down
  }
  // off/leg breaks are defined for a right-hander; mirrored batters see it turn the other way
  if (spin || name.includes("cutter")) turn *= hs;
  if (Math.random() < 0.13 * ctl) { zb += rnd(-2, 2); xs += rnd(-0.35, 0.35); }
  const noball = Math.random() < 0.012;
  let wide = false;
  if (Math.random() < 0.04 * ctl) { wide = true; xs = Math.random() < 0.6 ? rnd(1.15, 1.4) : -rnd(0.75, 0.95); }
  e *= 0.97 + (venue.bounce - 1) * 0.75;
  zb = Math.min(-0.8, zb);
  const p0 = { x: spin ? 0.45 : 0.5, y: 2.12, z: -18.6 };
  const v = (kph / 3.6) * 0.94;
  const t1 = (zb - p0.z) / v;
  const vy0 = (R_BALL - p0.y + 0.5 * G * t1 * t1) / t1;
  const XS = xs * hs;
  const v2z = v * (spin ? 0.8 : 0.87);
  const tA = -zb / v2z;
  let bx = XS;
  let vx = 0, v2x = 0;
  const AX = spin ? ax : ax * hs;
  for (let i = 0; i < 6; i++) {
    vx = (bx - p0.x - 0.5 * AX * t1 * t1) / t1;
    v2x = (vx + AX * t1) * 0.75 + turn;
    bx = XS - v2x * tA;
  }
  const v2y = Math.abs(vy0 - G * t1) * e;
  const d: Delivery = {
    name, kph, p0, bounce: { x: bx, y: R_BALL, z: zb }, t1,
    v: { x: vx, y: vy0, z: v }, ax: AX, v2: { x: v2x, y: v2y, z: v2z },
    xs: XS, ys: 0, wide, noball, spin, short: zb < -8.3,
  };
  d.ys = deliveryPos(d, timeAtZ(d, 0)).y;
  return d;
}

export function deliveryPos(d: Delivery, t: number): Vec {
  if (t <= d.t1) return { x: d.p0.x + d.v.x * t + 0.5 * d.ax * t * t, y: d.p0.y + d.v.y * t - 0.5 * G * t * t, z: d.p0.z + d.v.z * t };
  let s = t - d.t1;
  const x = d.bounce.x + d.v2.x * s, z = d.bounce.z + d.v2.z * s;
  let vy = d.v2.y;
  for (let i = 0; i < 4; i++) {
    const air = (2 * vy) / G;
    if (s <= air || air < 0.02) break;
    s -= air;
    vy *= 0.5;
  }
  return { x, y: Math.max(R_BALL, R_BALL + vy * s - 0.5 * G * s * s), z };
}
export const timeAtZ = (d: Delivery, z: number) => (z <= d.bounce.z ? (z - d.p0.z) / d.v.z : d.t1 + (z - d.bounce.z) / d.v2.z);

// ---------- ball off the bat ----------
export const STEP = 1 / 120;
export interface Path { p: Vec[]; bounced: number; rope: number; carry: number }
const DRAG = 0.0068;
export function flightPath(p0: Vec, v0: Vec, R: number): Path {
  const p: Vec[] = [];
  let { x, y, z } = p0;
  let { x: vx, y: vy, z: vz } = v0;
  let bounced = -1, rope = -1, rolling = false, carry = 0;
  for (let i = 0; i < 120 * 11; i++) {
    p.push({ x, y, z });
    const sp = Math.hypot(vx, vy, vz);
    if (rolling) {
      const h = Math.hypot(vx, vz);
      if (h < 0.15) break;
      const k = Math.max(0, h - 3.1 * STEP) / h;
      vx *= k; vz *= k;
    } else {
      vx -= DRAG * sp * vx * STEP;
      vz -= DRAG * sp * vz * STEP;
      vy -= (G + DRAG * sp * vy) * STEP;
    }
    x += vx * STEP; z += vz * STEP;
    if (!rolling) y += vy * STEP;
    if (!rolling && y < R_BALL) {
      y = R_BALL;
      if (bounced < 0) { bounced = i; carry = Math.hypot(x - p0.x, z - p0.z); }
      if (Math.abs(vy) < 1) { rolling = true; vy = 0; } else { vy = -vy * 0.45; vx *= 0.86; vz *= 0.86; }
    }
    const rr = Math.hypot(x, z - CENTRE_Z);
    if (rope < 0 && rr >= R) rope = i;
    if (rope >= 0 && bounced >= 0 && rr > R + 3.4) break;
  }
  return { p, bounced, rope, carry };
}

export type Quality = "perfect" | "good" | "ok" | "edge" | "miss";
export interface HitInput {
  err: number; // seconds, + late
  window: number;
  power: number;
  loft: boolean;
  aim: number; // radians, 0 straight, + off side
  rel: number; // ball x relative to batter, in right-hand frame
  y: number;
  kph: number;
  short: boolean;
  batPower: number;
}
export interface HitResult { q: Quality; theta: number; elev: number; speed: number; name: string; inside?: boolean }

export function resolveHit(h: HitInput): HitResult {
  const a = Math.abs(h.err) / h.window;
  const reach = Math.max(0, Math.abs(h.rel - 0.55) - 0.42);
  const eff = a + reach * 0.9;
  if (eff >= 1 || reach > 0.62) return { q: "miss", theta: 0, elev: 0, speed: 0, name: "Beaten" };
  const late = h.err > 0;
  const dg = Math.PI / 180;
  if (eff > 0.76) {
    if (Math.random() < 0.09) return { q: "edge", theta: 0, elev: 0, speed: 0, name: "Chopped on", inside: true };
    if (late || Math.random() < 0.25) {
      const thick = Math.random();
      return { q: "edge", theta: rnd(142, 178) * dg, elev: rnd(-4, h.loft ? 24 : 14) * dg, speed: 17 + 12 * thick, name: "Outside edge" };
    }
    if (h.loft || h.short) return { q: "edge", theta: rnd(-150, 60) * dg, elev: rnd(44, 72) * dg, speed: rnd(13, 21), name: "Top edge" };
    return { q: "edge", theta: -rnd(95, 165) * dg, elev: rnd(-6, 4) * dg, speed: rnd(11, 20), name: "Inside edge" };
  }
  const q: Quality = eff < 0.22 ? "perfect" : eff < 0.48 ? "good" : "ok";
  const f = q === "perfect" ? 1 : q === "good" ? 0.91 - (eff - 0.22) * 0.55 : 0.767 - (eff - 0.48) * 0.95;
  let theta = h.aim + Math.sign(h.err) * Math.pow(a, 1.25) * 40 * dg;
  theta = Math.max(-170 * dg, Math.min(175 * dg, theta));
  const at = Math.abs(theta) / dg;
  let speed = (13 + 25.5 * h.power + h.kph * 0.012) * f * h.batPower;
  if (at > 115) speed *= 0.85;
  let elev = h.loft ? (30 + rnd(-3, 5) + (1 - f) * 34) * dg : (q === "ok" ? rnd(-3, 13) : rnd(-4, 5)) * dg;
  if (h.y < 0.13 && h.loft && q !== "perfect") { elev *= 0.5; speed *= 0.86; }
  if (h.y > 1.35 && !h.loft) { elev += rnd(4, 12) * dg; speed *= 0.88; }
  return { q, theta, elev, speed, name: shotName(theta / dg, h, q) };
}

function shotName(d: number, h: HitInput, q: Quality): string {
  if (h.power < 0.62 && !h.loft && Math.abs(d) < 60) return "Soft push";
  const l = h.loft;
  if (h.y < 0.2 && l && d < -8 && d > -80 && q === "perfect") return "Helicopter shot";
  if (d > 125) return l ? "Ramp over third" : "Late cut";
  if (d > 68) return h.short ? (l ? "Upper cut" : "Square cut") : l ? "Slash over point" : "Square drive";
  if (d > 28) return l ? "Inside-out over cover" : "Cover drive";
  if (d > 9) return l ? "Lofted over long-off" : "Off drive";
  if (d > -9) return l ? "Straight down the ground" : "Straight drive";
  if (d > -32) return l ? "Over long-on" : "On drive";
  if (d > -75) return h.short ? "Pull shot" : l ? "Slog over midwicket" : "Flick off the pads";
  if (d > -125) return h.y > 1.2 ? "Hook shot" : l ? "Slog sweep" : "Sweep";
  return l ? "Scoop over fine leg" : "Leg glance";
}

export function aimLabel(d: number): string {
  if (d > 150) return "Third";
  if (d > 112) return "Backward point";
  if (d > 72) return "Point";
  if (d > 30) return "Cover";
  if (d > 9) return "Long-off";
  if (d > -9) return "Straight";
  if (d > -32) return "Long-on";
  if (d > -72) return "Midwicket";
  if (d > -112) return "Square leg";
  return "Fine leg";
}

// ---------- fields: [name, angle deg (+ = off side), distance m; >45 snaps to the rope] ----------
export type FieldSpot = [string, number, number];
export const FIELDS: Record<string, FieldSpot[]> = {
  pp: [["Slip", 166, 13], ["Point", 86, 27], ["Cover", 52, 28], ["Mid-off", 19, 30], ["Mid-on", -21, 30], ["Midwicket", -56, 27], ["Square leg", -92, 26], ["Third", 148, 60], ["Fine leg", -148, 60]],
  mid: [["Point", 90, 27], ["Cover", 44, 28], ["Long-off", 15, 60], ["Long-on", -17, 60], ["Deep midwicket", -58, 60], ["Midwicket", -42, 27], ["Square leg", -98, 60], ["Short third", 138, 24], ["Deep cover", 68, 60]],
  spin: [["Slip", 160, 5], ["Point", 84, 27], ["Cover", 48, 27], ["Long-off", 13, 60], ["Long-on", -15, 60], ["Deep midwicket", -55, 60], ["Midwicket", -36, 26], ["Deep square", -96, 60], ["Short fine", -140, 24]],
  death: [["Point", 96, 27], ["Extra cover", 38, 28], ["Long-off", 16, 60], ["Long-on", -16, 60], ["Deep midwicket", -52, 60], ["Cow corner", -82, 60], ["Deep point", 74, 60], ["Fine leg", -140, 26], ["Third", 145, 25]],
};
export function spotToWorld(s: FieldSpot, hs: number, R: number) {
  const a = (s[1] * Math.PI) / 180;
  const dx = Math.sin(a) * hs, dz = -Math.cos(a);
  let d = s[2];
  if (d > 45) {
    const zc = -1 - CENTRE_Z; // batter relative to centre
    const r = R - 4;
    const b = dz * zc;
    d = -b + Math.sqrt(b * b - zc * zc + r * r);
  }
  return { x: dx * d, z: -1 + dz * d };
}
