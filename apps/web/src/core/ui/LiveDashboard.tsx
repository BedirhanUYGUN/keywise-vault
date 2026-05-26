import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { OrbitalScene, type OrbitalSceneHandle } from "./OrbitalScene";
import { ActivityFeed, type ActivityEvent, type ActivityEventKind } from "./ActivityFeed";

const MOCK_ACTORS = ["Ali", "Ayse", "Mehmet", "Selin", "Kerem", "Zeynep", "Emre", "Deniz"];
const MOCK_TARGETS: Array<{ kind: ActivityEventKind; label: string }> = [
  { kind: "secret_copied", label: "AWS_ACCESS_KEY" },
  { kind: "secret_revealed", label: "STRIPE_SECRET_KEY" },
  { kind: "secret_copied", label: "OPENAI_API_KEY" },
  { kind: "secret_created", label: "RESEND_API_KEY" },
  { kind: "member_added", label: "Hermes projesi" },
  { kind: "secret_revealed", label: "DATABASE_URL" },
  { kind: "vault_unlocked", label: "Apollo vault" },
  { kind: "secret_copied", label: "GITHUB_TOKEN" },
];

function pickMockEvent(now: number): ActivityEvent {
  const actor = MOCK_ACTORS[Math.floor(Math.random() * MOCK_ACTORS.length)];
  const target = MOCK_TARGETS[Math.floor(Math.random() * MOCK_TARGETS.length)];
  return {
    id: `mock-${now}-${Math.random().toString(36).slice(2, 8)}`,
    kind: target.kind,
    actorName: actor,
    targetLabel: target.label,
    occurredAt: now,
  };
}

function seedEvents(count: number, now: number): ActivityEvent[] {
  const seeded: ActivityEvent[] = [];
  for (let i = 0; i < count; i += 1) {
    seeded.push(pickMockEvent(now - (count - i) * (45_000 + Math.random() * 60_000)));
  }
  return seeded;
}

const PULSE_STRENGTH: Partial<Record<ActivityEventKind, number>> = {
  secret_copied: 1.0,
  secret_revealed: 1.4,
  secret_created: 0.8,
  member_added: 1.6,
  vault_unlocked: 1.8,
};

export function LiveDashboard() {
  const sceneRef = useRef<OrbitalSceneHandle | null>(null);
  const [events, setEvents] = useState<ActivityEvent[]>(() => seedEvents(6, Date.now()));

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      const next = pickMockEvent(now);
      setEvents((prev) => [next, ...prev].slice(0, 8));
      sceneRef.current?.pulse(PULSE_STRENGTH[next.kind] ?? 1);
    }, 6500);
    return () => window.clearInterval(id);
  }, []);

  return (
    <section
      className="relative overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]"
      aria-label="Canli aktivite"
    >
      <div className="grid grid-cols-1 lg:grid-cols-[1.4fr,1fr]">
        <div className="relative min-h-[260px] border-b border-[var(--border)] lg:border-b-0 lg:border-r">
          <OrbitalScene className="absolute inset-0" />
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-end p-5">
            <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-brand-400/30 bg-[var(--card)]/70 px-2.5 py-1 text-xs font-medium text-brand-200 backdrop-blur">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-brand-400" />
              </span>
              CANLI
            </div>
            <h2 className="mt-2 text-lg font-semibold text-[var(--foreground)]">
              Erisim aginiz
            </h2>
            <p className="mt-0.5 max-w-md text-sm text-[var(--muted-foreground)]">
              Secret olaylari yorungede ilerler; her etkilesim merkezden bir nabiz cikarir.
            </p>
          </div>
        </div>

        <div className="flex min-h-[260px] flex-col">
          <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
            <Sparkles className="h-4 w-4 text-accent-400" aria-hidden />
            <h3 className="text-sm font-semibold text-[var(--foreground)]">Canli aktivite</h3>
            <span className="ml-auto text-xs text-[var(--muted-foreground)]">son 8</span>
          </div>
          <div className="flex-1 overflow-y-auto">
            <ActivityFeed events={events} />
          </div>
        </div>
      </div>
    </section>
  );
}
