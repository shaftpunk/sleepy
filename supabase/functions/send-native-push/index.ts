// Retired the legacy all-installations diagnostic. Production notifications
// use the shared dispatcher. Synthetic tests require the restricted lab.
export default { fetch: () => new Response(null, { status: 410 }) };
