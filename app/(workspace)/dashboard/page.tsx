import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Clock3, CircleAlert, ArrowRight, Plus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { InvoiceTable } from "@/components/invoice-table";
import { money } from "@/lib/demo-data";

const bars = [38, 55, 46, 70, 61, 86];

export default function DashboardPage() {
  return <>
    <PageHeader title="Goedemorgen 👋" description="Hier is het financiële overzicht van je onderneming." action="Nieuwe factuur" href="/invoices/new"/>
    <div className="notice"><span className="notice-icon"><CircleAlert size={18}/></span><div><b>Je bekijkt momenteel demo-gegevens</b><p>Verbind Supabase om echte ondernemings- en factuurgegevens te gebruiken.</p></div><Link href="/settings">Instellen <ArrowRight size={14}/></Link></div>
    <section className="stats-grid">
      <article className="stat-card"><div className="stat-top"><span>Inkomsten deze maand</span><span className="stat-icon green"><ArrowDownLeft size={18}/></span></div><strong>{money(12450)}</strong><small className="positive">Gefactureerd deze maand</small></article>
      <article className="stat-card"><div className="stat-top"><span>Uitgaven deze maand</span><span className="stat-icon blue"><ArrowUpRight size={18}/></span></div><strong>{money(4280)}</strong><small>Ontvangen facturen</small></article>
      <article className="stat-card"><div className="stat-top"><span>Te ontvangen</span><span className="stat-icon amber"><Clock3 size={18}/></span></div><strong>{money(3200)}</strong><small>2 openstaande facturen</small></article>
      <article className="stat-card"><div className="stat-top"><span>Te betalen</span><span className="stat-icon violet"><CircleAlert size={18}/></span></div><strong>{money(1850)}</strong><small>3 openstaande facturen</small></article>
    </section>
    <section className="dashboard-grid">
      <article className="panel chart-panel"><div className="panel-heading"><div><h2>Inkomsten & uitgaven</h2><p>Overzicht van de laatste 6 maanden</p></div><span className="select-static">Laatste 6 maanden</span></div>
        <div className="chart-legend"><span><i className="legend-income"/> Inkomsten</span><span><i className="legend-expense"/> Uitgaven</span></div>
        <div className="bar-chart">{bars.map((v,i)=><div className="bar-group" key={i}><div className="bars"><span className="bar income" style={{height:`${v}%`}}/><span className="bar expense" style={{height:`${Math.max(20,v-25)}%`}}/></div><small>{["Jul","Aug","Sep","Okt","Nov","Dec"][i]}</small></div>)}</div>
      </article>
      <article className="panel attention-panel"><div className="panel-heading"><div><h2>Actie vereist</h2><p>Facturen die je aandacht vragen</p></div></div>
        <div className="attention-item"><span className="attention-symbol amber-bg"><Clock3 size={17}/></span><div><b>2 facturen te betalen</b><small>Vervaldatum nadert</small></div><strong>{money(1250)}</strong></div>
        <div className="attention-item"><span className="attention-symbol red-bg"><CircleAlert size={17}/></span><div><b>1 factuur vervallen</b><small>Controleer de betaling</small></div><strong>{money(89.99)}</strong></div>
        <Link href="/incoming" className="text-link">Bekijk inkomende facturen <ArrowRight size={15}/></Link>
      </article>
    </section>
    <section className="panel recent-panel"><div className="panel-heading"><div><h2>Recente facturen</h2><p>De laatste activiteit binnen je onderneming</p></div><Link href="/incoming" className="text-link">Alle facturen <ArrowRight size={15}/></Link></div><InvoiceTable limit={5}/></section>
  </>;
}
