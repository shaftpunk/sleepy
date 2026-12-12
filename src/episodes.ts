export type Gap = {
  baby_id: string;
  sleep_id: string;
  previous_id: string;
  wake: string;
  onset: string;
  began: string;
  endtime: string | null;
  continued: boolean | null;
  revision: string | null;
};
export type Question = Pick<
  Gap,
  "baby_id" | "sleep_id" | "previous_id" | "wake" | "onset" | "revision"
>;
export function shortGap(wake: string, onset: string) {
  const ms = Date.parse(onset) - Date.parse(wake);
  return ms >= 0 && ms < 1200000;
}
export function episode(rows: Gap[], id: string, now = Date.now()) {
  const links = rows.filter((x) => x.continued);
  let first = id;
  for (let i = 0; i < links.length; i++) {
    const prev = links.find((x) => x.sleep_id === first);
    if (!prev) break;
    first = prev.previous_id;
  }
  const chain: Gap[] = [];
  for (let i = 0; i < links.length; i++) {
    const next = links.find((x) => x.previous_id === first);
    if (!next) break;
    chain.push(next);
    first = next.sleep_id;
  }
  if (!chain.length) return;
  const start = Date.parse(chain[0].began),
    last = chain.at(-1)!;
  const end = last.endtime ? Date.parse(last.endtime) : now;
  const awake = chain.reduce(
    (n, x) => n + Date.parse(x.onset) - Date.parse(x.wake),
    0,
  );
  return { start, end, awake, sleep: end - start - awake, chain };
}
