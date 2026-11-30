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
- Phase 2 reliability is complete. `browzat doctor` checks Node, installed files/builds, policy, token permissions,
  writable data folders, relay health, port conflicts and connected-browser version skew without changing state.
  CLI and MCP status output warn about mismatched relay/extension versions. The opt-in isolated recovery check stops
  and automatically restarts the relay, waits for the extension to reconnect and reuses an existing agent tab; it
  passes 4/4 separately on Chrome, Chromium, Edge and Firefox. Static checks pass.
- The local `main` HEAD is `c4e4916` after the reliability phase. It includes local commits `b98cca4`, `2c7b057`
  and `c4e4916` beyond `origin/main`; they have not been pushed. The installed relay and Firefox extension remain on
  version 1.0.0.
- An npm account signup was attempted in a Firefox agent tab with intended username `anisto`. npm returned its generic
  account-creation failure even after a real user click, and `npm whoami` still returned `ENEEDAUTH`; signup/publish
  work is paused. No email address or password is stored in project memory.
- The npm flow exposed a security gap: when a site changes a password input to `type=text` for a Show Password state,
  `snapshot` can return its value. The affected password must be treated as compromised and changed. Fix and test
  password-like field masking before resuming the permission-model roadmap.
- The npm agent tabs were cleaned up; no agent-owned Firefox tab remains. The user's current next focus is setting up
  a LinkedIn MCP, so browzat roadmap work should stay paused until explicitly resumed.

- Tab-group switch (2026-11-30): the Chromium popup has a "Group agent tabs" switch (storage.local `groupTabs`,
  default on). New agent tabs reuse the window's existing browzat group instead of creating one group per tab
  (the old code created four groups for four tabs), and turning the switch off ungroups only agent-owned tabs.
  A CDP check on Chrome for Testing passes 19/19 (old code fails the one-group checks). Comfort checks pass on
  Chromium, Edge, Chrome (4/4) and Firefox (3/3). Core checks pass on Edge, Chrome (68/68), Firefox (74/74) and
  Chromium (68/68 when run alone; 3 timing failures in the concurrent Chromium+Firefox pair). `npm run check` passes.

## Pending verification

- The `browzat` npm name still returns 404 and version 1.0.0 is not published. Publishing needs the owner to finish `npm login`/2FA on this machine, followed by `npm publish --access public` and `npm view browzat@1.0.0` verification.
- Chrome Web Store publishing and Firefox signing/addons.mozilla.org publishing remain owner-run release operations.
- Refresh the research landscape and README status text: the old gap table predates the implemented handoff, trusted Chromium input, upload, console/network capture and release work; README still contains stale private-repository and 0.4.0 test wording.
- The next non-release phase is the permission model: strengthen per-domain and per-tool rules for existing tabs and
  risky actions, add explicit user-controlled approval behaviour, and test it on every supported browser. Do not
  begin it until the password-like field masking regression is fixed and the user explicitly resumes browzat work.
