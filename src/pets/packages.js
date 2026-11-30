const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  yauzl = require("yauzl");
const crc32 = require("yauzl/crc32");
const { baseClips, slots } = require("./contract");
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
    decoded = new Map();
  let pixels = 0;
  function load(name) {
    if (decoded.has(name)) return decoded.get(name);
    if (!safePath(name) || !/\.(png|webp)$/i.test(name)) throw invalid();
    const bytes = files.get(prefix + name);
    if (!bytes) throw invalid();
    const size = imageDimensions(bytes);
    pixels += size.width * size.height;
    if (
      size.width < 1 ||
      size.height < 1 ||
      size.width > 8192 ||
      size.height > 8192 ||
      pixels > 16000000
    )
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
  const image = load(meta.spritesheetPath);
  if (image.width !== 1536 || image.height !== 1872) throw invalid();
  const frameCounts = Array(9).fill(0);
  for (let row = 0; row < 9; row++)
    for (let col = 0; col < 8; col++) {
      let opaque = false;
      for (let y = row * 208; y < (row + 1) * 208; y++)
        for (let x = col * 192; x < (col + 1) * 192; x++)
          if (image.bitmap[(y * 1536 + x) * 4 + 3]) opaque = true;
      if (opaque) {
        if (col !== frameCounts[row]) throw invalid();
        frameCounts[row]++;
      }
    }
  if (frameCounts.some((count) => count === 0)) throw invalid();
  const customClips = {};
  if (files.has(prefix + "viewquota.json")) {
    const extra = json(files.get(prefix + "viewquota.json"));
    if (extra.format !== "viewquotawithpet") throw invalid();
    if (extra.version !== 2) throw Error("pet.unsupportedFormat");
    if (
      !extra.clips ||
      typeof extra.clips !== "object" ||
      Array.isArray(extra.clips) ||
      Object.hasOwn(extra, "animations")
    )
      throw invalid();
    for (const [name, clip] of Object.entries(extra.clips)) {
      if (
        !clipRegistry.has(name) ||
        slots.includes(name) ||
        !clip ||
        !Array.isArray(clip.frames) ||
        clip.frames.length < 1 ||
        clip.frames.length > 120
      )
        throw invalid();
      const atlas = load(clip.sheet);
      let duration = 0;
      for (const f of clip.frames) {
        if (
          !f ||
          !["x", "y", "width", "height", "durationMs"].every((k) =>
            Number.isSafeInteger(f[k]),
          ) ||
          f.x < 0 ||
          f.y < 0 ||
          f.width !== 192 ||
          f.height !== 208 ||
          f.x + 192 > atlas.width ||
          f.y + 208 > atlas.height ||
          f.durationMs < 16 ||
          f.durationMs > 5000
        )
          throw invalid();
        duration += f.durationMs;
      }
      if (duration > 60000) throw invalid();
      customClips[name] = {
        sheet: clip.sheet,
        frames: clip.frames.map((f) => ({ ...f })),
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
    images,
  };
}
class PetPackages {
  constructor(directory, builtin, decodeImage, convertWebp) {
    Object.assign(this, { directory, builtin, decodeImage, convertWebp });
    fs.mkdirSync(directory, { recursive: true });
    this.cache = new Map();
  }
  list() {
    const list = [{ id: "qingya", displayName: "Qingya", builtin: true }];
    for (const item of fs.readdirSync(this.directory, {
      withFileTypes: true,
    })) {
      if (
        !item.isDirectory() ||
        item.isSymbolicLink() ||
        !/^[a-z0-9][a-z0-9-]{0,63}$/.test(item.name) ||
        item.name === "qingya"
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
    const dir = id === "qingya" ? this.builtin : this.target(id),
      files = new Map();
    // Managed directories contain only application-assigned flat file names.
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }))
      if (entry.isFile() && !entry.isSymbolicLink())
        files.set(entry.name, fs.readFileSync(path.join(dir, entry.name)));
    const pack = validatePackage(files, this.decodeImage);
    pack.builtin = id === "qingya";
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
      if (Object.keys(pack.customClips).length)
        fs.writeFileSync(
          path.join(stage, "viewquota.json"),
          JSON.stringify(
            {
              format: "viewquotawithpet",
              version: 2,
              clips: Object.fromEntries(
                Object.entries(pack.customClips).map(([name, clip]) => [
                  name,
                  { ...clip, sheet: names[clip.sheet] },
                ]),
              ),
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
    if (id === "qingya") throw Error("pet.builtinProtected");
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
