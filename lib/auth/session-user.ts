export type SessionUser = {
  email: string;
  fullName: string;
  initial: string;
};

export function sessionUserFromAuth(user: {
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}): SessionUser {
  const metadataName = user.user_metadata?.full_name;
  const fullName =
    typeof metadataName === "string" && metadataName.trim().length > 0
      ? metadataName.trim()
      : user.email?.trim() || "Gebruiker";
  const initial = fullName.charAt(0).toLocaleUpperCase("nl-BE") || "?";

  return {
    email: user.email?.trim() ?? "",
    fullName,
    initial,
  };
}
