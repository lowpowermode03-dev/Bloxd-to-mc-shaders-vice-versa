# ShaderBridge — Minecraft to Bloxd

A browser-based, local-first partial converter for Minecraft GLSL source to a Bloxd.io shader pack (WGSL, API v5).

## What it translates

The app uses the pure-JavaScript `glsl-to-wgsl` parser/emitter for fragment shaders, including normalized legacy GLSL fragments and Shadertoy-style `mainImage` passes. It has no Naga dependency. The emitter does not handle vertex or compute stages; these are reported with per-file reasons rather than fabricated as fragment output. Common includes are expanded before conversion. The app also generates Bloxd API v5 hooks and maps recognized constant color transforms (assignment/add/multiply, gamma, grayscale, saturation, contrast, inversion), shadows, fog, and native sky/liquid approximations. Generic WGSL is offered separately and is not claimed to be a Bloxd hook. Iris pass order, framebuffer inputs, engine uniforms, arbitrary texture bindings, bloom, vertex deformation, discard, and other pipeline behavior are not automatically preserved; unsupported stages/effects are reported for review.

This is intentionally a narrow translator, not a general GLSL-to-WGSL compiler. Minecraft shaders can depend on engine-specific render passes, uniforms, texture bindings, and framebuffer behavior that Bloxd does not expose through its hooks. A universal feature-preserving conversion is therefore not possible from source code alone. The converter attempts a best-effort pack even when it finds unsupported or unrecognized behavior, and adds TODO notes to the WGSL/report. WebGPU is required to export; the result may omit effects and does not guarantee visual parity.

## Run locally

Install dependencies with `npm install`, then run `npm run dev`. The Vite build serves `/` and `/browse/`. You can paste source, load an individual GLSL file, or import a Minecraft shader-pack ZIP (up to 32 MB; up to 8 MB of GLSL source is analyzed locally). Iris shader-pack ZIPs are multi-pass: GLSL stages are scanned and processed separately, never merged as if they were a single shader. A full Iris-pack-to-Bloxd port is not supported because pass order, framebuffer inputs, and Iris-specific engine bindings do not map directly to Bloxd hooks. The report blocks export when it finds behavior this translator cannot account for.

```sh
npm install
npm run dev
```

Then open the Vite URL. The JavaScript GLSL-to-WGSL emitter and JSZip are bundled locally; GLSL source is parsed in the browser and not uploaded. The Modrinth catalog uses the public API and downloads selected project versions directly. Pack export is disabled when `navigator.gpu` is unavailable because Bloxd shader packs require WebGPU.

## Output

The exported ZIP includes a generated root `pack.json` with `apiVersion: 5` and `pack.wgsl`; the input Minecraft shader pack does not need to contain a Bloxd manifest. When imported from Modrinth, the listed creator is carried into the output manifest as the author and ShaderBridge is credited for the conversion. For uploaded/pasted sources without trustworthy creator metadata, attribution is marked as unavailable rather than guessed; add the original creator before redistribution. Engine declarations are prepended when Bloxd loads the pack. For hook signatures, pack limits, WebGPU requirements, and validation steps, see the [Bloxd shader-pack docs](https://github.com/lowpowermode03-dev/Bloxd.io-How-To-Make-Shader-Packs).
