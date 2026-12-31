import { containsAggregate, type Expression, type Query } from "./ast";
import type { ColumnResolver, StaticType } from "./compile";
import type { Source } from "./relation";
import type { Subqueries } from "./subquery";
import { type Span, SqlError } from "./types";

export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export const textOf = (sql: string, expression: Expression) =>
  sql.slice(expression.span.start, expression.span.end);

/** Column names as shown in stage tables: qualified when there are several tables. */
export function headers(sources: Source[], first = 0, end = sources.length): string[] {
  return sources
    .slice(first, end)
    .flatMap((source) =>
      source.columns.map((column) =>
        sources.length > 1 ? `${source.qualifier}.${column.name}` : column.name,
      ),
    );
}

export interface Scope {
  sources: Source[];
  query: Query;
  /** Table of every resolved column reference. */
  references: Map<Span, number>;
  subqueries: Subqueries;
}

/** Resolves columns among the tables `first` to `end`. */
export function resolver(
  { sources, query, references, subqueries }: Scope,
  clause: "SELECT" | "WHERE" | "ON",
  first = 0,
  end = sources.length,
  used?: Set<number>,
): ColumnResolver {
  const visible = sources.slice(first, end);
  const hasColumn = (source: Source, name: string) =>
    source.columns.some((column) => sameName(column.name, name));

  const resolve: ColumnResolver = (requested, name, span) => {
    let candidates = visible;
    if (requested !== null) {
      candidates = visible.filter((source) => sameName(source.qualifier, requested));
      if (candidates.length === 0) {
        if (sources.some((source) => sameName(source.qualifier, requested))) {
          throw new SqlError(
            `Tabela „${requested}” nie jest widoczna w tym warunku ON, bo dołączana jest ` +
              "w innym miejscu FROM.",
            span,
          );
        }
        const aliased = sources.find((source) => sameName(source.name, requested));
        const names = visible.map((source) => `„${source.qualifier}”`).join(", ");
        throw new SqlError(
          aliased
            ? `Tabela „${aliased.name}” ma alias „${aliased.qualifier}” i trzeba go używać.`
            : `Nieznana tabela lub alias „${requested}”. W tym zapytaniu użyj ${names}.`,
          span,
        );
      }
    }

    const matches = candidates.filter((source) => hasColumn(source, name));
    const source = matches[0];
    if (matches.length > 1) {
      const options = matches.map((match) => `${match.qualifier}.${name}`).join(" lub ");
      throw new SqlError(`Kolumna „${name}” jest w kilku tabelach. Napisz ${options}.`, span);
    }
    if (source) {
      const column = source.columns.findIndex((candidate) => sameName(candidate.name, name));
      const declared = source.columns[column]?.type;
      const type: StaticType =
        declared === "int" || declared === "decimal" ? "number" : (declared ?? "null");
      references.set(span, sources.indexOf(source));
      used?.add(source.offset + column);
      return { index: source.offset + column, type };
    }

    const aliased = query.items.find(
      (item) => item.kind === "expression" && item.alias && sameName(item.alias, name),
    );
    if (clause === "WHERE" && aliased?.kind === "expression") {
      const advice = containsAggregate(aliased.expression)
        ? "Warunek na wyniku funkcji agregującej wpisz w HAVING."
        : "Powtórz w WHERE całe wyrażenie.";
      throw new SqlError(
        `Alias „${name}” z SELECT nie jest widoczny w WHERE, bo WHERE wykonuje się wcześniej. ` +
          advice,
        span,
      );
    }
    const where =
      candidates.length === 1
        ? `w tabeli „${candidates[0]?.name}”`
        : `w tabelach ${candidates.map((candidate) => `„${candidate.name}”`).join(", ")}`;
    const available = candidates
      .flatMap((candidate) => candidate.columns.map((column) => column.name))
      .join(", ");
    throw new SqlError(`Nie ma kolumny „${name}” ${where}. Dostępne kolumny: ${available}.`, span);
  };
  resolve.subquery = (node) => subqueries.compile(node, resolve);
  return resolve;
}
