import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { sessionUserFromAuth } from "@/lib/auth/session-user";
import { createClient } from "@/lib/supabase/server";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return <AppShell user={sessionUserFromAuth(user)}>{children}</AppShell>;
}
