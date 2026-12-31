exports.history = function (
  now = new Date(2026, 10, 16, 10, 15).getTime(),
  drop = false,
) {
  const at = (d, h, m = 0) => {
    const t = new Date(now);
    t.setDate(t.getDate() - d);
    t.setHours(h, m, 0, 0);
    return t.getTime();
  };
  const sessions = [];
  function add(startMs, endMs) {
    sessions.push({
      startMs,
      endMs,
      durationMin: (endMs - startMs) / 60000,
      id: String(startMs),
      sleepTypeRaw: "sleep",
      note: null,
      rate: null,
    });
  }
  for (let d = 35; d >= 0; d--) {
    add(at(d + 1, 19, 30), at(d, 7));
    const jitter = d ? (d % 5) * 3 : 0;
    add(at(d, 9, jitter), at(d, 10, jitter));
    if (!d) break;
    add(at(d, 12, 30 + jitter), at(d, 14, jitter));
    if (!drop || d > 7) add(at(d, 16, jitter), at(d, 16, 40 + jitter));
  }
  return { sessions, now, birth: "2026-05-16" };
};
