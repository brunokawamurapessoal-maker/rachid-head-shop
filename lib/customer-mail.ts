import { createTransport } from "nodemailer";

const defaultSmtpHost = "smtp.gmail.com";
const defaultSmtpPort = 465;

function smtpConfig() {
  const host = process.env.CUSTOMER_SMTP_HOST?.trim() || defaultSmtpHost;
  const port = Number(process.env.CUSTOMER_SMTP_PORT || defaultSmtpPort);
  const user = process.env.CUSTOMER_SMTP_USER?.trim();
  const password = process.env.CUSTOMER_SMTP_PASSWORD;

  if (!user || !password || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Configure CUSTOMER_SMTP_USER e CUSTOMER_SMTP_PASSWORD e verifique a porta SMTP.");
  }
  return { host, port, user, password };
}

export function isCustomerRecoveryEmailConfigured() {
  try {
    smtpConfig();
    return true;
  } catch {
    return false;
  }
}

export async function sendCustomerPasswordRecoveryEmail(to: string, recoveryUrl: string) {
  const config = smtpConfig();
  const transport = createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: config.port !== 465,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });

  await transport.sendMail({
    from: { name: "Rachid Head Shop", address: config.user },
    to,
    subject: "Recuperação de senha — Rachid Head Shop",
    text: [
      "Recebemos uma solicitação para redefinir a senha da sua conta.",
      "",
      "Use o link abaixo em até 15 minutos. Ele só pode ser usado uma vez:",
      recoveryUrl,
      "",
      "Se você não solicitou esta alteração, ignore este e-mail.",
    ].join("\n"),
    html: `<p>Recebemos uma solicitação para redefinir a senha da sua conta.</p><p><a href="${recoveryUrl}">Criar nova senha</a></p><p>O link expira em 15 minutos e só pode ser usado uma vez.</p><p>Se você não solicitou esta alteração, ignore este e-mail.</p>`,
  });
}
