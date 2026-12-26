import * as THREE from "three";
import { awayKit, batById, teamById, venueById, type Venue } from "../data/teams";
import { audio, speak } from "./audio";
import { Humanoid, makeBat } from "./humanoid";
import { DIFFS, maxWkts, oversText, type BallEvent, type Match } from "./match";
import { aimLabel, CENTRE_Z, deliveryPos, FIELDS, flightPath, PITCH, planDelivery, resolveHit, spotToWorld, STEP, timeAtZ, type Delivery, type HitResult, type Path, type Vec } from "./physics";
import { useGame, type Call } from "./store";
import { discTexture, drawBoard } from "./textures";

type Phase = "menu" | "pre" | "runup" | "flight" | "past" | "live" | "dead" | "appeal" | "review" | "drs";
interface Agent { h: Humanoid; idx: number; name: string; role: "bowler" | "keeper" | "field"; spot: string; x: number; z: number; tx: number; tz: number; moving: boolean; d: number; react: number; busy: number }
interface Piece { m: THREE.Mesh; home: THREE.Vector3; v: THREE.Vector3; w: THREE.Vector3 }

const SWING = 0.11;
const RUN = 2.75;
const Z_NEAR = -1.0, Z_FAR = -19.15;
const say = (a: string[]) => a[Math.floor(Math.random() * a.length)];
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export const uniforms = { uTime: { value: 0 }, uExcite: { value: 0 } };

class Engine {
  root = new THREE.Group();
  phase: Phase = "menu";
  t = 0;
  // look
  lookX = 0; lookY = -0.07;
  private lastLook = -9;
  // actors
  private men: Agent[] = [];
  private non: Humanoid | null = null;
  private nonIdx = -1;
  private ump: Humanoid | null = null;
  private umpSig = "";
  private hero: Humanoid | null = null;
  private heroKey = "";
  private opp = "";
  // ball + props
  private ball: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private trail: THREE.Line;
  private trailPts: THREE.Vector3[] = [];
  private ring: THREE.Mesh;
  private marker: THREE.Mesh;
  private stumps: Piece[][] = [];
  private broken = [false, false];
  private view = new THREE.Group(); // first-person arms + bat
  private batHold = new THREE.Group();
  private batModel: THREE.Group | null = null;
  private batKey = "";
  private arms: THREE.Mesh[] = [];
  private armMats: THREE.MeshStandardMaterial[] = [];
  private legs = new THREE.Group();
  private fx: THREE.Points;
  private fxV = new Float32Array(700 * 4);
  private fxI = 0;
  private tube: THREE.Group | null = null;
  board = document.createElement("canvas");
  boardTex: THREE.CanvasTexture;
  private flash: { t: number; s: string } | null = null;
  // delivery state
  private d: Delivery | null = null;
  private ft = 0;
  private runT = 0;
  private runLen = 2.4;
  private bowlK = 0;
  private bounced = false;
  private hs = 1;
  private px = 0;
  private adv = 0;
  private keys = new Set<string>();
  private swing: { age: number; err: number; dur: number; notch: number; loft: boolean; done: boolean; at: Vec } | null = null;
  private free = 0; // practice waggle
  private padAt = 0;
  private padChecked = false;
  // live state
  private path: Path | null = null;
  private lt = 0;
  private slow = 0;
  private chaser: Agent | null = null;
  private meet = 0;
  private slack = 0;
  private hit: HitResult | null = null;
  private holder: Agent | null = null;
  private throwing: { from: Vec; to: Vec; t: number; T: number; end: 0 | 1 } | null = null;
  private runs = 0;
  private run: { p: number } | null = null;
  private queued = false;
  private side: 0 | 1 = 0; // end the user stands at
  private lifted = false;
  private queue: { t: number; f: () => void }[] = [];
  private lbw: { truth: "out" | "call" | "not"; pitch: string; impact: string; hit: string } | null = null;
  private drsT = 0;
  private menuT = 0;
  private excite = 0;
  private landed: Vec | null = null;
  radar: HTMLCanvasElement | null = null;
  private aim = "";

  constructor() {
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.05, 18, 14), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.35, emissive: "#ffffff", emissiveIntensity: 0.35 }));
    this.ball.castShadow = true;
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.0505, 0.003, 5, 26), new THREE.MeshBasicMaterial({ color: "#1f7a4d" }));
    this.ball.add(seam);
    this.ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: discTexture("rgba(0,0,0,0.7)"), transparent: true, depthWrite: false }));
    const tg = new THREE.BufferGeometry();
    tg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(28 * 3), 3));
    tg.setAttribute("color", new THREE.BufferAttribute(new Float32Array(28 * 4), 4));
    this.trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    this.trail.frustumCulled = false;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.115, 0.135, 48), new THREE.MeshBasicMaterial({ color: "#f2b632", transparent: true, depthTest: false, side: THREE.DoubleSide }));
    this.ring.renderOrder = 20;
    const inner = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.112, 40), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.65, depthTest: false, side: THREE.DoubleSide }));
    inner.renderOrder = 20;
    inner.name = "inner";
    this.ring.userData.inner = inner;
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.17, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#c8202f", transparent: true, depthWrite: false }));
    this.marker.position.y = 0.03;
    this.marker.renderOrder = 2;
    // stumps
    const sg = new THREE.CylinderGeometry(0.018, 0.018, 0.71, 12), bg = new THREE.CylinderGeometry(0.009, 0.009, 0.11, 8).rotateZ(Math.PI / 2);
    for (const z of [0, -PITCH]) {
      const set: Piece[] = [];
      const wood = new THREE.MeshStandardMaterial({ color: "#f0e3c0", roughness: 0.5, emissive: "#ff2a1a", emissiveIntensity: 0 });
      const add = (g: THREE.BufferGeometry, x: number, y: number) => { const m = new THREE.Mesh(g, wood); m.castShadow = true; m.position.set(x, y, z); this.root.add(m); set.push({ m, home: m.position.clone(), v: V(0, 0, 0), w: V(0, 0, 0) }); };
      [-0.095, 0, 0.095].forEach((x) => add(sg, x, 0.355));
      [-0.048, 0.048].forEach((x) => add(bg, x, 0.72));
      this.stumps.push(set);
    }
    // arms
    const ag = new THREE.CylinderGeometry(0.036, 0.05, 1, 12);
    ag.translate(0, -0.5, 0);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: "#a06a45", roughness: 0.8 });
      const m = new THREE.Mesh(ag, mat);
      this.arms.push(m); this.armMats.push(mat); this.view.add(m);
    }
    this.view.add(this.batHold);
    const pad = new THREE.MeshStandardMaterial({ color: "#f3f1e8", roughness: 0.7 }), shoe = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.5 });
    [-0.02, 0.16].forEach((x, i) => {
      const p = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.42, 5, 14), pad); p.position.set(x, 0.38, i ? 0.12 : -0.2); p.scale.z = 0.7;
      const s = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.17, 4, 10).rotateX(Math.PI / 2).rotateY(-0.9), shoe); s.position.set(x + 0.04, 0.06, i ? 0.1 : -0.24);
      p.castShadow = s.castShadow = true; this.legs.add(p, s);
    });
    // particles
    const fg = new THREE.BufferGeometry();
    const fp = new Float32Array(700 * 3).fill(-99);
    fg.setAttribute("position", new THREE.BufferAttribute(fp, 3));
    fg.setAttribute("color", new THREE.BufferAttribute(new Float32Array(700 * 3), 3));
    this.fx = new THREE.Points(fg, new THREE.PointsMaterial({ size: 0.5, map: discTexture("rgba(255,255,255,1)"), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.fx.frustumCulled = false;
    this.root.add(this.ball, this.ballShadow, this.trail, this.ring, inner, this.marker, this.view, this.legs, this.fx);
    this.board.width = 768; this.board.height = 320;
    this.boardTex = new THREE.CanvasTexture(this.board);
    this.boardTex.colorSpace = THREE.SRGBColorSpace;
    this.showPlay(false);
    this.paintBoard();
    useGame.subscribe((s, p) => {
      if (s.screen !== p.screen) { if (s.screen === "match") this.start(); else if (p.screen === "match") this.toMenu(); }
      if (s.match !== p.match || s.heroTeam !== p.heroTeam) this.paintBoard();
      if (s.settings !== p.settings) audio.volume(s.settings.volume, s.settings.crowd);
      if (s.paused !== p.paused) audio.hush(s.paused);
    });
  }

  // ------------------------------------------------------------------ setup
  private showPlay(on: boolean) {
    for (const o of [this.ball, this.ballShadow, this.trail, this.view, this.legs]) o.visible = on;
    if (!on) { this.ring.visible = this.marker.visible = false; (this.ring.userData.inner as THREE.Mesh).visible = false; }
  }
  private get g() { return useGame.getState(); }
  private get m(): Match { return this.g.match!; }
  private get venue(): Venue { return venueById(this.m.cfg.venue); }
  private get diff() { return DIFFS[this.g.settings.difficulty]; }
  private get ts() { return this.diff.ts * (this.g.hud.zone > 0 ? 0.82 : 1); }

  private toMenu() {
    this.phase = "menu"; this.queue = []; this.showPlay(false); this.clearTube();
    this.men.forEach((a) => (a.h.root.visible = false));
    if (this.non) this.non.root.visible = false;
    if (this.ump) this.ump.root.visible = false;
    this.resetStumps(); this.excite = 0; this.menuT = 0;
  }
  private start() {
    const m = this.m;
    const o = teamById(m.cfg.opp), u = teamById(m.cfg.user);
    this.men.forEach((a) => a.h.dispose());
    const strip = awayKit(o.kit, u.kit);
    this.opp = o.id;
    this.men = o.players.map((p, i) => {
      const role = p.keeper ? "keeper" : "field";
      const h = new Humanoid({ kit: strip, player: p, short: o.short, role });
      this.root.add(h.root);
      return { h, idx: i, name: p.name, role, spot: "", x: 0, z: 0, tx: 0, tz: 0, moving: false, d: 0, react: 0.35, busy: 0 } as Agent;
    });
    this.ump ??= new Humanoid({ kit: o.kit, player: { ...o.players[0], num: 3 }, short: "", role: "umpire" });
    this.ump.root.visible = true;
    this.root.add(this.ump.root);
    this.ump.at(-0.35, -23.2).face(0, 0);
    this.nonIdx = -1;
    const spec = batById(this.g.bat);
    if (this.batKey !== spec.id + u.id) {
      this.batKey = spec.id + u.id;
      this.batHold.clear();
      this.batModel = makeBat(spec);
      this.batHold.add(this.batModel, this.gloves(u.kit.trim, u.kit.base));
    }
    const sleeve = u.kit.pattern === "halves" || u.kit.pattern === "shoulders" ? u.kit.alt : u.kit.base;
    this.armMats[2].color.set(sleeve); this.armMats[3].color.set(sleeve);
    this.showPlay(true);
    this.queue = []; this.excite = 0.3;
    audio.unlock(); audio.drum();
    this.lookX = 0; this.lookY = -0.07;
    this.g.setHud({ newBat: null, line: m.target ? `${m.target - m.score} needed from ${m.cfg.overs * 6 - m.balls}` : m.cfg.kind === "nets" ? "Nets. Swing at everything." : "Set them a total." });
    this.newBall(1.2);
  }
  private gloves(trim: string, base: string) {
    const g = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: "#f5f3ea", roughness: 0.75 }), tr = new THREE.MeshStandardMaterial({ color: trim, roughness: 0.7 }), bs = new THREE.MeshStandardMaterial({ color: base, roughness: 0.7 });
    for (const [y, s] of [[0.065, 1], [-0.045, 0.96]]) {
      const h = new THREE.Group(); h.position.y = y; h.scale.setScalar(s);
      const palm = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.045, 5, 12).rotateX(Math.PI / 2), white); palm.position.set(0.034, 0, 0.012); h.add(palm);
      for (let i = 0; i < 4; i++) {
        const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0135, 0.036, 4, 8).rotateX(Math.PI / 2), i % 2 ? white : tr); f.position.set(0.012, 0.036 - i * 0.025, -0.034); f.rotation.y = 0.7; h.add(f);
        const f2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0135, 0.03, 4, 8).rotateX(Math.PI / 2), i % 2 ? tr : white); f2.position.set(-0.026, 0.036 - i * 0.025, -0.006); h.add(f2);
      }
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.047, 0.05, 14), bs); cuff.position.set(0.075, -0.01, 0.055); cuff.rotation.set(0.7, 0, -1.1); h.add(cuff);
      g.add(h);
    }
    return g;
  }

  private newBall(wait = 1) {
    const m = this.m;
    this.clearTube();
    const s = m.bat[m.striker];
    this.hs = s.lefty ? -1 : 1;
    if (this.nonIdx !== m.bat[m.non].idx) {
      this.non?.dispose();
      const u = teamById(m.cfg.user);
      this.nonIdx = m.bat[m.non].idx;
      this.non = new Humanoid({ kit: u.kit, player: u.players[this.nonIdx], short: u.short, role: "batter", bat: batById(this.g.bat) });
      this.root.add(this.non.root);
    }
    const skin = teamById(m.cfg.user).players[s.idx].skin;
    this.armMats[0].color.set(skin); this.armMats[1].color.set(skin);
    const b = m.bowl[m.bowler];
    const spin = b.type === "off" || b.type === "leg";
    const ov = Math.floor(m.balls / 6), left = m.cfg.overs - ov;
    const phase = ov < Math.max(1, Math.round(m.cfg.overs * 0.3)) ? "pp" : left <= Math.max(1, m.cfg.overs * 0.2) ? "death" : "mid";
    const field = FIELDS[phase === "death" ? "death" : phase === "pp" ? "pp" : spin ? "spin" : "mid"];
    let k = 0;
    const R = this.venue.radius;
    for (const a of this.men) {
      a.h.root.visible = true; a.moving = false; a.busy = 0; a.d = Math.random() * 6;
      if (a.idx === b.idx) { a.role = "bowler"; a.spot = "Bowler"; a.x = 0.95; a.z = spin ? -25.5 : -37; a.react = 0.55; }
      else if (a.role === "keeper" || a.idx === 4) { a.role = "keeper"; a.spot = "Keeper"; a.x = 0.25 * this.hs; a.z = spin ? 1.5 : 11.5; a.react = spin ? 0.3 : 0.16; }
      else { a.role = "field"; const f = field[k++]; const p = spotToWorld(f, this.hs, R); a.spot = f[0]; a.x = p.x + Math.random() * 2 - 1; a.z = p.z + Math.random() * 2 - 1; a.react = f[0] === "Slip" ? 0.18 : 0.42 / this.diff.field; }
      a.tx = a.x; a.tz = a.z;
      a.h.at(a.x, a.z).face(0, -1);
    }
    this.d = planDelivery(b.type, b.skill, this.venue, phase, this.hs, this.g.settings.difficulty);
    if (m.cfg.kind === "nets") this.d.wide = false;
    this.runLen = spin ? 1.7 : 2.5;
    this.phase = "pre"; this.runT = -wait; this.ft = 0; this.bowlK = 0; this.bounced = false; this.swing = null; this.free = 0;
    this.padChecked = false; this.padAt = Math.random() * 0.42 - 0.16;
    this.path = null; this.lt = 0; this.slow = 0; this.chaser = null; this.holder = null; this.throwing = null; this.runs = 0; this.run = null; this.queued = false; this.side = 0; this.hit = null; this.lifted = false; this.landed = null; this.lbw = null;
    this.px = 0; this.adv = 0; this.umpSig = ""; this.trailPts = [];
    this.resetStumps();
    this.lastLook = -9; this.lookX = wrap(this.lookX); this.lookY = clamp(this.lookY, -1, 1);
    this.g.setHud({ phase: "pre", call: null, timing: null, speed: null, drs: null, review: 0, running: 0 });
  }
  private after(t: number, f: () => void) { this.queue.push({ t, f }); }

  // ------------------------------------------------------------------ input
  look(dx: number, dy: number) {
    if (this.phase === "menu" || this.phase === "drs") return;
    const k = 0.0021 * this.g.settings.sens;
    this.lookX += dx * k; this.lookY = clamp(this.lookY - dy * k, -1.25, 1.1);
    if (Math.abs(dx) + Math.abs(dy) > 1) this.lastLook = this.t;
  }
  wheel(dy: number, mode: number) {
    if (!dy) return;
    const n = Math.min(3, (Math.abs(dy) * (mode === 1 ? 33 : mode === 2 ? 400 : 1)) / 100);
    const loft = this.g.settings.invertScroll ? dy > 0 : dy < 0;
    if (this.swing && !this.swing.done) { this.swing.notch += n; return; }
    if (this.phase === "flight" && !this.swing && this.d) {
      const d = this.d;
      const zH = this.zHit;
      const rem = (timeAtZ(d, zH) - this.ft) / this.ts;
      const last = (timeAtZ(d, zH + 1.15) - this.ft) / this.ts;
      this.swing = { age: 0, err: SWING - rem, dur: clamp(last, 0.035, SWING), notch: n, loft, done: false, at: deliveryPos(d, timeAtZ(d, zH)) };
      audio.whoosh();
    } else if ((this.phase === "pre" || this.phase === "runup") && this.free <= 0) this.free = 0.5;
  }
  click() {
    if (this.g.paused) return;
    if (this.phase === "review") return;
    if (this.phase === "dead") { const q = this.queue[0]; if (q && q.t > 0.05 && this.t - this.deadAt > 0.5) q.t = 0.05; return; }
    if (this.phase === "pre" && this.runT < -0.15) { this.runT = -0.15; return; }
    this.callRun();
  }
  private deadAt = 0;
  key(code: string, down: boolean, shift: boolean) {
    if (down) this.keys.add(code); else this.keys.delete(code);
    if (!down) return;
    if (code === "Space") this.phase === "live" ? this.callRun() : this.wheel((shift ? -1 : 1) * (this.g.settings.invertScroll ? -1 : 1) * 260, 0);
    if (code === "KeyR" && this.phase === "review") this.review();
    if (code === "KeyN" && this.phase === "review") this.acceptOut();
  }
  private callRun() {
    if (this.phase !== "live" || this.path === null) return;
    if (this.run) { if (this.run.p > 0.3) this.queued = true; } else this.startRun();
  }
  private startRun() { this.run = { p: 0 }; this.queued = false; this.g.setHud({ running: this.runs + 1 }); }
  private get zHit() { return -2.3 - this.adv; }

  // ------------------------------------------------------------------ calls
  private call(title: string, sub: string | undefined, tone: Call["tone"]) { this.g.setHud({ call: { id: Math.random(), title, sub, tone } }); }
  private comment(s: string) { this.g.setHud({ line: s }); speak(s, this.g.settings.voice); }
  private heat(n: number) {
    const h = this.g.hud;
    if (h.zone > 0) { this.g.setHud({ zone: Math.max(0, h.zone - 1), heat: h.zone - 1 > 0 ? 100 : 0 }); return; }
    const v = clamp(h.heat + n, 0, 100);
    if (v >= 100) { this.g.setHud({ heat: 100, zone: 6 }); this.after(1.1, () => this.call("In the zone", "Time slows for six balls", "info")); audio.horn(); } else this.g.setHud({ heat: v });
  }
  private cheer(k: number) { this.excite = Math.max(this.excite, k); audio.cheer(k); }

  private commit(e: BallEvent, wait: number) {
    this.phase = "dead"; this.deadAt = this.t;
    const outName = e.wicket ? this.m.bat[this.m.striker].name : "";
    const bowler = this.m.bowler;
    const { overDone, m } = this.g.ball(e);
    this.g.setHud({ phase: "dead", running: 0 });
    if (!e.wide) this.heat(e.wicket ? -100 : e.boundary ? 12 : e.runs ? 3 : -8);
    // milestones
    if (e.runs) for (const b of m.bat) for (const n of [50, 100]) if (b.runs >= n && b.runs - e.runs < n && (b.idx === m.bat[m.striker].idx || b.idx === m.bat[m.non].idx)) { this.after(0.9, () => { this.call(n === 50 ? "Fifty" : "Century", `${b.name}, ${b.runs} off ${b.balls}`, "info"); this.cheer(1); audio.horn(); }); wait += 1.6; }
    if (e.wicket && m.cfg.kind !== "nets" && !m.done) { const nb = m.bat[m.next - 1]; this.after(Math.min(wait - 0.6, 1.7), () => this.g.setHud({ newBat: `${nb.name} comes in for ${outName}` })); wait += 1; }
    if (m.freeHit && e.noball) wait += 0.6;
    this.after(wait, () => {
      this.g.setHud({ newBat: null });
      if (m.done) { this.phase = "dead"; if (m.target !== null && m.score >= m.target) { this.fireworks(5); this.cheer(1); audio.horn(); this.call("Won it", `${teamById(m.cfg.user).name} get home`, "six"); this.after(3, () => this.g.inningsOver()); } else this.g.inningsOver(); return; }
      if (overDone) {
        const b = m.bowl[bowler];
        this.g.setHud({ call: null, overCard: { over: m.balls / 6, runs: m.curOver, bowler: b.name, fig: `${b.wkts}-${b.runs} (${oversText(b.balls)})` } });
        this.after(2.6, () => { this.g.setHud({ overCard: null }); this.g.advanceOver(); this.newBall(1); });
      } else this.newBall(m.cfg.kind === "nets" ? 0.5 : 0.9);
    });
  }
  private wicket(how: string, sub: string, line: string, e: { end?: "striker" | "non"; credit?: boolean; runs?: number; shot?: { x: number; z: number } } = {}, wait = 2.9) {
    this.call("Out", sub, "out");
    this.comment(line);
    this.umpSig = "out";
    audio.groan();
    this.excite = 0.5;
    this.commit({ runs: e.runs ?? 0, wicket: { how, end: e.end ?? "striker", credit: e.credit ?? true }, shot: e.shot, noball: this.d?.noball }, wait);
  }
  private get safe() { return this.m.freeHit || !!this.d?.noball; }

  // ------------------------------------------------------------------ frame
  cam: THREE.PerspectiveCamera | null = null;
  update(dtRaw: number, cam: THREE.PerspectiveCamera) {
    this.cam = cam;
    const dt = Math.min(dtRaw, 0.05);
    const st = this.g;
    if (st.paused && this.phase !== "menu") return;
    this.t += dt;
    uniforms.uTime.value = this.t;
    this.excite = Math.max(0.06, this.excite - dt * 0.16);
    uniforms.uExcite.value += (this.excite - uniforms.uExcite.value) * Math.min(1, dt * 5);
    this.stepFx(dt); this.stepStumps(dt);
    if (this.flash && (this.flash.t -= dt) <= 0) { this.flash = null; this.paintBoard(); }
    if (this.phase === "menu") { this.menu(dt, cam); return; }
    if (this.hero) this.hero.root.visible = false;
    for (let i = 0; i < this.queue.length; i++) this.queue[i].t -= dt;
    const due = this.queue.filter((q) => q.t <= 0);
    if (due.length) { this.queue = this.queue.filter((q) => q.t > 0); due.forEach((q) => q.f()); if ((this.phase as Phase) === "menu") return; }

    if (this.phase === "pre" || this.phase === "runup" || this.phase === "flight") this.shuffle(dt);
    if (this.phase === "pre") { this.runT += dt; if (this.runT >= 0) { this.phase = "runup"; st.setHud({ phase: "runup", call: null }); audio.anticipation(1); } }
    if (this.phase === "runup") { this.runT += dt; if (this.runT >= this.runLen) this.release(); }
    if (this.phase === "flight" || this.phase === "past") this.flight(dt);
    if (this.phase === "live") this.live(dt);
    if (this.phase === "review") { const hud = this.g.hud, r = hud.review - dt; if (r <= 0) this.acceptOut(); else if (Math.ceil(r) !== Math.ceil(hud.review)) st.setHud({ review: r }); else hud.review = r; }
    if (this.phase === "drs") this.stepDrs(dt);
    if (this.phase === "dead" && this.path && this.lifted) this.coast(dt);
    if (this.swing) { this.swing.age += dt; this.contact(); }
    if (this.free > 0) this.free -= dt;

    this.animate(dt);
    this.camera(dt, cam);
    this.viewModel();
    this.drawBall(cam);
    this.helpers(cam);
    this.drawRadar();
    const deg = (this.lookX * 1.75 * this.hs * 180) / Math.PI;
    const lab = aimLabel(deg);
    if (lab !== this.aim) { this.aim = lab; st.setHud({ aim: lab }); }
  }

  private shuffle(dt: number) {
    const k = this.keys, h = this.hs;
    const dx = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    this.px = clamp(this.px + dx * h * dt * 1.7, -0.6, 0.6);
    const f = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    this.adv = clamp(this.adv + f * dt * 2.6, -0.45, 1.7);
  }
  private release() {
    const d = this.d!;
    this.phase = "flight"; this.ft = 0;
    this.g.setHud({ phase: "flight", speed: { kph: Math.round(d.kph), name: d.name } });
  }
  private flight(dt: number) {
    const d = this.d!;
    const before = this.ft;
    this.ft += dt * this.ts;
    const p = deliveryPos(d, this.ft);
    if (!this.bounced && this.ft >= d.t1) { this.bounced = true; audio.bounce(); this.burst(d.bounce, 9, ["#d9c08e", "#bfa06a"], 1.2, 5, 0.4); }
    const spinner = d.spin;
    // pads
    const tPad = timeAtZ(d, -0.75 - this.adv);
    if (!this.padChecked && this.ft >= tPad && before < tPad + 0.1 && (!this.swing || this.swing.done || this.swing.age > this.swing.dur)) {
      this.padChecked = true;
      const x = p.x * this.hs - this.px;
      const lo = -0.62, hi = this.swing ? this.padAt : -0.2;
      if (x > lo && x < hi && p.y < 0.72) { this.pads(p); return; }
    }
    const t0 = timeAtZ(d, -0.03);
    if (before < t0 && this.ft >= t0 && Math.abs(p.x) < 0.152 && p.y < 0.745) {
      this.breakStumps(0, V(p.x * 3, 1.5, d.v2.z * 0.35));
      this.path = flightPath(p, { x: p.x * 9, y: 1.5, z: d.v2.z * 0.28 }, 999); this.lifted = true; this.lt = 0;
      if (this.safe) { this.call("Bowled, but safe", d.noball ? "No ball" : "Free hit", "info"); this.finishDot(d.noball ? "Free hit coming. Huge let-off." : "Free hit saves them. Stumps everywhere."); return; }
      const b = this.m.bowl[this.m.bowler].name;
      this.wicket(`b ${b}`, `Bowled ${b}`, say([`${d.name}, and the stumps are gone.`, "Through the gate. Timber.", `Clean bowled. ${b} is off on a run.`]));
      return;
    }
    // keeper take
    const k = this.men.find((a) => a.role === "keeper")!;
    if (p.z >= k.z - 0.35) {
      audio.gloves();
      if (spinner && this.adv > 0.55 && this.swing && !this.safe) {
        if (Math.random() < 0.78) {
          this.breakStumps(0, V(0.4, 1.4, -1.5));
          const b = this.m.bowl[this.m.bowler].name;
          this.wicket(`st ${k.name} b ${b}`, `Stumped ${k.name}`, "Down the track, past the bat, bails off. Miles out."); return;
        }
        this.finishDot("Stumping chance missed! The keeper fumbled it."); return;
      }
      if (d.wide) { this.umpSig = "wide"; this.call("Wide", "One extra", "info"); this.comment(say(["Too wide. Free run.", "Drifts away, the umpire stretches both arms."])); this.commit({ runs: 0, wide: true }, 1.5); return; }
      this.finishDot(this.swing ? say(["Beaten all ends up.", "Swing and a miss.", `${d.name}. Past the edge.`]) : say(["Left alone.", "Shoulders arms. Watches it through.", "No shot offered."]));
    } else if (p.z > 0.4) this.phase = "past";
  }
  private finishDot(line: string) {
    this.comment(line);
    if (this.d!.noball) this.noball();
    this.commit({ runs: 0, noball: this.d!.noball }, 1.3);
  }
  private noball() { this.umpSig = "noball"; this.call("No ball", "Next one is a free hit", "info"); }

  // ------------------------------------------------------------------ bat on ball
  private contact() {
    const s = this.swing!;
    if (s.done || s.age < s.dur) return;
    const d = this.d!;
    const g = this.g, m = this.m;
    if (this.phase !== "flight") { s.done = true; return; }
    const bat = m.bat[m.striker], spec = batById(g.bat), zone = g.hud.zone > 0;
    const window = this.diff.window * (0.8 + bat.bat / 450) * spec.sweet * (zone ? 1.25 : 1);
    const early = s.err < -window;
    if (!early && this.ft < timeAtZ(d, this.zHit - 0.45)) return;
    s.done = true;
    const B = early ? s.at : deliveryPos(d, this.ft);
    s.at = B;
    const r = resolveHit({ err: s.err, window, power: clamp(0.36 + 0.21 * s.notch, 0.42, 1), loft: s.loft, aim: this.lookX * 1.75 * this.hs, rel: B.x * this.hs - this.px, y: B.y, kph: d.kph, short: d.short, batPower: spec.power * (0.9 + bat.bat / 900) * (zone ? 1.07 : 1) });
    g.setHud({ timing: { v: clamp(s.err / window, -1.2, 1.2), q: r.q, name: r.q === "miss" ? (Math.abs(s.err) < window ? "Out of reach" : s.err > 0 ? "Too late" : "Too early") : r.name, id: Math.random() } });
    if (r.q === "miss") return;
    if (r.inside) {
      audio.bat(0.4, false);
      this.breakStumps(0, V(0.5, 1.2, 5));
      this.path = flightPath({ x: 0.05, y: 0.4, z: 0.1 }, { x: 1, y: 1, z: 6 }, 999); this.lifted = true; this.lt = 0; this.phase = "dead";
      if (this.safe) { this.call("Safe", "Free hit", "info"); this.finishDot("Dragged on, but it doesn't count."); } else this.wicket(`b ${m.bowl[m.bowler].name}`, "Played on", "Chopped on! Inside edge onto middle stump.");
      return;
    }
    this.hit = r;
    const clean = r.q !== "edge";
    audio.bat(clean ? 0.55 + r.speed / 85 : 0.4, clean);
    if (r.q === "perfect") {
      this.slow = 0.16;
      this.burst(B, 22, zone ? ["#ffb12b", "#ff5a1f"] : ["#fff6d8", "#f2b632"], 3.4, 3, 0.45, 0.4);
      this.heat(zone ? 0 : 16);
      useGame.setState({ career: { ...g.career, perfects: g.career.perfects + 1 } });
    } else if (r.q === "good") this.heat(zone ? 0 : 6);
    const c = Math.cos(r.elev) * r.speed;
    this.launch(B, { x: Math.sin(r.theta) * this.hs * c, y: Math.sin(r.elev) * r.speed, z: -Math.cos(r.theta) * c });
    this.phase = "live";
    this.lt = 0;
    g.setHud({ phase: "live" });
    this.runs = 0;
  }
  private launch(p: Vec, v: Vec) {
    this.path = flightPath(p, v, this.venue.radius);
    this.lifted = true;
    const P = this.path;
    const stop = P.rope >= 0 ? P.rope : P.p.length - 1;
    let best: Agent | null = null, bi = 1e9, second: Agent | null = null, si = 1e9;
    for (const a of this.men) {
      const spd = (a.role === "bowler" ? 5.4 : 6.5) * (0.9 + 0.1 * this.diff.field);
      const reach = a.role === "keeper" || a.spot === "Slip" ? 1.25 : 1.05;
      let at = -1, sl = 0;
      for (let i = 6; i <= stop; i += 3) {
        const q = P.p[i];
        if (q.y > 2.35) continue;
        const need = a.react + a.busy + Math.max(0, Math.hypot(q.x - a.x, q.z - a.z) - reach) / spd;
        if (need <= i * STEP) { at = i; sl = i * STEP - need; break; }
      }
      if (at < 0 && P.rope < 0) { const q = P.p[stop]; at = Math.ceil((a.react + a.busy + Math.max(0, Math.hypot(q.x - a.x, q.z - a.z) - reach) / spd) / STEP); }
      if (at >= 0 && at < bi) { second = best; si = bi; best = a; bi = at; this.slack = sl; } else if (at >= 0 && at < si) { second = a; si = at; }
    }
    this.chaser = best; this.meet = bi;
    const end = P.p[stop];
    if (best) { const q = P.p[Math.min(bi, P.p.length - 1)]; best.tx = q.x; best.tz = q.z; best.moving = true; if (second && si < 1e9 && Math.hypot(second.x - q.x, second.z - q.z) < 40) { second.tx = q.x + (second.x - q.x) * 0.25; second.tz = q.z + (second.z - q.z) * 0.25; second.moving = true; } }
    else { // give chase, will not make it
      const near = [...this.men].filter((a) => a.role === "field").sort((a, b) => Math.hypot(a.x - end.x, a.z - end.z) - Math.hypot(b.x - end.x, b.z - end.z)).slice(0, 2);
      near.forEach((a, i) => { a.tx = end.x * (0.97 - i * 0.05); a.tz = CENTRE_Z + (end.z - CENTRE_Z) * (0.97 - i * 0.05); a.moving = true; });
    }
    const k = this.men.find((a) => a.role === "keeper")!, b = this.men.find((a) => a.role === "bowler")!;
    if (k !== best) { k.tx = 0.5; k.tz = 0.7; k.moving = true; }
    if (b !== best) { b.tx = -0.6; b.tz = -PITCH - 0.7; b.moving = true; }
  }

  private get clock() { // live time with a short bullet-time on perfect contact
    return this.slow > 0 ? 0.12 : this.lt < 0.5 && this.hit?.q === "perfect" ? 0.6 : 1;
  }
  private live(dt0: number) {
    const dt = dt0 * this.clock;
    if (this.slow > 0) this.slow -= dt0;
    this.lt += dt;
    const P = this.path!;
    const i = Math.floor(this.lt / STEP);
    this.stepMen(dt);
    this.stepRun(dt);
    if (!this.landed && P.bounced >= 0 && i >= P.bounced) this.landed = P.p[P.bounced];
    // rope
    if (!this.holder && P.rope >= 0 && i >= P.rope) { this.boundary(P); return; }
    // fielder meets ball
    if (!this.holder && this.chaser && i >= this.meet) this.take(P, Math.min(i, P.p.length - 1));
    if (this.phase !== "live") return;
    if (this.holder && !this.throwing) {
      const h = this.holder;
      h.busy -= dt;
      if (h.busy <= 0) {
        const dN = Math.hypot(h.x, h.z), dF = Math.hypot(h.x, h.z + PITCH);
        const end: 0 | 1 = dN < dF ? 0 : 1;
        const dist = Math.min(dN, dF);
        this.throwing = { from: { x: h.x, y: 1.9, z: h.z }, to: { x: 0, y: 0.75, z: end ? -PITCH : 0 }, t: 0, T: Math.max(0.18, dist / 27), end };
      }
    }
    if (this.throwing) {
      const T = this.throwing;
      T.t += dt;
      if (T.t >= T.T) {
        if (this.run) {
          // both runners must make ground at the end the ball comes to
          const left = 1 - this.run.p;
          if (left > 0.05 && !this.holder!.h.root.userData.missed) {
            this.holder!.h.root.userData.missed = true;
            if (Math.random() < 0.8 * this.diff.field) {
              this.breakStumps(T.end, V(1, 1.5, T.end ? -2 : 2));
              const userOut = (this.side === 0) === (T.end === 1);
              this.holder!.h.root.userData.missed = false;
              this.endRunOut(userOut);
              return;
            }
            this.comment("Shy at the stumps, and it misses!");
          }
        } else { this.settleBall(); return; }
      }
    }
    if (i > P.p.length + 900) this.settleBall();
  }
  private endRunOut(userOut: boolean) {
    const f = this.holder!;
    // after n completed runs, the pair have swapped n times
    const end = (this.runs % 2 === 0) === userOut ? "striker" : "non";
    // applyBall swaps for odd runs first, so translate to post-swap positions
    const e: "striker" | "non" = this.runs % 2 ? (end === "striker" ? "non" : "striker") : end;
    this.wicket(`run out (${f.name})`, `Run out by ${f.name}`, say(["Direct hit! They were short by a yard.", "Terrible call. Run out.", "No run there, and they have paid for it."]), { end: e, credit: false, runs: this.runs, shot: this.shotXZ() });
  }
  private shotXZ() { const P = this.path!; const p = this.holder ? { x: this.holder.x, z: this.holder.z } : P.p[P.rope >= 0 ? P.rope : P.p.length - 1]; return { x: p.x, z: p.z }; }
  private take(P: Path, i: number) {
    const a = this.chaser!;
    const p = P.p[i], q = P.p[Math.max(0, i - 3)];
    const sp = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) / (3 * STEP);
    const air = P.bounced < 0 || i < P.bounced;
    const f = this.diff.field;
    if (air) {
      let c = 0.95 - Math.max(0, sp - 20) * 0.017 - (this.slack < 0.12 ? 0.22 : 0);
      if (a.role === "keeper" || a.spot === "Slip") c = 0.8;
      if (Math.random() < c * f) {
        this.holder = a; a.busy = 9; a.moving = false; audio.gloves();
        if (this.safe) { this.call("Caught, but safe", this.d!.noball ? "No ball" : "Free hit", "info"); a.busy = 0.5; return; }
        const b = this.m.bowl[this.m.bowler].name;
        const c2 = a.role === "bowler";
        this.men.forEach((x) => { if (x !== a) x.moving = false; });
        this.wicket(c2 ? `c & b ${b}` : `c ${a.name} b ${b}`, c2 ? `Caught and bowled ${b}` : `Caught ${a.name}, ${a.spot.toLowerCase()}`,
          a.role === "keeper" ? "Thin edge, and the keeper does the rest." : a.spot === "Slip" ? "Flies to slip. Taken low." : say([`In the air... and ${a.name} holds it.`, `Straight down ${a.spot.toLowerCase()}'s throat.`, `${a.name} settles under it. Gone.`]), { shot: { x: p.x, z: p.z } });
        return;
      }
      this.comment(say([`Dropped! ${a.name} puts it down.`, `${a.name} gets hands to it... and spills it.`]));
      this.call("Dropped", a.name, "info");
      this.excite = 0.6; audio.cheer(0.35);
      a.busy = 0.9;
      this.relaunch(p, { x: (Math.random() - 0.5) * 6, y: 1.4, z: (Math.random() - 0.5) * 6 });
      return;
    }
    if (Math.random() < 0.025 + Math.max(0, sp - 18) * 0.012 / f && this.hit && !a.h.root.userData.fumbled) {
      a.h.root.userData.fumbled = true;
      this.comment(`Misfield from ${a.name}!`);
      a.busy = 0.8;
      this.relaunch(p, { x: ((p.x - q.x) / (3 * STEP)) * 0.55, y: 0.6, z: ((p.z - q.z) / (3 * STEP)) * 0.55 });
      return;
    }
    this.holder = a; a.busy = 0.42; a.moving = false; a.h.root.userData.missed = false;
    if (!this.run && this.runs === 0 && sp > 14) audio.gloves();
  }
  private relaunch(p: Vec, v: Vec) {
    const keep = this.hit;
    this.launch(p, v);
    if (this.path) this.path.bounced = 0;
    this.lt = 0; this.hit = keep ? { ...keep, q: "ok" } : null;
  }
  private boundary(P: Path) {
    const six = P.bounced < 0 || P.rope < P.bounced;
    const e = P.p[P.rope];
    this.men.forEach((a) => (a.moving = false));
    const n = this.hit?.name ?? "Shot";
    if (six) {
      // project the landing spot as if the stands were not there
      let j = P.rope; while (j < P.p.length - 1 && P.p[j].y > 0.1) j++;
      const L = P.p[j];
      const dist = Math.round(Math.hypot(L.x, L.z + 1));
      const c = this.g.career;
      if (this.m.cfg.kind !== "nets" && dist > c.longest) useGame.setState({ career: { ...c, longest: dist } });
      this.call("Six", `${dist} metres. ${n}`, "six");
      this.comment(say([`${n}. That is out of here.`, `Gone. ${dist} metres.`, "Don't bother chasing that one.", "Into the crowd, somebody is keeping that ball.", "High, handsome, and well over the rope."]));
      this.umpSig = "six"; this.cheer(1); audio.horn(); this.fireworks(3); this.setFlash("SIX");
    } else {
      this.call("Four", this.hit?.q === "edge" ? "Off the edge" : n, "four");
      this.comment(this.hit?.q === "edge" ? say(["Streaky, but they all count.", "Edged and wide of everyone."]) : say([`${n}. Races away.`, `Finds the gap. ${n}.`, "Bang. No one moved.", "Beautiful hands. Four."]));
      this.umpSig = "four"; this.cheer(0.65); audio.drum(); this.setFlash("FOUR");
    }
    if (this.d!.noball) this.after(1.6, () => this.noball());
    this.commit({ runs: six ? 6 : 4, boundary: six ? 6 : 4, noball: this.d!.noball, shot: { x: e.x, z: e.z } }, six ? 3 : 2.3);
  }
  private settleBall() {
    const r = this.runs;
    if (r > 0) this.comment(say(r === 1 ? ["Easy single.", "Knocked into the gap for one.", "They rotate the strike."] : r === 2 ? ["Two. Good running.", "Pushed hard, back for the second."] : [`${r} of them. Superb between the wickets.`]));
    else if (this.hit) this.comment(this.hit.q === "edge" ? "Off the edge, falls safely." : say([`${this.hit.name}, straight to ${this.holder?.spot.toLowerCase() ?? "the field"}.`, "Good shot. Better fielding.", "No run."]));
    if (this.d!.noball) this.noball();
    this.commit({ runs: r, noball: this.d!.noball, shot: this.shotXZ() }, 1.05);
  }
  private coast(dt: number) { this.lt += dt; this.stepMen(dt); }

  private stepRun(dt: number) {
    const s = this.g;
    if (!this.path) return;
    const P = this.path;
    const roped = !this.holder && !this.chaser && P.rope >= 0;
    if (this.run) {
      this.run.p += dt / RUN;
      if (this.run.p >= 1) {
        this.runs++; this.side = this.side ? 0 : 1; this.run = null;
        if (this.queued || (s.settings.autoRun && this.wantRun())) this.startRun(); else { s.setHud({ running: 0 }); if (this.throwing && this.throwing.t >= this.throwing.T) this.settleBall(); }
      }
    } else if (s.settings.autoRun && !roped && this.lt > 0.3 && this.wantRun()) this.startRun();
  }
  private wantRun() {
    if (this.runs >= 3 || this.m.cfg.kind === "nets") return false;
    let eta: number;
    if (this.throwing) eta = this.throwing.T - this.throwing.t;
    else {
      const a = this.holder ?? this.chaser;
      if (!a) return false;
      const x = this.holder ? a.x : a.tx, z = this.holder ? a.z : a.tz;
      eta = (this.holder ? Math.max(0, a.busy) : this.meet * STEP - this.lt + 0.42) + Math.min(Math.hypot(x, z), Math.hypot(x, z + PITCH)) / 27;
    }
    // do not steal the strike off the last ball needed
    return eta > RUN * (this.runs ? 1.12 : 1.03);
  }

  // ------------------------------------------------------------------ LBW and DRS
  private pads(p: Vec) {
    const d = this.d!, h = this.hs;
    audio.pad();
    this.path = flightPath(p, { x: (Math.random() - 0.3) * 2 * h, y: 1, z: -1.8 }, 999); this.lifted = true; this.lt = 0; this.phase = "dead"; this.deadAt = this.t;
    const xs = Math.abs(d.xs), ys = d.ys;
    const outLeg = d.bounce.x * h < -0.152, ix = p.x * h, outOff = ix > 0.16 && !!this.swing;
    const full = xs < 0.114 && ys < 0.7, clip = xs < 0.152 && ys < 0.747;
    const truth = outLeg || outOff || !clip ? "not" : full ? "out" : "call";
    this.lbw = { truth, pitch: outLeg ? "Outside leg" : Math.abs(d.bounce.x) < 0.152 ? "In line" : "Outside off", impact: outOff ? "Outside off" : "In line", hit: full ? "Hitting" : clip ? "Umpire's call" : "Missing" };
    const close = xs < 0.32 && ys < 0.9 && !(outLeg && d.bounce.x * h < -0.35);
    if (!close || this.safe) { this.finishDot(say(["Into the pads.", "Off the thigh pad, no run.", "Struck on the pad, going down leg."])); return; }
    this.phase = "appeal";
    audio.appeal();
    this.comment("Huge appeal for LBW...");
    this.men.forEach((a) => { if (a.role !== "field" || Math.hypot(a.x, a.z) < 30) a.h.root.userData.appeal = true; });
    const given = Math.random() < (truth === "out" ? 0.92 : truth === "call" ? 0.5 : 0.36);
    this.after(1.6, () => {
      this.men.forEach((a) => (a.h.root.userData.appeal = false));
      if (!given) { this.call("Not out", "Umpire shakes his head", "info"); this.finishDot(truth === "out" ? "Lucky. That looked very close." : "Not out. Good decision."); return; }
      this.umpSig = "out";
      this.call("Given out", "LBW", "out");
      if (this.m.reviews > 0) { this.phase = "review"; this.g.setHud({ review: 7, phase: "review" }); } else this.acceptOut();
    });
  }
  private acceptOut() {
    this.g.setHud({ review: 0, drs: null });
    const b = this.m.bowl[this.m.bowler].name;
    this.wicket(`lbw b ${b}`, `LBW ${b}`, "Plumb in front. That is the end of that.", {}, 2.4);
  }
  review() {
    this.phase = "drs"; this.drsT = 0;
    this.g.setHud({ review: 0, phase: "drs", call: null, drs: { pitch: this.lbw!.pitch, impact: this.lbw!.impact, hit: this.lbw!.hit, step: 0, verdict: "" }, line: "Upstairs we go. Ball tracking, please." });
    const d = this.d!;
    const tP = timeAtZ(d, -0.75 - this.adv), t0 = timeAtZ(d, 0.1);
    this.tube = new THREE.Group();
    const mk = (a: number, b: number, color: string) => {
      const pts = Array.from({ length: 36 }, (_, i) => { const p = deliveryPos(d, a + ((b - a) * i) / 35); return V(p.x, p.y, p.z); });
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.04, 8);
      g.userData.n = g.index!.count;
      g.setDrawRange(0, 0);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color }));
      this.tube!.add(m);
    };
    mk(0, tP, "#ffffff"); mk(tP, t0, this.lbw!.truth === "not" ? "#3b9cff" : "#ff3b30");
    this.root.add(this.tube);
  }
  private clearTube() { if (this.tube) { this.tube.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); this.tube.removeFromParent(); this.tube = null; } }
  private stepDrs(dt: number) {
    this.drsT += dt;
    const t = this.drsT, L = this.lbw!;
    if (this.tube) [clamp((t - 0.5) / 1.9, 0, 1), clamp((t - 4) / 0.9, 0, 1)].forEach((k, i) => { const g = (this.tube!.children[i] as THREE.Mesh).geometry; g.setDrawRange(0, Math.floor((g.userData.n * k) / 6) * 6); });
    const step = t > 6.2 ? 4 : t > 5 ? 3 : t > 3.4 ? 2 : t > 2 ? 1 : 0;
    const h = this.g.hud.drs;
    if (h && h.step !== step) {
      if (step < 4) audio.tick();
      const verdict = step === 4 ? (L.truth === "not" ? "Not out" : L.truth === "call" ? "Umpire's call. Out" : "Out") : "";
      this.g.setHud({ drs: { ...h, step, verdict } });
      if (step === 4) {
        const m = this.m;
        if (L.truth === "out") useGame.setState({ match: { ...m, reviews: m.reviews - 1 } });
        this.phase = "drs";
        this.after(1.9, () => {
          this.clearTube(); this.g.setHud({ drs: null });
          if (L.truth === "not") { this.umpSig = ""; this.cheer(0.7); this.call("Overturned", "Review retained", "info"); this.finishDot("Decision reversed. Great review."); } else this.acceptOut();
        });
      }
    }
  }

  // ------------------------------------------------------------------ people
  private stepMen(dt: number) {
    for (const a of this.men) {
      if (!a.moving) continue;
      if (this.lt < a.react) continue;
      if (a.busy > 0 && a !== this.holder) { a.busy -= dt; continue; }
      const dx = a.tx - a.x, dz = a.tz - a.z, r = Math.hypot(dx, dz);
      const spd = (a.role === "bowler" ? 5.4 : 6.5) * (0.9 + 0.1 * this.diff.field);
      const stop = a === this.chaser ? 0.45 : 0.2;
      if (r < stop) { a.moving = false; continue; }
      const s = Math.min(r, spd * dt);
      a.x += (dx / r) * s; a.z += (dz / r) * s; a.d += s;
    }
  }
  private ballPos(): Vec {
    if (this.throwing && this.phase !== "dead") { const T = this.throwing, k = clamp(T.t / T.T, 0, 1); return { x: T.from.x + (T.to.x - T.from.x) * k, y: T.from.y + (T.to.y - T.from.y) * k + Math.sin(k * Math.PI) * T.T * 1.6, z: T.from.z + (T.to.z - T.from.z) * k }; }
    if (this.holder) return { x: this.holder.x, y: 1.15, z: this.holder.z };
    if (this.path) return this.path.p[Math.min(this.path.p.length - 1, Math.floor(this.lt / STEP))];
    if (this.d && (this.phase === "flight" || this.phase === "past" || (this.phase === "dead" && this.ft > 0))) return deliveryPos(this.d, this.ft);
    const b = this.men.find((a) => a.role === "bowler");
    if (b) { b.h.elR.updateWorldMatrix(true, false); const v = b.h.elR.localToWorld(V(0, -0.33, 0.03)); return v; }
    return { x: 0, y: 1, z: -30 };
  }
  private animate(dt: number) {
    const bp = this.ballPos();
    const t = this.t;
    const won = this.umpSig === "out" && this.phase === "dead";
    for (const a of this.men) {
      const h = a.h;
      if (a.role === "bowler" && (this.phase === "pre" || this.phase === "runup" || this.phase === "flight" || this.phase === "past")) {
        if (this.phase === "pre") { h.at(a.x, a.z).face(0.5, 0); h.stand(t); continue; }
        const z0 = this.d!.spin ? -25.5 : -37, act = 0.42;
        const T = this.runLen;
        if (this.phase === "runup") {
          this.runT = Math.min(this.runT, T);
          const k = this.runT / T;
          const z = z0 + (-19.25 - z0) * (0.75 * k + 0.25 * k * k);
          a.d += Math.abs(z - a.z); a.z = z; a.x = 0.95 - 0.15 * k;
          h.at(a.x, a.z).face(0.6, 0);
          if (this.runT > T - act) { this.bowlK = ((this.runT - (T - act)) / act) * 0.62; h.bowl(this.bowlK); } else h.run(a.d, 0.16);
        } else { this.bowlK = Math.min(1, this.bowlK + dt * 1.3); a.z = Math.min(-17.4, a.z + dt * 2.6); h.at(a.x, a.z); if (this.bowlK < 1) h.bowl(this.bowlK); else h.ready(t, 0.5); }
        continue;
      }
      h.at(a.x, a.z);
      if (h.root.userData.appeal || (won && a.role !== "umpire" as string)) { h.face(-0.35, -23); h.celebrate(t); continue; }
      if (this.umpSig === "six" && this.phase === "dead" && a.role === "bowler") { h.sad(); continue; }
      if (a === this.holder) {
        if (this.throwing) { h.face(this.throwing.to.x, this.throwing.to.z); h.throwPose(clamp(0.45 + this.throwing.t * 2.5, 0, 1)); }
        else if (this.phase === "live") { h.face(0, CENTRE_Z); if (a.busy > 0.24) h.pickup(); else h.throwPose(clamp((0.24 - a.busy) / 0.24, 0, 1) * 0.45); }
        else h.stand(t);
        continue;
      }
      if (a.moving && this.lt >= a.react && a.busy <= 0) {
        h.face(a.tx, a.tz);
        if (a === this.chaser && this.path && this.meet * STEP - this.lt < 0.28 && bp.y > 0.8) h.catchHigh(bp.y); else h.run(a.d, 0.28);
        continue;
      }
      h.face(bp.x, bp.z);
      if (a === this.chaser && this.phase === "live" && !this.holder) { if (bp.y > 0.7) h.catchHigh(Math.min(2.4, bp.y)); else h.pickup(); }
      else if (a.role === "keeper" && (this.phase === "flight" || this.phase === "past")) { const p = this.d!; const kx = clamp(deliveryPos(p, timeAtZ(p, a.z)).x, -1.6, 1.6); a.x += (kx - a.x) * Math.min(1, dt * 4); h.at(a.x, a.z); h.ready(t, 0.8); }
      else if (this.phase === "runup" || this.phase === "flight") h.ready(t, a.role === "keeper" || a.spot === "Slip" ? 1 : 0.55);
      else h.stand(t);
    }
    // non-striker
    const n = this.non;
    if (n) {
      n.root.visible = this.phase !== "drs";
      const p = this.run?.p ?? 0;
      const from = this.side === 0 ? Z_FAR : Z_NEAR, to = this.side === 0 ? Z_NEAR : Z_FAR;
      const back = this.phase === "runup" ? clamp(this.runT / this.runLen, 0, 1) * 0.8 : this.phase === "flight" || this.phase === "live" ? 0.8 : 0;
      const z = this.run ? from + (to - from) * p : from + (this.side === 0 ? back : 0);
      n.at(-1.35, z);
      if (this.run) { n.face(-1.35, to); n.run(p * 18, 0.25); if (n.bat) n.bat.rotation.set(1.3, 0, 0); } else { n.face(0.2, this.side === 0 ? 0 : -10); n.lean(t); }
    }
    if (this.ump) { this.ump.face(0, 0); this.ump.signal(this.umpSig, t); }
    const drs = this.phase === "drs";
    this.men.forEach((a) => (a.h.root.visible = !drs));
    if (this.ump) this.ump.root.visible = !drs;
  }

  // ------------------------------------------------------------------ camera
  private dip = 0;
  private eye = V(-0.42, 1.62, -1);
  private camera(dt: number, cam: THREE.PerspectiveCamera) {
    const s = this.g.settings;
    if (this.phase === "drs") {
      const k = clamp(this.drsT / 4.6, 0, 1), e = k * k * (3 - 2 * k);
      cam.position.set(0.5 * (1 - e), 2.9 - 1.75 * e, -25 + 18.8 * e);
      cam.lookAt(0, 0.45, 0);
      this.fov(cam, 40, dt);
      return;
    }
    const e = this.eye;
    let tx = this.hs * -0.42 + this.px * this.hs, ty = 1.62, tz = Z_NEAR - this.adv;
    const F = this.run;
    const zs = this.side === 0 ? Z_NEAR : Z_FAR;
    if (F) { const to = this.side === 0 ? Z_FAR : Z_NEAR; tz = zs + (to - zs) * F.p; if (this.side === 0) tz = Math.min(tz, tz - this.adv * (1 - F.p)); tx = 1.25; ty = 1.58 + Math.abs(Math.sin(F.p * 26)) * 0.05; }
    else if (this.side === 1 || this.runs) { tx = 1.25; tz = zs; }
    e.x += (tx - e.x) * Math.min(1, dt * (F ? 4 : 9)); e.y += (ty - e.y) * Math.min(1, dt * 14); e.z += (tz - e.z) * Math.min(1, dt * (this.phase === "pre" ? 7 : 24));
    const idle = this.t - this.lastLook;
    const bp = this.ballPos();
    const aimAt = (p: Vec, k: number) => {
      const dx = p.x - e.x, dz = p.z - e.z;
      const yaw = Math.atan2(dx, -dz), pit = Math.atan2(p.y - e.y, Math.hypot(dx, dz));
      this.lookX += wrap(yaw - this.lookX) * k; this.lookY += (clamp(pit, -0.7, 0.9) - this.lookY) * k;
    };
    if (this.phase === "pre" && this.runT < 0.2) { const k = Math.min(1, dt * 6); if (idle > 0.35) { this.lookX += -this.lookX * k; this.lookY += (-0.07 - this.lookY) * k; } }
    else if (this.broken[0] && this.phase === "dead" && this.lt < 1.4 && !this.hit && idle > 0.3) aimAt({ x: 0, y: 0.35, z: 0.1 }, Math.min(1, dt * 7));
    else if (s.lookAssist && this.lifted && (this.phase === "live" || this.phase === "dead") && this.lt > 0.22 && idle > 0.45 && !this.broken[0]) aimAt(bp, Math.min(1, dt * 4.2));
    const punch = this.slow > 0 ? -5 : 0;
    cam.position.copy(e);
    if (this.slow > 0) { cam.position.x += (Math.random() - 0.5) * 0.012; cam.position.y += (Math.random() - 0.5) * 0.012; }
    cam.rotation.order = "YXZ";
    // head over the ball: tip the view down as it arrives so contact is on screen
    let dip = 0;
    if (this.phase === "runup") dip = -0.22 * clamp((this.runT - this.runLen + 0.9) / 0.9, 0, 1);
    else if (this.phase === "flight") { const near = clamp(1 - (timeAtZ(this.d!, this.zHit) - this.ft) / 0.3, 0, 1); const pit = Math.atan2(this.ballPos().y - e.y, Math.max(1.1, e.z - this.ballPos().z)); dip = -0.24 + Math.min(0, pit * 0.62 + 0.31) * near; }
    else if (this.swing && this.swing.age < this.swing.dur + 0.16) dip = this.dip;
    this.dip += (dip - this.dip) * Math.min(1, dt * (this.phase === "live" ? 6 : 9));
    cam.rotation.set(clamp(this.lookY + this.dip, -1.4, 1.2), -this.lookX, F ? Math.sin(F.p * 26) * 0.008 : 0);
    // a long hit gets a gentle zoom so you can follow it
    const far = this.lifted && this.phase !== "pre" && !F ? clamp((Math.hypot(bp.x - e.x, bp.z - e.z) - 30) / 60, 0, 1) * 20 : 0;
    this.fov(cam, s.fov - far + punch, dt);
  }
  private fov(cam: THREE.PerspectiveCamera, f: number, dt: number) {
    const want = cam.aspect < 1 ? Math.min(85, f * 1.25) : f;
    if (Math.abs(cam.fov - want) > 0.05) { cam.fov += (want - cam.fov) * Math.min(1, dt * 7); cam.updateProjectionMatrix(); }
  }

  // ------------------------------------------------------------------ first-person bat
  private pose(px: number, py: number, pz: number, dx: number, dy: number, dz: number, fx: number, fy: number, fz: number) {
    const D = V(dx, dy, dz).normalize(), y = D.clone().negate();
    const zAx = V(fx, fy, fz).negate(); zAx.addScaledVector(y, -zAx.dot(y)).normalize();
    const xAx = y.clone().cross(zAx);
    return { p: V(px, py, pz), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAx, y, zAx)) };
  }
  private viewModel() {
    const show = this.phase !== "drs";
    this.view.visible = show && Math.abs(this.lookX) < 1.75;
    this.legs.visible = show && !this.run && this.side === 0;
    if (!show) return;
    const e = this.eye, h = this.hs;
    const s = this.swing;
    // all poses are authored for a right-hander relative to the eye
    const tap = Math.sin(this.t * 5) * 0.012;
    const ready = this.pose(0.46, -0.37, -0.74, 0.42, 0.8, 0.22, -0.5, 0.2, -0.8);
    const stance = this.pose(0.44, -0.42 + tap, -0.78, 0.5, 0.72, -0.12, -0.5, 0.2, -0.8);
    const back = this.pose(0.4, -0.42, -0.36, 0.2, -0.35, 0.9, 0, -0.9, -0.4);
    const mix = (a: typeof ready, b: typeof ready, k: number) => ({ p: a.p.clone().lerp(b.p, k), q: a.q.clone().slerp(b.q, k) });
    let P = stance;
    if (this.phase === "runup") P = mix(stance, ready, clamp(this.runT / this.runLen, 0, 1));
    if (this.phase === "flight" || this.phase === "past") P = ready;
    if (this.free > 0) { const k = Math.sin((1 - this.free / 0.5) * Math.PI); P = mix(P, this.pose(0.2, -0.4, -0.75, 0.1, -0.8, -0.4, 0, 0, -1), k * 0.8); }
    if (this.run || this.side === 1 || (this.runs && this.phase !== "pre")) P = this.pose(0.34, -0.42 + Math.sin((this.run?.p ?? 0) * 26) * 0.03, -0.55, -0.3, 0.55, -0.75, 0, 1, 0);
    else if (s) {
      const cross = s.at.y > 0.86;
      const D = cross ? V(0.86, -0.3, -0.42) : V(0.12, -0.92, -0.3);
      D.normalize();
      const bx = clamp((s.at.x - e.x) * h, -0.25, 1.25), by = s.at.y - e.y, bz = clamp(s.at.z - e.z, -1.75, 0.1);
      const face = cross ? [-0.45, 0.05, -0.85] : [0, s.loft ? 0.3 : -0.06, -1];
      const hit = this.pose(bx - D.x * 0.52, by - D.y * 0.52, bz - D.z * 0.52 + 0.05, D.x, D.y, D.z, face[0], face[1], face[2]);
      const out = s.loft ? this.pose(0.36, -0.12, -0.92, 0.25, 0.8, -0.5, 0.2, 0.6, 0.7) : this.pose(0.34, -0.3, -0.95, 0.14, 0.42, -0.88, 0, 0.9, 0.3);
      const end = this.pose(-0.5, -0.3, -0.62, -0.62, 0.7, 0.2, 0.5, 0.3, 0.8);
      const k = s.age / s.dur;
      if (k < 0.4) P = mix(ready, back, k / 0.4);
      else if (k < 1) P = mix(back, hit, Math.pow((k - 0.4) / 0.6, 1.4));
      else {
        const f = s.age - s.dur;
        if (f < 0.14) P = mix(hit, out, Math.sin((f / 0.14) * Math.PI * 0.5));
        else if (f < 0.42) P = mix(out, end, smooth((f - 0.14) / 0.28));
        else P = mix(end, stance, smooth(clamp((f - 1.0) / 0.6, 0, 1)));
      }
    }
    // the ready bat follows a little of the look so it never leaves the screen
    const follow = s && s.age < s.dur + 0.15 ? 0 : 1;
    const yaw = follow * (this.run || this.runs || this.side ? this.lookX : this.lookX * 0.75);
    this.view.position.copy(e);
    this.view.rotation.set(0, -yaw, 0);
    this.view.scale.set(h, 1, 1);
    this.batHold.position.copy(P.p);
    this.batHold.quaternion.copy(P.q);
    const zone = this.g.hud.zone > 0;
    if (zone && Math.random() < 0.5 && this.phase !== "live") { const w = this.batHold.localToWorld(V(0, -0.3 - Math.random() * 0.35, 0)); this.burst(w, 1, ["#ff9a2b", "#ff4d1f", "#ffd25a"], 0.25, -1.4, 0.35, 0.09); }
    const hand = (y: number) => V(0.06, y, 0.045).applyQuaternion(P.q).add(P.p);
    const H0 = hand(0.065), H1 = hand(-0.045);
    const el0 = V(-0.06, -0.62, -0.24).lerp(H0, 0.18), el1 = V(0.4, -0.64, -0.12).lerp(H1, 0.18);
    this.limb(this.arms[0], H0, el0, 0.8); this.limb(this.arms[1], H1, el1, 0.8);
    this.limb(this.arms[2], H0.clone().lerp(el0, 0.62), V(-0.17, -0.42, 0.08).lerp(el0, 0.7), 1.25); this.limb(this.arms[3], H1.clone().lerp(el1, 0.62), V(0.3, -0.42, 0.12).lerp(el1, 0.7), 1.25);
    this.legs.position.set(e.x, 0, e.z);
    this.legs.scale.x = h;
  }
  private limb(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, w: number) {
    const d = b.clone().sub(a), l = d.length();
    m.position.copy(a);
    m.quaternion.setFromUnitVectors(V(0, -1, 0), d.normalize());
    m.scale.set(w, l, w);
  }

  // ------------------------------------------------------------------ visuals
  private drawBall(cam: THREE.PerspectiveCamera) {
    const p = this.ballPos();
    const R = this.m ? this.venue.radius : 60;
    const r = Math.hypot(p.x, p.z - CENTRE_Z);
    this.ball.visible = this.phase !== "drs" && !(r > R + 9 && p.y < 9);
    this.ball.position.set(p.x, p.y, p.z);
    // keep the ball readable at distance
    const dist = cam.position.distanceTo(this.ball.position);
    this.ball.scale.setScalar(clamp(0.85 + dist / 26, 0.85, 4.2));
    this.ball.rotation.x -= 0.4; this.ball.rotation.y = 0.5;
    this.ballShadow.visible = this.ball.visible && r < R + 2;
    this.ballShadow.position.set(p.x, 0.03, p.z);
    this.ballShadow.scale.setScalar(clamp(0.8 + p.y * 0.12 + dist / 40, 0.8, 5));
    const moving = this.phase === "flight" || this.phase === "past" || this.phase === "live" || (this.phase === "dead" && this.lifted && !this.holder);
    if (moving) this.trailPts.unshift(this.ball.position.clone()); else this.trailPts.pop();
    this.trailPts.length = Math.min(this.trailPts.length, 28);
    this.trail.visible = this.trailPts.length > 2 && this.phase !== "drs";
    const pa = this.trail.geometry.attributes.position as THREE.BufferAttribute, ca = this.trail.geometry.attributes.color as THREE.BufferAttribute;
    const hot = this.hit?.q === "perfect" && this.lifted;
    for (let i = 0; i < 28; i++) { const q = this.trailPts[Math.min(i, this.trailPts.length - 1)] ?? this.ball.position; pa.setXYZ(i, q.x, q.y, q.z); ca.setXYZW(i, 1, hot ? 0.72 : 1, hot ? 0.25 : 0.94, 0.75 * (1 - i / 27)); }
    pa.needsUpdate = ca.needsUpdate = true;
  }
  private helpers(cam: THREE.PerspectiveCamera) {
    const inner = this.ring.userData.inner as THREE.Mesh;
    const on = this.phase === "flight" && !this.swing && !!this.d;
    const lvl = this.g.settings.difficulty;
    this.marker.visible = !!this.d && lvl <= 2 && this.phase === "flight" && this.ft < this.d.t1 + 0.2;
    if (this.marker.visible) { this.marker.position.x = this.d!.bounce.x; this.marker.position.z = this.d!.bounce.z; this.marker.scale.set(1.2, 1, 2.4); }
    const show = on && lvl <= 1;
    this.ring.visible = inner.visible = show;
    if (!show) return;
    const d = this.d!, th = timeAtZ(d, this.zHit), p = deliveryPos(d, th);
    const rem = (th - this.ft) / this.ts - SWING;
    if (rem < -this.diff.window) { this.ring.visible = inner.visible = false; return; }
    for (const m of [this.ring, inner]) { m.position.set(p.x, p.y, p.z); m.quaternion.copy(cam.quaternion); }
    this.ring.scale.setScalar(Math.max(0.35, 1 + rem * 5.2));
    const good = Math.abs(rem) < this.diff.window * 0.42;
    (this.ring.material as THREE.MeshBasicMaterial).color.set(good ? "#4dff88" : rem < 0 ? "#ff4a3d" : "#f2b632");
  }
  private resetStumps() {
    this.stumps.forEach((set) => set.forEach((s) => { s.m.position.copy(s.home); s.m.rotation.set(0, 0, 0); (s.m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0; }));
    this.broken = [false, false];
  }
  private breakStumps(end: number, v: THREE.Vector3) {
    audio.stumps();
    this.broken[end] = true;
    this.lt = 0;
    this.stumps[end].forEach((s, i) => {
      const bail = i > 2;
      s.v.copy(v).multiplyScalar(bail ? 0.7 : 0.35 + Math.random() * 0.5); s.v.x += (Math.random() - 0.5) * 2.4 + (i % 3 - 1) * 0.6; s.v.y = bail ? 3 + Math.random() * 2 : 1 + Math.random() * 1.6;
      s.w.set((v.z > 0 ? 1 : -1) * (3 + Math.random() * 6), Math.random() * 3, (Math.random() - 0.5) * 6);
      (s.m.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.6;
    });
  }
  private stepStumps(dt: number) {
    this.broken.forEach((b, e) => {
      if (!b) return;
      (this.stumps[e][0].m.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.sin(this.t * 22) > 0 ? 1.8 : 0.4;
      for (const s of this.stumps[e]) {
        if (s.m.position.y < 0.03 && s.v.y < 0) { s.v.multiplyScalar(0.3); s.v.y = 0; s.w.multiplyScalar(0.2); s.m.position.y = 0.025; s.m.rotation.x = Math.PI / 2; continue; }
        s.v.y -= 9.8 * dt; s.m.position.addScaledVector(s.v, dt);
        s.m.rotation.x += s.w.x * dt; s.m.rotation.y += s.w.y * dt; s.m.rotation.z += s.w.z * dt;
      }
    });
  }
  private burst(p: Vec, n: number, cols: string[], sp: number, grav: number, life: number, up = 0.6) {
    const P = this.fx.geometry.attributes.position as THREE.BufferAttribute, C = this.fx.geometry.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const j = this.fxI = (this.fxI + 1) % 700;
      P.setXYZ(j, p.x, p.y, p.z);
      c.set(cols[i % cols.length]); C.setXYZ(j, c.r, c.g, c.b);
      const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1), s = sp * (0.5 + Math.random() * 0.6);
      this.fxV.set([Math.sin(b) * Math.cos(a) * s, Math.cos(b) * s + sp * up * 0.4, Math.sin(b) * Math.sin(a) * s, life * (0.6 + Math.random() * 0.5)], j * 4);
      this.fxG[j] = grav;
    }
    (this.fx.material as THREE.PointsMaterial).size = p.y > 8 ? 1.5 : 0.075;
    C.needsUpdate = true;
  }
  private fxG = new Float32Array(700);
  private stepFx(dt: number) {
    const P = this.fx.geometry.attributes.position as THREE.BufferAttribute;
    for (let j = 0; j < 700; j++) {
      const k = j * 4;
      if (this.fxV[k + 3] <= 0) continue;
      this.fxV[k + 3] -= dt;
      if (this.fxV[k + 3] <= 0) { P.setXYZ(j, 0, -99, 0); continue; }
      this.fxV[k + 1] -= this.fxG[j] * dt;
      P.setXYZ(j, P.getX(j) + this.fxV[k] * dt, P.getY(j) + this.fxV[k + 1] * dt, P.getZ(j) + this.fxV[k + 2] * dt);
    }
    P.needsUpdate = true;
  }
  private fireworks(n: number) {
    const k = teamById(this.m.cfg.user).kit;
    const R = this.venue.radius + 26;
    for (let i = 0; i < n * 2; i++) this.after(0.3 + i * 0.27, () => { const a = this.lookX + (Math.random() - 0.5) * 1.3; this.burst({ x: Math.sin(a) * R, y: 34 + Math.random() * 20, z: CENTRE_Z - Math.cos(a) * R }, 90, [k.trim, "#ffffff", k.base, "#ffd25a"], 15, 7, 1.7, 0); });
  }
  private setFlash(s: string) { this.flash = { t: 3, s }; this.paintBoard(); }
  paintBoard() {
    const s = useGame.getState(), m = s.match, u = teamById(m?.cfg.user ?? s.heroTeam);
    const a = m?.bat[m.striker], b = m?.bat[m.non];
    drawBoard(this.board, {
      bat: m ? `${u.short} v ${teamById(m.cfg.opp).short}` : u.name.toUpperCase(), score: m ? `${m.score}/${m.wkts}` : "MIDDLE IT", overs: m ? `${oversText(m.balls)} ov` : "",
      line: m ? (m.target ? `NEED ${Math.max(0, m.target - m.score)} FROM ${Math.max(0, m.cfg.overs * 6 - m.balls)}` : `WICKETS LEFT ${maxWkts(m) - m.wkts}`) : "SCROLL TO SWING",
      p1: a ? `${a.name} ${a.runs}*` : "", p2: b ? `${b.name} ${b.runs}` : "", flash: this.flash?.s ?? null, base: u.kit.base, text: u.kit.text,
    });
    this.boardTex.needsUpdate = true;
  }

  // ------------------------------------------------------------------ menu shot
  private menu(dt: number, cam: THREE.PerspectiveCamera) {
    const s = this.g;
    const key = s.heroTeam + s.bat;
    if (key !== this.heroKey) {
      this.heroKey = key;
      const ang = this.hero?.root.rotation.y;
      this.hero?.dispose();
      const T = teamById(s.heroTeam);
      this.hero = new Humanoid({ kit: T.kit, player: T.players[2], short: T.short, role: "batter", bat: batById(s.bat) });
      this.root.add(this.hero.root);
      this.hero.root.rotation.y = ang ?? 0.4;
    }
    const h = this.hero!;
    h.root.visible = true;
    this.menuT += dt;
    const wide = cam.aspect > 1.15;
    h.root.position.set(0, 0, -3.2);
    h.root.rotation.y += dt * 0.42;
    h.hero(this.t);
    const sway = Math.sin(this.menuT * 0.13) * 0.18;
    const off = wide ? Math.min(1.12, cam.aspect * 0.55) : 0;
    cam.position.set(-off + sway * 0.4, 1.32 + Math.sin(this.menuT * 0.2) * 0.05, wide ? 0.05 : 0.9);
    cam.rotation.order = "YXZ";
    cam.rotation.set(wide ? -0.09 : -0.28, -sway * 0.14, 0);
    this.fov(cam, 42, 1);
  }

  // ------------------------------------------------------------------ radar
  private drawRadar() {
    const c = this.radar;
    if (!c || !this.m) return;
    const g = c.getContext("2d")!, S = c.width, R = this.venue.radius, k = (S / 2 - 8) / R;
    const X = (x: number) => S / 2 + x * k, Y = (z: number) => S / 2 + (z - CENTRE_Z) * k;
    g.clearRect(0, 0, S, S);
    g.fillStyle = "rgba(24,62,40,0.92)"; g.beginPath(); g.arc(S / 2, S / 2, R * k, 0, 7); g.fill();
    g.strokeStyle = "#f3f0e4"; g.lineWidth = 3; g.stroke();
    g.strokeStyle = "rgba(243,240,228,0.35)"; g.lineWidth = 1.5; g.setLineDash([5, 5]); g.beginPath(); g.arc(S / 2, S / 2, 27.4 * k, 0, 7); g.stroke(); g.setLineDash([]);
    if (this.phase === "pre" || this.phase === "runup" || this.phase === "flight") {
      const a = this.lookX * 1.75;
      g.fillStyle = "rgba(242,182,50,0.34)"; g.beginPath(); g.moveTo(X(0), Y(-1)); g.arc(X(0), Y(-1), R * k * 0.86, -Math.PI / 2 + a - 0.13, -Math.PI / 2 + a + 0.13); g.fill();
    }
    g.fillStyle = "#d8c08c"; g.fillRect(X(-1.7), Y(-PITCH), 3.4 * k, PITCH * k);
    for (const a of this.men) { g.fillStyle = a === this.chaser && this.phase === "live" ? "#ff5a4d" : "#ffffff"; g.beginPath(); g.arc(X(a.x), Y(a.z), a.moving ? 6 : 5, 0, 7); g.fill(); }
    g.fillStyle = "#f2b632"; g.beginPath(); g.arc(X(this.eye.x), Y(this.eye.z), 5.5, 0, 7); g.fill();
    if (this.lifted) { const p = this.ballPos(); g.fillStyle = "#ffffff"; g.strokeStyle = "#b3202c"; g.lineWidth = 3; g.beginPath(); g.arc(X(p.x), Y(p.z), 4.5 + Math.min(5, p.y * 0.2), 0, 7); g.fill(); g.stroke(); }
  }
  debug() { return { phase: this.phase, d: this.d, ft: this.ft, tHit: this.d ? timeAtZ(this.d, this.zHit) : 0, ts: this.g.match ? this.ts : 1, runs: this.runs, hit: this.hit, opp: this.opp }; }
}
const smooth = (k: number) => k * k * (3 - 2 * k);
const wrap = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export const engine = new Engine();
(window as unknown as { __eng: Engine }).__eng = engine;
