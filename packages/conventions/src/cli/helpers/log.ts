/** Logger shape the tooling entry points hand to reporters such as markdownlint-cli2. */
type Logger = (message: string) => void;

/** Severity a CLI sub-command logs at; it picks both the emoji and the console stream. */
type LogLevel = 'error' | 'info' | 'warn';

const LEVEL_EMOJI: Record<LogLevel, string> = {
  error: '❌',
  info: 'ℹ️ ',
  warn: '⚠️ ',
};

/**
 * Builds a prefixed logger for one CLI sub-command.
 * @param name Sub-command shown in the prefix.
 * @param level Severity, which picks both the emoji and the console stream.
 * @returns A logger writing `[conventions:<name>] <emoji> <message>`.
 */
function createLogger(name: string, level: LogLevel = 'info'): Logger {
  const prefix = `[conventions:${name}]`;

  return (message) => {
    const line = `${prefix} ${LEVEL_EMOJI[level]} ${message}`;
    if (level === 'warn') {
      console.warn(line);
    } else if (level === 'error') {
      console.error(line);
    } else {
      console.info(line);
    }
  };
}

export type { Logger, LogLevel };
export { createLogger };
