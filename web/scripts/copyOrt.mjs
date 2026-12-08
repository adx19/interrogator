// Copies the ONNX runtime's WebAssembly files from the pinned package into public/ort, so
// the speech worker loads them from our own domain instead of a CDN. Run before dev and
// build; public/ort is git-ignored.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FILES = ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"];

function runtimeDist() {
  // onnxruntime-web is a dependency of transformers.js, not of this app, so look from there.
  const here = dirname(fileURLToPath(import.meta.url));
  const transformers = createRequire(join(here, "..", "package.json")).resolve(
    "@huggingface/transformers",
  );
  const found = createRequire(transformers).resolve("onnxruntime-web");
  return dirname(found);
}

export function copyOrt(
  out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "ort"),
) {
  const dist = runtimeDist();
  const present = new Set(readdirSync(dist));
  mkdirSync(out, { recursive: true });
  for (const name of FILES) {
    if (!present.has(name))
      throw new Error(`onnxruntime-web has no ${name} in ${dist}`);
    copyFileSync(join(dist, name), join(out, name));
  }
  return [...FILES];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(`copied ${copyOrt().join(", ")} to public/ort`);
}
