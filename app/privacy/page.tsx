const MAIL = "support@example.com";

type Part = [title: string, lines: string[]];

const TR: Part[] = [
  ["Kısaca", ["169 Password Manager'ı 16:9 Studio geliştirir. Şifreleriniz ve kayıtlarınız cihazınızdan çıkmadan önce şifrelenir. Ana şifreniz bize hiç gelmez. E-posta ile sıfırlama açıkken kurtarma anahtarınızın bir kopyası sunucumuzda durur; ayrıntısı «E-posta ile sıfırlama» bölümündedir. Reklam yoktur, takip yoktur, verileriniz satılmaz."]],
  ["Sakladığımız bilgiler", [
    "E-posta adresiniz, kasada görünen adınız ve isterseniz eklediğiniz ikinci e-posta: hesabınızı tanımak için.",
    "Kayıtlarınız (şifre, kart, kimlik, not, Wi-Fi): yalnızca şifreli haliyle.",
    "Giriş yaptığınız cihazların adı, tarayıcısı, sistemi, bağlantı türü, ilk ve son görülme zamanı: hangi cihazların açık olduğunu görebilmeniz için.",
    "Yapılan işlemin türü ve zamanı (örneğin «kayıt eklendi»): güvenlik geçmişiniz için.",
    "Davetle katıldıysanız davet kaydınız.",
    "Beta için başvurduysanız (hesabınız olmasa da) yazdığınız ad, e-posta ve kısa not: yalnızca yöneticiler görür; başvuru onaylanınca ya da reddedilince silinir.",
  ]],
  ["E-posta ile sıfırlama", ["Ana şifrenizi unutursanız kasanızı e-postanızla yeniden açabilmeniz için kurtarma anahtarınızın bir kopyası sunucumuzda saklanır. Bu kopya kasayı ana şifre olmadan açabilir; e-posta hesabınızı ele geçiren biri de bu yolu kullanabilir. Bu yüzden e-posta hesabınızı iki adımlı doğrulamayla koruyun. Özelliği Ayarlar → Güvenlik bölümünden kapatırsanız kopya silinir; o zaman ana şifrenizi ve kurtarma kodunuzu kaybederseniz kişisel kayıtlarınızı geri getiremeyiz. Gizli Anahtar kullanan hesaplarda bu kopya tutulmaz."]],
  ["Kullandığımız hizmetler", [
    "Google Firebase: giriş ve şifreli yedek burada tutulur.",
    "Site simgeleri: kayıtlı sitelerin yalnızca alan adı Google'ın simge hizmetine sorulur.",
    "Sızıntı taraması: siz başlatırsanız şifrenin tek yönlü özetinin yalnızca ilk 5 karakteri Have I Been Pwned'e gider; şifrenin kendisi gitmez.",
    "Adres önerisi: kimlik kaydında adres ararsanız yazdığınız metin OpenStreetMap ve Photon arama hizmetlerine gider.",
    "Kitap kapağı: Kitaplar bölümünde kapak aranırken yalnızca kitabın adı ve yazarı Open Library'ye (Internet Archive) gider; bulunan görsel kasanızda şifreli saklanır. Kapağı kendiniz yüklerseniz hiçbir şey gönderilmez.",
    "Google Takvim: yalnızca siz bağlarsanız, hatırlatma eklemek ve göstermek için kullanılır.",
  ]],
  ["Otomatik doldurma", ["Telefonda otomatik doldurmayı açarsanız uygulama, giriş alanlarını tanımak için ekrandaki form bilgisini cihazınızda okur. Bu bilgi bize gönderilmez. Kaydetmeyi onayladığınız şifre, diğer kayıtlar gibi şifrelenir."]],
  ["Parmak izi ve yüz tanıma", ["Bu denetimi telefonunuz yapar. Parmak izinizi veya yüzünüzü görmeyiz ve saklamayız."]],
  ["Paylaşım", ["Kayıtlarınızı yalnızca sizin seçtiğiniz kişiler görebilir. Ofis kasasına eklenen kayıtlar o ofisin yetkili üyelerine açıktır."]],
  ["Saklama ve silme", ["Bilgileriniz hesabınız açık kaldığı sürece saklanır. Hesabınızı uygulamadan silebilirsiniz; adımlar «Hesap silme» sayfasındadır."]],
  ["Çocuklar", ["Uygulama 13 yaşından küçükler için değildir."]],
];

const EN: Part[] = [
  ["In short", ["169 Password Manager is made by 16:9 Studio. Your passwords and records are encrypted before they leave your device. Your master password never reaches us. While e-mail reset is on, a copy of your recovery key is kept on our server; see «E-mail reset». There are no ads and no tracking, and your data is never sold."]],
  ["What we store", [
    "Your e-mail address, your display name and an optional second e-mail: to recognise your account.",
    "Your records (passwords, cards, identities, notes, Wi-Fi): only in encrypted form.",
    "The name, browser, system, connection type and first and last seen time of devices you sign in on: so you can see which devices are open.",
    "The type and time of actions (for example «record added»): for your security history.",
    "Your invitation, if you joined with one.",
    "If you applied for the beta (even without an account), the name, e-mail and short note you typed: seen only by the admins and deleted once the request is approved or rejected.",
  ]],
  ["E-mail reset", ["So that you can open your vault again by e-mail if you forget your master password, a copy of your recovery key is kept on our server. This copy can open the vault without the master password, and someone who takes over your e-mail account could use the same route, so protect your e-mail with two-step verification. If you turn the feature off under Settings → Security, the copy is deleted; if you then lose both your master password and your recovery code, we cannot restore your personal records. No such copy is kept for accounts that use a Secret Key."]],
  ["Services we use", [
    "Google Firebase: sign-in and the encrypted backup are kept there.",
    "Site icons: only the domain name of saved sites is sent to Google's icon service.",
    "Breach scan: if you start it, only the first 5 characters of a one-way hash of the password go to Have I Been Pwned, never the password itself.",
    "Address suggestions: if you search for an address in an identity record, the text you type goes to the OpenStreetMap and Photon search services.",
    "Book covers: when the Books section looks for a cover, only the book's title and author go to Open Library (Internet Archive); the picture found is stored encrypted in your vault. If you upload your own cover, nothing is sent.",
    "Google Calendar: used only if you connect it, to add and show reminders.",
  ]],
  ["Autofill", ["If you turn on autofill on your phone, the app reads the form on screen on your device to recognise sign-in fields. This is not sent to us. A password you agree to save is encrypted like every other record."]],
  ["Fingerprint and face unlock", ["Your phone does this check. We never see or store your fingerprint or face."]],
  ["Sharing", ["Only people you choose can see your records. Records added to an office vault are open to that office's authorised members."]],
  ["Keeping and deleting", ["We keep your data while your account is open. You can delete your account in the app; the steps are on the «Delete account» page."]],
  ["Children", ["The app is not for children under 13."]],
];

function Block({ parts, title, contact }: { parts: Part[]; title: string; contact: string }) {
  return (
    <section>
      <h1>{title}</h1>
      {parts.map(([head, lines]) => (
        <div key={head}>
          <h2>{head}</h2>
          {lines.length > 1 ? <ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul> : <p>{lines[0]}</p>}
        </div>
      ))}
      <p>{contact} <a href={`mailto:${MAIL}`}>{MAIL}</a></p>
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <main style={{ maxWidth: 720, margin: "40px auto", padding: 20, lineHeight: 1.6 }}>
      <Block parts={TR} title="169 Password Manager Gizlilik Politikası" contact="Son güncelleme: 24 Aralık 2026. Sorularınız için:" />
      <hr style={{ margin: "40px 0", opacity: 0.3 }} />
      <Block parts={EN} title="169 Password Manager Privacy Policy" contact="Last updated: 24 December 2026. Questions:" />
      <p><a href="/delete-account">Hesap silme / Delete account</a> · <a href="/">169 Password Manager</a></p>
    </main>
  );
}
