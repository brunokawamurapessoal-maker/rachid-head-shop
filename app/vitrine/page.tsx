import Link from "next/link";

// Vitrine de lojas (preview): só a loja real ativa aparece como aberta.
export default function VitrinePage() {
  return (
    <main className="admin-screen">
      <section className="admin-content admin-platform-public">
        <span className="eyebrow">VITRINE DE LOJAS</span>
        <h1>Lojas da plataforma</h1>
        <article className="admin-panel">
          <h2>Rachid Head Shop</h2>
          <p className="admin-muted">Tabacaria clássica e artesanal · Fortaleza/CE · entrega por bairro com frete calculado.</p>
          <Link className="button button-primary" href="/loja/rachid-head-shop">Abrir loja</Link>
        </article>
        <p className="admin-muted">Novas lojas aparecem aqui depois do onboarding e da aprovação manual. Nenhuma loja fictícia é listada como aberta.</p>
      </section>
    </main>
  );
}
