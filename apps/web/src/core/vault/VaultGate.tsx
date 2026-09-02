import { useAuth } from "@core/auth/AuthContext";
import { LegacyMigrationModal } from "./LegacyMigrationModal";
import { RecoveryKitModal } from "./RecoveryKitModal";

/**
 * Login sonrasi bekleyen vault adimlarini (migrasyon, kurtarma anahtari)
 * korunan layout'un ustunde engelleyici modal olarak gosterir.
 */
export function VaultGate() {
  const { user, vaultPending, acknowledgeRecoveryKit, completeLegacyMigration, logout } = useAuth();
  if (!user || !vaultPending) return null;

  if (vaultPending.kind === "legacy-migration") {
    return (
      <LegacyMigrationModal
        open
        hasLegacyVault={vaultPending.legacyProfile !== null}
        onComplete={completeLegacyMigration}
        onLogout={() => void logout()}
      />
    );
  }

  return (
    <RecoveryKitModal
      open
      recoveryKey={vaultPending.recoveryKey}
      email={user.email}
      onDone={acknowledgeRecoveryKit}
    />
  );
}
