export function normalizeCnpjPixKey(value: string | undefined) {
  const key = value?.replace(/[^a-z\d]/gi, "").toUpperCase();
  return key && /^[A-Z0-9]{12}\d{2}$/.test(key) ? key : null;
}

function field(id: string, value: string) {
  const length = Buffer.byteLength(value, "utf8");
  if (length > 99) throw new Error("Campo Pix excede o tamanho permitido.");
  return `${id}${String(length).padStart(2, "0")}${value}`;
}

function cleanLabel(value: string, maxLength: number, fallback: string) {
  const label = value.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
    .trim();
  return label || fallback;
}

function crc16Ccitt(value: string) {
  let crc = 0xffff;
  for (const byte of Buffer.from(value, "utf8")) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
    }
    crc &= 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function createPixPayload({
  key,
  amountInCents,
  merchantName,
  city,
  transactionId,
}: {
  key: string;
  amountInCents: number | null;
  merchantName: string;
  city: string;
  transactionId: string;
}) {
  const amount = amountInCents === null ? "" : (() => {
    if (!Number.isSafeInteger(amountInCents) || amountInCents <= 0) {
      throw new Error("Valor Pix inválido.");
    }
    return field("54", (amountInCents / 100).toFixed(2));
  })();
  const name = cleanLabel(merchantName, 25, "RACHID HEAD SHOP");
  const merchantCity = cleanLabel(city, 15, "FORTALEZA");
  const txid = transactionId.replace(/[^a-z\d]/gi, "").toUpperCase().slice(-25) || "***";
  const merchantAccount = field("00", "br.gov.bcb.pix") + field("01", key);
  const payload = [
    field("00", "01"),
    field("01", "11"),
    field("26", merchantAccount),
    field("52", "0000"),
    field("53", "986"),
    amount,
    field("58", "BR"),
    field("59", name),
    field("60", merchantCity),
    field("62", field("05", txid)),
    "6304",
  ].join("");

  return `${payload}${crc16Ccitt(payload)}`;
}
