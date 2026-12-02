// Only local polls are autonomous. Google is contacted exclusively for a live app-issued job.
export function createBridgeClient({
  fetchImpl = fetch,
  readUsage,
  status = async () => {},
  now = Date.now,
} = {}) {
  let config,
    active,
    running,
    stopping = true,
    localController;
  const seen = new Set();
  async function authentic(command) {
    if (
      typeof command.signature !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(command.signature) ||
      !/^[A-Za-z0-9_-]{43}$/.test(config.commandKey || "")
    )
      return false;
    const bytes = (value) =>
      Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
        c.charCodeAt(0),
      );
    const key = await crypto.subtle.importKey(
      "raw",
      bytes(config.commandKey),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    return crypto.subtle.verify(
      "HMAC",
      key,
      bytes(command.signature),
      new TextEncoder().encode(
        JSON.stringify([command.type, command.id, command.expiresAt ?? null]),
      ),
    );
  }
  const base = "http://127.0.0.1:47616";
  async function request(route, body, signal) {
    return fetchImpl(base + route, {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.secret}`,
      },
      body: JSON.stringify(body),
    });
  }
  async function job(command) {
    if (stopping || active || seen.has(command.id)) return;
    if (
      !/^[a-f0-9]{32}$/.test(command.id) ||
      !Number.isFinite(command.expiresAt)
    )
      return;
    const duration = Math.min(25000, command.expiresAt - now());
    if (duration <= 0) return;
    seen.add(command.id);
    if (seen.size > 64) seen.delete(seen.values().next().value);
    const controller = new AbortController();
    const entry = { id: command.id, controller };
    active = entry;
    const timer = setTimeout(() => controller.abort(), duration);
    await status("querying");
    let report;
    try {
      report = await readUsage({ signal: controller.signal });
    } catch (error) {
      report = {
        error: ["auth", "permission", "rate-limit", "parse"].includes(
          error.kind,
        )
          ? error.kind
          : "network",
        retryAfterMs: error.retryAfterMs || 0,
        diagnostics: error.diagnostics,
      };
    } finally {
      clearTimeout(timer);
    }
    if (!stopping && active === entry) {
      const resultController = new AbortController();
      const timeout = setTimeout(() => resultController.abort(), 5000);
      try {
        await request(
          "/v1/result",
          { id: command.id, ...report },
          resultController.signal,
        );
        await status(report.error || "ready");
      } catch {
        await status("offline");
      } finally {
        clearTimeout(timeout);
      }
    }
    if (active === entry) active = null;
  }
  function cancel(id) {
    if (active && (!id || id === active.id)) {
      active.controller.abort();
      active = null;
    }
  }
  return {
    start(next) {
      if (running || !next?.secret) return running;
      config = next;
      stopping = false;
      running = (async () => {
        try {
          while (!stopping) {
            localController = new AbortController();
            const timer = setTimeout(() => localController.abort(), 24000);
            let response;
            try {
              response = await request("/v1/poll", {}, localController.signal);
            } finally {
              clearTimeout(timer);
            }
            if (response.status === 403) {
              await status("unpaired");
              break;
            }
            if (
              response.status === 503 ||
              ![200, 204].includes(response.status)
            ) {
              await status("offline");
              break;
            }
            if (response.status === 204) continue;
            const command = await response.json();
            if (!(await authentic(command))) {
              await status("unpaired");
              break;
            }
            if (command.type === "cancel") {
              cancel(command.id);
              await status("ready");
            } else if (command.type === "query") void job(command);
          }
        } catch {
          if (!stopping) await status("offline");
        } finally {
          cancel();
          running = null;
        }
      })();
      return running;
    },
    stop() {
      stopping = true;
      cancel();
      localController?.abort();
    },
  };
}
