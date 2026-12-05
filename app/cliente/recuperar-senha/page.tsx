"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";

async function requestJson(body: object) {
  const response = await fetch("/api/cliente/recuperar-senha", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.erro || "Não foi possível concluir a solicitação.");
  return data;
}

export default function RecoverCustomerPasswordPage() {
  const [stage, setStage] = useState<"identity" | "link" | "complete">("identity");
  const [email, setEmail] = useState("");
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    let supabase;
    try {
      supabase = getSupabaseBrowserClient();
    } catch (clientError) {
      setError(clientError instanceof Error ? clientError.message : "A recuperação não está configurada.");
      return () => { active = false; };
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session && active) {
        setEmail(session.user.email ?? "");
        setRecoveryReady(true);
        setStage("link");
      }
    });

    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (fragment.get("type") === "recovery") {
      void supabase.auth.getSession().then(({ data, error: sessionError }) => {
        if (sessionError) {
          setError("O link de recuperação é inválido ou expirou.");
          return;
        }
        if (active && data.session) {
          setEmail(data.session.user.email ?? "");
          setRecoveryReady(true);
          setStage("link");
        } else if (active) {
          setError("O link de recuperação é inválido ou expirou.");
        }
      });
    }

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function submitIdentity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const formData = new FormData(event.currentTarget);
    const submittedEmail = String(formData.get("email") ?? "").trim().toLowerCase();
    try {
      const data = await requestJson({
        action: "request",
        email: submittedEmail,
        cpf: formData.get("cpf"),
      });
      setEmail(submittedEmail);
      setNotice(data.mensagem);
      setRecoveryReady(false);
      setStage("link");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Não foi possível enviar o código.");
    } finally {
      setBusy(false);
    }
  }

  async function submitNewPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const formData = new FormData(event.currentTarget);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: updateError } = await supabase.auth.updateUser({
        password: String(formData.get("password") ?? ""),
      });
      if (updateError) throw updateError;
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session) {
        throw sessionError ?? new Error("A sessão de recuperação expirou. Solicite um novo link.");
      }
      const data = await requestJson({
        action: "complete",
        accessToken: sessionData.session.access_token,
      });
      await supabase.auth.signOut();
      window.history.replaceState(null, "", window.location.pathname);
      setNotice(data.mensagem);
      setStage("complete");
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "Não foi possível redefinir a senha.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="customer-screen">
      <section className="customer-auth-card">
        <Link className="admin-back-link" href="/cliente">← Voltar à área do cliente</Link>
        <div className="admin-brand-mark">R</div>
        <span className="eyebrow">RACHID HEAD SHOP</span>
        <h1>Recuperar senha</h1>
        <p className="customer-intro">Para proteger sua conta, confirme o CPF cadastrado. Enviaremos um link seguro ao e-mail associado.</p>

        {stage === "identity" ? (
          <form className="customer-form customer-recovery-form" onSubmit={submitIdentity}>
            <label>E-mail cadastrado<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
            <label>CPF cadastrado<input name="cpf" inputMode="numeric" autoComplete="off" required minLength={11} maxLength={14} placeholder="000.000.000-00" /></label>
            {error ? <p className="admin-alert admin-alert-error">{error}</p> : null}
            <button className="button button-primary" disabled={busy}>{busy ? "Enviando..." : "Enviar link de recuperação"}</button>
          </form>
        ) : null}

        {stage === "link" ? (
          recoveryReady ? (
            <form className="customer-form customer-recovery-form" onSubmit={submitNewPassword}>
              <p className="customer-intro">Defina uma nova senha para <strong>{email}</strong>.</p>
              <label>Nova senha<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={256} /><small>Use ao menos 12 caracteres.</small></label>
              {error ? <p className="admin-alert admin-alert-error">{error}</p> : null}
              <button className="button button-primary" disabled={busy}>{busy ? "Salvando..." : "Redefinir senha"}</button>
            </form>
          ) : (
            <div className="customer-recovery-complete">
              {notice ? <p className="admin-alert admin-alert-success">{notice}</p> : null}
              <p className="customer-intro">Se os dados corresponderem a uma conta, enviaremos um link de recuperação para <strong>{email}</strong>. Abra o link no e-mail para definir uma nova senha.</p>
              {error ? <p className="admin-alert admin-alert-error">{error}</p> : null}
              <button className="text-button customer-resend-button" type="button" onClick={() => { setStage("identity"); setNotice(""); setError(""); }}>Solicitar outro link</button>
            </div>
          )
        ) : null}

        {stage === "complete" ? (
          <div className="customer-recovery-complete">
            <p className="admin-alert admin-alert-success">{notice}</p>
            <Link className="button button-primary" href="/cliente">Ir para entrar</Link>
          </div>
        ) : null}
      </section>
    </main>
  );
}
