type Peer = { archived?: boolean; leftDate?: string; vaultAccess?: boolean };

/** Arşivlenmemiş ve ayrılmamış çalışan. */
export function isActiveEmployee(peer: Peer) {
  if (peer.archived) return false;
  if (peer.leftDate) return false;
  return true;
}

/** Kasa erişimi açık çalışan. Alan yoksa erişim açık kabul edilir. */
export function vaultAccessGranted(peer: Peer) {
  return isActiveEmployee(peer) && peer.vaultAccess !== false;
}
