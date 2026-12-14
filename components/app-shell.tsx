import { Sidebar } from "@/components/sidebar";

export function AppShell({ children }: { children: React.ReactNode }) {
  return <div className="app-shell"><Sidebar/><main className="main-content"><div className="topbar"><div className="breadcrumb">Project Invoice <span>/</span> Werkruimte</div><div className="topbar-right"><span className="connection-dot"/> Demo-omgeving <span className="top-avatar">O</span></div></div><div className="page-content">{children}</div></main></div>;
}
