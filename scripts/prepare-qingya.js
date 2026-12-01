// Historical Qingya preparation for versions before 0.5.2, not the current builtin.
// Run with Electron; never used by the app or release build.
const { app, nativeImage } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
app.disableHardwareAcceleration();
app
  .whenReady()
  .then(() => {
    const source = process.argv[2],
      target = path.resolve(__dirname, "../src/assets/pets/qingya");
    const bytes = fs.readFileSync(source),
      sha = crypto.createHash("sha256").update(bytes).digest("hex");
    if (
      sha !== "4b8736107e1387b1dfbc025028f78f9f175f2434b90d70b82ac73aaac1f35cc6"
    )
      throw Error("Unexpected source image");
    const image = nativeImage.createFromBuffer(bytes),
      original = image.toBitmap(),
      cropped = image.crop({ x: 0, y: 0, width: 1536, height: 1872 });
    if (
      image.getSize().width !== 1536 ||
      image.getSize().height !== 2288 ||
      !cropped.toBitmap().equals(original.subarray(0, 1536 * 1872 * 4))
    )
      throw Error("Crop changed pixels");
    const png = cropped.toPNG();
    fs.writeFileSync(path.join(target, "spritesheet.png"), png);
    fs.writeFileSync(
      path.join(target, "pet.json"),
      JSON.stringify(
        {
          id: "qingya",
          displayName: "Qingya",
          description:
            "A patient jade dragon companion for building games, crafting useful tools, and checking the little details.",
          spritesheetPath: "spritesheet.png",
        },
        null,
        2,
      ),
    );
    fs.writeFileSync(
      path.join(target, "provenance.json"),
      JSON.stringify(
        {
          name: "Qingya",
          source:
            "User-provided Qingya creation kit, final/spritesheet-extended.png",
          artworkTool: "Built-in image generation",
          sourceSha256: sha,
          derivation:
            "Lossless top-nine-row crop: x=0,y=0,width=1536,height=1872. No resampling or color edits.",
          sha256: crypto.createHash("sha256").update(png).digest("hex"),
        },
        null,
        2,
      ),
    );
    console.log("Qingya: lossless crop verified, " + png.length + " bytes");
    app.exit(0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
