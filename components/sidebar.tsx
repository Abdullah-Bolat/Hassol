"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Inbox, Send, Users, CloudUpload, Settings, CircleHelp, FilePlus2, LogOut } from "lucide-react";
import { logout } from "@/lib/auth/actions";
import type { SessionUser } from "@/lib/auth/session-user";

const links = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/incoming", label: "Inkomende facturen", icon: Inbox },
  { href: "/outgoing", label: "Uitgaande facturen", icon: Send },
  { href: "/customers", label: "Klanten", icon: Users },
  { href: "/uploads", label: "Uploadcentrum", icon: CloudUpload },
  { href: "/settings", label: "Instellingen", icon: Settings }
];

export function Sidebar({ user, companyName }: { user: SessionUser; companyName: string }) {
  const pathname = usePathname();

  return (
    <>
      <aside className="sidebar">
        <Link href="/dashboard" className="brand">
          <span className="brand-mark">PI</span>
          <span><strong>Project Invoice</strong><small>Factuurbeheer, eenvoudig.</small></span>
        </Link>
        <div className="nav-label">WERKRUIMTE</div>
        <nav className="nav-list">
          {links.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || (href === "/outgoing" && pathname.startsWith("/invoices")) || (href === "/customers" && pathname.startsWith("/customers"));
            return <Link key={href} href={href} className={`nav-link ${active ? "active" : ""}`}>
              <Icon size={18} strokeWidth={1.8} /> <span>{label}</span>
            </Link>;
          })}
        </nav>
        <div className="sidebar-bottom">
          <Link href="/invoices/new" className="new-invoice"><FilePlus2 size={18}/> Nieuwe factuur</Link>
          <div className="help-link"><CircleHelp size={17}/> Help & ondersteuning</div>
          <form action={logout}>
            <button className="logout-button" type="submit"><LogOut size={17}/> Afmelden</button>
          </form>
          <div className="company-chip"><span className="avatar">{companyName.charAt(0).toLocaleUpperCase("nl-BE")}</span><span><b>{companyName}</b><small>{user.fullName}</small></span></div>
        </div>
      </aside>
      <nav className="mobile-nav">
        <Link href="/dashboard"><LayoutDashboard size={19}/><span>Home</span></Link>
        <Link href="/incoming"><Inbox size={19}/><span>Inkomend</span></Link>
        <Link href="/customers"><Users size={19}/><span>Klanten</span></Link>
        <Link href="/outgoing"><Send size={19}/><span>Uitgaand</span></Link>
        <Link href="/uploads"><CloudUpload size={19}/><span>Upload</span></Link>
        <Link href="/settings"><Settings size={19}/><span>Meer</span></Link>
      </nav>
    </>
  );
}
