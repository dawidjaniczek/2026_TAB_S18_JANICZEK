import type { UserRole } from "../../types/api";

export type ModuleId =
  | "users"
  | "groups"
  | "schedule"
  | "reports"
  | "clients"
  | "bookings"
  | "passes"
  | "contracts"
  | "my-groups"
  | "instructor-schedule"
  | "attendance"
  | "levels-notes"
  | "my-account"
  | "my-sessions"
  | "my-passes"
  | "info"
  | "guide";

export interface DashboardModule {
  id: ModuleId;
  slug: string;
  icon: string;
  title: string;
  description: string;
}

export const MODULES_BY_ROLE: Record<UserRole, DashboardModule[]> = {
  ADMIN: [
    {
      id: "users",
      slug: "uzytkownicy",
      icon: "♙",
      title: "Użytkownicy",
      description: "Zarządzaj kontami i uprawnieniami.",
    },
    {
      id: "groups",
      slug: "grupy",
      icon: "▦",
      title: "Grupy pływackie",
      description: "Zarządzaj grupami i przydziałami.",
    },
    {
      id: "schedule",
      slug: "harmonogram",
      icon: "◷",
      title: "Harmonogram",
      description: "Zarządzaj terminami zajęć.",
    },
    {
      id: "reports",
      slug: "raporty",
      icon: "▤",
      title: "Raporty",
      description: "Przeglądaj dane i statystyki.",
    },
    {
      id: "guide",
      slug: "obsluga-programu",
      icon: "?",
      title: "Obsługa programu",
      description: "Prosta instrukcja krok po kroku, jak poruszać się po panelu.",
    },
  ],
  RECEPTION: [
    {
      id: "clients",
      slug: "kursanci",
      icon: "♙",
      title: "Kursanci",
      description: "Zarządzaj kartotekami, opiekunami i grupami.",
    },
    {
      id: "bookings",
      slug: "rezerwacje",
      icon: "◷",
      title: "Rezerwacje",
      description: "Obsługuj zapisy, przekładanie, odwołania i obecności.",
    },
    {
      id: "passes",
      slug: "karnety",
      icon: "▤",
      title: "Karnety",
      description: "Wystawiaj karnety, zamrażaj i przedłużaj ważność.",
    },
    {
      id: "contracts",
      slug: "umowy",
      icon: "✓",
      title: "Umowy",
      description: "Generuj umowy i oznaczaj podpisane dokumenty.",
    },
    {
      id: "guide",
      slug: "obsluga-programu",
      icon: "?",
      title: "Obsługa programu",
      description: "Prosta instrukcja krok po kroku, jak poruszać się po panelu.",
    },
  ],
  INSTRUCTOR: [
    {
      id: "my-groups",
      slug: "moje-grupy",
      icon: "♙",
      title: "Moje grupy",
      description: "Przeglądaj przypisane grupy.",
    },
    {
      id: "instructor-schedule",
      slug: "harmonogram",
      icon: "◷",
      title: "Harmonogram",
      description: "Sprawdź swoje nadchodzące zajęcia.",
    },
    {
      id: "attendance",
      slug: "obecnosci",
      icon: "✓",
      title: "Obecności",
      description: "Zarządzaj obecnością uczestników.",
    },
    {
      id: "levels-notes",
      slug: "poziomy-i-uwagi",
      icon: "▤",
      title: "Poziomy i uwagi",
      description: "Przeglądaj poziom i notatki o kursantach.",
    },
    {
      id: "guide",
      slug: "obsluga-programu",
      icon: "?",
      title: "Obsługa programu",
      description: "Prosta instrukcja krok po kroku, jak poruszać się po panelu.",
    },
  ],
  USER: [
    {
      id: "my-account",
      slug: "moje-konto",
      icon: "♙",
      title: "Moje konto",
      description: "Dane kursanta, edycja kontaktu, opiekunowie i grupy.",
    },
    {
      id: "my-sessions",
      slug: "moje-zajecia",
      icon: "◷",
      title: "Moje zajęcia",
      description: "Przeglądaj rezerwacje, zapisuj się i zmieniaj terminy.",
    },
    {
      id: "my-passes",
      slug: "karnety-i-umowy",
      icon: "✓",
      title: "Karnety i umowy",
      description: "Sprawdź liczniki wejść, ważność karnetów i umowy.",
    },
    {
      id: "info",
      slug: "informacje",
      icon: "▤",
      title: "Informacje",
      description: "Sprawdź komunikaty szkółki, obiekty i grupy.",
    },
    {
      id: "guide",
      slug: "obsluga-programu",
      icon: "?",
      title: "Obsługa programu",
      description: "Prosta instrukcja krok po kroku, jak poruszać się po panelu.",
    },
  ],
};

export function getModuleFromPath(
  pathname: string,
  role: UserRole
): DashboardModule | null {
  const match = pathname.match(/^\/panel\/([^/]+)\/?$/);
  if (!match) return null;
  const slug = decodeURIComponent(match[1]);
  return MODULES_BY_ROLE[role].find((mod) => mod.slug === slug) ?? null;
}

export function getModulePath(slug: string): string {
  return `/panel/${encodeURIComponent(slug)}`;
}
