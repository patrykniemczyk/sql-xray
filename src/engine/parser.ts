import type {
  AggregateName,
  BinaryOperator,
  Chain,
  CommonTable,
  Expression,
  Join,
  Limit,
  OrderItem,
  Query,
  SelectItem,
  Statement,
  TableRef,
} from "./ast";
import { type Token, tokenize } from "./lexer";
import { type Span, SqlError } from "./types";

export const RESERVED: ReadonlySet<string> = new Set(
  (
    "SELECT FROM WHERE AND OR XOR NOT IN BETWEEN LIKE IS NULL TRUE FALSE AS DISTINCT GROUP BY " +
    "HAVING ORDER LIMIT JOIN INNER LEFT RIGHT OUTER CROSS NATURAL ON USING UNION DIV MOD ASC " +
    "DESC EXISTS CASE WHEN THEN ELSE END WITH"
  ).split(" "),
);

const NOT_YET: Record<string, string> = {
  NATURAL: "NATURAL JOIN nie jest obsługiwane. Zapisz warunek: JOIN ... ON.",
  USING: "USING nie jest obsługiwane. Zapisz warunek po ON.",
  UNION: "UNION nie jest obsługiwane.",
  WITH: "WITH może stać tylko na samym początku zapytania.",
};

const CLAUSES: Record<string, string> = {
  WHERE: "WHERE",
  GROUP: "GROUP BY",
  HAVING: "HAVING",
  ORDER: "ORDER BY",
  LIMIT: "LIMIT",
};

const AGGREGATES: ReadonlySet<string> = new Set<AggregateName>([
  "COUNT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
]);

const COMPARISONS: Record<string, BinaryOperator> = {
  "=": "=",
  "<>": "<>",
  "!=": "<>",
  "<": "<",
  "<=": "<=",
  ">": ">",
  ">=": ">=",
  "<=>": "<=>",
};

/** Writes a table or column name the way it has to appear in a query. */
export function quoteName(name: string): string {
  const plain = /^[\p{L}_][\p{L}\p{N}_$]*$/u.test(name) && !RESERVED.has(name.toUpperCase());
  return plain ? name : `\`${name.replaceAll("`", "``")}\``;
}

export function parse(sql: string): Statement {
  return new Parser(tokenize(sql)).query();
}

class Parser {
  private index = 0;

  constructor(private readonly tokens: Token[]) {}

  private get current(): Token {
    return this.peek(0);
  }

  private peek(offset: number): Token {
    // tokenize() always appends an "end" token.
    return this.tokens[Math.min(this.index + offset, this.tokens.length - 1)] as Token;
  }

  private get previousEnd(): number {
    return this.tokens[this.index - 1]?.end ?? 0;
  }

  private advance(): Token {
    const token = this.current;
    this.index++;
    return token;
  }

  private is(value: string, token = this.current): boolean {
    if (token.kind === "symbol") return token.text === value;
    return token.kind === "word" && token.text.toUpperCase() === value;
  }

  private accept(value: string): boolean {
    if (!this.is(value)) return false;
    this.index++;
    return true;
  }

  private expect(value: string): Token {
    if (!this.is(value)) this.fail(`Oczekiwano „${value}”`);
    return this.advance();
  }

  private fail(expected: string): never {
    const token = this.current;
    const hint = NOT_YET[token.text.toUpperCase()];
    if (hint && (token.kind === "word" || token.kind === "symbol")) {
      throw new SqlError(hint, token);
    }
    const found = token.kind === "end" ? "koniec zapytania" : `„${token.text}”`;
    throw new SqlError(`${expected}, a jest ${found}.`, token);
  }

  private isName(token = this.current): boolean {
    if (token.kind === "identifier") return true;
    return token.kind === "word" && !RESERVED.has(token.text.toUpperCase());
  }

  private name(what: string): Token {
    if (!this.isName()) this.fail(`Oczekiwano ${what}`);
    return this.advance();
  }

  private alias(): string | null {
    if (this.is("FULL") && ["JOIN", "OUTER"].some((word) => this.is(word, this.peek(1)))) {
      throw new SqlError("MySQL nie ma FULL JOIN. Użyj LEFT JOIN lub RIGHT JOIN.", this.current);
    }
    if (this.accept("AS")) {
      if (this.current.kind === "string") return this.advance().text;
      return this.name("aliasu po AS").text;
    }
    return this.isName() ? this.advance().text : null;
  }

  query(): Statement {
    const commonTables = this.accept("WITH") ? this.commonTables() : [];
    if (!this.is("SELECT")) {
      if (commonTables.length > 0) this.fail("Po tabelach z WITH oczekiwano „SELECT”");
      throw new SqlError("Zapytanie musi zaczynać się od SELECT lub WITH.", this.current);
    }
    const query = this.select();

    this.accept(";");
    if (this.current.kind !== "end") {
      if (this.is(",") && this.tokens[this.index - 1]?.kind === "number") {
        throw new SqlError("W SQL część dziesiętną oddziela kropka, nie przecinek.", this.current);
      }
      const clause =
        this.current.kind === "word" ? CLAUSES[this.current.text.toUpperCase()] : undefined;
      if (clause) {
        throw new SqlError(
          `${clause} stoi w złym miejscu. Kolejność klauzul: WHERE, GROUP BY, HAVING, ` +
            "ORDER BY, LIMIT.",
          this.current,
        );
      }
      this.fail("Oczekiwano końca zapytania");
    }
    return { ...query, with: commonTables };
  }

  private commonTables(): CommonTable[] {
    if (this.is("RECURSIVE") && this.isName(this.peek(1))) {
      throw new SqlError("WITH RECURSIVE nie jest obsługiwane.", this.current);
    }
    const tables: CommonTable[] = [];
    do {
      const { start } = this.current;
      const name = this.name("nazwy tabeli po WITH").text;
      let columns: string[] | null = null;
      if (this.accept("(")) {
        columns = [];
        do columns.push(this.name("nazwy kolumny").text);
        while (this.accept(","));
        this.expect(")");
      }
      this.expect("AS");
      this.expect("(");
      const query = this.nested();
      tables.push({ name, columns, query, span: this.spanFrom(start) });
    } while (this.accept(","));
    return tables;
  }

  /** A query inside parentheses; the opening one has already been read. */
  private nested(): Query {
    if (!this.is("SELECT")) this.fail("Oczekiwano „SELECT”");
    const query = this.select();
    this.expect(")");
    return query;
  }

  private select(): Query {
    const { start } = this.advance();

    const distinct = this.accept("DISTINCT");
    if (this.is("TOP") && this.peek(1).kind === "number") {
      throw new SqlError("MySQL nie ma TOP. Na końcu zapytania użyj LIMIT.", this.current);
    }
    const items = [this.selectItem()];
    while (this.accept(",")) items.push(this.selectItem());

    this.expect("FROM");
    const from = [this.chain()];
    while (this.accept(",")) from.push(this.chain());

    const where = this.accept("WHERE") ? this.expression() : null;

    const groupBy: Expression[] = [];
    if (this.accept("GROUP")) {
      this.expect("BY");
      do groupBy.push(this.expression());
      while (this.accept(","));
    }
    const having = this.accept("HAVING") ? this.expression() : null;

    const orderBy: OrderItem[] = [];
    if (this.accept("ORDER")) {
      this.expect("BY");
      do {
        const expression = this.expression();
        const descending = this.accept("DESC");
        if (!descending) this.accept("ASC");
        orderBy.push({ expression, descending });
      } while (this.accept(","));
    }
    const limit = this.limit();

    const span = this.spanFrom(start);
    return { distinct, items, from, where, groupBy, having, orderBy, limit, span };
  }

  private limit(): Limit | null {
    const { start } = this.current;
    if (!this.accept("LIMIT")) return null;
    let offset = 0;
    let count = this.rowNumber();
    if (this.accept(",")) {
      offset = count;
      count = this.rowNumber();
    } else if (this.accept("OFFSET")) {
      offset = this.rowNumber();
    }
    return { offset, count, span: this.spanFrom(start) };
  }

  private rowNumber(): number {
    const token = this.current;
    if (token.kind !== "number" || !/^\d+$/.test(token.text)) {
      this.fail("Po LIMIT oczekiwano liczby całkowitej nieujemnej");
    }
    this.advance();
    return Number(token.text);
  }

  private tableRef(): TableRef {
    const { start } = this.current;
    if (this.accept("(")) {
      if (this.is("WITH")) this.fail("Oczekiwano „SELECT”");
      if (!this.is("SELECT")) {
        throw new SqlError(
          "Nawiasy w FROM mogą obejmować tylko podzapytanie.",
          this.tokens[this.index - 1] as Token,
        );
      }
      const query = this.nested();
      const table = this.alias();
      if (table === null) {
        throw new SqlError(
          "Podzapytanie w FROM musi mieć alias, np. FROM (SELECT ...) AS t.",
          this.spanFrom(start),
        );
      }
      return { table, alias: null, query, span: this.spanFrom(start) };
    }
    const table = this.name("nazwy tabeli");
    const alias = this.alias();
    return { table: table.text, alias, query: null, span: this.spanFrom(start) };
  }

  private chain(): Chain {
    const first = this.tableRef();
    const joins: Join[] = [];
    for (let join = this.join(); join; join = this.join()) joins.push(join);
    return { first, joins };
  }

  private join(): Join | null {
    const { start } = this.current;
    let type: Join["type"] = "inner";
    let keyword = "JOIN";
    if (this.accept("LEFT") || this.accept("RIGHT")) {
      type = this.tokens[this.index - 1]?.text.toUpperCase() === "LEFT" ? "left" : "right";
      keyword = `${type.toUpperCase()} JOIN`;
      this.accept("OUTER");
      this.expect("JOIN");
    } else if (this.accept("INNER") || this.accept("CROSS")) {
      keyword = `${this.tokens[this.index - 1]?.text.toUpperCase()} JOIN`;
      this.expect("JOIN");
    } else if (!this.accept("JOIN")) {
      return null;
    }

    const table = this.tableRef();
    const on = this.accept("ON") ? this.expression() : null;
    if (!on && type !== "inner") {
      if (this.is("USING")) this.fail("Oczekiwano „ON”");
      throw new SqlError(`${keyword} wymaga warunku po ON.`, this.spanFrom(start));
    }
    return { type, keyword, table, on, span: this.spanFrom(start) };
  }

  private selectItem(): SelectItem {
    const token = this.current;
    if (this.accept("*")) return { kind: "star", table: null, span: token };
    if (this.isName() && this.is(".", this.peek(1)) && this.is("*", this.peek(2))) {
      this.index += 3;
      return {
        kind: "star",
        table: token.text,
        span: { start: token.start, end: this.previousEnd },
      };
    }
    return { kind: "expression", expression: this.expression(), alias: this.alias() };
  }

  private spanFrom(start: number): Span {
    return { start, end: this.previousEnd };
  }

  private binary(operator: BinaryOperator, left: Expression, right: Expression): Expression {
    const span = { start: left.span.start, end: right.span.end };
    return { kind: "binary", operator, left, right, span };
  }

  private expression(): Expression {
    let left = this.xorExpression();
    for (;;) {
      if (this.is("||")) {
        throw new SqlError(
          "Operator || nie jest obsługiwany. Użyj OR (w MySQL || nie łączy tekstów).",
          this.current,
        );
      }
      if (!this.accept("OR")) return left;
      left = this.binary("OR", left, this.xorExpression());
    }
  }

  private xorExpression(): Expression {
    let left = this.andExpression();
    while (this.accept("XOR")) left = this.binary("XOR", left, this.andExpression());
    return left;
  }

  private andExpression(): Expression {
    let left = this.notExpression();
    while (this.accept("AND") || this.accept("&&")) {
      left = this.binary("AND", left, this.notExpression());
    }
    return left;
  }

  private notExpression(): Expression {
    const { start } = this.current;
    if (!this.accept("NOT")) return this.predicate();
    const operand = this.notExpression();
    return { kind: "unary", operator: "NOT", operand, span: this.spanFrom(start) };
  }

  private predicate(): Expression {
    let left = this.additive();
    for (;;) {
      const operator = this.current.kind === "symbol" ? COMPARISONS[this.current.text] : undefined;
      if (operator) {
        this.advance();
        if (["ANY", "ALL", "SOME"].some((w) => this.is(w)) && this.is("(", this.peek(1))) {
          throw new SqlError(
            "ANY, SOME i ALL nie są obsługiwane. Porównaj z (SELECT MAX(...)) lub " +
              "(SELECT MIN(...)) albo użyj IN.",
            this.current,
          );
        }
        left = this.binary(operator, left, this.additive());
        continue;
      }

      const { start } = left.span;
      if (this.accept("IS")) {
        const negated = this.accept("NOT");
        this.expect("NULL");
        left = { kind: "isNull", operand: left, negated, span: this.spanFrom(start) };
        continue;
      }

      const negated =
        this.is("NOT") && ["IN", "BETWEEN", "LIKE"].some((word) => this.is(word, this.peek(1)));
      if (negated) this.advance();

      if (this.accept("IN")) {
        this.expect("(");
        if (this.is("SELECT")) {
          const query = this.nested();
          left = { kind: "inQuery", operand: left, query, negated, span: this.spanFrom(start) };
          continue;
        }
        const list = [this.expression()];
        while (this.accept(",")) list.push(this.expression());
        this.expect(")");
        left = { kind: "in", operand: left, list, negated, span: this.spanFrom(start) };
      } else if (this.accept("BETWEEN")) {
        const low = this.additive();
        this.expect("AND");
        const high = this.additive();
        left = { kind: "between", operand: left, low, high, negated, span: this.spanFrom(start) };
      } else if (this.accept("LIKE")) {
        const pattern = this.additive();
        left = { kind: "like", operand: left, pattern, negated, span: this.spanFrom(start) };
      } else {
        return left;
      }
    }
  }

  private additive(): Expression {
    let left = this.term();
    for (;;) {
      if (this.accept("+")) left = this.binary("+", left, this.term());
      else if (this.accept("-")) left = this.binary("-", left, this.term());
      else return left;
    }
  }

  private term(): Expression {
    let left = this.unary();
    for (;;) {
      if (this.accept("*")) left = this.binary("*", left, this.unary());
      else if (this.accept("/")) left = this.binary("/", left, this.unary());
      else if (this.accept("DIV")) left = this.binary("DIV", left, this.unary());
      else if (this.accept("%") || this.accept("MOD")) {
        left = this.binary("MOD", left, this.unary());
      } else return left;
    }
  }

  private unary(): Expression {
    const { start } = this.current;
    if (this.accept("+")) return this.unary();
    if (!this.accept("-")) return this.primary();
    const operand = this.unary();
    return { kind: "unary", operator: "-", operand, span: this.spanFrom(start) };
  }

  private call(): Expression {
    const token = this.advance();
    const name = token.text.toUpperCase();
    if (name === "GROUP_CONCAT") {
      throw new SqlError("GROUP_CONCAT() nie jest obsługiwane.", token);
    }
    this.expect("(");
    if (AGGREGATES.has(name)) return this.aggregate(name as AggregateName, token.start);
    const args: Expression[] = [];
    if (!this.is(")")) {
      do args.push(this.expression());
      while (this.accept(","));
    }
    this.expect(")");
    const span = this.spanFrom(token.start);

    if (name !== "MOD") return { kind: "call", name, args, span };
    const [left, right] = args;
    if (args.length !== 2 || !left || !right) {
      throw new SqlError("Funkcja MOD() przyjmuje dwa argumenty.", span);
    }
    return { kind: "binary", operator: "MOD", left, right, span };
  }

  /** The rest of an aggregate call, after the opening parenthesis. */
  private aggregate(name: AggregateName, start: number): Expression {
    let arg: Expression | null = null;
    let distinct = false;
    if (!(name === "COUNT" && this.accept("*"))) {
      distinct = this.accept("DISTINCT");
      arg = this.expression();
      if (this.is(",")) {
        throw new SqlError(`Funkcja ${name}() przyjmuje tu jeden argument.`, this.current);
      }
    }
    this.expect(")");
    return { kind: "aggregate", name, arg, distinct, span: this.spanFrom(start) };
  }

  private primary(): Expression {
    const token = this.current;
    const span = { start: token.start, end: token.end };

    if (token.kind === "number") {
      this.advance();
      return { kind: "literal", value: Number(token.text), span };
    }
    if (token.kind === "string") {
      this.advance();
      return { kind: "literal", value: token.text, span };
    }
    if (this.accept("NULL")) return { kind: "literal", value: null, span };
    if (this.accept("TRUE")) return { kind: "literal", value: 1, span };
    if (this.accept("FALSE")) return { kind: "literal", value: 0, span };

    if (this.accept("(")) {
      if (this.is("SELECT")) {
        const query = this.nested();
        return { kind: "subquery", query, span: this.spanFrom(token.start) };
      }
      const inner = this.expression();
      this.expect(")");
      return { ...inner, span: this.spanFrom(token.start) };
    }

    if (this.accept("EXISTS")) {
      this.expect("(");
      const query = this.nested();
      return { kind: "exists", query, span: this.spanFrom(token.start) };
    }
    const callable =
      (token.kind === "word" && this.isName()) || ["LEFT", "RIGHT", "MOD"].some((w) => this.is(w));
    if (callable && this.is("(", this.peek(1))) return this.call();

    const first = this.name("wartości lub nazwy kolumny");
    if (!this.accept(".")) return { kind: "column", table: null, name: first.text, span };
    const second = this.name("nazwy kolumny po kropce");
    return {
      kind: "column",
      table: first.text,
      name: second.text,
      span: this.spanFrom(span.start),
    };
  }
}
