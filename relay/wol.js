'use strict';
// Wake-on-LAN: builds and sends a "magic packet" (6 x 0xFF + MAC repeated 16 times).
const dgram = require('node:dgram');

function parseMac(mac) {
  const hex = String(mac).replace(/[^0-9a-fA-F]/g, '');
  if (hex.length !== 12) throw new Error(`Ugyldig MAC-adresse: "${mac}"`);
  return Buffer.from(hex, 'hex');
}

function magicPacket(mac) {
  const macBuf = parseMac(mac);
  const packet = Buffer.alloc(6 + 16 * 6, 0xff);
  for (let i = 0; i < 16; i++) macBuf.copy(packet, 6 + i * 6);
  return packet;
}

// Sends the packet to every address/port combination (3 times each, UDP can
// drop packets). Routers differ in which broadcast form they pass on, so we
// send to the subnet broadcast, the global broadcast and the PC's own IP.
// Resolves if at least one send succeeded.
function sendMagicPacket(mac, { address = '255.255.255.255', addresses, ports = [9, 7] } = {}) {
  const packet = magicPacket(mac);
  const targets = [...new Set(addresses || [address])];
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    let ok = 0;
    let lastErr = null;
    socket.once('error', (err) => { socket.close(); reject(err); });
    socket.bind(async () => {
      socket.setBroadcast(true);
      const send = (addr, port) => new Promise((res) => {
        socket.send(packet, port, addr, (err) => { if (err) lastErr = err; else ok++; res(); });
      });
      for (let round = 0; round < 3; round++) {
        for (const addr of targets) for (const port of ports) await send(addr, port);
        await new Promise((r) => setTimeout(r, 100));
      }
      socket.close();
      if (ok) resolve(ok); else reject(lastErr || new Error('Ingen pakker sendt'));
    });
  });
}

module.exports = { parseMac, magicPacket, sendMagicPacket };
