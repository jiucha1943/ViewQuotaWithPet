const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  yauzl = require("yauzl");
const crc32 = require("yauzl/crc32");
const { baseClips, slots, extensionFrameDurationMs } = require("./contract");
const { clipRegistry } = require("./clip-resources");
const LIMIT = 32 * 1024 * 1024;
const safePath = (name) =>
  typeof name === "string" &&
  name.length < 200 &&
  !name.includes("\\") &&
  !name.includes(":") &&
  !name.startsWith("/") &&
  name
    .split("/")
    .every((p) => p && p !== "." && p !== ".." && !/[. ]$/.test(p));
const invalid = () => Error("pet.badPackage");
function readZip(file) {
  return new Promise((resolve, reject) => {
    if (fs.statSync(file).size > LIMIT) return reject(invalid());
    yauzl.open(
      file,
      { lazyEntries: true, strictFileNames: true, validateEntrySizes: true },
      (err, zip) => {
        if (err) return reject(invalid());
        const files = new Map(),
          seen = new Set();
        let total = 0,
          count = 0,
          done = false;
        const fail = () => {
          if (!done) {
            done = true;
            zip.close();
            reject(invalid());
          }
        };
        zip.on("error", fail);
        zip.on("entry", (entry) => {
          const directory = entry.fileName.endsWith("/"),
            name = directory ? entry.fileName.slice(0, -1) : entry.fileName;
          const key = name.toLowerCase();
          if (
            ++count > 128 ||
            !safePath(name) ||
            seen.has(key) ||
            entry.generalPurposeBitFlag & 1 ||
            ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000
          )
            return fail();
          seen.add(key);
          if (directory) {
            zip.readEntry();
            return;
          }
          total += entry.uncompressedSize;
          if (
            total > LIMIT ||
            entry.uncompressedSize > LIMIT ||
            (/\.json$/i.test(name) && entry.uncompressedSize > 65536)
          )
            return fail();
          zip.openReadStream(entry, (error, stream) => {
            if (error) return fail();
            const chunks = [];
            let size = 0;
            stream.on("error", fail);
            stream.on("data", (chunk) => {
              size += chunk.length;
              if (size > entry.uncompressedSize || size > LIMIT) {
                stream.destroy();
                fail();
              } else chunks.push(chunk);
            });
            stream.on("end", () => {
              if (done) return;
              const data = Buffer.concat(chunks);
              if (crc32(data) !== entry.crc32) return fail();
              files.set(name, data);
              zip.readEntry();
            });
          });
        });
        zip.on("end", () => {
          if (!done) {
            done = true;
            resolve(files);
          }
        });
        zip.readEntry();
      },
    );
  });
}
function json(buffer) {
  try {
    const v = JSON.parse(buffer.toString("utf8").replace(/^\uFEFF/, ""));
    if (!v || typeof v !== "object" || Array.isArray(v)) throw invalid();
    return v;
  } catch {
    throw invalid();
  }
}
function imageDimensions(buffer) {
  if (
    buffer.length >= 24 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  if (
    buffer.length < 30 ||
    buffer.toString("ascii", 0, 4) !== "RIFF" ||
    buffer.toString("ascii", 8, 12) !== "WEBP"
  )
    throw invalid();
  const tag = buffer.toString("ascii", 12, 16);
  if (tag === "VP8X")
    return {
      width: buffer.readUIntLE(24, 3) + 1,
      height: buffer.readUIntLE(27, 3) + 1,
    };
  if (tag === "VP8L" && buffer[20] === 0x2f) {
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (tag === "VP8 " && buffer.length >= 30)
    return {
      width: buffer.readUInt16LE(26) & 0x3fff,
      height: buffer.readUInt16LE(28) & 0x3fff,
    };
  throw invalid();
}
function gridFrameCounts(image) {
  const counts = Array(9).fill(0);
  for (let row = 0; row < 9; row++)
    for (let col = 0; col < 8; col++) {
      let opaque = false;
      for (let y = row * 208; !opaque && y < (row + 1) * 208; y++)
        for (let x = col * 192; x < (col + 1) * 192; x++)
          if (image.bitmap[(y * 1536 + x) * 4 + 3]) {
            opaque = true;
            break;
          }
      if (opaque) {
        if (col !== counts[row]) throw invalid();
        counts[row]++;
      }
    }
  return counts;
}
function validatePackage(files, decodeImage) {
  const manifests = [...files.keys()].filter((n) => /(^|\/)pet\.json$/.test(n));
  if (manifests.length !== 1) throw invalid();
  const prefix = manifests[0].slice(0, -8),
    meta = json(files.get(manifests[0]));
  if (
    !/^[a-z0-9][a-z0-9-]{0,63}$/.test(meta.id) ||
    typeof meta.displayName !== "string" ||
    !meta.displayName.trim() ||
    meta.displayName.length > 100 ||
    !safePath(meta.spritesheetPath) ||
    !/\.(png|webp)$/i.test(meta.spritesheetPath)
  )
    throw invalid();
  const images = {},
    decoded = new Map(),
    grids = new Map();
  let pixels = 0;
  function load(name) {
    if (decoded.has(name)) return decoded.get(name);
    if (!safePath(name) || !/\.(png|webp)$/i.test(name)) throw invalid();
    const bytes = files.get(prefix + name);
    if (!bytes) throw invalid();
    const size = imageDimensions(bytes);
    pixels += size.width * size.height;
    if (size.width !== 1536 || size.height !== 1872 || pixels > 16000000)
      throw invalid();
    const image = decodeImage(bytes);
    if (
      !image ||
      image.width !== size.width ||
      image.height !== size.height ||
      image.bitmap.length !== size.width * size.height * 4
    )
      throw invalid();
    images[name] = bytes;
    decoded.set(name, image);
    return image;
  }
  function grid(name) {
    if (!grids.has(name)) grids.set(name, gridFrameCounts(load(name)));
    return grids.get(name);
  }
  const frameCounts = grid(meta.spritesheetPath);
  if (frameCounts.some((count) => count === 0)) throw invalid();
  const customClips = {};
  let extension = null;
  if (files.has(prefix + "viewquota.json")) {
    const extra = json(files.get(prefix + "viewquota.json"));
    if (extra.format !== "viewquotawithpet") throw invalid();
    if (extra.version !== 3) throw Error("pet.unsupportedFormat");
    if (
      !Array.isArray(extra.atlases) ||
      extra.atlases.length > 128 ||
      !extra.clips ||
      typeof extra.clips !== "object" ||
      Array.isArray(extra.clips) ||
      Object.hasOwn(extra, "animations")
    )
      throw invalid();
    // Validate declared grids, including unused/empty rows, exactly once per file.
    const atlasCounts = extra.atlases.map((name) => grid(name));
    extension = {
      format: "viewquotawithpet",
      version: 3,
      atlases: [...extra.atlases],
      clips: {},
    };
    for (const [name, clip] of Object.entries(extra.clips)) {
      if (
        !clipRegistry.has(name) ||
        slots.includes(name) ||
        !clip ||
        typeof clip !== "object" ||
        Array.isArray(clip) ||
        Object.keys(clip).some(
          (key) => !["atlas", "row", "frameDurationsMs"].includes(key),
        ) ||
        !Number.isSafeInteger(clip.atlas) ||
        clip.atlas < 0 ||
        clip.atlas >= extra.atlases.length ||
        !Number.isSafeInteger(clip.row) ||
        clip.row < 0 ||
        clip.row >= 9
      )
        throw invalid();
      const count = atlasCounts[clip.atlas][clip.row];
      if (!count) throw invalid();
      const overrides = Object.hasOwn(clip, "frameDurationsMs")
        ? clip.frameDurationsMs
        : [];
      if (!Array.isArray(overrides)) throw invalid();
      const durations = Array.from({ length: count }, (_, col) => {
        const value =
          col < overrides.length ? overrides[col] : extensionFrameDurationMs;
        if (!Number.isSafeInteger(value) || value < 16 || value > 5000)
          throw invalid();
        return value;
      });
      extension.clips[name] = {
        atlas: clip.atlas,
        row: clip.row,
        frameDurationsMs: durations,
      };
      customClips[name] = {
        sheet: extra.atlases[clip.atlas],
        frames: durations.map((durationMs, col) => ({
          x: col * 192,
          y: clip.row * 208,
          width: 192,
          height: 208,
          durationMs,
        })),
      };
    }
  }
  return {
    id: meta.id,
    displayName: meta.displayName.trim(),
    description: String(meta.description || "").slice(0, 1000),
    spritesheetPath: meta.spritesheetPath,
    clips: { ...baseClips(meta.spritesheetPath, frameCounts), ...customClips },
    customClips,
    extension,
    images,
  };
}
class PetPackages {
  constructor(directory, builtin, decodeImage, convertWebp) {
    Object.assign(this, { directory, builtin, decodeImage, convertWebp });
    this.builtinMetadata = builtin
      ? json(fs.readFileSync(path.join(builtin, "pet.json")))
      : { id: "builtin", displayName: "Built-in" };
    if (this.builtinMetadata.id !== "builtin") throw invalid();
    fs.mkdirSync(directory, { recursive: true });
    this.cache = new Map();
  }
  list() {
    const list = [
      {
        id: "builtin",
        displayName: this.builtinMetadata.displayName,
        builtin: true,
      },
    ];
    for (const item of fs.readdirSync(this.directory, {
      withFileTypes: true,
    })) {
      if (
        !item.isDirectory() ||
        item.isSymbolicLink() ||
        !/^[a-z0-9][a-z0-9-]{0,63}$/.test(item.name) ||
        ["builtin", "qingya"].includes(item.name)
      )
        continue;
      try {
        const meta = json(
          fs.readFileSync(path.join(this.directory, item.name, "pet.json")),
        );
        if (meta.id === item.name)
          list.push({
            id: meta.id,
            displayName: meta.displayName,
            builtin: false,
          });
      } catch {}
    }
    return list;
  }
  load(id) {
    if (!this.list().some((p) => p.id === id)) throw Error("pet.notFound");
    if (this.cache.has(id)) return this.cache.get(id);
    const dir = id === "builtin" ? this.builtin : this.target(id),
      files = new Map();
    // Managed directories contain only application-assigned flat file names.
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }))
      if (entry.isFile() && !entry.isSymbolicLink())
        files.set(entry.name, fs.readFileSync(path.join(dir, entry.name)));
    const pack = validatePackage(files, this.decodeImage);
    pack.builtin = id === "builtin";
    if (this.cache.size >= 2) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(id, pack);
    return pack;
  }
  view(id) {
    const pack = this.load(id);
    return {
      ...pack,
      images: Object.fromEntries(
        Object.entries(pack.images).map(([key, bytes]) => [
          key,
          "data:image/" +
            (key.endsWith(".webp") ? "webp" : "png") +
            ";base64," +
            bytes.toString("base64"),
        ]),
      ),
    };
  }
  target(id) {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id))
      throw invalid();
    const target = path.resolve(this.directory, id),
      root = fs.realpathSync(this.directory);
    if (
      path.dirname(target).toLowerCase() !==
      path.resolve(this.directory).toLowerCase()
    )
      throw invalid();
    if (
      fs.existsSync(target) &&
      (fs.lstatSync(target).isSymbolicLink() ||
        path.dirname(fs.realpathSync(target)).toLowerCase() !==
          root.toLowerCase())
    )
      throw invalid();
    return target;
  }
  async import(file) {
    const files = await readZip(file);
    let pixels = 0;
    for (const [name, bytes] of files) {
      if (!name.toLowerCase().endsWith(".webp")) continue;
      const { width, height } = imageDimensions(bytes);
      pixels += width * height;
      if (
        width > 8192 ||
        height > 8192 ||
        pixels > 16000000 ||
        !this.convertWebp
      )
        throw invalid();
      files.set(name, await this.convertWebp(bytes));
    }
    const pack = validatePackage(files, this.decodeImage);
    if (
      pack.id === "qingya" ||
      this.list().some((p) => p.id === pack.id) ||
      fs.existsSync(this.target(pack.id))
    )
      throw Error("pet.duplicate");
    const stage = path.join(this.directory, ".import-" + crypto.randomUUID());
    fs.mkdirSync(stage);
    try {
      const names = {};
      Object.entries(pack.images).forEach(([name, data], index) => {
        const dest = "sheet-" + index + ".png";
        names[name] = dest;
        fs.writeFileSync(path.join(stage, dest), data);
      });
      fs.writeFileSync(
        path.join(stage, "pet.json"),
        JSON.stringify(
          {
            id: pack.id,
            displayName: pack.displayName,
            description: pack.description,
            spritesheetPath: names[pack.spritesheetPath],
          },
          null,
          2,
        ),
      );
      if (pack.extension)
        fs.writeFileSync(
          path.join(stage, "viewquota.json"),
          JSON.stringify(
            {
              format: "viewquotawithpet",
              version: 3,
              atlases: pack.extension.atlases.map((name) => names[name]),
              clips: pack.extension.clips,
            },
            null,
            2,
          ),
        );
      fs.renameSync(stage, this.target(pack.id));
      return pack.id;
    } finally {
      if (fs.existsSync(stage))
        fs.rmSync(stage, { recursive: true, force: true });
    }
  }
  remove(id) {
    if (["builtin", "qingya"].includes(id)) throw Error("pet.builtinProtected");
    const target = this.target(id);
    this.cache.delete(id);
    fs.rmSync(target, { recursive: true, force: true });
  }
}
module.exports = {
  PetPackages,
  readZip,
  validatePackage,
  imageDimensions,
  safePath,
};
