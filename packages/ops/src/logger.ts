const SENSITIVE_KEY = /(authorization|cookie|password|secret|token|api.?key|private.?key|credential)/i;

export function redactForLog(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[TRUNCATED]";
  if (typeof value === "string") return value.length > 500 ? `${value.slice(0, 500)}…[TRUNCATED]` : value;
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => redactForLog(item, depth + 1));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).slice(0, 50).map(([key, item]) => [key, SENSITIVE_KEY.test(key) ? "[REDACTED]" : redactForLog(item, depth + 1)]));
  }
  return value;
}

export class StructuredLogger {
  constructor(private readonly context: Record<string, unknown> = {}) {}

  info(event: string, fields: Record<string, unknown> = {}): void { this.write("info", event, fields); }
  warn(event: string, fields: Record<string, unknown> = {}): void { this.write("warn", event, fields); }
  error(event: string, fields: Record<string, unknown> = {}): void { this.write("error", event, fields); }

  private write(level: string, event: string, fields: Record<string, unknown>): void {
    console.log(JSON.stringify(redactForLog({ level, event, ...this.context, ...fields })));
  }
}
