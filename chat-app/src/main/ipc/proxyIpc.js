/* =============================================================
   main/ipc/proxyIpc.js
   Unified network/proxy IPC over networkManager + torManager.

   Backward-compatible proxy:* channels retained; new network:*
   channels expose the unified multi-protocol engine. Everything is
   wrapped (enveloped), Zod-validated where input arrives, and
   never returns or logs raw keys/passwords. All mutations are
   serialized inside networkManager/torManager.

   Event: `network:status-changed` broadcast on changes.
============================================================= */

const { session, net } = require('electron');
const { z } = require('zod');

const PARTITION_NAME_RE = /^(persist:)?[A-Za-z0-9_.-]+$/;

const SetModeBody = z.object({
  mode: z.enum(['system', 'tor', 'key', 'custom']),
  key: z.string().max(8192).optional(),
  uri: z.string().max(8192).optional(),
}).strict();

const CustomProxyBody = z.object({
  protocol: z.enum(['socks5', 'http']).default('socks5'),
  host: z.string().trim().min(1).max(255),
  port: z.coerce.number().int().min(1).max(65535),
  // Optional on purpose: omitted values preserve the saved credentials.
  username: z.string().max(256).optional(),
  password: z.string().max(512).optional(),
}).strict();

const ScopeBody = z.object({
  scope: z.union([z.enum(['proxy-platforms', 'all']), z.boolean()]).optional(),
  routeAllPlatforms: z.boolean().optional(),
}).strict();

const SaveKeyBody = z.object({
  name: z.string().trim().min(1).max(120),
  uri: z.string().trim().min(1).max(8192),
}).strict();

const PartitionBody = z.object({
  partitionName: z.string().trim().min(1).max(120).regex(PARTITION_NAME_RE, 'Invalid partition name'),
}).strict();

function register(ipcMain, wrap, { torManager, networkManager, config, sessionStore, apiClient }) {
  const channels = [];
  const tor = networkManager ? networkManager.torManager : torManager;

  const add = (channel, handler) => {
    ipcMain.handle(channel, wrap(handler));
    channels.push(channel);
  };

  /* ---------- backward-compatible Tor/proxy channels ---------- */

  add('proxy:set-partition-proxy', async (raw = {}) => {
    const { partitionName } = PartitionBody.parse(raw);

    // Only operate on partitions that belong to a known account.
    let known = false;
    if (apiClient) {
      try {
        const { accounts } = await apiClient.accounts();
        known = accounts.some((account) => String(account.partitionName || '') === partitionName);
      } catch {
        known = false;
      }
    }
    if (!known) {
      return { success: false, error: 'Unknown account partition', code: 'BAD_REQUEST' };
    }

    if (networkManager) await networkManager.applyToPartition(partitionName);
    else {
      const targetSession = session.fromPartition(partitionName);
      await targetSession.setProxy({ mode: 'fixed_servers', proxyRules: `socks5://${tor.getSocksProxy?.() || '127.0.0.1:9150'}` });
    }
    return { success: true, partitionName };
  });

  add('proxy:check-tor-status', async () => {
    const checkSession = session.fromPartition('temp:tor-check', { cache: false });
    try {
      const proxyRules = tor.getProxyRules ? tor.getProxyRules() : (config ? config.TOR_SOCKS : 'socks5://127.0.0.1:9150');
      await checkSession.setProxy({ mode: 'fixed_servers', proxyRules });
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      let response;
      try {
        response = await net.fetch('https://api.ipify.org/?format=json', { session: checkSession, signal: controller.signal });
      } finally { clearTimeout(timeout); }
      if (!response.ok) return { success: false, connected: false, ip: '—' };
      const data = await response.json();
      return { success: true, connected: true, ip: data.ip };
    } catch (err) {
      return { success: false, connected: false, ip: '—', error: err && err.message };
    } finally {
      try { await checkSession.setProxy({ mode: 'direct' }); } catch { /* ignore */ }
      try { await checkSession.clearStorageData(); } catch { /* ignore */ }
    }
  });

  add('proxy:tor-status', async () => ({ success: true, data: tor.getStatus() }));

  add('proxy:toggle-tor', async (raw) => {
    // Tolerate boolean OR { enabled } OR { enabled: { enabled } } shapes.
    let enabled;
    if (typeof raw === 'boolean') enabled = raw;
    else if (raw && typeof raw.enabled === 'boolean') enabled = raw.enabled;
    else if (raw && raw.enabled && typeof raw.enabled.enabled === 'boolean') enabled = raw.enabled.enabled;
    else if (raw && raw.enabled === undefined) enabled = undefined;
    else enabled = undefined;

    if (enabled === undefined) enabled = tor.getStatus().status !== 'running';

    if (networkManager) {
      const result = await networkManager.toggleTor(enabled);
      return { success: result.success, data: { status: result.status, reason: result.reason, mode: result.mode, exitIp: result.exitIp ?? null }, error: result.error };
    }
    // fallback (no networkManager)
    if (enabled) {
      const result = await tor.start();
      return { success: result.success, data: { status: result.status, reason: result.reason } };
    }
    await tor.stop();
    return { success: true, data: { status: 'stopped', exitIp: null } };
  });

  add('proxy:restart-tor', async () => {
    if (networkManager) {
      const result = await networkManager.restartTor();
      return { success: result.success, data: { status: result.status, reason: result.reason, mode: result.mode }, error: result.error };
    }
    const result = await tor.restart();
    return { success: result.success, data: { status: result.status, reason: result.reason } };
  });

  add('network:cancel-tor', async () => {
    if (networkManager) {
      const result = await networkManager.cancelTor();
      return { ...result, data: networkManager.getState() };
    }
    const result = await tor.cancel();
    return { ...result, data: tor.getStatus() };
  });

  /* ---------- unified network engine ---------- */

  add('network:get-state', async () => ({ success: true, data: networkManager.getState() }));

  add('network:set-mode', async (raw = {}) => {
    const parsed = SetModeBody.parse(raw);
    const result = await networkManager.setMode(parsed.mode, parsed);
    return { ...result, data: networkManager.getState() };
  });

  add('network:set-routing-scope', async (raw = {}) => {
    const parsed = ScopeBody.parse(raw);
    const scope = parsed.scope ?? (parsed.routeAllPlatforms ? 'all' : 'proxy-platforms');
    const result = await networkManager.setRoutingScope(scope === true ? 'all' : scope === false ? 'proxy-platforms' : scope);
    return { ...result, data: networkManager.getState() };
  });

  add('network:apply', async () => { await networkManager.applyToAllPartitions(); return { success: true, data: networkManager.getState() }; });

  add('network:test-connection', async () => ({ success: true, data: await networkManager.testConnection() }));

  add('network:set-custom-proxy', async (raw = {}) => {
    const parsed = CustomProxyBody.parse(raw);
    const result = await networkManager.setCustomProxy(parsed);
    return { ...result, data: networkManager.getState() };
  });

  /* ---------- key profiles (encrypted; raw keys never returned) ---------- */

  add('network:keys:parse', async (raw = {}) => {
    const uri = z.object({ uri: z.string().min(1).max(8192) }).strict().parse(raw).uri;
    const parsed = networkManager.parseKey(uri);
    if (!parsed.ok) return { success: false, error: parsed.error, code: 'INVALID_KEY' };
    const { password, uuid, ...safe } = parsed.value; // redact secrets in response
    return { success: true, data: { protocol: safe.protocol, server: safe.server, serverPort: safe.server_port, tag: safe.tag, hasPassword: Boolean(password || uuid), transport: safe.transport, tlsEnabled: Boolean(safe.tls && safe.tls.enabled) } };
  });

  add('network:keys:list', async () => ({ success: true, data: { profiles: networkManager.listKeyProfiles(), activeKeyId: networkManager.activeKeyId } }));

  add('network:keys:save', async (raw = {}) => {
    const parsed = SaveKeyBody.parse(raw);
    const result = networkManager.saveKeyProfile(parsed.name, parsed.uri);
    return { ...result };
  });

  add('network:keys:delete', async (raw = {}) => networkManager.deleteKeyProfile(z.object({ id: z.string().min(1) }).strict().parse(raw).id));

  add('network:keys:set-active', async (raw = {}) => networkManager.setActiveKey(z.object({ id: z.string().min(1) }).strict().parse(raw).id));

  return { channels };
}

module.exports = { register };
