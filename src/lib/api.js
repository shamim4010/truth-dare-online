export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

/** How often public-room lists refresh (dashboard + Watch page share this). */
export const PUBLIC_ROOMS_POLL_MS = 5000;

export function getToken() {
  if (typeof window === "undefined") return "";
  return localStorage.getItem("td_token") || "";
}
export function setToken(token) {
  if (token) localStorage.setItem("td_token", token);
  else localStorage.removeItem("td_token");
}

export async function api(path, { method = "GET", body, token, timeoutMs = 30000 } = {}) {
  // Every request is time-boxed: without a timeout a slow server (the
  // free-tier backend can take a minute to wake) leaves the calling
  // page stuck on a disabled button forever with no error at all.
  // Callers can pass timeoutMs: 0 to opt out.
  const controller = timeoutMs > 0 && typeof AbortController !== "undefined"
    ? new AbortController()
    : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token || getToken() ? { Authorization: `Bearer ${token || getToken()}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller ? controller.signal : undefined,
    });
  } catch {
    // Network failure or our own timeout abort — normalise both into a
    // coded error (status 0) so pages can show a friendly localised
    // message instead of a raw "Failed to fetch".
    const err = new Error(
      controller && controller.signal.aborted
        ? "The server is taking too long to respond."
        : "Could not reach the server."
    );
    err.code = controller && controller.signal.aborted ? "TIMEOUT" : "NETWORK";
    err.status = 0;
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    // Machine-readable error code (e.g. EMAIL_TAKEN) so pages can localise.
    // Some endpoints name the field `errorCode` instead of `code`.
    if (data && (data.code || data.errorCode)) err.code = data.code || data.errorCode;
    // HTTP status, so pages can tell an auth denial (401/403) apart from
    // a network/server failure instead of treating every error as both.
    err.status = res.status;
    throw err;
  }
  return data;
}
