const fs = require("node:fs");
const path = require("node:path");

/**
 * electron-builder afterPack hook:
 * Keep only zh-CN and en-US Chromium locale packs (saves ~47 MB unpacked).
 */
exports.default = async function afterPack(context) {
  const localesDir = path.join(context.appOutDir, "locales");
  if (fs.existsSync(localesDir)) {
    const keep = new Set(["zh-CN.pak", "en-US.pak"]);
    let removed = 0;
    for (const file of fs.readdirSync(localesDir)) {
      if (!keep.has(file)) {
        fs.rmSync(path.join(localesDir, file), { force: true });
        removed++;
      }
    }
    console.log(`[afterPack] Pruned ${removed} unused Chromium locale packs.`);
  }

  // Remove oversized Chromium third-party license dump (~5.5 MB)
  const licFile = path.join(context.appOutDir, "LICENSES.chromium.html");
  if (fs.existsSync(licFile)) {
    fs.rmSync(licFile, { force: true });
  }
};
