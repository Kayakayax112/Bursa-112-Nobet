const fs = require('fs');
const path = require('path');

// 1. Patch NsisTarget.js so Linux cross-compilation uses pure Node.js UninstallerReader
const nsisTargetPath = path.join(
  __dirname,
  '../node_modules/app-builder-lib/out/targets/nsis/NsisTarget.js'
);

if (fs.existsSync(nsisTargetPath)) {
  const src = fs.readFileSync(nsisTargetPath, 'utf8');
  const needle = 'if ((0, macosVersion_1.isMacOsCatalina)()) {';
  const replacement =
    'if (process.platform !== "win32" || (0, macosVersion_1.isMacOsCatalina)()) {';
  if (src.includes(needle)) {
    fs.writeFileSync(nsisTargetPath, src.replace(needle, replacement), 'utf8');
    console.log('[patch-builder] Enabled pure Node.js UninstallerReader for non-Windows NSIS builds.');
  }
}

// 2. On non-Windows hosts where Wine is not installed, fallback to pure Node.js `resedit` in winPackager.js
// On Windows hosts, native rcedit-x64.exe runs directly AND after-pack.cjs also embeds the icon.
const winPackagerPath = path.join(
  __dirname,
  '../node_modules/app-builder-lib/out/winPackager.js'
);

if (fs.existsSync(winPackagerPath)) {
  let wpSrc = fs.readFileSync(winPackagerPath, 'utf8');
  const methodStart = 'async signAndEditResources(file, arch, outDir, internalName, requestedExecutionLevel) {';
  if (wpSrc.includes(methodStart) && !wpSrc.includes('__ULUS_RESEDIT_PATCH__')) {
    const patchedMethod = `${methodStart}
        // __ULUS_RESEDIT_PATCH__
        if (process.platform !== "win32") {
            try {
                const { embedIconIntoExe } = require(${JSON.stringify(path.resolve(__dirname, 'embed-exe-icon.cjs'))});
                const icoPath = require("path").resolve(this.projectDir, "assets/icon.ico");
                await embedIconIntoExe(file, icoPath);
            } catch (e) {
                console.warn("[patch-builder] Fallback resedit warning:", e && e.message);
            }
            return;
        }`;
    wpSrc = wpSrc.replace(methodStart, patchedMethod);
    fs.writeFileSync(winPackagerPath, wpSrc, 'utf8');
    console.log('[patch-builder] Configured cross-platform EXE icon embedding for winPackager.');
  }
}
