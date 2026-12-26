import { teamById, teamsIn, type BowlType, type CompId, type Team } from "../data/teams";

export const REALISM = {
  name: "Realistic Match",
  window: 0.185,
  opp: 1.16,
  field: 1.06,
  note: "Real pace and bounce, full-size grounds, legal fields. Timing and aim decide the shot, not luck.",
};

export const DIFFS = [REALISM];

export interface MatchConfig {
  user: string;
  opp: string;
  overs: number;
  venue: string;
  kind: "quick" | "series" | "league" | "challenge" | "nets" | "bowl_nets" | "super";
  label: string;
  parent?: "quick" | "series" | "league";
  start?: { score: number; wkts: number; balls: number; target: number };
  maxWkts?: number;
  challengeId?: string;
}
export interface BatCard { name: string; runs: number; balls: number; fours: number; sixes: number; how: string | null; in: boolean; lefty: boolean; bat: number; idx: number }
export interface BowlCard { name: string; type: BowlType; skill: number; balls: number; runs: number; wkts: number; idx: number }
export interface Shot { x: number; z: number; runs: number; out?: boolean }
export interface PitchSpot { x: number; z: number; runs: number; out?: boolean; spin: boolean; name: string }
export interface Match {
  cfg: MatchConfig;
  target: number | null;
  oppInnings: SimInnings | null;
  bat: BatCard[];
  bowl: BowlCard[];
  striker: number;
  non: number;
  next: number;
  score: number;
  wkts: number;
  balls: number;
  extras: number;
  bowler: number;
  lastBowler: number;
  over: string[];
  overRuns: number[];
  curOver: number;
  freeHit: boolean;
  shots: Shot[];
  pitches: PitchSpot[];
  partnership: { r: number; b: number };
  done: boolean;
  startBalls: number;
  reviews: number;
}
export interface BallEvent {
  runs: number;
  boundary?: 4 | 6;
  wicket?: { how: string; end: "striker" | "non"; credit: boolean };
  wide?: boolean;
  noball?: boolean;
  shot?: { x: number; z: number };
  pitch?: PitchSpot;
}

export function pickBowler(m: Match): number {
  const max = Math.max(1, Math.ceil(m.cfg.overs / 5));
  const ov = Math.floor(m.balls / 6);
  const left = m.cfg.overs - ov;
  const phase = ov < Math.max(1, Math.round(m.cfg.overs * 0.3)) ? "pp" : left <= Math.max(1, m.cfg.overs * 0.2) ? "death" : "mid";
  let pool = m.bowl.map((b, i) => ({ b, i })).filter(({ b, i }) => i !== m.lastBowler && b.balls < max * 6);
  if (!pool.length) pool = m.bowl.map((b, i) => ({ b, i })).filter(({ i }) => i !== m.lastBowler);
  let best = pool[0].i;
  let bs = -1e9;
  for (const { b, i } of pool) {
    const spin = b.type === "off" || b.type === "leg";
    let s = b.skill + Math.random() * 14;
    if (phase === "mid") s += spin ? 16 : 0;
    else s += b.type === "fast" ? 12 : spin ? -8 : 0;
    if (s > bs) { bs = s; best = i; }
  }
  return best;
}

export function createMatch(cfg: MatchConfig, target: number | null, oppInnings: SimInnings | null): Match {
  const bowlMode = cfg.kind === "bowl_nets";
  const u = teamById(bowlMode ? cfg.opp : cfg.user);
  const o = teamById(bowlMode ? cfg.user : cfg.opp);
  const st = cfg.start;
  const w = st?.wkts ?? 0;
  const bat: BatCard[] = u.players.map((p, i) => ({ name: p.name, runs: 0, balls: 0, fours: 0, sixes: 0, how: i < w ? "out earlier" : null, in: i === w || i === w + 1, lefty: p.lefty, bat: p.bat, idx: i }));
  const bowl: BowlCard[] = o.players.map((p, i) => ({ p, i })).filter(({ p }) => p.bowl).map(({ p, i }) => ({ name: p.name, type: p.bowl!, skill: p.bowlSkill, balls: 0, runs: 0, wkts: 0, idx: i }));
  const m: Match = {
    cfg, target: st?.target ?? target, oppInnings, bat, bowl, striker: w, non: w + 1, next: w + 2,
    score: st?.score ?? 0, wkts: w, balls: st?.balls ?? 0, extras: 0, bowler: 0, lastBowler: -1, over: [], overRuns: [], curOver: 0,
    freeHit: false, shots: [], pitches: [], partnership: { r: 0, b: 0 }, done: false, startBalls: st?.balls ?? 0, reviews: 2,
  };
  m.bowler = pickBowler(m);
  return m;
}

export const maxWkts = (m: Match) => m.cfg.maxWkts ?? 10;

export function applyBall(prev: Match, e: BallEvent): { m: Match; overDone: boolean } {
  const m: Match = { ...prev, bat: prev.bat.map((b) => ({ ...b })), bowl: prev.bowl.map((b) => ({ ...b })), over: [...prev.over], overRuns: [...prev.overRuns], shots: [...prev.shots], pitches: [...prev.pitches], partnership: { ...prev.partnership } };
  const s = m.bat[m.striker];
  const b = m.bowl[m.bowler];
  const extra = e.wide || e.noball ? 1 : 0;
  const tot = e.runs + extra;
  m.score += tot;
  m.extras += extra;
  m.curOver += tot;
  b.runs += tot;
  m.partnership.r += tot;
  if (!e.wide) {
    s.balls++;
    s.runs += e.runs;
    m.partnership.b++;
    if (e.boundary === 4) s.fours++;
    if (e.boundary === 6) s.sixes++;
  }
  if (!e.wide && !e.noball) { m.balls++; b.balls++; }
  if (e.shot) m.shots.push({ ...e.shot, runs: e.runs, out: !!e.wicket });
  if (e.pitch) m.pitches.push(e.pitch);
  m.over.push(e.wicket ? "W" : e.wide ? "Wd" : e.noball ? (e.runs ? `N${e.runs}` : "Nb") : String(e.runs));
  if (e.wide || e.noball) { if (e.noball) m.freeHit = true; } else m.freeHit = false;
  if (e.runs % 2 === 1) [m.striker, m.non] = [m.non, m.striker];
  if (e.wicket) {
    m.wkts++;
    m.partnership = { r: 0, b: 0 };
    if (e.wicket.credit) b.wkts++;
    // "end" refers to who got out as they stand after crossing
    const outIdx = e.wicket.end === "striker" ? m.striker : m.non;
    m.bat[outIdx].how = e.wicket.how;
    m.bat[outIdx].in = false;
    if (m.next < 11 && m.wkts < maxWkts(m)) {
      m.bat[m.next].in = true;
      if (outIdx === m.striker) m.striker = m.next;
      else m.non = m.next;
      m.next++;
    }
  }
  let overDone = false;
  const legal = !e.wide && !e.noball;
  if (legal && m.balls % 6 === 0) {
    overDone = true;
    m.overRuns.push(m.curOver);
  }
  if (m.cfg.kind !== "nets" && m.cfg.kind !== "bowl_nets" && (m.wkts >= maxWkts(m) || m.balls >= m.cfg.overs * 6 || (m.target !== null && m.score >= m.target))) {
    m.done = true;
    if (!overDone && m.curOver) m.overRuns.push(m.curOver);
  }
  return { m, overDone };
}

export function nextOver(prev: Match): Match {
  const m = { ...prev, over: [], curOver: 0, lastBowler: prev.bowler, striker: prev.non, non: prev.striker };
  m.bowler = pickBowler(m);
  return m;
}

export const oversText = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

// ---------- simulated innings ----------
export interface SimInnings { events: { r: number; w: boolean }[]; score: number; wkts: number; balls: number; top: { name: string; r: number; b: number }[] }

export function simInnings(bat: Team, bowl: Team, overs: number, target: number | null, mult = 1, wktCap = 10): SimInnings {
  const events: SimInnings["events"] = [];
  const cards = bat.players.map((p) => ({ name: p.name, r: 0, b: 0 }));
  let s = 0, n = 1, next = 2, score = 0, wkts = 0;
  const total = overs * 6;
  const base = overs <= 5 ? 1.24 : overs <= 10 ? 1.1 : 1;
  const edge = 1 + (bat.rating - bowl.rating) * 0.012;
  const day = 0.9 + Math.random() * 0.22;
  for (let i = 0; i < total; i++) {
    const p = bat.players[s];
    const skill = 0.5 + p.bat / 170;
    let agg = base * (i > total * 0.8 ? 1.18 : 1);
    if (target !== null) {
      const rr = ((target - score) / (total - i)) * 6;
      agg *= Math.min(1.5, Math.max(0.78, 0.35 + rr / 12.5));
    }
    const k = agg * edge * mult * day * skill;
    const pw = Math.min(0.2, 0.048 * Math.pow(agg, 1.7) * (1.5 - p.bat / 180) * (2 - Math.min(1.25, mult)));
    const p6 = 0.06 * k * Math.sqrt(k), p4 = 0.125 * k, p2 = 0.07, p1 = 0.36;
    const x = Math.random();
    let r = 0, w = false;
    if (x < pw) w = true;
    else if (x < pw + p6) r = 6;
    else if (x < pw + p6 + p4) r = 4;
    else if (x < pw + p6 + p4 + p2) r = 2;
    else if (x < pw + p6 + p4 + p2 + p1) r = 1;
    cards[s].b++;
    cards[s].r += r;
    score += r;
    events.push({ r, w });
    if (w) {
      wkts++;
      if (wkts >= wktCap || next > 10) break;
      s = next++;
    }
    if (r % 2) [s, n] = [n, s];
    if (i % 6 === 5) [s, n] = [n, s];
    if (target !== null && score >= target) break;
  }
  return { events, score, wkts, balls: events.length, top: cards.filter((c) => c.b).sort((a, b) => b.r - a.r).slice(0, 4) };
}

// ---------- leagues / world cup ----------
export interface Row { id: string; p: number; w: number; l: number; t: number; pts: number; rf: number; bf: number; ra: number; ba: number }
export interface Fixture { a: string; b: string; done?: { as: string; bs: string; win: string | null } }
export interface Tournament {
  comp: CompId;
  user: string;
  overs: number;
  groups: string[][];
  rounds: Fixture[][];
  round: number;
  rows: Record<string, Row>;
  stage: "group" | "semi" | "final" | "done";
  semis: Fixture[];
  final: Fixture | null;
  champion: string | null;
  out: boolean;
}

function roundRobin(ids: string[]): Fixture[][] {
  const a = [...ids];
  if (a.length % 2) a.push("");
  const n = a.length;
  const out: Fixture[][] = [];
  for (let r = 0; r < n - 1; r++) {
    const f: Fixture[] = [];
    for (let i = 0; i < n / 2; i++) if (a[i] && a[n - 1 - i]) f.push({ a: a[i], b: a[n - 1 - i] });
    out.push(f);
    a.splice(1, 0, a.pop()!);
  }
  return out;
}
const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

export function newTournament(comp: CompId, user: string, overs: number): Tournament {
  const ids = shuffle(teamsIn(comp).map((t) => t.id));
  const groups = comp === "intl" ? [ids.slice(0, 5), ids.slice(5)] : [ids];
  const rr = groups.map(roundRobin);
  const rounds = rr[0].map((_, i) => rr.flatMap((g) => g[i]));
  const rows: Record<string, Row> = {};
  ids.forEach((id) => (rows[id] = { id, p: 0, w: 0, l: 0, t: 0, pts: 0, rf: 0, bf: 0, ra: 0, ba: 0 }));
  return settle({ comp, user, overs, groups, rounds, round: 0, rows, stage: "group", semis: [], final: null, champion: null, out: false });
}
export const nrr = (r: Row) => (r.bf ? (r.rf / r.bf) * 6 : 0) - (r.ba ? (r.ra / r.ba) * 6 : 0);
export const sortRows = (t: Tournament, g: string[]) => g.map((id) => t.rows[id]).sort((a, b) => b.pts - a.pts || nrr(b) - nrr(a));

export interface Score { runs: number; wkts: number; balls: number }
const txt = (s: Score) => `${s.runs}/${s.wkts}`;
function book(t: Tournament, f: Fixture, a: Score, b: Score, win: string | null) {
  f.done = { as: txt(a), bs: txt(b), win };
  if (t.stage !== "group") return;
  const full = t.overs * 6;
  const put = (id: string, x: Score, y: Score) => {
    const r = t.rows[id];
    r.p++;
    r.rf += x.runs; r.bf += x.wkts >= 10 ? full : x.balls;
    r.ra += y.runs; r.ba += y.wkts >= 10 ? full : y.balls;
    if (win === null) { r.t++; r.pts++; } else if (win === id) { r.w++; r.pts += 2; } else r.l++;
  };
  put(f.a, a, b);
  put(f.b, b, a);
}
function simFixture(t: Tournament, f: Fixture) {
  const A = teamById(f.a), B = teamById(f.b);
  const i1 = simInnings(A, B, t.overs, null);
  const i2 = simInnings(B, A, t.overs, i1.score + 1);
  let win: string | null = i2.score > i1.score ? f.b : i2.score < i1.score ? f.a : null;
  if (!win && t.stage !== "group") win = Math.random() < 0.5 ? f.a : f.b;
  book(t, f, { runs: i1.score, wkts: i1.wkts, balls: i1.balls }, { runs: i2.score, wkts: i2.wkts, balls: i2.balls }, win);
}
const mine = (t: Tournament, f: Fixture) => f.a === t.user || f.b === t.user;
export function userFixture(t: Tournament): Fixture | null {
  if (t.stage === "group") return t.rounds[t.round]?.find((f) => mine(t, f) && !f.done) ?? null;
  if (t.stage === "semi") return t.semis.find((f) => mine(t, f) && !f.done) ?? null;
  if (t.stage === "final") return t.final && mine(t, t.final) && !t.final.done ? t.final : null;
  return null;
}
/** Simulate everything until the user has a match to play, or it is all over. */
function settle(t: Tournament): Tournament {
  for (let guard = 0; guard < 40; guard++) {
    if (t.stage === "done" || userFixture(t)) return t;
    if (t.stage === "group") {
      t.rounds[t.round].filter((f) => !f.done).forEach((f) => simFixture(t, f));
      t.round++;
      if (t.round >= t.rounds.length) {
        const s = t.groups.map((g) => sortRows(t, g).map((r) => r.id));
        t.semis = t.groups.length === 1 ? [{ a: s[0][0], b: s[0][3] }, { a: s[0][1], b: s[0][2] }] : [{ a: s[0][0], b: s[1][1] }, { a: s[1][0], b: s[0][1] }];
        t.stage = "semi";
        t.out = !t.semis.some((f) => mine(t, f));
      }
    } else if (t.stage === "semi") {
      t.semis.filter((f) => !f.done).forEach((f) => simFixture(t, f));
      const [x, y] = t.semis.map((f) => f.done!.win!);
      t.final = { a: x, b: y };
      if (x !== t.user && y !== t.user) t.out = true;
      t.stage = "final";
    } else {
      if (!t.final!.done) simFixture(t, t.final!);
      t.champion = t.final!.done!.win;
      t.stage = "done";
    }
  }
  return t;
}
export function recordUser(t0: Tournament, me: Score, them: Score, win: string | null): Tournament {
  const t: Tournament = structuredClone(t0);
  const f = userFixture(t);
  if (!f) return t;
  if (win === null && t.stage !== "group") win = f.a === t.user ? f.b : f.a;
  if (f.a === t.user) book(t, f, me, them, win);
  else book(t, f, them, me, win);
  return settle(t);
}

export interface Series { user: string; opp: string; length: number; overs: number; results: ("w" | "l" | "t")[]; venues: string[] }

export interface Challenge { id: string; title: string; story: string; user: string; opp: string; venue: string; overs: number; start: { score: number; wkts: number; balls: number; target: number }; }
export const CHALLENGES: Challenge[] = [
  { id: "c1", title: "Six to win", story: "Last ball of the night. One swing.", user: "ind", opp: "pak", venue: "melbourne", overs: 20, start: { score: 154, wkts: 6, balls: 119, target: 160 } },
  { id: "c2", title: "Eighteen off six", story: "World Cup semi. The set batter is gone.", user: "eng", opp: "aus", venue: "london", overs: 20, start: { score: 163, wkts: 7, balls: 114, target: 181 } },
  { id: "c3", title: "Remember the name", story: "Nineteen off the last over. Four in a row will do.", user: "win", opp: "eng", venue: "kolkata", overs: 20, start: { score: 137, wkts: 6, balls: 114, target: 156 } },
  { id: "c4", title: "Nine down", story: "One wicket left, 22 needed off two overs.", user: "nzl", opp: "sri", venue: "barbados", overs: 20, start: { score: 141, wkts: 9, balls: 108, target: 163 } },
  { id: "c5", title: "Powerplay raid", story: "Five overs, 75 to chase, no excuses.", user: "hyd", opp: "mum", venue: "mumbai", overs: 5, start: { score: 0, wkts: 0, balls: 0, target: 75 } },
  { id: "c6", title: "Spin to win", story: "Dust bowl. 38 needed off three.", user: "afg", opp: "ind", venue: "dubai", overs: 10, start: { score: 71, wkts: 5, balls: 42, target: 109 } },
  { id: "c7", title: "Fire at Perth", story: "Bouncers all evening. 45 off four overs.", user: "syt", opp: "per", venue: "perth", overs: 10, start: { score: 62, wkts: 4, balls: 36, target: 107 } },
  { id: "c8", title: "The impossible", story: "Thirty-six off six. You know what that means.", user: "ind", opp: "eng", venue: "bengaluru", overs: 20, start: { score: 180, wkts: 5, balls: 114, target: 216 } },
];
