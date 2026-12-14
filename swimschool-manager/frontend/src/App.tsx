import { useState, type FormEvent } from 'react'
import './App.css'
import { api } from './api/client'
import { BookingsTable } from './components/BookingsTable'
import { ClientAccountModule } from './components/client/ClientAccountModule'
import { ClientInfoModule } from './components/client/ClientInfoModule'
import { ClientPassesContractsModule } from './components/client/ClientPassesContractsModule'
import { ClientSessionsModule } from './components/client/ClientSessionsModule'
import { ReceptionBookingsModule } from './components/reception/ReceptionBookingsModule'
import { ReceptionClientsModule } from './components/reception/ReceptionClientsModule'
import { ReceptionContractsModule } from './components/reception/ReceptionContractsModule'
import { ReceptionPassesModule } from './components/reception/ReceptionPassesModule'
import type { AuthUser, UserRole } from './types/api'

type ReceptionModule = 'clients' | 'bookings' | 'passes' | 'contracts'
type ClientModule = 'account' | 'sessions' | 'passes' | 'info'

const roleNames: Record<UserRole, string> = {
  ADMIN: 'Administrator',
  RECEPTION: 'Recepcja',
  INSTRUCTOR: 'Instruktor',
  USER: 'Klient',
}

function getSavedUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem('swimschool_user')
    return raw ? (JSON.parse(raw) as AuthUser) : null
  } catch {
    return null
  }
}

function App() {
  const [user, setUser] = useState<AuthUser | null>(getSavedUser)
  const [receptionModule, setReceptionModule] = useState<ReceptionModule | null>(null)
  const [clientModule, setClientModule] = useState<ClientModule | null>(null)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const handleLogin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()

    if (!email || !password) {
      setError('Wprowadź adres e-mail i hasło.')
      return
    }

    setError(null)
    setLoading(true)

    try {
      const loggedUser = await api.login(email, password)
      localStorage.setItem('swimschool_user', JSON.stringify(loggedUser))
      setUser(loggedUser)
      setReceptionModule(null)
      setClientModule(null)
      setPassword('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zalogować.')
    } finally {
      setLoading(false)
    }
  }

  const handleLogout = () => {
    localStorage.removeItem('swimschool_user')
    setUser(null)
    setReceptionModule(null)
    setClientModule(null)
    setPassword('')
    setError(null)
  }

  const handleContactSynced = (newEmail: string, newPhone: string) => {
    if (!user) return
    const updated = { ...user, email: newEmail, phone: newPhone }
    localStorage.setItem('swimschool_user', JSON.stringify(updated))
    setUser(updated)
  }

  if (user) {
    return (
      <div className="dashboard">
        <header className="topbar">
          <div className="brand">
            <div className="brand-icon">≋</div>
            <div>
              <strong>AQUA MANAGER</strong>
              <span>SYSTEM ZARZĄDZANIA</span>
            </div>
          </div>

          <div className="topbar-actions">
            <span className="topbar-user">
              {user.first_name} {user.last_name} ({roleNames[user.role]})
            </span>
            <button className="logout-button" onClick={handleLogout}>
              Wyloguj się ↗
            </button>
          </div>
        </header>

        <main className="dashboard-content">
          <div className="welcome-label">
            {user.role === 'RECEPTION'
              ? 'PANEL RECEPCJI'
              : user.role === 'USER'
                ? 'PORTAL KLIENTA'
                : 'PANEL UŻYTKOWNIKA'}
          </div>
          <h1>Witaj, {user.first_name}!</h1>
          <p className="dashboard-description">
            Zalogowano jako:{' '}
            <strong>
              {user.first_name} {user.last_name} ({roleNames[user.role]})
            </strong>
          </p>

          {user.role === 'RECEPTION' && (
            <>
              {receptionModule !== null && (
                <div className="module-nav">
                  <button
                    className="nav-pill"
                    onClick={() => setReceptionModule(null)}
                  >
                    ← Pulpit recepcji
                  </button>
                  <button
                    className={`nav-pill ${receptionModule === 'clients' ? 'active' : ''}`}
                    onClick={() => setReceptionModule('clients')}
                  >
                    Kursanci
                  </button>
                  <button
                    className={`nav-pill ${receptionModule === 'bookings' ? 'active' : ''}`}
                    onClick={() => setReceptionModule('bookings')}
                  >
                    Rezerwacje
                  </button>
                  <button
                    className={`nav-pill ${receptionModule === 'passes' ? 'active' : ''}`}
                    onClick={() => setReceptionModule('passes')}
                  >
                    Karnety
                  </button>
                  <button
                    className={`nav-pill ${receptionModule === 'contracts' ? 'active' : ''}`}
                    onClick={() => setReceptionModule('contracts')}
                  >
                    Umowy
                  </button>
                </div>
              )}

              {receptionModule === null && (
                <>
                  <div className="dashboard-grid">
                    <DashboardCard
                      icon="♙"
                      title="Kursanci"
                      description="Zarządzaj kartotekami, opiekunami i grupami."
                      onClick={() => setReceptionModule('clients')}
                    />
                    <DashboardCard
                      icon="◷"
                      title="Rezerwacje"
                      description="Obsługuj zapisy, przekładanie, odwołania i obecności."
                      onClick={() => setReceptionModule('bookings')}
                    />
                    <DashboardCard
                      icon="▤"
                      title="Karnety"
                      description="Wystawiaj karnety, zamrażaj i przedłużaj ważność."
                      onClick={() => setReceptionModule('passes')}
                    />
                    <DashboardCard
                      icon="✓"
                      title="Umowy"
                      description="Generuj umowy i oznaczaj podpisane dokumenty."
                      onClick={() => setReceptionModule('contracts')}
                    />
                  </div>

                  <section style={{ marginTop: '2.5rem' }}>
                    <h2>Bieżące rezerwacje i obecności</h2>
                    <BookingsTable />
                  </section>
                </>
              )}

              {receptionModule === 'clients' && <ReceptionClientsModule />}
              {receptionModule === 'bookings' && <ReceptionBookingsModule />}
              {receptionModule === 'passes' && <ReceptionPassesModule />}
              {receptionModule === 'contracts' && <ReceptionContractsModule />}
            </>
          )}

          {user.role === 'USER' && (
            <>
              {clientModule !== null && (
                <div className="module-nav">
                  <button
                    className="nav-pill"
                    onClick={() => setClientModule(null)}
                  >
                    ← Pulpit klienta
                  </button>
                  <button
                    className={`nav-pill ${clientModule === 'account' ? 'active' : ''}`}
                    onClick={() => setClientModule('account')}
                  >
                    Moje konto
                  </button>
                  <button
                    className={`nav-pill ${clientModule === 'sessions' ? 'active' : ''}`}
                    onClick={() => setClientModule('sessions')}
                  >
                    Moje zajęcia
                  </button>
                  <button
                    className={`nav-pill ${clientModule === 'passes' ? 'active' : ''}`}
                    onClick={() => setClientModule('passes')}
                  >
                    Karnety i umowy
                  </button>
                  <button
                    className={`nav-pill ${clientModule === 'info' ? 'active' : ''}`}
                    onClick={() => setClientModule('info')}
                  >
                    Informacje
                  </button>
                </div>
              )}

              {clientModule === null && (
                <div className="dashboard-grid">
                  <DashboardCard
                    icon="♙"
                    title="Moje konto"
                    description="Dane kursanta, edycja kontaktu, opiekunowie i grupy."
                    onClick={() => setClientModule('account')}
                  />
                  <DashboardCard
                    icon="◷"
                    title="Moje zajęcia"
                    description="Przeglądaj rezerwacje, zapisuj się i zmieniaj terminy."
                    onClick={() => setClientModule('sessions')}
                  />
                  <DashboardCard
                    icon="✓"
                    title="Karnety i umowy"
                    description="Sprawdź liczniki wejść, ważność karnetów i umowy."
                    onClick={() => setClientModule('passes')}
                  />
                  <DashboardCard
                    icon="▤"
                    title="Informacje"
                    description="Sprawdź komunikaty szkółki, obiekty i grupy."
                    onClick={() => setClientModule('info')}
                  />
                </div>
              )}

              {clientModule === 'account' && (
                <ClientAccountModule onContactSynced={handleContactSynced} />
              )}
              {clientModule === 'sessions' && <ClientSessionsModule />}
              {clientModule === 'passes' && <ClientPassesContractsModule />}
              {clientModule === 'info' && <ClientInfoModule />}
            </>
          )}

          {user.role === 'ADMIN' && (
            <>
              <div className="dashboard-grid">
                <DashboardCard
                  icon="♙"
                  title="Użytkownicy"
                  description="Zarządzaj kontami i uprawnieniami."
                />
                <DashboardCard
                  icon="▦"
                  title="Grupy pływackie"
                  description="Zarządzaj grupami i przydziałami."
                />
                <DashboardCard
                  icon="◷"
                  title="Harmonogram"
                  description="Zarządzaj terminami zajęć."
                />
                <DashboardCard
                  icon="▤"
                  title="Raporty"
                  description="Przeglądaj dane i statystyki."
                />
              </div>

              <section style={{ marginTop: '2.5rem' }}>
                <h2>Bieżące rezerwacje i obecności (dane z bazy PostgreSQL)</h2>
                <BookingsTable />
              </section>
            </>
          )}

          {user.role === 'INSTRUCTOR' && (
            <>
              <div className="dashboard-grid">
                <DashboardCard
                  icon="♙"
                  title="Moje grupy"
                  description="Przeglądaj przypisane grupy."
                />
                <DashboardCard
                  icon="◷"
                  title="Harmonogram"
                  description="Sprawdź swoje nadchodzące zajęcia."
                />
                <DashboardCard
                  icon="✓"
                  title="Obecności"
                  description="Zarządzaj obecnością uczestników."
                />
                <DashboardCard
                  icon="▤"
                  title="Poziomy i uwagi"
                  description="Przeglądaj poziom i notatki o kursantach."
                />
              </div>

              <section style={{ marginTop: '2.5rem' }}>
                <h2>Bieżące rezerwacje i obecności (dane z bazy PostgreSQL)</h2>
                <BookingsTable />
              </section>
            </>
          )}
        </main>
      </div>
    )
  }

  return (
    <div className="login-page">
      <section className="visual-panel">
        <div className="visual-brand">
          <div className="brand-icon">≋</div>
          <div>
            <strong>AQUA MANAGER</strong>
            <span>SWIMMING SCHOOL SYSTEM</span>
          </div>
        </div>

        <div className="visual-content">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            SYSTEM ZARZĄDZANIA SZKÓŁKĄ
          </div>

          <h1>
            Razem tworzymy
            <br />
            <span>silną drużynę.</span>
          </h1>

          <p>
            Jedno miejsce do zarządzania zajęciami, instruktorami i organizacją
            szkółki pływackiej.
          </p>

          <div className="pool-decoration">
            <div className="pool-line line-one" />
            <div className="pool-line line-two" />
            <div className="pool-line line-three" />
            <div className="pool-line line-four" />
          </div>
        </div>

        <div className="visual-footer">
          <span>PROFESJONALIZM</span>
          <span>•</span>
          <span>ZAANGAŻOWANIE</span>
          <span>•</span>
          <span>PASJA DO PŁYWANIA</span>
        </div>
      </section>

      <section className="form-panel">
        <div className="login-box">
          <div className="mobile-brand">
            <div className="brand-icon">≋</div>
            <strong>AQUA MANAGER</strong>
          </div>

          <div className="form-heading">
            <div className="form-label">STREFA LOGOWANIA</div>
            <h2>Witaj ponownie!</h2>
            <p>Zaloguj się, aby uzyskać dostęp do systemu.</p>
          </div>

          <form onSubmit={handleLogin}>
            <div className="field">
              <label htmlFor="email">ADRES E-MAIL</label>
              <input
                id="email"
                type="email"
                placeholder="np. recepcja@1.test"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="password">HASŁO</label>
              <div className="password-wrapper">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Wprowadź hasło"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="show-password"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? 'Ukryj' : 'Pokaż'}
                </button>
              </div>
            </div>

            {error && (
              <p style={{ color: '#dc2626', fontSize: '0.9rem', marginBottom: '1rem' }}>
                {error}
              </p>
            )}

            <button type="submit" className="login-button" disabled={loading}>
              {loading ? 'Logowanie...' : 'Zaloguj się'}
              {!loading && <span>→</span>}
            </button>
          </form>

          <div className="security-info">
            <span>◈</span>
            Dostęp do systemu przeznaczony dla uprawnionych osób.
          </div>
        </div>

        <footer className="form-footer">
          © 2026 AQUA MANAGER
          <span>WERSJA PROTOTYPOWA</span>
        </footer>
      </section>
    </div>
  )
}

function DashboardCard({
  icon,
  title,
  description,
  onClick,
}: {
  icon: string
  title: string
  description: string
  onClick?: () => void
}) {
  if (onClick) {
    return (
      <button type="button" className="dashboard-card clickable" onClick={onClick}>
        <div className="card-icon">{icon}</div>
        <h3>{title}</h3>
        <p>{description}</p>
        <span className="card-arrow">Otwórz moduł →</span>
      </button>
    )
  }

  return (
    <div className="dashboard-card">
      <div className="card-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{description}</p>
      <span className="card-arrow">Otwórz moduł →</span>
    </div>
  )
}

export default App
