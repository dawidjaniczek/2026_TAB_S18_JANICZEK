import { Fragment, useEffect, useMemo, useState } from "react";
import { api } from "../../api/client";
import type {
  ClientItem,
  FacilityItem,
  GroupItem,
  InstructorItem,
  ReportSection,
  SessionItem,
} from "../../types/api";
import { AttendanceReportTab } from "./AttendanceReportTab";
import { PaymentsReportTab } from "./PaymentsReportTab";
import { HorizontalBarChart } from "./ReportCharts";
import { formatEndTime, toLocalTimeHHMM } from "./calendarUtils";
import {
  GROUP_RATE_ROWS,
  INDIVIDUAL_LESSON_RATE,
  POLISH_MONTHS,
  formatPLN,
  formatPeriodRange,
  getGroupModuleRate,
  isDateInPeriod,
  resolveFacilityTier,
  type FacilityTier,
  type MonthPeriod,
} from "./reportRates";

interface ReportData {
  clients: ClientItem[];
  groups: GroupItem[];
  sessions: SessionItem[];
  instructors: InstructorItem[];
  facilities: FacilityItem[];
}

interface GroupModuleReport {
  session: SessionItem;
  attendedCount: number;
  noShowCount: number;
  bookedCount: number;
  totalBookings: number;
  effectiveCountForPay: number;
  tier: FacilityTier;
  earnings: number;
}

interface InstructorReportRow {
  instructor: InstructorItem;
  leadsGroupClasses: boolean;
  // Completed lessons stats (ATTENDED & NO_SHOW)
  individualAttended: number;
  individualNoShow: number;
  groupAttendedTotal: number;
  groupNoShowTotal: number;
  totalAttended: number;
  totalNoShow: number;
  completedModules: GroupModuleReport[];
  // Projected earnings in selected period
  payableIndividualCount: number;
  individualEarnings: number;
  payableGroupModules: GroupModuleReport[];
  groupEarnings: number;
  totalEarnings: number;
}

const lessonTypeLabels: Record<string, string> = {
  INDIVIDUAL: "Indywidualne",
  SEMI_INDIVIDUAL: "Półindywidualne",
  GROUP: "Grupowe",
  AQUAAEROBICS: "Aquaaerobik",
  SPECIAL_EVENT: "Wydarzenie specjalne",
};

export function ReportsPanel() {
  const [nowMs] = useState<number>(() => Date.now());
  const initialDate = useMemo(() => new Date(nowMs), [nowMs]);

  const [selectedYear, setSelectedYear] = useState<number>(() =>
    initialDate.getFullYear()
  );
  const [selectedMonth, setSelectedMonth] = useState<number>(
    () => initialDate.getMonth() + 1
  );
  const [selectedPeriod, setSelectedPeriod] = useState<MonthPeriod>("full");
  const [activeTab, setActiveTab] = useState<
    "instructors" | "attendance" | "payments"
  >("instructors");
  const [paymentsScope, setPaymentsScope] = useState<"all" | "period">("all");
  const [exportingPdf, setExportingPdf] = useState<ReportSection | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [earningsMode, setEarningsMode] = useState<"projected" | "completed">(
    "projected"
  );

  const [showTariffTable, setShowTariffTable] = useState(false);
  const [expandedInstructorId, setExpandedInstructorId] = useState<
    string | null
  >(null);

  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getClients(),
      api.getGroups(),
      api.getSessions(),
      api.getInstructors(),
      api.getFacilities(),
    ])
      .then(([clients, groups, sessions, instructors, facilities]) => {
        if (active) {
          setData({ clients, groups, sessions, instructors, facilities });
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Nie udało się wygenerować raportu."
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

  const availableYears = useMemo(() => {
    const years = new Set<number>([
      initialDate.getFullYear() - 1,
      initialDate.getFullYear(),
      initialDate.getFullYear() + 1,
    ]);
    if (data) {
      for (const s of data.sessions) {
        years.add(new Date(s.start_time).getFullYear());
      }
    }
    return [...years].sort((a, b) => b - a);
  }, [data, initialDate]);

  const instructorReports = useMemo<InstructorReportRow[]>(() => {
    if (!data) return [];

    const periodSessions = data.sessions.filter(
      (s) =>
        !s.is_cancelled &&
        isDateInPeriod(
          new Date(s.start_time),
          selectedYear,
          selectedMonth,
          selectedPeriod
        )
    );

    return data.instructors.map((instructor) => {
      const instSessions = periodSessions.filter(
        (s) => s.instructor_id === instructor.id
      );

      // Does this instructor lead group classes (assigned to a group or has any group session)?
      const assignedToGroup = data.groups.some(
        (g) =>
          g.lesson_type !== "INDIVIDUAL" &&
          g.instructors.some((i) => i.id === instructor.id)
      );
      const hasAnyGroupSession = data.sessions.some(
        (s) => s.instructor_id === instructor.id && s.type !== "INDIVIDUAL"
      );
      const leadsGroupClasses = assignedToGroup || hasAnyGroupSession;

      const indSessions = instSessions.filter((s) => s.type === "INDIVIDUAL");
      const grpSessions = instSessions.filter((s) => s.type !== "INDIVIDUAL");

      let individualAttended = 0;
      let individualNoShow = 0;
      let payableIndividualCount = 0;

      for (const s of indSessions) {
        const attended = s.bookings.filter((b) => b.status === "ATTENDED").length;
        const noShow = s.bookings.filter((b) => b.status === "NO_SHOW").length;
        const booked = s.bookings.filter((b) => b.status === "BOOKED").length;

        individualAttended += attended;
        individualNoShow += noShow;

        if (earningsMode === "completed") {
          if (attended > 0) payableIndividualCount += 1;
        } else {
          // Projected: count attended + scheduled (not NO_SHOW / CANCELLED_ON_TIME)
          const hasCancelledOnly =
            s.bookings.length > 0 && attended === 0 && booked === 0;
          if (!hasCancelledOnly) {
            payableIndividualCount += 1;
          }
        }
      }

      const completedModules: GroupModuleReport[] = [];
      const payableGroupModules: GroupModuleReport[] = [];
      let groupAttendedTotal = 0;
      let groupNoShowTotal = 0;

      for (const s of grpSessions) {
        const attendedCount = s.bookings.filter(
          (b) => b.status === "ATTENDED"
        ).length;
        const noShowCount = s.bookings.filter(
          (b) => b.status === "NO_SHOW"
        ).length;
        const bookedCount = s.bookings.filter(
          (b) => b.status === "BOOKED"
        ).length;
        const endMs =
          new Date(s.start_time).getTime() + s.duration_minutes * 60_000;
        const hasAttendanceRecord = attendedCount > 0 || noShowCount > 0;
        const isCompletedModule = hasAttendanceRecord || endMs <= nowMs;

        const tier = resolveFacilityTier(s.facility_id, data.facilities, {});

        // For completed modules with checked attendance, count actual ATTENDED;
        // for future projected modules (all BOOKED), use BOOKED count to estimate earnings.
        const effectiveCountForPay =
          earningsMode === "completed"
            ? attendedCount
            : hasAttendanceRecord
              ? attendedCount
              : bookedCount;

        const earnings = getGroupModuleRate(effectiveCountForPay, tier);

        const moduleReport: GroupModuleReport = {
          session: s,
          attendedCount,
          noShowCount,
          bookedCount,
          totalBookings: s.bookings.length,
          effectiveCountForPay,
          tier,
          earnings,
        };

        if (isCompletedModule) {
          completedModules.push(moduleReport);
          groupAttendedTotal += attendedCount;
          groupNoShowTotal += noShowCount;
        }

        if (earningsMode === "completed") {
          if (attendedCount > 0) payableGroupModules.push(moduleReport);
        } else {
          if (effectiveCountForPay > 0) payableGroupModules.push(moduleReport);
        }
      }

      const individualEarnings = payableIndividualCount * INDIVIDUAL_LESSON_RATE;
      const groupEarnings = payableGroupModules.reduce(
        (sum, m) => sum + m.earnings,
        0
      );

      return {
        instructor,
        leadsGroupClasses,
        individualAttended,
        individualNoShow,
        groupAttendedTotal,
        groupNoShowTotal,
        totalAttended: individualAttended + groupAttendedTotal,
        totalNoShow: individualNoShow + groupNoShowTotal,
        completedModules,
        payableIndividualCount,
        individualEarnings,
        payableGroupModules,
        groupEarnings,
        totalEarnings: individualEarnings + groupEarnings,
      };
    });
  }, [
    data,
    selectedYear,
    selectedMonth,
    selectedPeriod,
    earningsMode,
    nowMs,
  ]);

  if (loading) {
    return (
      <div className="panel-card">
        <p className="panel-muted">Obliczanie raportów z bazy PostgreSQL...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="panel-card">
        <p className="panel-error">{error ?? "Brak danych do raportu."}</p>
      </div>
    );
  }

  const activeClients = data.clients.filter((c) => c.status === "ACTIVE").length;
  const grandTotalEarnings = instructorReports.reduce(
    (sum, r) => sum + r.totalEarnings,
    0
  );
  const periodLabel = formatPeriodRange(
    selectedYear,
    selectedMonth,
    selectedPeriod
  );

  async function handleExportPdf(section: ReportSection) {
    try {
      setExportingPdf(section);
      setPdfError(null);
      await api.downloadReportPdf(
        selectedYear,
        selectedMonth,
        selectedPeriod,
        section,
        paymentsScope
      );
    } catch (err) {
      setPdfError(
        err instanceof Error
          ? err.message
          : "Nie udało się wygenerować pliku PDF."
      );
    } finally {
      setExportingPdf(null);
    }
  }

  return (
    <div className="panel-stack">
      {/* ZAKŁADKI RAPORTÓW */}
      <div className="module-nav" style={{ marginBottom: 4 }}>
        <button
          type="button"
          className={`nav-pill ${activeTab === "instructors" ? "active" : ""}`}
          onClick={() => setActiveTab("instructors")}
        >
          🏊 Instruktorzy i zarobki
        </button>
        <button
          type="button"
          className={`nav-pill ${activeTab === "attendance" ? "active" : ""}`}
          onClick={() => setActiveTab("attendance")}
        >
          ✓ Raport obecności
        </button>
        <button
          type="button"
          className={`nav-pill ${activeTab === "payments" ? "active" : ""}`}
          onClick={() => setActiveTab("payments")}
        >
          💳 Kontrola wpłat za karnety
        </button>
      </div>

      {/* WYBÓR MIESIĄCA, POŁOWY MIESIĄCA ORAZ EKSPORT DO PDF Z WYKRESAMI */}
      <section className="panel-card">
        <div className="panel-card-header" style={{ marginBottom: 12 }}>
          <div>
            <h3>Okres raportu i eksport PDF</h3>
            <p className="panel-muted">
              Wybierz rok, miesiąc oraz cały miesiąc lub jego połowę. Możesz pobrać raport PDF z wykresami.
            </p>
          </div>
          <span className="count-pill">{periodLabel}</span>
        </div>

        <div className="sort-toolbar" style={{ marginBottom: 14 }}>
          <div className="sort-controls">
            <label className="sort-label">
              <span>Rok:</span>
              <select
                className="inline-select"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>

            <label className="sort-label">
              <span>Miesiąc:</span>
              <select
                className="inline-select"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
              >
                {POLISH_MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="sort-label">
              <span>Zakres:</span>
              <select
                className="inline-select"
                value={selectedPeriod}
                onChange={(e) =>
                  setSelectedPeriod(e.target.value as MonthPeriod)
                }
              >
                <option value="full">Cały miesiąc</option>
                <option value="first_half">I połowa miesiąca (1 – 15)</option>
                <option value="second_half">
                  II połowa miesiąca (16 – koniec)
                </option>
              </select>
            </label>
          </div>
        </div>

        <div className="pdf-export-bar">
          <span className="pdf-export-label">Eksport do PDF (z wykresami):</span>
          <div className="actions-row">
            <button
              type="button"
              className="primary-action small-btn"
              disabled={exportingPdf !== null}
              onClick={() => handleExportPdf("full")}
            >
              {exportingPdf === "full"
                ? "Generowanie PDF..."
                : "📄 Pełny raport PDF"}
            </button>
            <button
              type="button"
              className="secondary-action"
              disabled={exportingPdf !== null}
              onClick={() => handleExportPdf("attendance")}
            >
              {exportingPdf === "attendance" ? "Generowanie..." : "PDF Obecności"}
            </button>
            <button
              type="button"
              className="secondary-action"
              disabled={exportingPdf !== null}
              onClick={() => handleExportPdf("payments")}
            >
              {exportingPdf === "payments" ? "Generowanie..." : "PDF Wpłaty"}
            </button>
            <button
              type="button"
              className="secondary-action"
              disabled={exportingPdf !== null}
              onClick={() => handleExportPdf("instructors")}
            >
              {exportingPdf === "instructors"
                ? "Generowanie..."
                : "PDF Instruktorzy"}
            </button>
          </div>
        </div>

        {pdfError && (
          <p className="panel-error" style={{ marginTop: 10, marginBottom: 0 }}>
            {pdfError}
          </p>
        )}
      </section>

      {activeTab === "attendance" ? (
        <AttendanceReportTab
          year={selectedYear}
          month={selectedMonth}
          period={selectedPeriod}
        />
      ) : activeTab === "payments" ? (
        <PaymentsReportTab
          year={selectedYear}
          month={selectedMonth}
          period={selectedPeriod}
          scope={paymentsScope}
          onScopeChange={setPaymentsScope}
        />
      ) : (
        <>

      {/* PODSTAWOWE STATYSTYKI (BEZ GRUP, ZAPLANOWANYCH ZAJĘĆ I FREKWENCJI) */}
      <div className="stats-grid">
        <div className="stat-card">
          <span>Aktywni kursanci</span>
          <strong>
            {activeClients} / {data.clients.length}
          </strong>
        </div>
        <div className="stat-card">
          <span>Instruktorzy</span>
          <strong>{data.instructors.length}</strong>
        </div>
        <div className="stat-card">
          <span>Obiekty basenowe</span>
          <strong>{data.facilities.length}</strong>
        </div>
      </div>

      {/* LICZBA ODBYTYCH ZAJĘĆ INSTRUKTORÓW + ZAKŁADKA ZAJĘCIA GRUPOWE */}
      <section className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>Liczba odbytych zajęć instruktorów ({periodLabel})</h3>
            <p className="panel-muted">
              Zestawienie przystąpień (<code>ATTENDED</code>) oraz nieobecności
              (<code>NO_SHOW</code>). Przy instruktorach prowadzących grupy
              dostępna jest zakładka <strong>Zajęcia grupowe</strong> z liczbą
              poprowadzonych modułów i obecnością w każdym module.
            </p>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Instruktor</th>
                <th>Przystąpione (obecni)</th>
                <th>Nieobecności</th>
                <th>Odbyte indywidualne</th>
                <th>Poprowadzone moduły grupowe</th>
                <th>Zakładka grupowa</th>
              </tr>
            </thead>
            <tbody>
              {instructorReports.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    Brak instruktorów w bazie danych.
                  </td>
                </tr>
              ) : (
                instructorReports.map((row) => {
                  const isExpanded =
                    expandedInstructorId === row.instructor.id;
                  return (
                    <Fragment key={row.instructor.id}>
                      <tr className={isExpanded ? "clickable-row expanded" : ""}>
                        <td>
                          <strong>
                            {row.instructor.first_name}{" "}
                            {row.instructor.last_name}
                          </strong>
                        </td>
                        <td>
                          <span className="status-badge badge-active">
                            {row.totalAttended}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`status-badge ${
                              row.totalNoShow > 0 ? "badge-warn" : "badge-info"
                            }`}
                          >
                            {row.totalNoShow}
                          </span>
                        </td>
                        <td>
                          <strong>
                            {row.individualAttended + row.individualNoShow}
                          </strong>
                          <div className="sub-text">
                            przystąpione: {row.individualAttended}, nieob.:{" "}
                            {row.individualNoShow}
                          </div>
                        </td>
                        <td>
                          {row.leadsGroupClasses ? (
                            <strong>
                              {row.completedModules.length}{" "}
                              {row.completedModules.length === 1
                                ? "moduł"
                                : "modułów"}
                            </strong>
                          ) : (
                            <span className="sub-text">nie prowadzi grup</span>
                          )}
                        </td>
                        <td>
                          {row.leadsGroupClasses ? (
                            <button
                              type="button"
                              className={
                                isExpanded
                                  ? "primary-action small-btn"
                                  : "secondary-action"
                              }
                              onClick={() =>
                                setExpandedInstructorId(
                                  isExpanded ? null : row.instructor.id
                                )
                              }
                            >
                              Zajęcia grupowe ({row.completedModules.length}){" "}
                              {isExpanded ? "▴" : "▾"}
                            </button>
                          ) : (
                            <span className="sub-text">—</span>
                          )}
                        </td>
                      </tr>

                      {isExpanded && row.leadsGroupClasses && (
                        <tr className="expanded-detail-row">
                          <td colSpan={6}>
                            <div className="client-drawer">
                              <div className="drawer-section-header">
                                <h4>
                                  Zajęcia grupowe —{" "}
                                  {row.instructor.first_name}{" "}
                                  {row.instructor.last_name} (poprowadzone
                                  moduły: {row.completedModules.length})
                                </h4>
                                <span className="count-pill">
                                  Obecni łącznie: {row.groupAttendedTotal} •
                                  Nieobecności: {row.groupNoShowTotal}
                                </span>
                              </div>

                              {row.completedModules.length === 0 ? (
                                <p className="panel-muted">
                                  Brak poprowadzonych modułów grupowych w
                                  wybranym okresie ({periodLabel}).
                                </p>
                              ) : (
                                <div className="table-wrap">
                                  <table className="data-table">
                                    <thead>
                                      <tr>
                                        <th>Moduł</th>
                                        <th>Data i godziny</th>
                                        <th>Grupa / Rodzaj</th>
                                        <th>Obiekt (Stawka)</th>
                                        <th>Obecność w module</th>
                                        <th>Nieobecności</th>
                                        <th>Kwota modułu</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {row.completedModules.map((mod, idx) => {
                                        const dt = new Date(
                                          mod.session.start_time
                                        );
                                        return (
                                          <tr key={mod.session.id}>
                                            <td>
                                              <strong>Moduł #{idx + 1}</strong>
                                            </td>
                                            <td>
                                              <strong>
                                                {dt.toLocaleDateString("pl-PL")}
                                              </strong>{" "}
                                              {toLocalTimeHHMM(dt)}–
                                              {formatEndTime(
                                                dt,
                                                mod.session.duration_minutes
                                              )}
                                            </td>
                                            <td>
                                              <strong>
                                                {mod.session.group_name ??
                                                  lessonTypeLabels[
                                                    mod.session.type
                                                  ] ??
                                                  mod.session.type}
                                              </strong>
                                            </td>
                                            <td>
                                              {mod.session.facility_name}{" "}
                                              <span className="status-badge badge-info">
                                                Obiekt {mod.tier}
                                              </span>
                                            </td>
                                            <td>
                                              <span className="status-badge badge-active">
                                                {mod.attendedCount} /{" "}
                                                {mod.totalBookings} obecnych
                                              </span>
                                            </td>
                                            <td>{mod.noShowCount}</td>
                                            <td>
                                              <strong>
                                                {formatPLN(mod.earnings)}
                                              </strong>
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* PRZEWIDYWANY ZAROBEK INSTRUKTORA */}
      <section className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>Przewidywany zarobek instruktorów ({periodLabel})</h3>
            <p className="panel-muted">
              Zajęcia indywidualne:{" "}
              <strong>{formatPLN(INDIVIDUAL_LESSON_RATE)}</strong> / lekcja.
              Zajęcia grupowe: według liczby osób oraz taryfy obiektu (
              <strong>Obiekt A</strong> / <strong>Obiekt B</strong>).
            </p>
          </div>
          <div className="header-actions">
            <button
              type="button"
              className={
                earningsMode === "projected"
                  ? "primary-action small-btn"
                  : "secondary-action"
              }
              onClick={() => setEarningsMode("projected")}
            >
              Przewidywany (z zaplanowanymi)
            </button>
            <button
              type="button"
              className={
                earningsMode === "completed"
                  ? "primary-action small-btn"
                  : "secondary-action"
              }
              onClick={() => setEarningsMode("completed")}
            >
              Tylko zaliczone (ATTENDED)
            </button>
            <button
              type="button"
              className="secondary-action"
              onClick={() => setShowTariffTable((prev) => !prev)}
            >
              {showTariffTable ? "Ukryj cennik" : "Pokaż cennik stawek"}
            </button>
          </div>
        </div>

        {showTariffTable && (
          <div className="tariff-reference-box">
            <h4>Cennik stawek za zajęcia grupowe (za moduł)</h4>
            <div className="table-wrap">
              <table className="data-table tariff-table">
                <thead>
                  <tr>
                    <th>Ilość osób</th>
                    <th>Obiekt A</th>
                    <th>Obiekt B</th>
                  </tr>
                </thead>
                <tbody>
                  {GROUP_RATE_ROWS.map((r) => (
                    <tr key={r.label}>
                      <td>
                        <strong>{r.label}</strong>
                      </td>
                      <td>{formatPLN(r.rateA)}</td>
                      <td>{formatPLN(r.rateB)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {instructorReports.length > 0 && (
          <div style={{ marginBottom: 18 }}>
            <HorizontalBarChart
              title="Wykres zarobków instruktorów"
              subtitle={periodLabel}
              items={instructorReports.map((row) => ({
                label: `${row.instructor.first_name} ${row.instructor.last_name}`,
                subLabel: `ind.: ${formatPLN(row.individualEarnings)}, gr.: ${formatPLN(row.groupEarnings)}`,
                value: row.totalEarnings,
                valueLabel: formatPLN(row.totalEarnings),
                color: "#087da5",
              }))}
            />
          </div>
        )}

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Instruktor</th>
                <th>Indywidualne (50,00 zł)</th>
                <th>Grupowe (wg cennika)</th>
                <th>Przewidywany zarobek</th>
              </tr>
            </thead>
            <tbody>
              {instructorReports.map((row) => (
                <tr key={row.instructor.id}>
                  <td>
                    <strong>
                      {row.instructor.first_name} {row.instructor.last_name}
                    </strong>
                  </td>
                  <td>
                    <strong>{formatPLN(row.individualEarnings)}</strong>
                    <div className="sub-text">
                      {row.payableIndividualCount} ×{" "}
                      {formatPLN(INDIVIDUAL_LESSON_RATE)}
                    </div>
                  </td>
                  <td>
                    <strong>{formatPLN(row.groupEarnings)}</strong>
                    <div className="sub-text">
                      {row.payableGroupModules.length}{" "}
                      {row.payableGroupModules.length === 1
                        ? "moduł"
                        : "modułów"}
                    </div>
                  </td>
                  <td>
                    <span className="earnings-total-pill">
                      {formatPLN(row.totalEarnings)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="summary-foot-row">
                <td colSpan={3}>
                  <strong>Łącznie wszyscy instruktorzy ({periodLabel})</strong>
                </td>
                <td>
                  <span className="earnings-total-pill grand-total">
                    {formatPLN(grandTotalEarnings)}
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
        </>
      )}
    </div>
  );
}
