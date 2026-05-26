import { useEffect, useState } from "react";

// Brand splash shown while AuthContext bootstraps. Cold-start on Render
// starter can take 10-30s, so a generic "Oturum kontrol ediliyor..." line
// in the corner reads like "the app is broken". This component fills the
// screen with brand identity + an animated progress bar + a message that
// escalates with elapsed time so the user knows roughly what to expect.
const PHASES = [
  { afterMs: 0, text: "Oturum kontrol ediliyor" },
  {
    afterMs: 3_000,
    text: "Sunucu uyanıyor — bu işlem ilk girişte 10-15 saniye sürebilir",
  },
  {
    afterMs: 12_000,
    text: "Sunucu hazırlanıyor, lütfen biraz daha bekleyin…",
  },
] as const;

export function BootSplash() {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const id = window.setInterval(() => {
      setElapsed(Date.now() - started);
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  const message =
    [...PHASES].reverse().find((phase) => elapsed >= phase.afterMs)?.text ??
    PHASES[0].text;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Uygulama yükleniyor"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--background)] text-[var(--foreground)]"
    >
      <style>{`
        @keyframes boot-progress-slide {
          0%   { transform: translateX(-120%); }
          100% { transform: translateX(420%); }
        }
        @keyframes boot-logo-pulse {
          0%, 100% { opacity: 1;    transform: scale(1);    }
          50%      { opacity: 0.85; transform: scale(0.98); }
        }
      `}</style>

      <img
        src="/keywise-logo.png"
        alt=""
        width={72}
        height={72}
        className="mb-4 select-none"
        style={{ animation: "boot-logo-pulse 2.4s ease-in-out infinite" }}
      />

      <div className="mb-8 text-lg font-semibold tracking-wide">Keywise</div>

      <div className="relative w-64 overflow-hidden rounded-full bg-white/8 h-[3px]">
        <div
          className="absolute left-0 top-0 h-full w-1/4 rounded-full"
          style={{
            background:
              "linear-gradient(90deg, transparent, var(--color-brand-500), var(--color-accent-500), transparent)",
            animation: "boot-progress-slide 1.6s ease-in-out infinite",
          }}
        />
      </div>

      <div className="mt-6 max-w-xs px-4 text-center text-sm text-[var(--muted-foreground)]">
        {message}
      </div>

      {elapsed >= 30_000 && (
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-6 rounded-md border border-[var(--border)] px-4 py-2 text-sm text-[var(--foreground)] transition hover:bg-white/5"
        >
          Yeniden Dene
        </button>
      )}
    </div>
  );
}
