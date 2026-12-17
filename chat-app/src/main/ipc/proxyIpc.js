/* =============================================================
   main/ipc/proxyIpc.js
   Unified 5-mode network/proxy IPC over networkManager + torManager
   + warpManager ("MultiX VPN") + Access Key sing-box profiles.

   - direct | multix_vpn | access_key | tor | custom (global default + per-account)
   - Every handler is Zod-validated where input arrives, wrapped by
     the allowlisted IPC wrapper, and never returns raw passwords.
   - Pro-only enforcement is done in networkManager so IPC and
     engine layer share the same guard.
   - Backward-compatible proxy:* Tor channels retained.

   Events: `network:status-changed`, `network:pro-downgrade`.
 ============================================================= */

const { session, net } = require('electron');
const { z } = require('zod');

const PARTITION_NAME_RE = /^(persist:)?[A-Za-z0-9_.-]+$/;

const CUSTOM_PROTOCOLS = ['http', 'https', 'socks5'];

const SetModeBody = z.object({
  mode: z.enum(['direct', 'multix_vpn', 'access_key', 'tor', 'custom']),
  key: z.string().max(8192).optional(),
  uri: z.string().max(8192).optional(),
  customProxy: z.object({
    protocol: z.enum(CUSTOM_PROTOCOLS).optional(),
    host: z.string().trim().min(1).max(255).optional(),
    port: z.coerce.number().int().min(1).max(65535).optional(),
    username: z.string().max(256).optional(),
    password: z.string().max(512).optional(),
  }).strip().optional(),
}).strip();

const CustomProxyBody = z.object({
  protocol: z.enum(CUSTOM_PROTOCOLS).default('socks5'),
  host: z.string().trim().min(1).max(255),
  port: z.coerce.number().int().min(1).max(65535),
  // Optional on purpose: omitted values preserve saved credentials.
  username: z.string().max(256).optional(),
  password: z.string().max(512).optional(),
}).strip();

const ScopeBody = z.object({
  scope: z.union([z.enum(['proxy-platforms', 'all']), z.boolean()]).optional(),
  routeAllPlatforms: z.boolean().optional(),
}).strip();

const PartitionBody = z.object({
  partitionName: z.string().trim().min(1).max(120).regex(PARTITION_NAME_RE, 'Invalid partition name'),
}).strip();

const AccountNetworkBody = z.object({
  accountId: z.string().trim().min(1).max(120),
  partitionName: z.string().trim().min(1).max(120).regex(PARTITION_NAME_RE, 'Invalid partition name').optional(),
  mode: z.enum(['inherit', 'direct', 'multix_vpn', 'access_key', 'tor', 'custom']),
  customProxy: z.object({
    protocol: z.enum(CUSTOM_PROTOCOLS).optional(),
    host: z.string().trim().min(1).max(255).optional(),
    port: z.coerce.number().int().min(1).max(65535).optional(),
    username: z.string().max(256).optional(),
    password: z.string().max(512).optional(),
  }).strip().optional(),
}).strip();

const ClearAccountNetworkBody = z.object({
  accountId: z.string().trim().min(1).max(120).optional(),
  partitionName: z.string().trim().min(1).max(120).regex(PARTITION_NAME_RE, 'Invalid partition name').optional(),
}).strip();

const EngineModeBody = z.object({
  mode: z.enum(['multix_vpn', 'access_key', 'tor']).optional(),
}).strip();

const SaveKeyBody = z.object({
  name: z.string().trim().min(1).max(120),
  uri: z.string().trim().min(1).max(8192),
}).strip();

function register(ipcMain, wrap, { torManager, networkManager, config, sessionStore, apiClient }) {
  const channels = [];
  const tor = networkManager ? networkManager.torManager : torManager;
  const warp = networkManager ? networkManager.warpManager : null;

  const add = (channel, handler) => {
    ipcMain.handle(channel, wrap(handler));
    channels.push(channel);
  };

  const proRequired = () => {
    const message = 'MultiX VPN is available exclusively on the Pro plan.';
    return { success: false, ok: false, code: 'PRO_REQUIRED', error: message, message };
  };

  const isProPlan = () => {
    if (networkManager && typeof networkManager.isPro === 'function') {
      try { return Boolean(networkManager.isPro()); } catch { return false; }
    }
    try {
      const user = sessionStore && typeof sessionStore.getUser === 'function' ? sessionStore.getUser() : null;
      const plan = String(user && (user.plan || user.planSlug || user.subscriptionPlan) || '').trim().toLowerCase();
      return plan === 'pro' || plan.startsWith('pro ') || plan.endsWith(' pro') || plan.includes('pro plan');
    } catch {
      return false;
    }
  };

  /* ---------- backward-compatible Tor/proxy channels ---------- */

  add('proxy:set-partition-proxy', async (raw = {}) => {
    const { partitionName } = PartitionBody.parse(raw);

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
      try { await targetSession.closeAllConnections?.(); } catch { /* ignore */ }
    }
    return { success: true, partitionName };
  });

  add('proxy:check-tor-status', async () => {
    const checkSession = session.fromPartition('temp:tor-check', { cache: false });
    try {
      const proxyRules = tor.getProxyRules ? tor.getProxyRules() : (config ? config.TOR_SOCKS : 'socks5://127.0.0.1:9150');
      await checkSession.setProxy({ mode: 'fixed_servers', proxyRules });
      try { await checkSession.closeAllConnections?.(); } catch { /* ignore */ }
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
      try { await checkSession.closeAllConnections?.(); } catch { /* ignore */ }
      try { await checkSession.clearStorageData(); } catch { /* ignore */ }
    }
  });

  add('proxy:tor-status', async () => ({ success: true, data: tor.getStatus() }));

  add('proxy:toggle-tor', async (raw) => {
    let enabled;
    if (typeof raw === 'boolean') enabled = raw;
    else if (raw && typeof raw.enabled === 'boolean') enabled = raw.enabled;
    else if (raw && raw.enabled && typeof raw.enabled.enabled === 'boolean') enabled = raw.enabled.enabled;
    else enabled = undefined;

    if (enabled === undefined) enabled = tor.getStatus().status !== 'running';

    if (networkManager) {
      const result = await networkManager.toggleTor(enabled);
      return {
        success: result.success,
        ...(result.code ? { code: result.code } : {}),
        error: result.error,
        message: result.message,
        data: {
          status: result.status,
          reason: result.reason,
          mode: result.mode,
          exitIp: result.exitIp ?? null,
          state: networkManager.getState(),
        },
      };
    }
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
      return {
        success: result.success,
        error: result.error,
        data: { status: result.status, reason: result.reason, mode: result.mode, state: networkManager.getState() },
      };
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

  add('network:cancel-all', async () => {
    if (networkManager) {
      const result = await networkManager.cancelActiveOperations();
      return { ...result, success: true, data: networkManager.getState() };
    }
    return { success: true, data: null };
  });

  /* ---------- unified 5-mode network engine ---------- */

  add('network:get-state', async () => ({ success: true, data: networkManager.getState() }));

  add('network:set-mode', async (raw = {}) => {
    const parsed = SetModeBody.parse(raw);
    const result = await networkManager.setGlobalMode(parsed.mode, {
      customProxy: parsed.customProxy,
      ...(parsed.key ? { key: parsed.key } : {}),
      ...(parsed.uri ? { uri: parsed.uri } : {}),
    });
    return {
      ...result,
      success: Boolean(result.success),
      data: networkManager.getState(),
    };
  });

  add('network:set-routing-scope', async (raw = {}) => {
    const parsed = ScopeBody.parse(raw);
    const scope = parsed.scope ?? (parsed.routeAllPlatforms ? 'all' : 'proxy-platforms');
    const result = await networkManager.setRoutingScope(
      scope === true ? 'all' : scope === false ? 'proxy-platforms' : scope
    );
    return { ...result, data: networkManager.getState() };
  });

  add('network:apply', async () => {
    await networkManager.applyToAllPartitions();
    return { success: true, data: networkManager.getState() };
  });

  add('network:test-connection', async () => ({
    success: true,
    data: await networkManager.testConnection(),
  }));

  add('network:set-custom-proxy', async (raw = {}) => {
    const parsed = CustomProxyBody.parse(raw);
    const result = await networkManager.setCustomProxy(parsed);
    return { ...result, success: Boolean(result.success), data: networkManager.getState() };
  });

  /* ---------- per-account routing ---------- */

  add('network:get-account-network', async (raw = {}) => {
    const parsed = z.object({
      accountId: z.string().trim().min(1).max(120),
      partitionName: z.string().trim().min(1).max(120).regex(PARTITION_NAME_RE, 'Invalid partition name').optional(),
    }).strip().parse(raw);
    return {
      success: true,
      data: networkManager.getAccountNetwork(parsed.accountId, parsed.partitionName || null),
    };
  });

  add('network:set-account-network', async (raw = {}) => {
    const parsed = AccountNetworkBody.parse(raw);
    const result = await networkManager.setAccountNetwork(parsed);
    return {
      ...result,
      success: Boolean(result.success),
      data: result.data || networkManager.getAccountNetwork(parsed.accountId, parsed.partitionName || null),
    };
  });

  add('network:clear-account-network', async (raw = {}) => {
    const parsed = ClearAccountNetworkBody.parse(raw);
    if (!parsed.accountId && !parsed.partitionName) {
      return { success: false, code: 'BAD_REQUEST', error: 'accountId or partitionName required' };
    }
    const result = await networkManager.clearAccountNetwork(
      parsed.accountId || null,
      parsed.partitionName || null
    );
    return {
      ...result,
      success: Boolean(result.success),
      data: {
        accountOverrides: networkManager.getState().accountOverrides,
      },
    };
  });

  add('network:list-account-networks', async () => ({
    success: true,
    data: networkManager.getState().accountOverrides,
  }));

  add('network:check-partition-ip', async (raw = {}) => {
    const { partitionName } = PartitionBody.parse(raw);
    return {
      success: true,
      data: await networkManager.checkPartitionIp(partitionName),
    };
  });

  /* ---------- engine controls (MultiX VPN proxy mode / Tor) ---------- */

  add('network:warp-status', async () => ({
    success: true,
    data: warp ? warp.getStatus() : null,
  }));

  add('network:warp-recheck', async () => ({
    success: true,
    data: warp ? warp.recheck() : null,
  }));

  const installMultiXVpn = async () => {
    if (!warp) {
      return {
        success: false,
        ok: false,
        code: 'ENGINE_UNAVAILABLE',
        error: 'Unable to set up MultiX VPN right now. Please check your internet connection and try again.',
        message: 'Unable to set up MultiX VPN right now. Please check your internet connection and try again.',
      };
    }
    if (!isProPlan()) return proRequired();
    const result = networkManager
      ? await networkManager.installEngine('multix_vpn')
      : await warp.installAndConnect();
    return {
      ...result,
      success: Boolean(result.success),
      data: networkManager ? networkManager.getState() : { warp: warp.getStatus() },
    };
  };

  add('proxy:installMultiXVpn', installMultiXVpn);
  add('network:warp-install', installMultiXVpn);
  add('warp:install', installMultiXVpn);

  add('network:warp-connect', async () => {
    const result = await networkManager.connectEngine('multix_vpn');
    return { ...result, success: Boolean(result.success), data: networkManager.getState() };
  });

  add('network:warp-disconnect', async () => {
    const result = await networkManager.disconnectEngine('multix_vpn');
    return { ...result, success: Boolean(result.success), data: networkManager.getState() };
  });

  add('network:warp-reconnect', async () => {
    const result = await networkManager.reconnect('multix_vpn');
    return { ...result, success: Boolean(result.success), data: networkManager.getState() };
  });

  add('network:reconnect', async (raw = {}) => {
    const parsed = EngineModeBody.parse(raw);
    const result = await networkManager.reconnect(parsed.mode || undefined);
    return { ...result, success: Boolean(result.success), data: networkManager.getState() };
  });

  add('network:disconnect', async () => {
    const result = await networkManager.disconnectAll();
    return { ...result, success: Boolean(result.success), data: networkManager.getState() };
  });

  /* ---------- access key profiles (encrypted; raw keys never returned) ---------- */

  add('network:keys:parse', async (raw = {}) => {
    const uri = z.object({ uri: z.string().min(1).max(8192) }).strip().parse(raw).uri;
    const parsed = networkManager.parseKey(uri);
    if (!parsed.ok) return { success: false, error: parsed.error, code: 'INVALID_KEY' };
    const safe = { ...parsed.value };
    delete safe.password;
    delete safe.uuid;
    delete safe.rawUri;
    return {
      success: true,
      data: {
        protocol: safe.protocol,
        server: safe.server,
        serverPort: safe.server_port,
        tag: safe.tag,
        hasPassword: Boolean(parsed.value.password || parsed.value.uuid),
        transport: safe.transport,
        tlsEnabled: Boolean(safe.tls && safe.tls.enabled),
      },
    };
  });

  add('network:keys:list', async () => ({
    success: true,
    data: {
      profiles: networkManager.listKeyProfiles(),
      activeKeyId: networkManager.activeKeyId,
    },
  }));

  add('network:keys:save', async (raw = {}) => {
    const parsed = SaveKeyBody.parse(raw);
    return networkManager.saveKeyProfile(parsed.name, parsed.uri);
  });

  add('network:keys:delete', async (raw = {}) => {
    const { id } = z.object({ id: z.string().min(1).max(160) }).strip().parse(raw);
    return networkManager.deleteKeyProfile(id);
  });

  add('network:keys:set-active', async (raw = {}) => {
    const { id } = z.object({ id: z.string().min(1).max(160) }).strip().parse(raw);
    return networkManager.setActiveKey(id);
  });

  return { channels };
}

module.exports = { register };
