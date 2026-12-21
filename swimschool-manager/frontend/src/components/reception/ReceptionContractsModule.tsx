import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { api } from "../../api/client";
import type { ClientItem, ContractItem, GuardianItem } from "../../types/api";
import { formatDateTime, statusBadgeClass } from "../../utils/labels";
import {
  ALLOWED_DOC_ACCEPT,
  ALLOWED_DOC_ERROR,
  isAllowedDocumentFile,
} from "../panels/calendarUtils";

export function ReceptionContractsModule() {
  const [contracts, setContracts] = useState<ContractItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [guardiansState, setGuardiansState] = useState<{
    clientId: string;
    items: GuardianItem[];
  }>({ clientId: "", items: [] });

  const [signedFilter, setSignedFilter] = useState<"" | "true" | "false">("");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add contract state (pełna zgodność z panelem Admina + wybór kursanta/opiekuna)
  const [showCreate, setShowCreate] = useState(false);
  const [newClientId, setNewClientId] = useState("");
  const [newGuardianId, setNewGuardianId] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newTemplateUrl, setNewTemplateUrl] = useState("");
  const [newSignedUrl, setNewSignedUrl] = useState("");
  const [newFile, setNewFile] = useState<File | null>(null);
  const [newIsSigned, setNewIsSigned] = useState(false);
  const [savingContract, setSavingContract] = useState(false);

  // Edit contract state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editTemplateUrl, setEditTemplateUrl] = useState("");
  const [editSignedUrl, setEditSignedUrl] = useState("");
  const [editFile, setEditFile] = useState<File | null>(null);
  const [editIsSigned, setEditIsSigned] = useState(false);

  const [uploadingId, setUploadingId] = useState<string | null>(null);

  async function reloadData(filter: "" | "true" | "false" = signedFilter) {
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
      if (clientsData.length > 0 && !newClientId) {
        setNewClientId(clientsData[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Błąd pobierania umów.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([api.getContracts(), api.getClients()])
      .then(([contractsData, clientsData]) => {
        if (!active) return;
        setContracts(contractsData);
        setClients(clientsData);
        if (clientsData.length > 0) {
          setNewClientId((prev) => prev || clientsData[0].id);
        }
        setError(null);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Błąd pobierania umów."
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

  useEffect(() => {
    if (!newClientId) return;
    let active = true;
    api
      .getClientDetails(newClientId)
      .then((details) => {
        if (!active) return;
        setGuardiansState({ clientId: newClientId, items: details.guardians });
        setNewGuardianId(details.guardians[0]?.id ?? "");
      })
      .catch(() => {
        if (active) {
          setGuardiansState({ clientId: newClientId, items: [] });
          setNewGuardianId("");
        }
      });
    return () => {
      active = false;
    };
  }, [newClientId]);

  const clientGuardians =
    guardiansState.clientId === newClientId ? guardiansState.items : [];

  const filteredContracts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return contracts;
    return contracts.filter((ct) => {
      const haystack = [
        ct.title,
        ct.client_name ?? "",
        ct.guardian_name ?? "",
        ct.file_name ?? "",
        ct.signed_file_url ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [contracts, searchQuery]);

  function handleNewFilePick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!file) return;
    if (!isAllowedDocumentFile(file)) {
      setError(ALLOWED_DOC_ERROR);
      return;
    }
    setError(null);
    setNewFile(file);
    if (!newTitle.trim()) {
      setNewTitle(file.name);
    }
  }

  function handleEditFilePick(e: ChangeEvent<HTMLInputElement>) {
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

  async function handleQuickUploadFile(
    contractId: string,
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
      setUploadingId(contractId);
      setError(null);
      setNotice(null);
      await api.uploadContractFile(contractId, file);
      setNotice(`Wgrano plik umowy: ${file.name}`);
      await reloadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się wgrać pliku umowy."
      );
    } finally {
      setUploadingId(null);
    }
  }

  async function handleDownloadFile(contract: ContractItem) {
    try {
      setError(null);
      await api.downloadContractFile(
        contract.id,
        contract.file_name || contract.title || "umowa.pdf"
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się pobrać pliku umowy."
      );
    }
  }

  async function handleCreateContract(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!newClientId) {
      setError("Wybierz kursanta.");
      return;
    }
    if (!newTitle.trim()) {
      setError("Podaj tytuł umowy.");
      return;
    }
    try {
      setSavingContract(true);
      setError(null);
      setNotice(null);
      const created = await api.createContract({
        client_id: newClientId,
        guardian_id: newGuardianId || null,
        title: newTitle.trim(),
        template_url: newTemplateUrl.trim() || null,
        signed_file_url: newFile ? null : newSignedUrl.trim() || null,
        is_signed: newIsSigned,
      });

      if (newFile) {
        await api.uploadContractFile(created.id, newFile);
      }

      const uploadedName = newFile?.name;
      setNewTitle("");
      setNewTemplateUrl("");
      setNewSignedUrl("");
      setNewFile(null);
      setNewIsSigned(false);
      setShowCreate(false);
      setNotice(
        uploadedName
          ? `Dodano nową umowę i wgrano plik: ${uploadedName}`
          : "Dodano nową umowę."
      );
      await reloadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Nie udało się dodać umowy."
      );
    } finally {
      setSavingContract(false);
    }
  }

  function startEditContract(contract: ContractItem) {
    setShowCreate(false);
    setEditingId(contract.id);
    setEditTitle(contract.title);
    setEditTemplateUrl(contract.template_url ?? "");
    setEditSignedUrl(contract.signed_file_url ?? "");
    setEditFile(null);
    setEditIsSigned(contract.is_signed);
    setError(null);
    setNotice(null);
  }

  async function handleSaveEdit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingId) return;
    if (!editTitle.trim()) {
      setError("Tytuł umowy nie może być pusty.");
      return;
    }
    try {
      setSavingContract(true);
      setError(null);
      setNotice(null);
      await api.updateContract(editingId, {
        title: editTitle.trim(),
        template_url: editTemplateUrl.trim() || null,
        ...(editFile
          ? {}
          : { signed_file_url: editSignedUrl.trim() || null }),
        is_signed: editIsSigned,
      });

      if (editFile) {
        await api.uploadContractFile(editingId, editFile);
      }

      setEditingId(null);
      setEditFile(null);
      setNotice("Zapisano zmiany w umowie.");
      await reloadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Nie udało się zapisać umowy."
      );
    } finally {
      setSavingContract(false);
    }
  }

  async function handleToggleSigned(contract: ContractItem) {
    try {
      setError(null);
      setNotice(null);
      await api.updateContract(contract.id, { is_signed: !contract.is_signed });
      setNotice(
        contract.is_signed
          ? "Cofnięto status podpisania umowy."
          : "Oznaczono umowę jako podpisaną."
      );
      await reloadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się zaktualizować statusu umowy."
      );
    }
  }

  async function handleDeleteContract(contractId: string) {
    if (!window.confirm("Czy na pewno chcesz anulować i usunąć tę umowę?")) {
      return;
    }
    try {
      setError(null);
      setNotice(null);
      await api.deleteContract(contractId);
      if (editingId === contractId) setEditingId(null);
      setNotice("Usunięto umowę.");
      await reloadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Nie udało się usunąć umowy."
      );
    }
  }

  return (
    <div className="panel-card">
      <div className="panel-header">
        <div>
          <h2>Umowy i dokumenty kursantów</h2>
          <p className="muted-text" style={{ margin: "4px 0 0" }}>
            Wspólna baza umów z panelem administratora — dodawaj, edytuj,
            wgrywaj i pobieraj pliki umów oraz zarządzaj statusem podpisania.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setEditingId(null);
            setShowCreate((prev) => !prev);
          }}
        >
          {showCreate ? "Zamknij formularz" : "+ Dodaj umowę"}
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      {showCreate && (
        <form className="inline-modal" onSubmit={handleCreateContract}>
          <h3 style={{ marginTop: 0 }}>Nowa umowa</h3>
          <div className="form-grid">
            <div className="form-field">
              <label>Kursant *</label>
              <select
                className="select"
                value={newClientId}
                onChange={(e) => setNewClientId(e.target.value)}
                required
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.first_name} {c.last_name} ({c.phone})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Opiekun podpisujący (opcjonalnie)</label>
              <select
                className="select"
                value={newGuardianId}
                onChange={(e) => setNewGuardianId(e.target.value)}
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
              <label>Tytuł umowy *</label>
              <input
                className="input"
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="np. Umowa_Nauka_Plywania_2026.pdf"
                required
              />
            </div>
            <div className="form-field">
              <label>Ścieżka szablonu</label>
              <input
                className="input"
                type="text"
                value={newTemplateUrl}
                onChange={(e) => setNewTemplateUrl(e.target.value)}
                placeholder="/templates/umowa.pdf"
              />
            </div>
            <div className="form-field">
              <label>Ścieżka pliku umowy (opcjonalnie)</label>
              <input
                className="input"
                type="text"
                value={newSignedUrl}
                onChange={(e) => setNewSignedUrl(e.target.value)}
                placeholder="/signed/klient.pdf"
                disabled={Boolean(newFile)}
              />
            </div>
          </div>

          <div className="file-picker-row" style={{ marginTop: 12 }}>
            <label className="file-picker-button">
              <span>📁 Wybierz plik z dysku</span>
              <input
                type="file"
                accept={ALLOWED_DOC_ACCEPT}
                onChange={handleNewFilePick}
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

          <label className="checkbox-field" style={{ marginTop: 10 }}>
            <input
              type="checkbox"
              checked={newIsSigned}
              onChange={(e) => setNewIsSigned(e.target.checked)}
            />
            <span>Umowa podpisana</span>
          </label>

          <div className="actions-row" style={{ marginTop: 12 }}>
            <button
              className="btn btn-primary"
              type="submit"
              disabled={savingContract}
            >
              {savingContract ? "Zapisywanie..." : "Dodaj umowę"}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShowCreate(false)}
            >
              Anuluj
            </button>
          </div>
        </form>
      )}

      <div className="toolbar">
        <input
          className="input"
          type="text"
          style={{ minWidth: 240 }}
          placeholder="Szukaj po kursancie, opiekunie lub tytule..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <select
          className="select"
          value={signedFilter}
          onChange={(e) => {
            const val = e.target.value as "" | "true" | "false";
            setSignedFilter(val);
            reloadData(val);
          }}
        >
          <option value="">Wszystkie umowy</option>
          <option value="true">Podpisane</option>
          <option value="false">Niepodpisane</option>
        </select>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => reloadData(signedFilter)}
        >
          Odśwież
        </button>
        <span className="count-pill">Wyników: {filteredContracts.length}</span>
      </div>

      {loading ? (
        <p className="muted-text">Ładowanie umów...</p>
      ) : filteredContracts.length === 0 ? (
        <p className="muted-text">Brak umów spełniających kryteria.</p>
      ) : (
        <div className="drawer-list">
          {filteredContracts.map((contract) => (
            <div key={contract.id} className="drawer-item-card">
              {editingId === contract.id ? (
                <form className="compact-form" onSubmit={handleSaveEdit}>
                  <div className="compact-form-grid">
                    <label className="form-field">
                      <span>Tytuł umowy *</span>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        required
                      />
                    </label>
                    <label className="form-field">
                      <span>Szablon</span>
                      <input
                        type="text"
                        value={editTemplateUrl}
                        onChange={(e) => setEditTemplateUrl(e.target.value)}
                      />
                    </label>
                    <label className="form-field">
                      <span>Ścieżka pliku umowy</span>
                      <input
                        type="text"
                        value={editSignedUrl}
                        onChange={(e) => setEditSignedUrl(e.target.value)}
                        disabled={Boolean(editFile)}
                      />
                    </label>
                  </div>

                  <div className="file-picker-row">
                    <label className="file-picker-button">
                      <span>📁 Wybierz nowy plik z dysku</span>
                      <input
                        type="file"
                        accept={ALLOWED_DOC_ACCEPT}
                        onChange={handleEditFilePick}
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
                      contract.has_file && (
                        <button
                          type="button"
                          className="secondary-action"
                          onClick={() => handleDownloadFile(contract)}
                        >
                          ⬇ Pobierz obecny plik
                        </button>
                      )
                    )}
                  </div>

                  <label className="checkbox-field">
                    <input
                      type="checkbox"
                      checked={editIsSigned}
                      onChange={(e) => setEditIsSigned(e.target.checked)}
                    />
                    <span>Umowa podpisana</span>
                  </label>

                  <div className="action-row">
                    <button
                      type="submit"
                      className="primary-action small-btn"
                      disabled={savingContract}
                    >
                      {savingContract ? "Zapisywanie..." : "Zapisz"}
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
                      <strong>{contract.title}</strong>
                      <div className="sub-text">
                        Kursant:{" "}
                        <strong>{contract.client_name ?? "—"}</strong>
                        {contract.guardian_name
                          ? ` • Opiekun: ${contract.guardian_name}`
                          : " • Kursant samodzielnie"}
                      </div>
                      <div className="sub-text">
                        Wygenerowano: {formatDateTime(contract.generated_at)}
                        {contract.template_url
                          ? ` • Szablon: ${contract.template_url}`
                          : ""}
                      </div>
                    </div>
                    <span
                      className={statusBadgeClass(
                        contract.is_signed ? "SIGNED" : "UNSIGNED"
                      )}
                    >
                      {contract.is_signed ? "Podpisana" : "Niepodpisana"}
                    </span>
                  </div>

                  <div className="contract-file-bar">
                    <div className="contract-file-info">
                      <span className="sub-text">Plik umowy: </span>
                      {contract.signed_file_url ? (
                        <code>
                          {contract.file_name || contract.signed_file_url}
                        </code>
                      ) : (
                        <span className="sub-text">brak pliku</span>
                      )}
                      {contract.signed_file_url && !contract.has_file && (
                        <span className="sub-text">
                          {" "}
                          (tylko ścieżka — wgraj plik z dysku)
                        </span>
                      )}
                    </div>

                    <div className="action-row">
                      <label className="file-picker-button compact-file-btn">
                        <span>
                          {uploadingId === contract.id
                            ? "Wgrywanie..."
                            : contract.has_file
                              ? "⬆ Zmień plik"
                              : "⬆ Dodaj plik"}
                        </span>
                        <input
                          type="file"
                          accept={ALLOWED_DOC_ACCEPT}
                          disabled={uploadingId === contract.id}
                          onChange={(e) =>
                            handleQuickUploadFile(contract.id, e)
                          }
                          hidden
                        />
                      </label>

                      <button
                        type="button"
                        className="secondary-action"
                        disabled={!contract.has_file}
                        title={
                          contract.has_file
                            ? "Pobierz plik umowy na dysk"
                            : "Najpierw wgraj plik umowy z dysku"
                        }
                        onClick={() => handleDownloadFile(contract)}
                      >
                        ⬇ Pobierz plik
                      </button>
                    </div>
                  </div>

                  <div className="action-row">
                    <button
                      type="button"
                      className="secondary-action"
                      onClick={() => handleToggleSigned(contract)}
                    >
                      {contract.is_signed
                        ? "Cofnij podpis"
                        : "Oznacz jako podpisaną"}
                    </button>
                    <button
                      type="button"
                      className="secondary-action"
                      onClick={() => startEditContract(contract)}
                    >
                      Edytuj
                    </button>
                    <button
                      type="button"
                      className="danger-action"
                      onClick={() => handleDeleteContract(contract.id)}
                    >
                      Anuluj / Usuń
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
