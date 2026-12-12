import type { Metadata } from "next";
import InstalarApp from "@/app/components/InstalarApp";

export const metadata: Metadata = {
  title: "Rachid Cliente | Área do cliente",
  description: "Área do cliente Rachid: pedidos, endereço e promoções.",
  manifest: "/manifest-cliente.webmanifest",
  icons: {
    icon: [
      { url: "/api/icones/cliente?size=192", sizes: "192x192", type: "image/png" },
      { url: "/api/icones/cliente?size=512", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/api/icones/cliente?size=180", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "Cliente",
    statusBarStyle: "default",
  },
};

export default function ClienteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      {children}
      <div className="instalar-app-flutuante">
        <InstalarApp nomeApp="Rachid Cliente" />
      </div>
    </>
  );
}
