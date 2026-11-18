// Rebuilds seed/canvas-submissions.zip from seed/submissions/.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import JSZip from "jszip";
const zip = new JSZip();
for (const f of readdirSync("seed/submissions").sort()) {
  zip.file(f, readFileSync(`seed/submissions/${f}`), { date: new Date("2026-01-01T00:00:00Z") });
}
writeFileSync("seed/canvas-submissions.zip", await zip.generateAsync({ type: "nodebuffer" }));
console.log("Wrote seed/canvas-submissions.zip");
