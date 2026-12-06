import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Resvg, initWasm } from "@resvg/resvg-wasm";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = join(root, "assets", "icon.svg");
const outputDirectory = join(root, "public", "icon");
const require = createRequire(import.meta.url);
const wasmPath = join(dirname(require.resolve("@resvg/resvg-wasm")), "index_bg.wasm");
const sizes = [16, 32, 48, 96, 128];

await initWasm(readFile(wasmPath));

const svg = await readFile(sourcePath);
await mkdir(outputDirectory, { recursive: true });

for (const size of sizes) {
  const renderer = new Resvg(svg, {
    fitTo: { mode: "width", value: size },
    font: { loadSystemFonts: false },
  });
  const rendered = renderer.render();
  const png = rendered.asPng();
  const destination = join(outputDirectory, `${size}.png`);

  if (rendered.width !== size || rendered.height !== size) {
    throw new Error(
      `Unexpected icon dimensions for ${size}.png: ${rendered.width}x${rendered.height}`,
    );
  }

  await writeFile(destination, png);
  const digest = createHash("sha256").update(png).digest("hex");
  console.log(`${digest}  public/icon/${size}.png`);
}
