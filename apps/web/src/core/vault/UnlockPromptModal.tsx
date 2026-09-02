import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Modal } from "@core/ui/Modal";

export type UnlockPromptState = { value: string; resolve: (password: string | null) => void };

/**
 * Vault idle kilidi sonrasi LOGIN sifresini isteyen ortak modal (ADR-009).
 * Sifre sunucuya gitmez; yalnizca vault anahtarini yeniden turetir.
 */
export function UnlockPromptModal({
  prompt,
  onChange,
  onCancel,
  onSubmit,
}: {
  prompt: UnlockPromptState | null;
  onChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  return (
    <Modal open={prompt !== null} onClose={onCancel} title="Vault Kilitli">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <p className="text-sm leading-6 text-[var(--muted-foreground)]">
          Vault uzun süre kullanılmadığı için kilitlendi. Giriş şifreniz sunucuya gönderilmez;
          sadece bu cihazda secret değerlerini açan anahtarı türetmek için kullanılır.
        </p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="unlock-password">Giriş şifreniz</Label>
          <Input
            id="unlock-password"
            autoFocus
            type="password"
            value={prompt?.value ?? ""}
            onChange={(event) => onChange(event.target.value)}
            autoComplete="current-password"
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
          <Button type="button" variant="outline" onClick={onCancel}>Vazgeç</Button>
          <Button type="submit" disabled={!prompt?.value.trim()}>Kilidi Aç</Button>
        </div>
      </form>
    </Modal>
  );
}
