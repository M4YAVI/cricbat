import * as THREE from "three";
import { awayKit, batById, teamById, venueById, type Venue } from "../data/teams";
import { audio, speak } from "./audio";
import { catchChance, DIVE_REACH, intercept, SPRINT, STAND_REACH, stopChance, THROW_V, type Intercept } from "./fielding";
import { buildBattingGloves, FirstPersonArms, type GloveRig } from "./firstPersonArms";
import { Humanoid, makeBat } from "./humanoid";
import { maxWkts, oversText, REALISM, type BallEvent, type Match } from "./match";
import {
  aimLabel,
  BOWL_VARIATIONS,
  CENTRE_Z,
  chooseFieldPlan,
  deliveryPos,
  flightPath,
  inRing,
  keeperDepth,
  PITCH,
  pitchLengthColor,
  pitchLengthLabel,
  planDelivery,
  planUserDelivery,
  R_BALL,
  resolveHit,
  spotToWorld,
  STEP,
  timeAtZ,
  type Delivery,
  type FieldPlanId,
  type HitResult,
  type Path,
  type ShotAnim,
  type ShotIntent,
  type Vec,
} from "./physics";
import { useGame, type Call } from "./store";
import { ballTexture, discTexture, drawBoard } from "./textures";

type Phase = "menu" | "pre" | "runup" | "flight" | "past" | "live" | "dead" | "appeal" | "review" | "drs";
interface Agent {
  h: Humanoid;
  idx: number;
  name: string;
  role: "bowler" | "keeper" | "field";
  spot: string;
  x: number;
  z: number;
  tx: number;
  tz: number;
  moving: boolean;
  d: number;
  react: number;
  busy: number;
  hx: number; // home position for this field
  hz: number;
  v: number; // current running speed
  cool: number; // can't touch the ball again yet (just fumbled)
  dive: number; // seconds left on the ground
  diveSide: number;
  close: boolean; // slips, gully, bat-pad
}
interface Piece {
  m: THREE.Mesh;
  home: THREE.Vector3;
  v: THREE.Vector3;
  w: THREE.Vector3;
}

const SWING = 0.075; // seconds from click to bat meeting ball
const RUN = 2.95; // seconds for a single
const Z_NEAR = -1.0;
const Z_FAR = -19.15;
const EYE_BACK = 0.2; // head sits behind the front foot, so the contact point is in view
const say = (a: string[]) => a[Math.floor(Math.random() * a.length)];
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const blobGeo = new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2);
const blobMat = new THREE.MeshBasicMaterial({ map: discTexture("rgba(0,0,0,0.5)"), transparent: true, depthWrite: false });
const markGeo = new THREE.CircleGeometry(0.021, 14).rotateY(Math.PI);
const markMat = new THREE.MeshBasicMaterial({ color: "#9c1f1f", transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });

export const uniforms = { uTime: { value: 0 }, uExcite: { value: 0 } };

class Engine {
  root = new THREE.Group();
  phase: Phase = "menu";
  t = 0;

  // Aim & camera state (First-Person Helmet Cam only, zero auto-dip!)
  lookX = 0; // 360-deg aim angle in rad (-2.85..+2.85, 0 = straight down pitch, + = right in world)
  lookY = -0.04;
  private lastLook = -9;
  private lastWheelSwing = -9;
  private aiming = true; // mouse steers the shot (true) or just the head (false)
  private camYaw = 0;
  private dip = 0;
  private shake = 0;

  // Dynamic captaincy & tactical field state
  private fieldPlanId: FieldPlanId = "pp_attack";
  private fieldInitialized = false;
  private recentShots: { deg: number; runs: number }[] = [];
  private lastBoundary = 0;

  // Actors
  private men: Agent[] = [];
  private non: Humanoid | null = null;
  private nonIdx = -1;
  private strikerModel: Humanoid | null = null;
  private strikerIdx = -1;
  private ump: Humanoid | null = null;
  private umpSig = "";
  private hero: Humanoid | null = null;
  private heroKey = "";
  private opp = "";

  // Ball, indicators & props
  private ball: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private trail: THREE.Line;
  private trailPts: THREE.Vector3[] = [];
  private ring: THREE.Mesh;
  private marker: THREE.Mesh;
  private timingRing: THREE.Mesh;
  private aimGuide: THREE.Group;
  private aimArrowMat: THREE.MeshBasicMaterial;
  private stumps: Piece[][] = [];
  private broken = [false, false];

  // First-person viewModel (shown when camMode === "first")
  private view = new THREE.Group();
  private batHold = new THREE.Group();
  private batModel: THREE.Group | null = null;
  private gloveRig: GloveRig | null = null;
  private fpArms = new FirstPersonArms();
  private marks: THREE.Mesh[] = []; // cherries left on the blade
  private swoosh!: THREE.Mesh;
  private swooshPts: { a: THREE.Vector3; b: THREE.Vector3 }[] = [];
  private kick = { t: 9, u: 0, k: 0 }; // recoil through the handle after impact
  private batKey = "";
  private legs = new THREE.Group();
  private pendingSwing: { intent: ShotIntent; power: number; at: number } | null = null;

  // FX & scoreboard
  private fx: THREE.Points;
  private fxV = new Float32Array(700 * 4);
  private fxG = new Float32Array(700);
  private fxI = 0;
  private tube: THREE.Group | null = null;
  board = document.createElement("canvas");
  boardTex: THREE.CanvasTexture;
  private flash: { t: number; s: string } | null = null;

  // Delivery state
  private d: Delivery | null = null;
  private ft = 0;
  private runT = 0;
  private runLen = 2.4;
  private bowlK = 0;
  private lastStride = 0;
  private bounced = false;
  private hs = 1;
  private px = 0;
  private adv = 0;
  private keys = new Set<string>();
  private swing: {
    age: number;
    err: number;
    dur: number;
    power: number;
    intent: ShotIntent;
    done: boolean;
    at: Vec;
    anim: ShotAnim;
    aim: number;
  } | null = null;
  private free = 0;
  private padAt = 0;
  private padChecked = false;

  // Live play state
  private path: Path | null = null;
  private lt = 0;
  private slow = 0;
  private chaser: Agent | null = null;
  private plan: Intercept | null = null;
  private replan = 0;
  private lastI = 0;
  private grounded = false; // ball has touched the ground or a fielder: no catch
  private handFix = { x: 0, y: 0, z: 0 }; // joins the bowler's hand to the delivery path
  private hit: HitResult | null = null;
  private holder: Agent | null = null;
  private throwing: { from: Vec; to: Vec; t: number; T: number; end: 0 | 1 } | null = null;
  private runs = 0;
  private run: { p: number } | null = null;
  private queued = false;
  private side: 0 | 1 = 0;
  private lifted = false;
  private queue: { t: number; f: () => void }[] = [];
  private lbw: { truth: "out" | "call" | "not"; pitch: string; impact: string; hit: string } | null = null;
  private drsT = 0;
  private menuT = 0;
  private excite = 0;
  private landed: Vec | null = null;
  radar: HTMLCanvasElement | null = null;
  private aimText = "";
  private ownFeet = false; // player moved his own feet this ball
  private footText: "Front foot" | "Back foot" | "Balanced" = "Balanced";
  private deadAt = 0;
  private duck = 0;
  private duckingHud = false;

  // Interactive Bowling Mode state (bowl_nets)
  private bowlStyle: "fast" | "off" | "leg" = "fast";
  private bowlVariation = BOWL_VARIATIONS.fast[0];
  private bowlPhase: "aim" | "meter" | "flight" = "aim";
  private bowlAimX = 0.14;
  private bowlAimZ = -5.6;
  private bowlMeter = 0;
  private bowlMeterDir = 1;
  private aiBatPlan: { tTrigger: number; intent: ShotIntent; aim: number; power: number; decided: boolean; played: boolean } = {
    tTrigger: 0, intent: "ground", aim: 0, power: 0.9, decided: false, played: false,
  };

  constructor() {
    // True real-world cricket ball size (radius = R_BALL = 0.036 m, 7.2 cm diameter)
    const bTex = ballTexture(true);
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(R_BALL, 24, 18),
      new THREE.MeshStandardMaterial({
        map: bTex,
        roughness: 0.32,
        metalness: 0.04,
        emissive: "#ffffff",
        emissiveIntensity: 0.14,
      }),
    );
    this.ball.castShadow = true;

    this.ballShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.11, 0.11).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: discTexture("rgba(0,0,0,0.68)"), transparent: true, depthWrite: false }),
    );

    const tg = new THREE.BufferGeometry();
    tg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(32 * 3), 3));
    tg.setAttribute("color", new THREE.BufferAttribute(new Float32Array(32 * 4), 4));
    this.trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    this.trail.frustumCulled = false;

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.115, 0.138, 48),
      new THREE.MeshBasicMaterial({ color: "#f2b632", transparent: true, depthTest: false, side: THREE.DoubleSide }),
    );
    this.ring.renderOrder = 20;
    const inner = new THREE.Mesh(
      new THREE.RingGeometry(0.098, 0.112, 40),
      new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.72, depthTest: false, side: THREE.DoubleSide }),
    );
    inner.renderOrder = 20;
    inner.name = "inner";
    this.ring.userData.inner = inner;

    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.11, 0.21, 36).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: "#f2b632", transparent: true, opacity: 0.92, depthWrite: false }),
    );
    const markerDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.055, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, depthWrite: false }),
    );
    markerDot.position.y = 0.002;
    this.marker.add(markerDot);
    this.marker.position.y = 0.032;
    this.marker.renderOrder = 3;

    // Converging outer timing pulse ring on the pitch bounce spot
    this.timingRing = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.285, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.timingRing.position.y = 0.034;
    this.timingRing.renderOrder = 4;
    this.timingRing.visible = false;

    // 3D Ground Shot Aim Pointer (rotates smoothly 360 deg around crease!)
    this.aimGuide = new THREE.Group();
    this.aimArrowMat = new THREE.MeshBasicMaterial({
      color: "#f2b632",
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true, // the pitch itself is offset towards the camera
      polygonOffsetFactor: -8,
      polygonOffsetUnits: -8,
    });
    const aimShape = new THREE.Shape();
    aimShape.moveTo(-0.07, 0.95);
    aimShape.lineTo(0.07, 0.95);
    aimShape.lineTo(0.11, 2.85);
    aimShape.lineTo(0.28, 2.85);
    aimShape.lineTo(0, 3.55);
    aimShape.lineTo(-0.28, 2.85);
    aimShape.lineTo(-0.11, 2.85);
    aimShape.closePath();
    const aimGeo = new THREE.ShapeGeometry(aimShape);
    aimGeo.rotateX(-Math.PI / 2); // +Y in shape becomes -Z (straight down pitch!)
    const aimArrow = new THREE.Mesh(aimGeo, this.aimArrowMat);
    aimArrow.renderOrder = 2;
    const creaseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.84, 0.91, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: "#f2b632", transparent: true, opacity: 0.25, depthWrite: false }),
    );
    creaseRing.renderOrder = 2;
    this.aimGuide.add(aimArrow, creaseRing);
    this.aimGuide.position.set(0, 0.028, -1.12);

    // Stumps & LED Zing Bails
    const sg = new THREE.CylinderGeometry(0.0185, 0.0185, 0.71, 14);
    const bg = new THREE.CylinderGeometry(0.0095, 0.0095, 0.112, 10).rotateZ(Math.PI / 2);
    for (const z of [0, -PITCH]) {
      const set: Piece[] = [];
      const wood = new THREE.MeshStandardMaterial({ color: "#f2e5c4", roughness: 0.45, emissive: "#ff2a1a", emissiveIntensity: 0 });
      const add = (g: THREE.BufferGeometry, x: number, y: number) => {
        const m = new THREE.Mesh(g, wood);
        m.castShadow = true;
        m.position.set(x, y, z);
        this.root.add(m);
        set.push({ m, home: m.position.clone(), v: V(0, 0, 0), w: V(0, 0, 0) });
      };
      [-0.095, 0, 0.095].forEach((x) => add(sg, x, 0.355));
      [-0.048, 0.048].forEach((x) => add(bg, x, 0.72));
      this.stumps.push(set);
    }

    // First-person 2-bone IK anatomical arms & bat viewModel
    this.view.add(this.fpArms.group);
    this.view.add(this.batHold);
    const swg = new THREE.BufferGeometry();
    swg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(14 * 2 * 3), 3));
    swg.setAttribute("color", new THREE.BufferAttribute(new Float32Array(14 * 2 * 4), 4));
    const ix: number[] = [];
    for (let i = 0; i < 13; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    swg.setIndex(ix);
    this.swoosh = new THREE.Mesh(swg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.swoosh.frustumCulled = false;
    this.view.add(this.swoosh);

    const pad = new THREE.MeshStandardMaterial({ color: "#f5f3ea", roughness: 0.68 });
    const shoe = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.5 });
    [-0.02, 0.16].forEach((x, i) => {
      const p = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.42, 5, 14), pad);
      p.position.set(x, 0.38, i ? 0.12 : -0.2);
      p.scale.z = 0.7;
      const s = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.17, 4, 10).rotateX(Math.PI / 2).rotateY(-0.9), shoe);
      s.position.set(x + 0.04, 0.06, i ? 0.1 : -0.24);
      p.castShadow = s.castShadow = true;
      this.legs.add(p, s);
    });

    // Particles
    const fg = new THREE.BufferGeometry();
    const fp = new Float32Array(700 * 3).fill(-99);
    fg.setAttribute("position", new THREE.BufferAttribute(fp, 3));
    fg.setAttribute("color", new THREE.BufferAttribute(new Float32Array(700 * 3), 3));
    this.fx = new THREE.Points(
      fg,
      new THREE.PointsMaterial({
        size: 0.5,
        map: discTexture("rgba(255,255,255,1)"),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    this.fx.frustumCulled = false;

    this.root.add(this.ball, this.ballShadow, this.trail, this.ring, inner, this.marker, this.timingRing, this.aimGuide, this.view, this.legs, this.fx);
    this.board.width = 768;
    this.board.height = 320;
    this.boardTex = new THREE.CanvasTexture(this.board);
    this.boardTex.colorSpace = THREE.SRGBColorSpace;
    this.showPlay(false);
    this.paintBoard();

    useGame.subscribe((s, p) => {
      if (s.screen !== p.screen) {
        if (s.screen === "match") this.start();
        else if (p.screen === "match") this.toMenu();
      }
      if (s.match !== p.match || s.heroTeam !== p.heroTeam) this.paintBoard();
      if (s.settings !== p.settings) audio.volume(s.settings.volume, s.settings.crowd);
      if (s.paused !== p.paused) audio.hush(s.paused);
    });
  }

  // ------------------------------------------------------------------ setup
  private showPlay(on: boolean) {
    for (const o of [this.ball, this.ballShadow, this.trail, this.view, this.legs, this.aimGuide]) o.visible = on;
    if (!on) {
      this.ring.visible = this.marker.visible = this.timingRing.visible = false;
      (this.ring.userData.inner as THREE.Mesh).visible = false;
      if (this.strikerModel) this.strikerModel.root.visible = false;
    }
  }
  private get g() { return useGame.getState(); }
  private get m(): Match { return this.g.match!; }
  private get isBowlingMode() { return this.g.match?.cfg.kind === "bowl_nets"; }
  private get venue(): Venue { return venueById(this.m.cfg.venue); }
  private get diff() { return REALISM; }
  private get ts() { return this.isBowlingMode ? 0.92 : this.g.settings.pace * (this.g.hud.zone > 0 ? 0.88 : 1); }

  toggleCam() {
    if (this.isBowlingMode) return;
    const next = this.g.settings.camMode === "first" ? "broadcast" : "first";
    this.g.setSettings({ camMode: next });
    this.call(next === "broadcast" ? "Broadcast cam" : "Helmet cam", "Press V to switch", "info");
  }

  toggleScorecard(open?: boolean) {
    const next = open ?? !this.g.hud.scorecard;
    if (next !== this.g.hud.scorecard) this.g.setHud({ scorecard: next });
  }

  setBowlStyle(style: "fast" | "off" | "leg") {
    this.bowlStyle = style;
    this.bowlVariation = BOWL_VARIATIONS[style][0];
    this.syncBowlHud();
  }

  setBowlVariation(variation: string) {
    if (BOWL_VARIATIONS[this.bowlStyle].includes(variation)) {
      this.bowlVariation = variation;
      this.syncBowlHud();
    }
  }

  private syncBowlHud() {
    if (!this.isBowlingMode) {
      if (this.g.hud.bowlHud) this.g.setHud({ bowlHud: null });
      return;
    }
    this.g.setHud({
      bowlHud: {
        style: this.bowlStyle,
        variation: this.bowlVariation,
        variations: BOWL_VARIATIONS[this.bowlStyle],
        phase: this.bowlPhase,
        meter: this.bowlMeter,
        lengthLabel: pitchLengthLabel(this.bowlAimZ),
      },
    });
  }

  private toMenu() {
    this.phase = "menu";
    this.queue = [];
    this.showPlay(false);
    this.clearTube();
    this.men.forEach((a) => (a.h.root.visible = false));
    if (this.non) this.non.root.visible = false;
    if (this.strikerModel) this.strikerModel.root.visible = false;
    if (this.ump) this.ump.root.visible = false;
    this.resetStumps();
    this.excite = 0;
    this.menuT = 0;
  }

  private start() {
    const m = this.m;
    const bowlMode = m.cfg.kind === "bowl_nets";
    const fieldTeam = teamById(bowlMode ? m.cfg.user : m.cfg.opp);
    const batTeam = teamById(bowlMode ? m.cfg.opp : m.cfg.user);
    this.men.forEach((a) => a.h.dispose());
    const strip = bowlMode ? fieldTeam.kit : awayKit(fieldTeam.kit, batTeam.kit);
    this.opp = fieldTeam.id;
    this.men = fieldTeam.players.map((p, i) => {
      const role = p.keeper ? "keeper" : "field";
      const h = new Humanoid({ kit: strip, player: p, short: fieldTeam.short, role });
      this.root.add(h.root);
      const blob = new THREE.Mesh(blobGeo, blobMat);
      blob.position.y = 0.025;
      h.root.add(blob);
      return { h, idx: i, name: p.name, role, spot: "", x: 0, z: 0, tx: 0, tz: 0, moving: false, d: 0, react: 0.35, busy: 0, hx: 0, hz: 0, v: 0, cool: 0, dive: 0, diveSide: 1, close: false } as Agent;
    });

    this.ump ??= new Humanoid({ kit: fieldTeam.kit, player: { ...fieldTeam.players[0], num: 3 }, short: "", role: "umpire" });
    this.ump.root.visible = true;
    this.root.add(this.ump.root);
    this.ump.at(-0.35, -23.2).face(0, 0);

    this.nonIdx = -1;
    this.strikerIdx = -1;
    this.fieldInitialized = false;
    this.recentShots = [];
    this.lastBoundary = 0;

    const spec = batById(this.g.bat);
    if (this.batKey !== spec.id + batTeam.id) {
      this.batKey = spec.id + batTeam.id;
      this.batHold.clear();
      this.batModel = makeBat(spec);
      this.gloveRig = buildBattingGloves(batTeam.kit.trim, batTeam.kit.base);
      this.batHold.add(this.batModel, this.gloveRig.group);
    }
    this.marks.forEach((k) => k.removeFromParent());
    this.marks = [];
    const sleeve = batTeam.kit.pattern === "halves" || batTeam.kit.pattern === "shoulders" ? batTeam.kit.alt : batTeam.kit.base;
    this.fpArms.setKit(sleeve, batTeam.kit.trim);

    this.showPlay(true);
    this.queue = [];
    this.excite = 0.3;
    audio.unlock();
    audio.drum();
    this.lookX = 0;
    this.lookY = -0.04;
    this.g.setHud({
      newBat: null,
      scorecard: false,
      line: bowlMode
        ? "Bowling nets. Move mouse to aim pitch spot, click to start meter, click in green to bowl."
        : m.target
          ? `${m.target - m.score} needed from ${m.cfg.overs * 6 - m.balls}`
          : m.cfg.kind === "nets"
            ? "Nets. Watch the pitch marker, press V to toggle camera, Tab for scorecard."
            : "Set them a total.",
    });
    this.newBall(1.1);
  }

  private newBall(wait = 1) {
    const m = this.m;
    const bowlMode = this.isBowlingMode;
    this.clearTube();
    const batTeam = teamById(bowlMode ? m.cfg.opp : m.cfg.user);
    const batKit = bowlMode ? awayKit(batTeam.kit, teamById(m.cfg.user).kit) : batTeam.kit;
    const s = m.bat[m.striker];
    this.hs = s.lefty ? -1 : 1;

    if (this.nonIdx !== m.bat[m.non].idx) {
      this.non?.dispose();
      this.nonIdx = m.bat[m.non].idx;
      this.non = new Humanoid({ kit: batKit, player: batTeam.players[this.nonIdx], short: batTeam.short, role: "batter", bat: batById(this.g.bat) });
      this.root.add(this.non.root);
    }
    if (this.strikerIdx !== s.idx) {
      this.strikerModel?.dispose();
      this.strikerIdx = s.idx;
      this.strikerModel = new Humanoid({ kit: batKit, player: batTeam.players[s.idx], short: batTeam.short, role: "batter", bat: batById(this.g.bat) });
      this.root.add(this.strikerModel.root);
    }

    const skin = batTeam.players[s.idx].skin;
    this.fpArms.setSkin(skin);

    const b = m.bowl[m.bowler];
    const spin = bowlMode ? this.bowlStyle !== "fast" : b.type === "off" || b.type === "leg";
    const ov = Math.floor(m.balls / 6), left = m.cfg.overs - ov;
    const phase = ov < Math.max(1, Math.round(m.cfg.overs * 0.3)) ? "pp" : left <= Math.max(1, m.cfg.overs * 0.2) ? "death" : "mid";

    // Dynamic tactical captaincy: choose field plan based on match phase, bowler & batter's scoring zones!
    const plan = chooseFieldPlan({
      phase,
      spin,
      recentShots: this.recentShots,
      lastBoundary: this.lastBoundary,
      ballsInOver: m.balls % 6,
      wkts: m.wkts,
    });
    const changedField = this.fieldInitialized && plan.id !== this.fieldPlanId;
    this.fieldPlanId = plan.id;

    // Plan delivery before placing the bowler so run-up side matches release point seamlessly
    this.d = bowlMode
      ? planUserDelivery({
          type: this.bowlStyle,
          variation: this.bowlVariation,
          targetX: this.bowlAimX,
          targetZ: this.bowlAimZ,
          accuracy: 0.85,
          overstep: false,
          venue: this.venue,
          hs: this.hs,
        })
      : planDelivery(b.type, b.skill, this.venue, phase, this.hs, plan.id);
    if (m.cfg.kind === "nets") this.d.wide = false;
    const bowlStartX = this.d.p0.x + 0.34;

    let k = 0;
    const R = this.venue.radius;
    const kType = bowlMode ? this.bowlStyle : b.type;
    for (const a of this.men) {
      a.h.root.visible = true;
      a.busy = a.cool = a.dive = a.v = 0;
      a.close = false;
      a.h.root.userData.missed = a.h.root.userData.appeal = false;
      if (a.idx === b.idx) {
        a.role = "bowler";
        a.spot = "Bowler";
        a.x = bowlStartX;
        a.z = spin ? -25.2 : -36.5;
        a.hx = a.tx = a.x;
        a.hz = a.tz = a.z;
        a.moving = false;
        a.react = 0.45;
      } else if (a.role === "keeper" || a.idx === 4) {
        a.role = "keeper";
        a.spot = "Keeper";
        a.x = 0.24 * this.hs;
        a.z = keeperDepth(kType);
        a.hx = a.tx = a.x;
        a.hz = a.tz = a.z;
        a.moving = false;
        a.react = 0.2;
      } else {
        a.role = "field";
        const f = plan.spots[k++];
        const p = spotToWorld(f, this.hs, R, keeperDepth(kType));
        a.spot = f[0];
        a.close = Math.abs(f[2]) < 20;
        a.react = a.close ? 0.2 : 0.3;
        const jit = a.close ? 0.2 : 1.4;
        a.hx = p.x + (Math.random() - 0.5) * jit;
        a.hz = p.z + (Math.random() - 0.5) * jit;
        const far = Math.hypot(a.hx - a.x, a.hz - a.z);
        if (!this.fieldInitialized) { a.x = a.hx; a.z = a.hz; }
        else if (far > 9) { a.x = a.hx + ((a.x - a.hx) * 9) / far; a.z = a.hz + ((a.z - a.hz) * 9) / far; }
        a.tx = a.hx;
        a.tz = a.hz;
        a.moving = true;
      }
      a.h.at(a.x, a.z).face(0, -1);
    }
    this.fieldInitialized = true;
    this.aiming = !bowlMode;
    this.grounded = false;
    this.plan = null;
    this.handFix = { x: 0, y: 0, z: 0 };
    this.swooshPts = [];
    this.pendingSwing = null;
    this.duck = 0;
    this.bowlPhase = "aim";
    this.bowlMeter = 0;
    this.bowlMeterDir = 1;
    this.aiBatPlan = { tTrigger: 0, intent: "ground", aim: 0, power: 0.9, decided: false, played: false };

    this.runLen = spin ? 1.55 : 2.15;
    this.phase = "pre";
    this.runT = -(changedField ? Math.max(wait, 1.45) : wait);
    this.ft = 0;
    this.bowlK = 0;
    this.lastStride = 0;
    this.bounced = false;
    this.swing = null;
    this.free = 0;
    this.padChecked = false;
    this.padAt = Math.random() * 0.4 - 0.16;
    this.path = null;
    this.lt = 0;
    this.slow = 0;
    this.chaser = null;
    this.holder = null;
    this.throwing = null;
    this.runs = 0;
    this.run = null;
    this.queued = false;
    this.side = 0;
    this.hit = null;
    this.lifted = false;
    this.landed = null;
    this.lbw = null;
    this.px = 0;
    this.adv = 0;
    this.ownFeet = false;
    this.umpSig = "";
    this.trailPts = [];
    this.resetStumps();
    this.lastLook = -9;
    this.lookX = 0;
    this.lookY = -0.04;
    this.g.setHud({
      phase: "pre",
      call: null,
      timing: null,
      speed: null,
      drs: null,
      review: 0,
      running: 0,
      ducking: false,
      foot: "Balanced",
      fieldPlan: plan.label,
      ...(changedField && !bowlMode ? { line: `Field change: ${plan.label}. ${plan.note}` } : {}),
    });
    this.syncBowlHud();
  }

  private after(t: number, f: () => void) {
    this.queue.push({ t, f });
  }

  // ------------------------------------------------------------------ input
  /** Direct 1:1 first-person camera look: wherever you look is exactly where the ball goes! */
  look(dx: number, dy: number) {
    if (this.phase === "menu" || this.phase === "drs") return;
    if (this.isBowlingMode) {
      if (this.phase === "pre" && this.bowlPhase === "aim") {
        // From bowler's end looking +Z, right mouse moves -X in world, up mouse moves closer to striker (+Z)
        this.bowlAimX = clamp(this.bowlAimX - dx * 0.0028 * this.g.settings.sens, -0.72, 0.72);
        this.bowlAimZ = clamp(this.bowlAimZ - dy * 0.018 * this.g.settings.sens, -11.2, -1.0);
        this.syncBowlHud();
      }
      return;
    }
    const k = 0.0022 * this.g.settings.sens;
    this.lookX = clamp(this.lookX + dx * k, -2.95, 2.95);
    this.lookY = clamp(this.lookY - dy * k, -0.65, 0.75);
    if (this.aiming && this.softAim) this.lookY = clamp(this.lookY, -0.3, 0.3);
    if (Math.abs(dx) + Math.abs(dy) > 1) this.lastLook = this.t;
  }
  private get softAim() { return this.g.settings.softAim; }
  /** The shot is played: hand the mouse back to the head without the view jumping. */
  private aimToLook() {
    if (!this.aiming) return;
    this.aiming = false;
    this.lookX = this.camYaw;
  }

  /** Non-pointer-lock fallback: smooth 1:1 horizontal camera look */
  aimPointer(nx: number, ny: number) {
    if (this.phase === "menu" || this.phase === "drs") return;
    if (this.isBowlingMode) {
      if (this.phase === "pre" && this.bowlPhase === "aim") {
        this.bowlAimX = clamp(-nx * 0.72, -0.72, 0.72);
        this.bowlAimZ = clamp(-6.1 - ny * 4.8, -11.2, -1.0);
        this.syncBowlHud();
      }
      return;
    }
    this.lookX = clamp(this.aiming ? nx * 2.7 : nx * 1.9, -2.95, 2.95);
    this.lookY = clamp(-ny * 0.45, -0.55, 0.55);
    this.lastLook = this.t;
  }

  private launchUserBowl() {
    if (!this.isBowlingMode || this.phase !== "pre") return;
    if (this.bowlPhase === "aim") {
      this.bowlPhase = "meter";
      this.bowlMeter = 0.05;
      this.bowlMeterDir = 1;
      audio.click();
      this.syncBowlHud();
      return;
    }
    if (this.bowlPhase === "meter") {
      const m = this.bowlMeter;
      const overstep = m > 0.91;
      // Green sweet spot centered at 0.72
      const distFromSweet = Math.abs(m - 0.72);
      const accuracy = clamp(1 - distFromSweet / 0.45, 0.15, 1);
      this.d = planUserDelivery({
        type: this.bowlStyle,
        variation: this.bowlVariation,
        targetX: this.bowlAimX,
        targetZ: this.bowlAimZ,
        accuracy,
        overstep,
        venue: this.venue,
        hs: this.hs,
      });
      const bowler = this.men.find((a) => a.role === "bowler");
      if (bowler) {
        bowler.x = this.d.p0.x + 0.34;
        bowler.z = this.d.spin ? -25.2 : -36.5;
      }
      this.runLen = this.d.spin ? 1.55 : 2.15;
      this.bowlPhase = "flight";
      this.phase = "runup";
      this.runT = 0;
      this.g.setHud({
        phase: "runup",
        call: null,
        line: overstep ? "Overstepped! Front-foot no ball!" : accuracy > 0.8 ? "Right on the money! Running in..." : "Bowl released.",
      });
      this.syncBowlHud();
      audio.anticipation(1);
    }
  }

  /** Trigger a crisp cricket stroke with proper shot intent (ground / loft / defense) */
  private triggerSwing(intent: ShotIntent, power: number) {
    if (this.swing || !this.d) return;
    if (this.phase === "runup") {
      if (this.runLen - this.runT <= 0.15) {
        this.pendingSwing = { intent, power, at: this.t };
      }
      return;
    }
    if (this.phase !== "flight" && this.phase !== "past") return;
    const d = this.d;
    const zH = this.zHit;
    const tHit = timeAtZ(d, zH);
    const rem = (tHit - this.ft) / this.ts;
    const beforeStumps = (timeAtZ(d, -0.06) - this.ft) / this.ts;
    const err = SWING - rem;
    // The bat meets the ball where the ball actually is along the crease zone.
    let dur = SWING, at = deliveryPos(d, tHit);
    if (Math.abs(err) < this.hitWindow * 1.45) {
      const zC = clamp(zH + (err < 0 ? Math.max(-0.45, err * 4.5) : err * 8), -2.4, -0.14);
      const tc = timeAtZ(d, zC);
      dur = clamp((tc - this.ft) / this.ts, 0.035, Math.max(0.035, beforeStumps));
      at = deliveryPos(d, Math.max(tc, this.ft));
    }
    const aimDeg = (this.lookX * this.hs * 180) / Math.PI;
    let anim: ShotAnim = "drive_straight";
    if (intent === "defense") anim = "defense";
    else if (aimDeg > 68) anim = "cut";
    else if (aimDeg > 24) anim = intent === "loft" ? "loft_off" : "drive_cover";
    else if (aimDeg > -20) anim = intent === "loft" ? "loft_straight" : "drive_straight";
    else if (aimDeg > -72) anim = d.short || at.y > 1.05 ? "pull" : intent === "loft" ? "loft_leg" : "flick";
    else anim = at.y > 1.12 ? "hook" : d.short ? "pull" : "sweep";

    this.swing = {
      age: 0,
      err,
      dur,
      power,
      intent,
      done: false,
      at,
      anim,
      aim: this.lookX,
    };
    this.swooshPts = [];
    audio.whoosh(intent === "loft");
  }

  private get hitWindow() {
    const m = this.m, bat = m.bat[m.striker], spec = batById(this.g.bat);
    return this.diff.window * (0.88 + bat.bat / 440) * spec.sweet * (this.g.hud.zone > 0 ? 1.25 : 1);
  }

  /** Left = shot along the ground (Shift = soft hands), Right = go aerial, Middle = block. Once it is hit, Left = run. */
  mouseDown(button: number, shift: boolean) {
    if (this.g.paused) return;
    if (this.phase === "review") return;
    audio.unlock();

    if (this.isBowlingMode) {
      if (button === 0) {
        if (this.phase === "pre") this.launchUserBowl();
        else if (this.phase === "dead") {
          const q = this.queue[0];
          if (q && q.t > 0.05 && this.t - this.deadAt > 0.45) q.t = 0.05;
        }
      }
      return;
    }

    if (this.phase === "flight" || (this.phase === "runup" && this.runLen - this.runT <= 0.15)) {
      if (button === 0) this.triggerSwing("ground", shift ? 0.42 : 1);
      else this.triggerSwing(button === 2 ? "loft" : "defense", button === 2 ? 1 : 0.48);
      return;
    }
    if (button === 0) {
      if (this.phase === "dead") {
        const q = this.queue[0];
        if (q && q.t > 0.05 && this.t - this.deadAt > 0.45) q.t = 0.05;
        return;
      }
      if (this.phase === "pre" && this.runT < -0.12) {
        this.runT = -0.12;
        return;
      }
      this.callRun();
      return;
    }

    if (button === 2 || button === 1) {
      if ((this.phase === "pre" || this.phase === "runup") && this.free <= 0) {
        this.free = 0.45;
      }
    }
  }

  /** Classic scroll wheel batting: Scroll Up = Lofted shot, Scroll Down = Grounded shot (single flick = full crisp shot, extra ticks boost power to 1.0) */
  wheel(dy: number, mode: number) {
    if (!dy || this.isBowlingMode) return;
    const norm = dy * (mode === 1 ? 33 : mode === 2 ? 400 : 1);
    if (Math.abs(norm) < 2) return;

    // Accumulate extra scroll power smoothly while swing is in progress
    if (this.swing && !this.swing.done) {
      this.swing.power = clamp(this.swing.power + Math.min(0.12, Math.abs(norm) / 1400), 0.88, 1.0);
      return;
    }

    if (this.phase === "flight" && !this.swing && this.t - this.lastWheelSwing > 0.14) {
      this.lastWheelSwing = this.t;
      const loft = this.g.settings.invertScroll ? norm > 0 : norm < 0;
      const flickPower = clamp(0.88 + Math.min(0.12, Math.abs(norm) / 1200), 0.88, 1.0);
      this.triggerSwing(loft ? "loft" : "ground", loft ? Math.max(0.94, flickPower) : flickPower);
    } else if ((this.phase === "pre" || this.phase === "runup") && this.free <= 0) {
      this.free = 0.45;
    }
  }

  key(code: string, down: boolean, shift: boolean) {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
    if (!down) return;

    if (code === "KeyV") {
      this.toggleCam();
      return;
    }
    if (code === "Tab") {
      this.toggleScorecard();
      return;
    }
    if (this.isBowlingMode) {
      if (code === "KeyB" && this.phase === "pre" && this.bowlPhase === "aim") {
        const order: ("fast" | "off" | "leg")[] = ["fast", "off", "leg"];
        this.setBowlStyle(order[(order.indexOf(this.bowlStyle) + 1) % order.length]);
        audio.click();
        return;
      }
      if (code.startsWith("Digit") && this.phase === "pre" && this.bowlPhase === "aim") {
        const idx = Number(code.slice(5)) - 1;
        const vars = BOWL_VARIATIONS[this.bowlStyle];
        if (idx >= 0 && idx < vars.length) {
          this.setBowlVariation(vars[idx]);
          audio.click();
        }
        return;
      }
      if (code === "Space") {
        if (this.phase === "pre") this.launchUserBowl();
        else if (this.phase === "dead") {
          const q = this.queue[0];
          if (q && q.t > 0.05 && this.t - this.deadAt > 0.45) q.t = 0.05;
        }
      }
      return;
    }

    if (code === "KeyE" || code === "KeyQ") {
      if (this.phase === "flight" && !this.swing) this.triggerSwing("defense", 0.45);
      return;
    }
    if (code === "Space") {
      if (this.phase === "live") this.callRun();
      else if (this.phase === "flight" && !this.swing) this.triggerSwing(shift ? "loft" : "ground", shift ? 1.0 : 0.96);
      else if (this.phase === "pre" && this.runT < -0.12) this.runT = -0.12;
      else if (this.phase === "dead") {
        const q = this.queue[0];
        if (q && q.t > 0.05 && this.t - this.deadAt > 0.45) q.t = 0.05;
      }
      return;
    }
    if (code === "KeyR" && this.phase === "review") this.review();
    if (code === "KeyN" && this.phase === "review") this.acceptOut();
  }

  private callRun() {
    if (this.phase !== "live" || this.path === null) return;
    if (this.run) {
      if (this.run.p > 0.3) this.queued = true;
    } else {
      this.startRun();
    }
  }

  private startRun() {
    this.run = { p: 0 };
    this.queued = false;
    this.g.setHud({ running: this.runs + 1 });
  }

  private get zHit() {
    // Ideal contact: just in front of the popping crease and front pad, matching where the bat meets the ball visually
    return -1.42 - this.adv;
  }

  // ------------------------------------------------------------------ calls
  private call(title: string, sub: string | undefined, tone: Call["tone"]) {
    this.g.setHud({ call: { id: Math.random(), title, sub, tone } });
  }
  private comment(s: string) {
    this.g.setHud({ line: s });
    speak(s, this.g.settings.voice);
  }
  private heat(n: number) {
    const h = this.g.hud;
    if (h.zone > 0) {
      this.g.setHud({ zone: Math.max(0, h.zone - 1), heat: h.zone - 1 > 0 ? 100 : 0 });
      return;
    }
    const v = clamp(h.heat + n, 0, 100);
    if (v >= 100) {
      this.g.setHud({ heat: 100, zone: 6 });
      this.after(1.1, () => this.call("In the zone", "Time slows for six balls", "info"));
      audio.horn();
    } else {
      this.g.setHud({ heat: v });
    }
  }
  private cheer(k: number) {
    this.excite = Math.max(this.excite, k);
    audio.cheer(k);
  }

  private commit(e: BallEvent, wait: number) {
    this.phase = "dead";
    this.deadAt = this.t;
    this.lastBoundary = e.boundary ?? 0;
    this.aimToLook();
    if (!e.wicket) this.walkBack();
    if (this.hit && e.runs > 0) {
      this.recentShots.push({ deg: (this.hit.theta * 180) / Math.PI, runs: e.runs });
      if (this.recentShots.length > 8) this.recentShots.shift();
    } else if (e.wicket) {
      this.recentShots = [];
    }
    const outName = e.wicket ? this.m.bat[this.m.striker].name : "";
    const bowler = this.m.bowler;
    const ev: BallEvent = {
      ...e,
      pitch: this.d
        ? { x: this.d.bounce.x, z: this.d.bounce.z, runs: e.runs, out: !!e.wicket, spin: this.d.spin, name: this.d.name }
        : undefined,
    };
    const { overDone, m } = this.g.ball(ev);
    this.g.setHud({ phase: "dead", running: 0 });
    if (!e.wide) this.heat(e.wicket ? -100 : e.boundary ? 12 : e.runs ? 3 : -8);
    if (e.runs) {
      for (const b of m.bat) {
        for (const n of [50, 100]) {
          if (b.runs >= n && b.runs - e.runs < n && (b.idx === m.bat[m.striker].idx || b.idx === m.bat[m.non].idx)) {
            this.after(0.9, () => {
              this.call(n === 50 ? "Fifty" : "Century", `${b.name}, ${b.runs} off ${b.balls}`, "info");
              this.cheer(1);
              audio.horn();
            });
            wait += 1.6;
          }
        }
      }
    }
    if (e.wicket && m.cfg.kind !== "nets" && m.cfg.kind !== "bowl_nets" && !m.done) {
      const nb = m.bat[m.next - 1];
      if (nb) {
        this.after(Math.min(wait - 0.6, 1.7), () => this.g.setHud({ newBat: `${nb.name} comes in for ${outName}` }));
        wait += 1;
      }
    }
    if (m.freeHit && e.noball) wait += 0.6;
    this.after(wait, () => {
      this.g.setHud({ newBat: null });
      if (m.done) {
        this.phase = "dead";
        if (m.target !== null && m.score >= m.target) {
          this.fireworks(5);
          this.cheer(1);
          audio.horn();
          this.call("Won it", `${teamById(m.cfg.user).name} get home`, "six");
          this.after(3, () => this.g.inningsOver());
        } else {
          this.g.inningsOver();
        }
        return;
      }
      if (overDone) {
        const b = m.bowl[bowler];
        this.g.setHud({ call: null, overCard: { over: m.balls / 6, runs: m.curOver, bowler: b.name, fig: `${b.wkts}-${b.runs} (${oversText(b.balls)})` } });
        this.after(2.6, () => {
          this.g.setHud({ overCard: null });
          this.g.advanceOver();
          this.newBall(1);
        });
      } else {
        this.newBall(m.cfg.kind === "nets" ? 0.5 : 0.85);
      }
    });
  }

  private wicket(
    how: string,
    sub: string,
    line: string,
    e: { end?: "striker" | "non"; credit?: boolean; runs?: number; shot?: { x: number; z: number } } = {},
    wait = 2.9,
  ) {
    this.call("Out", sub, "out");
    this.comment(line);
    this.umpSig = "out";
    audio.groan();
    this.excite = 0.55;
    this.commit({ runs: e.runs ?? 0, wicket: { how, end: e.end ?? "striker", credit: e.credit ?? true }, shot: e.shot, noball: this.d?.noball }, wait);
  }
  private get safe() {
    return this.m.freeHit || !!this.d?.noball;
  }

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
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 4.5);

    this.stepFx(dt);
    this.stepStumps(dt);
    if (this.flash && (this.flash.t -= dt) <= 0) {
      this.flash = null;
      this.paintBoard();
    }
    if (this.phase === "menu") {
      this.menu(dt, cam);
      return;
    }
    if (this.hero) this.hero.root.visible = false;

    for (let i = 0; i < this.queue.length; i++) this.queue[i].t -= dt;
    const due = this.queue.filter((q) => q.t <= 0);
    if (due.length) {
      this.queue = this.queue.filter((q) => q.t > 0);
      due.forEach((q) => q.f());
      if ((this.phase as Phase) === "menu") return;
    }

    if (this.phase === "pre" || this.phase === "runup" || this.phase === "flight") this.shuffle(dt);
    if (this.phase === "pre") {
      if (this.isBowlingMode) {
        if (this.bowlPhase === "meter") {
          this.bowlMeter += dt * 1.45 * this.bowlMeterDir;
          if (this.bowlMeter >= 1) { this.bowlMeter = 1; this.bowlMeterDir = -1; }
          if (this.bowlMeter <= 0) { this.bowlMeter = 0; this.bowlMeterDir = 1; }
          this.syncBowlHud();
        }
      } else {
        this.runT += dt;
        if (this.runT >= 0) {
          this.phase = "runup";
          // Everyone in the ring and on the rope walks in with the bowler
          for (const a of this.men) {
            if (a.role !== "field" || a.close) continue;
            const r = Math.hypot(a.hx, a.hz + 1);
            a.tx = a.hx - (a.hx / r) * 2.6;
            a.tz = a.hz - ((a.hz + 1) / r) * 2.6;
            a.moving = true;
          }
          st.setHud({ phase: "runup", call: null });
          audio.anticipation(1);
        }
      }
    }
    if (this.phase === "runup") {
      this.runT += dt;
      if (this.runT >= this.runLen) this.release();
    }
    if (this.phase === "flight" || this.phase === "past") this.flight(dt);
    if (this.phase === "live") this.live(dt);
    else if (this.phase !== "drs" && this.phase !== "review" && this.phase !== "appeal") this.stepMen(dt);
    if (this.phase === "review") {
      const hud = this.g.hud, r = hud.review - dt;
      if (r <= 0) this.acceptOut();
      else if (Math.ceil(r) !== Math.ceil(hud.review)) st.setHud({ review: r });
      else hud.review = r;
    }
    if (this.phase === "drs") this.stepDrs(dt);
    if (this.phase === "dead" && this.path && this.lifted) this.coast(dt);
    if (this.phase === "dead" && this.slow > 0) this.slow -= dt;
    if (this.swing && this.slow <= 0) {
      this.swing.age += dt;
      this.contact();
    }
    this.kick.t += dt;
    if (this.free > 0) this.free -= dt;

    this.animate(dt);
    this.camera(dt, cam);
    this.viewModel();
    this.drawBall(dt, cam);
    this.helpers(cam);
    this.drawRadar();

    const deg = (this.lookX * this.hs * 180) / Math.PI;
    const lab = aimLabel(deg);
    if (this.aiming && lab !== this.aimText) {
      this.aimText = lab;
      st.setHud({ aim: lab });
    }
    const foot: "Front foot" | "Back foot" | "Balanced" = this.adv > 0.14 ? "Front foot" : this.adv < -0.1 ? "Back foot" : "Balanced";
    if (foot !== this.footText) {
      this.footText = foot;
      st.setHud({ foot });
    }
  }

  private shuffle(dt: number) {
    if (this.swing) return; // committed
    const k = this.keys, h = this.hs, d = this.d;
    const wantDuck = !this.isBowlingMode && (k.has("ControlLeft") || k.has("ControlRight") || k.has("KeyX"));
    this.duck += ((wantDuck ? 1 : 0) - this.duck) * Math.min(1, dt * 14);
    const isDucking = this.duck > 0.35;
    if (isDucking !== this.duckingHud) {
      this.duckingHud = isDucking;
      this.g.setHud({ ducking: isDucking });
    }
    const free = this.isBowlingMode || !["KeyA", "KeyD", "KeyW", "KeyS", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].some((c) => k.has(c));
    if (free && d && this.phase === "flight" && (this.isBowlingMode || this.g.settings.footAssist) && this.ft > 0.1 && !this.ownFeet) {
      const line = d.wide ? 0 : clamp(deliveryPos(d, timeAtZ(d, -1.5)).x * h - 0.08, -0.3, 0.34);
      const len = d.full ? 0.32 : d.short ? -0.22 : 0.08, q = Math.min(1, dt * 5);
      this.px += (line - this.px) * q;
      this.adv += (len - this.adv) * q;
      return;
    }
    if (this.isBowlingMode) return;
    if (!free) this.ownFeet = true;
    const dx = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    this.px = clamp(this.px + dx * h * dt * 1.85, -0.62, 0.62);
    const f = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    this.adv = clamp(this.adv + f * dt * 2.7, -0.45, 1.55);
  }

  private release() {
    const d = this.d!;
    const h = this.ballPos();
    this.handFix = {
      x: clamp(h.x - d.p0.x, -0.18, 0.18),
      y: clamp(h.y - d.p0.y, -0.18, 0.18),
      z: clamp(h.z - d.p0.z, -0.25, 0.25),
    };
    this.phase = "flight";
    this.ft = 0;
    const move =
      d.movementKind !== "straight" && d.movementDeg >= 0.4
        ? `${d.movementDeg.toFixed(1)}° ${d.movementKind}`
        : undefined;
    this.g.setHud({
      phase: "flight",
      speed: { kph: Math.round(d.kph), name: d.name, move, length: pitchLengthLabel(d.bounce.z) },
    });
    if (this.isBowlingMode) {
      // AI batter reads the delivery and picks a realistic shot with human error scaled by delivery difficulty
      const tHit = timeAtZ(d, this.zHit);
      const hardBall = (d.bounce.z > -2.3 ? 0.05 : 0) + (d.short ? 0.03 : 0) + d.movementDeg * 0.015;
      const aiErr = (Math.random() - 0.5) * (0.24 + hardBall * 2);
      const relX = d.xs * this.hs;
      const aim = relX > 0.15 ? clamp(0.45 + Math.random() * 0.75, 0.2, 1.35) * this.hs : clamp(-0.2 - Math.random() * 0.9, -1.25, 0.35) * this.hs;
      const intent: ShotIntent = d.bounce.z > -2.2 ? "defense" : Math.random() < 0.28 ? "loft" : Math.random() < 0.22 ? "defense" : "ground";
      this.aiBatPlan = {
        tTrigger: Math.max(0.08, tHit - SWING * this.ts + aiErr * this.ts),
        intent,
        aim,
        power: 0.78 + Math.random() * 0.22,
        decided: true,
        played: false,
      };
    } else if (this.pendingSwing && this.t - this.pendingSwing.at <= 0.18) {
      const ps = this.pendingSwing;
      this.pendingSwing = null;
      this.triggerSwing(ps.intent, ps.power);
    } else {
      this.pendingSwing = null;
    }
  }

  private flight(dt: number) {
    const d = this.d!;
    const before = this.ft;
    this.ft += dt * this.ts;
    const p = deliveryPos(d, this.ft);
    if (!this.bounced && this.ft >= d.t1) {
      this.bounced = true;
      audio.bounce(d.kph, d.spin, this.venue.bounce);
      this.burst(d.bounce, d.spin ? 14 : 10, ["#d9c08e", "#bfa06a", "#e8d5a8"], d.spin ? 1.5 : 1.2, 5, 0.42);
    }
    if (this.isBowlingMode && this.aiBatPlan.decided && !this.aiBatPlan.played && !d.wide && this.ft >= this.aiBatPlan.tTrigger) {
      this.aiBatPlan.played = true;
      this.lookX = this.aiBatPlan.aim;
      this.triggerSwing(this.aiBatPlan.intent, this.aiBatPlan.power);
    }
    const spinner = d.spin;
    // Pads (LBW check)
    const tPad = timeAtZ(d, -0.82 - this.adv);
    if (!this.padChecked && this.ft >= tPad && before < tPad + 0.1 && (!this.swing || this.swing.done || this.swing.age > this.swing.dur)) {
      this.padChecked = true;
      const x = p.x * this.hs - this.px;
      const lo = -0.6, hi = this.swing ? this.padAt : -0.18;
      if (x > lo && x < hi && p.y < 0.72) {
        this.pads(p);
        return;
      }
    }
    // Stumps (Clean Bowled!)
    const t0 = timeAtZ(d, -0.03);
    if (before < t0 && this.ft >= t0 && Math.abs(p.x) < 0.152 && p.y < 0.745) {
      this.breakStumps(0, V(p.x * 3.5, 1.6, d.v2.z * 0.38));
      this.shake = 0.65;
      this.path = flightPath(p, { x: p.x * 9, y: 1.5, z: d.v2.z * 0.28 }, 999);
      this.lifted = true;
      this.lt = 0;
      if (this.safe) {
        this.call("Bowled, but safe", d.noball ? "No ball" : "Free hit", "info");
        this.finishDot(d.noball ? "Free hit coming. Huge let-off." : "Free hit saves them. Stumps everywhere.");
        return;
      }
      const b = this.m.bowl[this.m.bowler].name;
      this.wicket(
        `b ${b}`,
        `Bowled ${b}`,
        say([`${d.name}, and the stumps are gone.`, "Through the gate. Timber.", `Clean bowled. ${b} knocks them over.`]),
      );
      return;
    }
    // Wicketkeeper take
    const k = this.men.find((a) => a.role === "keeper")!;
    if (p.z >= k.z - 0.35) {
      audio.gloves(d.kph);
      if (spinner && this.adv > 0.55 && this.swing && !this.safe) {
        if (Math.random() < 0.76) {
          this.breakStumps(0, V(0.4, 1.4, -1.5));
          const b = this.m.bowl[this.m.bowler].name;
          this.wicket(`st ${k.name} b ${b}`, `Stumped ${k.name}`, "Down the track, past the bat, bails off. Miles out.");
          return;
        }
        this.finishDot("Stumping chance missed! The keeper fumbled it.");
        return;
      }
      if (d.wide) {
        this.umpSig = "wide";
        this.call("Wide", "One extra", "info");
        this.comment(say(["Too wide. Free run.", "Drifts away, the umpire stretches both arms."]));
        this.commit({ runs: 0, wide: true }, 1.45);
        return;
      }
      this.finishDot(
        this.swing
          ? say(["Beaten all ends up.", "Swing and a miss.", `${d.name}. Past the outside edge.`])
          : this.duck > 0.35 && d.short
            ? say(["Ducks neatly under the bouncer!", "Sways out of the line. Good leave.", "Drops the wrists and lets the short one sail over."])
            : say(["Left alone.", "Shoulders arms. Watches it through.", "No shot offered."]),
      );
    } else if (p.z > 0.4) {
      this.phase = "past";
    }
  }

  private finishDot(line: string) {
    this.comment(line);
    if (this.d!.noball) this.noball();
    this.commit({ runs: 0, noball: this.d!.noball }, 1.25);
  }
  private noball() {
    this.umpSig = "noball";
    this.call("No ball", "Next one is a free hit", "info");
  }

  // ------------------------------------------------------------------ bat on ball
  private contact() {
    const s = this.swing!;
    if (s.done || s.age < s.dur) return;
    const d = this.d!;
    const g = this.g, m = this.m;
    if (this.phase !== "flight" && this.phase !== "past") {
      s.done = true;
      return;
    }
    const bat = m.bat[m.striker], spec = batById(g.bat), zone = g.hud.zone > 0;
    const window = this.hitWindow;
    s.done = true;
    // Evaluate exact ball contact position (clamped before stumps so late reflex swings connect cleanly)
    const B = deliveryPos(d, clamp(this.ft, 0, timeAtZ(d, -0.1)));
    s.at = B;

    const r = resolveHit({
      err: s.err,
      window,
      power: s.power,
      intent: s.intent,
      aim: s.aim * this.hs,
      rel: B.x * this.hs - this.px,
      y: B.y,
      kph: d.kph,
      short: d.short,
      full: d.full,
      adv: this.adv,
      batPower: spec.power * (0.91 + bat.bat / 880) * (zone ? 1.07 : 1),
      movementDeg: d.movementDeg,
      onStumps: Math.abs(d.xs) < 0.15 && d.ys < 0.74,
    });

    s.anim = r.anim;

    g.setHud({
      timing: {
        v: clamp(s.err / window, -1.2, 1.2),
        q: r.q,
        name: r.q === "miss" ? (Math.abs(s.err) < window ? "Out of reach" : s.err > 0 ? "Too late" : "Too early") : r.name,
        id: Math.random(),
        u: r.u,
        h: r.v,
        exit: r.q === "miss" || r.inside ? 0 : Math.round(r.speed * 3.6),
      },
    });
    if (r.q === "miss") return;
    this.aimToLook();
    this.impact(r, s.intent);

    if (r.inside) {
      audio.bat(0.45, false, "edge");
      this.breakStumps(0, V(0.5, 1.2, 5));
      this.shake = 0.55;
      this.path = flightPath({ x: 0.05, y: 0.4, z: 0.1 }, { x: 1, y: 1, z: 6 }, 999);
      this.lifted = true;
      this.lt = 0;
      this.phase = "dead";
      if (this.safe) {
        this.call("Safe", "Free hit", "info");
        this.finishDot("Dragged on, but it doesn't count.");
      } else {
        this.wicket(`b ${m.bowl[m.bowler].name}`, "Played on", "Chopped on! Inside edge onto middle stump.");
      }
      return;
    }

    this.hit = r;
    const clean = r.q !== "edge";
    const sndKind = !clean ? "edge" : s.intent === "defense" ? "defense" : r.q === "perfect" ? "perfect" : "good";
    audio.bat(clean ? clamp(0.45 + r.speed / 62, 0.35, 1.15) : 0.45, clean, sndKind);

    if (r.q === "perfect" && s.intent !== "defense") {
      this.shake = 0.6;
      this.burst(B, 24, zone ? ["#ffb12b", "#ff5a1f"] : ["#fff6d8", "#f2b632"], 3.6, 3, 0.48, 0.4);
      this.heat(zone ? 0 : 16);
      useGame.setState({ career: { ...g.career, perfects: g.career.perfects + 1 } });
    } else if (r.q === "good") {
      this.shake = 0.32;
      this.heat(zone ? 0 : 6);
    } else this.shake = r.q === "edge" ? 0.5 : 0.4;

    const c = Math.cos(r.elev) * r.speed;
    this.launch(
      B,
      { x: Math.sin(r.theta) * this.hs * c, y: Math.sin(r.elev) * r.speed, z: -Math.cos(r.theta) * c },
      r.backspin,
      r.sidespin * this.hs,
    );
    this.phase = "live";
    this.lt = 0;
    g.setHud({ phase: "live" });
    this.runs = 0;
  }

  /** What the hands feel: a dead stop, the bat kicking in the grip, a cherry on the blade. */
  private impact(r: HitResult, intent: ShotIntent) {
    const hard = intent === "defense" ? 0.35 : clamp(r.speed / 38, 0.3, 1.1);
    this.slow = r.q === "perfect" ? 0.065 : r.q === "edge" ? 0.02 : 0.04; // hit-stop, a few frames only
    this.kick = { t: 0, u: r.u, k: hard };
    if (this.batModel) {
      const k = this.marks.length < 14 ? new THREE.Mesh(markGeo, markMat) : this.marks.shift()!;
      k.position.set(clamp(r.u, -1, 1) * 0.046, -0.5 + r.v * 0.17, -0.0262);
      this.batModel.add(k);
      this.marks.push(k);
    }
    const ms = Math.round(20 + 45 * hard);
    try {
      navigator.vibrate?.(ms);
      for (const pad of navigator.getGamepads?.() ?? []) {
        void pad?.vibrationActuator?.playEffect("dual-rumble", { duration: ms * 3, strongMagnitude: Math.min(1, hard), weakMagnitude: r.q === "edge" ? 1 : 0.4 });
      }
    } catch { /* no haptics here */ }
  }

  private launch(p: Vec, v: Vec, backspin = 0, sidespin = 0) {
    this.path = flightPath(p, v, this.venue.radius, backspin, sidespin);
    this.lifted = true;
    this.lastI = 0;
    this.assign(0);
  }

  /** The field reacts as a unit: one goes for the ball, two back up behind it, the keeper and bowler cover the stumps. */
  private assign(from: number) {
    const P = this.path!;
    this.replan = 0.3;
    const stop = P.rope >= 0 ? P.rope : P.p.length - 1;
    const end = P.p[stop];
    const opts = this.men
      .map((a) => ({ a, I: intercept(P, { x: a.x, z: a.z, react: Math.max(0, a.react - this.lt), busy: Math.max(a.busy, a.cool, a.dive) }, from) }))
      .filter((o): o is { a: Agent; I: Intercept } => !!o.I)
      .sort((p, q) => p.I.t - q.I.t);
    // Whoever called for it keeps it unless someone else is clearly quicker (no two men under one catch)
    let best = opts[0] ?? null;
    const mine = opts.find((o) => o.a === this.chaser);
    if (best && mine && mine.I.t < best.I.t + 0.25) best = mine;
    this.chaser = best?.a ?? null;
    this.plan = best?.I ?? null;

    const go = (a: Agent, x: number, z: number) => { a.tx = x; a.tz = z; a.moving = true; };
    if (best) go(best.a, best.I.x, best.I.z);
    const k = this.men.find((a) => a.role === "keeper")!, b = this.men.find((a) => a.role === "bowler")!;
    if (k !== this.chaser) go(k, 0.35, 0.75);
    if (b !== this.chaser) go(b, -0.5, -PITCH - 0.8);

    // Backing up: get behind the ball's line, not on top of the man fielding it
    const T = best ? P.p[Math.min(stop, best.I.i + Math.round(0.5 / STEP))] : end;
    const spare = this.men
      .filter((a) => a.role === "field" && a !== this.chaser)
      .sort((p, q) => Math.hypot(p.x - T.x, p.z - T.z) - Math.hypot(q.x - T.x, q.z - T.z));
    spare.forEach((a, i) => {
      const r = Math.hypot(a.x - T.x, a.z - T.z);
      if (i < (best ? 1 : 2) && r < 45) {
        const out = best ? 6 : 0, l = Math.max(1, Math.hypot(T.x, T.z));
        let x = T.x + (T.x / l) * out, z = T.z + (T.z / l) * out;
        const rr = Math.hypot(x, z - CENTRE_Z), lim = this.venue.radius - 1;
        if (rr > lim) { x *= lim / rr; z = CENTRE_Z + ((z - CENTRE_Z) * lim) / rr; }
        go(a, x, z);
      } else if (i < 4 && inRing(a.x, a.z) && !a.close) {
        // ring men close in on the stumps to back up the throw
        const n = Math.hypot(a.x, a.z) < Math.hypot(a.x, a.z + PITCH);
        const cz = n ? 0 : -PITCH, l = Math.max(1, Math.hypot(a.x, a.z - cz));
        go(a, (a.x / l) * 11, cz + ((a.z - cz) / l) * 11);
      } else a.moving = false;
    });
  }

  private get clock() {
    return this.slow > 0 ? 0 : 1;
  }

  private live(dt0: number) {
    const dt = dt0 * this.clock;
    if (this.slow > 0) this.slow -= dt0;
    this.lt += dt;
    const P = this.path!;
    const i = Math.floor(this.lt / STEP);
    this.stepMen(dt);
    this.stepRun(dt);
    if (P.bounced >= 0 && i >= P.bounced) {
      this.grounded = true;
      this.landed ??= P.p[P.bounced];
    }
    if (!this.holder) {
      if (this.tryField(P, Math.min(i, P.rope >= 0 ? P.rope : i))) return;
      if (!this.holder && (this.replan -= dt) <= 0 && this.path === P) this.assign(Math.min(i, P.p.length - 1));
    }
    if (this.path !== P) return;
    if (!this.holder && P.rope >= 0 && i >= P.rope) {
      this.boundary(P);
      return;
    }
    if (this.holder && !this.throwing) {
      const h = this.holder;
      h.busy -= dt;
      if (h.busy <= 0) {
        const dN = Math.hypot(h.x, h.z), dF = Math.hypot(h.x, h.z + PITCH);
        const end: 0 | 1 = dN < dF + 3 ? 0 : 1;
        const dist = end ? dF : dN;
        this.throwing = { from: { x: h.x, y: 1.9, z: h.z }, to: { x: 0, y: 0.75, z: end ? -PITCH : 0 }, t: 0, T: Math.max(0.2, dist / THROW_V), end };
        h.busy = 0;
      }
    }
    if (this.throwing) {
      const T = this.throwing;
      T.t += dt;
      if (T.t >= T.T) {
        if (this.run) {
          const left = 1 - this.run.p;
          if (left > 0.04 && !this.holder!.h.root.userData.missed) {
            this.holder!.h.root.userData.missed = true;
            // A man at the stumps takes it and whips the bails off; otherwise it needs a direct hit
            const cz = T.end ? -PITCH : 0;
            const there = this.men.some((a) => a !== this.holder && Math.hypot(a.x, a.z - cz) < 1.8);
            if (there ? left * RUN > 0.18 : Math.random() < 0.4) {
              this.breakStumps(T.end, V(1, 1.5, T.end ? -2 : 2));
              const userOut = (this.side === 0) === (T.end === 1);
              this.holder!.h.root.userData.missed = false;
              this.endRunOut(userOut);
              return;
            }
            this.comment(there ? "Just home! That was tight." : "Shy at the stumps, and it misses!");
          }
        } else {
          this.settleBall();
          return;
        }
      }
    }
    if (i > P.p.length + 900) this.settleBall();
  }

  private endRunOut(userOut: boolean) {
    const f = this.holder!;
    const end = (this.runs % 2 === 0) === userOut ? "striker" : "non";
    const e: "striker" | "non" = this.runs % 2 ? (end === "striker" ? "non" : "striker") : end;
    this.wicket(
      `run out (${f.name})`,
      `Run out by ${f.name}`,
      say(["Direct hit! They were short by a yard.", "Terrible call. Run out.", "No run there, and they have paid for it."]),
      { end: e, credit: false, runs: this.runs, shot: this.shotXZ() },
    );
  }
  private shotXZ() {
    const P = this.path!;
    const p = this.holder ? { x: this.holder.x, z: this.holder.z } : P.p[P.rope >= 0 ? P.rope : P.p.length - 1];
    return { x: p.x, z: p.z };
  }

  /** Every fielder near the ball's real path gets a hand to it if he physically can. True if play stopped. */
  private tryField(P: Path, i: number): boolean {
    const last = P.p.length - 1, from = Math.min(this.lastI, last), to = Math.min(i, last);
    this.lastI = to;
    if (this.lt < 0.1) return false;
    for (let j = from; j <= to; j++) {
      const q = P.p[j], n = P.p[Math.min(last, j + 1)];
      if (q.y > 2.5) continue;
      for (const a of this.men) {
        if (a.cool > 0 || a.dive > 0 || this.lt < a.react) continue;
        const r = Math.hypot(q.x - a.x, q.z - a.z);
        const stand = r <= STAND_REACH;
        // full-length dive: only as the ball is passing, only if it is low enough
        const passing = Math.hypot(n.x - a.x, n.z - a.z) >= r;
        const reach = DIVE_REACH - (a.role === "bowler" ? 0.6 : 0);
        if (!stand && !(passing && r <= reach && q.y < 1.5)) continue;
        if (stand && !passing && r > 0.3 && j < last) continue; // let it come into the hands
        this.take(a, P, j, !stand);
        return this.phase !== "live" || this.path !== P;
      }
    }
    return false;
  }

  private take(a: Agent, P: Path, i: number, dive: boolean) {
    const p = P.p[i], o = P.p[Math.max(0, i - 3)];
    const vx = (p.x - o.x) / (3 * STEP), vz = (p.z - o.z) / (3 * STEP), sp = Math.hypot(vx, (p.y - o.y) / (3 * STEP), vz);
    if (dive) {
      a.dive = 0.85;
      const f = Math.atan2(vx, vz) + Math.PI; // facing the ball
      a.diveSide = (p.x - a.x) * Math.cos(f) - (p.z - a.z) * Math.sin(f) >= 0 ? 1 : -1;
      a.h.root.userData.diveFace = f;
      this.burst({ x: a.x, y: 0.1, z: a.z }, 8, ["#7fae5a", "#5d8a3f"], 1.4, 5, 0.5);
    }
    if (!this.grounded) {
      if (Math.random() < catchChance({ dive, speed: sp, running: a.v > 3, close: a.close || a.role === "keeper" })) {
        this.holder = a;
        a.busy = 9;
        a.moving = false;
        audio.gloves(sp * 3.6);
        if (this.safe) {
          this.call("Caught, but safe", this.d!.noball ? "No ball" : "Free hit", "info");
          this.grounded = true;
          a.busy = 0.5;
          return;
        }
        const b = this.m.bowl[this.m.bowler].name;
        const c2 = a.role === "bowler";
        const where = a.spot.toLowerCase();
        this.wicket(
          c2 ? `c & b ${b}` : `c ${a.name} b ${b}`,
          c2 ? `Caught and bowled ${b}` : `Caught ${a.name}, ${where}`,
          dive
            ? say([`What a catch! ${a.name}, full stretch!`, `${a.name} dives... and it sticks! Unbelievable.`])
            : a.role === "keeper"
              ? "Edged, and the keeper does the rest."
              : a.close
                ? `Flies to ${where}. Taken.`
                : say([`In the air... and ${a.name} holds it.`, `Straight down ${where}'s throat.`, `${a.name} settles under it. Gone.`]),
          { shot: { x: p.x, z: p.z } },
          dive ? 3.3 : 2.9,
        );
        return;
      }
      this.comment(say([`Dropped! ${a.name} puts it down.`, `${a.name} gets hands to it... and spills it.`]));
      this.call("Dropped", a.name, "info");
      this.excite = 0.6;
      audio.gloves(sp * 2.5);
      audio.cheer(0.35);
      a.cool = 0.8;
      this.relaunch(p, { x: vx * 0.22, y: 1.2, z: vz * 0.22 });
      return;
    }
    if (Math.random() > stopChance({ dive, speed: sp })) {
      this.comment(dive ? `${a.name} gets fingertips to it!` : `Misfield from ${a.name}!`);
      a.cool = 0.9;
      const k = dive ? 0.45 : 0.6;
      this.relaunch(p, { x: vx * k - vz * 0.12 * a.diveSide, y: 0.5, z: vz * k + vx * 0.12 * a.diveSide });
      return;
    }
    if (dive && sp > 15) this.comment(say([`Terrific stop from ${a.name}!`, `${a.name} dives and saves runs.`]));
    this.holder = a;
    a.busy = dive ? 1.05 : a.v > 4 ? 0.55 : 0.4;
    a.moving = false;
    a.h.root.userData.missed = false;
    if (sp > 14) audio.gloves(sp * 3);
  }

  private relaunch(p: Vec, v: Vec) {
    const keep = this.hit;
    this.grounded = true;
    this.lt = 0.35; // everyone has already reacted
    this.launch(p, v);
    const P = this.path!;
    P.bounced = 0;
    P.p = [...Array.from({ length: Math.round(0.35 / STEP) }, () => p), ...P.p];
    if (P.rope >= 0) P.rope += Math.round(0.35 / STEP);
    this.assign(Math.round(0.35 / STEP));
    this.hit = keep ? { ...keep, q: "ok" } : null;
  }

  private boundary(P: Path) {
    const six = P.bounced < 0 || P.rope < P.bounced;
    const e = P.p[P.rope];
    this.men.forEach((a) => (a.moving = false));
    const n = this.hit?.name ?? "Shot";
    if (six) {
      let j = P.rope;
      let peakY = 0;
      for (let idx = 0; idx < P.p.length; idx++) {
        if (P.p[idx].y > peakY) peakY = P.p[idx].y;
        if (idx >= P.rope && P.p[idx].y <= 0.1) { j = idx; break; }
      }
      if (j === P.rope) {
        while (j < P.p.length - 1 && P.p[j].y > 0.1) j++;
      }
      const L = P.p[j];
      const dist = Math.round(Math.hypot(L.x, L.z + 1));
      const heightM = Math.max(4, Math.round(peakY));
      const c = this.g.career;
      if (this.m.cfg.kind !== "nets" && this.m.cfg.kind !== "bowl_nets" && dist > c.longest) useGame.setState({ career: { ...c, longest: dist } });
      this.showSixArc(P, j);
      this.call("Six", `${dist} m · ${heightM} m high · ${n}`, "six");
      this.comment(say([`${n}. That is out of here.`, `Gone. ${dist} metres.`, "Don't bother chasing that one.", "Into the crowd, somebody is keeping that ball.", "High, handsome, and well over the rope."]));
      this.umpSig = "six";
      this.cheer(1);
      audio.horn();
      this.fireworks(3);
      this.setFlash("SIX");
    } else {
      this.call("Four", this.hit?.q === "edge" ? "Off the edge" : n, "four");
      this.comment(
        this.hit?.q === "edge"
          ? say(["Streaky, but they all count.", "Edged and wide of everyone."])
          : say([`${n}. Races away.`, `Finds the gap. ${n}.`, "Bang. No one moved.", "Beautiful hands. Four."]),
      );
      this.umpSig = "four";
      this.cheer(0.65);
      audio.drum();
      this.setFlash("FOUR");
    }
    if (this.d!.noball) this.after(1.6, () => this.noball());
    this.commit({ runs: six ? 6 : 4, boundary: six ? 6 : 4, noball: this.d!.noball, shot: { x: e.x, z: e.z } }, six ? 3 : 2.3);
  }

  private settleBall() {
    const r = this.runs;
    if (r > 0) {
      this.comment(
        say(
          r === 1
            ? ["Easy single.", "Knocked into the gap for one.", "They rotate the strike."]
            : r === 2
              ? ["Two. Good running.", "Pushed hard, back for the second."]
              : [`${r} of them. Superb between the wickets.`],
        ),
      );
    } else if (this.hit) {
      this.comment(
        this.hit.q === "edge"
          ? "Off the edge, falls safely."
          : say([`${this.hit.name}, straight to ${this.holder?.spot.toLowerCase() ?? "the field"}.`, "Good shot. Better fielding.", "No run."]),
      );
    }
    if (this.d!.noball) this.noball();
    this.commit({ runs: r, noball: this.d!.noball, shot: this.shotXZ() }, 1.05);
  }

  private coast(dt: number) {
    this.lt += dt;
  }

  private stepRun(dt: number) {
    const s = this.g;
    if (!this.path) return;
    const P = this.path;
    const roped = !this.holder && !this.chaser && P.rope >= 0;
    if (this.run) {
      this.run.p += dt / RUN;
      if (this.run.p >= 1) {
        this.runs++;
        this.side = this.side ? 0 : 1;
        this.run = null;
        if (this.queued || (s.settings.autoRun && this.wantRun())) this.startRun();
        else {
          s.setHud({ running: 0 });
          if (this.throwing && this.throwing.t >= this.throwing.T) this.settleBall();
        }
      }
    } else if (s.settings.autoRun && !roped && this.lt > 0.3 && this.wantRun()) {
      this.startRun();
    }
  }

  private wantRun() {
    if (this.runs >= 3 || this.m.cfg.kind === "nets") return false;
    let eta: number;
    if (this.throwing) eta = this.throwing.T - this.throwing.t;
    else {
      const a = this.holder ?? this.chaser;
      if (!a) return false;
      const x = this.holder ? a.x : a.tx, z = this.holder ? a.z : a.tz;
      eta = (this.holder ? Math.max(0, a.busy) : (this.plan?.i ?? 0) * STEP - this.lt + 0.45) + Math.min(Math.hypot(x, z), Math.hypot(x, z + PITCH)) / THROW_V;
    }
    return eta > RUN * (this.runs ? 1.12 : 1.03);
  }

  // ------------------------------------------------------------------ LBW and DRS
  private pads(p: Vec) {
    const d = this.d!, h = this.hs;
    audio.pad();
    this.path = flightPath(p, { x: (Math.random() - 0.3) * 2 * h, y: 1, z: -1.8 }, 999);
    this.lifted = true;
    this.lt = 0;
    this.phase = "dead";
    this.deadAt = this.t;
    const xs = Math.abs(d.xs), ys = d.ys;
    const outLeg = d.bounce.x * h < -0.152, ix = p.x * h, outOff = ix > 0.16 && !!this.swing;
    const full = xs < 0.114 && ys < 0.7, clip = xs < 0.152 && ys < 0.747;
    const truth = outLeg || outOff || !clip ? "not" : full ? "out" : "call";
    this.lbw = {
      truth,
      pitch: outLeg ? "Outside leg" : Math.abs(d.bounce.x) < 0.152 ? "In line" : "Outside off",
      impact: outOff ? "Outside off" : "In line",
      hit: full ? "Hitting" : clip ? "Umpire's call" : "Missing",
    };
    const close = xs < 0.32 && ys < 0.9 && !(outLeg && d.bounce.x * h < -0.35);
    if (!close || this.safe) {
      this.finishDot(say(["Into the pads.", "Off the thigh pad, no run.", "Struck on the pad, going down leg."]));
      return;
    }
    this.phase = "appeal";
    audio.appeal();
    this.comment("Huge appeal for LBW...");
    this.men.forEach((a) => { if (a.role !== "field" || Math.hypot(a.x, a.z) < 30) a.h.root.userData.appeal = true; });
    const given = Math.random() < (truth === "out" ? 0.92 : truth === "call" ? 0.5 : 0.36);
    this.after(1.6, () => {
      this.men.forEach((a) => (a.h.root.userData.appeal = false));
      if (!given) {
        this.call("Not out", "Umpire shakes his head", "info");
        this.finishDot(truth === "out" ? "Lucky. That looked very close." : "Not out. Good decision.");
        return;
      }
      this.umpSig = "out";
      this.call("Given out", "LBW", "out");
      if (this.m.reviews > 0 && !this.isBowlingMode) {
        this.phase = "review";
        this.g.setHud({ review: 7, phase: "review" });
      } else {
        this.acceptOut();
      }
    });
  }

  private acceptOut() {
    this.g.setHud({ review: 0, drs: null });
    const b = this.m.bowl[this.m.bowler].name;
    this.wicket(`lbw b ${b}`, `LBW ${b}`, "Plumb in front. That is the end of that.", {}, 2.4);
  }

  review() {
    this.phase = "drs";
    this.drsT = 0;
    this.g.setHud({
      review: 0,
      phase: "drs",
      call: null,
      drs: { pitch: this.lbw!.pitch, impact: this.lbw!.impact, hit: this.lbw!.hit, step: 0, verdict: "" },
      line: "Upstairs we go. Ball tracking, please.",
    });
    const d = this.d!;
    const tP = timeAtZ(d, -0.82 - this.adv), t0 = timeAtZ(d, 0.1);
    this.tube = new THREE.Group();
    const mk = (a: number, b: number, color: string) => {
      const pts = Array.from({ length: 36 }, (_, i) => {
        const p = deliveryPos(d, a + ((b - a) * i) / 35);
        return V(p.x, p.y, p.z);
      });
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.04, 8);
      g.userData.n = g.index!.count;
      g.setDrawRange(0, 0);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color }));
      this.tube!.add(m);
    };
    mk(0, tP, "#ffffff");
    mk(tP, t0, this.lbw!.truth === "not" ? "#3b9cff" : "#ff3b30");
    this.root.add(this.tube);
  }

  private clearTube() {
    if (this.tube) {
      this.tube.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      this.tube.removeFromParent();
      this.tube = null;
    }
  }

  private stepDrs(dt: number) {
    this.drsT += dt;
    const t = this.drsT, L = this.lbw!;
    if (this.tube) {
      [clamp((t - 0.5) / 1.9, 0, 1), clamp((t - 4) / 0.9, 0, 1)].forEach((k, i) => {
        const g = (this.tube!.children[i] as THREE.Mesh).geometry;
        g.setDrawRange(0, Math.floor((g.userData.n * k) / 6) * 6);
      });
    }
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
          this.clearTube();
          this.g.setHud({ drs: null });
          if (L.truth === "not") {
            this.umpSig = "";
            this.cheer(0.7);
            this.call("Overturned", "Review retained", "info");
            this.finishDot("Decision reversed. Great review.");
          } else {
            this.acceptOut();
          }
        });
      }
    }
  }

  // ------------------------------------------------------------------ people
  private stepMen(dt: number) {
    const live = this.phase === "live";
    const top = live ? SPRINT : this.phase === "pre" ? 4.6 : this.phase === "dead" ? 3 : 1.3;
    for (const a of this.men) {
      a.cool = Math.max(0, a.cool - dt);
      a.dive = Math.max(0, a.dive - dt);
      if (a.role === "bowler" && !live && this.phase !== "dead") continue;
      if (!a.moving || a.dive > 0 || (live && (this.lt < a.react || a === this.holder))) {
        a.v = Math.max(0, a.v - 14 * dt);
        continue;
      }
      const dx = a.tx - a.x, dz = a.tz - a.z, r = Math.hypot(dx, dz);
      if (r < 0.15) {
        a.moving = false;
        a.v = 0;
        continue;
      }
      // accelerate, and ease up on arrival instead of stopping dead
      const want = Math.min(top, Math.sqrt(2 * 9 * r) + 0.3);
      a.v += clamp(want - a.v, -14 * dt, 6.5 * dt);
      const s = Math.min(r, Math.max(0, a.v) * dt);
      a.x += (dx / r) * s;
      a.z += (dz / r) * s;
      a.d += s;
    }
  }
  /** Ball is dead: stroll back to your mark. */
  private walkBack() {
    for (const a of this.men) {
      if (a.role === "bowler") { a.moving = false; continue; }
      a.tx = a.hx;
      a.tz = a.hz;
      a.moving = a.dive <= 0;
    }
  }

  private ballPos(): Vec {
    if (this.throwing) {
      const T = this.throwing, k = clamp(T.t / T.T, 0, 1);
      return {
        x: T.from.x + (T.to.x - T.from.x) * k,
        y: T.from.y + (T.to.y - T.from.y) * k + Math.sin(k * Math.PI) * T.T * 1.6,
        z: T.from.z + (T.to.z - T.from.z) * k,
      };
    }
    if (this.holder) return { x: this.holder.x, y: this.holder.dive > 0 ? 0.25 : 1.15, z: this.holder.z };
    if (this.path) return this.path.p[Math.min(this.path.p.length - 1, Math.floor(this.lt / STEP))];
    if (this.d && (this.phase === "flight" || this.phase === "past" || (this.phase === "dead" && this.ft > 0))) {
      const p = deliveryPos(this.d, this.ft), k = Math.max(0, 1 - this.ft / 0.06), f = this.handFix;
      return { x: p.x + f.x * k, y: p.y + f.y * k, z: p.z + f.z * k };
    }
    const b = this.men.find((a) => a.role === "bowler");
    if (b) {
      b.h.elR.updateWorldMatrix(true, false);
      return b.h.elR.localToWorld(V(0, -0.3, 0.03));
    }
    return { x: 0, y: 1, z: -30 };
  }

  private animate(dt: number) {
    const bp = this.ballPos();
    const t = this.t;
    const won = this.umpSig === "out" && this.phase === "dead";
    const bowlType = this.m.bowl[this.m.bowler].type;

    for (const a of this.men) {
      const h = a.h;
      if (a.role === "bowler" && (this.phase === "pre" || this.phase === "runup" || this.phase === "flight" || this.phase === "past")) {
        if (this.phase === "pre") {
          h.at(a.x, a.z).face(0.5, 0);
          h.stand(t);
          continue;
        }
        const z0 = this.d!.spin ? -25.2 : -36.5, act = 0.42;
        const T = this.runLen;
        if (this.phase === "runup") {
          this.runT = Math.min(this.runT, T);
          const k = this.runT / T;
          const z = z0 + (-19.0 - z0) * (0.75 * k + 0.25 * k * k);
          a.d += Math.abs(z - a.z);
          a.z = z;
          a.x = this.d!.p0.x + 0.34 - 0.1 * k;
          h.at(a.x, a.z).face(this.d!.p0.x, 0);
          const strideCount = Math.floor(a.d / 1.55);
          if (strideCount > this.lastStride) {
            this.lastStride = strideCount;
            audio.footstep(Math.abs(a.z));
          }
          if (this.runT > T - act) {
            this.bowlK = ((this.runT - (T - act)) / act) * 0.62;
            h.bowl(this.bowlK, bowlType);
          } else {
            h.run(a.d, this.d!.spin ? 0.12 : 0.2);
          }
        } else {
          this.bowlK = Math.min(1, this.bowlK + dt * 1.35);
          a.z = Math.min(-17.4, a.z + dt * (this.d!.spin ? 1.4 : 2.7));
          h.at(a.x, a.z);
          if (this.bowlK < 1) h.bowl(this.bowlK, bowlType);
          else h.ready(t, 0.5);
        }
        continue;
      }
      h.at(a.x, a.z);
      if (a.dive > 0) {
        h.root.rotation.y = h.root.userData.diveFace ?? h.root.rotation.y;
        h.diveStop(1 - a.dive / 0.85, a.diveSide);
        continue;
      }
      if (h.root.userData.appeal || (won && a.role !== ("umpire" as string))) {
        h.face(-0.35, -23);
        h.celebrate(t);
        continue;
      }
      if (this.umpSig === "six" && this.phase === "dead" && a.role === "bowler") {
        h.sad();
        continue;
      }
      if (a === this.holder) {
        if (this.throwing) {
          h.face(this.throwing.to.x, this.throwing.to.z);
          h.throwPose(clamp(0.45 + this.throwing.t * 2.5, 0, 1));
        } else if (this.phase === "live") {
          h.face(0, CENTRE_Z);
          if (a.busy > 0.24) h.pickup();
          else h.throwPose(clamp((0.24 - a.busy) / 0.24, 0, 1) * 0.45);
        } else {
          h.stand(t);
        }
        continue;
      }
      if (a.moving && a.v > 0.5) {
        h.face(a.tx, a.tz);
        if (a === this.chaser && this.path && this.phase === "live" && (this.plan?.i ?? 1e9) * STEP - this.lt < 0.3 && bp.y > 0.8) h.catchHigh(bp.y);
        else if (a.v < 1.8) h.walk(a.d);
        else h.run(a.d, a.v > 5 ? 0.28 : 0.12);
        continue;
      }
      h.face(bp.x, bp.z);
      if (a === this.chaser && this.phase === "live" && !this.holder) {
        if (bp.y > 0.7) h.catchHigh(Math.min(2.4, bp.y));
        else if (Math.hypot(bp.x - a.x, bp.z - a.z) < 5) h.pickup();
        else h.ready(t, 0.8);
      } else if (a.role === "keeper" && (this.phase === "flight" || this.phase === "past")) {
        const p = this.d!;
        const kx = clamp(deliveryPos(p, timeAtZ(p, a.z)).x, -1.6, 1.6);
        a.x += (kx - a.x) * Math.min(1, dt * 4.5);
        h.at(a.x, a.z);
        h.ready(t, 0.88);
      } else if (this.phase === "runup" || this.phase === "flight" || this.phase === "live") {
        h.ready(t, a.role === "keeper" || a.close ? 1 : 0.55);
      } else {
        h.stand(t);
      }
    }

    const drs = this.phase === "drs";

    // Full-body 3D striker (visible in Broadcast 3rd-person cam and Bowling Nets mode)
    const sm = this.strikerModel;
    if (sm) {
      const showStriker = !drs && (this.isBowlingMode || this.g.settings.camMode === "broadcast");
      sm.root.visible = showStriker;
      if (showStriker) {
        const F = this.run;
        const zs = this.side === 0 ? Z_NEAR : Z_FAR;
        let sx = this.hs * -0.42 + this.px * this.hs;
        let sz = Z_NEAR - this.adv;
        if (F) {
          const to = this.side === 0 ? Z_FAR : Z_NEAR;
          sx = 1.25;
          sz = zs + (to - zs) * F.p;
        } else if (this.side === 1 || this.runs) {
          sx = 1.25;
          sz = zs;
        }
        sm.at(sx, sz);
        const s = this.swing;
        const bPhase = F
          ? "run"
          : s
            ? s.age < s.dur
              ? "swing"
              : "follow"
            : this.phase === "flight" || this.phase === "past"
              ? "backlift"
              : this.phase === "runup"
                ? "ready"
                : "stance";
        sm.batterPose({
          t,
          hs: this.hs,
          phase: bPhase,
          backliftK: this.phase === "runup" ? clamp((this.runT / this.runLen - 0.3) / 0.6, 0, 1) : clamp(this.ft / 0.35, 0, 1),
          adv: this.adv,
          px: this.px,
          aim: s ? s.aim : this.lookX,
          shotAnim: s ? s.anim : "drive_straight",
          swingK: s ? s.age / Math.max(0.04, s.dur) : 0,
          runP: F?.p ?? 0,
          loft: s?.intent === "loft",
        });
        if (this.duck > 0.02 && !F && !s) {
          sm.hips.position.y -= this.duck * 0.32;
          sm.torso.rotation.x += this.duck * 0.45;
          sm.knL.rotation.x += this.duck * 0.55;
          sm.knR.rotation.x += this.duck * 0.55;
        }
      }
    }

    // Non-striker
    const n = this.non;
    if (n) {
      n.root.visible = !drs;
      const p = this.run?.p ?? 0;
      const from = this.side === 0 ? Z_FAR : Z_NEAR, to = this.side === 0 ? Z_NEAR : Z_FAR;
      const back = this.phase === "runup" ? clamp(this.runT / this.runLen, 0, 1) * 0.8 : this.phase === "flight" || this.phase === "live" ? 0.8 : 0;
      const z = this.run ? from + (to - from) * p : from + (this.side === 0 ? back : 0);
      n.at(-1.35, z);
      if (this.run) {
        n.face(-1.35, to);
        n.run(p * 18, 0.25);
        if (n.bat) n.bat.rotation.set(1.3, 0, 0);
      } else {
        n.face(0.2, this.side === 0 ? 0 : -10);
        n.lean(t);
      }
    }

    if (this.ump) {
      this.ump.face(0, 0);
      this.ump.signal(this.umpSig, t);
      this.ump.root.visible = !drs;
    }
    this.men.forEach((a) => (a.h.root.visible = !drs));
  }

  // ------------------------------------------------------------------ camera (First-Person Helmet Cam ONLY, ZERO auto-dip!)
  private eye = V(-0.42, 1.62, -1);

  private camera(dt: number, cam: THREE.PerspectiveCamera) {
    const s = this.g.settings;

    // 1. DRS Hawk-Eye tracking cam
    if (this.phase === "drs") {
      const k = clamp(this.drsT / 4.6, 0, 1), e = k * k * (3 - 2 * k);
      cam.position.set(0.5 * (1 - e), 2.9 - 1.75 * e, -25 + 18.8 * e);
      cam.lookAt(0, 0.45, 0);
      this.fov(cam, 40, dt);
      return;
    }

    const bp = this.ballPos();

    // 1b. Bowling Mode Camera (Broadcast behind-the-bowler view)
    if (this.isBowlingMode) {
      const bx = (this.d?.p0.x ?? 0.5) * 0.75 + 0.3;
      const targetPos = V(bx, 2.75, -24.6);
      cam.position.lerp(targetPos, Math.min(1, dt * 6));
      if (this.lifted && (this.phase === "live" || this.phase === "dead")) {
        cam.lookAt(bp.x * 0.65, Math.max(0.6, bp.y * 0.5), bp.z * 0.65);
        this.fov(cam, 46, dt);
      } else {
        cam.lookAt(this.bowlAimX * 0.35, 0.72, -1.6);
        this.fov(cam, 44, dt);
      }
      return;
    }

    const punch = this.kick.t < 0.12 ? -5 * this.kick.k : 0;
    const sx = this.shake > 0 ? (Math.random() - 0.5) * 0.025 * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * 0.025 * this.shake : 0;

    // 1c. Broadcast 3rd-Person Behind-Batter Cam
    if (s.camMode === "broadcast") {
      const e = this.eye;
      e.set(this.hs * -0.42 + this.px * this.hs, 1.62 - this.duck * 0.46, Z_NEAR + EYE_BACK - this.adv);
      const bCam = V(this.hs * -0.38 + this.px * this.hs * 0.45, 2.55, 4.75);
      cam.position.set(bCam.x + sx, bCam.y + sy, bCam.z);
      if (this.lifted && (this.phase === "live" || this.phase === "dead") && !this.broken[0]) {
        cam.lookAt(bp.x * 0.75, Math.max(0.6, bp.y * 0.6), bp.z * 0.75);
      } else {
        cam.lookAt(this.lookX * 2.2, 0.92, -11.5);
      }
      this.fov(cam, 46 + punch * 0.5, dt);
      return;
    }

    // 2. First-Person Helmet Cam — steady eye-line with smooth duck drop under bouncers
    const e = this.eye;
    let tx = this.hs * -0.42 + this.px * this.hs, ty = 1.62 - this.duck * 0.46, tz = Z_NEAR + EYE_BACK - this.adv;
    const F = this.run;
    const zs = this.side === 0 ? Z_NEAR : Z_FAR;
    if (F) {
      const to = this.side === 0 ? Z_FAR : Z_NEAR;
      tz = zs + (to - zs) * F.p;
      if (this.side === 0) tz = Math.min(tz, tz - this.adv * (1 - F.p));
      tx = 1.25;
      ty = 1.58 + Math.abs(Math.sin(F.p * 26)) * 0.05;
    } else if (this.side === 1 || this.runs) {
      tx = 1.25;
      tz = zs;
    }
    e.x += (tx - e.x) * Math.min(1, dt * (F ? 4 : 9));
    e.y += (ty - e.y) * Math.min(1, dt * 14);
    e.z += (tz - e.z) * Math.min(1, dt * (this.phase === "pre" ? 7 : 24));

    const idle = this.t - this.lastLook;

    // Smooth optional ball follow ONLY after the ball is hit (or bowled), never during runup/flight!
    if (this.broken[0] && this.phase === "dead" && this.lt < 1.4 && !this.hit && idle > 0.25) {
      const dx = 0 - e.x, dz = 0.1 - e.z;
      const yaw = Math.atan2(dx, -dz), pit = Math.atan2(0.35 - e.y, Math.hypot(dx, dz));
      this.lookX += wrapAngle(yaw - this.lookX) * Math.min(1, dt * 6);
      this.lookY += (clamp(pit, -0.55, 0.7) - this.lookY) * Math.min(1, dt * 6);
    } else if (s.lookAssist && this.lifted && (this.phase === "live" || this.phase === "dead") && this.lt > 0.2 && idle > 0.35 && !this.broken[0]) {
      const dx = bp.x - e.x, dz = bp.z - e.z;
      const yaw = Math.atan2(dx, -dz), pit = Math.atan2(bp.y - e.y, Math.hypot(dx, dz));
      this.lookX += wrapAngle(yaw - this.lookX) * Math.min(1, dt * 4.5);
      this.lookY += (clamp(pit, -0.55, 0.85) - this.lookY) * Math.min(1, dt * 4.5);
    }

    // While batting the eyes stay on the bowler: the mouse swings the aim right round, the head only leans that way.
    const yawTo = this.aiming && this.softAim ? 0.5 * Math.tanh(this.lookX * 0.55) : this.lookX;
    this.camYaw = this.aiming && this.softAim ? this.camYaw + wrapAngle(yawTo - this.camYaw) * Math.min(1, dt * 14) : yawTo;
    // Head drops over the ball as the bat comes through, only during the stroke
    const sw = this.swing;
    const dipTo = sw && sw.age < sw.dur + 0.1 && this.side === 0 && !F ? clamp((e.y - sw.at.y) / Math.max(0.9, e.z - sw.at.z) - 0.36, 0, 0.42) : 0;
    this.dip += (dipTo - this.dip) * Math.min(1, dt * (dipTo ? 16 : 7));
    cam.position.set(e.x + sx, e.y + sy, e.z);
    cam.rotation.order = "YXZ";
    cam.rotation.set(clamp(this.lookY - this.dip, -0.85, 0.9), -this.camYaw, F ? Math.sin(F.p * 26) * 0.008 : 0);

    const far = this.lifted && this.phase !== "pre" && !F ? clamp((Math.hypot(bp.x - e.x, bp.z - e.z) - 28) / 58, 0, 1) * 16 : 0;
    this.fov(cam, s.fov - far + punch, dt);
  }

  private fov(cam: THREE.PerspectiveCamera, f: number, dt: number) {
    const want = cam.aspect < 1 ? Math.min(85, f * 1.25) : f;
    if (Math.abs(cam.fov - want) > 0.05) {
      cam.fov += (want - cam.fov) * Math.min(1, dt * 7);
      cam.updateProjectionMatrix();
    }
  }

  // ------------------------------------------------------------------ first-person bat (FIXED downward cricket stance & grip!)
  private pose(px: number, py: number, pz: number, dx: number, dy: number, dz: number, fx: number, fy: number, fz: number) {
    const D = V(dx, dy, dz).normalize(), y = D.clone().negate();
    const zAx = V(fx, fy, fz).negate();
    zAx.addScaledVector(y, -zAx.dot(y)).normalize();
    const xAx = y.clone().cross(zAx);
    return { p: V(px, py, pz), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAx, y, zAx)) };
  }

  private viewModel() {
    const show = this.phase !== "drs" && !this.isBowlingMode && this.g.settings.camMode === "first";
    this.view.visible = show;
    this.legs.visible = show && !this.run && this.side === 0;
    if (!show) return;

    const e = this.eye, h = this.hs;
    const s = this.swing;
    const yaw = this.camYaw;
    // Everything below is in the batter's own frame: +x towards the off side, -z straight ahead
    const local = (p: Vec) => {
      const x = p.x - e.x, z = p.z - e.z, c = Math.cos(yaw), n = Math.sin(yaw);
      return V((x * c + z * n) * h, p.y - e.y, z * c - x * n);
    };
    interface Key { p: THREE.Vector3; D: THREE.Vector3; F: THREE.Vector3 } // hands, handle-to-toe, face normal
    const K = (px: number, py: number, pz: number, dx: number, dy: number, dz: number, fx: number, fy: number, fz: number): Key =>
      ({ p: V(px, py, pz), D: V(dx, dy, dz).normalize(), F: V(fx, fy, fz).normalize() });
    const mix = (a: Key, b: Key, k: number): Key => ({ p: a.p.clone().lerp(b.p, k), D: a.D.clone().lerp(b.D, k).normalize(), F: a.F.clone().lerp(b.F, k).normalize() });

    const tap = Math.max(0, Math.sin(this.t * 4.4)) * 0.018;
    // Natural cricket stance: bat rests low on the off side pointing downward, never blocking the bowler.
    const stance = K(0.14, -0.44 + tap, -0.44, 0.14, -0.94, -0.31, -0.08, 0.3, -0.95);
    const ready = K(0.21, -0.37, -0.4, 0.34, -0.82, 0.46, 0.42, -0.25, -0.87);
    // Authentic backlift toward 2nd slip/gully on the right edge: clear sightline down the pitch, uncrossed wrists!
    const back = K(0.27, -0.29, -0.36, 0.54, -0.42, 0.73, 0.62, -0.46, -0.63);

    let P = stance;
    if (this.phase === "runup") P = mix(stance, ready, smooth(clamp((this.runT / this.runLen - 0.32) / 0.52, 0, 1)));
    if (this.phase === "flight" || this.phase === "past") P = mix(ready, back, smooth(clamp(this.ft / 0.38, 0, 1)));
    if (this.free > 0 && !s) P = mix(P, K(0.18, -0.42, -0.48, 0.12, -0.68, -0.72, 0, 0.72, -0.69), Math.sin((1 - this.free / 0.45) * Math.PI));
    let sweeping = false;
    if (this.run || this.side === 1 || (this.runs && this.phase !== "pre")) {
      P = K(0.24, -0.38 + Math.sin((this.run?.p ?? 0) * 26) * 0.025, -0.42, -0.25, -0.35, -0.9, 0, 0.92, -0.38);
    } else if (s) {
      const cross = s.anim === "cut" || s.anim === "pull" || s.anim === "hook" || s.anim === "sweep";
      const loft = s.intent === "loft", def = s.intent === "defense", cut = s.anim === "cut";
      const B = local(s.at);
      // Keep virtual contact target within realistic human arm reach so the swing stays grounded and proportional
      B.set(clamp(B.x, -0.35, 0.55), clamp(B.y, -1.15, -0.05), clamp(B.z, -0.98, -0.42));
      const th = s.aim * h - yaw * h; // aim relative to where the head points
      const F = V(Math.sin(th), loft ? 0.34 : -0.08, -Math.cos(th)).normalize();
      if (F.z > -0.2) F.set(Math.sign(F.x) * 0.9, F.y, -0.35).normalize();
      const hitD = cut ? V(0.55, -0.16, -0.82) : cross ? V(0.76, s.anim === "sweep" ? -0.42 : -0.12, -0.64) : V(0.14, -0.95, loft ? -0.22 : def ? -0.12 : 0.08);
      hitD.normalize();
      const hitP = B.clone().addScaledVector(hitD, -0.48).addScaledVector(F, -0.04);
      hitP.set(clamp(hitP.x, -0.28, 0.42), clamp(hitP.y, -0.56, -0.14), clamp(hitP.z, -0.56, -0.26));
      const hit: Key = { p: hitP, D: hitD, F };
      const mid = cross ? K(0.32, -0.24, -0.38, 0.88, -0.18, 0.42, 0.3, -0.3, -0.9) : K(0.24, -0.32, -0.44, 0.34, -0.62, 0.7, 0.15, -0.75, -0.64);
      const out = def ? mix(hit, { ...hit, p: hit.p.clone().add(V(0, 0.01, -0.04)) }, 1)
        : cut ? K(0.08, -0.18, -0.48, 0.08, 0.25, -0.96, 0.25, 0.92, 0.28)
        : cross ? K(-0.14, -0.22, -0.46, -0.74, 0.14, -0.65, -0.66, 0.15, 0.73)
        : K(0.06, -0.22, -0.52, 0.02, -0.12, -0.99, 0, 0.99, -0.12);
      const end = def ? out
        : cut ? K(-0.12, -0.12, -0.42, -0.38, 0.72, -0.58, 0.3, 0.55, 0.78)
        : cross ? K(-0.24, -0.12, -0.38, -0.68, 0.58, 0.45, 0.2, -0.4, 0.89)
        : loft ? K(-0.14, -0.08, -0.4, -0.45, 0.74, 0.5, 0.2, -0.45, 0.87)
        : K(-0.02, -0.14, -0.48, -0.12, 0.65, -0.75, 0, 0.75, 0.65);
      const k = s.age / s.dur, f = s.age - s.dur;
      if (k < 1) {
        const w = Math.pow(k, 1.35);
        P = w < 0.42 ? mix(def ? ready : back, mid, w / 0.42) : mix(mid, hit, (w - 0.42) / 0.58);
        sweeping = !def;
      } else if (f < 0.11) { P = mix(hit, out, Math.sin((f / 0.11) * Math.PI * 0.5)); sweeping = !def; }
      else if (f < 0.32) { P = mix(out, end, smooth((f - 0.11) / 0.21)); sweeping = !def; }
      else P = mix(end, stance, smooth(clamp((f - 0.95) / 0.5, 0, 1)));
    }
    // Recoil: a jar back up the handle, and the face twists if it was off the middle
    const kt = this.kick.t, kd = Math.exp(-kt * 16) * this.kick.k;
    if (kt < 0.4) P.p.add(V(Math.sin(kt * 95) * 0.01 * kd * (0.4 + Math.abs(this.kick.u)), Math.sin(kt * 120) * 0.012 * kd, 0.04 * kd));
    const G = this.pose(P.p.x, P.p.y, P.p.z, P.D.x, P.D.y, P.D.z, P.F.x, P.F.y, P.F.z);
    if (kt < 0.4) G.q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -this.kick.u * 0.7 * kd * Math.cos(kt * 45)));

    // Keep first-person bat naturally aligned with your camera heading
    this.view.position.copy(e);
    this.view.rotation.set(0, -yaw, 0);
    this.view.scale.set(h, 1, 1);
    this.batHold.position.copy(G.p);
    this.batHold.quaternion.copy(G.q);
    this.view.updateMatrixWorld(true);
    this.drawSwoosh(sweeping, P.p.clone().addScaledVector(P.D, 0.34), P.p.clone().addScaledVector(P.D, 0.74));

    const zone = this.g.hud.zone > 0;
    if (zone && Math.random() < 0.5 && this.phase !== "live") {
      const w = this.batHold.localToWorld(V(0, -0.3 - Math.random() * 0.35, 0));
      this.burst(w, 1, ["#ff9a2b", "#ff4d1f", "#ffd25a"], 0.25, -1.4, 0.35, 0.09);
    }

    // Solve 2-bone analytical IK directly into the left (top) and right (bottom) glove wrist cuffs
    const wTopLocal = this.gloveRig ? this.gloveRig.wristTop : V(-0.056, 0.084, 0.044);
    const wBotLocal = this.gloveRig ? this.gloveRig.wristBot : V(0.056, -0.036, 0.044);
    const wristTopView = wTopLocal.clone().applyQuaternion(G.q).add(G.p);
    const wristBotView = wBotLocal.clone().applyQuaternion(G.q).add(G.p);
    this.fpArms.update(wristTopView, wristBotView);

    this.legs.position.set(e.x, 0, e.z);
    this.legs.scale.x = h;
  }

  /** Blur the blade leaves in the air, so the swing reads even at full speed. */
  private drawSwoosh(on: boolean, a: THREE.Vector3, b: THREE.Vector3) {
    const T = this.swooshPts;
    if (on) T.unshift({ a, b });
    else T.pop();
    T.length = Math.min(T.length, 14);
    this.swoosh.visible = T.length > 1;
    if (T.length < 2) return;
    const pa = this.swoosh.geometry.attributes.position as THREE.BufferAttribute, ca = this.swoosh.geometry.attributes.color as THREE.BufferAttribute;
    const hot = this.hit?.q === "perfect";
    for (let i = 0; i < 14; i++) {
      const q = T[Math.min(i, T.length - 1)], k = 0.34 * Math.max(0, 1 - i / T.length);
      pa.setXYZ(i * 2, q.a.x, q.a.y, q.a.z);
      pa.setXYZ(i * 2 + 1, q.b.x, q.b.y, q.b.z);
      ca.setXYZW(i * 2, 1, hot ? 0.8 : 1, hot ? 0.4 : 0.95, 0);
      ca.setXYZW(i * 2 + 1, 1, hot ? 0.8 : 1, hot ? 0.4 : 0.95, k);
    }
    pa.needsUpdate = ca.needsUpdate = true;
  }

  // ------------------------------------------------------------------ visuals
  private drawBall(dt: number, cam: THREE.PerspectiveCamera) {
    const p = this.ballPos();
    const R = this.m ? this.venue.radius : 60;
    const r = Math.hypot(p.x, p.z - CENTRE_Z);
    this.ball.visible = this.phase !== "drs" && !(r > R + 9 && p.y < 9);
    this.ball.position.set(p.x, p.y, p.z);

    // Real size at the bat. Further off it is drawn a touch larger and brighter, or it would be a 2-pixel dot.
    const away = cam.position.distanceTo(this.ball.position);
    this.ball.scale.setScalar(clamp(1 + (away - 3) * 0.05, 1, 5));
    (this.ball.material as THREE.MeshStandardMaterial).emissiveIntensity = clamp(0.14 + away * 0.02, 0.14, 0.55);

    // Realistic 3D seam & spin rotation using true delivery omega!
    if ((this.phase === "flight" || this.phase === "past") && this.d) {
      const w = this.d.omega;
      const dtSim = dt * this.ts;
      this.ball.rotation.x += w.x * dtSim * 0.22;
      this.ball.rotation.y += w.y * dtSim * 0.22;
      this.ball.rotation.z = this.d.seamTilt + w.z * dtSim * 0.22;
    } else if (this.lifted) {
      this.ball.rotation.x -= dt * 24;
      this.ball.rotation.y += dt * (this.hit?.sidespin ?? 0) * 14;
    }

    this.ballShadow.visible = this.ball.visible && r < R + 2;
    this.ballShadow.position.set(p.x, 0.03, p.z);
    this.ballShadow.scale.setScalar(clamp(0.9 + p.y * 0.08, 0.9, 1.8));

    const moving = this.phase === "flight" || this.phase === "past" || this.phase === "live" || (this.phase === "dead" && this.lifted && !this.holder);
    if (moving) this.trailPts.unshift(this.ball.position.clone());
    else this.trailPts.pop();
    this.trailPts.length = Math.min(this.trailPts.length, 32);
    this.trail.visible = this.trailPts.length > 2 && this.phase !== "drs";
    const pa = this.trail.geometry.attributes.position as THREE.BufferAttribute;
    const ca = this.trail.geometry.attributes.color as THREE.BufferAttribute;
    const hot = this.hit?.q === "perfect" && this.lifted;
    const isSpin = this.d?.spin && !this.lifted;
    const isSwing = (this.d?.style === "swing" || this.d?.style === "reverse") && !this.lifted;
    for (let i = 0; i < 32; i++) {
      const q = this.trailPts[Math.min(i, this.trailPts.length - 1)] ?? this.ball.position;
      pa.setXYZ(i, q.x, q.y, q.z);
      const a = 0.78 * (1 - i / 31);
      if (hot) ca.setXYZW(i, 1, 0.74, 0.22, a);
      else if (isSpin) ca.setXYZW(i, 0.58, 0.92, 1, a * 0.72);
      else if (isSwing) ca.setXYZW(i, 1, 0.86, 0.62, a * 0.72);
      else ca.setXYZW(i, 1, 1, 0.95, a * 0.75);
    }
    pa.needsUpdate = ca.needsUpdate = true;
  }

  private showSixArc(P: Path, endIdx: number) {
    this.clearTube();
    const step = Math.max(1, Math.floor(endIdx / 38));
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= endIdx; k += step) {
      const q = P.p[k];
      pts.push(V(q.x, q.y, q.z));
    }
    if (pts.length < 3) return;
    this.tube = new THREE.Group();
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 0.055, 8);
    const mat = new THREE.MeshBasicMaterial({ color: "#f2b632", transparent: true, opacity: 0.78 });
    this.tube.add(new THREE.Mesh(geo, mat));
    this.root.add(this.tube);
  }

  private helpers(_cam: THREE.PerspectiveCamera) {
    const inner = this.ring.userData.inner as THREE.Mesh;
    this.ring.visible = inner.visible = false;

    if (this.isBowlingMode) {
      this.aimGuide.visible = false;
      this.timingRing.visible = false;
      const showTarget = this.phase === "pre" || this.phase === "runup";
      this.marker.visible = showTarget;
      if (showTarget) {
        this.marker.position.x = this.bowlAimX;
        this.marker.position.z = this.bowlAimZ;
        const pulse = this.bowlPhase === "meter" ? 1.15 : 0.95 + Math.sin(this.t * 6) * 0.1;
        this.marker.scale.set(pulse * 1.15, 1, pulse * 1.45);
        (this.marker.material as THREE.MeshBasicMaterial).color.set(pitchLengthColor(this.bowlAimZ, this.bowlStyle !== "fast"));
      }
      return;
    }

    // The arrow on the turf is the shot you are about to play
    const show = this.aiming && this.g.settings.aimArrow && !this.swing && (this.phase === "pre" || this.phase === "runup" || this.phase === "flight");
    this.aimGuide.visible = show;
    if (show) {
      this.aimGuide.position.set(this.eye.x * 0.5, 0.028, -4.6 - this.adv);
      this.aimGuide.rotation.y = -this.lookX;
    }

    // Color-coded pitch length marker + converging timing pulse ring
    const showMarker = !!this.g.settings.pitchMarker && !!this.d && this.phase === "flight" && this.ft < this.d.t1 + 0.18;
    this.marker.visible = showMarker;
    this.timingRing.visible = showMarker && !this.swing;
    if (showMarker) {
      const d = this.d!;
      const col = pitchLengthColor(d.bounce.z, d.spin);
      this.marker.position.x = d.bounce.x;
      this.marker.position.z = d.bounce.z;
      this.marker.scale.set(0.95, 1, 1.3);
      (this.marker.material as THREE.MeshBasicMaterial).color.set(col);

      if (this.timingRing.visible) {
        const tHit = Math.max(0.18, timeAtZ(d, this.zHit));
        const remFrac = clamp((tHit - this.ft) / tHit, 0, 1);
        const sc = 0.72 + remFrac * 1.55;
        this.timingRing.position.x = d.bounce.x;
        this.timingRing.position.z = d.bounce.z;
        this.timingRing.scale.set(sc, 1, sc * 1.25);
        (this.timingRing.material as THREE.MeshBasicMaterial).color.set(remFrac < 0.28 ? "#8fe0a2" : "#ffffff");
        (this.timingRing.material as THREE.MeshBasicMaterial).opacity = 0.25 + (1 - remFrac) * 0.65;
      }
    }
  }

  private resetStumps() {
    this.stumps.forEach((set) =>
      set.forEach((s) => {
        s.m.position.copy(s.home);
        s.m.rotation.set(0, 0, 0);
        (s.m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0;
      }),
    );
    this.broken = [false, false];
  }

  private breakStumps(end: number, v: THREE.Vector3) {
    audio.stumps();
    this.broken[end] = true;
    this.lt = 0;
    this.stumps[end].forEach((s, i) => {
      const bail = i > 2;
      s.v.copy(v).multiplyScalar(bail ? 0.78 : 0.38 + Math.random() * 0.52);
      s.v.x += (Math.random() - 0.5) * 2.5 + ((i % 3) - 1) * 0.65;
      s.v.y = bail ? 3.2 + Math.random() * 2 : 1.1 + Math.random() * 1.6;
      s.w.set((v.z > 0 ? 1 : -1) * (3.5 + Math.random() * 6.5), Math.random() * 3.2, (Math.random() - 0.5) * 6.5);
      (s.m.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.7;
    });
  }

  private stepStumps(dt: number) {
    this.broken.forEach((b, e) => {
      if (!b) return;
      (this.stumps[e][0].m.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.sin(this.t * 22) > 0 ? 1.8 : 0.4;
      for (const s of this.stumps[e]) {
        if (s.m.position.y < 0.03 && s.v.y < 0) {
          s.v.multiplyScalar(0.32);
          s.v.y = 0;
          s.w.multiplyScalar(0.2);
          s.m.position.y = 0.025;
          s.m.rotation.x = Math.PI / 2;
          continue;
        }
        s.v.y -= 9.8 * dt;
        s.m.position.addScaledVector(s.v, dt);
        s.m.rotation.x += s.w.x * dt;
        s.m.rotation.y += s.w.y * dt;
        s.m.rotation.z += s.w.z * dt;
      }
    });
  }

  private burst(p: Vec, n: number, cols: string[], sp: number, grav: number, life: number, up = 0.6) {
    const P = this.fx.geometry.attributes.position as THREE.BufferAttribute;
    const C = this.fx.geometry.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const j = (this.fxI = (this.fxI + 1) % 700);
      P.setXYZ(j, p.x, p.y, p.z);
      c.set(cols[i % cols.length]);
      C.setXYZ(j, c.r, c.g, c.b);
      const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1), s = sp * (0.5 + Math.random() * 0.6);
      this.fxV.set([Math.sin(b) * Math.cos(a) * s, Math.cos(b) * s + sp * up * 0.4, Math.sin(b) * Math.sin(a) * s, life * (0.6 + Math.random() * 0.5)], j * 4);
      this.fxG[j] = grav;
    }
    (this.fx.material as THREE.PointsMaterial).size = p.y > 8 ? 1.5 : 0.075;
    C.needsUpdate = true;
  }

  private stepFx(dt: number) {
    const P = this.fx.geometry.attributes.position as THREE.BufferAttribute;
    for (let j = 0; j < 700; j++) {
      const k = j * 4;
      if (this.fxV[k + 3] <= 0) continue;
      this.fxV[k + 3] -= dt;
      if (this.fxV[k + 3] <= 0) {
        P.setXYZ(j, 0, -99, 0);
        continue;
      }
      this.fxV[k + 1] -= this.fxG[j] * dt;
      P.setXYZ(j, P.getX(j) + this.fxV[k] * dt, P.getY(j) + this.fxV[k + 1] * dt, P.getZ(j) + this.fxV[k + 2] * dt);
    }
    P.needsUpdate = true;
  }

  private fireworks(n: number) {
    const k = teamById(this.m.cfg.user).kit;
    const R = this.venue.radius + 26;
    for (let i = 0; i < n * 2; i++) {
      this.after(0.3 + i * 0.27, () => {
        const a = this.lookX + (Math.random() - 0.5) * 1.3;
        this.burst({ x: Math.sin(a) * R, y: 34 + Math.random() * 20, z: CENTRE_Z - Math.cos(a) * R }, 90, [k.trim, "#ffffff", k.base, "#ffd25a"], 15, 7, 1.7, 0);
      });
    }
  }

  private setFlash(s: string) {
    this.flash = { t: 3, s };
    this.paintBoard();
  }

  paintBoard() {
    const s = useGame.getState(), m = s.match, u = teamById(m?.cfg.user ?? s.heroTeam);
    const a = m?.bat[m.striker], b = m?.bat[m.non];
    drawBoard(this.board, {
      bat: m ? `${u.short} v ${teamById(m.cfg.opp).short}` : u.name.toUpperCase(),
      score: m ? `${m.score}/${m.wkts}` : "MIDDLE IT",
      overs: m ? `${oversText(m.balls)} ov` : "",
      line: m ? (m.target ? `NEED ${Math.max(0, m.target - m.score)} FROM ${Math.max(0, m.cfg.overs * 6 - m.balls)}` : `WICKETS LEFT ${maxWkts(m) - m.wkts}`) : "CLICK TO SWING",
      p1: a ? `${a.name} ${a.runs}*` : "",
      p2: b ? `${b.name} ${b.runs}` : "",
      flash: this.flash?.s ?? null,
      base: u.kit.base,
      text: u.kit.text,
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
      this.hero.root.rotation.y = ang ?? 0.55;
    }
    const h = this.hero!;
    h.root.visible = true;
    this.menuT += dt;
    const wide = cam.aspect > 1.15;
    h.root.position.set(0, 0, -3.1);
    h.root.rotation.y += dt * 0.36;
    h.hero(this.t);
    const sway = Math.sin(this.menuT * 0.13) * 0.16;
    const off = wide ? Math.min(1.12, cam.aspect * 0.55) : 0;
    cam.position.set(-off + sway * 0.4, 1.32 + Math.sin(this.menuT * 0.2) * 0.04, wide ? 0.12 : 0.95);
    cam.rotation.order = "YXZ";
    cam.rotation.set(wide ? -0.09 : -0.26, -sway * 0.12, 0);
    this.fov(cam, 42, 1);
  }

  // ------------------------------------------------------------------ radar
  private drawRadar() {
    const c = this.radar;
    if (!c || !this.m) return;
    const g = c.getContext("2d")!, S = c.width, R = this.venue.radius, k = (S / 2 - 8) / R;
    const X = (x: number) => S / 2 + x * k, Y = (z: number) => S / 2 + (z - CENTRE_Z) * k;
    g.clearRect(0, 0, S, S);
    g.fillStyle = "rgba(24,62,40,0.92)";
    g.beginPath(); g.arc(S / 2, S / 2, R * k, 0, 7); g.fill();
    g.strokeStyle = "#f3f0e4"; g.lineWidth = 3; g.stroke();
    g.strokeStyle = "rgba(243,240,228,0.35)"; g.lineWidth = 1.5; g.setLineDash([5, 5]);
    g.beginPath(); g.arc(X(0), Y(-PITCH), 27.43 * k, Math.PI, 0); g.arc(X(0), Y(0), 27.43 * k, 0, Math.PI); g.closePath(); g.stroke(); g.setLineDash([]);
    if (this.phase === "pre" || this.phase === "runup" || this.phase === "flight") {
      const a = this.lookX;
      g.fillStyle = "rgba(242,182,50,0.38)";
      g.beginPath(); g.moveTo(X(0), Y(-1)); g.arc(X(0), Y(-1), R * k * 0.88, -Math.PI / 2 + a - 0.15, -Math.PI / 2 + a + 0.15); g.fill();
    }
    g.fillStyle = "#d8c08c";
    g.fillRect(X(-1.7), Y(-PITCH), 3.4 * k, PITCH * k);
    for (const a of this.men) {
      g.fillStyle = a === this.chaser && this.phase === "live" ? "#ff5a4d" : "#ffffff";
      g.beginPath(); g.arc(X(a.x), Y(a.z), a.moving ? 6 : 5, 0, 7); g.fill();
    }
    g.fillStyle = "#f2b632";
    g.beginPath(); g.arc(X(this.px * this.hs), Y(-1.12 - this.adv), 5.5, 0, 7); g.fill();
    if (this.lifted) {
      const p = this.ballPos();
      g.fillStyle = "#ffffff"; g.strokeStyle = "#b3202c"; g.lineWidth = 3;
      g.beginPath(); g.arc(X(p.x), Y(p.z), 4.5 + Math.min(5, p.y * 0.2), 0, 7); g.fill(); g.stroke();
    }
  }

  debug() {
    return { phase: this.phase, d: this.d, ft: this.ft, tHit: this.d ? timeAtZ(this.d, this.zHit) : 0, ts: this.g.match ? this.ts : 1, runs: this.runs, hit: this.hit, opp: this.opp, fieldPlan: this.fieldPlanId, chaser: this.chaser?.spot, men: this.men.map((a) => ({ spot: a.spot, x: a.x, z: a.z, v: a.v, dive: a.dive })), ball: this.ballPos(), swing: this.swing, rope: this.path?.rope, zHit: this.zHit, holder: this.holder?.spot };
  }
}

const smooth = (k: number) => k * k * (3 - 2 * k);
const wrapAngle = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export const engine = new Engine();
(window as unknown as { __eng: Engine }).__eng = engine;
