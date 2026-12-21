import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type {
  ClientItem,
  FacilityItem,
  GroupItem,
  InstructorItem,
  LessonType,
  SessionItem,
} from "../../types/api";
import { SessionTileModal } from "./SessionTileModal";
import {
  CALENDAR_END_MIN,
  CALENDAR_SLOTS_15,
  CALENDAR_START_MIN,
  CALENDAR_TOTAL_MIN,
  computeOverlapLayout,
  formatEndTime,
  toLocalDateKey,
  toLocalTimeHHMM,
} from "./calendarUtils";

const GROUP_CALENDAR_VIEW = "__GROUP__";
const UPCOMING_LIMIT = 10;
const SLOT_15_HEIGHT_PX = 30; // 18 slots * 30px = 540px (45 min = 90px)
const CALENDAR_HEIGHT_PX = CALENDAR_SLOTS_15.length * SLOT_15_HEIGHT_PX;

const DAY_NAMES_SHORT = ["Pon", "Wt", "Śr", "Czw", "Pt", "Sob", "Nd"];

const lessonTypeLabels: Record<string, string> = {
  INDIVIDUAL: "Indywidualne",
  SEMI_INDIVIDUAL: "Półindywidualne",
  GROUP: "Grupowe",
  AQUAAEROBICS: "Aquaaerobik",
  SPECIAL_EVENT: "Wydarzenie specjalne",
};

type ListMode = "upcoming" | "archive" | "all";
type ArchiveSortField =
  | "start_time"
  | "type"
  | "participant"
  | "instructor"
  | "facility"
  | "status";
type SortDir = "asc" | "desc";

function getMondayOfWeek(reference: Date): Date {
  const d = new Date(
    reference.getFullYear(),
    reference.getMonth(),
    reference.getDate()
  );
  const day = d.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  return d;
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function formatRelativeDay(start: Date, now: Date): string {
  const startDay = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate()
  );
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round(
    (startDay.getTime() - today.getTime()) / 86_400_000
  );
  if (diffDays === 0) return "Dzisiaj";
  if (diffDays === 1) return "Jutro";
  if (diffDays === -1) return "Wczoraj";
  if (diffDays > 1 && diffDays <= 7) return `Za ${diffDays} dni`;
  return start.toLocaleDateString("pl-PL", { weekday: "short" });
}

function getParticipantLabel(session: SessionItem): string {
  if (session.bookings.length > 0) {
    if (session.type !== "INDIVIDUAL" && session.group_name) {
      return `${session.group_name} (${session.bookings.length} os.)`;
    }
    return session.bookings.map((b) => b.client_name).join(", ");
  }
  return session.group_name ?? "Brak uczestnika";
}

interface SchedulePanelProps {
  canCreate?: boolean;
  instructorId?: string;
  instructorFullName?: string;
  lockToInstructor?: boolean;
}

export function SchedulePanel({
  canCreate = false,
  instructorId: defaultInstructorId,
  instructorFullName,
  lockToInstructor = false,
}: SchedulePanelProps) {
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [facilities, setFacilities] = useState<FacilityItem[]>([]);
  const [instructors, setInstructors] = useState<InstructorItem[]>([]);
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);

  // Calendar view: "__GROUP__" for group sessions OR instructor UUID for individual
  const [calendarView, setCalendarView] = useState<string>(
    defaultInstructorId ?? ""
  );
  const [weekStart, setWeekStart] = useState<Date>(() =>
    getMondayOfWeek(new Date())
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showCancelledOnCalendar, setShowCancelledOnCalendar] = useState(true);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null
  );

  // List & archive sorting controls
  const [listMode, setListMode] = useState<ListMode>("upcoming");
  const [listInstructorOnly, setListInstructorOnly] = useState(
    Boolean(defaultInstructorId || instructorFullName)
  );
  const [archiveSortField, setArchiveSortField] =
    useState<ArchiveSortField>("start_time");
  const [archiveSortDir, setArchiveSortDir] = useState<SortDir>("desc");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create session form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [formInstructorId, setFormInstructorId] = useState(
    defaultInstructorId ?? ""
  );
  const [facilityId, setFacilityId] = useState("");
  const [lessonType, setLessonType] = useState<LessonType>("INDIVIDUAL");
  const [clientId, setClientId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [autoEnrollGroup, setAutoEnrollGroup] = useState(true);
  const [sessionDate, setSessionDate] = useState(() =>
    toLocalDateKey(new Date())
  );
  const [sessionTime, setSessionTime] = useState("16:15");
  const [durationMinutes, setDurationMinutes] = useState(45);

  // Recurring lesson options
  const [isRecurring, setIsRecurring] = useState(false);
  const [repeatCount, setRepeatCount] = useState(4);
  const [repeatIntervalDays, setRepeatIntervalDays] = useState(7);

  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function reloadSessionsAndData() {
    try {
      const [
        sessionsData,
        facilitiesData,
        instructorsData,
        groupsData,
        clientsData,
      ] = await Promise.all([
        api.getSessions(),
        api.getFacilities(),
        api.getInstructors(),
        api.getGroups(),
        api.getClients(),
      ]);
      setSessions(sessionsData);
      setFacilities(facilitiesData);
      setInstructors(instructorsData);
      setGroups(groupsData);
      setClients(clientsData);
      setNowMs(Date.now());
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się odświeżyć harmonogramu."
      );
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getSessions(),
      api.getFacilities(),
      api.getInstructors(),
      api.getGroups(),
      api.getClients(),
    ])
      .then(
        ([
          sessionsData,
          facilitiesData,
          instructorsData,
          groupsData,
          clientsData,
        ]) => {
          if (!active) return;
          setSessions(sessionsData);
          setFacilities(facilitiesData);
          setInstructors(instructorsData);
          setGroups(groupsData);
          setClients(clientsData);

          const matchedInst = defaultInstructorId
            ? instructorsData.find((i) => i.id === defaultInstructorId)
            : instructorFullName
              ? instructorsData.find(
                  (i) => `${i.first_name} ${i.last_name}` === instructorFullName
                )
              : instructorsData[0];

          const initialInstId =
            matchedInst?.id ?? instructorsData[0]?.id ?? "";
          setCalendarView(
            (prev) => prev || initialInstId || GROUP_CALENDAR_VIEW
          );
          setFormInstructorId((prev) => prev || initialInstId);

          if (facilitiesData.length > 0) {
            setFacilityId((prev) => prev || facilitiesData[0].id);
          }
          if (clientsData.length > 0) {
            setClientId((prev) => prev || clientsData[0].id);
          }
          const firstGroup = groupsData.find((g) => g.lesson_type !== "INDIVIDUAL") ?? groupsData[0];
          if (firstGroup) {
            setGroupId((prev) => prev || firstGroup.id);
          }
          setError(null);
        }
      )
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Nie udało się pobrać harmonogramu."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [defaultInstructorId, instructorFullName]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const isGroupCalendarView = calendarView === GROUP_CALENDAR_VIEW;

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart]
  );

  const nowDate = useMemo(() => new Date(nowMs), [nowMs]);
  const todayKey = toLocalDateKey(nowDate);

  const lockedInstructorId = useMemo(() => {
    if (!lockToInstructor) return null;
    if (defaultInstructorId) return defaultInstructorId;
    if (instructorFullName) {
      const found = instructors.find(
        (i) => `${i.first_name} ${i.last_name}` === instructorFullName
      );
      if (found) return found.id;
    }
    return null;
  }, [lockToInstructor, defaultInstructorId, instructorFullName, instructors]);

  const effectiveFormInstructorId =
    lockToInstructor && lockedInstructorId
      ? lockedInstructorId
      : formInstructorId;

  // Filtered sessions for the active calendar dropdown view
  const calendarFilteredSessions = useMemo(
    () =>
      sessions.filter((s) => {
        if (!showCancelledOnCalendar && s.is_cancelled) return false;
        if (isGroupCalendarView) {
          if (lockToInstructor && lockedInstructorId) {
            return s.type !== "INDIVIDUAL" && s.instructor_id === lockedInstructorId;
          }
          return s.type !== "INDIVIDUAL";
        }
        const targetInstId =
          lockToInstructor && lockedInstructorId
            ? lockedInstructorId
            : calendarView;
        return s.instructor_id === targetInstId && s.type === "INDIVIDUAL";
      }),
    [
      sessions,
      calendarView,
      isGroupCalendarView,
      showCancelledOnCalendar,
      lockToInstructor,
      lockedInstructorId,
    ]
  );

  const weekDayKeys = useMemo(
    () => new Set(weekDays.map((d) => toLocalDateKey(d))),
    [weekDays]
  );

  const calendarWeekSessions = useMemo(
    () =>
      calendarFilteredSessions.filter((s) =>
        weekDayKeys.has(toLocalDateKey(new Date(s.start_time)))
      ),
    [calendarFilteredSessions, weekDayKeys]
  );

  const outOfRangeWeekSessions = useMemo(
    () =>
      calendarWeekSessions.filter((s) => {
        const dt = new Date(s.start_time);
        const startMin = dt.getHours() * 60 + dt.getMinutes();
        const endMin = startMin + s.duration_minutes;
        return endMin <= CALENDAR_START_MIN || startMin >= CALENDAR_END_MIN;
      }),
    [calendarWeekSessions]
  );

  const jumpTargetSession = useMemo(() => {
    if (calendarWeekSessions.length > 0) return null;
    if (calendarFilteredSessions.length === 0) return null;
    const upcoming = calendarFilteredSessions.find(
      (s) => !s.is_cancelled && new Date(s.start_time).getTime() >= nowMs
    );
    return (
      upcoming ?? calendarFilteredSessions[calendarFilteredSessions.length - 1]
    );
  }, [calendarWeekSessions, calendarFilteredSessions, nowMs]);

  // Recurring dates preview
  const recurringPreviewDates = useMemo(() => {
    if (!isRecurring || !sessionDate || repeatCount < 2) return [];
    const base = new Date(`${sessionDate}T12:00:00`);
    if (Number.isNaN(base.getTime())) return [];
    return Array.from({ length: Math.min(repeatCount, 52) }, (_, i) =>
      addDays(base, i * repeatIntervalDays).toLocaleDateString("pl-PL", {
        day: "2-digit",
        month: "2-digit",
      })
    );
  }, [isRecurring, sessionDate, repeatCount, repeatIntervalDays]);

  // Upcoming (limit 10) / Archive (sortable) / All (sortable)
  const { displayedListSessions, totalUpcomingCount } = useMemo(() => {
    const baseFiltered = sessions.filter((s) => {
      if (lockToInstructor && lockedInstructorId) {
        if (listInstructorOnly && s.instructor_id !== lockedInstructorId) {
          return false;
        }
        return true;
      }
      if (listInstructorOnly && !isGroupCalendarView && calendarView) {
        if (s.instructor_id !== calendarView) return false;
      }
      if (listInstructorOnly && isGroupCalendarView) {
        if (s.type === "INDIVIDUAL") return false;
      }
      return true;
    });

    if (listMode === "upcoming") {
      const upcomingAll = baseFiltered
        .filter((s) => {
          if (s.is_cancelled) return false;
          const endMs =
            new Date(s.start_time).getTime() + s.duration_minutes * 60_000;
          return endMs >= nowMs;
        })
        .sort(
          (a, b) =>
            new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
        );
      return {
        displayedListSessions: upcomingAll.slice(0, UPCOMING_LIMIT),
        totalUpcomingCount: upcomingAll.length,
      };
    }

    const pool =
      listMode === "archive"
        ? baseFiltered.filter((s) => {
            const endMs =
              new Date(s.start_time).getTime() + s.duration_minutes * 60_000;
            return s.is_cancelled || endMs < nowMs;
          })
        : baseFiltered;

    const sorted = [...pool].sort((a, b) => {
      let cmp = 0;
      switch (archiveSortField) {
        case "start_time":
          cmp =
            new Date(a.start_time).getTime() - new Date(b.start_time).getTime();
          break;
        case "type":
          cmp = (lessonTypeLabels[a.type] ?? a.type).localeCompare(
            lessonTypeLabels[b.type] ?? b.type,
            "pl"
          );
          break;
        case "participant":
          cmp = getParticipantLabel(a).localeCompare(
            getParticipantLabel(b),
            "pl"
          );
          break;
        case "instructor":
          cmp = a.instructor_name.localeCompare(b.instructor_name, "pl");
          break;
        case "facility":
          cmp = a.facility_name.localeCompare(b.facility_name, "pl");
          break;
        case "status":
          cmp = Number(a.is_cancelled) - Number(b.is_cancelled);
          break;
      }
      return archiveSortDir === "asc" ? cmp : -cmp;
    });

    return {
      displayedListSessions: sorted,
      totalUpcomingCount: sorted.length,
    };
  }, [
    sessions,
    listMode,
    listInstructorOnly,
    calendarView,
    isGroupCalendarView,
    nowMs,
    archiveSortField,
    archiveSortDir,
    lockToInstructor,
    lockedInstructorId,
  ]);

  const activeModalSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId]
  );

  function handleArchiveSortHeader(field: ArchiveSortField) {
    if (listMode === "upcoming") return;
    if (archiveSortField === field) {
      setArchiveSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setArchiveSortField(field);
      setArchiveSortDir(field === "start_time" ? "desc" : "asc");
    }
  }

  function sortArrow(field: ArchiveSortField): string {
    if (listMode === "upcoming") return "";
    if (archiveSortField !== field) return " ⇅";
    return archiveSortDir === "asc" ? " ▲" : " ▼";
  }

  function handleEmptySlotClick(day: Date, slotStart: string) {
    if (!canCreate) return;
    if (isGroupCalendarView) {
      setLessonType("GROUP");
    } else {
      setLessonType("INDIVIDUAL");
      if (!lockToInstructor && calendarView) setFormInstructorId(calendarView);
    }
    if (lockToInstructor && lockedInstructorId) {
      setFormInstructorId(lockedInstructorId);
    }
    setSessionDate(toLocalDateKey(day));
    setSessionTime(slotStart);
    setDurationMinutes(45);
    setFormError(null);
    setFormSuccess(null);
    setShowCreateForm(true);
  }

  async function handleCreateSession(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const targetInstructorId = effectiveFormInstructorId;
    if (!targetInstructorId || !facilityId || !sessionDate || !sessionTime) {
      setFormError("Uzupełnij instruktora, obiekt, datę i godzinę.");
      return;
    }

    try {
      setSubmitting(true);
      setFormError(null);
      setFormSuccess(null);

      const created = await api.createSession({
        instructor_id: targetInstructorId,
        facility_id: facilityId,
        swim_group_id: lessonType === "INDIVIDUAL" ? null : groupId || null,
        client_id: lessonType === "INDIVIDUAL" ? clientId || null : null,
        start_time: `${sessionDate}T${sessionTime}:00`,
        duration_minutes: durationMinutes,
        type: lessonType,
        repeat_count: isRecurring ? repeatCount : 1,
        repeat_interval_days: isRecurring ? repeatIntervalDays : 7,
        auto_enroll_group_members: autoEnrollGroup,
      });

      const count = created.created_count ?? 1;
      setFormSuccess(
        count > 1
          ? `Utworzono serię ${count} cyklicznych zajęć (co ${repeatIntervalDays} dni).`
          : "Nowe zajęcia zostały dodane do harmonogramu."
      );

      setCalendarView(
        lessonType === "INDIVIDUAL" ? targetInstructorId : GROUP_CALENDAR_VIEW
      );
      setWeekStart(getMondayOfWeek(new Date(`${sessionDate}T12:00:00`)));
      await reloadSessionsAndData();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Nie udało się utworzyć zajęć."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const selectedInstructor = instructors.find((i) => i.id === calendarView);

  const weekEnd = addDays(weekStart, 6);
  const weekRangeLabel = `${weekStart.toLocaleDateString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
  })} – ${weekEnd.toLocaleDateString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })}`;

  return (
    <div className="panel-stack">
      {/* KALENDARZ TYGODNIOWY 15:30 - 20:00 (SIATKA CO 15 MIN) */}
      <section className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>
              {isGroupCalendarView
                ? "Kalendarz zajęć grupowych (15:30 – 20:00)"
                : "Kalendarz zajęć indywidualnych (15:30 – 20:00)"}
            </h3>
            <p className="panel-muted">
              Siatka co 15 minut. Wybierz <strong>Zajęcia grupowe</strong> lub
              harmonogram indywidualny instruktora. Kliknij kafelek zajęć, aby
              zarządzać obecnością, uczestnikami, odwołać lub przenieść termin.
            </p>
          </div>
          {canCreate && (
            <button
              type="button"
              className="primary-action small-btn"
              onClick={() => {
                if (isGroupCalendarView) {
                  setLessonType("GROUP");
                } else {
                  setLessonType("INDIVIDUAL");
                  if (!lockToInstructor && calendarView) {
                    setFormInstructorId(calendarView);
                  }
                }
                if (lockToInstructor && lockedInstructorId) {
                  setFormInstructorId(lockedInstructorId);
                }
                setShowCreateForm((prev) => !prev);
              }}
            >
              {showCreateForm ? "Zamknij formularz" : "+ Dodaj zajęcia"}
            </button>
          )}
        </div>

        {/* Pasek wyboru widoku (grupowe / instruktor) i tygodnia */}
        <div className="calendar-toolbar">
          <div className="calendar-instructor-picker">
            <label className="sort-label">
              <span>Widok harmonogramu:</span>
              <select
                className="inline-select"
                value={calendarView}
                onChange={(e) => {
                  const val = e.target.value;
                  setCalendarView(val);
                  if (!lockToInstructor && val !== GROUP_CALENDAR_VIEW) {
                    setFormInstructorId(val);
                  }
                }}
              >
                {lockToInstructor && lockedInstructorId ? (
                  <>
                    <option value={lockedInstructorId}>
                      Moje zajęcia indywidualne (
                      {instructorFullName ?? "Mój harmonogram"})
                    </option>
                    <option value={GROUP_CALENDAR_VIEW}>
                      Moje zajęcia grupowe
                    </option>
                  </>
                ) : (
                  <>
                    <optgroup label="Zajęcia grupowe">
                      <option value={GROUP_CALENDAR_VIEW}>
                        Zajęcia grupowe (wszystkie)
                      </option>
                    </optgroup>
                    <optgroup label="Harmonogramy indywidualne instruktorów">
                      {instructors.length === 0 ? (
                        <option value="" disabled>
                          Brak instruktorów
                        </option>
                      ) : (
                        instructors.map((inst) => (
                          <option key={inst.id} value={inst.id}>
                            {inst.first_name} {inst.last_name}
                          </option>
                        ))
                      )}
                    </optgroup>
                  </>
                )}
              </select>
            </label>

            <label className="checkbox-field" style={{ fontSize: 12 }}>
              <input
                type="checkbox"
                checked={showCancelledOnCalendar}
                onChange={(e) => setShowCancelledOnCalendar(e.target.checked)}
              />
              <span>Pokaż odwołane</span>
            </label>
          </div>

          <div className="calendar-week-nav">
            <button
              type="button"
              className="secondary-action"
              onClick={() => setWeekStart((prev) => addDays(prev, -7))}
            >
              ← Poprzedni
            </button>
            <span className="week-range-label">{weekRangeLabel}</span>
            <button
              type="button"
              className="secondary-action"
              onClick={() => setWeekStart(getMondayOfWeek(new Date()))}
            >
              Ten tydzień
            </button>
            <button
              type="button"
              className="secondary-action"
              onClick={() => setWeekStart((prev) => addDays(prev, 7))}
            >
              Następny →
            </button>
          </div>
        </div>

        {/* Formularz dodawania zajęć (indywidualnych, grupowych i cyklicznych) */}
        {canCreate && showCreateForm && (
          <form
            className="panel-form sub-form-box"
            onSubmit={handleCreateSession}
          >
            <h4>Dodaj zajęcia do harmonogramu</h4>
            <div className="form-grid">
              <label className="form-field">
                <span>Rodzaj zajęć *</span>
                <select
                  value={lessonType}
                  onChange={(e) => setLessonType(e.target.value as LessonType)}
                >
                  {Object.entries(lessonTypeLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field">
                <span>
                  Instruktor *{lockToInstructor ? " (tylko własne zajęcia)" : ""}
                </span>
                <select
                  value={effectiveFormInstructorId}
                  onChange={(e) => setFormInstructorId(e.target.value)}
                  disabled={lockToInstructor}
                  required
                >
                  {(lockToInstructor && lockedInstructorId
                    ? instructors.filter((inst) => inst.id === lockedInstructorId)
                    : instructors
                  ).map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.first_name} {inst.last_name}
                    </option>
                  ))}
                </select>
              </label>

              {lessonType === "INDIVIDUAL" ? (
                <label className="form-field">
                  <span>Kursant (z automatycznym podpięciem karnetu)</span>
                  <select
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                  >
                    <option value="">-- Bez przypisania kursanta --</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.first_name} {c.last_name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="form-field">
                  <span>Grupa pływacka</span>
                  <select
                    value={groupId}
                    onChange={(e) => {
                      const nextGid = e.target.value;
                      setGroupId(nextGid);
                      if (!lockToInstructor) {
                        const chosenGroup = groups.find(
                          (g) => g.id === nextGid
                        );
                        if (chosenGroup?.instructors[0]) {
                          setFormInstructorId(chosenGroup.instructors[0].id);
                        }
                      }
                    }}
                  >
                    <option value="">-- Bez przypisanej grupy --</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.members.length} os.)
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="form-field">
                <span>Obiekt *</span>
                <select
                  value={facilityId}
                  onChange={(e) => setFacilityId(e.target.value)}
                  required
                >
                  {facilities.map((fac) => (
                    <option key={fac.id} value={fac.id}>
                      {fac.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field">
                <span>Data pierwszego terminu *</span>
                <input
                  type="date"
                  value={sessionDate}
                  onChange={(e) => setSessionDate(e.target.value)}
                  required
                />
              </label>

              <label className="form-field">
                <span>Godzina rozpoczęcia *</span>
                <input
                  type="time"
                  step={900}
                  value={sessionTime}
                  onChange={(e) => setSessionTime(e.target.value)}
                  required
                />
              </label>

              <label className="form-field">
                <span>Czas trwania (min)</span>
                <input
                  type="number"
                  min={15}
                  max={240}
                  step={15}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  required
                />
              </label>
            </div>

            {lessonType !== "INDIVIDUAL" && groupId && (
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={autoEnrollGroup}
                  onChange={(e) => setAutoEnrollGroup(e.target.checked)}
                />
                <span>
                  Automatycznie zapisz aktualnych uczestników tej grupy na
                  zajęcia (rozliczane oddzielnie — bez karnetu indywidualnego)
                </span>
              </label>
            )}

            {/* Zajęcia cykliczne */}
            <div className="recurring-box">
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                />
                <span>Zajęcia cykliczne (powtarzaj automatycznie)</span>
              </label>

              {isRecurring && (
                <div className="compact-form-grid" style={{ marginTop: 10 }}>
                  <label className="form-field">
                    <span>Częstotliwość</span>
                    <select
                      value={repeatIntervalDays}
                      onChange={(e) =>
                        setRepeatIntervalDays(Number(e.target.value))
                      }
                    >
                      <option value={7}>Co tydzień (co 7 dni)</option>
                      <option value={14}>Co 2 tygodnie (co 14 dni)</option>
                      <option value={1}>Codziennie (co 1 dzień)</option>
                    </select>
                  </label>

                  <label className="form-field">
                    <span>Liczba terminów (2–52)</span>
                    <input
                      type="number"
                      min={2}
                      max={52}
                      value={repeatCount}
                      onChange={(e) =>
                        setRepeatCount(
                          Math.max(2, Math.min(52, Number(e.target.value) || 2))
                        )
                      }
                      required
                    />
                  </label>
                </div>
              )}

              {isRecurring && recurringPreviewDates.length > 0 && (
                <div className="sub-text" style={{ marginTop: 8 }}>
                  Terminy ({recurringPreviewDates.length}):{" "}
                  <strong>
                    {recurringPreviewDates.slice(0, 8).join(", ")}
                    {recurringPreviewDates.length > 8
                      ? ` … (+${recurringPreviewDates.length - 8})`
                      : ""}
                  </strong>
                </div>
              )}
            </div>

            <div>
              <div className="sub-text" style={{ marginBottom: 6 }}>
                Szybki wybór godziny (co 15 min):
              </div>
              <div className="slot-picker-grid">
                {CALENDAR_SLOTS_15.map((slot) => (
                  <button
                    key={slot.start}
                    type="button"
                    className={`slot-chip ${sessionTime === slot.start ? "selected" : ""}`}
                    onClick={() => setSessionTime(slot.start)}
                  >
                    {slot.start}
                  </button>
                ))}
              </div>
            </div>

            {formError && <p className="panel-error">{formError}</p>}
            {formSuccess && <p className="panel-success">{formSuccess}</p>}

            <div className="action-row">
              <button
                type="submit"
                className="primary-action small-btn"
                disabled={submitting}
              >
                {submitting
                  ? "Zapisywanie..."
                  : isRecurring
                    ? `Dodaj serię (${repeatCount} terminów)`
                    : "Zapisz zajęcia"}
              </button>
              <button
                type="button"
                className="secondary-action"
                onClick={() => setShowCreateForm(false)}
              >
                Anuluj
              </button>
            </div>
          </form>
        )}

        {error && <p className="panel-error">{error}</p>}

        {jumpTargetSession && (
          <div className="calendar-jump-banner">
            <span>
              {isGroupCalendarView ? (
                <>Brak zajęć grupowych w tym tygodniu.</>
              ) : (
                <>
                  Brak zajęć indywidualnych instruktora{" "}
                  <strong>
                    {selectedInstructor
                      ? `${selectedInstructor.first_name} ${selectedInstructor.last_name}`
                      : ""}
                  </strong>{" "}
                  w tym tygodniu.
                </>
              )}
            </span>
            <button
              type="button"
              className="secondary-action"
              onClick={() =>
                setWeekStart(
                  getMondayOfWeek(new Date(jumpTargetSession.start_time))
                )
              }
            >
              Przejdź do{" "}
              {new Date(jumpTargetSession.start_time).toLocaleDateString(
                "pl-PL"
              )}{" "}
              →
            </button>
          </div>
        )}

        {loading ? (
          <p className="panel-muted">Ładowanie kalendarza...</p>
        ) : (
          <div className="calendar-scroll">
            <div className="calendar-grid">
              {/* Nagłówek dni */}
              <div className="calendar-corner">Godz.</div>
              {weekDays.map((day, idx) => {
                const key = toLocalDateKey(day);
                const isToday = key === todayKey;
                return (
                  <div
                    key={key}
                    className={`calendar-day-header ${isToday ? "today" : ""}`}
                  >
                    <strong>{DAY_NAMES_SHORT[idx]}</strong>
                    <span>
                      {day.toLocaleDateString("pl-PL", {
                        day: "2-digit",
                        month: "2-digit",
                      })}
                    </span>
                  </div>
                );
              })}

              {/* Oś godzin co 15 min: 15:30 - 20:00 */}
              <div
                className="calendar-time-col"
                style={{ height: CALENDAR_HEIGHT_PX }}
              >
                {CALENDAR_SLOTS_15.map((slot) => (
                  <div
                    key={slot.start}
                    className={`calendar-time-slot ${
                      slot.isMajor ? "major-slot" : "minor-slot"
                    }`}
                    style={{ height: SLOT_15_HEIGHT_PX }}
                  >
                    <span>{slot.start}</span>
                  </div>
                ))}
                <div className="calendar-time-end-label">20:00</div>
              </div>

              {/* 7 kolumn dni */}
              {weekDays.map((day) => {
                const dayKey = toLocalDateKey(day);
                const isToday = dayKey === todayKey;
                const daySessions = calendarWeekSessions.filter((s) => {
                  const dt = new Date(s.start_time);
                  if (toLocalDateKey(dt) !== dayKey) return false;
                  const startMin = dt.getHours() * 60 + dt.getMinutes();
                  const endMin = startMin + s.duration_minutes;
                  return (
                    endMin > CALENDAR_START_MIN && startMin < CALENDAR_END_MIN
                  );
                });

                const layoutMap = computeOverlapLayout(
                  daySessions.map((s) => {
                    const dt = new Date(s.start_time);
                    const startMin = dt.getHours() * 60 + dt.getMinutes();
                    return {
                      id: s.id,
                      startMin: Math.max(startMin, CALENDAR_START_MIN),
                      endMin: Math.min(
                        startMin + s.duration_minutes,
                        CALENDAR_END_MIN
                      ),
                    };
                  })
                );

                return (
                  <div
                    key={dayKey}
                    className={`calendar-day-col ${isToday ? "today" : ""}`}
                    style={{ height: CALENDAR_HEIGHT_PX }}
                  >
                    {/* Tło: 18 klikalnych slotów po 15 min */}
                    {CALENDAR_SLOTS_15.map((slot) => (
                      <button
                        key={slot.start}
                        type="button"
                        className={`calendar-bg-slot ${
                          slot.isMajor ? "major-slot" : "minor-slot"
                        }`}
                        style={{ height: SLOT_15_HEIGHT_PX }}
                        disabled={!canCreate}
                        title={
                          canCreate
                            ? `Dodaj zajęcia ${dayKey} ${slot.start}`
                            : undefined
                        }
                        onClick={() => handleEmptySlotClick(day, slot.start)}
                      >
                        {canCreate && (
                          <span className="slot-add-hint">+ {slot.start}</span>
                        )}
                      </button>
                    ))}

                    {/* Kafelki umówionych zajęć */}
                    {daySessions.map((session) => {
                      const dt = new Date(session.start_time);
                      const startMin = dt.getHours() * 60 + dt.getMinutes();
                      const endMin = startMin + session.duration_minutes;
                      const clampedStart = Math.max(
                        startMin,
                        CALENDAR_START_MIN
                      );
                      const clampedEnd = Math.min(endMin, CALENDAR_END_MIN);

                      const topPct =
                        ((clampedStart - CALENDAR_START_MIN) /
                          CALENDAR_TOTAL_MIN) *
                        100;
                      const heightPct =
                        ((clampedEnd - clampedStart) / CALENDAR_TOTAL_MIN) *
                        100;

                      const placement = layoutMap.get(session.id) ?? {
                        col: 0,
                        totalCols: 1,
                      };
                      const widthPct = 100 / placement.totalCols;
                      const leftPct = placement.col * widthPct;

                      const primaryBooking = session.bookings[0];
                      const tileStatusClass = session.is_cancelled
                        ? "tile-cancelled"
                        : isGroupCalendarView
                          ? "tile-group"
                          : primaryBooking?.status === "ATTENDED"
                            ? "tile-attended"
                            : primaryBooking?.status === "NO_SHOW"
                              ? "tile-noshow"
                              : "tile-booked";

                      const tileTitle = isGroupCalendarView
                        ? (session.group_name ??
                          lessonTypeLabels[session.type] ??
                          session.type)
                        : primaryBooking
                          ? primaryBooking.client_name
                          : "Brak uczestnika";

                      const tileMeta = session.is_cancelled
                        ? "Odwołane"
                        : isGroupCalendarView
                          ? `${session.instructor_name} • ${session.bookings.length} os.`
                          : primaryBooking
                            ? primaryBooking.pass_total_lessons != null
                              ? `Lekcja ${
                                  primaryBooking.lesson_number ??
                                  (primaryBooking.pass_used_lessons != null
                                    ? primaryBooking.status === "ATTENDED" ||
                                      primaryBooking.status === "NO_SHOW"
                                      ? primaryBooking.pass_used_lessons
                                      : primaryBooking.pass_used_lessons + 1
                                    : 1)
                                }/${primaryBooking.pass_total_lessons}${
                                  primaryBooking.status === "NO_SHOW"
                                    ? " (nieob.)"
                                    : ""
                                }`
                              : "Bez karnetu"
                            : "Brak uczestnika";

                      return (
                        <button
                          key={session.id}
                          type="button"
                          className={`calendar-tile ${tileStatusClass}`}
                          style={{
                            top: `calc(${topPct}% + 2px)`,
                            height: `calc(${heightPct}% - 4px)`,
                            left: `calc(${leftPct}% + 3px)`,
                            width: `calc(${widthPct}% - 6px)`,
                            right: "auto",
                          }}
                          onClick={() => setSelectedSessionId(session.id)}
                          title="Kliknij, aby zarządzać obecnością, uczestnikami, terminem lub odwołać zajęcia"
                        >
                          <div className="tile-time">
                            {toLocalTimeHHMM(dt)}–
                            {formatEndTime(dt, session.duration_minutes)}
                          </div>
                          <div className="tile-client">{tileTitle}</div>
                          <div className="tile-meta">{tileMeta}</div>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {outOfRangeWeekSessions.length > 0 && (
          <div className="panel-note" style={{ marginTop: 14 }}>
            <strong>Zajęcia poza godzinami 15:30–20:00 w tym tygodniu:</strong>{" "}
            {outOfRangeWeekSessions.map((s) => (
              <button
                key={s.id}
                type="button"
                className="secondary-action"
                style={{ marginLeft: 8 }}
                onClick={() => setSelectedSessionId(s.id)}
              >
                {new Date(s.start_time).toLocaleString("pl-PL")}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* LISTA: NAJBLIŻSZE (LIMIT 10) / ARCHIWUM (Z SORTOWANIEM) / WSZYSTKIE */}
      <section className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>
              {listMode === "upcoming"
                ? "Najbliższe odbywające się zajęcia (limit 10)"
                : listMode === "archive"
                  ? "Archiwum zajęć (zakończone i odwołane)"
                  : "Wszystkie zajęcia"}
            </h3>
            <p className="panel-muted">
              {listMode === "upcoming"
                ? "Maksymalnie 10 najbliższych, nieodwołanych zajęć."
                : "Użyj paska sortowania lub kliknij nagłówki kolumn, aby posortować listę."}
            </p>
          </div>
          <div className="header-actions">
            <button
              type="button"
              className={
                listMode === "upcoming"
                  ? "primary-action small-btn"
                  : "secondary-action"
              }
              onClick={() => setListMode("upcoming")}
            >
              Najbliższe (max 10)
            </button>
            <button
              type="button"
              className={
                listMode === "archive"
                  ? "primary-action small-btn"
                  : "secondary-action"
              }
              onClick={() => setListMode("archive")}
            >
              Archiwum
            </button>
            <button
              type="button"
              className={
                listMode === "all"
                  ? "primary-action small-btn"
                  : "secondary-action"
              }
              onClick={() => setListMode("all")}
            >
              Wszystkie
            </button>
            <button
              type="button"
              className="secondary-action"
              onClick={() => setListInstructorOnly((prev) => !prev)}
            >
              {listInstructorOnly
                ? "Pokaż cały harmonogram"
                : isGroupCalendarView
                  ? "Tylko grupowe"
                  : "Tylko wybrany instruktor"}
            </button>
            <span className="count-pill">
              {listMode === "upcoming" && totalUpcomingCount > UPCOMING_LIMIT
                ? `${displayedListSessions.length} z ${totalUpcomingCount}`
                : `${displayedListSessions.length} zajęć`}
            </span>
          </div>
        </div>

        {/* Pasek sortowania dla Archiwum i Wszystkich */}
        {listMode !== "upcoming" && (
          <div className="sort-toolbar">
            <div className="sort-controls">
              <label className="sort-label">
                <span>Sortuj według:</span>
                <select
                  className="inline-select"
                  value={archiveSortField}
                  onChange={(e) =>
                    setArchiveSortField(e.target.value as ArchiveSortField)
                  }
                >
                  <option value="start_time">Termin / data</option>
                  <option value="type">Rodzaj zajęć</option>
                  <option value="participant">Uczestnik / grupa</option>
                  <option value="instructor">Instruktor</option>
                  <option value="facility">Obiekt</option>
                  <option value="status">Status</option>
                </select>
              </label>

              <button
                type="button"
                className="secondary-action"
                onClick={() =>
                  setArchiveSortDir((prev) => (prev === "asc" ? "desc" : "asc"))
                }
              >
                {archiveSortDir === "asc" ? "↑ Rosnąco" : "↓ Malejąco"}
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <p className="panel-muted">Ładowanie zajęć...</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>
                    {listMode !== "upcoming" ? (
                      <button
                        type="button"
                        className="sort-th-btn"
                        onClick={() => handleArchiveSortHeader("start_time")}
                      >
                        Termin{sortArrow("start_time")}
                      </button>
                    ) : (
                      "Termin"
                    )}
                  </th>
                  <th>Godziny</th>
                  <th>
                    {listMode !== "upcoming" ? (
                      <button
                        type="button"
                        className="sort-th-btn"
                        onClick={() => handleArchiveSortHeader("type")}
                      >
                        Typ{sortArrow("type")}
                      </button>
                    ) : (
                      "Typ"
                    )}
                  </th>
                  <th>
                    {listMode !== "upcoming" ? (
                      <button
                        type="button"
                        className="sort-th-btn"
                        onClick={() => handleArchiveSortHeader("participant")}
                      >
                        Uczestnik / Grupa{sortArrow("participant")}
                      </button>
                    ) : (
                      "Uczestnik / Grupa"
                    )}
                  </th>
                  <th>Nr lekcji</th>
                  <th>
                    {listMode !== "upcoming" ? (
                      <button
                        type="button"
                        className="sort-th-btn"
                        onClick={() => handleArchiveSortHeader("instructor")}
                      >
                        Instruktor{sortArrow("instructor")}
                      </button>
                    ) : (
                      "Instruktor"
                    )}
                  </th>
                  <th>
                    {listMode !== "upcoming" ? (
                      <button
                        type="button"
                        className="sort-th-btn"
                        onClick={() => handleArchiveSortHeader("facility")}
                      >
                        Obiekt{sortArrow("facility")}
                      </button>
                    ) : (
                      "Obiekt"
                    )}
                  </th>
                  <th>
                    {listMode !== "upcoming" ? (
                      <button
                        type="button"
                        className="sort-th-btn"
                        onClick={() => handleArchiveSortHeader("status")}
                      >
                        Status{sortArrow("status")}
                      </button>
                    ) : (
                      "Status"
                    )}
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayedListSessions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="empty-cell">
                      {listMode === "upcoming"
                        ? "Brak nadchodzących zajęć. Kliknij wolny slot w kalendarzu powyżej, aby zaplanować nowe zajęcia."
                        : "Brak zajęć do wyświetlenia w tym widoku."}
                    </td>
                  </tr>
                ) : (
                  displayedListSessions.map((session) => {
                    const dt = new Date(session.start_time);
                    const firstBooking = session.bookings[0];
                    const participantText = getParticipantLabel(session);

                    const lessonCounterText =
                      session.type === "INDIVIDUAL" && firstBooking
                        ? firstBooking.pass_total_lessons != null
                          ? `${
                              firstBooking.lesson_number ??
                              (firstBooking.pass_used_lessons != null
                                ? firstBooking.status === "ATTENDED" ||
                                  firstBooking.status === "NO_SHOW"
                                  ? firstBooking.pass_used_lessons
                                  : firstBooking.pass_used_lessons + 1
                                : 1)
                            }/${firstBooking.pass_total_lessons}`
                          : "brak karnetu"
                        : session.bookings.length > 0
                          ? `${session.bookings.length} zapisanych`
                          : "—";

                    return (
                      <tr
                        key={session.id}
                        className="clickable-row"
                        onClick={() => setSelectedSessionId(session.id)}
                        title="Kliknij, aby zarządzać tymi zajęciami"
                      >
                        <td>
                          <strong>{dt.toLocaleDateString("pl-PL")}</strong>
                          <div className="sub-text">
                            {formatRelativeDay(dt, nowDate)}
                          </div>
                        </td>
                        <td>
                          <strong>
                            {toLocalTimeHHMM(dt)} –{" "}
                            {formatEndTime(dt, session.duration_minutes)}
                          </strong>
                          <div className="sub-text">
                            {session.duration_minutes} min
                          </div>
                        </td>
                        <td>
                          <span
                            className={`status-badge ${
                              session.type === "INDIVIDUAL"
                                ? "badge-warn"
                                : "badge-info"
                            }`}
                          >
                            {lessonTypeLabels[session.type] ?? session.type}
                          </span>
                        </td>
                        <td>
                          <strong>{participantText}</strong>
                        </td>
                        <td>
                          <strong>{lessonCounterText}</strong>
                          {session.type === "INDIVIDUAL" &&
                            firstBooking?.client_phone && (
                              <div className="sub-text">
                                📞 {firstBooking.client_phone}
                              </div>
                            )}
                        </td>
                        <td>{session.instructor_name}</td>
                        <td>{session.facility_name}</td>
                        <td>
                          <span
                            className={`status-badge ${
                              session.is_cancelled
                                ? "badge-danger"
                                : "badge-active"
                            }`}
                          >
                            {session.is_cancelled ? "Odwołane" : "Aktywne"}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* OBIEKTY BASENOWE */}
      <section className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>Obiekty basenowe</h3>
            <p className="panel-muted">Dostępne pływalnie w bazie danych.</p>
          </div>
          <span className="count-pill">{facilities.length} obiektów</span>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nazwa</th>
                <th>Adres</th>
                <th>Miasto</th>
              </tr>
            </thead>
            <tbody>
              {facilities.length === 0 ? (
                <tr>
                  <td colSpan={3} className="empty-cell">
                    Brak obiektów w bazie danych.
                  </td>
                </tr>
              ) : (
                facilities.map((facility) => (
                  <tr key={facility.id}>
                    <td>
                      <strong>{facility.name}</strong>
                    </td>
                    <td>{facility.address ?? "—"}</td>
                    <td>{facility.city ?? "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* MODAL SZCZEGÓŁÓW KAFELKA ZAJĘĆ */}
      {activeModalSession && (
        <SessionTileModal
          key={activeModalSession.id}
          session={activeModalSession}
          allSessions={sessions}
          instructors={instructors}
          facilities={facilities}
          clients={clients}
          canManage={
            canCreate &&
            (!lockToInstructor ||
              !lockedInstructorId ||
              activeModalSession.instructor_id === lockedInstructorId)
          }
          lockInstructor={lockToInstructor}
          onClose={() => setSelectedSessionId(null)}
          onChanged={reloadSessionsAndData}
        />
      )}
    </div>
  );
}
