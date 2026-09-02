/**
 * Sifre gucu kurallari (client tarafi).
 *
 * ADR-009 ile sunucuya ham sifre degil turetilmis authKey gider; dolayisiyla
 * sunucu ham sifrenin karmasikligini goremez. Kurallar burada, kayit / sifre
 * degistir / sifre sifirla ekranlarinda uygulanir. Sunucu tarafi ayni kurallari
 * yalnizca legacy (ham sifre) istekler icin korur.
 */
export function validatePasswordStrength(password: string): string | null {
  if (password.length < 8) return "Şifre en az 8 karakter olmalıdır.";
  if (!/[a-z]/.test(password)) return "Şifre en az bir küçük harf içermelidir.";
  if (!/[A-Z]/.test(password)) return "Şifre en az bir büyük harf içermelidir.";
  if (!/\d/.test(password)) return "Şifre en az bir rakam içermelidir.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Şifre en az bir özel karakter içermelidir.";
  return null;
}
