// localStorage с защитой от исключений (приватный режим Safari, отключённое хранилище).
export const storage = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* не критично */ }
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch { /* не критично */ }
  },
};
