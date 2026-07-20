import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the 'vscode' module before importing the source under test. Only the
// surface AzdoAuthService touches is stubbed; getSession is a spy so each test
// can control what VS Code "returns" and assert how it was called.
const getSession = vi.fn();

vi.mock("vscode", () => ({
  authentication: {
    getSession: (...args: unknown[]) => getSession(...args),
  },
}));

import { AzdoAuthService } from "../../src/auth/auth";

const AZDO_RESOURCE_ID = "499b84ac-1321-427f-aa17-267ca6975798";
const SCOPES = [`${AZDO_RESOURCE_ID}/.default`];

function makeSession(id: string, label: string, token = "tok") {
  return { accessToken: token, account: { id, label }, id: "session-id", scopes: SCOPES };
}

describe("AzdoAuthService.signIn", () => {
  beforeEach(() => getSession.mockReset());

  it("forces a fresh account picker (forceNewSession) instead of silently reusing a session", async () => {
    getSession.mockResolvedValue(makeSession("acc-1", "user@contoso.com"));
    const auth = new AzdoAuthService();

    const session = await auth.signIn();

    expect(getSession).toHaveBeenCalledWith("microsoft", SCOPES, {
      clearSessionPreference: true,
      forceNewSession: true,
    });
    // It must NOT fall back to the silent createIfNone behavior that caused the
    // wrong account to get "stuck" with no prompt.
    const opts = getSession.mock.calls[0][2] as Record<string, unknown>;
    expect(opts.createIfNone).toBeUndefined();
    expect(opts.silent).toBeUndefined();
    expect(session?.account.label).toBe("user@contoso.com");
    expect(auth.isSignedIn()).toBe(true);
  });

  it("stays signed out when the picker yields no session (user dismissed it)", async () => {
    getSession.mockResolvedValue(undefined);
    const auth = new AzdoAuthService();

    const session = await auth.signIn();

    expect(session).toBeUndefined();
    expect(auth.isSignedIn()).toBe(false);
  });
});

describe("AzdoAuthService.signOut", () => {
  beforeEach(() => getSession.mockReset());

  it("clears the cached session so the extension is signed out", async () => {
    getSession.mockResolvedValue(makeSession("acc-1", "user@contoso.com"));
    const auth = new AzdoAuthService();
    await auth.signIn();
    expect(auth.isSignedIn()).toBe(true);

    await auth.signOut();

    expect(auth.isSignedIn()).toBe(false);
    expect(auth.getAccountLabel()).toBeUndefined();
  });

  it("forces the next getToken to re-acquire a session", async () => {
    getSession.mockResolvedValue(makeSession("acc-1", "user@contoso.com", "first"));
    const auth = new AzdoAuthService();
    await auth.signIn();
    await auth.signOut();

    getSession.mockReset();
    getSession.mockResolvedValue(makeSession("acc-2", "other@contoso.com", "second"));
    const token = await auth.getToken();

    // After sign-out, getToken must go back to VS Code (silently) rather than
    // returning a stale token.
    expect(getSession).toHaveBeenCalledWith("microsoft", SCOPES, { silent: true });
    expect(token).toBe("second");
  });
});

describe("AzdoAuthService.getToken", () => {
  beforeEach(() => getSession.mockReset());

  it("throws a clear error when there is no session", async () => {
    getSession.mockResolvedValue(undefined);
    const auth = new AzdoAuthService();

    await expect(auth.getToken()).rejects.toThrow("Not signed in to Azure DevOps");
  });

  it("returns the access token from a silently acquired session", async () => {
    getSession.mockResolvedValue(makeSession("acc-1", "user@contoso.com", "abc123"));
    const auth = new AzdoAuthService();

    expect(await auth.getToken()).toBe("abc123");
    expect(getSession).toHaveBeenCalledWith("microsoft", SCOPES, { silent: true });
  });
});
