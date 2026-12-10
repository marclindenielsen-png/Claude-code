'use strict';
// Relay server: runs on an always-on device on the same LAN as the PC
// (Raspberry Pi, NAS, old laptop). Serves the phone app and:
//   - wakes the PC with Wake-on-LAN
//   - forwards shutdown/restart/sleep to the agent running on the PC
//   - reports whether the PC is online
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { sendMagicPacket, parseMac } = require('./wol');

function loadConfig() {
  const file = process.env.CONFIG || path.join(__dirname, 'config.json');
  let cfg = {};
  if (fs.existsSync(file)) cfg = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const env = process.env;
  const c = {
    port: Number(env.PORT || cfg.port || 8080),
    host: env.HOST || cfg.host || '0.0.0.0',
    appToken: env.APP_TOKEN || cfg.appToken,
    pcName: env.PC_NAME || cfg.pcName || 'Min computer',
    pcMac: env.PC_MAC || cfg.pcMac,
    pcIp: env.PC_IP || cfg.pcIp,
    broadcast: env.BROADCAST || cfg.broadcast || '255.255.255.255',
    agentPort: Number(env.AGENT_PORT || cfg.agentPort || 8765),
    agentToken: env.AGENT_TOKEN || cfg.agentToken,
  };
  const missing = ['appToken', 'pcMac', 'pcIp', 'agentToken'].filter((k) => !c[k]);
  if (missing.length) throw new Error(`Mangler i config: ${missing.join(', ')} (se relay/config.example.json)`);
  if (c.appToken.length < 16) throw new Error('appToken skal være mindst 16 tegn');
  parseMac(c.pcMac);
  return c;
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function agentRequest(cfg, method, route, body, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({
      host: cfg.pcIp, port: cfg.agentPort, method, path: route, timeout: timeoutMs,
      headers: {
        Authorization: `Bearer ${cfg.agentToken}`,
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
      },
    }, (res) => {
      let buf = '';
      res.on('data', (d) => { buf += d; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(buf); } catch { /* ignore */ }
        resolve({ status: res.statusCode, json });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

// Simple brute-force protection: max 10 failed logins per IP per 15 min.
const failures = new Map();
function tooManyFailures(ip) {
  const f = failures.get(ip);
  if (!f) return false;
  if (Date.now() - f.first > 15 * 60 * 1000) { failures.delete(ip); return false; }
  return f.count >= 10;
}
function recordFailure(ip) {
  const f = failures.get(ip);
  if (!f || Date.now() - f.first > 15 * 60 * 1000) failures.set(ip, { first: Date.now(), count: 1 });
  else f.count++;
}

function createServer(cfg, { wake = sendMagicPacket, agent = agentRequest } = {}) {
  const publicDir = path.join(__dirname, 'public');

  async function handleApi(req, res, url) {
    const ip = req.socket.remoteAddress;
    if (tooManyFailures(ip)) return sendJson(res, 429, { error: 'For mange forsøg. Prøv igen senere.' });
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!token || !safeEqual(token, cfg.appToken)) {
      recordFailure(ip);
      return sendJson(res, 401, { error: 'Forkert adgangskode' });
    }

    if (req.method === 'GET' && url.pathname === '/api/status') {
      try {
        const r = await agent(cfg, 'GET', '/health', null, 1500);
        if (r.status === 200) return sendJson(res, 200, { name: cfg.pcName, online: true, info: r.json });
      } catch { /* offline */ }
      return sendJson(res, 200, { name: cfg.pcName, online: false });
    }

    if (req.method === 'POST' && url.pathname === '/api/wake') {
      try {
        await wake(cfg.pcMac, { addresses: [cfg.broadcast, '255.255.255.255', cfg.pcIp] });
        console.log(`${new Date().toISOString()} tænd-signal sendt til ${cfg.pcMac}`);
        return sendJson(res, 200, { ok: true, message: 'Tænd-signal sendt' });
      } catch (err) {
        return sendJson(res, 500, { error: `Kunne ikke sende tænd-signal: ${err.message}` });
      }
    }

    const m = url.pathname.match(/^\/api\/(shutdown|restart|sleep)$/);
    if (req.method === 'POST' && m) {
      try {
        const r = await agent(cfg, 'POST', '/power', { action: m[1] });
        if (r.status === 200) return sendJson(res, 200, { ok: true, message: r.json?.message || 'OK' });
        return sendJson(res, 502, { error: r.json?.error || `Agenten svarede ${r.status}` });
      } catch {
        return sendJson(res, 504, { error: 'Computeren svarer ikke (er den allerede slukket?)' });
      }
    }

    return sendJson(res, 404, { error: 'Ukendt handling' });
  }

  function serveStatic(req, res, url) {
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    const file = path.normalize(path.join(publicDir, p));
    if (!file.startsWith(publicDir + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(data);
    });
  }

  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      handleApi(req, res, url).catch((err) => sendJson(res, 500, { error: err.message }));
    } else if (req.method === 'GET') {
      serveStatic(req, res, url);
    } else {
      res.writeHead(405); res.end();
    }
  });
}

if (require.main === module) {
  const cfg = loadConfig();
  createServer(cfg).listen(cfg.port, cfg.host, () => {
    console.log(`PC Power relay kører på http://${cfg.host}:${cfg.port} (styrer ${cfg.pcName} / ${cfg.pcMac})`);
  });
}

module.exports = { createServer, loadConfig, safeEqual };
