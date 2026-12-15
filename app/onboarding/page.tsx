import { redirect } from "next/navigation";
import { logout } from "@/lib/auth/actions";
import { AuthCard } from "@/components/auth/auth-card";
import { OnboardingForm } from "@/components/company/onboarding-form";
import { findCompanyMembership } from "@/lib/company/membership";
import { createClient } from "@/lib/supabase/server";

export default async function OnboardingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const membership = await findCompanyMembership(supabase);
  if (membership.status === "found") redirect("/dashboard");

  return (
    <AuthCard
      className="wide"
      title="Onderneming toevoegen"
      description="Vul de gegevens van je onderneming in. Daarna ga je naar het dashboard."
    >
      {membership.status === "error" && (
        <p className="form-alert" role="alert">
          Je onderneming kon niet worden gecontroleerd. Probeer het opnieuw.
        </p>
      )}
      <OnboardingForm defaultEmail={user.email ?? ""} />
      <form action={logout} className="auth-switch">
        <button className="secondary-button" type="submit">
          Afmelden
        </button>
      </form>
    </AuthCard>
  );
}
