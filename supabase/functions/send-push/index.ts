// Retired legacy broadcast. No client or scheduler may address a legacy baby label.
export default {
  fetch(): Response {
    return new Response(null, { status: 410 });
  },
};
