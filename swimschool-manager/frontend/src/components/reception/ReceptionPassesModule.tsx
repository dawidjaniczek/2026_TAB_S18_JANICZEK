import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type { ClientItem, PassItem } from "../../types/api";
import {
  formatDate,
  PASS_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  statusBadgeClass,
} from "../../utils/labels";
import { formatPLN } from "../panels/reportRates";

function getPassDateWindow() {
  const now = Date.now();
  return {
    today: new Date(now).toISOString().slice(0, 10),
    in30Days: new Date(now + 30 * 86400 * 1000).toISOString().slice(0, 10),
  };
}

const PASS_CATEGORY_LABELS: Record<string, string> = {
  INDIVIDUAL: "Indywidualne",
  GROUP: "Grupowe",
  UNSPECIFIED: "Nieprzypisany",
};

interface PassFilterValues {
  status: string;
  paymentStatus: string;
  search: string;
  lessonCategory: "" | "INDIVIDUAL" | "GROUP" | "UNSPECIFIED";
  lowLessons: boolean;
  expiringSoon: boolean;
}

const DEFAULT_FILTERS: PassFilterValues = {
  status: "",
  paymentStatus: "",
  search: "",
  lessonCategory: "",
  lowLessons: false,
  expiringSoon: false,
};

export function ReceptionPassesModule() {
  const [dateWindow] = useState(getPassDateWindow);
  const [passes, setPasses] = useState<PassItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);

  // Filtry przekazywane do SQL w backendzie
  const [filters, setFilters] = useState<PassFilterValues>(DEFAULT_FILTERS);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [newPass, setNewPass] = useState(() => ({
    client_id: "",
    total_lessons: 8,
    valid_from: dateWindow.today,
    valid_until: dateWindow.in30Days,
    price_amount: 0,
    paid_amount: 0,
    payment_method: "",
    payment_notes: "",
  }));

  const [extendPassId, setExtendPassId] = useState<string | null>(null);
  const [extendDate, setExtendDate] = useState("");

  // Modal rejestracji / korekty wpłaty
  const [paymentPass, setPaymentPass] = useState<PassItem | null>(null);
  const [payPrice, setPayPrice] = useState(0);
  const [payPaid, setPayPaid] = useState(0);
  const [payAddAmount, setPayAddAmount] = useState(0);
  const [payMethod, setPayMethod] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [savingPayment, setSavingPayment] = useState(false);

  async function loadData(activeFilters: PassFilterValues = filters) {
    try {
      setLoading(true);
      setError(null);
      const [passesData, clientsData] = await Promise.all([
        api.getPasses({
          status: activeFilters.status || undefined,
          payment_status: activeFilters.paymentStatus || undefined,
          search: activeFilters.search.trim() || undefined,
          lesson_category: activeFilters.lessonCategory || undefined,
          low_lessons: activeFilters.lowLessons,
          expiring_soon: activeFilters.expiringSoon,
        }),
        api.getClients(),
      ]);
      setPasses(passesData);
      setClients(clientsData);
      if (clientsData.length > 0 && !newPass.client_id) {
        setNewPass((prev) => ({ ...prev, client_id: clientsData[0].id }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Błąd pobierania karnetów");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([api.getPasses(), api.getClients()])
      .then(([passesData, clientsData]) => {
        if (!active) return;
        setPasses(passesData);
        setClients(clientsData);
        if (clientsData.length > 0) {
          setNewPass((prev) =>
            prev.client_id ? prev : { ...prev, client_id: clientsData[0].id }
          );
        }
        setError(null);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Błąd pobierania karnetów"
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function updateFilters(patch: Partial<PassFilterValues>, immediate = true) {
    const next = { ...filters, ...patch };
    setFilters(next);
    if (immediate) {
      loadData(next);
    }
  }

  function resetFilters() {
    setFilters(DEFAULT_FILTERS);
    loadData(DEFAULT_FILTERS);
  }

  async function handleCreatePass(e: FormEvent) {
    e.preventDefault();
    try {
      setError(null);
      setNotice(null);
      await api.createPass({
        client_id: newPass.client_id,
        total_lessons: newPass.total_lessons,
        valid_from: newPass.valid_from,
        valid_until: newPass.valid_until,
        price_amount: Number(newPass.price_amount) || 0,
        paid_amount: Number(newPass.paid_amount) || 0,
        payment_method: newPass.payment_method || null,
        payment_notes: newPass.payment_notes.trim() || null,
      });
      setShowCreate(false);
      setNewPass((prev) => ({
        ...prev,
        price_amount: 0,
        paid_amount: 0,
        payment_method: "",
        payment_notes: "",
      }));
      setNotice("Wystawiono nowy karnet.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się wystawić karnetu");
    }
  }

  async function handleFreezeToggle(passItem: PassItem) {
    try {
      setError(null);
      setNotice(null);
      if (passItem.status === "ACTIVE") {
        await api.freezePass(passItem.id, true, 7);
        setNotice("Karnet został zamrożony (+7 dni ważności).");
      } else {
        await api.freezePass(passItem.id, false, 0);
        setNotice("Karnet został odmrożony.");
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operacja na karnecie nie powiodła się");
    }
  }

  async function handleExtendSubmit(e: FormEvent) {
    e.preventDefault();
    if (!extendPassId || !extendDate) return;
    try {
      setError(null);
      setNotice(null);
      await api.extendPass(extendPassId, extendDate);
      setExtendPassId(null);
      setNotice("Przedłużono ważność karnetu.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się przedłużyć karnetu");
    }
  }

  function openPaymentModal(passItem: PassItem) {
    setExtendPassId(null);
    setPaymentPass(passItem);
    setPayPrice(passItem.price_amount ?? 0);
    setPayPaid(passItem.paid_amount ?? 0);
    setPayAddAmount(0);
    setPayMethod(passItem.payment_method ?? "");
    setPayNotes(passItem.payment_notes ?? "");
  }

  async function handlePaymentSubmit(e: FormEvent) {
    e.preventDefault();
    if (!paymentPass) return;
    try {
      setSavingPayment(true);
      setError(null);
      setNotice(null);
      const payload =
        payAddAmount > 0
          ? {
              price_amount: Number(payPrice) || 0,
              add_payment: Number(payAddAmount),
              payment_method: payMethod || null,
              payment_notes: payNotes.trim() || null,
            }
          : {
              price_amount: Number(payPrice) || 0,
              paid_amount: Number(payPaid) || 0,
              payment_method: payMethod || null,
              payment_notes: payNotes.trim() || null,
            };
      await api.updatePassPayment(paymentPass.id, payload);
      setPaymentPass(null);
      setNotice("Zapisano rozliczenie wpłaty za karnet.");
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Nie udało się zapisać wpłaty"
      );
    } finally {
      setSavingPayment(false);
    }
  }

  return (
    <div className="panel-card">
      <div className="panel-header">
        <div>
          <h2>Karnety, liczniki wejść i wpłaty</h2>
          <p className="muted-text" style={{ margin: "4px 0 0" }}>
            Wystawiaj karnety, sprawdzaj numer telefonu kursanta przy kończących się wejściach oraz kontroluj wpłaty za karnety.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreate((prev) => !prev)}>
          {showCreate ? "Zamknij formularz" : "+ Wystaw karnet"}
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      {showCreate && (
        <form className="inline-modal" onSubmit={handleCreatePass}>
          <h3 style={{ marginTop: 0 }}>Nowy karnet</h3>
          <div className="form-grid">
            <div className="form-field">
              <label>Kursant *</label>
              <select
                className="select"
                value={newPass.client_id}
                onChange={(e) => setNewPass({ ...newPass, client_id: e.target.value })}
                required
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.first_name} {c.last_name} ({c.phone})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Liczba wejść *</label>
              <input
                className="input"
                type="number"
                min={1}
                max={100}
                value={newPass.total_lessons}
                onChange={(e) =>
                  setNewPass({ ...newPass, total_lessons: Number(e.target.value) })
                }
                required
              />
            </div>
            <div className="form-field">
              <label>Ważny od *</label>
              <input
                className="input"
                type="date"
                value={newPass.valid_from}
                onChange={(e) => setNewPass({ ...newPass, valid_from: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label>Ważny do *</label>
              <input
                className="input"
                type="date"
                value={newPass.valid_until}
                onChange={(e) => setNewPass({ ...newPass, valid_until: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label>Cena karnetu (zł)</label>
              <input
                className="input"
                type="number"
                min={0}
                step="0.01"
                value={newPass.price_amount}
                onChange={(e) =>
                  setNewPass({ ...newPass, price_amount: Number(e.target.value) })
                }
              />
            </div>
            <div className="form-field">
              <label>Wpłacono (zł)</label>
              <input
                className="input"
                type="number"
                min={0}
                step="0.01"
                value={newPass.paid_amount}
                onChange={(e) =>
                  setNewPass({ ...newPass, paid_amount: Number(e.target.value) })
                }
              />
            </div>
            <div className="form-field">
              <label>Metoda płatności</label>
              <select
                className="select"
                value={newPass.payment_method}
                onChange={(e) =>
                  setNewPass({ ...newPass, payment_method: e.target.value })
                }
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
              <label>Uwagi do wpłaty</label>
              <input
                className="input"
                type="text"
                placeholder="np. zaliczka, nr paragonu..."
                value={newPass.payment_notes}
                onChange={(e) =>
                  setNewPass({ ...newPass, payment_notes: e.target.value })
                }
              />
            </div>
          </div>
          <div className="actions-row" style={{ marginTop: 12 }}>
            <button className="btn btn-primary" type="submit">
              Wystaw karnet
            </button>
            {newPass.price_amount > 0 && newPass.paid_amount !== newPass.price_amount && (
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                onClick={() =>
                  setNewPass((prev) => ({
                    ...prev,
                    paid_amount: prev.price_amount,
                  }))
                }
              >
                Ustaw jako w pełni opłacony ({formatPLN(newPass.price_amount)})
              </button>
            )}
          </div>
        </form>
      )}

      {extendPassId && (
        <form className="inline-modal" onSubmit={handleExtendSubmit}>
          <h4 style={{ marginTop: 0 }}>Przedłuż ważność karnetu</h4>
          <div className="toolbar">
            <input
              className="input"
              type="date"
              value={extendDate}
              onChange={(e) => setExtendDate(e.target.value)}
              required
            />
            <button className="btn btn-primary btn-sm" type="submit">
              Zapisz nową datę
            </button>
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => setExtendPassId(null)}
            >
              Anuluj
            </button>
          </div>
        </form>
      )}

      {paymentPass && (
        <form className="inline-modal" onSubmit={handlePaymentSubmit}>
          <h4 style={{ marginTop: 0 }}>
            Kontrola wpłaty — {paymentPass.client_name ?? "Kursant"} (karnet {paymentPass.counter})
          </h4>
          {paymentPass.client_phone && (
            <p className="muted-text" style={{ margin: "0 0 12px" }}>
              Telefon do kontaktu:{" "}
              <a href={`tel:${paymentPass.client_phone}`} className="phone-link">
                📞 {paymentPass.client_phone}
              </a>
            </p>
          )}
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
                disabled={payAddAmount > 0}
                onChange={(e) => setPayPaid(Number(e.target.value))}
              />
            </div>
            <div className="form-field">
              <label>Lub dopłać kwotę (+ zł)</label>
              <input
                className="input"
                type="number"
                min={0}
                step="0.01"
                value={payAddAmount}
                onChange={(e) => setPayAddAmount(Number(e.target.value))}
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
              <label>Uwagi do wpłaty</label>
              <input
                className="input"
                type="text"
                placeholder="np. przelew nr..., gotówka recepcja"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
              />
            </div>
          </div>
          <div className="actions-row" style={{ marginTop: 12 }}>
            <button
              className="btn btn-primary btn-sm"
              type="submit"
              disabled={savingPayment}
            >
              {savingPayment ? "Zapisywanie..." : "Zapisz wpłatę"}
            </button>
            {payPrice > 0 && payPaid < payPrice && (
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                onClick={() => {
                  setPayAddAmount(0);
                  setPayPaid(payPrice);
                }}
              >
                Opłać całość ({formatPLN(payPrice)})
              </button>
            )}
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => setPaymentPass(null)}
            >
              Anuluj
            </button>
          </div>
        </form>
      )}

      <div className="sub-form-box" style={{ padding: 14, marginBottom: 16 }}>
        <div className="form-grid" style={{ marginBottom: 10 }}>
          <div className="form-field">
            <label>Kursant / telefon</label>
            <input
              className="input"
              type="text"
              placeholder="Szukaj po imieniu, nazwisku lub telefonie..."
              value={filters.search}
              onChange={(e) => updateFilters({ search: e.target.value })}
            />
          </div>
          <div className="form-field">
            <label>Typ zajęć</label>
            <select
              className="select"
              value={filters.lessonCategory}
              onChange={(e) =>
                updateFilters({
                  lessonCategory: e.target.value as
                    | ""
                    | "INDIVIDUAL"
                    | "GROUP"
                    | "UNSPECIFIED",
                })
              }
            >
              <option value="">Wszystkie typy</option>
              <option value="INDIVIDUAL">Indywidualne</option>
              <option value="GROUP">Grupowe</option>
              <option value="UNSPECIFIED">Nieprzypisany (brak zajęć)</option>
            </select>
          </div>
          <div className="form-field">
            <label>Status karnetu</label>
            <select
              className="select"
              value={filters.status}
              onChange={(e) => updateFilters({ status: e.target.value })}
            >
              <option value="">Wszystkie statusy</option>
              <option value="ACTIVE">Aktywne</option>
              <option value="FROZEN">Zamrożone</option>
              <option value="EXPIRED">Wygasłe</option>
              <option value="FINISHED">Wykorzystane</option>
            </select>
          </div>
          <div className="form-field">
            <label>Status płatności</label>
            <select
              className="select"
              value={filters.paymentStatus}
              onChange={(e) => updateFilters({ paymentStatus: e.target.value })}
            >
              <option value="">Wszystkie płatności</option>
              <option value="UNPAID_OR_PARTIAL">Zaległości (nieopłacone / częściowe)</option>
              <option value="PAID">Opłacone w całości</option>
              <option value="PARTIAL">Opłacone częściowo</option>
              <option value="UNPAID">Nieopłacone</option>
              <option value="NOT_SET">Bez podanej ceny</option>
            </select>
          </div>
        </div>

        <div className="toolbar" style={{ marginBottom: 10, gap: 18 }}>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={filters.lowLessons}
              onChange={(e) => updateFilters({ lowLessons: e.target.checked })}
            />
            <span>Zostały 2 lub mniej wejść</span>
          </label>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={filters.expiringSoon}
              onChange={(e) => updateFilters({ expiringSoon: e.target.checked })}
            />
            <span>Data ważności kończy się za ≤ 7 dni</span>
          </label>
        </div>

        <div className="actions-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => loadData(filters)}
          >
            Odśwież
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={resetFilters}
          >
            Wyczyść filtry
          </button>
          <span className="count-pill">
            Wyników: {passes.length}
          </span>
        </div>
      </div>

      {loading ? (
        <p className="muted-text">Ładowanie karnetów...</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Kursant</th>
                <th>Typ</th>
                <th>Ilość wejść i kontakt</th>
                <th>Pozostało</th>
                <th>Wpłata / Cena</th>
                <th>Okres ważności</th>
                <th>Status</th>
                <th>Akcje</th>
              </tr>
            </thead>
            <tbody>
              {passes.length === 0 ? (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    Brak karnetów spełniających kryteria filtrowania.
                  </td>
                </tr>
              ) : (
                passes.map((p) => {
                  const pct = Math.min(100, Math.round((p.used_lessons / p.total_lessons) * 100));
                  const cat = p.lesson_category ?? "UNSPECIFIED";
                  const pStatus = p.payment_status ?? "NOT_SET";
                  const priceAmt = p.price_amount ?? 0;
                  const paidAmt = p.paid_amount ?? 0;
                  const balanceDue = p.balance_due ?? Math.max(0, priceAmt - paidAmt);

                  return (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.client_name ?? "—"}</strong>
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            cat === "INDIVIDUAL"
                              ? "badge-info"
                              : cat === "GROUP"
                                ? "badge-warning"
                                : "badge-muted"
                          }`}
                        >
                          {PASS_CATEGORY_LABELS[cat] ?? cat}
                        </span>
                      </td>
                      <td>
                        <div className="pass-counter-phone-row">
                          <strong>{p.counter}</strong>
                          {p.client_phone && (
                            <a
                              href={`tel:${p.client_phone}`}
                              className="phone-chip"
                              title={`Zadzwoń do: ${p.client_name ?? "kursanta"}`}
                            >
                              📞 {p.client_phone}
                            </a>
                          )}
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td>
                        <strong>{p.remaining_lessons}</strong>
                      </td>
                      <td>
                        <div>
                          <strong>{formatPLN(paidAmt)}</strong>
                          {priceAmt > 0 && (
                            <span className="muted-text"> / {formatPLN(priceAmt)}</span>
                          )}
                        </div>
                        <div className="payment-meta-row">
                          <span className={statusBadgeClass(pStatus)}>
                            {PAYMENT_STATUS_LABELS[pStatus] ?? pStatus}
                          </span>
                          {p.payment_method && (
                            <span className="sub-text">
                              {PAYMENT_METHOD_LABELS[p.payment_method] ?? p.payment_method}
                            </span>
                          )}
                        </div>
                        {balanceDue > 0 && (
                          <div className="sub-text" style={{ color: "#b91c1c", fontWeight: 600 }}>
                            Do zapłaty: {formatPLN(balanceDue)}
                          </div>
                        )}
                      </td>
                      <td>
                        {formatDate(p.valid_from)} — <strong>{formatDate(p.valid_until)}</strong>
                      </td>
                      <td>
                        <span className={statusBadgeClass(p.status)}>
                          {PASS_STATUS_LABELS[p.status] ?? p.status}
                        </span>
                      </td>
                      <td>
                        <div className="actions-row">
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => openPaymentModal(p)}
                          >
                            💳 Wpłata
                          </button>
                          {(p.status === "ACTIVE" || p.status === "FROZEN") && (
                            <button
                              className="btn btn-warning btn-sm"
                              onClick={() => handleFreezeToggle(p)}
                            >
                              {p.status === "ACTIVE" ? "Zamroź (+7d)" : "Odmroź"}
                            </button>
                          )}
                          {p.status !== "FINISHED" && (
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setPaymentPass(null);
                                setExtendPassId(p.id);
                                setExtendDate(p.valid_until);
                              }}
                            >
                              Przedłuż
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
