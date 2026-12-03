/* =============================================================
   main/services/accessKey.js
   Full URI parsers + Zod validation for Access-Key VPN profiles.

   Shadowsocks (Outline): ss://...
     - SIP002:  ss://b64url(method:password)@host:port
     - SIP002:  ss://method:password@host:port   (percent-encoded)
     - legacy:  ss://b64(method:password@host:port)
     - optional `#tag`, optional `?prefix=...` (SIP002 ext; parsed &
       preserved), `plugin`, `plugin_opts`
   Simplify / V2Ray / Xray:
     - vless://uuid@host:port?...#tag
     - vmess://base64(JSON)   (ps/add/port/id/aid/scy/net/type/host/
                               path/tls/sni/alpn/fp/v)
     - trojan://password@host:port?...#tag

   Raw keys/passwords are NEVER logged. Use `redactKeyProfile`.
============================================================= */

const { z } = require('zod');

/* ---------------- Zod schemas ---------------- */

const PortSchema = z.coerce.number().int().min(1).max(65535);

const SS_METHODS = [
  'aes-128-gcm', 'aes-192-gcm', 'aes-256-gcm',
  'chacha20-ietf-poly1305', 'xchacha20-ietf-poly1305',
  'aes-128-cfb', 'aes-192-cfb', 'aes-256-cfb', 'aes-128-ctr', 'aes-192-ctr', 'aes-256-ctr',
  'camellia-128-cfb', 'camellia-192-cfb', 'camellia-256-cfb', 'bf-cfb', 'rc4-md5',
  '2022-blake3-aes-128-gcm', '2022-blake3-aes-256-gcm', '2022-blake3-chacha20-poly1305',
  'none', 'plain',
];

const ShadowsocksSchema = z.object({
  protocol: z.literal('shadowsocks'),
  tag: z.string().max(200).optional().default(''),
  server: z.string().trim().min(1).max(255),
  server_port: PortSchema,
  method: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(512),
  prefix: z.string().max(512).optional(),        // SIP002 `?prefix=` preserved
  plugin: z.string().max(128).optional(),
  plugin_opts: z.string().max(512).optional(),
  udp_over_tcp: z.boolean().optional(),
}).passthrough();

const TransportSchema = z.object({
  type: z.enum(['tcp', 'ws', 'grpc', 'http', 'h2', 'httpupgrade', 'quic']).default('tcp'),
  path: z.string().max(2048).optional(),
  host: z.string().max(255).optional(),
  service_name: z.string().max(255).optional(),
  headers: z.record(z.string()).optional(),
}).passthrough();

const TlsSchema = z.object({
  enabled: z.boolean().default(false),
  server_name: z.string().max(255).optional(),
  insecure: z.boolean().optional(),
  alpn: z.array(z.string()).optional(),
  utls: z.object({ enabled: z.boolean().default(true), fingerprint: z.string().max(64).optional() }).optional(),
  reality: z.object({
    enabled: z.boolean().default(false),
    public_key: z.string().max(255).optional(),
    short_id: z.string().max(255).optional(),
  }).optional(),
}).passthrough();

const VlessSchema = z.object({
  protocol: z.literal('vless'),
  tag: z.string().max(200).optional().default(''),
  server: z.string().trim().min(1).max(255),
  server_port: PortSchema,
  uuid: z.string().trim().min(1).max(128),
  flow: z.string().max(64).optional(),
  packet_encoding: z.string().max(32).optional(),
  tls: TlsSchema.optional(),
  transport: TransportSchema.optional(),
}).passthrough();

const VmessSchema = z.object({
  protocol: z.literal('vmess'),
  tag: z.string().max(200).optional().default(''),
  server: z.string().trim().min(1).max(255),
  server_port: PortSchema,
  uuid: z.string().trim().min(1).max(128),
  alter_id: z.coerce.number().int().min(0).max(65535).default(0),
  security: z.string().max(32).default('auto'),
  tls: TlsSchema.optional(),
  transport: TransportSchema.optional(),
}).passthrough();

const TrojanSchema = z.object({
  protocol: z.literal('trojan'),
  tag: z.string().max(200).optional().default(''),
  server: z.string().trim().min(1).max(255),
  server_port: PortSchema,
  password: z.string().min(1).max(512),
  tls: TlsSchema.optional(),
  transport: TransportSchema.optional(),
}).passthrough();

const AccessKeySchema = z.discriminatedUnion('protocol', [
  ShadowsocksSchema, VlessSchema, VmessSchema, TrojanSchema,
]);

/* ---------------- base64 / uri helpers ---------------- */

function b64decode(input) {
  let s = String(input || '').trim().replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
  while (s.length % 4 !== 0) s += '=';
  try {
    return Buffer.from(s, 'base64').toString('utf8');
  } catch {
    return '';
  }
}

function tryDecodeURIComponent(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

function stripTag(uri) {
  const hashIndex = uri.indexOf('#');
  if (hashIndex === -1) return { body: uri, tag: '' };
  return { body: uri.slice(0, hashIndex), tag: tryDecodeURIComponent(uri.slice(hashIndex + 1)) };
}

function splitQuery(body) {
  const qIndex = body.indexOf('?');
  if (qIndex === -1) return { rest: body, query: {} };
  const rest = body.slice(0, qIndex);
  const query = {};
  const params = new URLSearchParams(body.slice(qIndex + 1));
  for (const [k, v] of params.entries()) query[k] = v;
  return { rest, query };
}

/* ---------------- Shadowsocks ---------------- */

function parseShadowsocks(uri) {
  const { body, tag } = stripTag(uri);
  const { rest, query } = splitQuery(body);
  const prefix = query.prefix != null ? query.prefix : query.Prefix;
  const afterScheme = rest.replace(/^ss:\/\//i, '');

  let method, password, host, port;

  // Legacy: ss://base64(method:password@host:port)
  if (!afterScheme.includes('@')) {
    const decoded = b64decode(afterScheme);
    const at = decoded.lastIndexOf('@');
    if (at === -1) throw new Error('Invalid legacy shadowsocks key');
    const userinfo = decoded.slice(0, at);
    const hostport = decoded.slice(at + 1);
    const colon = userinfo.indexOf(':');
    method = colon === -1 ? userinfo : userinfo.slice(0, colon);
    password = colon === -1 ? '' : userinfo.slice(colon + 1);
    const hp = splitHostPort(hostport);
    host = hp.host; port = hp.port;
  } else {
    // SIP002
    const at = afterScheme.lastIndexOf('@');
    const userinfoRaw = afterScheme.slice(0, at);
    const hostport = afterScheme.slice(at + 1);
    // userinfo may itself be base64(method:password) or method:password
    let userinfo = tryDecodeURIComponent(userinfoRaw);
    if (!userinfo.includes(':')) {
      const decodedUser = b64decode(userinfoRaw);
      if (decodedUser.includes(':')) userinfo = decodedUser;
    }
    const colon = userinfo.indexOf(':');
    if (colon === -1) throw new Error('Invalid shadowsocks userinfo');
    method = userinfo.slice(0, colon);
    password = userinfo.slice(colon + 1);
    const hp = splitHostPort(hostport);
    host = hp.host; port = hp.port;
  }

  return {
    protocol: 'shadowsocks',
    tag,
    server: host,
    server_port: port,
    method,
    password,
    ...(prefix != null ? { prefix } : {}),
    ...(query.plugin ? { plugin: tryDecodeURIComponent(query.plugin) } : {}),
    ...(query.plugin_opts ? { plugin_opts: tryDecodeURIComponent(query.plugin_opts) } : {}),
  };
}

function splitHostPort(hostport) {
  const hp = hostport.trim();
  // [::1]:port or host:port
  if (hp.startsWith('[')) {
    const close = hp.indexOf(']');
    const host = hp.slice(1, close);
    const port = parseInt(hp.slice(close + 2), 10);
    return { host, port };
  }
  const idx = hp.lastIndexOf(':');
  if (idx === -1) throw new Error('Missing port');
  const host = hp.slice(0, idx);
  const port = parseInt(hp.slice(idx + 1), 10);
  return { host, port };
}

/* ---------------- TLS / transport shared ---------------- */

function buildTls(query, { defaultServerName } = {}) {
  const security = (query.security || query.tls || '').toLowerCase();
  const enabled = security === 'tls' || security === 'reality' || security === 'xtls' ||
    query.tls === '1' || query.tls === 'true' || security === '1';
  const realityEnabled = security === 'reality';
  const insecure = ['1', 'true', 'yes'].includes(String(query.allowInsecure ?? query.allow_insecure ?? query.insecure ?? '').toLowerCase());
  const serverName = query.sni || query.servername || query.peer || defaultServerName || undefined;
  const fingerprint = query.fp || query.fingerprint || undefined;
  const alpn = query.alpn ? String(query.alpn).split(',').map((s) => s.trim()).filter(Boolean) : undefined;

  if (!enabled && !realityEnabled) return { enabled: false };

  return {
    enabled: true,
    ...(serverName ? { server_name: serverName } : {}),
    ...(insecure ? { insecure: true } : {}),
    ...(alpn && alpn.length ? { alpn } : {}),
    ...(fingerprint ? { utls: { enabled: true, fingerprint } } : {}),
    ...(realityEnabled ? {
      reality: {
        enabled: true,
        ...(query.pbk ? { public_key: query.pbk } : {}),
        ...(query.sid ? { short_id: query.sid } : {}),
      },
    } : {}),
  };
}

function buildTransport(query, netType) {
  const type = (netType || query.type || 'tcp').toLowerCase();
  if (type === 'tcp' || type === 'none' || type === '') return { type: 'tcp' };
  if (type === 'ws' || type === 'websocket') {
    return {
      type: 'ws',
      ...(query.path ? { path: tryDecodeURIComponent(query.path) } : {}),
      ...(query.host ? { host: query.host } : {}),
    };
  }
  if (type === 'grpc') {
    return { type: 'grpc', ...((query.serviceName || query.service_name) ? { service_name: query.serviceName || query.service_name } : {}) };
  }
  if (type === 'http' || type === 'h2') {
    return { type: type === 'h2' ? 'h2' : 'http', ...(query.path ? { path: tryDecodeURIComponent(query.path) } : {}), ...(query.host ? { host: query.host } : {}) };
  }
  if (type === 'httpupgrade') return { type: 'httpupgrade', ...(query.path ? { path: tryDecodeURIComponent(query.path) } : {}), ...(query.host ? { host: query.host } : {}) };
  return { type: 'tcp' };
}

/* ---------------- VLESS ---------------- */

function parseVless(uri) {
  const { body, tag } = stripTag(uri);
  const { rest, query } = splitQuery(body);
  const afterScheme = rest.replace(/^vless:\/\//i, '');
  const at = afterScheme.lastIndexOf('@');
  if (at === -1) throw new Error('Invalid vless key');
  const uuid = tryDecodeURIComponent(afterScheme.slice(0, at));
  const { host, port } = splitHostPort(afterScheme.slice(at + 1));

  return {
    protocol: 'vless',
    tag,
    server: host,
    server_port: port,
    uuid,
    ...(query.flow ? { flow: query.flow } : {}),
    tls: buildTls(query, { defaultServerName: host }),
    transport: buildTransport(query),
  };
}

/* ---------------- VMess ---------------- */

function parseVmess(uri) {
  const { body, tag } = stripTag(uri);
  const afterScheme = body.replace(/^vmess:\/\//i, '').trim();
  const jsonStr = b64decode(afterScheme);
  let obj;
  try { obj = JSON.parse(jsonStr); } catch { throw new Error('Invalid vmess base64 JSON'); }

  const net = (obj.net || 'tcp').toLowerCase();
  const host = String(obj.add || '').trim();
  const port = parseInt(obj.port, 10);
  const tlsEnabled = String(obj.tls || '').toLowerCase() === 'tls' || obj.tls === true || obj.tls === 1;

  const query = {
    type: net,
    path: obj.path || undefined,
    host: obj.host || undefined,
    serviceName: obj.serviceName || obj.service_name || undefined,
  };

  return {
    protocol: 'vmess',
    tag: tag || obj.ps || '',
    server: host,
    server_port: port,
    uuid: String(obj.id || '').trim(),
    alter_id: parseInt(obj.aid, 10) || 0,
    security: obj.scy || obj.security || 'auto',
    tls: {
      enabled: tlsEnabled,
      ...(obj.sni ? { server_name: obj.sni } : (obj.host ? { server_name: obj.host } : {})),
      ...(obj.fp ? { utls: { enabled: true, fingerprint: obj.fp } } : {}),
      ...(obj.alpn ? { alpn: String(obj.alpn).split(',').map((s) => s.trim()).filter(Boolean) } : {}),
    },
    transport: buildTransport(query, net),
  };
}

/* ---------------- Trojan ---------------- */

function parseTrojan(uri) {
  const { body, tag } = stripTag(uri);
  const { rest, query } = splitQuery(body);
  const afterScheme = rest.replace(/^trojan:\/\//i, '');
  const at = afterScheme.lastIndexOf('@');
  if (at === -1) throw new Error('Invalid trojan key');
  const password = tryDecodeURIComponent(afterScheme.slice(0, at));
  const { host, port } = splitHostPort(afterScheme.slice(at + 1));

  return {
    protocol: 'trojan',
    tag,
    server: host,
    server_port: port,
    password,
    tls: buildTls(query, { defaultServerName: host }),
    transport: buildTransport(query),
  };
}

/* ---------------- dispatch ---------------- */

function detectProtocol(uri) {
  const s = String(uri || '').trim().toLowerCase();
  if (s.startsWith('ss://')) return 'shadowsocks';
  if (s.startsWith('vless://')) return 'vless';
  if (s.startsWith('vmess://')) return 'vmess';
  if (s.startsWith('trojan://')) return 'trojan';
  return null;
}

/** Parse + validate. Returns { ok, value } or { ok:false, error }. Never throws. */
function parseAccessKey(uri) {
  try {
    const protocol = detectProtocol(uri);
    if (!protocol) return { ok: false, error: 'Unsupported key scheme (need ss://, vless://, vmess://, or trojan://)' };
    let raw;
    if (protocol === 'shadowsocks') raw = parseShadowsocks(uri);
    else if (protocol === 'vless') raw = parseVless(uri);
    else if (protocol === 'vmess') raw = parseVmess(uri);
    else raw = parseTrojan(uri);
    const value = AccessKeySchema.parse(raw);
    return { ok: true, value };
  } catch (err) {
    const msg = err instanceof z.ZodError
      ? err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
      : (err && err.message) || 'Invalid key';
    return { ok: false, error: msg };
  }
}

/* ---------------- sing-box outbound ---------------- */

function buildSingBoxOutbound(profile, tag = 'server') {
  if (profile.protocol === 'shadowsocks') {
    return {
      type: 'shadowsocks', tag,
      server: profile.server, server_port: profile.server_port,
      method: profile.method, password: profile.password,
      ...(profile.plugin ? { plugin: profile.plugin } : {}),
      ...(profile.plugin_opts ? { plugin_opts: profile.plugin_opts } : {}),
    };
  }
  if (profile.protocol === 'vless') {
    return {
      type: 'vless', tag,
      server: profile.server, server_port: profile.server_port, uuid: profile.uuid,
      ...(profile.flow ? { flow: profile.flow } : {}),
      ...(profile.tls && profile.tls.enabled ? { tls: sanitizeTls(profile.tls) } : {}),
      ...(profile.transport ? { transport: sanitizeTransport(profile.transport) } : {}),
    };
  }
  if (profile.protocol === 'vmess') {
    return {
      type: 'vmess', tag,
      server: profile.server, server_port: profile.server_port, uuid: profile.uuid,
      alter_id: profile.alter_id || 0, security: profile.security || 'auto',
      ...(profile.tls && profile.tls.enabled ? { tls: sanitizeTls(profile.tls) } : {}),
      ...(profile.transport ? { transport: sanitizeTransport(profile.transport) } : {}),
    };
  }
  if (profile.protocol === 'trojan') {
    return {
      type: 'trojan', tag,
      server: profile.server, server_port: profile.server_port, password: profile.password,
      ...(profile.tls && profile.tls.enabled ? { tls: sanitizeTls(profile.tls) } : { tls: { enabled: true } }),
      ...(profile.transport ? { transport: sanitizeTransport(profile.transport) } : {}),
    };
  }
  throw new Error('Unsupported protocol');
}

function sanitizeTls(tls) {
  return {
    enabled: true,
    ...(tls.server_name ? { server_name: tls.server_name } : {}),
    ...(tls.insecure ? { insecure: true } : {}),
    ...(tls.alpn && tls.alpn.length ? { alpn: tls.alpn } : {}),
    ...(tls.utls ? { utls: tls.utls } : {}),
    ...(tls.reality && tls.reality.enabled ? { reality: { enabled: true, ...(tls.reality.public_key ? { public_key: tls.reality.public_key } : {}), ...(tls.reality.short_id ? { short_id: tls.reality.short_id } : {}) } } : {}),
  };
}

function sanitizeTransport(transport) {
  const { type, path, host, service_name } = transport || {};
  return { type: type || 'tcp', ...(path ? { path } : {}), ...(host ? { host } : {}), ...(service_name ? { service_name } : {}) };
}

/** Build full sing-box config: local SOCKS inbound + profile outbound. */
function buildSingBoxConfig(profile, listenPort, listenHost = '127.0.0.1') {
  return {
    log: { level: 'warn', timestamp: true },
    inbounds: [{ type: 'socks', tag: 'socks-in', listen: listenHost, listen_port: listenPort, sniff: false }],
    outbounds: [buildSingBoxOutbound(profile, 'server'), { type: 'direct', tag: 'direct' }, { type: 'block', tag: 'block' }],
    route: { final: 'server' },
  };
}

/* ---------------- redaction ---------------- */

function redactKeyProfile(profile) {
  if (!profile) return profile;
  const { password, uuid, raw, uri, key, ...rest } = profile;
  return { ...rest, hasPassword: Boolean(password), hasUuid: Boolean(uuid) };
}

module.exports = {
  AccessKeySchema,
  ShadowsocksSchema,
  VlessSchema,
  VmessSchema,
  TrojanSchema,
  parseAccessKey,
  detectProtocol,
  buildSingBoxConfig,
  buildSingBoxOutbound,
  redactKeyProfile,
  SS_METHODS,
};
