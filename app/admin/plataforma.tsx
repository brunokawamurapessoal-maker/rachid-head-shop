"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  FUNNEL_STAGES, ORDER_STAGES, ORIGINS, ROLES, couponDiscountCents,
  loyaltyPoints, simulateMargin, type Role,
} from "@/lib/plataforma";

type Order = {
  id: string; status: string; isTest: boolean; customerName: string; customerPhone: string;
  neighborhood: string; address: string; addressNumber: string; totalInCents: number;
  shippingInCents: number; paymentMethod: string; createdAt: string;
  items: { productName: string; quantity: number }[];
};
type Product = { id: string; name: string; priceInCents: number; costInCents: number | null; stock: number; minStock: number; active: boolean };
type Customer = { id: string; name: string; email: string; phone: string; createdAt: string };
type PlatformData = {
  capturedAt: string; revenueCents: number; deliveryFeesCents: number; customers: number;
  repeatCustomers: number; noCostCount: number;
  recommendations: { title: string; detail: string; severity: string }[];
  integrations: { id: string; label: string; connected: boolean; missing: string[] }[];
};

const money = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

const TABS = [
  ["quadro", "Pedidos"], ["entregas", "Entregas e motoboy"], ["crm", "Conversas e CRM"],
  ["crescimento", "Campanhas e fidelidade"], ["precos", "Preços e simulador"],
  ["equipe", "Equipe e papéis"], ["loja", "Minha loja e vitrine"],
  ["integracoes", "Integrações e mensalidade"], ["relatorios", "Relatórios e atividade"],
] as const;
type Tab = (typeof TABS)[number][0];

function useLocal<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(key);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hidratação da simulação local após montar
      if (saved) setValue(JSON.parse(saved) as T);
    } catch { /* simulação local indisponível */ }
  }, [key]);
  const update = (next: T | ((current: T) => T)) => {
    setValue((current) => {
      const resolved = typeof next === "function" ? (next as (c: T) => T)(current) : next;
      try { window.localStorage.setItem(key, JSON.stringify(resolved)); } catch { /* idem */ }
      return resolved;
    });
  };
  return [value, update] as const;
}

export default function PlataformaAdmin({ orders, products, customers, updateOrderStatus }: {
  orders: Order[]; products: Product[]; customers: Customer[];
  updateOrderStatus: (order: { id: string }, status: string) => Promise<void>;
}) {
  const [tab, setTab] = useState<Tab>("quadro");
  const [data, setData] = useState<PlatformData | null>(null);
  const [error, setError] = useState("");
  const [activity, setActivity] = useLocal<{ at: string; text: string }[]>("rachid-plataforma-atividade", []);
  const [assignments, setAssignments] = useLocal<Record<string, string>>("rachid-plataforma-motoboy", {});
  const [funnel, setFunnel] = useLocal<Record<string, string>>("rachid-plataforma-funil", {});
  const [team, setTeam] = useLocal<{ name: string; role: Role }[]>("rachid-plataforma-equipe", [
    { name: "Bruno (proprietário)", role: "proprietario" },
  ]);
  const [coupon, setCoupon] = useState({ code: "VOLTA10", percent: 10, max: 20 });
  const [sim, setSim] = useState({ price: 100, cost: 50, fee: 5, tax: 5, delivery: 8, volume: 100 });
  const [invite, setInvite] = useState("");
  const [role, setRole] = useState<Role>("motoboy");

  const log = (text: string) =>
    setActivity((current) => [{ at: new Date().toISOString(), text }, ...current].slice(0, 60));

  useEffect(() => {
    fetch("/api/admin/plataforma", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.erro || "Falha ao ler a plataforma.");
        setData(payload);
      })
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Falha ao ler a plataforma."));
  }, []);

  const realOrders = useMemo(() => orders.filter((order) => !order.isTest), [orders]);
  const simulation = simulateMargin({
    priceCents: sim.price * 100, costCents: sim.cost * 100, feePercent: sim.fee,
    taxPercent: sim.tax, deliveryFeeCents: sim.delivery * 100, volume: sim.volume,
  });

  const downloadCsv = (name: string, rows: string[][]) => {
    const csv = "\uFEFF" + rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = name; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    log(`Relatório ${name} exportado.`);
  };

  const makeInvite = (inviteRole: Role) => {
    const token = Math.random().toString(36).slice(2, 10);
    const path = inviteRole === "motoboy" ? "/entregador" : "/admin";
    setInvite(`${window.location.origin}${path}?convite=${token}&papel=${inviteRole}`);
    log(`Convite de ${inviteRole} gerado (simulação, expira ao aprovar a fundação).`);
  };

  return (
    <section className="admin-section admin-platform">
      <div className="admin-alert">
        <strong>Preview do sistema geral.</strong> Pedidos, produtos, clientes, receita e recomendações são dados reais da Rachid.
        Equipe, cupom, campanha, fidelidade, mensalidade, atribuição de motoboy e funil são <strong>simulação neste aparelho</strong>,
        até a migração multi-loja ser aprovada. Integração sem credencial fica desligada, sem fingir conexão.
      </div>
      {error ? <div className="admin-alert admin-alert-error">{error}</div> : null}

      <div className="admin-metric-grid">
        <article className="admin-metric-card"><span>Receita sem frete</span><strong>{data ? money(data.revenueCents) : "…"}</strong><small>Pedidos reais, sem cancelados</small></article>
        <article className="admin-metric-card"><span>Fretes cobrados</span><strong>{data ? money(data.deliveryFeesCents) : "…"}</strong><small>Base para acerto com motoboy</small></article>
        <article className="admin-metric-card"><span>Clientes / recompra</span><strong>{data ? `${data.customers} / ${data.repeatCustomers}` : "…"}</strong><small>Base real de clientes</small></article>
        <article className="admin-metric-card"><span>Loja ativa</span><strong>rachid-head-shop</strong><small>Slug da loja nº 1 · vitrine em /vitrine</small></article>
      </div>

      {data ? (
        <section className="admin-panel admin-platform-recs">
          <div className="admin-panel-heading"><div><h2>Inteligência da loja</h2><p>Recomendações por regra sobre dados reais, sem promessa de IA mágica.</p></div></div>
          <ul className="admin-health-records">
            {data.recommendations.map((rec) => (
              <li key={rec.title}><span><strong>{rec.title}</strong><br /><small>{rec.detail}</small></span><strong>{rec.severity}</strong></li>
            ))}
          </ul>
        </section>
      ) : null}

      <nav className="admin-platform-tabs" aria-label="Módulos da plataforma">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>

      {tab === "quadro" ? (
        <div className="admin-platform-board">
          {ORDER_STAGES.map(([status, label]) => (
            <section key={status} className="admin-platform-column">
              <h3>{label} <small>{realOrders.filter((order) => order.status === status).length}</small></h3>
              {realOrders.filter((order) => order.status === status).slice(0, 12).map((order) => (
                <article key={order.id} className="admin-platform-card">
                  <strong>{order.customerName}</strong>
                  <small>{order.items.map((item) => `${item.quantity}× ${item.productName}`).join(", ")}</small>
                  <small>{order.neighborhood} · {money(order.totalInCents)} · {order.paymentMethod}</small>
                  <label>Origem
                    <select defaultValue="Loja online" onChange={(event) => log(`Origem do pedido de ${order.customerName}: ${event.target.value} (simulação).`)}>
                      {ORIGINS.map((origin) => <option key={origin}>{origin}</option>)}
                    </select>
                  </label>
                  <label>Mover etapa
                    <select value={order.status} onChange={(event) => { void updateOrderStatus(order, event.target.value); log(`Pedido de ${order.customerName} movido para ${event.target.value}.`); }}>
                      {ORDER_STAGES.map(([value, stageLabel]) => <option key={value} value={value}>{stageLabel}</option>)}
                    </select>
                  </label>
                </article>
              ))}
            </section>
          ))}
        </div>
      ) : null}

      {tab === "entregas" ? (
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h2>Entregas e motoboy</h2><p>Atribua pedidos prontos, convide o entregador e acompanhe o rastreio ao vivo.</p></div></div>
          <div className="admin-platform-actions">
            <button type="button" className="button button-primary" onClick={() => makeInvite("motoboy")}>Gerar convite do motoboy</button>
            <a className="button button-outline" href="/entregador" target="_blank" rel="noreferrer">Abrir tela do entregador</a>
            <a className="button button-outline" href="/rastreio" target="_blank" rel="noreferrer">Abrir rastreio do cliente</a>
          </div>
          {invite ? <p className="admin-muted">Link de convite (simulação): <code>{invite}</code></p> : null}
          <ul className="admin-health-records">
            {realOrders.filter((order) => ["confirmado", "em_preparacao", "enviado"].includes(order.status)).slice(0, 15).map((order) => (
              <li key={order.id}>
                <span><strong>{order.customerName}</strong><br /><small>{order.address}, {order.addressNumber} · {order.neighborhood} · frete {money(order.shippingInCents)} · receber {money(order.totalInCents)}</small></span>
                <select value={assignments[order.id] ?? ""} onChange={(event) => { setAssignments((current) => ({ ...current, [order.id]: event.target.value })); log(`Entrega de ${order.customerName} atribuída a ${event.target.value || "ninguém"} (simulação).`); }}>
                  <option value="">Sem motoboy</option>
                  {team.filter((member) => member.role === "motoboy").map((member) => <option key={member.name} value={member.name}>{member.name}</option>)}
                  <option value="Motoboy convidado">Motoboy convidado</option>
                </select>
              </li>
            ))}
          </ul>
          <p className="admin-muted">Rastreio ao vivo neste preview: o entregador compartilha a localização na tela dele e o cliente acompanha na tela de rastreio do mesmo aparelho (demonstração). Na fundação aprovada, a posição vai pelo servidor, por pedido, com consentimento.</p>
        </section>
      ) : null}

      {tab === "crm" ? (
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h2>Conversas e CRM</h2><p>Contato unificado e funil simples. Caixa de atendimento e agente de IA entram nas fases seguintes, com WhatsApp oficial.</p></div></div>
          <div className="admin-platform-board admin-platform-funnel">
            {FUNNEL_STAGES.map((stage) => (
              <section key={stage} className="admin-platform-column">
                <h3>{stage}</h3>
                {customers.filter((customer) => (funnel[customer.id] ?? "Novo contato") === stage).slice(0, 10).map((customer) => (
                  <article key={customer.id} className="admin-platform-card">
                    <strong>{customer.name}</strong>
                    <small>{customer.email}</small>
                    <label>Etapa
                      <select value={funnel[customer.id] ?? "Novo contato"} onChange={(event) => { setFunnel((current) => ({ ...current, [customer.id]: event.target.value })); log(`${customer.name} movido no funil para ${event.target.value} (simulação).`); }}>
                        {FUNNEL_STAGES.map((option) => <option key={option}>{option}</option>)}
                      </select>
                    </label>
                    <a className="text-button" href={`https://wa.me/${customer.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>
                  </article>
                ))}
              </section>
            ))}
          </div>
          <p className="admin-muted">Clientes reais da base; etapa do funil é simulação local. Origem, classificação, etiquetas, consentimento e conversa registrada entram no modelo da fundação.</p>
        </section>
      ) : null}

      {tab === "crescimento" ? (
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h2>Campanhas, cupons e fidelidade</h2><p>Simulação clicável; envio oficial depende de WhatsApp oficial e opt-in.</p></div></div>
          <div className="admin-form-grid">
            <label>Código do cupom<input value={coupon.code} onChange={(event) => setCoupon({ ...coupon, code: event.target.value.toUpperCase() })} /></label>
            <label>Desconto %<input type="number" value={coupon.percent} onChange={(event) => setCoupon({ ...coupon, percent: Number(event.target.value) })} /></label>
            <label>Teto do desconto R$<input type="number" value={coupon.max} onChange={(event) => setCoupon({ ...coupon, max: Number(event.target.value) })} /></label>
          </div>
          <p>Num pedido de {money(15000)}, o cupom {coupon.code || "—"} desconta <strong>{money(couponDiscountCents(15000, coupon.percent, coupon.max * 100))}</strong> e gera <strong>{loyaltyPoints(15000)} pontos</strong> de fidelidade (1 ponto a cada R$ 10).</p>
          <div className="admin-platform-actions">
            <button type="button" className="button button-outline" onClick={() => log(`Campanha ${coupon.code} preparada para ${customers.length} cliente(s) (simulação, nada enviado).`)}>Preparar campanha de retorno</button>
          </div>
          <p className="admin-muted">Nada é enviado daqui. Campanha real exige template aprovado, opt-in, teto de frequência e descadastro.</p>
        </section>
      ) : null}

      {tab === "precos" ? (
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h2>Preços, margens e simulador</h2><p>Simulação marcada como simulação; margem real só com custo cadastrado.</p></div></div>
          <div className="admin-form-grid">
            {([["price", "Preço R$"], ["cost", "Custo R$"], ["fee", "Taxa %"], ["tax", "Imposto %"], ["delivery", "Entrega R$"], ["volume", "Vendas/mês"]] as const).map(([key, label]) => (
              <label key={key}>{label}<input type="number" value={sim[key]} onChange={(event) => setSim({ ...sim, [key]: Number(event.target.value) })} /></label>
            ))}
          </div>
          <ul className="admin-health-records">
            <li><span>Taxas + impostos por venda</span><strong>{money(simulation.feesCents)}</strong></li>
            <li><span>Lucro por venda</span><strong>{money(simulation.unitProfitCents)} ({simulation.marginPercent.toFixed(1).replace(".", ",")}%)</strong></li>
            <li><span>Lucro no volume simulado</span><strong>{money(simulation.monthlyProfitCents)}/mês</strong></li>
            <li><span>Preço para margem de 30%</span><strong>{money(simulation.suggestedPriceCents(30))}</strong></li>
          </ul>
          <p className="admin-muted">{products.filter((product) => product.active && !product.costInCents).length} produto(s) ativo(s) sem custo: a margem deles não é afirmada.</p>
        </section>
      ) : null}

      {tab === "equipe" ? (
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h2>Equipe e papéis</h2><p>Proprietário, Gerente, Operador e Motoboy. Hoje o admin ainda entra por senha única; conta por pessoa entra na fundação.</p></div></div>
          <ul className="admin-health-records">
            {team.map((member) => (
              <li key={member.name}><span>{member.name}</span><strong>{ROLES.find((entry) => entry.id === member.role)?.label}</strong></li>
            ))}
          </ul>
          <div className="admin-platform-actions">
            <select value={role} onChange={(event) => setRole(event.target.value as Role)}>
              {ROLES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}: {entry.modules.join(", ")}</option>)}
            </select>
            <button type="button" className="button button-primary" onClick={() => { makeInvite(role); setTeam((current) => [...current, { name: `Convidado ${current.length}`, role }]); }}>Convidar por link</button>
          </div>
          {invite ? <p className="admin-muted">Convite (simulação): <code>{invite}</code></p> : null}
        </section>
      ) : null}

      {tab === "loja" ? (
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h2>Minha loja, vitrine e onboarding</h2><p>A Rachid é a loja nº 1; a segunda loja entra por slug, isolada.</p></div></div>
          <ul className="admin-health-records">
            <li><span>Loja pública por slug</span><Link href="/loja/rachid-head-shop">/loja/rachid-head-shop</Link></li>
            <li><span>Vitrine de lojas</span><Link href="/vitrine">/vitrine</Link></li>
            <li><span>Onboarding de nova loja</span><strong>Cadastro → dados → entrega → pagamentos → aprovação manual</strong></li>
            <li><span>Horários, retirada e verificação de idade</span><strong>Configuração na fundação (simulação)</strong></li>
          </ul>
        </section>
      ) : null}

      {tab === "integracoes" ? (
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h2>Integrações, API e mensalidade</h2><p>Estado real lido do servidor: sem credencial, desligado.</p></div></div>
          <ul className="admin-health-records">
            {(data?.integrations ?? []).map((integration) => (
              <li key={integration.id}>
                <span>{integration.label}{integration.connected ? "" : <><br /><small>Falta: {integration.missing.join(", ")} nas variáveis do servidor.</small></>}</span>
                <strong>{integration.connected ? "Conectado" : "Desligado"}</strong>
              </li>
            ))}
            <li><span>Mensalidade da plataforma</span><strong>Simulação: plano por módulo, fatura e suspensão com carência na fundação</strong></li>
            <li><span>Pagamento na entrega e Pix manual</span><strong>Funcionando hoje</strong></li>
          </ul>
        </section>
      ) : null}

      {tab === "relatorios" ? (
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h2>Relatórios e atividade</h2><p>Exportação dos dados reais já carregados e registro local das ações deste preview.</p></div></div>
          <div className="admin-platform-actions">
            <button type="button" className="button button-outline" onClick={() => downloadCsv("pedidos-rachid.csv", [["Cliente", "Status", "Bairro", "Total", "Pagamento", "Data"], ...realOrders.map((order) => [order.customerName, order.status, order.neighborhood, money(order.totalInCents), order.paymentMethod, order.createdAt])])}>Pedidos CSV</button>
            <button type="button" className="button button-outline" onClick={() => downloadCsv("produtos-rachid.csv", [["Produto", "Preço", "Custo", "Estoque", "Mínimo"], ...products.map((product) => [product.name, money(product.priceInCents), product.costInCents ? money(product.costInCents) : "sem custo", String(product.stock), String(product.minStock)])])}>Produtos CSV</button>
            <button type="button" className="button button-outline" onClick={() => downloadCsv("clientes-rachid.csv", [["Nome", "E-mail", "Telefone", "Cadastro"], ...customers.map((customer) => [customer.name, customer.email, customer.phone, customer.createdAt])])}>Clientes CSV</button>
          </div>
          <ul className="admin-health-records">
            {activity.length ? activity.map((entry, index) => (
              <li key={`${entry.at}-${index}`}><span>{entry.text}</span><small>{new Date(entry.at).toLocaleString("pt-BR")}</small></li>
            )) : <li><span>Nenhuma ação registrada neste preview ainda.</span></li>}
          </ul>
          <p className="admin-muted">Auditoria por usuário entra com as contas da fundação; aqui o registro é local e rotulado.</p>
        </section>
      ) : null}
    </section>
  );
}
