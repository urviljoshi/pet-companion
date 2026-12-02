#!/usr/bin/env node
'use strict';

// An original pixel pet, drawn directly into RGBA buffers without antialiasing.
const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

const SIZE = 48;
const OUTPUT = path.join(__dirname, '..', 'pets', 'pixel-blob');
const COLORS = {
  outline: [29, 66, 76, 255],
  body: [99, 221, 173, 255],
  shade: [57, 177, 147, 255],
  light: [192, 255, 211, 255],
  eye: [24, 48, 65, 255],
  cheek: [255, 158, 167, 255],
  shadow: [57, 57, 81, 255],
};

function newFrame() {
  return Buffer.alloc(SIZE * SIZE * 4);
}

function setPixel(buffer, x, y, color) {
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  const offset = (y * SIZE + x) * 4;
  for (let channel = 0; channel < 4; channel++) {
    buffer[offset + channel] = color[channel];
  }
}

function fillRect(buffer, x, y, width, height, color) {
  for (let row = y; row < y + height; row++) {
    for (let col = x; col < x + width; col++) {
      setPixel(buffer, col, row, color);
    }
  }
}

function fillEllipse(buffer, cx, cy, rx, ry, color) {
  for (let y = Math.ceil(cy - ry); y <= Math.floor(cy + ry); y++) {
    for (let x = Math.ceil(cx - rx); x <= Math.floor(cx + rx); x++) {
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) {
        setPixel(buffer, x, y, color);
      }
    }
  }
}

function drawGlyph(buffer, x, y, rows, color) {
  rows.forEach((row, dy) => {
    [...row].forEach((pixel, dx) => {
      if (pixel === '#') setPixel(buffer, x + dx, y + dy, color);
    });
  });
}

function drawEyes(buffer, x, y, expression) {
  for (const eyeX of [x, x + 8]) {
    if (expression === 'closed') {
      fillRect(buffer, eyeX - 1, y + 1, 5, 1, COLORS.eye);
    } else if (expression === 'happy') {
      drawGlyph(buffer, eyeX - 1, y, [
        '..#..',
        '.#.#.',
        '#...#',
      ], COLORS.eye);
    } else if (expression === 'surprised') {
      fillEllipse(buffer, eyeX + 1, y + 2, 2, 3, COLORS.eye);
      setPixel(buffer, eyeX + 1, y + 1, COLORS.light);
    } else {
      fillRect(buffer, eyeX, y, 2, 3, COLORS.eye);
    }
  }
  if (expression === 'surprised') {
    fillEllipse(buffer, x + 6, y + 8, 1, 2, COLORS.eye);
  } else if (expression === 'happy') {
    drawGlyph(buffer, x + 4, y + 5, ['#.#', '.#.'], COLORS.eye);
  }
}

function drawBlob(options = {}) {
  const {
    width = 34, height = 32, bottom = 47, cx = 23,
    expression = 'normal', z = false, held = false,
  } = options;
  const buffer = newFrame();
  const rx = (width - 1) / 2;
  const ry = (height - 1) / 2;
  const cy = bottom - ry;
  const top = bottom - height + 1;

  // A crisp ground shadow anchors even airborne poses to the frame's baseline.
  fillEllipse(buffer, 23, 46, bottom < 44 ? 9 : 13, 1, COLORS.shadow);
  fillEllipse(buffer, cx, cy, rx, ry, COLORS.outline);
  fillEllipse(buffer, cx, cy, rx - 2, ry - 2, COLORS.shade);
  fillEllipse(buffer, cx - 1, cy - 2, rx - 3, ry - 4, COLORS.body);

  // The offset face and leading cheek establish a right-facing silhouette.
  const eyeX = Math.round(cx + 1);
  const eyeY = Math.round(top + height * 0.45);
  drawEyes(buffer, eyeX, eyeY, expression);
  fillRect(buffer, eyeX + 10, eyeY + 5, 3, 1, COLORS.cheek);
  fillRect(buffer, Math.round(cx - rx * 0.5), top + 5, 4, 2, COLORS.light);
  setPixel(buffer, Math.round(cx - rx * 0.5) - 1, top + 7, COLORS.light);

  if (held) {
    // A little pinched tip makes the long body look suspended from its top.
    fillRect(buffer, cx - 2, top - 3, 5, 5, COLORS.outline);
    fillRect(buffer, cx - 1, top - 2, 3, 5, COLORS.body);
  }
  if (z) {
    drawGlyph(buffer, 31, top - 11, [
      '#####',
      '...#.',
      '..#..',
      '.#...',
      '#####',
    ], COLORS.outline);
  }
  return buffer;
}

function writeStrip(filename, poses) {
  const png = new PNG({ width: SIZE * poses.length, height: SIZE });
  poses.forEach((pose, frameIndex) => {
    const frame = drawBlob(pose);
    for (let y = 0; y < SIZE; y++) {
      const source = y * SIZE * 4;
      const target = (y * png.width + frameIndex * SIZE) * 4;
      frame.copy(png.data, target, source, source + SIZE * 4);
    }
  });
  fs.writeFileSync(path.join(OUTPUT, filename), PNG.sync.write(png, { colorType: 6 }));
}

function main() {
  fs.mkdirSync(OUTPUT, { recursive: true });
  writeStrip('idle.png', [
    { width: 34, height: 32 },
    { width: 33, height: 34 },
    { width: 34, height: 32, expression: 'closed' },
    { width: 36, height: 30 },
  ]);
  writeStrip('walk.png', [
    { width: 37, height: 27, cx: 22 },
    { width: 29, height: 35, bottom: 43, cx: 24 },
    { width: 32, height: 31, bottom: 40, cx: 25 },
    { width: 38, height: 25, cx: 24 },
  ]);
  writeStrip('run.png', [
    { width: 40, height: 24, cx: 22 },
    { width: 26, height: 39, bottom: 43, cx: 24 },
    { width: 36, height: 25, bottom: 36, cx: 26 },
    { width: 41, height: 22, cx: 24 },
  ]);
  writeStrip('sleep.png', [
    { width: 39, height: 18, expression: 'closed' },
    { width: 40, height: 19, expression: 'closed', z: true },
  ]);
  writeStrip('rest.png', [
    { width: 34, height: 32, expression: 'closed' },
    { width: 37, height: 25, expression: 'closed' },
    { width: 39, height: 18, expression: 'closed' },
  ]);
  writeStrip('play.png', [
    { width: 39, height: 25, expression: 'happy' },
    { width: 29, height: 35, bottom: 40, expression: 'happy' },
    { width: 33, height: 29, bottom: 31, expression: 'happy' },
    { width: 37, height: 27, expression: 'happy' },
  ]);
  writeStrip('drag.png', [
    { width: 25, height: 42, cx: 22, expression: 'surprised', held: true },
    { width: 27, height: 40, cx: 24, expression: 'surprised', held: true },
  ]);

  const manifest = {
    name: 'Pixel Blob',
    frameWidth: SIZE,
    frameHeight: SIZE,
    scale: 2,
    facing: 'right',
    animations: {
      idle: { file: 'idle.png', frames: 4, fps: 4 },
      walk: { file: 'walk.png', frames: 4, fps: 8 },
      run: { file: 'run.png', frames: 4, fps: 12 },
      sleep: { file: 'sleep.png', frames: 2, fps: 1 },
      lieDown: { file: 'rest.png', frames: [0, 1, 2], fps: 6, loop: false },
      lie: { file: 'rest.png', frames: [2], fps: 1 },
      getUp: { file: 'rest.png', frames: [2, 1, 0], fps: 6, loop: false },
      play: { file: 'play.png', frames: 4, fps: 8 },
      drag: { file: 'drag.png', frames: 2, fps: 6 },
    },
  };
  fs.writeFileSync(path.join(OUTPUT, 'pet.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Created Pixel Blob: 7 PNG strips, 23 drawn frames, 9 animations in ${OUTPUT}`);
}

if (require.main === module) main();
