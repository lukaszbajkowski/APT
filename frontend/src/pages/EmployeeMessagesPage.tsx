import { Messenger } from "../components/HrThreads";

/** „Napisz do kadr” pracownika – osobny plik, żeby strona startowa nie pobierała całego modułu wiadomości. */
export function EmployeeMessagesPage() {
  return <Messenger staff={false} />;
}
