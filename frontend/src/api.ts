type ApiError = { error?: string };
const apiOrigin = (import.meta.env.VITE_API_BASE_URL ?? "").trim().replace(/\/+$/, "");

async function post<T>(path: string, body: unknown): Promise<T> {
  const token = localStorage.getItem("krikbuzz-token");
  const response = await fetch(`${apiOrigin}/api${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await response.json() as T & ApiError;
  if (!response.ok) throw new Error(data.error ?? "Request failed");
  return data;
}

async function get<T>(path: string): Promise<T> {
  const token = localStorage.getItem("krikbuzz-token");
  const response = await fetch(`${apiOrigin}/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const data = await response.json() as T & ApiError;
  if (!response.ok) throw new Error(data.error ?? "Request failed");
  return data;
}

async function mutate<T>(method: "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const token = localStorage.getItem("krikbuzz-token");
  const response = await fetch(`${apiOrigin}/api${path}`, { method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  if (response.status === 204) return undefined as T;
  const data = await response.json() as T & ApiError;
  if (!response.ok) throw new Error(data.error ?? "Request failed");
  return data;
}

export const api = { get, post, patch: <T>(path: string, body: unknown) => mutate<T>("PATCH", path, body), delete: <T>(path: string) => mutate<T>("DELETE", path) };
