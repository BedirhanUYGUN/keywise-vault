import { useEffect, useState } from "react";
import { Activity, Copy, Eye, KeyRound, ShieldCheck, UserPlus } from "lucide-react";

export type ActivityEventKind =
  | "secret_copied"
  | "secret_revealed"
  | "secret_created"
  | "member_added"
  | "vault_unlocked";

export type ActivityEvent = {
  id: string;
  kind: ActivityEventKind;
  actorName: string;
  targetLabel: string;
  occurredAt: number;
};

type Props = {
  events: ActivityEvent[];
  emptyLabel?: string;
};

const KIND_META: Record<ActivityEventKind, { label: string; icon: typeof Copy; tone: string }> = {
  secret_copied: { label: "kopyaladi", icon: Copy, tone: "text-brand-300" },
  secret_revealed: { label: "okudu", icon: Eye, tone: "text-accent-300" },
  secret_created: { label: "ekledi", icon: KeyRound, tone: "text-brand-400" },
  member_added: { label: "katildi", icon: UserPlus, tone: "text-accent-400" },
  vault_unlocked: { label: "vault'u acti", icon: ShieldCheck, tone: "text-brand-300" },
};

function formatRelative(now: number, ts: number): string {
  const diff = Math.max(0, now - ts);
  const sec = Math.round(diff / 1000);
  if (sec < 5) return "az once";
  if (sec < 60) return `${sec} sn once`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} dk once`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} sa once`;
  const day = Math.round(hr / 24);
  return `${day} gun once`;
}

export function ActivityFeed({ events, emptyLabel = "Henüz aktivite yok." }: Props) {
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);

  if (events.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-4 py-8 text-sm text-[var(--muted-foreground)]">
        <Activity className="h-5 w-5 opacity-60" aria-hidden />
        <span>{emptyLabel}</span>
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-1 px-2 py-2">
      {events.map((event) => {
        const meta = KIND_META[event.kind];
        const Icon = meta.icon;
        return (
          <li
            key={event.id}
            className="activity-row flex items-start gap-3 rounded-md px-2 py-2 transition-colors hover:bg-[var(--muted)]"
          >
            <span
              className={`mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[var(--muted)] ${meta.tone}`}
              aria-hidden
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-[var(--foreground)]">
                <span className="font-medium">{event.actorName}</span>{" "}
                <span className="text-[var(--muted-foreground)]">{meta.label}</span>{" "}
                <span className="font-mono text-xs text-[var(--muted-foreground)]">{event.targetLabel}</span>
              </p>
              <p className="text-xs text-[var(--muted-foreground)]">{formatRelative(now, event.occurredAt)}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
