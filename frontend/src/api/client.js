// One place for every call to our backend. Requests go to relative /api paths, which the Vite
// dev server proxies to the Spring Boot backend (see vite.config.js).
//
// Calls return the raw fetch Response so callers keep their own status handling
// (for example a 404 from /api/buses/my-bus means "no bus registered yet").

/**
 * @param path    "/api/..." path, already including any query string
 * @param options method, JSON body (serialized here), Firebase user for the bearer token, signal
 */
export async function apiFetch(path, { method = "GET", body, user, headers = {}, signal } = {}) {
  const finalHeaders = { ...headers };
  if (body !== undefined) finalHeaders["Content-Type"] = "application/json";
  if (user) finalHeaders.Authorization = `Bearer ${await user.getIdToken()}`;

  return fetch(path, {
    method,
    headers: finalHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });
}

/** The server's {"error": "..."} message from a failed response, or the fallback text. */
export async function readError(res, fallback) {
  try {
    const body = await res.json();
    if (body?.error) return body.error;
  } catch {
    // not JSON
  }
  return fallback;
}

/** Query string from an object, skipping null/undefined values. */
export function toQuery(params) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) search.append(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : "";
}
