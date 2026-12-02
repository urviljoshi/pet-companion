#!/usr/bin/env node
/**
 * Import messy (e.g. AI-generated) grid sprite sheets into a clean pet pack.
 *
 *   Batch (recommended - one consistent scale for every animation):
 *     node tools/import-sheet.js --config raw/my-dog/import.json
 *
 *   Single sheet:
 *     node tools/import-sheet.js walk.png --pet my-dog --anim walk --grid 4x2 --fps 8
 *
 * What it does for each sheet:
 *   1. Drops near-invisible noise pixels (alpha below --alpha) and makes the rest fully opaque.
 *   2. Finds connected blobs of pixels and throws away specks smaller than --min-area.
 *   3. Assigns each blob to a grid cell by its centre, so frames that drift across
 *      cell borders still land in the right frame.
 *   4. Aligns every frame: horizontally on the main body's centre of mass,
 *      vertically on the lowest pixel (the feet), so the animation doesn't jitter.
 *   5. Picks ONE scale for all sheets so the pet is the same size in every animation,
 *      then downsamples each frame into a frameSize x frameSize cell.
 *   6. Writes <anim>.png strips and pet.json (see docs/PET_FORMAT.md).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { buildPet, writePet, ImportError } = require('../src/lib/importer');

// ---------- args ----------
function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function usage(msg) {
  if (msg) console.error(`Error: ${msg}\n`);
  console.error(`Usage:
  node tools/import-sheet.js --config <import.json>
  node tools/import-sheet.js <sheet.png> --pet <id> --anim <name> [options]

Single-sheet options:
  --name <text>       Display name (default: pet id)
  --grid <CxR>        Columns x rows of frames on the sheet (default 4x2)
  --cells <list>      Which grid cells to use, in order, e.g. 0,1,2,3 (default: all)
  --fps <n>           Playback speed (default 8)
  --loop false        Play once and hold the last frame
  --size <px>         Output frame size, square (default 128; ignored if the pet already exists)
  --facing left       Which way the sprites face (default right)
  --out <dir>         Where pet packs live (default ./pets)
  --alpha <0-255>     Alpha threshold for noise (default 128)
  --min-area <px>     Smallest blob to keep, in source pixels (default 60)
  --rescale           Recompute the scale instead of reusing the pet's stored one

See docs/IMPORTING.md for the config file format.`);
  process.exit(1);
}


// ---------- main ----------
function loadJob(args) {
  if (args.config) {
    const cfgPath = path.resolve(args.config);
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    const base = path.dirname(cfgPath);
    if (!cfg.id) usage('config needs an "id"');
    if (!Array.isArray(cfg.sheets) || !cfg.sheets.length) usage('config needs a non-empty "sheets" array');
    return {
      id: cfg.id,
      name: cfg.name || cfg.id,
      size: cfg.frameSize || 128,
      facing: cfg.facing || 'right',
      scaleOnScreen: cfg.scale || 1,
      speed: cfg.speed,
      outDir: path.resolve(base, cfg.out || path.relative(base, path.resolve('pets'))),
      alpha: cfg.alpha ?? 128,
      minArea: cfg.minArea ?? 60,
      margin: cfg.margin ?? 0.04,
      fixedScale: cfg.sourceScale,
      replaceAnimations: true,
      sheets: cfg.sheets.map((s) => ({ ...s, file: path.resolve(base, s.file) })),
    };
  }
  const file = args._[0];
  if (!file) usage('give a sheet PNG or --config');
  if (!args.pet) usage('--pet <id> is required');
  if (!args.anim) usage('--anim <name> is required');
  const anim = { fps: Number(args.fps || 8) };
  if (args.loop === 'false') anim.loop = false;
  return {
    id: args.pet,
    name: args.name,
    size: Number(args.size || 128),
    facing: args.facing,
    outDir: path.resolve(args.out || 'pets'),
    alpha: Number(args.alpha ?? 128),
    minArea: Number(args['min-area'] ?? 60),
    margin: 0.04,
    rescale: !!args.rescale,
    sheets: [{
      file: path.resolve(file),
      grid: args.grid || '4x2',
      cells: args.cells ? String(args.cells).split(',').map(Number) : undefined,
      output: args.anim,
      animations: { [args.anim]: anim },
    }],
  };
}

function run() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h) usage();
  const job = loadJob(args);
  const petDir = path.join(job.outDir, job.id);
  const manifestPath = path.join(petDir, 'pet.json');
  const existing = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null;
  const merge = !!existing && !job.replaceAnimations;
  if (merge) {
    // Adding a sheet to an existing pet: keep its frame size and scale so sizes match.
    job.size = existing.frameWidth;
    if (existing.sourceScale && !job.rescale) job.fixedScale = existing.sourceScale;
    job.name = job.name || existing.name;
    job.facing = job.facing || existing.facing;
    job.scaleOnScreen = existing.scale;
    job.speed = existing.speed;
  }
  let built;
  try {
    built = buildPet(job);
  } catch (err) {
    if (err instanceof ImportError) usage(err.message);
    throw err;
  }
  for (const w of built.warnings) console.warn(`⚠ ${w}`);
  const manifest = writePet(petDir, built, { merge });
  for (const s of built.sheets) {
    const anims = Object.entries(manifest.animations).filter(([, a]) => a.file === `${s.output}.png`).map(([n]) => n);
    console.log(`✔ ${s.label} → ${s.output}.png (${s.frames} frames) → ${anims.join(', ')}`);
  }
  console.log(`\nPet "${manifest.name}" written to ${petDir} (frame ${job.size}x${job.size}, source scale ${built.scale.toFixed(3)})`);
}

if (require.main === module) run();
