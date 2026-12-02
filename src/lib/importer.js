'use strict';
/**
 * Sprite-sheet importer core, shared by the CLI (tools/import-sheet.js) and the in-app "Add a pet" wizard.
 *
 * For each sheet:
 *   1. Drops near-invisible noise pixels (alpha below `alpha`) and makes the rest fully opaque.
 *   2. Finds connected blobs of pixels and throws away specks smaller than `minArea`.
 *   3. Assigns each blob to a grid cell by its centre, so frames that drift across
 *      cell borders still land in the right frame.
 *   4. Aligns every frame: horizontally on the main body's centre of mass,
 *      vertically on the lowest pixel (the feet), so the animation doesn't jitter.
 * Then picks ONE scale for all sheets so the pet is the same size in every animation,
 * and renders each sheet into a horizontal strip of size x size frames.
 */
const fs = require('fs');
const { PNG } = require('pngjs');

class ImportError extends Error {}

function readPng(file) {
  return PNG.sync.read(fs.readFileSync(file));
}

/** Threshold alpha, label 8-connected components, return per-pixel labels and component stats. */
function segment(img, alphaThreshold, minArea) {
  const { width: W, height: H, data } = img;
  const solid = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) solid[i] = data[i * 4 + 3] >= alphaThreshold ? 1 : 0;

  const labels = new Int32Array(W * H).fill(-1);
  const comps = [];
  const stack = new Int32Array(W * H);
  for (let start = 0; start < W * H; start++) {
    if (!solid[start] || labels[start] !== -1) continue;
    const id = comps.length;
    const c = { id, area: 0, minX: W, minY: H, maxX: 0, maxY: 0, sumX: 0, sumY: 0 };
    let sp = 0;
    stack[sp++] = start;
    labels[start] = id;
    while (sp) {
      const p = stack[--sp];
      const x = p % W, y = (p / W) | 0;
      c.area++; c.sumX += x; c.sumY += y;
      if (x < c.minX) c.minX = x; if (x > c.maxX) c.maxX = x;
      if (y < c.minY) c.minY = y; if (y > c.maxY) c.maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= W) continue;
          const q = ny * W + nx;
          if (solid[q] && labels[q] === -1) { labels[q] = id; stack[sp++] = q; }
        }
      }
    }
    c.cx = c.sumX / c.area; c.cy = c.sumY / c.area;
    comps.push(c);
  }
  const kept = comps.filter((c) => c.area >= minArea);
  return { labels, comps, kept };
}

/** Split a sheet into frames using a CxR grid; each frame = the blobs whose centre is in that cell. */
function extractFrames(img, opts) {
  const { cols, rows, alpha, minArea } = opts;
  const { labels, kept } = segment(img, alpha, minArea);
  const cellW = img.width / cols, cellH = img.height / rows;
  const cells = Array.from({ length: cols * rows }, () => []);
  for (const c of kept) {
    const col = Math.min(cols - 1, Math.floor(c.cx / cellW));
    const row = Math.min(rows - 1, Math.floor(c.cy / cellH));
    cells[row * cols + col].push(c);
  }
  return cells.map((compsInCell, index) => {
    if (!compsInCell.length) return { index, empty: true };
    const ids = new Set(compsInCell.map((c) => c.id));
    const body = compsInCell.reduce((a, b) => (b.area > a.area ? b : a));
    const minX = Math.min(...compsInCell.map((c) => c.minX));
    const maxX = Math.max(...compsInCell.map((c) => c.maxX));
    const minY = Math.min(...compsInCell.map((c) => c.minY));
    const maxY = Math.max(...compsInCell.map((c) => c.maxY));
    return {
      index, ids, labels, img,
      minX, maxX, minY, maxY,
      anchorX: body.cx,   // centre of mass of the main body
      anchorY: maxY + 1,  // just below the lowest pixel = the floor
    };
  });
}

/** Largest scale at which this frame still fits in a size x size cell when anchored bottom-centre. */
function maxScaleFor(frame, size, margin) {
  const usable = size * (1 - margin);
  const left = frame.anchorX - frame.minX;
  const right = frame.maxX + 1 - frame.anchorX;
  const up = frame.anchorY - frame.minY;
  return Math.min(usable / 2 / Math.max(left, 1), usable / 2 / Math.max(right, 1), usable / Math.max(up, 1));
}

/** Area-average downsample of one frame into an RGBA buffer of size x size; alpha ends up 0 or 255. */
function renderFrame(frame, size, scale, out, outX) {
  const { img, labels, ids } = frame;
  const W = img.width, H = img.height, src = img.data;
  const inv = 1 / scale;
  const outW = out.width;
  for (let oy = 0; oy < size; oy++) {
    // Source rows covered by this output row (bottom edge of the cell == anchorY).
    const sy0 = frame.anchorY - (size - oy) * inv;
    const sy1 = sy0 + inv;
    for (let ox = 0; ox < size; ox++) {
      const sx0 = frame.anchorX + (ox - size / 2) * inv;
      const sx1 = sx0 + inv;
      let total = 0, covered = 0, r = 0, g = 0, b = 0;
      for (let sy = Math.floor(sy0); sy < Math.ceil(sy1); sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        for (let sx = Math.floor(sx0); sx < Math.ceil(sx1); sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const w = wx * wy;
          total += w;
          if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
          const p = sy * W + sx;
          if (!ids.has(labels[p])) continue;
          covered += w;
          r += src[p * 4] * w; g += src[p * 4 + 1] * w; b += src[p * 4 + 2] * w;
        }
      }
      const o = (oy * outW + outX + ox) * 4;
      if (total > 0 && covered / total >= 0.5) {
        out.data[o] = Math.round(r / covered);
        out.data[o + 1] = Math.round(g / covered);
        out.data[o + 2] = Math.round(b / covered);
        out.data[o + 3] = 255;
      }
    }
  }
}

function parseGrid(grid) {
  const [cols, rows] = String(grid || '4x2').toLowerCase().split('x').map(Number);
  if (!cols || !rows || cols < 1 || rows < 1) throw new ImportError(`Bad grid "${grid}" (expected e.g. 4x2)`);
  return { cols, rows };
}

function decodeSheet(s) {
  if (s.png) return s.png;
  if (s.buffer) return PNG.sync.read(Buffer.from(s.buffer));
  if (s.file) {
    if (!fs.existsSync(s.file)) throw new ImportError(`Sheet not found: ${s.file}`);
    return readPng(s.file);
  }
  throw new ImportError('Sheet has no file or image data');
}

/**
 * Build a pet pack in memory.
 *
 * job = {
 *   id, name, size=128, facing='right', scaleOnScreen=1, speed?, alpha=128, minArea=60, margin=0.04,
 *   fixedScale?,            // force this source scale (e.g. to match an existing pet)
 *   sheets: [{
 *     file | buffer | png,  // where the sheet comes from
 *     label?,               // name used in messages (defaults to file name)
 *     grid='4x2', cells?,   // which grid cells to use, in order
 *     sizeAdjust=1, alpha?, minArea?,
 *     output,               // strip file name without .png (defaults to the first animation name)
 *     animations: { name: { frames?, fps=8, loop? } }   // or: anim + fps + loop
 *   }]
 * }
 * returns { manifest, strips: { 'walk.png': Buffer }, scale, warnings: [] }
 */
function buildPet(job) {
  const size = job.size || 128;
  const margin = job.margin ?? 0.04;
  const warnings = [];
  if (!job.sheets || !job.sheets.length) throw new ImportError('Add at least one sprite sheet');

  const sheets = job.sheets.map((s) => {
    const label = s.label || (s.file ? require('path').basename(s.file) : 'sheet');
    const { cols, rows } = parseGrid(s.grid);
    const all = extractFrames(decodeSheet(s), {
      cols, rows,
      alpha: s.alpha ?? job.alpha ?? 128,
      minArea: s.minArea ?? job.minArea ?? 60,
    });
    const cells = s.cells && s.cells.length ? s.cells : all.map((_, i) => i);
    const picked = cells.map((i) => {
      if (!Number.isInteger(i) || i < 0 || i >= all.length) throw new ImportError(`${label}: cell ${i} is outside the ${cols}x${rows} grid`);
      return all[i];
    });
    const empty = picked.filter((f) => f.empty).map((f) => f.index);
    if (empty.length) warnings.push(`${label}: cells ${empty.join(', ')} are empty and were skipped`);
    const frames = picked.filter((f) => !f.empty);
    if (!frames.length) throw new ImportError(`${label}: no frames found - is the background transparent?`);
    const animations = s.animations || { [s.anim]: { fps: s.fps ?? 8, ...(s.loop === false ? { loop: false } : {}) } };
    const output = s.output || Object.keys(animations)[0];
    if (!output || output === 'undefined') throw new ImportError(`${label}: needs an animation name`);
    return { ...s, label, frames, output, animations };
  });

  // One scale for the whole pet; sizeAdjust corrects a sheet the AI drew bigger/smaller than the rest.
  const fitting = Math.min(...sheets.flatMap((s) => s.frames.map((f) => maxScaleFor(f, size, margin) / (s.sizeAdjust || 1))));
  const scale = job.fixedScale || fitting;
  if (scale > fitting * 1.001) warnings.push('Some frames are larger than the existing scale allows and will be clipped');

  const manifest = {
    name: job.name || job.id,
    frameWidth: size,
    frameHeight: size,
    scale: job.scaleOnScreen || 1,
    facing: job.facing || 'right',
    ...(job.speed ? { speed: job.speed } : {}),
    sourceScale: Number(scale.toFixed(5)),
    animations: {},
  };
  const strips = {};
  for (const s of sheets) {
    const strip = new PNG({ width: size * s.frames.length, height: size });
    strip.data.fill(0);
    s.frames.forEach((f, i) => renderFrame(f, size, scale * (s.sizeAdjust || 1), strip, i * size));
    const fileName = `${s.output}.png`;
    strips[fileName] = PNG.sync.write(strip);
    for (const [animName, a] of Object.entries(s.animations)) {
      const entry = { file: fileName, frames: a.frames ?? s.frames.length, fps: a.fps ?? 8 };
      if (a.loop === false) entry.loop = false;
      manifest.animations[animName] = entry;
    }
  }
  return { manifest, strips, scale, warnings, sheets: sheets.map((s) => ({ label: s.label, output: s.output, frames: s.frames.length })) };
}

/** Write a built pet to disk. With merge=true, keeps other animations already in pet.json. */
function writePet(dir, built, { merge = false } = {}) {
  const path = require('path');
  fs.mkdirSync(dir, { recursive: true });
  const manifestPath = path.join(dir, 'pet.json');
  let manifest = built.manifest;
  if (merge && fs.existsSync(manifestPath)) {
    const existing = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest = { ...existing, ...built.manifest, animations: { ...existing.animations, ...built.manifest.animations } };
  }
  for (const [name, buf] of Object.entries(built.strips)) fs.writeFileSync(path.join(dir, name), buf);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

module.exports = { ImportError, buildPet, writePet, segment, extractFrames, renderFrame, maxScaleFor, parseGrid };
