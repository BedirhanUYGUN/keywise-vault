import { StrictMode } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "@core/api/http";
import { VerifyEmailPage } from "@features/auth/VerifyEmailPage";

const { verify, derive } = vi.hoisted(() => ({ verify: vi.fn(), derive: vi.fn() }));
vi.mock("@core/api/client", async () => ({
  ApiError: (await import("@core/api/http")).ApiError,
  verifyEmail: verify,
  resendEmailVerification: vi.fn(),
}));
vi.mock("@core/crypto/vaultIdentity", () => ({ deriveCredentialKeys: derive }));

afterEach(() => window.history.replaceState(null, "", "/"));

it("confirms an invited account with a derived credential and keeps the prompt under StrictMode", async () => {
  const derivedFixture = ["kw2", "mock", "result"].join(".");
  window.history.replaceState(null, "", "/verify-email?token=synthetic-invite-token");
  verify.mockRejectedValueOnce(new ApiError("Keywise şifrenizi girin.", {
    status: 409, code: "INVITE_PASSWORD_REQUIRED", detail: { email: "invitee@example.com" },
  }));
  verify.mockResolvedValueOnce({ message: "ok" });
  derive.mockResolvedValue({ authKey: derivedFixture });
  const user = userEvent.setup();
  render(<StrictMode><MemoryRouter><VerifyEmailPage /></MemoryRouter></StrictMode>);

  await user.type(await screen.findByLabelText("Keywise şifresi"), "Synthetic Test Only!");
  await user.click(screen.getByRole("button", { name: "Daveti doğrula" }));
  expect(await screen.findByText("Hesabınız doğrulandı.")).toBeInTheDocument();
  expect(derive).toHaveBeenCalledWith("Synthetic Test Only!", "invitee@example.com");
  expect(verify.mock.calls).toEqual([
    [{ token: "synthetic-invite-token" }],
    [{ token: "synthetic-invite-token", authKey: derivedFixture }],
  ]);
});
