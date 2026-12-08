import { asciiLower } from "./model";

export function referralCopy(language: string) {
  const locale = asciiLower(language.slice(0, 2));
  if (locale === "de") {
    return {
      title: "Meine Empfehlungen",
      code: "Einladungscode",
      review: "Einladung prüfen",
      accept: "Einladung annehmen",
      terms:
        "Nach der Annahme erhältst du einmalig 20 Dew. Kein Kauf und kein Mindestbetrag nötig. Du kannst über alle Waozi-Apps nur eine einladende Person haben. Dein öffentlicher Name, Alias oder deine Konto-ID und das Datum erscheinen in ihrer Liste. Sie erhält dauerhaft 5 % Dew auf deine bezahlten Dew-Käufe. Einladungen sind unbegrenzt.",
      restricted:
        "Nutze zum Aufladen die Zahlungsmöglichkeiten der App, die dich eingeladen hat.",
      received: "%1 Dew als Willkommensgeschenk erhalten",
      bound: "Die Einladung wurde angenommen.",
      failed: "Die Einladung konnte nicht angenommen werden.",
      pending: "Einladung wird angenommen …",
      next: "Weitere Empfehlungen",
      earned: "%1 Dew verdient",
      accepted: "%1 angenommene Einladungen",
      share: "Einladungslink kopieren",
      plans: "Speicherpläne",
      month: "%1 Dew pro Monat",
      year: "%1 Dew pro Jahr",
      wallet: "Monero-Wallet öffnen"
    };
  }
  if (locale === "es") {
    return {
      title: "Mis referidos",
      code: "Código de invitación",
      review: "Revisar invitación",
      accept: "Aceptar invitación",
      terms:
        "Al aceptar, recibes 20 Dew una sola vez. No se requiere compra ni importe mínimo. Solo puedes tener una persona que te invite entre todas las apps de Waozi. Tu nombre público, alias o ID y la fecha aparecen en su lista. Recibe un 5 % de Dew por todas tus compras pagadas de Dew sin límite de invitaciones ni fecha de finalización.",
      restricted: "Para recargar, usa las opciones de pago de la app que te invitó.",
      received: "Recibiste %1 Dew de bienvenida",
      bound: "Se ha aceptado la invitación.",
      failed: "No se pudo aceptar la invitación.",
      pending: "Aceptando la invitación…",
      next: "Más referidos",
      earned: "%1 Dew ganados",
      accepted: "%1 invitaciones aceptadas",
      share: "Copiar enlace de invitación",
      plans: "Planes de almacenamiento",
      month: "%1 Dew al mes",
      year: "%1 Dew al año",
      wallet: "Abrir la cartera de Monero"
    };
  }
  return {
    title: "My referrals",
    code: "Invitation code",
    review: "Review invitation",
    accept: "Accept invitation",
    terms:
      "Accept to receive 20 Dew once, with no purchase or minimum. You can have one inviter across Waozi apps. Your public name, alias or account ID and the acceptance date appear in their list. They earn 5% Dew on your paid Dew purchases, with no invitation limit or end date.",
    restricted:
      "To top up Dew, use the payment options in the app that sent the invitation.",
    received: "Received a welcome gift of %1 Dew",
    bound: "The invitation was accepted.",
    failed: "The invitation could not be accepted.",
    pending: "Accepting your invitation…",
    next: "More referrals",
    earned: "%1 Dew earned",
    accepted: "%1 accepted invitations",
    share: "Copy invitation link",
    plans: "Storage plans",
    month: "%1 Dew per month",
    year: "%1 Dew per year",
    wallet: "Open Monero wallet"
  };
}
