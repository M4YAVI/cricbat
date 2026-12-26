import { create } from "zustand";
import { persist } from "zustand/middleware";
import { BATS, teamById, venueById } from "../data/teams";
import { applyBall, createMatch, maxWkts, nextOver, REALISM, recordUser, simInnings, type BallEvent, type Match, type MatchConfig, type Series, type SimInnings, type Tournament } from "./match";

export type Screen = "home" | "quick" | "series" | "league" | "challenges" | "locker" | "settings" | "toss" | "chase" | "match" | "result";

export interface Settings {
  sens: number;
  pitchMarker: boolean;
  invertScroll: boolean;
  autoRun: boolean;
  lookAssist: boolean;
  volume: number;
  crowd: number;
  voice: boolean;
  shadows: boolean;
  fov: number;
  pace: number; // 1 = true speed
  softAim: boolean;
  footAssist: boolean;
  aimArrow: boolean;
  camMode: "first" | "broadcast";
}
export interface BowlHud {
  style: "fast" | "off" | "leg";
  variation: string;
  variations: string[];
  phase: "aim" | "meter" | "flight";
  meter: number; // 0..1
  lengthLabel: string;
}
export interface Career { matches: number; wins: number; runs: number; balls: number; fours: number; sixes: number; fifties: number; hundreds: number; best: number; longest: number; perfects: number; titles: string[] }
export interface Call { id: number; title: string; sub?: string; tone: "six" | "four" | "out" | "info" }
export interface Hud {
  phase: string;
  call: Call | null;
  line: string;
  timing: { v: number; q: string; name: string; id: number; u: number; h: number; exit: number } | null;
  speed: { kph: number; name: string; move?: string; length?: string } | null;
  aim: string;
  foot: "Front foot" | "Back foot" | "Balanced";
  fieldPlan: string;
  heat: number;
  zone: number;
  review: number; // seconds left to review, 0 = closed
  drs: { pitch: string; impact: string; hit: string; step: number; verdict: string } | null;
  overCard: { over: number; runs: number; bowler: string; fig: string } | null;
  newBat: string | null;
  running: number;
  locked: boolean;
  ducking: boolean;
  scorecard: boolean;
  bowlHud: BowlHud | null;
}
export interface Result { won: boolean | null; title: string; detail: string; opp: { runs: number; wkts: number; balls: number } | null; unlocked: string[] }

const hud0: Hud = {
  phase: "idle",
  call: null,
  line: "",
  timing: null,
  speed: null,
  aim: "Straight",
  foot: "Balanced",
  fieldPlan: "Attacking New Ball",
  heat: 0,
  zone: 0,
  review: 0,
  drs: null,
  overCard: null,
  newBat: null,
  running: 0,
  locked: false,
  ducking: false,
  scorecard: false,
  bowlHud: null,
};

const defaultSettings: Settings = {
  sens: 1,
  pitchMarker: true,
  invertScroll: false,
  autoRun: true,
  lookAssist: true,
  volume: 0.85,
  crowd: 0.7,
  voice: false,
  shadows: true,
  fov: 68,
  pace: 0.78,
  softAim: true,
  footAssist: true,
  aimArrow: true,
  camMode: "first",
};

interface Store {
  screen: Screen;
  settings: Settings;
  career: Career;
  bat: string;
  done: string[];
  tournament: Tournament | null;
  series: Series | null;
  setup: MatchConfig | null;
  match: Match | null;
  paused: boolean;
  hud: Hud;
  result: Result | null;
  heroTeam: string;
  heroVenue: string;
  last: { overs: number; user: string; opp: string };
  go: (s: Screen) => void;
  set: (p: Partial<Store>) => void;
  setSettings: (p: Partial<Settings>) => void;
  setHud: (p: Partial<Hud>) => void;
  /** open a match: goes to the toss, or straight in for scenarios */
  open: (cfg: MatchConfig) => void;
  begin: (batFirst: boolean) => void;
  ball: (e: BallEvent) => { overDone: boolean; m: Match };
  advanceOver: () => void;
  inningsOver: () => void;
  finish: (opp: SimInnings | null) => void;
  leave: () => void;
}

const career0: Career = { matches: 0, wins: 0, runs: 0, balls: 0, fours: 0, sixes: 0, fifties: 0, hundreds: 0, best: 0, longest: 0, perfects: 0, titles: [] };
export const unlocked = (c: Career) => BATS.filter((b) => c[b.need.stat] >= b.need.n).map((b) => b.id);

export const useGame = create<Store>()(
  persist(
    (set, get) => ({
      screen: "home",
      settings: defaultSettings,
      career: career0,
      bat: "academy",
      done: [],
      tournament: null,
      series: null,
      setup: null,
      match: null,
      paused: false,
      hud: hud0,
      result: null,
      heroTeam: "ind",
      heroVenue: "mumbai",
      last: { overs: 5, user: "ind", opp: "aus" },
      go: (screen) => set({ screen }),
      set: (p) => set(p),
      setSettings: (p) => set({ settings: { ...get().settings, ...p } }),
      setHud: (p) => set({ hud: { ...get().hud, ...p } }),
      open: (cfg) => {
        const direct = cfg.kind === "challenge" || cfg.kind === "nets" || cfg.kind === "bowl_nets" || cfg.kind === "super";
        set({ setup: cfg, heroTeam: cfg.user, heroVenue: cfg.venue, result: null });
        if (direct) get().begin(false);
        else set({ screen: "toss" });
      },
      begin: (batFirst) => {
        const cfg = get().setup!;
        let target: number | null = null;
        let opp: SimInnings | null = null;
        if (!batFirst && cfg.kind !== "nets" && cfg.kind !== "bowl_nets" && !cfg.start) {
          opp = simInnings(teamById(cfg.opp), teamById(cfg.user), cfg.overs, null, REALISM.opp, cfg.maxWkts ?? 10);
          target = opp.score + 1;
        }
        set({ match: createMatch(cfg, target, opp), hud: { ...hud0, heat: 0 }, paused: false, screen: "match", result: null });
      },
      ball: (e) => {
        const prevM = get().match!;
        const r = applyBall(prevM, e);
        const c = { ...get().career };
        if (prevM.cfg.kind !== "nets" && prevM.cfg.kind !== "bowl_nets") {
          c.runs += e.runs;
          if (!e.wide) c.balls++;
          if (e.boundary === 4) c.fours++;
          if (e.boundary === 6) c.sixes++;
        }
        set({ match: r.m, career: c });
        return { overDone: r.overDone, m: r.m };
      },
      advanceOver: () => set({ match: nextOver(get().match!) }),
      inningsOver: () => {
        const m = get().match!;
        if (m.target !== null) get().finish(null);
        else {
          const opp = simInnings(teamById(m.cfg.opp), teamById(m.cfg.user), m.cfg.overs, m.score + 1, REALISM.opp, maxWkts(m));
          set({ match: { ...m, oppInnings: opp }, screen: "chase" });
        }
      },
      finish: (opp) => {
        const st = get();
        const m = st.match!;
        const o = opp ?? m.oppInnings;
        const U = teamById(m.cfg.user), O = teamById(m.cfg.opp);
        const left = m.cfg.overs * 6 - m.balls;
        let won: boolean | null;
        let title: string;
        if (m.target !== null) {
          won = m.score >= m.target ? true : m.score === m.target - 1 ? null : false;
          const w = maxWkts(m) - m.wkts;
          title = won ? `${U.name} win by ${w} wicket${w === 1 ? "" : "s"}` : won === null ? "Match tied" : `${O.name} win by ${m.target - 1 - m.score} run${m.target - 1 - m.score === 1 ? "" : "s"}`;
          if (won && left > 0) title += `, ${left} ball${left === 1 ? "" : "s"} left`;
        } else {
          won = o!.score > m.score ? false : o!.score === m.score ? null : true;
          title = won ? `${U.name} win by ${m.score - o!.score} run${m.score - o!.score === 1 ? "" : "s"}` : won === null ? "Match tied" : `${O.name} win by ${maxWkts(m) - o!.wkts} wicket${maxWkts(m) - o!.wkts === 1 ? "" : "s"}`;
        }
        const before = unlocked(st.career);
        const c = { ...st.career, titles: [...st.career.titles] };
        c.matches++;
        if (won) c.wins++;
        for (const b of m.bat) { c.best = Math.max(c.best, b.runs); if (b.runs >= 100) c.hundreds++; else if (b.runs >= 50) c.fifties++; }
        const patch: Partial<Store> = {};
        let detail = `${U.short} ${m.score}/${m.wkts}  ·  ${O.short} ${m.target !== null ? (o ? `${o.score}/${o.wkts}` : m.target - 1) : `${o!.score}/${o!.wkts}`}`;
        if (m.cfg.kind === "challenge" && won && !st.done.includes(m.cfg.challengeId!)) patch.done = [...st.done, m.cfg.challengeId!];
        const kind = m.cfg.kind === "super" ? m.cfg.parent : m.cfg.kind;
        const settled = won !== null || (kind === "league" && st.tournament?.stage === "group") || m.cfg.kind === "super";
        if (kind === "series" && st.series && settled) patch.series = { ...st.series, results: [...st.series.results, won ? "w" : won === null ? "t" : "l"] };
        if (kind === "league" && st.tournament && settled) {
          const regular = m.cfg.kind !== "super";
          const them = regular ? { runs: o?.score ?? 0, wkts: o?.wkts ?? 0, balls: o?.balls ?? 1 } : { runs: m.target! - 1, wkts: 0, balls: 6 };
          const t = recordUser(st.tournament, { runs: m.score, wkts: m.wkts, balls: Math.max(1, m.balls) }, them, won === null ? null : won ? m.cfg.user : m.cfg.opp);
          patch.tournament = t;
          if (t.stage === "done" && t.champion === t.user) { c.titles.push(`${t.comp}:${t.overs}`); detail += "  ·  Champions!"; }
        }
        const now = unlocked(c).filter((b) => !before.includes(b));
        const runsIn = m.bat.reduce((a, b) => a + b.runs, 0), sixIn = m.bat.reduce((a, b) => a + b.sixes, 0);
        for (const b of BATS) {
          if (b.need.stat === "runs" && b.need.n > 0 && c.runs >= b.need.n && c.runs - runsIn < b.need.n) now.push(b.id);
          if (b.need.stat === "sixes" && c.sixes >= b.need.n && c.sixes - sixIn < b.need.n) now.push(b.id);
        }
        set({ ...patch, career: c, screen: "result", result: { won, title, detail, opp: o ? { runs: o.score, wkts: o.wkts, balls: o.balls } : null, unlocked: [...new Set(now)] } });
      },
      leave: () => {
        const k = get().match?.cfg;
        const kind = k?.kind === "super" ? k.parent : k?.kind;
        set({ match: null, result: null, paused: false, screen: kind === "league" ? "league" : kind === "series" ? "series" : kind === "challenge" ? "challenges" : "home" });
      },
    }),
    {
      name: "middle-it-v3",
      version: 2,
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as Partial<Pick<Store, "settings" | "career" | "bat" | "done" | "tournament" | "series" | "last" | "heroTeam">>;
        const settings: Settings =
          version < 2
            ? { ...defaultSettings, ...(p.settings ?? {}), pitchMarker: true, pace: 0.78 }
            : { ...defaultSettings, ...(p.settings ?? {}) };
        return {
          settings,
          career: p.career ?? career0,
          bat: p.bat ?? "academy",
          done: p.done ?? [],
          tournament: p.tournament ?? null,
          series: p.series ?? null,
          last: p.last ?? { overs: 5, user: "ind", opp: "aus" },
          heroTeam: p.heroTeam ?? "ind",
        };
      },
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Store>;
        return {
          ...current,
          ...p,
          // saves from before the bat was in view used a narrower lens
          settings: { ...defaultSettings, ...(p.settings ?? {}), ...(p.settings && p.settings.pace === undefined ? { fov: Math.max(68, p.settings.fov ?? 68) } : {}) },
        };
      },
      partialize: (s) => ({ settings: s.settings, career: s.career, bat: s.bat, done: s.done, tournament: s.tournament, series: s.series, last: s.last, heroTeam: s.heroTeam }),
    },
  ),
);
export const venueNow = () => venueById(useGame.getState().heroVenue);
