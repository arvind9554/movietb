(function () {
  const storageKey = 'movietb_theme';
  const root = document.documentElement;

  function getTheme() {
    try {
      return localStorage.getItem(storageKey) === 'day' ? 'day' : 'night';
    } catch (_) {
      return 'night';
    }
  }

  function updateButtons(theme) {
    document.querySelectorAll('.theme-toggle').forEach((button) => {
      const isDay = theme === 'day';
      button.setAttribute('aria-pressed', isDay ? 'true' : 'false');
      button.setAttribute('title', isDay ? 'Switch to night theme' : 'Switch to day theme');
      if (button.dataset.iconState === theme) return;
      button.dataset.iconState = theme;
      button.innerHTML = isDay
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42"/></svg>';
    });
  }

  function applyTheme(theme) {
    const nextTheme = theme === 'day' ? 'day' : 'night';
    root.setAttribute('data-theme', nextTheme);
    root.style.colorScheme = nextTheme === 'day' ? 'light' : 'dark';
    try {
      localStorage.setItem(storageKey, nextTheme);
    } catch (_) {}
    updateButtons(nextTheme);
  }

  applyTheme(getTheme());

  function mountButtons() {
    document.querySelectorAll('.navbar').forEach((navbar) => {
      if (navbar.querySelector('.theme-toggle')) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'theme-toggle';
      button.setAttribute('aria-label', 'Toggle day/night theme');

      const navLinks = navbar.querySelector('.nav-links');
      if (navLinks) navLinks.appendChild(button);
      else navbar.appendChild(button);
    });
    updateButtons(root.getAttribute('data-theme') || getTheme());
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('.theme-toggle');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    applyTheme(root.getAttribute('data-theme') === 'day' ? 'night' : 'day');
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountButtons, { once: true });
  } else {
    mountButtons();
  }

  new MutationObserver(mountButtons).observe(document.documentElement, {
    childList: true,
    subtree: true
  });
})();
