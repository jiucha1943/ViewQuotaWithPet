const fs = require("node:fs");
const path = require("node:path");

// Portable resources live in a temporary extraction directory. Browsers must
// load an unpacked extension from a persistent path, independent of the EXE.
function exportExtension(source, home) {
  const target = path.join(home, "browser-extension", "gemini-web");
  function copy(from, to) {
    fs.mkdirSync(to, { recursive: true });
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      const input = path.join(from, entry.name),
        output = path.join(to, entry.name);
      if (entry.isDirectory()) copy(input, output);
      else if (entry.isFile()) {
        const bytes = fs.readFileSync(input);
        if (fs.existsSync(output) && fs.readFileSync(output).equals(bytes))
          continue;
        const temp = output + ".tmp";
        fs.writeFileSync(temp, bytes);
        fs.renameSync(temp, output);
      } else throw Error("Unsupported extension resource");
    }
  }
  copy(source, target);
  return target;
}
module.exports = { exportExtension };
