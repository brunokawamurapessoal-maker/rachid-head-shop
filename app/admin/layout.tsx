import type { Metadata } from "next";
import InstalarApp from "@/app/components/InstalarApp";

export const metadata: Metadata = {
  title: "Rachid Admin | Administração",
  description: "Administração da Rachid Head Shop: pedidos, produtos, clientes e entregas.",
  manifest: "/manifest-admin.webmanifest",
  icons: {
    icon: [
      { url: "/api/icones/admin?size=192", sizes: "192x192", type: "image/png" },
      { url: "/api/icones/admin?size=512", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/api/icones/admin?size=180", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "Admin",
    statusBarStyle: "default",
  },
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      {children}
      <div className="instalar-app-flutuante">
        <InstalarApp nomeApp="Rachid Admin" />
      </div>
    </>
  );
}
