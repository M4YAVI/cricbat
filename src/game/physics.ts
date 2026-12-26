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

export interface Delivery {
  name: string;
  style: DeliveryStyle;
  kph: number;
  p0: Vec;
  bounce: Vec;
  t1: number;
  v: Vec; // initial velocity
  ax: number; // peak lateral air acceleration
  v2: Vec; // velocity immediately after pitch bounce
  xs: number; // x at stumps (z=0)
  ys: number; // y at stumps (z=0)
  wide: boolean;
  noball: boolean;
  spin: boolean;
  short: boolean;
  full: boolean;
  /** Lateral deviation in degrees (swing in air or turn/seam off pitch) for HUD telemetry */
  movementDeg: number;
  movementKind: "swing" | "reverse" | "seam" | "turn" | "straight";
  /** 3D angular velocity in rad/s for realistic ball seam/spin rendering */
  omega: Vec;
  /** Seam tilt angle in radians for pace/swing rendering */
  seamTilt: number;
  /** Pre-simulated 240 Hz trajectory samples from release past the keeper */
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

function simulateDelivery(sp: SimParams): { samples: Vec[]; bounce: Vec; t1: number; v2: Vec; xs: number; ys: number } {
  const samples: Vec[] = [];
  let { x, y, z } = sp.p0;
  let vx = sp.vx0;
  let vy = sp.vy0;
  let vz = sp.vz0;
  let bounced = false;
  let t1 = 0;
  let bounce: Vec = { x, y: R_BALL, z: -6 };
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

    // Aerodynamic forces: conventional swing peaks progressively; reverse swing whips late in flight
    let ax = -dragF * vx;
    let ay = -G - dragF * vy;
    const az = -dragF * vz;

    if (!bounced) {
      const progress = clamp((z - sp.p0.z) / Math.max(1, -2.5 - sp.p0.z), 0, 1);
      const swingProfile = sp.lateReverse
        ? Math.pow(progress, 2.6) * 2.4
        : 0.45 + 0.95 * progress;
      ax += sp.swingAx * swingProfile;
      ay += sp.dipAy * (0.65 + 0.7 * progress);
    } else {
      // subtle residual lateral fade/drift after pitching
      ax += sp.swingAx * 0.14;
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
        // Pitch bite: friction slows forward speed, spin/seam imparts lateral kick, topspin/backspin modifies bounce
        vx = vx * 0.78 + sp.turnVx;
        vz = vz * sp.pitchFriction;
        vy = Math.abs(vy) * sp.restitution;
        v2 = { x: vx, y: vy, z: vz };
      } else if (subBounces < 4) {
        subBounces++;
        vy = Math.abs(vy) * 0.44;
        vx *= 0.86;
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

    if (z > 15.5) {
      samples.push({ x, y, z });
      break;
    }
  }

  return { samples, bounce, t1, v2, xs, ys };
}

export function planDelivery(
  type: BowlType,
  skill: number,
  venue: Venue,
  phase: "pp" | "mid" | "death",
  hs: number,
  diff: number,
): Delivery {
  const spin = type === "off" || type === "leg";
  const ctl = 1.32 - skill / 165 - diff * 0.06;

  let name = "Good length";
  let style: DeliveryStyle = spin ? "spin" : "pace";
  let movementKind: Delivery["movementKind"] = "straight";
  let kph = 136;
  let zb = -6.4;
  let xs = 0.14;
  let swingAx = 0;
  let lateReverse = false;
  let dipAy = 0;
  let turnVx = 0;
  let restitution = 0.54;
  let pitchFriction = 0.88;
  let seamTilt = 0;
  let spinRpm = 0;
  let omega: Vec = { x: -45, y: 0, z: 0 };

  if (!spin) {
    kph = type === "fast" ? rnd(137, 153) : rnd(122, 136);
    const kind = pick<string>(
      phase === "death"
        ? [["yorker", 30], ["reverse", 18], ["slower", 18], ["bouncer", 14], ["cutter", 12], ["length", 8]]
        : phase === "pp"
          ? [["outswinger", 24], ["inswinger", 22], ["length", 24], ["bouncer", 12], ["full", 10], ["seam", 8]]
          : [["length", 26], ["seam", 16], ["short", 15], ["cutter", 16], ["slower", 13], ["outswinger", 7], ["bouncer", 7]],
    );
    xs = rnd(-0.1, 0.36);
    const sw = venue.swing;

    switch (kind) {
      case "yorker":
        name = "Yorker";
        style = "swing";
        zb = rnd(-2.0, -0.85);
        xs = rnd(-0.11, 0.18);
        swingAx = rnd(-2.6, 2.2) * sw;
        dipAy = -1.6;
        movementKind = Math.abs(swingAx) > 1.4 ? "swing" : "straight";
        break;
      case "reverse":
        name = Math.random() < 0.52 ? "Reverse inswinger" : "Reverse outswinger";
        style = "reverse";
        movementKind = "reverse";
        kph = Math.max(kph, rnd(140, 152));
        lateReverse = true;
        swingAx = (name.includes("in") ? -1 : 1) * rnd(3.8, 6.2) * (0.75 + 0.45 * sw);
        seamTilt = name.includes("in") ? -0.32 : 0.32;
        zb = rnd(-4.2, -1.5);
        xs = name.includes("in") ? rnd(-0.12, 0.14) : rnd(0.1, 0.42);
        break;
      case "slower":
        name = Math.random() < 0.45 ? "Knuckleball" : "Slower ball";
        style = "pace";
        kph -= rnd(22, 32);
        zb = rnd(-6.6, -3.8);
        dipAy = -2.8; // noticeable drop in the air to deceive batters
        restitution = 0.48;
        pitchFriction = 0.84;
        break;
      case "bouncer":
        name = "Bouncer";
        style = "pace";
        zb = rnd(-11.6, -9.8);
        restitution = 0.64;
        xs = rnd(-0.26, 0.28);
        break;
      case "short":
        name = "Back of a length";
        style = "seam";
        zb = rnd(-9.3, -8.0);
        restitution = 0.58;
        turnVx = rnd(-0.9, 0.9);
        movementKind = Math.abs(turnVx) > 0.5 ? "seam" : "straight";
        break;
      case "outswinger":
        name = "Outswinger";
        style = "swing";
        movementKind = "swing";
        swingAx = rnd(3.4, 6.0) * sw;
        seamTilt = 0.36;
        zb = rnd(-6.2, -3.6);
        xs = rnd(0.08, 0.44);
        break;
      case "inswinger":
        name = "Inswinger";
        style = "swing";
        movementKind = "swing";
        swingAx = -rnd(3.4, 6.0) * sw;
        seamTilt = -0.36;
        zb = rnd(-5.8, -3.2);
        xs = rnd(-0.12, 0.22);
        break;
      case "seam":
        name = Math.random() < 0.5 ? "Seam away" : "Seam in";
        style = "seam";
        movementKind = "seam";
        turnVx = (name.includes("away") ? 1 : -1) * rnd(1.3, 2.3) * (0.7 + 0.35 * sw);
        zb = rnd(-7.4, -5.2);
        xs = rnd(-0.08, 0.34);
        break;
      case "cutter":
        name = Math.random() < 0.5 ? "Leg cutter" : "Off cutter";
        style = "seam";
        movementKind = "seam";
        turnVx = (name[0] === "L" ? 1 : -1) * rnd(1.5, 2.7) * (0.75 + 0.3 * venue.turn);
        kph -= rnd(8, 13);
        zb = rnd(-6.8, -4.5);
        pitchFriction = 0.83;
        break;
      case "full":
        name = "Full drive ball";
        style = "swing";
        swingAx = rnd(-2.2, 2.2) * sw;
        movementKind = Math.abs(swingAx) > 1.3 ? "swing" : "straight";
        zb = rnd(-4.2, -2.4);
        break;
      default:
        name = "Good length";
        style = "pace";
        zb = rnd(-7.8, -5.8);
        swingAx = rnd(-1.4, 1.4) * sw;
        turnVx = rnd(-0.6, 0.6);
        movementKind = Math.abs(swingAx) > 1.0 ? "swing" : "straight";
    }
    // Seam backspin (~1200–1600 RPM)
    spinRpm = rnd(1150, 1550);
    const wMag = (spinRpm * Math.PI * 2) / 60;
    omega = { x: -wMag * Math.cos(seamTilt), y: wMag * Math.sin(seamTilt) * hs, z: 0 };
  } else {
    kph = type === "off" ? rnd(82, 95) : rnd(77, 91);
    const kind = pick<string>(
      type === "off"
        ? [["Off break", 52], ["Arm ball", 18], ["Doosra", 16], ["Carrom ball", 14]]
        : [["Leg break", 50], ["Googly", 24], ["Flipper", 13], ["Top spinner", 13]],
    );
    name = kind;
    style = "spin";
    movementKind = "turn";
    zb = rnd(-5.8, -2.8);
    xs = rnd(-0.12, 0.36);
    pitchFriction = 0.78;
    const T = venue.turn * rnd(1.9, 3.4);

    if (kind === "Off break") {
      turnVx = -T;
      swingAx = T * 0.52; // classic Magnus drift away before pitching, then rips back in
      dipAy = -2.6;
      restitution = 0.56;
    } else if (kind === "Doosra" || kind === "Carrom ball") {
      turnVx = T * 0.88;
      swingAx = -T * 0.36;
      dipAy = -2.1;
      restitution = 0.54;
    } else if (kind === "Arm ball") {
      turnVx = rnd(-0.25, 0.25);
      swingAx = -T * 0.55; // drifts in with the arm, slides straight on
      kph += 7;
      dipAy = -1.2;
      restitution = 0.45;
      pitchFriction = 0.85;
      movementKind = "swing";
    } else if (kind === "Leg break") {
      turnVx = T * 1.12;
      swingAx = -T * 0.55; // drifts in toward leg/middle, dips sharply, rips across off
      dipAy = -3.1;
      restitution = 0.61;
    } else if (kind === "Googly") {
      turnVx = -T * 0.96;
      swingAx = -T * 0.32;
      dipAy = -2.5;
      restitution = 0.58;
    } else if (kind === "Flipper") {
      turnVx = rnd(-0.3, 0.3);
      swingAx = 0;
      kph += 11;
      dipAy = 1.6; // backspin Magnus float -> arrives flatter and skids very low
      restitution = 0.36;
      pitchFriction = 0.88;
      movementKind = "straight";
    } else {
      // Top spinner
      turnVx = rnd(-0.35, 0.35);
      swingAx = 0;
      dipAy = -4.2; // heavy overspin dip -> drops short and bounces steep
      restitution = 0.72;
      movementKind = "straight";
    }
    if (Math.random() < 0.08) zb = rnd(-8.6, -7.2); // occasional drag-down

    spinRpm = rnd(1850, 2600);
    const wMag = (spinRpm * Math.PI * 2) / 60;
    const turnDir = Math.sign(turnVx || 1) * hs;
    omega = { x: dipAy < 0 ? wMag * 0.55 : -wMag * 0.65, y: turnDir * wMag * 0.7, z: turnDir * wMag * 0.45 };
  }

  // Mirror lateral physics for left-handed batters so off/leg definitions remain consistent
  turnVx *= hs;
  swingAx *= hs;

  if (Math.random() < 0.11 * ctl) {
    zb += rnd(-1.7, 1.7);
    xs += rnd(-0.28, 0.28);
  }
  const noball = Math.random() < 0.012;
  let wide = false;
  if (Math.random() < 0.036 * ctl) {
    wide = true;
    xs = Math.random() < 0.62 ? rnd(1.08, 1.32) : -rnd(0.72, 0.92);
  }

  restitution = clamp(restitution * (0.97 + (venue.bounce - 1) * 0.72), 0.32, 0.78);
  zb = clamp(zb, -12.2, -0.75);

  const p0: Vec = { x: (spin ? 0.42 : 0.48) * (Math.random() < 0.15 ? -1 : 1), y: spin ? 2.04 : 2.15, z: -18.6 };
  const vz0 = (kph / 3.6) * 0.95;
  const targetX = xs * hs;
  const drag = spin ? 0.0052 : 0.0046;

  // Solve initial vy0 and vx0 iteratively against the full aerodynamic simulator so bounce z and stump x hit targets accurately
  let tEst = (zb - p0.z) / vz0;
  let vy0 = (R_BALL - p0.y + 0.5 * (G - dipAy) * tEst * tEst) / tEst;
  let vx0 = (targetX - p0.x) / ((0 - p0.z) / vz0);

  let sim = simulateDelivery({
    p0, vx0, vy0, vz0, swingAx, lateReverse, dipAy, turnVx, restitution, pitchFriction, drag,
  });

  for (let iter = 0; iter < 6; iter++) {
    const zErr = zb - sim.bounce.z;
    // Lower vy0 makes the ball pitch earlier (more negative z); higher vy0 pitches fuller
    vy0 += zErr * (spin ? 0.55 : 0.72);
    const xErr = targetX - sim.xs;
    const totalT = Math.max(0.25, timeAtZSamples(sim.samples, 0));
    vx0 += (xErr / totalT) * 0.88;
    sim = simulateDelivery({
      p0, vx0, vy0, vz0, swingAx, lateReverse, dipAy, turnVx, restitution, pitchFriction, drag,
    });
  }

  // Compute readable lateral movement angle in degrees for HUD telemetry
  const preVecX = sim.bounce.x - p0.x;
  const preVecZ = Math.max(1, sim.bounce.z - p0.z);
  const preAngle = Math.atan2(preVecX, preVecZ);
  const postAngle = Math.atan2(sim.v2.x, Math.max(1, sim.v2.z));
  const turnDeg = Math.abs((postAngle - preAngle) * (180 / Math.PI));
  const swingDeg = Math.abs(Math.atan2(Math.abs(swingAx) * sim.t1 * 0.5, vz0) * (180 / Math.PI));
  const movementDeg = movementKind === "turn" || movementKind === "seam" ? turnDeg : swingDeg;

  return {
    name,
    style,
    kph,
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
    short: sim.bounce.z < -8.1,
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

// ---------- ball off the bat ----------
export const STEP = 1 / 120;
export interface Path { p: Vec[]; bounced: number; rope: number; carry: number }
const DRAG = 0.0062;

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
      // Lush outfield turf decelerates smoothly
      const k = Math.max(0, h - 2.85 * STEP) / h;
      vx *= k;
      vz *= k;
    } else {
      const horiz = Math.max(0.1, Math.hypot(vx, vz));
      // Backspin Magnus lift gives middled lofted sixes authentic soaring carry; sidespin bends sliced edges
      const liftY = backspin * horiz * 0.022;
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
        vy = -vy * 0.43;
        vx *= 0.87;
        vz *= 0.87;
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
  adv: number; // footwork advance (+ forward, - back)
  batPower: number;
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
}

export function resolveHit(h: HitInput): HitResult {
  const loft = h.intent === "loft";
  const defense = h.intent === "defense";
  const dg = Math.PI / 180;

  // Footwork matching: stepping forward helps full/good balls; pressing back helps short/bouncer balls
  let footBonus = 0;
  if (h.short && h.adv < -0.1) footBonus = 0.08;
  else if (h.short && h.adv > 0.45) footBonus = -0.11; // charging into a bouncer is risky
  else if (h.full && h.adv > 0.12) footBonus = 0.09;
  else if (h.full && h.adv < -0.25) footBonus = -0.07;

  // Defensive shots have a more forgiving timing window
  const effWindow = h.window * (defense ? 1.38 : 1 + footBonus);
  const a = Math.abs(h.err) / Math.max(0.05, effWindow);

  // Reach: batter center is offset ~0.42m to leg of middle stump, so ball rel near 0.45 is right in the slot
  const reach = Math.max(0, Math.abs(h.rel - 0.46) - (defense ? 0.56 : 0.48));
  const eff = a + reach * 0.82 - footBonus * 0.35;

  if (eff >= 1.02 || reach > 0.72) {
    return { q: "miss", theta: 0, elev: 0, speed: 0, name: "Beaten", anim: selectAnim(h.aim / dg, h, "miss"), backspin: 0, sidespin: 0 };
  }

  const late = h.err > 0;

  if (eff > 0.78) {
    if (!defense && Math.random() < 0.08) {
      return { q: "edge", theta: 0, elev: 0, speed: 0, name: "Chopped on", anim: "drive_straight", backspin: 0, sidespin: 0, inside: true };
    }
    if (late || Math.random() < 0.3) {
      const thick = Math.random();
      return {
        q: "edge",
        theta: rnd(138, 174) * dg,
        elev: rnd(-3, loft ? 22 : 13) * dg,
        speed: (defense ? 9 : 15) + 12 * thick + h.kph * 0.04,
        name: "Outside edge",
        anim: selectAnim(h.aim / dg, h, "edge"),
        backspin: 0.4,
        sidespin: 1.4,
      };
    }
    if (loft || h.short) {
      return {
        q: "edge",
        theta: rnd(-140, 55) * dg,
        elev: rnd(46, 70) * dg,
        speed: rnd(13, 20),
        name: "Top edge",
        anim: h.short ? "pull" : "loft_leg",
        backspin: 1.6,
        sidespin: -0.6,
      };
    }
    return {
      q: "edge",
      theta: -rnd(95, 160) * dg,
      elev: rnd(-5, 5) * dg,
      speed: rnd(9, 17),
      name: "Inside edge",
      anim: selectAnim(h.aim / dg, h, "edge"),
      backspin: 0,
      sidespin: -1.1,
    };
  }

  const q: Quality = eff < 0.25 ? "perfect" : eff < 0.52 ? "good" : "ok";
  const f = q === "perfect" ? 1 : q === "good" ? 0.92 - (eff - 0.25) * 0.45 : 0.79 - (eff - 0.52) * 0.75;

  // Timing shifts direction authentically: early turns squarer to leg, late opens face to off
  let theta = h.aim + Math.sign(h.err) * Math.pow(a, 1.3) * (defense ? 14 : 28) * dg;
  theta = clamp(theta, -168 * dg, 172 * dg);
  const at = Math.abs(theta) / dg;

  if (defense) {
    const speed = clamp((5.5 + 4.5 * f + h.kph * 0.015), 4.5, 11.5);
    const elev = rnd(-6, 1.5) * dg;
    return {
      q,
      theta,
      elev,
      speed,
      name: h.adv < -0.1 ? "Back-foot defense" : "Forward defense",
      anim: "defense",
      backspin: -0.4,
      sidespin: 0,
    };
  }

  // Pace-on-ball bonus for deflections behind square (late cuts, ramps, glides)
  const paceBonus = at > 105 ? h.kph * 0.045 : h.kph * 0.016;
  const footPower = 1 + footBonus * 0.55;
  let speed = (13.2 + 21.8 * h.power + paceBonus) * f * h.batPower * footPower;
  if (at > 125) speed *= 0.88;

  let elev: number;
  let backspin = 0;
  let sidespin = 0;
  if (loft) {
    // Sweet spot launches at classic 28-34 deg six trajectory with soaring backspin; mistimed goes higher & shorter
    elev = (q === "perfect" ? rnd(27, 33) : q === "good" ? rnd(30, 39) : rnd(38, 56)) * dg;
    backspin = q === "perfect" ? 2.2 : q === "good" ? 1.5 : 0.9;
    sidespin = Math.sin(theta) * (q === "ok" ? 0.8 : 0.25);
  } else {
    // Crisp carpet drives stay flat along the turf unless high bouncer or poor timing pops it slightly
    elev = (q === "perfect" ? rnd(-4.5, 2.2) : q === "good" ? rnd(-3.5, 4.5) : rnd(-2, 11)) * dg;
    backspin = -0.2;
  }

  if (h.y < 0.14 && loft && q !== "perfect") {
    elev *= 0.55;
    speed *= 0.88;
  }
  if (h.y > 1.32 && !loft) {
    elev += rnd(3, 10) * dg;
    speed *= 0.9;
  }

  const deg = theta / dg;
  return {
    q,
    theta,
    elev,
    speed,
    name: shotName(deg, h, q),
    anim: selectAnim(deg, h, q),
    backspin,
    sidespin,
  };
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
    const zc = -1 - CENTRE_Z;
    const r = R - 4;
    const b = dz * zc;
    d = -b + Math.sqrt(b * b - zc * zc + r * r);
  }
  return { x: dx * d, z: -1 + dz * d };
}
