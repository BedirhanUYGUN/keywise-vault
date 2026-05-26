import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { fetchRecentActivity, type RecentActivityEvent } from "@core/api/client";
import { OrbitalScene, type OrbitalSceneHandle } from "./OrbitalScene";
import { ActivityFeed, type ActivityEvent, type ActivityEventKind } from "./ActivityFeed";

const POLL_INTERVAL_MS = 8000;
const MAX_FEED_ITEMS = 8;

const ACTION_TO_KIND: Record<string, ActivityEventKind> = {
  secret_copied: "secret_copied",
  secret_revealed: "secret_revealed",
  secret_reveal: "secret_revealed",
  secret_created: "secret_created",
  secret_added: "secret_created",
  member_added: "member_added",
  member_joined: "member_added",
  vault_profile_updated: "vault_unlocked",
  vault_unlocked: "vault_unlocked",
};

const PULSE_STRENGTH: Partial<Record<ActivityEventKind, number>> = {
  secret_copied: 1.0,
  secret_revealed: 1.4,
  secret_created: 0.8,
  member_added: 1.6,
  vault_unlocked: 1.8,
};

function mapActorLabel(actor: string): string {
  if (!actor || actor === "unknown") return "Birisi";
  const localPart = actor.split("@")[0];
  if (!localPart) return actor;
  return localPart.charAt(0).toUpperCase() + localPart.slice(1);
}

function mapTargetLabel(event: RecentActivityEvent, kind: ActivityEventKind): string {
  if (kind === "member_added") {
    return event.projectId && event.projectId !== "unknown" ? event.projectId : "bir proje";
  }
  if (kind === "vault_unlocked") {
    return event.projectId && event.projectId !== "unknown" ? `${event.projectId} vault` : "vault";
  }
  return event.secretName || event.projectId || "—";
}

function toActivityEvent(event: RecentActivityEvent): ActivityEvent | null {
  const kind = ACTION_TO_KIND[event.action];
  if (!kind) return null;
  const ts = Date.parse(event.occurredAt);
  return {
    id: event.id,
    kind,
    actorName: mapActorLabel(event.actor),
    targetLabel: mapTargetLabel(event, kind),
    occurredAt: Number.isFinite(ts) ? ts : Date.now(),
  };
}

export function LiveDashboard() {
  const sceneRef = useRef<OrbitalSceneHandle | null>(null);
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [errored, setErrored] = useState(false);
  const lastSeenIsoRef = useRef<string | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    let timer: number | null = null;

    async function tick(initial: boolean) {
      try {
        const payload = await fetchRecentActivity({
          limit: MAX_FEED_ITEMS,
          since: initial ? undefined : lastSeenIsoRef.current ?? undefined,
        });
        if (cancelled) return;
        setErrored(false);

        if (payload.length > 0) {
          // Backend returns desc by occurredAt; first is newest.
          lastSeenIsoRef.current = payload[0].occurredAt;
        }

        if (initial) {
          const mapped = payload
            .map(toActivityEvent)
            .filter((e): e is ActivityEvent => e !== null);
          mapped.forEach((e) => seenIdsRef.current.add(e.id));
          setEvents(mapped.slice(0, MAX_FEED_ITEMS));
        } else {
          const fresh: ActivityEvent[] = [];
          for (const raw of payload) {
            if (seenIdsRef.current.has(raw.id)) continue;
            const mapped = toActivityEvent(raw);
            if (!mapped) continue;
            seenIdsRef.current.add(mapped.id);
            fresh.push(mapped);
            sceneRef.current?.pulse(PULSE_STRENGTH[mapped.kind] ?? 1);
          }
          if (fresh.length > 0) {
            setEvents((prev) => [...fresh, ...prev].slice(0, MAX_FEED_ITEMS));
          }
        }
      } catch {
        if (!cancelled) setErrored(true);
      } finally {
        if (!cancelled) {
          timer = window.setTimeout(() => tick(false), POLL_INTERVAL_MS);
        }
      }
    }

    tick(true);

    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  return (
    <section
      className="relative overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]"
      aria-label="Canli aktivite"
    >
      <div className="grid grid-cols-1 lg:grid-cols-[1.4fr,1fr]">
        <div className="relative min-h-[260px] border-b border-[var(--border)] lg:border-b-0 lg:border-r">
          <OrbitalScene ref={sceneRef} className="absolute inset-0" />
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
            <span className="ml-auto text-xs text-[var(--muted-foreground)]">
              {errored ? "yenileme hatasi" : `son ${MAX_FEED_ITEMS}`}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto">
            <ActivityFeed
              events={events}
              emptyLabel={
                errored
                  ? "Aktivite yuklenemedi. Otomatik yeniden denenecek."
                  : "Henuz aktivite yok."
              }
            />
          </div>
        </div>
      </div>
    </section>
  );
}
