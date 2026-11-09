/** Shared cancellation boundary for every operation carrying decrypted data. */
let generation = 0;
const listeners = new Set<() => void>();

export class VaultLockedError extends Error {
  constructor(message = "Vault kilitli. Devam etmek için şifrenizi girin.") {
    super(message);
    this.name = "VaultLockedError";
  }
}

export function getVaultGeneration(): number {
  return generation;
}

export function assertVaultGeneration(expected: number): void {
  if (expected !== generation) throw new VaultLockedError("Kasa kilitlendi; işlem iptal edildi.");
}

export function subscribeVaultLock(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function invalidateVaultLifecycle(): void {
  generation += 1;
  for (const listener of listeners) {
    // A UI subscriber must never prevent key/cache invalidation.
    try { listener(); } catch { /* Locking must continue. */ }
  }
}
