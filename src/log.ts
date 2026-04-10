interface Logger {
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
  debug(message: string, ...args: unknown[]): void;
}

let channel: Logger | undefined;

const noopLogger: Logger = {
  info() {},
  warn() {},
  error() {},
  debug() {},
};

export function initLog(context: { subscriptions: { push(d: unknown): void } }): Logger {
  // Dynamic import to avoid pulling in vscode at module load time
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const vscode = require("vscode");
  channel = vscode.window.createOutputChannel("Azure Pipelines", { log: true });
  context.subscriptions.push(channel);
  return channel as Logger;
}

export function log(): Logger {
  return channel ?? noopLogger;
}
