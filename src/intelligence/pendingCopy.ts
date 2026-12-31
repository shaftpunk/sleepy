import type { Language } from "../i18n";
export const pendingCopy = {
  en: {
    signout:
      "Signing out deletes unsynced tracking entries on this device. Continue?",
    discard: "Discard this unsynced entry?",
    sync: "Save when online",
  },
  no: {
    signout:
      "Utlogging sletter usynkroniserte registreringer på enheten. Fortsette?",
    discard: "Slette denne usynkroniserte registreringen?",
    sync: "Lagre når du er på nett",
  },
  da: {
    signout: "Log ud og slet usynkroniserede registreringer på enheden?",
    discard: "Slet denne usynkroniserede post?",
    sync: "Gem når du er online",
  },
  sv: {
    signout: "Utloggning raderar osynkade poster på enheten. Fortsätta?",
    discard: "Ta bort den osynkade posten?",
    sync: "Spara när du är online",
  },
  fi: {
    signout:
      "Uloskirjautuminen poistaa synkronoimattomat merkinnät laitteelta. Jatketaanko?",
    discard: "Poistetaanko synkronoimaton merkintä?",
    sync: "Tallenna verkossa",
  },
  de: {
    signout:
      "Beim Abmelden werden nicht synchronisierte Einträge auf diesem Gerät gelöscht. Fortfahren?",
    discard: "Diesen nicht synchronisierten Eintrag löschen?",
    sync: "Online speichern",
  },
  es: {
    signout:
      "Al salir se borrarán los registros sin sincronizar de este dispositivo. ¿Continuar?",
    discard: "¿Eliminar este registro sin sincronizar?",
    sync: "Guardar con conexión",
  },
  fr: {
    signout:
      "La déconnexion supprime les entrées non synchronisées de cet appareil. Continuer ?",
    discard: "Supprimer cette entrée non synchronisée ?",
    sync: "Enregistrer en ligne",
  },
  it: {
    signout:
      "Uscendo elimini le voci non sincronizzate dal dispositivo. Continuare?",
    discard: "Eliminare questa voce non sincronizzata?",
    sync: "Salva online",
  },
  pl: {
    signout:
      "Wylogowanie usunie niezsynchronizowane wpisy z urządzenia. Kontynuować?",
    discard: "Usunąć ten niezsynchronizowany wpis?",
    sync: "Zapisz po połączeniu",
  },
} satisfies Record<Language, Record<string, string>>;
