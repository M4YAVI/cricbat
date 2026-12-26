import type { BowlType, Venue } from "../data/teams";

/* World frame: striker's stumps at z=0, bowler's stumps at z=-20.12. Batter looks down -Z.
   +X is the off side for a right-hander. `hs` (+1 right, -1 left) mirrors everything. */
export const G = 9.81;
export const R_BALL = 0.036;
export const PITCH = 20.12;
export const CREASE = 1.22;
export const CENTRE_Z = -PITCH / 2;
export const SIM_DT = 1 / 240;

export interface Vec { x: number; y: number; z: number }

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const pick = <T,>(w: [T, number][]): T => {
  let t = Math.random() * w.reduce((s, x) => s + x[1], 0);
  for (const [v, k] of w) if ((t -= k) <= 0) return v;
  return w[0][0];
};

export type DeliveryStyle = "pace" | "swing" | "reverse" | "seam" | "spin";
export type ShotIntent = "ground" | "loft" | "defense";

export type FieldPlanId =
  | "pp_attack"
  | "pp_contain"
  | "offside_trap"
  | "legside_trap"
  | "bouncer_trap"
  | "spin_attack"
  | "spin_defensive"
  | "straight_guard"
  | "death_yorker"
  | "ring_squeeze";

export interface FieldPlan {
  id: FieldPlanId;
  label: string;
  note: string;
  spots: FieldSpot[];
}

export interface Delivery {
  name: string;
  style: DeliveryStyle;
  kph: number;
  releaseSide: 1 | -1; // +1 over the wicket, -1 around the wicket
  p0: Vec;
  bounce: Vec;
  t1: number;
  v: Vec;
  ax: number;
  v2: Vec;
  xs: number;
  ys: number;
  wide: boolean;
  noball: boolean;
  spin: boolean;
  short: boolean;
  full: boolean;
  movementDeg: number;
  movementKind: "swing" | "reverse" | "seam" | "turn" | "straight";
  omega: Vec;
  seamTilt: number;
  samples: Vec[];
}

interface SimParams {
  p0: Vec;
  vx0: number;
  vy0: number;
  vz0: number;
  swingAx: number;
  lateReverse: boolean;
  dipAy: number;
  turnVx: number;
  restitution: number;
  pitchFriction: number;
  drag: number;
}

function simulateDelivery(sp: SimParams): { samples: Vec[]; bounce: Vec; t1: number; preV: Vec; v2: Vec; xs: number; ys: number } {
  const samples: Vec[] = [];
  let { x, y, z } = sp.p0;
  let vx = sp.vx0;
  let vy = sp.vy0;
  let vz = sp.vz0;
  let bounced = false;
  let t1 = 0;
  let bounce: Vec = { x, y: R_BALL, z: -6 };
  let preV: Vec = { x: vx, y: vy, z: vz };
  let v2: Vec = { x: vx, y: 0, z: vz };
  let xs = x;
  let ys = y;
  let passedStumps = false;
  let subBounces = 0;

  const maxSteps = Math.round(2.4 / SIM_DT);
  for (let i = 0; i < maxSteps; i++) {
    samples.push({ x, y, z });
    const prevZ = z;
    const prevX = x;
    const prevY = y;

    const speed = Math.hypot(vx, vy, vz);
    const dragF = sp.drag * speed;

    let ax = -dragF * vx;
    let ay = -G - dragF * vy;
    const az = -dragF * vz;

    if (!bounced) {
      const progress = clamp((z - sp.p0.z) / Math.max(1, -2.5 - sp.p0.z), 0, 1);
      // Conventional swing builds smoothly through flight; reverse swing breaks late in the final third.
      const swingProfile = sp.lateReverse
        ? 0.25 + 1.35 * progress * progress
        : 0.72 + 0.56 * progress;
      ax += sp.swingAx * swingProfile;
      ay += sp.dipAy * (0.75 + 0.5 * progress);
    }

    vx += ax * SIM_DT;
    vy += ay * SIM_DT;
    vz += az * SIM_DT;

    x += vx * SIM_DT;
    y += vy * SIM_DT;
    z += vz * SIM_DT;

    if (y <= R_BALL && vy < 0) {
      const frac = clamp((prevY - R_BALL) / Math.max(1e-5, prevY - y), 0, 1);
      const bx = prevX + (x - prevX) * frac;
      const bz = prevZ + (z - prevZ) * frac;
      y = R_BALL;

      if (!bounced) {
        bounced = true;
        t1 = (i + frac) * SIM_DT;
        bounce = { x: bx, y: R_BALL, z: bz };
        preV = { x: vx, y: vy, z: vz };
        // Isotropic horizontal friction keeps straight balls straight, then lateral seam/spin impulse acts cleanly.
        vx = vx * sp.pitchFriction + sp.turnVx;
        vz = vz * sp.pitchFriction;
        vy = Math.abs(vy) * sp.restitution;
        v2 = { x: vx, y: vy, z: vz };
      } else if (subBounces < 4) {
        subBounces++;
        vy = Math.abs(vy) * 0.44;
        vx *= 0.88;
        vz *= 0.88;
        if (vy < 0.45) vy = 0;
      } else {
        vy = 0;
        vx *= 0.992;
        vz *= 0.992;
      }
      x = bx + vx * SIM_DT * (1 - frac);
      z = bz + vz * SIM_DT * (1 - frac);
    }

    if (!passedStumps && prevZ < 0 && z >= 0) {
      const f = clamp((0 - prevZ) / Math.max(1e-5, z - prevZ), 0, 1);
      xs = prevX + (x - prevX) * f;
      ys = prevY + (y - prevY) * f;
      passedStumps = true;
    }

    if (z > 17.5) {
      samples.push({ x, y, z });
      break;
    }
  }

  return { samples, bounce, t1, preV, v2, xs, ys };
}

export function planDelivery(
  type: BowlType,
  skill: number,
  venue: Venue,
  phase: "pp" | "mid" | "death",
  hs: number,
  plan: FieldPlanId = "pp_attack",
): Delivery {
  const spin = type === "off" || type === "leg";
  const ctl = Math.max(0.38, 0.92 - skill / 220);

  let name = "Good length";
  let style: DeliveryStyle = spin ? "spin" : "pace";
  let movementKind: Delivery["movementKind"] = "straight";
  let kph = 136;
  let zb = -6.2;
  let xs = 0.12;
  let swingAx = 0;
  let lateReverse = false;
  let dipAy = 0;
  let turnVx = 0;
  let restitution = 0.56;
  let pitchFriction = 0.89;
  let seamTilt = 0;
  let spinRpm = 0;
  let omega: Vec = { x: -45, y: 0, z: 0 };

  // Realistic Hawk-Eye movement scales:
  // Swing: 0.6-1.5 deg (ax ~ 1.2-2.6 m/s^2), Seam: 0.4-0.9 deg (turnVx ~ 0.25-0.6 m/s), Spin: 1.8-4.5 deg (turnVx ~ 0.65-1.5 m/s)
  const swFactor = clamp(0.72 + (venue.swing - 1) * 0.42, 0.6, 1.35);
  const turnFactor = clamp(0.78 + (venue.turn - 1) * 0.55, 0.65, 1.35);

  if (!spin) {
    kph = type === "fast" ? rnd(131, 145) : rnd(118, 131);
    let weights: [string, number][];
    if (plan === "bouncer_trap") {
      weights = [["bouncer", 34], ["short", 26], ["length", 18], ["yorker", 12], ["slower", 10]];
    } else if (plan === "offside_trap") {
      weights = [["outswinger", 30], ["seam", 24], ["length", 20], ["cutter", 14], ["slower", 12]];
    } else if (plan === "death_yorker" || phase === "death") {
      weights = [["yorker", 30], ["slower", 22], ["length", 18], ["reverse", 16], ["bouncer", 14]];
    } else if (phase === "pp") {
      weights = [["length", 26], ["outswinger", 24], ["inswinger", 20], ["seam", 16], ["short", 10], ["yorker", 4]];
    } else {
      weights = [["length", 26], ["seam", 20], ["short", 16], ["cutter", 14], ["slower", 14], ["outswinger", 6], ["bouncer", 4]];
    }
    const kind = pick<string>(weights);
    xs = plan === "offside_trap" ? rnd(0.14, 0.36) : rnd(-0.08, 0.28);

    switch (kind) {
      case "yorker":
        name = "Yorker";
        style = "swing";
        zb = rnd(-2.1, -1.1);
        xs = rnd(-0.08, 0.14);
        swingAx = rnd(-1.1, 1.1) * swFactor;
        dipAy = -0.6;
        movementKind = Math.abs(swingAx) > 0.65 ? "swing" : "straight";
        break;
      case "reverse":
        name = Math.random() < 0.52 ? "Reverse inswinger" : "Reverse outswinger";
        style = "reverse";
        movementKind = "reverse";
        kph = Math.max(kph, type === "fast" ? rnd(136, 146) : rnd(125, 134));
        lateReverse = true;
        swingAx = (name.includes("in") ? -1 : 1) * rnd(1.8, 2.7) * swFactor;
        seamTilt = name.includes("in") ? -0.3 : 0.3;
        zb = rnd(-4.4, -2.0);
        xs = name.includes("in") ? rnd(-0.08, 0.1) : rnd(0.1, 0.32);
        break;
      case "slower":
        name = Math.random() < 0.45 ? "Knuckleball" : "Slower ball";
        style = "pace";
        kph -= rnd(18, 26);
        zb = rnd(-6.2, -3.8);
        dipAy = -1.2;
        restitution = 0.48;
        pitchFriction = 0.85;
        break;
      case "bouncer":
        name = "Bouncer";
        style = "pace";
        zb = rnd(-11.2, -9.6);
        restitution = 0.64;
        xs = rnd(-0.18, 0.2);
        break;
      case "short":
        name = "Back of a length";
        style = "seam";
        zb = rnd(-9.0, -7.6);
        restitution = 0.59;
        turnVx = rnd(-0.35, 0.35);
        movementKind = Math.abs(turnVx) > 0.22 ? "seam" : "straight";
        break;
      case "outswinger":
        name = "Outswinger";
        style = "swing";
        movementKind = "swing";
        swingAx = rnd(1.5, 2.4) * swFactor;
        seamTilt = 0.32;
        zb = rnd(-6.0, -3.8);
        xs = rnd(0.08, 0.34);
        break;
      case "inswinger":
        name = "Inswinger";
        style = "swing";
        movementKind = "swing";
        swingAx = -rnd(1.5, 2.4) * swFactor;
        seamTilt = -0.32;
        zb = rnd(-5.8, -3.6);
        xs = rnd(-0.08, 0.16);
        break;
      case "seam":
        name = Math.random() < 0.5 ? "Seam away" : "Seam in";
        style = "seam";
        movementKind = "seam";
        turnVx = (name.includes("away") ? 1 : -1) * rnd(0.32, 0.58) * swFactor;
        zb = rnd(-7.2, -5.0);
        xs = rnd(-0.05, 0.26);
        break;
      case "cutter":
        name = Math.random() < 0.5 ? "Leg cutter" : "Off cutter";
        style = "seam";
        movementKind = "seam";
        turnVx = (name[0] === "L" ? 1 : -1) * rnd(0.45, 0.82) * turnFactor;
        kph -= rnd(8, 13);
        zb = rnd(-6.4, -4.4);
        pitchFriction = 0.85;
        break;
      default:
        name = "Good length";
        style = "pace";
        zb = rnd(-7.2, -5.2);
        swingAx = rnd(-0.7, 0.7) * swFactor;
        turnVx = rnd(-0.24, 0.24);
        movementKind = Math.abs(swingAx) > 0.55 ? "swing" : "straight";
    }
    spinRpm = rnd(1200, 1550);
    const wMag = (spinRpm * Math.PI * 2) / 60;
    omega = { x: -wMag * Math.cos(seamTilt), y: wMag * Math.sin(seamTilt) * hs, z: 0 };
  } else {
    kph = type === "off" ? rnd(82, 93) : rnd(77, 89);
    const kind = pick<string>(
      type === "off"
        ? [["Off break", 52], ["Arm ball", 20], ["Doosra", 14], ["Carrom ball", 14]]
        : [["Leg break", 50], ["Googly", 22], ["Flipper", 14], ["Top spinner", 14]],
    );
    name = kind;
    style = "spin";
    movementKind = "turn";
    zb = rnd(-5.4, -2.9);
    xs = plan === "offside_trap" ? rnd(0.08, 0.3) : rnd(-0.08, 0.26);
    pitchFriction = 0.82;
    // Realistic 2.0-4.5 deg turn off the pitch (turnVx ~ 0.7-1.45 m/s at ~19 m/s post-bounce)
    const T = turnFactor * rnd(0.75, 1.28);

    if (kind === "Off break") {
      turnVx = -T;
      swingAx = T * 0.42;
      dipAy = -1.2;
      restitution = 0.56;
    } else if (kind === "Doosra" || kind === "Carrom ball") {
      turnVx = T * 0.85;
      swingAx = -T * 0.3;
      dipAy = -1.0;
      restitution = 0.54;
    } else if (kind === "Arm ball") {
      turnVx = rnd(-0.12, 0.12);
      swingAx = -T * 0.45;
      kph += 6;
      dipAy = -0.6;
      restitution = 0.46;
      pitchFriction = 0.87;
      movementKind = "swing";
    } else if (kind === "Leg break") {
      turnVx = T * 1.1;
      swingAx = -T * 0.44;
      dipAy = -1.4;
      restitution = 0.6;
    } else if (kind === "Googly") {
      turnVx = -T * 0.92;
      swingAx = -T * 0.28;
      dipAy = -1.1;
      restitution = 0.57;
    } else if (kind === "Flipper") {
      turnVx = rnd(-0.14, 0.14);
      swingAx = 0;
      kph += 10;
      dipAy = 0.7;
      restitution = 0.39;
      pitchFriction = 0.89;
      movementKind = "straight";
    } else {
      turnVx = rnd(-0.15, 0.15);
      swingAx = 0;
      dipAy = -1.9;
      restitution = 0.68;
      movementKind = "straight";
    }
    if (Math.random() < 0.05) zb = rnd(-7.8, -6.6);

    spinRpm = rnd(1950, 2600);
    const wMag = (spinRpm * Math.PI * 2) / 60;
    const turnDir = Math.sign(turnVx || 1) * hs;
    omega = { x: dipAy < 0 ? wMag * 0.55 : -wMag * 0.65, y: turnDir * wMag * 0.7, z: turnDir * wMag * 0.45 };
  }

  turnVx *= hs;
  swingAx *= hs;

  if (Math.random() < 0.09 * ctl) {
    zb += rnd(-1.2, 1.2);
    xs += rnd(-0.2, 0.2);
  }
  const noball = Math.random() < 0.01;
  let wide = false;
  if (Math.random() < 0.025 * ctl) {
    wide = true;
    xs = Math.random() < 0.65 ? rnd(1.02, 1.2) : -rnd(0.68, 0.82);
  }

  restitution = clamp((restitution + 0.03) * (0.98 + (venue.bounce - 1) * 0.55), 0.38, 0.76);
  pitchFriction = Math.min(0.93, pitchFriction + (spin ? 0.02 : 0.02));
  zb = clamp(zb, -11.6, -1.0);

  // Release side matches the bowler's actual runup side so the ball leaves the bowler's hand seamlessly
  const releaseSide: 1 | -1 = Math.random() < 0.16 ? -1 : 1;
  const p0: Vec = { x: releaseSide * (spin ? 0.44 : 0.5), y: spin ? 2.02 : 2.12, z: -18.8 };
  const vz0 = (kph / 3.6) * 0.97;
  const targetX = xs * hs;
  const drag = spin ? 0.0056 : 0.0052;

  const tEst = (zb - p0.z) / vz0;
  let vy0 = (R_BALL - p0.y + 0.5 * (G - dipAy) * tEst * tEst) / tEst;
  let vx0 = (targetX - p0.x) / ((0 - p0.z) / vz0);

  let sim = simulateDelivery({
    p0, vx0, vy0, vz0, swingAx, lateReverse, dipAy, turnVx, restitution, pitchFriction, drag,
  });

  for (let iter = 0; iter < 6; iter++) {
    const zErr = zb - sim.bounce.z;
    vy0 += zErr * (spin ? 0.55 : 0.72);
    const xErr = targetX - sim.xs;
    const totalT = Math.max(0.25, timeAtZSamples(sim.samples, 0));
    vx0 += (xErr / totalT) * 0.88;
    sim = simulateDelivery({
      p0, vx0, vy0, vz0, swingAx, lateReverse, dipAy, turnVx, restitution, pitchFriction, drag,
    });
  }

  // True Hawk-Eye angular deviation metrics (in degrees)
  const releaseAngle = Math.atan2(vx0, vz0);
  const preBounceAngle = Math.atan2(sim.preV.x, Math.max(1, sim.preV.z));
  const postBounceAngle = Math.atan2(sim.v2.x, Math.max(1, sim.v2.z));
  const swingDeg = Math.abs((preBounceAngle - releaseAngle) * (180 / Math.PI));
  const turnDeg = Math.abs((postBounceAngle - preBounceAngle) * (180 / Math.PI));
  const movementDeg = movementKind === "turn" || movementKind === "seam" ? turnDeg : swingDeg;

  return {
    name,
    style,
    kph,
    releaseSide,
    p0,
    bounce: sim.bounce,
    t1: sim.t1,
    v: { x: vx0, y: vy0, z: vz0 },
    ax: swingAx,
    v2: sim.v2,
    xs: sim.xs,
    ys: sim.ys,
    wide,
    noball,
    spin,
    short: sim.bounce.z < -8.0,
    full: sim.bounce.z > -4.3,
    movementDeg: Math.round(movementDeg * 10) / 10,
    movementKind,
    omega,
    seamTilt: seamTilt * hs,
    samples: sim.samples,
  };
}

function timeAtZSamples(samples: Vec[], z: number): number {
  if (samples.length < 2) return 0;
  if (z <= samples[0].z) return 0;
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].z >= z) {
      const z0 = samples[i - 1].z;
      const z1 = samples[i].z;
      const frac = clamp((z - z0) / Math.max(1e-5, z1 - z0), 0, 1);
      return (i - 1 + frac) * SIM_DT;
    }
  }
  return (samples.length - 1) * SIM_DT;
}

export function deliveryPos(d: Delivery, t: number): Vec {
  const s = d.samples;
  if (s.length === 0) return { ...d.p0 };
  if (t <= 0) return { ...s[0] };
  const idxF = t / SIM_DT;
  const i = Math.floor(idxF);
  if (i >= s.length - 1) return { ...s[s.length - 1] };
  const f = idxF - i;
  const a = s[i];
  const b = s[i + 1];
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
  };
}

export const timeAtZ = (d: Delivery, z: number) => timeAtZSamples(d.samples, z);

export function pitchLengthLabel(z: number): "Yorker" | "Full" | "Good" | "Short" | "Bouncer" {
  if (z > -2.3) return "Yorker";
  if (z > -4.6) return "Full";
  if (z > -7.5) return "Good";
  if (z > -9.5) return "Short";
  return "Bouncer";
}

export function pitchLengthColor(z: number, spin: boolean): string {
  if (spin) return "#38bdf8";
  if (z > -2.3) return "#ef4444";
  if (z > -4.6) return "#f97316";
  if (z > -7.5) return "#f2b632";
  return "#60a5fa";
}

export const BOWL_VARIATIONS: Record<"fast" | "off" | "leg", string[]> = {
  fast: ["Outswinger", "Inswinger", "Yorker", "Bouncer", "Slower ball"],
  off: ["Off break", "Doosra", "Arm ball", "Top spinner"],
  leg: ["Leg break", "Googly", "Flipper", "Top spinner"],
};

export interface UserBowlInput {
  type: "fast" | "off" | "leg";
  variation: string;
  targetX: number;
  targetZ: number;
  accuracy: number; // 0..1 (1 = perfect meter hit)
  overstep: boolean;
  venue: Venue;
  hs: number;
}

/** Build a physically simulated delivery from the user's chosen line, length, variation, and release timing. */
export function planUserDelivery(u: UserBowlInput): Delivery {
  const spin = u.type !== "fast";
  const swFactor = clamp(0.72 + (u.venue.swing - 1) * 0.42, 0.6, 1.35);
  const turnFactor = clamp(0.78 + (u.venue.turn - 1) * 0.55, 0.65, 1.35);
  const acc = clamp(u.accuracy, 0, 1);

  let kph = u.type === "fast" ? 134 + acc * 12 : u.type === "off" ? 84 + acc * 8 : 80 + acc * 8;
  let style: DeliveryStyle = spin ? "spin" : "pace";
  let movementKind: Delivery["movementKind"] = "straight";
  let swingAx = 0;
  let lateReverse = false;
  let dipAy = 0;
  let turnVx = 0;
  let restitution = 0.57;
  let pitchFriction = spin ? 0.84 : 0.9;
  let seamTilt = 0;

  // Jitter shrinks to near-zero when the user nails the green timing zone
  const spread = (1 - acc) * 0.32;
  const zb = clamp(u.targetZ + rnd(-spread * 2.2, spread * 2.2), -11.5, -0.95);
  const bxTarget = clamp(u.targetX + rnd(-spread, spread), -1.1, 1.1);

  if (!spin) {
    switch (u.variation) {
      case "Outswinger":
        style = "swing";
        movementKind = "swing";
        swingAx = (1.5 + acc * 0.95) * swFactor;
        seamTilt = 0.32;
        break;
      case "Inswinger":
        style = "swing";
        movementKind = "swing";
        swingAx = -(1.5 + acc * 0.95) * swFactor;
        seamTilt = -0.32;
        break;
      case "Yorker":
        style = "swing";
        movementKind = "swing";
        swingAx = (Math.random() < 0.5 ? -1 : 1) * (0.8 + acc * 0.8) * swFactor;
        dipAy = -0.6;
        break;
      case "Bouncer":
        style = "pace";
        kph += 3;
        restitution = 0.66;
        break;
      case "Slower ball":
        style = "pace";
        kph -= 22;
        dipAy = -1.2;
        restitution = 0.48;
        pitchFriction = 0.85;
        break;
      default:
        style = "seam";
        movementKind = "seam";
        turnVx = (Math.random() < 0.5 ? -1 : 1) * (0.35 + acc * 0.25) * swFactor;
    }
  } else {
    const T = turnFactor * (0.8 + acc * 0.55);
    movementKind = "turn";
    switch (u.variation) {
      case "Off break":
        turnVx = -T;
        swingAx = T * 0.4;
        dipAy = -1.2;
        break;
      case "Doosra":
        turnVx = T * 0.88;
        swingAx = -T * 0.28;
        dipAy = -1.0;
        break;
      case "Arm ball":
        turnVx = 0;
        swingAx = -T * 0.48;
        kph += 7;
        restitution = 0.47;
        pitchFriction = 0.88;
        movementKind = "swing";
        break;
      case "Leg break":
        turnVx = T * 1.1;
        swingAx = -T * 0.42;
        dipAy = -1.4;
        restitution = 0.6;
        break;
      case "Googly":
        turnVx = -T * 0.95;
        swingAx = -T * 0.28;
        dipAy = -1.1;
        break;
      case "Flipper":
        turnVx = 0;
        kph += 10;
        dipAy = 0.65;
        restitution = 0.4;
        pitchFriction = 0.9;
        movementKind = "straight";
        break;
      default:
        turnVx = 0;
        dipAy = -1.9;
        restitution = 0.68;
        movementKind = "straight";
    }
  }

  turnVx *= u.hs;
  swingAx *= u.hs;
  restitution = clamp((restitution + 0.03) * (0.98 + (u.venue.bounce - 1) * 0.55), 0.38, 0.76);

  const releaseSide: 1 | -1 = 1;
  const p0: Vec = { x: releaseSide * (spin ? 0.44 : 0.5), y: spin ? 2.02 : 2.12, z: -18.8 };
  const vz0 = (kph / 3.6) * 0.97;
  const drag = spin ? 0.0056 : 0.0052;
  const tEst = (zb - p0.z) / vz0;
  let vy0 = (R_BALL - p0.y + 0.5 * (G - dipAy) * tEst * tEst) / tEst;
  // Aim directly so the ball pitches at the user's chosen bounce spot (bxTarget, zb), then turns/seams naturally off it!
  let vx0 = (bxTarget - p0.x) / Math.max(0.2, tEst);

  let sim = simulateDelivery({
    p0, vx0, vy0, vz0, swingAx, lateReverse, dipAy, turnVx, restitution, pitchFriction, drag,
  });

  for (let iter = 0; iter < 6; iter++) {
    const zErr = zb - sim.bounce.z;
    vy0 += zErr * (spin ? 0.55 : 0.72);
    const bxErr = bxTarget - sim.bounce.x;
    vx0 += (bxErr / Math.max(0.18, sim.t1)) * 0.88;
    sim = simulateDelivery({
      p0, vx0, vy0, vz0, swingAx, lateReverse, dipAy, turnVx, restitution, pitchFriction, drag,
    });
  }

  const releaseAngle = Math.atan2(vx0, vz0);
  const preBounceAngle = Math.atan2(sim.preV.x, Math.max(1, sim.preV.z));
  const postBounceAngle = Math.atan2(sim.v2.x, Math.max(1, sim.v2.z));
  const swingDeg = Math.abs((preBounceAngle - releaseAngle) * (180 / Math.PI));
  const turnDeg = Math.abs((postBounceAngle - preBounceAngle) * (180 / Math.PI));
  const movementDeg = movementKind === "turn" || movementKind === "seam" ? turnDeg : swingDeg;

  const spinRpm = spin ? 2050 + acc * 500 : 1250 + acc * 300;
  const wMag = (spinRpm * Math.PI * 2) / 60;
  const turnDir = Math.sign(turnVx || 1) * u.hs;
  const omega: Vec = spin
    ? { x: dipAy < 0 ? wMag * 0.55 : -wMag * 0.65, y: turnDir * wMag * 0.7, z: turnDir * wMag * 0.45 }
    : { x: -wMag * Math.cos(seamTilt), y: wMag * Math.sin(seamTilt) * u.hs, z: 0 };

  const wide = Math.abs(sim.xs) > 0.92 || (sim.xs * u.hs < -0.58);

  return {
    name: u.variation,
    style,
    kph,
    releaseSide,
    p0,
    bounce: sim.bounce,
    t1: sim.t1,
    v: { x: vx0, y: vy0, z: vz0 },
    ax: swingAx,
    v2: sim.v2,
    xs: sim.xs,
    ys: sim.ys,
    wide,
    noball: u.overstep,
    spin,
    short: sim.bounce.z < -8.0,
    full: sim.bounce.z > -4.3,
    movementDeg: Math.round(movementDeg * 10) / 10,
    movementKind,
    omega,
    seamTilt: seamTilt * u.hs,
    samples: sim.samples,
  };
}

// ---------- ball off the bat ----------
export const STEP = 1 / 120;
export interface Path { p: Vec[]; bounced: number; rope: number; carry: number }
const DRAG = 0.0064;

export function flightPath(p0: Vec, v0: Vec, R: number, backspin = 0, sidespin = 0): Path {
  const p: Vec[] = [];
  let { x, y, z } = p0;
  let { x: vx, y: vy, z: vz } = v0;
  let bounced = -1;
  let rope = -1;
  let rolling = false;
  let carry = 0;

  for (let i = 0; i < 120 * 11; i++) {
    p.push({ x, y, z });
    const sp = Math.hypot(vx, vy, vz);
    if (rolling) {
      const h = Math.hypot(vx, vz);
      if (h < 0.14) break;
      const k = Math.max(0, h - 2.7 * STEP) / h;
      vx *= k;
      vz *= k;
    } else {
      const horiz = Math.max(0.1, Math.hypot(vx, vz));
      const liftY = backspin * horiz * 0.02;
      const sideX = (-vz / horiz) * sidespin * horiz * 0.018;
      const sideZ = (vx / horiz) * sidespin * horiz * 0.018;
      vx += (-DRAG * sp * vx + sideX) * STEP;
      vz += (-DRAG * sp * vz + sideZ) * STEP;
      vy += (-G - DRAG * sp * vy + liftY) * STEP;
    }
    x += vx * STEP;
    z += vz * STEP;
    if (!rolling) y += vy * STEP;
    if (!rolling && y < R_BALL) {
      y = R_BALL;
      if (bounced < 0) {
        bounced = i;
        carry = Math.hypot(x - p0.x, z - p0.z);
      }
      if (Math.abs(vy) < 0.95) {
        rolling = true;
        vy = 0;
      } else {
        // Friction can only take as much pace as the ball's downward punch allows,
        // so a skimming drive races on while a skier sits up.
        const h = Math.hypot(vx, vz);
        const keep = Math.max(0.7, 1 - (0.42 * 1.45 * Math.abs(vy)) / Math.max(1, h));
        vy = -vy * 0.45;
        vx *= keep;
        vz *= keep;
        backspin *= 0.4;
        sidespin *= 0.5;
      }
    }
    const rr = Math.hypot(x, z - CENTRE_Z);
    if (rope < 0 && rr >= R) rope = i;
    if (rope >= 0 && bounced >= 0 && rr > R + 3.4) break;
  }
  return { p, bounced, rope, carry };
}

export type Quality = "perfect" | "good" | "ok" | "edge" | "miss";
export type ShotAnim =
  | "drive_straight"
  | "drive_cover"
  | "drive_on"
  | "cut"
  | "pull"
  | "hook"
  | "sweep"
  | "flick"
  | "loft_straight"
  | "loft_off"
  | "loft_leg"
  | "helicopter"
  | "scoop"
  | "defense";

export interface HitInput {
  err: number; // seconds, + late
  window: number;
  power: number;
  intent: ShotIntent;
  aim: number; // radians, 0 straight, + off side
  rel: number; // ball x relative to batter body, in right-hand frame
  y: number;
  kph: number;
  short: boolean;
  full: boolean;
  adv: number;
  batPower: number;
  movementDeg?: number; // extra swing/turn difficulty
  onStumps?: boolean; // would have hit the stumps
}

export interface HitResult {
  q: Quality;
  theta: number;
  elev: number;
  speed: number;
  name: string;
  anim: ShotAnim;
  backspin: number;
  sidespin: number;
  inside?: boolean;
  u: number; // where it met the blade: -1 inside edge .. 0 middle .. +1 outside edge
  v: number; // -1 toe .. 0 sweet spot .. +1 splice
}

/**
 * Bat meets ball. Nothing here is a dice roll: where you aim, when you swing and how well the shot
 * suits the ball decide where on the blade it lands, and that decides everything else.
 *   early -> dragged towards leg and in the air, late -> squarer on the off side.
 */
export function resolveHit(h: HitInput): HitResult {
  const loft = h.intent === "loft";
  const defense = h.intent === "defense";
  const dg = Math.PI / 180;
  const aimDeg = h.aim / dg;
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

  // Footwork: forward to the full ball, back to the short one
  let foot = 0;
  if (h.short && h.adv < -0.08) foot = 0.1;
  else if (h.short && h.adv > 0.4) foot = -0.13;
  else if (h.full && h.adv > 0.1) foot = 0.1;
  else if (h.full && h.adv < -0.25) foot = -0.1;

  const movePenalty = defense ? 0 : Math.min(0.08, (h.movementDeg ?? 0) * 0.008);
  const effWindow = h.window * (defense ? 1.45 : loft ? 0.94 : 1) * (1 + foot - movePenalty);
  const a = h.err / Math.max(0.08, effWindow); // signed, + late
  const reach = Math.max(0, Math.abs(h.rel - 0.08) - (defense ? 0.68 : 0.6));

  // Hitting across the line: only penalise extreme cross-line swings at balls far outside the body
  const across = defense ? 0
    : aimDeg < -45 ? Math.max(0, h.rel - 0.34) * 0.38
    : aimDeg > 45 && aimDeg < 125 ? Math.max(0, -0.18 - h.rel) * 0.48
    : 0;
  const eff = Math.max(0, Math.abs(a) + reach * 0.65 + across - Math.max(0, foot) * 0.22);
  const late = h.err >= 0;
  const v = clamp((h.y - 0.62) * 0.8, -1, 0.9);
  const u = clamp((late ? 1 : -1) * (eff / 0.84), -1.3, 1.3);
  const vIn = (h.kph / 3.6) * 0.86;

  if (eff >= 1 || reach > 0.75) {
    return { q: "miss", theta: 0, elev: 0, speed: 0, name: "Beaten", anim: selectAnim(aimDeg, h, "miss"), backspin: 0, sidespin: 0, u, v };
  }

  if (eff > 0.84) {
    const e = (eff - 0.84) / 0.16; // 0 thick .. 1 feather
    if (late) {
      return {
        q: "edge", theta: lerp(126, 178, e) * dg, elev: clamp((h.y - 0.5) * 11 + (loft ? 9 : 2), -3, 24) * dg,
        speed: vIn * lerp(0.62, 0.9, e) * (defense ? 0.75 : 1), name: e > 0.5 ? "Thin outside edge" : "Thick outside edge",
        anim: selectAnim(aimDeg, h, "edge"), backspin: 0.4, sidespin: 0.8, u, v,
      };
    }
    if (loft || h.short) {
      return {
        q: "edge", theta: (aimDeg > 20 ? 50 : -70 - 45 * e) * dg, elev: lerp(50, 70, e) * dg, speed: lerp(23, 17, e),
        name: "Top edge", anim: h.short ? "pull" : "loft_leg", backspin: 1.5, sidespin: -0.6, u, v,
      };
    }
    if (e > 0.65 && h.onStumps && !defense) {
      return { q: "edge", theta: 0, elev: 0, speed: 0, name: "Chopped on", anim: "drive_straight", backspin: 0, sidespin: 0, inside: true, u, v };
    }
    return {
      q: "edge", theta: -lerp(105, 160, e) * dg, elev: -3 * dg, speed: vIn * lerp(0.4, 0.65, e),
      name: "Inside edge", anim: selectAnim(aimDeg, h, "edge"), backspin: 0, sidespin: -1.1, u, v,
    };
  }

  const q: Quality = eff < 0.28 ? "perfect" : eff < 0.62 ? "good" : "ok";
  const theta = clamp(h.aim + a * (defense ? 10 : 30) * dg, -170 * dg, 174 * dg);
  const deg = theta / dg;
  const at = Math.abs(deg);

  if (defense) {
    return {
      q, theta, elev: -7 * dg, speed: clamp(8.5 - 5 * eff + vIn * 0.05, 3.5, 10), name: h.adv < -0.1 ? "Back-foot defense" : "Forward defense",
      anim: "defense", backspin: -0.4, sidespin: 0, u, v,
    };
  }

  // Bat-ball collision: exit = e*vBall + (1+e)*vBat, where e (apparent restitution) is ~0.21 in the
  // middle and falls to nothing out towards the edges.
  const e = 0.21 - 0.36 * eff * eff;
  const vBat = (loft ? 25.6 : 22.5) * h.power * h.batPower * (1 + foot * 0.4);
  let speed = (e * vIn + (1 + e) * vBat) * (1 - (loft ? 0.2 : 0.14) * eff);
  // Glances, late cuts and ramps use the bowler's pace rather than the swing
  if (at > 118) speed = lerp(speed, Math.min(speed, vIn * 0.8 + 4), clamp((at - 118) / 25, 0, 1));

  const early = Math.max(0, -a), behind = Math.max(0, a);
  let elev: number, backspin = -0.2, sidespin = 0;
  if (loft) {
    elev = 31 + early * 24 - behind * 9 + Math.max(0, eff - 0.54) * 45 + rnd(-1.2, 1.2);
    backspin = lerp(2.1, 0.6, eff / 0.78);
    sidespin = Math.sin(theta) * eff * 0.8;
    if (h.y < 0.15 && q !== "perfect") { elev *= 0.6; speed *= 0.88; } // digging out a yorker
  } else {
    elev = -4 + early * 17 + behind * 3 + rnd(-0.8, 0.8);
    if (h.y > 1.3) { elev += 7; speed *= 0.9; }
  }
  return { q, theta, elev: elev * dg, speed, name: shotName(deg, h, q), anim: selectAnim(deg, h, q), backspin, sidespin, u, v };
}

function selectAnim(d: number, h: HitInput, q: Quality): ShotAnim {
  if (h.intent === "defense") return "defense";
  const l = h.intent === "loft";
  if (h.y < 0.24 && l && d < -6 && d > -82 && q === "perfect") return "helicopter";
  if (l && (d < -125 || d > 130)) return "scoop";
  if (d > 68) return "cut";
  if (d > 24) return l ? "loft_off" : "drive_cover";
  if (d > -20) return l ? "loft_straight" : "drive_straight";
  if (d > -68) {
    if (h.short || h.y > 1.05) return "pull";
    return l ? "loft_leg" : d > -36 ? "drive_on" : "flick";
  }
  if (h.y > 1.15) return "hook";
  if (h.short) return "pull";
  return d < -95 ? "sweep" : l ? "loft_leg" : "flick";
}

function shotName(d: number, h: HitInput, q: Quality): string {
  if (h.intent === "defense") return h.adv < -0.1 ? "Back-foot defense" : "Forward defense";
  if (h.power < 0.6 && h.intent === "ground" && Math.abs(d) < 60) return "Soft push";
  const l = h.intent === "loft";
  if (h.y < 0.24 && l && d < -6 && d > -82 && q === "perfect") return "Helicopter shot";
  if (d > 125) return l ? "Ramp over third" : "Late cut";
  if (d > 68) return h.short ? (l ? "Upper cut" : "Square cut") : l ? "Slash over point" : "Square drive";
  if (d > 28) return l ? "Inside-out over cover" : "Cover drive";
  if (d > 9) return l ? "Lofted over long-off" : "Off drive";
  if (d > -9) return l ? "Straight down the ground" : "Straight drive";
  if (d > -32) return l ? "Over long-on" : "On drive";
  if (d > -75) return h.short ? "Pull shot" : l ? "Slog over midwicket" : "Flick off the pads";
  if (d > -125) return h.y > 1.18 ? "Hook shot" : l ? "Slog sweep" : "Sweep";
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

// ---------- Tactical Cricket Field Plans (9 fielders + bowler + keeper = 11) ----------
// [spotName, angle deg (+ = off side), distance m; >45 snaps to boundary rope]
export type FieldSpot = [string, number, number];

export const FIELD_PLANS: Record<FieldPlanId, FieldPlan> = {
  pp_attack: {
    id: "pp_attack",
    label: "Attacking New Ball",
    note: "Two slips and gully in for the outside edge.",
    spots: [
      ["First slip", 172, 16.2], ["Second slip", 165, 16.6], ["Gully", 138, 16],
      ["Point", 84, 26], ["Cover", 46, 27], ["Mid-off", 18, 28],
      ["Mid-on", -19, 28], ["Midwicket", -58, 26], ["Fine leg", -146, 60],
    ],
  },
  pp_contain: {
    id: "pp_contain",
    label: "Powerplay Ring",
    note: "Tight 30-yard ring with two out on the ropes.",
    spots: [
      ["Slip", 171, 16.2], ["Point", 86, 26], ["Cover", 50, 27],
      ["Mid-off", 17, 29], ["Mid-on", -18, 29], ["Midwicket", -56, 26],
      ["Square leg", -92, 26], ["Deep third", 146, 60], ["Deep square", -104, 60],
    ],
  },
  offside_trap: {
    id: "offside_trap",
    label: "Off-Side Trap",
    note: "Captain packs the off side to choke the cover drive.",
    spots: [
      ["Slip", 171, 16.2], ["Point", 88, 26], ["Deep point", 78, 60],
      ["Cover", 46, 26], ["Deep cover", 52, 60], ["Long-off", 16, 60],
      ["Mid-on", -22, 27], ["Midwicket", -62, 28], ["Third man", 145, 60],
    ],
  },
  legside_trap: {
    id: "legside_trap",
    label: "Leg-Side Boundary Guard",
    note: "Four on the leg-side rope, the legal five on that side.",
    spots: [
      ["Point", 86, 27], ["Cover", 44, 27], ["Mid-off", 16, 28],
      ["Long-on", -18, 60], ["Deep midwicket", -54, 60], ["Extra cover", 32, 27],
      ["Deep square", -88, 60], ["Midwicket", -42, 25], ["Fine leg", -138, 60],
    ],
  },
  bouncer_trap: {
    id: "bouncer_trap",
    label: "Short-Ball Trap",
    note: "Hookers and pullers beware: deep square and fine leg back.",
    spots: [
      ["Deep fine leg", -142, 60], ["Deep square", -88, 60], ["Deep midwicket", -62, 60],
      ["Short leg", -114, 11], ["Mid-on", -20, 28], ["Mid-off", 18, 28],
      ["Cover", 48, 27], ["Deep point", 84, 60], ["Third man", 144, 60],
    ],
  },
  spin_attack: {
    id: "spin_attack",
    label: "Attacking Spin Web",
    note: "Slip and catching cover waiting for the turn.",
    spots: [
      ["Slip", 162, 4.8], ["Silly point", 104, 5.2], ["Cover", 48, 25],
      ["Mid-off", 15, 27], ["Long-on", -17, 60], ["Deep midwicket", -56, 60],
      ["Midwicket", -40, 24], ["Deep square", -96, 60], ["Short fine", -140, 22],
    ],
  },
  spin_defensive: {
    id: "spin_defensive",
    label: "Spin Spread",
    note: "Five out on the fence to cut off big hits.",
    spots: [
      ["Point", 88, 26], ["Deep cover", 58, 60], ["Long-off", 15, 60],
      ["Long-on", -16, 60], ["Deep midwicket", -56, 60], ["Deep square", -98, 60],
      ["Short third", 140, 24], ["Cover", 38, 26], ["Short fine", -138, 24],
    ],
  },
  straight_guard: {
    id: "straight_guard",
    label: "Straight Six Guard",
    note: "Long-off and long-on straight back on the rope.",
    spots: [
      ["Long-off", 12, 60], ["Long-on", -12, 60], ["Deep cover", 56, 60],
      ["Deep midwicket", -58, 60], ["Point", 88, 26], ["Cover", 42, 26],
      ["Midwicket", -44, 26], ["Short third", 144, 24], ["Fine leg", -146, 60],
    ],
  },
  death_yorker: {
    id: "death_yorker",
    label: "Death Over Spread",
    note: "Boundary riders deep everywhere for the final overs.",
    spots: [
      ["Deep point", 76, 60], ["Extra cover", 38, 27], ["Long-off", 16, 60],
      ["Long-on", -16, 60], ["Deep midwicket", -52, 60], ["Deep square", -94, 60],
      ["Short third", 142, 24], ["Short fine", -140, 24], ["Midwicket", -42, 26],
    ],
  },
  ring_squeeze: {
    id: "ring_squeeze",
    label: "Inner Ring Squeeze",
    note: "Fielders in close to strangle singles.",
    spots: [
      ["Slip", 171, 16.2], ["Point", 84, 23], ["Cover", 48, 23],
      ["Mid-off", 17, 24], ["Mid-on", -18, 24], ["Midwicket", -54, 23],
      ["Square leg", -92, 23], ["Deep midwicket", -62, 60], ["Deep cover", 58, 60],
    ],
  },
};

/** Captain dynamically picks the smartest cricket field based on phase, bowler, and batter's recent wagon wheel! */
export function chooseFieldPlan(opts: {
  phase: "pp" | "mid" | "death";
  spin: boolean;
  recentShots: { deg: number; runs: number }[];
  lastBoundary: number;
  ballsInOver: number;
  wkts: number;
}): FieldPlan {
  const { phase, spin, recentShots, lastBoundary, wkts } = opts;

  // Powerplay: strictly max 2 fielders outside the 30-yard circle
  if (phase === "pp") {
    if (spin) return FIELD_PLANS.pp_contain; // one slip is plenty for a spinner
    const scoredFast = recentShots.slice(-4).reduce((s, x) => s + x.runs, 0) >= 12;
    return FIELD_PLANS[scoredFast || wkts < 1 && lastBoundary >= 4 ? "pp_contain" : "pp_attack"];
  }

  if (phase === "death") {
    return FIELD_PLANS.death_yorker;
  }

  // Analyze batter's scoring zones from last 5 scoring shots
  const hot = recentShots.slice(-5).filter((s) => s.runs >= 2);
  let offScore = 0, legScore = 0, straightScore = 0;
  for (const s of hot) {
    if (Math.abs(s.deg) <= 22) straightScore += s.runs;
    else if (s.deg > 22) offScore += s.runs;
    else legScore += s.runs;
  }

  if (spin) {
    if (offScore >= 8) return FIELD_PLANS.offside_trap;
    if (legScore >= 8) return FIELD_PLANS.legside_trap;
    if (straightScore >= 8) return FIELD_PLANS.spin_defensive;
    return hot.length >= 2 && lastBoundary >= 4 ? FIELD_PLANS.spin_defensive : FIELD_PLANS.spin_attack;
  }

  if (offScore >= 8 && offScore >= legScore) return FIELD_PLANS.offside_trap;
  if (legScore >= 8 && legScore > offScore) return FIELD_PLANS.legside_trap;
  if (straightScore >= 8) return FIELD_PLANS.straight_guard;
  if (lastBoundary === 6 && Math.random() < 0.55) return FIELD_PLANS.bouncer_trap;
  if (hot.length === 0) return FIELD_PLANS.ring_squeeze;
  return FIELD_PLANS.straight_guard;
}

/** The 30-yard circle: two 27.43 m semicircles on the middle stumps, joined by straight lines. */
export const RING = 27.43;
export const inRing = (x: number, z: number) => Math.hypot(x, z - clamp(z, -PITCH, 0)) <= RING;

/** Where the wicketkeeper stands: up to the stumps for spin, well back for the quicks. */
export const keeperDepth = (type: BowlType) => (type === "fast" ? 14 : type === "off" || type === "leg" ? 1.55 : 11);

export function spotToWorld(s: FieldSpot, hs: number, R: number, keeperZ = 14) {
  const a = (s[1] * Math.PI) / 180;
  const dx = Math.sin(a) * hs, dz = -Math.cos(a);
  let d = s[2];
  if (d > 45) {
    // boundary rider, a few metres in from the rope
    const zc = -1 - CENTRE_Z;
    const r = R - 5;
    const b = dz * zc;
    d = -b + Math.sqrt(b * b - zc * zc + r * r);
  } else if (d > 20) {
    // ring fielder, just inside the circle in his direction (so mid-off is ~45 m from the bat, as in life)
    let edge = 20;
    while (inRing(dx * edge, -1 + dz * edge)) edge += 0.25;
    d = Math.min(edge - 1.2, edge * (d / 27.4));
  } else if (d > 8 && /slip|gully/i.test(s[0]) && keeperZ < 14) {
    d *= keeperZ < 3 ? 0.32 : keeperZ / 14;
  }
  return { x: dx * d, z: -1 + dz * d };
}
