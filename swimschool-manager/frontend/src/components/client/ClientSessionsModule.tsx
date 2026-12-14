import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type { ClientBookingItem, PassItem, SessionItem } from "../../types/api";
import {
  BOOKING_STATUS_LABELS,
  formatDateTime,
  LESSON_TYPE_LABELS,
  statusBadgeClass,
} from "../../utils/labels";

export function ClientSessionsModule() {
  const [bookings, setBookings] = useState<ClientBookingItem[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [activePasses, setActivePasses] = useState<PassItem[]>([]);
  const [selectedPassId, setSelectedPassId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [rescheduleSessionId, setRescheduleSessionId] = useState("");

  async function loadData() {
    try {
      setLoading(true);
      setError(null);
      const [bookingsData, sessionsData, passesData] = await Promise.all([
        api.getMyBookings(),
        api.getClientAvailableSessions(),
        api.getMyPasses(),
      ]);
      setBookings(bookingsData);
      setSessions(sessionsData);
      const usablePasses = passesData.filter(
        (p) => p.status === "ACTIVE" && p.remaining_lessons > 0
      );
      setActivePasses(usablePasses);
      if (usablePasses.length > 0 && !selectedPassId) {
        setSelectedPassId(usablePasses[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się pobrać zajęć");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleBook(sessionId: string) {
    try {
      setError(null);
      setNotice(null);
      await api.createMyBooking(sessionId, selectedPassId || null);
      setNotice("Zapisano na wybrane zajęcia.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się zapisać na zajęcia");
    }
  }

  async function handleCancel(bookingId: string) {
    try {
      setError(null);
      setNotice(null);
      await api.cancelMyBooking(bookingId);
      setNotice("Odwołano rezerwację.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się odwołać rezerwacji");
    }
  }

  async function handleReschedule(e: FormEvent) {
    e.preventDefault();
    if (!rescheduleId || !rescheduleSessionId) return;
    try {
      setError(null);
      setNotice(null);
      await api.rescheduleMyBooking(rescheduleId, rescheduleSessionId);
      setRescheduleId(null);
      setNotice("Przełożono zajęcia na nowy termin.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się przełożyć zajęć");
    }
  }

  if (loading) return <p className="muted-text">Ładowanie harmonogramu i rezerwacji...</p>;

  return (
    <div>
      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      <div className="panel-card">
        <div className="panel-header">
          <div>
            <h2>Moje rezerwacje</h2>
            <p className="muted-text" style={{ margin: "4px 0 0" }}>
              Twoje zapisane oraz zrealizowane zajęcia pływackie.
            </p>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={loadData}>
            Odśwież
          </button>
        </div>

        {rescheduleId && (
          <form className="inline-modal" onSubmit={handleReschedule}>
            <h4 style={{ marginTop: 0 }}>Wybierz nowy termin zajęć</h4>
            <div className="toolbar">
              <select
                className="select"
                style={{ minWidth: 320 }}
                value={rescheduleSessionId}
                onChange={(e) => setRescheduleSessionId(e.target.value)}
                required
              >
                {sessions
                  .filter((s) => !s.already_booked)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatDateTime(s.start_time)} • {LESSON_TYPE_LABELS[s.type] ?? s.type} •{" "}
                      {s.facility_name}
                    </option>
                  ))}
              </select>
              <button className="btn btn-primary btn-sm" type="submit">
                Zatwierdź zmianę
              </button>
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                onClick={() => setRescheduleId(null)}
              >
                Anuluj
              </button>
            </div>
          </form>
        )}

        {bookings.length === 0 ? (
          <p className="muted-text">Nie masz jeszcze żadnych rezerwacji.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Termin</th>
                  <th>Zajęcia</th>
                  <th>Obiekt</th>
                  <th>Instruktor</th>
                  <th>Karnet</th>
                  <th>Status</th>
                  <th>Akcje</th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((b) => {
                  const canManage = b.status === "BOOKED" || b.status === "RESCHEDULED";
                  return (
                    <tr key={b.id}>
                      <td>
                        <strong>{formatDateTime(b.start_time)}</strong>
                        <div className="muted-text" style={{ fontSize: 12 }}>
                          {b.duration_minutes} min
                        </div>
                      </td>
                      <td>
                        <div>{LESSON_TYPE_LABELS[b.lesson_type] ?? b.lesson_type}</div>
                        {b.group_name && (
                          <div className="muted-text" style={{ fontSize: 12 }}>
                            {b.group_name}
                          </div>
                        )}
                      </td>
                      <td>
                        <div>{b.facility_name}</div>
                        <div className="muted-text" style={{ fontSize: 12 }}>
                          {b.facility_address ?? ""}
                        </div>
                      </td>
                      <td>{b.instructor_name}</td>
                      <td>{b.pass_counter}</td>
                      <td>
                        <span className={statusBadgeClass(b.status)}>
                          {BOOKING_STATUS_LABELS[b.status] ?? b.status}
                        </span>
                      </td>
                      <td>
                        {canManage && (
                          <div className="actions-row">
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                const firstAvail = sessions.find((s) => !s.already_booked);
                                setRescheduleId(b.id);
                                setRescheduleSessionId(firstAvail?.id ?? "");
                              }}
                            >
                              Przełóż
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              onClick={() => handleCancel(b.id)}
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

      <div className="panel-card">
        <div className="panel-header">
          <div>
            <h3>Dostępne terminy zajęć</h3>
            <p className="muted-text" style={{ margin: "4px 0 0" }}>
              Wybierz karnet (jeśli posiadasz aktywny) i zapisz się na wybrane zajęcia.
            </p>
          </div>
          <div className="form-field" style={{ minWidth: 260 }}>
            <label>Karnet używany przy zapisie</label>
            <select
              className="select"
              value={selectedPassId}
              onChange={(e) => setSelectedPassId(e.target.value)}
            >
              <option value="">Bez przypisanego karnetu</option>
              {activePasses.map((p) => (
                <option key={p.id} value={p.id}>
                  Karnet {p.counter} (do {p.valid_until})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Termin</th>
                <th>Rodzaj / Grupa</th>
                <th>Obiekt</th>
                <th>Instruktor</th>
                <th>Zapisanych</th>
                <th>Akcja</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td>
                    <strong>{formatDateTime(s.start_time)}</strong>
                    <div className="muted-text" style={{ fontSize: 12 }}>
                      {s.duration_minutes} min
                    </div>
                  </td>
                  <td>
                    <div>{LESSON_TYPE_LABELS[s.type] ?? s.type}</div>
                    {s.group_name && (
                      <div className="muted-text" style={{ fontSize: 12 }}>
                        {s.group_name}
                      </div>
                    )}
                  </td>
                  <td>{s.facility_name}</td>
                  <td>{s.instructor_name}</td>
                  <td>{s.booked_count ?? 0}</td>
                  <td>
                    {s.already_booked ? (
                      <span className="badge badge-info">Już zapisany</span>
                    ) : (
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => handleBook(s.id)}
                      >
                        Zapisz się
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
