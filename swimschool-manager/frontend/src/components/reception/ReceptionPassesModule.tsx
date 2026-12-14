import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type { ClientItem, PassItem } from "../../types/api";
import { formatDate, PASS_STATUS_LABELS, statusBadgeClass } from "../../utils/labels";

function getPassDateWindow() {
  const now = Date.now();
  return {
    today: new Date(now).toISOString().slice(0, 10),
    in30Days: new Date(now + 30 * 86400 * 1000).toISOString().slice(0, 10),
  };
}

const PASS_CATEGORY_LABELS: Record<string, string> = {
  INDIVIDUAL: "Indywidualne",
  GROUP: "Grupowe",
  UNSPECIFIED: "Nieprzypisany",
};

interface PassFilterValues {
  status: string;
  search: string;
  lessonCategory: "" | "INDIVIDUAL" | "GROUP" | "UNSPECIFIED";
  lowLessons: boolean;
  expiringSoon: boolean;
}

const DEFAULT_FILTERS: PassFilterValues = {
  status: "",
  search: "",
  lessonCategory: "",
  lowLessons: false,
  expiringSoon: false,
};

export function ReceptionPassesModule() {
  const [dateWindow] = useState(getPassDateWindow);
  const [passes, setPasses] = useState<PassItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);

  // Filtry przekazywane do SQL w backendzie
  const [filters, setFilters] = useState<PassFilterValues>(DEFAULT_FILTERS);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [newPass, setNewPass] = useState(() => ({
    client_id: "",
    total_lessons: 8,
    valid_from: dateWindow.today,
    valid_until: dateWindow.in30Days,
  }));

  const [extendPassId, setExtendPassId] = useState<string | null>(null);
  const [extendDate, setExtendDate] = useState("");

  async function loadData(activeFilters: PassFilterValues = filters) {
    try {
      setLoading(true);
      setError(null);
      const [passesData, clientsData] = await Promise.all([
        api.getPasses({
          status: activeFilters.status || undefined,
          search: activeFilters.search.trim() || undefined,
          lesson_category: activeFilters.lessonCategory || undefined,
          low_lessons: activeFilters.lowLessons,
          expiring_soon: activeFilters.expiringSoon,
        }),
        api.getClients(),
      ]);
      setPasses(passesData);
      setClients(clientsData);
      if (clientsData.length > 0 && !newPass.client_id) {
        setNewPass((prev) => ({ ...prev, client_id: clientsData[0].id }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Błąd pobierania karnetów");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData(DEFAULT_FILTERS);
  }, []);

  function updateFilters(patch: Partial<PassFilterValues>, immediate = true) {
    const next = { ...filters, ...patch };
    setFilters(next);
    if (immediate) {
      loadData(next);
    }
  }

  function resetFilters() {
    setFilters(DEFAULT_FILTERS);
    loadData(DEFAULT_FILTERS);
  }

  async function handleCreatePass(e: FormEvent) {
    e.preventDefault();
    try {
      setError(null);
      setNotice(null);
      await api.createPass(newPass);
      setShowCreate(false);
      setNotice("Wystawiono nowy karnet.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się wystawić karnetu");
    }
  }

  async function handleFreezeToggle(passItem: PassItem) {
    try {
      setError(null);
      setNotice(null);
      if (passItem.status === "ACTIVE") {
        await api.freezePass(passItem.id, true, 7);
        setNotice("Karnet został zamrożony (+7 dni ważności).");
      } else {
        await api.freezePass(passItem.id, false, 0);
        setNotice("Karnet został odmrożony.");
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operacja na karnecie nie powiodła się");
    }
  }

  async function handleExtendSubmit(e: FormEvent) {
    e.preventDefault();
    if (!extendPassId || !extendDate) return;
    try {
      setError(null);
      setNotice(null);
      await api.extendPass(extendPassId, extendDate);
      setExtendPassId(null);
      setNotice("Przedłużono ważność karnetu.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się przedłużyć karnetu");
    }
  }

  return (
    <div className="panel-card">
      <div className="panel-header">
        <div>
          <h2>Karnety i liczniki wejść</h2>
          <p className="muted-text" style={{ margin: "4px 0 0" }}>
            Wystawiaj karnety, filtruj po kursancie, typie zajęć i kończących się karnetach, zamrażaj lub przedłużaj.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreate((prev) => !prev)}>
          {showCreate ? "Zamknij formularz" : "+ Wystaw karnet"}
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      {showCreate && (
        <form className="inline-modal" onSubmit={handleCreatePass}>
          <h3 style={{ marginTop: 0 }}>Nowy karnet</h3>
          <div className="form-grid">
            <div className="form-field">
              <label>Kursant *</label>
              <select
                className="select"
                value={newPass.client_id}
                onChange={(e) => setNewPass({ ...newPass, client_id: e.target.value })}
                required
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.first_name} {c.last_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Liczba wejść *</label>
              <input
                className="input"
                type="number"
                min={1}
                max={100}
                value={newPass.total_lessons}
                onChange={(e) =>
                  setNewPass({ ...newPass, total_lessons: Number(e.target.value) })
                }
                required
              />
            </div>
            <div className="form-field">
              <label>Ważny od *</label>
              <input
                className="input"
                type="date"
                value={newPass.valid_from}
                onChange={(e) => setNewPass({ ...newPass, valid_from: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label>Ważny do *</label>
              <input
                className="input"
                type="date"
                value={newPass.valid_until}
                onChange={(e) => setNewPass({ ...newPass, valid_until: e.target.value })}
                required
              />
            </div>
          </div>
          <button className="btn btn-primary" type="submit">
            Wystaw karnet
          </button>
        </form>
      )}

      {extendPassId && (
        <form className="inline-modal" onSubmit={handleExtendSubmit}>
          <h4 style={{ marginTop: 0 }}>Przedłuż ważność karnetu</h4>
          <div className="toolbar">
            <input
              className="input"
              type="date"
              value={extendDate}
              onChange={(e) => setExtendDate(e.target.value)}
              required
            />
            <button className="btn btn-primary btn-sm" type="submit">
              Zapisz nową datę
            </button>
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => setExtendPassId(null)}
            >
              Anuluj
            </button>
          </div>
        </form>
      )}

      <div className="sub-form-box" style={{ padding: 14, marginBottom: 16 }}>
        <div className="form-grid" style={{ marginBottom: 10 }}>
          <div className="form-field">
            <label>Imię i nazwisko kursanta</label>
            <input
              className="input"
              type="text"
              placeholder="Szukaj po imieniu lub nazwisku..."
              value={filters.search}
              onChange={(e) => updateFilters({ search: e.target.value })}
            />
          </div>
          <div className="form-field">
            <label>Typ zajęć</label>
            <select
              className="select"
              value={filters.lessonCategory}
              onChange={(e) =>
                updateFilters({
                  lessonCategory: e.target.value as
                    | ""
                    | "INDIVIDUAL"
                    | "GROUP"
                    | "UNSPECIFIED",
                })
              }
            >
              <option value="">Wszystkie typy</option>
              <option value="INDIVIDUAL">Indywidualne</option>
              <option value="GROUP">Grupowe</option>
              <option value="UNSPECIFIED">Nieprzypisany (brak zajęć)</option>
            </select>
          </div>
          <div className="form-field">
            <label>Status karnetu</label>
            <select
              className="select"
              value={filters.status}
              onChange={(e) => updateFilters({ status: e.target.value })}
            >
              <option value="">Wszystkie statusy</option>
              <option value="ACTIVE">Aktywne</option>
              <option value="FROZEN">Zamrożone</option>
              <option value="EXPIRED">Wygasłe</option>
              <option value="FINISHED">Wykorzystane</option>
            </select>
          </div>
        </div>

        <div className="toolbar" style={{ marginBottom: 10, gap: 18 }}>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={filters.lowLessons}
              onChange={(e) => updateFilters({ lowLessons: e.target.checked })}
            />
            <span>Zostały 2 lub mniej wejść</span>
          </label>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={filters.expiringSoon}
              onChange={(e) => updateFilters({ expiringSoon: e.target.checked })}
            />
            <span>Data ważności kończy się za ≤ 7 dni</span>
          </label>
        </div>

        <div className="actions-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => loadData(filters)}
          >
            Odśwież
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={resetFilters}
          >
            Wyczyść filtry
          </button>
          <span className="count-pill">
            Wyników: {passes.length}
          </span>
        </div>
      </div>

      {loading ? (
        <p className="muted-text">Ładowanie karnetów...</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Kursant</th>
                <th>Typ</th>
                <th>Wykorzystanie</th>
                <th>Pozostało</th>
                <th>Okres ważności</th>
                <th>Status</th>
                <th>Akcje</th>
              </tr>
            </thead>
            <tbody>
              {passes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    Brak karnetów spełniających kryteria filtrowania.
                  </td>
                </tr>
              ) : (
                passes.map((p) => {
                  const pct = Math.min(100, Math.round((p.used_lessons / p.total_lessons) * 100));
                  const cat = p.lesson_category ?? "UNSPECIFIED";
                  return (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.client_name ?? "—"}</strong>
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            cat === "INDIVIDUAL"
                              ? "badge-info"
                              : cat === "GROUP"
                                ? "badge-warning"
                                : "badge-muted"
                          }`}
                        >
                          {PASS_CATEGORY_LABELS[cat] ?? cat}
                        </span>
                      </td>
                      <td>
                        <strong>{p.counter}</strong>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td>{p.remaining_lessons}</td>
                      <td>
                        {formatDate(p.valid_from)} — <strong>{formatDate(p.valid_until)}</strong>
                      </td>
                      <td>
                        <span className={statusBadgeClass(p.status)}>
                          {PASS_STATUS_LABELS[p.status] ?? p.status}
                        </span>
                      </td>
                      <td>
                        <div className="actions-row">
                          {(p.status === "ACTIVE" || p.status === "FROZEN") && (
                            <button
                              className="btn btn-warning btn-sm"
                              onClick={() => handleFreezeToggle(p)}
                            >
                              {p.status === "ACTIVE" ? "Zamroź (+7d)" : "Odmroź"}
                            </button>
                          )}
                          {p.status !== "FINISHED" && (
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setExtendPassId(p.id);
                                setExtendDate(p.valid_until);
                              }}
                            >
                              Przedłuż
                            </button>
                          )}
                        </div>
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
  );
}
