'use strict';
// Opt-in destructive reliability check. It restarts only the isolated relay created by test/bed.js.
// Run one browser at a time with E2E_RESTART=1 and --only reliability.
const C = require('../../server/common');

module.exports = async (t) => {
  if (process.env.E2E_RESTART !== '1') {
    t.check('relay restart check is opt-in (set E2E_RESTART=1)', true);
    return;
  }
  if (t.real) throw new Error('relay restart check refuses E2E_REAL; use the isolated test bed');

  t.route('/reliability/page', '<!doctype html><html lang="en"><head><title>Reliability</title></head><body><h1>Relay recovery marker</h1></body></html>');
  const tab = await t.open('/reliability/page');
  const before = await C.health();
  t.check('isolated relay is healthy before restart', !!before && before.version === C.VERSION, JSON.stringify(before));

  await C.rpc('shutdown', {}, 3000);
  const stopped = await t.poll(async () => !(await C.health()), 5000, 100);
  t.check('isolated relay stops cleanly', !!stopped, JSON.stringify(await C.health()));

  // The MCP server's next call must start a fresh relay. The extension reconnects on its own retry timer.
  await t.call('status', {});
  const recovered = await t.poll(async () => {
    const status = await t.call('status', {});
    return new RegExp('^' + t.browser + '\\b', 'm').test(status.text) ? status : null;
  }, 45000, 500);
  const after = await C.health();
  t.check('relay restarts with a new process and the extension reconnects',
    !!recovered && !!after && before.pid !== after.pid && after.version === C.VERSION,
    `before=${JSON.stringify(before)} after=${JSON.stringify(after)} status=${recovered ? recovered.text : 'not connected'}`);

  const page = await t.snapshot(tab);
  t.check('an existing agent tab remains usable after recovery', page.includes('Relay recovery marker'), page);
};
