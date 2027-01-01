# Contributing

Thanks for your interest in contributing to Azure DevOps Pipelines Enhanced!

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) 22 or later
- [VS Code](https://code.visualstudio.com/) 1.85.0 or later

### Setup

```bash
git clone https://github.com/powershellpr0mpt/vscode-azdo-pipelines-enhanced.git
cd vscode-azdo-pipelines-enhanced
npm install
```

### Development

```bash
npm run build      # Build the extension
npm run watch      # Build and watch for changes
npm test           # Run tests
npm run lint       # Type-check with TypeScript
```

### Testing in VS Code

1. Open the project in VS Code
2. Press `F5` to launch a new Extension Development Host window
3. The extension will be active in the new window

## Making Changes

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/my-feature`)
3. Make your changes
4. Run tests (`npm test`)
5. Commit your changes with a descriptive message
6. Push to your fork and open a Pull Request

## Commit Messages

Use conventional commit format:

- `feat:` — new features
- `fix:` — bug fixes
- `chore:` — maintenance tasks
- `docs:` — documentation changes
- `test:` — test additions or fixes
- `ci:` — CI/CD changes

## Project Structure

```
src/
  api/          - Azure DevOps REST API client
  auth/         - Microsoft authentication
  git/          - Git remote URL parsing
  logs/         - Log viewing (content provider, ANSI parser, decorations)
  model/        - Domain types and timeline tree assembly
  services/     - Pipeline data service with caching and polling
  treeViews/    - VS Code tree data providers and node definitions
  extension.ts  - Entry point
  log.ts        - Shared output channel logger
test/           - Unit tests (mirrors src/ structure)
```

## Reporting Issues

Please use [GitHub Issues](https://github.com/powershellpr0mpt/vscode-azdo-pipelines-enhanced/issues) with the provided templates for bug reports and feature requests.

## Code of Conduct

Be respectful and constructive. We're all here to build something useful.
