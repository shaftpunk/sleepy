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
