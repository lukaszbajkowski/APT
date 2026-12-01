/* Ćwiczenia (tylko tryb demo): nauka obsługi na danych testowych – zadania sprawdzane przez aplikację i sprawdzian. */
import { Stack, Text } from "@mantine/core";

import { useAuth } from "../auth";
import { ExerciseList } from "../components/DemoTraining";
import { PageHead, PageTitle } from "../components/Mobile";
import { useIsPhone } from "../lib/device";

export function ExercisesPage() {
  const { me } = useAuth();
  const phone = useIsPhone();
  if (!me?.demo) return <Text c="dimmed">Ćwiczenia działają tylko w trybie demo.</Text>;
  const first = (me.user.full_name ?? "").split(" ")[0];
  const description = `${me.real_role === "admin" ? "" : `Cześć, ${first}! `}Wykonaj zadania w aplikacji – odhaczą się same. Na końcu każdego ćwiczenia krótki sprawdzian.`;
  return (
    <Stack gap={phone ? 24 : "lg"}>
      {phone ? <PageHead title="Ćwiczenia" subtitle={description} /> : <PageTitle title="Ćwiczenia" description={description} />}
      <ExerciseList />
    </Stack>
  );
}
