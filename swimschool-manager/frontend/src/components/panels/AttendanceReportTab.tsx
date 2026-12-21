import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { AttendanceReportResponse } from "../../types/api";
import { LESSON_TYPE_LABELS } from "../../utils/labels";
import {
  HorizontalBarChart,
  SimpleBarChart,
  StackedDailyChart,
} from "./ReportCharts";
import type { MonthPeriod } from "./reportRates";

interface AttendanceReportTabProps {
  year: number;
  month: number;
  period: MonthPeriod;
}

export function AttendanceReportTab({
  year,
  month,
  period,
}: AttendanceReportTabProps) {
  const requestKey = `${year}-${month}-${period}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    data: AttendanceReportResponse;
  } | null>(null);
  const [errorState, setErrorState] = useState<{
    key: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getAttendanceReport(year, month, period)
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
                : "Nie udało się pobrać raportu obecności.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [year, month, period, requestKey]);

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
        <p className="panel-muted">Ładowanie raportu obecności...</p>
      </div>
    );
  }

  const { summary } = report;

  return (
    <div className="panel-stack">
      <div className="kpi-grid">
        <div className="kpi-box">
          <div className="kpi-label">Frekwencja</div>
          <div className="kpi-value" style={{ color: "#0f7a49" }}>
            {summary.attendance_rate_pct}%
          </div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Obecni (ATTENDED)</div>
          <div className="kpi-value">{summary.attended}</div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Nieobecni (NO_SHOW)</div>
          <div className="kpi-value" style={{ color: "#b45309" }}>
            {summary.no_show}
          </div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Odwołane na czas</div>
          <div className="kpi-value">{summary.cancelled_on_time}</div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Zaplanowane / łącznie</div>
          <div className="kpi-value">
            {summary.booked} / {summary.total_bookings}
          </div>
        </div>
      </div>

      <div className="report-charts-grid">
        <SimpleBarChart
          title="Rozkład obecności w okresie"
          subtitle={report.period_label}
          items={[
            { label: "Obecni", value: summary.attended, color: "#0f7a49" },
            { label: "Nieobecni", value: summary.no_show, color: "#d97706" },
            {
              label: "Odwołane",
              value: summary.cancelled_on_time,
              color: "#64748b",
            },
            { label: "Zaplanowane", value: summary.booked, color: "#087da5" },
          ]}
        />
        <StackedDailyChart
          title="Obecność dzienna (ostatnie dni w okresie)"
          items={report.daily_trend}
        />
      </div>

      {report.by_group.length > 0 && (
        <HorizontalBarChart
          title="Frekwencja według grup i typu zajęć (%)"
          subtitle="Stosunek obecnych do (obecni + nieobecni)"
          items={report.by_group.map((g) => ({
            label: g.group_name,
            subLabel: `${g.attended} obec. / ${g.no_show} nieob.`,
            value: g.attendance_rate_pct,
            maxValue: 100,
            valueLabel: `${g.attendance_rate_pct}%`,
            color:
              g.attendance_rate_pct >= 80
                ? "#0f7a49"
                : g.attendance_rate_pct >= 50
                  ? "#087da5"
                  : "#d97706",
          }))}
        />
      )}

      {/* TABELA: GRUPY */}
      <section className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>Obecność według grup / zajęć ({report.period_label})</h3>
            <p className="panel-muted">
              Zestawienie frekwencji dla zajęć indywidualnych oraz poszczególnych grup pływackich.
            </p>
          </div>
          <span className="count-pill">{report.by_group.length} pozycji</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Grupa / Typ</th>
                <th>Rodzaj</th>
                <th>Zajęć</th>
                <th>Obecni</th>
                <th>Nieobecni</th>
                <th>Odwołane</th>
                <th>Frekwencja</th>
              </tr>
            </thead>
            <tbody>
              {report.by_group.length === 0 ? (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    Brak rezerwacji w wybranym okresie.
                  </td>
                </tr>
              ) : (
                report.by_group.map((g) => (
                  <tr key={g.group_name}>
                    <td>
                      <strong>{g.group_name}</strong>
                    </td>
                    <td>
                      {LESSON_TYPE_LABELS[g.lesson_type] ?? g.lesson_type}
                    </td>
                    <td>{g.sessions_count}</td>
                    <td>
                      <span className="badge badge-success">{g.attended}</span>
                    </td>
                    <td>
                      <span
                        className={`badge ${g.no_show > 0 ? "badge-warning" : "badge-muted"}`}
                      >
                        {g.no_show}
                      </span>
                    </td>
                    <td>{g.cancelled}</td>
                    <td>
                      <strong>{g.attendance_rate_pct}%</strong>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* TABELA: INSTRUKTORZY */}
      <section className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>Obecność według instruktorów</h3>
          </div>
          <span className="count-pill">
            {report.by_instructor.length} instruktorów
          </span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Instruktor</th>
                <th>Zajęć</th>
                <th>Rezerwacji</th>
                <th>Obecni</th>
                <th>Nieobecni</th>
                <th>Zaplanowane</th>
                <th>Frekwencja</th>
              </tr>
            </thead>
            <tbody>
              {report.by_instructor.length === 0 ? (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    Brak zajęć instruktorów w wybranym okresie.
                  </td>
                </tr>
              ) : (
                report.by_instructor.map((inst) => (
                  <tr key={inst.instructor_id}>
                    <td>
                      <strong>{inst.instructor_name}</strong>
                    </td>
                    <td>{inst.sessions_count}</td>
                    <td>{inst.total_bookings}</td>
                    <td>
                      <span className="badge badge-success">
                        {inst.attended}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`badge ${inst.no_show > 0 ? "badge-warning" : "badge-muted"}`}
                      >
                        {inst.no_show}
                      </span>
                    </td>
                    <td>{inst.booked}</td>
                    <td>
                      <strong>{inst.attendance_rate_pct}%</strong>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* TABELA: KURSANCI */}
      <section className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>Obecność kursantów</h3>
            <p className="panel-muted">
              Z numerem telefonu do szybkiego kontaktu w przypadku nieobecności.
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
                <th>Łącznie</th>
                <th>Obecni</th>
                <th>Nieobecni</th>
                <th>Odwołane</th>
                <th>Frekwencja</th>
              </tr>
            </thead>
            <tbody>
              {report.by_client.length === 0 ? (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    Brak danych obecności kursantów w wybranym okresie.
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
                    <td>{c.total_bookings}</td>
                    <td>
                      <span className="badge badge-success">{c.attended}</span>
                    </td>
                    <td>
                      <span
                        className={`badge ${c.no_show > 0 ? "badge-warning" : "badge-muted"}`}
                      >
                        {c.no_show}
                      </span>
                    </td>
                    <td>{c.cancelled}</td>
                    <td>
                      <strong>{c.attendance_rate_pct}%</strong>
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
