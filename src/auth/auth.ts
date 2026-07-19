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
    this.log.info(`Clearing cached auth session${this.session ? ` (was: ${this.session.account.label})` : ""}`);
    this.session = undefined;
  }

  /**
   * Interactive sign-in. Forces VS Code to show the Microsoft account
   * picker so the user can choose (or add) the account that has access
   * to the target Azure DevOps organization.
   *
   * `forceNewSession` is what reliably surfaces the account picker —
   * `clearSessionPreference` alone only resets the remembered choice and
   * VS Code will still silently reuse an existing session when one exists,
   * which is why a wrong/unauthorized account can get "stuck" with no prompt.
   */
  async signIn(): Promise<vscode.AuthenticationSession | undefined> {
    try {
      // Drop any cached session and force a fresh account picker.
      this.session = undefined;
      this.session = await vscode.authentication.getSession("microsoft", SCOPES, {
        clearSessionPreference: true,
        forceNewSession: true,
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

  /**
   * Clear the extension's cached session so the next call re-authenticates.
   *
   * VS Code does not expose an API to remove the underlying Microsoft
   * account session (that lives in the Accounts menu), so this drops our
   * reference and lets the next `signIn()` force a fresh account picker.
   */
  async signOut(): Promise<void> {
    this.log.info(`Signing out${this.session ? ` (${this.session.account.label})` : ""}`);
    this.session = undefined;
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
