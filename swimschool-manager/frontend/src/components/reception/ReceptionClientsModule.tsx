import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type {
  ClientDetails,
  ClientItem,
  ClientStatus,
  GroupItem,
  GuardianItem,
  MembershipStatus,
  SkillLevel,
} from "../../types/api";
import {
  CLIENT_STATUS_LABELS,
  formatDate,
  MEMBERSHIP_STATUS_LABELS,
  SKILL_LEVEL_LABELS,
  statusBadgeClass,
  validateBirthDate,
} from "../../utils/labels";
import { BirthDateInput } from "../BirthDateInput";

export function ReceptionClientsModule() {
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [allGuardians, setAllGuardians] = useState<GuardianItem[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [birthDateError, setBirthDateError] = useState<string | null>(null);
  const birthDateInputRef = useRef<HTMLInputElement>(null);
  const [newClient, setNewClient] = useState({
    first_name: "",
    last_name: "",
    phone: "",
    email: "",
    birth_date: "",
    skill_level: "BEGINNER" as SkillLevel,
    notes: "",
    create_portal_account: false,
    portal_password: "",
  });

  const [selected, setSelected] = useState<ClientDetails | null>(null);
  const [editData, setEditData] = useState({
    first_name: "",
    last_name: "",
    phone: "",
    email: "",
    birth_date: "",
    skill_level: "BEGINNER" as SkillLevel,
    status: "ACTIVE" as ClientStatus,
    notes: "",
  });

  const [portalForm, setPortalForm] = useState({ email: "", password: "" });
  const [guardianMode, setGuardianMode] = useState<"new" | "existing">("new");
  const [existingGuardianId, setExistingGuardianId] = useState("");
  const [newGuardian, setNewGuardian] = useState({
    first_name: "",
    last_name: "",
    phone: "",
    email: "",
  });
  const [enrollGroupId, setEnrollGroupId] = useState("");
  const [enrollStatus, setEnrollStatus] = useState<"ACTIVE" | "WAITLISTED">("ACTIVE");

  async function loadClients(q = search, st = statusFilter) {
    try {
      setLoading(true);
      setError(null);
      const [clientsData, groupsData, guardiansData] = await Promise.all([
        api.getClients({ search: q || undefined, status: st || undefined }),
        api.getGroups(),
        api.getGuardians(),
      ]);
      setClients(clientsData);
      setGroups(groupsData);
      setAllGuardians(guardiansData);
      if (groupsData.length > 0 && !enrollGroupId) {
        setEnrollGroupId(groupsData[0].id);
      }
      if (guardiansData.length > 0 && !existingGuardianId) {
        setExistingGuardianId(guardiansData[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Błąd pobierania kursantów");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadClients("", "");
  }, []);

  async function openDetails(clientId: string) {
    try {
      setError(null);
      const details = await api.getClientDetails(clientId);
      setSelected(details);
      setEditData({
        first_name: details.first_name,
        last_name: details.last_name,
        phone: details.phone,
        email: details.email ?? "",
        birth_date: details.birth_date ?? "",
        skill_level: details.skill_level,
        status: details.status,
        notes: details.notes ?? "",
      });
      setPortalForm({ email: details.email ?? "", password: "" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się pobrać szczegółów kursanta");
    }
  }

  async function handleCreateClient(e: FormEvent) {
    e.preventDefault();
    const dateValidationError = validateBirthDate(
      newClient.birth_date,
      birthDateInputRef.current?.validity.badInput ?? false
    );
    if (dateValidationError) {
      setBirthDateError(dateValidationError);
      setError(dateValidationError);
      return;
    }

    try {
      setError(null);
      setBirthDateError(null);
      setNotice(null);
      await api.createClient({
        first_name: newClient.first_name,
        last_name: newClient.last_name,
        phone: newClient.phone,
        email: newClient.email || null,
        birth_date: newClient.birth_date || null,
        skill_level: newClient.skill_level,
        notes: newClient.notes || null,
        create_portal_account: newClient.create_portal_account,
        portal_password: newClient.create_portal_account ? newClient.portal_password : undefined,
      });
      setShowCreate(false);
      setBirthDateError(null);
      setNewClient({
        first_name: "",
        last_name: "",
        phone: "",
        email: "",
        birth_date: "",
        skill_level: "BEGINNER",
        notes: "",
        create_portal_account: false,
        portal_password: "",
      });
      setNotice("Dodano nowego kursanta.");
      await loadClients();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się dodać kursanta");
    }
  }

  async function handleUpdateClient(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    const dateValidationError = validateBirthDate(editData.birth_date);
    if (dateValidationError) {
      setError(dateValidationError);
      return;
    }
    try {
      setError(null);
      setNotice(null);
      await api.updateClient(selected.id, {
        first_name: editData.first_name,
        last_name: editData.last_name,
        phone: editData.phone,
        email: editData.email || null,
        birth_date: editData.birth_date || null,
        skill_level: editData.skill_level,
        status: editData.status,
        notes: editData.notes || null,
      });
      setNotice("Zapisano zmiany danych kursanta.");
      await Promise.all([loadClients(), openDetails(selected.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się zapisać zmian");
    }
  }

  async function handleCreatePortalAccount(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    try {
      setError(null);
      await api.createClientPortalAccount(selected.id, portalForm.email, portalForm.password);
      setNotice("Utworzono konto portalu klienta.");
      await Promise.all([loadClients(), openDetails(selected.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się utworzyć konta");
    }
  }

  async function handleAddGuardian(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    try {
      setError(null);
      if (guardianMode === "existing") {
        await api.addClientGuardian(selected.id, { guardian_id: existingGuardianId });
      } else {
        await api.addClientGuardian(selected.id, {
          first_name: newGuardian.first_name,
          last_name: newGuardian.last_name,
          phone: newGuardian.phone || null,
          email: newGuardian.email || null,
        });
        setNewGuardian({ first_name: "", last_name: "", phone: "", email: "" });
      }
      setNotice("Przypisano opiekuna do kursanta.");
      await Promise.all([loadClients(), openDetails(selected.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się przypisać opiekuna");
    }
  }

  async function handleDetachGuardian(guardianId: string) {
    if (!selected) return;
    try {
      setError(null);
      await api.detachClientGuardian(selected.id, guardianId);
      setNotice("Odpięto opiekuna.");
      await Promise.all([loadClients(), openDetails(selected.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się odpiąć opiekuna");
    }
  }

  async function handleEnrollGroup(e: FormEvent) {
    e.preventDefault();
    if (!selected || !enrollGroupId) return;
    try {
      setError(null);
      await api.enrollClientInGroup(selected.id, enrollGroupId, enrollStatus);
      setNotice("Zapisano kursanta do grupy.");
      await openDetails(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się zapisać do grupy");
    }
  }

  async function handleMembershipStatus(membershipId: string, status: MembershipStatus) {
    if (!selected) return;
    try {
      setError(null);
      await api.updateMembershipStatus(selected.id, membershipId, status);
      setNotice("Zaktualizowano status członkostwa w grupie.");
      await openDetails(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się zaktualizować członkostwa");
    }
  }

  return (
    <div>
      <div className="panel-card">
        <div className="panel-header">
          <div>
            <h2>Kartoteka kursantów i opiekunów</h2>
            <p className="muted-text" style={{ margin: "4px 0 0" }}>
              Wyszukuj kursantów, edytuj ich status, przypisuj opiekunów oraz grupy.
            </p>
          </div>
          <button
            className="btn btn-primary"
            onClick={() => {
              setBirthDateError(null);
              setError(null);
              setShowCreate((prev) => !prev);
            }}
          >
            {showCreate ? "Zamknij formularz" : "+ Dodaj kursanta"}
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}
        {notice && <div className="success-banner">{notice}</div>}

        {showCreate && (
          <form className="inline-modal" onSubmit={handleCreateClient}>
            <h3 style={{ marginTop: 0 }}>Nowy kursant</h3>
            <div className="form-grid">
              <div className="form-field">
                <label>Imię *</label>
                <input
                  className="input"
                  value={newClient.first_name}
                  onChange={(e) => setNewClient({ ...newClient, first_name: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>Nazwisko *</label>
                <input
                  className="input"
                  value={newClient.last_name}
                  onChange={(e) => setNewClient({ ...newClient, last_name: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>Telefon *</label>
                <input
                  className="input"
                  value={newClient.phone}
                  onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>E-mail</label>
                <input
                  className="input"
                  type="email"
                  value={newClient.email}
                  onChange={(e) => setNewClient({ ...newClient, email: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>Data urodzenia</label>
                <BirthDateInput
                  inputRef={birthDateInputRef}
                  className="input"
                  value={newClient.birth_date}
                  error={birthDateError}
                  onValueChange={(value) =>
                    setNewClient({ ...newClient, birth_date: value })
                  }
                  onErrorChange={setBirthDateError}
                  onInvalidSubmit={setError}
                />
              </div>
              <div className="form-field">
                <label>Poziom pływania</label>
                <select
                  className="select"
                  value={newClient.skill_level}
                  onChange={(e) =>
                    setNewClient({ ...newClient, skill_level: e.target.value as SkillLevel })
                  }
                >
                  <option value="BEGINNER">Początkujący</option>
                  <option value="INTERMEDIATE">Średniozaawansowany</option>
                  <option value="ADVANCED">Zaawansowany</option>
                </select>
              </div>
              <div className="form-field" style={{ gridColumn: "1 / -1" }}>
                <label>Uwagi</label>
                <input
                  className="input"
                  value={newClient.notes}
                  onChange={(e) => setNewClient({ ...newClient, notes: e.target.value })}
                  placeholder="np. preferencje godzinowe, wskazówki dla instruktora"
                />
              </div>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={newClient.create_portal_account}
                onChange={(e) =>
                  setNewClient({ ...newClient, create_portal_account: e.target.checked })
                }
              />
              Utwórz jednocześnie konto do Panelu Klienta (wymaga adresu e-mail)
            </label>

            {newClient.create_portal_account && (
              <div className="form-grid" style={{ maxWidth: 320 }}>
                <div className="form-field">
                  <label>Hasło do portalu (min. 6 znaków) *</label>
                  <input
                    className="input"
                    type="password"
                    minLength={6}
                    value={newClient.portal_password}
                    onChange={(e) =>
                      setNewClient({ ...newClient, portal_password: e.target.value })
                    }
                    required
                  />
                </div>
              </div>
            )}

            <button className="btn btn-primary" type="submit">
              Zapisz kursanta
            </button>
          </form>
        )}

        <div className="toolbar">
          <input
            className="input"
            style={{ minWidth: 240 }}
            placeholder="Szukaj po imieniu, nazwisku, telefonie..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              loadClients(search, e.target.value);
            }}
          >
            <option value="">Wszystkie statusy</option>
            <option value="ACTIVE">Aktywni</option>
            <option value="INACTIVE">Nieaktywni</option>
            <option value="SUSPENDED">Zawieszeni</option>
          </select>
          <button
            className="btn btn-secondary"
            type="button"
            onClick={() => loadClients(search, statusFilter)}
          >
            Filtruj
          </button>
        </div>

        {loading ? (
          <p className="muted-text">Ładowanie listy kursantów...</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Kursant</th>
                  <th>Kontakt</th>
                  <th>Poziom</th>
                  <th>Status</th>
                  <th>Opiekunowie</th>
                  <th>Karnety akt.</th>
                  <th>Portal</th>
                  <th>Akcja</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>
                        {c.first_name} {c.last_name}
                      </strong>
                      <div className="muted-text" style={{ fontSize: 12 }}>
                        Ur. {formatDate(c.birth_date)}
                      </div>
                    </td>
                    <td>
                      <div>{c.phone}</div>
                      <div className="muted-text" style={{ fontSize: 12 }}>
                        {c.email ?? "brak e-mail"}
                      </div>
                    </td>
                    <td>{SKILL_LEVEL_LABELS[c.skill_level] ?? c.skill_level}</td>
                    <td>
                      <span className={statusBadgeClass(c.status)}>
                        {CLIENT_STATUS_LABELS[c.status] ?? c.status}
                      </span>
                    </td>
                    <td>{c.guardians_count ?? 0}</td>
                    <td>{c.active_passes_count ?? 0}</td>
                    <td>
                      {c.has_portal_account ? (
                        <span className="badge badge-success">Aktywne</span>
                      ) : (
                        <span className="badge badge-muted">Brak</span>
                      )}
                    </td>
                    <td>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => openDetails(c.id)}
                      >
                        Karta kursanta
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <div className="panel-card">
          <div className="panel-header">
            <div>
              <h3>
                Karta kursanta: {selected.first_name} {selected.last_name}
              </h3>
              <span className={statusBadgeClass(selected.status)}>
                {CLIENT_STATUS_LABELS[selected.status]}
              </span>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => setSelected(null)}>
              Zamknij kartę
            </button>
          </div>

          <div className="subgrid-2">
            <div>
              <h4>Dane i status kursanta</h4>
              <form onSubmit={handleUpdateClient}>
                <div className="form-grid">
                  <div className="form-field">
                    <label>Imię</label>
                    <input
                      className="input"
                      value={editData.first_name}
                      onChange={(e) => setEditData({ ...editData, first_name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label>Nazwisko</label>
                    <input
                      className="input"
                      value={editData.last_name}
                      onChange={(e) => setEditData({ ...editData, last_name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label>Telefon</label>
                    <input
                      className="input"
                      value={editData.phone}
                      onChange={(e) => setEditData({ ...editData, phone: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label>E-mail</label>
                    <input
                      className="input"
                      type="email"
                      value={editData.email}
                      onChange={(e) => setEditData({ ...editData, email: e.target.value })}
                    />
                  </div>
                  <div className="form-field">
                    <label>Poziom</label>
                    <select
                      className="select"
                      value={editData.skill_level}
                      onChange={(e) =>
                        setEditData({ ...editData, skill_level: e.target.value as SkillLevel })
                      }
                    >
                      <option value="BEGINNER">Początkujący</option>
                      <option value="INTERMEDIATE">Średniozaawansowany</option>
                      <option value="ADVANCED">Zaawansowany</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Status</label>
                    <select
                      className="select"
                      value={editData.status}
                      onChange={(e) =>
                        setEditData({ ...editData, status: e.target.value as ClientStatus })
                      }
                    >
                      <option value="ACTIVE">Aktywny</option>
                      <option value="INACTIVE">Nieaktywny</option>
                      <option value="SUSPENDED">Zawieszony</option>
                    </select>
                  </div>
                  <div className="form-field" style={{ gridColumn: "1 / -1" }}>
                    <label>Notatki</label>
                    <input
                      className="input"
                      value={editData.notes}
                      onChange={(e) => setEditData({ ...editData, notes: e.target.value })}
                    />
                  </div>
                </div>
                <button className="btn btn-primary btn-sm" type="submit">
                  Zapisz dane
                </button>
              </form>

              {!selected.user_id && (
                <form
                  onSubmit={handleCreatePortalAccount}
                  className="inline-modal"
                  style={{ marginTop: 18 }}
                >
                  <h4 style={{ marginTop: 0 }}>Utwórz konto do Panelu Klienta</h4>
                  <div className="form-grid">
                    <div className="form-field">
                      <label>E-mail logowania *</label>
                      <input
                        className="input"
                        type="email"
                        value={portalForm.email}
                        onChange={(e) =>
                          setPortalForm({ ...portalForm, email: e.target.value })
                        }
                        required
                      />
                    </div>
                    <div className="form-field">
                      <label>Hasło (min. 6 znaków) *</label>
                      <input
                        className="input"
                        type="password"
                        minLength={6}
                        value={portalForm.password}
                        onChange={(e) =>
                          setPortalForm({ ...portalForm, password: e.target.value })
                        }
                        required
                      />
                    </div>
                  </div>
                  <button className="btn btn-secondary btn-sm" type="submit">
                    Aktywuj dostęp do portalu
                  </button>
                </form>
              )}
            </div>

            <div>
              <h4>Opiekunowie ({selected.guardians.length})</h4>
              {selected.guardians.length === 0 ? (
                <p className="muted-text">Brak przypisanych opiekunów.</p>
              ) : (
                <div className="info-list" style={{ marginBottom: 14 }}>
                  {selected.guardians.map((g) => (
                    <div
                      key={g.id}
                      className="info-item"
                      style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
                    >
                      <div>
                        <strong>
                          {g.first_name} {g.last_name}
                        </strong>
                        <div className="muted-text" style={{ fontSize: 12 }}>
                          {g.phone ?? "brak tel."} • {g.email ?? "brak e-mail"}
                        </div>
                      </div>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDetachGuardian(g.id)}
                      >
                        Odepnij
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleAddGuardian} className="inline-modal">
                <div className="toolbar" style={{ marginBottom: 10 }}>
                  <button
                    type="button"
                    className={`nav-pill ${guardianMode === "new" ? "active" : ""}`}
                    onClick={() => setGuardianMode("new")}
                  >
                    Nowy opiekun
                  </button>
                  <button
                    type="button"
                    className={`nav-pill ${guardianMode === "existing" ? "active" : ""}`}
                    onClick={() => setGuardianMode("existing")}
                  >
                    Wybierz z bazy
                  </button>
                </div>

                {guardianMode === "existing" ? (
                  <div className="form-field" style={{ marginBottom: 10 }}>
                    <label>Opiekun z bazy</label>
                    <select
                      className="select"
                      value={existingGuardianId}
                      onChange={(e) => setExistingGuardianId(e.target.value)}
                    >
                      {allGuardians.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.first_name} {g.last_name} ({g.phone ?? "brak tel."})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="form-grid">
                    <div className="form-field">
                      <label>Imię *</label>
                      <input
                        className="input"
                        value={newGuardian.first_name}
                        onChange={(e) =>
                          setNewGuardian({ ...newGuardian, first_name: e.target.value })
                        }
                        required
                      />
                    </div>
                    <div className="form-field">
                      <label>Nazwisko *</label>
                      <input
                        className="input"
                        value={newGuardian.last_name}
                        onChange={(e) =>
                          setNewGuardian({ ...newGuardian, last_name: e.target.value })
                        }
                        required
                      />
                    </div>
                    <div className="form-field">
                      <label>Telefon</label>
                      <input
                        className="input"
                        value={newGuardian.phone}
                        onChange={(e) =>
                          setNewGuardian({ ...newGuardian, phone: e.target.value })
                        }
                      />
                    </div>
                    <div className="form-field">
                      <label>E-mail</label>
                      <input
                        className="input"
                        type="email"
                        value={newGuardian.email}
                        onChange={(e) =>
                          setNewGuardian({ ...newGuardian, email: e.target.value })
                        }
                      />
                    </div>
                  </div>
                )}

                <button className="btn btn-secondary btn-sm" type="submit">
                  Przypisz opiekuna
                </button>
              </form>

              <h4 style={{ marginTop: 18 }}>Grupy pływackie ({selected.memberships.length})</h4>
              {selected.memberships.map((m) => (
                <div
                  key={m.id}
                  className="info-item"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 8,
                  }}
                >
                  <div>
                    <strong>{m.group_name}</strong>
                    <div className="muted-text" style={{ fontSize: 12 }}>
                      Od {formatDate(m.joined_at)} •{" "}
                      <span className={statusBadgeClass(m.status)}>
                        {MEMBERSHIP_STATUS_LABELS[m.status] ?? m.status}
                      </span>
                    </div>
                  </div>
                  {(m.status === "ACTIVE" || m.status === "WAITLISTED") && (
                    <div className="actions-row">
                      {m.status === "WAITLISTED" && (
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleMembershipStatus(m.id, "ACTIVE")}
                        >
                          Aktywuj
                        </button>
                      )}
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => handleMembershipStatus(m.id, "RESIGNED")}
                      >
                        Wypisz
                      </button>
                    </div>
                  )}
                </div>
              ))}

              <form onSubmit={handleEnrollGroup} className="toolbar" style={{ marginTop: 10 }}>
                <select
                  className="select"
                  value={enrollGroupId}
                  onChange={(e) => setEnrollGroupId(e.target.value)}
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.active_members_count ?? 0}/{g.max_participants ?? "∞"})
                    </option>
                  ))}
                </select>
                <select
                  className="select"
                  value={enrollStatus}
                  onChange={(e) => setEnrollStatus(e.target.value as "ACTIVE" | "WAITLISTED")}
                >
                  <option value="ACTIVE">Aktywny zapis</option>
                  <option value="WAITLISTED">Lista rezerwowa</option>
                </select>
                <button className="btn btn-secondary btn-sm" type="submit">
                  Zapisz do grupy
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
