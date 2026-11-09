import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecoveryKitModal } from "@core/vault/RecoveryKitModal";
import { invalidateVaultLifecycle } from "@core/crypto/vaultLifecycle";

const qr = vi.hoisted(() => vi.fn());
vi.mock("qrcode", () => ({ default: { toDataURL: qr } }));
const FIRST = "SYNTHETIC-FIRST-RECOVERY-KEY";
const SECOND = "SYNTHETIC-SECOND-RECOVERY-KEY";

beforeEach(() => {
  qr.mockReset().mockResolvedValue("data:image/png;base64,AAAA");
});

describe("RecoveryKitModal vault lifecycle", () => {
  it("hides recovery plaintext and QR on lock even when its parent retains props", async () => {
    render(<RecoveryKitModal open recoveryKey={FIRST} email="synthetic@test.com" onDone={vi.fn()} />);
    expect(screen.getByTestId("recovery-key")).toHaveTextContent(FIRST);
    await screen.findByAltText("Kurtarma anahtarı QR kodu");
    await act(async () => { invalidateVaultLifecycle(); });
    expect(screen.queryByTestId("recovery-key")).not.toBeInTheDocument();
    expect(screen.queryByAltText("Kurtarma anahtarı QR kodu")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Kopyala" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: ".txt indir" })).not.toBeInTheDocument();
  });

  it("does not restore a stale key or late QR by closing and reopening after lock", async () => {
    let complete!: (value: string) => void;
    qr.mockReturnValueOnce(new Promise<string>((resolve) => { complete = resolve; }));
    const onDone = vi.fn();
    const { rerender } = render(<RecoveryKitModal open recoveryKey={FIRST} email="synthetic@test.com" onDone={onDone} />);
    await act(async () => { invalidateVaultLifecycle(); complete("data:image/png;base64,U1RBTEU="); });
    await act(async () => { rerender(<RecoveryKitModal open={false} recoveryKey={FIRST} email="synthetic@test.com" onDone={onDone} />); });
    await act(async () => { rerender(<RecoveryKitModal open recoveryKey={FIRST} email="synthetic@test.com" onDone={onDone} />); });
    expect(screen.queryByTestId("recovery-key")).not.toBeInTheDocument();
    expect(screen.queryByAltText("Kurtarma anahtarı QR kodu")).not.toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("keeps a newly supplied key usable with save and acknowledgement", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    const { rerender } = render(<RecoveryKitModal open recoveryKey={FIRST} email="synthetic@test.com" onDone={onDone} />);
    await act(async () => { invalidateVaultLifecycle(); });
    rerender(<RecoveryKitModal open recoveryKey={SECOND} email="synthetic@test.com" onDone={onDone} />);
    expect(screen.getByTestId("recovery-key")).toHaveTextContent(SECOND);
    expect(screen.getByRole("button", { name: "Devam Et" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Kopyala" }));
    expect(await navigator.clipboard.readText()).toBe(SECOND);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Devam Et" }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("does not count a previous key's delayed clipboard completion as saving the new key", async () => {
    const user = userEvent.setup();
    let complete!: () => void;
    vi.spyOn(navigator.clipboard, "writeText").mockImplementationOnce(() => new Promise<void>((resolve) => { complete = resolve; }));
    const { rerender } = render(<RecoveryKitModal open recoveryKey={FIRST} email="synthetic@test.com" onDone={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Kopyala" }));
    await act(async () => { rerender(<RecoveryKitModal open recoveryKey={SECOND} email="synthetic@test.com" onDone={vi.fn()} />); });
    await user.click(screen.getByRole("checkbox"));
    await act(async () => { complete(); });
    expect(screen.getByRole("button", { name: "Devam Et" })).toBeDisabled();
    expect(screen.queryByText("Kopyalandı")).not.toBeInTheDocument();
  });
});
