# Yerli Bilyard

8-top bilyard: kompüterə qarşı (3 səviyyə), bir cihazda 2 və ya 4 nəfər (2×2), onlayn 2 və ya 4 nəfər.
İki oyun növü var: **Klassik** (təmiz 8-top) və **Arkada** (hər oyunçunun 5 birdəfəlik bacarığı var).

## Kompüterdə işə salmaq
1. [Node.js](https://nodejs.org) (18 və ya yeni) quraşdır.
2. `BASLAT.bat` faylını iki dəfə kliklə. Birinci dəfə lazım olan paketi (`ws`) özü yükləyir.
   Əl ilə: `npm install`, sonra `npm start`, sonra <http://localhost:8790>.
3. Eyni Wi-Fi-dakı telefonda `http://KOMPUTERIN-IP-UNVANI:8790` aç (IP-ni `ipconfig` göstərir).

`index.html` faylını birbaşa açsan, onlayn rejimdən başqa hər şey işləyir.

## Onlayn server (Render)
GitHub Pages yalnız fayl göstərir, server işlədə bilmir. Ona görə səhifə Pages-də qalır (dərhal açılır, internetsiz də
işləyir), oyun serveri isə Render-də işləyir. Səhifə serverin ünvanını `config.js` faylından oxuyur.

1. <https://dashboard.render.com> aç, **GitHub** ilə daxil ol.
2. **New** → **Web Service** seç.
3. `yerli-bilyard` reposunu tap, **Connect** bas (görünmürsə, GitHub-da Render-ə bu repo üçün icazə ver).
4. Sahələr:
   - **Language:** Node
   - **Branch:** main
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Compute plan:** **Free**
5. **Deploy** düyməsini bas və yuxarıda **Live** yazılana qədər gözlə.
6. Yuxarıdakı ünvanı (`https://….onrender.com`) köçür, sonuna `/health` əlavə edib aç: cavab gəlirsə, server işləyir.
7. Ünvanı `config.js` faylına yaz və GitHub-a göndər:
   `window.BILYARD_SERVER = 'https://….onrender.com';`

Render ünvanının özü də oyunu açır, 7-ci addımsız da onu dostlara göndərmək olar.

**Pulsuz planın məhdudiyyətləri:** 15 dəqiqə heç kim oynamasa, server yatır və növbəti dəfə təxminən bir dəqiqəyə oyanır
(oyun «Server oyanır…» yazır). Render serveri istənilən vaxt yenidən başlada bilər; onda gedən oyunlar itir, çünki otaqlar
yaddaşdadır. Eyni səbəbdən yalnız bir nüsxə (instance) işlət.

## Onlayn necə işləyir
- **Otaq:** sahib otaq yaradır, «Dəvət et» ilə link göndərir (telefonda paylaşma menyusu açılır). Qonaqlar «Hazıram» basır,
  sahib «Oyunu başlat» basır. Təsadüfi rəqibdə oyun hamı tapılan kimi özü başlayır.
- **Mesajlar:** `join`, `ready`, `start`, `aim`, `shot`, `state`, `leave`, `rejoin`, `rematch`, `chat`, `voice`, `rtc`. Server naməlum, 1 KB-dan uzun,
  çox tez-tez və növbəsiz gələn mesajları nəzərə almır.
- **Server yenidən başlasa:** oyun itir, ekranda bunun səbəbi və «Yeni otaq yarat» düyməsi çıxır.
- **Nəticəni server hesablayır.** Brauzer yalnız bucağı, gücü və bacarığı göndərir; server növbəni yoxlayır, qiymətləri
  sərhədə salır və eyni `core.js` ilə hesablayır.
- **Qayıtmaq:** əlaqə kəsilsə və ya səhifə yenilənsə, yer 60 saniyə saxlanılır.
- **Vaxt:** hər zərbəyə 30 saniyə. Əlaqəsi kəsilən oyunçunun vaxtı dayanır. Dalbadal 3 dəfə vaxtı bitən oyundan çıxarılır.
- **Rəqib çıxsa:** 2 nəfərlikdə qalan oyunçu udur, 2×2-də çıxanın yerinə kompüter keçir.

## Bölmələr, yazışma və səsli danışıq
Aşağıda dörd ayrı bölmə var: **Oyun**, **Söhbət**, **Menyu** (rejim, onlayn, ayarlar) və **Profil** (ad, səviyyə, rənglər, statistika).

- **Yazışma:** onlayn otaqda və oyunda. Mesaj 200 simvola qədərdir. Oxunmamış mesajların sayı «Söhbət»də görünür.
- **Səsli danışıq:** «📞 Danış» rəqibi çağırır, rəqib «Qoşul» basanda danışıq başlayır. 2×2-də hamı qoşula bilər.
- **🔔/🔕** rəqibin mesajlarını və zənglərini gizlədir.
- Səs serverdən keçmir, telefonlar arasında birbaşa gedir. Ona görə danışıqda tərəflərin cihazları bir-birinin internet
  ünvanını (IP) görür. Bəzi mobil şəbəkələr birbaşa bağlantıya icazə vermir; onda səs qoşulmur, yazışma və oyun işləyir.
- Mikrofon yalnız `https` ünvanında və ya `localhost`-da işləyir. `http://KOMPUTERIN-IP…` ünvanında işləmir.

## Bacarıqlar (Arkada)
Hərəsi oyunçu başına bir dəfə. Bir zərbəyə yalnız bir bacarıq seçilir və vurana qədər ləğv etmək olar. Zərbədən sonra xəta olsa da,
olmasa da xərclənir. Kim hansını işlətdisə, hamıya bildiriş çıxır.

| Bacarıq | Nə edir |
|---|---|
| 🔭 Uzun nişan | Yolu bir sıçrayışla göstərir. Zərbədə xərclənir. |
| 💥 Güclü zərbə | 25% artıq güc. |
| 🌀 Əyri zərbə | Ağ top yolda əyilir. |
| 👻 Xəyal top | Ağ top rəqibin ilk topunun içindən keçir (qruplar seçiləndən sonra). 8-dən heç vaxt keçmir. |
| 🍀 İkinci şans | Xəta olsa, masa geri qayıdır və yenidən vurursan. 8-i salıb uduzmağı geri qaytarmır. |

## Animasiyalar
Animasiyalar standart olaraq açıqdır, cihazda söndürülmüş olsa belə. Dəyişmək üçün: **Profil → Animasiyalar**:
«Açıq», «Bağlı» və ya «Cihazın ayarı ilə». Oyun Arkada rejimində açılır, Klassiki **Oyun** siyahısından seçmək olar.

## Fasilə
**⏸ Fasilə** oyunu dayandırır, **▶ Davam et** qaldığı yerdən davam etdirir. Başqa tətbiqə keçəndə başlanmış oyun özü
dayanır. Onlayn oyunda fasilə yoxdur, çünki rəqib gözləyir.

## Telefona yükləmək
- **Android (Chrome):** Menyu → «Telefona yüklə».
- **iPhone (Safari):** «Paylaş» → «Ana ekrana əlavə et».

Düymə yalnız quraşdırmaq mümkün olanda görünür.

## Fayllar
| Fayl | Məzmun |
|---|---|
| `core.js` | Fizika, qaydalar, bacarıqlar, kompüter oyunçu (brauzer və server üçün eyni) |
| `server.js` | WebSocket server, otaqlar |
| `app.js` | Ekran, bölmələr, idarəetmə, onlayn bağlantı, təlim |
| `chat.js` | Yazışma və səsli danışıq |
| `fx.js` | Səs, fırlanan toplar, effektlər |
| `profile.js` | XP, nailiyyətlər, statistika, rənglər |
| `config.js` | Server ünvanı |
| `sw.js` | İnternetsiz iş. **Yeni versiyada `CACHE` nömrəsini və `index.html`-dəki `?v=` nömrələrini eyni ədədə artır.** |

## Testlər
`npm test`: fizika və qaydalar, bacarıqlar, profil, 2 və 4 simulyasiya olunmuş oyunçu ilə server.
