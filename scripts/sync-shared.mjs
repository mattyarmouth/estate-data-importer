#!/usr/bin/env node
// Copies shared/*.ts into the website and the phone app, and turns the recorded server responses
// (shared/contract/responses.json) into a file each app type-checks.
//
//   node scripts/sync-shared.mjs          write the copies
//   node scripts/sync-shared.mjs --check  fail if a copy is out of date (CI)
//
// Copies rather than a package because EAS Build only uploads the mobile/ folder.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const targets = [join(root, "web/src/shared"), join(root, "mobile/src/shared")];
const banner = (from) => `// GENERATED from ${from} by scripts/sync-shared.mjs – edit the original, then run: node scripts/sync-shared.mjs\n`;

/** Which shared type each recorded response must satisfy. */
const CONTRACT = {
  me: "Me", devices: "Device[]", projects: "ProjectSummary[]", project: "Project", file: "FileInfo", mapping: "MappingData",
  questions: "QuestionsData", run: "Run", review: "Review", values: "ValuesPage",
  left_out: "LeftOut", decision_groups: "RecentGroup[]", ai: "AiStatus", results: "Results", explain: "Hit[]",
  record: "RecordDetail", phone_app: "PhoneApp",
  login_reply: "LoginReply", create_project_reply: "Created", upload_reply: "Created", export_reply: "Created",
  decision_reply: "DecisionReply", undo_reply: "OkReply",
};

const files = {};
for (const name of readdirSync(join(root, "shared")).filter((f) => f.endsWith(".ts"))) {
  files[name] = banner(`shared/${name}`) + readFileSync(join(root, "shared", name), "utf8");
}
const responses = JSON.parse(readFileSync(join(root, "shared/contract/responses.json"), "utf8"));
const missing = Object.keys(CONTRACT).filter((k) => !(k in responses));
const unknown = Object.keys(responses).filter((k) => !(k in CONTRACT));
if (missing.length || unknown.length) {
  console.error(`shared/contract/responses.json and CONTRACT differ. Missing: ${missing.join(", ") || "none"}; not typed: ${unknown.join(", ") || "none"}`);
  process.exit(1);
}
const types = [...new Set(Object.values(CONTRACT).map((t) => t.replace("[]", "")))].sort();
files["contract.check.ts"] = banner("shared/contract/responses.json") +
  "// Real server responses. If this file doesn't type-check, the server and shared/api-types.ts disagree.\n" +
  `import type { ${types.join(", ")} } from "./api-types";\n\n` +
  "export const recorded = {\n" +
  Object.entries(CONTRACT).map(([k, t]) => `  ${k}: ${JSON.stringify(responses[k], null, 2).replace(/\n/g, "\n  ")} satisfies ${t},`).join("\n") +
  "\n};\n";

let stale = [];
for (const dir of targets) {
  if (!check) mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    const p = join(dir, name);
    const now = existsSync(p) ? readFileSync(p, "utf8") : null;
    if (now === text) continue;
    if (check) stale.push(p.slice(root.length + 1));
    else writeFileSync(p, text);
  }
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    if (!(name in files)) stale.push(`${join(dir, name).slice(root.length + 1)} (not in shared/)`);
  }
}
if (stale.length) {
  console.error(`Out of date – run: node scripts/sync-shared.mjs\n  ${stale.join("\n  ")}`);
  process.exit(1);
}
if (!check) console.log(`Synced ${Object.keys(files).length} files into web/src/shared and mobile/src/shared.`);
