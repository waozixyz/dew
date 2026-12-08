// Attribution is a suggestion, never an account binding or a balance grant.
// The injected host owns sign-in, signed requests and authoritative receipts.
(function () {
  "use strict";
  var storageKey = "dew-pending-referral-v1";
  var query = new URLSearchParams(location.search);
  var match = /^\/invite\/([^/]+)\/?$/.exec(location.pathname);
  var supplied =
    match ||
    ["ref", "code", "referral"].some(function (key) {
      return query.has(key);
    });
  var pending = {};
  try {
    pending = JSON.parse(sessionStorage.getItem(storageKey) || "{}") || {};
  } catch (_) {
    pending = {};
  }
  if (typeof pending !== "object" || Array.isArray(pending)) {
    pending = {};
  }
  if (supplied) {
    var code = match
      ? match[1]
      : query.get("ref") || query.get("code") || query.get("referral") || "";
    try {
      code = decodeURIComponent(code);
    } catch (_) {
      code = "";
    }
    pending = {
      code: code.trim(),
      app: query.get("app") || "",
      platform: query.get("platform") || query.get("source_platform") || "web"
    };
  }
  // Source hints persist with the code; losing a hint must never turn a store
  // invitation into a web purchase flow after a reload or sign-in.
  if (!supplied && (query.has("platform") || query.has("source_platform"))) {
    pending.platform = query.get("platform") || query.get("source_platform");
  }
  if (!supplied && query.has("app")) {
    pending.app = query.get("app");
  }
  var code = typeof pending.code === "string" ? pending.code : "";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(code)) {
    code = "";
  }
  var platform = String(pending.platform || "web").toLowerCase();
  function isDirect(value) {
    return [
      "web",
      "direct",
      "desktop",
      "fdroid",
      "f-droid",
      "linux",
      "windows",
      "macos"
    ].includes(String(value).toLowerCase());
  }
  var direct = isDirect(platform);
  pending = {
    code: code,
    app: typeof pending.app === "string" ? pending.app.slice(0, 128) : "",
    platform: platform
  };
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(pending));
  } catch (_) {}
  var language = (query.get("lang") || navigator.language || "en")
    .slice(0, 2)
    .toLowerCase();
  var translations = {
    en: {
      title: "Your Dew invitation",
      code: "Invitation code",
      gift: "Sign in, then accept your invitation to receive 20 Dew immediately. No purchase or minimum is required.",
      terms:
        "You can have one inviter across Waozi apps. Your public name, alias or account ID and acceptance date appear in their referrals list. They earn 5% Dew on your paid Dew purchases, with no invitation limit or end date.",
      manual:
        "Keep this code. If a download or sign-in loses the link, enter it in My referrals after signing in.",
      unknown:
        "This link has no valid invitation code. You can enter one manually in My referrals.",
      open: "Sign in / accept invitation",
      dashboard: "My referrals",
      restricted:
        "Accept your invitation here to receive the welcome gift. To buy Dew, return to the app that invited you and use its payment options. This page will not open web funding for that edition.",
      forget: "Dismiss this link",
      return: "Back to Dew"
    },
    de: {
      title: "Deine Dew-Einladung",
      code: "Einladungscode",
      gift: "Melde dich an und nimm deine Einladung an, um sofort 20 Dew zu erhalten. Kein Kauf und kein Mindestbetrag nötig.",
      terms:
        "Du kannst über alle Waozi-Apps nur eine einladende Person haben. Dein öffentlicher Name, Alias oder deine Konto-ID und das Annahmedatum erscheinen in ihrer Liste. Sie erhält dauerhaft 5 % Dew auf deine bezahlten Dew-Käufe, ohne Limit oder Enddatum.",
      manual:
        "Bewahre diesen Code auf. Falls ein Download oder die Anmeldung den Link verliert, gib ihn unter „Meine Empfehlungen“ nach der Anmeldung ein.",
      unknown:
        "Dieser Link enthält keinen gültigen Einladungscode. Du kannst einen manuell unter „Meine Empfehlungen“ eingeben.",
      open: "Anmelden / Einladung annehmen",
      dashboard: "Meine Empfehlungen",
      restricted:
        "Nimm deine Einladung hier an, um das Willkommensgeschenk zu erhalten. Zum Aufladen kehre zur App zurück, die dich eingeladen hat, und nutze deren Zahlungsoptionen. Diese Seite öffnet keine Web-Aufladung für diese Edition.",
      forget: "Diesen Link verwerfen",
      return: "Zurück zu Dew"
    },
    es: {
      title: "Tu invitación de Dew",
      code: "Código de invitación",
      gift: "Inicia sesión y acepta la invitación para recibir 20 Dew de inmediato. No se requiere compra ni importe mínimo.",
      terms:
        "Solo puedes tener una persona que te invite entre todas las apps de Waozi. Tu nombre público, alias o ID de cuenta y la fecha de aceptación aparecen en su lista de referidos. Recibe un 5 % de Dew por tus compras pagadas de Dew, sin límite de invitaciones ni fecha de finalización.",
      manual:
        "Guarda este código. Si una descarga o el inicio de sesión pierde el enlace, introdúcelo en Mis referidos después de iniciar sesión.",
      unknown:
        "El enlace no contiene un código válido. Puedes introducir uno manualmente en Mis referidos.",
      open: "Iniciar sesión / aceptar invitación",
      dashboard: "Mis referidos",
      restricted:
        "Acepta tu invitación aquí para recibir el regalo de bienvenida. Para comprar Dew, vuelve a la app que envió la invitación y usa sus opciones de pago. Esta página no abrirá la recarga web para esa edición.",
      forget: "Descartar este enlace",
      return: "Volver a Dew"
    }
  };
  if (!translations[language]) {
    language = "en";
  }
  var words = translations[language];
  var requested =
    !!supplied ||
    /^\/(invite|referrals)\/?$/.test(location.pathname) ||
    query.get("view") === "referrals" ||
    !!code ||
    !direct;
  var panel = document.getElementById("referral-landing");
  function text(id, value) {
    document.getElementById(id).textContent = value;
  }
  text("referral-title", words.title);
  text("referral-code-label", words.code);
  text("referral-code", code);
  text("referral-gift", words.gift + (direct ? "" : " " + words.restricted));
  text("referral-terms", words.terms);
  text("referral-manual", code ? words.manual : words.unknown);
  text("referral-open", code && direct ? words.open : words.dashboard);
  text("referral-forget", words.forget);
  panel.lang = language;
  panel.hidden = !requested;
  document.getElementById("referral-code-label").hidden = !code;
  document.getElementById("referral-forget").onclick = function () {
    try {
      sessionStorage.removeItem(storageKey);
    } catch (_) {}
    location.href =
      "/?lang=" +
      language +
      (direct ? "" : "&platform=" + encodeURIComponent(platform));
  };
  window.DewReferral = {
    code: code,
    requested: requested,
    fundingAllowed: direct,
    // No opaque install attribution or private account material is retained.
    sourceApp: pending.app,
    platform: platform,
    words: words,
    isDirect: isDirect,
    // The mounted app view takes over; the shell calls ready() at that point.
    ready: function () {
      panel.hidden = true;
    }
  };
  document.getElementById("referral-open").onclick = function () {
    // Hand the visitor over to the app, which shows sign-in and referrals.
    window.DewReferral.ready();
  };
})();
