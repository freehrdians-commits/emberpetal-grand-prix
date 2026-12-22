// Emberpetal Grand Prix — pure race logic.
//
// No DOM, no canvas, no audio: the whole simulation (track building, kart
// physics, rival AI, items, laps, checkpoints, collisions, results) lives
// here so a headless bot can drive full races in tests. Rendering reads
// this state; input arrives as a plain object each step.
//
// The circuit is a closed loop of fixed-length segments. A kart's place on
// it is `p`, a continuous progress distance that starts slightly negative
// on the grid behind the start line, so lap = floor(p / trackLength) + 1
// and crossing the line forwards or backwards moves the lap honestly —
// there is no teleport to cheat with, and sector checkpoints must be
// passed in order for a lap to count.

export const SEG = 200; // world units per track segment
export const ROAD_HALF = 1; // lateral x: road spans -1..1, grass beyond
export const LAPS = 3;
export const MAX_SPEED = 6400; // world units per second
export const RACERS = 8;

export const ITEMS = {
  boost: { name: "Ember Boost", glyph: "boost" },
  shield: { name: "Petal Shield", glyph: "shield" },
  acorn: { name: "Acorn Drop", glyph: "acorn" },
};

// The eight racers: name, kart paint, helmet, and a driving temperament.
// "You" is the player; the other seven are AI rivals with distinct pace.
export const ROSTER = [
  { name: "You", paint: "#e2483d", helmet: "#ffd166", skill: 1.0 },
  { name: "Maple", paint: "#f08c2e", helmet: "#7a2e12", skill: 0.985 },
  { name: "Juniper", paint: "#2e9e6b", helmet: "#e8f6df", skill: 0.972 },
  { name: "Wren", paint: "#3d7be2", helmet: "#ffffff", skill: 0.995 },
  { name: "Sorrel", paint: "#9b4de2", helmet: "#ffd6f2", skill: 0.958 },
  { name: "Birch", paint: "#e8e3d5", helmet: "#3d7be2", skill: 0.966 },
  { name: "Cinder", paint: "#454b57", helmet: "#e2483d", skill: 0.99 },
  { name: "Poppy", paint: "#e24d8f", helmet: "#fff3b0", skill: 0.949 },
];

// Circuit recipe: [segments, curve, hill] sections eased into each other.
// Curve sign bends the road; hill is the total rise across the section.
const SECTIONS = [
  [46, 0, 0], // start straight under the gantry
  [40, 2.2, 1300], // Ember Rise, a climbing right sweeper
  [30, 0, 700],
  [44, -3.4, -900], // Lantern Bend, tight left
  [26, 0, -1300], // the dip through the hollow
  [40, 4.2, 400], // Petal Hairpin approach
  [36, -2.0, 1600], // switchback climb
  [30, 0, 300],
  [44, 3.0, -2000], // downhill right, fastest corner
  [34, -4.6, -600], // Acorn Chicane left
  [34, 4.6, 0], // chicane right
  [38, -1.6, 900],
  [52, 0, -400], // home straight
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => t * t * (3 - 2 * t);

// Build the closed circuit. Hills must sum back to the start height, so the
// last section absorbs any rounding drift and the loop joins seamlessly.
export function buildTrack() {
  const segments = [];
  let y = 0;
  for (const [count, curve, hill] of SECTIONS) {
    const startY = y;
    const startCurve = segments.length ? segments[segments.length - 1].curve : 0;
    for (let i = 0; i < count; i++) {
      const t = (i + 1) / count;
      const yNext = startY + hill * easeInOut(t);
      segments.push({
        index: segments.length,
        curve: lerp(startCurve, curve, easeInOut(Math.min(1, t * 1.6))),
        y1: y,
        y2: yNext,
        sprites: [],
        itemRow: false,
        checkpoint: 0,
      });
      y = yNext;
    }
  }
  // Close the loop: ease the final heights back to zero.
  const n = segments.length;
  for (let i = 0; i < n; i++) {
    const seg = segments[i];
    const fix = (y * i) / n;
    seg.y1 -= fix;
    seg.y2 -= (y * (i + 1)) / n;
  }
  // Roadside dressing, placed deterministically: lanterns on the straights,
  // pines and maples on the bends, banners before the big corners.
  const rng = mulberry32(20261222);
  for (let i = 0; i < n; i++) {
    const seg = segments[i];
    if (i % 6 === 0) seg.sprites.push({ kind: "lantern", x: -1.7 });
    if (i % 6 === 3) seg.sprites.push({ kind: "lantern", x: 1.7 });
    if (rng() < 0.55) seg.sprites.push({ kind: rng() < 0.6 ? "pine" : "maple", x: -(2.4 + rng() * 2.6) });
    if (rng() < 0.55) seg.sprites.push({ kind: rng() < 0.6 ? "pine" : "maple", x: 2.4 + rng() * 2.6 });
    if (i % 26 === 13) seg.sprites.push({ kind: "banner", x: rng() < 0.5 ? -2.1 : 2.1 });
    if (i === 0) seg.sprites.push({ kind: "gantry", x: 0 });
  }
  // Item rows: eight rows a lap, three floating orbs across the road.
  for (let r = 0; r < 8; r++) {
    const idx = Math.floor(((r + 0.5) / 8) * n) % n;
    segments[idx].itemRow = true;
  }
  // Four sector checkpoints a lap; a lap counts only in order.
  for (let c = 1; c <= 4; c++) {
    segments[Math.floor((c / 4) * n) % n].checkpoint = c;
  }
  return { segments, length: n * SEG, count: n };
}

export function segmentAt(track, p) {
  const s = ((p % track.length) + track.length) % track.length;
  return track.segments[Math.floor(s / SEG) % track.count];
}

// Signed shortest distance from a to b along the loop (for rendering and
// collision checks near the start line).
export function loopDelta(track, a, b) {
  let d = (b - a) % track.length;
  if (d > track.length / 2) d -= track.length;
  if (d < -track.length / 2) d += track.length;
  return d;
}

export function newRace(seed = 1) {
  const track = buildTrack();
  const rng = mulberry32(seed * 7919 + 13);
  const karts = ROSTER.map((r, i) => {
    // Two-wide grid behind the line; the player starts last, pole is earned.
    const row = Math.floor((RACERS - 1 - i) / 2);
    const col = (RACERS - 1 - i) % 2;
    return {
      ...r,
      id: i,
      isPlayer: i === 0,
      p: -600 - row * 800,
      x: col === 0 ? -0.42 : 0.42,
      speed: 0,
      item: null,
      itemTimer: 0,
      pickupCooldown: 0,
      shieldT: 0,
      boostT: 0,
      spinT: 0,
      driftCharge: 0,
      drifting: 0,
      offroad: false,
      lap: 1,
      nextCheckpoint: 1,
      lapStart: 0,
      lastLap: null,
      bestLap: null,
      finished: false,
      finishTime: null,
      place: i + 1,
      lanePhase: rng() * Math.PI * 2,
      laneFreq: 0.00016 + rng() * 0.00012,
      wobble: rng() * 10,
    };
  });
  const boxes = [];
  for (const seg of track.segments) {
    if (!seg.itemRow) continue;
    for (const x of [-0.55, 0, 0.55]) {
      boxes.push({ seg: seg.index, p: seg.index * SEG + SEG / 2, x, taken: 0 });
    }
  }
  return {
    track,
    karts,
    player: karts[0],
    boxes,
    hazards: [],
    rng,
    phase: "menu", // menu -> countdown -> race -> finished
    paused: false,
    countdown: 0,
    time: 0,
    events: [],
    banner: null, // {text, sub, t} big centre announcements
    seed,
  };
}

export function startCountdown(state) {
  state.phase = "countdown";
  state.countdown = 3.999;
  state.banner = null;
  state.events.push({ type: "countdown" });
}

function announce(state, text, sub = "") {
  state.banner = { text, sub, t: 2.4 };
}

export function standings(state) {
  return [...state.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.p - a.p || b.id - a.id;
  });
}

function refreshPlaces(state) {
  standings(state).forEach((k, i) => { k.place = i + 1; });
}

function giveItem(state, kart) {
  // Racers further back draw stronger help: last place often finds a boost.
  const roll = state.rng();
  const back = kart.place / RACERS;
  let item = "acorn";
  if (roll < 0.3 + back * 0.35) item = "boost";
  else if (roll < 0.68) item = "shield";
  kart.item = item;
  kart.itemTimer = kart.isPlayer ? 0 : 1.2 + state.rng() * 2.4;
  if (kart.isPlayer) {
    state.events.push({ type: "pickup", item });
    announce(state, ITEMS[item].name + "!", "Press SPACE or click to use it");
  }
}

export function useItem(state, kart) {
  if (!kart.item || kart.spinT > 0 || state.phase !== "race") return false;
  const item = kart.item;
  kart.item = null;
  kart.pickupCooldown = 2.5; // breathe between orbs
  if (item === "boost") {
    kart.boostT = Math.max(kart.boostT, 2.2);
    if (kart.isPlayer) state.events.push({ type: "boost" });
  } else if (item === "shield") {
    kart.shieldT = 7;
    if (kart.isPlayer) state.events.push({ type: "shield" });
  } else if (item === "acorn") {
    state.hazards.push({ p: kart.p - 420, x: kart.x, owner: kart.id, age: 0 });
    if (kart.isPlayer) state.events.push({ type: "drop" });
  }
  return true;
}

// One simulation step. input: {up, down, left, right, drift, useItem}
// for the player; rivals drive themselves. dt is clamped by the caller.
export function step(state, input, dt) {
  if (state.paused) return;
  if (state.banner) {
    state.banner.t -= dt;
    if (state.banner.t <= 0) state.banner = null;
  }
  if (state.phase === "countdown") {
    const before = Math.ceil(state.countdown);
    state.countdown -= dt;
    const after = Math.ceil(state.countdown);
    if (after !== before && after >= 1) state.events.push({ type: "beep", n: after });
    // Racers rev on the grid; nobody moves until GO.
    for (const k of state.karts) k.speed = 0;
    if (state.countdown <= 0) {
      state.phase = "race";
      state.time = 0;
      for (const k of state.karts) k.lapStart = 0;
      announce(state, "GO!", "3 laps — first across the line wins");
      state.events.push({ type: "go" });
    }
    return;
  }
  if (state.phase !== "race") return;
  state.time += dt;

  for (const box of state.boxes) if (box.taken > 0) box.taken -= dt;
  for (const hz of state.hazards) hz.age += dt;
  state.hazards = state.hazards.filter((hz) => hz.age < 25);

  if (input.useItem) useItem(state, state.player);

  for (const kart of state.karts) {
    kart.pickupCooldown = Math.max(0, kart.pickupCooldown - dt);
    if (kart.isPlayer) drivePlayer(state, kart, input, dt);
    else driveRival(state, kart, dt);
  }
  collideKarts(state, dt);
  checkPickups(state);
  checkHazards(state);
  for (const kart of state.karts) updateLap(state, kart);
  refreshPlaces(state);

  const player = state.player;
  if (player.finished && state.phase === "race") {
    state.phase = "finished";
    const won = player.place === 1;
    announce(
      state,
      won ? "1ST PLACE — YOU WIN!" : `FINISHED ${ordinal(player.place)}`,
      won ? "The Emberpetal Cup is yours" : "Press R to race again",
    );
    state.events.push({ type: won ? "win" : "finish", place: player.place });
  }
}

export function ordinal(n) {
  return n + (["th", "st", "nd", "rd"][n % 10 <= 3 && Math.floor(n / 10) !== 1 ? n % 10 : 0] || "th");
}

function topSpeedFor(state, kart) {
  let top = MAX_SPEED * (kart.isPlayer ? 1 : kart.skill);
  if (kart.boostT > 0) top *= 1.38;
  if (Math.abs(kart.x) > ROAD_HALF) top = Math.min(top, MAX_SPEED * 0.46);
  return top;
}

function drivePlayer(state, kart, input, dt) {
  const seg = segmentAt(state.track, kart.p);
  const speedRatio = kart.speed / MAX_SPEED;
  if (kart.spinT > 0) {
    kart.spinT -= dt;
    kart.speed = Math.max(0, kart.speed - MAX_SPEED * 1.6 * dt);
  } else {
    const top = topSpeedFor(state, kart);
    if (input.up) kart.speed += MAX_SPEED * 0.62 * dt * (kart.boostT > 0 ? 1.7 : 1);
    else kart.speed -= MAX_SPEED * 0.34 * dt;
    if (input.down) kart.speed -= MAX_SPEED * 1.15 * dt;
    if (kart.speed > top) kart.speed = Math.max(top, kart.speed - MAX_SPEED * 0.9 * dt);
    kart.speed = clamp(kart.speed, -MAX_SPEED * 0.18, MAX_SPEED * 1.45);

    const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const wantDrift = input.drift && steer !== 0 && speedRatio > 0.42;
    if (wantDrift) {
      kart.drifting = steer;
      kart.driftCharge += dt;
      kart.x += steer * dt * 1.7;
      kart.speed -= MAX_SPEED * 0.05 * dt;
    } else {
      if (kart.drifting !== 0) {
        // Releasing a held drift pays out a mini-turbo.
        if (kart.driftCharge > 0.45) {
          kart.boostT = Math.max(kart.boostT, kart.driftCharge > 1.4 ? 1.5 : 0.85);
          state.events.push({ type: "miniturbo", big: kart.driftCharge > 1.4 });
        }
        kart.drifting = 0;
        kart.driftCharge = 0;
      }
      kart.x += steer * dt * (0.55 + speedRatio * 1.75);
    }
    // The bend throws the kart wide; steering into it is the game.
    kart.x -= seg.curve * speedRatio * speedRatio * dt * 0.34;
  }
  kart.boostT = Math.max(0, kart.boostT - dt);
  kart.shieldT = Math.max(0, kart.shieldT - dt);
  kart.offroad = Math.abs(kart.x) > ROAD_HALF;
  if (Math.abs(kart.x) > 1.78) {
    kart.x = Math.sign(kart.x) * 1.78;
    kart.speed *= 1 - 1.8 * dt;
    if (kart.isPlayer && speedRatio > 0.3) state.events.push({ type: "barrier" });
  }
  kart.p += kart.speed * dt;
}

function driveRival(state, kart, dt) {
  const track = state.track;
  const seg = segmentAt(track, kart.p);
  const ahead = segmentAt(track, kart.p + 2600);
  if (kart.spinT > 0) {
    kart.spinT -= dt;
    kart.speed = Math.max(0, kart.speed - MAX_SPEED * 1.6 * dt);
  } else {
    // Pace: skill, corner caution, and a gentle rubber band so the pack
    // stays a race without ever teleporting anyone.
    const gap = state.player.p - kart.p;
    const band = clamp(1 + gap / 90000, 0.94, 1.07);
    let target = MAX_SPEED * kart.skill * band;
    target *= 1 - Math.min(0.34, Math.abs(ahead.curve) * 0.062);
    if (kart.boostT > 0) target *= 1.36;
    if (Math.abs(kart.x) > ROAD_HALF) target = Math.min(target, MAX_SPEED * 0.46);
    const accel = kart.speed < target ? MAX_SPEED * 0.55 : MAX_SPEED * 1.1;
    kart.speed += clamp(target - kart.speed, -accel * dt, accel * dt);

    // Racing line: drift toward the inside of the coming bend, weave a
    // little on the straights, and sidestep acorns when seen in time.
    let lane = clamp(-ahead.curve * 0.16, -0.62, 0.62);
    lane += Math.sin(kart.p * kart.laneFreq + kart.lanePhase) * 0.3;
    for (const hz of state.hazards) {
      const d = loopDelta(track, kart.p, hz.p);
      if (d > 0 && d < 1500 && Math.abs(hz.x - kart.x) < 0.4) {
        lane = clamp(hz.x + (kart.x >= hz.x ? 0.62 : -0.62), -0.85, 0.85);
      }
    }
    kart.x += clamp(lane - kart.x, -dt * 1.5, dt * 1.5);
    kart.x -= seg.curve * (kart.speed / MAX_SPEED) ** 2 * dt * 0.16;
    kart.x = clamp(kart.x, -1.6, 1.6);

    if (kart.item) {
      kart.itemTimer -= dt;
      if (kart.itemTimer <= 0) useItem(state, kart);
    }
  }
  kart.boostT = Math.max(0, kart.boostT - dt);
  kart.shieldT = Math.max(0, kart.shieldT - dt);
  kart.offroad = Math.abs(kart.x) > ROAD_HALF;
  kart.p += kart.speed * dt;
}

function collideKarts(state, dt) {
  const ks = state.karts;
  for (let i = 0; i < ks.length; i++) {
    for (let j = i + 1; j < ks.length; j++) {
      const a = ks[i], b = ks[j];
      const dp = a.p - b.p;
      if (Math.abs(dp) > 300) continue;
      const dx = a.x - b.x;
      if (Math.abs(dx) > 0.34) continue;
      // Shoulder to shoulder: shove apart, the kart behind loses pace.
      const push = (0.34 - Math.abs(dx)) * Math.sign(dx || (i % 2 ? 1 : -1));
      a.x = clamp(a.x + push * 0.5, -1.78, 1.78);
      b.x = clamp(b.x - push * 0.5, -1.78, 1.78);
      const behind = dp < 0 ? a : b;
      const front = dp < 0 ? b : a;
      if (behind.speed > front.speed) behind.speed = front.speed * 0.985;
      if ((a.isPlayer || b.isPlayer) && Math.abs(dp) < 200) {
        state.events.push({ type: "bump" });
      }
    }
  }
}

function checkPickups(state) {
  for (const kart of state.karts) {
    if (kart.item || kart.spinT > 0 || kart.pickupCooldown > 0) continue;
    for (const box of state.boxes) {
      if (box.taken > 0) continue;
      // Boxes sit at a fixed loop position; a kart collects one by being
      // on its row, in its lane, on any lap.
      const s = ((kart.p % state.track.length) + state.track.length) % state.track.length;
      if (Math.abs(loopDelta(state.track, s, box.p)) < 260 && Math.abs(kart.x - box.x) < 0.34) {
        box.taken = 6;
        giveItem(state, kart);
        break;
      }
    }
  }
}

function checkHazards(state) {
  for (const hz of state.hazards) {
    for (const kart of state.karts) {
      if (kart.spinT > 0) continue;
      const d = loopDelta(state.track, hz.p, kart.p);
      if (Math.abs(d) < 240 && Math.abs(kart.x - hz.x) < 0.3) {
        hz.age = 99; // consumed either way
        if (kart.shieldT > 0) {
          kart.shieldT = 0;
          if (kart.isPlayer) {
            announce(state, "Shield saved you!", "The acorn bounced off");
            state.events.push({ type: "shieldblock" });
          }
        } else {
          kart.spinT = 1.5;
          kart.boostT = 0;
          if (kart.isPlayer) {
            announce(state, "Acorn spin-out!", "Steer clear of dropped acorns");
            state.events.push({ type: "spin" });
          }
        }
      }
    }
  }
  state.hazards = state.hazards.filter((hz) => hz.age < 25);
}

function updateLap(state, kart) {
  const L = state.track.length;
  // Sector checkpoints in order: 1, 2, 3, then the line (4) closes a lap.
  const s = ((kart.p % L) + L) % L;
  const sector = Math.floor(s / (L / 4)) + 1; // 1..4
  if (kart.nextCheckpoint <= 3 && sector > kart.nextCheckpoint) {
    kart.nextCheckpoint = sector;
  }
  // Lap 1 runs from the grid to the first full circuit: crossing the
  // line at p=0 starts the race, it does not complete a lap.
  const lapNow = Math.floor(Math.max(0, kart.p) / L) + 1;
  if (lapNow > kart.lap && kart.nextCheckpoint >= 3) {
    const lapTime = state.time - kart.lapStart;
    kart.lastLap = lapTime;
    if (kart.bestLap === null || lapTime < kart.bestLap) kart.bestLap = lapTime;
    kart.lapStart = state.time;
    kart.lap = lapNow;
    kart.nextCheckpoint = 1;
    if (kart.isPlayer && lapNow <= LAPS) {
      announce(
        state,
        lapNow === LAPS ? "FINAL LAP!" : `LAP ${lapNow} / ${LAPS}`,
        `Last lap ${formatTime(lapTime)}`,
      );
      state.events.push({ type: "lap", lap: lapNow });
    }
  } else if (lapNow < kart.lap) {
    // Reversing back over the line un-counts the lap, honestly.
    kart.lap = lapNow;
    kart.nextCheckpoint = 3;
  }
  if (!kart.finished && kart.p >= LAPS * L && kart.nextCheckpoint >= 1) {
    kart.finished = true;
    kart.finishTime = state.time;
    kart.lap = LAPS;
  }
}

export function formatTime(t) {
  if (t === null || t === undefined || !Number.isFinite(t)) return "--:--.-";
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}
