"use strict";
const api = window.quotaApp,
  $ = (selector) => document.querySelector(selector);
let state,
  view,
  localeData,
  pairData = null;
const t = (key, args = []) =>
  String(localeData?.resources[key] ?? key).replace(/\{(\w+)\}/g, (all, k) =>
    args[k] === undefined ? all : String(args[k]),
  );
function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(text, action) {
  const node = element("button", text);
  node.type = "button";
  node.addEventListener("click", () => void run(action));
  return node;
}
function date(value) {
  return new Date(value).toLocaleString(localeData?.locale || "zh-CN");
}
function message(text) {
  $("#message").textContent = text;
}
async function run(action) {
  try {
    await action();
  } catch (e) {
    message(t(e.message || "settings.saveFailed"));
  }
}
async function save(patch) {
  const languageChanged =
    patch.locale !== undefined && patch.locale !== state.settings.locale;
  state = await api.save(patch);
  update(state);
  message(t(languageChanged ? "settings.languageSaved" : "settings.saved"));
}
function control(label, help, input) {
  const node = element("label", null, "control"),
    text = element("span");
  text.append(element("strong", label));
  if (help) text.append(element("small", help));
  node.append(text, input);
  return node;
}
function checkbox(value, action) {
  const input = element("input");
  input.type = "checkbox";
  input.checked = value;
  input.addEventListener("change", () => void run(() => action(input.checked)));
  return input;
}
function showView() {
  const popup = new URLSearchParams(location.search).get("mode") === "popup";
  document.body.classList.toggle("popup", popup);
  const next = popup ? "popup" : location.hash.slice(1) || "usage";
  window.petSettings?.dispose();
  view = ["general", "connections", "usage", "popup", "pets"].includes(next)
    ? next
    : "usage";
  $("#title").textContent = t(view === "popup" ? "app.usage" : "nav." + view);
  $("#settings").hidden = !popup;
  $("#refresh").hidden = view === "general" || view === "pets";
  $("#nav").replaceChildren();
  for (const id of ["general", "connections", "usage", "pets"]) {
    const b = button(t("nav." + id), () => {
      location.hash = id;
    });
    b.classList.toggle("active", id === view);
    $("#nav").append(b);
  }
  const content = $("#content");
  content.replaceChildren();
  if (view === "pets") {
    window.petSettings.mount(content, {
      state: () => state,
      t,
      element,
      button,
      control,
      checkbox,
      save,
      run,
      message,
      accept: update,
    });
  } else if (view === "general") {
    const quotaMode = element("select");
    quotaMode.id = "quota-display-mode";
    for (const mode of ["auto", "full", "compact", "floating"]) {
      const option = element("option", t("taskbar.mode." + mode));
      option.value = mode;
      quotaMode.append(option);
    }
    quotaMode.value = state.settings.quotaDisplay.mode;
    quotaMode.addEventListener(
      "change",
      () =>
        void run(() =>
          save({
            quotaDisplay: {
              ...state.settings.quotaDisplay,
              mode: quotaMode.value,
            },
          }),
        ),
    );
    const language = element("select");
    for (const [value, key] of [
      ["system", "settings.system"],
      ["zh-CN", "settings.chinese"],
      ["en", "settings.english"],
      ["ko", "settings.korean"],
    ]) {
      const option = element("option", t(key));
      option.value = value;
      language.append(option);
    }
    language.value = state.settings.locale;
    language.id = "interface-language";
    language.addEventListener(
      "change",
      () => void run(() => save({ locale: language.value })),
    );
    const quotaVisible = checkbox(state.settings.taskbarUsageVisible, (value) =>
      save({ taskbarUsageVisible: value }),
    );
    quotaVisible.id = "quota-component-visible";
    const startup = checkbox(state.settings.openAtLogin, (value) =>
      save({ openAtLogin: value }),
    );
    startup.id = "launch-at-sign-in";
    startup.disabled = !state.startupAvailable;
    content.append(
      control(t("settings.language"), t("settings.languageHelp"), language),
      control(t("settings.startup"), t("settings.startupHelp"), startup),
      control(t("app.showBar"), null, quotaVisible),
      control(t("settings.quotaMode"), t("settings.quotaModeHelp"), quotaMode),
    );
    renderQueryLogs(content);
  } else {
    if (view === "usage") {
      const policy = state.monitor.policy;
      content.append(
        control(
          t("usage.queryOnStartup"),
          t("usage.startupHelp"),
          checkbox(policy.queryOnStartup, (value) =>
            save({
              usageQuery: { ...state.monitor.policy, queryOnStartup: value },
            }),
          ),
        ),
      );
      const mode = element("select");
      mode.id = "query-mode";
      for (const id of ["off", "fixed", "adaptive"]) {
        const option = element("option", t("usage.mode." + id));
        option.value = id;
        mode.append(option);
      }
      mode.value = policy.autoMode;
      content.append(control(t("usage.mode"), null, mode));
      const inputRow = (id, key, value) => {
        const row = element("div", null, "actions"),
          input = element("input");
        input.id = id;
        input.type = "number";
        input.min = "1";
        input.step = "1";
        input.value = value;
        input.setAttribute("aria-label", t(key));
        row.append(element("label", t(key)), input);
        content.append(row);
        return { row, input };
      };
      const fixed = inputRow(
        "query-interval",
        "usage.interval",
        policy.intervalMinutes || 30,
      );
      const minimum = inputRow(
        "query-min-interval",
        "usage.minInterval",
        policy.minIntervalMinutes,
      );
      const maximum = inputRow(
        "query-max-interval",
        "usage.maxInterval",
        policy.maxIntervalMinutes,
      );
      const current = element("p", null, "muted");
      current.id = "query-current-interval";
      content.append(current);
      const updateMode = () => {
        fixed.row.hidden = mode.value !== "fixed";
        minimum.row.hidden = maximum.row.hidden = mode.value !== "adaptive";
        current.hidden = mode.value !== "adaptive";
      };
      mode.addEventListener("change", updateMode);
      updateMode();
      const jitterRow = element("div", null, "actions"),
        jitter = element("input");
      jitterRow.id = "query-jitter-row";
      jitter.id = "query-jitter";
      jitter.type = "number";
      jitter.min = "0";
      jitter.max = "99";
      jitter.step = "1";
      jitter.value = policy.jitterPercent;
      jitter.setAttribute("aria-label", t("usage.jitter"));
      jitterRow.append(element("label", t("usage.jitter")), jitter);
      const apply = button(t("usage.apply"), async () => {
        const value = fixed.input.valueAsNumber,
          min = minimum.input.valueAsNumber,
          max = maximum.input.valueAsNumber,
          offset = jitter.valueAsNumber;
        if (
          !Number.isSafeInteger(value) ||
          value < 1 ||
          !Number.isSafeInteger(min) ||
          min < 1 ||
          !Number.isSafeInteger(max) ||
          max < min
        )
          throw Error(t("query.invalidBounds"));
        if (!Number.isInteger(offset) || offset < 0 || offset > 99)
          throw Error(t("query.invalidJitter"));
        await save({
          usageQuery: {
            ...state.monitor.policy,
            autoMode: mode.value,
            intervalMinutes: value,
            minIntervalMinutes: min,
            maxIntervalMinutes: max,
            jitterPercent: offset,
          },
        });
      });
      apply.id = "save-query-schedule";
      jitterRow.append(apply);
      content.append(jitterRow, element("p", t("usage.jitterHelp"), "muted"));
    }
    if (view === "connections")
      content.append(element("p", t("connection.help"), "muted"));
    const cards = element("div");
    cards.id = "cards";
    content.append(cards);
    renderCards();
  }
  renderSchedule();
}
function renderQueryLogs(content) {
  const logs = element("section", null, "card");
  const logToggle = checkbox(state.settings.queryLogging, (value) =>
    save({ queryLogging: value }),
  );
  logToggle.id = "query-log-enabled";
  const logStatus = element("p", "", "muted");
  logStatus.id = "query-log-status";
  const actions = element("div", null, "actions");
  const openLogs = button(t("logs.open"), () => api.openLogs());
  openLogs.id = "query-log-open";
  const clearLogs = button(t("logs.clear"), async () => {
    if (await api.clearLogs()) message(t("logs.cleared"));
  });
  clearLogs.id = "query-log-clear";
  actions.append(openLogs, clearLogs);
  logs.append(
    element("h2", t("logs.title")),
    control(t("logs.enabled"), t("logs.help"), logToggle),
    logStatus,
    actions,
  );
  content.append(logs);
}
function statusText(row) {
  if (row.disabled) return t("usage.disabled");
  if (row.loading) return t("usage.loading");
  return row.notice || row.error || "";
}
function renderCards() {
  const parent = $("#cards");
  if (!parent || !state) return;
  const cards = [];
  for (const def of state.definitions) {
    const row = state.monitor.providers.find((p) => p.id === def.id);
    if (!row || (view === "popup" && row.disabled)) continue;
    const card = element("article", null, "card"),
      header = element("header");
    header.append(element("h2", def.label));
    if (view === "usage") {
      const toggle = checkbox(!row.disabled, (value) =>
        save({
          usageQuery: {
            ...state.monitor.policy,
            providers: { ...state.monitor.policy.providers, [def.id]: value },
          },
        }),
      );
      toggle.setAttribute("aria-label", def.label);
      header.append(toggle);
    }
    card.append(header);
    if (view === "usage") {
      const countdownToggle = checkbox(
        state.monitor.policy.countdownAfterRefresh[def.id],
        (value) =>
          save({
            usageQuery: {
              ...state.monitor.policy,
              countdownAfterRefresh: {
                ...state.monitor.policy.countdownAfterRefresh,
                [def.id]: value,
              },
            },
          }),
      );
      countdownToggle.id = `countdown-after-refresh-${def.id}`;
      card.append(
        control(t("connection.countdownAfterRefresh"), null, countdownToggle),
      );
    }
    const identity = row.source
      ? t("connection.browser", [row.source.label])
      : row.account || row.accounts?.[0]?.label || t("connection.none");
    card.append(element("p", identity, "identity"));
    if (row.source)
      card.append(element("p", t("connection.unverified"), "muted"));
    if (row.plan)
      card.append(element("p", t("connection.plan", [row.plan]), "muted"));
    if (view === "connections") {
      const actions = element("div", null, "actions");
      const connect = button(
        t(row.connected ? "connection.reconnect" : "connection.connect"),
        () => api.reconnect(def.id),
      );
      connect.disabled = row.disabled || row.loading;
      actions.append(connect);
      card.append(actions);
      if (def.connection?.pairing) {
        card.append(element("p", t("connection.experimental"), "muted"));
        actions.append(
          button(t("connection.extension"), () => api.openExtension()),
        );
        const pair = button(t("connection.pair"), async () => {
          pairData = await api.pair();
          renderCards();
        });
        pair.disabled = row.disabled;
        actions.append(pair);
        const bridge = state.bridge;
        card.append(
          element(
            "p",
            bridge.error ||
              t(
                !bridge.enabled
                  ? "usage.disabled"
                  : !bridge.paired
                    ? "connection.unpaired"
                    : bridge.online
                      ? "connection.online"
                      : "connection.offline",
              ),
            "status",
          ),
          element("small", t("connection.bridgePort", [bridge.port])),
        );
        if (pairData && pairData.expiresAt > Date.now() && !row.disabled) {
          const box = element("div", null, "pair-box");
          box.append(
            element("div", t("connection.pairCode")),
            element("code", pairData.code),
            button(t("common.copy"), async () => {
              await navigator.clipboard.writeText(pairData.code);
              message(t("common.copied"));
            }),
            element(
              "small",
              t("connection.pairExpiry", [date(pairData.expiresAt)]),
            ),
          );
          card.append(box);
        }
      }
    } else if (!row.disabled) {
      for (const windowDef of def.windows) {
        const data = window.quota.display(
            row.windows?.find((w) => w.windowId === windowDef.id),
            windowDef,
            row,
          ),
          module = element("div", null, "window"),
          heading = element("div", null, "window-head");
        heading.append(element("span", windowDef.label));
        const reading = element("strong");
        if (data.status === "loading") {
          const ring = element("span", null, "loading");
          ring.setAttribute("role", "status");
          ring.setAttribute("aria-label", t("usage.loading"));
          reading.append(ring);
        } else {
          reading.textContent =
            data.status === "ready"
              ? t("usage.remaining", [data.remainingPercent])
              : data.status === "error"
                ? "error"
                : "—";
          reading.classList.toggle("error", data.status === "error");
        }
        heading.append(reading);
        module.append(heading);
        const bar = element("div", null, "meter"),
          fill = element("span", null, "fill");
        fill.style.setProperty(
          "--progress",
          data.status === "ready" ? data.remainingPercent / 100 : 0,
        );
        bar.append(fill);
        module.append(bar);
        if (data.status === "ready")
          module.append(
            element(
              "small",
              (data.countdownPaused
                ? t("usage.timerPaused")
                : t("usage.resets", [date(data.resetAt)])) +
                " · " +
                t("usage.timeLeft", [data.countdown]),
            ),
          );
        else
          module.append(
            element(
              "small",
              t(
                data.status === "loading"
                  ? "usage.loading"
                  : data.status === "error"
                    ? "usage.error"
                    : "usage.unavailable",
              ),
            ),
          );
        const timeBar = element("div", null, "meter time-meter");
        const timeFill = element("span", null, "fill");
        timeFill.style.setProperty(
          "--progress",
          data.status === "ready" ? data.timePercent / 100 : 0,
        );
        timeBar.append(timeFill);
        module.append(timeBar);
        card.append(module);
      }
    }
    const status = statusText(row);
    if (status) card.append(element("p", status, "status"));
    if (row.updatedAt)
      card.append(element("small", t("usage.last", [date(row.updatedAt)])));
    cards.push(card);
  }
  parent.replaceChildren(...cards);
  if (!cards.length) parent.append(element("p", t("usage.none"), "muted"));
}
function renderSchedule() {
  if (!state) return;
  const logStatus = $("#query-log-status");
  if (logStatus)
    logStatus.textContent = state.queryLog?.issue
      ? t("logs.writeError")
      : state.queryLog?.dropped
        ? t("logs.dropped", [state.queryLog.dropped])
        : "";
  const m = state.monitor;
  const current = $("#query-current-interval");
  if (current)
    current.textContent = t("usage.currentInterval", [m.intervalMinutes]);
  const nextText = m.nextAt
    ? t("usage.next", [date(m.nextAt)])
    : m.providers.some((p) => p.loading)
      ? t("usage.scheduleWaiting")
      : m.intervalMinutes
        ? t("usage.noPlan")
        : t(m.policy.queryOnStartup ? "usage.startupOnly" : "usage.manualOnly");
  const next = element("div", nextText);
  next.id = "next-query";
  const lines = [next];
  if (view === "popup") {
    const last = element(
      "div",
      Number.isFinite(m.lastSuccessAt) && m.lastSuccessAt > 0
        ? t("usage.lastSuccess", [date(m.lastSuccessAt)])
        : t("usage.lastSuccessNone"),
    );
    last.id = "last-success-query";
    lines.push(last);
  }
  $("#schedule").replaceChildren(...lines);
}
function update(value) {
  state = value;
  localeData = value.i18n;
  document.title = t("app.name");
  document.documentElement.lang = localeData.locale;
  $("#version").textContent = t("app.version", [value.version]);
  const quotaMode = $("#quota-display-mode");
  if (quotaMode) quotaMode.value = value.settings.quotaDisplay.mode;
  const quotaVisible = $("#quota-component-visible");
  if (quotaVisible) quotaVisible.checked = value.settings.taskbarUsageVisible;
  const logToggle = $("#query-log-enabled");
  if (logToggle) logToggle.checked = value.settings.queryLogging;
  if (view === "pets") window.petSettings?.update(value);
  renderCards();
  renderSchedule();
}
$("#refresh").addEventListener("click", () => void run(() => api.refresh()));
$("#settings").addEventListener("click", () => api.openSettings());
window.addEventListener("hashchange", showView);
api.subscribe((value) => update(value));
api
  .get()
  .then((value) => {
    update(value);
    document.querySelectorAll("[data-i18n]").forEach((node) => {
      node.textContent = t(node.dataset.i18n);
    });
    showView();
  })
  .catch((e) => message(t(e.message || "settings.saveFailed")));
setInterval(() => {
  if (!document.hidden) {
    renderCards();
    renderSchedule();
  }
}, 1000);
