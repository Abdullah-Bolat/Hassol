import { Sidebar } from "@/components/sidebar";
import { logout } from "@/lib/auth/actions";
import type { SessionUser } from "@/lib/auth/session-user";

export function AppShell({ children, user, companyName }: { children: React.ReactNode; user: SessionUser; companyName: string }) {
  return (
    <div className="app-shell">
      <Sidebar user={user} companyName={companyName} />
      <main className="main-content">
        <div className="topbar">
          <div className="breadcrumb">Project Invoice <span>/</span> {companyName}</div>
          <div className="topbar-right">
            <span className="connection-dot live" />
            <span className="topbar-user">{user.email}</span>
            <form action={logout}>
              <button className="topbar-logout" type="submit">Afmelden</button>
            </form>
            <span className="top-avatar">{user.initial}</span>
          </div>
        </div>
        <div className="page-content">{children}</div>
      </main>
    </div>
  );
}
