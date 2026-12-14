import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { api } from "../../api/client";
import type {
  InstructorItem,
  InstructorQualificationItem,
  InstructorSkillItem,
  LessonType,
  SkillLevel,
} from "../../types/api";
import {
  ALLOWED_DOC_ACCEPT,
  ALLOWED_DOC_ERROR,
  isAllowedDocumentFile,
} from "./calendarUtils";

const lessonTypeLabels: Record<LessonType, string> = {
  INDIVIDUAL: "Indywidualne",
  SEMI_INDIVIDUAL: "Półindywidualne",
  GROUP: "Grupowe",
  AQUAAEROBICS: "Aquaaerobik",
  SPECIAL_EVENT: "Wydarzenie specjalne",
};

const skillLevelLabels: Record<SkillLevel, string> = {
  BEGINNER: "Początkujący",
  INTERMEDIATE: "Średniozaawansowany",
  ADVANCED: "Zaawansowany",
};

interface InstructorQualificationsDrawerProps {
  instructor: InstructorItem;
}

export function InstructorQualificationsDrawer({
  instructor,
}: InstructorQualificationsDrawerProps) {
  const [qualifications, setQualifications] = useState<
    InstructorQualificationItem[]
  >([]);
  const [skills, setSkills] = useState<InstructorSkillItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Add form state
  const [showAdd, setShowAdd] = useState(false);
  const [newSkillId, setNewSkillId] = useState("");
  const [newLessonType, setNewLessonType] = useState<LessonType>("GROUP");
  const [newSkillLevel, setNewSkillLevel] = useState<SkillLevel>("BEGINNER");
  const [newValidFrom, setNewValidFrom] = useState("");
  const [newValidUntil, setNewValidUntil] = useState("");
  const [newFile, setNewFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  // Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSkillId, setEditSkillId] = useState("");
  const [editLessonType, setEditLessonType] = useState<LessonType>("GROUP");
  const [editSkillLevel, setEditSkillLevel] = useState<SkillLevel>("BEGINNER");
  const [editValidFrom, setEditValidFrom] = useState("");
  const [editValidUntil, setEditValidUntil] = useState("");
  const [editFile, setEditFile] = useState<File | null>(null);

  const [uploadingId, setUploadingId] = useState<string | null>(null);

  async function reloadQualifications() {
    try {
      const data = await api.getInstructorQualifications(instructor.id);
      setQualifications(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się pobrać kwalifikacji instruktora."
      );
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getInstructorQualifications(instructor.id),
      api.getInstructorSkills(),
    ])
      .then(([qualsData, skillsData]) => {
        if (!active) return;
        setQualifications(qualsData);
        setSkills(skillsData);
        if (skillsData.length > 0) {
          setNewSkillId((prev) => prev || skillsData[0].id);
        }
        setError(null);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Nie udało się pobrać kwalifikacji instruktora."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [instructor.id]);

  function handlePickNewFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!file) return;
    if (!isAllowedDocumentFile(file)) {
      setError(ALLOWED_DOC_ERROR);
      return;
    }
    setError(null);
    setNewFile(file);
  }

  function handlePickEditFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!file) return;
    if (!isAllowedDocumentFile(file)) {
      setError(ALLOWED_DOC_ERROR);
      return;
    }
    setError(null);
    setEditFile(file);
  }

  async function handleQuickUpload(
    qualId: string,
    e: ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!isAllowedDocumentFile(file)) {
      setError(ALLOWED_DOC_ERROR);
      return;
    }

    try {
      setUploadingId(qualId);
      setError(null);
      setFeedback(null);
      await api.uploadQualificationFile(qualId, file);
      setFeedback(`Wgrano dokument kwalifikacji: ${file.name}`);
      await reloadQualifications();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się wgrać pliku kwalifikacji."
      );
    } finally {
      setUploadingId(null);
    }
  }

  async function handleDownload(qual: InstructorQualificationItem) {
    try {
      setError(null);
      await api.downloadQualificationFile(
        qual.id,
        qual.file_name || `${qual.skill_code}.pdf`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się pobrać pliku kwalifikacji."
      );
    }
  }

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const chosenSkillId = newSkillId || skills[0]?.id;
    if (!chosenSkillId) {
      setError("Wybierz rodzaj kwalifikacji.");
      return;
    }

    try {
      setSaving(true);
      setError(null);
      setFeedback(null);
      const created = await api.createInstructorQualification(instructor.id, {
        instructor_skill_id: chosenSkillId,
        lesson_type: newLessonType,
        skill_level: newSkillLevel,
        valid_from: newValidFrom || null,
        valid_until: newValidUntil || null,
      });

      if (newFile) {
        await api.uploadQualificationFile(created.id, newFile);
      }

      setNewValidFrom("");
      setNewValidUntil("");
      setNewFile(null);
      setShowAdd(false);
      setFeedback(
        newFile
          ? `Dodano kwalifikację i wgrano plik: ${newFile.name}`
          : "Dodano kwalifikację instruktora."
      );
      await reloadQualifications();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się dodać kwalifikacji."
      );
    } finally {
      setSaving(false);
    }
  }

  function startEdit(qual: InstructorQualificationItem) {
    setEditingId(qual.id);
    setEditSkillId(qual.instructor_skill_id);
    setEditLessonType(qual.lesson_type);
    setEditSkillLevel(qual.skill_level);
    setEditValidFrom(qual.valid_from ?? "");
    setEditValidUntil(qual.valid_until ?? "");
    setEditFile(null);
  }

  async function handleSaveEdit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingId) return;
    try {
      setSaving(true);
      setError(null);
      setFeedback(null);
      await api.updateInstructorQualification(editingId, {
        instructor_skill_id: editSkillId,
        lesson_type: editLessonType,
        skill_level: editSkillLevel,
        valid_from: editValidFrom || null,
        valid_until: editValidUntil || null,
      });

      if (editFile) {
        await api.uploadQualificationFile(editingId, editFile);
      }

      setEditingId(null);
      setEditFile(null);
      setFeedback("Zapisano zmiany w kwalifikacji.");
      await reloadQualifications();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się zapisać kwalifikacji."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(qualId: string) {
    if (!window.confirm("Czy na pewno chcesz usunąć tę kwalifikację?")) {
      return;
    }
    try {
      setError(null);
      setFeedback(null);
      await api.deleteInstructorQualification(qualId);
      if (editingId === qualId) setEditingId(null);
      setFeedback("Usunięto kwalifikację.");
      await reloadQualifications();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się usunąć kwalifikacji."
      );
    }
  }

  if (loading) {
    return (
      <div className="client-drawer">
        <p className="panel-muted">Ładowanie kwalifikacji instruktora...</p>
      </div>
    );
  }

  return (
    <div className="client-drawer">
      <div className="client-drawer-top">
        <strong>
          Kwalifikacje i certyfikaty instruktora: {instructor.first_name}{" "}
          {instructor.last_name}
        </strong>
      </div>

      {error && <p className="panel-error">{error}</p>}
      {feedback && <p className="panel-success">{feedback}</p>}

      <section className="drawer-section">
        <div className="drawer-section-header">
          <h4>Kwalifikacje ({qualifications.length})</h4>
          <button
            type="button"
            className="secondary-action"
            onClick={() => setShowAdd((prev) => !prev)}
          >
            {showAdd ? "Zamknij" : "+ Dodaj kwalifikację"}
          </button>
        </div>

        {showAdd && (
          <form className="compact-form" onSubmit={handleCreate}>
            <div className="compact-form-grid">
              <label className="form-field">
                <span>Kwalifikacja / uprawnienie *</span>
                <select
                  value={newSkillId}
                  onChange={(e) => setNewSkillId(e.target.value)}
                  required
                >
                  {skills.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field">
                <span>Rodzaj zajęć</span>
                <select
                  value={newLessonType}
                  onChange={(e) =>
                    setNewLessonType(e.target.value as LessonType)
                  }
                >
                  {Object.entries(lessonTypeLabels).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field">
                <span>Poziom</span>
                <select
                  value={newSkillLevel}
                  onChange={(e) =>
                    setNewSkillLevel(e.target.value as SkillLevel)
                  }
                >
                  {Object.entries(skillLevelLabels).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field">
                <span>Ważne od</span>
                <input
                  type="date"
                  value={newValidFrom}
                  onChange={(e) => setNewValidFrom(e.target.value)}
                />
              </label>

              <label className="form-field">
                <span>Ważne do</span>
                <input
                  type="date"
                  value={newValidUntil}
                  onChange={(e) => setNewValidUntil(e.target.value)}
                />
              </label>
            </div>

            <div className="file-picker-row">
              <label className="file-picker-button">
                <span>📁 Wybierz plik z dysku</span>
                <input
                  type="file"
                  accept={ALLOWED_DOC_ACCEPT}
                  onChange={handlePickNewFile}
                  hidden
                />
              </label>
              {newFile ? (
                <span className="file-picked-name">
                  Wybrano: <strong>{newFile.name}</strong>
                  <button
                    type="button"
                    className="link-clear-btn"
                    onClick={() => setNewFile(null)}
                  >
                    ✕
                  </button>
                </span>
              ) : (
                <span className="sub-text">
                  Dozwolone formaty: zdjęcie (JPG, PNG, WEBP, GIF, BMP), PDF,
                  DOC/DOCX
                </span>
              )}
            </div>

            <div className="action-row">
              <button
                type="submit"
                className="primary-action small-btn"
                disabled={saving}
              >
                {saving ? "Zapisywanie..." : "Dodaj kwalifikację"}
              </button>
            </div>
          </form>
        )}

        {qualifications.length === 0 ? (
          <p className="panel-muted">
            Ten instruktor nie ma jeszcze przypisanych kwalifikacji.
          </p>
        ) : (
          <div className="drawer-list">
            {qualifications.map((qual) => (
              <div key={qual.id} className="drawer-item-card">
                {editingId === qual.id ? (
                  <form className="compact-form" onSubmit={handleSaveEdit}>
                    <div className="compact-form-grid">
                      <label className="form-field">
                        <span>Kwalifikacja *</span>
                        <select
                          value={editSkillId}
                          onChange={(e) => setEditSkillId(e.target.value)}
                          required
                        >
                          {skills.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.code})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="form-field">
                        <span>Rodzaj zajęć</span>
                        <select
                          value={editLessonType}
                          onChange={(e) =>
                            setEditLessonType(e.target.value as LessonType)
                          }
                        >
                          {Object.entries(lessonTypeLabels).map(
                            ([val, label]) => (
                              <option key={val} value={val}>
                                {label}
                              </option>
                            )
                          )}
                        </select>
                      </label>
                      <label className="form-field">
                        <span>Poziom</span>
                        <select
                          value={editSkillLevel}
                          onChange={(e) =>
                            setEditSkillLevel(e.target.value as SkillLevel)
                          }
                        >
                          {Object.entries(skillLevelLabels).map(
                            ([val, label]) => (
                              <option key={val} value={val}>
                                {label}
                              </option>
                            )
                          )}
                        </select>
                      </label>
                      <label className="form-field">
                        <span>Ważne od</span>
                        <input
                          type="date"
                          value={editValidFrom}
                          onChange={(e) => setEditValidFrom(e.target.value)}
                        />
                      </label>
                      <label className="form-field">
                        <span>Ważne do</span>
                        <input
                          type="date"
                          value={editValidUntil}
                          onChange={(e) => setEditValidUntil(e.target.value)}
                        />
                      </label>
                    </div>

                    <div className="file-picker-row">
                      <label className="file-picker-button">
                        <span>📁 Wybierz nowy plik z dysku</span>
                        <input
                          type="file"
                          accept={ALLOWED_DOC_ACCEPT}
                          onChange={handlePickEditFile}
                          hidden
                        />
                      </label>
                      {editFile ? (
                        <span className="file-picked-name">
                          Nowy plik: <strong>{editFile.name}</strong>
                          <button
                            type="button"
                            className="link-clear-btn"
                            onClick={() => setEditFile(null)}
                          >
                            ✕
                          </button>
                        </span>
                      ) : (
                        qual.has_file && (
                          <button
                            type="button"
                            className="secondary-action"
                            onClick={() => handleDownload(qual)}
                          >
                            ⬇ Pobierz obecny plik
                          </button>
                        )
                      )}
                    </div>

                    <div className="action-row">
                      <button
                        type="submit"
                        className="primary-action small-btn"
                        disabled={saving}
                      >
                        Zapisz
                      </button>
                      <button
                        type="button"
                        className="secondary-action"
                        onClick={() => {
                          setEditingId(null);
                          setEditFile(null);
                        }}
                      >
                        Anuluj
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="drawer-item-head">
                      <div>
                        <strong>
                          {qual.skill_name} (<code>{qual.skill_code}</code>)
                        </strong>
                        <div className="sub-text">
                          Zajęcia:{" "}
                          {lessonTypeLabels[qual.lesson_type] ??
                            qual.lesson_type}{" "}
                          • Poziom:{" "}
                          {skillLevelLabels[qual.skill_level] ??
                            qual.skill_level}
                        </div>
                        <div className="sub-text">
                          Ważność:{" "}
                          {qual.valid_from || qual.valid_until
                            ? `${qual.valid_from ?? "—"} – ${qual.valid_until ?? "bezterminowo"}`
                            : "bezterminowo"}
                        </div>
                      </div>
                      <span className="status-badge badge-info">
                        {qual.skill_category}
                      </span>
                    </div>

                    <div className="contract-file-bar">
                      <div className="contract-file-info">
                        <span className="sub-text">Dokument kwalifikacji: </span>
                        {qual.document_file_url ? (
                          <code>
                            {qual.file_name || qual.document_file_url}
                          </code>
                        ) : (
                          <span className="sub-text">
                            brak pliku (zdjęcie, PDF, DOC/DOCX)
                          </span>
                        )}
                      </div>

                      <div className="action-row">
                        <label className="file-picker-button compact-file-btn">
                          <span>
                            {uploadingId === qual.id
                              ? "Wgrywanie..."
                              : qual.has_file
                                ? "⬆ Zmień plik"
                                : "⬆ Dodaj plik"}
                          </span>
                          <input
                            type="file"
                            accept={ALLOWED_DOC_ACCEPT}
                            disabled={uploadingId === qual.id}
                            onChange={(e) => handleQuickUpload(qual.id, e)}
                            hidden
                          />
                        </label>
                        <button
                          type="button"
                          className="secondary-action"
                          disabled={!qual.has_file}
                          title={
                            qual.has_file
                              ? "Pobierz dokument kwalifikacji"
                              : "Najpierw dodaj plik z dysku"
                          }
                          onClick={() => handleDownload(qual)}
                        >
                          ⬇ Pobierz plik
                        </button>
                      </div>
                    </div>

                    <div className="action-row">
                      <button
                        type="button"
                        className="secondary-action"
                        onClick={() => startEdit(qual)}
                      >
                        Edytuj
                      </button>
                      <button
                        type="button"
                        className="danger-action"
                        onClick={() => handleDelete(qual.id)}
                      >
                        Usuń
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
