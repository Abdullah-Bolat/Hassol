import { PageHeader } from "@/components/page-header";
import { Building2, Network, ShieldCheck, UserRound } from "lucide-react";

const sections = [
  { icon: Building2, title: "Bedrijfsgegevens", desc: "Bedrijfsnaam, ondernemingsnummer, adres en logo." },
  { icon: Network, title: "Peppol-verbinding", desc: "Registratie, participant-ID en verbindingsstatus." },
  { icon: UserRound, title: "Gebruikers en toegang", desc: "Beheer wie toegang heeft tot je onderneming." },
  { icon: ShieldCheck, title: "Beveiliging", desc: "Accountbeveiliging en privacy-instellingen." }
];

export default function SettingsPage() {
  return <><PageHeader title="Instellingen" description="Beheer je onderneming en applicatievoorkeuren."/><div className="settings-list">{sections.map(({icon:Icon,title,desc})=><article className="panel settings-card" key={title}><span className="settings-icon"><Icon size={20}/></span><div><h2>{title}</h2><p>{desc}</p></div><span className="coming-soon">Binnenkort</span></article>)}</div><div className="settings-footnote">Project Invoice · Developmentversie 0.1.0 · Demo-omgeving</div></>;
}
