export const prefix = "sleepy:settle:1:";
export function keys(namespace = prefix) {
  try { return Object.keys(localStorage).filter(k => k.startsWith(namespace)); }
  catch { return []; }
}

export function clearOtherAccounts(owner?: string) {
  // A sign-out can occur before the optional prediction chunk has ever loaded.
  for (const namespace of [prefix,"sleepy:prediction:v1:"]) {
    for (const key of keys(namespace)) {
      if (owner && key.startsWith(namespace+owner+":")) continue;
      try { localStorage.removeItem(key); } catch { /* Blocked storage */ }
    }
  }
}

export function hasPendingSettling() {
  return keys().some(key => {
    try {
      const state = JSON.parse(localStorage.getItem(key) ?? "null");
      return state?.queue?.length || state?.conflict?.length;
    } catch { return false; }
  });
}
