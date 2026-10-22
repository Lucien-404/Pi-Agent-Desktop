# Development

Read IMPLEMENTATION_PLAN.md and docs/PROGRESS.md before changing behavior. This is an Electron desktop application with an isolated Pi SDK utility process, not a replacement agent loop.

Use `npm ci`, `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run build`, `npm run package:win`. Evidence scripts use temporary agent directories and offline providers. Never run tests with user credentials. Never edit neighboring plugins or global Pi.

Renderer uses only the typed preload API. Pi imports belong to the adapter/host and the attributed migrated Profile implementation. Contracts cannot import Electron or Pi. Keep one writer per session and one task per canonical working directory. Do not bypass permission gates, silently overwrite dirty files, delete branches, or use reset --hard/clean. Incomplete restore journals block writes until recovery.

Migrated code and tests retain their upstream licenses and attribution. Update progress with actual evidence; do not mark milestones complete from scaffolding.
