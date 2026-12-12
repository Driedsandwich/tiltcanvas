# TiltCanvas build notes

## Verified

- Clean `npm ci` and production build on Node 20.20.2.
- Depth conversion, deterministic marker placement, slope search, channel repair, physics, URL fragments, and schema validation in Vitest.
- Real browser WebAssembly inference from a built-in illustration and a local PNG. Chromium played the production site under `/tiltcanvas/dist/`, showed model download progress, populated Cache Storage, downloaded Level JSON, and loaded a shared fragment with zero model requests.
- Keyboard-only completion of a flat shared level, mouse tilt, keyboard restart, path and depth controls, reduced motion, a joystick test with emulated mobile touch, and orientation controls with simulated permission and sensor events.
- Real CLI generation and checking, including `--size 48 --invert`. All three MCP tools exercised over stdio, including local image inference and the invalid-path error.

## Measurements

Test machine used Linux x86-64 with an Intel N100 CPU. Node timings cover depth preprocessing, ONNX evaluation, and depth output conversion. Model download, session initialization, file decoding, and route search were timed separately or excluded from the inference time.

| Measurement | Result |
| --- | --- |
| Full Vitest suite | 46 passed across 4 files, 3.61 s |
| Offline-skip suite | 45 passed, 1 model test skipped |
| q8 ONNX weights downloaded | 27,258,801 bytes (27.26 MB) |
| Mountain dusk, Node 20 model test | 2.21 s inference, 0.76 s to initialize the cached model, 194 route cells |
| Spiral sketch, Node 20 CLI | 3.45 s inference, 45 route cells at grid size 48 with inversion |
| Cold browser generation, Mountain dusk | 19.63 s including runtime and model fetches, inference, and rise |
| Headless browser frame rate | 28.2 fps over 3 s on a shared level at 1440 × 900 with SwiftShader software WebGL |
| Production `dist/` | 28,445,289 bytes (28.45 MB), 19 files |
| Largest build asset | 26.86 MB ONNX Runtime WebAssembly module, 6.69 MB gzip per Vite |

## Live site check (Dec 12, 2026)

The GitHub Pages workflow deployed the site. Opened in Chrome on a Mac mini with an empty cache, the Mountain dusk sample became a solvable board (path length 203) 10.2 s after the click, including the model download from the Hugging Face CDN. The board then rendered at 60 fps. A later check of the page, a sample level, and a shared link logged no uncaught errors and no failed requests.

## Remaining verification

Hardware WebGPU on other GPUs, physical-device orientation permissions, and frame rates on low-end phones remain unverified. In the build test on the Linux machine, Chromium reported a SwiftShader WebGPU adapter, the worker selected WebAssembly and completed generation, and the 28.2 fps figure above used software WebGL.
