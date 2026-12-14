import { PageHeader } from "@/components/page-header";
import { customers } from "@/lib/demo-data";
import { Building2, Mail, MoreHorizontal } from "lucide-react";

export default function CustomersPage() {
  return <><PageHeader title="Klanten" description="Beheer de bedrijven en klanten waarmee je factureert." action="Klant toevoegen" href="#customer-form"/>
    <section className="panel"><div className="panel-heading"><div><h2>Klantenbestand</h2><p>{customers.length} klanten in demo-omgeving</p></div></div><div className="table-wrap"><table><thead><tr><th>Bedrijf</th><th>Ondernemingsnummer</th><th>E-mailadres</th><th>Gemeente</th><th></th></tr></thead><tbody>{customers.map(c=><tr key={c.id}><td><div className="customer-name"><span className="customer-icon"><Building2 size={17}/></span><b>{c.name}</b></div></td><td>{c.vat}</td><td>{c.email}</td><td>{c.city}</td><td><button className="icon-button" aria-label="Meer opties"><MoreHorizontal size={18}/></button></td></tr>)}</tbody></table></div></section>
    <section className="panel form-panel" id="customer-form"><h2>Klant toevoegen</h2><p className="muted">Formulier is voorbereid voor de volgende developmentstap.</p><div className="form-grid"><label>Bedrijfsnaam<input placeholder="Bijv. Mijn klant BV" disabled/></label><label>Ondernemingsnummer<input placeholder="BE0123.456.789" disabled/></label><label>E-mailadres<input placeholder="facturen@bedrijf.be" disabled/></label><label>Gemeente<input placeholder="Antwerpen" disabled/></label></div><button className="primary-button" disabled>Opslaan in volgende versie</button></section>
  </>;
}
