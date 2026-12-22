// Emberpetal Grand Prix — canvas rendering.
//
// A pseudo-3D sunset circuit drawn entirely with canvas shapes: the road
// is projected segment by segment from the pure simulation state, karts
// are little rear-view sprites with drivers, helmets and exhaust flames,
// and the HUD carries the lap counter, position, minimap, speedometer
// and item slot. No images, no fonts, no network — every pixel is code.

import { SEG, LAPS, MAX_SPEED, ITEMS, ordinal, formatTime, loopDelta, standings } from "./state.js";

export const W = 1280;
export const H = 480;
const ROAD_W = 1650; // world half-width of the road
const CAM_DEPTH = 0.3;
const CAM_HEIGHT = 1180;
const CAM_BACK = 980;
const DRAW_SEGS = 78;

// Clickable rectangles, shared with main.js mouse handling.
export const BUTTONS = {
  start: { x: 470, y: 356, w: 340, h: 58 },
  again: { x: 470, y: 392, w: 340, h: 52 },
  item: { x: 1152, y: 330, w: 104, h: 104 },
  pause: { x: 1218, y: 12, w: 50, h: 38 },
  mute: { x: 1160, y: 12, w: 50, h: 38 },
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function poly(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}

function text(ctx, str, x, y, size, color, align = "center", weight = "bold") {
  ctx.font = `${weight} ${size}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(26,10,24,0.55)";
  ctx.fillText(str, x + 2, y + 2);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

// Minimap outline: integrate the circuit's curves into a closed-ish loop
// once, then normalise it into its HUD box.
let minimapCache = null;
function minimapPoints(track) {
  if (minimapCache) return minimapCache;
  const pts = [];
  let heading = -Math.PI / 2, x = 0, y = 0;
  for (const seg of track.segments) {
    pts.push({ x, y, heading });
    heading += seg.curve * 0.016;
    x += Math.cos(heading) * SEG;
    y += Math.sin(heading) * SEG;
  }
  // The integrated heading rarely lands exactly home; spread the
  // closure error around the loop so the outline is a closed circuit.
  for (let i = 0; i < pts.length; i++) {
    pts[i].x -= (x * i) / pts.length;
    pts[i].y -= (y * i) / pts.length;
  }
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min(132 / (maxX - minX), 96 / (maxY - minY));
  minimapCache = pts.map((p) => ({
    x: 96 + (p.x - (minX + maxX) / 2) * scale,
    y: 406 + (p.y - (minY + maxY) / 2) * scale,
    heading: p.heading,
  }));
  return minimapCache;
}

function drawSky(ctx, state) {
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.56);
  grad.addColorStop(0, "#2c1a4d");
  grad.addColorStop(0.45, "#7a2e5e");
  grad.addColorStop(0.78, "#e2603f");
  grad.addColorStop(1, "#ffb35c");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // Low sun with a halo, drifting slowly against the bends.
  const sunX = W * 0.5 - (state.skyX % 900) * 0.35;
  const sunY = H * 0.47;
  const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 190);
  halo.addColorStop(0, "rgba(255,214,140,0.95)");
  halo.addColorStop(0.25, "rgba(255,160,90,0.45)");
  halo.addColorStop(1, "rgba(255,140,80,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  ctx.fillStyle = "#ffe3a3";
  ctx.beginPath(); ctx.arc(sunX, sunY, 42, 0, Math.PI * 2); ctx.fill();
  // Stars fading in up top, fixed pattern.
  ctx.fillStyle = "rgba(255,240,210,0.8)";
  for (let i = 0; i < 70; i++) {
    const sx = (i * 173) % W, sy = (i * 67) % 130;
    ctx.globalAlpha = 0.25 + ((i * 37) % 10) / 16;
    ctx.fillRect(sx, sy, 2, 2);
  }
  ctx.globalAlpha = 1;
  // Two mountain ridges and a pine forest silhouette, parallax layers.
  ridge(ctx, state.skyX * 0.12, H * 0.5, 64, "#4a2450", 0.9);
  ridge(ctx, state.skyX * 0.3 + 300, H * 0.535, 44, "#33193d", 1.7);
  ctx.fillStyle = "#241228";
  const off = ((state.skyX * 0.55) % 46 + 46) % 46;
  for (let x = -46; x < W + 46; x += 46) {
    const hgt = 34 + ((Math.floor((x + state.skyX * 0.55) / 46) * 29) % 26);
    ctx.beginPath();
    ctx.moveTo(x - off, H * 0.565);
    ctx.lineTo(x - off + 15, H * 0.565 - hgt);
    ctx.lineTo(x - off + 30, H * 0.565);
    ctx.closePath(); ctx.fill();
  }
  // Ground base under everything the road does not cover.
  const ground = ctx.createLinearGradient(0, H * 0.52, 0, H);
  ground.addColorStop(0, "#7a5a34");
  ground.addColorStop(0.25, "#4d6b33");
  ground.addColorStop(1, "#2f5228");
  ctx.fillStyle = ground;
  ctx.fillRect(0, H * 0.545, W, H * 0.455);
}

function ridge(ctx, offset, baseY, amp, color, freq) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, baseY);
  for (let x = 0; x <= W; x += 32) {
    const y = baseY - Math.abs(Math.sin((x + offset) * 0.004 * freq)) * amp
      - Math.sin((x + offset) * 0.013 * freq) * amp * 0.22;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, baseY + 30); ctx.lineTo(0, baseY + 30);
  ctx.closePath(); ctx.fill();
}

// Project the visible stretch of circuit. Returns per-segment screen
// geometry shared by the road pass and the sprite pass.
function projectTrack(state) {
  const { track, player } = state;
  const camZ = player.p - CAM_BACK;
  const baseSeg = Math.floor(player.p / SEG);
  const playerSegY = track.segments[((baseSeg % track.count) + track.count) % track.count].y1;
  const camY = CAM_HEIGHT + playerSegY;
  const camX = player.x * ROAD_W;
  const out = [];
  let x = 0, dx = 0;
  for (let n = 0; n < DRAW_SEGS; n++) {
    const idx = (((baseSeg + n) % track.count) + track.count) % track.count;
    const seg = track.segments[idx];
    const z1 = (baseSeg + n) * SEG;
    const z2 = z1 + SEG;
    const p1 = project(z1, x, seg.y1, camX, camY, camZ);
    const p2 = project(z2, x + dx, seg.y2, camX, camY, camZ);
    out.push({ seg, n, x1: x, x2: x + dx, p1, p2, z1, z2 });
    x += dx;
    dx += seg.curve;
  }
  return out;
}

function project(z, worldX, worldY, camX, camY, camZ) {
  const dz = Math.max(60, z - camZ);
  const scale = CAM_DEPTH / dz;
  return {
    scale,
    dz,
    x: W / 2 + scale * (worldX - camX) * (W / 2),
    y: H * 0.545 - scale * (worldY - camY) * (H / 2),
    w: scale * ROAD_W * (W / 2),
  };
}

function drawRoad(ctx, projected) {
  let maxY = H;
  for (const pr of projected) {
    const { seg, p2 } = pr;
    let p1 = pr.p1;
    if (pr.n === 0 && p1.y < H) {
      // Stretch the nearest segment past the bottom edge so the player's
      // kart sits on asphalt, not on the grass strip below the road.
      const t = (H + 90 - p2.y) / Math.max(1, p1.y - p2.y);
      p1 = { ...p1, y: H + 90, x: p2.x + (p1.x - p2.x) * t, w: p2.w + (p1.w - p2.w) * t };
    }
    if (p1.dz <= 0 || p2.y >= p1.y || p2.y >= maxY) continue;
    const light = Math.floor(seg.index / 3) % 2 === 0;
    const grass = light ? "#4a7a36" : "#406c30";
    const road = light ? "#514a5e" : "#4a4356";
    const rumble = light ? "#e8e0cc" : "#c33d31";
    // Grass band, rumble strips, asphalt, centre dashes.
    ctx.fillStyle = grass;
    ctx.fillRect(0, p2.y, W, p1.y - p2.y);
    const r1 = p1.w * 1.14, r2 = p2.w * 1.14;
    poly(ctx, p1.x - r1, p1.y, p1.x + r1, p1.y, p2.x + r2, p2.y, p2.x - r2, p2.y, rumble);
    poly(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, road);
    if (light) {
      const l1 = p1.w * 0.035, l2 = p2.w * 0.035;
      poly(ctx, p1.x - l1, p1.y, p1.x + l1, p1.y, p2.x + l2, p2.y, p2.x - l2, p2.y, "#f2e3b3");
      const e1 = p1.w * 0.045, e2 = p2.w * 0.045;
      poly(ctx, p1.x - p1.w * 0.92 - e1, p1.y, p1.x - p1.w * 0.92 + e1, p1.y,
        p2.x - p2.w * 0.92 + e2, p2.y, p2.x - p2.w * 0.92 - e2, p2.y, "#e8e0cc");
      poly(ctx, p1.x + p1.w * 0.92 - e1, p1.y, p1.x + p1.w * 0.92 + e1, p1.y,
        p2.x + p2.w * 0.92 + e2, p2.y, p2.x + p2.w * 0.92 - e2, p2.y, "#e8e0cc");
    }
    if (seg.index === 0) drawStartLine(ctx, p1, p2);
    maxY = p2.y;
  }
}

function drawStartLine(ctx, p1, p2) {
  const cols = 10;
  for (let c = 0; c < cols; c++) {
    const t0 = -1 + (2 * c) / cols, t1 = -1 + (2 * (c + 1)) / cols;
    const color = c % 2 ? "#1d1626" : "#f5efdd";
    poly(ctx,
      p1.x + t0 * p1.w, p1.y, p1.x + t1 * p1.w, p1.y,
      p2.x + t1 * p2.w, p2.y, p2.x + t0 * p2.w, p2.y, color);
  }
}

// ---- roadside sprites -------------------------------------------------

function drawPine(ctx, x, y, h) {
  const w = h * 0.42;
  ctx.fillStyle = "#4a2f1d";
  ctx.fillRect(x - w * 0.05, y - h * 0.16, w * 0.1, h * 0.16);
  const greens = ["#1e4d2e", "#256139", "#2d7343"];
  for (let i = 0; i < 3; i++) {
    const ty = y - h * (0.12 + i * 0.27);
    const tw = w * (1 - i * 0.26);
    ctx.fillStyle = greens[i];
    ctx.beginPath();
    ctx.moveTo(x - tw / 2, ty);
    ctx.lineTo(x, ty - h * 0.42);
    ctx.lineTo(x + tw / 2, ty);
    ctx.closePath(); ctx.fill();
  }
}

function drawMaple(ctx, x, y, h, seed) {
  const w = h * 0.72;
  ctx.strokeStyle = "#4a2f1d";
  ctx.lineWidth = Math.max(1, h * 0.045);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + w * 0.06, y - h * 0.34, x - w * 0.02, y - h * 0.66);
  ctx.stroke();
  const cols = ["#c94f2e", "#e2703a", "#eda33c", "#b03a3a"];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + seed;
    const cx = x + Math.cos(a) * w * 0.26;
    const cy = y - h * 0.68 + Math.sin(a) * h * 0.17;
    ctx.fillStyle = cols[(i + Math.floor(seed * 7)) % cols.length];
    ctx.beginPath();
    ctx.arc(cx, cy, w * (0.24 + ((i * 13) % 7) / 60), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawLantern(ctx, x, y, h, time) {
  ctx.strokeStyle = "#2c1c30";
  ctx.lineWidth = Math.max(1, h * 0.05);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); ctx.stroke();
  const flicker = 0.85 + Math.sin(time * 7 + x) * 0.15;
  const glow = ctx.createRadialGradient(x, y - h, 1, x, y - h, h * 0.55);
  glow.addColorStop(0, `rgba(255,196,96,${0.75 * flicker})`);
  glow.addColorStop(1, "rgba(255,170,80,0)");
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, y - h, h * 0.55, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#ffd98a";
  roundRect(ctx, x - h * 0.11, y - h * 1.14, h * 0.22, h * 0.3, h * 0.07); ctx.fill();
  ctx.fillStyle = "#8c2f39";
  ctx.beginPath();
  ctx.moveTo(x - h * 0.17, y - h * 1.13);
  ctx.lineTo(x, y - h * 1.3);
  ctx.lineTo(x + h * 0.17, y - h * 1.13);
  ctx.closePath(); ctx.fill();
}

function drawBannerFlag(ctx, x, y, h, seed) {
  ctx.strokeStyle = "#2c1c30";
  ctx.lineWidth = Math.max(1, h * 0.04);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); ctx.stroke();
  const cols = ["#e2483d", "#f08c2e", "#2e9e6b", "#3d7be2", "#e24d8f"];
  ctx.fillStyle = cols[Math.floor(Math.abs(seed)) % cols.length];
  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.quadraticCurveTo(x + h * 0.34, y - h * 0.93, x + h * 0.52, y - h * 0.82);
  ctx.quadraticCurveTo(x + h * 0.3, y - h * 0.74, x, y - h * 0.68);
  ctx.closePath(); ctx.fill();
}

function drawGantry(ctx, cx, y, roadHalfPx, scale) {
  const postH = clamp(scale * 5200 * (H / 2), 30, 330);
  const postW = Math.max(3, roadHalfPx * 0.045);
  for (const side of [-1, 1]) {
    const px = cx + side * roadHalfPx * 1.08;
    ctx.fillStyle = "#3a2440";
    ctx.fillRect(px - postW / 2, y - postH, postW, postH);
    ctx.fillStyle = "#ffd98a";
    ctx.beginPath(); ctx.arc(px, y - postH - postW * 0.7, postW * 0.85, 0, Math.PI * 2); ctx.fill();
  }
  const bw = roadHalfPx * 2.16;
  const bh = clamp(postH * 0.3, 16, 92);
  const bx = cx - bw / 2, by = y - postH - bh * 0.35;
  ctx.fillStyle = "#571f3d";
  roundRect(ctx, bx, by, bw, bh, bh * 0.16); ctx.fill();
  ctx.strokeStyle = "#ffb35c";
  ctx.lineWidth = Math.max(1.5, bh * 0.045);
  roundRect(ctx, bx + 3, by + 3, bw - 6, bh - 6, bh * 0.13); ctx.stroke();
  // Chequered trim along the banner's foot.
  const sq = bh * 0.22;
  for (let i = 0; i * sq < bw; i++) {
    ctx.fillStyle = i % 2 ? "#1d1626" : "#f5efdd";
    ctx.fillRect(bx + i * sq, by + bh - sq, Math.min(sq, bw - i * sq), sq);
  }
  if (bh > 26) {
    text(ctx, "EMBERPETAL GRAND PRIX", cx, by + bh * 0.38, bh * 0.42, "#ffe3a3");
  }
}

// ---- item orbs, acorns, karts -----------------------------------------

export function drawItemGlyph(ctx, kind, x, y, r) {
  if (kind === "boost") {
    ctx.fillStyle = "#ff7a2e";
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x + r * 0.85, y - r * 0.1, x + r * 0.5, y + r * 0.55);
    ctx.quadraticCurveTo(x + r * 0.25, y + r * 0.95, x, y + r * 0.95);
    ctx.quadraticCurveTo(x - r * 0.55, y + r * 0.8, x - r * 0.55, y + r * 0.2);
    ctx.quadraticCurveTo(x - r * 0.55, y - r * 0.35, x, y - r);
    ctx.fill();
    ctx.fillStyle = "#ffd166";
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.42, r * 0.3, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "shield") {
    const cols = ["#f7a8c4", "#f28bb4", "#fbc2d9", "#f28bb4", "#f7a8c4"];
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i / 5) * Math.PI * 2;
      ctx.fillStyle = cols[i];
      ctx.beginPath();
      ctx.ellipse(x + Math.cos(a) * r * 0.52, y + Math.sin(a) * r * 0.52,
        r * 0.42, r * 0.26, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#fff3b0";
    ctx.beginPath(); ctx.arc(x, y, r * 0.3, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = "#a96a35";
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.22, r * 0.58, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#6e4420";
    ctx.beginPath();
    ctx.ellipse(x, y - r * 0.42, r * 0.66, r * 0.36, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#6e4420";
    ctx.lineWidth = Math.max(1.5, r * 0.14);
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.72);
    ctx.quadraticCurveTo(x + r * 0.3, y - r * 0.95, x + r * 0.5, y - r * 0.9);
    ctx.stroke();
  }
}

function drawItemOrb(ctx, x, y, r, time, seed) {
  const bob = Math.sin(time * 3.2 + seed) * r * 0.16;
  const cy = y - r * 1.5 + bob;
  const glow = ctx.createRadialGradient(x, cy, r * 0.2, x, cy, r * 2.1);
  glow.addColorStop(0, "rgba(255,220,140,0.85)");
  glow.addColorStop(1, "rgba(255,180,90,0)");
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, cy, r * 2.1, 0, Math.PI * 2); ctx.fill();
  const orb = ctx.createRadialGradient(x - r * 0.3, cy - r * 0.35, r * 0.15, x, cy, r);
  orb.addColorStop(0, "#fff6da");
  orb.addColorStop(0.55, "#ffd166");
  orb.addColorStop(1, "#e2703a");
  ctx.fillStyle = orb;
  ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(255,243,200,0.9)";
  ctx.lineWidth = Math.max(1.2, r * 0.09);
  ctx.beginPath();
  ctx.ellipse(x, cy, r * 1.28, r * 0.42, Math.sin(time * 2 + seed) * 0.5, 0, Math.PI * 2);
  ctx.stroke();
  text(ctx, "?", x, cy + r * 0.04, r * 1.25, "#7a2e12");
}

function drawAcornHazard(ctx, x, y, r) {
  ctx.fillStyle = "rgba(20,10,16,0.35)";
  ctx.beginPath(); ctx.ellipse(x, y, r * 1.15, r * 0.34, 0, 0, Math.PI * 2); ctx.fill();
  drawItemGlyph(ctx, "acorn", x, y - r * 0.72, r);
}

// Rear-view kart sprite. w is the kart's screen width; y is the ground line.
export function drawKart(ctx, x, y, w, kart, opts = {}) {
  const h = w * 0.78;
  const lean = opts.lean || 0;
  const spin = kart.spinT > 0 ? Math.sin((1.5 - kart.spinT) * 14) * 0.5 : 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(lean + spin);
  // Shadow.
  ctx.fillStyle = "rgba(18,8,20,0.4)";
  ctx.beginPath(); ctx.ellipse(0, -h * 0.02, w * 0.54, h * 0.1, 0, 0, Math.PI * 2); ctx.fill();
  // Wheels with hubs.
  for (const side of [-1, 1]) {
    const wx = side * w * 0.42, wy = -h * 0.17;
    ctx.fillStyle = "#1d1626";
    roundRect(ctx, wx - w * 0.11, wy - h * 0.17, w * 0.22, h * 0.34, w * 0.07); ctx.fill();
    ctx.fillStyle = "#8d93a5";
    ctx.beginPath(); ctx.arc(wx, wy, w * 0.055, 0, Math.PI * 2); ctx.fill();
  }
  // Exhaust flames when boosting.
  if (kart.boostT > 0) {
    for (const side of [-1, 1]) {
      const fx = side * w * 0.2, fy = -h * 0.14;
      const fl = h * (0.42 + Math.sin(opts.time * 34 + side) * 0.1);
      const grad = ctx.createLinearGradient(fx, fy, fx, fy + fl);
      grad.addColorStop(0, "#fff3b0");
      grad.addColorStop(0.4, "#ff9a3c");
      grad.addColorStop(1, "rgba(226,72,61,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(fx - w * 0.07, fy);
      ctx.lineTo(fx, fy + fl);
      ctx.lineTo(fx + w * 0.07, fy);
      ctx.closePath(); ctx.fill();
    }
  }
  // Body shell.
  const body = ctx.createLinearGradient(0, -h * 0.62, 0, -h * 0.05);
  body.addColorStop(0, kart.paint);
  body.addColorStop(1, shade(kart.paint, -38));
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-w * 0.46, -h * 0.08);
  ctx.quadraticCurveTo(-w * 0.48, -h * 0.42, -w * 0.3, -h * 0.5);
  ctx.lineTo(w * 0.3, -h * 0.5);
  ctx.quadraticCurveTo(w * 0.48, -h * 0.42, w * 0.46, -h * 0.08);
  ctx.quadraticCurveTo(0, h * 0.03, -w * 0.46, -h * 0.08);
  ctx.fill();
  // Spoiler on struts.
  ctx.fillStyle = shade(kart.paint, -55);
  ctx.fillRect(-w * 0.3, -h * 0.66, w * 0.07, h * 0.2);
  ctx.fillRect(w * 0.23, -h * 0.66, w * 0.07, h * 0.2);
  roundRect(ctx, -w * 0.44, -h * 0.74, w * 0.88, h * 0.11, h * 0.05); ctx.fill();
  // Number plate.
  ctx.fillStyle = "#f5efdd";
  roundRect(ctx, -w * 0.13, -h * 0.42, w * 0.26, h * 0.24, w * 0.04); ctx.fill();
  text(ctx, String(kart.id + 1), 0, -h * 0.295, h * 0.2, "#33193d");
  // Driver: suit, arms to the wheel, helmet with a racing stripe.
  ctx.fillStyle = shade(kart.paint, 26);
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.52, w * 0.21, h * 0.2, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = shade(kart.paint, 10);
  ctx.lineWidth = w * 0.075;
  ctx.lineCap = "round";
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * w * 0.17, -h * 0.56);
    ctx.quadraticCurveTo(side * w * 0.3, -h * 0.5, side * w * 0.24, -h * 0.4);
    ctx.stroke();
  }
  const helmetR = w * 0.185;
  const helm = ctx.createRadialGradient(-helmetR * 0.35, -h * 0.86, helmetR * 0.2, 0, -h * 0.78, helmetR * 1.25);
  helm.addColorStop(0, "#ffffff");
  helm.addColorStop(0.35, kart.helmet);
  helm.addColorStop(1, shade(kart.helmet, -42));
  ctx.fillStyle = helm;
  ctx.beginPath(); ctx.arc(0, -h * 0.78, helmetR, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.arc(0, -h * 0.78, helmetR, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = kart.paint;
  ctx.fillRect(-helmetR * 0.28, -h * 0.78 - helmetR, helmetR * 0.56, helmetR * 2);
  ctx.restore();
  // Petal shield bubble.
  if (kart.shieldT > 0) {
    ctx.strokeStyle = "rgba(247,168,196,0.85)";
    ctx.lineWidth = Math.max(1.5, w * 0.02);
    ctx.fillStyle = "rgba(247,168,196,0.14)";
    ctx.beginPath(); ctx.arc(0, -h * 0.42, w * 0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
  // Name tag for rivals, a marker over the player.
  if (opts.tag && w > 44) {
    text(ctx, kart.isPlayer ? "▼ YOU" : kart.name, x, y - h * 1.06,
      clamp(w * 0.17, 11, 21), kart.isPlayer ? "#ffd166" : "rgba(255,243,220,0.92)");
  }
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255);
  const g = clamp(((n >> 8) & 0xff) + amt, 0, 255);
  const b = clamp((n & 0xff) + amt, 0, 255);
  return `rgb(${r},${g},${b})`;
}

// Sprites, item orbs, hazards and rival karts, far to near so nearer
// things overlap farther ones. Screen position comes from the segment
// projection plus the object's lateral offset.
function drawWorldObjects(ctx, state, projected) {
  const { track, player } = state;
  const camZ = player.p - CAM_BACK;
  const camY = CAM_HEIGHT + track.segments[((Math.floor(player.p / SEG) % track.count) + track.count) % track.count].y1;
  const camX = player.x * ROAD_W;
  const items = [];
  for (const pr of projected) {
    const { seg, p1 } = pr;
    for (const spr of seg.sprites) {
      const sx = p1.x + spr.x * p1.w;
      items.push({ dz: p1.dz, draw: () => {
        if (spr.kind === "pine") drawPine(ctx, sx, p1.y, clamp(p1.scale * 3400 * (H / 2), 4, 340));
        else if (spr.kind === "maple") drawMaple(ctx, sx, p1.y, clamp(p1.scale * 3000 * (H / 2), 4, 300), seg.index * 1.7);
        else if (spr.kind === "lantern") drawLantern(ctx, sx, p1.y, clamp(p1.scale * 1500 * (H / 2), 3, 150), state.time);
        else if (spr.kind === "banner") drawBannerFlag(ctx, sx, p1.y, clamp(p1.scale * 2100 * (H / 2), 4, 210), seg.index);
        else if (spr.kind === "gantry") drawGantry(ctx, p1.x, p1.y, p1.w, p1.scale);
      }});
    }
  }
  for (const box of state.boxes) {
    if (box.taken > 0) continue;
    // Nearest lap instance of this box ahead of the camera.
    let zp = box.p + Math.ceil((camZ - box.p) / track.length) * track.length;
    if (zp < camZ) zp += track.length;
    const dz = zp - camZ;
    if (dz < 120 || dz > DRAW_SEGS * SEG) continue;
    const pr = projected[Math.min(projected.length - 1, Math.max(0, Math.floor((zp - player.p) / SEG)))];
    if (!pr) continue;
    const scale = CAM_DEPTH / dz;
    const sx = pr.p1.x + box.x * pr.p1.w;
    const sy = pr.p1.y;
    const r = clamp(scale * 330 * (W / 2), 3, 46);
    items.push({ dz, draw: () => drawItemOrb(ctx, sx, sy, r, state.time, box.seg + box.x * 5) });
  }
  for (const hz of state.hazards) {
    let zp = hz.p + Math.ceil((camZ - hz.p) / track.length) * track.length;
    if (zp < camZ) zp += track.length;
    const dz = zp - camZ;
    if (dz < 120 || dz > DRAW_SEGS * SEG) continue;
    const pr = projected[Math.min(projected.length - 1, Math.max(0, Math.floor((zp - player.p) / SEG)))];
    if (!pr) continue;
    const sx = pr.p1.x + hz.x * pr.p1.w;
    const r = clamp((CAM_DEPTH / dz) * 300 * (W / 2), 3, 40);
    items.push({ dz, draw: () => drawAcornHazard(ctx, sx, pr.p1.y, r) });
  }
  for (const kart of state.karts) {
    if (kart.isPlayer) continue;
    const dz = kart.p - camZ;
    if (dz < 200 || dz > DRAW_SEGS * SEG) continue;
    const pr = projected[Math.min(projected.length - 1, Math.max(0, Math.floor((kart.p - player.p) / SEG)))];
    if (!pr) continue;
    const sx = pr.p1.x + kart.x * pr.p1.w;
    const w = clamp((CAM_DEPTH / dz) * 640 * (W / 2), 6, 230);
    items.push({ dz, draw: () => drawKart(ctx, sx, pr.p1.y + w * 0.06, w, kart, { tag: true, time: state.time }) });
  }
  items.sort((a, b) => b.dz - a.dz);
  for (const it of items) it.draw();
}

function drawPetals(ctx, state) {
  ctx.fillStyle = "rgba(251,194,217,0.75)";
  for (let i = 0; i < 26; i++) {
    const speed = 26 + (i % 5) * 9;
    const x = ((i * 211 + state.time * speed * 2.2) % (W + 60)) - 30;
    const y = ((i * 97 + state.time * speed) % (H + 40)) - 20;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(state.time * 1.7 + i);
    ctx.beginPath(); ctx.ellipse(0, 0, 5, 2.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

// ---- HUD ----------------------------------------------------------------

function panel(ctx, x, y, w, h, alpha = 0.62) {
  ctx.fillStyle = `rgba(29,16,38,${alpha})`;
  roundRect(ctx, x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = "rgba(255,179,92,0.5)";
  ctx.lineWidth = 1.5;
  roundRect(ctx, x, y, w, h, 12); ctx.stroke();
}

function drawHud(ctx, state) {
  const player = state.player;
  // Lap counter, top left, impossible to miss.
  panel(ctx, 16, 12, 218, 92);
  text(ctx, `LAP ${Math.min(player.lap, LAPS)}/${LAPS}`, 125, 42, 40, "#ffe3a3");
  text(ctx, `TIME ${formatTime(state.time)}`, 125, 74, 17, "#f5efdd");
  text(ctx, `BEST ${formatTime(player.bestLap)}`, 125, 94, 15, "rgba(245,239,221,0.75)");
  // Position and the running order, top right.
  panel(ctx, 946, 12, 202, 150);
  text(ctx, `${ordinal(player.place).toUpperCase()}`, 1047, 44, 42,
    player.place === 1 ? "#ffd166" : "#ffe3a3");
  text(ctx, `of ${state.karts.length} karts`, 1047, 72, 15, "rgba(245,239,221,0.8)");
  standings(state).slice(0, 4).forEach((k, i) => {
    text(ctx, `${i + 1}. ${k.name}`, 962, 96 + i * 17, 15,
      k.isPlayer ? "#ffd166" : "rgba(245,239,221,0.85)", "left");
  });
  // Pause / mute buttons.
  for (const [key, label] of [["pause", state.paused ? "▶" : "❚❚"], ["mute", state.muted ? "✕♪" : "♪"]]) {
    const b = BUTTONS[key];
    panel(ctx, b.x, b.y, b.w, b.h, 0.55);
    text(ctx, label, b.x + b.w / 2, b.y + b.h / 2 + 1, 17, "#ffe3a3");
  }
  drawMinimap(ctx, state);
  drawSpeedo(ctx, state);
  drawItemSlot(ctx, state);
  if (player.driftCharge > 0.1) {
    const charge = clamp(player.driftCharge / 1.4, 0, 1);
    panel(ctx, 490, 436, 300, 30, 0.55);
    ctx.fillStyle = charge >= 0.33 ? "#ffd166" : "#7ec8e3";
    roundRect(ctx, 498, 443, 284 * charge, 16, 8); ctx.fill();
    text(ctx, charge >= 0.33 ? "DRIFT BOOST READY — RELEASE!" : "DRIFTING…",
      W / 2, 451, 14, "#1d1626");
  }
}

function drawMinimap(ctx, state) {
  panel(ctx, 16, 330, 160, 136, 0.55);
  text(ctx, "EMBERPETAL CIRCUIT", 96, 346, 11, "rgba(255,227,163,0.85)");
  const pts = minimapPoints(state.track);
  ctx.strokeStyle = "#e8e0cc";
  ctx.lineWidth = 5;
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = "#514a5e";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath(); ctx.stroke();
  // Start line tick.
  ctx.fillStyle = "#ffd166";
  ctx.fillRect(pts[0].x - 4, pts[0].y - 1.5, 8, 3);
  for (const kart of state.karts) {
    const s = ((kart.p % state.track.length) + state.track.length) % state.track.length;
    const pt = pts[Math.floor(s / SEG) % pts.length];
    ctx.fillStyle = kart.paint;
    ctx.strokeStyle = kart.isPlayer ? "#ffffff" : "rgba(20,10,16,0.6)";
    ctx.lineWidth = kart.isPlayer ? 2 : 1;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, kart.isPlayer ? 5 : 3.6, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
}

function drawSpeedo(ctx, state) {
  const player = state.player;
  const kmh = Math.round(Math.abs(player.speed) / MAX_SPEED * 148);
  const cx = 1072, cy = 404, r = 56;
  panel(ctx, cx - 68, cy - 68, 136, 132, 0.5);
  ctx.strokeStyle = "rgba(245,239,221,0.25)";
  ctx.lineWidth = 9;
  ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
  const frac = clamp(Math.abs(player.speed) / (MAX_SPEED * 1.4), 0, 1);
  ctx.strokeStyle = player.boostT > 0 ? "#ff9a3c" : "#ffd166";
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * frac));
  ctx.stroke();
  text(ctx, String(kmh), cx, cy - 8, 40, "#ffe3a3");
  text(ctx, "km/h", cx, cy + 22, 15, "rgba(245,239,221,0.8)");
  if (player.boostT > 0) text(ctx, "BOOST!", cx, cy + 44, 16, "#ff9a3c");
  else if (player.offroad) text(ctx, "OFF-ROAD", cx, cy + 44, 14, "#a8d08d");
}

function drawItemSlot(ctx, state) {
  const b = BUTTONS.item;
  const player = state.player;
  panel(ctx, b.x, b.y, b.w, b.h, player.item ? 0.78 : 0.45);
  text(ctx, "ITEM", b.x + b.w / 2, b.y + 16, 13, "rgba(255,227,163,0.9)");
  if (player.item) {
    const pulse = 1 + Math.sin(state.time * 5) * 0.06;
    drawItemGlyph(ctx, ITEMS[player.item].glyph, b.x + b.w / 2, b.y + 56, 27 * pulse);
    text(ctx, ITEMS[player.item].name, b.x + b.w / 2, b.y + 92, 13.5, "#ffe3a3");
  } else if (player.shieldT > 0) {
    drawItemGlyph(ctx, "shield", b.x + b.w / 2, b.y + 54, 24);
    text(ctx, `shield ${player.shieldT.toFixed(0)}s`, b.x + b.w / 2, b.y + 92, 13, "#f7a8c4");
  } else {
    text(ctx, "drive through", b.x + b.w / 2, b.y + 48, 13, "rgba(245,239,221,0.65)");
    text(ctx, "a glowing orb", b.x + b.w / 2, b.y + 68, 13, "rgba(245,239,221,0.65)");
  }
}

function drawBanner(ctx, state) {
  if (state.phase === "countdown") {
    const n = Math.ceil(state.countdown);
    // Start lights: three reds that turn green at GO.
    for (let i = 0; i < 3; i++) {
      const lit = n <= 3 - i;
      ctx.fillStyle = lit ? "#e2483d" : "rgba(60,30,50,0.85)";
      ctx.strokeStyle = "rgba(255,227,163,0.7)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(W / 2 + (i - 1) * 64, 74, 24, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    }
    text(ctx, String(Math.max(1, n)), W / 2, 156, 76, "#ffe3a3");
    text(ctx, "On the grid — 8 karts, 3 laps. Hold W / ↑ to launch at GO!",
      W / 2, 228, 21, "#f5efdd");
    return;
  }
  if (!state.banner) return;
  const a = clamp(state.banner.t / 0.5, 0, 1);
  ctx.globalAlpha = a;
  text(ctx, state.banner.text, W / 2, 104, 54, "#ffd166");
  if (state.banner.sub) text(ctx, state.banner.sub, W / 2, 142, 20, "#f5efdd");
  ctx.globalAlpha = 1;
}

function drawButton(ctx, b, label, hot) {
  const grad = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
  grad.addColorStop(0, hot ? "#ff9a3c" : "#e2703a");
  grad.addColorStop(1, "#b03a3a");
  ctx.fillStyle = grad;
  roundRect(ctx, b.x, b.y, b.w, b.h, 14); ctx.fill();
  ctx.strokeStyle = "#ffe3a3";
  ctx.lineWidth = 2.5;
  roundRect(ctx, b.x, b.y, b.w, b.h, 14); ctx.stroke();
  text(ctx, label, b.x + b.w / 2, b.y + b.h / 2 + 1, 26, "#fff6da");
}

function drawMenu(ctx, state) {
  ctx.fillStyle = "rgba(26,12,34,0.42)";
  ctx.fillRect(0, 0, W, H);
  text(ctx, "EMBERPETAL", W / 2, 84, 76, "#ffd166");
  text(ctx, "GRAND PRIX", W / 2, 146, 52, "#f5efdd");
  text(ctx, "Eight karts, three laps, one sunset circuit of lanterns and falling petals.",
    W / 2, 192, 20, "#ffe3a3");
  panel(ctx, 330, 216, 620, 122, 0.72);
  const lines = [
    "W / ↑ accelerate      S / ↓ brake      A D / ← → steer",
    "SHIFT + steer: drift — release for a mini-turbo",
    "SPACE or click: use item  (Ember Boost · Petal Shield · Acorn Drop)",
    "Drive through glowing orbs to pick up items. P pause · R restart · M mute",
  ];
  lines.forEach((line, i) => text(ctx, line, W / 2, 240 + i * 26, 17.5, "#f5efdd"));
  drawButton(ctx, BUTTONS.start, "🏁  START RACE", state.hover === "start");
  text(ctx, "You start last on the grid. Cross the finish first to take the cup.",
    W / 2, 442, 16, "rgba(245,239,221,0.85)");
}

function drawResults(ctx, state) {
  const player = state.player;
  ctx.fillStyle = "rgba(26,12,34,0.45)";
  ctx.fillRect(0, 0, W, H);
  panel(ctx, 390, 44, 500, 336, 0.88);
  const won = player.place === 1;
  text(ctx, won ? "🏆 1ST PLACE — YOU WIN!" : `FINISHED ${ordinal(player.place).toUpperCase()}`,
    W / 2, 82, 36, won ? "#ffd166" : "#ffe3a3");
  text(ctx, won ? "The Emberpetal Cup is yours." : "The cup goes to another kart — race again!",
    W / 2, 114, 17, "#f5efdd");
  standings(state).forEach((k, i) => {
    const y = 146 + i * 27;
    if (k.isPlayer) {
      ctx.fillStyle = "rgba(255,209,102,0.18)";
      roundRect(ctx, 420, y - 12, 440, 24, 7); ctx.fill();
    }
    ctx.fillStyle = k.paint;
    ctx.beginPath(); ctx.arc(448, y, 8, 0, Math.PI * 2); ctx.fill();
    text(ctx, `${i + 1}. ${k.name}`, 466, y, 18, k.isPlayer ? "#ffd166" : "#f5efdd", "left");
    const detail = k.finished
      ? formatTime(k.finishTime)
      : k.isPlayer ? formatTime(state.time) : `lap ${Math.min(k.lap, LAPS)}/${LAPS}`;
    text(ctx, detail, 848, y, 17, "rgba(245,239,221,0.85)", "right");
  });
  text(ctx, `Your best lap ${formatTime(player.bestLap)} · race time ${formatTime(state.time)}`,
    W / 2, 366, 16, "#ffe3a3");
  drawButton(ctx, BUTTONS.again, "↻  RACE AGAIN  (R)", state.hover === "again");
}

function drawPause(ctx) {
  ctx.fillStyle = "rgba(26,12,34,0.55)";
  ctx.fillRect(0, 0, W, H);
  text(ctx, "PAUSED", W / 2, 196, 58, "#ffd166");
  text(ctx, "P or click ❚❚ to resume · R to restart the race", W / 2, 246, 20, "#f5efdd");
}

// Full frame. state.skyX / state.hover / state.muted are presentation
// fields main.js maintains alongside the simulation.
export function render(ctx, state) {
  drawSky(ctx, state);
  const projected = projectTrack(state);
  drawRoad(ctx, projected);
  drawWorldObjects(ctx, state, projected);
  // The player's own kart, big at the bottom, leaning into the steering.
  const player = state.player;
  const bounce = Math.abs(player.speed) > 100
    ? Math.sin(state.time * 26) * (player.offroad ? 3.2 : 1.1) : 0;
  const lean = (state.steerVis || 0) * 0.07 + player.drifting * 0.16;
  drawKart(ctx, W / 2 + (state.steerVis || 0) * 26, H - 22 + bounce, 184, player,
    { tag: false, time: state.time, lean });
  if (player.drifting !== 0 && player.driftCharge > 0.15) {
    // Drift sparks at the rear wheels, blue then gold when charged.
    ctx.fillStyle = player.driftCharge > 0.45 ? "#ffd166" : "#7ec8e3";
    for (let i = 0; i < 14; i++) {
      const side = i % 2 ? 1 : -1;
      const sx = W / 2 + side * (72 + (i * 37) % 44);
      const sy = H - 34 - ((i * 23 + Math.floor(state.time * 40)) % 26);
      ctx.fillRect(sx, sy, 4, 4);
    }
  }
  if (player.boostT > 0) {
    // Speed lines rushing past at the edges.
    ctx.strokeStyle = "rgba(255,243,220,0.4)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 10; i++) {
      const side = i % 2 ? 1 : -1;
      const y = ((i * 131 + state.time * 900) % H);
      const x = side < 0 ? 30 + (i * 17) % 90 : W - 30 - (i * 19) % 90;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + side * 14, y + 52); ctx.stroke();
    }
  }
  drawPetals(ctx, state);
  if (state.phase !== "menu") drawHud(ctx, state);
  drawBanner(ctx, state);
  if (state.phase === "menu") drawMenu(ctx, state);
  if (state.phase === "finished") drawResults(ctx, state);
  if (state.paused && state.phase === "race") drawPause(ctx);
  // Gentle vignette to seat the scene.
  const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.55, W / 2, H / 2, W * 0.62);
  vig.addColorStop(0, "rgba(20,8,24,0)");
  vig.addColorStop(1, "rgba(20,8,24,0.34)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);
}
