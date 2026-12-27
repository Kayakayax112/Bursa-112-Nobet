const fs = require('fs');
const path = require('path');

/**
 * Pure Node.js Windows PE (.exe) Icon & Version Resource Injector using `resedit`.
 * Works on Windows, Linux, and macOS without requiring Wine.
 */
async function embedIconIntoExe(exePath, icoPath) {
  if (!fs.existsSync(exePath) || !fs.existsSync(icoPath)) {
    return false;
  }
  try {
    const ResEdit = require('resedit');
    const exeData = fs.readFileSync(exePath);
    const exe = ResEdit.NtExecutable.from(exeData, { ignoreCert: true });
    const res = ResEdit.NtExecutableResource.from(exe);
    const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));

    const existingGroups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
    const groupIds = existingGroups.length > 0 ? existingGroups.map((g) => g.id) : [1, 'IDI_APPLICATION'];

    for (const groupId of groupIds) {
      ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
        res.entries,
        groupId,
        1033,
        iconFile.icons.map((item) => item.data)
      );
    }

    // Also ensure standard Electron ID 1 is set if not already in groupIds
    if (!groupIds.includes(1)) {
      ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
        res.entries,
        1,
        1033,
        iconFile.icons.map((item) => item.data)
      );
    }

    res.outputResource(exe);
    const newBinary = exe.generate();
    fs.writeFileSync(exePath, Buffer.from(newBinary));
    console.log(`[embed-exe-icon] Embedded 112 icon (${path.basename(icoPath)}) into ${path.basename(exePath)}`);
    return true;
  } catch (err) {
    console.warn(`[embed-exe-icon] Warning while embedding icon into ${exePath}:`, err && err.message ? err.message : err);
    return false;
  }
}

module.exports = { embedIconIntoExe };
