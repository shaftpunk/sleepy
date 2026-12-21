// Node 24 only. No environment, device APIs, subscriptions, credentials or network.
import { readFileSync } from "node:fs";
import { privateNotification } from "../supabase/functions/_shared/privateNotification.ts";

const [event, language = "en"] = process.argv.slice(2);
const events = new Map([
  ["feeding", "feeding"], ["family", "family"], ["sleep-start", "sleep"],
  ["sleep-end", "sleep"], ["test", "test"], ["onset", "local"],
  ["activity", "widget"], ["island", "widget"], ["wake-error", "widget"],
]);
if (!events.has(event) || !["no","en","da","sv","fi","de","es","fr","it","pl"].includes(language)) {
  throw Error("Choose " + [...events.keys()].join("|") + " and no|en|da|sv|fi|de|es|fr|it|pl");
}
const kind = events.get(event);
const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
let body;
if (kind === "local") {
  body = source("src/i18n/" + language + ".ts").match(/onsetReminder:\s*\{[^}]*body:\s*"([^"]+)"/)?.[1];
} else if (kind === "widget") {
  const locale = language === "no" ? "nb" : language;
  const strings = source("ios/App/SleepyWidgets/" + locale + ".lproj/Localizable.strings");
  const key = event === "wake-error" ? "wake_unconfirmed" : event === "island" ? "sleep_activity" : "sleep_session_active";
  body = strings.split("\n").find(line => line.startsWith('"' + key + '"'))?.split('"')[3];
} else {
  body = privateNotification(kind, language).body;
}
if (!body) throw Error("Missing fixture translation");
// Only static translations from the repo can reach stdout.
console.log("Offline preview · " + event + " · " + language + "\nSleepy\n" + body);
