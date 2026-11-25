# Security

browzat lets a program act in your logged-in browsers, so a flaw in it can expose every site you are signed in to.
Please report problems privately.

## Reporting a vulnerability

Report it privately to the repository owner on GitHub. If the repository is public and private vulnerability
reporting is switched on, use **Security → Report a vulnerability**. Do not open a public issue for a security
problem. Include the version (`package.json`), browser and operating system, and the steps
to reproduce. You will get a reply within 7 days.

## Supported versions

Only the latest version on `main` receives fixes.

## Security model

| Protection | How |
|---|---|
| Local only | The relay listens on `127.0.0.1`; nothing is reachable from the network. |
| Pairing token | 256-bit random token in `~/.browser-mcp/token`, file mode 0600 on Linux. The extension and the relay each prove knowledge of it (HMAC challenge in both directions) before any command is accepted. |
| Web pages cannot use the relay | Requests with a web `Origin` or an unexpected `Host` are refused. |
| Agent scope | The agent sees and closes only tabs it opened unless told otherwise; password field values are never returned by `snapshot`. |
| Network redaction | URL credentials, sensitive query fields, cookies, authorization/API-key headers and common secret fields in JSON/form bodies are redacted before network details reach the MCP client. |
| Restricted tools | Owner-controlled presets can hide risky tools, disable agent-supplied JavaScript and allow or block destination hosts. |
| Local audit | A metadata-only `audit.jsonl` records tool name, browser/tab, duration, success and result size, never tool arguments or page data. |

## Permissions

The Chrome and Edge extension uses the `debugger` permission (since 0.4.0) for real input and uploads. It attaches
only to the tab the agent is acting in, only for the duration of the action plus 8 seconds, and the browser shows its
"started debugging this browser" bar whenever it is attached. `upload` can read any local file the agent names; the
agent decides which files go to which site, so connect only agents you trust.

Since 0.5.0 the extension also uses `webRequest` and `webNavigation` (Firefox: plus `webRequestBlocking`) to record
requests, and a content script that starts in every Firefox page. What is recorded:

- Only in tabs the agent opened, or a tab the agent was told to watch. Your other tabs are not recorded. The Firefox
  content script removes itself from those tabs as soon as it learns they are not the agent's, and puts the page's
  console back as it was.
- The extension's in-memory record can include cookies, authorization headers and form data. Before a network result
  reaches the MCP client, the server redacts URL credentials, sensitive query fields, cookie/authentication/API-key
  headers and common token, password, session and secret fields in structured bodies. Binary response bytes are
  hidden. The owner can deliberately disable this output filter only at server startup with
  `BROWSER_MCP_REVEAL_SENSITIVE=1` or `"reveal_sensitive": true` in `~/.browser-mcp/config.json`.
- Redaction is defense in depth, not a guarantee for arbitrary prose or an unknown encoding. Keep response-body
  recording off unless needed. The in-memory network log is dropped when the tab closes.

Since 0.6.0 the extension uses the `cookies` permission to read and change cookies for the site selected by a tab.
Cookie and Web Storage values can be login secrets. They are returned only to the requesting agent and are never
written to the relay log. `storage_state` files contain those secrets in plain text, are created with private file
permissions under `~/.browser-mcp/output`, and should be deleted when they are no longer needed. Clear and restore
operations are deliberately limited to one site so they cannot wipe every login in a real browser profile.

Since 0.7.0 Chrome and Edge can keep the debugger attached while `emulate` settings are active. Reset emulation when
the task is done. Per-tab header overrides can add or remove request headers, so they may change authentication and
site behaviour. Screenshot and PDF paths accept only their image or PDF extensions, never overwrite an existing file,
and create files with private permissions.

Performance traces can contain page URLs, script names and timing data. Visual recordings contain screenshots. Both
are written under the private output folder and should be deleted when no longer needed. Audits run entirely in the
tab and return findings only. Chromium logpoints evaluate a console expression at a chosen source location and keep
the debugger attached until they are cleared.

## What it does not protect against

- Other software running under your user account can read the token file and drive your browsers.
- An agent you connect can do anything you can do on the sites you are logged in to. Only connect agents you trust,
  and watch what they do.
- Cookie/storage tools intentionally return requested values, and arbitrary page text, console output or an
  unrecognised network-body format may still contain secrets. Do not treat redaction as a sandbox.
- Firefox loads the add-on as a temporary, unsigned add-on.

## Secrets in this repository

None are committed. Local secrets (for example a GitHub token) go in `.env`, which git ignores.
