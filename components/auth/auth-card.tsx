export function AuthCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <main className="auth-page">
      <section className="auth-card panel">
        <div className="auth-brand">
          <span className="brand-mark">PI</span>
          <span>
            <strong>Project Invoice</strong>
            <small>Factuurbeheer, eenvoudig.</small>
          </span>
        </div>
        <h1>{title}</h1>
        <p>{description}</p>
        {children}
      </section>
    </main>
  );
}
