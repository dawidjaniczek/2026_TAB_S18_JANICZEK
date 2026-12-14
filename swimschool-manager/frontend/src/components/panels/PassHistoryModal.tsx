import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type {
  ClientItem,
  PassAttendedLessonItem,
  PassItem,
} from "../../types/api";
import { formatEndTime, toLocalTimeHHMM } from "./calendarUtils";

const lessonTypeLabels: Record<string, string> = {
  INDIVIDUAL: "Indywidualne",
  SEMI_INDIVIDUAL: "Półindywidualne",
  GROUP: "Grupowe",
  AQUAAEROBICS: "Aquaaerobik",
  SPECIAL_EVENT: "Wydarzenie specjalne",
};

interface PassHistoryModalProps {
  client: ClientItem;
  pass: PassItem;
  onClose: () => void;
}

export function PassHistoryModal({
  client,
  pass,
  onClose,
}: PassHistoryModalProps) {
  const [lessons, setLessons] = useState<PassAttendedLessonItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    api
      .getPassAttendedLessons(pass.id)
      .then((data) => {
        if (active) {
          setLessons(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Nie udało się pobrać historii odbytych zajęć."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pass.id]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Historia odbytych zajęć z karnetu"
      onClick={onClose}
    >
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="welcome-label">HISTORIA KARNETU</div>
            <h3>
              Odbyte zajęcia indywidualne — {client.first_name}{" "}
              {client.last_name}
            </h3>
            <p className="panel-muted" style={{ marginBottom: 0 }}>
              Karnet (zajęcia indywidualne) • Wykorzystane wejścia:{" "}
              <strong>{pass.counter}</strong> • Ważność:{" "}
              <strong>
                {pass.valid_from} – {pass.valid_until}
              </strong>
            </p>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Zamknij"
          >
            ✕
          </button>
        </div>

        {error && <p className="panel-error">{error}</p>}

        {loading ? (
          <p className="panel-muted">Ładowanie historii odbytych lekcji...</p>
        ) : lessons.length === 0 ? (
          <div className="panel-note">
            Brak zarejestrowanych zaliczonych zajęć (obecności ani nieobecności
            zaliczonych) przypisanych do tego karnetu w historii rezerwacji.
            {pass.used_lessons > 0 && (
              <>
                {" "}
                Licznik karnetu (<strong>{pass.counter}</strong>) obejmuje
                wejścia wprowadzone ręcznie lub wcześniej poza harmonogramem.
              </>
            )}
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lp.</th>
                    <th>Data zajęć</th>
                    <th>Godziny</th>
                    <th>Instruktor</th>
                    <th>Rodzaj</th>
                    <th>Obiekt</th>
                    <th>Adnotacja</th>
                  </tr>
                </thead>
                <tbody>
                  {lessons.map((lesson, idx) => {
                    const dt = new Date(lesson.start_time);
                    const isNoShow = lesson.status === "NO_SHOW";
                    return (
                      <tr key={lesson.booking_id}>
                        <td>
                          <strong>#{idx + 1}</strong>
                        </td>
                        <td>
                          <strong>{dt.toLocaleDateString("pl-PL")}</strong>
                        </td>
                        <td>
                          {toLocalTimeHHMM(dt)} –{" "}
                          {formatEndTime(dt, lesson.duration_minutes)}
                        </td>
                        <td>
                          <strong>{lesson.instructor_name}</strong>
                        </td>
                        <td>
                          <span className="status-badge badge-info">
                            {lessonTypeLabels[lesson.lesson_type] ??
                              lesson.lesson_type}
                          </span>
                        </td>
                        <td>{lesson.facility_name}</td>
                        <td>
                          {isNoShow ? (
                            <span className="status-badge badge-warn">
                              Nieobecny — lekcja zaliczona
                            </span>
                          ) : (
                            <span className="status-badge badge-active">
                              Obecny
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {pass.used_lessons > lessons.length && (
              <p className="sub-text" style={{ marginTop: 12 }}>
                Uwaga: w karnecie oznaczono łącznie {pass.used_lessons} wejść, z
                czego {lessons.length} posiada pełny wpis obecności w
                harmonogramie.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
