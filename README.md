# ShaderBridge — Minecraft ↔ Bloxd

A browser-based, local-first shader conversion workbench for Minecraft GLSL and Bloxd API v5 WGSL packs.

## GLSL version upgrade → WGSL

The forward converter first builds a desktop GLSL **4.60** intermediate (`core/conversion/glsl-upgrade.mjs`), then tries WGSL backends. For GLSL ES 1.00 inputs it applies known mechanical rewrites such as `attribute`/`varying` to explicit-location `in`/`out`, `gl_FragColor`/`gl_FragData` to declared fragment outputs, common `texture2D`/`textureCube` aliases to modern texture functions, and removal of ES precision declarations/qualifiers. Matching varyings across files get stable shared locations. The intermediate is shown and included in exports so users can inspect the stage between GLSL and WGSL.

This is a compatibility upgrader for common syntax, not a complete GLSL specification rewriter. Extensions and fixed-function built-ins receive diagnostics; compiler errors remain attached to their backend attempt. Source versions newer than GLSL 4.60 are refused rather than silently downgraded. Naga’s checked-in 2022 WebAssembly build is used only as a candidate, so “latest GLSL intermediate” does not imply every 4.60 feature is supported by that old compiler.

## Multi-engine conversion

Each imported GLSL shader file and Iris pass is compiled independently by the engines that are actually bundled. ShaderBridge currently runs:

- **Naga.js (bundled WebAssembly):** GLSL → WGSL for vertex, fragment, and compute `main()` entry points. It runs in a Web Worker; parse failures and traps are isolated from the UI.
- **`glsl-to-wgsl` (JavaScript):** a second independent fragment candidate path, including Shadertoy-style `mainImage()` inputs.

For each original file, ShaderBridge keeps every successful candidate, checks WGSL with browser WebGPU validation when available, then selects one complete candidate per file. Selection prioritizes WebGPU syntax validation, then a limited source-function-name retention heuristic. That heuristic is not semantic-equivalence proof. The comparison panel and exported `shaderbridge-multi-engine-wgsl.zip` retain all candidates and per-backend statuses.

### Requested upstreams and current integration status

- [Naga.js](https://github.com/yangfengzzz/Naga.js/) — bundled compiler. The upstream demo's checked-in WASM is old (2022), so treat it as an additional candidate, not a modern compiler guarantee. Its MIT license and Naga's MIT/Apache notices are included in `public/licenses/`.
- [Norgerman/shader-converter](https://github.com/Norgerman/shader-converter) — source is a GLSL → SPIR-V → WGSL pipeline using glslang and Tint/Dawn. It has no published ready-to-use WASM release; building it requires Emscripten, Dawn/glslang dependencies, and a substantial native toolchain. It is listed as not bundled, not silently treated as active.
- [eliotbo/glsl2wgsl](https://github.com/eliotbo/glsl2wgsl) — source-only, old Rust parser/transpiler; its repository has no ready WASM artifact and the crate configuration does not enable the browser `cdylib` by default. Not bundled.
- [BabylonJS/twgsl](https://github.com/BabylonJS/twgsl) — SPIR-V → WGSL via Tint, not a direct GLSL converter. The repository has no clear license file, so its code is not redistributed.
- [pjoe/wasm-naga](https://github.com/pjoe/wasm-naga) — old WebAssembly Naga adapter with GLSL/WGSL input and SPIR-V output, but no WGSL writer/output path in the checked source. It is not a direct WGSL candidate backend.

Those tools are not interchangeable GLSL → WGSL compilers. Making the source-only projects run in-browser requires building, licensing, packaging, and testing each artifact; a repository link alone is not a runtime backend. ShaderBridge reports which candidates did and did not run for each conversion.

## What “combine” means here

The app picks the strongest **whole-file candidate** independently for each original source file and pass. All successful alternatives are retained under `candidates/`; selected modules are stored under `selected/` in the comparison ZIP. This allows a pass that one engine rejects to use another engine's complete result without discarding successful files elsewhere.

The app does **not** concatenate or splice compiler output fragments into one WGSL program. These compilers emit different module layouts, bindings, helper names, entry points, and interfaces. A partial conversion from one engine cannot safely be grafted into another without typed source-to-output AST mapping and resource/interface reconciliation. Likewise, different Iris render passes remain separate and ordered in the audit; they are not collapsed into one shader. Generic WGSL candidates are exported separately from Bloxd's `pack.wgsl`, because generic `@vertex`/`@fragment` modules are not Bloxd API v5 hooks.

## Conversion paths

- **Minecraft → Bloxd:** import GLSL source or a Minecraft shader ZIP. A structured GLSL parser builds an inventory of stages, passes, uniforms, samplers, inputs, outputs, operations, and source locations. The multi-engine runner emits generic WGSL candidates; a separate Bloxd pack generator maps only recognized operations and documented native approximations into v5 hooks. Unsupported behavior is reported and source files are preserved.
- **Bloxd → Minecraft:** import a Bloxd pack ZIP containing root `pack.json` and `pack.wgsl`, or an individual WGSL file. WGSL reflection inventories hooks/resources and checks known hook signatures. A deliberately small inverse subset emits Minecraft fragment GLSL for literal RGB operations on terrain/liquid/model surface hooks. Other source is preserved in the exported archive and reported unsupported rather than silently discarded.

This is a best-effort conversion workbench, not a universal renderer port. Minecraft packs depend on engine-specific render passes, uniforms, texture bindings, framebuffers, bloom, and vertex/compute stages that do not map directly to Bloxd. No in-game render test is claimed.

## Run locally

```sh
npm install
npm run dev
```

The Vite app serves `/` and `/browse/`. You can paste source, load an individual GLSL/WGSL file, or import a shader ZIP (up to 32 MB). Shader code and the local Naga WebAssembly compiler run in the browser; shader source is not uploaded. Modrinth search uses its public API and downloads selected ZIPs into the local workspace. Pack export requires WebGPU availability.

## Exports

- **Bloxd ZIP:** root `pack.json` (`apiVersion: 5`) and `pack.wgsl`, source backups, conversion report, `upgraded-glsl/` intermediates, plus a separate `translated-wgsl/` directory with selected per-file candidates, alternatives, and engine audit. The generic WGSL files are not Bloxd hooks or a ready-to-load Bloxd shader pack.
- **WGSL comparison ZIP:** every successful backend candidate under `candidates/`, the selected whole-file result under `selected/`, and `source-audit.json` listing attempted backends and failures.
- **Minecraft project ZIP:** supported reverse-generated files under `shaders/`, a conversion report, and exact original files under `original/`. This export is partial and not marked as game-tested.

Attribution is carried forward only when creator metadata is available; otherwise it is marked unavailable rather than guessed. For Bloxd hook signatures, pack limits, WebGPU requirements, and validation, see the [Bloxd shader-pack docs](https://github.com/lowpowermode03-dev/Bloxd.io-How-To-Make-Shader-Packs).

## Main modules

- `core/parser/glsl-ir.mjs` — structured GLSL inventory and source-located diagnostics.
- `core/conversion/glsl-upgrade.mjs` — GLSL 1.00–4.60 compatibility modernization and stable stage-interface locations.
- `core/conversion/translator-ensemble.mjs` — candidate selection and per-file assembly policy.
- `core/conversion/bloxd-to-minecraft.mjs` — WGSL reflection and restricted reverse translation.
- `naga-compiler.worker.js` / `vendor/naga-js/` — local Naga.js WebAssembly compiler.
- `glsl-translator-bridge.js` — browser-local compiler setup and ZIP support.
- `app.js` — conversion, reporting, and export orchestration.
