import { TextInput, type TextInputProps } from "@mantine/core";
import { PhoneFlag } from "./PhoneFlag";
import { phoneCountry, phoneNeedsCountry } from "../api";

/** Podpowiedź pod polem telefonu: brak kierunkowego albo numer w złym polu (polski ↔ zagraniczny). */
export function phoneHint(value: string, abroad: boolean): string | undefined {
  if (phoneNeedsCountry(value)) return "Dopisz kierunkowy kraju, np. +49 151 12345678 – z samym zerem nie wiadomo, z jakiego kraju jest numer.";
  const c = phoneCountry(value);
  if (!c || value.replace(/\D/g, "").length < 6) return undefined;
  if (abroad && c === "PL") return "To numer polski – wpisz go jako telefon w Polsce.";
  if (!abroad && c !== "PL" && /^\s*(\+|00)/.test(value)) return "To numer zagraniczny – wpisz go jako telefon zagraniczny.";
  return undefined;
}

/** Pole telefonu z flagą kraju (polski albo zagraniczny). */
export function PhoneField({ abroad, value, ...rest }: { abroad: boolean; value: string } & Omit<TextInputProps, "value" | "type">) {
  return (
    <TextInput
      label={abroad ? "Telefon zagraniczny" : "Telefon w Polsce"}
      type="tel"
      autoComplete="off"
      placeholder={abroad ? "Np. +49 151 12345678" : "Np. 600 100 200"}
      leftSection={phoneCountry(value) ? <PhoneFlag value={value} /> : undefined}
      description={phoneHint(value, abroad)}
      value={value}
      {...rest}
    />
  );
}
