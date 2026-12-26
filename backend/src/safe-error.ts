export function safeErrorLabel(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" && /^[A-Z0-9_]+$/.test(error.code)) {
    if (error.code === "P2028" && "message" in error && typeof error.message === "string") {
      const detail = error.message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]").replace(/\s+/g, " ").slice(0, 120);
      return detail ? `P2028 (${detail})` : "P2028";
    }
    return error.code;
  }
  return error instanceof Error ? error.name : "UnknownError";
}
