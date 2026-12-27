# Yerli Bilyard

8-top bilyard: kompüterə qarşı, bir cihazda 2 və ya 4 nəfər (2×2), onlayn 2 və ya 4 nəfər.

## Sadəcə oynamaq (internetsiz)
`index.html` faylını brauzerdə aç. Onlayn rejim bu halda işləmir.

## Onlayn, eyni Wi-Fi şəbəkəsində
1. [Node.js](https://nodejs.org) (18 və ya yeni) quraşdır.
2. `BASLAT.bat` faylını iki dəfə kliklə (və ya `node server.js`).
3. Digər cihazlar brauzerdə `http://KOMPUTERIN-IP-UNVANI:8790` açır. IP ünvanını `ipconfig` göstərir.
   Windows Firewall soruşsa, yalnız şəxsi şəbəkəyə icazə ver.

## İnternetdə hamı üçün
Qovluğu Node.js dəstəkləyən hostinqə yerləşdir (məsələn, Render, Railway, öz VPS-in).
- Quraşdırma (build) əmri lazım deyil.
- Başlatma əmri: `node server.js`
- Port `PORT` dəyişənindən götürülür.
- **Yalnız bir nüsxə (instance)** işlət: otaqlar serverin yaddaşında saxlanır.

## Başqa sayta yerləşdirmək
Server yerləşdirildikdən sonra onun ünvanını istənilən səhifəyə əlavə et:

```html
<iframe src="https://SENIN-UNVANIN/" width="100%" height="800" style="border:0" allow="clipboard-write"></iframe>
```

Yalnız `index.html` adi statik hostinqə qoyulsa, kompüterə qarşı və iki oyunçu rejimləri işləyir.

## Telefona yükləmək
Server internetdə (https) yerləşdirildikdən sonra ünvanı telefonda aç:
- **Android (Chrome):** «Telefona yüklə» düyməsi və ya menyu → «Ana ekrana əlavə et».
- **iPhone (Safari):** «Paylaş» → «Ana ekrana əlavə et».

GitHub-a bu faylları yüklə: `index.html`, `server.js`, `package.json`, `manifest.webmanifest`, `sw.js`, `icon-180.png`, `icon-192.png`, `icon-512.png`.

## Onlayn oyun necə işləyir
- **Təsadüfi rəqib:** gözləyən ilk oyunçu ilə cütləşdirir.
- **Otaq yarat:** 5 simvollu kod və ya dəvət linki ilə dost qoşulur.
- Nəticəni zərbə vuran tərəfin brauzeri hesablayır, ona görə hiylədən qorunma yoxdur.
