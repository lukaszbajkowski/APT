/**
 * Rozmowa grupowa: ikona z listy albo zdjęcie (ustawiają kadry, widzą wszyscy w rozmowie).
 * Kółko na liście i w nagłówku rozmowy; wybór – arkusz od dołu (telefon) albo okno (komputer).
 */
import { createElement, useEffect, useRef, useState } from "react";
import {
  Alert,
  Anchor,
  Skeleton,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation } from "@tanstack/react-query";
import {
  IconSearch,
  IconBallFootball,
  IconBarrel,
  IconBell,
  IconBolt,
  IconBook,
  IconBox,
  IconBriefcase,
  IconBucket,
  IconBuilding,
  IconBuildingFactory2,
  IconBuildingWarehouse,
  IconBus,
  IconCake,
  IconCalendar,
  IconCamera,
  IconCar,
  IconClock,
  IconCoffee,
  IconDroplet,
  IconFirstAidKit,
  IconFlag,
  IconFlame,
  IconForklift,
  IconGift,
  IconHammer,
  IconHeart,
  IconHelmet,
  IconHome,
  IconId,
  IconLanguage,
  IconLeaf,
  IconMapPin,
  IconMessages,
  IconMoon,
  IconMusic,
  IconPackage,
  IconPaint,
  IconPlane,
  IconPlant2,
  IconRecycle,
  IconRuler2,
  IconSchool,
  IconShieldCheck,
  IconShirt,
  IconShoppingCart,
  IconSnowflake,
  IconSpeakerphone,
  IconStar,
  IconSun,
  IconTools,
  IconToolsKitchen2,
  IconTractor,
  IconTruck,
  IconTruckDelivery,
  IconUsers,
  IconUsersGroup,
  IconWheat,
  IconWorld,
  IconRotate,
} from "@tabler/icons-react";
import { api, errorText } from "../api";
import { useIsPhone } from "../lib/device";
import { Drawer } from "./AptDrawer";
import { CompactEmpty, FormDialog, SheetHandle } from "./Mobile";

type Ic = typeof IconUsers;
// kolejność: praca i miejsca, transport, czas i wydarzenia, reszta
export const GROUP_ICONS: { key: string; Icon: Ic; label: string }[] = [
  { key: "users", Icon: IconUsers, label: "Ludzie" },
  { key: "users-group", Icon: IconUsersGroup, label: "Zespół" },
  { key: "helmet", Icon: IconHelmet, label: "Kask" },
  { key: "tools", Icon: IconTools, label: "Narzędzia" },
  { key: "hammer", Icon: IconHammer, label: "Młotek" },
  { key: "ruler", Icon: IconRuler2, label: "Linijka" },
  { key: "paint", Icon: IconPaint, label: "Wałek" },
  { key: "bucket", Icon: IconBucket, label: "Wiadro" },
  { key: "shirt", Icon: IconShirt, label: "Odzież" },
  { key: "factory", Icon: IconBuildingFactory2, label: "Hala" },
  { key: "warehouse", Icon: IconBuildingWarehouse, label: "Magazyn" },
  { key: "building", Icon: IconBuilding, label: "Biuro" },
  { key: "package", Icon: IconPackage, label: "Paczka" },
  { key: "box", Icon: IconBox, label: "Pudło" },
  { key: "barrel", Icon: IconBarrel, label: "Beczka" },
  { key: "forklift", Icon: IconForklift, label: "Wózek widłowy" },
  { key: "truck", Icon: IconTruck, label: "Ciężarówka" },
  { key: "delivery", Icon: IconTruckDelivery, label: "Dostawa" },
  { key: "tractor", Icon: IconTractor, label: "Ciągnik" },
  { key: "bus", Icon: IconBus, label: "Autobus" },
  { key: "car", Icon: IconCar, label: "Samochód" },
  { key: "plane", Icon: IconPlane, label: "Samolot" },
  { key: "wheat", Icon: IconWheat, label: "Zboże" },
  { key: "leaf", Icon: IconLeaf, label: "Liść" },
  { key: "plant", Icon: IconPlant2, label: "Roślina" },
  { key: "recycle", Icon: IconRecycle, label: "Recykling" },
  { key: "kitchen", Icon: IconToolsKitchen2, label: "Kuchnia" },
  { key: "coffee", Icon: IconCoffee, label: "Kawa" },
  { key: "cart", Icon: IconShoppingCart, label: "Sklep" },
  { key: "first-aid", Icon: IconFirstAidKit, label: "Pierwsza pomoc" },
  { key: "shield", Icon: IconShieldCheck, label: "BHP" },
  { key: "flame", Icon: IconFlame, label: "Ogień" },
  { key: "bolt", Icon: IconBolt, label: "Prąd" },
  { key: "droplet", Icon: IconDroplet, label: "Woda" },
  { key: "snowflake", Icon: IconSnowflake, label: "Chłodnia" },
  { key: "sun", Icon: IconSun, label: "Dzień" },
  { key: "moon", Icon: IconMoon, label: "Noc" },
  { key: "calendar", Icon: IconCalendar, label: "Kalendarz" },
  { key: "clock", Icon: IconClock, label: "Zegar" },
  { key: "briefcase", Icon: IconBriefcase, label: "Teczka" },
  { key: "id", Icon: IconId, label: "Dokument" },
  { key: "school", Icon: IconSchool, label: "Szkolenie" },
  { key: "book", Icon: IconBook, label: "Książka" },
  { key: "speaker", Icon: IconSpeakerphone, label: "Ogłoszenia" },
  { key: "messages", Icon: IconMessages, label: "Rozmowa" },
  { key: "bell", Icon: IconBell, label: "Dzwonek" },
  { key: "language", Icon: IconLanguage, label: "Język" },
  { key: "world", Icon: IconWorld, label: "Świat" },
  { key: "map-pin", Icon: IconMapPin, label: "Miejsce" },
  { key: "home", Icon: IconHome, label: "Dom" },
  { key: "flag", Icon: IconFlag, label: "Flaga" },
  { key: "star", Icon: IconStar, label: "Gwiazdka" },
  { key: "heart", Icon: IconHeart, label: "Serce" },
  { key: "gift", Icon: IconGift, label: "Prezent" },
  { key: "cake", Icon: IconCake, label: "Tort" },
  { key: "music", Icon: IconMusic, label: "Muzyka" },
  { key: "football", Icon: IconBallFootball, label: "Sport" },
];
const BY_KEY = new Map(GROUP_ICONS.map((x) => [x.key, x.Icon]));

type Nodes = [string, Record<string, string>][];
const camel = (k: string) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

/** Ikona z pełnego katalogu Tabler – te same linie co wbudowane (obrys 2, kolor tekstu). */
function CatalogIcon({ nodes, size }: { nodes: Nodes; size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {nodes.map(([tag, attrs], i) =>
        createElement(tag, {
          key: i,
          ...Object.fromEntries(
            Object.entries(attrs)
              .filter(([k]) => k !== "key")
              .map(([k, v]) => [camel(k), v]),
          ),
        }),
      )}
    </svg>
  );
}

type Catalog = Record<string, [string, Nodes]>;
let catalog: Promise<Catalog> | null = null;
const loadCatalog = () =>
  (catalog ??= fetch("/ikony/tabler.json")
    .then((r) => {
      if (!r.ok) throw new Error("catalog");
      return r.json() as Promise<Catalog>;
    })
    .catch((e) => {
      catalog = null;
      throw e;
    }));

type GroupLike = {
  id: number;
  is_group?: boolean;
  icon?: string | null;
  icon_nodes?: [string, Record<string, string>][] | null;
  photo_version?: string | null;
};

/** Zawartość kółka grupy: zdjęcie, wybrana ikona albo domyślni „ludzie”. */
export function GroupMark({
  t,
  base,
  size = 20,
}: {
  t: GroupLike;
  base: string;
  size?: number;
}) {
  if (t.photo_version)
    return (
      <img
        className="ui-group-photo"
        src={`/api${base}/${t.id}/photo?v=${t.photo_version}`}
        alt=""
      />
    );
  if (t.icon?.startsWith("t:") && t.icon_nodes)
    return <CatalogIcon nodes={t.icon_nodes} size={size} />;
  const Icon = (t.icon && BY_KEY.get(t.icon)) || IconUsers;
  return <Icon size={size} />;
}

/** „Ikona rozmowy”: wybór ikony (telefon – od razu zapis, komputer – zaznaczenie i „Zapisz ikonę”), zdjęcie albo domyślna. */
export function GroupIconDialog<T extends GroupLike>({
  t,
  base,
  opened,
  onClose,
  onSaved,
}: {
  t: T;
  base: string;
  opened: boolean;
  onClose: () => void;
  onSaved: (nt: T) => void;
}) {
  const phone = useIsPhone();
  const file = useRef<HTMLInputElement>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<[string, Nodes][] | null>(null);
  const picked = useRef<Record<string, Nodes>>({});
  const query = q.trim().toLowerCase();
  useEffect(() => {
    if (query.length < 2) return setFound(null);
    let live = true;
    const h = setTimeout(() => {
      loadCatalog()
        .then((c) => {
          if (!live) return;
          const words = query.split(/\s+/);
          const hit = (name: string, tags: string) =>
            words.every((w) => name.includes(w) || tags.includes(w));
          const rank = (name: string) =>
            name === query
              ? 0
              : name.startsWith(query)
                ? 1
                : name.includes(query)
                  ? 2
                  : 3;
          const out = Object.entries(c)
            .filter(([name, [tags]]) => hit(name, tags))
            .map(([name, [, nodes]]) => [name, nodes] as [string, Nodes])
            .sort(
              (x, y) => rank(x[0]) - rank(y[0]) || x[0].length - y[0].length,
            )
            .slice(0, 60);
          setFound(out);
        })
        .catch(() => live && setError("Nie udało się wczytać katalogu ikon."));
    }, 200);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [query]);
  const done = (nt: T, msg: string) => {
    onSaved(nt);
    notifications.show({ color: "green", message: msg });
    setPick(null);
    setError(null);
    setQ("");
    onClose();
  };
  const setIcon = useMutation({
    mutationFn: (icon: string | null) =>
      api<T>(`${base}/${t.id}/icon`, {
        method: "POST",
        body: {
          icon,
          nodes: icon?.startsWith("t:") ? picked.current[icon] : null,
        },
      }),
    onSuccess: (nt, icon) =>
      done(
        nt,
        icon ? "Zmieniono ikonę rozmowy." : "Przywrócono domyślną ikonę.",
      ),
    onError: (e) => setError(errorText(e)),
  });
  const setPhoto = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append("file", f);
      return api<T>(`${base}/${t.id}/photo`, { method: "POST", form: fd });
    },
    onSuccess: (nt) => done(nt, "Ustawiono zdjęcie rozmowy."),
    onError: (e) => setError(errorText(e)),
  });
  const current = t.photo_version ? null : (t.icon ?? "users");
  const chosen = pick ?? current;
  const busy = setIcon.isPending || setPhoto.isPending;
  const choose = (key: string, nodes?: Nodes) => {
    if (nodes) picked.current[key] = nodes;
    if (phone) setIcon.mutate(key === "users" ? null : key);
    else setPick(key);
  };
  const cell = (
    key: string,
    label: string,
    icon: React.ReactNode,
    nodes?: Nodes,
  ) => (
    <UnstyledButton
      key={key}
      className="ui-gi"
      role="radio"
      aria-checked={chosen === key}
      aria-label={label}
      title={label}
      disabled={busy}
      onClick={() => choose(key, nodes)}
    >
      {icon}
    </UnstyledButton>
  );
  const isz = phone ? 24 : 22;
  const own = GROUP_ICONS.filter(
    (x) =>
      !query || x.label.toLowerCase().includes(query) || x.key.includes(query),
  );
  const catalogHits = found?.filter(([name]) => !BY_KEY.has(name)) ?? [];
  const searching = query.length >= 2;
  const grid = (
    <>
      <TextInput
        mx={phone ? 8 : undefined}
        mb={phone ? 8 : undefined}
        size={phone ? "md" : "sm"}
        aria-label="Szukaj ikony"
        placeholder="Szukaj: np. kask, meat"
        leftSection={<IconSearch size={phone ? 18 : 16} aria-hidden />}
        value={q}
        onChange={(e) => setQ(e.currentTarget.value)}
      />
      <div className="ui-gi-scroll">
        {own.length > 0 && (
          <>
            {searching && <div className="ui-sheet-group">Polecane</div>}
            <div
              className="ui-gi-grid"
              role="radiogroup"
              aria-label="Polecane ikony"
            >
              {own.map(({ key, Icon, label }) =>
                cell(key, label, <Icon size={isz} />),
              )}
            </div>
          </>
        )}
        {searching && !found && (
          <>
            <div className="ui-sheet-group">Z katalogu</div>
            <div className="ui-gi-grid" aria-hidden>
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="ui-gi" circle />
              ))}
            </div>
          </>
        )}
        {catalogHits.length > 0 && (
          <>
            <div className="ui-sheet-group">
              Z katalogu · {catalogHits.length}
            </div>
            <div
              className="ui-gi-grid"
              role="radiogroup"
              aria-label="Ikony z katalogu"
            >
              {catalogHits.map(([name, nodes]) =>
                cell(
                  "t:" + name,
                  name,
                  <CatalogIcon nodes={nodes} size={isz} />,
                  nodes,
                ),
              )}
            </div>
          </>
        )}
        {searching && found && own.length + catalogHits.length === 0 && (
          <CompactEmpty
            title="Brak ikon"
            text="Pełny katalog szukasz po angielsku, np. pig, truck."
          />
        )}
      </div>
    </>
  );
  const input = (
    <input
      ref={file}
      type="file"
      accept="image/jpeg,image/png,image/webp"
      hidden
      onChange={(e) => {
        const f = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (f) setPhoto.mutate(f);
      }}
    />
  );
  if (phone)
    return (
      <Drawer
        opened={opened}
        onClose={onClose}
        position="bottom"
        size="auto"
        radius="lg"
        withCloseButton={false}
        classNames={{ content: "ui-sheet" }}
        aria-label="Ikona rozmowy"
      >
        <SheetHandle onClose={onClose}>
          <div className="ui-sheet-head">
            <div className="ui-sheet-title">Ikona rozmowy</div>
            <div className="ui-row-desc">
              Widzą ją wszyscy w rozmowie. Pełny katalog szukasz po angielsku.
            </div>
          </div>
        </SheetHandle>
        {error && (
          <Alert color="red" mx="xs" mb="sm">
            {error}
          </Alert>
        )}
        {grid}
        {input}
        <UnstyledButton
          className="ui-sheet-action"
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          <span className="ui-sheet-icon">
            <IconCamera size={20} />
          </span>
          <span className="ui-row-text">
            <span className="ui-row-title">Wybierz zdjęcie</span>
            <span className="ui-row-desc">Z galerii albo aparatem.</span>
          </span>
        </UnstyledButton>
        {(t.icon || t.photo_version) && (
          <UnstyledButton
            className="ui-sheet-action"
            disabled={busy}
            onClick={() => setIcon.mutate(null)}
          >
            <span className="ui-sheet-icon">
              <IconRotate size={20} />
            </span>
            <span className="ui-row-text">
              <span className="ui-row-title">Przywróć domyślną</span>
            </span>
          </UnstyledButton>
        )}
        <UnstyledButton className="ui-sheet-close" onClick={onClose}>
          Zamknij
        </UnstyledButton>
      </Drawer>
    );
  return (
    <FormDialog
      opened={opened}
      onClose={() => {
        setPick(null);
        setError(null);
        onClose();
      }}
      title="Ikona rozmowy"
      subtitle="Widzą ją wszyscy w rozmowie. Pełny katalog szukasz po angielsku."
      dirty={false}
      primary={{
        label: "Zapisz ikonę",
        onClick: () => pick && setIcon.mutate(pick === "users" ? null : pick),
        disabled: !pick || pick === current,
        loading: setIcon.isPending,
      }}
    >
      <Stack gap="md" pt={4}>
        {error && <Alert color="red">{error}</Alert>}
        {grid}
        {input}
        <Text size="sm" c="dimmed">
          Możesz też{" "}
          <Anchor
            component="button"
            type="button"
            fz="sm"
            disabled={busy}
            onClick={() => file.current?.click()}
          >
            wybrać zdjęcie
          </Anchor>
          {(t.icon || t.photo_version) && (
            <>
              {" "}
              albo{" "}
              <Anchor
                component="button"
                type="button"
                fz="sm"
                disabled={busy}
                onClick={() => setIcon.mutate(null)}
              >
                przywrócić domyślną
              </Anchor>
            </>
          )}
          .
        </Text>
      </Stack>
    </FormDialog>
  );
}
