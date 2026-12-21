import { useState } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { htmlLang, useTranslation, type Language } from "../i18n";
import { useAppStore } from "../stores/appStore";
import { supabase } from "../lib/supabase";
import { nativePushInstallationProof } from "../services/nativePushService";

const labels: Record<Language, string[]> = {
  en: ["Same iPhone: prefer the app", "Create a code in the app and enter it in the web app on this iPhone within 5 minutes.", "Create code","Pair","Unpair","Done","Check sign-in and active notifications."],
  no: ["Samme iPhone: foretrekk appen","Lag en kode i appen og skriv den inn i nettappen på denne iPhonen innen 5 minutter.","Lag kode","Koble til","Koble fra","Ferdig","Sjekk innlogging og aktive varsler."],
  da: ["Samme iPhone: foretræk appen","Opret en kode i appen, og indtast den i webappen på denne iPhone inden for 5 minutter.","Opret kode","Tilknyt","Fjern tilknytning","Udført","Tjek login og aktive notifikationer."],
  sv: ["Samma iPhone: prioritera appen","Skapa en kod i appen och ange den i webbappen på denna iPhone inom 5 minuter.","Skapa kod","Koppla","Koppla från","Klart","Kontrollera inloggning och aktiva aviseringar."],
  fi: ["Sama iPhone: suosi sovellusta","Luo koodi sovelluksessa ja syötä se tämän iPhonen verkkosovellukseen 5 minuutissa.","Luo koodi","Yhdistä","Poista yhteys","Valmis","Tarkista kirjautuminen ja ilmoitukset."],
  de: ["Gleiches iPhone: App bevorzugen","Erstelle in der App einen Code und gib ihn innerhalb von 5 Minuten in der Web-App auf diesem iPhone ein.","Code erstellen","Verbinden","Trennen","Fertig","Anmeldung und Mitteilungen prüfen."],
  es: ["Mismo iPhone: priorizar la app","Crea un código en la app e introdúcelo en la app web de este iPhone en 5 minutos.","Crear código","Vincular","Desvincular","Listo","Comprueba la sesión y las notificaciones."],
  fr: ["Même iPhone : privilégier l’app","Créez un code dans l’app et saisissez-le dans l’app web de cet iPhone dans les 5 minutes.","Créer un code","Associer","Dissocier","Terminé","Vérifiez la connexion et les notifications."],
  it: ["Stesso iPhone: preferisci l’app","Crea un codice nell’app e inseriscilo nell’app web di questo iPhone entro 5 minuti.","Crea codice","Associa","Dissocia","Fatto","Verifica accesso e notifiche."],
  pl: ["Ten sam iPhone: preferuj aplikację","Utwórz kod w aplikacji i wpisz go w aplikacji internetowej na tym iPhonie w ciągu 5 minut.","Utwórz kod","Połącz","Rozłącz","Gotowe","Sprawdź logowanie i powiadomienia."],
};

const ios = Capacitor.getPlatform() === "ios";
const bridge = registerPlugin<{
  visibleSources(): Promise<{sources:{channel:string;at:number}[]}>;
  testNotice(options: { eventId: string; body: string }): Promise<void>;
  testReceipt(options: { eventId: string }): Promise<{ count: number; channel?: string; at?: number }>;
}>("SleepyPredictionReminder");

async function currentEndpoint() {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) throw Error();
  return subscription.endpoint;
}

export default function NotificationDevices({tester,account}: {tester: boolean;account:string}) {
  const language = useAppStore(s => s.language);
  const [heading, help, create, pair, unlink, done, failed] = labels[language];
  const [code,setCode] = useState("");
  const [status,setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  const [sources,setSources] = useState("");
  const [authorized,setAuthorized] = useState(false);
  async function connect(remove = false) {
    setBusy(true);
    try {
      const {data,error} = ios
        ? await supabase.rpc("notification_link",nativePushInstallationProof())
        : await supabase.rpc("notification_pair",{p_endpoint:await currentEndpoint(), p_code:remove ? null : code.trim()});
      if (error || !data) throw Error();
      setCode(ios ? data : "");
      setStatus(done);
    } catch { setStatus(failed); } finally { setBusy(false); }
  }
  return <>
    {(ios || /iPhone|iPad/.test(navigator.userAgent)) && <details className="notification-settings__card">
      <summary>{heading}</summary><p>{help}</p>
      <input aria-label={help} autoComplete="off" readOnly={ios} value={code} maxLength={36}
        onChange={e => setCode(e.target.value)} style={{width:"100%"}}/>
      <button type="button" disabled={busy || (!ios && !code)} onClick={()=>void connect()}>{ios ? create : pair}</button>
      {!ios && <button type="button" disabled={busy} onClick={()=>void connect(true)}>{unlink}</button>}
      <p role="status">{status}</p>
    </details>}
    {ios && <div className="notification-settings__card">
      <button type="button" onClick={async () => {
        try {
          const {sources: rows} = await bridge.visibleSources();
          setSources(rows.map(row => row.channel+" · "+new Date(row.at).toISOString()).join(" / ") || "0");
        } catch { setSources("—"); }
      }}>{{ no:"Vis varselkilder", en:"Show notification sources", da:"Vis notifikationskilder",
        sv:"Visa aviseringskällor", fi:"Näytä ilmoitusten lähteet", de:"Mitteilungsquellen anzeigen",
        es:"Ver fuentes de notificaciones", fr:"Afficher les sources des notifications",
        it:"Mostra origini delle notifiche", pl:"Pokaż źródła powiadomień" }[language]}</button>
      <p role="status">{sources}</p>
    </div>}
    {tester && (authorized ? <Lab language={language} storageKey={"sleepy.lab."+account}/> :
      <button type="button" onClick={async ()=>{
        const {data,error} = await supabase.functions.invoke("notification-lab",{body:{check:true}});
        setAuthorized(!error && data?.authorized === true);
      }}>Open notification lab</button>)}
  </>;
}

type Report = { type:string; channel:string; eventId:string; language:string; title:string; body:string; timestamp:string; result:string };
const widgets = import.meta.glob("../../ios/App/SleepyWidgets/*.lproj/Localizable.strings",{query:"?raw",import:"default"});
function Lab({language,storageKey}: {language:Language;storageKey:string}) {
  const {t} = useTranslation();
  const [channel,setChannel] = useState(ios ? "apns" : "web");
  const [busy,setBusy] = useState(false);
  const [report,showReport] = useState<Report|undefined>(() => {
    try {
      const last = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      return last && Date.now()-Date.parse(last.timestamp)<86400000 ? last : undefined;
    } catch { return undefined; }
  });
  function setReport(row:Report) {
    showReport(row);
    try { localStorage.setItem(storageKey,JSON.stringify(row)); } catch { /* optional synthetic receipt */ }
  }
  const [delay,setDelay] = useState(false);
  const [receipt,setReceipt] = useState("");
  async function run(type:string,via:string) {
    const eventId = crypto.randomUUID();
    setBusy(true);
    setReceipt("");
    setReport({type,channel:via,eventId,language,title:"Sleepy",body:"—",timestamp:new Date().toISOString(),result:"Pending or unconfirmed"});
    try {
      const target = via === "apns" ? {installationId:nativePushInstallationProof().p_installation_id} :
        via === "web" ? {endpointHash:Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
          new TextEncoder().encode(await currentEndpoint()))),b=>b.toString(16).padStart(2,"0")).join("")} : {};
      const {data,error} = await supabase.functions.invoke<Report>("notification-lab",{body:{type,channel:via,eventId,delay,...target}});
      if (error || !data || data.eventId !== eventId) throw Error();
      if (via === "local") {
        if (type === "onset") { data.body = t("onsetReminder.body"); data.language = language; }
        data.title = "Sleepy · LOCAL · "+eventId.slice(0,8);
        await bridge.testNotice({eventId,body:data.body});
        data.result = "Scheduled in 15 seconds";
      } else if (via === "preview") {
        const locale = htmlLang(language);
        const strings = String(await widgets["../../ios/App/SleepyWidgets/"+locale+".lproj/Localizable.strings"]());
        const key = type === "island" ? "sleep_activity" : type === "activity" ? "sleep_session_active" : "wake_unconfirmed";
        data.body = strings.split("\n").find(line=>line.startsWith('"'+key+'"'))?.split('"')[3] ?? "";
        data.language = language;
        data.result = "Copy preview only";
      }
      setReport(data);
    } catch {
      setReport({type,channel:via,eventId,language,title:"—",body:"—",timestamp:new Date().toISOString(),result:"Unavailable or unconfirmed. Check authorization, registration and cooldown."});
    } finally { setBusy(false); }
  }
  async function check(row:Report) {
    try {
      if (row.channel === "web") {
        const reg = await navigator.serviceWorker.getRegistration();
        const matches = await reg?.getNotifications({tag:"sleepy.lab."+row.eventId});
        setReceipt(matches?.length ? "Web alerts visible: "+matches.length+" · observed "+new Date().toISOString() : "No visible receipt");
      } else {
        const item = await bridge.testReceipt({eventId:row.eventId});
        setReceipt(item.at ? item.channel+" × "+item.count+" · delivered "+new Date(item.at).toISOString() : "No visible receipt");
      }
    } catch { setReceipt("Receipt unavailable"); }
  }
  return <section className="notification-settings__card" style={{overflowWrap:"anywhere"}}>
    <h3>Notification lab · this installation only</h3>
    <p>Wait five seconds between actions. Provider acceptance does not confirm delivery.</p>
    <select aria-label="Transport" value={channel} onChange={e=>setChannel(e.target.value)}>
      {ios ? <><option value="apns">APNs</option><option value="local">Local · 15 s</option></> : <option value="web">Web Push</option>}
    </select>
    {channel !== "local" && <label><input type="checkbox" checked={delay} onChange={e=>setDelay(e.target.checked)}/> Delay remote test 12 seconds</label>}
    <fieldset disabled={busy}><legend>Synthetic events</legend>
      {["feeding","sleep-start","sleep-end","family","test"].map(type=>
        <button type="button" key={type} onClick={()=>void run(type,channel)}>{type}</button>)}
      {ios && <button type="button" onClick={()=>void run("onset","local")}>Nap preparation · local</button>}
      {["activity","island","wake-error"].map(type=><button key={type} type="button" onClick={()=>void run(type,"preview")}>{type} preview</button>)}
    </fieldset>
    {report && <div role="status">
      <p>{report.type} · {report.channel} · {report.language}</p>
      <strong>{report.title}</strong><p>{report.body}</p>
      <p>{report.eventId}</p><p>Attempt · {report.timestamp} · {report.result}</p>
      {report.channel !== "preview" && <button type="button" onClick={()=>void check(report)}>Check visible receipt</button>}
      <p>{receipt}</p>
    </div>}
  </section>;
}
