import * as vscode from "vscode";

const AZDO_RESOURCE_ID = "499b84ac-1321-427f-aa17-267ca6975798";
const SCOPES = [`${AZDO_RESOURCE_ID}/.default`];

export class AzdoAuthService {
  private session: vscode.AuthenticationSession | undefined;

  async getToken(): Promise<string> {
    if (!this.session) {
      this.session = await this.getSession(true);
    }
    return this.session!.accessToken;
  }

  async signIn(): Promise<vscode.AuthenticationSession | undefined> {
    this.session = await vscode.authentication.getSession("microsoft", SCOPES, {
      createIfNone: true,
    });
    return this.session;
  }

  async getSession(silent: boolean = false): Promise<vscode.AuthenticationSession | undefined> {
    try {
      this.session = await vscode.authentication.getSession(
        "microsoft",
        SCOPES,
        silent ? { silent: true } : { createIfNone: true }
      );
      return this.session;
    } catch {
      this.session = undefined;
      return undefined;
    }
  }

  isSignedIn(): boolean {
    return this.session !== undefined;
  }

  onDidChangeSession(callback: () => void): vscode.Disposable {
    return vscode.authentication.onDidChangeSessions((e) => {
      if (e.provider.id === "microsoft") {
        this.session = undefined;
        callback();
      }
    });
  }
}
