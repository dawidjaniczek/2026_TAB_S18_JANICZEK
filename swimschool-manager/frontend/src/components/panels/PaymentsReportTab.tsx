import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type {
  PaymentsReportPassItem,
  PaymentsReportResponse,
} from "../../types/api";
import {
  formatDate,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  statusBadgeClass,
} from "../../utils/labels";
import { HorizontalBarChart, SimpleBarChart } from "./ReportCharts";
import { formatPLN, type MonthPeriod } from "./reportRates";

interface PaymentsReportTabProps {
  year: number;
  month: number;
  period: MonthPeriod;
  scope: "all" | "period";
  onScopeChange: (scope: "all" | "period") => void;
}

export function PaymentsReportTab({
  year,
  month,
  period,
  scope,
  onScopeChange,
}: PaymentsReportTabProps) {
  const [refreshTick, setRefreshTick] = useState(0);
  const requestKey = `${year}-${month}-${period}-${scope}-${refreshTick}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    data: PaymentsReportResponse;
  } | null>(null);
  const [errorState, setErrorState] = useState<{
    key: string;
    message: string;
  } | null>(null);

  const [editingPass, setEditingPass] = useState<PaymentsReportPassItem | null>(
    null
  );
  const [payPrice, setPayPrice] = useState(0);
  const [payPaid, setPayPaid] = useState(0);
  const [payAdd, setPayAdd] = useState(0);
  const [payMethod, setPayMethod] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getPaymentsReport(year, month, period, scope)
      .then((res) => {
        if (active) {
          setLoaded({ key: requestKey, data: res });
          setErrorState(null);
        }
      })
      .catch((err) => {
        if (active) {
          setErrorState({
            key: requestKey,
            message:
              err instanceof Error
                ? err.message
                : "Nie udało się pobrać raportu wpłat.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [year, month, period, scope, requestKey]);

  function openPaymentEdit(item: PaymentsReportPassItem) {
    setEditingPass(item);
    setPayPrice(item.price_amount);
    setPayPaid(item.paid_amount);
    setPayAdd(0);
    setPayMethod(item.payment_method ?? "");
    setPayNotes(item.payment_notes ?? "");
    setActionError(null);
    setNotice(null);
  }

  async function handleSavePayment(e: FormEvent) {
    e.preventDefault();
    if (!editingPass) return;
    try {
      setSaving(true);
      setActionError(null);
      setNotice(null);
      await api.updatePassPayment(
        editingPass.pass_id,
        payAdd > 0
          ? {
              price_amount: Number(payPrice) || 0,
              add_payment: Number(payAdd),
              payment_method: payMethod || null,
              payment_notes: payNotes.trim() || null,
            }
          : {
              price_amount: Number(payPrice) || 0,
              paid_amount: Number(payPaid) || 0,
              payment_method: payMethod || null,
              payment_notes: payNotes.trim() || null,
            }
      );
      setEditingPass(null);
      setNotice("Zapisano wpłatę za karnet.");
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Nie udało się zapisać wpłaty."
      );
    } finally {
      setSaving(false);
    }
  }

  const error = errorState?.key === requestKey ? errorState.message : null;
  const report = loaded?.key === requestKey ? loaded.data : null;

  if (error) {
    return (
      <div className="panel-card">
        <p className="panel-error">{error}</p>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="panel-card">
        <p className="panel-muted">Ładowanie raportu wpłat za karnety...</p>
      </div>
    );
  }

  const { summary } = report;

  return (
    <div className="panel-stack">
      <div className="panel-card" style={{ padding: "14px 20px" }}>
        <div className="panel-card-header" style={{ marginBottom: 0 }}>
          <div>
            <strong>Zakres raportu wpłat:</strong>{" "}
            <span className="muted-text">{report.period_label}</span>
          </div>
          <div className="header-actions">
            <button
              type="button"
              className={
                scope === "all"
                  ? "primary-action small-btn"
                  : "secondary-action"
              }
              onClick={() => onScopeChange("all")}
            >
              Wszystkie karnety
            </button>
            <button
              type="button"
              className={
                scope === "period"
                  ? "primary-action small-btn"
                  : "secondary-action"
              }
              onClick={() => onScopeChange("period")}
            >
              Tylko wybrany okres
            </button>
          </div>
        </div>
      </div>

      {notice && <div className="success-banner">{notice}</div>}
      {actionError && <div className="error-banner">{actionError}</div>}

      <div className="kpi-grid">
        <div className="kpi-box">
          <div className="kpi-label">Wartość karnetów</div>
          <div className="kpi-value">{formatPLN(summary.total_price)}</div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Wpłacono łącznie</div>
          <div className="kpi-value" style={{ color: "#0f7a49" }}>
            {formatPLN(summary.total_paid)}
          </div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Zaległości (do zapłaty)</div>
          <div
            className="kpi-value"
            style={{ color: summary.total_due > 0 ? "#b91c1c" : "#10334c" }}
          >
            {formatPLN(summary.total_due)}
          </div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Opłacone / Częściowe / Nieopł.</div>
          <div className="kpi-value" style={{ fontSize: 18 }}>
            {summary.paid_count} / {summary.partial_count} /{" "}
            {summary.unpaid_count}
          </div>
        </div>
      </div>

      <div className="report-charts-grid">
        <SimpleBarChart
          title="Podsumowanie finansowe karnetów (zł)"
          subtitle={report.period_label}
          items={[
            {
              label: "Wartość",
              value: summary.total_price,
              color: "#087da5",
              formattedValue: formatPLN(summary.total_price),
            },
            {
              label: "Wpłacono",
              value: summary.total_paid,
              color: "#0f7a49",
              formattedValue: formatPLN(summary.total_paid),
            },
            {
              label: "Zaległości",
              value: summary.total_due,
              color: "#dc2626",
              formattedValue: formatPLN(summary.total_due),
            },
          ]}
        />
        <HorizontalBarChart
          title="Wpłaty według metody płatności"
          subtitle="Tylko karnety z wpłatą > 0 zł"
          items={report.by_method.map((m) => ({
            label: m.method,
            subLabel: `${m.count} karnet(ów)`,
            value: m.total_paid,
            valueLabel: formatPLN(m.total_paid),
            color: "#087da5",
          }))}
          emptyText="Brak zarejestrowanych wpłat w tym zakresie."
        />
      </div>

      {editingPass && (
        <form className="panel-card inline-modal" onSubmit={handleSavePayment}>
          <h4 style={{ marginTop: 0 }}>
            Edycja wpłaty — {editingPass.client_name} (karnet {editingPass.counter})
          </h4>
          <div className="form-grid">
            <div className="form-field">
              <label>Cena karnetu (zł)</label>
              <input
                className="input"
                type="number"
                min={0}
                step="0.01"
                value={payPrice}
                onChange={(e) => setPayPrice(Number(e.target.value))}
              />
            </div>
            <div className="form-field">
              <label>Łącznie wpłacono (zł)</label>
              <input
                className="input"
                type="number"
                min={0}
                step="0.01"
                value={payPaid}
                disabled={payAdd > 0}
                onChange={(e) => setPayPaid(Number(e.target.value))}
              />
            </div>
            <div className="form-field">
              <label>Lub dopłać (+ zł)</label>
              <input
                className="input"
                type="number"
                min={0}
                step="0.01"
                value={payAdd}
                onChange={(e) => setPayAdd(Number(e.target.value))}
              />
            </div>
            <div className="form-field">
              <label>Metoda płatności</label>
              <select
                className="select"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
              >
                <option value="">— Nie wybrano —</option>
                {Object.entries(PAYMENT_METHOD_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Uwagi</label>
              <input
                className="input"
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
              />
            </div>
          </div>
          <div className="actions-row" style={{ marginTop: 12 }}>
            <button
              className="btn btn-primary btn-sm"
              type="submit"
              disabled={saving}
            >
              {saving ? "Zapisywanie..." : "Zapisz wpłatę"}
            </button>
            {payPrice > 0 && payPaid < payPrice && (
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                onClick={() => {
                  setPayAdd(0);
                  setPayPaid(payPrice);
                }}
              >
                Opłać całość ({formatPLN(payPrice)})
              </button>
            )}
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => setEditingPass(null)}
            >
              Anuluj
            </button>
          </div>
        </form>
      )}

      {/* PODSUMOWANIE WG KURSANTA */}
      <section className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>Kontrola wpłat według kursantów</h3>
            <p className="panel-muted">
              Posortowane od największej zaległości, z numerem telefonu do kontaktu.
            </p>
          </div>
          <span className="count-pill">{report.by_client.length} kursantów</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Kursant</th>
                <th>Telefon</th>
                <th>Karnety</th>
                <th>Wartość łącznie</th>
                <th>Wpłacono</th>
                <th>Do zapłaty</th>
              </tr>
            </thead>
            <tbody>
              {report.by_client.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    Brak karnetów w wybranym zakresie.
                  </td>
                </tr>
              ) : (
                report.by_client.map((c) => (
                  <tr key={c.client_id}>
                    <td>
                      <strong>{c.client_name}</strong>
                    </td>
                    <td>
                      {c.client_phone ? (
                        <a href={`tel:${c.client_phone}`} className="phone-link">
                          📞 {c.client_phone}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{c.passes_count}</td>
                    <td>{formatPLN(c.total_price)}</td>
                    <td>
                      <strong style={{ color: "#0f7a49" }}>
                        {formatPLN(c.total_paid)}
                      </strong>
                    </td>
                    <td>
                      <strong
                        style={{
                          color: c.balance_due > 0 ? "#b91c1c" : "#10334c",
                        }}
                      >
                        {formatPLN(c.balance_due)}
                      </strong>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* SZCZEGÓŁOWA LISTA KARNETÓW */}
      <section className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>Szczegółowa lista wpłat za karnety</h3>
            <p className="panel-muted">
              Kliknij <strong>💳 Edytuj wpłatę</strong>, aby zaktualizować kwotę wpłaconą za dany karnet.
            </p>
          </div>
          <span className="count-pill">{report.passes.length} karnetów</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Kursant i kontakt</th>
                <th>Wejścia</th>
                <th>Ważność</th>
                <th>Cena</th>
                <th>Wpłacono</th>
                <th>Do zapłaty</th>
                <th>Status / Metoda</th>
                <th>Akcja</th>
              </tr>
            </thead>
            <tbody>
              {report.passes.length === 0 ? (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    Brak karnetów do wyświetlenia.
                  </td>
                </tr>
              ) : (
                report.passes.map((p) => (
                  <tr key={p.pass_id}>
                    <td>
                      <strong>{p.client_name}</strong>
                      {p.client_phone && (
                        <div className="sub-text">
                          <a href={`tel:${p.client_phone}`} className="phone-link">
                            📞 {p.client_phone}
                          </a>
                        </div>
                      )}
                    </td>
                    <td>
                      <strong>{p.counter}</strong>
                    </td>
                    <td>
                      {formatDate(p.valid_from)} – {formatDate(p.valid_until)}
                    </td>
                    <td>{formatPLN(p.price_amount)}</td>
                    <td>
                      <strong style={{ color: "#0f7a49" }}>
                        {formatPLN(p.paid_amount)}
                      </strong>
                    </td>
                    <td>
                      <strong
                        style={{
                          color: p.balance_due > 0 ? "#b91c1c" : "#10334c",
                        }}
                      >
                        {formatPLN(p.balance_due)}
                      </strong>
                    </td>
                    <td>
                      <span className={statusBadgeClass(p.payment_status)}>
                        {PAYMENT_STATUS_LABELS[p.payment_status] ??
                          p.payment_status}
                      </span>
                      {p.payment_method && (
                        <div className="sub-text">
                          {PAYMENT_METHOD_LABELS[p.payment_method] ??
                            p.payment_method}
                        </div>
                      )}
                      {p.payment_notes && (
                        <div className="sub-text">{p.payment_notes}</div>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="secondary-action"
                        onClick={() => openPaymentEdit(p)}
                      >
                        💳 Edytuj wpłatę
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
