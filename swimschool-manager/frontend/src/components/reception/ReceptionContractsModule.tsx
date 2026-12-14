import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type { ClientItem, ContractItem, GuardianItem } from "../../types/api";
import { formatDateTime, statusBadgeClass } from "../../utils/labels";

export function ReceptionContractsModule() {
  const [contracts, setContracts] = useState<ContractItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [clientGuardians, setClientGuardians] = useState<GuardianItem[]>([]);
  const [signedFilter, setSignedFilter] = useState<"" | "true" | "false">("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [newContract, setNewContract] = useState({
    client_id: "",
    guardian_id: "",
    title: "Umowa_Nauka_Plywania_2026.pdf",
    template_url: "/templates/umowa_standard.pdf",
  });

  const [signingId, setSigningId] = useState<string | null>(null);
  const [signedUrl, setSignedUrl] = useState("");

  async function loadData(filter = signedFilter) {
    try {
      setLoading(true);
      setError(null);
      const [contractsData, clientsData] = await Promise.all([
        api.getContracts(
          filter === "" ? undefined : { is_signed: filter === "true" }
        ),
        api.getClients(),
      ]);
      setContracts(contractsData);
      setClients(clientsData);
      if (clientsData.length > 0 && !newContract.client_id) {
        setNewContract((prev) => ({ ...prev, client_id: clientsData[0].id }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Błąd pobierania umów");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData("");
  }, []);

  useEffect(() => {
    if (!newContract.client_id) {
      setClientGuardians([]);
      return;
    }
    api
      .getClientDetails(newContract.client_id)
      .then((details) => {
        setClientGuardians(details.guardians);
        setNewContract((prev) => ({
          ...prev,
          guardian_id: details.guardians[0]?.id ?? "",
        }));
      })
      .catch(() => setClientGuardians([]));
  }, [newContract.client_id]);

  async function handleCreateContract(e: FormEvent) {
    e.preventDefault();
    try {
      setError(null);
      setNotice(null);
      await api.createContract({
        client_id: newContract.client_id,
        guardian_id: newContract.guardian_id || null,
        title: newContract.title,
        template_url: newContract.template_url || null,
      });
      setShowCreate(false);
      setNotice("Wygenerowano nowy dokument umowy.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się utworzyć umowy");
    }
  }

  async function handleSignSubmit(e: FormEvent) {
    e.preventDefault();
    if (!signingId || !signedUrl) return;
    try {
      setError(null);
      setNotice(null);
      await api.signContract(signingId, signedUrl);
      setSigningId(null);
      setSignedUrl("");
      setNotice("Umowa została oznaczona jako podpisana.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się zapisać podpisu");
    }
  }

  async function handleDeleteContract(contractId: string) {
    try {
      setError(null);
      setNotice(null);
      await api.deleteContract(contractId);
      setNotice("Usunięto niepodpisaną umowę.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się usunąć umowy");
    }
  }

  return (
    <div className="panel-card">
      <div className="panel-header">
        <div>
          <h2>Umowy i dokumenty kursantów</h2>
          <p className="muted-text" style={{ margin: "4px 0 0" }}>
            Generuj umowy (dla dorosłych lub opiekunów prawnych) i rejestruj podpisane skany.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreate((prev) => !prev)}>
          {showCreate ? "Zamknij formularz" : "+ Nowa umowa"}
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      {showCreate && (
        <form className="inline-modal" onSubmit={handleCreateContract}>
          <h3 style={{ marginTop: 0 }}>Nowy dokument umowy</h3>
          <div className="form-grid">
            <div className="form-field">
              <label>Kursant *</label>
              <select
                className="select"
                value={newContract.client_id}
                onChange={(e) => setNewContract({ ...newContract, client_id: e.target.value })}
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
              <label>Opiekun podpisujący (opcjonalnie)</label>
              <select
                className="select"
                value={newContract.guardian_id}
                onChange={(e) =>
                  setNewContract({ ...newContract, guardian_id: e.target.value })
                }
              >
                <option value="">Brak (kursant pełnoletni)</option>
                {clientGuardians.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.first_name} {g.last_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Tytuł dokumentu *</label>
              <input
                className="input"
                value={newContract.title}
                onChange={(e) => setNewContract({ ...newContract, title: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label>Szablon URL</label>
              <input
                className="input"
                value={newContract.template_url}
                onChange={(e) =>
                  setNewContract({ ...newContract, template_url: e.target.value })
                }
              />
            </div>
          </div>
          <button className="btn btn-primary" type="submit">
            Utwórz umowę
          </button>
        </form>
      )}

      {signingId && (
        <form className="inline-modal" onSubmit={handleSignSubmit}>
          <h4 style={{ marginTop: 0 }}>Oznacz umowę jako podpisaną</h4>
          <div className="toolbar">
            <input
              className="input"
              style={{ minWidth: 300 }}
              value={signedUrl}
              onChange={(e) => setSignedUrl(e.target.value)}
              placeholder="/signed/nazwa_pliku.pdf"
              required
            />
            <button className="btn btn-primary btn-sm" type="submit">
              Zatwierdź podpis
            </button>
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => setSigningId(null)}
            >
              Anuluj
            </button>
          </div>
        </form>
      )}

      <div className="toolbar">
        <select
          className="select"
          value={signedFilter}
          onChange={(e) => {
            const val = e.target.value as "" | "true" | "false";
            setSignedFilter(val);
            loadData(val);
          }}
        >
          <option value="">Wszystkie umowy</option>
          <option value="true">Podpisane</option>
          <option value="false">Oczekujące na podpis</option>
        </select>
        <button className="btn btn-secondary" onClick={() => loadData(signedFilter)}>
          Odśwież
        </button>
      </div>

      {loading ? (
        <p className="muted-text">Ładowanie umów...</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Dokument</th>
                <th>Kursant</th>
                <th>Opiekun</th>
                <th>Data wygenerowania</th>
                <th>Status</th>
                <th>Akcje</th>
              </tr>
            </thead>
            <tbody>
              {contracts.map((ct) => (
                <tr key={ct.id}>
                  <td>
                    <strong>{ct.title}</strong>
                    <div className="muted-text" style={{ fontSize: 12 }}>
                      {ct.signed_file_url
                        ? `Skan: ${ct.signed_file_url}`
                        : ct.template_url
                          ? `Szablon: ${ct.template_url}`
                          : "—"}
                    </div>
                  </td>
                  <td>{ct.client_name ?? "—"}</td>
                  <td>{ct.guardian_name ?? "Kursant samodzielnie"}</td>
                  <td>{formatDateTime(ct.generated_at)}</td>
                  <td>
                    <span className={statusBadgeClass(ct.is_signed ? "SIGNED" : "UNSIGNED")}>
                      {ct.is_signed ? "Podpisana" : "Do podpisu"}
                    </span>
                  </td>
                  <td>
                    {!ct.is_signed && (
                      <div className="actions-row">
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setSigningId(ct.id);
                            setSignedUrl(`/signed/${ct.title}`);
                          }}
                        >
                          Oznacz podpis
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDeleteContract(ct.id)}
                        >
                          Usuń
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
