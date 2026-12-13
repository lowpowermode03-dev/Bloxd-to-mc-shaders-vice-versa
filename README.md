# ShaderBridge — Minecraft ↔ Bloxd

A browser-based, local-first shader conversion workbench for Minecraft GLSL and Bloxd API v5 WGSL packs.

## Conversion paths

- **Minecraft → Bloxd:** import GLSL source or a Minecraft shader ZIP. Each file is kept separate. A structured GLSL parser builds an inventory of stages, passes, uniforms, samplers, inputs, outputs, operations, and source locations. The pure-JavaScript `glsl-to-wgsl` emitter converts accepted fragment `main()` and Shadertoy `mainImage()` passes to generic WGSL. This output is not automatically a Bloxd hook. The Bloxd pack generator separately maps recognized operations and documented native approximations into v5 hooks.
- **Bloxd → Minecraft:** import a Bloxd pack ZIP containing root `pack.json` and `pack.wgsl`, or an individual WGSL file. WGSL reflection inventories hooks/resources and checks known hook signatures. A deliberately small inverse subset emits Minecraft fragment GLSL for literal RGB operations on the terrain/liquid/model surface hooks. Other source is preserved in the exported archive and reported as unsupported rather than silently discarded.

## Scope and validation

This is a best-effort conversion workbench, not a universal renderer port. Minecraft packs can depend on engine-specific render passes, uniforms, texture bindings, framebuffer behavior, bloom, and vertex/compute stages that do not map directly to Bloxd hooks. The current generic GLSL emitter is fragment-focused; vertex/compute stages are inventoried and explicitly reported as unconverted. The reverse converter currently maps only literal RGB surface operations; lighting, sky, cloud, liquid-depth, and post-process logic is preserved and listed for manual conversion unless it fits that subset.

The UI distinguishes generated output from structural parse/reflection results. `@shaderfrog/glsl-parser` provides GLSL parsing/locations, and `wgsl_reflect` parses WGSL structure and reflects entry points/resources; neither is claimed to be full semantic validation against the Bloxd game renderer. No in-game render test is claimed. Bloxd exports require WebGPU availability, and generated effects may not match Minecraft visually.

## Run locally

Install dependencies with `npm install`, then run `npm run dev`. The Vite build serves `/` and `/browse/`. You can paste source, load an individual GLSL/WGSL file, or import a shader ZIP (up to 32 MB; shader input is locally analyzed). Iris shader packs are multi-pass; source files are scanned independently and are never merged as though they were one stage. Pass order and Minecraft-specific bindings are not ported automatically.

```sh
npm install
npm run dev
```

Shader sources are parsed in the browser and are not uploaded. Modrinth search uses its public API and downloads selected ZIPs into the local workspace. Pack export is disabled when `navigator.gpu` is unavailable because Bloxd shader packs require WebGPU.

## Exports

- **Bloxd ZIP:** root `pack.json` (`apiVersion: 5`) and `pack.wgsl`.
- **Minecraft project ZIP:** supported reverse-generated files under `shaders/`, `shaderbridge-conversion-report.json`, and exact original files under `original/`. This export is explicitly partial and not marked as a ready/game-tested pack.

Attribution is carried forward only when creator metadata is available; otherwise it is marked unavailable rather than guessed. For Bloxd hook signatures, pack limits, WebGPU requirements, and validation, see the [Bloxd shader-pack docs](https://github.com/lowpowermode03-dev/Bloxd.io-How-To-Make-Shader-Packs).

## Main modules

- `core/parser/glsl-ir.mjs` — structured GLSL inventory and source-located parse diagnostics.
- `core/conversion/bloxd-to-minecraft.mjs` — WGSL reflection and restricted reverse translation.
- `glsl-translator-bridge.js` — browser-local GLSL emitter, parser and ZIP setup.
- `app.js` — workspace/UI orchestration and existing Modrinth integration.
