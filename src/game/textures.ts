import * as THREE from "three";
import type { BatSpec, Kit, Venue } from "../data/teams";

const FONT = "'Saira Extra Condensed', 'Arial Narrow', sans-serif";
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}
export function tex(c: HTMLCanvasElement, aniso = 8) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
/** deterministic noise so grounds look the same every visit */
let seed = 7;
const rr = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function paintPattern(g: CanvasRenderingContext2D, k: Kit, W: number, H: number) {
  g.fillStyle = k.base;
  g.fillRect(0, 0, W, H);
  const A = k.alt, T = k.trim;
  // drawn twice: once around the chest (x=0 seam) and once around the back (x=W/2)
  const each = (f: (cx: number) => void) => [0, W / 2, W].forEach(f);
  switch (k.pattern) {
    case "sash":
      each((cx) => {
        g.save(); g.beginPath(); g.rect(cx - W / 4, 0, W / 2, H); g.clip();
        g.fillStyle = A; g.beginPath(); g.moveTo(cx - 125, 0); g.lineTo(cx - 70, 0); g.lineTo(cx + 128, H); g.lineTo(cx + 62, H); g.fill();
        g.fillStyle = T; g.beginPath(); g.moveTo(cx - 66, 0); g.lineTo(cx - 58, 0); g.lineTo(cx + 142, H); g.lineTo(cx + 133, H); g.fill();
        g.restore();
      });
      break;
    case "hoops":
      g.fillStyle = A;
      for (let y = 40; y < H; y += 52) g.fillRect(0, y, W, 24);
      g.fillStyle = T;
      for (let y = 66; y < H; y += 52) g.fillRect(0, y, W, 3);
      break;
    case "pins":
      g.fillStyle = A;
      for (let x = 6; x < W; x += 16) g.fillRect(x, 0, k.trim === k.alt ? 2 : 5, H);
      break;
    case "halves":
      g.fillStyle = A;
      g.fillRect(0, 0, W / 4, H); g.fillRect(W / 2, 0, W / 4, H);
      g.fillStyle = T; [0, W / 4, W / 2, (3 * W) / 4].forEach((x) => g.fillRect(x - 2, 0, 4, H));
      break;
    case "chevron":
      each((cx) => {
        [0, 34].forEach((o, i) => { g.strokeStyle = i ? T : A; g.lineWidth = i ? 7 : 26; g.beginPath(); g.moveTo(cx - 128, 70 + o); g.lineTo(cx, 140 + o); g.lineTo(cx + 128, 70 + o); g.stroke(); });
      });
      break;
    case "fade": {
      const gr = g.createLinearGradient(0, H * 0.3, 0, H);
      gr.addColorStop(0, k.base); gr.addColorStop(1, A);
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.globalAlpha = 0.35; g.fillStyle = A;
      for (let i = 0; i < 130; i++) { const y = H * 0.25 + rr() * H * 0.6; g.fillRect(rr() * W, y, 3, 14 + rr() * 40); }
      g.globalAlpha = 1;
      break;
    }
    case "rays":
      each((cx) => {
        g.save(); g.beginPath(); g.rect(cx - W / 4, 0, W / 2, H); g.clip(); g.fillStyle = A;
        for (let i = 0; i < 9; i++) { const a = Math.PI * (0.04 + i * 0.115), b = a + 0.17; g.beginPath(); g.moveTo(cx, -10); g.lineTo(cx + Math.cos(a) * 420, Math.sin(a) * 420); g.lineTo(cx + Math.cos(b) * 420, Math.sin(b) * 420); g.fill(); }
        g.restore();
      });
      break;
    case "shoulders":
      g.fillStyle = A; g.fillRect(0, 0, W, 52);
      g.fillStyle = T; g.fillRect(0, 52, W, 7);
      each((cx) => { [W / 4 - 26, -W / 4 + 14].forEach((o) => { g.fillStyle = T; g.fillRect(cx + o, 59, 12, H); }); });
      break;
    case "bolt":
      each((cx) => {
        g.fillStyle = A; g.beginPath();
        g.moveTo(cx + 116, 0); g.lineTo(cx + 34, 0); g.lineTo(cx + 4, 118); g.lineTo(cx + 44, 112); g.lineTo(cx - 60, H); g.lineTo(cx - 24, H); g.lineTo(cx + 96, 84); g.lineTo(cx + 56, 90); g.fill();
      });
      break;
  }
  // hem and side seams
  g.fillStyle = T;
  g.fillRect(0, H - 9, W, 9);
  g.globalAlpha = 0.13; g.fillStyle = "#000";
  g.fillRect(W / 4 - 4, 0, 8, H); g.fillRect((3 * W) / 4 - 4, 0, 8, H);
  g.globalAlpha = 1;
}

export function jerseyTexture(k: Kit, name: string, num: number, short: string) {
  const [c, g] = canvas(512, 256);
  paintPattern(g, k, 512, 256);
  g.textAlign = "center";
  g.lineJoin = "round";
  const put = (s: string, x: number, y: number, size: number, max: number) => {
    g.font = `800 ${size}px ${FONT}`;
    g.lineWidth = size * 0.11;
    g.strokeStyle = k.pattern === "plain" ? k.base : k.alt;
    g.strokeText(s, x, y, max);
    g.fillStyle = k.text;
    g.fillText(s, x, y, max);
  };
  put(name.replace(/^\w\. /, "").toUpperCase(), 256, 74, 36, 130);
  put(String(num), 256, 186, 122, 120);
  [0, 512].forEach((x) => { put(short, x, 122, 46, 100); });
  put(String(num), 46, 76, 24, 40);
  return tex(c, 4);
}
/** Flat swatch for menus */
export function kitSwatch(k: Kit, num = 7): string {
  const [c, g] = canvas(512, 256);
  paintPattern(g, k, 512, 256);
  const [d, h] = canvas(160, 160);
  // body panel from the back, plus sleeves, cut to a shirt outline
  h.beginPath();
  [[50, 10], [66, 18], [94, 18], [110, 10], [152, 40], [134, 72], [118, 62], [118, 152], [42, 152], [42, 62], [26, 72], [8, 40]].forEach(([x, y], i) => (i ? h.lineTo(x, y) : h.moveTo(x, y)));
  h.closePath();
  h.save();
  h.clip();
  h.drawImage(c, 144, 0, 224, 256, 36, 8, 88, 148);
  h.fillStyle = k.pattern === "halves" ? k.alt : k.base;
  h.beginPath(); h.moveTo(50, 10); h.lineTo(8, 40); h.lineTo(26, 72); h.lineTo(42, 62); h.fill();
  h.fillStyle = k.base;
  h.beginPath(); h.moveTo(110, 10); h.lineTo(152, 40); h.lineTo(134, 72); h.lineTo(118, 62); h.fill();
  h.strokeStyle = k.trim; h.lineWidth = 6;
  h.beginPath(); h.moveTo(6, 40); h.lineTo(26, 74); h.moveTo(154, 40); h.lineTo(134, 74); h.stroke();
  h.restore();
  h.textAlign = "center";
  h.font = `800 62px ${FONT}`;
  h.lineWidth = 7; h.lineJoin = "round"; h.strokeStyle = k.alt;
  h.strokeText(String(num), 80, 108); h.fillStyle = k.text; h.fillText(String(num), 80, 108);
  return d.toDataURL();
}

export function outfieldTexture(v: Venue) {
  seed = 11;
  const S = 1024;
  const [c, g] = canvas(S, S);
  const lush = v.time === "overcast" ? ["#4c8a3a", "#417b33"] : v.id === "perth" || v.id === "dubai" ? ["#6f9a45", "#628c3c"] : ["#5a9a3f", "#4b8936"];
  const n = 26;
  for (let i = 0; i < n; i++) { g.fillStyle = lush[i % 2]; g.fillRect((i * S) / n, 0, S / n + 1, S); }
  if (v.tiers === 2) { g.globalAlpha = 0.33; for (let i = 0; i < n; i++) { g.fillStyle = lush[i % 2]; g.fillRect(0, (i * S) / n, S, S / n + 1); } g.globalAlpha = 1; }
  for (let i = 0; i < 26000; i++) { g.fillStyle = rr() > 0.5 ? "rgba(255,255,190,0.045)" : "rgba(0,30,0,0.07)"; g.fillRect(rr() * S, rr() * S, 2, 2 + rr() * 3); }
  return tex(c, 16);
}
/** tiling fine grain that keeps grass and turf crisp near the camera */
export function grainTexture(light: string, dark: string, density: number) {
  seed = 5;
  const [c, g] = canvas(256, 256);
  g.fillStyle = "#808080"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < density; i++) { g.strokeStyle = rr() > 0.5 ? light : dark; const x = rr() * 256, y = rr() * 256; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rr() * 4 - 2, y - 3 - rr() * 6); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Pitch covers 4m x 24m, centred on the square */
export function pitchTexture(v: Venue) {
  seed = 23;
  const W = 512, H = 3072, px = W / 4, L = 24;
  const [c, g] = canvas(W, H);
  const dry = v.turn > 1.1 ? "#c9a878" : v.time === "overcast" ? "#b9ae7c" : v.bounce > 1.15 ? "#cdb98d" : "#c8b286";
  g.fillStyle = dry; g.fillRect(0, 0, W, H);
  // soft grass bleed at the sides
  [0, 1].forEach((s) => { const gr = g.createLinearGradient(s ? W : 0, 0, s ? W - 110 : 110, 0); gr.addColorStop(0, "rgba(82,140,58,1)"); gr.addColorStop(0.45, "rgba(110,150,75,0.55)"); gr.addColorStop(1, "rgba(120,150,80,0)"); g.fillStyle = gr; g.fillRect(s ? W - 110 : 0, 0, 110, H); });
  for (let i = 0; i < 15000; i++) { g.fillStyle = rr() > 0.45 ? "rgba(90,62,28,0.08)" : "rgba(255,246,210,0.1)"; g.fillRect(rr() * W, rr() * H, 1 + rr() * 3, 2 + rr() * 9); }
  for (let i = 0; i < (v.turn > 1.1 ? 130 : 55); i++) { let x = 80 + rr() * (W - 160), y = rr() * H; g.strokeStyle = "rgba(70,44,18,0.34)"; g.lineWidth = 0.8 + rr(); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rr() * 22 - 11; y += rr() * 22 - 11; g.lineTo(x, y); } g.stroke(); }
  // rough and footmarks
  for (let i = 0; i < 150; i++) { const e = rr() > 0.5; const y = (e ? 0.17 : 0.83) * H + (rr() - 0.5) * 300; g.fillStyle = "rgba(94,60,28,0.1)"; g.beginPath(); g.ellipse(W / 2 + (rr() - 0.5) * 230, y, 6 + rr() * 18, 10 + rr() * 22, rr() * 3, 0, 7); g.fill(); }
  const Y = (z: number) => ((z + 10.06 + L / 2) / L) * H; // world z -> row
  g.fillStyle = "#fbfaf2";
  const line = (x0: number, z0: number, x1: number, z1: number) => { const w = 0.05 * px; g.fillRect(W / 2 + Math.min(x0, x1) * px - (x0 === x1 ? w / 2 : 0), Y(Math.min(z0, z1)) - (z0 === z1 ? (0.05 * H) / L / 2 : 0), x0 === x1 ? w : Math.abs(x1 - x0) * px, z0 === z1 ? (0.05 * H) / L : (Math.abs(z1 - z0) * H) / L); };
  for (const [s, d] of [[0, -1], [-20.12, 1]]) {
    line(-1.83, s + d * 1.22, 1.83, s + d * 1.22);
    line(-1.32, s, 1.32, s);
    line(-1.32, s - d * 1.2, -1.32, s + d * 1.22);
    line(1.32, s - d * 1.2, 1.32, s + d * 1.22);
    line(-0.89, s + d * 0.9, -0.89, s + d * 1.22);
    line(0.89, s + d * 0.9, 0.89, s + d * 1.22);
  }
  return tex(c, 16);
}

const ADS: [string, string, string][] = [["CHAI & CO.", "#b3202c", "#fff3da"], ["SCROLL TO SLOG", "#f2b632", "#1a1a16"], ["WILLOWWORKS", "#f3f0e4", "#1f4a35"], ["DOOSRA MOTORS", "#17458f", "#ffffff"], ["GULLY BANK", "#0f6b4a", "#ffe9a8"], ["LONG-ON AIRWAYS", "#ffffff", "#c4302b"], ["SILLY POINT TYRES", "#1c1c1f", "#f2b632"], ["NIGHTWATCHMAN COFFEE", "#5b2f1b", "#ffdca8"]];
export function adTexture() {
  const [c, g] = canvas(4096, 96);
  const w = 4096 / ADS.length;
  ADS.forEach(([t, bg, fg], i) => { g.fillStyle = bg; g.fillRect(i * w, 0, w, 96); g.fillStyle = fg; g.font = `800 76px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(t, (i + 0.5) * w, 53, w - 40); });
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

export function batTexture(b: BatSpec) {
  seed = 41;
  const [c, g] = canvas(128, 512);
  g.fillStyle = b.wood; g.fillRect(0, 0, 128, 512);
  for (let i = 0; i < 9; i++) { g.strokeStyle = "rgba(80,40,10,0.28)"; g.lineWidth = 1.4; const x = 8 + i * 14; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 5, 170, x - 5, 340, x + 2, 512); g.stroke(); }
  for (let i = 0; i < 300; i++) { g.fillStyle = "rgba(90,50,15,0.12)"; g.fillRect(rr() * 128, rr() * 512, 1, 8 + rr() * 24); }
  g.fillStyle = b.sticker; g.beginPath(); g.moveTo(0, 26); g.lineTo(128, 0); g.lineTo(128, 214); g.lineTo(0, 250); g.fill();
  g.fillStyle = b.accent; g.beginPath(); g.moveTo(0, 262); g.lineTo(128, 226); g.lineTo(128, 238); g.lineTo(0, 276); g.fill();
  g.save(); g.translate(64, 126); g.rotate(-Math.PI / 2); g.fillStyle = b.accent; g.font = `800 58px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(b.name.toUpperCase(), 0, 4, 190); g.restore();
  g.fillStyle = "rgba(150,30,30,0.35)"; [[60, 380], [78, 402], [50, 420]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); });
  return tex(c, 8);
}

export function discTexture(inner = "rgba(0,0,0,0.55)") {
  const [c, g] = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, inner); gr.addColorStop(1, inner.replace(/[\d.]+\)$/, "0)"));
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return tex(c, 1);
}

export interface BoardInfo { bat: string; score: string; overs: string; line: string; p1: string; p2: string; flash: string | null; base: string; text: string }
export function drawBoard(c: HTMLCanvasElement, i: BoardInfo) {
  const g = c.getContext("2d")!;
  const W = c.width, H = c.height;
  g.textBaseline = "middle";
  if (i.flash) {
    g.fillStyle = i.base; g.fillRect(0, 0, W, H);
    g.fillStyle = i.text; g.textAlign = "center"; g.font = `800 ${H * 0.72}px ${FONT}`; g.fillText(i.flash, W / 2, H * 0.55, W * 0.92);
    return;
  }
  g.fillStyle = "#0d1a14"; g.fillRect(0, 0, W, H);
  g.fillStyle = i.base; g.fillRect(0, 0, W, H * 0.09);
  g.textAlign = "left"; g.fillStyle = "#f3f0e4";
  g.font = `700 ${H * 0.2}px ${FONT}`; g.fillText(i.bat, W * 0.05, H * 0.26);
  g.font = `800 ${H * 0.36}px ${FONT}`; g.fillText(i.score, W * 0.05, H * 0.53);
  g.textAlign = "right"; g.fillStyle = "#f2b632"; g.font = `700 ${H * 0.2}px ${FONT}`; g.fillText(i.overs, W * 0.95, H * 0.28);
  g.fillStyle = "#cfd6cc"; g.font = `600 ${H * 0.12}px ${FONT}`; g.fillText(i.p1, W * 0.95, H * 0.48); g.fillText(i.p2, W * 0.95, H * 0.63);
  g.textAlign = "left"; g.fillStyle = "#f2b632"; g.font = `700 ${H * 0.14}px ${FONT}`; g.fillText(i.line, W * 0.05, H * 0.86, W * 0.9);
}
