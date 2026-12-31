/** Runs the subqueries of one query, both those in expressions and those in FROM. */
import {
  children,
  type Expression,
  isSubquery,
  type Query,
  type SubqueryNode,
  subqueriesIn,
} from "./ast";
import type { Answer, ColumnResolver, CompiledSubquery, StaticType } from "./compile";
import { list } from "./list";
import type { Pitfall } from "./pitfalls";
import type { Source } from "./relation";
import { sameName } from "./scope";
import type { QueryResult, SubqueryInfo, SubqueryRun } from "./trace";
import { type Column, type Span, SqlError, type Table, type Value } from "./types";

type ColumnNode = Extract<Expression, { kind: "column" }>;

/** A part of the query text replaced by a value of the outer query; positions are relative. */
interface Edit extends Span {
  text: string;
  isNull: boolean;
}

interface Execution {
  sql: string;
  result: QueryResult;
  pitfalls: Pitfall[];
}

interface Prepared {
  node: SubqueryNode;
  kind: SubqueryInfo["kind"];
  type: StaticType;
  /** The columns of the outer query used inside. */
  refs: ColumnNode[];
  /** Answers for the values of `refs` seen so far. */
  answers: Map<string, Answer>;
}

/** A table that FROM can name; some are defined by WITH. */
export type AvailableTable = Table & { fromWith?: boolean };

const PREFIX = "W podzapytaniu: ";

/** The result of a query as a table that FROM can read. */
export function asTable(
  name: string,
  columnNames: string[] | null,
  { result }: QueryResult,
  span: Span,
  /** How error messages call the table, e.g. "w podzapytaniu „t”". */
  place: string,
): Table {
  const { columns: selected, types, rows } = result;
  if (columnNames && columnNames.length !== selected.length) {
    throw new SqlError(
      `Liczba nazw kolumn po „${name}” (${columnNames.length}) różni się od liczby kolumn ` +
        `zwracanych przez zapytanie (${selected.length}).`,
      span,
    );
  }
  const names = columnNames ?? selected;
  const columns = names.map((column, index): Column => {
    if (names.findIndex((other) => sameName(other, column)) !== index) {
      throw new SqlError(
        `Kolumna „${column}” występuje ${place} dwa razy. Nadaj kolumnom różne aliasy.`,
        span,
      );
    }
    const type = types[index];
    return { name: column, type: type === "number" ? "decimal" : type === "date" ? type : "text" };
  });
  return { name, columns, rows: Array.from({ length: rows.length }, (_, i) => rows.at(i)) };
}

function literal(value: Value): string {
  if (value === null) return "NULL";
  if (typeof value === "string") return `'${value.replaceAll("\\", "\\\\").replaceAll("'", "''")}'`;
  // The lexer knows no exponents.
  const text = String(value).includes("e") ? value.toFixed(20) : String(value);
  return value < 0 ? `(${text})` : text;
}

/** Translates a position in the edited text of a subquery back to the text it was cut from. */
function originalSpan(span: Span, base: number, edits: Edit[]): Span {
  const original = (position: number, side: "start" | "end") => {
    let shift = 0;
    for (const edit of edits) {
      const start = edit.start + shift;
      if (position <= start) break;
      if (position < start + edit.text.length) return base + edit[side];
      shift += edit.text.length - (edit.end - edit.start);
    }
    return base + position - shift;
  };
  return { start: original(span.start, "start"), end: original(span.end, "end") };
}

const kindOf = (node: SubqueryNode): SubqueryInfo["kind"] =>
  node.kind === "exists" ? "exists" : node.kind === "inQuery" ? "list" : "value";

export class Subqueries {
  private readonly prepared = new Map<number, Prepared>();
  private readonly derived = new Map<number, Execution>();
  private readonly found = new Map<string, Pitfall>();
  private rowsRead = 0;

  constructor(
    private readonly sql: string,
    private readonly database: AvailableTable[],
    private readonly run: (sql: string) => QueryResult,
    /** Largest number of table rows all runs of subqueries may read together. */
    private readonly budget: number,
    /** Names that WITH defines only later, so they cannot be used yet. */
    private readonly pending: string[],
  ) {}

  get pitfalls(): Pitfall[] {
    return [...this.found.values()];
  }

  /** The tables named in FROM; a subquery there is run and becomes a table. */
  sources(query: Query): Source[] {
    const sources: Source[] = [];
    let offset = 0;
    for (const chain of query.from) {
      for (const ref of [chain.first, ...chain.joins.map((step) => step.table)]) {
        const table = ref.query
          ? this.table(ref.table, ref.query)
          : this.named(ref.table, ref.span);
        const qualifier = ref.alias ?? table.name;
        if (sources.some((source) => sameName(source.qualifier, qualifier))) {
          throw new SqlError(
            `Nazwa „${qualifier}” występuje w FROM dwa razy. Nadaj tabelom różne aliasy.`,
            ref.span,
          );
        }
        sources.push({ ...table, qualifier, offset });
        offset += table.columns.length;
      }
    }
    return sources;
  }

  private named(name: string, span: Span) {
    const table = this.database.find((candidate) => sameName(candidate.name, name));
    if (table) {
      const { columns, rows, fromWith = false } = table;
      return { name: table.name, columns, rows, fromWith };
    }
    if (this.pending.some((later) => sameName(later, name))) {
      throw new SqlError(
        `Tabeli „${name}” nie można tu jeszcze użyć: w WITH widać tylko tabele zdefiniowane ` +
          "wcześniej. WITH RECURSIVE nie jest obsługiwane.",
        span,
      );
    }
    const available = this.database.map((candidate) => candidate.name).join(", ");
    throw new SqlError(`Nie ma tabeli „${name}”. Dostępne tabele: ${available}.`, span);
  }

  private table(name: string, query: Query) {
    let execution = this.derived.get(query.span.start);
    if (!execution) {
      execution = this.execute(query, [], []);
      this.derived.set(query.span.start, execution);
      this.report(execution.pitfalls);
    }
    const { sql, result } = execution;
    const table = asTable(name, null, result, query.span, `w podzapytaniu „${name}”`);
    return { ...table, derived: { sql, result } };
  }

  /** The compiled form of a subquery used in an expression. */
  compile(node: SubqueryNode, resolve: ColumnResolver): CompiledSubquery {
    const prepared = this.prepare(node, resolve);
    const indexes = prepared.refs.map((ref) => resolve(ref.table, ref.name, ref.span).index);
    return {
      type: prepared.type,
      answer: (row) => {
        const answer = this.answer(
          prepared,
          indexes.map((index) => row[index] ?? null),
        );
        if (node.kind === "inQuery" && node.negated && answer.values.includes(null)) {
          this.notInNull(node);
        }
        return answer;
      },
    };
  }

  /** What a stage shows about the subqueries in its expressions. */
  trace(
    expressions: Expression[],
    resolve: ColumnResolver,
  ): { infos: SubqueryInfo[]; runsAt: ((row: Value[]) => SubqueryRun[]) | null } {
    const entries = expressions
      .flatMap(subqueriesIn)
      .sort((a, b) => a.query.span.start - b.query.span.start)
      .map((node) => {
        const prepared = this.prepare(node, resolve);
        const names = prepared.refs.map((ref) => this.textOf(ref));
        // A column used twice is one value to show.
        const first = names.flatMap((name, i) => (names.indexOf(name) === i ? [i] : []));
        const indexes = prepared.refs.map((ref) => resolve(ref.table, ref.name, ref.span).index);
        const runOf = (values: Value[]): SubqueryRun => {
          const answer = this.answer(prepared, values);
          return {
            count: answer.count,
            values: list(answer.values.length, (i) => answer.values[i] ?? null),
            bindings: first.map((i) => values[i] ?? null),
            open: () => {
              const { sql, result } = this.execute(node.query, prepared.refs, values);
              return { sql, result };
            },
          };
        };
        const info: SubqueryInfo = {
          // The left side of IN is not a part of the subquery.
          text: node.kind === "inQuery" ? `(${this.textOf(node.query)})` : this.textOf(node),
          kind: prepared.kind,
          uses: first.map((i) => names[i] as string),
          once: prepared.refs.length === 0 ? runOf([]) : null,
        };
        return { info, indexes, runOf };
      });

    const correlated = entries.filter((entry) => !entry.info.once);
    return {
      infos: entries.map((entry) => entry.info),
      runsAt:
        correlated.length === 0
          ? null
          : (row) =>
              correlated.map(({ indexes, runOf }) => runOf(indexes.map((i) => row[i] ?? null))),
    };
  }

  private textOf = ({ span }: { span: Span }) => this.sql.slice(span.start, span.end);

  private prepare(node: SubqueryNode, resolve: ColumnResolver): Prepared {
    const known = this.prepared.get(node.query.span.start);
    if (known) return known;

    if (node.kind === "inQuery" && node.query.limit) {
      throw new SqlError(
        "MySQL/MariaDB nie pozwala na LIMIT w podzapytaniu po IN.",
        node.query.limit.span,
      );
    }
    // A name found neither inside nor outside is reported when the subquery runs.
    const refs = this.unknownColumns(node.query).filter((ref) => {
      try {
        resolve(ref.table, ref.name, ref.span);
        return true;
      } catch (error) {
        if (error instanceof SqlError) return false;
        throw error;
      }
    });

    // Running it with NULL for the outer columns tells what it returns.
    const probe = this.execute(
      node.query,
      refs,
      refs.map(() => null),
    );
    const { columns, types } = probe.result.result;
    const kind = kindOf(node);
    if (kind !== "exists" && columns.length !== 1) {
      throw new SqlError(
        `Podzapytanie w tym miejscu ma zwracać jedną kolumnę, a zwraca ${columns.length}.`,
        node.span,
      );
    }
    const type = kind === "exists" ? "number" : (types[0] as StaticType);
    const prepared: Prepared = { node, kind, type, refs, answers: new Map() };
    this.prepared.set(node.query.span.start, prepared);

    if (refs.length === 0) {
      prepared.answers.set("[]", this.answerOf(probe.result));
      this.report(probe.pitfalls);
    }
    if (kind !== "exists") this.outerColumnSelected(node.query, refs);
    return prepared;
  }

  private answer(prepared: Prepared, values: Value[]): Answer {
    const id = JSON.stringify(values);
    const known = prepared.answers.get(id);
    if (known) return known;

    const { node, refs } = prepared;
    const { result, pitfalls } = this.execute(node.query, refs, values);
    this.report(pitfalls);
    this.rowsRead += result.from.tables.reduce((sum, table) => sum + table.rows.length, 0);
    if (this.rowsRead > this.budget) {
      throw new SqlError(
        "Podzapytanie skorelowane musiałoby przejrzeć zbyt dużo wierszy. Policz potrzebne " +
          "wartości raz, np. w podzapytaniu w FROM z GROUP BY, i dołącz je przez JOIN.",
        node.span,
      );
    }
    const answer = this.answerOf(result);
    prepared.answers.set(id, answer);
    return answer;
  }

  private answerOf({ result }: QueryResult): Answer {
    const { rows } = result;
    const values = Array.from({ length: rows.length }, (_, i) => rows.at(i)[0] ?? null);
    return { count: rows.length, values };
  }

  /** Runs a subquery as a query of its own, with outer columns replaced by their values. */
  private execute(query: Query, refs: ColumnNode[], values: Value[]): Execution {
    const base = query.span.start;
    const edits = refs
      .map((ref, index): Edit => {
        const value = values[index] ?? null;
        const { start, end } = ref.span;
        return {
          start: start - base,
          end: end - base,
          text: literal(value),
          isNull: value === null,
        };
      })
      .sort((a, b) => a.start - b.start);

    let sql = "";
    let copied = 0;
    const source = this.sql.slice(base, query.span.end);
    const replaced: Span[] = [];
    for (const edit of edits) {
      sql += source.slice(copied, edit.start);
      if (edit.isNull) replaced.push({ start: sql.length, end: sql.length + edit.text.length });
      sql += edit.text;
      copied = edit.end;
    }
    sql += source.slice(copied);

    try {
      const result = this.run(sql);
      const pitfalls = result.pitfalls
        // "x = NULL" here was not written by the user.
        .filter(
          ({ code, span }) =>
            code !== "null-comparison" ||
            !replaced.some((part) => part.start >= span.start && part.end <= span.end),
        )
        .map((pitfall) => ({
          ...pitfall,
          message: pitfall.message.startsWith(PREFIX) ? pitfall.message : PREFIX + pitfall.message,
          span: originalSpan(pitfall.span, base, edits),
        }));
      return { sql, result, pitfalls };
    } catch (error) {
      if (!(error instanceof SqlError)) throw error;
      throw new SqlError(error.message, originalSpan(error.span, base, edits));
    }
  }

  /** Columns used in a query that none of its tables, or of the queries inside it, have. */
  private unknownColumns(query: Query, enclosing: Source[][] = []): ColumnNode[] {
    const levels = [this.sources(query), ...enclosing];
    const aliases = new Set(
      query.items.flatMap((item) =>
        item.kind === "expression" && item.alias ? [item.alias.toLowerCase()] : [],
      ),
    );
    const known = ({ table, name }: ColumnNode) =>
      levels.some((sources) =>
        sources.some((source) =>
          table === null
            ? source.columns.some((column) => sameName(column.name, name))
            : sameName(source.qualifier, table),
        ),
      );

    const found: ColumnNode[] = [];
    const visit = (expression: Expression, seesAliases: boolean) => {
      if (expression.kind === "column") {
        const alias =
          seesAliases && expression.table === null && aliases.has(expression.name.toLowerCase());
        if (!alias && !known(expression)) found.push(expression);
        return;
      }
      if (isSubquery(expression)) found.push(...this.unknownColumns(expression.query, levels));
      for (const child of children(expression)) visit(child, seesAliases);
    };

    for (const item of query.items) {
      if (item.kind === "expression") visit(item.expression, false);
    }
    for (const chain of query.from) {
      for (const { on } of chain.joins) if (on) visit(on, false);
    }
    if (query.where) visit(query.where, false);
    for (const expression of query.groupBy) visit(expression, true);
    if (query.having) visit(query.having, true);
    for (const { expression } of query.orderBy) visit(expression, true);
    return found;
  }

  private report(pitfalls: Pitfall[]): void {
    for (const pitfall of pitfalls) {
      const id = `${pitfall.code} ${pitfall.span.start}`;
      if (!this.found.has(id)) this.found.set(id, pitfall);
    }
  }

  private notInNull(node: Extract<SubqueryNode, { kind: "inQuery" }>): void {
    const [item] = node.query.items;
    const column = item?.kind === "expression" ? this.textOf(item.expression) : "kolumna";
    this.report([
      {
        code: "not-in-null",
        message:
          "Podzapytanie w NOT IN zwraca także NULL, więc warunek nigdy nie jest TRUE: gdy " +
          "wartości nie ma na liście, wynik to UNKNOWN. Odrzuć NULL w podzapytaniu warunkiem " +
          `„${column} IS NOT NULL” albo użyj NOT EXISTS.`,
        span: node.span,
      },
    ]);
  }

  /** "SELECT id" of a table without `id` silently means the `id` of the outer query. */
  private outerColumnSelected(query: Query, refs: ColumnNode[]): void {
    const [item] = query.items;
    if (item?.kind !== "expression") return;
    const { expression } = item;
    if (expression.kind !== "column" || expression.table !== null) return;
    if (!refs.includes(expression)) return;
    this.report([
      {
        code: "outer-column-selected",
        message:
          `Tabela w podzapytaniu nie ma kolumny „${expression.name}”, więc oznacza ona kolumnę ` +
          "z zapytania zewnętrznego: wiersz jest porównywany z własną wartością. Sprawdź " +
          "nazwę kolumny w podzapytaniu.",
        span: expression.span,
      },
    ]);
  }
}
