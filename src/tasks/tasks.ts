/** Practice tasks about the sample data. A statement lists the columns in the expected order. */
export interface Task {
  id: string;
  topic: string;
  title: string;
  statement: string;
  solution: string;
  /** Whether the statement asks for a particular order of rows. */
  ordered?: boolean;
}

export const TASKS: Task[] = [
  {
    id: "klasa-rocznik",
    topic: "WHERE",
    title: "Rocznik w klasie",
    statement: "Podaj imiona i nazwiska uczniów klasy 4A urodzonych w 2008 roku.",
    solution:
      "SELECT imie, nazwisko\nFROM uczniowie\nWHERE klasa = '4A' AND YEAR(data_urodzenia) = 2008;",
  },
  {
    id: "spoza-krakowa",
    topic: "WHERE",
    title: "Spoza Krakowa",
    statement:
      "Podaj imiona i nazwiska uczniów, którzy nie mieszkają w Krakowie. Uwzględnij też uczniów, których miasto nie jest znane.",
    solution: "SELECT imie, nazwisko\nFROM uczniowie\nWHERE miasto <> 'Kraków' OR miasto IS NULL;",
  },
  {
    id: "dwie-klasy",
    topic: "WHERE",
    title: "Dwie klasy",
    statement:
      "Podaj imię, nazwisko i średnią uczniów klas 4A i 4B, którzy mają średnią co najmniej 4,4.",
    solution:
      "SELECT imie, nazwisko, srednia\nFROM uczniowie\nWHERE (klasa = '4A' OR klasa = '4B') AND srednia >= 4.4;",
  },
  {
    id: "miasta",
    topic: "Sortowanie",
    title: "Lista miast",
    statement:
      "Podaj alfabetycznie nazwy miast, w których mieszkają uczniowie. Każde miasto ma wystąpić raz; pomiń nieznane.",
    solution: "SELECT DISTINCT miasto\nFROM uczniowie\nWHERE miasto IS NOT NULL\nORDER BY miasto;",
    ordered: true,
  },
  {
    id: "podium",
    topic: "Sortowanie",
    title: "Trzy najlepsze średnie",
    statement:
      "Podaj imię, nazwisko i średnią trzech uczniów z najwyższą średnią, od najwyższej. Przy równych średnich decyduje alfabetyczna kolejność nazwisk.",
    solution:
      "SELECT imie, nazwisko, srednia\nFROM uczniowie\nORDER BY srednia DESC, nazwisko\nLIMIT 3;",
    ordered: true,
  },
  {
    id: "lalka-solaris",
    topic: "JOIN",
    title: "Lalka lub Solaris",
    statement:
      "Podaj imiona i nazwiska uczniów, którzy wypożyczyli „Lalkę” lub „Solaris”. Każdy uczeń ma wystąpić raz.",
    solution:
      "SELECT DISTINCT imie, nazwisko\nFROM uczniowie AS u\nJOIN wypozyczenia AS w ON u.id = w.id_ucznia\nWHERE tytul IN ('Lalka', 'Solaris');",
  },
  {
    id: "nieoddane",
    topic: "JOIN",
    title: "Nieoddane książki",
    statement: "Podaj imię, nazwisko i tytuł dla każdej książki, której uczeń jeszcze nie oddał.",
    solution:
      "SELECT imie, nazwisko, tytul\nFROM uczniowie AS u\nJOIN wypozyczenia AS w ON u.id = w.id_ucznia\nWHERE data_zwrotu IS NULL;",
  },
  {
    id: "bez-wypozyczen",
    topic: "JOIN",
    title: "Bez wypożyczeń",
    statement: "Podaj imiona i nazwiska uczniów, którzy niczego nie wypożyczyli.",
    solution:
      "SELECT imie, nazwisko\nFROM uczniowie AS u\nLEFT JOIN wypozyczenia AS w ON u.id = w.id_ucznia\nWHERE w.id IS NULL;",
  },
  {
    id: "klasy",
    topic: "GROUP BY",
    title: "Zestawienie klas",
    statement:
      "Dla każdej klasy podaj jej nazwę, liczbę uczniów i średnią ze średnich uczniów zaokrągloną do dwóch miejsc po przecinku.",
    solution:
      "SELECT klasa, COUNT(*) AS uczniow, ROUND(AVG(srednia), 2) AS srednia_klasy\nFROM uczniowie\nGROUP BY klasa;",
  },
  {
    id: "liczba-wypozyczen",
    topic: "GROUP BY",
    title: "Ile kto wypożyczył",
    statement:
      "Dla każdego ucznia podaj imię, nazwisko i liczbę wypożyczeń. Uwzględnij uczniów, którzy nie mają żadnego.",
    solution:
      "SELECT imie, nazwisko, COUNT(w.id) AS wypozyczen\nFROM uczniowie AS u\nLEFT JOIN wypozyczenia AS w ON u.id = w.id_ucznia\nGROUP BY u.id;",
  },
  {
    id: "co-najmniej-dwie",
    topic: "GROUP BY",
    title: "Co najmniej dwie",
    statement:
      "Podaj imię, nazwisko i liczbę wypożyczeń uczniów, którzy wypożyczali co najmniej dwa razy. Zacznij od największej liczby.",
    solution:
      "SELECT imie, nazwisko, COUNT(*) AS wypozyczen\nFROM uczniowie AS u\nJOIN wypozyczenia AS w ON u.id = w.id_ucznia\nGROUP BY u.id\nHAVING COUNT(*) >= 2\nORDER BY wypozyczen DESC;",
    ordered: true,
  },
  {
    id: "najpopularniejsza",
    topic: "GROUP BY",
    title: "Najpopularniejsza książka",
    statement: "Podaj tytuł najczęściej wypożyczanej książki i liczbę jej wypożyczeń.",
    solution:
      "SELECT tytul, COUNT(*) AS ile\nFROM wypozyczenia\nGROUP BY tytul\nORDER BY ile DESC\nLIMIT 1;",
  },
  {
    id: "miesiac",
    topic: "GROUP BY",
    title: "Najlepszy miesiąc",
    statement:
      "W którym miesiącu 2024 roku było najwięcej wypożyczeń? Podaj numer miesiąca i liczbę wypożyczeń.",
    solution:
      "SELECT MONTH(data_wypozyczenia) AS miesiac, COUNT(*) AS ile\nFROM wypozyczenia\nWHERE YEAR(data_wypozyczenia) = 2024\nGROUP BY miesiac\nORDER BY ile DESC\nLIMIT 1;",
  },
  {
    id: "powyzej-sredniej",
    topic: "Podzapytania",
    title: "Powyżej średniej",
    statement:
      "Podaj imiona i nazwiska uczniów, których średnia jest wyższa niż przeciętna średnia wszystkich uczniów.",
    solution:
      "SELECT imie, nazwisko\nFROM uczniowie\nWHERE srednia > (SELECT AVG(srednia) FROM uczniowie);",
  },
  {
    id: "najlepsi-w-klasach",
    topic: "Podzapytania",
    title: "Najlepsi w klasach",
    statement:
      "Dla każdej klasy podaj klasę, imię, nazwisko i średnią ucznia, który ma w niej najwyższą średnią.",
    solution:
      "SELECT klasa, imie, nazwisko, srednia\nFROM uczniowie AS u\nWHERE srednia = (SELECT MAX(srednia)\n                 FROM uczniowie\n                 WHERE klasa = u.klasa);",
  },
];
