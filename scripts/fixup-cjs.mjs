/**
 * After `tsc -p tsconfig.cjs.json` writes CommonJS .js files into dist-cjs/,
 * drop a tiny package.json in there with `"type": "commonjs"` so Node treats
 * the .js files as CJS — even though the root package.json declares ESM.
 * Cheaper than renaming the whole tree to .cjs.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const dir = join(process.cwd(), "dist-cjs");
mkdirSync(dir, { recursive: true });
writeFileSync(
  join(dir, "package.json"),
  JSON.stringify({ type: "commonjs" }, null, 2) + "\n"
);
console.log("wrote dist-cjs/package.json (type: commonjs)");
