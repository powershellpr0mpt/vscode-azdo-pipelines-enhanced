export interface AzdoRepoContext {
  org: string;
  project: string;
  repo: string;
}

const AZDO_HTTPS_REGEX =
  /^https:\/\/(?:[^@]+@)?dev\.azure\.com\/([^/]+)\/([^/]+)\/_git\/([^/]+?)(?:\.git)?$/;

const AZDO_LEGACY_REGEX =
  /^https:\/\/([^.]+)\.visualstudio\.com\/([^/]+)\/_git\/([^/]+?)(?:\.git)?$/;

const AZDO_SSH_REGEX =
  /^git@ssh\.dev\.azure\.com:v3\/([^/]+)\/([^/]+)\/([^/]+?)(?:\.git)?$/;

export function parseAzdoRemoteUrl(url: string): AzdoRepoContext | undefined {
  for (const regex of [AZDO_HTTPS_REGEX, AZDO_LEGACY_REGEX, AZDO_SSH_REGEX]) {
    const match = url.match(regex);
    if (match) {
      return {
        org: decodeURIComponent(match[1]),
        project: decodeURIComponent(match[2]),
        repo: decodeURIComponent(match[3]),
      };
    }
  }
  return undefined;
}
