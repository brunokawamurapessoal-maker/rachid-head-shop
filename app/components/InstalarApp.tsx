"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

type EventoInstalacao = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function jaInstalado() {
  if (typeof window === "undefined") return false;
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = (window.navigator as { standalone?: boolean }).standalone === true;
  return standalone || iosStandalone;
}

function ehIOS() {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/**
 * Botão discreto "Instalar aplicativo".
 * Android/Chrome: usa o beforeinstallprompt nativo.
 * iPhone/iPad (Safari): mostra a instrução Compartilhar → Adicionar à Tela de Início.
 * Some quando o app já está instalado (standalone).
 */
export default function InstalarApp({ nomeApp }: { nomeApp: string }) {
  const [evento, setEvento] = useState<EventoInstalacao | null>(null);
  const [mostrarInstrucaoIOS, setMostrarInstrucaoIOS] = useState(false);
  const [oculto, setOculto] = useState(false);
  const montado = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    if (jaInstalado()) return;
    const aoPoderInstalar = (e: Event) => {
      e.preventDefault();
      setEvento(e as EventoInstalacao);
    };
    const aoInstalar = () => setOculto(true);
    window.addEventListener("beforeinstallprompt", aoPoderInstalar);
    window.addEventListener("appinstalled", aoInstalar);
    return () => {
      window.removeEventListener("beforeinstallprompt", aoPoderInstalar);
      window.removeEventListener("appinstalled", aoInstalar);
    };
  }, []);

  if (!montado || oculto || jaInstalado()) return null;
  if (!evento && !ehIOS()) return null;

  async function instalar() {
    if (evento) {
      await evento.prompt();
      const escolha = await evento.userChoice;
      if (escolha.outcome === "accepted") setOculto(true);
      setEvento(null);
      return;
    }
    setMostrarInstrucaoIOS((v) => !v);
  }

  return (
    <span className="instalar-app">
      <button type="button" className="button button-outline instalar-app-botao" onClick={instalar}>
        Instalar aplicativo
      </button>
      {mostrarInstrucaoIOS ? (
        <span className="instalar-app-instrucao" role="note">
          No iPhone: toque em <strong>Compartilhar</strong> e depois em{" "}
          <strong>Adicionar à Tela de Início</strong> para instalar o {nomeApp}.
        </span>
      ) : null}
    </span>
  );
}

export function RegistrarServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Sem service worker o site continua funcionando normalmente.
    });
  }, []);
  return null;
}
