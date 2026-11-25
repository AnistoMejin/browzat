'use strict';
// Removes credentials and session material from network-tool output before it reaches an MCP client.

const REDACTED = '[redacted]';
const EXACT = new Set([
  'authorization', 'proxy-authorization', 'cookie', 'set-cookie',
  'x-api-key', 'api-key', 'x-auth-token', 'x-access-token',
  'x-csrf-token', 'x-xsrf-token', 'csrf-token', 'xsrf-token',
]);
const SENSITIVE_PART = /(^|[-_.])(access[-_.]?token|refresh[-_.]?token|id[-_.]?token|authenticity[-_.]?token|token|secret|password|passwd|session|sessionid|api[-_.]?key|client[-_.]?secret|private[-_.]?key)([-_.]|$)/i;

function sensitiveName(name) {
  let value = String(name == null ? '' : name).trim().toLowerCase();
  try { value = decodeURIComponent(value.replace(/\+/g, ' ')); } catch (e) {}
  return EXACT.has(value) || SENSITIVE_PART.test(value);
}

function redactPairs(value) {
  const input = String(value == null ? '' : value);
  const suffixAt = input.indexOf('\n');
  const head = suffixAt < 0 ? input : input.slice(0, suffixAt);
  const suffix = suffixAt < 0 ? '' : input.slice(suffixAt);
  if (!head.includes('=')) return { value: input, count: 0 };
  let count = 0;
  const entries = [...new URLSearchParams(head).entries()];
  if (!entries.length) return { value: input, count: 0 };
  const out = new URLSearchParams();
  for (const [key, item] of entries) {
    if (sensitiveName(key)) { out.append(key, REDACTED); count++; }
    else out.append(key, item);
  }
  return { value: count ? out.toString() + suffix : input, count };
}

function redactUrl(value, reveal) {
  const original = String(value == null ? '' : value);
  if (reveal || !original) return { value: original, count: 0 };
  let count = 0;
  try {
    const url = new URL(original);
    if (url.username) { url.username = REDACTED; count++; }
    if (url.password) { url.password = REDACTED; count++; }
    const entries = [...url.searchParams.entries()];
    if (entries.some(([key]) => sensitiveName(key))) {
      url.search = '';
      for (const [key, item] of entries) {
        if (sensitiveName(key)) { url.searchParams.append(key, REDACTED); count++; }
        else url.searchParams.append(key, item);
      }
    }
    if (url.hash && url.hash.includes('=')) {
      const next = redactPairs(url.hash.slice(1));
      if (next.count) { url.hash = '#' + next.value; count += next.count; }
    }
    return { value: url.toString(), count };
  } catch (e) {
    return redactPairs(original);
  }
}

function redactHeaders(headers, reveal) {
  const list = Array.isArray(headers) ? headers : [];
  if (reveal) return { value: list, count: 0 };
  let count = 0;
  const value = list.map((pair) => {
    const name = Array.isArray(pair) ? pair[0] : '';
    const item = Array.isArray(pair) ? pair[1] : '';
    if (!sensitiveName(name)) return [name, item];
    count++;
    return [name, REDACTED];
  });
  return { value, count };
}

function headerValue(headers, name) {
  const found = (Array.isArray(headers) ? headers : []).find((pair) => Array.isArray(pair) && String(pair[0]).toLowerCase() === name);
  return found ? String(found[1] || '') : '';
}

function redactObject(value) {
  let count = 0;
  function visit(item) {
    if (Array.isArray(item)) return item.map(visit);
    if (!item || typeof item !== 'object') return item;
    const out = {};
    for (const [key, child] of Object.entries(item)) {
      if (sensitiveName(key)) { out[key] = REDACTED; count++; }
      else out[key] = visit(child);
    }
    return out;
  }
  return { value: visit(value), count };
}

function redactText(value, contentType, reveal) {
  const input = String(value == null ? '' : value);
  if (reveal || !input) return { value: input, count: 0 };
  const type = String(contentType || '').toLowerCase();
  if (type.includes('json') || /^[\s\r\n]*[{[]/.test(input)) {
    try {
      const parsed = JSON.parse(input);
      const next = redactObject(parsed);
      if (next.count) return { value: JSON.stringify(next.value), count: next.count };
    } catch (e) {}
  }
  if (type.includes('application/x-www-form-urlencoded') || (/^[^\s=&]+=[^\r\n]*$/.test(input) && !input.includes('{'))) {
    const next = redactPairs(input);
    if (next.count) return next;
  }
  let count = 0;
  let out = input.replace(/(name=["']([^"']+)["'][^\r\n]*\r?\n(?:[^\r\n]*\r?\n)*\r?\n)([^\r\n]*)/gi, (all, before, name) => {
    if (!sensitiveName(name)) return all;
    count++;
    return before + REDACTED;
  });
  out = out.replace(/(["']?([A-Za-z0-9_.-]+)["']?\s*[:=]\s*)(["'])([^"'\r\n]*)(\3)/g, (all, before, name, quote) => {
    if (!sensitiveName(name)) return all;
    count++;
    return before + quote + REDACTED + quote;
  });
  out = out.replace(/([?&;]\s*([A-Za-z0-9_.%-]+)=)([^&#;\s]*)/g, (all, before, name) => {
    if (!sensitiveName(name)) return all;
    count++;
    return before + encodeURIComponent(REDACTED);
  });
  out = out.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/-]+=*/gi, (all, kind) => {
    count++;
    return kind + ' ' + REDACTED;
  });
  return { value: out, count };
}

module.exports = { REDACTED, sensitiveName, redactUrl, redactHeaders, headerValue, redactText };
