import * as THREE from "three";
import type { BatSpec, BowlType, Kit, Player } from "../data/teams";
import type { ShotAnim } from "./physics";
import { batTexture, discTexture, jerseyTexture } from "./textures";

const std = (color: string, rough = 0.82, metal = 0.04) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

const capsule = (r: number, len: number, radial = 12) => {
  const g = new THREE.CapsuleGeometry(r, Math.max(0.01, len - r * 2), 5, radial);
  g.translate(0, -len / 2, 0);
  return g;
};

/** Sculpted athletic V-taper cricket torso with chest/lat contour and subtle collar flare */
function torsoGeo() {
  const g = new THREE.CylinderGeometry(1, 1, 0.62, 28, 16, false);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), yRaw = p.getY(i), z = p.getZ(i);
    const v = yRaw / 0.62 + 0.5; // 0 waist hem, 1 collar
    // Athletic V-taper: trim waist, broad chest/lats, smooth trapezius taper into neck
    const taper =
      v < 0.72
        ? 0.162 + 0.064 * Math.pow(Math.sin((v / 0.72) * Math.PI * 0.5), 0.9)
        : 0.226 * Math.sqrt(Math.max(0.11, 1 - Math.pow((v - 0.72) / 0.29, 2.2)));
    // Chest depth & subtle pec/back sculpt
    const front = z > 0 ? 1 + 0.14 * Math.sin(clamp01((v - 0.35) / 0.48) * Math.PI) : 1 + 0.06 * Math.sin(v * Math.PI);
    const depth = (0.62 + 0.06 * Math.sin(v * Math.PI)) * front;
    p.setX(i, x * taper);
    p.setZ(i, z * taper * depth);
    p.setY(i, yRaw + 0.31);
  }
  g.computeVertexNormals();
  return g;
}

/** Sculpted athletic head with realistic jaw, cheekbones, and cranium */
function headGeo() {
  const g = new THREE.SphereGeometry(0.112, 22, 18);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Elongate head vertically and narrow slightly
    x *= 0.88;
    y *= 1.16;
    z *= 0.98;
    // Taper jaw/chin cleanly
    if (y < -0.02) {
      const k = clamp01((-y - 0.02) / 0.11);
      x *= 1 - 0.26 * k;
      if (z > 0) z += 0.012 * k;
    }
    // Slight brow ridge
    if (y > 0.01 && y < 0.05 && z > 0.06) z += 0.008;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Pro contoured batting pad geometry (curved shin guard + knee bolster) */
function padWingGeo() {
  const g = new THREE.CylinderGeometry(0.095, 0.086, 0.48, 16, 4, true, -Math.PI * 0.52, Math.PI * 1.04);
  g.scale(1.02, 1, 0.72);
  g.computeVertexNormals();
  return g;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

export const UPPER_ARM_LEN = 0.305;
export const FORE_ARM_LEN = 0.295;

const GEO = {
  torso: torsoGeo(),
  collar: new THREE.TorusGeometry(0.072, 0.018, 8, 20).rotateX(Math.PI / 2),
  belt: new THREE.CylinderGeometry(0.168, 0.17, 0.032, 22).scale(1, 1, 0.68),
  deltoid: new THREE.SphereGeometry(0.068, 12, 10),
  upper: capsule(0.056, UPPER_ARM_LEN + 0.025),
  sleeve: new THREE.CylinderGeometry(0.062, 0.056, 0.19, 14).translate(0, -0.095, 0),
  sleeveTrim: new THREE.CylinderGeometry(0.057, 0.057, 0.018, 14).translate(0, -0.185, 0),
  fore: capsule(0.041, FORE_ARM_LEN + 0.015),
  armGuard: new THREE.CylinderGeometry(0.047, 0.044, 0.13, 12, 1, true, -Math.PI * 0.65, Math.PI * 1.3).translate(0, -0.14, 0),
  wristBand: new THREE.CylinderGeometry(0.042, 0.042, 0.042, 12).translate(0, -0.225, 0),
  hand: new THREE.SphereGeometry(0.044, 10, 8).scale(0.88, 1.1, 0.75),
  thigh: capsule(0.088, 0.47, 14),
  shin: capsule(0.064, 0.45, 14),
  shoeUpper: new THREE.CapsuleGeometry(0.048, 0.155, 6, 12).rotateX(Math.PI / 2),
  shoeSole: new THREE.BoxGeometry(0.095, 0.022, 0.255),
  shoeHeel: new THREE.BoxGeometry(0.098, 0.052, 0.085),
  hips: new THREE.CapsuleGeometry(0.128, 0.108, 6, 16).rotateZ(Math.PI / 2),
  head: headGeo(),
  neck: new THREE.CylinderGeometry(0.052, 0.062, 0.11, 12),
  nose: new THREE.ConeGeometry(0.013, 0.036, 6).rotateX(Math.PI * 0.45),
  ear: new THREE.SphereGeometry(0.02, 8, 6).scale(0.45, 1.05, 0.8),
  brow: new THREE.BoxGeometry(0.028, 0.006, 0.008),
  eyeWhite: new THREE.SphereGeometry(0.0125, 8, 8).scale(1.15, 0.82, 0.7),
  pupil: new THREE.SphereGeometry(0.007, 8, 6),
  hair: new THREE.SphereGeometry(0.115, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.91, 1.14, 1.01),
  beard: new THREE.SphereGeometry(0.102, 14, 10, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.56, Math.PI * 0.38).scale(0.89, 1.1, 1.03),
  glassesLens: new THREE.BoxGeometry(0.042, 0.022, 0.008),
  cap: new THREE.SphereGeometry(0.118, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.48).scale(0.94, 1.06, 1.03),
  brim: new THREE.CylinderGeometry(0.106, 0.106, 0.011, 18, 1, false, -Math.PI / 2, Math.PI).scale(0.86, 1, 1.2),
  hat: new THREE.CylinderGeometry(0.215, 0.235, 0.014, 24),
  crown: new THREE.CylinderGeometry(0.102, 0.122, 0.11, 20),
  // Pro aerodynamic cricket helmet + stem-guard + titanium face grille
  helmet: new THREE.SphereGeometry(0.136, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62).scale(0.96, 1.1, 1.1),
  helmetStripe: new THREE.TorusGeometry(0.138, 0.011, 6, 20, Math.PI * 0.65).rotateY(Math.PI / 2),
  stemGuard: new THREE.BoxGeometry(0.15, 0.075, 0.036),
  grilleBar: new THREE.TorusGeometry(0.122, 0.0052, 6, 20, Math.PI * 1.02).rotateX(Math.PI / 2),
  grilleVert: new THREE.CylinderGeometry(0.0042, 0.0042, 0.095, 6),
  strap: new THREE.TorusGeometry(0.102, 0.007, 5, 16, Math.PI).rotateY(Math.PI / 2),
  // Pro multi-bolster batting pads
  padCore: padWingGeo(),
  padKnee: new THREE.CapsuleGeometry(0.072, 0.055, 6, 14).rotateZ(Math.PI / 2).scale(1, 0.85, 0.68),
  padTopHat: new THREE.BoxGeometry(0.15, 0.11, 0.045),
  padRoll: new THREE.CapsuleGeometry(0.019, 0.13, 5, 10).rotateZ(Math.PI / 2),
  padStrap: new THREE.CylinderGeometry(0.071, 0.071, 0.028, 16),
  // Pro batting glove (palm + segmented padded fingers + wrist cuff)
  glovePalm: new THREE.BoxGeometry(0.072, 0.09, 0.044),
  gloveRoll: new THREE.CapsuleGeometry(0.013, 0.054, 4, 8).rotateZ(Math.PI / 2),
  gloveCuff: new THREE.CylinderGeometry(0.045, 0.048, 0.042, 12),
  blob: new THREE.PlaneGeometry(1.18, 0.96).rotateX(-Math.PI / 2),
};

let blobMat: THREE.MeshBasicMaterial | null = null;

/**
 * Pro high-spine English willow cricket bat.
 * Coordinate convention:
 * - Origin (0, 0, 0) = center of hands on the handle (top hand at y=+0.065, bottom hand at y=-0.045)
 * - Handle runs from y = +0.145 (butt cap) to y = -0.15 (shoulders)
 * - Blade runs from y = -0.15 down to y = -0.735 (toe)
 * - Flat striking FACE faces -Z; thick spine ridge faces +Z
 */
export function makeBat(spec: BatSpec): THREE.Group {
  const g = new THREE.Group();
  const t = batTexture(spec);
  const wood = std(spec.wood, 0.48, 0.03);
  const face = new THREE.MeshStandardMaterial({ map: t, roughness: 0.38, metalness: 0.04 });
  const gripMat = std(spec.grip, 0.72, 0.05);
  const accentMat = std(spec.accent, 0.5, 0.12);
  const toeMat = std("#181b20", 0.75, 0.05);

  const s = new THREE.Shape();
  s.moveTo(-0.054, -0.575);
  s.quadraticCurveTo(-0.052, -0.604, -0.022, -0.608);
  s.lineTo(0.022, -0.608);
  s.quadraticCurveTo(0.052, -0.604, 0.054, -0.575);
  s.lineTo(0.054, -0.042);
  s.quadraticCurveTo(0.049, -0.008, 0.018, 0.015);
  s.lineTo(-0.018, 0.015);
  s.quadraticCurveTo(-0.049, -0.008, -0.054, -0.042);

  const blade = new THREE.ExtrudeGeometry(s, {
    depth: 0.032,
    bevelEnabled: true,
    bevelSize: 0.0045,
    bevelThickness: 0.0065,
    bevelSegments: 2,
    curveSegments: 8,
  });
  const p = blade.attributes.position, uv = blade.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
    uv.setXY(i, 0.5 + ((pz > 0.016 ? 1 : -1) * px) / 0.12, 1 + (py - 0.015) / 0.625);
    // Pronounced pro English willow high spine + slight concaving near edges
    if (pz > 0.02) {
      const sweet = Math.sin(clamp01(-py / 0.58) * Math.PI);
      const ridge = Math.max(0, 1 - Math.abs(px) / 0.054);
      p.setZ(i, pz + (0.012 + 0.026 * sweet) * Math.pow(ridge, 1.35));
    }
  }
  blade.computeVertexNormals();

  const bladeMesh = new THREE.Mesh(blade, [face, wood]);
  bladeMesh.position.set(0, -0.135, -0.018);
  bladeMesh.castShadow = true;

  // Rubber toe guard cap at the very bottom
  const toe = new THREE.Mesh(new THREE.BoxGeometry(0.104, 0.024, 0.036), toeMat);
  toe.position.set(0, -0.735, -0.001);

  // Semi-oval cane handle with ribbed chevron grip rings + butt cap
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.0175, 0.3, 14), gripMat);
  handle.position.y = 0.005;
  handle.castShadow = true;

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0175, 0.0165, 0.016, 14), accentMat);
  cap.position.y = 0.155;

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0195, 0.021, 0.02, 14), accentMat);
  collar.position.y = -0.138;

  g.add(bladeMesh, toe, handle, cap, collar);
  for (let i = 0; i < 10; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0172, 0.0022, 5, 14).rotateX(Math.PI / 2), i % 3 === 0 ? accentMat : gripMat);
    ring.position.y = -0.115 + i * 0.027;
    g.add(ring);
  }
  return g;
}

export interface HumanOpts {
  kit: Kit;
  player: Player;
  short: string;
  role: "field" | "keeper" | "umpire" | "batter";
  bat?: BatSpec;
}

export interface BatterPoseState {
  t: number;
  hs: number; // +1 righty, -1 lefty
  phase: "stance" | "ready" | "backlift" | "swing" | "follow" | "run";
  backliftK: number; // 0..1 as bowler runs in
  adv: number; // footwork forward/back (-0.45..1.7)
  px: number; // crease lateral shuffle (-0.6..0.6)
  aim: number; // shot aim rad (0 straight, + off)
  shotAnim: ShotAnim;
  swingK: number; // 0..1 pre-contact, >1 follow-through seconds
  runP: number; // 0..1 running progress
  loft: boolean;
  hitPos?: { x: number; y: number; z: number };
}

interface BatTransform {
  p: THREE.Vector3;
  q: THREE.Quaternion;
}

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _vE = new THREE.Vector3();
const _vF = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _qTmp = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _down = new THREE.Vector3(0, -1, 0);

function makeBatPose(
  px: number, py: number, pz: number,
  dx: number, dy: number, dz: number,
  fx: number, fy: number, fz: number,
): BatTransform {
  // Blade toe points along D = (dx,dy,dz), so bat local +Y = -D
  const yAx = new THREE.Vector3(dx, dy, dz).normalize().negate();
  // Bat flat face is local -Z, so local +Z = -face
  const zAx = new THREE.Vector3(fx, fy, fz).negate();
  zAx.addScaledVector(yAx, -zAx.dot(yAx));
  if (zAx.lengthSq() < 1e-5) zAx.set(0, 0, 1);
  zAx.normalize();
  const xAx = new THREE.Vector3().crossVectors(yAx, zAx).normalize();
  return {
    p: new THREE.Vector3(px, py, pz),
    q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAx, yAx, zAx)),
  };
}

function lerpBat(a: BatTransform, b: BatTransform, k: number): BatTransform {
  return {
    p: a.p.clone().lerp(b.p, k),
    q: a.q.clone().slerp(b.q, k),
  };
}

export class Humanoid {
  root = new THREE.Group();
  hips = new THREE.Group();
  torso = new THREE.Group();
  head = new THREE.Group();
  armL = new THREE.Group(); armR = new THREE.Group();
  elL = new THREE.Group(); elR = new THREE.Group();
  legL = new THREE.Group(); legR = new THREE.Group();
  knL = new THREE.Group(); knR = new THREE.Group();
  bat: THREE.Group | null = null;
  batRig: THREE.Group | null = null;
  private batParent: "hand" | "rig" = "hand";
  phase = Math.random() * 10;
  private own: { dispose(): void }[] = [];

  constructor(o: HumanOpts) {
    const { kit, player } = o;
    const ump = o.role === "umpire";
    const batter = o.role === "batter";
    const keeper = o.role === "keeper";
    const map = ump ? null : jerseyTexture(kit, player.name, player.num, o.short);
    const shirt = new THREE.MeshStandardMaterial(map ? { map, roughness: 0.78, metalness: 0.02 } : { color: "#1d2633", roughness: 0.82 });
    const sleeve = std(ump ? "#1d2633" : kit.pattern === "halves" || kit.pattern === "shoulders" ? kit.alt : kit.base, 0.78);
    const pants = std(ump ? "#13171d" : kit.pants, 0.84);
    const skin = std(player.skin, 0.64, 0.02);
    const cap = std(ump ? "#f2ecdc" : kit.cap, 0.55, 0.08);
    const helmetMat = std(kit.cap, 0.34, 0.18);
    const shoe = std("#f6f6f2", 0.52, 0.05);
    const sole = std("#1e2328", 0.85);
    const trim = std(ump ? "#d4af37" : kit.trim, 0.55, 0.08);
    const altMat = std(ump ? "#101418" : kit.alt, 0.6);
    const dark = std("#14110e", 0.6);
    const eyeW = std("#f4f2ec", 0.35);
    const hairColor = player.num % 5 === 0 ? "#3c2818" : "#171310";
    const hairMat = std(hairColor, 0.88);
    const padMat = std(batter ? "#f7f5ee" : "#f0ede2", 0.68);
    const gloveMat = std(keeper ? kit.trim : "#f6f4ec", 0.65);
    const grille = std("#cfd5dc", 0.24, 0.82);

    this.own.push(shirt, sleeve, pants, skin, cap, helmetMat, shoe, sole, trim, altMat, dark, eyeW, hairMat, padMat, gloveMat, grille);
    if (map) this.own.push(map);

    const M = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x = 0, y = 0, z = 0) => {
      const e = new THREE.Mesh(g, m);
      e.position.set(x, y, z);
      e.castShadow = true;
      p.add(e);
      return e;
    };

    // Hips + athletic waist belt + torso + collar
    this.root.add(this.hips);
    this.hips.position.y = 0.93;
    M(GEO.hips, pants, this.hips);
    M(GEO.belt, altMat, this.hips, 0, 0.045, 0);

    this.hips.add(this.torso);
    M(GEO.torso, shirt, this.torso, 0, -0.02, 0);
    M(GEO.collar, trim, this.torso, 0, 0.585, 0.005);
    M(GEO.neck, skin, this.torso, 0, 0.625, 0.005);

    // Sculpted Head + facial details
    this.torso.add(this.head);
    this.head.position.set(0, 0.76, 0.012);
    M(GEO.head, skin, this.head);
    M(GEO.nose, skin, this.head, 0, -0.004, 0.106);
    M(GEO.ear, skin, this.head, 0.098, 0.004, -0.004);
    M(GEO.ear, skin, this.head, -0.098, 0.004, -0.004);
    // Eyes & eyebrows
    for (const sx of [-1, 1]) {
      M(GEO.eyeWhite, eyeW, this.head, sx * 0.036, 0.018, 0.095);
      M(GEO.pupil, dark, this.head, sx * 0.036, 0.018, 0.103);
      M(GEO.brow, hairMat, this.head, sx * 0.036, 0.035, 0.099);
    }
    // Hair & optional athletic beard
    M(GEO.hair, hairMat, this.head, 0, 0.016, -0.005);
    if (!ump && player.num % 3 !== 0) {
      M(GEO.beard, hairMat, this.head, 0, -0.01, 0.006);
    }

    // Headgear
    if (batter || keeper) {
      M(GEO.helmet, helmetMat, this.head, 0, 0.006, -0.002);
      const stripe = M(GEO.helmetStripe, trim, this.head, 0, 0.01, -0.004);
      stripe.rotation.z = -0.35;
      const br = M(GEO.brim, helmetMat, this.head, 0, 0.036, 0.095);
      br.rotation.x = 0.16;
      // Rear neck stem-guard
      M(GEO.stemGuard, dark, this.head, 0, -0.072, -0.108);
      // Titanium face grille (3 curved bars + 2 vertical struts + chin strap)
      [-0.026, -0.056, -0.086].forEach((y) => {
        const b = M(GEO.grilleBar, grille, this.head, 0, y, 0.026);
        b.rotation.y = Math.PI;
      });
      for (const sx of [-0.032, 0.032]) {
        const v = M(GEO.grilleVert, grille, this.head, sx, -0.054, 0.144);
        v.rotation.x = 0.14;
      }
      const chin = M(GEO.strap, dark, this.head, 0, -0.035, 0.018);
      chin.rotation.x = Math.PI * 0.62;
    } else if (ump || player.num % 4 === 0) {
      M(GEO.hat, cap, this.head, 0, 0.054, 0);
      M(GEO.crown, cap, this.head, 0, 0.105, 0);
      if (ump) {
        // Umpire dark sports sunglasses
        M(GEO.glassesLens, dark, this.head, -0.036, 0.02, 0.106);
        M(GEO.glassesLens, dark, this.head, 0.036, 0.02, 0.106);
      }
    } else {
      M(GEO.cap, cap, this.head, 0, 0.015, -0.003);
      const br = M(GEO.brim, cap, this.head, 0, 0.04, 0.082);
      br.rotation.x = 0.16;
    }

    // Arms & Legs
    for (const s of [-1, 1]) {
      const isLeft = s > 0;
      const [arm, el, leg, kn] = isLeft ? [this.armL, this.elL, this.legL, this.knL] : [this.armR, this.elR, this.legR, this.knR];

      this.torso.add(arm);
      arm.position.set(s * 0.222, 0.495, 0.004);
      M(GEO.deltoid, sleeve, arm, 0, -0.01, 0);
      M(GEO.upper, skin, arm);
      M(GEO.sleeve, sleeve, arm);
      M(GEO.sleeveTrim, trim, arm);

      arm.add(el);
      el.position.y = -UPPER_ARM_LEN;
      M(GEO.fore, skin, el);
      if (!ump) M(GEO.wristBand, isLeft ? trim : shoe, el);
      if (batter && isLeft) M(GEO.armGuard, padMat, el);

      // Hands / Segmented Pro Batting Gloves
      if (batter || keeper) {
        const gl = new THREE.Group();
        gl.position.set(0, -FORE_ARM_LEN, 0);
        const sc = keeper ? 1.32 : 1.04;
        gl.scale.setScalar(sc);
        M(GEO.gloveCuff, altMat, gl, 0, 0.042, 0);
        M(GEO.glovePalm, gloveMat, gl, 0, -0.004, 0);
        for (let r = 0; r < 3; r++) {
          M(GEO.gloveRoll, r === 1 ? trim : gloveMat, gl, 0, -0.012 - r * 0.02, 0.02);
        }
        el.add(gl);
      } else {
        M(GEO.hand, skin, el, 0, -FORE_ARM_LEN, 0);
      }

      // Legs + Pro Pads + Athletic Spiked Cricket Boots
      this.hips.add(leg);
      leg.position.set(s * 0.098, -0.02, 0);
      M(GEO.thigh, pants, leg);

      leg.add(kn);
      kn.position.y = -0.43;
      M(GEO.shin, pants, kn);

      // Pro athletic cricket boot
      const boot = new THREE.Group();
      boot.position.set(0, -0.435, 0.05);
      M(GEO.shoeUpper, shoe, boot, 0, 0.006, 0.005);
      M(GEO.shoeSole, sole, boot, 0, -0.032, 0.005);
      M(GEO.shoeHeel, trim, boot, 0, 0.004, -0.068);
      kn.add(boot);

      // Multi-bolster contoured batting / keeping pads
      if (batter || keeper) {
        const padGroup = new THREE.Group();
        padGroup.position.set(0, -0.155, 0.028);
        M(GEO.padCore, padMat, padGroup, 0, 0, 0);
        // Sculpted knee roll + top hat
        M(GEO.padKnee, padMat, padGroup, 0, 0.17, 0.058);
        M(GEO.padTopHat, padMat, padGroup, 0, 0.26, 0.042);
        // 3 horizontal knee/shin trim bolsters
        [0.19, 0.145, 0.10].forEach((y, idx) => M(GEO.padRoll, idx === 1 ? trim : padMat, padGroup, 0, y, 0.088));
        // Rear calf straps
        M(GEO.padStrap, trim, padGroup, 0, 0.08, -0.022);
        M(GEO.padStrap, trim, padGroup, 0, -0.11, -0.022);
        kn.add(padGroup);
      }
    }

    if (batter && o.bat) {
      this.bat = makeBat(o.bat);
      this.batRig = new THREE.Group();
      this.root.add(this.batRig);
      this.elR.add(this.bat);
      this.bat.position.set(0, -FORE_ARM_LEN - 0.02, 0.03);
    }

    blobMat ??= new THREE.MeshBasicMaterial({ map: discTexture(), transparent: true, depthWrite: false, opacity: 0.78 });
    const b = new THREE.Mesh(GEO.blob, blobMat);
    b.position.y = 0.022;
    b.renderOrder = 1;
    this.root.add(b);
    this.root.scale.setScalar(0.97 + (player.num % 9) * 0.008);
  }

  private attachBat(mode: "hand" | "rig") {
    if (!this.bat || !this.batRig || this.batParent === mode) return;
    this.batParent = mode;
    if (mode === "rig") {
      this.batRig.add(this.bat);
      this.bat.position.set(0, 0, 0);
      this.bat.rotation.set(0, 0, 0);
    } else {
      this.elR.add(this.bat);
      this.bat.position.set(0, -FORE_ARM_LEN - 0.02, 0.03);
      this.bat.rotation.set(0, 0, 0);
    }
  }

  dispose() {
    this.own.forEach((x) => x.dispose());
    this.root.removeFromParent();
  }

  at(x: number, z: number) {
    this.root.position.set(x, 0, z);
    return this;
  }

  face(x: number, z: number) {
    this.root.rotation.y = Math.atan2(x - this.root.position.x, z - this.root.position.z);
    return this;
  }

  private zero() {
    for (const g of [this.torso, this.head, this.armL, this.armR, this.elL, this.elR, this.legL, this.legR, this.knL, this.knR]) {
      g.rotation.set(0, 0, 0);
    }
    this.hips.position.set(0, 0.93, 0);
    this.hips.rotation.set(0, 0, 0);
  }

  /**
   * Exact analytical 2-bone Arm IK in root-local coordinates.
   * Locks a shoulder+elbow chain cleanly onto any 3D grip point on the bat handle!
   */
  private solveArmIK(
    arm: THREE.Group,
    el: THREE.Group,
    targetInRoot: THREE.Vector3,
    poleInRoot: THREE.Vector3,
  ) {
    this.root.updateMatrixWorld(true);
    const invRoot = _m4.copy(this.root.matrixWorld).invert();

    // Shoulder position in root space
    const S = _vA.setFromMatrixPosition(arm.matrixWorld).applyMatrix4(invRoot);
    const T = _vB.copy(targetInRoot);
    const toT = _vC.subVectors(T, S);
    const L1 = UPPER_ARM_LEN;
    const L2 = FORE_ARM_LEN;
    const maxR = L1 + L2 - 0.006;
    const minR = Math.abs(L1 - L2) + 0.02;
    const dist = clamp(toT.length(), minR, maxR);
    const dir = toT.normalize();

    // Elbow bend plane defined by pole vector perpendicular to shoulder->target
    const poleDir = _vD.subVectors(poleInRoot, S);
    poleDir.addScaledVector(dir, -poleDir.dot(dir));
    if (poleDir.lengthSq() < 1e-5) poleDir.set(0, -1, 0);
    poleDir.normalize();

    const cosA = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

    // Elbow position in root space
    const E = _vE.copy(S).addScaledVector(dir, L1 * cosA).addScaledVector(poleDir, L1 * sinA);

    // Orient upper arm (-Y axis along S->E) relative to torso's world-in-root quaternion
    const torsoQ = _qTmp.setFromRotationMatrix(
      new THREE.Matrix4().multiplyMatrices(invRoot, this.torso.matrixWorld),
    );
    const upperDirRoot = _vF.subVectors(E, S).normalize();
    const upperDirLocal = upperDirRoot.clone().applyQuaternion(_qInv.copy(torsoQ).invert()).normalize();
    arm.quaternion.setFromUnitVectors(_down, upperDirLocal);

    // Orient forearm (-Y axis along E->T) relative to upper arm's quaternion in root
    const armQRoot = torsoQ.clone().multiply(arm.quaternion);
    const foreDirRoot = _vF.subVectors(T, E).normalize();
    const foreDirLocal = foreDirRoot.clone().applyQuaternion(_qInv.copy(armQRoot).invert()).normalize();
    el.quaternion.setFromUnitVectors(_down, foreDirLocal);
  }

  /**
   * Authentic full-body cricket batting stance, backlift, footwork stride, and shot animations
   * with BOTH hands locked to the bat handle via exact 2-bone IK!
   */
  batterPose(s: BatterPoseState) {
    this.zero();
    this.attachBat("rig");

    const hs = s.hs; // +1 righty, -1 lefty
    // Sideways-on stance: chest faces off-side (+X for righty -> root.rotation.y = +PI/2, -X for lefty -> -PI/2)
    this.root.rotation.y = hs * (Math.PI * 0.475);

    if (s.phase === "run") {
      this.attachBat("hand");
      this.run(s.runP * 18, 0.24);
      if (this.bat) this.bat.rotation.set(1.25, 0.1, 0);
      return;
    }

    // In batter local space (chest = +Z -> off side; +X*hs = toward bowler; -X*hs = toward keeper):
    const frontLeg = hs > 0 ? this.legL : this.legR;
    const frontKn = hs > 0 ? this.knL : this.knR;
    const backLeg = hs > 0 ? this.legR : this.legL;
    const backKn = hs > 0 ? this.knR : this.knL;
    const topArm = hs > 0 ? this.armL : this.armR;
    const topEl = hs > 0 ? this.elL : this.elR;
    const botArm = hs > 0 ? this.armR : this.armL;
    const botEl = hs > 0 ? this.elR : this.elL;

    const breathe = Math.sin(s.t * 2.1) * 0.012;
    const tap = s.phase === "stance" ? Math.max(0, Math.sin(s.t * 4.4)) * 0.032 : 0;

    // Footwork stride factor (-1 back foot, 0 balanced, +1 front foot)
    const stride = clamp(s.adv * 1.15, -0.55, 1.0);

    // Base athletic crouched cricket stance
    let hipY = 0.845 + breathe * 0.35;
    let hipYaw = 0;
    let torsoPitch = 0.29 + breathe;
    let torsoYaw = -0.06 * hs;
    let torsoRoll = 0.08 * hs;
    let headYaw = 1.28 * hs;
    let headPitch = -0.18;

    let fLegX = -0.28, fLegZ = 0.22 * hs, fKnX = 0.48;
    let bLegX = -0.22, bLegZ = -0.22 * hs, bKnX = 0.42;

    // Footwork adjustment before/during delivery
    if (stride > 0) {
      fLegZ += 0.28 * stride * hs;
      fLegX -= 0.16 * stride;
      fKnX += 0.22 * stride;
      hipY -= 0.05 * stride;
      torsoRoll -= 0.06 * stride * hs;
    } else if (stride < 0) {
      bLegZ -= 0.2 * (-stride) * hs;
      bKnX += 0.22 * (-stride);
      fLegZ -= 0.06 * (-stride) * hs;
      hipY -= 0.03 * (-stride);
    }

    // Bat poses authored in right-hand batter local frame (where +X = toward bowler, +Z = off-side, +Y = up)
    // Stance: hands at thigh height in front of waist, toe pointing DOWN near ground tapping the blockhole, face toward bowler (+X)
    const mirrorPose = (p: BatTransform): BatTransform => {
      if (hs > 0) return p;
      // Mirror across X=0 in local space: reflect p.x and rebuild basis with mirrored D and face
      const pPos = new THREE.Vector3(-p.p.x, p.p.y, p.p.z);
      const yAx = new THREE.Vector3(0, 1, 0).applyQuaternion(p.q);
      const zAx = new THREE.Vector3(0, 0, 1).applyQuaternion(p.q);
      yAx.x = -yAx.x;
      zAx.x = -zAx.x;
      const xAx = new THREE.Vector3().crossVectors(yAx, zAx).normalize();
      return { p: pPos, q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAx, yAx, zAx)) };
    };

    // 1. Stance (bat resting/tapping the crease, blade pointing DOWN)
    const P_STANCE = makeBatPose(
      -0.04, 0.76 + tap, 0.27,
      -0.12, -0.97, 0.2, // toe pointing down & slightly back
      0.92, 0.12, 0.36,   // flat face looking down pitch toward bowler
    );

    // 2. High pro backlift (as bowler runs in & releases: hands lift smoothly, blade angled up/back toward 2nd slip)
    const P_BACKLIFT = makeBatPose(
      -0.14, 0.96, 0.25,
      -0.68, -0.32, 0.65, // blade lifted back toward slips
      0.72, -0.25, 0.64,
    );

    let batP = P_STANCE;
    let hipShiftX = 0;

    if (s.phase === "ready" || s.phase === "backlift") {
      const bk = smooth(clamp01(s.backliftK));
      batP = lerpBat(P_STANCE, P_BACKLIFT, bk);
      hipY -= 0.025 * bk;
      torsoPitch += 0.06 * bk;
    } else if (s.phase === "swing" || s.phase === "follow") {
      // Shot-specific impact + follow-through choreography!
      const isCross = s.shotAnim === "cut" || s.shotAnim === "pull" || s.shotAnim === "hook";
      const isSweep = s.shotAnim === "sweep";
      const isDefense = s.shotAnim === "defense";
      const isLoft = s.loft || s.shotAnim.startsWith("loft") || s.shotAnim === "helicopter" || s.shotAnim === "scoop";

      let P_IMPACT: BatTransform;
      let P_FOLLOW: BatTransform;
      let rotBody = 0; // hip/shoulder rotation into the shot
      let lunge = 0;   // front-foot lunge amount

      if (isDefense) {
        P_IMPACT = makeBatPose(0.16, 0.86, 0.27, 0.08, -0.98, 0.14, 0.95, -0.24, 0.18);
        P_FOLLOW = makeBatPose(0.18, 0.84, 0.26, 0.12, -0.97, 0.18, 0.94, -0.26, 0.2);
        lunge = 0.6;
        rotBody = 0.12;
      } else if (s.shotAnim === "pull" || s.shotAnim === "hook") {
        // Horizontal cross-bat pull/hook swiveling powerfully onto back foot toward midwicket/square leg!
        const hi = s.shotAnim === "hook" ? 0.2 : 0.04;
        P_IMPACT = makeBatPose(0.06, 1.15 + hi, 0.23, 0.35, -0.06, 0.93, 0.86, s.loft ? 0.35 : -0.1, -0.35);
        P_FOLLOW = makeBatPose(-0.2, 1.28 + hi * 0.4, -0.12, -0.65, 0.52, -0.55, 0.2, 0.5, -0.82);
        lunge = -0.35;
        rotBody = -1.05;
      } else if (s.shotAnim === "cut") {
        // Crisp back-foot square cut slashing hard through point!
        P_IMPACT = makeBatPose(-0.04, 1.04, 0.32, -0.1, -0.22, 0.97, 0.25, s.loft ? 0.28 : -0.12, 0.94);
        P_FOLLOW = makeBatPose(0.16, 1.15, 0.18, 0.72, 0.45, 0.52, -0.35, 0.65, 0.68);
        lunge = -0.4;
        rotBody = 0.48;
      } else if (isSweep) {
        // Down on one knee sweeping fine/square!
        P_IMPACT = makeBatPose(0.18, 0.70, 0.24, 0.22, -0.45, 0.86, 0.72, s.loft ? 0.35 : -0.12, -0.6);
        P_FOLLOW = makeBatPose(-0.1, 0.98, -0.14, -0.55, 0.42, -0.72, 0.2, 0.6, -0.76);
        lunge = 0.8;
        rotBody = -0.85;
        hipY -= 0.24;
      } else if (s.shotAnim === "drive_cover" || s.shotAnim === "loft_off") {
        // Classic textbook cover drive / inside-out lofted drive!
        P_IMPACT = makeBatPose(0.20, 0.86, 0.32, 0.24, -0.92, 0.3, 0.76, s.loft ? 0.34 : -0.08, 0.58);
        P_FOLLOW = isLoft
          ? makeBatPose(0.12, 1.44, 0.14, -0.32, 0.86, -0.38, -0.45, 0.5, 0.72)
          : makeBatPose(0.24, 1.22, 0.25, 0.46, 0.72, 0.5, -0.35, 0.65, 0.65);
        lunge = 0.88;
        rotBody = 0.28;
      } else if (s.shotAnim === "flick" || s.shotAnim === "drive_on" || s.shotAnim === "loft_leg") {
        // Whippy wrist flick / on-drive / slog over midwicket!
        P_IMPACT = makeBatPose(0.18, 0.88, 0.22, 0.22, -0.92, -0.28, 0.82, s.loft ? 0.38 : -0.05, -0.48);
        P_FOLLOW = isLoft
          ? makeBatPose(-0.06, 1.44, -0.14, -0.55, 0.74, -0.38, 0.3, 0.55, -0.78)
          : makeBatPose(0.12, 1.22, -0.04, 0.2, 0.76, -0.62, 0.45, 0.5, -0.72);
        lunge = 0.72;
        rotBody = -0.65;
      } else if (s.shotAnim === "helicopter") {
        // Iconic low whip + high wrist helicopter twirl!
        P_IMPACT = makeBatPose(0.16, 0.76, 0.23, 0.28, -0.94, 0.14, 0.84, 0.42, -0.32);
        P_FOLLOW = makeBatPose(-0.04, 1.48, -0.04, -0.55, 0.78, -0.25, 0.2, 0.45, -0.85);
        lunge = 0.75;
        rotBody = -0.85;
        hipY -= 0.14;
      } else {
        // Textbook straight drive / lofted straight six!
        P_IMPACT = makeBatPose(0.20, 0.86, 0.26, 0.22, -0.96, 0.08, 0.94, s.loft ? 0.34 : -0.08, 0.08);
        P_FOLLOW = isLoft
          ? makeBatPose(0.06, 1.46, -0.04, -0.38, 0.88, -0.28, -0.25, 0.5, 0.82)
          : makeBatPose(0.24, 1.24, 0.15, 0.52, 0.76, 0.36, -0.2, 0.65, 0.72);
        lunge = 0.85;
        rotBody = -0.18;
      }

      // Dynamic swing progression
      const k = s.swingK;
      let animBlend = 0;
      if (k < 1) {
        const e = Math.pow(clamp01(k), 1.6);
        batP = lerpBat(P_BACKLIFT, P_IMPACT, e);
        animBlend = e;
      } else {
        const f = k - 1;
        if (f < 0.22) {
          const e = Math.sin((f / 0.22) * Math.PI * 0.5);
          batP = lerpBat(P_IMPACT, P_FOLLOW, e);
          animBlend = 1;
        } else if (f < 0.9) {
          batP = P_FOLLOW;
          animBlend = 1;
        } else {
          const r = smooth(clamp01((f - 0.9) / 0.55));
          batP = lerpBat(P_FOLLOW, P_STANCE, r);
          animBlend = 1 - r;
        }
      }

      // Authentic weight transfer: hips and torso lean & shift into the stride so both shoulders stay over the ball!
      hipShiftX = clamp(lunge * 0.18, -0.08, 0.17) * animBlend * hs;
      hipYaw += rotBody * animBlend * hs * 0.45;
      torsoYaw += rotBody * animBlend * hs * 0.68;
      if (lunge > 0) {
        fLegZ += 0.36 * lunge * animBlend * hs;
        fLegX -= 0.22 * lunge * animBlend;
        fKnX += 0.38 * lunge * animBlend;
        bLegZ -= 0.12 * lunge * animBlend * hs;
        hipY -= 0.1 * lunge * animBlend;
        torsoPitch += 0.14 * animBlend;
        torsoRoll -= 0.16 * lunge * animBlend * hs;
      } else {
        bLegZ -= 0.24 * (-lunge) * animBlend * hs;
        bKnX += 0.34 * (-lunge) * animBlend;
        fLegZ -= 0.12 * (-lunge) * animBlend * hs;
        hipY -= 0.04 * (-lunge) * animBlend;
      }
      if (isCross) {
        torsoPitch -= 0.1 * animBlend;
      }
      headYaw -= (hipYaw + torsoYaw) * 0.65;
    }

    // Apply body joint rotations & stride shift
    this.hips.position.set(hipShiftX, hipY, 0);
    this.hips.rotation.y = hipYaw;
    this.torso.rotation.set(torsoPitch, torsoYaw, torsoRoll);
    this.head.rotation.set(headPitch, headYaw, -0.05 * hs);
    frontLeg.rotation.set(fLegX, 0, fLegZ);
    frontKn.rotation.x = fKnX;
    backLeg.rotation.set(bLegX, 0, bLegZ);
    backKn.rotation.x = bKnX;

    // Apply mirrored bat transform in batter root space
    const finalBat = mirrorPose(batP);
    if (this.batRig) {
      this.batRig.position.copy(finalBat.p);
      this.batRig.quaternion.copy(finalBat.q);
    }

    // Solve exact 2-bone IK for BOTH hands onto the bat handle!
    // Top hand (lead hand) grips higher on handle (+0.068); Bottom hand grips lower (-0.042)
    const topGrip = new THREE.Vector3(0, 0.068, 0.012).applyQuaternion(finalBat.q).add(finalBat.p);
    const botGrip = new THREE.Vector3(0, -0.042, 0.012).applyQuaternion(finalBat.q).add(finalBat.p);

    // Pole vectors: high front elbow pointing toward bowler/up-out; back elbow tucked down-out
    const topPole = new THREE.Vector3(0.45 * hs, 1.25, 0.55);
    const botPole = new THREE.Vector3(-0.42 * hs, 0.92, 0.42);

    this.solveArmIK(topArm, topEl, topGrip, topPole);
    this.solveArmIK(botArm, botEl, botGrip, botPole);
  }

  stand(t: number) {
    this.zero();
    this.attachBat("hand");
    const b = Math.sin(t * 1.6 + this.phase) * 0.02;
    this.torso.rotation.x = 0.04 + b;
    this.armL.rotation.set(-0.1 + b, 0, 0.14);
    this.armR.rotation.set(-0.1 - b, 0, -0.14);
    this.elL.rotation.x = -0.32;
    this.elR.rotation.x = -0.32;
  }

  ready(t: number, k = 1) {
    this.zero();
    this.attachBat("hand");
    const b = Math.sin(t * 2.5 + this.phase) * 0.03;
    this.hips.position.y = 0.93 - 0.18 * k;
    this.torso.rotation.x = 0.56 * k + b;
    this.head.rotation.x = -0.46 * k;
    this.legL.rotation.set(-0.74 * k, 0, 0.16);
    this.legR.rotation.set(-0.74 * k, 0, -0.16);
    this.knL.rotation.x = 1.18 * k;
    this.knR.rotation.x = 1.18 * k;
    this.armL.rotation.set(-0.88 * k + b, 0, 0.12);
    this.armR.rotation.set(-0.88 * k - b, 0, -0.12);
    this.elL.rotation.x = -0.78 * k;
    this.elR.rotation.x = -0.78 * k;
  }

  run(d: number, lean = 0.22) {
    this.zero();
    this.attachBat("hand");
    const p = d * 1.6 + this.phase, s = Math.sin(p), c = Math.cos(p);
    this.hips.position.y = 0.9 + Math.abs(c) * 0.055;
    this.torso.rotation.set(lean, s * 0.14, 0);
    this.legL.rotation.x = -s * 0.88 - 0.15;
    this.legR.rotation.x = s * 0.88 - 0.15;
    this.knL.rotation.x = 0.35 + Math.max(0, -c) * 1.28;
    this.knR.rotation.x = 0.35 + Math.max(0, c) * 1.28;
    this.armL.rotation.set(s * 0.98, 0, 0.14);
    this.armR.rotation.set(-s * 0.98, 0, -0.14);
    this.elL.rotation.x = this.elR.rotation.x = -1.38;
  }

  /** k 0..1 through the bowling action; ball leaves the hand at 0.62 */
  bowl(k: number, type: BowlType = "fast") {
    this.zero();
    this.attachBat("hand");
    const spin = type === "off" || type === "leg";
    const up = Math.min(1, k / 0.35);
    const wh = Math.max(0, (k - 0.3) / 0.7);
    if (spin) {
      // Classic rhythmic side-on spin gather, high loopy release & wrist pivot
      this.hips.position.y = 0.93 + Math.sin(Math.min(1, k / 0.55) * Math.PI) * 0.08;
      this.torso.rotation.set(-0.12 * up + wh * 0.58, 0.82 * (1 - wh) - 0.45 * wh, -0.18);
      this.armR.rotation.set(0.5 + k * 4.25, 0, -0.22 - (type === "leg" ? 0.16 : 0.04));
      this.elR.rotation.x = -0.18 * (1 - wh);
      this.armL.rotation.set(-2.3 * up * (1 - wh) + wh * 0.8, 0, 0.25);
      this.elL.rotation.x = -0.55;
      this.legL.rotation.x = -0.82 * up * (1 - wh) - 0.35 * wh;
      this.knL.rotation.x = 0.65 * up * (1 - wh);
      this.legR.rotation.x = 0.42 * wh;
      this.knR.rotation.x = 0.2 + 0.5 * wh;
    } else {
      // Dynamic fast-bowler bound, tall high-arm release & explosive follow-through
      this.hips.position.y = 0.93 + Math.sin(Math.min(1, k / 0.55) * Math.PI) * 0.22;
      this.torso.rotation.set(-0.22 * up + wh * 1.05, 0.55 * (1 - wh) - 0.4 * wh, -0.16);
      this.armR.rotation.set(0.6 + k * 4.45, 0, -0.08 - 0.05 * Math.sin(k * 3));
      this.armL.rotation.set(-2.85 * up * (1 - wh) + wh * 0.95, 0, 0.16);
      this.elL.rotation.x = -0.35;
      this.legL.rotation.x = -1.25 * up * (1 - wh) - 0.38 * wh;
      this.knL.rotation.x = 0.95 * up * (1 - wh);
      this.legR.rotation.x = 0.58 * wh;
      this.knR.rotation.x = 0.25 + 0.68 * wh;
    }
  }

  throwPose(k: number) {
    this.zero();
    this.attachBat("hand");
    const w = Math.min(1, k / 0.45), r = Math.max(0, (k - 0.45) / 0.55);
    this.torso.rotation.set(-0.15 * w + 0.5 * r, -0.6 * w + 1 * r, 0);
    this.armR.rotation.set(0.5 - 3 * w + 2.2 * r, 0, -0.4 * w);
    this.elR.rotation.x = -1.5 * w * (1 - r);
    this.armL.rotation.set(-1.4 * w * (1 - r), 0, 0.2);
    this.legL.rotation.x = -0.5;
    this.knL.rotation.x = 0.3;
    this.legR.rotation.x = 0.4;
    this.knR.rotation.x = 0.3;
  }

  pickup() {
    this.zero();
    this.attachBat("hand");
    this.hips.position.y = 0.64;
    this.torso.rotation.x = 1.08;
    this.legL.rotation.x = -1.22;
    this.knL.rotation.x = 1.62;
    this.legR.rotation.x = -0.4;
    this.knR.rotation.x = 1.42;
    this.armL.rotation.x = -1.32;
    this.armR.rotation.x = -1.32;
  }

  catchHigh(y: number) {
    this.zero();
    this.attachBat("hand");
    const a = clamp(-0.9 - (y - 0.9) * 1.6, -2.9, -0.9);
    this.armL.rotation.set(a, 0, -0.16);
    this.armR.rotation.set(a, 0, 0.16);
    this.elL.rotation.x = this.elR.rotation.x = -0.35;
    this.head.rotation.x = y > 1.5 ? -0.5 : 0;
    this.legL.rotation.x = -0.2;
    this.knL.rotation.x = 0.3;
  }

  celebrate(t: number) {
    this.zero();
    this.attachBat("hand");
    const j = Math.abs(Math.sin(t * 6 + this.phase));
    this.hips.position.y = 0.93 + j * 0.25;
    this.armL.rotation.set(-2.8, 0, 0.35);
    this.armR.rotation.set(-2.8 + j * 0.4, 0, -0.35);
    this.legL.rotation.x = -j * 0.5;
    this.knL.rotation.x = j;
    this.knR.rotation.x = j * 0.7;
  }

  sad() {
    this.zero();
    this.attachBat("hand");
    this.torso.rotation.x = 0.22;
    this.head.rotation.x = 0.42;
    this.armL.rotation.set(-0.5, 0, 0.55);
    this.armR.rotation.set(-0.5, 0, -0.55);
    this.elL.rotation.set(-1.3, 0, -0.9);
    this.elR.rotation.set(-1.3, 0, 0.9);
  }

  signal(kind: string, t: number) {
    this.stand(t);
    if (kind === "six") { this.armL.rotation.set(-3.05, 0, 0.1); this.armR.rotation.set(-3.05, 0, -0.1); this.elL.rotation.x = this.elR.rotation.x = 0; }
    if (kind === "four") { this.armR.rotation.set(-1.45, Math.sin(t * 7) * 0.7, 0); this.elR.rotation.x = 0; }
    if (kind === "out") { this.armR.rotation.set(-2.6, 0, 0); this.elR.rotation.x = -0.4; }
    if (kind === "wide") { this.armL.rotation.set(0, 0, 1.52); this.armR.rotation.set(0, 0, -1.52); this.elL.rotation.x = this.elR.rotation.x = 0; }
    if (kind === "noball") { this.armR.rotation.set(0, 0, -1.52); this.elR.rotation.x = 0; }
  }

  /** Menu showcase hero: authentic athletic cricket ready stance with two-handed bat grip! */
  hero(t: number) {
    const keepYaw = this.root.rotation.y;
    this.batterPose({
      t,
      hs: 1,
      phase: "stance",
      backliftK: 0.12 + 0.08 * Math.sin(t * 0.9),
      adv: 0,
      px: 0,
      aim: 0,
      shotAnim: "drive_straight",
      swingK: 0,
      runP: 0,
      loft: false,
    });
    this.root.rotation.y = keepYaw;
    this.head.rotation.y = 0.35 + Math.sin(t * 0.5) * 0.25;
  }

  /** Batter at the non-striker's end */
  lean(t: number) {
    this.stand(t);
    this.torso.rotation.x = 0.28;
    this.head.rotation.x = -0.18;
    this.legR.rotation.x = -0.35;
    this.knR.rotation.x = 0.4;
    if (this.bat) this.bat.rotation.set(0.32, 0, 0);
  }
}
