#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

const ANIMATIONS = new Set([
  'idle', 'walk', 'run', 'sleep', 'lieDown', 'lie', 'getUp',
  'alert', 'play', 'drag', 'fall',
]);
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const positiveNumber = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;

function validatePack(dir) {
  const errors = [];
  const warnings = [];
  const result = { errors, warnings };
  let pack;
  try {
    pack = JSON.parse(fs.readFileSync(path.join(dir, 'pet.json'), 'utf8'));
  } catch (error) {
    errors.push(`Cannot read or parse pet.json: ${error.message}`);
    return result;
  }
  if (!isObject(pack)) {
    errors.push('pet.json must contain an object.');
    return result;
  }
  if (typeof pack.name !== 'string' || !pack.name.trim()) {
    errors.push('name must be a nonempty string.');
  }
  for (const field of ['frameWidth', 'frameHeight']) {
    if (!positiveInteger(pack[field])) errors.push(`${field} must be a positive integer.`);
  }
  if (pack.scale !== undefined && !positiveNumber(pack.scale)) {
    errors.push('scale must be a positive number.');
  }
  if (pack.facing !== undefined && !['right', 'left'].includes(pack.facing)) {
    errors.push('facing must be "right" or "left".');
  }
  if (pack.speed !== undefined) {
    if (!isObject(pack.speed)) {
      errors.push('speed must be an object.');
    } else {
      for (const name of ['walk', 'run']) {
        const speed = pack.speed[name];
        if (speed !== undefined && (typeof speed !== 'number' || !Number.isFinite(speed) || speed < 0)) {
          errors.push(`speed.${name} must be a nonnegative number.`);
        }
      }
    }
  }
  if (!isObject(pack.animations)) {
    errors.push('animations must be an object containing idle and walk.');
    return result;
  }
  for (const name of ['idle', 'walk']) {
    if (!Object.hasOwn(pack.animations, name)) errors.push(`Missing required animation: ${name}.`);
  }

  const dimensionsValid = positiveInteger(pack.frameWidth) && positiveInteger(pack.frameHeight);
  const root = path.resolve(dir);
  const strips = new Map();

  function loadStrip(file) {
    const filename = path.resolve(root, file);
    const relative = path.relative(root, filename);
    if (path.isAbsolute(file) || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      errors.push(`${file}: file must be relative to and inside the pack folder.`);
      return null;
    }
    // Shared strips are decoded and checked only once.
    if (strips.has(filename)) return strips.get(filename);
    strips.set(filename, null);
    let png;
    try {
      const data = fs.readFileSync(filename);
      if (!data.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('not a PNG file');
      png = PNG.sync.read(data);
    } catch (error) {
      errors.push(`${file}: cannot read PNG (${error.message}).`);
      return null;
    }
    strips.set(filename, png);
    if (png.colorType !== 6) errors.push(`${file}: must be an RGBA PNG.`);
    let hasTransparency = false;
    for (let i = 3; i < png.data.length; i += 4) {
      if (png.data[i] === 0) { hasTransparency = true; break; }
    }
    if (!hasTransparency) errors.push(`${file}: background must include fully transparent pixels.`);
    if (!dimensionsValid) return png;
    if (png.height !== pack.frameHeight) {
      errors.push(`${file}: height ${png.height} must equal frameHeight ${pack.frameHeight}.`);
    }
    if (png.width % pack.frameWidth !== 0) {
      errors.push(`${file}: width ${png.width} must be a multiple of frameWidth ${pack.frameWidth}.`);
    }
    const count = Math.floor(png.width / pack.frameWidth);
    for (let frame = 0; frame < count; frame++) {
      if (!hasVisiblePixels(png, frame, 0, png.height)) {
        warnings.push(`${file}: frame ${frame} is completely transparent.`);
      }
    }
    return png;
  }

  function hasVisiblePixels(png, frame, startY, endY) {
    for (let y = startY; y < endY; y++) {
      for (let x = frame * pack.frameWidth; x < (frame + 1) * pack.frameWidth; x++) {
        if (png.data[(y * png.width + x) * 4 + 3] > 0) return true;
      }
    }
    return false;
  }

  for (const [name, animation] of Object.entries(pack.animations)) {
    if (!ANIMATIONS.has(name)) warnings.push(`Unknown animation "${name}"; the app may ignore it.`);
    if (!isObject(animation)) {
      errors.push(`${name}: animation must be an object.`);
      continue;
    }
    const { file, frames, fps, loop } = animation;
    let neededFrames = 0;
    if (Array.isArray(frames)) {
      if (frames.length === 0 || frames.some(index => !Number.isSafeInteger(index) || index < 0)) {
        errors.push(`${name}: frames must be a nonempty array of nonnegative integer indices.`);
      } else {
        neededFrames = frames.reduce((max, index) => Math.max(max, index + 1), 0);
      }
    } else if (positiveInteger(frames)) {
      neededFrames = frames;
    } else {
      errors.push(`${name}: frames must be a positive integer or an array of frame indices.`);
    }
    if (fps !== undefined && !positiveNumber(fps)) errors.push(`${name}: fps must be positive.`);
    if (loop !== undefined && typeof loop !== 'boolean') errors.push(`${name}: loop must be a boolean.`);
    if (typeof file !== 'string' || !file.trim()) {
      errors.push(`${name}: file must be a nonempty relative PNG path.`);
      continue;
    }
    const png = loadStrip(file);
    if (!png || !dimensionsValid) continue;
    const availableFrames = Math.floor(png.width / pack.frameWidth);
    if (neededFrames > availableFrames) {
      errors.push(`${name}: needs ${neededFrames} frames but ${file} contains only ${availableFrames}.`);
    }
    if (name === 'idle' && availableFrames > 0 && png.height === pack.frameHeight &&
        !hasVisiblePixels(png, 0, pack.frameHeight - 1, pack.frameHeight)) {
      warnings.push(`${file}: idle frame 0 has a transparent bottom row; feet should touch the bottom edge.`);
    }
  }
  return result;
}

function main(args) {
  let folders = args;
  if (folders.length === 0) {
    const root = path.resolve('pets');
    try {
      folders = fs.readdirSync(root, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(entry => path.join(root, entry.name));
    } catch (error) {
      console.error(`✖ Cannot list ${root}: ${error.message}`);
      process.exitCode = 1;
      return;
    }
  }
  if (folders.length === 0) console.log('⚠ No pet packs found in ./pets.');
  for (const folder of folders) {
    const { errors, warnings } = validatePack(folder);
    const icon = errors.length ? '✖' : warnings.length ? '⚠' : '✔';
    console.log(`${icon} ${folder}: ${errors.length} error(s), ${warnings.length} warning(s)`);
    for (const error of errors) console.log(`  ✖ ${error}`);
    for (const warning of warnings) console.log(`  ⚠ ${warning}`);
    if (errors.length) process.exitCode = 1;
  }
}

module.exports = { validatePack };
if (require.main === module) main(process.argv.slice(2));
