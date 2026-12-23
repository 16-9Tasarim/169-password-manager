// v1.2.15: standard Wi-Fi QR text that iPhone / Android cameras understand.
export function wifiQrText(ssid: string, password: string, security: string) {
  const esc = (x: string) => x.replace(/([\\;,:"])/g, "\\$1");
  const sec = /wep/i.test(security) ? "WEP" : password ? "WPA" : "nopass";
  return `WIFI:T:${sec};S:${esc(ssid)};${password ? `P:${esc(password)};` : ""};`;
}
