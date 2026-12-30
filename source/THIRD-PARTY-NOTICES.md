# Third-party runtime components

Windows x64 binaries match the SHA-256 values published in the official release pages:
- Node.js v24.19.0: https://nodejs.org/en/blog/release/v24.19.0 — win-x64/node.exe: 3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237. License and bundled notices in licenses/Node-LICENSE.txt.
- cloudflared v2026.11.0: https://github.com/cloudflare/cloudflared/releases/tag/2026.11.0 — cloudflared-windows-amd64.exe: d5c1d82031da6253dcdcff64c944cd0fe063016edeb2e4fd088075fc9bd52d0a. License in licenses/cloudflared-LICENSE.txt.
- web-push and dependencies: pinned package-lock.json; package-specific licenses retained in node_modules.
- Codex Pocket is a separate local companion app; no OpenAI/Codex binaries or login credentials are distributed.
- Linux x64 Node.js 24.19.0 is extracted from the pinned node-linux-x64 npm archive. @node-rs/argon2 2.2.2 (MIT) uses the locked native binary for each target. Linux cloudflared is installed separately.
- Windows QR codes are generated locally with qrcode-generator 2.0.4 (MIT). Its license and the http_ece MIT notice are included in licenses/. jsQR 1.4.0 is a development-only decoder, excluded from both runtime archives.
