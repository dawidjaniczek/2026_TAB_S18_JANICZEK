import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type {
  BookingStatus,
  ClientItem,
  FacilityItem,
  InstructorItem,
  SessionItem,
} from "../../types/api";
import {
  CALENDAR_SLOTS_15,
  formatEndTime,
  toLocalDateKey,
  toLocalTimeHHMM,
} from "./calendarUtils";

const bookingStatusLabels: Record<string, string> = {
  BOOKED: "Oczekuje",
  ATTENDED: "Obecny",
  NO_SHOW: "Nieobecny (zaliczona)",
  CANCELLED_ON_TIME: "Odwołane na czas",
  RESCHEDULED: "Przeniesione",
};

const lessonTypeLabels: Record<string, string> = {
  INDIVIDUAL: "Indywidualne",
  SEMI_INDIVIDUAL: "Półindywidualne",
  GROUP: "Grupowe",
  AQUAAEROBICS: "Aquaaerobik",
  SPECIAL_EVENT: "Wydarzenie specjalne",
};

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

interface SessionTileModalProps {
  session: SessionItem;
  allSessions: SessionItem[];
  instructors: InstructorItem[];
  facilities: FacilityItem[];
  clients: ClientItem[];
  canManage: boolean;
  lockInstructor?: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}

export function SessionTileModal({
  session,
  allSessions,
  instructors,
  facilities,
  clients,
  canManage,
  lockInstructor = false,
  onClose,
  onChanged,
}: SessionTileModalProps) {
  const startDate = new Date(session.start_time);
  const [newDate, setNewDate] = useState(() => toLocalDateKey(startDate));
  const [newTime, setNewTime] = useState(() => toLocalTimeHHMM(startDate));
  const [newInstructorId, setNewInstructorId] = useState(session.instructor_id);
  const [newFacilityId, setNewFacilityId] = useState(session.facility_id);
  const [newDuration, setNewDuration] = useState(session.duration_minutes);

  const [assignClientId, setAssignClientId] = useState(
    () =>
      clients.find(
        (c) => !session.bookings.some((b) => b.client_id === c.id)
      )?.id ?? ""
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function isSlotOccupied(slotStartMin: number, durationMin: number): boolean {
    const slotEndMin = slotStartMin + durationMin;
    return allSessions.some((other) => {
      if (other.id === session.id) return false;
      if (other.is_cancelled) return false;
      if (other.instructor_id !== newInstructorId) return false;
      const otherDate = new Date(other.start_time);
      if (toLocalDateKey(otherDate) !== newDate) return false;
      const otherStartMin =
        otherDate.getHours() * 60 + otherDate.getMinutes();
      const otherEndMin = otherStartMin + other.duration_minutes;
      return otherStartMin < slotEndMin && otherEndMin > slotStartMin;
    });
  }

  async function handleAttendance(bookingId: string, status: BookingStatus) {
    try {
      setBusy(true);
      setError(null);
      setSuccess(null);
      await api.updateBookingStatus(bookingId, status);
      setSuccess(
        `Zaktualizowano obecność: ${bookingStatusLabels[status] ?? status}.`
      );
      await onChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się zaktualizować obecności."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignClient() {
    const available = clients.filter(
      (c) => !session.bookings.some((b) => b.client_id === c.id)
    );
    const chosenId =
      available.some((c) => c.id === assignClientId)
        ? assignClientId
        : available[0]?.id;
    if (!chosenId) return;

    try {
      setBusy(true);
      setError(null);
      setSuccess(null);
      let activePassId: string | null = null;
      if (session.type === "INDIVIDUAL") {
        const passes = await api.getClientPasses(chosenId);
        const activePass = passes.find(
          (p) => p.status === "ACTIVE" && p.used_lessons < p.total_lessons
        );
        activePassId = activePass?.id ?? null;
      }
      await api.createBooking({
        client_id: chosenId,
        lesson_session_id: session.id,
        pass_id: activePassId,
      });
      setAssignClientId("");
      setSuccess("Dodano uczestnika na zajęcia.");
      await onChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się przypisać uczestnika."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveParticipant(bookingId: string, clientName: string) {
    if (
      !window.confirm(
        `Czy na pewno chcesz usunąć uczestnika ${clientName} z tych zajęć?`
      )
    ) {
      return;
    }
    try {
      setBusy(true);
      setError(null);
      setSuccess(null);
      await api.deleteBooking(bookingId);
      setSuccess(`Usunięto uczestnika ${clientName} z zajęć.`);
      await onChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się usunąć uczestnika z zajęć."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelToggle() {
    const cancelling = !session.is_cancelled;
    if (
      cancelling &&
      !window.confirm("Czy na pewno chcesz odwołać te zajęcia?")
    ) {
      return;
    }

    try {
      setBusy(true);
      setError(null);
      setSuccess(null);
      await api.cancelSession(session.id, cancelling);
      setSuccess(
        cancelling
          ? "Zajęcia zostały odwołane."
          : "Zajęcia zostały przywrócone."
      );
      await onChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się zmienić statusu zajęć."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleReschedule(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!newDate || !newTime) {
      setError("Wybierz nową datę i godzinę.");
      return;
    }
    try {
      setBusy(true);
      setError(null);
      setSuccess(null);
      await api.rescheduleSession(session.id, {
        start_time: `${newDate}T${newTime}:00`,
        duration_minutes: newDuration,
        instructor_id: newInstructorId,
        facility_id: newFacilityId,
      });
      setSuccess(`Przeniesiono zajęcia na ${newDate} o godz. ${newTime}.`);
      await onChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się przenieść zajęć."
      );
    } finally {
      setBusy(false);
    }
  }

  const availableClientsToAdd = clients.filter(
    (c) => !session.bookings.some((b) => b.client_id === c.id)
  );
  const effectiveAssignId = availableClientsToAdd.some(
    (c) => c.id === assignClientId
  )
    ? assignClientId
    : (availableClientsToAdd[0]?.id ?? "");

  const selectedTimeMin = timeToMinutes(newTime);
  const selectedCustomOccupied = isSlotOccupied(selectedTimeMin, newDuration);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Szczegóły zajęć"
      onClick={onClose}
    >
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="welcome-label">
              {lessonTypeLabels[session.type] ?? session.type}
              {session.group_name ? ` • ${session.group_name}` : ""}
            </div>
            <h3>
              {startDate.toLocaleDateString("pl-PL", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
            </h3>
            <p className="panel-muted" style={{ marginBottom: 0 }}>
              <strong>
                {toLocalTimeHHMM(startDate)} –{" "}
                {formatEndTime(startDate, session.duration_minutes)}
              </strong>{" "}
              ({session.duration_minutes} min) • {session.instructor_name} •{" "}
              {session.facility_name}
            </p>
          </div>
          <div className="header-actions">
            <span
              className={`status-badge ${
                session.is_cancelled ? "badge-danger" : "badge-active"
              }`}
            >
              {session.is_cancelled ? "Odwołane" : "Zaplanowane"}
            </span>
            <button
              type="button"
              className="modal-close-btn"
              onClick={onClose}
              aria-label="Zamknij"
            >
              ✕
            </button>
          </div>
        </div>

        {error && <p className="panel-error">{error}</p>}
        {success && <p className="panel-success">{success}</p>}

        {/* SEKCJA 1: UCZESTNICY, NR LEKCJI, OBECNOŚĆ I USUWANIE */}
        <section className="modal-section">
          <h4>
            Uczestnicy ({session.bookings.length}), nr lekcji i obecność
          </h4>

          {session.bookings.length === 0 ? (
            <p className="panel-muted">
              Do tych zajęć nie przypisano jeszcze żadnego uczestnika.
            </p>
          ) : (
            <div className="drawer-list">
              {session.bookings.map((b) => {
                const isIndividualSession = session.type === "INDIVIDUAL";
                const hasPass =
                  isIndividualSession &&
                  b.pass_used_lessons != null &&
                  b.pass_total_lessons != null;
                const currentLessonNumber = hasPass
                  ? (b.lesson_number ??
                    (b.status === "ATTENDED" || b.status === "NO_SHOW"
                      ? b.pass_used_lessons!
                      : b.pass_used_lessons! + 1))
                  : null;

                return (
                  <div key={b.id} className="drawer-item-card">
                    <div className="drawer-item-head">
                      <div>
                        <div className="pass-counter-phone-row">
                          <strong>{b.client_name}</strong>
                          {b.client_phone && (
                            <a
                              href={`tel:${b.client_phone}`}
                              className="phone-chip"
                            >
                              📞 {b.client_phone}
                            </a>
                          )}
                        </div>
                        <div className="lesson-number-box">
                          {!isIndividualSession ? (
                            <span className="sub-text">
                              Zajęcia grupowe (rozliczane oddzielnie — poza
                              karnetem indywidualnym)
                            </span>
                          ) : hasPass ? (
                            <>
                              <span className="lesson-number-pill">
                                Lekcja nr {currentLessonNumber} z{" "}
                                {b.pass_total_lessons}
                              </span>
                              <span className="sub-text">
                                Wykorzystano w karnecie: {b.pass_counter}
                                {b.pass_valid_until
                                  ? ` • ważny do ${b.pass_valid_until}`
                                  : ""}
                              </span>
                            </>
                          ) : (
                            <span className="sub-text">
                              Brak podpiętego karnetu (wejście pojedyncze)
                            </span>
                          )}
                        </div>
                      </div>
                      <span
                        className={`status-badge ${
                          b.status === "ATTENDED"
                            ? "badge-active"
                            : b.status === "NO_SHOW" ||
                                b.status === "CANCELLED_ON_TIME"
                              ? "badge-danger"
                              : "badge-info"
                        }`}
                      >
                        {bookingStatusLabels[b.status] ?? b.status}
                      </span>
                    </div>

                    {canManage && (
                      <div className="action-row">
                        {!session.is_cancelled && (
                          <>
                            <button
                              type="button"
                              className={
                                b.status === "ATTENDED"
                                  ? "primary-action small-btn"
                                  : "secondary-action"
                              }
                              disabled={busy || b.status === "ATTENDED"}
                              onClick={() => handleAttendance(b.id, "ATTENDED")}
                            >
                              ✓ Obecny
                            </button>
                            <button
                              type="button"
                              className={
                                b.status === "NO_SHOW"
                                  ? "warn-action"
                                  : "secondary-action"
                              }
                              disabled={busy || b.status === "NO_SHOW"}
                              onClick={() => handleAttendance(b.id, "NO_SHOW")}
                            >
                              ✕ Nieobecny (zaliczona)
                            </button>
                            <button
                              type="button"
                              className="secondary-action"
                              disabled={
                                busy || b.status === "CANCELLED_ON_TIME"
                              }
                              onClick={() =>
                                handleAttendance(b.id, "CANCELLED_ON_TIME")
                              }
                            >
                              ⊘ Odwołane na czas
                            </button>
                            {b.status !== "BOOKED" && (
                              <button
                                type="button"
                                className="secondary-action"
                                disabled={busy}
                                onClick={() => handleAttendance(b.id, "BOOKED")}
                              >
                                ↺ Cofnij na Oczekuje
                              </button>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          className="danger-action"
                          disabled={busy}
                          onClick={() =>
                            handleRemoveParticipant(b.id, b.client_name)
                          }
                        >
                          Usuń z zajęć
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {canManage &&
            !session.is_cancelled &&
            availableClientsToAdd.length > 0 &&
            (session.type !== "INDIVIDUAL" ||
              session.bookings.length === 0) && (
              <div className="assign-inline-row">
                <select
                  className="inline-select"
                  value={effectiveAssignId}
                  onChange={(e) => setAssignClientId(e.target.value)}
                >
                  {availableClientsToAdd.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.first_name} {c.last_name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="secondary-action"
                  disabled={busy}
                  onClick={handleAssignClient}
                >
                  + Dodaj uczestnika
                </button>
              </div>
            )}
        </section>

        {/* SEKCJA 2: PRZENIESIENIE NA INNY WOLNY TERMIN */}
        {canManage && (
          <section className="modal-section">
            <h4>Przenieś zajęcia na inny wolny termin</h4>
            <form className="panel-form" onSubmit={handleReschedule}>
              <div className="compact-form-grid">
                <label className="form-field">
                  <span>Nowa data</span>
                  <input
                    type="date"
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    required
                  />
                </label>

                <label className="form-field">
                  <span>Godzina rozpoczęcia</span>
                  <input
                    type="time"
                    min="15:30"
                    max="19:59"
                    step={900}
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    required
                  />
                </label>

                <label className="form-field">
                  <span>Czas (min)</span>
                  <input
                    type="number"
                    min={15}
                    max={180}
                    step={15}
                    value={newDuration}
                    onChange={(e) => setNewDuration(Number(e.target.value))}
                    required
                  />
                </label>

                <label className="form-field">
                  <span>Instruktor</span>
                  <select
                    value={lockInstructor ? session.instructor_id : newInstructorId}
                    disabled={lockInstructor}
                    onChange={(e) => setNewInstructorId(e.target.value)}
                  >
                    {instructors.map((inst) => (
                      <option key={inst.id} value={inst.id}>
                        {inst.first_name} {inst.last_name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="form-field">
                  <span>Obiekt</span>
                  <select
                    value={newFacilityId}
                    onChange={(e) => setNewFacilityId(e.target.value)}
                  >
                    {facilities.map((fac) => (
                      <option key={fac.id} value={fac.id}>
                        {fac.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <div className="sub-text" style={{ marginBottom: 8 }}>
                  Godziny co 15 min w dniu <strong>{newDate}</strong> (zajęte
                  są zablokowane):
                </div>
                <div className="slot-picker-grid">
                  {CALENDAR_SLOTS_15.map((slot) => {
                    const occupied = isSlotOccupied(slot.startMin, newDuration);
                    const isSelected = newTime === slot.start;
                    return (
                      <button
                        key={slot.start}
                        type="button"
                        disabled={occupied}
                        className={`slot-chip ${
                          occupied
                            ? "occupied"
                            : isSelected
                              ? "selected"
                              : ""
                        }`}
                        onClick={() => setNewTime(slot.start)}
                      >
                        {slot.start}
                      </button>
                    );
                  })}
                </div>
              </div>

              {selectedCustomOccupied && (
                <p className="panel-error" style={{ margin: 0 }}>
                  Uwaga: wybrane okno czasowe koliduje z innymi zajęciami tego
                  instruktora.
                </p>
              )}

              <div className="modal-footer-actions">
                <button
                  type="submit"
                  className="primary-action small-btn"
                  disabled={busy || selectedCustomOccupied}
                >
                  {busy ? "Zapisywanie..." : "Przenieś na wybrany termin"}
                </button>

                <button
                  type="button"
                  className={
                    session.is_cancelled ? "secondary-action" : "danger-action"
                  }
                  disabled={busy}
                  onClick={handleCancelToggle}
                >
                  {session.is_cancelled
                    ? "Przywróć zajęcia"
                    : "Odwołaj zajęcia"}
                </button>
              </div>
            </form>
          </section>
        )}
      </div>
    </div>
  );
}
