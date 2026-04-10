# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability, please report it responsibly.

**Do not open a public GitHub issue for security vulnerabilities.**

Instead, please email the maintainers or use [GitHub's private vulnerability reporting](https://github.com/powershellpr0mpt/vscode-azdo-pipelines-enhanced/security/advisories/new).

Include:
- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Suggested fix (if any)

We will acknowledge receipt within 48 hours and aim to provide a fix within 7 days for critical issues.

## Scope

This extension:
- Authenticates via VS Code's built-in Microsoft auth provider (no custom token storage)
- Communicates only with `dev.azure.com` REST APIs
- Does not store or transmit credentials outside of VS Code's authentication system
- Does not execute any code from pipeline logs or API responses
