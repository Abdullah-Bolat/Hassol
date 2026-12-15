import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";

const notices: Record<string, string> = {
  "bevestig-email": "Account aangemaakt. Bevestig je e-mailadres via de link in je inbox en meld je daarna aan.",
};

const errors: Record<string, string> = {
  bevestiging: "De bevestigingslink is ongeldig of verlopen. Vraag een nieuwe link aan of meld je aan.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const params = await searchParams;
  const notice = params.notice ? notices[params.notice] : undefined;
  const initialError = params.error ? errors[params.error] : undefined;

  return (
    <AuthCard title="Aanmelden" description="Meld je aan om je facturen te beheren.">
      <LoginForm notice={notice} initialError={initialError} />
    </AuthCard>
  );
}
