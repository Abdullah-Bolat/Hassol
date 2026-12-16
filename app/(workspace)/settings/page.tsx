import { CompanyLogoForm } from "@/components/company/company-logo-form";
import { CompanySettingsForm } from "@/components/company/company-settings-form";
import { PageHeader } from "@/components/page-header";
import { getCompanySettings } from "@/lib/company/settings-queries";

const notices: Record<string, string> = {
  opgeslagen: "De bedrijfsgegevens zijn opgeslagen.",
  logo: "Het logo is opgeslagen.",
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const params = await searchParams;
  const result = await getCompanySettings();
  const notice = params.notice ? notices[params.notice] : undefined;

  return (
    <>
      <PageHeader title="Instellingen" description="Beheer de gegevens en factuurstandaarden van je onderneming." />
      {notice && <p className="form-notice customer-banner">{notice}</p>}
      {result.status !== "ok" ? (
        <section className="panel">
          <div className="empty-state">
            <b>{result.status === "migration" ? "De bedrijfsinstellingen zijn nog niet beschikbaar." : "De bedrijfsgegevens konden niet worden geladen."}</b>
            <span>{result.status === "migration" ? "Voer migratie 0007 uit en vernieuw daarna deze pagina." : "Vernieuw de pagina of probeer het later opnieuw."}</span>
          </div>
        </section>
      ) : (
        <>
          <section className="panel form-panel">
            <CompanyLogoForm logoUrl={result.company.logoUrl} canEdit={result.company.canEditSensitive} />
          </section>
          <section className="panel form-panel">
            <CompanySettingsForm values={result.company.values} canEditSensitive={result.company.canEditSensitive} />
          </section>
        </>
      )}
    </>
  );
}
