// Shop addresses, kept in one place so the end-to-end test can point a copy of
// the extension at local stand-ins.
export const LIDL_MATCH = "https://accounts.lidl.com/*";
export const LIDL_CALLBACK = "com.lidlplus.app://callback";
export const ALLEGRO_COOKIE_URLS = ["https://allegro.pl/", "https://api.allegro.pl/"];
export const ALLEGRO_LOGIN = "https://allegro.pl/logowanie";
// The two cookies the receipts server needs; nothing else leaves the browser.
export const ALLEGRO_COOKIES = ["QXLSESSID", "wdctx"];
