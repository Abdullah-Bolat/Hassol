import { redirect } from "next/navigation";
import { logout } from "@/lib/auth/actions";
import { AuthCard } from "@/components/auth/auth-card";
import { OnboardingForm } from "@/components/company/onboarding-form";
import { loadCompanySession } from "@/lib/company/session";

export default async function OnboardingPage() {
  const session = await loadCompanySession();
  if (session.status === "unauthenticated") redirect("/login");
  if (session.status === "ready") redirect("/dashboard");

  return (
    <AuthCard
      className="wide"
      title="Onderneming toevoegen"
      description="Vul de gegevens van je onderneming in. Daarna ga je naar het dashboard."
    >
      {session.status === "error" && (
        <p className="form-alert" role="alert">
          Je onderneming kon niet worden gecontroleerd. Probeer het opnieuw.
        </p>
      )}
      <OnboardingForm defaultEmail={session.user.email ?? ""} />
      <form action={logout} className="auth-switch">
        <button className="secondary-button" type="submit">
          Afmelden
        </button>
      </form>
    </AuthCard>
  );
}
