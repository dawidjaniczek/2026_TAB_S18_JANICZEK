import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { ContractItem, PassItem } from "../../types/api";
import {
  formatDate,
  formatDateTime,
  PASS_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  statusBadgeClass,
} from "../../utils/labels";
import { formatPLN } from "../panels/reportRates";

export function ClientPassesContractsModule() {
  const [passes, setPasses] = useState<PassItem[]>([]);
  const [contracts, setContracts] = useState<ContractItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        setError(null);
        const [p, c] = await Promise.all([api.getMyPasses(), api.getMyContracts()]);
        setPasses(p);
        setContracts(c);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Błąd pobierania karnetów i umów");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading) return <p className="muted-text">Ładowanie karnetów i dokumentów...</p>;
  if (error) return <div className="error-banner">{error}</div>;

  return (
    <div className="subgrid-2">
      <div className="panel-card">
        <div className="panel-header">
          <div>
            <h2>Moje karnety</h2>
            <p className="muted-text" style={{ margin: "4px 0 0" }}>
              Licznik wykorzystanych wejść oraz okres ważności.
            </p>
          </div>
        </div>

        {passes.length === 0 ? (
          <p className="muted-text">Brak przypisanych karnetów. Skontaktuj się z recepcją.</p>
        ) : (
          <div className="info-list">
            {passes.map((p) => {
              const pct = Math.min(100, Math.round((p.used_lessons / p.total_lessons) * 100));
              return (
                <div key={p.id} className="info-item">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 8,
                    }}
                  >
                    <strong>Karnet: {p.counter} wejść</strong>
                    <span className={statusBadgeClass(p.status)}>
                      {PASS_STATUS_LABELS[p.status] ?? p.status}
                    </span>
                  </div>
                  <div className="progress-track" style={{ width: "100%", marginBottom: 8 }}>
                    <div className="progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <p>
                    Pozostało wejść: <strong>{p.remaining_lessons}</strong> • Ważny od{" "}
                    {formatDate(p.valid_from)} do <strong>{formatDate(p.valid_until)}</strong>
                  </p>
                  {((p.price_amount ?? 0) > 0 || (p.paid_amount ?? 0) > 0) && (
                    <div className="payment-meta-row" style={{ marginTop: 8 }}>
                      <span className={statusBadgeClass(p.payment_status ?? "NOT_SET")}>
                        {PAYMENT_STATUS_LABELS[p.payment_status ?? "NOT_SET"] ??
                          p.payment_status}
                      </span>
                      <span className="muted-text" style={{ fontSize: 12.5 }}>
                        Wpłacono: <strong>{formatPLN(p.paid_amount ?? 0)}</strong>
                        {(p.price_amount ?? 0) > 0
                          ? ` / ${formatPLN(p.price_amount ?? 0)}`
                          : ""}
                        {p.payment_method
                          ? ` (${PAYMENT_METHOD_LABELS[p.payment_method] ?? p.payment_method})`
                          : ""}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="panel-card">
        <div className="panel-header">
          <div>
            <h2>Moje umowy</h2>
            <p className="muted-text" style={{ margin: "4px 0 0" }}>
              Dokumenty wygenerowane przez szkółkę i status podpisania.
            </p>
          </div>
        </div>

        {contracts.length === 0 ? (
          <p className="muted-text">Brak wygenerowanych umów.</p>
        ) : (
          <div className="info-list">
            {contracts.map((ct) => (
              <div key={ct.id} className="info-item">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 6,
                  }}
                >
                  <h4>{ct.title}</h4>
                  <span className={statusBadgeClass(ct.is_signed ? "SIGNED" : "UNSIGNED")}>
                    {ct.is_signed ? "Podpisana" : "Oczekuje na podpis"}
                  </span>
                </div>
                <p>
                  Wygenerowano: {formatDateTime(ct.generated_at)}
                  {ct.guardian_name ? ` • Podpisujący opiekun: ${ct.guardian_name}` : ""}
                </p>
                <p className="muted-text" style={{ fontSize: 12, marginTop: 4 }}>
                  {ct.signed_file_url
                    ? `Plik podpisany: ${ct.signed_file_url}`
                    : ct.template_url
                      ? `Szablon: ${ct.template_url}`
                      : ""}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
