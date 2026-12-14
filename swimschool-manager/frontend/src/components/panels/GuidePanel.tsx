import type { UserRole } from "../../types/api";

interface GuideSection {
  title: string;
  badge: string;
  steps: string[];
}

const ROLE_TITLES: Record<UserRole, string> = {
  ADMIN: "Administratora",
  RECEPTION: "Recepcji",
  INSTRUCTOR: "Instruktora",
  USER: "Klienta",
};

const ROLE_GUIDES: Record<UserRole, GuideSection[]> = {
  ADMIN: [
    {
      title: "1. Użytkownicy",
      badge: "Klienci i Instruktorzy",
      steps: [
        "Dodawaj, edytuj lub usuwaj kursantów oraz instruktorów za pomocą przycisków „+ Dodaj” i „Edytuj”.",
        "Kliknij wiersz wybranego klienta, aby rozwinąć jego karnety (wystawianie, zamrażanie, przedłużanie, podgląd historii odbytych lekcji) oraz umowy (dodawanie i wgrywanie skanów PDF/zdjęć).",
        "Kliknij wiersz instruktora, aby zarządzać jego kwalifikacjami oraz zaświadczeniami/certyfikatami.",
      ],
    },
    {
      title: "2. Grupy pływackie",
      badge: "Zajęcia grupowe i indywidualne",
      steps: [
        "Twórz nowe grupy (grupowe lub indywidualne) i ustawiaj poziom docelowy, wiek oraz limit miejsc.",
        "Kliknij wybrany wiersz grupy, aby przypisywać lub odpinać instruktorów oraz zapisywać i wypisywać kursantów.",
      ],
    },
    {
      title: "3. Harmonogram",
      badge: "Siatka kalendarzowa",
      steps: [
        "Przełączaj widok między „Zajęcia grupowe” a kalendarzem indywidualnym konkretnego instruktora oraz zmieniaj tygodnie.",
        "Kliknij pusty 15-minutowy slot w kalendarzu (15:30–20:00) lub „+ Dodaj zajęcia”, aby zaplanować pojedyncze albo cykliczne lekcje.",
        "Kliknij kafelek zajęć, aby dopisywać/usuwać uczestników, oznaczać obecność, przekładać lub odwoływać zajęcia.",
      ],
    },
    {
      title: "4. Raporty",
      badge: "Rozliczenia i statystyki",
      steps: [
        "Wybierz miesiąc i okres (cały miesiąc lub połowę miesiąca), aby sprawdzić frekwencję oraz prognozowane lub zrealizowane wynagrodzenia instruktorów.",
        "Kliknij wiersz instruktora, aby zobaczyć szczegółowe rozbicie prowadzonych modułów grupowych.",
      ],
    },
  ],
  RECEPTION: [
    {
      title: "1. Kursanci",
      badge: "Kartoteki i opiekunowie",
      steps: [
        "Wyszukuj kursantów po imieniu, nazwisku, telefonie lub filtruj po statusie (Aktywny / Nieaktywny / Zawieszony).",
        "Kliknij „+ Dodaj kursanta”, aby utworzyć kartotekę (możesz od razu założyć konto do Portalu Klienta).",
        "Kliknij „Karta kursanta”, aby edytować dane, aktywować dostęp do portalu, przypisać opiekunów prawnych (dla osób niepełnoletnich) oraz zapisać do grupy.",
      ],
    },
    {
      title: "2. Rezerwacje",
      badge: "Kalendarz i lista",
      steps: [
        "W widoku „Siatka kalendarzowa” przełączaj tygodnie oraz instruktorów/zajęcia grupowe. Klikaj puste pola, by dodać nowe zajęcia, albo klikaj kafelki zajęć, by dopisać uczestników i zaznaczyć obecność.",
        "W widoku „Lista wszystkich rezerwacji” filtruj po statusie, twórz szybkie rezerwacje, przekładaj terminy („Przełóż”) lub odwołuj zapisy („Odwołaj”).",
      ],
    },
    {
      title: "3. Karnety",
      badge: "Liczniki i ważność",
      steps: [
        "Wystawiaj nowe karnety przyciskiem „+ Wystaw karnet”.",
        "Filtruj listę po imieniu i nazwisku kursanta, typie zajęć (Indywidualne / Grupowe), statusie oraz polach wyboru: ≤ 2 wejścia i ważność ≤ 7 dni.",
        "Użyj „Zamroź (+7d)” / „Odmroź” albo „Przedłuż”, aby zmodyfikować ważność karnetu.",
      ],
    },
    {
      title: "4. Umowy",
      badge: "Dokumenty kursantów",
      steps: [
        "Generuj dokumenty umów („+ Nowa umowa”) — dla osób niepełnoletnich wybierz przypisanego opiekuna.",
        "Po dostarczeniu podpisanego dokumentu kliknij „Oznacz podpis” i zapisz ścieżkę pliku.",
      ],
    },
  ],
  INSTRUCTOR: [
    {
      title: "1. Moje grupy",
      badge: "Grupy i uczestnicy",
      steps: [
        "Przeglądaj grupy pływackie oraz przypisanych kursantów (filtruj po typie: Grupowe / Indywidualne).",
        "Rozwiń wybraną grupę, aby dopisać lub usunąć kursantów albo przypisać instruktora.",
      ],
    },
    {
      title: "2. Harmonogram",
      badge: "Twoje zajęcia",
      steps: [
        "Sprawdzaj swój kalendarz tygodniowy (15:30–20:00) oraz przełączaj widok między zajęciami indywidualnymi a grupowymi.",
        "Kliknij pusty slot, aby zaplanować lekcję, lub kliknij kafelek istniejących zajęć, aby dodać uczestnika, sprawdzić obecność, przełożyć bądź odwołać termin.",
      ],
    },
    {
      title: "3. Obecności",
      badge: "Rozliczanie wejść",
      steps: [
        "W tabeli rezerwacji kliknij „Potwierdź obecność” przy zapisanym kursancie — system automatycznie zmieni status na „Obecny” i rozliczy wejście z karnetu (dla zajęć indywidualnych).",
      ],
    },
    {
      title: "4. Poziomy i uwagi",
      badge: "Postępy kursantów",
      steps: [
        "Filtruj kursantów po imieniu i nazwisku, typie zajęć (Indywidualne / Grupowe), poziomie pływania, statusie oraz dacie wygaśnięcia karnetu.",
        "W kolumnie „Uwagi” kliknij „Edytuj” lub „Dodaj uwagi”, wpisz notatkę o postępach lub preferencjach i zatwierdź przyciskiem „Zapisz”.",
      ],
    },
  ],
  USER: [
    {
      title: "1. Moje konto",
      badge: "Dane i grupy",
      steps: [
        "Sprawdź swój poziom pływania, status konta, stan aktywnego karnetu oraz podsumowanie umów.",
        "Możesz zaktualizować swój adres e-mail i numer telefonu, zmienić hasło oraz podejrzeć przypisane grupy z instruktorami i dane opiekunów prawnych.",
      ],
    },
    {
      title: "2. Moje zajęcia",
      badge: "Rezerwacje i zapisy",
      steps: [
        "W sekcji „Moje rezerwacje” sprawdzisz wszystkie nadchodzące oraz odbyte zajęcia; nadchodzącą rezerwację możesz przełożyć („Przełóż”) lub odwołać („Odwołaj”).",
        "W sekcji „Dostępne terminy zajęć” wybierz aktywny karnet (dla lekcji indywidualnych) i kliknij „Zapisz się” przy wybranym terminie.",
      ],
    },
    {
      title: "3. Karnety i umowy",
      badge: "Licznik wejść i dokumenty",
      steps: [
        "Śledź pozostałą liczbę wejść na pasku postępu oraz daty ważności karnetów.",
        "Sprawdzaj status swoich umów (Podpisana / Oczekuje na podpis) oraz opiekuna przypisanego do umowy.",
      ],
    },
    {
      title: "4. Informacje",
      badge: "Zasady i pływalnie",
      steps: [
        "Zapoznaj się z zasadami odwoływania zajęć, zamrażania karnetów oraz listą dostępnych obiektów basenowych i grup.",
      ],
    },
  ],
};

export function GuidePanel({ role }: { role: UserRole }) {
  const sections = ROLE_GUIDES[role];

  return (
    <div className="panel-stack">
      <div className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3>Jak poruszać się po aplikacji AQUA MANAGER</h3>
            <p className="panel-muted">
              Skrócony przewodnik dla Panelu {ROLE_TITLES[role]}.
            </p>
          </div>
          <span className="count-pill">Instrukcja użytkownika</span>
        </div>

        <div className="info-list">
          <div className="info-item">
            <h4>Nawigacja po panelu</h4>
            <p>
              Po zalogowaniu widzisz kafelki głównych modułów przypisanych do Twojej roli.
              Kliknięcie dowolnego kafelka otwiera dany moduł, a pasek zakładek na górze ekranu
              pozwala szybko przełączać się między modułami bez powrotu do pulpitu.
            </p>
          </div>
          <div className="info-item">
            <h4>Powrót na pulpit główny i wylogowanie</h4>
            <p>
              W dowolnym momencie możesz wrócić do ekranu startowego klikając przycisk{" "}
              <strong>← Powrót do panelu głównego</strong> lub logo <strong>AQUA MANAGER</strong> w
              lewym górnym rogu. Aby zakończyć pracę, użyj przycisku <strong>Wyloguj się ↗</strong>.
            </p>
          </div>
        </div>
      </div>

      <div className="subgrid-2">
        {sections.map((sec) => (
          <div key={sec.title} className="panel-card" style={{ marginBottom: 0 }}>
            <div className="panel-card-header">
              <h3 style={{ margin: 0 }}>{sec.title}</h3>
              <span className="badge badge-info">{sec.badge}</span>
            </div>
            <ol
              style={{
                margin: 0,
                paddingLeft: 18,
                color: "#36566d",
                fontSize: 13.5,
                lineHeight: 1.65,
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              {sec.steps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </div>
        ))}
      </div>

      <div className="panel-note">
        <strong>Wskazówka:</strong> Karnety przypisywane i rozliczane są dla zajęć{" "}
        <strong>indywidualnych</strong> (wejście zdejmuje się automatycznie przy oznaczeniu obecności).
        Zajęcia grupowe są rozliczane oddzielnie. Jeśli po zmianie danych w innym panelu lista nie
        odświeżyła się automatycznie, użyj przycisku <strong>Odśwież</strong> w danym module.
      </div>
    </div>
  );
}
