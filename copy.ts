import { asciiLower } from "./model";

// Copy shared with the standalone Dew screens.
const english = {
  close: "Close",
  language: "en",
  tagline:
    "One currency for every Waozi app. Top it up here with Monero or almost any other coin.",
  sign_in: "Sign in",
  profile: "Profile",
  referrals: "My referrals · accept an invitation",
  back: "Back",
  sign_in_title: "Sign in with your profile to see your Dew.",
  sign_in_hint:
    "Use the same profile as in Inner Breeze, Arcade or Shovey: link this browser from the app, or import your key.",
  balance: "Your balance",
  signed_in_as: "Signed in as %1",
  node_error:
    "The node did not answer. The balance shown is the last one it confirmed.",
  node_retry: "The Dew node is not answering right now. Trying again in %1 s.",
  retry_now: "Retry now",
  guest_for: "You are topping up Dew for %1.",
  guest_hint: "Sign in to see the balance. You don't need to for paying.",
  account_invalid: "That account link is not valid. Sign in to top up your own Dew.",
  how_much: "How much Dew?",
  other_amount: "Other amount",
  other_amount_hint: "Other amount in Dew",
  choose_amount: "Choose an amount, or type any whole number of Dew.",
  amount: "%1 Dew = %2",
  about: "about %1",
  pay_paypal: "Pay with PayPal",
  paypal_buy: "Pay %1 with PayPal",
  paypal_range: "%1 to %2 Dew.",
  paypal_credited: "%1 · %2 Dew added",
  paypal_pending: "%1 · PayPal is still checking it",
  paypal_refunded: "%1 · refunded",
  paypal_failed: "%1 · not paid",
  paypal_error: "PayPal did not open. Please try again.",
  paypal_price: "The price just changed. Please check it and try again.",
  paypal_limit: "That is the most PayPal takes for now. Monero has no limit.",
  pay_monero: "Pay with Monero",
  any_amount: "Any amount works. You get Dew for exactly the Monero that arrives.",
  address_retry: "The address could not be loaded yet. Trying again…",
  copy_address: "Copy address",
  copied: "Copied",
  confirmations: "Dew arrives after %1 confirmations, about %2 minutes after you send.",
  activity: "Activity",
  deposit_confirming: "%1 · %2 of %3 confirmations",
  deposit_confirmed: "%1 · confirmed, adding Dew…",
  deposit_credited: "%1 · %2 Dew added",
  deposit_below: "%1 · below the minimum",
  deposit_double: "%1 · rejected (double spend)",
  other_coin: "Pay with another coin",
  other_coin_body:
    "Bitcoin, Ethereum, Litecoin, USDT and hundreds more. Trocador swaps the coin to Monero and sends it to the Dew address.",
  pay_other: "Buy %1 Dew with another coin",
  minimum: "Other coins need at least %1 Dew (%2). Monero takes any amount.",
  opens: "Opens trocador.app in a new tab.",
  fee: "Opens trocador.app in a new tab. Trocador adds its swap fee to what you pay, so %1 Dew arrive; whatever Monero arrives becomes Dew."
};
const german = {
  close: "Schließen",
  language: "de",
  tagline:
    "Eine Währung für alle Waozi-Apps. Lade sie hier mit Monero oder fast jedem anderen Coin auf.",
  sign_in: "Anmelden",
  profile: "Profil",
  referrals: "Meine Empfehlungen · Einladung annehmen",
  back: "Zurück",
  sign_in_title: "Melde dich mit deinem Profil an, um dein Dew zu sehen.",
  sign_in_hint:
    "Nutze dasselbe Profil wie in Inner Breeze, Arcade oder Shovey: Verknüpfe diesen Browser in der App oder importiere deinen Schlüssel.",
  balance: "Dein Guthaben",
  signed_in_as: "Angemeldet als %1",
  node_error:
    "Der Knoten hat nicht geantwortet. Das angezeigte Guthaben ist das zuletzt bestätigte.",
  node_retry: "Der Dew-Knoten antwortet gerade nicht. Neuer Versuch in %1 s.",
  retry_now: "Jetzt erneut versuchen",
  guest_for: "Du lädst Dew für %1 auf.",
  guest_hint:
    "Melde dich an, um das Guthaben zu sehen. Zum Bezahlen ist das nicht nötig.",
  account_invalid:
    "Dieser Kontolink ist ungültig. Melde dich an, um dein eigenes Dew aufzuladen.",
  how_much: "Wie viel Dew?",
  other_amount: "Anderer Betrag",
  other_amount_hint: "Anderer Betrag in Dew",
  choose_amount: "Wähle einen Betrag oder gib eine ganze Zahl Dew ein.",
  amount: "%1 Dew = %2",
  about: "etwa %1",
  pay_paypal: "Mit PayPal bezahlen",
  paypal_buy: "%1 mit PayPal bezahlen",
  paypal_range: "%1 bis %2 Dew.",
  paypal_credited: "%1 · %2 Dew gutgeschrieben",
  paypal_pending: "%1 · PayPal prüft noch",
  paypal_refunded: "%1 · erstattet",
  paypal_failed: "%1 · nicht bezahlt",
  paypal_error: "PayPal ließ sich nicht öffnen. Bitte versuche es noch einmal.",
  paypal_price:
    "Der Preis hat sich gerade geändert. Bitte prüfe ihn und versuche es noch einmal.",
  paypal_limit: "Mehr geht gerade nicht mit PayPal. Monero hat keine Grenze.",
  pay_monero: "Mit Monero bezahlen",
  any_amount:
    "Jeder Betrag funktioniert. Du bekommst Dew für genau das Monero, das ankommt.",
  address_retry: "Die Adresse konnte noch nicht geladen werden. Neuer Versuch …",
  copy_address: "Adresse kopieren",
  copied: "Kopiert",
  confirmations: "Dew kommt nach %1 Bestätigungen an, etwa %2 Minuten nach dem Senden.",
  activity: "Aktivität",
  deposit_confirming: "%1 · %2 von %3 Bestätigungen",
  deposit_confirmed: "%1 · bestätigt, Dew wird gutgeschrieben …",
  deposit_credited: "%1 · %2 Dew gutgeschrieben",
  deposit_below: "%1 · unter dem Mindestbetrag",
  deposit_double: "%1 · abgelehnt (doppelt ausgegeben)",
  other_coin: "Mit einem anderen Coin bezahlen",
  other_coin_body:
    "Bitcoin, Ethereum, Litecoin, USDT und Hunderte mehr. Trocador tauscht den Coin in Monero und schickt es an die Dew-Adresse.",
  pay_other: "%1 Dew mit anderem Coin kaufen",
  minimum: "Andere Coins brauchen mindestens %1 Dew (%2). Monero nimmt jeden Betrag.",
  opens: "Öffnet trocador.app in einem neuen Tab.",
  fee: "Öffnet trocador.app in einem neuen Tab. Trocador schlägt seine Tauschgebühr auf deinen Betrag auf, damit %1 Dew ankommen; jedes ankommende Monero wird zu Dew."
};
const spanish = {
  close: "Cerrar",
  language: "es",
  tagline:
    "Una moneda para todas las apps de Waozi. Recárgala aquí con Monero o casi cualquier otra moneda.",
  sign_in: "Iniciar sesión",
  profile: "Perfil",
  referrals: "Mis referidos · aceptar una invitación",
  back: "Atrás",
  sign_in_title: "Inicia sesión con tu perfil para ver tu Dew.",
  sign_in_hint:
    "Usa el mismo perfil que en Inner Breeze, Arcade o Shovey: vincula este navegador desde la app o importa tu clave.",
  balance: "Tu saldo",
  signed_in_as: "Sesión iniciada como %1",
  node_error: "El nodo no respondió. El saldo mostrado es el último que confirmó.",
  node_retry: "El nodo de Dew no responde ahora mismo. Reintentando en %1 s.",
  retry_now: "Reintentar ahora",
  guest_for: "Estás recargando Dew para %1.",
  guest_hint: "Inicia sesión para ver el saldo. No hace falta para pagar.",
  account_invalid:
    "Ese enlace de cuenta no es válido. Inicia sesión para recargar tu propio Dew.",
  how_much: "¿Cuánto Dew?",
  other_amount: "Otra cantidad",
  other_amount_hint: "Otra cantidad en Dew",
  choose_amount: "Elige una cantidad o escribe cualquier número entero de Dew.",
  amount: "%1 Dew = %2",
  about: "unos %1",
  pay_paypal: "Pagar con PayPal",
  paypal_buy: "Pagar %1 con PayPal",
  paypal_range: "De %1 a %2 Dew.",
  paypal_credited: "%1 · %2 Dew añadidos",
  paypal_pending: "%1 · PayPal aún lo revisa",
  paypal_refunded: "%1 · reembolsado",
  paypal_failed: "%1 · no pagado",
  paypal_error: "PayPal no se abrió. Inténtalo de nuevo.",
  paypal_price: "El precio acaba de cambiar. Revísalo e inténtalo de nuevo.",
  paypal_limit: "Por ahora PayPal no acepta más. Monero no tiene límite.",
  pay_monero: "Pagar con Monero",
  any_amount:
    "Funciona cualquier cantidad. Recibes Dew por exactamente el Monero que llega.",
  address_retry: "La dirección aún no se pudo cargar. Reintentando…",
  copy_address: "Copiar dirección",
  copied: "Copiada",
  confirmations:
    "El Dew llega tras %1 confirmaciones, unos %2 minutos después del envío.",
  activity: "Actividad",
  deposit_confirming: "%1 · %2 de %3 confirmaciones",
  deposit_confirmed: "%1 · confirmado, añadiendo Dew…",
  deposit_credited: "%1 · %2 Dew añadidos",
  deposit_below: "%1 · por debajo del mínimo",
  deposit_double: "%1 · rechazado (doble gasto)",
  other_coin: "Pagar con otra moneda",
  other_coin_body:
    "Bitcoin, Ethereum, Litecoin, USDT y cientos más. Trocador cambia la moneda a Monero y la envía a la dirección de Dew.",
  pay_other: "Comprar %1 Dew con otra moneda",
  minimum:
    "Otras monedas necesitan al menos %1 Dew (%2). Monero acepta cualquier cantidad.",
  opens: "Abre trocador.app en una pestaña nueva.",
  fee: "Abre trocador.app en una pestaña nueva. Trocador suma su comisión de cambio a lo que pagas, así llegan %1 Dew; todo Monero que llegue se convierte en Dew."
};

export function topupCopy(language: string) {
  const base = asciiLower(language.slice(0, 2));
  return base === "de" ? german : base === "es" ? spanish : english;
}

export function fill(template: string, first: string, second = "", third = ""): string {
  let value = "";
  for (let i = 0; i < template.length; i++) {
    const marker = template.slice(i, i + 2);
    if (marker === "%1" || marker === "%2" || marker === "%3") {
      value += marker === "%1" ? first : marker === "%2" ? second : third;
      i++;
    } else {
      value += template.charAt(i);
    }
  }
  return value;
}
