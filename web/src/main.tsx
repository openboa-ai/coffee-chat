import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/app.css";
import { AppProvider, useApp } from "./lib/i18n";
import { BrewInvitePage } from "./pages/BrewInvitePage";
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { MyPage } from "./pages/MyPage";
import { OAuthConsentPage } from "./pages/OAuthConsentPage";
import { OnboardingPage } from "./pages/OnboardingPage";
import { SettingsPage } from "./pages/SettingsPage";

function Router() {
  const { route } = useApp();
  const pathname = new URL(route, window.location.origin).pathname.replace(/\/+$/, "") || "/";

  if (pathname === "/brew") return <BrewInvitePage />;
  if (pathname === "/login") return <LoginPage />;
  if (pathname === "/onboarding") return <OnboardingPage />;
  if (pathname === "/oauth/consent") return <OAuthConsentPage />;
  if (pathname === "/me/settings") return <SettingsPage />;
  if (pathname === "/me") return <MyPage />;
  return <LandingPage />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProvider>
      <Router />
    </AppProvider>
  </StrictMode>,
);
