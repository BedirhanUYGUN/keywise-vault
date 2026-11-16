import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { TeamVaultAccessPanel } from "@features/team-access/TeamVaultAccessPanel";
import type { TeamVaultAccess } from "@core/api/teamsApi";

const { fetchWaiting } = vi.hoisted(() => ({ fetchWaiting: vi.fn() }));
vi.mock("@core/api/teamsApi", () => ({ fetchTeamVaultAccess: fetchWaiting }));

it("shares with the specified account and keeps a namesake whose vault is not configured in the queue", async () => {
  const waiting: TeamVaultAccess = {
    displayName: "Ece Test", email: "ece-waiting@example.com", userId: "waiting", projectId: "project",
    projectName: "API", vaultConfigured: false,
  };
  const ready = { ...waiting, email: "ece-ready@example.com", userId: "ready", vaultConfigured: true };
  fetchWaiting.mockResolvedValueOnce([waiting, ready]).mockResolvedValue([waiting]);
  const share = vi.fn().mockResolvedValue(undefined);
  render(<TeamVaultAccessPanel teamId="platform" disabled={false} onShare={share} />);
  const user = userEvent.setup();

  const waitingRow = (await screen.findByText(waiting.email)).closest("li")!;
  expect(within(waitingRow).getByText("Üyenin kasa kurulumu bekleniyor")).toBeInTheDocument();
  expect(within(waitingRow).queryByRole("button")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /ece-ready@example\.com.*kasa anahtarını paylaş/ }));
  expect(share).toHaveBeenCalledExactlyOnceWith("project", "ready");
  expect(await screen.findByText("API kasa anahtarı Ece Test ile paylaşıldı.")).toBeInTheDocument();
  expect(screen.queryByText(ready.email)).not.toBeInTheDocument();
  expect(screen.getByText(waiting.email)).toBeInTheDocument();
});
