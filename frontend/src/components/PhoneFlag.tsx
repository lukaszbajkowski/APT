import { phoneCountry } from "../api";

// Flagi z paczki flag-icons (pliki z naszego serwera); przeglądarka pobiera tylko te, które są na ekranie.
const FLAGS = import.meta.glob("../../node_modules/flag-icons/flags/4x3/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames([document.documentElement.lang || "pl"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Flaga kraju numeru telefonu (z kierunkowego); nic, gdy kraju nie da się rozpoznać. */
export function PhoneFlag({ value }: { value: string | null | undefined }) {
  const code = phoneCountry(value);
  const src = code ? FLAGS[`../../node_modules/flag-icons/flags/4x3/${code.toLowerCase()}.svg`] : undefined;
  if (!code || !src) return null;
  const name = countryName(code);
  return <img className="ui-flag" src={src} alt={name} title={name} width={20} height={15} />;
}
