// v1.2.25: puts the Turkish letters back into names read without them. The machine-readable lines on the back of an ID
// (and passports) print ÇAĞLA ŞİMŞEK as CAGLA SIMSEK, and OCR often misses the dot of İ (ELİF → «Elıf»).
// A word is compared with its accents removed; when it matches a common Turkish first name, surname or city, the
// Turkish spelling is used. Unknown words are left as they are (the user sees and can correct them before saving).
// Everything stays on this device.

const FIRST = `Abdullah Abdurrahman Adem Adnan Ahmet Akın Alev Ali Alican Alp Alper Alperen Altan Arda Arif Arzu Asım Aslı Aslıhan Atakan Ayça
Aydın Ayfer Ayhan Aykut Aylin Ayşe Ayşegül Aysel Aysun Ayten Aytaç Azize Bahar Bahri Banu Barış Başak Batuhan Bayram Bedriye Bekir Belgin Belma
Berk Berkay Berna Betül Beyza Bilal Bilge Birgül Birol Bora Buket Bülent Burak Burcu Burçin Büşra Can Canan Cansu Celal Cem Cemal Cemil Cengiz
Ceren Cevdet Ceyda Ceylan Cihan Cüneyt Çağatay Çağdaş Çağla Çağlar Çağrı Çiğdem Damla Davut Defne Demet Deniz Derya Dilara Dilek Doğan Doğukan
Duygu Ebru Ece Ecem Ecrin Eda Ediz Ekrem Elçin Elif Elvan Emel Emine Emir Emrah Emre Engin Enes Ercan Erdal Erdem Erdoğan Eren Ergün Erhan Erkan
Erol Ersin Ertan Ertuğrul Esat Esma Esra Evren Eylül Ezgi Fadime Fahri Faruk Fatih Fatma Fazıl Feride Ferhat Ferit Feyza Fikret Filiz Fırat Fuat
Funda Furkan Gamze Gizem Gökay Gökhan Gökçe Göksel Gönül Gül Gülay Gülbahar Gülcan Güler Gülsüm Gülşen Gülten Günay Güner Güven Habib Hacer
Hakan Hale Halil Halit Hamdi Hande Hasan Hatice Havva Hayati Hayriye Hilal Hülya Hüseyin İbrahim İhsan İlhan İlker İlknur İlyas İnci İpek
İrem İsmail İsmet İzzet Kaan Kader Kadir Kâmil Kamil Kemal Kenan Kerem Kevser Kezban Kübra Kudret Latife Lale Leyla Mahmut Mahir Mehmet
Mehtap Melek Melike Melis Meltem Mert Merve Mesut Metin Mevlüt Mine Muammer Murat Musa Mustafa Muzaffer Müge Mükerrem Münevver Nadide Nail Naci
Nazan Nazife Nazlı Necati Necla Nehir Nermin Neslihan Nesrin Nevin Nihal Nilay Nilgün Nur Nuran Nurcan Nurettin Nuri Nurten Oğuz Oğuzhan Okan
Onur Orhan Osman Ozan Ömer Önder Özan Özge Özgür Özkan Özlem Pakize Pelin Perihan Pınar Rabia Ramazan Rana Rasim Recep Refik Reşat Rıza Rukiye
Rüya Sabri Sadık Saffet Salih Selim Selin Selma Selçuk Sema Semih Semra Sena Serap Serdar Seren Serhat Serkan Serpil Sevda Sevgi Sevim Sevinç
Seyit Sezer Sezgin Sibel Sinan Songül Soner Suat Sude Sultan Süleyman Şaban Şahin Şebnem Şenol Şerif Şeyma Şükran Şükrü Şule Tahir Talha Tamer
Taner Tarık Tayfun Tuba Tuğba Tuğçe Tuncay Tuncer Turan Turgut Türkan Ufuk Uğur Ümit Ümran Ünal Vedat Veli Volkan Yağmur Yakup Yaşar Yavuz Yeliz
Yeşim Yıldız Yıldırım Yılmaz Yunus Yusuf Yüksel Zafer Zehra Zeki Zekiye Zerrin Zeynep Ziya Zübeyde Zühal Zülfiye`;

const LAST = `Acar Akbaş Akın Akkaya Akgül Aksoy Aktaş Akyüz Altın Altun Arslan Aslan Ataş Avcı Aydemir Aydın Aydoğan Ayhan Balcı Baş Başaran Baysal
Bayram Bilgin Bozkurt Bulut Can Ceylan Coşkun Çakır Çakmak Çelik Çetin Çiftçi Çınar Demir Demirci Demirel Doğan Duman Dursun Ekinci Erdem Erdoğan
Eren Ergün Erkan Ersoy Ertürk Eser Esen Gök Gökçe Güler Güler Gültekin Gümüş Güneş Güven Güzel Işık Kaçar Kahraman Kalkan Kaplan Kara Karaca
Karakaya Karakuş Karataş Kaya Kayacan Keskin Kılıç Kılınç Kırmızı Koç Korkmaz Kocabaş Köse Kurt Kuş Mutlu Oral Ordu Ova Öz Özcan Özdemir Özen
Özer Özgür Özkan Öztürk Polat Sağlam Sarı Savaş Sevim Sezer Soylu Sönmez Şahin Şen Şener Şimşek Taş Taşkın Tekin Temel Topal Toprak Tunç Turan
Türkmen Uçar Uysal Uzun Ünal Ünlü Yalçın Yaman Yavuz Yazıcı Yıldırım Yıldız Yılmaz Yiğit Yüce Yüksel Yurt Zengin`;

const CITIES = `Adana Adıyaman Afyonkarahisar Ağrı Aksaray Amasya Ankara Antalya Ardahan Artvin Aydın Balıkesir Bartın Batman Bayburt Bilecik Bingöl
Bitlis Bolu Burdur Bursa Çanakkale Çankırı Çorum Denizli Diyarbakır Düzce Edirne Elazığ Erzincan Erzurum Eskişehir Gaziantep Giresun Gümüşhane
Hakkari Hatay Iğdır Isparta İstanbul İzmir Kahramanmaraş Karabük Karaman Kars Kastamonu Kayseri Kırıkkale Kırklareli Kırşehir Kilis Kocaeli
Konya Kütahya Malatya Manisa Mardin Mersin Muğla Muş Nevşehir Niğde Ordu Osmaniye Rize Sakarya Samsun Siirt Sinop Sivas Şanlıurfa Şırnak
Tekirdağ Tokat Trabzon Tunceli Uşak Van Yalova Yozgat Zonguldak Kadıköy Üsküdar Beşiktaş Şişli Bakırköy Beyoğlu Çankaya Keçiören Karşıyaka
Bornova Nilüfer Osmangazi Muratpaşa Pendik Ümraniye Ataşehir Maltepe Kartal Beykoz Sarıyer Esenyurt Küçükçekmece Bahçelievler Gölbaşı`;

/** Accents and dots removed, lower case: «ÇAĞLA», «Cagla» and «Çağla» all become «cagla». */
export const trFold = (s: string) =>
  s.replace(/[İIı]/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ş/g, "s").replace(/ö/g, "o").replace(/ü/g, "u");

let table: Map<string, string> | null = null;
function lookup(): Map<string, string> {
  if (table) return table;
  table = new Map();
  for (const w of `${FIRST} ${LAST} ${CITIES}`.split(/\s+/)) if (w) table.set(trFold(w), w);
  return table;
}

/** Each word of a name / place gets its Turkish spelling when it is a known one; others are kept as they were. */
export function restoreTurkish(text: string): string {
  return text.replace(/[A-Za-zÇĞİÖŞÜçğıöşüÂâÎîÛû]+/g, (w) => {
    const hit = lookup().get(trFold(w));
    if (!hit) return w;
    // keep the casing the text had: «ŞİMŞEK» stays upper case, «Simsek» becomes «Şimşek»
    return w === w.toUpperCase() && w.length > 1 ? hit.toLocaleUpperCase("tr-TR") : hit;
  });
}

/** True when the word is a known Turkish name or place (so it can be trusted as spelled). */
export const isKnownTurkish = (w: string) => lookup().has(trFold(w));
