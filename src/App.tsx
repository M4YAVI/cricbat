import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import Hud, { lockPointer } from "./components/Hud";
import { Challenges, Chase, Home, League, Locker, Quick, ResultScreen, SeriesScreen, SettingsScreen, Toss } from "./components/Menus";
import Stadium from "./components/Stadium";
import { audio } from "./game/audio";
import { engine } from "./game/engine";
import { useGame } from "./game/store";

function Loop() {
  const cam = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  useFrame((_, dt) => engine.update(dt, cam));
  return <primitive object={engine.root} />;
}

function useControls() {
  useEffect(() => {
    const live = () => { const s = useGame.getState(); return s.screen === "match" && !s.paused; };
    const move = (e: MouseEvent) => {
      if (!live()) return;
      if (document.pointerLockElement) {
        engine.look(e.movementX, e.movementY);
      } else {
        // Smooth fallback aiming even when pointer lock isn't active
        const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
        engine.aimPointer(nx, ny);
      }
    };
    const wheel = (e: WheelEvent) => {
      if (!live()) return;
      e.preventDefault();
      engine.wheel(e.deltaY, e.deltaMode);
    };
    const down = (e: MouseEvent) => {
      if (!live()) return;
      const st = useGame.getState();
      if (st.hud.scorecard) return;
      if ((e.target as HTMLElement | null)?.closest("button, input, a")) return;
      if (e.button === 0 || e.button === 1 || e.button === 2) {
        e.preventDefault();
        if (!document.pointerLockElement && st.match?.cfg.kind !== "bowl_nets") lockPointer();
        engine.mouseDown(e.button, e.shiftKey);
      }
    };
    const ctxMenu = (e: MouseEvent) => {
      if (live()) e.preventDefault();
    };
    const pause = () => { const s = useGame.getState(); if (s.screen === "match" && !s.paused) s.set({ paused: true }); };
    const key = (e: KeyboardEvent) => {
      if (e.code === "Escape" || e.code === "KeyP") {
        const s = useGame.getState();
        if (s.screen !== "match") return;
        if (s.paused) { if (e.code === "KeyP") { s.set({ paused: false }); lockPointer(); } } else { pause(); document.exitPointerLock?.(); }
        return;
      }
      if (!live()) return;
      if (["Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      if (!e.repeat) engine.key(e.code, true, e.shiftKey);
    };
    const up = (e: KeyboardEvent) => engine.key(e.code, false, false);
    let was = false;
    const lock = () => { const now = !!document.pointerLockElement; if (was && !now) pause(); was = now; };
    addEventListener("mousemove", move);
    addEventListener("wheel", wheel, { passive: false });
    addEventListener("mousedown", down);
    addEventListener("contextmenu", ctxMenu);
    addEventListener("keydown", key);
    addEventListener("keyup", up);
    addEventListener("blur", pause);
    document.addEventListener("pointerlockchange", lock);
    const off = useGame.subscribe((s, p) => { if (p.screen === "match" && s.screen !== "match" && document.pointerLockElement) { was = false; document.exitPointerLock(); } });
    return () => {
      removeEventListener("mousemove", move);
      removeEventListener("wheel", wheel);
      removeEventListener("mousedown", down);
      removeEventListener("contextmenu", ctxMenu);
      removeEventListener("keydown", key);
      removeEventListener("keyup", up);
      removeEventListener("blur", pause);
      document.removeEventListener("pointerlockchange", lock);
      off();
    };
  }, []);
}

const SCREENS = { home: Home, quick: Quick, series: SeriesScreen, league: League, challenges: Challenges, locker: Locker, settings: SettingsScreen, toss: Toss, chase: Chase, result: ResultScreen, match: Hud };

export default function App() {
  const screen = useGame((s) => s.screen), paused = useGame((s) => s.paused);
  const scorecard = useGame((s) => s.hud.scorecard);
  const bowlMode = useGame((s) => s.match?.cfg.kind === "bowl_nets");
  const [fonts, setFonts] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  useControls();
  useEffect(() => {
    const s = useGame.getState().settings;
    audio.volume(s.volume, s.crowd);
    const go = () => { engine.paintBoard(); setFonts(true); };
    Promise.race([Promise.all(["600", "700", "800"].map((w) => document.fonts.load(`${w} 40px 'Saira Extra Condensed'`))), new Promise((r) => setTimeout(r, 1500))]).then(go, go);
  }, []);
  const S = SCREENS[screen];
  const cursor = screen === "match" && !paused && !scorecard ? (bowlMode ? "crosshair" : "none") : undefined;
  return (
    <div ref={stage} id="stage" className="fixed inset-0" style={{ cursor }}>
      {fonts && (
        <>
          <Canvas shadows="percentage" dpr={[1, 1.75]} camera={{ fov: 44, near: 0.04, far: 900 }} gl={{ antialias: true, powerPreference: "high-performance", toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}>
            <Stadium />
            <Loop />
          </Canvas>
          <S />
        </>
      )}
    </div>
  );
}
