'use strict';
// Read-only installation and runtime diagnostics used by `browzat doctor` and status output.
const fs = require('fs');
const path = require('path');
const net = require('net');
const policy = require('./policy');

function versionWarnings(status, expected) {
  const warnings = [];
  if (!status) return warnings;
  if (status.version && status.version !== expected) warnings.push(`relay version ${status.version} does not match server ${expected}; restart the relay`);
  for (const browser of status.browsers || []) {
    if (!browser.extension) warnings.push(`${browser.id} did not report an extension version; reload or reinstall its extension`);
    else if (browser.extension !== expected) warnings.push(`${browser.id} extension ${browser.extension} does not match server ${expected}; rebuild/reload that extension`);
  }
  return warnings;
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(750, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

function writable(target) {
  try { fs.accessSync(target, fs.constants.W_OK); return true; } catch { return false; }
}

async function inspect(C) {
  const checks = [];
  const add = (level, label, detail) => checks.push({ level, label, detail: String(detail || '') });
  const root = path.join(__dirname, '..');
  const major = Number(process.versions.node.split('.')[0]);
  add(major >= 20 ? 'ok' : 'fail', 'Node.js', `${process.version}${major >= 20 ? '' : ' (20 or newer is required)'}`);

  for (const file of ['package.json', 'server/mcp.js', 'server/relay.js']) {
    const full = path.join(root, file);
    add(fs.existsSync(full) ? 'ok' : 'fail', file, fs.existsSync(full) ? 'present' : 'missing; reinstall browzat');
  }
  for (const target of ['chromium', 'firefox']) {
    const file = path.join(root, 'dist', target, 'manifest.json');
    if (!fs.existsSync(file)) {
      add('warn', `dist/${target}`, 'not built; run npm run build or the installer');
      continue;
    }
    try {
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
      add(manifest.version === C.VERSION ? 'ok' : 'fail', `dist/${target}`, `extension ${manifest.version || '?'}${manifest.version === C.VERSION ? '' : `, expected ${C.VERSION}; rebuild it`}`);
    } catch (e) {
      add('fail', `dist/${target}`, 'manifest cannot be read: ' + e.message);
    }
  }

  let config = null;
  try {
    config = policy.loadConfig(C);
    add('ok', 'server policy', `tools=${config.tools}, evaluate=${config.evaluate ? 'on' : 'off'}, audit=${config.audit ? 'on' : 'off'}`);
    if (config.revealSensitive) add('warn', 'sensitive-data policy', 'raw network data is enabled; turn reveal_sensitive off for normal use');
    if (!config.audit) add('warn', 'audit log', 'disabled');
  } catch (e) {
    add('fail', 'server policy', e.message);
  }

  if (!fs.existsSync(C.HOME)) {
    add('warn', 'data folder', `${C.HOME} does not exist yet; start the relay once`);
  } else {
    add(writable(C.HOME) ? 'ok' : 'fail', 'data folder', writable(C.HOME) ? `${C.HOME} is writable` : `${C.HOME} is not writable`);
  }
  if (fs.existsSync(C.OUTPUT_DIR)) add(writable(C.OUTPUT_DIR) ? 'ok' : 'fail', 'output folder', writable(C.OUTPUT_DIR) ? 'writable' : 'not writable');

  if (!fs.existsSync(C.TOKEN_FILE)) {
    add('warn', 'pairing token', 'not created yet; start the relay once');
  } else if (!C.readToken()) {
    add('fail', 'pairing token', 'invalid; it must contain exactly 64 lowercase hexadecimal characters');
  } else {
    let detail = 'valid';
    let level = 'ok';
    if (process.platform !== 'win32') {
      try {
        const mode = fs.statSync(C.TOKEN_FILE).mode & 0o777;
        if (mode & 0o077) { level = 'fail'; detail = `permissions are ${mode.toString(8)}; run chmod 600 ${C.TOKEN_FILE}`; }
        else detail += `, permissions ${mode.toString(8)}`;
      } catch (e) { level = 'fail'; detail = 'cannot inspect permissions: ' + e.message; }
    }
    add(level, 'pairing token', detail);
  }

  const health = await C.health();
  let status = null;
  if (!health) {
    if (await portOpen(C.PORT)) add('fail', 'relay', `port ${C.PORT} is occupied by something that is not a healthy browzat relay`);
    else add('warn', 'relay', `not running on port ${C.PORT}; run browzat start`);
  } else {
    add(health.version === C.VERSION ? 'ok' : 'fail', 'relay', `version ${health.version}, pid ${health.pid}${health.version === C.VERSION ? '' : `; expected ${C.VERSION}`}`);
    try {
      status = await C.rpc('status', {}, 5000);
      if (!status.browsers.length) add('warn', 'browser connections', 'none; open a paired browser or run browzat pair');
      else add('ok', 'browser connections', status.browsers.map((b) => `${b.id} ${b.extension || '?'}`).join(', '));
      for (const warning of versionWarnings(status, C.VERSION)) add('fail', 'version skew', warning);
    } catch (e) {
      add('fail', 'relay authentication', e.message);
    }
  }
  return { checks, status };
}

function format(report) {
  const labels = { ok: 'OK  ', warn: 'WARN', fail: 'FAIL' };
  const lines = report.checks.map((item) => `${labels[item.level]}  ${item.label}: ${item.detail}`);
  const count = (level) => report.checks.filter((item) => item.level === level).length;
  lines.push(`doctor: ${count('ok')} ok, ${count('warn')} warning(s), ${count('fail')} failure(s)`);
  return lines.join('\n');
}

async function run(C) {
  const report = await inspect(C);
  return { report, text: format(report), exitCode: report.checks.some((item) => item.level === 'fail') ? 1 : 0 };
}

module.exports = { versionWarnings, inspect, format, run };
