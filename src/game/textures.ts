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
  // subtle athletic fabric micro-weave
  g.fillStyle = "rgba(255,255,255,0.03)";
  for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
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
  // athletic mesh side panels, collar piping, and hem trim
  g.fillStyle = T;
  g.fillRect(0, H - 10, W, 10);
  g.fillRect(0, 0, W, 8);
  g.globalAlpha = 0.22; g.fillStyle = "#000";
  g.fillRect(W / 4 - 12, 30, 24, H - 40); g.fillRect((3 * W) / 4 - 12, 30, 24, H - 40);
  g.globalAlpha = 0.35; g.fillStyle = T;
  g.fillRect(W / 4 - 2, 30, 4, H - 40); g.fillRect((3 * W) / 4 - 2, 30, 4, H - 40);
  g.globalAlpha = 1;
}

export function jerseyTexture(k: Kit, name: string, num: number, short: string) {
  const [c, g] = canvas(512, 256);
  paintPattern(g, k, 512, 256);
  // subtle front chest placket & team crest badge
  [0, 512].forEach((cx) => {
    g.fillStyle = k.trim;
    g.fillRect(cx - 5, 0, 10, 44);
    g.fillStyle = k.alt;
    g.fillRect(cx - 3, 0, 6, 40);
  });
  // small left-chest crest shield
  g.fillStyle = k.trim;
  g.beginPath(); g.arc(46, 54, 14, 0, Math.PI * 2); g.fill();
  g.fillStyle = k.alt;
  g.beginPath(); g.arc(46, 54, 10, 0, Math.PI * 2); g.fill();

  g.textAlign = "center";
  g.lineJoin = "round";
  const put = (s: string, x: number, y: number, size: number, max: number) => {
    g.font = `800 ${size}px ${FONT}`;
    g.lineWidth = size * 0.12;
    g.strokeStyle = k.pattern === "plain" ? k.base : k.alt;
    g.strokeText(s, x, y, max);
    g.fillStyle = k.text;
    g.fillText(s, x, y, max);
  };
  put(name.replace(/^\w\. /, "").toUpperCase(), 256, 72, 38, 142);
  put(String(num), 256, 188, 126, 128);
  [0, 512].forEach((x) => { put(short, x, 122, 48, 104); });
  put(String(num), 46, 86, 22, 36);
  return tex(c, 8);
}

/** Realistic stitched leather cricket ball texture (white limited-overs Kookaburra style) */
export function ballTexture(white = true) {
  const [c, g] = canvas(512, 256);
  // Leather base with subtle shiny side vs scuffed side
  const gr = g.createLinearGradient(0, 0, 0, 256);
  if (white) {
    gr.addColorStop(0, "#fbfaf5");
    gr.addColorStop(0.47, "#f0efe7");
    gr.addColorStop(0.53, "#e8e6dc");
    gr.addColorStop(1, "#f7f6ef");
  } else {
    gr.addColorStop(0, "#a81822");
    gr.addColorStop(0.47, "#8a111a");
    gr.addColorStop(0.53, "#780e16");
    gr.addColorStop(1, "#9a151f");
  }
  g.fillStyle = gr;
  g.fillRect(0, 0, 512, 256);

  // Subtle leather grain
  seed = 77;
  for (let i = 0; i < 3500; i++) {
    g.fillStyle = rr() > 0.5 ? "rgba(0,0,0,0.035)" : "rgba(255,255,255,0.05)";
    g.fillRect(rr() * 512, rr() * 256, 2, 2);
  }

  // Primary stitched equator seam (groove + 4 rows of crisp angled stitches)
  g.fillStyle = white ? "#cfd4cb" : "#4b090e";
  g.fillRect(0, 122, 512, 12);
  g.fillStyle = white ? "#1c7a4c" : "#f4eedc";
  for (let x = 2; x < 512; x += 8) {
    // inner double stitch
    g.fillRect(x, 124, 4, 2);
    g.fillRect(x + 3, 130, 4, 2);
    // outer double stitch
    g.fillRect(x + 1, 118, 4, 2);
    g.fillRect(x + 2, 136, 4, 2);
  }

  // Quarter-seam subtle emboss
  g.strokeStyle = white ? "rgba(160,165,155,0.28)" : "rgba(40,4,8,0.35)";
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(384, 0); g.lineTo(384, 256); g.stroke();

  const t = tex(c, 8);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

let cachedFabricBump: THREE.CanvasTexture | null = null;
/** Shared micro-mesh athletic fabric bump map for realistic jersey & trouser shading */
export function fabricBumpTexture() {
  if (cachedFabricBump) return cachedFabricBump;
  const [c, g] = canvas(128, 128);
  g.fillStyle = "#808080";
  g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    for (let x = 0; x < 128; x += 4) {
      const alt = ((x + y) / 4) % 2 === 0;
      g.fillStyle = alt ? "#969696" : "#6c6c6c";
      g.fillRect(x, y, 2, 2);
      g.fillStyle = alt ? "#747474" : "#8c8c8c";
      g.fillRect(x + 2, y + 2, 2, 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 8);
  cachedFabricBump = t;
  return t;
}

let cachedLeatherBump: THREE.CanvasTexture | null = null;
/** Shared pebble-grain leather bump map for pro pads, gloves, boots, and ball */
export function leatherBumpTexture() {
  if (cachedLeatherBump) return cachedLeatherBump;
  seed = 109;
  const [c, g] = canvas(128, 128);
  g.fillStyle = "#808080";
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1600; i++) {
    const shade = Math.floor(105 + rr() * 46);
    g.fillStyle = `rgb(${shade},${shade},${shade})`;
    g.beginPath();
    g.arc(rr() * 128, rr() * 128, 1 + rr() * 1.4, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  cachedLeatherBump = t;
  return t;
}

/** Realistic athletic face texture wrapped on SphereGeometry (face centered at U=0.25 -> +Z after rotateY(-PI/2)) */
export function faceTexture(skin: string, hair: string, hasBeard: boolean) {
  const [c, g] = canvas(512, 256);
  // Base warm skin fill
  g.fillStyle = skin;
  g.fillRect(0, 0, 512, 256);

  // Subtle facial subsurface warmth around cheeks & nose, cooler shadow under jaw/brow
  const cx = 256; // Center of face (+Z on sphere with UV seam at -Z)
  const cheekG = g.createRadialGradient(cx, 138, 12, cx, 138, 96);
  cheekG.addColorStop(0, "rgba(220, 95, 75, 0.14)");
  cheekG.addColorStop(1, "rgba(0, 0, 0, 0)");
  g.fillStyle = cheekG;
  g.fillRect(0, 0, 512, 256);

  // Hairline & back/sides athletic fade
  g.fillStyle = hair;
  g.fillRect(0, 0, 512, 68);
  // Natural forehead hairline curve
  g.fillStyle = skin;
  g.beginPath();
  g.ellipse(cx, 84, 72, 34, 0, 0, Math.PI * 2);
  g.fill();
  // Sideburns & short fade down sides/back of head
  g.fillStyle = hair;
  g.globalAlpha = 0.85;
  g.fillRect(0, 58, 160, 88);
  g.fillRect(352, 58, 160, 88);
  g.fillRect(160, 62, 18, 52);
  g.fillRect(334, 62, 18, 52);
  g.globalAlpha = 1;

  // Orbital eye socket subtle shading
  for (const s of [-1, 1]) {
    const ex = cx + s * 32;
    const ey = 122;
    const sock = g.createRadialGradient(ex, ey, 4, ex, ey, 22);
    sock.addColorStop(0, "rgba(40, 20, 12, 0.24)");
    sock.addColorStop(1, "rgba(40, 20, 12, 0)");
    g.fillStyle = sock;
    g.beginPath(); g.arc(ex, ey, 22, 0, Math.PI * 2); g.fill();

    // Sculpted eyebrow
    g.strokeStyle = hair;
    g.lineWidth = 4.5;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(ex - s * 15, ey - 14);
    g.quadraticCurveTo(ex, ey - 19, ex + s * 16, ey - 12);
    g.stroke();

    // Almond eye (sclera + dark iris + pupil + bright specular catchlight!)
    g.fillStyle = "#f2efe8";
    g.beginPath();
    g.ellipse(ex, ey, 11.5, 5.5, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#2b1c12";
    g.beginPath();
    g.arc(ex, ey, 4.8, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#0b0908";
    g.beginPath();
    g.arc(ex, ey, 2.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(ex + 1.8, ey - 1.5, 1.3, 0, Math.PI * 2);
    g.fill();
    // Upper eyelid crease
    g.strokeStyle = "rgba(25, 14, 10, 0.65)";
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(ex, ey - 0.5, 12, 6, 0, Math.PI * 1.08, Math.PI * 1.92);
    g.stroke();
  }

  // Nose bridge highlight & subtle nostril shading
  g.fillStyle = "rgba(255, 240, 220, 0.14)";
  g.fillRect(cx - 4, 120, 8, 32);
  g.fillStyle = "rgba(35, 18, 10, 0.28)";
  g.beginPath();
  g.ellipse(cx - 7, 154, 4.5, 2.5, 0.2, 0, Math.PI * 2);
  g.ellipse(cx + 7, 154, 4.5, 2.5, -0.2, 0, Math.PI * 2);
  g.fill();

  // Natural athletic beard / trimmed stubble
  if (hasBeard) {
    g.fillStyle = hair;
    g.globalAlpha = 0.72;
    g.beginPath();
    g.moveTo(cx - 78, 138);
    g.quadraticCurveTo(cx - 62, 176, cx - 22, 168);
    g.quadraticCurveTo(cx, 163, cx + 22, 168);
    g.quadraticCurveTo(cx + 62, 176, cx + 78, 138);
    g.lineTo(cx + 82, 232);
    g.lineTo(cx - 82, 232);
    g.closePath();
    g.fill();
    g.globalAlpha = 1;
  }

  // Realistic lips
  g.fillStyle = "rgba(130, 56, 48, 0.55)";
  g.beginPath();
  g.ellipse(cx, 178, 16, 4.5, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "rgba(45, 18, 14, 0.6)";
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(cx - 15, 178);
  g.quadraticCurveTo(cx, 180, cx + 15, 178);
  g.stroke();

  // Subtle neck/chin shadow
  const chinG = g.createLinearGradient(0, 204, 0, 256);
  chinG.addColorStop(0, "rgba(0,0,0,0)");
  chinG.addColorStop(1, "rgba(0,0,0,0.34)");
  g.fillStyle = chinG;
  g.fillRect(0, 204, 512, 52);

  return tex(c, 4);
}

/** Flat swatch for menus */
export function kitSwatch(k: Kit, num = 7): string {
  const [c, g] = canvas(512, 256);
  paintPattern(g, k, 512, 256);
  const [d, h] = canvas(160, 160);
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
  [0, 1].forEach((s) => { const gr = g.createLinearGradient(s ? W : 0, 0, s ? W - 110 : 110, 0); gr.addColorStop(0, "rgba(82,140,58,1)"); gr.addColorStop(0.45, "rgba(110,150,75,0.55)"); gr.addColorStop(1, "rgba(120,150,80,0)"); g.fillStyle = gr; g.fillRect(s ? W - 110 : 0, 0, 110, H); });
  for (let i = 0; i < 15000; i++) { g.fillStyle = rr() > 0.45 ? "rgba(90,62,28,0.08)" : "rgba(255,246,210,0.1)"; g.fillRect(rr() * W, rr() * H, 1 + rr() * 3, 2 + rr() * 9); }
  for (let i = 0; i < (v.turn > 1.1 ? 130 : 55); i++) { let x = 80 + rr() * (W - 160), y = rr() * H; g.strokeStyle = "rgba(70,44,18,0.34)"; g.lineWidth = 0.8 + rr(); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rr() * 22 - 11; y += rr() * 22 - 11; g.lineTo(x, y); } g.stroke(); }
  for (let i = 0; i < 150; i++) { const e = rr() > 0.5; const y = (e ? 0.17 : 0.83) * H + (rr() - 0.5) * 300; g.fillStyle = "rgba(94,60,28,0.1)"; g.beginPath(); g.ellipse(W / 2 + (rr() - 0.5) * 230, y, 6 + rr() * 18, 10 + rr() * 22, rr() * 3, 0, 7); g.fill(); }
  const Y = (z: number) => ((z + 10.06 + L / 2) / L) * H;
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

const ADS: [string, string, string][] = [["CHAI & CO.", "#b3202c", "#fff3da"], ["MIDDLE IT PRO", "#f2b632", "#1a1a16"], ["WILLOWWORKS", "#f3f0e4", "#1f4a35"], ["DOOSRA MOTORS", "#17458f", "#ffffff"], ["GULLY BANK", "#0f6b4a", "#ffe9a8"], ["LONG-ON AIRWAYS", "#ffffff", "#c4302b"], ["SILLY POINT TYRES", "#1c1c1f", "#f2b632"], ["NIGHTWATCHMAN COFFEE", "#5b2f1b", "#ffdca8"]];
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
  const [c, g] = canvas(256, 512);
  g.fillStyle = b.wood; g.fillRect(0, 0, 256, 512);
  // Subtle wood highlight down the spine/face
  const gr = g.createLinearGradient(0, 0, 256, 0);
  gr.addColorStop(0, "rgba(60,30,8,0.18)");
  gr.addColorStop(0.5, "rgba(255,245,220,0.16)");
  gr.addColorStop(1, "rgba(60,30,8,0.18)");
  g.fillStyle = gr; g.fillRect(0, 0, 256, 512);
  // Straight English willow grains
  for (let i = 0; i < 12; i++) {
    g.strokeStyle = "rgba(85,45,12,0.26)";
    g.lineWidth = 1.6;
    const x = 14 + i * 21;
    g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 6, 170, x - 5, 340, x + 2, 512); g.stroke();
  }
  for (let i = 0; i < 420; i++) { g.fillStyle = "rgba(90,50,15,0.1)"; g.fillRect(rr() * 256, rr() * 512, 1.5, 10 + rr() * 26); }
  // V-splice at shoulders
  g.fillStyle = "rgba(70,35,10,0.22)";
  g.beginPath(); g.moveTo(110, 0); g.lineTo(146, 0); g.lineTo(128, 72); g.closePath(); g.fill();
  // Pro sculpted sticker
  g.fillStyle = b.sticker;
  g.beginPath(); g.moveTo(0, 34); g.lineTo(256, 4); g.lineTo(256, 218); g.lineTo(0, 254); g.fill();
  g.fillStyle = b.accent;
  g.beginPath(); g.moveTo(0, 262); g.lineTo(256, 226); g.lineTo(256, 242); g.lineTo(0, 280); g.fill();
  g.fillStyle = "rgba(255,255,255,0.18)";
  g.beginPath(); g.moveTo(0, 42); g.lineTo(256, 12); g.lineTo(256, 30); g.lineTo(0, 62); g.fill();
  g.save();
  g.translate(128, 130); g.rotate(-Math.PI / 2);
  g.fillStyle = b.accent; g.font = `800 72px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(b.name.toUpperCase(), 0, 4, 198);
  g.restore();
  // Sweet-spot knock marks
  g.fillStyle = "rgba(170,35,35,0.22)";
  [[118, 365], [140, 392], [112, 412], [134, 345]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill(); });
  // Toe guard band
  g.fillStyle = "#191c20";
  g.fillRect(0, 488, 256, 24);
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
