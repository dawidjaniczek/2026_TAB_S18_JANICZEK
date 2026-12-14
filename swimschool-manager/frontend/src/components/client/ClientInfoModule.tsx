import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { ClientSchoolInfo } from "../../types/api";
import { SKILL_LEVEL_LABELS } from "../../utils/labels";

export function ClientInfoModule() {
  const [info, setInfo] = useState<ClientSchoolInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getSchoolInfo()
      .then(setInfo)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Nie udało się pobrać informacji")
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="muted-text">Ładowanie komunikatów szkółki...</p>;
  if (error || !info) return <div className="error-banner">{error ?? "Brak danych."}</div>;

  return (
    <div>
      <div className="panel-card">
        <h2 style={{ marginTop: 0 }}>Komunikaty i zasady szkółki</h2>
        <div className="info-list">
          {info.announcements.map((a) => (
            <div key={a.id} className="info-item">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 6,
                }}
              >
                <h4>{a.title}</h4>
                <span className="badge badge-info">{a.category}</span>
              </div>
              <p>{a.body}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="subgrid-2">
        <div className="panel-card">
          <h3 style={{ marginTop: 0 }}>Obiekty basenowe</h3>
          <div className="info-list">
            {info.facilities.map((f) => (
              <div key={f.id} className="info-item">
                <h4>{f.name}</h4>
                <p>
                  {f.address ?? "—"}
                  {f.city ? `, ${f.city}` : ""}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="panel-card">
          <h3 style={{ marginTop: 0 }}>Grupy pływackie szkółki</h3>
          <div className="info-list">
            {info.groups.map((g) => (
              <div key={g.id} className="info-item">
                <h4>{g.name}</h4>
                <p>
                  Poziom:{" "}
                  {g.target_skill_level
                    ? SKILL_LEVEL_LABELS[g.target_skill_level]
                    : "Dowolny"}{" "}
                  • Wiek: {g.min_age ?? "?"}–{g.max_age ?? "?"} lat • Uczestnicy:{" "}
                  {g.active_members_count ?? 0}/{g.max_participants ?? "∞"}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
