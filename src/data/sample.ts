import type { Database } from "../engine/types";

export const sampleDatabase: Database = [
  {
    name: "uczniowie",
    columns: [
      { name: "id", type: "int" },
      { name: "imie", type: "text" },
      { name: "nazwisko", type: "text" },
      { name: "klasa", type: "text" },
      { name: "data_urodzenia", type: "date" },
      { name: "srednia", type: "decimal" },
      { name: "miasto", type: "text" },
    ],
    rows: [
      [1, "Anna", "Kowalska", "4A", "2007-03-14", 4.75, "Kraków"],
      [2, "Piotr", "Nowak", "4B", "2007-11-02", 3.2, "Wieliczka"],
      [3, "Zofia", "Żak", "4A", "2008-01-25", 5.1, "Kraków"],
      [4, "Jan", "Zak", "4C", "2007-07-30", null, "Skawina"],
      [5, "Katarzyna", "Wiśniewska", "4B", "2006-12-19", 4.0, null],
      [6, "Michał", "Łukasik", "4C", "2007-05-05", 2.9, "Kraków"],
      [7, "Ola", "Lis", "4A", "2008-02-11", 4.4, "kraków"],
      [8, "Tomasz", "Wójcik", "4B", "2007-09-17", null, "Niepołomice"],
      [9, "Ewa", "Kamińska", "4C", "2007-04-21", 4.75, null],
      [10, "Adam", "Lewandowski", "4A", "2006-10-08", 3.6, "Wieliczka"],
      [11, "Julia", "Zielińska", "4B", "2008-03-03", 5.0, "Kraków"],
      [12, "Kacper", "Szymański", "4C", "2007-08-29", 3.2, "Skawina"],
    ],
  },
];
