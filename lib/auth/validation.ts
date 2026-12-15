import { z } from "zod";

const emailSchema = z
  .string()
  .trim()
  .min(1, "E-mailadres is verplicht.")
  .max(254, "E-mailadres is te lang.")
  .email("Gebruik een geldig e-mailadres.");

const passwordSchema = z
  .string()
  .min(1, "Wachtwoord is verplicht.")
  .min(8, "Wachtwoord moet minstens 8 tekens zijn.")
  .max(72, "Wachtwoord mag maximaal 72 tekens zijn.");

export const loginSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Vul je volledige naam in.")
      .max(120, "Naam mag maximaal 120 tekens zijn."),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, "Bevestig je wachtwoord."),
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: "Wachtwoorden komen niet overeen.",
    path: ["confirmPassword"],
  });

export type LoginInput = z.input<typeof loginSchema>;
export type RegisterInput = z.input<typeof registerSchema>;

export type AuthFormState = {
  formError?: string;
  fieldErrors?: Record<string, string>;
};

export function fieldErrorsFromZod(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length === 0 ? "form" : issue.path.join(".");
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}

export function mapAuthError(error: { message: string; code?: string | null }): string {
  const code = error.code ?? "";
  const message = error.message.toLowerCase();

  if (code === "invalid_credentials" || message.includes("invalid login credentials")) {
    return "E-mailadres of wachtwoord is onjuist.";
  }

  if (code === "email_not_confirmed" || message.includes("email not confirmed")) {
    return "Bevestig eerst je e-mailadres via de link in je inbox.";
  }

  if (
    code === "user_already_exists" ||
    message.includes("already registered") ||
    message.includes("already been registered")
  ) {
    return "Er bestaat al een account met dit e-mailadres.";
  }

  if (code === "weak_password" || message.includes("password should")) {
    return "Het wachtwoord voldoet niet aan de vereisten.";
  }

  if (code === "over_request_rate_limit" || message.includes("rate limit")) {
    return "Te veel pogingen. Wacht even en probeer het opnieuw.";
  }

  if (code === "signup_disabled" || message.includes("signups not allowed")) {
    return "Registratie is momenteel uitgeschakeld.";
  }

  if (message.includes("unexpected end of json") || message.includes("failed to fetch") || message.includes("fetch failed")) {
    return "De verbinding met Supabase is mislukt. Controleer de project-URL en de anon key.";
  }

  return "Er ging iets mis. Probeer het opnieuw.";
}
