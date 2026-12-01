window.petSettings = (() => {
  let dispose = () => {},
    update = () => {};
  async function mount(parent, ctx) {
    const {
        state,
        t,
        element: el,
        button,
        control,
        checkbox,
        save,
        run,
        message,
      } = ctx,
      api = window.quotaApp;
    const section = el("div"),
      select = el("select"),
      preview = el("canvas", null, "pet-preview"),
      action = el("select"),
      caption = el("small"),
      view = new PetCanvas(preview);
    let selected = state().settings.pet.selectedId,
      pack,
      resources,
      alive = true,
      revision = 0;
    select.id = "pet-select";
    preview.id = "pet-preview";
    action.id = "pet-action";
    const current = el("strong"),
      list = () => {
        const prior = select.value;
        select.replaceChildren();
        for (const p of state().pets) {
          const option = el(
            "option",
            p.displayName + (p.builtin ? " · " + t("pet.builtin") : ""),
          );
          option.value = p.id;
          select.append(option);
        }
        select.value = state().pets.some((p) => p.id === prior)
          ? prior
          : selected;
        current.textContent =
          t("pet.current") +
          "：" +
          (state().pets.find((p) => p.id === state().settings.pet.selectedId)
            ?.displayName || t("pet.builtin"));
        remove.disabled = Boolean(
          state().pets.find((p) => p.id === select.value)?.builtin,
        );
        use.disabled = select.value === state().settings.pet.selectedId;
      };
    const play = () => {
      if (!pack) return;
      const clip = petAnimations.resolveAnimation(resources, action.value);
      view.show({
        name: action.value,
        clip,
        startedAt: Date.now(),
        visible: true,
      });
      caption.textContent = t("pet.fallback", [clip.path.join(" → ")]);
    };
    const load = async () => {
      const version = ++revision;
      const data = await api.petPreview(select.value);
      if (!alive || version !== revision) return;
      pack = data;
      resources = new petClipResources.ClipResources(pack);
      await view.load(pack);
      if (!alive || version !== revision) return;
      play();
      list();
    };
    for (const name of Object.keys(petAnimations.definitions)) {
      const o = el("option", t("pet.action." + name));
      o.value = name;
      action.append(o);
    }
    select.addEventListener("change", () => void run(load));
    action.addEventListener("change", play);
    const use = button(t("pet.use"), async () => {
      await save({
        pet: { ...state().settings.pet, selectedId: select.value },
      });
      list();
    });
    use.id = "pet-use";
    const remove = button(t("pet.delete"), async () => {
      const id = select.value,
        name = state().pets.find((p) => p.id === id)?.displayName || id;
      if (!confirm(t("pet.deleteConfirm", [name]))) return;
      await api.petDelete(id);
      const latest = await api.get();
      ctx.accept(latest);
      selected = latest.settings.pet.selectedId;
      list();
      select.value = selected;
      await load();
      message(t("pet.deleted"));
    });
    remove.id = "pet-delete";
    const importButton = button(t("pet.import"), async () => {
      const id = await api.petImport();
      if (!id) return;
      ctx.accept(await api.get());
      list();
      select.value = id;
      await load();
      message(t("pet.imported"));
    });
    importButton.id = "pet-import";
    const actions = el("div", null, "actions");
    actions.append(importButton, use, remove);
    const stage = el("div", null, "pet-stage");
    stage.append(preview);
    section.append(
      el("p", t("pet.help"), "muted"),
      current,
      control(t("nav.pets"), null, select),
      actions,
      stage,
      control(t("pet.preview"), null, action),
      caption,
    );
    const initial = state().settings.pet,
      inputs = {};
    function number(key, label, value, min, max) {
      const input = el("input");
      input.type = "number";
      input.value = value;
      input.min = min;
      input.step = 1;
      if (max) input.max = max;
      input.id = "pet-" + key;
      inputs[key] = input;
      return control(t(label), null, input);
    }
    section.append(
      control(
        t("pet.visible"),
        null,
        checkbox(initial.visible, (value) =>
          save({ pet: { ...state().settings.pet, visible: value } }),
        ),
      ),
      number("scale", "pet.scale", Math.round(initial.scale * 100), 50, 200),
      number(
        "longBreakMinutes",
        "pet.longBreak",
        initial.longBreakMinutes,
        1,
        525600,
      ),
      el("p", t("pet.longBreakHelp"), "muted"),
    );
    let randomEnabled = initial.randomEnabled;
    section.append(
      control(
        t("pet.random"),
        null,
        checkbox(initial.randomEnabled, (value) => {
          randomEnabled = value;
        }),
      ),
      number(
        "randomMinMinutes",
        "pet.randomMin",
        initial.randomMinMinutes,
        1,
        525600,
      ),
      number(
        "randomMaxMinutes",
        "pet.randomMax",
        initial.randomMaxMinutes,
        1,
        525600,
      ),
      el("p", t("pet.randomHelp"), "muted"),
    );
    const apply = button(t("pet.save"), async () => {
      await save({
        pet: {
          ...state().settings.pet,
          scale: inputs.scale.valueAsNumber / 100,
          longBreakMinutes: inputs.longBreakMinutes.valueAsNumber,
          randomEnabled,
          randomMinMinutes: inputs.randomMinMinutes.valueAsNumber,
          randomMaxMinutes: inputs.randomMaxMinutes.valueAsNumber,
        },
      });
    });
    apply.id = "pet-save";
    section.append(apply);
    parent.append(section);
    update = () => list();
    dispose = () => {
      alive = false;
      view.dispose();
      update = () => {};
    };
    list();
    await run(load);
  }
  return {
    mount: (...args) => void mount(...args),
    dispose: () => dispose(),
    update: (value) => update(value),
  };
})();
