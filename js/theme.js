(function () {
  const storageKey = 'movietb_theme';
  const root = document.documentElement;

  const CATEGORIES_DRAWER_LINKS = `
    <a href="category.html?cat=latest-trailers">Trailers</a>
    <a href="category.html?cat=new-releases">New Releases</a>
    <a href="category.html?cat=hollywood-english">Hollywood (English)</a>
    <a href="category.html?cat=south-dubbed-movies">Bollywood</a>
    <a href="category.html?cat=classic-cinema">Hollywood (Hindi)</a>
    <a href="category.html?cat=movie-reviews">Web Series</a>
    <a href="category.html?cat=story-tv">Story TV</a>
    <a href="category.html?cat=bhojpuri-movies">Bhojpuri Movies</a>
  `;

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

  function createEarnLink(className = 'mobile-earn-link') {
    const link = document.createElement('a');
    link.href = 'earning.html';
    link.className = className;
    link.innerHTML = '<span class="rupee-symbol">₹</span> Earn';
    return link;
  }

  function ensureNavigationLinks() {
    document.querySelectorAll('.navbar').forEach((navbar) => {
      if (navbar.querySelector('.nav-links')) return;
      const nav = document.createElement('nav');
      nav.className = 'nav-links';
      nav.innerHTML = `
        <a href="index.html">Home</a>
        <a href="blog.html">Blog</a>
        <a href="about.html">About</a>
      `;
      nav.appendChild(createEarnLink('earn-link'));
      navbar.appendChild(nav);
    });
  }

  function syncDrawerToCategories(drawer) {
    if (!drawer || drawer.dataset.categoriesSynced === 'true') return;
    const titleEl = drawer.querySelector('.sidebar-header span');
    const linksContainer = drawer.querySelector('.sidebar-links');
    if (titleEl) titleEl.textContent = 'Categories';
    if (linksContainer) {
      linksContainer.setAttribute('aria-label', 'Categories links');
      linksContainer.innerHTML = CATEGORIES_DRAWER_LINKS;
      linksContainer.appendChild(createEarnLink());
    }
    drawer.setAttribute('aria-label', 'Categories');
    drawer.dataset.categoriesSynced = 'true';
  }

  function ensureMobileEarnNavigation() {
    const navbar = document.querySelector('.navbar');
    if (!navbar) return;

    const categorySidebar = document.getElementById('categories-sidebar');
    const sidebarLinks = categorySidebar && categorySidebar.querySelector('.sidebar-links');
    if (sidebarLinks) {
      if (!sidebarLinks.querySelector('.mobile-earn-link')) {
        sidebarLinks.appendChild(createEarnLink());
      }
      return;
    }

    let toggle = navbar.querySelector('.mobile-nav-menu-toggle');
    if (!toggle) {
      toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'menu-toggle mobile-nav-menu-toggle';
      toggle.setAttribute('aria-label', 'Open navigation menu');
      toggle.setAttribute('aria-controls', 'mobile-navigation-drawer');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.innerHTML = '<span></span><span></span><span></span>';
      const logo = navbar.querySelector('.logo');
      navbar.insertBefore(toggle, logo || navbar.firstElementChild);
    }

    let drawer = document.getElementById('mobile-navigation-drawer');
    if (!drawer) {
      const overlay = document.createElement('div');
      overlay.className = 'sidebar-overlay mobile-navigation-overlay';
      overlay.id = 'mobile-navigation-overlay';

      drawer = document.createElement('aside');
      drawer.className = 'categories-sidebar mobile-navigation-drawer';
      drawer.id = 'mobile-navigation-drawer';
      drawer.setAttribute('role', 'dialog');
      drawer.setAttribute('aria-modal', 'true');
      drawer.setAttribute('aria-label', 'Categories');
      drawer.innerHTML = `
        <div class="sidebar-header">
          <span>Categories</span>
          <button class="sidebar-close mobile-navigation-close" type="button" aria-label="Close navigation">&times;</button>
        </div>
        <nav class="sidebar-links" aria-label="Categories links">
          ${CATEGORIES_DRAWER_LINKS}
        </nav>
      `;
      drawer.querySelector('.sidebar-links').appendChild(createEarnLink());
      drawer.dataset.categoriesSynced = 'true';
      document.body.append(overlay, drawer);
    } else {
      syncDrawerToCategories(drawer);
    }
  }

  function closeMobileNavigation() {
    const drawer = document.getElementById('mobile-navigation-drawer');
    const overlay = document.getElementById('mobile-navigation-overlay');
    const toggle = document.querySelector('.mobile-nav-menu-toggle');
    if (!drawer || !overlay) return;
    drawer.classList.remove('active');
    overlay.classList.remove('active');
    if (toggle) {
      toggle.classList.remove('active');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Open navigation menu');
    }
  }

  applyTheme(getTheme());

  let isMounting = false;
  let observerTimer = null;

  function mountButtons() {
    if (isMounting) return;
    isMounting = true;
    try {
      ensureNavigationLinks();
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
      ensureMobileEarnNavigation();
      updateButtons(root.getAttribute('data-theme') || getTheme());
    } finally {
      isMounting = false;
    }
  }

  function scheduleMount() {
    if (observerTimer) return;
    observerTimer = setTimeout(() => {
      observerTimer = null;
      mountButtons();
    }, 50);
  }

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const menuToggle = target.closest('.mobile-nav-menu-toggle');
    if (menuToggle) {
      const drawer = document.getElementById('mobile-navigation-drawer');
      const overlay = document.getElementById('mobile-navigation-overlay');
      if (!drawer || !overlay) return;
      syncDrawerToCategories(drawer);
      const isOpen = drawer.classList.toggle('active');
      overlay.classList.toggle('active', isOpen);
      menuToggle.classList.toggle('active', isOpen);
      menuToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      menuToggle.setAttribute('aria-label', isOpen ? 'Close navigation menu' : 'Open navigation menu');
      return;
    }

    if (target.closest('.mobile-navigation-close, #mobile-navigation-overlay')) {
      closeMobileNavigation();
      return;
    }

    if (target.closest('#mobile-navigation-drawer a')) {
      closeMobileNavigation();
      return;
    }

    const button = event.target.closest('.theme-toggle');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    applyTheme(root.getAttribute('data-theme') === 'day' ? 'night' : 'day');
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMobileNavigation();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountButtons, { once: true });
  } else {
    mountButtons();
  }

  new MutationObserver(scheduleMount).observe(document.documentElement, {
    childList: true,
    subtree: true
  });
})();