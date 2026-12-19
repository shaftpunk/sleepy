const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Older clients may include message text. Never retain or forward it.
export function validateFamilyMessageRequest(payload: unknown): { babyId: string } | null {
  if (!payload || typeof payload !== "object" || !("baby_id" in payload) ||
      typeof payload.baby_id !== "string" || !UUID_PATTERN.test(payload.baby_id)) return null;
  return { babyId: payload.baby_id };
}
