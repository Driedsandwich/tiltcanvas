# TiltCanvas

**[Play it](https://driedsandwich.github.io/tiltcanvas/) · [Demo video](https://youtu.be/ESVNlpac_BQ)**

Drop a picture into TiltCanvas and the browser turns it into a 3D marble run. A local depth model estimates the shape of the scene, TiltCanvas finds a summit and a goal, and a route check repairs terrain that would otherwise trap the marble. Tilt the board to reach the goal, then share the level as a link.

Built during SourceHacks V1 (Dec 12–13, 2026).

## Run it

Use Node 20.9+ (the latest patch release of your Node version is recommended).

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

The first test run downloads the model. To run the rest of the suite without a network connection once the npm dependencies are installed, use `TILTCANVAS_SKIP_MODEL=1 npm test`. The production site lives in `dist/`. Vite uses a relative base so it can be served under a subpath. To publish it on GitHub Pages, choose **GitHub Actions** as the Pages source. The included workflow builds, tests, and deploys when you push to `main` or launch it manually.

## How it works

1. **Depth model.** Transformers.js runs the Apache-2.0 [Depth Anything V2 Small ONNX model](https://huggingface.co/onnx-community/depth-anything-v2-small) using q8 weights (27.3 MB). The browser worker tries hardware WebGPU and falls back to WebAssembly. Node uses the local ONNX CPU backend. The first run shows download progress and caches the model.
2. **Height map.** The core resamples the relative depth to a 128 × 128 grid, trims extreme values, applies a Gaussian blur, and normalizes the elevation to a fraction of board width. The picture stays on the terrain as its texture.
3. **Start and goal.** A deterministic search favors a high plateau and a distant low basin.
4. **Route check.** Breadth-first search allows downhill moves and limits uphill slope. If the goal is unreachable, Dijkstra’s algorithm finds a corridor that balances route length and excavation cost. The core reshapes the corridor and checks it again.
5. **2.5D physics.** The integrator samples bilinear height and gradient, projects gravity and tilt onto the surface, and applies friction. It advances with substeps of at most 1/120 second. The game uses retaining walls. The library also supports open edges and reports a fall.

## Play and share

- Use **arrow keys** or **WASD** to tilt. With a mouse, drag the board in the direction you want to roll. On touch, use the joystick or enable motion controls and grant permission if prompted. Hold the device in a neutral position when enabling motion controls.
- The timer starts with the first tilt. Use **Restart** to reset it, **Show path** for the verified route, or **Show depth** to swap the picture for its depth visualization.
- **Easy mode** checks a lower uphill limit (0.24 in place of 0.42), repairs if needed, and slows the marble. Reduced-motion mode skips the rise and sweep and keeps framing steady.
- For browser automation and agents, `window.TiltCanvas.state()` returns the phase, elapsed time, marble position and velocity, start, goal, and the verified route in grid cells. It only reads state.
- **Share level** puts compressed Level JSON in a URL fragment. The link opens directly with a contour texture and plays without fetching the model. **Download level JSON** saves the same level for tools or editing.

## Privacy

Pictures are decoded and processed on the device. The app fetches its assets and public model files, and sends no picture bytes or analytics. Shared links contain terrain heights, coordinates, game settings, and source credit. The original image stays on the device. User uploads get a generic credit by default.

## CLI

After `npm ci`, run the script directly with `node` or run `npm link` to make `tiltcanvas` available on your path.

```sh
node bin/tiltcanvas.mjs level public/samples/mountain.png -o mountain.json
tiltcanvas level photo.jpg -o level.json --size 128 --invert
tiltcanvas check level.json
```

`level` accepts local PNG or JPEG files and integer grid sizes from 2 to 256. `check` prints the route length including both endpoints and reports any repair it tried. Checking leaves the input file as supplied. The exit code is **0** for a verified route, **2** if the level remains unsolvable after repair, and **1** for invalid input or another runtime error. Node stores model files in `~/.cache/tiltcanvas`. Set `TILTCANVAS_MODEL_CACHE` to choose another directory.

## MCP

Run the local stdio server through an MCP client. Replace the example path with the path to this project.

```json
{
  "mcpServers": {
    "tiltcanvas": {
      "command": "node",
      "args": ["/absolute/path/to/tiltcanvas/mcp/server.mjs"]
    }
  }
}
```

- `image_to_level {path}` returns a Level v1 from a local PNG or JPEG.
- `check_level {level}` returns a solvability flag and a path.
- `repair_level {level}` returns the resulting level, path, changed cell count, and greatest height change in board-width units.

## Library

The package exports pure TypeScript core APIs compiled to ESM. No model or renderer is imported by the core. Run `npm run build:lib` when you change core code.

```ts
import { createLevel, depthToHeight, isSolvable, repairLevel } from 'tiltcanvas'

const depth = new Float32Array([0.1, 0.9, 0.2, 0.55])
const height = depthToHeight(depth, 2, 2, { invert: false })
const { level, changedCells } = createLevel(height, 'Original drawing')
const { solvable, path } = isSolvable(level)
const tuned = repairLevel(level, 0.24)
```

See [the Level JSON Schema](schema/level.schema.json). Heights are row-major rounded integers, scaled by 4096 from board-width units. Coordinates are zero-based grid positions. The parser also checks the relationship between grid size, array length, and coordinates.

## Limits and credits

Depth is relative and the model can misread flat art, transparent areas, reflections, or perspective. The grid search verifies slope reachability. Particular routes may still take practice because the marble has momentum and can drift across a slope. WebGL 2 is required for rendering. Large shared links may be truncated by some messaging apps. The downloadable JSON preserves the complete level for the CLI, the MCP tools, and the library; the web game cannot open a JSON file.

The three sample illustrations are original TiltCanvas art, generated with `npm run samples`. TiltCanvas is MIT-licensed. Depth Anything V2 Small comes from the Depth Anything authors and ONNX Community and uses Apache-2.0. The project uses Transformers.js, ONNX Runtime, Three.js, fflate, Sharp, Vite, Vitest, and the Model Context Protocol TypeScript SDK.
