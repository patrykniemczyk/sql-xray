import {
  acceptCompletion,
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  pickedCompletion,
} from "@codemirror/autocomplete";
import { isolateHistory } from "@codemirror/commands";
import { type Extension, Prec } from "@codemirror/state";
import { EditorView, keymap, type ViewUpdate } from "@codemirror/view";
import { type Suggestion, suggest } from "../editor/suggest";
import { uppercased } from "../editor/uppercase";
import type { Database } from "../engine/types";

/** What typing after a finished word looks like. */
const DELIMITER = /^[\s(),;=<>!+\-*/]/;

const TYPES: Record<Suggestion["kind"], string> = {
  column: "property",
  alias: "variable",
  table: "class",
  function: "function",
  keyword: "keyword",
};

function insertCall(name: string) {
  return (view: EditorView, completion: Completion, from: number, to: number) => {
    const open = view.state.sliceDoc(to, to + 1) === "(";
    view.dispatch({
      changes: { from, to, insert: open ? name : `${name}()` },
      selection: { anchor: from + name.length + 1 },
      annotations: pickedCompletion.of(completion),
      userEvent: "input.complete",
    });
  };
}

function capitalize(update: ViewUpdate, database: Database) {
  if (update.view.composing) return;
  for (const transaction of update.transactions) {
    const typed =
      transaction.isUserEvent("input") &&
      !transaction.isUserEvent("input.paste") &&
      !transaction.isUserEvent("input.drop") &&
      !transaction.isUserEvent("input.complete");
    if (!typed) continue;
    transaction.changes.iterChanges((_fromA, _toA, from, _toB, inserted) => {
      if (!DELIMITER.test(inserted.toString())) return;
      const change = uppercased(transaction.newDoc.toString(), from, database);
      // A separate step in the history, so that undo brings the small letters back.
      if (change) {
        update.view.dispatch({
          changes: change,
          annotations: isolateHistory.of("full"),
          userEvent: "input.type",
        });
      }
    });
  }
}

/** Suggestions and capital keywords for the tables that `database` returns at the moment. */
export function sqlAssistance(database: () => Database): Extension {
  const source = (context: CompletionContext): CompletionResult | null => {
    const found = suggest(context.state.doc.toString(), context.pos, database(), context.explicit);
    return (
      found && {
        from: found.from,
        filter: false,
        options: found.options.map(({ label, kind, insert, detail }) => ({
          label,
          type: TYPES[kind],
          ...(detail === undefined ? {} : { detail }),
          apply: kind === "function" ? insertCall(insert) : insert,
        })),
      }
    );
  };

  return [
    autocompletion({ override: [source], icons: false }),
    // Without suggestions Tab keeps moving the focus out of the editor.
    Prec.high(keymap.of([{ key: "Tab", run: acceptCompletion }])),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) capitalize(update, database());
    }),
  ];
}
