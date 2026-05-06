export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";
const order: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };

function parseLevel(value: string | undefined): LogLevel {
  if (value === "debug" || value === "info" || value === "warn" || value === "error" || value === "silent") return value;
  return "info";
}

export class Logger {
  private readonly level: LogLevel;

  constructor(level: LogLevel = parseLevel(process.env.PI_OPENCODE_GO_ROTATOR_LOG_LEVEL)) {
    this.level = level;
  }

  child(scope: string): Logger {
    return new ScopedLogger(this.level, scope);
  }

  log(level: Exclude<LogLevel, "silent">, message: string, meta?: Record<string, unknown>): void {
    if (order[level] < order[this.level]) return;
    const redacted = redact(message);
    const suffix = meta ? ` ${redact(JSON.stringify(meta))}` : "";
    process.stderr.write(`${new Date().toISOString()} ${level.toUpperCase()} ${redacted}${suffix}\n`);
  }

  debug(message: string, meta?: Record<string, unknown>): void { this.log("debug", message, meta); }
  info(message: string, meta?: Record<string, unknown>): void { this.log("info", message, meta); }
  warn(message: string, meta?: Record<string, unknown>): void { this.log("warn", message, meta); }
  error(message: string, meta?: Record<string, unknown>): void { this.log("error", message, meta); }
}

class ScopedLogger extends Logger {
  private readonly scope: string;

  constructor(level: LogLevel, scope: string) {
    super(level);
    this.scope = scope;
  }

  override log(level: Exclude<LogLevel, "silent">, message: string, meta?: Record<string, unknown>): void {
    super.log(level, `[${this.scope}] ${message}`, meta);
  }
}

export function redact(value: string): string {
  return value
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
    .replace(/(sk-[A-Za-z0-9._\-]{12,})/g, "[REDACTED]")
    .replace(/(opencode_[A-Za-z0-9._\-]{8,})/g, "[REDACTED]");
}

export const logger = new Logger();
