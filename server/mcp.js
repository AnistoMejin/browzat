'use strict';
// MCP server (stdio). Thin: every tool call is forwarded to the relay, which forwards it to a browser extension.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const C = require('./common');
const { loadToolModules, mergeTools, TAB } = require('./tool-modules');
const policyFactory = require('./policy');
const redactor = require('./redact');
const diagnostics = require('./diagnostics');

const TOOLS = [
  {
    name: 'status',
    description: "Show which of the user's browsers (firefox, chrome, edge) are connected. Call it when a tool says no browser is connected.",
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'tabs',
    description: "List, open, close or focus tabs in the user's real, logged-in browser. new opens a background tab and returns its handle. list shows only the tabs you opened unless all is true. Close only tabs you opened. In Firefox, containers lists the Multi-Account Containers and new can open a tab in one.",
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'new', 'close', 'activate', 'containers', 'cleanup'] },
        container: { type: 'string', description: 'new, Firefox only: name of the container to open the tab in.' },
        browser: { type: 'string', description: 'firefox, chrome or edge. Needed for new when several browsers are connected.' },
        url: { type: 'string', description: 'new: the page to open.' },
        tab: TAB,
        all: { type: 'boolean', description: "list: include the user's own tabs." },
        active: { type: 'boolean', description: 'new: bring the tab to the front.' },
        force: { type: 'boolean', description: 'close: allow closing a tab you did not open, only when the user asks.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'navigate',
    description: 'Go to a URL in a tab, or go back, forward or reload. Waits for the page to load.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        url: { type: 'string' },
        action: { type: 'string', enum: ['back', 'forward', 'reload'] },
        timeout_ms: { type: 'number' },
      },
      required: ['tab'],
    },
  },
  {
    name: 'snapshot',
    description: 'Read a page as a compact text outline. Interactive elements carry refs like [e12] that click and type accept. Password values are masked. Prefer this over screenshot.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        interactive: { type: 'boolean', description: 'Only interactive elements.' },
        find: { type: 'string', description: 'Only lines containing this text.' },
        selector: { type: 'string', description: 'CSS selector: read only this part of the page.' },
        frames: { type: 'boolean', description: 'Also read iframes.' },
        hrefs: { type: 'boolean', description: 'Show link targets.' },
        max_chars: { type: 'number', description: 'Default 10000.' },
      },
      required: ['tab'],
    },
  },
  {
    name: 'click',
    description: 'Click an element by snapshot ref or CSS selector. Chrome and Edge use real mouse input (pages trust it); Firefox simulates it. Reports the new URL if the page navigated, and any alert/confirm/prompt the click caused.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        ref: { type: 'string' },
        selector: { type: 'string' },
        double: { type: 'boolean' },
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
      },
      required: ['tab'],
    },
  },
  {
    name: 'type',
    description: 'Set the text of a field, or choose an option of a select by its label. Replaces the current value unless clear is false. submit presses Enter afterwards.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        ref: { type: 'string' },
        selector: { type: 'string' },
        text: { type: 'string' },
        clear: { type: 'boolean' },
        submit: { type: 'boolean' },
      },
      required: ['tab', 'text'],
    },
  },
  {
    name: 'press_key',
    description: 'Press a key such as Enter, Escape, Tab, ArrowDown, PageDown or Control+a on an element, or on the focused element when no ref is given.',
    inputSchema: {
      type: 'object',
      properties: { tab: TAB, key: { type: 'string' }, ref: { type: 'string' }, selector: { type: 'string' } },
      required: ['tab', 'key'],
    },
  },
  {
    name: 'evaluate',
    description: "Run JavaScript in the page and return the result. Give an expression, or a function body with return. Firefox runs it in the extension's content-script world (page variables are under window.wrappedJSObject). Chrome and Edge run it in the page, which fails on sites whose CSP forbids eval.",
    inputSchema: {
      type: 'object',
      properties: { tab: TAB, code: { type: 'string' } },
      required: ['tab', 'code'],
    },
  },
  {
    name: 'wait_for',
    description: 'Wait until text or a CSS selector appears (or disappears, with gone), or simply wait time_ms.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        text: { type: 'string' },
        selector: { type: 'string' },
        gone: { type: 'boolean' },
        timeout_ms: { type: 'number', description: 'Default 10000.' },
        time_ms: { type: 'number' },
      },
      required: ['tab'],
    },
  },
  {
    name: 'screenshot',
    description: 'Capture a tab as an image: the visible part (default), the whole page (full_page) or one element (ref or selector). The image is returned and saved; with path it is only saved. Costs far more than snapshot.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB, full_page: { type: 'boolean' }, ref: { type: 'string' }, selector: { type: 'string' },
        format: { type: 'string', enum: ['jpeg', 'png', 'webp'] }, quality: { type: 'number' },
        max_width: { type: 'number', description: 'Default 1280.' }, transparent: { type: 'boolean' },
        path: { type: 'string', description: 'A new .jpg, .png or .webp file. A name is saved inside the output folder.' },
        timeout_ms: { type: 'number' },
      },
      required: ['tab'],
    },
  },
  {
    name: 'hover',
    description: 'Move the mouse over an element (menus, tooltips). Real mouse on Chrome and Edge; simulated events on Firefox (CSS :hover does not apply there).',
    inputSchema: {
      type: 'object',
      properties: { tab: TAB, ref: { type: 'string' }, selector: { type: 'string' } },
      required: ['tab'],
    },
  },
  {
    name: 'drag',
    description: 'Drag one element onto another (HTML5 drag and drop or mouse-based sortable lists).',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        from_ref: { type: 'string' },
        from_selector: { type: 'string' },
        to_ref: { type: 'string' },
        to_selector: { type: 'string' },
      },
      required: ['tab'],
    },
  },
  {
    name: 'mouse',
    description: 'Mouse action at viewport coordinates in CSS pixels: click (default), move, down, up or wheel. For canvases, maps and sliders where there is no element to target.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        op: { type: 'string', enum: ['click', 'move', 'down', 'up', 'wheel'] },
        x: { type: 'number' },
        y: { type: 'number' },
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
        double: { type: 'boolean' },
        delta_x: { type: 'number', description: 'wheel: horizontal scroll in pixels.' },
        delta_y: { type: 'number', description: 'wheel: vertical scroll in pixels.' },
      },
      required: ['tab', 'x', 'y'],
    },
  },
  {
    name: 'upload',
    description: 'Put local files into a file input. Target the <input type=file> or the button that opens the file chooser. files are absolute paths on this computer.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        ref: { type: 'string' },
        selector: { type: 'string' },
        files: { type: 'array', items: { type: 'string' }, description: 'Absolute paths of the files to upload.' },
      },
      required: ['tab', 'files'],
    },
  },
  {
    name: 'dialog',
    description: "Set how the page's next alert/confirm/prompt is answered, before the action that opens it. Without this, alerts are accepted and confirm/prompt are dismissed, and the action's result reports each dialog. keep applies the answer to every dialog on this page.",
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        action: { type: 'string', enum: ['accept', 'dismiss'] },
        text: { type: 'string', description: 'prompt: the text to answer with.' },
        keep: { type: 'boolean' },
      },
      required: ['tab', 'action'],
    },
  },
  {
    name: 'network_requests',
    description: "List the requests a tab made: method, status, type, duration, URL, with a number to pass to network_request. Recorded for tabs you opened; calling it on another tab starts recording there. Static files (images, fonts, CSS, media) are hidden unless include_static. bodies: true starts recording response bodies for new requests (bodies: false stops).",
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        filter: { type: 'string', description: 'URL substring, glob with *, or /regex/.' },
        type: { type: 'string', description: 'Comma list of types: main_frame, sub_frame, xmlhttprequest, script, stylesheet, image, font, media, websocket, other.' },
        failed: { type: 'boolean', description: 'Only errors and HTTP status 400 or more.' },
        include_static: { type: 'boolean' },
        limit: { type: 'number', description: 'Newest N requests. Default 50.' },
        bodies: { type: 'boolean' },
        clear: { type: 'boolean', description: 'Empty the log first.' },
      },
      required: ['tab'],
    },
  },
  {
    name: 'network_request',
    description: 'Details of one request from network_requests: request and response headers, request body, and the response body when bodies are being recorded. Credentials, cookies and common token fields are redacted by default.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        request: { type: 'number', description: 'The number shown by network_requests.' },
        max_chars: { type: 'number', description: 'Cut the response body after this many characters. Default 20000.' },
      },
      required: ['tab', 'request'],
    },
  },
  {
    name: 'network_route',
    description: "Block or mock requests in a tab by URL pattern (substring, glob with *, or /regex/). action add (default) with block: true, or with status/body/content_type/headers to answer with a mock; remove (by id or pattern), list, or clear. Firefox keeps the server's status code for mocks.",
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        action: { type: 'string', enum: ['add', 'remove', 'list', 'clear'] },
        pattern: { type: 'string' },
        block: { type: 'boolean' },
        status: { type: 'number' },
        body: { type: 'string' },
        content_type: { type: 'string' },
        headers: { type: 'object', description: 'Extra response headers, as name: value.' },
        id: { type: 'number', description: 'remove: the route id.' },
      },
      required: ['tab'],
    },
  },
  {
    name: 'network_conditions',
    description: 'Chrome and Edge: make a tab offline or slow (latency, download and upload speed) to test how a site behaves; reset: true goes back to normal. Not available in Firefox.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        offline: { type: 'boolean' },
        latency_ms: { type: 'number' },
        download_kbps: { type: 'number' },
        upload_kbps: { type: 'number' },
        reset: { type: 'boolean' },
      },
      required: ['tab'],
    },
  },
  {
    name: 'console_messages',
    description: "The page's console messages and errors (uncaught exceptions, unhandled rejections, failed loads). Chrome and Edge return the whole history of the page; Firefox records from when the page started in a tab you opened. level: all (default), info, warn or error. clear: true hides these messages from later calls.",
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        level: { type: 'string', enum: ['all', 'info', 'warn', 'error'] },
        limit: { type: 'number', description: 'Newest N messages. Default 100.' },
        clear: { type: 'boolean' },
      },
      required: ['tab'],
    },
  },
  {
    name: 'handoff',
    description:
      'Ask the user to do something only a person can do in a tab (log in, 2FA, passkey, captcha, payment or delete ' +
      'confirmation, a click the site refuses from the agent), then wait. The tab comes to the front with a card showing ' +
      'your message and Continue / Cancel. Returns when the user answers, the tab closes, or timeout_s passes. ' +
      'Never solve a captcha yourself; hand off instead.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: TAB,
        message: { type: 'string', description: 'What the user should do, in one or two short sentences.' },
        timeout_s: { type: 'number', description: 'How long to wait. Default 300, maximum 600.' },
      },
      required: ['tab', 'message'],
    },
  },
];
const TOOL_NAMES = new Set(TOOLS.map((t) => t.name));

// Feature modules (server/tools/*.js, see the README there) add their tools after the built-in ones.
let ALL_TOOLS = TOOLS;
let MODULE_OF = new Map(); // tool name -> the module that runs it
let startError = null;
try {
  ({ tools: ALL_TOOLS, owner: MODULE_OF } = mergeTools(TOOLS, loadToolModules()));
} catch (e) {
  startError = e;
}
let POLICY;
try { POLICY = policyFactory.create(ALL_TOOLS, C); } catch (e) { startError = startError || e; }
const EXPOSED_TOOLS = POLICY ? POLICY.tools : ALL_TOOLS;

const INSTRUCTIONS =
  "Drives the user's own logged-in Firefox, Chrome and Edge through the browzat extension. " +
  'Open a tab with tabs (action new), read it with snapshot, then act on refs like e12 with click and type. ' +
  'Work only in tabs you opened unless the user asks for one of theirs. ' +
  'When only a person can proceed (login, 2FA, passkey, captcha, a confirmation the site will not accept from you), ' +
  'call handoff with a short instruction and wait, instead of asking in chat or retrying.';

const text = (t) => ({ content: [{ type: 'text', text: String(t) }] });
const handle = (browser, id) => `${browser}:${id}`;

// "firefox:12" -> { browser: 'firefox', tabId: 12 }; "12" -> { browser: undefined, tabId: 12 }.
function parseTab(tab) {
  const m = /^(?:([a-z0-9-]+):)?(\d+)$/i.exec(String(tab).trim());
  if (!m) throw new Error('tab must look like "firefox:12"');
  return { browser: m[1] ? m[1].toLowerCase() : undefined, tabId: Number(m[2]) };
}

function tabLine(browser, t) {
  return `${handle(browser, t.tabId)}${t.container ? ' [' + t.container + ']' : ''}${t.agent ? '' : ' (user tab)'}${t.active ? ' *' : ''}  ${t.title || ''}  ${t.url || ''}`;
}

function tabInfo(browser, r) {
  return `tab: ${handle(browser, r.tabId)}\nurl: ${r.url || ''}\ntitle: ${r.title || ''}` +
    (r.container ? `\ncontainer: ${r.container}` : '') +
    (r.group ? `\ngroup: ${r.group}` : '') +
    (r.reopened ? '\nnote: the containers add-on reopened this site in its assigned container; this is the new tab, use this handle' : '') +
    (r.timedOut ? '\nnote: the page was still loading when the wait ended' : '');
}

function fmtDialogs(list, hint) {
  if (!Array.isArray(list) || !list.length) return '';
  const lines = list.map((d) => `\ndialog: ${d.kind} ${JSON.stringify(d.message)} -> ${d.answer}${d.text != null ? ' with ' + JSON.stringify(d.text) : ''}`);
  const dismissed = list.some((d) => d.answer === 'dismissed');
  return lines.join('') + (hint && dismissed ? '\nnote: to accept it instead, call dialog with action accept, then repeat the action' : '');
}

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', json: 'application/json', html: 'text/html', xml: 'application/xml',
  zip: 'application/zip', mp4: 'video/mp4', mp3: 'audio/mpeg', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const UPLOAD_LIMIT = 50 * 1024 * 1024;

// Checks the files exist. Chrome and Edge read them from disk themselves; Firefox gets their contents.
async function uploadFiles(list, browser) {
  list = (Array.isArray(list) ? list : [list]).filter((f) => f != null && String(f).trim());
  if (!list.length) throw new Error('files is required: absolute paths of the files to upload');
  const st = await relayCall('status', {}, 10000);
  const b = st.browsers.find((x) => x.id === browser) || st.browsers.find((x) => x.kind === browser);
  const firefox = (b ? b.kind : browser) === 'firefox';
  let total = 0;
  return list.map((f) => {
    const p = path.resolve(String(f).trim());
    let s;
    try { s = fs.statSync(p); } catch { throw new Error('file not found: ' + p); }
    if (!s.isFile()) throw new Error('not a file: ' + p);
    total += s.size;
    if (firefox && total > UPLOAD_LIMIT) throw new Error('Firefox uploads are limited to 50 MB in total');
    const o = { path: p, name: path.basename(p), size: s.size, type: MIME[path.extname(p).slice(1).toLowerCase()] || '', mtime: Math.round(s.mtimeMs) };
    if (firefox) o.data = fs.readFileSync(p).toString('base64');
    return o;
  });
}

async function relayCall(method, params, timeoutMs) {
  try {
    return await C.rpc(method, params, timeoutMs);
  } catch (e) {
    // Relay not running (first call, or it was stopped): start it and retry once.
    if (!/fetch failed|ECONNREFUSED|token is missing/i.test(String((e && e.message) || e) + String((e && e.cause) || ''))) throw e;
    await C.ensureRelay();
    return C.rpc(method, params, timeoutMs);
  }
}

function fmtStatus(s) {
  const lines = [`relay ${s.version} on 127.0.0.1:${s.port}`];
  if (!s.browsers.length) {
    lines.push('no browser is connected. The browser must be running with the browzat extension installed and paired.');
  } else {
    for (const b of s.browsers) lines.push(`${b.id}  (${b.kind}, extension ${b.extension || '?'})`);
  }
  for (const warning of diagnostics.versionWarnings(s, C.VERSION)) lines.push('warning: ' + warning);
  return lines.join('\n');
}

async function listAllTabs(a) {
  const s = await relayCall('status', {}, 10000);
  if (!s.browsers.length) return text(fmtStatus(s));
  const lines = [];
  for (const b of s.browsers) {
    try {
      const out = await relayCall('call', { browser: b.id, tool: 'tabs', args: { action: 'list', all: !!a.all } }, 30000);
      const r = out.result;
      if (r.tabs.length) for (const t of r.tabs) lines.push(tabLine(b.id, t));
      else lines.push(`${b.id}: no tabs opened by you (${r.total} tabs in total; pass all:true to see the user's)`);
    } catch (e) {
      lines.push(`${b.id}: ${e.message}`);
    }
  }
  return text(lines.join('\n'));
}

// For feature modules: sends a call to the extension handler `tool` the way the built-in tools do. a.tab
// ("firefox:12") becomes args.tabId and names the browser; without a tab, a.browser names it. Every other member of a
// is passed on. opts.tab: false makes the tab optional; opts.waitMs is how long the handler may take (default
// a.timeout_ms, or 30 s; at most 120 s). Resolves to { browser, result }.
async function send(tool, a, opts) {
  a = a || {};
  opts = opts || {};
  let browser = a.browser;
  const args = Object.assign({}, a);
  delete args.browser;
  delete args.tab;
  if (a.tab != null && a.tab !== '') {
    const t = parseTab(a.tab);
    if (t.browser) browser = t.browser;
    args.tabId = t.tabId;
  } else if (opts.tab !== false) {
    throw new Error('tab is required');
  }
  const wait = Math.min(Math.max(Number(opts.waitMs != null ? opts.waitMs : a.timeout_ms || a.time_ms) || 30000, 1000), 120000);
  const out = await relayCall('call', { browser, tool, args, timeoutMs: wait + 15000 }, wait + 60000);
  return { browser: out.browser, result: out.result || {} };
}

// What a feature module's run(name, args, h) gets as h.
const H = { C, TAB, text, handle, parseTab, tabInfo, tabLine, fmtDialogs, relayCall, send };

async function runTool(name, a) {
  const mod = MODULE_OF.get(name);
  if (mod) {
    const res = await mod.run(name, a, H);
    if (typeof res === 'string') return text(res);
    if (!res || !Array.isArray(res.content)) throw new Error(`${mod.file}: run("${name}") must return h.text(...), a string or an MCP result with content`);
    return res;
  }
  if (!TOOL_NAMES.has(name)) throw new Error('unknown tool ' + name);
  if (name === 'status') return text(fmtStatus(await relayCall('status', {}, 10000)));
  if (name === 'tabs' && (a.action || 'list') === 'list' && !a.browser) return listAllTabs(a);

  let browser = a.browser;
  let screenshotFile = '';
  if (!browser && name === 'tabs' && (a.action === 'containers' || a.container)) browser = 'firefox'; // containers are a Firefox feature
  const args = Object.assign({}, a);
  delete args.browser;
  delete args.tab;
  if (a.tab != null && a.tab !== '') {
    const t = parseTab(a.tab);
    if (t.browser) browser = t.browser;
    args.tabId = t.tabId;
  } else if (name !== 'tabs' || a.action === 'close' || a.action === 'activate') {
    throw new Error('tab is required');
  }

  if (name === 'upload') args.files = await uploadFiles(a.files, browser);
  if (name === 'screenshot') {
    if (a.full_page && (a.ref || a.selector)) throw new Error('full_page cannot be combined with ref or selector: capture the whole page or one element');
    let format = a.format || '';
    if (a.path) {
      screenshotFile = path.isAbsolute(a.path) ? path.resolve(a.path) : path.join(C.OUTPUT_DIR, a.path);
      const ext = path.extname(screenshotFile).toLowerCase();
      const byExt = ext === '.jpg' || ext === '.jpeg' ? 'jpeg' : ext === '.png' ? 'png' : ext === '.webp' ? 'webp' : '';
      if (!byExt) throw new Error('path must end with .jpg, .jpeg, .png or .webp');
      if (format && format !== byExt) throw new Error(`path ends with ${ext} but format is ${format}; make them agree or leave format out`);
      format = byExt;
      if (fs.existsSync(screenshotFile)) throw new Error('the output file already exists; choose a new path');
    }
    format = format || 'jpeg';
    if (!['jpeg', 'png', 'webp'].includes(format)) throw new Error('format must be jpeg, png or webp');
    const quality = a.quality == null ? 70 : Number(a.quality);
    if (!Number.isFinite(quality) || quality < 1 || quality > 100) throw new Error('quality must be a number from 1 to 100');
    Object.assign(args, { format, quality, max_width: Math.min(Math.max(Number(a.max_width) || 1280, 320), 8192), transparent: !!a.transparent && format !== 'jpeg' });
  }

  const wait = name === 'handoff'
    ? Math.min(Math.max((Number(a.timeout_s) || 300) * 1000, 10000), 600000)
    : Math.min(Math.max(Number(a.timeout_ms || a.time_ms) || 30000, 1000), 120000);
  const out = await relayCall('call', { browser, tool: name, args, timeoutMs: wait + 15000 }, wait + 60000);
  const b = out.browser;
  const r = out.result || {};

  switch (name) {
    case 'tabs':
      if (a.action === 'new') return text(tabInfo(b, r));
      if (a.action === 'cleanup') return text(r.closed.length ? `closed ${r.closed.length} tab(s): ${r.closed.map((id) => handle(b, id)).join(', ')}` : 'you have no open tabs from this session');
      if (a.action === 'close') return text(`closed ${handle(b, r.closed)}`);
      if (a.action === 'activate') return text(`focused ${handle(b, r.tabId)}`);
      if (a.action === 'containers') return text(r.containers.length ? `containers in ${b}: ${r.containers.join(', ')}` : `no containers are defined in ${b}`);
      return text(
        r.tabs.length
          ? r.tabs.map((t) => tabLine(b, t)).join('\n')
          : `${b}: no tabs opened by you (${r.total} tabs in total; pass all:true to see the user's)`
      );
    case 'navigate':
      return text(tabInfo(b, r));
    case 'snapshot':
      return text(
        `${r.url}\n${r.title}\n\n${r.text}` +
        (r.truncated ? '\n… cut off here. Narrow it with find, selector or interactive, or raise max_chars.' : '')
      );
    case 'click':
    case 'type':
    case 'press_key':
    case 'hover':
    case 'drag':
    case 'mouse':
    case 'upload':
    case 'dialog':
      return text(r.done + (r.note ? `\nnote: ${r.note}` : '') + fmtDialogs(r.dialogs, name !== 'dialog') + (r.navigated ? `\nurl now: ${r.url}` : ''));
    case 'evaluate': {
      const v = String(r.value);
      return text(v.length > 20000 ? v.slice(0, 20000) + '\n… cut off at 20000 characters' : v);
    }
    case 'wait_for':
      return text(r.waited != null ? `waited ${r.waited} ms` : `ok after ${r.ms} ms`);
    case 'screenshot': {
      const m = /^data:(image\/\w+);base64,(.+)$/s.exec(r.dataUrl || '');
      if (!m) throw new Error('the browser returned no image');
      const ext = m[1] === 'image/png' ? 'png' : m[1] === 'image/webp' ? 'webp' : 'jpg';
      const file = screenshotFile || path.join(C.OUTPUT_DIR, `shot-${Date.now()}.${ext}`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const image = Buffer.from(m[2], 'base64');
      fs.writeFileSync(file, image, { flag: 'wx', mode: 0o600 });
      const detail = r.mode === 'full' ? ', full page' : r.desc ? ', ' + r.desc : '';
      const result = {
        type: 'text',
        text: `saved: ${file}${r.width ? ` (${r.width}x${r.height}${detail}, ${Math.max(1, Math.round(image.length / 1024))} KB)` : ''}` +
          (r.raised ? '\nnote: the browser window was covered or minimised, so it was brought to the front to capture it' : '') +
          (a.transparent && a.format === 'jpeg' ? '\nnote: transparent needs png or webp; it was ignored for jpeg' : ''),
      };
      return {
        content: screenshotFile ? [result] : [{ type: 'image', data: m[2], mimeType: m[1] }, result],
      };
    }
    case 'network_requests': {
      const reveal = !!(POLICY && POLICY.config.revealSensitive);
      let redacted = 0;
      const lines = r.requests.map((e) => {
        const st = e.error ? 'ERR ' + e.error : e.status ? String(e.status) : '...';
        const redirect = redactor.redactUrl(e.redirect, reveal); redacted += redirect.count;
        const extra = [e.ms != null ? e.ms + ' ms' : '', e.cache ? 'cache' : '', e.route ? 'route:' + e.route : '', e.redirect ? '-> ' + redirect.value : ''].filter(Boolean).join(', ');
        const safe = redactor.redactUrl(e.url, reveal);
        redacted += safe.count;
        const url = safe.value.length > 200 ? safe.value.slice(0, 200) + '…' : safe.value;
        return `#${e.n} ${e.method} ${st} ${e.type} ${url}${extra ? '  (' + extra + ')' : ''}`;
      });
      const head = `${r.shown} of ${r.total} request(s)` + (r.bodies ? ', bodies recorded' : '') + (r.routes ? `, ${r.routes} route(s) active` : '');
      return text(head + (lines.length ? '\n' + lines.join('\n') : '') + (r.notes || []).map((x) => '\nnote: ' + x).join('') +
        (redacted ? '\nnote: sensitive URL values were redacted by the server' : ''));
    }
    case 'network_request': {
      const max = Math.min(Math.max(Number(a.max_chars) || 20000, 200), 200000);
      const reveal = !!(POLICY && POLICY.config.revealSensitive);
      let redacted = 0;
      const hdr = (list) => (list.length ? list.map(([k, v]) => `  ${k}: ${v}`).join('\n') : '  (none recorded)');
      const safeUrl = redactor.redactUrl(r.url, reveal); redacted += safeUrl.count;
      const reqHeaders = redactor.redactHeaders(r.reqHeaders, reveal); redacted += reqHeaders.count;
      const resHeaders = redactor.redactHeaders(r.resHeaders, reveal); redacted += resHeaders.count;
      const reqBody = redactor.redactText(r.reqBody, redactor.headerValue(r.reqHeaders, 'content-type'), reveal); redacted += reqBody.count;
      const responseText = r.body && !r.body.binary ? redactor.redactText(r.body.text, redactor.headerValue(r.resHeaders, 'content-type'), reveal) : null;
      if (responseText) redacted += responseText.count;
      const redirect = redactor.redactUrl(r.redirect, reveal); redacted += redirect.count;
      let out = `#${r.n} ${r.method} ${safeUrl.value}\nstatus: ${r.error ? 'ERR ' + r.error : r.statusLine || r.status || 'pending'}` +
        `\ntype: ${r.type}${r.ms != null ? ', ' + r.ms + ' ms' : ''}${r.cache ? ', from cache' : ''}${r.ip ? ', ip ' + r.ip : ''}` +
        (r.redirect ? `\nredirected to: ${redirect.value}` : '') + (r.route ? `\nroute: ${r.route}` : '') +
        `\nrequest headers:\n${hdr(reqHeaders.value)}` + (reqBody.value ? `\nrequest body:\n${reqBody.value.slice(0, max)}` : '') +
        `\nresponse headers:\n${hdr(resHeaders.value)}`;
      if (r.body) {
        if (r.body.binary) {
          out += `\nresponse body: binary, ${r.body.size} bytes${r.body.mime ? ' (' + r.body.mime + ')' : ''}`;
          if (r.body.b64 && reveal) out += `\nbase64: ${r.body.b64.slice(0, max)}`;
          else if (r.body.b64) { out += '\nnote: binary response bytes are hidden by the server\'s sensitive-data policy'; redacted++; }
        } else out += `\nresponse body (${r.body.size} bytes${r.body.truncated ? ', cut at 1 MB' : ''}):\n` + responseText.value.slice(0, max) + (responseText.value.length > max ? `\n… cut at ${max} characters (raise max_chars)` : '');
      } else if (r.bodyNote) {
        out += `\nnote: ${r.bodyNote}`;
      }
      if (redacted) out += `\nnote: ${redacted} sensitive value(s) redacted by the server; only the owner can opt in to raw network data`;
      return text(out);
    }
    case 'network_route':
      if (r.routes) return text(r.routes.length ? r.routes.map((x) => `route ${x.id}: ${x.action}${x.action === 'mock' ? ' ' + x.status : ''} ${JSON.stringify(x.pattern)} (${x.hits} hit(s))`).join('\n') : 'no routes in this tab');
      return text(r.done);
    case 'network_conditions':
      return text(r.done);
    case 'console_messages': {
      const lines = r.messages.map((m) => `[${m.level}] ${m.text}${m.where ? '  (' + m.where + ')' : ''}`);
      return text((lines.length ? `${r.messages.length} of ${r.total} message(s)\n` + lines.join('\n') : 'no console messages') + (r.note ? '\nnote: ' + r.note : ''));
    }
    case 'handoff': {
      const secs = Math.round((r.ms || 0) / 1000);
      const where = `\nurl now: ${r.url || ''}\ntitle: ${r.title || ''}`;
      const card = r.cardError ? `\nnote: the in-page card could not be shown (${r.cardError}); the user answered from the extension's toolbar popup` : '';
      const via = r.via ? ` (in the ${r.via === 'popup' ? "toolbar popup" : 'card on the page'})` : '';
      if (r.decision === 'continue') return text(`the user clicked Continue${via} after ${secs} s${where}${card}`);
      const why = {
        cancel: `the user clicked Cancel${via}`,
        timeout: `nobody answered within ${secs} s`,
        closed: 'the tab was closed',
        replaced: 'a newer handoff replaced this one',
      }[r.decision] || `handoff ended: ${r.decision}`;
      return { content: [{ type: 'text', text: `${why}. Do not continue this step; tell the user.${where}${card}` }], isError: true };
    }
    default:
      return text(JSON.stringify(r));
  }
}

const SUPPORTED = ['2024-11-05', '2025-03-26', '2025-06-18'];
function reply(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}
function replyError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');
}

async function onMessage(msg) {
  const { id, method, params } = msg;
  if (method === undefined) return; // a response to something we never asked
  if (id === undefined || id === null) return; // notification
  try {
    if (method === 'initialize') {
      const want = params && params.protocolVersion;
      return reply(id, {
        protocolVersion: SUPPORTED.includes(want) ? want : SUPPORTED[SUPPORTED.length - 1],
        capabilities: { tools: {} },
        serverInfo: { name: 'browser-mcp', version: C.VERSION },
        instructions: INSTRUCTIONS,
      });
    }
    if (method === 'ping') return reply(id, {});
    if (method === 'tools/list') return reply(id, { tools: EXPOSED_TOOLS });
    if (method === 'tools/call') {
      const name = params && params.name;
      const args = (params && params.arguments) || {};
      const started = Date.now();
      try {
        if (POLICY) POLICY.before(name, args);
        const result = await runTool(name, args);
        if (POLICY) { POLICY.record(name, args, started, result); POLICY.shape(result); }
        return reply(id, result);
      } catch (e) {
        if (POLICY) POLICY.record(name, args, started, null, e);
        return reply(id, { content: [{ type: 'text', text: 'Error: ' + String((e && e.message) || e) }], isError: true });
      }
    }
    return replyError(id, -32601, 'method not found: ' + method);
  } catch (e) {
    return replyError(id, -32603, String((e && e.message) || e));
  }
}

// Run as a program (the normal case) this is the MCP server. Loaded with require() it only hands out its tool list,
// for test/check.js, and starts nothing.
if (require.main === module) {
  if (startError) {
    process.stderr.write('browser-mcp: cannot start: ' + startError.message + '\n');
    process.exit(1);
  }
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    line = line.trim();
    if (!line) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    onMessage(msg);
  });
  rl.on('close', () => process.exit(0));

  // Start the relay early so the extensions are connected before the first tool call.
  C.ensureRelay().catch(() => {});
}

module.exports = { BUILTIN_TOOLS: TOOLS, TOOLS: ALL_TOOLS, EXPOSED_TOOLS, startError, h: H };
