import type { Language } from '../i18n';
export const why = {
  en: {"title":"Why this estimate?","days":"Comparable days","last":"Last sleep","delta":"Next nap vs. estimate before last nap","earlier":"earlier","later":"later"},
  no: {"title":"Hvorfor dette anslaget?","days":"Sammenlignbare dager","last":"Siste søvn","delta":"Neste lur mot anslaget før forrige lur","earlier":"tidligere","later":"senere"},
  da: {"title":"Hvorfor dette estimat?","days":"Sammenlignelige dage","last":"Sidste søvn","delta":"Næste lur i forhold til skønnet før sidste lur","earlier":"tidligere","later":"senere"},
  sv: {"title":"Varför denna uppskattning?","days":"Jämförbara dagar","last":"Senaste sömnen","delta":"Nästa vila jämfört med före förra vilan","earlier":"tidigare","later":"senare"},
  fi: {"title":"Mihin arvio perustuu?","days":"Vertailupäiviä","last":"Edellinen uni","delta":"Seuraava uni verrattuna edellistä unta edeltäneeseen arvioon","earlier":"aiemmin","later":"myöhemmin"},
  de: {"title":"Wie entsteht die Schätzung?","days":"Vergleichbare Tage","last":"Letzter Schlaf","delta":"Nächstes Nickerchen im Vergleich zur Schätzung vor dem letzten","earlier":"früher","later":"später"},
  es: {"title":"¿Por qué esta estimación?","days":"Días comparables","last":"Último sueño","delta":"Próxima siesta frente a la estimación anterior a la última siesta","earlier":"antes","later":"después"},
  fr: {"title":"Pourquoi cette estimation ?","days":"Jours comparables","last":"Dernier sommeil","delta":"Prochaine sieste par rapport à la prévision avant la dernière","earlier":"plus tôt","later":"plus tard"},
  it: {"title":"Come nasce la stima?","days":"Giorni simili","last":"Ultimo sonno","delta":"Prossimo riposo rispetto alla stima prima dell’ultimo","earlier":"prima","later":"dopo"},
  pl: {"title":"Skąd ta prognoza?","days":"Podobne dni","last":"Ostatni sen","delta":"Następna drzemka względem prognozy sprzed ostatniej","earlier":"wcześniej","later":"później"}
} satisfies Record<Language, Record<string,string>>;
