import { AuthCard } from "@/components/auth/auth-card";
import { RegisterForm } from "@/components/auth/register-form";

export default function RegisterPage() {
  return (
    <AuthCard title="Account aanmaken" description="Maak een account aan voor je onderneming.">
      <RegisterForm />
    </AuthCard>
  );
}
