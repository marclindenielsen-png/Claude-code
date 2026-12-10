'use strict';
// Agent: runs on the PC you want to control. Accepts shutdown/restart/sleep
// from the relay and answers health checks. No dependencies.
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

function loadConfig() {
  const file = process.env.CONFIG || path.join(__dirname, 'config.json');
  let cfg = {};
  if (fs.existsSync(file)) cfg = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const c = {
    port: Number(process.env.AGENT_PORT || cfg.port || 8765),
    host: process.env.HOST || cfg.host || '0.0.0.0',
    token: process.env.AGENT_TOKEN || cfg.token,
    // Only accept requests from these IPs (e.g. the relay). Empty = allow all.
    allowedIps: cfg.allowedIps || (process.env.ALLOWED_IPS ? process.env.ALLOWED_IPS.split(',') : []),
  };
  if (!c.token || c.token.length < 16) throw new Error('token mangler eller er kortere end 16 tegn (se agent/config.example.json)');
  return c;
}

// Commands per OS. Short delay so the HTTP response gets sent first.
function powerCommand(action, platform = process.platform) {
  const cmds = {
    win32: {
      shutdown: ['shutdown', ['/s', '/t', '5']],
      restart: ['shutdown', ['/r', '/t', '5']],
      sleep: ['rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']],
    },
    linux: {
      shutdown: ['systemctl', ['poweroff']],
      restart: ['systemctl', ['reboot']],
      sleep: ['systemctl', ['suspend']],
    },
    darwin: {
      shutdown: ['osascript', ['-e', 'tell app "System Events" to shut down']],
      restart: ['osascript', ['-e', 'tell app "System Events" to restart']],
      sleep: ['pmset', ['sleepnow']],
    },
  };
  const c = cmds[platform]?.[action];
  if (!c) throw new Error(`Handlingen "${action}" understøttes ikke på ${platform}`);
  return c;
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function normalizeIp(ip) { return String(ip || '').replace(/^::ffff:/, ''); }

function createAgent(cfg, { run = (cmd, args) => execFile(cmd, args, (err) => { if (err) console.error(err.message); }) } = {}) {
  return http.createServer((req, res) => {
    const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    const ip = normalizeIp(req.socket.remoteAddress);
    const isLocal = ip === '127.0.0.1' || ip === '::1';
    if (cfg.allowedIps.length && !isLocal && !cfg.allowedIps.includes(ip)) return json(403, { error: 'IP ikke tilladt' });
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ') || !safeEqual(auth.slice(7), cfg.token)) return json(401, { error: 'Ugyldig token' });

    if (req.method === 'GET' && req.url === '/health') {
      return json(200, { ok: true, hostname: os.hostname(), platform: process.platform, uptime: Math.round(os.uptime()) });
    }

    if (req.method === 'POST' && req.url === '/power') {
      let body = '';
      req.on('data', (d) => { body += d; if (body.length > 1024) req.destroy(); });
      req.on('end', () => {
        let action;
        try { action = JSON.parse(body).action; } catch { return json(400, { error: 'Ugyldig JSON' }); }
        let cmd;
        try { cmd = powerCommand(action); } catch (err) { return json(400, { error: err.message }); }
        const labels = { shutdown: 'Slukker', restart: 'Genstarter', sleep: 'Går i dvale' };
        json(200, { ok: true, message: `${labels[action]}…` });
        console.log(`${new Date().toISOString()} ${action} fra ${ip}`);
        setTimeout(() => run(cmd[0], cmd[1]), 500);
      });
      return;
    }

    json(404, { error: 'Not found' });
  });
}

if (require.main === module) {
  const cfg = loadConfig();
  createAgent(cfg).listen(cfg.port, cfg.host, () => {
    console.log(`PC Power agent lytter på ${cfg.host}:${cfg.port}`);
  });
}

module.exports = { createAgent, powerCommand, loadConfig };
