/**
 * Rozmowa grupowa: ikona z listy albo zdjęcie (ustawiają kadry, widzą wszyscy w rozmowie).
 * Kółko na liście i w nagłówku rozmowy; wybór – arkusz od dołu (telefon) albo okno (komputer).
 */
import { useRef, useState } from "react";
import { Alert, Anchor, Text, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation } from "@tanstack/react-query";
import {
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
import { FormDialog, SheetHandle } from "./Mobile";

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

type GroupLike = {
  id: number;
  is_group?: boolean;
  icon?: string | null;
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
  const done = (nt: T, msg: string) => {
    onSaved(nt);
    notifications.show({ color: "green", message: msg });
    setPick(null);
    setError(null);
    onClose();
  };
  const setIcon = useMutation({
    mutationFn: (icon: string | null) =>
      api<T>(`${base}/${t.id}/icon`, { method: "POST", body: { icon } }),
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
  const grid = (
    <div className="ui-gi-grid" role="radiogroup" aria-label="Ikona rozmowy">
      {GROUP_ICONS.map(({ key, Icon, label }) => (
        <UnstyledButton
          key={key}
          className="ui-gi"
          role="radio"
          aria-checked={chosen === key}
          aria-label={label}
          title={label}
          disabled={busy}
          onClick={() =>
            phone ? setIcon.mutate(key === "users" ? null : key) : setPick(key)
          }
        >
          <Icon size={phone ? 24 : 22} />
        </UnstyledButton>
      ))}
    </div>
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
            <div className="ui-row-desc">Widzą ją wszyscy w rozmowie.</div>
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
      subtitle="Widzą ją wszyscy w rozmowie."
      dirty={false}
      primary={{
        label: "Zapisz ikonę",
        onClick: () => pick && setIcon.mutate(pick === "users" ? null : pick),
        disabled: !pick || pick === current,
        loading: setIcon.isPending,
      }}
    >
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
    </FormDialog>
  );
}
