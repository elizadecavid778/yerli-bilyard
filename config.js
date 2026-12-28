// Onlayn oyun serverinin ünvanı (Render).
// GitHub Pages-dəki səhifə və fayl kimi açılan oyun bu serverə qoşulur.
// Səhifə oyunun öz serverindən açılıbsa (localhost və ya Render ünvanı), o server işlədilir.
window.BILYARD_SERVER = location.protocol === 'file:' || location.hostname.endsWith('.github.io') ? 'https://yerli-bilyard.onrender.com' : '';
// Səsli danışıqda iki telefonun bir-birini tapması üçün (səs bu ünvandan keçmir)
window.BILYARD_ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
