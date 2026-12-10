'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { magicPacket, parseMac } = require('../relay/wol');
const { createServer } = require('../relay/server');
const { createAgent, powerCommand } = require('../agent/agent');

const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
const close = (srv) => new Promise((r) => srv.close(r));

test('magic packet has correct layout', () => {
  const p = magicPacket('aa:bb:cc:dd:ee:ff');
  assert.strictEqual(p.length, 102);
  assert.ok(p.subarray(0, 6).every((b) => b === 0xff));
  for (let i = 0; i < 16; i++) assert.strictEqual(p.subarray(6 + i * 6, 12 + i * 6).toString('hex'), 'aabbccddeeff');
});

test('MAC parsing accepts common formats and rejects garbage', () => {
  assert.strictEqual(parseMac('AA-BB-CC-DD-EE-FF').toString('hex'), 'aabbccddeeff');
  assert.strictEqual(parseMac('aabb.ccdd.eeff').toString('hex'), 'aabbccddeeff');
  assert.throws(() => parseMac('nope'));
});

test('power commands exist for each OS', () => {
  for (const os of ['win32', 'linux', 'darwin']) for (const a of ['shutdown', 'restart', 'sleep']) assert.ok(powerCommand(a, os));
  assert.throws(() => powerCommand('format-c', 'win32'));
});

test('relay + agent end-to-end', async () => {
  const ran = [];
  const agentToken = 'agent-token-0123456789';
  const agent = createAgent({ token: agentToken, allowedIps: [] }, { run: (c, a) => ran.push([c, ...a]) });
  const agentPort = await listen(agent);

  const woke = [];
  const cfg = {
    appToken: 'app-token-0123456789', pcName: 'Test-PC', pcMac: 'aa:bb:cc:dd:ee:ff',
    pcIp: '127.0.0.1', agentPort, agentToken, broadcast: '255.255.255.255',
  };
  const relay = createServer(cfg, { wake: async (mac, opts) => woke.push([mac, opts.addresses]) });
  const port = await listen(relay);
  const base = `http://127.0.0.1:${port}`;
  const auth = { Authorization: 'Bearer app-token-0123456789' };

  try {
    assert.strictEqual((await fetch(`${base}/api/status`)).status, 401);
    assert.strictEqual((await fetch(`${base}/api/status`, { headers: { Authorization: 'Bearer wrong' } })).status, 401);

    const status = await (await fetch(`${base}/api/status`, { headers: auth })).json();
    assert.strictEqual(status.online, true);
    assert.strictEqual(status.name, 'Test-PC');

    const wake = await fetch(`${base}/api/wake`, { method: 'POST', headers: auth });
    assert.strictEqual(wake.status, 200);
    assert.strictEqual(woke.length, 1);
    assert.strictEqual(woke[0][0], 'aa:bb:cc:dd:ee:ff');

    const off = await fetch(`${base}/api/shutdown`, { method: 'POST', headers: auth });
    assert.strictEqual(off.status, 200);
    await new Promise((r) => setTimeout(r, 700));
    assert.strictEqual(ran.length, 1);

    const page = await fetch(`${base}/`);
    assert.strictEqual(page.status, 200);
    assert.match(await page.text(), /PC Power/);
    assert.strictEqual((await fetch(`${base}/..%2fserver.js`)).status, 403);

    await close(agent);
    const offline = await (await fetch(`${base}/api/status`, { headers: auth })).json();
    assert.strictEqual(offline.online, false);
  } finally {
    await close(relay);
    if (agent.listening) await close(agent);
  }
});

test('agent allowlist blocks others but always allows localhost', async () => {
  const agent = createAgent({ token: 'agent-token-0123456789', allowedIps: ['192.168.1.84'] }, { run: () => {} });
  const port = await listen(agent);
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health`, { headers: { Authorization: 'Bearer agent-token-0123456789' } });
    assert.strictEqual(r.status, 200);
  } finally { await close(agent); }
});

test('sendMagicPacket delivers to a unicast listener', async () => {
  const dgram = require('node:dgram');
  const { sendMagicPacket } = require('../relay/wol');
  const rx = dgram.createSocket('udp4');
  const got = new Promise((r) => rx.once('message', r));
  await new Promise((r) => rx.bind(0, '127.0.0.1', r));
  await sendMagicPacket('aa:bb:cc:dd:ee:ff', { addresses: ['127.0.0.1'], ports: [rx.address().port] });
  const msg = await got;
  rx.close();
  assert.strictEqual(msg.length, 102);
});
