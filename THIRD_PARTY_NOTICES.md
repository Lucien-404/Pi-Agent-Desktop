# Third party notices

The desktop activity presentation independently uses Pi SDK events, with zen-tui 1.1.0 (../zen-tui, installed as pi-zenbar) as a read-only behavioral reference. No zen-tui source or theme was copied. The pi-subagents 0.78.0 public RPC widget protocol is read-only reference material for bounded text interoperability; that package is not bundled or copied by this change.

public/pi.svg is the Pi favicon downloaded from https://pi.dev/favicon.svg on 2026-10-22, attributed to Earendil Inc. and Pi contributors. The website identifies its content as MIT licensed. public/pi-app.png and build/icon.ico adapt that mark onto a desktop icon background; scripts/icons.mjs reproduces these assets. This independently developed desktop application is not presented as an official Earendil product.

packages/migrated-profile is a local copy of pi-agent-profile-manager 0.5.1 (MIT), from ../pi-agent-profile/src and scripts. Its LICENSE is retained. Adaptations are confined to this repository. The 0.1.5 desktop policy makes omitted capability fields unrestricted, while explicit empty lists remain denied; migrated regression fixtures distinguish these cases.

packages/migrated-web contains pi-web-ui-server 0.3.2 tree, Git and session-options algorithms and test sources (MIT), copied from ../pi-web-ui-server. Its LICENSE is retained.

Pi SDK 1.2.0 and the remaining npm dependency licenses ship in their respective package folders. The lockfile records the exact dependency graph. Electron, React, Monaco, xterm.js, Zustand, Zod and node-pty are third party components; this application does not claim authorship of them.

The typed adaptations in packages/conversation-tree and packages/git-checkpoints derive from the retained MIT web plugin algorithms. THIRD_PARTY_LICENSES.txt collects the actual installed dependency license/notice texts, including frontend components bundled into the renderer.
