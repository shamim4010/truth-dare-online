export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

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
    if (data && data.code) err.code = data.code;
    throw err;
  }
  return data;
}
