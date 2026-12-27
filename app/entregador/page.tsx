"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

// Tela do entregador (preview): compartilha a localização do aparelho.
// Demonstração no mesmo aparelho via localStorage; na fundação aprovada a
// posição vai pelo servidor, por pedido, com consentimento do entregador.
export default function EntregadorPage() {
  const [sharing, setSharing] = useState(false);
  const [position, setPosition] = useState<{ lat: number; lng: number; at: string } | null>(null);
  const [error, setError] = useState("");
  const [delivered, setDelivered] = useState(false);
  const watchRef = useRef<number | null>(null);

  const stop = () => {
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null;
    setSharing(false);
  };

  const start = () => {
    setError("");
    if (!("geolocation" in navigator)) {
      setError("Este aparelho não oferece localização para o navegador.");
      return;
    }
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude, at: new Date().toISOString() };
        setPosition(next);
        try { window.localStorage.setItem("rachid-rastreio-motoboy", JSON.stringify(next)); } catch { /* demonstração local */ }
      },
      () => setError("Localização não autorizada. Ative a permissão para compartilhar o rastreio."),
      { enableHighAccuracy: true, maximumAge: 5000 },
    );
    setSharing(true);
  };

  useEffect(() => stop, []);

  return (
    <main className="admin-screen">
      <section className="admin-content admin-platform-public">
        <span className="eyebrow">RACHID HEAD SHOP · ENTREGADOR</span>
        <h1>Suas entregas</h1>
        <p className="admin-muted">
          Preview da tela do motoboy. Ao sair para a entrega, compartilhe sua localização para a loja e o
          cliente acompanharem. Você pode parar quando quiser.
        </p>
        <article className="admin-panel">
          <h2>Entrega atribuída (demonstração)</h2>
          <p>Cliente da loja · bairro da entrega · receber no ato conforme o pedido atribuído no painel.</p>
          {position ? (
            <p>Localização compartilhada às {new Date(position.at).toLocaleTimeString("pt-BR")} ({position.lat.toFixed(5)}, {position.lng.toFixed(5)}).</p>
          ) : <p className="admin-muted">Localização ainda não compartilhada.</p>}
          {error ? <div className="admin-alert admin-alert-error">{error}</div> : null}
          <div className="admin-platform-actions">
            {sharing
              ? <button type="button" className="button button-outline" onClick={stop}>Parar de compartilhar</button>
              : <button type="button" className="button button-primary" onClick={start}>Sair para entrega e compartilhar localização</button>}
            <button type="button" className="button button-outline" onClick={() => { setDelivered(true); stop(); }}>
              {delivered ? "Entrega marcada como entregue" : "Marcar como entregue"}
            </button>
            <Link className="button button-quiet" href="/rastreio">Ver como o cliente vê</Link>
          </div>
        </article>
      </section>
    </main>
  );
}
