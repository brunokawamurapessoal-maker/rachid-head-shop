import Link from "next/link";

// Loja por slug (fundação multi-loja em preview). A Rachid é a loja nº 1 e
// continua no domínio próprio; slug novo só abre depois do onboarding aprovado.
export default async function LojaSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (slug === "rachid-head-shop") {
    return (
      <main className="admin-screen">
        <section className="admin-content admin-platform-public">
          <span className="eyebrow">LOJA · RACHID-HEAD-SHOP</span>
          <h1>Rachid Head Shop</h1>
          <p className="admin-muted">Esta é a loja nº 1 da plataforma. O catálogo completo fica no endereço oficial da loja.</p>
          <Link className="button button-primary" href="/">Abrir a loja</Link>
        </section>
      </main>
    );
  }
  return (
    <main className="admin-screen">
      <section className="admin-content admin-platform-public">
        <span className="eyebrow">LOJA · {slug.toUpperCase()}</span>
        <h1>Loja em preparação</h1>
        <p className="admin-muted">
          Este endereço está reservado no preview da plataforma. A loja só abre depois do cadastro,
          da configuração de entrega e pagamentos e da aprovação manual.
        </p>
        <Link className="button button-outline" href="/vitrine">Ver a vitrine de lojas</Link>
      </section>
    </main>
  );
}
