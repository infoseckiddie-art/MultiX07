/* =============================================================
   main/services/socksProbe.js
   Minimal dependency-free SOCKS5 egress probe.

   Used to prove that a local SOCKS5 engine (MultiX VPN / Tor /
   sing-box) actually forwards traffic before the app reports the
   engine as "Connected". Opening a listening port is NOT enough:
   wireproxy binds the SOCKS port before the WireGuard handshake
   completes, and Tor binds its SocksPort while still bootstrapping.

   Only Node built-ins are used so this works in the CommonJS main
   process without ESM interop for socks-proxy-agent.
   ============================================================= */

const net = require('node:net');
const tls = require('node:tls');

const DEFAULT_TIMEOUT_MS = 12000;
const MAX_RESPONSE_BYTES = 256 * 1024;

/**
 * Open a SOCKS5 CONNECT tunnel and resolve with the raw socket once the
 * proxy has confirmed the target connection. DNS is resolved by the proxy
 * (ATYP=0x03 domain name), matching Chromium's socks5 behaviour.
 */
function socks5Tunnel({
  proxyHost = '127.0.0.1',
  proxyPort,
  targetHost,
  targetPort,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal = null,
} = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: proxyHost, port: proxyPort });
    let settled = false;
    let stage = 'greeting';
    let buffer = Buffer.alloc(0);

    const timer = setTimeout(() => finish(new Error('SOCKS5 probe timed out')), timeoutMs);
    timer.unref?.();

    const onAbort = () => finish(new Error('SOCKS5 probe cancelled'));
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }

    function finish(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      socket.removeListener('data', onData);
      socket.removeListener('close', onClose);
      if (error) {
        socket.removeListener('error', onError);
        try { socket.destroy(); } catch { /* ignore */ }
        reject(error);
      } else {
        // Keep a benign error listener attached so a late socket error
        // cannot crash the main process before TLS takes ownership.
        resolve(value);
      }
    }

    function onError(error) { finish(error); }
    function onClose() { finish(new Error('SOCKS5 proxy closed the connection')); }

    function sendConnectRequest() {
      const hostBuffer = Buffer.from(targetHost, 'utf8');
      if (!hostBuffer.length || hostBuffer.length > 255) {
        finish(new Error('SOCKS5 target host is invalid'));
        return;
      }
      const portBuffer = Buffer.alloc(2);
      portBuffer.writeUInt16BE(targetPort, 0);
      socket.write(Buffer.concat([
        Buffer.from([0x05, 0x01, 0x00, 0x03, hostBuffer.length]),
        hostBuffer,
        portBuffer,
      ]));
    }

    function onData(chunk) {
      buffer = Buffer.concat([buffer, chunk]);

      if (stage === 'greeting') {
        if (buffer.length < 2) return;
        if (buffer[0] !== 0x05) return finish(new Error('SOCKS5 proxy returned an invalid greeting'));
        if (buffer[1] !== 0x00) return finish(new Error('SOCKS5 proxy rejected anonymous authentication'));
        buffer = buffer.subarray(2);
        stage = 'reply';
        sendConnectRequest();
      }

      if (stage === 'reply') {
        if (buffer.length < 4) return;
        if (buffer[0] !== 0x05) return finish(new Error('SOCKS5 proxy returned an invalid reply'));
        if (buffer[1] !== 0x00) {
          return finish(new Error(`SOCKS5 proxy could not reach the target (code ${buffer[1]})`));
        }

        const addressType = buffer[3];
        let addressLength = 0;
        let headerLength = 4;
        if (addressType === 0x01) {
          addressLength = 4;
        } else if (addressType === 0x04) {
          addressLength = 16;
        } else if (addressType === 0x03) {
          if (buffer.length < 5) return;
          addressLength = buffer[4];
          headerLength = 5;
        } else {
          return finish(new Error('SOCKS5 proxy returned an unsupported address type'));
        }

        const total = headerLength + addressLength + 2;
        if (buffer.length < total) return;
        buffer = buffer.subarray(total);
        stage = 'tunnel';
        if (buffer.length) {
          try { socket.unshift(buffer); } catch { /* ignore */ }
        }
        finish(null, socket);
      }
    }

    socket.once('error', onError);
    socket.once('close', onClose);
    socket.on('data', onData);
    socket.once('connect', () => {
      socket.write(Buffer.from([0x05, 0x01, 0x00]));
    });
  });
}

function readHttpsResponse(socket, timeoutMs, signal = null) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let settled = false;

    const timer = setTimeout(() => finish(new Error('egress probe timed out')), timeoutMs);
    timer.unref?.();

    const onAbort = () => finish(new Error('egress probe cancelled'));
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }

    function finish(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('end', onEnd);
      try { socket.destroy(); } catch { /* ignore */ }
      if (error) reject(error);
      else resolve(value);
    }

    function parse() {
      const separator = raw.indexOf('\r\n\r\n');
      if (separator === -1) return null;
      const header = raw.slice(0, separator);
      const body = raw.slice(separator + 4);
      const statusMatch = header.match(/^HTTP\/\d(?:\.\d)?\s+(\d+)/);
      const status = statusMatch ? Number(statusMatch[1]) : 0;
      const lengthMatch = header.match(/content-length:\s*(\d+)/i);
      const contentLength = lengthMatch ? Number(lengthMatch[1]) : null;
      if (contentLength != null && Buffer.byteLength(body, 'utf8') < contentLength) return null;
      return { status, body: contentLength != null ? body.slice(0, contentLength) : body };
    }

    function onData(chunk) {
      raw += chunk.toString('utf8');
      if (raw.length > MAX_RESPONSE_BYTES) {
        finish(new Error('egress probe response was too large'));
        return;
      }
      const parsed = parse();
      if (parsed) finish(null, parsed);
    }

    function onEnd() {
      const parsed = parse();
      if (parsed) finish(null, parsed);
      else finish(new Error('egress probe returned an empty response'));
    }

    function onError(error) { finish(error); }

    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('end', onEnd);
  });
}

/**
 * Perform an HTTPS GET through a local SOCKS5 proxy.
 * Resolves with `{ status, body }` or rejects on any transport error.
 */
async function probeSocks5Https({
  proxyHost = '127.0.0.1',
  proxyPort,
  targetHost,
  targetPort = 443,
  path = '/',
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal = null,
} = {}) {
  if (!proxyPort || !targetHost) {
    throw new Error('SOCKS5 probe requires a proxy port and target host');
  }
  if (signal && signal.aborted) throw new Error('SOCKS5 probe cancelled');

  const deadline = Date.now() + timeoutMs;
  const remaining = () => Math.max(1000, deadline - Date.now());

  const tunnel = await socks5Tunnel({
    proxyHost,
    proxyPort,
    targetHost,
    targetPort,
    timeoutMs: remaining(),
    signal,
  });
  if (signal && signal.aborted) {
    try { tunnel.destroy(); } catch { /* ignore */ }
    throw new Error('SOCKS5 probe cancelled');
  }

  const secureSocket = tls.connect({
    socket: tunnel,
    servername: targetHost,
    rejectUnauthorized: true,
  });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('TLS handshake timed out')), remaining());
      timer.unref?.();
      const onAbort = () => {
        clearTimeout(timer);
        reject(new Error('SOCKS5 probe cancelled'));
      };
      if (signal) {
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }
      const cleanup = () => {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      };
      secureSocket.once('secureConnect', () => { cleanup(); resolve(); });
      secureSocket.once('error', (error) => { cleanup(); reject(error); });
    });

    const request = [
      `GET ${path} HTTP/1.1`,
      `Host: ${targetHost}`,
      'User-Agent: MultiX',
      'Accept: */*',
      'Connection: close',
      '',
      '',
    ].join('\r\n');
    secureSocket.write(request);

    return await readHttpsResponse(secureSocket, remaining(), signal);
  } catch (error) {
    try { secureSocket.destroy(); } catch { /* ignore */ }
    throw error;
  }
}

module.exports = {
  probeSocks5Https,
  DEFAULT_TIMEOUT_MS,
};
