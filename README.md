# ShaderBridge — Minecraft to Bloxd

A browser-based, local-first partial converter for Minecraft GLSL source to a Bloxd.io shader pack (WGSL, API v5).

## What it translates

The app now runs the Naga WASM GLSL frontend locally to translate standalone GLSL vertex/fragment entry points into generic WGSL, including GLSL 1.20 normalization and common include expansion for shader ZIPs. It also generates the full Bloxd API v5 hook scaffold and maps recognizable color transforms (constant assignments/add/multiply, gamma, grayscale, saturation, contrast, inversion) into surface hooks. When Naga output is a simple fragment stage without external resource bindings, the converter uses filename-based pass hints to map Minecraft terrain/block stages to the Bloxd terrain surface, water/liquid stages to the liquid surface, and entity/item stages to the model surface. Composite, final, deferred, shadow, and unknown stages are not auto-wrapped as surface hooks; their framebuffer and inter-pass semantics have no direct Bloxd equivalent. These mappings remain approximate: Minecraft uniforms, texture bindings, and render-target data are not preserved. More complex stages remain available as generic WGSL and are not assumed to be Bloxd-compatible. It starts each hook with `bloxdDefaultSurface` and modifies `out.colour`, following the official API pattern. Other shader features are not silently claimed to be converted: screen/depth operations, GLSL uniforms, texture sampling, vertex deformation, discard, macros, and other complex behavior get compatibility notes for manual porting.

This is intentionally a narrow translator, not a general GLSL-to-WGSL compiler. Minecraft shaders can depend on engine-specific render passes, uniforms, texture bindings, and framebuffer behavior that Bloxd does not expose through its hooks. A universal feature-preserving conversion is therefore not possible from source code alone. The converter attempts a best-effort pack even when it finds unsupported or unrecognized behavior, and adds TODO notes to the WGSL/report. WebGPU is required to export; the result may omit effects and does not guarantee visual parity.

## Run locally

Install dependencies with `npm install`, then run `npm run dev`. The Vite build serves `/` and `/browse/`. You can paste source, load an individual GLSL file, or import a Minecraft shader-pack ZIP (up to 32 MB; up to 8 MB of GLSL source is analyzed locally). Iris shader-pack ZIPs are multi-pass: GLSL stages are scanned and processed separately, never merged as if they were a single shader. A full Iris-pack-to-Bloxd port is not supported because pass order, framebuffer inputs, and Iris-specific engine bindings do not map directly to Bloxd hooks. The report blocks export when it finds behavior this translator cannot account for.

```sh
npm install
npm run dev
```

Then open the Vite URL. Naga WASM and JSZip are bundled locally; GLSL source is parsed in the browser and not uploaded. The Modrinth catalog uses the public API and downloads selected project versions directly. Pack export is disabled when `navigator.gpu` is unavailable because Bloxd shader packs require WebGPU.

## Output

The exported ZIP includes a generated root `pack.json` with `apiVersion: 5` and `pack.wgsl`; the input Minecraft shader pack does not need to contain a Bloxd manifest. When imported from Modrinth, the listed creator is carried into the output manifest as the author and ShaderBridge is credited for the conversion. For uploaded/pasted sources without trustworthy creator metadata, attribution is marked as unavailable rather than guessed; add the original creator before redistribution. Engine declarations are prepended when Bloxd loads the pack. For hook signatures, pack limits, WebGPU requirements, and validation steps, see the [Bloxd shader-pack docs](https://github.com/lowpowermode03-dev/Bloxd.io-How-To-Make-Shader-Packs).
