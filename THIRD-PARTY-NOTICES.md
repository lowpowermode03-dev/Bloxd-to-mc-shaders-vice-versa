# Third-party compiler notices

## Naga.js demo WebAssembly artifact

- Upstream: [yangfengzzz/Naga.js](https://github.com/yangfengzzz/Naga.js), commit `ea95cc698025356671947bf429bdec7f1b80373d` (2022-09-21).
- Files: `vendor/naga-js/glsl_wgsl_compiler.js` and `vendor/naga-js/glsl_wgsl_compiler_bg.wasm` from the upstream example's checked-in build artifacts.
- Project license: MIT; see `public/licenses/naga-js-MIT.txt`.
- The embedded Naga Rust crate uses MIT OR Apache-2.0; notices are included in `public/licenses/naga-library-MIT.txt` and `public/licenses/naga-library-Apache-2.0.txt`.
- SHA-256 of the vendored WASM: `2dcfa38d97ffdaa3b7d3fcb5b21b0a8b09549cc897c57e89dedcb6f7c55c7fab`.
- SHA-256 of the generated JS glue: `a289ae5463921c200a0e12db4d3a657f254a7939c3295be0594ab0bc2cc7d829`.

The old demo build is used only as an independent conversion candidate, not as a correctness oracle. Its parser/runtime limitations and all conversion errors are surfaced to the user.
