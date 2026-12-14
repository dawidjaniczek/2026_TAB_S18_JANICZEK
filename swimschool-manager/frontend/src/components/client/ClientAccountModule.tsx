import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type { ClientProfile } from "../../types/api";
import {
  CLIENT_STATUS_LABELS,
  formatDate,
  MEMBERSHIP_STATUS_LABELS,
  SKILL_LEVEL_LABELS,
  statusBadgeClass,
} from "../../utils/labels";

interface Props {
  onContactSynced?: (email: string, phone: string) => void;
}

export function ClientAccountModule({ onContactSynced }: Props) {
  const [profile, setProfile] = useState<ClientProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  async function loadProfile() {
    try {
      setLoading(true);
      setError(null);
      const data = await api.getMyProfile();
      setProfile(data);
      setEmail(data.email ?? data.account_email ?? "");
      setPhone(data.phone ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się pobrać profilu");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
  }, []);

  async function handleContactSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      setError(null);
      setNotice(null);
      const updated = await api.updateMyContact(email, phone);
      onContactSynced?.(updated.email, updated.phone);
      setNotice("Zaktualizowano dane kontaktowe.");
      await loadProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się zapisać danych kontaktowych");
    }
  }

  async function handlePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      setError(null);
      setNotice(null);
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setNotice("Hasło zostało zmienione.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się zmienić hasła");
    }
  }

  if (loading) return <p className="muted-text">Ładowanie danych konta...</p>;
  if (!profile) return <div className="error-banner">{error ?? "Brak danych profilu."}</div>;

  return (
    <div>
      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      <div className="kpi-grid">
        <div className="kpi-box">
          <div className="kpi-label">Poziom pływania</div>
          <div className="kpi-value" style={{ fontSize: 18 }}>
            {SKILL_LEVEL_LABELS[profile.skill_level] ?? profile.skill_level}
          </div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Status kursanta</div>
          <div className="kpi-value" style={{ fontSize: 18 }}>
            <span className={statusBadgeClass(profile.status)}>
              {CLIENT_STATUS_LABELS[profile.status] ?? profile.status}
            </span>
          </div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Aktywny karnet</div>
          <div className="kpi-value">
            {profile.active_pass ? profile.active_pass.counter : "Brak"}
          </div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Umowy</div>
          <div className="kpi-value">
            {profile.contracts_summary.signed}/{profile.contracts_summary.total} podpisane
          </div>
        </div>
      </div>

      <div className="subgrid-2">
        <div className="panel-card">
          <div className="panel-header">
            <h3>Dane kursanta i kontakt</h3>
            <span className="badge badge-info">
              {profile.is_minor ? "Osoba niepełnoletnia" : "Osoba pełnoletnia"}
            </span>
          </div>

          <div className="info-list" style={{ marginBottom: 18 }}>
            <div className="info-item">
              <h4>
                {profile.first_name} {profile.last_name}
              </h4>
              <p>
                Data urodzenia: <strong>{formatDate(profile.birth_date)}</strong>
                {profile.notes ? ` • Uwagi: ${profile.notes}` : ""}
              </p>
            </div>
          </div>

          <form onSubmit={handleContactSubmit}>
            <div className="form-grid">
              <div className="form-field">
                <label>Adres e-mail *</label>
                <input
                  className="input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label>Numer telefonu *</label>
                <input
                  className="input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </div>
            </div>
            <button className="btn btn-primary btn-sm" type="submit">
              Zaktualizuj dane kontaktowe
            </button>
          </form>

          <hr style={{ border: "none", borderTop: "1px solid #e5edf2", margin: "20px 0" }} />

          <h4 style={{ marginTop: 0 }}>Zmiana hasła</h4>
          <form onSubmit={handlePasswordSubmit}>
            <div className="form-grid">
              <div className="form-field">
                <label>Aktualne hasło</label>
                <input
                  className="input"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label>Nowe hasło (min. 6 znaków)</label>
                <input
                  className="input"
                  type="password"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>
            </div>
            <button className="btn btn-secondary btn-sm" type="submit">
              Zmień hasło
            </button>
          </form>
        </div>

        <div className="panel-card">
          <h3 style={{ marginTop: 0 }}>Grupy pływackie i opiekunowie</h3>

          <h4>Moje grupy ({profile.memberships.length})</h4>
          {profile.memberships.length === 0 ? (
            <p className="muted-text">Nie jesteś przypisany do żadnej grupy.</p>
          ) : (
            <div className="info-list" style={{ marginBottom: 18 }}>
              {profile.memberships.map((m) => (
                <div key={m.id} className="info-item">
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <h4>{m.group_name}</h4>
                    <span className={statusBadgeClass(m.status)}>
                      {MEMBERSHIP_STATUS_LABELS[m.status] ?? m.status}
                    </span>
                  </div>
                  <p>
                    Poziom:{" "}
                    {m.target_skill_level
                      ? SKILL_LEVEL_LABELS[m.target_skill_level]
                      : "Wszystkie"}{" "}
                    • Instruktor: {m.instructors ?? "—"}
                  </p>
                  <p className="muted-text" style={{ fontSize: 12 }}>
                    Dołączono: {formatDate(m.joined_at)}
                  </p>
                </div>
              ))}
            </div>
          )}

          <h4>Opiekunowie prawni ({profile.guardians.length})</h4>
          {profile.guardians.length === 0 ? (
            <p className="muted-text">Brak przypisanych opiekunów.</p>
          ) : (
            <div className="info-list">
              {profile.guardians.map((g) => (
                <div key={g.id} className="info-item">
                  <h4>
                    {g.first_name} {g.last_name}
                  </h4>
                  <p>
                    Tel: {g.phone ?? "—"} • E-mail: {g.email ?? "—"}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
