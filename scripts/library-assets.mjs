import { cp, mkdir } from "node:fs/promises";
await mkdir("dist-library/pdf-support", { recursive: true });
for (const dir of ["cmaps", "iccs", "standard_fonts", "wasm"]) {
  await cp(
    "node_modules/pdfjs-dist/" + dir,
    "dist-library/pdf-support/" + dir,
    { recursive: true },
  );
}
