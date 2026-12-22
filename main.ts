// Emberpetal Grand Prix — hand-in program (Node 22, standard library only).
//
// The game is the game/ folder beside this file: plain static files a
// desktop browser plays offline (game/index.html and its ES modules, no
// library, no network request). This program copies game/ and screenshots/
// to /output — MAKEFUN_OUTPUT_DIR stands in for /output outside the
// grader — and writes /output/dossier.json, the summary the judge reads,
// with the vendored make.fun library.
//
// Play it locally:  node serve.ts   then open http://localhost:8080
// Hand it in:       mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, DossierError } from "./vendor/makefun-game.ts";
import type { DossierCaps } from "./vendor/makefun-game.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

// The competition's caps: screenshots at most 4 and 256 KiB each, game/
// within 993 entries and 48 MiB, paths within 1000 bytes.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function handIn(): void {
  // Fail loudly here rather than handing in a game that cannot start:
  // the judge's first click is game/index.html.
  if (!existsSync(join(here, "game", "index.html"))) {
    throw new Error("game/index.html is missing beside main.ts");
  }
  mkdirSync(out, { recursive: true });
  cpSync(join(here, "game"), join(out, "game"), { recursive: true });
  mkdirSync(join(out, "screenshots"), { recursive: true });
  if (existsSync(join(here, "screenshots"))) {
    cpSync(join(here, "screenshots"), join(out, "screenshots"), {
      recursive: true,
    });
  }
  writeFileSync(join(out, "dossier.json"), buildDossier(out, caps));
  console.log("Emberpetal Grand Prix handed in: game/, screenshots/, dossier.json");
}

try {
  handIn();
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // The grader keeps a run's output from us, so a local run is where a
  // refusal is read before submitting: name it plainly and fail.
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  console.error(
    "Check the caps: 3-4 screenshots of at most 256 KiB, game/ within " +
      "993 entries and 48 MiB, game/index.html present.",
  );
  process.exitCode = 1;
}
