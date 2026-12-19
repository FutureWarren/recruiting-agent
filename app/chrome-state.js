import { compareRelease, releaseAccepted } from './release-compat.js';

// The account endpoint describes the most recently seen device. An installed
// extension in this window may belong to a different account or be unpaired.
export function acceptsExtension(config, ping) {
  if (!ping) return false;
  // A present-day build without a verifiable receipt must not fall back to
  // account-level status merely because a capability is missing.
  const current = compareRelease(ping.releaseId, '0.10.1');
  if (current !== null && current >= 0 && !supportsAccountCheck(ping)) return false;
  if (!config.releaseId && !config.minimumReleaseId) return true;
  return releaseAccepted(config, ping.releaseId) && ping.capabilities?.unifiedWorkspace === 1;
}

// The unified 0.10.1 release added the account-bound readiness receipt.
// Older connectors can only report account-level status.
export function supportsAccountCheck(ping) {
  const order = compareRelease(ping?.releaseId, '0.10.1');
  return ping?.orbitApplyPanel === true && ping.capabilities?.nativeProfileSync === 1 &&
    order !== null && order >= 0;
}

export function accountIssue(message = '') {
  if (message.includes('different Orbit accounts')) return 'mismatch';
  if (message.includes('Connect this Chrome profile to Orbit before continuing')) return 'unpaired';
  if (message.includes('Reconnect your Orbit account before sharing')) return 'expired';
  return 'unknown';
}

export function connectionSnapshot(config, device, ping, identity, apply = false) {
  const accountOnline = device.status === 'Connected';
  const active = accountOnline || device.status === 'Reconnecting';
  const installed = ping?.installed === true && ping.extensionId === config.extensionId;
  const hasPanel = installed && ping.orbitApplyPanel === true;
  const incompatible = installed && !acceptsExtension(config, ping);
  const staleDevice = active && (device.updateRequired === true || !releaseAccepted(config, device.releaseId));
  const local = supportsAccountCheck(ping) ? identity?.state || 'unknown' : 'legacy';
  const compatible = !incompatible && !staleDevice;
  const verified = installed && !incompatible && local === 'verified';
  const usable = installed && compatible && (verified || local === 'legacy');
  const online = accountOnline && usable;
  const waiting = active && !accountOnline && usable;
  const authorized = online && !apply && device.browserReady === true && device.authorizedTabs?.linkedin > 0;
  const ready = authorized && device.agentReady !== false;
  return {
    installed, compatible, online, waiting, hasPanel, ready, authorized, active,
    local, accountOnline, incompatible, staleDevice, accountVerified: verified,
    setupComplete: verified && identity.ready === true,
  };
}
