// Rebuilds seed/canvas-submissions.zip from seed/submissions/.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import JSZip from "jszip";
const zip = new JSZip();
for (const f of readdirSync("seed/submissions").sort()) {
  zip.file(f, readFileSync(`seed/submissions/${f}`), { date: new Date("2026-01-01T00:00:00Z") });
}
const buf = await zip.generateAsync({ type: "nodebuffer" });
writeFileSync("seed/canvas-submissions.zip", buf);
// Served copy for the "Try the sample class" button on the sample assignment.
writeFileSync("public/samples/canvas-submissions.zip", buf);
console.log("Wrote seed/canvas-submissions.zip and public/samples/canvas-submissions.zip");
