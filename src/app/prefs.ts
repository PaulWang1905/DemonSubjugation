// Preferences remembered in this browser (localStorage, "fmj-react:<key>"):
// the players' screen and keys, the engine chosen for each game.

export function pref<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem("fmj-react:" + key) as T) ?? fallback;
  } catch {
    return fallback;
  }
}

export function setPref(key: string, v: string): void {
  try {
    localStorage.setItem("fmj-react:" + key, v);
  } catch {
    /* not remembered */
  }
}
