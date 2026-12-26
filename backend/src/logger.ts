export type LogLevel = "info" | "warn" | "error";
const recentErrors: Array<{ timestamp: string; event: string; errorCode: string }> = [];

export function logEvent(level: LogLevel, event: string, fields: Record<string, unknown> = {}) {
  const timestamp = new Date().toISOString();
  const line = JSON.stringify({ timestamp, level, event, ...fields });
  if (level === "error") {
    recentErrors.push({ timestamp, event, errorCode: typeof fields.errorCode === "string" ? fields.errorCode : "service-error" });
    if (recentErrors.length > 20) recentErrors.shift();
  }
  const stream = level === "error" ? process.stderr : process.stdout;
  const color = level === "error" ? 31 : level === "warn" ? 33 : 32;
  const useColor = process.env.NO_COLOR === undefined && (process.env.FORCE_COLOR !== undefined || stream.isTTY);
  stream.write(`${useColor ? `\u001b[${color}m` : ""}${line}${useColor ? "\u001b[0m" : ""}\n`);
}

export function getRecentErrors() { return [...recentErrors].reverse(); }
