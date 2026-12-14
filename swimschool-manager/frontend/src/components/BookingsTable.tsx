import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { BookingItem } from "../types/api";
import {
  BOOKING_STATUS_LABELS,
  formatDateTime,
  LESSON_TYPE_LABELS,
  statusBadgeClass,
} from "../utils/labels";

export function BookingsTable() {
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadBookings() {
    try {
      setLoading(true);
      setError(null);
      const data = await api.getBookings();
      setBookings(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Błąd pobierania danych");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBookings();
  }, []);

  async function handleAttend(bookingId: string) {
    try {
      await api.markAttended(bookingId);
      await loadBookings();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Nie udało się zapisać obecności");
    }
  }

  if (loading) return <p className="muted-text">Ładowanie rezerwacji...</p>;
  if (error) return <p className="error-banner">{error}</p>;

  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Kursant</th>
            <th>Termin</th>
            <th>Rodzaj zajęć</th>
            <th>Karnet</th>
            <th>Status</th>
            <th>Akcja</th>
          </tr>
        </thead>
        <tbody>
          {bookings.map((b) => (
            <tr key={b.id}>
              <td><strong>{b.client_name}</strong></td>
              <td>{formatDateTime(b.start_time)}</td>
              <td>{LESSON_TYPE_LABELS[b.lesson_type] ?? b.lesson_type}</td>
              <td>{b.pass_counter}</td>
              <td>
                <span className={statusBadgeClass(b.status)}>
                  {BOOKING_STATUS_LABELS[b.status] ?? b.status}
                </span>
              </td>
              <td>
                {(b.status === "BOOKED" || b.status === "RESCHEDULED") && (
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => handleAttend(b.id)}
                  >
                    Potwierdź obecność
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
