import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type { BookingItem, ClientItem, PassItem, SessionItem } from "../../types/api";
import {
  BOOKING_STATUS_LABELS,
  formatDateTime,
  LESSON_TYPE_LABELS,
  statusBadgeClass,
} from "../../utils/labels";
import { SchedulePanel } from "../panels/SchedulePanel";

export function ReceptionBookingsModule() {
  const [viewMode, setViewMode] = useState<"calendar" | "list">("calendar");

  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [clientPasses, setClientPasses] = useState<PassItem[]>([]);

  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [selectedPassId, setSelectedPassId] = useState("");

  const [rescheduleBookingId, setRescheduleBookingId] = useState<string | null>(null);
  const [rescheduleSessionId, setRescheduleSessionId] = useState("");

  async function loadAll(filterStatus = statusFilter) {
    try {
      setLoading(true);
      setError(null);
      const [bookingsData, clientsData, sessionsData] = await Promise.all([
        api.getBookings({ status: filterStatus || undefined }),
        api.getClients({ status: "ACTIVE" }),
        api.getSessions(),
      ]);
      setBookings(bookingsData);
      setClients(clientsData);
      const activeSessions = sessionsData.filter((s) => !s.is_cancelled);
      setSessions(activeSessions);

      if (clientsData.length > 0 && !selectedClientId) {
        setSelectedClientId(clientsData[0].id);
      }
      if (activeSessions.length > 0 && !selectedSessionId) {
        setSelectedSessionId(activeSessions[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Błąd pobierania rezerwacji");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll("");
  }, []);

  useEffect(() => {
    if (!selectedClientId) {
      setClientPasses([]);
      setSelectedPassId("");
      return;
    }
    api
      .getClientPasses(selectedClientId)
      .then((passes) => {
        const active = passes.filter((p) => p.status === "ACTIVE" && p.remaining_lessons > 0);
        setClientPasses(active);
        setSelectedPassId(active[0]?.id ?? "");
      })
      .catch(() => {
        setClientPasses([]);
        setSelectedPassId("");
      });
  }, [selectedClientId]);

  async function handleCreateBooking(e: FormEvent) {
    e.preventDefault();
    try {
      setError(null);
      setNotice(null);
      await api.createBooking({
        client_id: selectedClientId,
        lesson_session_id: selectedSessionId,
        pass_id: selectedPassId || null,
      });
      setShowCreate(false);
      setNotice("Utworzono nową rezerwację.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się utworzyć rezerwacji");
    }
  }

  async function runBookingAction(fn: () => Promise<unknown>, successMsg: string) {
    try {
      setError(null);
      setNotice(null);
      await fn();
      setNotice(successMsg);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operacja nie powiodła się");
    }
  }

  async function handleRescheduleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!rescheduleBookingId || !rescheduleSessionId) return;
    await runBookingAction(
      () => api.rescheduleBooking(rescheduleBookingId, rescheduleSessionId),
      "Przełożono rezerwację na nowy termin."
    );
    setRescheduleBookingId(null);
  }

  return (
    <div>
      <div className="module-nav" style={{ marginBottom: 18 }}>
        <button
          type="button"
          className={`nav-pill ${viewMode === "calendar" ? "active" : ""}`}
          onClick={() => setViewMode("calendar")}
        >
          ◷ Siatka kalendarzowa (zajęcia i zapisy)
        </button>
        <button
          type="button"
          className={`nav-pill ${viewMode === "list" ? "active" : ""}`}
          onClick={() => {
            setViewMode("list");
            loadAll(statusFilter);
          }}
        >
          ▤ Lista rezerwacji i szybki zapis
        </button>
      </div>

      {viewMode === "calendar" ? (
        <SchedulePanel canCreate />
      ) : (
        <div className="panel-card">
          <div className="panel-header">
            <div>
              <h2>Rezerwacje i obecności</h2>
              <p className="muted-text" style={{ margin: "4px 0 0" }}>
                Zapisuj kursantów na zajęcia, rozliczaj obecność, przekładaj lub odwołuj rezerwacje.
              </p>
            </div>
            <button className="btn btn-primary" onClick={() => setShowCreate((prev) => !prev)}>
              {showCreate ? "Zamknij formularz" : "+ Nowa rezerwacja"}
            </button>
          </div>

          {error && <div className="error-banner">{error}</div>}
          {notice && <div className="success-banner">{notice}</div>}

          {showCreate && (
            <form className="inline-modal" onSubmit={handleCreateBooking}>
              <h3 style={{ marginTop: 0 }}>Utwórz rezerwację</h3>
              <div className="form-grid">
                <div className="form-field">
                  <label>Kursant *</label>
                  <select
                    className="select"
                    value={selectedClientId}
                    onChange={(e) => setSelectedClientId(e.target.value)}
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
                  <label>Termin zajęć *</label>
                  <select
                    className="select"
                    value={selectedSessionId}
                    onChange={(e) => setSelectedSessionId(e.target.value)}
                    required
                  >
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {formatDateTime(s.start_time)} • {LESSON_TYPE_LABELS[s.type] ?? s.type} •{" "}
                        {s.facility_name} ({s.instructor_name})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>Karnet do rozliczenia</label>
                  <select
                    className="select"
                    value={selectedPassId}
                    onChange={(e) => setSelectedPassId(e.target.value)}
                  >
                    <option value="">Bez karnetu (pojedyncze wejście)</option>
                    {clientPasses.map((p) => (
                      <option key={p.id} value={p.id}>
                        Karnet {p.counter} (ważny do {p.valid_until})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button className="btn btn-primary" type="submit">
                Zapisz rezerwację
              </button>
            </form>
          )}

          {rescheduleBookingId && (
            <form className="inline-modal" onSubmit={handleRescheduleSubmit}>
              <h4 style={{ marginTop: 0 }}>Przełóż rezerwację na inny termin</h4>
              <div className="toolbar">
                <select
                  className="select"
                  style={{ minWidth: 320 }}
                  value={rescheduleSessionId}
                  onChange={(e) => setRescheduleSessionId(e.target.value)}
                  required
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatDateTime(s.start_time)} • {LESSON_TYPE_LABELS[s.type] ?? s.type} •{" "}
                      {s.facility_name}
                    </option>
                  ))}
                </select>
                <button className="btn btn-primary btn-sm" type="submit">
                  Zatwierdź nowy termin
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  type="button"
                  onClick={() => setRescheduleBookingId(null)}
                >
                  Anuluj
                </button>
              </div>
            </form>
          )}

          <div className="toolbar">
            <select
              className="select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                loadAll(e.target.value);
              }}
            >
              <option value="">Wszystkie statusy</option>
              <option value="BOOKED">Zarezerwowane</option>
              <option value="RESCHEDULED">Przełożone</option>
              <option value="ATTENDED">Obecność potwierdzona</option>
              <option value="NO_SHOW">Nieobecności</option>
              <option value="CANCELLED_ON_TIME">Odwołane na czas</option>
            </select>
            <button className="btn btn-secondary" onClick={() => loadAll(statusFilter)}>
              Odśwież
            </button>
          </div>

          {loading ? (
            <p className="muted-text">Ładowanie rezerwacji...</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Kursant</th>
                    <th>Termin zajęć</th>
                    <th>Zajęcia / Obiekt</th>
                    <th>Instruktor</th>
                    <th>Karnet</th>
                    <th>Status</th>
                    <th>Akcje</th>
                  </tr>
                </thead>
                <tbody>
                  {bookings.map((b) => {
                    const isActive = b.status === "BOOKED" || b.status === "RESCHEDULED";
                    return (
                      <tr key={b.id}>
                        <td>
                          <strong>{b.client_name}</strong>
                        </td>
                        <td>{formatDateTime(b.start_time)}</td>
                        <td>
                          <div>{LESSON_TYPE_LABELS[b.lesson_type] ?? b.lesson_type}</div>
                          <div className="muted-text" style={{ fontSize: 12 }}>
                            {b.facility_name ?? "—"}
                            {b.group_name ? ` • ${b.group_name}` : ""}
                          </div>
                        </td>
                        <td>{b.instructor_name ?? "—"}</td>
                        <td>
                          <strong>{b.pass_counter}</strong>
                          {b.client_phone && (
                            <div className="sub-text">
                              <a href={`tel:${b.client_phone}`} className="phone-link">
                                📞 {b.client_phone}
                              </a>
                            </div>
                          )}
                        </td>
                        <td>
                          <span className={statusBadgeClass(b.status)}>
                            {BOOKING_STATUS_LABELS[b.status] ?? b.status}
                          </span>
                        </td>
                        <td>
                          {isActive && (
                            <div className="actions-row">
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={() =>
                                  runBookingAction(
                                    () => api.markAttended(b.id),
                                    "Potwierdzono obecność i rozliczono karnet."
                                  )
                                }
                              >
                                Obecny
                              </button>
                              <button
                                className="btn btn-warning btn-sm"
                                onClick={() =>
                                  runBookingAction(
                                    () => api.markNoShow(b.id),
                                    "Oznaczono nieobecność."
                                  )
                                }
                              >
                                Nieobecny
                              </button>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setRescheduleBookingId(b.id);
                                  setRescheduleSessionId(
                                    sessions.find((s) => s.id !== b.lesson_session_id)?.id ??
                                      sessions[0]?.id ??
                                      ""
                                  );
                                }}
                              >
                                Przełóż
                              </button>
                              <button
                                className="btn btn-danger btn-sm"
                                onClick={() =>
                                  runBookingAction(
                                    () => api.cancelBooking(b.id),
                                    "Odwołano rezerwację."
                                  )
                                }
                              >
                                Odwołaj
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
