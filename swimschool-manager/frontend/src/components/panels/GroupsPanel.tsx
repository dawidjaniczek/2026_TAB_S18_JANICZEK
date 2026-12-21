import { Fragment, useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type {
  ClientItem,
  GroupItem,
  GroupLessonType,
  InstructorItem,
  SkillLevel,
} from "../../types/api";

const skillLabels: Record<SkillLevel, string> = {
  BEGINNER: "Początkujący",
  INTERMEDIATE: "Średniozaawansowany",
  ADVANCED: "Zaawansowany",
};

const skillOrder: Record<string, number> = {
  BEGINNER: 1,
  INTERMEDIATE: 2,
  ADVANCED: 3,
};

const lessonTypeLabels: Record<string, string> = {
  GROUP: "Grupowe",
  INDIVIDUAL: "Indywidualne",
  SEMI_INDIVIDUAL: "Półindywidualne",
  AQUAAEROBICS: "Aquaaerobik",
  SPECIAL_EVENT: "Wydarzenie specjalne",
};

type SortField = "name" | "lesson_type" | "instructor" | "skill" | "members";
type SortDirection = "asc" | "desc";

interface GroupFormState {
  lesson_type: GroupLessonType;
  name: string;
  target_skill_level: SkillLevel | "";
  min_age: string;
  max_age: string;
  max_participants: string;
  instructor_id: string;
  client_id: string;
}

const emptyGroupForm: GroupFormState = {
  lesson_type: "GROUP",
  name: "",
  target_skill_level: "BEGINNER",
  min_age: "",
  max_age: "",
  max_participants: "8",
  instructor_id: "",
  client_id: "",
};

interface GroupsPanelProps {
  heading?: string;
  canManage?: boolean;
  canCreate?: boolean;
}

function getPrimaryInstructorLabel(group: GroupItem): string {
  if (group.instructors.length === 0) return "";
  return group.instructors
    .map((inst) => `${inst.first_name} ${inst.last_name}`)
    .join(", ");
}

export function GroupsPanel({
  heading = "Grupy pływackie",
  canManage = false,
  canCreate,
}: GroupsPanelProps) {
  const allowCreate = canCreate ?? canManage;
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [instructors, setInstructors] = useState<InstructorItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filter & sort state
  const [typeFilter, setTypeFilter] = useState<"ALL" | "GROUP" | "INDIVIDUAL">(
    "ALL"
  );
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortDir, setSortDir] = useState<SortDirection>("asc");

  // Expanded group details
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);
  const [selectedInstructorByGroup, setSelectedInstructorByGroup] = useState<
    Record<string, string>
  >({});
  const [selectedClientByGroup, setSelectedClientByGroup] = useState<
    Record<string, string>
  >({});

  // Create / edit group form
  const [showForm, setShowForm] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [form, setForm] = useState<GroupFormState>(emptyGroupForm);
  const [saving, setSaving] = useState(false);

  async function reloadGroups() {
    try {
      const data = await api.getGroups();
      setGroups(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się pobrać grup pływackich."
      );
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([api.getGroups(), api.getInstructors(), api.getClients()])
      .then(([groupsData, instructorsData, clientsData]) => {
        if (!active) return;
        setGroups(groupsData);
        setInstructors(instructorsData);
        setClients(clientsData);
        setError(null);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Nie udało się pobrać danych o grupach."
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

  function handleSortHeader(field: SortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  }

  function sortIndicator(field: SortField): string {
    if (sortField !== field) return " ⇅";
    return sortDir === "asc" ? " ▲" : " ▼";
  }

  const displayedGroups = useMemo(() => {
    const filtered =
      typeFilter === "ALL"
        ? groups
        : groups.filter((g) => g.lesson_type === typeFilter);

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case "name":
          cmp = a.name.localeCompare(b.name, "pl", { sensitivity: "base" });
          break;
        case "lesson_type": {
          const la = lessonTypeLabels[a.lesson_type] ?? a.lesson_type;
          const lb = lessonTypeLabels[b.lesson_type] ?? b.lesson_type;
          cmp = la.localeCompare(lb, "pl", { sensitivity: "base" });
          break;
        }
        case "instructor": {
          const ia = getPrimaryInstructorLabel(a) || "zzz";
          const ib = getPrimaryInstructorLabel(b) || "zzz";
          cmp = ia.localeCompare(ib, "pl", { sensitivity: "base" });
          break;
        }
        case "skill": {
          const sa = a.target_skill_level
            ? (skillOrder[a.target_skill_level] ?? 99)
            : 99;
          const sb = b.target_skill_level
            ? (skillOrder[b.target_skill_level] ?? 99)
            : 99;
          cmp = sa - sb;
          break;
        }
        case "members":
          cmp = a.members.length - b.members.length;
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return sorted;
  }, [groups, typeFilter, sortField, sortDir]);

  // --- CREATE / EDIT GROUP ---

  function openAddForm() {
    if (!allowCreate) return;
    setEditingGroupId(null);
    setForm({
      ...emptyGroupForm,
      instructor_id: instructors[0]?.id ?? "",
      client_id: clients[0]?.id ?? "",
    });
    setShowForm(true);
    setError(null);
    setSuccess(null);
  }

  function openEditForm(group: GroupItem) {
    setEditingGroupId(group.id);
    setForm({
      lesson_type: group.lesson_type === "INDIVIDUAL" ? "INDIVIDUAL" : "GROUP",
      name: group.name,
      target_skill_level: group.target_skill_level ?? "",
      min_age: group.min_age != null ? String(group.min_age) : "",
      max_age: group.max_age != null ? String(group.max_age) : "",
      max_participants:
        group.max_participants != null ? String(group.max_participants) : "",
      instructor_id: group.instructors[0]?.id ?? "",
      client_id: group.members[0]?.client_id ?? "",
    });
    setShowForm(true);
    setError(null);
    setSuccess(null);
  }

  function closeForm() {
    setShowForm(false);
    setEditingGroupId(null);
    setForm(emptyGroupForm);
  }

  const selectedClientForIndividual = clients.find(
    (c) => c.id === form.client_id
  );
  const autoIndividualName = selectedClientForIndividual
    ? `${selectedClientForIndividual.first_name} ${selectedClientForIndividual.last_name}`
    : "";

  async function handleSubmitGroup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!editingGroupId && !allowCreate) {
      setError("Brak uprawnień do tworzenia nowych grup.");
      return;
    }

    if (form.lesson_type === "GROUP" && !form.name.trim()) {
      setError("Podaj nazwę grupy.");
      return;
    }
    if (form.lesson_type === "INDIVIDUAL" && !editingGroupId && !form.client_id) {
      setError(
        "Dla zajęć indywidualnych wybierz kursanta (jego imię i nazwisko będzie nazwą grupy)."
      );
      return;
    }

    try {
      setSaving(true);
      if (editingGroupId) {
        await api.updateGroup(editingGroupId, {
          lesson_type: form.lesson_type,
          name:
            form.lesson_type === "INDIVIDUAL"
              ? autoIndividualName || form.name.trim()
              : form.name.trim(),
          target_skill_level: form.target_skill_level || null,
          min_age:
            form.lesson_type === "GROUP" && form.min_age
              ? Number(form.min_age)
              : null,
          max_age:
            form.lesson_type === "GROUP" && form.max_age
              ? Number(form.max_age)
              : null,
          max_participants:
            form.lesson_type === "INDIVIDUAL"
              ? 1
              : form.max_participants
                ? Number(form.max_participants)
                : null,
        });
        setSuccess("Zapisano zmiany w grupie.");
      } else {
        await api.createGroup({
          lesson_type: form.lesson_type,
          name:
            form.lesson_type === "INDIVIDUAL"
              ? autoIndividualName
              : form.name.trim(),
          target_skill_level: form.target_skill_level || null,
          min_age:
            form.lesson_type === "GROUP" && form.min_age
              ? Number(form.min_age)
              : null,
          max_age:
            form.lesson_type === "GROUP" && form.max_age
              ? Number(form.max_age)
              : null,
          max_participants:
            form.lesson_type === "INDIVIDUAL"
              ? 1
              : form.max_participants
                ? Number(form.max_participants)
                : null,
          instructor_id: form.instructor_id || null,
          client_id:
            form.lesson_type === "INDIVIDUAL" ? form.client_id || null : null,
        });
        setSuccess(
          form.lesson_type === "INDIVIDUAL"
            ? `Utworzono zajęcia indywidualne: ${autoIndividualName}.`
            : `Utworzono grupę: ${form.name.trim()}.`
        );
      }

      closeForm();
      await reloadGroups();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Nie udało się zapisać grupy."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteGroup(group: GroupItem) {
    if (
      !window.confirm(
        `Czy na pewno chcesz usunąć grupę „${group.name}”? Zostaną usunięte przypisania kursantów i instruktorów do tej grupy.`
      )
    ) {
      return;
    }
    try {
      setError(null);
      setSuccess(null);
      await api.deleteGroup(group.id);
      if (expandedGroupId === group.id) setExpandedGroupId(null);
      if (editingGroupId === group.id) closeForm();
      setSuccess(`Usunięto grupę „${group.name}”.`);
      await reloadGroups();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Nie udało się usunąć grupy."
      );
    }
  }

  // --- ASSIGN / REMOVE INSTRUCTORS & MEMBERS ---

  function replaceGroupInState(updated: GroupItem) {
    setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
  }

  async function handleAssignInstructor(group: GroupItem) {
    const available = instructors.filter(
      (inst) => !group.instructors.some((assigned) => assigned.id === inst.id)
    );
    const chosenId = selectedInstructorByGroup[group.id] || available[0]?.id;
    if (!chosenId) return;

    try {
      setError(null);
      setSuccess(null);
      const updated = await api.assignGroupInstructor(group.id, chosenId);
      replaceGroupInState(updated);
      setSelectedInstructorByGroup((prev) => ({ ...prev, [group.id]: "" }));
      setSuccess("Przypisano instruktora prowadzącego do grupy.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się przypisać instruktora."
      );
    }
  }

  async function handleRemoveInstructor(groupId: string, instructorId: string) {
    try {
      setError(null);
      setSuccess(null);
      const updated = await api.removeGroupInstructor(groupId, instructorId);
      replaceGroupInState(updated);
      setSuccess("Usunięto instruktora z grupy.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się usunąć instruktora z grupy."
      );
    }
  }

  async function handleAddMember(group: GroupItem) {
    const available = clients.filter(
      (client) => !group.members.some((m) => m.client_id === client.id)
    );
    const chosenId = selectedClientByGroup[group.id] || available[0]?.id;
    if (!chosenId) return;

    try {
      setError(null);
      setSuccess(null);
      const updated = await api.addGroupMember(group.id, chosenId);
      replaceGroupInState(updated);
      setSelectedClientByGroup((prev) => ({ ...prev, [group.id]: "" }));
      setSuccess(
        updated.lesson_type === "INDIVIDUAL"
          ? `Przypisano kursanta i ustawiono nazwę zajęć indywidualnych na: ${updated.name}.`
          : "Dodano kursanta do grupy."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się dodać kursanta do grupy."
      );
    }
  }

  async function handleRemoveMember(groupId: string, clientId: string) {
    try {
      setError(null);
      setSuccess(null);
      const updated = await api.removeGroupMember(groupId, clientId);
      replaceGroupInState(updated);
      setSuccess("Wypisano kursanta z grupy.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się usunąć kursanta z grupy."
      );
    }
  }

  return (
    <div className="panel-card">
      <div className="panel-card-header">
        <div>
          <h3>{heading}</h3>
          <p className="panel-muted">
            Kliknij wiersz grupy, aby zarządzać przypisanymi{" "}
            <strong>kursantami</strong> oraz{" "}
            <strong>instruktorami prowadzącymi</strong>.
          </p>
        </div>
        <div className="header-actions">
          <span className="count-pill">{displayedGroups.length} grup</span>
          {allowCreate && (
            <button
              type="button"
              className="primary-action small-btn"
              onClick={showForm && !editingGroupId ? closeForm : openAddForm}
            >
              {showForm && !editingGroupId ? "Zamknij" : "+ Dodaj grupę"}
            </button>
          )}
        </div>
      </div>

      {/* Pasek filtrowania i sortowania */}
      <div className="sort-toolbar">
        <div className="sort-controls">
          <label className="sort-label">
            <span>Rodzaj:</span>
            <select
              className="inline-select"
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(
                  e.target.value as "ALL" | "GROUP" | "INDIVIDUAL"
                )
              }
            >
              <option value="ALL">Wszystkie</option>
              <option value="GROUP">Grupowe</option>
              <option value="INDIVIDUAL">Indywidualne</option>
            </select>
          </label>

          <label className="sort-label">
            <span>Sortuj według:</span>
            <select
              className="inline-select"
              value={sortField}
              onChange={(e) => setSortField(e.target.value as SortField)}
            >
              <option value="name">Nazwa grupy</option>
              <option value="lesson_type">Rodzaj zajęć</option>
              <option value="instructor">Instruktor prowadzący</option>
              <option value="skill">Poziom docelowy</option>
              <option value="members">Liczba uczestników</option>
            </select>
          </label>

          <button
            type="button"
            className="secondary-action"
            onClick={() =>
              setSortDir((prev) => (prev === "asc" ? "desc" : "asc"))
            }
          >
            {sortDir === "asc" ? "↑ Rosnąco" : "↓ Malejąco"}
          </button>
        </div>
      </div>

      {/* Formularz dodawania / edycji grupy */}
      {showForm && (editingGroupId ? canManage : allowCreate) && (
        <form className="panel-form sub-form-box" onSubmit={handleSubmitGroup}>
          <h4>
            {editingGroupId
              ? "Edytuj grupę pływacką"
              : "Nowa grupa / zajęcia indywidualne"}
          </h4>

          <div className="form-grid">
            <label className="form-field">
              <span>Rodzaj zajęć *</span>
              <select
                value={form.lesson_type}
                onChange={(e) => {
                  const nextType = e.target.value as GroupLessonType;
                  setForm((prev) => ({
                    ...prev,
                    lesson_type: nextType,
                    max_participants:
                      nextType === "INDIVIDUAL"
                        ? "1"
                        : prev.max_participants === "1"
                          ? "8"
                          : prev.max_participants,
                  }));
                }}
              >
                <option value="GROUP">Grupowe</option>
                <option value="INDIVIDUAL">Indywidualne</option>
              </select>
            </label>

            {form.lesson_type === "INDIVIDUAL" && !editingGroupId ? (
              <label className="form-field">
                <span>Kursant (nazwa grupy = imię i nazwisko) *</span>
                <select
                  value={form.client_id}
                  onChange={(e) => {
                    const nextClientId = e.target.value;
                    const found = clients.find((c) => c.id === nextClientId);
                    setForm((prev) => ({
                      ...prev,
                      client_id: nextClientId,
                      target_skill_level:
                        found?.skill_level ?? prev.target_skill_level,
                    }));
                  }}
                  required
                >
                  <option value="">-- Wybierz kursanta --</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.first_name} {c.last_name} ({skillLabels[c.skill_level]})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="form-field">
                <span>
                  {form.lesson_type === "INDIVIDUAL"
                    ? "Nazwa (automatyczna z kursanta)"
                    : "Nazwa grupy *"}
                </span>
                <input
                  type="text"
                  value={
                    form.lesson_type === "INDIVIDUAL"
                      ? autoIndividualName || form.name
                      : form.name
                  }
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  disabled={form.lesson_type === "INDIVIDUAL"}
                  placeholder="np. Grupa Średniozaawansowana B"
                  required={form.lesson_type === "GROUP"}
                />
              </label>
            )}

            {form.lesson_type === "INDIVIDUAL" && !editingGroupId && (
              <label className="form-field">
                <span>Nazwa grupy (automatyczna)</span>
                <input
                  type="text"
                  value={autoIndividualName || "Wybierz kursanta..."}
                  readOnly
                  disabled
                />
              </label>
            )}

            <label className="form-field">
              <span>Poziom docelowy</span>
              <select
                value={form.target_skill_level}
                onChange={(e) =>
                  setForm({
                    ...form,
                    target_skill_level: e.target.value as SkillLevel | "",
                  })
                }
              >
                <option value="">Dowolny</option>
                <option value="BEGINNER">Początkujący</option>
                <option value="INTERMEDIATE">Średniozaawansowany</option>
                <option value="ADVANCED">Zaawansowany</option>
              </select>
            </label>

            {!editingGroupId && (
              <label className="form-field">
                <span>Instruktor prowadzący</span>
                <select
                  value={form.instructor_id}
                  onChange={(e) =>
                    setForm({ ...form, instructor_id: e.target.value })
                  }
                >
                  <option value="">Nie przypisuj na razie</option>
                  {instructors.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.first_name} {inst.last_name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {form.lesson_type === "GROUP" && (
              <>
                <label className="form-field">
                  <span>Limit miejsc</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={form.max_participants}
                    onChange={(e) =>
                      setForm({ ...form, max_participants: e.target.value })
                    }
                  />
                </label>
                <label className="form-field">
                  <span>Wiek od (opcjonalnie)</span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={form.min_age}
                    onChange={(e) =>
                      setForm({ ...form, min_age: e.target.value })
                    }
                  />
                </label>
                <label className="form-field">
                  <span>Wiek do (opcjonalnie)</span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={form.max_age}
                    onChange={(e) =>
                      setForm({ ...form, max_age: e.target.value })
                    }
                  />
                </label>
              </>
            )}
          </div>

          <div className="action-row">
            <button
              type="submit"
              className="primary-action small-btn"
              disabled={saving}
            >
              {saving
                ? "Zapisywanie..."
                : editingGroupId
                  ? "Zapisz zmiany"
                  : "Utwórz grupę"}
            </button>
            <button
              type="button"
              className="secondary-action"
              onClick={closeForm}
            >
              Anuluj
            </button>
          </div>
        </form>
      )}

      {error && <p className="panel-error">{error}</p>}
      {success && <p className="panel-success">{success}</p>}

      {loading ? (
        <p className="panel-muted">Ładowanie grup...</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>
                  <button
                    type="button"
                    className="sort-th-btn"
                    onClick={() => handleSortHeader("name")}
                  >
                    Nazwa grupy{sortIndicator("name")}
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    className="sort-th-btn"
                    onClick={() => handleSortHeader("lesson_type")}
                  >
                    Rodzaj zajęć{sortIndicator("lesson_type")}
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    className="sort-th-btn"
                    onClick={() => handleSortHeader("instructor")}
                  >
                    Instruktor prowadzący{sortIndicator("instructor")}
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    className="sort-th-btn"
                    onClick={() => handleSortHeader("skill")}
                  >
                    Poziom{sortIndicator("skill")}
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    className="sort-th-btn"
                    onClick={() => handleSortHeader("members")}
                  >
                    Uczestnicy{sortIndicator("members")}
                  </button>
                </th>
                <th>Akcje</th>
              </tr>
            </thead>
            <tbody>
              {displayedGroups.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    Brak grup spełniających kryteria.
                  </td>
                </tr>
              ) : (
                displayedGroups.map((group) => {
                  const isExpanded = expandedGroupId === group.id;
                  const instructorLabel = getPrimaryInstructorLabel(group);
                  const availableInstructors = instructors.filter(
                    (inst) =>
                      !group.instructors.some((assigned) => assigned.id === inst.id)
                  );
                  const availableClients = clients.filter(
                    (client) =>
                      !group.members.some((m) => m.client_id === client.id)
                  );
                  const individualFull =
                    group.lesson_type === "INDIVIDUAL" &&
                    group.members.length >= 1;
                  const groupFull =
                    group.max_participants != null &&
                    group.members.length >= group.max_participants;

                  return (
                    <Fragment key={group.id}>
                      <tr
                        className={`clickable-row ${isExpanded ? "expanded" : ""}`}
                        onClick={() =>
                          setExpandedGroupId(isExpanded ? null : group.id)
                        }
                      >
                        <td>
                          <div className="expandable-name">
                            <span className="expand-chevron">
                              {isExpanded ? "▾" : "▸"}
                            </span>
                            <div>
                              <strong>{group.name}</strong>
                              {group.min_age != null &&
                                group.max_age != null && (
                                  <div className="sub-text">
                                    Wiek: {group.min_age}–{group.max_age} lat
                                  </div>
                                )}
                            </div>
                          </div>
                        </td>
                        <td>
                          <span
                            className={`status-badge ${
                              group.lesson_type === "INDIVIDUAL"
                                ? "badge-warn"
                                : "badge-info"
                            }`}
                          >
                            {lessonTypeLabels[group.lesson_type] ??
                              group.lesson_type}
                          </span>
                        </td>
                        <td>
                          {instructorLabel ? (
                            <strong>{instructorLabel}</strong>
                          ) : (
                            <span className="sub-text">Nieprzypisany</span>
                          )}
                        </td>
                        <td>
                          <span className="status-badge badge-active">
                            {group.target_skill_level
                              ? (skillLabels[group.target_skill_level] ??
                                group.target_skill_level)
                              : "Dowolny"}
                          </span>
                        </td>
                        <td>
                          <strong>
                            {group.members.length}
                            {group.max_participants != null
                              ? ` / ${group.max_participants}`
                              : ""}
                          </strong>
                        </td>
                        <td>
                          <div
                            className="action-row"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              className="secondary-action"
                              onClick={() =>
                                setExpandedGroupId(isExpanded ? null : group.id)
                              }
                            >
                              {isExpanded
                                ? "Zwiń"
                                : canManage
                                  ? "Skład / Instruktor"
                                  : "Szczegóły"}
                            </button>
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  className="secondary-action"
                                  onClick={() => openEditForm(group)}
                                >
                                  Edytuj
                                </button>
                                <button
                                  type="button"
                                  className="danger-action"
                                  onClick={() => handleDeleteGroup(group)}
                                >
                                  Usuń
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="expanded-detail-row">
                          <td colSpan={6}>
                            <div className="client-drawer">
                              <div className="drawer-columns">
                                {/* INSTRUKTORZY PROWADZĄCY */}
                                <section className="drawer-section">
                                  <div className="drawer-section-header">
                                    <h4>
                                      Instruktorzy prowadzący (
                                      {group.instructors.length})
                                    </h4>
                                  </div>

                                  {group.instructors.length === 0 ? (
                                    <p className="panel-muted">
                                      Brak przypisanego instruktora prowadzącego.
                                    </p>
                                  ) : (
                                    <div className="drawer-list">
                                      {group.instructors.map((inst) => (
                                        <div
                                          key={inst.id}
                                          className="drawer-item-card"
                                        >
                                          <div className="drawer-item-head">
                                            <div>
                                              <strong>
                                                {inst.first_name}{" "}
                                                {inst.last_name}
                                              </strong>
                                              <div className="sub-text">
                                                {inst.email}
                                              </div>
                                            </div>
                                            {canManage && (
                                              <button
                                                type="button"
                                                className="danger-action"
                                                onClick={() =>
                                                  handleRemoveInstructor(
                                                    group.id,
                                                    inst.id
                                                  )
                                                }
                                              >
                                                Usuń
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  {canManage &&
                                    availableInstructors.length > 0 && (
                                      <div className="assign-inline-row">
                                        <select
                                          className="inline-select"
                                          value={
                                            selectedInstructorByGroup[
                                              group.id
                                            ] || availableInstructors[0].id
                                          }
                                          onChange={(e) =>
                                            setSelectedInstructorByGroup(
                                              (prev) => ({
                                                ...prev,
                                                [group.id]: e.target.value,
                                              })
                                            )
                                          }
                                        >
                                          {availableInstructors.map((inst) => (
                                            <option
                                              key={inst.id}
                                              value={inst.id}
                                            >
                                              {inst.first_name} {inst.last_name}
                                            </option>
                                          ))}
                                        </select>
                                        <button
                                          type="button"
                                          className="primary-action small-btn"
                                          onClick={() =>
                                            handleAssignInstructor(group)
                                          }
                                        >
                                          + Przypisz instruktora
                                        </button>
                                      </div>
                                    )}
                                </section>

                                {/* KURSANCi / UŻYTKOWNICY W GRUPIE */}
                                <section className="drawer-section">
                                  <div className="drawer-section-header">
                                    <h4>
                                      Kursanci w grupie ({group.members.length}
                                      {group.max_participants != null
                                        ? ` / ${group.max_participants}`
                                        : ""}
                                      )
                                    </h4>
                                  </div>

                                  {group.lesson_type === "INDIVIDUAL" && (
                                    <p className="panel-muted">
                                      Zajęcia indywidualne — nazwa grupy
                                      odpowiada imieniu i nazwisku przypisanego
                                      kursanta.
                                    </p>
                                  )}

                                  {group.members.length === 0 ? (
                                    <p className="panel-muted">
                                      Brak kursantów przypisanych do tej grupy.
                                    </p>
                                  ) : (
                                    <div className="drawer-list">
                                      {group.members.map((member) => (
                                        <div
                                          key={member.membership_id}
                                          className="drawer-item-card"
                                        >
                                          <div className="drawer-item-head">
                                            <div>
                                              <strong>
                                                {member.first_name}{" "}
                                                {member.last_name}
                                              </strong>
                                              <div className="sub-text">
                                                Tel: {member.phone} •{" "}
                                                {skillLabels[member.skill_level]}
                                              </div>
                                            </div>
                                            {canManage && (
                                              <button
                                                type="button"
                                                className="danger-action"
                                                onClick={() =>
                                                  handleRemoveMember(
                                                    group.id,
                                                    member.client_id
                                                  )
                                                }
                                              >
                                                Usuń
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  {canManage &&
                                    availableClients.length > 0 &&
                                    !individualFull &&
                                    !groupFull && (
                                      <div className="assign-inline-row">
                                        <select
                                          className="inline-select"
                                          value={
                                            selectedClientByGroup[group.id] ||
                                            availableClients[0].id
                                          }
                                          onChange={(e) =>
                                            setSelectedClientByGroup(
                                              (prev) => ({
                                                ...prev,
                                                [group.id]: e.target.value,
                                              })
                                            )
                                          }
                                        >
                                          {availableClients.map((client) => (
                                            <option
                                              key={client.id}
                                              value={client.id}
                                            >
                                              {client.first_name}{" "}
                                              {client.last_name}
                                            </option>
                                          ))}
                                        </select>
                                        <button
                                          type="button"
                                          className="primary-action small-btn"
                                          onClick={() => handleAddMember(group)}
                                        >
                                          + Dodaj kursanta
                                        </button>
                                      </div>
                                    )}
                                </section>
                              </div>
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
      )}
    </div>
  );
}
