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

export async function api(path, { method = "GET", body, token } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token || getToken() ? { Authorization: `Bearer ${token || getToken()}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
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
