/** Kolumny tabeli Pracownicy na komputerze – wybór i kolejność zapisane na koncie (prefs.emp_cols). */
export type EmpCol =
  | "number"
  | "agency"
  | "department"
  | "position"
  | "hire"
  | "attention";

export const EMP_COLS: { key: EmpCol; label: string }[] = [
  { key: "number", label: "Nr" },
  { key: "agency", label: "Agencja" },
  { key: "department", label: "Wydział" },
  { key: "position", label: "Stanowisko" },
  { key: "hire", label: "Zatrudniony" },
  { key: "attention", label: "Wymaga uwagi" },
];
export const DEFAULT_EMP_COLS: EmpCol[] = EMP_COLS.map((c) => c.key);
export const SPLIT_COLS: EmpCol[] = ["agency", "department", "position"];

/** Widoczne kolumny w zapisanej kolejności; „Wymaga uwagi” tylko dla ról, które ją widzą. */
export function empCols(saved: unknown, attention: boolean): EmpCol[] {
  const known = new Set<string>(DEFAULT_EMP_COLS);
  const list = Array.isArray(saved)
    ? (saved.filter((k) => known.has(k)) as EmpCol[])
    : DEFAULT_EMP_COLS;
  return list.filter((k) => attention || k !== "attention");
}

/** Telefony pod nazwiskiem w tabeli Pracownicy (komputer): polski i zagraniczny osobno. */
export type EmpPhone = "pl" | "abroad";
export const EMP_PHONES: { key: EmpPhone; label: string }[] = [
  { key: "pl", label: "Telefon polski" },
  { key: "abroad", label: "Telefon zagraniczny" },
];
export function empPhones(saved: unknown): EmpPhone[] {
  return Array.isArray(saved)
    ? (saved.filter((k) => k === "pl" || k === "abroad") as EmpPhone[])
    : ["pl", "abroad"];
}
