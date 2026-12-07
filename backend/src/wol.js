const dgram = require('dgram');

const MAC_RE = /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i;

function parseMac(mac) {
  const s = String(mac ?? '').trim();
  if (!MAC_RE.test(s)) return null;
  return Buffer.from(s.replace(/[:-]/g, ''), 'hex');
}

// Magic packet: 6 x 0xFF followed by the MAC address 16 times.
function magicPacket(mac) {
  const bytes = parseMac(mac);
  if (!bytes) throw new Error('Ungültige MAC-Adresse');
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(bytes)]);
}

// Sends the packet (UDP ports 9 and 7, three times) as broadcast.
function sendMagicPacket(mac, broadcast = '255.255.255.255') {
  const packet = magicPacket(mac);
  const ports = [9, 7];
  const targets = [];
  for (let i = 0; i < 3; i += 1) for (const port of ports) targets.push(port);
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', (err) => {
      socket.close();
      reject(err);
    });
    socket.bind(() => {
      socket.setBroadcast(true);
      let left = targets.length;
      for (const port of targets) {
        socket.send(packet, port, broadcast, (err) => {
          if (err) {
            socket.close();
            return reject(err);
          }
          left -= 1;
          if (left === 0) {
            socket.close();
            resolve();
          }
        });
      }
    });
  });
}

module.exports = { parseMac, magicPacket, sendMagicPacket };
