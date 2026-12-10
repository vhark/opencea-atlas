// Shared by the Atlas and its independently served maps. Load before page styles paint.
(() => {
  const key = 'opencea-theme';
  const root = document.documentElement;

  function restore() {
    try {
      apply(localStorage.getItem(key) === 'dark' ? 'dark' : 'light');
    } catch {
      // The current page's choice still works when storage is unavailable.
    }
  }

  function apply(theme) {
    const changed = root.dataset.theme !== theme;
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0D1A0D' : '#F3F0ED');
    document.querySelector('atlas-theme-toggle button')?.setAttribute('aria-checked', String(theme === 'dark'));
    if (changed) window.dispatchEvent(new Event('atlas-theme-change'));
  }

  restore();
  customElements.define('atlas-theme-toggle', class extends HTMLElement {
    connectedCallback() {
      if (this.firstElementChild) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'switch');
      button.setAttribute('aria-label', 'Dark mode');
      button.setAttribute('aria-checked', String(root.dataset.theme === 'dark'));
      for (const label of ['Light', 'Dark']) {
        const option = document.createElement('span');
        option.textContent = label;
        button.append(option);
      }
      button.addEventListener('click', () => {
        const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
        apply(theme);
        try { localStorage.setItem(key, theme); } catch { /* Page-local choice. */ }
      });
      this.append(button);
    }
  });
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
  window.addEventListener('storage', event => { if (event.key === key || event.key === null) restore(); });
})();
