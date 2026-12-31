import type { Truth, Value } from "../engine/types";

export function ValueCell({ value }: { value: Value }) {
  if (value === null) return <td className="null">NULL</td>;
  return <td className={typeof value === "number" ? "number" : undefined}>{value}</td>;
}

export function truthName(truth: Truth): "TRUE" | "FALSE" | "UNKNOWN" {
  return truth === null ? "UNKNOWN" : truth ? "TRUE" : "FALSE";
}

export function TruthCell({ truth }: { truth: Truth }) {
  const name = truthName(truth);
  return <td className={`truth truth-${name.toLowerCase()}`}>{name}</td>;
}
