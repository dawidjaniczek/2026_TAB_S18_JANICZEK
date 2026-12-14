import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type { ClientItem, SkillLevel } from "../../types/api";
import {
  CLIENT_STATUS_LABELS,
  formatDate,
  statusBadgeClass,
  validateBirthDate,
} from "../../utils/labels";
import { BirthDateInput } from "../BirthDateInput";

const skillLabels: Record<SkillLevel, string> = {
  BEGINNER: "Początkujący",
  INTERMEDIATE: "Średniozaawansowany",
  ADVANCED: "Zaawansowany",
};

interface ClientsPanelProps {
  canCreate?: boolean;
  allowNotesEdit?: boolean;
  heading?: string;
}

export function ClientsPanel({
  canCreate = false,
  allowNotesEdit = false,
  heading = "Kartoteka kursantów",
}: ClientsPanelProps) {
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notesSuccess, setNotesSuccess] = useState<string | null>(null);

  // Filtry
  const [nameFilter, setNameFilter] = useState("");
  const [classTypeFilter, setClassTypeFilter] = useState<"ALL" | "INDIVIDUAL" | "GROUP">("ALL");
  const [skillFilter, setSkillFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [expiryFromFilter, setExpiryFromFilter] = useState("");
  const [expiryToFilter, setExpiryToFilter] = useState("");

  // Edycja uwag (instruktor)
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [editingNotesValue, setEditingNotesValue] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);

  // Formularz dodawania (opcjonalny)
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [birthDateError, setBirthDateError] = useState<string | null>(null);
  const birthDateInputRef = useRef<HTMLInputElement>(null);
  const [skillLevel, setSkillLevel] = useState<SkillLevel>("BEGINNER");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  async function loadClients() {
    try {
      setLoading(true);
      setError(null);
      const data = await api.getClients();
      setClients(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się pobrać listy kursantów."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    api
      .getClients()
      .then((data) => {
        if (active) {
          setClients(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Nie udało się pobrać listy kursantów."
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

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim() || !phone.trim()) {
      setFormError("Imię, nazwisko i telefon są wymagane.");
      return;
    }

    const dateValidationError = validateBirthDate(
      birthDate,
      birthDateInputRef.current?.validity.badInput ?? false
    );
    if (dateValidationError) {
      setBirthDateError(dateValidationError);
      setFormError(dateValidationError);
      return;
    }

    try {
      setSubmitting(true);
      setFormError(null);
      setFormSuccess(null);
      await api.createClient({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        phone: phone.trim(),
        email: email.trim() || null,
        birth_date: birthDate || null,
        skill_level: skillLevel,
        notes: notes.trim() || null,
      });
      setFirstName("");
      setLastName("");
      setPhone("");
      setEmail("");
      setBirthDate("");
      setBirthDateError(null);
      setSkillLevel("BEGINNER");
      setNotes("");
      setFormSuccess("Nowy kursant został dodany do kartoteki.");
      await loadClients();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Nie udało się dodać kursanta."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveNotes(clientId: string) {
    try {
      setSavingNotes(true);
      setError(null);
      setNotesSuccess(null);
      await api.updateClientNotes(clientId, editingNotesValue.trim() || null);
      setEditingNotesId(null);
      setNotesSuccess("Zapisano uwagi o kursancie.");
      await loadClients();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Nie udało się zapisać uwag."
      );
    } finally {
      setSavingNotes(false);
    }
  }

  function resetFilters() {
    setNameFilter("");
    setClassTypeFilter("ALL");
    setSkillFilter("ALL");
    setStatusFilter("ALL");
    setExpiryFromFilter("");
    setExpiryToFilter("");
  }

  const filteredClients = useMemo(() => {
    const query = nameFilter.trim().toLowerCase();
    return clients.filter((c) => {
      if (query) {
        const fullName = `${c.first_name} ${c.last_name}`.toLowerCase();
        if (!fullName.includes(query)) return false;
      }
      if (skillFilter !== "ALL" && c.skill_level !== skillFilter) {
        return false;
      }
      if (statusFilter !== "ALL" && c.status !== statusFilter) {
        return false;
      }
      if (classTypeFilter === "INDIVIDUAL" && !c.has_individual_classes) {
        return false;
      }
      if (classTypeFilter === "GROUP" && !c.has_group_classes) {
        return false;
      }
      const passExpiry = c.active_pass_valid_until ?? c.latest_pass_valid_until ?? null;
      if (expiryFromFilter && (!passExpiry || passExpiry < expiryFromFilter)) {
        return false;
      }
      if (expiryToFilter && (!passExpiry || passExpiry > expiryToFilter)) {
        return false;
      }
      return true;
    });
  }, [
    clients,
    nameFilter,
    classTypeFilter,
    skillFilter,
    statusFilter,
    expiryFromFilter,
    expiryToFilter,
  ]);

  return (
    <div className="panel-stack">
      {canCreate && (
        <div className="panel-card">
          <h3>Dodaj nowego kursanta</h3>
          <form className="panel-form" onSubmit={handleCreate}>
            <div className="form-grid">
              <label className="form-field">
                <span>Imię *</span>
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  required
                />
              </label>
              <label className="form-field">
                <span>Nazwisko *</span>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  required
                />
              </label>
              <label className="form-field">
                <span>Telefon *</span>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </label>
              <label className="form-field">
                <span>E-mail</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Data urodzenia</span>
                <BirthDateInput
                  inputRef={birthDateInputRef}
                  value={birthDate}
                  error={birthDateError}
                  onValueChange={setBirthDate}
                  onErrorChange={setBirthDateError}
                  onInvalidSubmit={setFormError}
                />
              </label>
              <label className="form-field">
                <span>Poziom umiejętności</span>
                <select
                  value={skillLevel}
                  onChange={(e) => setSkillLevel(e.target.value as SkillLevel)}
                >
                  {Object.entries(skillLabels).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="form-field">
              <span>Notatki / uwagi</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="np. preferowane godziny, wskazówki zdrowotne"
              />
            </label>

            {formError && <p className="panel-error">{formError}</p>}
            {formSuccess && <p className="panel-success">{formSuccess}</p>}

            <button
              type="submit"
              className="primary-action"
              disabled={submitting}
            >
              {submitting ? "Dodawanie..." : "Dodaj kursanta"}
            </button>
          </form>
        </div>
      )}

      <div className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>{heading}</h3>
            <p className="panel-muted">
              Dane z tabeli <code>clients</code>.
              {allowNotesEdit && " Możesz bezpośrednio edytować uwagi o kursantach."}
            </p>
          </div>
          <div className="header-actions">
            <span className="count-pill">{filteredClients.length} os.</span>
          </div>
        </div>

        <div className="sub-form-box" style={{ padding: 14, marginBottom: 16 }}>
          <div className="form-grid" style={{ marginBottom: 10 }}>
            <label className="form-field">
              <span>Imię i nazwisko</span>
              <input
                type="text"
                placeholder="Szukaj po imieniu lub nazwisku..."
                value={nameFilter}
                onChange={(e) => setNameFilter(e.target.value)}
              />
            </label>
            <label className="form-field">
              <span>Typ zajęć</span>
              <select
                value={classTypeFilter}
                onChange={(e) =>
                  setClassTypeFilter(e.target.value as "ALL" | "INDIVIDUAL" | "GROUP")
                }
              >
                <option value="ALL">Wszystkie typy</option>
                <option value="INDIVIDUAL">Indywidualne</option>
                <option value="GROUP">Grupowe</option>
              </select>
            </label>
            <label className="form-field">
              <span>Poziom</span>
              <select
                value={skillFilter}
                onChange={(e) => setSkillFilter(e.target.value)}
                aria-label="Filtruj poziom"
              >
                <option value="ALL">Wszystkie poziomy</option>
                <option value="BEGINNER">Początkujący</option>
                <option value="INTERMEDIATE">Średniozaawansowany</option>
                <option value="ADVANCED">Zaawansowany</option>
              </select>
            </label>
            <label className="form-field">
              <span>Status</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">Wszystkie statusy</option>
                <option value="ACTIVE">Aktywny</option>
                <option value="INACTIVE">Nieaktywny</option>
                <option value="SUSPENDED">Zawieszony</option>
              </select>
            </label>
            <label className="form-field">
              <span>Karnet wygasa od dnia</span>
              <input
                type="date"
                value={expiryFromFilter}
                onChange={(e) => setExpiryFromFilter(e.target.value)}
              />
            </label>
            <label className="form-field">
              <span>Karnet wygasa do dnia</span>
              <input
                type="date"
                value={expiryToFilter}
                onChange={(e) => setExpiryToFilter(e.target.value)}
              />
            </label>
          </div>
          <div className="actions-row">
            <button
              type="button"
              className="secondary-action"
              onClick={loadClients}
            >
              Odśwież
            </button>
            <button
              type="button"
              className="secondary-action"
              onClick={resetFilters}
            >
              Wyczyść filtry
            </button>
          </div>
        </div>

        {loading && <p className="panel-muted">Ładowanie kursantów...</p>}
        {error && <p className="panel-error">{error}</p>}
        {notesSuccess && <p className="panel-success">{notesSuccess}</p>}

        {!loading && (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Kursant</th>
                  <th>Kontakt</th>
                  <th>Data ur.</th>
                  <th>Poziom</th>
                  <th>Zajęcia / Karnet do</th>
                  <th>Status</th>
                  <th>Uwagi</th>
                </tr>
              </thead>
              <tbody>
                {filteredClients.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="empty-cell">
                      Brak kursantów spełniających kryteria.
                    </td>
                  </tr>
                ) : (
                  filteredClients.map((client) => {
                    const passExpiry =
                      client.active_pass_valid_until ??
                      client.latest_pass_valid_until ??
                      null;
                    const isEditing = editingNotesId === client.id;
                    return (
                      <tr key={client.id}>
                        <td>
                          <strong>
                            {client.first_name} {client.last_name}
                          </strong>
                        </td>
                        <td>
                          <div>{client.phone}</div>
                          {client.email && (
                            <div className="sub-text">{client.email}</div>
                          )}
                        </td>
                        <td>{client.birth_date ?? "—"}</td>
                        <td>
                          <span className="status-badge badge-info">
                            {skillLabels[client.skill_level]}
                          </span>
                        </td>
                        <td>
                          <div className="actions-row" style={{ marginBottom: 4 }}>
                            {client.has_individual_classes && (
                              <span className="badge badge-info">Indywidualne</span>
                            )}
                            {client.has_group_classes && (
                              <span className="badge badge-warning">Grupowe</span>
                            )}
                            {!client.has_individual_classes &&
                              !client.has_group_classes && (
                                <span className="sub-text">Brak zajęć</span>
                              )}
                          </div>
                          <div className="sub-text">
                            Karnet do: {passExpiry ? formatDate(passExpiry) : "brak"}
                          </div>
                        </td>
                        <td>
                          <span className={statusBadgeClass(client.status)}>
                            {CLIENT_STATUS_LABELS[client.status] ?? client.status}
                          </span>
                        </td>
                        <td style={{ minWidth: 240 }}>
                          {isEditing ? (
                            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                              <input
                                className="input"
                                type="text"
                                value={editingNotesValue}
                                onChange={(e) => setEditingNotesValue(e.target.value)}
                                placeholder="Wpisz uwagi o kursancie..."
                              />
                              <div className="actions-row">
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={savingNotes}
                                  onClick={() => handleSaveNotes(client.id)}
                                >
                                  {savingNotes ? "Zapisywanie..." : "Zapisz"}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => setEditingNotesId(null)}
                                >
                                  Anuluj
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: 10,
                              }}
                            >
                              <span>{client.notes ?? "—"}</span>
                              {allowNotesEdit && (
                                <button
                                  type="button"
                                  className="secondary-action"
                                  onClick={() => {
                                    setEditingNotesId(client.id);
                                    setEditingNotesValue(client.notes ?? "");
                                    setNotesSuccess(null);
                                  }}
                                >
                                  {client.notes ? "Edytuj" : "Dodaj uwagi"}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
