const fs = require('fs');
const path = require('path');
const { embedIconIntoExe } = require('./embed-exe-icon.cjs');

exports.default = async function afterPack(context) {
  const appOutDir = context.appOutDir;
  const icoPath = path.resolve(__dirname, '../assets/icon.ico');
  if (!fs.existsSync(appOutDir) || !fs.existsSync(icoPath)) {
    return;
  }

  // Copy assets folder into resources/assets as a fallback for runtime window icon lookup
  const resourcesAssetsDir = path.join(appOutDir, 'resources', 'assets');
  try {
    fs.mkdirSync(resourcesAssetsDir, { recursive: true });
    const srcAssetsDir = path.resolve(__dirname, '../assets');
    for (const file of fs.readdirSync(srcAssetsDir)) {
      fs.copyFileSync(path.join(srcAssetsDir, file), path.join(resourcesAssetsDir, file));
    }
  } catch (err) {
    console.warn('[after-pack] Could not copy extra assets:', err && err.message);
  }

  // Patch all .exe files in appOutDir with the 112 icon
  const files = fs.readdirSync(appOutDir);
  for (const file of files) {
    if (file.toLowerCase().endsWith('.exe')) {
      await embedIconIntoExe(path.join(appOutDir, file), icoPath);
    }
  }
};
