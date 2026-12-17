// site-kit ui/theme.mjs: the theme toggle's Alpine store and Alpine's start. ui/head.html sets
// html.dark before the first paint from localStorage 'color-theme' (Flowbite's key) or the
// system's preference; this store starts from that class, and toggle() flips it, remembers the
// choice under the same key and announces it with a 'dark-mode' event (a chart redraws on it).
export const KEY = 'color-theme';

/** The store: `dark`, and `toggle()`. `win` is the window (a fake one in the tests). */
export function themeStore(win) {
  const html = win.document.documentElement;
  return {
    dark: html.classList.contains('dark'),
    toggle() {
      this.dark = !this.dark;
      html.classList.toggle('dark', this.dark);
      win.localStorage.setItem(KEY, this.dark ? 'dark' : 'light');
      win.document.dispatchEvent(new win.Event('dark-mode'));
    },
  };
}

/** Registers $store.theme, exposes Alpine as window.Alpine and starts it. */
export function boot(Alpine, win) {
  Alpine.store('theme', themeStore(win));
  win.Alpine = Alpine;
  Alpine.start();
  return Alpine;
}
