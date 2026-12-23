import { translate } from "@/i18n";

export default function TermsPage() {
  return (
    <main style={{ maxWidth: 720, margin: "40px auto", padding: 20 }}>
      <h1>Kullanım Koşulları / Terms of Service</h1>
      <p>{translate("tr", "legal.terms")}</p>
      <p>{translate("en", "legal.terms")}</p>
      <p><a href="/">169 Password Manager</a></p>
    </main>
  );
}
