"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { etaMinutes, haversineKm } from "@/lib/plataforma";

// Rastreio do pedido (preview): lê a posição compartilhada pelo entregador
// neste aparelho. Na fundação aprovada, a posição vem do servidor por pedido.
const STORE = { lat: -3.71722, lng: -38.54306 };

export default function RastreioPage() {
  const [position, setPosition] = useState<{ lat: number; lng: number; at: string } | null>(null);

  useEffect(() => {
    const read = () => {
      try {
        const saved = window.localStorage.getItem("rachid-rastreio-motoboy");
        if (saved) setPosition(JSON.parse(saved));
      } catch { /* demonstração local */ }
    };
    read();
    const interval = window.setInterval(read, 3000);
    return () => window.clearInterval(interval);
  }, []);

  const distance = position ? haversineKm(position, STORE) : null;

  return (
    <main className="admin-screen">
      <section className="admin-content admin-platform-public">
        <span className="eyebrow">RACHID HEAD SHOP · RASTREIO</span>
        <h1>Seu pedido está a caminho</h1>
        {position && distance !== null ? (
          <article className="admin-panel">
            <h2>Motoboy a {distance.toFixed(1).replace(".", ",")} km da loja</h2>
            <p>Tempo estimado até a região da loja: cerca de {etaMinutes(distance)} min.</p>
            <p className="admin-muted">
              Última posição às {new Date(position.at).toLocaleTimeString("pt-BR")} ({position.lat.toFixed(5)}, {position.lng.toFixed(5)}).
              Atualiza sozinho enquanto o entregador compartilhar.
            </p>
            <div className="admin-health-bar" role="img" aria-label="Progresso estimado da entrega">
              <i style={{ width: `${Math.min(96, Math.max(8, 100 - distance * 8))}%` }} />
            </div>
          </article>
        ) : (
          <article className="admin-panel">
            <h2>Aguardando o motoboy sair</h2>
            <p className="admin-muted">
              Assim que o entregador compartilhar a localização, ela aparece aqui ao vivo.
              Neste preview, abra a tela do entregador no mesmo aparelho para demonstrar.
            </p>
            <Link className="button button-primary" href="/entregador">Abrir tela do entregador</Link>
          </article>
        )}
      </section>
    </main>
  );
}
