// Emberpetal Grand Prix — browser shell: input, loop, mouse, screenshots.
//
// Keyboard drives (WASD / arrows, SHIFT drift, SPACE item), the mouse
// works the menus and item slot and can steer by holding either side of
// the track. ?shot=grid|items|lap|finish stages deterministic frames for
// the hand-in screenshots; normal play starts at the title menu.

import { newRace, startCountdown, step, segmentAt, LAPS, MAX_SPEED } from "./state.js";
import { render, BUTTONS, W, H } from "./render.js";
import { initAudio, playEvent, engineSound, setMuted, isMuted } from "./audio.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const params = new URLSearchParams(location.search);
const seed = Number(params.get("seed") || 1) || 1;

let state = newRace(seed);
state.skyX = 0;
state.hover = null;
state.muted = false;
state.steerVis = 0;

const keys = {};
let mouseSteer = 0;
let useItemQueued = false;

function freshRace(toCountdown) {
  state = newRace(seed + Math.floor(Math.random() * 1000));
  state.skyX = 0;
  state.hover = null;
  state.muted = isMuted();
  state.steerVis = 0;
  if (toCountdown) startCountdown(state);
}

function togglePause() {
  if (state.phase === "race" || state.phase === "countdown") {
    state.paused = !state.paused;
  }
}

window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys[k] = true;
  initAudio();
  if (k === " " || k === "enter") {
    if (state.phase === "menu") startCountdown(state);
    else if (state.phase === "finished") freshRace(true);
    else useItemQueued = true;
  }
  if (k === "p" || k === "escape") togglePause();
  if (k === "r" && state.phase !== "menu") freshRace(true);
  if (k === "m") {
    setMuted(!isMuted());
    state.muted = isMuted();
  }
});
window.addEventListener("keyup", (e) => { keys[e.key.toLowerCase()] = false; });

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * (W / r.width),
    y: (e.clientY - r.top) * (H / r.height),
  };
}
function inButton(pos, b) {
  return pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h;
}

canvas.addEventListener("pointermove", (e) => {
  const pos = canvasPos(e);
  state.hover = null;
  for (const [name, b] of Object.entries(BUTTONS)) {
    if (inButton(pos, b)) state.hover = name;
  }
  canvas.style.cursor = state.hover ? "pointer" : "default";
});

canvas.addEventListener("pointerdown", (e) => {
  initAudio();
  const pos = canvasPos(e);
  if (state.phase === "menu" && inButton(pos, BUTTONS.start)) {
    startCountdown(state);
    return;
  }
  if (state.phase === "finished" && inButton(pos, BUTTONS.again)) {
    freshRace(true);
    return;
  }
  if (inButton(pos, BUTTONS.pause)) { togglePause(); return; }
  if (inButton(pos, BUTTONS.mute)) {
    setMuted(!isMuted());
    state.muted = isMuted();
    return;
  }
  if (state.phase === "race" && inButton(pos, BUTTONS.item)) {
    useItemQueued = true;
    return;
  }
  // Holding the left or right side of the track steers that way; a click
  // in the middle fires the held item.
  if (state.phase === "race") {
    if (pos.x < W * 0.36) mouseSteer = -1;
    else if (pos.x > W * 0.64) mouseSteer = 1;
    else useItemQueued = true;
  }
});
window.addEventListener("pointerup", () => { mouseSteer = 0; });

function readInput() {
  const left = keys["a"] || keys["arrowleft"] || mouseSteer < 0;
  const right = keys["d"] || keys["arrowright"] || mouseSteer > 0;
  return {
    up: !!(keys["w"] || keys["arrowup"]),
    down: !!(keys["s"] || keys["arrowdown"]),
    left: !!left,
    right: !!right,
    drift: !!(keys["shift"]),
    useItem: useItemQueued,
  };
}

// Deterministic staged frames for the four hand-in screenshots. Each one
// is a real state of the simulation, rendered by the same code as play.
function stageShot(name) {
  const L = state.track.length;
  const player = state.player;
  const place = (kart, p, x, speed) => {
    kart.p = p; kart.x = x; kart.speed = speed;
    kart.lap = Math.min(LAPS, Math.floor(p / L) + 1);
  };
  if (name === "grid") {
    state.phase = "countdown";
    state.countdown = 2.6;
    state.time = 0.4;
  } else if (name === "items") {
    state.phase = "race";
    state.time = 41.2;
    place(player, L + 79 * 200, 0.12, MAX_SPEED * 1.18);
    player.item = "boost";
    player.boostT = 1.7;
    player.bestLap = 38.4;
    state.banner = { text: "Ember Boost!", sub: "Item picked up — press SPACE to fire it", t: 2.4 };
    const offs = [1500, 2400, 3400, -900, -1900, -3000, 4600];
    state.karts.slice(1).forEach((k, i) =>
      place(k, player.p + offs[i], [-0.45, 0.4, -0.1, 0.5, -0.5, 0.15, 0.55][i], MAX_SPEED * 0.97));
  } else if (name === "lap") {
    state.phase = "race";
    state.time = 79.6;
    place(player, 2 * L + 500, -0.18, MAX_SPEED * 1.05);
    player.shieldT = 5;
    player.bestLap = 37.9;
    player.lastLap = 38.6;
    state.banner = { text: "FINAL LAP!", sub: "Lap 3 of 3 — one kart ahead of you", t: 2.4 };
    const offs = [1700, -1200, -2400, -3800, -5400, -7200, -9200];
    state.karts.slice(1).forEach((k, i) =>
      place(k, player.p + offs[i], [0.3, -0.5, 0.45, -0.2, 0.55, -0.45, 0.1][i], MAX_SPEED * 0.98));
  } else if (name === "finish") {
    state.phase = "finished";
    state.time = 116.4;
    place(player, 3 * L - 650, 0.05, MAX_SPEED * 1.12);
    player.finished = true;
    player.finishTime = 116.4;
    player.bestLap = 37.9;
    player.boostT = 1.2;
    const offs = [-1600, -2900, -4300, -6100, -8200, -10600, -13400];
    state.karts.slice(1).forEach((k, i) => {
      place(k, player.p + offs[i], [-0.4, 0.45, -0.15, 0.5, -0.5, 0.2, -0.3][i], MAX_SPEED * 0.96);
      if (i < 2) { k.finished = true; k.finishTime = 117.8 + i * 1.9; }
    });
  }
  // Places follow the staged progress.
  [...state.karts].sort((a, b) => b.p - a.p || b.id - a.id).forEach((k, i) => { k.place = i + 1; });
  if (name === "finish") player.place = 1;
}

const shot = params.get("shot");
if (shot) stageShot(shot);

function fitCanvas() {
  if (shot) { // screenshots are exactly 1280x480, pinned to the corner
    document.body.style.display = "block";
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    canvas.style.borderRadius = "0";
    return;
  }
  const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = `${Math.floor(W * scale)}px`;
  canvas.style.height = `${Math.floor(H * scale)}px`;
}
window.addEventListener("resize", fitCanvas);
fitCanvas();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!shot) {
    const input = readInput();
    useItemQueued = false;
    const steps = 2;
    for (let i = 0; i < steps; i++) {
      step(state, i === 0 ? input : { ...input, useItem: false }, dt / steps);
    }
    state.steerVis += (((input.right ? 1 : 0) - (input.left ? 1 : 0)) - state.steerVis) * Math.min(1, dt * 9);
    const seg = segmentAt(state.track, state.player.p);
    state.skyX += seg.curve * (state.player.speed / MAX_SPEED) * dt * 260;
    for (const ev of state.events.splice(0)) playEvent(ev);
    engineSound(
      Math.abs(state.player.speed) / MAX_SPEED,
      state.phase === "race" || state.phase === "countdown",
      state.player.boostT > 0,
    );
  }
  render(ctx, state);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
