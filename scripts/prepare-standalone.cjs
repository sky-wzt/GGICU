const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const standaloneSrc = path.join(root, ".next", "standalone");
const staticSrc = path.join(root, ".next", "static");
const publicSrc = path.join(root, "public");
const changelogSrc = path.join(root, "CHANGELOG.md");
const destRoot = path.join(root, "build-resources", "standalone");

if (!fs.existsSync(path.join(standaloneSrc, "server.js"))) {
  throw new Error(
    "Missing .next/standalone/server.js. Run `npm run build` first."
  );
}

fs.rmSync(destRoot, { recursive: true, force: true });
fs.mkdirSync(destRoot, { recursive: true });

fs.cpSync(standaloneSrc, destRoot, {
  recursive: true,
  filter: (src) => {
    const rel = path.relative(standaloneSrc, src).replace(/\\/g, "/");
    if (
      rel === "data" ||
      rel.startsWith("data/") ||
      rel === "release" ||
      rel.startsWith("release/") ||
      rel === "build-resources" ||
      rel.startsWith("build-resources/") ||
      rel === "miniprogram" ||
      rel.startsWith("miniprogram/")
    ) {
      return false;
    }
    return true;
  },
});

if (fs.existsSync(staticSrc)) {
  fs.cpSync(staticSrc, path.join(destRoot, ".next", "static"), {
    recursive: true,
  });
}

if (fs.existsSync(publicSrc)) {
  fs.cpSync(publicSrc, path.join(destRoot, "public"), {
    recursive: true,
  });
}

if (fs.existsSync(changelogSrc)) {
  fs.copyFileSync(changelogSrc, path.join(destRoot, "CHANGELOG.md"));
}

// Prune build-only & unused runtime packages from standalone/node_modules
const nmDir = path.join(destRoot, "node_modules");
const pruneDirs = [
  path.join(nmDir, "@img"),
  path.join(nmDir, "sharp"),
  path.join(nmDir, "typescript"),
];
for (const d of pruneDirs) {
  if (fs.existsSync(d)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
}

// Strip source maps & TypeScript declaration files from standalone/node_modules
function stripDevArtifacts(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      stripDevArtifacts(full);
    } else if (
      entry.name.endsWith(".map") ||
      entry.name.endsWith(".d.ts") ||
      entry.name.endsWith(".d.mts") ||
      entry.name.endsWith(".d.cts")
    ) {
      fs.rmSync(full, { force: true });
    }
  }
}
stripDevArtifacts(nmDir);

console.log(`Prepared slim standalone bundle at ${destRoot}`);
