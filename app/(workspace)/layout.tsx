import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { loadCompanySession } from "@/lib/company/session";
import { sessionUserFromAuth } from "@/lib/auth/session-user";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const session = await loadCompanySession();
  if (session.status === "unauthenticated") redirect("/login");
  if (session.status !== "ready") redirect("/onboarding");

  return <AppShell user={sessionUserFromAuth(session.user)} companyName={session.companyName}>{children}</AppShell>;
}
