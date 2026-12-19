import { Capacitor, registerPlugin } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { SLEEP_PREPARATION_LEAD_MS } from "../analytics/nextSleep";

type Receipt = { event: string; at: number };
type NativeRequest = Receipt & { title: string; body: string };

const native = registerPlugin<{
  getState(): Promise<{ pending?: { event?: string; at?: number; title: string; body: string }; delivered?: Receipt }>;
  schedule(options: NativeRequest): Promise<void>;
  cancel(): Promise<void>;
}>("SleepyPredictionReminder");
export const reminderAvailable = () => Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("SleepyPredictionReminder");
export const reminderKey = (user: string, baby: string) => "sleepy.onset.enabled." + user + "." + baby;
export const preferenceChanged = "sleepy:onset-preference";
export async function requestReminderPermission() {
  const status = await PushNotifications.checkPermissions();
  return status.receive === "granted" || (status.receive !== "denied" &&
    (await PushNotifications.requestPermissions()).receive === "granted");
}

type Candidate = { expires?: number; event: string; peak: number; title: string; body: string };
const pendingKey = "sleepy.onset.pending";
const passedKey = (event: string) => "sleepy.onset.trigger-passed." + event;
// Keep minor forecast jitter quiet, but correct shifts that meaningfully
// change the fixed ten-minute preparation lead.
const toleranceMs = 2 * 60000;
let queue = Promise.resolve();
let revision = 0;

function recordedSchedule(): Receipt | null {
  try {
    const value = JSON.parse(localStorage.getItem(pendingKey) ?? "null");
    return typeof value?.event === "string" && Number.isFinite(value.at) ? value : null;
  } catch {
    return null;
  }
}

function recordPassedTrigger(request?: { event?: string; at?: number } | null) {
  if (request?.event && request.at != null && request.at <= Date.now()) {
    // The notification might have been shown and dismissed or suppressed by iOS.
    localStorage.setItem(passedKey(request.event), "1");
  }
}

function alreadyIssued(event: string) {
  return localStorage.getItem(passedKey(event)) || localStorage.getItem("sleepy.onset.sent." + event);
}

function cancelPendingReminder() {
  return native.cancel().catch(() => native.cancel());
}

export function reconcileReminder(candidate: Candidate | null, isCurrent = () => true) {
  const version = ++revision;
  queue = queue.then(async () => {
    if (version !== revision || !reminderAvailable()) return;
    const { pending, delivered } = await native.getState();
    if (version !== revision) return;
    const previous = recordedSchedule();
    recordPassedTrigger(previous);
    recordPassedTrigger(pending);
    if (delivered) localStorage.setItem(passedKey(delivered.event), "1");

    // Legacy requests did not store their identity in the OS queue. Keep the
    // receipt only to avoid repeating a trigger that may already have fired.
    const at = candidate ? candidate.peak - SLEEP_PREPARATION_LEAD_MS : 0;
    const permitted = candidate && (await PushNotifications.checkPermissions().catch(() => null))?.receive === "granted";
    if (version !== revision || !isCurrent()) return;
    const eligible = candidate && permitted && at < (candidate.expires ?? Infinity) && at > Date.now() && !alreadyIssued(candidate.event);
    if (eligible && pending?.event === candidate.event && pending.at != null &&
      pending.at < (candidate.expires ?? Infinity) && pending.at > Date.now() && Math.abs(pending.at - at) < toleranceMs &&
      pending.title === candidate.title && pending.body === candidate.body) {
      localStorage.setItem(pendingKey, JSON.stringify({ event: candidate.event, at: pending.at }));
      return;
    }
    if (pending) {
      await cancelPendingReminder();
      // If cancellation raced the trigger, conservatively skip another alert.
      recordPassedTrigger(pending.event ? pending : previous);
    }
    localStorage.removeItem(pendingKey);
    if (!eligible || version !== revision || !isCurrent() || at <= Date.now() || alreadyIssued(candidate.event)) return;
    // Save the intent before crossing the bridge. iOS can accept and fire the
    // request even if the WebView dies before receiving the acknowledgement.
    localStorage.setItem(pendingKey, JSON.stringify({ event: candidate.event, at }));
    try {
      await native.schedule({ at, event: candidate.event, title: candidate.title, body: candidate.body });
    } catch (error) {
      localStorage.removeItem(pendingKey);
      throw error;
    }
    if (!isCurrent()) {
      await cancelPendingReminder();
      recordPassedTrigger({ event: candidate.event, at });
      localStorage.removeItem(pendingKey);
    }
  }).catch(error => console.warn("Sleep reminder reconciliation failed", error));
  return queue;
}

/**
 * A failed history read is not evidence that a forecast became ineligible.
 * Preserve only the already queued OS request for this exact account/baby
 * scope. This path never schedules, changes its trigger, or revives a receipt.
 */
export function preservePendingReminder(expectedEvent: string | null, isCurrent = () => true, expires = Infinity) {
  const version = ++revision;
  queue = queue.then(async () => {
    if (version !== revision || !reminderAvailable() || !isCurrent()) return;
    let state: Awaited<ReturnType<typeof native.getState>>;
    try { state = await native.getState(); }
    catch (error) {
      console.warn("Could not inspect queued sleep reminder", error);
      return;
    }
    if (version !== revision || !isCurrent()) return;
    const { pending, delivered } = state;
    if (delivered) localStorage.setItem(passedKey(delivered.event), "1");
    if (!pending) return;
    recordPassedTrigger(pending);
    if (!expectedEvent || pending.event !== expectedEvent || pending.at == null || pending.at >= expires || pending.at <= Date.now() ||
      alreadyIssued(pending.event!) || delivered?.event === pending.event) {
      await cancelPendingReminder();
      if (recordedSchedule()?.event === pending.event) localStorage.removeItem(pendingKey);
      return;
    }
    let permission;
    try { permission = await PushNotifications.checkPermissions(); }
    catch { return; } // Unknown permission state is not a reason to discard a valid OS request.
    if (version !== revision || !isCurrent()) return;
    if (permission.receive !== "granted") {
      await cancelPendingReminder();
      if (recordedSchedule()?.event === pending.event) localStorage.removeItem(pendingKey);
    }
  }).catch(error => console.warn("Sleep reminder preservation failed", error));
  return queue;
}
