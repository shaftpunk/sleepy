export const prefix = "sleepy:settle:1:";
export function keys() {
  try { return Object.keys(localStorage).filter(k => k.startsWith(prefix)); }
  catch { return []; }
}

export function clearOtherAccounts(owner?: string) {
  for (const key of keys()) {
    if (!owner || !key.startsWith(prefix+owner+":")) {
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
