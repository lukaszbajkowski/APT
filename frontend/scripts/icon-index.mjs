// Katalog ikon Tabler (obrys) do wyszukiwarki „Ikona rozmowy”: nazwa → [tagi, kształt].
// Plik powstaje przy budowie (public/ikony/tabler.json, ok. 340 KB po kompresji) i jest pobierany
// dopiero, gdy ktoś szuka ikony – nie trafia do kodu aplikacji.
import fs from "node:fs";
import path from "node:path";

const here = path.dirname(new URL(import.meta.url).pathname);
const dir = path.join(here, "..", "node_modules", "@tabler", "icons");
const meta = JSON.parse(fs.readFileSync(path.join(dir, "icons.json"), "utf8"));
const nodes = JSON.parse(fs.readFileSync(path.join(dir, "tabler-nodes-outline.json"), "utf8"));
const out = {};
for (const [name, list] of Object.entries(nodes))
  out[name] = [(meta[name]?.tags ?? []).join(" "), list.map(([tag, { key: _k, ...attrs }]) => [tag, attrs])];
const target = path.join(here, "..", "public", "ikony", "tabler.json");
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify(out));
console.log(`ikony: ${Object.keys(out).length} → ${path.relative(process.cwd(), target)}`);
