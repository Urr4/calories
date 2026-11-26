const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// Generates a self-signed certificate (valid 10 years) if none exists yet, so
// no manual setup step is needed on the Pi. The files live next to the DB on
// the NAS and therefore survive container restarts.
function ensureSelfSignedCert(certPath, keyPath) {
  if (fs.existsSync(certPath) && fs.existsSync(keyPath)) return true;

  const hostname = process.env.TLS_HOSTNAME || 'pi1';
  const extra = (process.env.TLS_EXTRA_SAN || '').split(',').map((s) => s.trim()).filter(Boolean);
  const san = [`DNS:${hostname}`, 'DNS:localhost', 'IP:127.0.0.1', ...extra].join(',');

  try {
    fs.mkdirSync(path.dirname(certPath), { recursive: true });
    execFileSync(
      'openssl',
      [
        'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-days', '3650', '-nodes',
        '-keyout', keyPath, '-out', certPath,
        '-subj', `/CN=${hostname}`,
        '-addext', `subjectAltName=${san}`,
      ],
      { stdio: 'ignore' }
    );
    fs.chmodSync(certPath, 0o644);
    fs.chmodSync(keyPath, 0o644);
    console.log(`Self-signed TLS certificate created at ${certPath} (SAN: ${san})`);
    return true;
  } catch (err) {
    console.warn(`Could not create TLS certificate: ${err.message}`);
    return false;
  }
}

module.exports = { ensureSelfSignedCert };
