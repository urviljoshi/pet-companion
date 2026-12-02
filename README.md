# Pet Companion

Turn your own pet into a pixel-art desktop companion that walks on your taskbar

A friendly, open-source desktop pet built with Electron. Start with Pixel Blob, or bring your own pet to life.

## Download

**Windows:** grab **[Pet-Companion-Setup.exe from the latest release](https://github.com/urviljoshi/desktop-companion/releases/latest)** and run it. No Node.js needed.

> Windows may show *"Windows protected your PC"* because the app isn't code-signed yet. Click **More info → Run anyway**.

After installing, your pet appears on the taskbar. Right-click the tray icon (by the clock) to add your own pet, choose pets, change size or turn on start at login.

macOS / Linux: run from source (below) for now.

## Features

- Walks and runs along your taskbar.
- Keep multiple pets on screen at once.
- Click to play, or drag & drop your pet and watch gravity bring it back down.
- Falls asleep when you're away from your computer.
- Click-through on transparent pixels keeps your desktop accessible.
- Tray menu to choose pets, change size, start at login, and open the pets folder.
- Bundled example **Pixel Blob**, ready to keep you company.

## Run from source

Requires **Node.js 20+** and Git.

```bash
git clone https://github.com/urviljoshi/desktop-companion.git
cd desktop-companion
npm install
npm start
```

Use the tray menu to choose your companions and adjust their size.

## Prompts: turn photos of your pet into sprite sheets

These prompts work well with ChatGPT image generation, and should work with any image model that accepts reference photos. Use **one chat** for the whole set so the character stays consistent.

**Step 1: upload 2–4 clear photos of your pet** (side view, front view, full body) and send:

```text
Create a pixel-art game character based on the pet in these photos. Keep its real
colours, markings, ear shape, tail shape and proportions so it is clearly recognisable.
Style: detailed 16-bit pixel art, clean dark outline, soft shading, cute but realistic.
Full body, side view, facing RIGHT. Transparent background.
```

**Step 2: ask for each sheet** with this template, swapping in one action from the table below:

```text
Using the exact same pixel-art character, create a sprite sheet of it <ACTION>.

Layout rules (important):
- 8 frames in a grid of 4 columns x 2 rows, read left-to-right, top-to-bottom
- square image, transparent background (no floor, no shadow box, no text, no numbers)
- the character faces RIGHT in every frame
- the character is the same size in every frame and in every sheet I ask for
- each frame is centred in its cell with empty space around it; frames must not touch
- the frames form a smooth animation, and the last frame flows back into the first
```

| Sheet | `<ACTION>` | Slot in the app |
|---|---|---|
| Idle | `standing still and breathing gently, blinking once, small ear and tail movements (seamless loop)` | Idle ✱ |
| Walk | `walking at a relaxed pace, a full walk cycle with natural leg movement (seamless loop)` | Walk ✱ |
| Run | `running happily with its tongue out, a full gallop cycle (seamless loop)` | Run |
| Sleep | `curled up asleep, slow breathing, with small "z z" letters floating up in some frames (seamless loop)` | Sleep |
| Alert | `standing alert, looking around curiously and barking once (loop)` | Alert |
| Playful | `being playful: play bow, little jump, tail wagging, happy face (loop)` | Play |
| Sit & lie | `going from standing → sitting → lying down (frames 1–4), resting, then getting back up to standing (frames 5–8)` | Rest |
| Poses | `in 8 different single poses: standing, blinking, sitting, lying, happy, play bow, jumping with paws tucked, sleeping` | Drag (pick the jumping frame) |

✱ required. Everything else is optional, and the pet uses whatever you give it.

**Tips**
- If a sheet comes back with a white or checkered background instead of real transparency, reply: *"Make the background truly transparent (PNG alpha), no checkerboard."*
- If the pet looks bigger or smaller than in the other sheets, use the **Size fix** slider in the app instead of regenerating.
- A bad frame or two is fine: click those cells in the app to skip them.
- Faint stray pixels and frames that drift a little are cleaned up automatically by the importer.

## Add your own pet

1. **Make sprite sheets.** Upload a few photos of your pet to an AI image tool (ChatGPT, Gemini, …) and ask for pixel-art sprite sheets: one 4×2 grid per action, on a transparent background. Use the [prompts above](#prompts-turn-photos-of-your-pet-into-sprite-sheets). Only **Idle** and **Walk** are required.

2. **Tray → Add a pet…** Give your pet a name and drop each sheet onto its slot. The importer cleans up the AI output for you: it removes stray pixels, lines up frames that drift, and keeps your pet the same size in every animation. A live preview shows your pet walking. Click cells to skip bad frames, and use **Size fix** if one sheet came out bigger or smaller than the others.

3. **Save pet.** Your pet appears on your desktop right away. Pick which pets are out from the tray menu.

> Prefer the command line? `npm run import -- --config path/to/import.json` does the same thing in batch. See [docs/IMPORTING.md](docs/IMPORTING.md).

## Animations

Only `idle` and `walk` are required; other animations add personality.

| Animation | Required? | Purpose |
|---|---|---|
| `idle` | Yes | Standing, breathing, blinking. |
| `walk` | Yes | Wandering along the taskbar. |
| `run` | No | Occasional zoomies. |
| `sleep` | No | Sleeping while you're away or after a rest. |
| `lieDown` | No | Transition into resting. |
| `lie` | No | Resting while lying down. |
| `getUp` | No | Standing up again. |
| `alert` | No | Looking around or reacting. |
| `play` | No | Playing when clicked. |
| `drag` | No | Being carried with the mouse. |
| `fall` | No | Falling back to the taskbar. |

See the [pet pack format](docs/PET_FORMAT.md) for sprite dimensions, manifest fields, and animation fallbacks.

## Building installers

After installing dependencies, run:

```bash
npm run dist
```

Electron Builder creates a platform-specific installer in `dist/`: NSIS for Windows, DMG for macOS, or AppImage for Linux.

## Privacy

Custom packs in `./pets/*` (except the bundled `pixel-blob` example) and source art in `raw/` are git-ignored, so your pet's pictures stay out of commits by default. The folder's `README.md` is also kept in version control.

## Contributing

PRs are welcome! Share pet packs only if you own the art.

## License

[MIT](LICENSE) © 2026 Pet Companion contributors.
