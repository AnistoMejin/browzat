# Project workflow memory

Complete work one phase at a time.

Before starting the next phase, finish the current phase, run its phase-specific tests on every available supported browser, fix any failures, rerun those tests successfully, and run the relevant static checks. Report the verified result before advancing.

Run multi-browser verification in pairs when all-browser concurrency creates local resource pressure. A failed or timed-out concurrent run does not satisfy phase completion.

## Current verified state (2026-11-25, version 1.0.0)

- Fixed Chrome element screenshot hangs by using visible-tab capture plus cropping for non-transparent element screenshots, while retaining CDP for full-page and transparent captures.
- Core checks run before the comfort cleanup section, because `tabs cleanup` intentionally closes every agent-owned tab.
- Handoff checks poll for the card instead of depending on fixed sleeps, and Firefox link clicks allow a short navigation grace period.
- Phase-specific output checks pass on Chrome, Chromium, Edge and Firefox (8/8 each).
- Core checks pass on Chrome, Chromium and Edge (68/68 each) and Firefox (74/74). The added checks prove that
  sensitive URL values, authentication/API-key headers and secret fields in JSON request/response bodies do not
  reach the MCP client on any supported browser.
- The full headless and headed Google Chrome suites pass (131/131 each), and `npm run check` passes.
- The installed relay and the live Chrome and Firefox extensions are paired on port 19789 and all report version 1.0.0. The installed extension paths are `%USERPROFILE%\.mcp-servers\browser-mcp\dist\chromium` and `%USERPROFILE%\.mcp-servers\browser-mcp\dist\firefox\manifest.json`.
- A live Chrome smoke test opened `https://example.com` and returned its accessibility snapshot successfully; the reported Chrome failure was not reproducible while the 1.0.0 relay and extension were connected.
- Headed Chromium-family input waits for debugger UI layout changes before locating the first click target, resets the pointer after drag interception, retries transient tab-edit busy errors, and records a final visual frame on stop.
- Release archive generation and `npm pack --dry-run` pass. Generated `release/` files are ignored because tag CI rebuilds and attaches them.
- Commits `a196e95`, `3a3bc1f` and `8e1ae34` are pushed to `main`. Tag `v1.0.0`, its GitHub Actions release run and the public GitHub release all succeeded; the release contains Chromium, Firefox, npm tarball and SHA-256 assets.
- GitHub/npm SEO uses the descriptive Browser MCP title and summary, focused discovery keywords/topics, an early quick-start, public feature/use-case copy and accurate repository metadata.
- The GitHub social preview is uploaded and the public repository HTML exposes the custom repository image through `og:image`, with the expected title and description metadata.
- Competitor research covers 2,727 discovered repositories, 18 close README comparisons and 10 source reference clones. The current assessment is 8.9/10 for technical capability, 6.4/10 for public-market readiness and 8.0/10 combined; browzat's strongest position is unified real-profile Chrome, Edge and Firefox automation.
- Phase 1 of the post-1.0 non-release hardening roadmap is complete. Network details now redact URL credentials,
  sensitive query fields, cookies, authorization/API-key headers and common secret fields in structured bodies by
  default; binary response bytes are hidden. Raw network output requires the owner-controlled
  `BROWSER_MCP_REVEAL_SENSITIVE`/`reveal_sensitive` startup setting. Tool presets, the evaluate switch, site policy
  and the metadata-only audit log are documented.

## Pending verification

- The `browzat` npm name still returns 404 and version 1.0.0 is not published. Publishing needs the owner to finish `npm login`/2FA on this machine, followed by `npm publish --access public` and `npm view browzat@1.0.0` verification.
- Chrome Web Store publishing and Firefox signing/addons.mozilla.org publishing remain owner-run release operations.
- Refresh the research landscape and README status text: the old gap table predates the implemented handoff, trusted Chromium input, upload, console/network capture and release work; README still contains stale private-repository and 0.4.0 test wording.
- The next non-release phase is reliability: add a `doctor` command, version-skew diagnostics and focused
  relay/extension reconnect and crash-recovery tests. Do not begin it until the security phase result is reported.
