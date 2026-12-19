// No caller-provided text, data identifiers or dynamic URLs cross the push boundary.
export function privateNotification(kind: "family" | "sleep" | "feeding") {
  const destination = { family: "/settings/family", sleep: "/log", feeding: "/" } as const;
  const message = {
    family: "Nytt familievarsel / New family alert",
    sleep: "Ny søvnoppdatering / New sleep update",
    feeding: "Ny påminnelse / New reminder",
  } as const;
  return { title: "Sleepy", body: message[kind], url: destination[kind] };
}
