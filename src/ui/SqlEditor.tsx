import { MySQL, sql } from "@codemirror/lang-sql";
import { syntaxHighlighting } from "@codemirror/language";
import { type Diagnostic, setDiagnostics } from "@codemirror/lint";
import { Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { classHighlighter } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { useEffect, useRef } from "react";
import type { Database } from "../engine/types";
import { sqlAssistance } from "./sqlAssistance";

interface Props {
  value: string;
  diagnostics: Diagnostic[];
  /** The tables whose names are suggested. */
  database: Database;
  onChange(value: string): void;
  onRun(): void;
}

export function SqlEditor({ value, diagnostics, database, onChange, onRun }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  // The editor is created once, so its listeners must reach the latest props.
  const latest = useRef({ database, onChange, onRun });
  latest.current = { database, onChange, onRun };
  const initialValue = useRef(value);

  useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      doc: initialValue.current,
      extensions: [
        Prec.highest(
          keymap.of([
            {
              key: "Mod-Enter",
              run: () => {
                latest.current.onRun();
                return true;
              },
            },
          ]),
        ),
        basicSetup,
        sql({ dialect: MySQL }),
        syntaxHighlighting(classHighlighter),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": "Zapytanie SQL" }),
        EditorView.updateListener.of((update) => {
          // The view's document, as a later listener may already have changed it.
          if (update.docChanged) latest.current.onChange(update.view.state.doc.toString());
        }),
        // Must stay after the listener above, which it would otherwise feed an outdated text.
        sqlAssistance(() => latest.current.database),
      ],
    });
    view.current = editor;
    return () => editor.destroy();
  }, []);

  useEffect(() => {
    const editor = view.current;
    if (editor && editor.state.doc.toString() !== value) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
    }
  }, [value]);

  useEffect(() => {
    const editor = view.current;
    if (editor) editor.dispatch(setDiagnostics(editor.state, diagnostics));
  }, [diagnostics]);

  return <div className="editor" ref={host} />;
}
