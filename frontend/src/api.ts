type ApiError = { error?: string };

async function post<T>(path: string, body: unknown): Promise<T> {
  const token = localStorage.getItem("krikbuzz-token");
  const response = await fetch(`/api${path}`, {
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
  const response = await fetch(`/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const data = await response.json() as T & ApiError;
  if (!response.ok) throw new Error(data.error ?? "Request failed");
  return data;
}

export const api = { get, post };
