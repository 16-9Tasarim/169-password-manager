const MAIL = "support@example.com";

export default function DeleteAccountPage() {
  return (
    <main style={{ maxWidth: 720, margin: "40px auto", padding: 20, lineHeight: 1.6 }}>
      <h1>169 Password Manager: Hesap silme</h1>
      <ol>
        <li>Uygulamada veya <a href="/">pm.example.com</a> adresinde kasanızı açın.</li>
        <li>Ayarlar içindeki «Hesaplar & Yedekleme» bölümüne girin.</li>
        <li>Ana şifrenizi yazıp «Hesabı sil» düğmesine basın ve onaylayın. Google ile giriyorsanız Google hesabınızı da onaylarsınız.</li>
      </ol>
      <p>Hesabınız, bütün kişisel kayıtlarınız, anahtarlarınız, cihaz listeniz ve işlem geçmişiniz hemen silinir ve geri getirilemez. Ofis kasasına eklediğiniz kayıtlar o ofise ait olduğu için kalır.</p>
      <p>Uygulamaya giremiyorsanız ya da davet kaydınızın da silinmesini istiyorsanız hesabınızın e-posta adresinden <a href={`mailto:${MAIL}`}>{MAIL}</a> adresine yazın. İstekler 30 gün içinde yerine getirilir.</p>
      <hr style={{ margin: "40px 0", opacity: 0.3 }} />
      <h1>169 Password Manager: Delete your account</h1>
      <ol>
        <li>Open your vault in the app or at <a href="/">pm.example.com</a>.</li>
        <li>Go to «Accounts & Backup» in Settings.</li>
        <li>Type your master password, press «Delete account» and confirm. If you sign in with Google, you also confirm your Google account.</li>
      </ol>
      <p>Your account, all your personal records, keys, device list and history are deleted at once and cannot be restored. Records you added to an office vault belong to that office and stay.</p>
      <p>If you cannot open the app, or want your invitation removed too, write to <a href={`mailto:${MAIL}`}>{MAIL}</a> from your account's e-mail address. Requests are completed within 30 days.</p>
      <p><a href="/privacy">Gizlilik / Privacy</a></p>
    </main>
  );
}
