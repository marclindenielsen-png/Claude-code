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

function sendMagicPacket(mac, { address = '255.255.255.255', port = 9 } = {}) {
  const packet = magicPacket(mac);
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', (err) => { socket.close(); reject(err); });
    socket.bind(() => {
      socket.setBroadcast(true);
      // Send a few times; UDP can drop packets.
      let sent = 0;
      const sendOnce = () => {
        socket.send(packet, port, address, (err) => {
          if (err) { socket.close(); return reject(err); }
          if (++sent < 3) return setTimeout(sendOnce, 100);
          socket.close();
          resolve();
        });
      };
      sendOnce();
    });
  });
}

module.exports = { parseMac, magicPacket, sendMagicPacket };
