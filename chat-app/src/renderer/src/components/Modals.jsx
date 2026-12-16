/* =============================================================
   renderer/components/Modals.jsx
   Accessible plan, upgrade, welcome, delete and logout dialogs.
============================================================= */

import { useEffect } from 'react';
import {
  AlertTriangle, Crown, Lock, LogOut, ShieldCheck, Sparkles, Trash2,
} from 'lucide-react';
import { useUiStore } from '@renderer/store/useUiStore';
import { useAccountsStore } from '@renderer/store/useAccountsStore';
import Modal from '@renderer/components/ui/Modal';
import Button from '@renderer/components/ui/Button';

export default function Modals({ onProUpgrade, onOpenUpgrade, onLogout, welcomeContent }) {
  const { modals, setModal, modalData } = useUiStore();
  const deleteAccount = useAccountsStore((state) => state.deleteAccount);

  useEffect(() => {
    if (welcomeContent && !localStorage.getItem('multix.welcome_shown')) {
      setModal('welcome', true);
      localStorage.setItem('multix.welcome_shown', '1');
    }
  }, [welcomeContent, setModal]);

  const close = (name) => () => setModal(name, false);
  const goPro = (name) => () => {
    setModal(name, false);
    onProUpgrade?.();
  };

  const confirmDelete = async () => {
    const accountId = modalData && modalData.accountId;
    setModal('deleteConfirm', false);
    if (accountId) await deleteAccount(accountId);
  };

  const confirmLogout = async () => {
    setModal('logoutConfirm', false);
    await onLogout?.();
  };

  return (
    <>
      <Modal
        open={modals.limit}
        onClose={close('limit')}
        title="Account limit reached"
        description="Basic plans allow up to 3 accounts per platform. Upgrade to Pro for unlimited isolated accounts."
        icon={ShieldCheck}
        iconTone="warning"
        footer={(
          <>
            <Button variant="secondary" size="sm" onClick={close('limit')}>Not now</Button>
            <Button variant="primary" size="sm" icon={Crown} onClick={goPro('limit')}>View plans</Button>
          </>
        )}
      >
        <div className="rounded-lg border border-line bg-panel/60 px-3 py-2.5 text-xs leading-5 text-ink-secondary">
          Existing accounts keep working. You can remove one from that platform's panel to free a slot, or upgrade for unlimited accounts.
        </div>
      </Modal>

      <Modal
        open={modals.expired}
        onClose={close('expired')}
        title="Pro plan expired"
        description="Your Pro subscription has expired. Renew your invitation code to restore unlimited accounts."
        icon={Crown}
        iconTone="danger"
        footer={(
          <>
            <Button variant="secondary" size="sm" onClick={close('expired')}>Later</Button>
            <Button variant="danger" size="sm" onClick={goPro('expired')}>Renew / upgrade</Button>
          </>
        )}
      />

      <Modal
        open={modals.proRequired}
        onClose={close('proRequired')}
        title="Could not add account"
        description="Your plan's per-platform account limit may be reached, or the account could not be created. Free/Basic allows up to 3 accounts per platform; Pro is unlimited."
        icon={Crown}
        iconTone="pro"
        footer={(
          <>
            <Button variant="secondary" size="sm" onClick={close('proRequired')}>Not now</Button>
            <Button variant="pro" size="sm" icon={Crown} onClick={goPro('proRequired')}>View plans</Button>
          </>
        )}
      >
        <div className="rounded-lg border border-pro/25 bg-pro/10 px-3 py-2.5 text-xs leading-5 text-pro-strong">
          Live translation is available on every plan. Upgrade only if you need unlimited accounts per platform.
        </div>
      </Modal>

      <Modal
        open={modals.vpnProRequired}
        onClose={close('vpnProRequired')}
        title="MultiX VPN requires Pro"
        description="MultiX VPN is available exclusively on the Pro plan."
        icon={Crown}
        iconTone="pro"
        footer={(
          <>
            <Button variant="secondary" size="sm" onClick={close('vpnProRequired')}>Not now</Button>
            <Button variant="pro" size="sm" icon={Crown} onClick={() => { setModal('vpnProRequired', false); onOpenUpgrade?.(); }}>
              Upgrade to Pro
            </Button>
          </>
        )}
      >
        <div className="rounded-lg border border-pro/25 bg-pro/10 px-3 py-2.5 text-xs leading-5 text-pro-strong">
          MultiX VPN is available exclusively on the Pro plan. Basic accounts can use Direct, Tor, or Custom Proxy on every platform.
        </div>
      </Modal>

      <Modal
        open={modals.proDowngraded}
        onClose={close('proDowngraded')}
        title="Switched to Direct"
        description="Your plan no longer includes MultiX VPN, so affected routes were reset to Direct."
        icon={AlertTriangle}
        iconTone="warning"
        footer={(
          <>
            <Button variant="secondary" size="sm" onClick={close('proDowngraded')}>Got it</Button>
            <Button variant="pro" size="sm" icon={Crown} onClick={() => { setModal('proDowngraded', false); onOpenUpgrade?.(); }}>
              Renew Pro
            </Button>
          </>
        )}
      >
        <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2.5 text-xs leading-5 text-warning-strong">
          {modalData?.message || 'MultiX VPN was switched to Direct because your Pro plan ended.'}
        </p>
      </Modal>

      <Modal
        open={modals.proScale}
        onClose={close('proScale')}
        title="Interface Scale requires Pro"
        description="Webview zoom and workspace customization are available on the Pro plan."
        icon={Lock}
        iconTone="pro"
        footer={(
          <>
            <Button variant="secondary" size="sm" onClick={close('proScale')}>Not now</Button>
            <Button
              variant="pro"
              size="sm"
              icon={Crown}
              onClick={() => {
                setModal('proScale', false);
                onOpenUpgrade?.();
              }}
            >
              Upgrade on dashboard
            </Button>
          </>
        )}
      >
        <div className="rounded-lg border border-pro/25 bg-pro/10 px-3 py-2.5 text-xs leading-5 text-pro-strong">
          Basic accounts stay fixed at 100%. Upgrade to Pro in the MultiX web dashboard to unlock 75%–150% interface scaling and other workspace customization.
        </div>
      </Modal>

      <Modal
        open={modals.deleteConfirm}
        onClose={close('deleteConfirm')}
        title="Delete account?"
        description={`This removes ${modalData?.accountName || 'this account'} from MultiX and clears its isolated session data on this device.`}
        icon={Trash2}
        iconTone="danger"
        size="sm"
        footer={(
          <>
            <Button variant="secondary" size="sm" onClick={close('deleteConfirm')}>Cancel</Button>
            <Button variant="danger" size="sm" icon={Trash2} onClick={confirmDelete}>Delete account</Button>
          </>
        )}
      >
        <p className="rounded-lg border border-danger/25 bg-danger/10 px-3 py-2.5 text-xs leading-5 text-danger-strong">
          This cannot be undone. The account will need to be added and signed in again.
        </p>
      </Modal>

      <Modal
        open={modals.logoutConfirm}
        onClose={close('logoutConfirm')}
        title="Sign out of MultiX?"
        description="Your connected accounts and partition data remain on this device. Only the encrypted desktop session is cleared."
        icon={AlertTriangle}
        iconTone="warning"
        size="sm"
        footer={(
          <>
            <Button variant="secondary" size="sm" onClick={close('logoutConfirm')}>Cancel</Button>
            <Button variant="danger" size="sm" icon={LogOut} onClick={confirmLogout}>Sign out</Button>
          </>
        )}
      />

      <Modal
        open={modals.welcome}
        onClose={close('welcome')}
        title="Welcome to MultiX"
        description="A calmer way to run every account."
        icon={Sparkles}
        iconTone="accent"
        size="md"
        footer={<Button variant="primary" size="sm" onClick={close('welcome')}>Get started</Button>}
      >
        <div className="text-xs leading-6 text-ink-secondary">{welcomeContent}</div>
      </Modal>
    </>
  );
}
