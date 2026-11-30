const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const {
    PetPackages,
    validatePackage,
    readZip,
    imageDimensions,
    safePath,
  } = require("../src/pets/packages"),
  { counts } = require("../src/pets/contract"),
  { ClipResources } = require("../src/pets/clip-resources"),
  { resolveAnimation } = require("../src/pets/animations");
const crc32 = require("yauzl/crc32");
const png = Buffer.alloc(24);
Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
png.writeUInt32BE(1536, 16);
png.writeUInt32BE(1872, 20);
function bitmap(frameCounts = counts) {
  const b = Buffer.alloc(1536 * 1872 * 4);
  for (let row = 0; row < 9; row++)
    for (let col = 0; col < frameCounts[row]; col++)
      b[((row * 208 + 10) * 1536 + col * 192 + 10) * 4 + 3] = 255;
  return b;
}
const pixels = bitmap(),
  decode = () => ({ width: 1536, height: 1872, bitmap: pixels });
function files(id = "fixture") {
  return new Map([
    [
      "pet.json",
      Buffer.from(
        JSON.stringify({
          id,
          displayName: "Fixture",
          spritesheetPath: "sprite.png",
        }),
      ),
    ],
    ["sprite.png", png],
  ]);
}
function zip(entries) {
  let offset = 0;
  const local = [],
    central = [];
  for (const [name, value, mode = 0] of entries) {
    const data = Buffer.from(value),
      n = Buffer.from(name),
      crc = crc32(data),
      head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50);
    head.writeUInt16LE(20, 4);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(n.length, 26);
    local.push(head, n, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50);
    dir.writeUInt16LE(0x0314, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(n.length, 28);
    dir.writeUInt32LE(mode >>> 0, 38);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, n);
    offset += head.length + n.length + data.length;
  }
  const centralData = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralData.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, centralData, end]);
}
test("nine rows accept variable leading frame counts, reject holes and empty actions", () => {
  const eight = bitmap([8, ...counts.slice(1)]);
  assert.equal(
    validatePackage(files(), () => ({
      width: 1536,
      height: 1872,
      bitmap: eight,
    })).clips.idle.frames.length,
    8,
  );
  const hole = Buffer.from(pixels);
  hole[(10 * 1536 + 10) * 4 + 3] = 0;
  assert.throws(
    () =>
      validatePackage(files(), () => ({
        width: 1536,
        height: 1872,
        bitmap: hole,
      })),
    /badPackage/,
  );
  const empty = Buffer.alloc(pixels.length);
  assert.throws(
    () =>
      validatePackage(files(), () => ({
        width: 1536,
        height: 1872,
        bitmap: empty,
      })),
    /badPackage/,
  );
});
test("project manifest validates extension rectangles and timings with missing-name fallback", () => {
  const data = files(),
    extra = {
      format: "viewquotawithpet",
      version: 2,
      clips: {
        "use-up": {
          sheet: "sprite.png",
          frames: [{ x: 0, y: 0, width: 192, height: 208, durationMs: 500 }],
        },
      },
    };
  data.set("viewquota.json", Buffer.from(JSON.stringify(extra)));
  const pack = validatePackage(data, decode);
  assert.equal(
    resolveAnimation(new ClipResources(pack), "UseUp").resolved,
    "use-up",
  );
  assert.equal(
    resolveAnimation(new ClipResources(pack), "LongBreak").resolved,
    "waiting",
  );
  extra.clips["use-up"].frames[0].x = 1536;
  data.set("viewquota.json", Buffer.from(JSON.stringify(extra)));
  assert.throws(() => validatePackage(data, decode), /badPackage/);
  extra.clips["use-up"].frames[0].x = 0;
  extra.version = 1;
  data.set("viewquota.json", Buffer.from(JSON.stringify(extra)));
  assert.throws(() => validatePackage(data, decode), /unsupportedFormat/);
});
test("image dimensions and references reject invalid or oversized input before decoding", () => {
  for (const name of [
    "../out.png",
    "/out.png",
    "C:/out.png",
    "a\\out.png",
    "a/../out.png",
    "a./out.png",
  ])
    assert.equal(safePath(name), false);
  const data = files();
  data.delete("sprite.png");
  assert.throws(() => validatePackage(data, decode), /badPackage/);
  const giant = Buffer.from(png);
  giant.writeUInt32BE(9000, 16);
  data.set("sprite.png", giant);
  let called = false;
  assert.throws(
    () =>
      validatePackage(data, () => {
        called = true;
        return decode();
      }),
    /badPackage/,
  );
  assert.equal(called, false);
  assert.throws(
    () => imageDimensions(Buffer.from("not an image")),
    /badPackage/,
  );
});
test("v2 custom clip names are registered kebab-case extensions; roots and v1 descriptions are rejected", () => {
  const data = files(),
    clip = {
      sheet: "sprite.png",
      frames: [{ x: 0, y: 0, width: 192, height: 208, durationMs: 150 }],
    };
  for (const name of ["UseUp", "not-registered", "idle"]) {
    data.set(
      "viewquota.json",
      Buffer.from(
        JSON.stringify({
          format: "viewquotawithpet",
          version: 2,
          clips: { [name]: clip },
        }),
      ),
    );
    assert.throws(() => validatePackage(data, decode), /badPackage/);
  }
  data.set(
    "viewquota.json",
    Buffer.from(
      JSON.stringify({
        format: "viewquotawithpet",
        version: 1,
        animations: { UseUp: clip },
      }),
    ),
  );
  assert.throws(() => validatePackage(data, decode), /unsupportedFormat/);
  data.set(
    "viewquota.json",
    Buffer.from(
      JSON.stringify({
        format: "viewquotawithpet",
        version: 2,
        clips: {},
        animations: { UseUp: clip },
      }),
    ),
  );
  assert.throws(() => validatePackage(data, decode), /badPackage/);
});
test("v2 ZIP preserves custom clips and fallback after managed-copy reload without rewriting its source", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-v2-"));
  try {
    const data = files("v2-fixture"),
      description = {
        format: "viewquotawithpet",
        version: 2,
        clips: {
          "use-up": {
            sheet: "sprite.png",
            frames: [
              { x: 0, y: 624, width: 192, height: 208, durationMs: 150 },
            ],
          },
        },
      };
    data.set("viewquota.json", Buffer.from(JSON.stringify(description)));
    const bytes = zip([...data]),
      source = path.join(dir, "v2.zip");
    fs.writeFileSync(source, bytes);
    const manager = new PetPackages(path.join(dir, "managed"), "", decode);
    await manager.import(source);
    const saved = JSON.parse(
      fs.readFileSync(
        path.join(manager.directory, "v2-fixture", "viewquota.json"),
        "utf8",
      ),
    );
    assert.equal(saved.version, 2);
    assert.equal(Object.hasOwn(saved, "animations"), false);
    assert.equal(saved.clips["use-up"].sheet, "sheet-0.png");
    const restored = new PetPackages(manager.directory, "", decode).load(
        "v2-fixture",
      ),
      resources = new ClipResources(restored);
    assert.equal(resolveAnimation(resources, "UseUp").resolved, "use-up");
    assert.equal(resolveAnimation(resources, "UseUp").frames[0].y, 624);
    assert.equal(resolveAnimation(resources, "LongBreak").resolved, "waiting");
    assert.deepEqual(fs.readFileSync(source), bytes);
    manager.remove("v2-fixture");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("ZIP import writes assigned managed copies, survives manager restart and protects original/builtin", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-pet-zip-"));
  try {
    const source = path.join(dir, "original.zip"),
      bytes = zip([...files()]);
    fs.writeFileSync(source, bytes);
    const manager = new PetPackages(path.join(dir, "managed"), "", decode);
    assert.equal(await manager.import(source), "fixture");
    assert.equal(manager.load("fixture").displayName, "Fixture");
    assert.equal(manager.load("fixture").spritesheetPath, "sheet-0.png");
    await assert.rejects(manager.import(source), /duplicate/);
    const reopened = new PetPackages(manager.directory, "", decode);
    assert.equal(reopened.load("fixture").clips.idle.frames.length, 6);
    assert.throws(() => reopened.remove("qingya"), /builtinProtected/);
    assert.throws(() => reopened.remove("../outside"));
    reopened.remove("fixture");
    assert.deepEqual(fs.readFileSync(source), bytes);
    assert.equal(reopened.list().length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("ZIP rejects traversal, symlink, duplicate and excessive entries without extracting", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-bad-zip-"));
  try {
    const source = path.join(dir, "bad.zip");
    for (const entries of [
      [["../outside", "x"]],
      [["link", "x", 0xa0000000]],
      [
        ["pet.json", "{}"],
        ["PET.json", "{}"],
      ],
      Array.from({ length: 129 }, (_, i) => ["a" + i, "x"]),
    ]) {
      fs.writeFileSync(source, zip(entries));
      await assert.rejects(readZip(source), /badPackage/);
    }
    fs.writeFileSync(
      source,
      zip([
        ["a/pet.json", "{}"],
        ["b/pet.json", "{}"],
      ]),
    );
    const map = await readZip(source);
    assert.throws(() => validatePackage(map, decode), /badPackage/);
    const damaged = zip([["data.txt", "abc"]]);
    damaged[30 + "data.txt".length] ^= 1;
    fs.writeFileSync(source, damaged);
    await assert.rejects(readZip(source), /badPackage/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("WebP conversion happens before validation and managed output uses PNG names", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-webp-"));
  try {
    const webp = Buffer.alloc(30);
    webp.write("RIFF");
    webp.write("WEBP", 8);
    webp.write("VP8X", 12);
    webp.writeUIntLE(1535, 24, 3);
    webp.writeUIntLE(1871, 27, 3);
    const data = files();
    data.set(
      "pet.json",
      Buffer.from(
        JSON.stringify({
          id: "fixture",
          displayName: "Fixture",
          spritesheetPath: "sprite.webp",
        }),
      ),
    );
    data.delete("sprite.png");
    data.set("sprite.webp", webp);
    const source = path.join(dir, "webp.zip");
    fs.writeFileSync(source, zip([...data]));
    let calls = 0;
    const manager = new PetPackages(
      path.join(dir, "managed"),
      "",
      decode,
      async (input) => {
        assert.deepEqual(input, webp);
        calls++;
        return png;
      },
    );
    await manager.import(source);
    assert.equal(calls, 1);
    assert.equal(manager.load("fixture").spritesheetPath, "sheet-0.png");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
