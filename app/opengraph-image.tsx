import { ImageResponse } from "next/og";

export const alt = "Rachid Head Shop — Cultura, qualidade e estilo";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * Imagem de compartilhamento (WhatsApp, Instagram, etc.):
 * logomarca R em verde sálvia + nome + slogan da tabacaria.
 */
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#F5F7F1",
          fontFamily: "Georgia, serif",
        }}
      >
        <div
          style={{
            width: 220,
            height: 220,
            borderRadius: 999,
            background: "#3F5D4A",
            border: "10px solid #DCE8DA",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            position: "relative",
          }}
        >
          <span style={{ fontSize: 150, fontWeight: 700, color: "#FFFDF8" }}>R</span>
          <div
            style={{
              position: "absolute",
              right: 6,
              bottom: 6,
              width: 44,
              height: 44,
              borderRadius: 999,
              background: "#C4744E",
            }}
          />
        </div>
        <div style={{ marginTop: 36, fontSize: 84, fontWeight: 700, color: "#243128", letterSpacing: 2 }}>
          RACHID
        </div>
        <div style={{ marginTop: 4, fontSize: 34, letterSpacing: 14, color: "#5F6F63", fontFamily: "Arial, sans-serif" }}>
          HEAD SHOP
        </div>
        <div style={{ marginTop: 26, width: 180, height: 4, background: "#C4744E" }} />
        <div style={{ marginTop: 26, fontSize: 40, fontStyle: "italic", color: "#3F5D4A" }}>
          Cultura, qualidade e estilo
        </div>
      </div>
    ),
    size,
  );
}
