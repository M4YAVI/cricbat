import * as THREE from "three";
import type { BatSpec, Kit, Player } from "../data/teams";
import { batTexture, discTexture, jerseyTexture } from "./textures";

const lam = (color: string, rough = 0.85) => new THREE.MeshStandardMaterial({ color, roughness: rough });
const capsule = (r: number, len: number) => { const g = new THREE.CapsuleGeometry(r, len - r * 2, 4, 10); g.translate(0, -len / 2, 0); return g; };

function torsoGeo() {
  const g = new THREE.CylinderGeometry(1, 1, 0.6, 24, 12, false);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = p.getY(i) / 0.6 + 0.5; // 0 hem, 1 neck
    const r = v < 0.75 ? 0.168 + 0.044 * Math.sin((v / 0.75) * Math.PI * 0.5) : 0.212 * Math.sqrt(Math.max(0.09, 1 - Math.pow((v - 0.75) / 0.27, 2.4)));
    p.setX(i, p.getX(i) * r);
    p.setZ(i, p.getZ(i) * r * (0.64 + 0.04 * v));
    p.setY(i, p.getY(i) + 0.3);
  }
  g.computeVertexNormals();
  return g;
}
const GEO = {
  torso: torsoGeo(),
  upper: capsule(0.056, 0.31),
  fore: capsule(0.04, 0.29),
  hand: new THREE.SphereGeometry(0.047, 10, 8),
  thigh: capsule(0.085, 0.47),
  shin: capsule(0.062, 0.45),
  shoe: new THREE.CapsuleGeometry(0.05, 0.15, 4, 8).rotateX(Math.PI / 2),
  hips: new THREE.CapsuleGeometry(0.125, 0.1, 4, 14).rotateZ(Math.PI / 2),
  head: new THREE.SphereGeometry(0.108, 18, 14).scale(0.9, 1.16, 1),
  neck: new THREE.CylinderGeometry(0.052, 0.058, 0.1, 10),
  cap: new THREE.SphereGeometry(0.116, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.46).scale(0.94, 1.05, 1.02),
  brim: new THREE.CylinderGeometry(0.1, 0.1, 0.012, 16, 1, false, -Math.PI / 2, Math.PI).scale(0.85, 1, 1.15),
  hat: new THREE.CylinderGeometry(0.21, 0.23, 0.014, 22),
  crown: new THREE.CylinderGeometry(0.1, 0.12, 0.11, 18),
  helmet: new THREE.SphereGeometry(0.134, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.6).scale(0.95, 1.1, 1.08),
  bar: new THREE.TorusGeometry(0.118, 0.0055, 6, 16, Math.PI).rotateX(Math.PI / 2),
  eye: new THREE.SphereGeometry(0.012, 6, 6),
  pad: new THREE.CapsuleGeometry(0.088, 0.36, 5, 12).scale(1, 1, 0.62),
  roll: new THREE.CapsuleGeometry(0.02, 0.12, 4, 8).rotateZ(Math.PI / 2),
  glove: new THREE.CapsuleGeometry(0.05, 0.05, 5, 10),
  blob: new THREE.PlaneGeometry(1.1, 0.9).rotateX(-Math.PI / 2),
};
let blobMat: THREE.MeshBasicMaterial | null = null;

export function makeBat(spec: BatSpec): THREE.Group {
  const g = new THREE.Group(); // origin = hands, toe along -Y, face toward -Z
  const t = batTexture(spec);
  const wood = lam(spec.wood, 0.55);
  const face = new THREE.MeshStandardMaterial({ map: t, roughness: 0.42 });
  const s = new THREE.Shape();
  s.moveTo(-0.054, -0.56); s.quadraticCurveTo(-0.052, -0.588, -0.02, -0.592); s.lineTo(0.02, -0.592); s.quadraticCurveTo(0.052, -0.588, 0.054, -0.56);
  s.lineTo(0.054, -0.045); s.quadraticCurveTo(0.05, -0.01, 0.018, 0.012); s.lineTo(-0.018, 0.012); s.quadraticCurveTo(-0.05, -0.01, -0.054, -0.045);
  const blade = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 6 });
  const p = blade.attributes.position, uv = blade.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    uv.setXY(i, 0.5 + ((p.getZ(i) > 0.015 ? 1 : -1) * p.getX(i)) / 0.12, 1 + (p.getY(i) - 0.012) / 0.61);
    // spine swell on the back
    if (p.getZ(i) > 0.02) p.setZ(i, p.getZ(i) + 0.026 * Math.max(0, 1 - Math.abs(p.getX(i)) / 0.05) * (0.5 + 0.5 * Math.min(1, -p.getY(i) / 0.4)));
  }
  blade.computeVertexNormals();
  const m = new THREE.Mesh(blade, [face, wood]);
  m.position.set(0, -0.13, -0.018);
  m.castShadow = true;
  const h = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0165, 0.3, 12), lam(spec.grip, 0.7));
  h.position.y = 0.0;
  h.castShadow = true;
  g.add(m, h);
  for (let i = 0; i < 9; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.0168, 0.0022, 5, 12).rotateX(Math.PI / 2), h.material as THREE.Material); r.position.y = -0.13 + i * 0.031; g.add(r); }
  return g;
}

export interface HumanOpts { kit: Kit; player: Player; short: string; role: "field" | "keeper" | "umpire" | "batter"; bat?: BatSpec }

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
  phase = Math.random() * 10;
  private own: { dispose(): void }[] = [];

  constructor(o: HumanOpts) {
    const { kit, player } = o;
    const ump = o.role === "umpire";
    const map = ump ? null : jerseyTexture(kit, player.name, player.num, o.short);
    const shirt = new THREE.MeshStandardMaterial(map ? { map, roughness: 0.8 } : { color: "#27313f", roughness: 0.85 });
    const sleeve = lam(ump ? "#27313f" : kit.pattern === "halves" || kit.pattern === "shoulders" ? kit.alt : kit.base);
    const pants = lam(ump ? "#15181c" : kit.pants);
    const skin = lam(player.skin, 0.7);
    const cap = lam(ump ? "#f1ecdd" : kit.cap);
    const shoe = lam("#f4f4f0", 0.6);
    const trim = lam(ump ? "#222" : kit.trim);
    const dark = lam("#17130f");
    this.own.push(shirt, sleeve, pants, skin, cap, shoe, trim, dark);
    if (map) this.own.push(map);
    const M = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x = 0, y = 0, z = 0) => { const e = new THREE.Mesh(g, m); e.position.set(x, y, z); e.castShadow = true; p.add(e); return e; };

    this.root.add(this.hips);
    this.hips.position.y = 0.93;
    M(GEO.hips, pants, this.hips);
    this.hips.add(this.torso);
    M(GEO.torso, shirt, this.torso, 0, -0.03, 0);
    M(GEO.neck, skin, this.torso, 0, 0.6, 0);
    this.torso.add(this.head);
    this.head.position.set(0, 0.74, 0.012);
    M(GEO.head, skin, this.head);
    M(GEO.eye, dark, this.head, 0.036, 0.018, 0.098);
    M(GEO.eye, dark, this.head, -0.036, 0.018, 0.098);
    const batter = o.role === "batter";
    if (batter || o.role === "keeper") {
      M(GEO.helmet, cap, this.head, 0, 0.0, 0);
      const br = M(GEO.brim, cap, this.head, 0, 0.03, 0.09); br.rotation.x = 0.15;
      const grille = lam("#c9ccd0", 0.3); this.own.push(grille);
      [-0.03, -0.062, -0.094].forEach((y) => { const b = M(GEO.bar, grille, this.head, 0, y, 0.03); b.rotation.y = Math.PI; });
    } else if (ump || player.num % 4 === 0) {
      M(GEO.hat, cap, this.head, 0, 0.05, 0); M(GEO.crown, cap, this.head, 0, 0.1, 0);
    } else {
      M(GEO.cap, cap, this.head, 0, 0.012, 0); const br = M(GEO.brim, cap, this.head, 0, 0.038, 0.075); br.rotation.x = 0.16;
    }
    for (const s of [-1, 1]) {
      const [arm, el, leg, kn] = s < 0 ? [this.armR, this.elR, this.legR, this.knR] : [this.armL, this.elL, this.legL, this.knL];
      this.torso.add(arm);
      arm.position.set(s * 0.205, 0.475, 0);
      M(GEO.upper, sleeve, arm);
      arm.add(el);
      el.position.y = -0.27;
      M(GEO.fore, skin, el);
      if (batter || o.role === "keeper") { const gl = M(GEO.glove, o.role === "keeper" ? trim : shoe, el, 0, -0.29, 0); if (o.role === "keeper") gl.scale.setScalar(1.35); }
      else M(GEO.hand, skin, el, 0, -0.29, 0);
      this.hips.add(leg);
      leg.position.set(s * 0.093, -0.02, 0);
      M(GEO.thigh, pants, leg);
      leg.add(kn);
      kn.position.y = -0.43;
      M(GEO.shin, pants, kn);
      M(GEO.shoe, shoe, kn, 0, -0.435, 0.055);
      if (batter || o.role === "keeper") {
        const pad = lam(batter ? "#f6f4ec" : "#f0ede2", 0.7); this.own.push(pad);
        M(GEO.pad, pad, kn, 0, -0.14, 0.055);
        [0.05, 0.01, -0.03].forEach((y) => M(GEO.roll, trim, kn, 0, y, 0.105));
      }
    }
    if (batter && o.bat) {
      this.bat = makeBat(o.bat);
      this.elR.add(this.bat);
      this.bat.position.set(0, -0.31, 0.03);
    }
    blobMat ??= new THREE.MeshBasicMaterial({ map: discTexture(), transparent: true, depthWrite: false, opacity: 0.8 });
    const b = new THREE.Mesh(GEO.blob, blobMat);
    b.position.y = 0.022;
    b.renderOrder = 1;
    this.root.add(b);
    this.root.scale.setScalar(0.97 + (player.num % 9) * 0.009);
  }
  dispose() { this.own.forEach((x) => x.dispose()); this.root.removeFromParent(); }
  at(x: number, z: number) { this.root.position.set(x, 0, z); return this; }
  face(x: number, z: number) { this.root.rotation.y = Math.atan2(x - this.root.position.x, z - this.root.position.z); return this; }
  private zero() {
    for (const g of [this.torso, this.head, this.armL, this.armR, this.elL, this.elR, this.legL, this.legR, this.knL, this.knR]) g.rotation.set(0, 0, 0);
    this.hips.position.set(0, 0.93, 0);
    this.hips.rotation.set(0, 0, 0);
  }
  stand(t: number) {
    this.zero();
    const b = Math.sin(t * 1.6 + this.phase) * 0.02;
    this.torso.rotation.x = 0.04 + b;
    this.armL.rotation.set(-0.1 + b, 0, 0.12); this.armR.rotation.set(-0.1 - b, 0, -0.12);
    this.elL.rotation.x = -0.3; this.elR.rotation.x = -0.3;
  }
  ready(t: number, k = 1) {
    this.zero();
    const b = Math.sin(t * 2.4 + this.phase) * 0.03;
    this.hips.position.y = 0.93 - 0.17 * k;
    this.torso.rotation.x = 0.55 * k + b; this.head.rotation.x = -0.45 * k;
    this.legL.rotation.set(-0.72 * k, 0, 0.13); this.legR.rotation.set(-0.72 * k, 0, -0.13);
    this.knL.rotation.x = 1.15 * k; this.knR.rotation.x = 1.15 * k;
    this.armL.rotation.set(-0.85 * k + b, 0, 0.1); this.armR.rotation.set(-0.85 * k - b, 0, -0.1);
    this.elL.rotation.x = -0.75 * k; this.elR.rotation.x = -0.75 * k;
  }
  run(d: number, lean = 0.22) {
    this.zero();
    const p = d * 1.55 + this.phase, s = Math.sin(p), c = Math.cos(p);
    this.hips.position.y = 0.9 + Math.abs(c) * 0.05;
    this.torso.rotation.set(lean, s * 0.13, 0);
    this.legL.rotation.x = -s * 0.85 - 0.15; this.legR.rotation.x = s * 0.85 - 0.15;
    this.knL.rotation.x = 0.35 + Math.max(0, -c) * 1.25; this.knR.rotation.x = 0.35 + Math.max(0, c) * 1.25;
    this.armL.rotation.set(s * 0.95, 0, 0.12); this.armR.rotation.set(-s * 0.95, 0, -0.12);
    this.elL.rotation.x = this.elR.rotation.x = -1.35;
  }
  /** k 0..1 through the bowling action; ball leaves the hand at 0.62 */
  bowl(k: number) {
    this.zero();
    const up = Math.min(1, k / 0.35), wh = Math.max(0, (k - 0.3) / 0.7);
    this.hips.position.y = 0.93 + Math.sin(Math.min(1, k / 0.55) * Math.PI) * 0.16;
    this.torso.rotation.set(-0.18 * up + wh * 0.95, 0.5 * (1 - wh) - 0.35 * wh, -0.12);
    this.armR.rotation.set(0.6 + k * 4.35, 0, -0.1 - 0.05 * Math.sin(k * 3));
    this.armL.rotation.set(-2.7 * up * (1 - wh) + wh * 0.9, 0, 0.15);
    this.elL.rotation.x = -0.4;
    this.legL.rotation.x = -1.15 * up * (1 - wh) - 0.35 * wh; this.knL.rotation.x = 0.9 * up * (1 - wh);
    this.legR.rotation.x = 0.5 * wh; this.knR.rotation.x = 0.25 + 0.6 * wh;
  }
  throwPose(k: number) {
    this.zero();
    const w = Math.min(1, k / 0.45), r = Math.max(0, (k - 0.45) / 0.55);
    this.torso.rotation.set(-0.15 * w + 0.5 * r, -0.6 * w + 1 * r, 0);
    this.armR.rotation.set(0.5 - 3 * w + 2.2 * r, 0, -0.4 * w); this.elR.rotation.x = -1.5 * w * (1 - r);
    this.armL.rotation.set(-1.4 * w * (1 - r), 0, 0.2);
    this.legL.rotation.x = -0.5; this.knL.rotation.x = 0.3; this.legR.rotation.x = 0.4; this.knR.rotation.x = 0.3;
  }
  pickup() { this.zero(); this.hips.position.y = 0.66; this.torso.rotation.x = 1.05; this.legL.rotation.x = -1.2; this.knL.rotation.x = 1.6; this.legR.rotation.x = -0.4; this.knR.rotation.x = 1.4; this.armL.rotation.x = -1.3; this.armR.rotation.x = -1.3; }
  catchHigh(y: number) {
    this.zero();
    const a = Math.max(-2.9, Math.min(-0.9, -0.9 - (y - 0.9) * 1.6));
    this.armL.rotation.set(a, 0, -0.16); this.armR.rotation.set(a, 0, 0.16); this.elL.rotation.x = this.elR.rotation.x = -0.35;
    this.head.rotation.x = y > 1.5 ? -0.5 : 0; this.legL.rotation.x = -0.2; this.knL.rotation.x = 0.3;
  }
  celebrate(t: number) {
    this.zero();
    const j = Math.abs(Math.sin(t * 6 + this.phase));
    this.hips.position.y = 0.93 + j * 0.24;
    this.armL.rotation.set(-2.8, 0, 0.35); this.armR.rotation.set(-2.8 + j * 0.4, 0, -0.35);
    this.legL.rotation.x = -j * 0.5; this.knL.rotation.x = j; this.knR.rotation.x = j * 0.7;
  }
  sad() { this.zero(); this.torso.rotation.x = 0.2; this.head.rotation.x = 0.4; this.armL.rotation.set(-0.5, 0, 0.55); this.armR.rotation.set(-0.5, 0, -0.55); this.elL.rotation.set(-1.3, 0, -0.9); this.elR.rotation.set(-1.3, 0, 0.9); }
  signal(kind: string, t: number) {
    this.stand(t);
    if (kind === "six") { this.armL.rotation.set(-3.05, 0, 0.1); this.armR.rotation.set(-3.05, 0, -0.1); this.elL.rotation.x = this.elR.rotation.x = 0; }
    if (kind === "four") { this.armR.rotation.set(-1.45, Math.sin(t * 7) * 0.7, 0); this.elR.rotation.x = 0; }
    if (kind === "out") { this.armR.rotation.set(-2.6, 0, 0); this.elR.rotation.x = -0.4; }
    if (kind === "wide") { this.armL.rotation.set(0, 0, 1.52); this.armR.rotation.set(0, 0, -1.52); this.elL.rotation.x = this.elR.rotation.x = 0; }
    if (kind === "noball") { this.armR.rotation.set(0, 0, -1.52); this.elR.rotation.x = 0; }
  }
  /** menu hero: bat over the shoulder */
  hero(t: number) {
    this.zero();
    const b = Math.sin(t * 1.4) * 0.015;
    this.hips.rotation.y = 0.12; this.torso.rotation.set(0.02 + b, 0.1, 0);
    this.head.rotation.y = Math.sin(t * 0.45) * 0.3;
    this.legL.rotation.set(-0.1, 0, 0.12); this.legR.rotation.set(0.08, 0, -0.14); this.knL.rotation.x = 0.12;
    this.armR.rotation.set(-0.35 + b, 0, -0.18); this.elR.rotation.set(-1.95, 0, 0);
    this.armL.rotation.set(0.06, 0, 0.3); this.elL.rotation.set(-0.55, 0, -0.35);
    if (this.bat) this.bat.rotation.set(2.75, 0.3, 0);
  }
  /** batter at the non-striker's end */
  lean(t: number) { this.stand(t); this.torso.rotation.x = 0.3; this.head.rotation.x = -0.2; this.legR.rotation.x = -0.35; this.knR.rotation.x = 0.4; if (this.bat) this.bat.rotation.set(0.3, 0, 0); }
}
