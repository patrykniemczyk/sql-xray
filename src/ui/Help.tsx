import { Summary } from "./reveal";
export function Help() {
  return (
    <details className="card chooser help">
      <Summary>
        <h2 className="card-title">Jak korzystać</h2>
      </Summary>

      <h3>Prześwietlanie zapytania</h3>
      <ol>
        <li>
          Napisz zapytanie <code>SELECT</code> i naciśnij <kbd>Ctrl</kbd> + <kbd>Enter</kbd>.
        </li>
        <li>
          Edytor podpowiada nazwy tabel i kolumn (także po aliasie, np. <code>u.</code>), a słowa
          kluczowe pisze wielkimi literami. Podpowiedź przyjmuje <kbd>Enter</kbd> lub <kbd>Tab</kbd>
          , a zamianę na wielkie litery cofa <kbd>Ctrl</kbd> + <kbd>Z</kbd>.
        </li>
        <li>
          Tabele z <code>WITH</code> są liczone i pokazane przed głównym zapytaniem.
        </li>
        <li>
          Etapy są pokazane w kolejności wykonywania, a nie pisania: FROM, JOIN, WHERE, GROUP BY,
          HAVING, SELECT, DISTINCT, ORDER BY, LIMIT.
        </li>
        <li>
          Odrzucone wiersze są przekreślone. Wynik UNKNOWN oznacza porównanie z NULL i też odrzuca
          wiersz.
        </li>
        <li>
          Przycisk „pokaż” otwiera wiersze grupy, a „prześwietl” etapy podzapytania. Żółte
          ostrzeżenia opisują typowe pułapki i są podkreślone w edytorze.
        </li>
      </ol>

      <h3>Zadanie z arkusza maturalnego</h3>
      <ol>
        <li>Wczytaj pliki z załączników przyciskiem w polu „Dane”.</li>
        <li>
          Przed dodaniem tabeli sprawdź nazwy i typy kolumn, zwłaszcza daty i liczby z przecinkiem.
        </li>
        <li>Obejrzyj dane przyciskiem „podgląd”, potem pisz zapytanie.</li>
        <li>
          Sprawdź, czy ostrzeżenia i liczby wierszy po każdym etapie są takie, jak oczekujesz.
        </li>
      </ol>

      <h3>Czego tu nie ma</h3>
      <p>
        Aplikacja liczy tak jak MySQL/MariaDB (np. w XAMPP). Nie obsługuje zmiany danych (INSERT,
        UPDATE, DELETE), UNION, WITH RECURSIVE, funkcji okienkowych ani ANY i ALL.
      </p>
    </details>
  );
}
