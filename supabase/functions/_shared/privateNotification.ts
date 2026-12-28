// Fixed, private copy only. Never interpolate sender input or identifiers.
const destinations = { family: "/settings/family", sleep: "/log", feeding: "/", test: "/" } as const;
type Kind = keyof typeof destinations;
const messages: Record<string, Record<Kind, string>> = {
  no: { family: "Nytt familievarsel", sleep: "Ny søvnoppdatering", feeding: "Ny påminnelse", test: "Varsler fungerer." },
  en: { family: "New family alert", sleep: "New sleep update", feeding: "New reminder", test: "Notifications are working." },
  da: { family: "Ny familiebesked", sleep: "Ny søvnopdatering", feeding: "Ny påmindelse", test: "Notifikationer virker." },
  sv: { family: "Nytt familjemeddelande", sleep: "Ny sömnuppdatering", feeding: "Ny påminnelse", test: "Aviseringar fungerar." },
  fi: { family: "Uusi perheviesti", sleep: "Uusi unipäivitys", feeding: "Uusi muistutus", test: "Ilmoitukset toimivat." },
  de: { family: "Neue Familiennachricht", sleep: "Neue Schlafaktualisierung", feeding: "Neue Erinnerung", test: "Benachrichtigungen funktionieren." },
  es: { family: "Nueva alerta familiar", sleep: "Nueva actualización del sueño", feeding: "Nuevo recordatorio", test: "Las notificaciones funcionan." },
  fr: { family: "Nouvelle alerte familiale", sleep: "Nouvelle mise à jour du sommeil", feeding: "Nouveau rappel", test: "Les notifications fonctionnent." },
  it: { family: "Nuovo avviso familiare", sleep: "Nuovo aggiornamento sul sonno", feeding: "Nuovo promemoria", test: "Le notifiche funzionano." },
  pl: { family: "Nowa wiadomość rodzinna", sleep: "Nowe informacje o śnie", feeding: "Nowe przypomnienie", test: "Powiadomienia działają." },
};

export function privateNotification(kind: Kind, language?: string) {
  const copy = language && Object.hasOwn(messages, language) ? messages[language] : messages.en;
  return { title: "Sleepy", body: copy[kind], url: destinations[kind] };
}

const events = {
  feeding: [["🍼 Tid for mat", "Det valgte tidsintervallet siden forrige måltid har gått."],
    ["🍼 Feeding reminder", "Your reminder interval since the last feed has passed."]],
  started: [["😴 Søvn startet", "En ny søvnøkt er registrert i søvnloggen."],
    ["😴 Sleep started", "A new sleep session was recorded in the sleep log."]],
  ended: [["☀️ Søvn avsluttet", "Åpne søvnloggen for å se hvor lenge søvnen varte."],
    ["☀️ Sleep ended", "Open the sleep log to see how long the session lasted."]],
  family: [["👨‍👩‍👧 Familievarsel", "Noen i familien har sendt deg et varsel."],
    ["👨‍👩‍👧 Family alert", "A family member sent you an alert."]],
} as const;

export function eventNotification(kind: Kind, language: string, enabled: unknown, event: string) {
  const fallback = privateNotification(kind, language);
  if (enabled !== true || (language !== "no" && language !== "en")) return fallback;
  const key = kind === "sleep" ? /^sleep:[^:]+:(started|ended)$/.exec(event)?.[1] : kind;
  if (key !== "feeding" && key !== "started" && key !== "ended" && key !== "family") return fallback;
  const [title, body] = events[key][language === "no" ? 0 : 1];
  return { ...fallback, title, body };
}
