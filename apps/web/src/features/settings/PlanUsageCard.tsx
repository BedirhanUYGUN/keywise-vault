import { useEffect, useState } from "react";
import { Gauge } from "lucide-react";
import { fetchQuota, type QuotaSnapshot, type QuotaUsage } from "@core/api/client";
import { Card, CardContent, CardHeader, CardTitle } from "@core/ui/Card";
import { Spinner } from "@core/ui/Spinner";

/** Sinira ne kadar kaldigini tek bakista gosteren satir. */
function UsageRow({ label, usage }: { label: string; usage: QuotaUsage }) {
  const sinirsiz = usage.limit === null;
  const oran = sinirsiz ? 0 : Math.min(100, Math.round((usage.used / usage.limit!) * 100));
  const doluyor = !sinirsiz && oran >= 80;

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-[var(--foreground)]">{label}</span>
        <span
          className={
            doluyor
              ? "font-medium text-warning-500"
              : "text-[var(--muted-foreground)]"
          }
        >
          {sinirsiz ? `${usage.used} · sınırsız` : `${usage.used} / ${usage.limit}`}
        </span>
      </div>
      {!sinirsiz && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--muted)]">
          <div
            className={doluyor ? "h-full bg-warning-500" : "h-full bg-brand-500"}
            style={{ width: `${oran}%` }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Plan kullanimi karti.
 *
 * Sinirlar backend'de uygulanir; burasi yalnizca kullaniciya nerede durdugunu
 * gosterir ki sinira carpmadan once haberi olsun.
 */
export function PlanUsageCard() {
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [hata, setHata] = useState("");

  useEffect(() => {
    let iptal = false;
    void (async () => {
      try {
        const sonuc = await fetchQuota();
        if (!iptal) setQuota(sonuc);
      } catch (error) {
        if (!iptal && error instanceof Error) setHata(error.message);
      } finally {
        if (!iptal) setLoading(false);
      }
    })();
    return () => {
      iptal = true;
    };
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Gauge className="h-4 w-4" />
          Plan ve kullanım
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && (
          <div className="flex items-center gap-3 text-sm text-[var(--muted-foreground)]">
            <Spinner />
            <span>Yükleniyor…</span>
          </div>
        )}

        {!loading && hata && (
          <p className="text-sm text-danger-400">{hata}</p>
        )}

        {!loading && quota && (
          <>
            <p className="text-sm text-[var(--muted-foreground)]">
              Mevcut plan: <strong className="text-[var(--foreground)]">{quota.planLabel}</strong>
            </p>
            <UsageRow label="Kullanıcı" usage={quota.members} />
            <UsageRow label="Kayıt" usage={quota.secrets} />
            {quota.members.limit === null && quota.secrets.limit === null ? (
              <p className="text-sm text-[var(--muted-foreground)]">
                Şu an kullanıcı ve kayıt sayısında bir sınır uygulanmıyor.
              </p>
            ) : (
              <p className="text-sm text-[var(--muted-foreground)]">
                Sınıra ulaştığınızda yeni kayıt ekleyemez veya ekip arkadaşı davet
                edemezsiniz. Plan yükseltmek için bizimle iletişime geçin.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
