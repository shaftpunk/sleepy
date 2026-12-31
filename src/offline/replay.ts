import type { Entry } from "./queue";
import type { HouseholdContext } from "../households/context";
import { supabase } from "../lib/supabase";
import { getHouseholdCandidates } from "../services/householdContextService";
import { endSleep } from "../services/endSleepCommand";
import { sessionGeneration } from "../auth/sessionLifecycle";

export async function replay(
  scope: HouseholdContext,
  { key, change: c }: Entry,
) {
  const { babyId, userId, householdId } = scope;
  const generation = sessionGeneration();
  const access = await getHouseholdCandidates(userId, babyId);
  const check = async () => {
    const { data } = await supabase.auth.getSession();
    if (
      generation !== sessionGeneration() ||
      data.session?.user.id !== userId ||
      !access.some((a) => a.id === householdId && a.role !== "viewer")
    )
      throw Error("Access");
  };
  await check();
  if (c.kind === "wake") {
    const { data } = await supabase
      .from("sleep")
      .select("starttime")
      .eq("baby_id", babyId)
      .eq("id", c.id)
      .single();
    if (!data || Date.parse(data.starttime) !== Date.parse(c.start))
      throw Error("Conflict");
    await check();
    const row = await endSleep(c.id, c.end);
    if (Date.parse(row.endtime!) !== Date.parse(c.end)) throw Error("Conflict");
    return;
  }
  const table = c.kind === "diaper" ? "diaper_changes" : c.kind;
  if (c.kind === "feed" && c.values.baby_id !== babyId) throw Error("Scope");
  const fields =
    c.kind === "diaper"
      ? { type: c.type, changed_at: c.at }
      : c.kind === "feed"
        ? { ...c.values, updated_by_user_id: userId }
        : {
            starttime: c.start,
            endtime: c.end,
            rate: c.rate ?? null,
            updated_by_user_id: userId,
            durationminutes: c.end
              ? Math.round((Date.parse(c.end) - Date.parse(c.start)) / 60000)
              : null,
          };
  if (c.kind === "sleep") {
    const query = supabase
      .from("sleep")
      .select("id")
      .eq("baby_id", babyId)
      .is("deleted_at", null)
      .neq("id", c.edit?.id ?? key)
      .or("endtime.is.null,endtime.gt." + c.start);
    const { data, error } = await (
      c.end ? query.lt("starttime", c.end) : query
    ).limit(1);
    if (error || data?.length) throw Error("Overlap");
    await check();
  }
  if (c.edit) {
    const q = supabase
      .from(table)
      .update(
        c.kind === "diaper"
          ? fields
          : { ...fields, updated_at: new Date().toISOString() },
      )
      .eq("id", c.edit.id)
      .eq("baby_id", babyId);
    const result =
      "updated" in c.edit
        ? q.eq("updated_at", c.edit.updated).is("deleted_at", null)
        : q.eq("changed_at", c.edit.at).eq("type", c.edit.type);
    const { error } = await result.select("id").single();
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from(table)
      .insert({
        ...fields,
        id: key,
        baby_id: babyId,
        ...(c.kind === "diaper" ? {} : { created_by_user_id: userId }),
        ...(c.kind === "sleep" ? { sleep_type: "sleep" } : {}),
      })
      .select("id")
      .single();
    if (error?.code === "23505") {
      // An earlier attempt may have committed before a response or local acknowledgement was lost.
      const { data } = await supabase
        .from(table)
        .select("*")
        .eq("baby_id", babyId)
        .eq("id", key)
        .single();
      const matches =
        data &&
        !data.deleted_at &&
        Object.entries(fields).every(([k, v]) =>
          ["starttime", "endtime", "changed_at"].includes(k) &&
          typeof v === "string"
            ? Date.parse(data[k]) === Date.parse(v)
            : data[k] === v,
        );
      if (matches) return;
    }
    if (error) throw error;
  }
}
