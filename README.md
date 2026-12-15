# Bobonooff CRM

Telefon do'koni uchun ichki boshqaruv tizimi (CRM). Manzil: **https://bobonooff.uz**
(Eski `crm.bobonooff.uz` manzili shu yerga yo'naltiriladi.)

## Imkoniyatlar

| Bo'lim | Nima qiladi |
|---|---|
| Bosh sahifa | Bugungi, 7 kunlik va oylik savdo, ombor, qarz; "Bugun / 7 kun / 30 kun" statistikasi: savdo, foyda, kelgan pul, o'rtacha chek va grafik |
| Sotuv qilish | Ombordan telefon tanlash, mijoz (yoki yangi mijoz), narx, to'lov, kafolat; qisman to'lov qarzga yoziladi |
| Ombor | Telefonlar rasmi bilan, IMEI bo'yicha (Luhn tekshiruvi), holati, batareya, xarid/sotuv narxi, kimdan olingani; status: omborda, bron, ta'mirda, sotilgan |
| Sotuvlar | Sana va qidiruv bo'yicha filtr, to'lovlar tarixi, sotuvni bekor qilish (telefon omborga qaytadi), CSV eksport |
| Qarzdorlar | Kim qancha qarz, to'lov qabul qilish |
| Mijozlar | Mijoz kartasi: bizdan sotib olganlari, bizga sotganlari, to'lovlar, qarz |
| Eslatmalar | Muddatli vazifalar (masalan "qarzni so'rash"), xodimga biriktirish |
| Hisobot | Davr bo'yicha tushum, foyda, to'lov turlari, brendlar va xodimlar kesimida (faqat admin) |
| Xodimlar | Admin va sotuvchi hisoblari, bloklash, parolni tiklash (faqat admin) |
| Amallar jurnali | Kim qachon nima qilgani (faqat admin) |

**Rollar:** *admin* hamma narsani ko'radi. *Sotuvchi* sotadi, mijoz va to'lov kiritadi, lekin xarid narxi va foydani ko'rmaydi, telefon qo'sha/o'chira olmaydi.

## Texnologiyalar

- Frontend: HTML, CSS, JavaScript (freymvorksiz)
- Backend: Node.js 24+ (`node:http`, `node:sqlite`), tashqi kutubxonalarsiz
- Ma'lumotlar bazasi: SQLite (WAL rejimi)
- Xavfsizlik: scrypt parol xeshi, HttpOnly + SameSite=Strict sessiya, Origin tekshiruvi (CSRF), kirish urinishlarini cheklash, CSV formula-injection himoyasi

## Ishga tushirish (lokal)

```bash
ADMIN_PASSWORD='kamida-10-belgi' npm start   # http://127.0.0.1:3200, login: admin
npm test
```

`ADMIN_PASSWORD` faqat birinchi marta (bazada foydalanuvchi bo'lmaganda) kerak. Kirgandan keyin parolni darhol almashtiring.

## Serverga joylash (AWS EC2, Ubuntu)

Ilova alohida tizim foydalanuvchisi nomidan 127.0.0.1:3200 portida ishlaydi, tashqariga nginx (HTTPS) orqali chiqadi.

```bash
sudo useradd --system --home /opt/bobonooff-crm --shell /usr/sbin/nologin bobonooff-crm
sudo install -d -o bobonooff-crm -m 700 /var/lib/bobonooff-crm
# kodni /opt/bobonooff-crm ga ko'chirish
sudo cp deploy/bobonooff-crm.service /etc/systemd/system/
echo "ADMIN_PASSWORD=..." | sudo tee /etc/bobonooff-crm.env && sudo chmod 600 /etc/bobonooff-crm.env
sudo systemctl enable --now bobonooff-crm
sudo rm /etc/bobonooff-crm.env   # admin yaratilgach kerak emas

# nginx + HTTPS (DNS: bobonooff.uz -> A -> server IP)
sudo cp deploy/nginx-http-only.conf /etc/nginx/sites-available/bobonooff-crm
sudo ln -s /etc/nginx/sites-available/bobonooff-crm /etc/nginx/sites-enabled/ && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/certbot -d bobonooff.uz
sudo cp deploy/nginx.conf /etc/nginx/sites-available/bobonooff-crm && sudo systemctl reload nginx
```

Zaxira: `/var/lib/bobonooff-crm/` papkasini (`crm.db` va `photos/`) nusxalash kifoya.
