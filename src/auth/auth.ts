import * as vscode from "vscode";

const AZDO_RESOURCE_ID = "499b84ac-1321-427f-aa17-267ca6975798";
const SCOPES = [`${AZDO_RESOURCE_ID}/.default`];

interface Logger {
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
}

const noopLog: Logger = { info() {}, warn() {} };

export class AzdoAuthService {
  private session: vscode.AuthenticationSession | undefined;
  private log: Logger = noopLog;

  setLogger(logger: Logger): void {
    this.log = logger;
  }

  async getToken(): Promise<string> {
    if (!this.session) {
      this.session = await this.getSession();
    }
    if (!this.session) {
      throw new Error("Not signed in to Azure DevOps");
    }
    return this.session.accessToken;
  }

  getAccountLabel(): string | undefined {
    return this.session?.account.label;
  }

  clearSession(): void {
    this.log.info(`Clearing cached auth session${this.session ? ` (was: ${this.session.label ?? this.session.account.label})` : ""}`);
    this.session = undefined;
  }

  /**
   * Interactive sign-in. Shows account picker so the user can choose
   * which Microsoft account to use.
   *
   * VS Code's forceNewSession doesn't reliably show an account picker —
   * it often just refreshes the existing session. So we first try
   * clearSessionPreference (available in newer VS Code), then fall back
   * to forceNewSession with a clear message.
   */
  async signIn(): Promise<vscode.AuthenticationSession | undefined> {
    try {
      // Clear any cached session preference so VS Code asks again
      this.session = undefined;
      this.session = await vscode.authentication.getSession("microsoft", SCOPES, {
        clearSessionPreference: true,
        createIfNone: true,
      });
      if (this.session) {
        this.log.info(`Signed in as: ${this.session.account.label} (${this.session.account.id})`);
      }
      return this.session;
    } catch {
      this.session = undefined;
      return undefined;
    }
  }

  async getSession(): Promise<vscode.AuthenticationSession | undefined> {
    try {
      this.session = await vscode.authentication.getSession(
        "microsoft",
        SCOPES,
        { silent: true }
      );
      if (this.session) {
        this.log.info(`Auth session: ${this.session.account.label} (${this.session.account.id})`);
      }
      return this.session;
    } catch {
      this.session = undefined;
      return undefined;
    }
  }

  isSignedIn(): boolean {
    return this.session !== undefined;
  }
}
