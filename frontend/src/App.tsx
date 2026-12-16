import { PilotPage } from "./pages/PilotPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { takeStartRedirect } from "./lib/startScreen";
import { SettingsPage } from "./pages/SettingsPage";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { page, warmRoute } from "./lib/pages";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Center, Loader } from "@mantine/core";

import { useAuth } from "./auth";
import { MFA_PATH, type Role } from "./api";
import { AppLayout } from "./components/AppLayout";
import { LoginPage } from "./pages/LoginPage";
import { ForgotPasswordPage, SetPasswordPage } from "./pages/PasswordResetPages";
import { ChangePasswordPage } from "./pages/ChangePasswordPage";
import { MfaPage } from "./pages/MfaPage";
import { EmployeeArea, LinkedAccount } from "./components/LinkedAccount";

// Ekrany ładują się dopiero przy wejściu (mniejszy pierwszy pakiet JS); reszta doczytuje się w tle (lib/pages.ts).
const TranslationsPage = page(() => import("./pages/TranslationsPage"), (m) => m.TranslationsPage);
const HelpPage = page(() => import("./pages/HelpPage"), (m) => m.HelpPage);
const EmployeesPage = page(() => import("./pages/EmployeesPage"), (m) => m.EmployeesPage);
const HomePage = page(() => import("./pages/HomePage"), (m) => m.HomePage);
const InvitePage = page(() => import("./pages/AccountPages"), (m) => m.InvitePage);
const MyAccountPage = page(() => import("./pages/AccountPages"), (m) => m.MyAccountPage);
const SignedDocPage = page(() => import("./pages/ToSignPages"), (m) => m.SignedDocPage);
const ToSignListPage = page(() => import("./pages/ToSignPages"), (m) => m.ToSignListPage);
const ToSignPage = page(() => import("./pages/ToSignPages"), (m) => m.ToSignPage);
const DataLinkPage = page(() => import("./pages/DataLinkPage"), (m) => m.DataLinkPage);
const EmployeeHome = page(() => import("./pages/EmployeeHome"), (m) => m.EmployeeHome);
const EmployeeMessagesPage = page(() => import("./pages/EmployeeMessagesPage"), (m) => m.EmployeeMessagesPage);
const BroadcastsPage = page(() => import("./pages/BroadcastsPages"), (m) => m.BroadcastsPage);
const MyBroadcastsPage = page(() => import("./pages/BroadcastsPages"), (m) => m.MyBroadcastsPage);
const AgencyReportPage = page(() => import("./pages/AgencyReportPage"), (m) => m.AgencyReportPage);
const EmployeeRequestsPage = page(() => import("./pages/EmployeeRequestsPage"), (m) => m.EmployeeRequestsPage);
const SignPage = page(() => import("./pages/SignPage"), (m) => m.SignPage);
const EmployeeFormPage = page(() => import("./pages/EmployeeFormPage"), (m) => m.EmployeeFormPage);
const EmployeeProfilePage = page(() => import("./pages/EmployeeProfilePage"), (m) => m.EmployeeProfilePage);
const DictionariesPage = page(() => import("./pages/DictionariesPage"), (m) => m.DictionariesPage);
const ImportPage = page(() => import("./pages/ImportPage"), (m) => m.ImportPage);
const TemplatesPage = page(() => import("./pages/TemplatesPage"), (m) => m.TemplatesPage);
const TemplateEditPage = page(() => import("./pages/TemplateEditPage"), (m) => m.TemplateEditPage);
const HrMessagesPage = page(() => import("./pages/HrMessagesPage"), (m) => m.HrMessagesPage);
const EmployeeAccountsPage = page(() => import("./pages/EmployeeAccountsPage"), (m) => m.EmployeeAccountsPage);
const UsersPage = page(() => import("./pages/UsersPage"), (m) => m.UsersPage);
const PermitsReportPage = page(() => import("./pages/PermitsReportPage"), (m) => m.PermitsReportPage);
const ServiceNoticesPage = page(() => import("./pages/ServiceNoticesPage"), (m) => m.ServiceNoticesPage);
const MyDataPage = page(() => import("./pages/MyDataPage"), (m) => m.MyDataPage);
const MyCardPage = page(() => import("./pages/MyCardPage"), (m) => m.MyCardPage);
const SystemStatusPage = page(() => import("./pages/SystemStatusPage"), (m) => m.SystemStatusPage);
const DemoDataPage = page(() => import("./pages/DemoPages"), (m) => m.DemoDataPage);
const DemoStartPage = page(() => import("./pages/DemoPages"), (m) => m.DemoStartPage);
const DemoShowsPage = page(() => import("./pages/DemoPages"), (m) => m.DemoShowsPage);
const DemoPeoplePage = page(() => import("./pages/DemoPages"), (m) => m.DemoPeoplePage);
const DemoOutboxPage = page(() => import("./pages/DemoPages"), (m) => m.DemoOutboxPage);
const ExercisesPage = page(() => import("./pages/ExercisesPage"), (m) => m.ExercisesPage);
const RecipientListsPage = page(() => import("./pages/RecipientListsPage"), (m) => m.RecipientListsPage);
const PatternsPage = page(() => import("./pages/PatternsPage"), (m) => m.PatternsPage);
const WorkQueuePage = page(() => import("./pages/WorkQueuePage"), (m) => m.WorkQueuePage);
const AccessReviewPage = page(() => import("./pages/AccessReviewPage"), (m) => m.AccessReviewPage);
const AuditPage = page(() => import("./pages/AuditPage"), (m) => m.AuditPage);
const RetentionPage = page(() => import("./pages/RetentionPage"), (m) => m.RetentionPage);
const ScannerPage = page(() => import("./pages/ScannerPage"), (m) => m.ScannerPage);
const ReportsPage = page(() => import("./pages/ReportsPage"), (m) => m.ReportsPage);
const QualityPage = page(() => import("./pages/QualityPage"), (m) => m.QualityPage);
const TrainingsPage = page(() => import("./pages/TrainingsPage"), (m) => m.TrainingsPage);
const TasksPage = page(() => import("./pages/TasksPage"), (m) => m.TasksPage);
const TrainingImportPage = page(() => import("./pages/TrainingImportPage"), (m) => m.TrainingImportPage);

// najczęstsze wejścia (start, powiadomienia, zakładki) – ekran pobiera się równolegle ze sprawdzeniem logowania
warmRoute([
  [/^\/$/, [HomePage, EmployeeHome]],
  [/^\/moje-konto\/?$/, [EmployeeHome, MyAccountPage]],
  [/^\/moje-konto\/wiadomosci/, [EmployeeMessagesPage]],
  [/^\/moje-konto\/komunikaty/, [MyBroadcastsPage]],
  [/^\/moje-konto\/dane/, [MyDataPage]],
  [/^\/moje-konto\/karta/, [MyCardPage]],
  [/^\/moje-konto\/do-podpisu\/?$/, [ToSignListPage]],
  [/^\/moje-konto\/do-podpisu\/\d+/, [ToSignPage]],
  [/^\/pracownicy\/?$/, [EmployeesPage]],
  [/^\/pracownicy\/\d+/, [EmployeeProfilePage]],
  [/^\/wiadomosci/, [HrMessagesPage]],
  [/^\/komunikaty\/?$/, [BroadcastsPage]],
  [/^\/do-zrobienia/, [WorkQueuePage]],
  [/^\/skaner/, [ScannerPage]],
  [/^\/podpis\//, [SignPage]],
  [/^\/aktualizacja/, [DataLinkPage]],
  [/^\/zaproszenie/, [InvitePage]],
]);

function Home() {
  const { me } = useAuth();
  if (me?.user.role === "employee") return <Navigate to="/moje-konto" replace />;
  // tryb demo: strona główna administratora – „Start demo”, uczestnika szkolenia – „Ćwiczenia” („Dziś” pod /dzis)
  // w symulacji roli administrator widzi zwykłą stronę startową tej roli („Start demo” jest tylko dla administratora –
  // przekierowanie tam w symulacji wracało tutaj i zapętlało aplikację)
  if (me?.demo && !me.sim_role) return <Navigate to={me.real_role === "admin" ? "/demo" : "/cwiczenia"} replace />;
  return <StartOrHome />;
}

/** Wybrany ekran startowy – raz po wejściu do aplikacji; później „Dziś” otwiera się normalnie. */
function StartOrHome() {
  const { me } = useAuth();
  const [to] = useState(() => (me && !me.sim_role ? takeStartRedirect(me.user.id, me.user.role, me.prefs?.start) : null));
  return to ? <Navigate to={to} replace /> : <HomePage />;
}

function PageLoader() {
  return (
    <Center h="40vh">
      <Loader />
    </Center>
  );
}

function RequireAuth({ children, roles }: { children: ReactNode; roles?: Role[] }) {
  const { me, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <Center h="100vh">
        <Loader />
      </Center>
    );
  }
  if (!me || me.mfa_pending) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (me.user.must_change_password && location.pathname !== "/zmiana-hasla") {
    return <Navigate to="/zmiana-hasla" replace />;
  }
  if (!me.user.must_change_password && me.mfa_setup_required && location.pathname !== MFA_PATH) {
    return <Navigate to={MFA_PATH} replace />;
  }
  return (
    <LinkedAccount>
      <RoleGate roles={roles} path={location.pathname} role={me.user.role}>
        {children}
      </RoleGate>
    </LinkedAccount>
  );
}

function RoleGate({ roles, path, role, children }: { roles?: Role[]; path: string; role: Role; children: ReactNode }) {
  if (role === "employee" && !path.startsWith("/moje-konto")) return <Navigate to="/moje-konto" replace />;
  if (roles && !roles.includes(role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** Pracownik: wybrany ekran startowy raz po wejściu do aplikacji, potem „Start” jak zwykle. */
function EmployeeStart() {
  const { me } = useAuth();
  const [to] = useState(() => (me && !me.sim_role ? takeStartRedirect(me.user.id, me.user.role, me.prefs?.start) : null));
  return to ? <Navigate to={to} replace /> : <EmployeeHome />;
}

function MyAccountRoot() {
  const { hasRole } = useAuth();
  return hasRole("employee") ? <EmployeeStart /> : <MyAccountPage />;
}

export function App() {
  // „Ogranicz ruch” wybrane ręcznie na koncie (Ustawienia → „Ruch”) – działa jak ustawienie systemu
  const reduce = useAuth().me?.prefs?.motion === "reduce";
  useEffect(() => {
    const root = document.documentElement;
    if (reduce) root.dataset.motion = "reduce";
    else delete root.dataset.motion;
  }, [reduce]);
  return (
    <Suspense fallback={<PageLoader />}>
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/reset-hasla" element={<ForgotPasswordPage />} />
      <Route path="/ustaw-haslo" element={<SetPasswordPage />} />
      <Route path="/podpis/:token" element={<SignPage />} />
      <Route path="/zaproszenie" element={<InvitePage />} />
      <Route path="/aktualizacja" element={<DataLinkPage />} />
      <Route path="/pomoc" element={<HelpPage />} />
      <Route
        path="/zmiana-hasla"
        element={
          <RequireAuth>
            <ChangePasswordPage />
          </RequireAuth>
        }
      />
      <Route
        path={MFA_PATH}
        element={
          <RequireAuth>
            <MfaPage />
          </RequireAuth>
        }
      />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route index element={<Home />} />
        <Route path="moje-konto" element={<MyAccountRoot />} />
        <Route element={<EmployeeArea />}>
          <Route path="moje-konto/do-podpisu" element={<ToSignListPage />} />
          <Route path="moje-konto/do-podpisu/podpisane/:id" element={<SignedDocPage />} />
          <Route path="moje-konto/do-podpisu/:id" element={<ToSignPage />} />
          <Route path="moje-konto/wiadomosci" element={<EmployeeMessagesPage />} />
          <Route path="moje-konto/komunikaty" element={<MyBroadcastsPage />} />
          <Route path="moje-konto/dane" element={<MyDataPage />} />
          <Route path="moje-konto/karta" element={<MyCardPage />} />
        </Route>
        <Route path="moje-konto/klucze" element={<MyAccountPage />} />
        <Route path="ustawienia" element={<SettingsPage />} />
        <Route path="moje-konto/ustawienia" element={<SettingsPage />} />
        <Route path="pracownicy" element={<EmployeesPage />} />
        <Route
          path="pracownicy/nowy"
          element={
            <RequireAuth roles={["admin", "hr"]}>
              <EmployeeFormPage />
            </RequireAuth>
          }
        />
        <Route path="pracownicy/:id" element={<EmployeeProfilePage />} />
        <Route
          path="zgloszenia"
          element={
            <RequireAuth roles={["admin", "hr", "agency"]}>
              <EmployeeRequestsPage />
            </RequireAuth>
          }
        />
        <Route
          path="zestawienia"
          element={
            <RequireAuth roles={["admin", "hr", "agency"]}>
              <AgencyReportPage />
            </RequireAuth>
          }
        />
        <Route
          path="wiadomosci"
          element={
            <RequireAuth roles={["admin", "hr"]}>
              <HrMessagesPage />
            </RequireAuth>
          }
        />
        <Route
          path="konta-pracownikow"
          element={
            <RequireAuth roles={["admin", "hr"]}>
              <EmployeeAccountsPage />
            </RequireAuth>
          }
        />
        <Route path="skaner" element={<ScannerPage />} />
        <Route
          path="raporty"
          element={
            <RequireAuth roles={["admin", "hr", "manager"]}>
              <ReportsPage />
            </RequireAuth>
          }
        />
        <Route
          path="pracownicy/:id/edycja"
          element={
            <RequireAuth roles={["admin", "hr", "manager"]}>
              <EmployeeFormPage />
            </RequireAuth>
          }
        />
        <Route path="import" element={<Navigate to="/pracownicy/import" replace />} />
        <Route
          path="pracownicy/import"
          element={
            <RequireAuth roles={["admin", "hr"]}>
              <ImportPage />
            </RequireAuth>
          }
        />
        <Route
          path="szablony"
          element={
            <RequireAuth roles={["admin"]}>
              <TemplatesPage />
            </RequireAuth>
          }
        />
        <Route
          path="szablony/:id"
          element={
            <RequireAuth roles={["admin"]}>
              <TemplateEditPage />
            </RequireAuth>
          }
        />
        <Route
          path="slowniki"
          element={
            <RequireAuth roles={["admin", "hr"]}>
              <DictionariesPage />
            </RequireAuth>
          }
        />
        <Route
          path="uzytkownicy"
          element={
            <RequireAuth roles={["admin"]}>
              <UsersPage />
            </RequireAuth>
          }
        />
        <Route
          path="uzytkownicy/wylaczeni"
          element={
            <RequireAuth roles={["admin"]}>
              <UsersPage />
            </RequireAuth>
          }
        />
        <Route
          path="checklisty"
          element={
            <RequireAuth roles={["admin", "hr"]}>
              <TasksPage settingsOnly />
            </RequireAuth>
          }
        />
        <Route
          path="zadania"
          element={
            <RequireAuth roles={["admin", "hr", "manager"]}>
              <TasksPage />
            </RequireAuth>
          }
        />
        <Route
          path="szkolenia/import"
          element={
            <RequireAuth roles={["admin", "hr"]}>
              <TrainingImportPage />
            </RequireAuth>
          }
        />
        <Route
          path="szkolenia"
          element={
            <RequireAuth roles={["admin", "hr", "manager"]}>
              <TrainingsPage />
            </RequireAuth>
          }
        />
        <Route
          path="braki"
          element={
            <RequireAuth roles={["admin", "hr", "manager"]}>
              <QualityPage />
            </RequireAuth>
          }
        />
        <Route
          path="retencja"
          element={
            <RequireAuth roles={["admin"]}>
              <RetentionPage />
            </RequireAuth>
          }
        />
        <Route
          path="dokumenty-pobytowe"
          element={
            <RequireAuth roles={["admin", "hr"]}>
              <PermitsReportPage />
            </RequireAuth>
          }
        />
        <Route
          path="komunikaty"
          element={
            <RequireAuth roles={["admin", "hr"]}>
              <BroadcastsPage />
            </RequireAuth>
          }
        />
        <Route
          path="listy-odbiorcow"
          element={
            <RequireAuth roles={["admin", "hr"]}>
              <RecipientListsPage />
            </RequireAuth>
          }
        />
        <Route
          path="wzornik"
          element={
            <RequireAuth roles={["admin"]}>
              <PatternsPage />
            </RequireAuth>
          }
        />
        <Route
          path="do-zrobienia"
          element={
            <RequireAuth roles={["admin", "hr"]}>
              <WorkQueuePage />
            </RequireAuth>
          }
        />
        <Route
          path="tlumaczenia"
          element={
            <RequireAuth roles={["admin"]}>
              <TranslationsPage />
            </RequireAuth>
          }
        />
        <Route
          path="komunikaty-techniczne"
          element={
            <RequireAuth roles={["admin"]}>
              <ServiceNoticesPage />
            </RequireAuth>
          }
        />
        <Route
          path="cwiczenia"
          element={
            <RequireAuth roles={["admin", "hr", "manager", "agency", "viewer"]}>
              <ExercisesPage />
            </RequireAuth>
          }
        />
        <Route
          path="demo"
          element={
            <RequireAuth roles={["admin"]}>
              <DemoStartPage />
            </RequireAuth>
          }
        />
        <Route
          path="demo/pokazy"
          element={
            <RequireAuth roles={["admin"]}>
              <DemoShowsPage />
            </RequireAuth>
          }
        />
        <Route
          path="demo/uczestnicy"
          element={
            <RequireAuth roles={["admin"]}>
              <DemoPeoplePage />
            </RequireAuth>
          }
        />
        <Route
          path="demo/wysylki"
          element={
            <RequireAuth roles={["admin"]}>
              <DemoOutboxPage />
            </RequireAuth>
          }
        />
        <Route path="dzis" element={<HomePage />} />
        <Route
          path="dane-demo"
          element={
            <RequireAuth roles={["admin"]}>
              <DemoDataPage />
            </RequireAuth>
          }
        />
        <Route
          path="pilot"
          element={
            <RequireAuth roles={["admin"]}>
              <PilotPage />
            </RequireAuth>
          }
        />
        <Route
          path="stan-systemu"
          element={
            <RequireAuth roles={["admin"]}>
              <SystemStatusPage />
            </RequireAuth>
          }
        />
        <Route
          path="przeglad-dostepu"
          element={
            <RequireAuth roles={["admin"]}>
              <AccessReviewPage />
            </RequireAuth>
          }
        />
        <Route
          path="dziennik"
          element={
            <RequireAuth roles={["admin"]}>
              <AuditPage />
            </RequireAuth>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
    </Suspense>
  );
}
