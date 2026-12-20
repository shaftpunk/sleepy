import { supabase } from "../lib/supabase";
import { useAppStore } from "../stores/appStore";
import { translate, type TranslationKey } from "../i18n";
import { notifySleepPresentationChanged, remoteSleepRevision, sleepPresentationRevision } from "./sleepPresentationEvents";
import { endSleep } from "./endSleepCommand";
import { sessionGeneration } from "../auth/sessionLifecycle";
const activePresentationReads = new Map<string, number>();

function t(key: TranslationKey): string {
  return translate(useAppStore.getState().language, key);
}

export type SleepRecord = {
  id: string;

  // Sleepy 3.0
  baby_id: string;
  created_by_user_id: string | null;
  updated_by_user_id: string | null;
  deleted_at: string | null;
  deleted_by_user_id: string | null;

  sleep_type: string;

  rate: string | null;

  starttime: string;
  endtime: string | null;

  durationminutes: number | null;

  note?: string | null;

  created_at?: string;
  updated_at?: string;
};

export type SleepInput = {
  baby_id: string;

  starttime: string;
  endtime: string;

  rate?: string | null;
  note?: string | null;
};

function calculateMinutes(
  starttime: string,
  endtime: string,
) {
  return Math.max(
    0,
    Math.round(
      (
        new Date(endtime).getTime() -
        new Date(starttime).getTime()
      ) / 60000,
    ),
  );
}

async function getCurrentUserId(): Promise<string> {
  // The persisted session (refreshed by supabase-js when expired) identifies the
  // writer; RLS still verifies the JWT on the write itself. getUser() added a
  // network round trip to Auth before every sleep write.
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error) {
    throw error;
  }

  const user = session?.user;
  if (!user) {
    throw new Error(t("errors.mustBeLoggedIn"));
  }

  return user.id;
}

export async function startSleep(
  babyId: string,
  minutesAgo = 0,
  onCreated?: (sleep: SleepRecord) => void,
) {
  // Anchor to the click time, before the asynchronous checks.
  const started = new Date(Date.now() - minutesAgo * 60000);
  if (!Number.isSafeInteger(minutesAgo) || minutesAgo < 0 || !Number.isFinite(started.getTime())) {
    throw new Error(t("sleepStart.invalid"));
  }
  const current =
    await getActiveSleep(babyId);

  if (current) {
    return current;
  }

  if (minutesAgo > 0) {
    const previous = await getLastCompletedSleep(babyId);
    if (previous?.endtime && started.getTime() < Date.parse(previous.endtime)) {
      throw new Error(t("sleepStart.overlap"));
    }
  }

  const userId =
    await getCurrentUserId();

  const {
    data,
    error,
  } = await supabase
    .from("sleep")
    .insert({
      baby_id: babyId,

      sleep_type: "sleep",

      starttime: started.toISOString(),

      endtime: null,

      durationminutes: null,

      created_by_user_id:
        userId,

      updated_by_user_id:
        userId,

      deleted_at: null,
      deleted_by_user_id: null,
    })
    .select()
    .single();

  if (error) {
    throw error;
  }

  notifySleepPresentationChanged({ rows: [data as SleepRecord] });
  onCreated?.(data as SleepRecord);
  return data as SleepRecord;
}

export async function stopSleep(
  sleepId: string,
  starttime: string,
  minutesAgo = 0,
  onEnded?: (sleep: SleepRecord) => void,
) {
  // Anchor to the click time, before the asynchronous checks (mirrors startSleep).
  const ended = new Date(Date.now() - minutesAgo * 60000);
  if (!Number.isSafeInteger(minutesAgo) || minutesAgo < 0 || !Number.isFinite(ended.getTime())) {
    throw new Error(t("sleepStart.invalid"));
  }

  if (ended.getTime() <= new Date(starttime).getTime()) {
    throw new Error(t("errors.endTimeAfterStart"));
  }

  const row = await endSleep(sleepId, ended.toISOString());
  // The command returns the original end time on an idempotent retry.
  if (row.endtime && Date.parse(row.endtime) === ended.getTime()) onEnded?.(row);
  return row;
}

export async function undoSleepAction(row: SleepRecord) {
  const user = await getCurrentUserId();
  const conflict = () => new Error(t("care.failed"));
  if (row.updated_by_user_id !== user) throw conflict();
  if (row.endtime) {
    const [active, latest] = await Promise.all([getActiveSleep(row.baby_id), getLastCompletedSleep(row.baby_id)]);
    if (active || latest?.id !== row.id) throw conflict();
  }
  const now = new Date().toISOString();
  const fields = row.endtime ? { endtime: null, durationminutes: null }
    : { deleted_at: now, deleted_by_user_id: user };
  let query = supabase.from("sleep").update({ ...fields, updated_at: now, updated_by_user_id: user })
    .eq("id", row.id).eq("baby_id", row.baby_id).eq("starttime", row.starttime)
    .eq("updated_by_user_id", user).is("deleted_at", null);
  query = row.updated_at ? query.eq("updated_at", row.updated_at) : query.is("updated_at", null);
  query = row.endtime ? query.eq("endtime", row.endtime) : query.is("endtime", null);
  const { data, error } = await query.select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw conflict();
  // The guarded update succeeded, so the row is exactly the receipt plus fields.
  notifySleepPresentationChanged(row.endtime
    ? { rows: [{ ...row, ...fields, updated_at: now, updated_by_user_id: user } as SleepRecord] }
    : { removedIds: [row.id] });
}

export async function resumeSleep(
  sleep: SleepRecord,
) {
  const current =
    await getActiveSleep(
      sleep.baby_id,
    );

  if (current && current.id !== sleep.id) {
    throw new Error(t("errors.sleepAlreadyActive"));
  }

  if (!sleep.endtime) {
    return sleep;
  }

  const userId =
    await getCurrentUserId();

  const {
    data,
    error,
  } = await supabase
    .from("sleep")
    .update({
      endtime: null,
      durationminutes: null,

      updated_by_user_id:
        userId,

      updated_at:
        new Date().toISOString(),
    })
    .eq("id", sleep.id)
    .eq("baby_id", sleep.baby_id)
    .is("deleted_at", null)
    .not("endtime", "is", null)
    .select()
    .single();

  if (error) {
    throw error;
  }

  notifySleepPresentationChanged({ rows: [data as SleepRecord] });
  return data as SleepRecord;
}

export async function createManualSleep(
  input: SleepInput,
) {
  if (
    new Date(input.endtime).getTime() <=
    new Date(input.starttime).getTime()
  ) {
    throw new Error(
      t("errors.endTimeAfterStart"),
    );
  }

  const userId =
    await getCurrentUserId();

  const {
    data,
    error,
  } = await supabase
    .from("sleep")
    .insert({
      baby_id:
        input.baby_id,

      sleep_type:
        "sleep",

      rate:
        input.rate ?? null,

      starttime:
        input.starttime,

      endtime:
        input.endtime,

      durationminutes:
        calculateMinutes(
          input.starttime,
          input.endtime,
        ),

      note:
        input.note ?? null,

      created_by_user_id:
        userId,

      updated_by_user_id:
        userId,

      deleted_at: null,
      deleted_by_user_id: null,
    })
    .select()
    .single();

  if (error) {
    throw error;
  }

  notifySleepPresentationChanged({ rows: [data as SleepRecord] });
  return data as SleepRecord;
}

export async function updateActiveSleepStart(sleep: SleepRecord, starttime: string) {
  const start = Date.parse(starttime);
  if (!(start <= Date.now())) throw new Error(t("errors.endTimeAfterStart"));
  const previous = await getLastCompletedSleep(sleep.baby_id);
  if (previous?.endtime && start < Date.parse(previous.endtime)) throw new Error(t("sleepStart.overlap"));

  const userId = await getCurrentUserId();
  const { data, error } = await supabase.from("sleep")
    .update({ starttime, updated_by_user_id: userId, updated_at: new Date().toISOString() })
    .eq("id", sleep.id).eq("baby_id", sleep.baby_id).eq("starttime", sleep.starttime)
    .is("endtime", null).is("deleted_at", null).select().single();
  if (error) throw error;
  notifySleepPresentationChanged({ rows: [data as SleepRecord] });
  return data as SleepRecord;
}

export async function updateSleep(
  id: string,
  starttime: string,
  endtime: string,
  rate?: string | null,
) {
  if (
    new Date(endtime).getTime() <=
    new Date(starttime).getTime()
  ) {
    throw new Error(
      t("errors.endTimeAfterStart"),
    );
  }

  const userId =
    await getCurrentUserId();

  const {
    data,
    error,
  } = await supabase
    .from("sleep")
    .update({
      starttime,
      endtime,

      durationminutes:
        calculateMinutes(
          starttime,
          endtime,
        ),

      ...(rate !== undefined
        ? { rate }
        : {}),

      updated_by_user_id:
        userId,

      updated_at:
        new Date().toISOString(),
    })
    .eq("id", id)
    .is("deleted_at", null)
    .select()
    .single();

  if (error) {
    throw error;
  }

  notifySleepPresentationChanged({ rows: [data as SleepRecord] });
  return data as SleepRecord;
}

/**
 * Soft delete.
 *
 * The sleep record remains in the database
 * for audit/history purposes.
 */
export async function deleteSleep(
  id: string,
) {
  const userId =
    await getCurrentUserId();

  const now =
    new Date().toISOString();

  const {
    error,
  } = await supabase
    .from("sleep")
    .update({
      deleted_at: now,
      deleted_by_user_id:
        userId,
      updated_by_user_id:
        userId,
      updated_at: now,
    })
    .eq("id", id)
    .is("deleted_at", null);

  if (error) {
    throw error;
  }

  notifySleepPresentationChanged({ removedIds: [id] });
}

/**
 * Existing database RPC.
 *
 * We keep this call for now.
 * The underlying function will be reviewed
 * separately for Sleepy 3.0.
 */
export async function splitSleep(
  id: string,
  splitTime: string,
) {
  const {
    data,
    error,
  } = await supabase
    .rpc(
      "split_sleep_session",
      {
        p_sleep_id: id,
        p_split_time: splitTime,
      },
    );

  if (error) {
    throw error;
  }

  // split_sleep_session's return shape is not versioned in this repository, so
  // listeners re-read instead of trusting it as a complete patch.
  notifySleepPresentationChanged();
  return (
    data ?? []
  ) as SleepRecord[];
}

const activeReads = new Map<string, Promise<{ data: unknown; error: unknown }>>();
function readActiveSleep(babyId: string, generation: number, writeRevision: number) {
  // Identical reads started in the same session, local write revision and
  // remote change revision share one request. A local write or a Realtime
  // change in between starts a new read, so no caller can receive a result that
  // predates the change it is reacting to.
  const key = generation + ":" + writeRevision + ":" + remoteSleepRevision(babyId) + ":" + babyId;
  let pending = activeReads.get(key);
  if (!pending) {
    pending = Promise.resolve(supabase
    .from("sleep")
    .select("*")
    .eq(
      "baby_id",
      babyId,
    )
    .is(
      "deleted_at",
      null,
    )
    .is(
      "endtime",
      null,
    )
    .order(
      "starttime",
      {
        ascending: false,
      },
    )
    .limit(1)
    .maybeSingle()).then(result => ({ data: result.data, error: result.error }));
    const shared = pending;
    activeReads.set(key, shared);
    void shared.finally(() => { if (activeReads.get(key) === shared) activeReads.delete(key); }).catch(() => {});
  }
  return pending;
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error("Aborted"));
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason ?? new Error("Aborted"));
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export async function getActiveSleep(
  babyId: string,
  options: { notifyPresentation?: boolean; signal?: AbortSignal } = {},
) {
  const generation = sessionGeneration(), writeRevision = sleepPresentationRevision();
  const readRevision = (activePresentationReads.get(babyId) ?? 0) + 1;
  if (options.notifyPresentation !== false) activePresentationReads.set(babyId, readRevision);
  const { data, error } = await abortable(readActiveSleep(babyId, generation, writeRevision), options.signal);

  if (error) {
    throw error;
  }

  const row = data as SleepRecord | null;
  // Share the same authoritative knowledge Home just received. Cleanup must
  // not depend on a second independent request succeeding on foreground.
  if (options.notifyPresentation !== false && writeRevision === sleepPresentationRevision() && readRevision === activePresentationReads.get(babyId) &&
      (!row || (row.baby_id === babyId && !row.endtime && !row.deleted_at))) {
    notifySleepPresentationChanged({ snapshot: { babyId, activeSleepId: row?.id ?? null, generation } });
  }
  return row;
}

export async function getLastCompletedSleep(
  babyId: string,
) {
  const {
    data,
    error,
  } = await supabase
    .from("sleep")
    .select("*")
    .eq(
      "baby_id",
      babyId,
    )
    .is(
      "deleted_at",
      null,
    )
    .not(
      "endtime",
      "is",
      null,
    )
    .order(
      "endtime",
      {
        ascending: false,
      },
    )
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as SleepRecord | null;
}

export async function getRecentSleeps(
  babyId: string,
  limit = 20,
) {
  const {
    data,
    error,
  } = await supabase
    .from("sleep")
    .select("*")
    .eq(
      "baby_id",
      babyId,
    )
    .is(
      "deleted_at",
      null,
    )
    .not(
      "endtime",
      "is",
      null,
    )
    .order(
      "starttime",
      {
        ascending: false,
      },
    )
    .limit(limit);

  if (error) {
    throw error;
  }

  return (
    data ?? []
  ) as SleepRecord[];
}

// Fetches every non-deleted sleep row for a child. Supabase projects often
// cap one response at 1,000 rows, so exports are paginated rather than
// silently truncating older history. Active sessions are included.
export async function getAllSleeps(
  babyId: string,
): Promise<SleepRecord[]> {
  const pageSize = 1000;
  const sleeps: SleepRecord[] = [];

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("sleep")
      .select("*")
      .eq("baby_id", babyId)
      .is("deleted_at", null)
      .order("starttime", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;

    const page = (data ?? []) as SleepRecord[];
    sleeps.push(...page);

    if (page.length < pageSize) break;
  }

  return sleeps;
}

export async function getSleepsFromDate(
  babyId: string,
  fromDate: string,
) {
  const {
    data,
    error,
  } = await supabase
    .from("sleep")
    .select("*")
    .eq(
      "baby_id",
      babyId,
    )
    .is(
      "deleted_at",
      null,
    )
    .gte(
      "starttime",
      fromDate,
    )
    .order(
      "starttime",
      {
        ascending: true,
      },
    );

  if (error) {
    throw error;
  }

  return (
    data ?? []
  ) as SleepRecord[];
}

export async function getSleepsOverlappingPeriod(
  babyId: string,
  fromDate: string,
  toDate: string,
  page?: { offset: number; size: number },
) {
  const query = supabase
    .from("sleep")
    .select("*")
    .eq(
      "baby_id",
      babyId,
    )
    .is(
      "deleted_at",
      null,
    )
    .lt(
      "starttime",
      toDate,
    )
    .or(
      `endtime.is.null,endtime.gt.${fromDate}`,
    )
    .order(
      "starttime",
      {
        ascending: true,
      },
    );
  const { data, error } = await (page
    ? query.order("id").range(page.offset, page.offset + page.size - 1)
    : query);

  if (error) {
    throw error;
  }

  return (
    data ?? []
  ) as SleepRecord[];
}
