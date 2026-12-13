const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const standaloneSrc = path.join(root, ".next", "standalone");
const staticSrc = path.join(root, ".next", "static");
const publicSrc = path.join(root, "public");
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
      rel.startsWith("build-resources/")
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

console.log(`Prepared standalone bundle at ${destRoot}`);
