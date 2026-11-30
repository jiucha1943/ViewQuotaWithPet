(function (root, factory) {
  if (typeof module === "object" && module.exports)
    module.exports = factory(require("./contract"));
  else root.petClipResources = factory(root.petContract);
})(globalThis, ({ slots }) => {
  const validName = (name) =>
    typeof name === "string" &&
    name.length <= 64 &&
    /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name);
  class ClipRegistry {
    #parents = new Map(slots.map((name) => [name, null]));
    register(name, parent) {
      if (!validName(name)) throw Error("Invalid clip name: " + name);
      if (this.#parents.has(name))
        throw Error("Duplicate clip registration: " + name);
      if (!validName(parent) || !this.#parents.has(parent))
        throw Error("Clip fallback must already be registered: " + parent);
      this.#parents.set(name, parent);
      return this;
    }
    has(name) {
      return this.#parents.has(name);
    }
    parent(name) {
      return this.#parents.get(name) ?? null;
    }
    entries() {
      return [...this.#parents];
    }
  }
  const clipRegistry = new ClipRegistry();
  for (const [name, parent] of [
    ["drag-right", "running-right"],
    ["drag-left", "running-left"],
    ["use-up", "failed"],
    ["long-break", "waiting"],
    ["end-break", "jumping"],
    ["greeting", "waving"],
    ["clicked", "waving"],
    ["double-clicked", "jumping"],
    ["query", "review"],
    ["random1", "clicked"],
    ["random2", "double-clicked"],
  ])
    clipRegistry.register(name, parent);
  class ClipResources {
    #clips;
    #registry;
    constructor(pack, registry = clipRegistry) {
      if (!pack?.clips || typeof pack.clips !== "object")
        throw Error("Missing clip collection");
      for (const name of slots)
        if (!Object.hasOwn(pack.clips, name))
          throw Error("Missing base clip: " + name);
      this.id = pack.id;
      this.#registry = registry;
      this.#clips = new Map(
        Object.entries(pack.clips).map(([name, clip]) => {
          if (!registry.has(name)) throw Error("Unregistered clip: " + name);
          if (
            !clip ||
            typeof clip.sheet !== "string" ||
            !Array.isArray(clip.frames) ||
            !clip.frames.length ||
            clip.frames.some(
              (f) => !Number.isFinite(f.durationMs) || f.durationMs <= 0,
            )
          )
            throw Error("Invalid clip: " + name);
          const frames = Object.freeze(
            clip.frames.map((frame) => Object.freeze({ ...frame })),
          );
          return [
            name,
            Object.freeze({
              sheet: clip.sheet,
              frames,
              durationMs: frames.reduce((sum, f) => sum + f.durationMs, 0),
            }),
          ];
        }),
      );
    }
    #find(name) {
      return this.#clips.get(name) ?? null;
    }
    findExit(target) {
      if (!this.#registry.has(target)) return null;
      const requested = target,
        path = [];
      while (target !== null) {
        path.push(target);
        const clip = this.#find(target);
        if (clip) return { ...clip, requested, resolved: target, path };
        target = this.#registry.parent(target);
      }
      return null;
    }
  }
  return { ClipRegistry, clipRegistry, ClipResources };
});
