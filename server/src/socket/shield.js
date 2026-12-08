/**
 * Socket handler shields: per-socket crash protection and the
 * fire-and-forget game-call guard.
 * Split out of the original socket/index.js monolith (2026-12-08);
 * index.js remains the facade with the same exports. Behaviour is
 * identical — this file only groups the code.
 */

/**
 * Crash shield for socket handlers: most handlers below are async and
 * await the data layer. A rejected await (a transient Mongo error, a
 * malformed stored hash) used to surface as an unhandled rejection —
 * and Node's default behaviour terminates the whole process, killing
 * every live room (all room state is in-memory). Wrapping each socket's
 * `on` once, at connection time, routes every handler through a catch
 * that logs the error and answers a pending ack with a failure instead
 * of taking the server down. Behaviour on the happy path is unchanged.
 */
function shieldSocketHandlers(socket, label) {
  const rawOn = socket.on.bind(socket);
  socket.on = (event, handler) => rawOn(event, async (...args) => {
    try {
      return await handler(...args);
    } catch (err) {
      console.error(`[socket:${label}] "${event}" handler error:`, err && err.message);
      const ack = args[args.length - 1];
      if (typeof ack === "function") {
        try { ack({ ok: false, error: "Something went wrong. Please try again." }); } catch { /* ack already used */ }
      }
      return undefined;
    }
  });
}

/**
 * Guard for the fire-and-forget game-engine calls below: those handlers
 * are synchronous dispatchers that `void` an async engine function, so
 * the per-socket shield above never sees its rejection — the process net
 * in server/src/index.js kept the process alive, but the player got NO
 * feedback at all (a dead-feeling button: e.g. a dealer's random preview
 * silently never arriving after a transient data-layer error). Route
 * every such call through here so a failure is logged AND surfaced to
 * the acting player as the same generic toast the shield uses.
 */
function guardGameCall(socket, promise) {
  if (!promise || typeof promise.catch !== "function") return;
  promise.catch((err) => {
    console.error("[socket:game] async handler error:", err && err.message);
    try { socket.emit("error:toast", { message: "Something went wrong. Please try again." }); } catch { /* socket gone */ }
  });
}

module.exports = { shieldSocketHandlers, guardGameCall };
