import { db } from './firebase-config.js?v=5';
import { doc, getDoc, collection, getDocs, query, where, limit } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { getYouTubeId } from './main.js?v=5';
import { TELEGRAM_JOIN_URL, USE_TIMER_PAGE } from './site-config.js?v=5';
import { registerPublicCacheInvalidation } from './public-cache-invalidation.js?v=5';

const urlParams = new URLSearchParams(window.location.search);
const movieId = urlParams.get('id');
const PLAYER_DEBUG = urlParams.get('playerDebug') === '1';
const PLAYER_DIAGNOSTIC = urlParams.get('playerDiagnostic') === '1';

// Movie ke neeche wale Advertisement box ka Hilltop banner script
const HILLTOP_BANNER_SRC = "https://unfoldedtrade.com/b.XYVysddfGTls0xY/WQcH/Ke/mJ9/uiZwUglPkjP/TPcU0XN_z/E/4aMOzOMEtnN/zWQ_3HMJTug_zzNkwr";

const categoryNames = {
  'latest-trailers': 'Latest Trailers',
  'new-releases': 'New Releases',
  'hollywood-english': 'Hollywood (English)',
  'south-dubbed-movies': 'Bollywood Movies',
  'classic-cinema': 'Hollywood (Hindi)',
  'movie-reviews': 'Web Series',
  'story-tv': 'Story TV',
  'bhojpuri-movies': 'Bhojpuri Movies',
};

const MOVIE_DETAILS_CACHE_TTL_MS = 15 * 60 * 1000;
const movieDetailsMemoryCache = new Map();
let movieDetailsCacheGeneration = 0;

registerPublicCacheInvalidation(() => {
  movieDetailsCacheGeneration += 1;
  movieDetailsMemoryCache.clear();
});

async function getMovieDetailsCachedValue(key, fetcher, isValid = () => true) {
  const now = Date.now();
  const memoryEntry = movieDetailsMemoryCache.get(key);
  if (memoryEntry && memoryEntry.expiresAt > now && isValid(memoryEntry.value)) {
    return memoryEntry.value;
  }
  movieDetailsMemoryCache.delete(key);

  const storageKey = `movietb:movie-details:${key}:v4`;
  try {
    const serialized = localStorage.getItem(storageKey);
    if (serialized) {
      const entry = JSON.parse(serialized);
      if (entry && Number.isFinite(entry.expiresAt) && entry.expiresAt > now &&
          Object.prototype.hasOwnProperty.call(entry, 'value') && isValid(entry.value)) {
        movieDetailsMemoryCache.set(key, entry);
        return entry.value;
      }
      localStorage.removeItem(storageKey);
    }
  } catch (error) {
    // Storage is optional; continue with a normal Firestore fetch.
  }

  const generation = movieDetailsCacheGeneration;
  const value = await fetcher();
  if (generation !== movieDetailsCacheGeneration) {
    return getMovieDetailsCachedValue(key, fetcher, isValid);
  }
  const entry = { expiresAt: Date.now() + MOVIE_DETAILS_CACHE_TTL_MS, value };
  movieDetailsMemoryCache.set(key, entry);
  try {
    localStorage.setItem(storageKey, JSON.stringify(entry));
  } catch (error) {
    // A storage failure must not discard the fetched value.
  }
  return value;
}

async function loadMovieDetails() {
  const wrapper = document.getElementById('movie-content-wrapper');

  if (!wrapper) return;

  if (!movieId) {
    wrapper.innerHTML = `<p class="loading">Movie not found.</p>`;
    return;
  }

  try {
    const docRef = doc(db, "movies", movieId);
    const movie = await getMovieDetailsCachedValue(`movie:${movieId}`, async () => {
      const docSnap = await getDoc(docRef);
      return docSnap.exists() ? docSnap.data() : null;
    }, (value) => value === null ||
      (typeof value === 'object' && !Array.isArray(value)));

    if (!movie) {
      wrapper.innerHTML = `<p class="loading">Movie post does not exist.</p>`;
      return;
    }

    document.title = `${movie.title || 'Movie'} - MovieTB`;
    const shortDescription = String(movie.summary || movie.description || movie.tagline ||
      `${movie.title || 'Movie'} details, trailers and available information on MovieTB.`)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);
    const canonicalUrl = `https://movietb.com/movie.html?id=${encodeURIComponent(movieId)}`;
    const posterUrl = resolveRelatedPoster(movie);
    const absolutePosterUrl = posterUrl && posterUrl.startsWith('http')
      ? posterUrl
      : new URL(posterUrl || 'assets/images/placeholder.jpg', window.location.origin).href;

    const setMetaContent = (selector, content) => {
      document.querySelector(selector)?.setAttribute('content', content);
    };

    setMetaContent('meta[name="description"]', shortDescription);
    setMetaContent('meta[property="og:url"]', canonicalUrl);
    setMetaContent('meta[property="og:title"]', `${movie.title || 'Movie'} - MovieTB`);
    setMetaContent('meta[property="og:description"]', shortDescription);
    setMetaContent('meta[property="og:image"]', absolutePosterUrl);
    setMetaContent('meta[name="twitter:url"]', canonicalUrl);
    setMetaContent('meta[name="twitter:title"]', `${movie.title || 'Movie'} - MovieTB`);
    setMetaContent('meta[name="twitter:description"]', shortDescription);
    setMetaContent('meta[name="twitter:image"]', absolutePosterUrl);
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonicalUrl);

    const movieSchema = document.getElementById('movietb-movie-schema');
    if (movieSchema) {
      const schemaData = {
        '@context': 'https://schema.org',
        '@type': 'Movie',
        name: movie.title || 'Movie',
        description: shortDescription,
        url: canonicalUrl,
        image: absolutePosterUrl
      };
      if (movie.year) schemaData.datePublished = String(movie.year);
      if (movie.director) schemaData.director = { '@type': 'Person', name: movie.director };
      if (movie.starCast) {
        schemaData.actor = String(movie.starCast).split(',').map(name => ({
          '@type': 'Person',
          name: name.trim()
        })).filter(actor => actor.name);
      }
      movieSchema.textContent = JSON.stringify(schemaData);
    }

    let breadcrumbSchema = document.getElementById('movietb-breadcrumb-schema');
    if (!breadcrumbSchema) {
      breadcrumbSchema = document.createElement('script');
      breadcrumbSchema.id = 'movietb-breadcrumb-schema';
      breadcrumbSchema.type = 'application/ld+json';
      document.head.appendChild(breadcrumbSchema);
    }
    breadcrumbSchema.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://movietb.com/' },
        { '@type': 'ListItem', position: 2, name: movie.title || 'Movie', item: canonicalUrl }
      ]
    });

    if (typeof gtag === 'function') {
      gtag('event', 'page_view', {
        'page_title': movie.title || movie.name || document.title,
        'page_location': window.location.href,
        'movie_id': movieId
      });
    }

    if (PLAYER_DEBUG) {
      console.log('[PlayerDebug] Movie data:', movie);
    }

    const pageTitle = document.getElementById('movie-page-title');
    if (pageTitle) pageTitle.innerText = `${movie.title} - MovieTB`;

    // ==========================================================
    // NEW RELEASE (Telegram gateway) movies:
    // player ki jagah poster + details + "Get Movie on Telegram" button.
    // Button download.html (12 sec timer page) ya seedha Telegram link par
    // jaata hai (js/site-config.js ka USE_TIMER_PAGE).
    // ==========================================================
    if (movie.isNewRelease === true || movie.releaseType === 'gateway') {
      renderNewReleasePage(wrapper, movie, movieId);
      return;
    }

    // ---------------- Normal (YouTube) movie flow ----------------
    let embedUrl = movie.embedUrl || movie.trailerUrl || '';
    if (embedUrl.includes('watch?v=')) {
      embedUrl = embedUrl.replace('watch?v=', 'embed/');
    }
    if (embedUrl.includes('youtu.be/')) {
      embedUrl = embedUrl.replace('youtu.be/', 'www.youtube.com/embed/');
    }

    const isYouTube = embedUrl.includes('youtube.com/embed/');

    if (isYouTube) {
      const baseUrl = embedUrl.split('?')[0];
      // origin param: YouTube postMessage warning fix
      const originParam = encodeURIComponent(window.location.origin);
      if (PLAYER_DIAGNOSTIC) {
        embedUrl = `${baseUrl}?autoplay=1&controls=1&rel=0&playsinline=1&origin=${originParam}`;
      } else {
        embedUrl = `${baseUrl}?autoplay=0&rel=0&modestbranding=1&playsinline=1&controls=1&enablejsapi=1&fs=0&iv_load_policy=3&origin=${originParam}`;
      }
    }

    if (PLAYER_DEBUG) {
      console.log('[PlayerDebug] isYouTube:', isYouTube, '| embedUrl:', embedUrl);
    }

    let playerHtml;

    if (PLAYER_DIAGNOSTIC) {
      playerHtml = `
        <div class="player-container player-diagnostic">
          <div class="video-responsive">
            <iframe
              id="yt-diagnostic-iframe"
              src="${escapeHtml(embedUrl)}"
              title="${escapeHtml(movie.title)}"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            ></iframe>
          </div>
        </div>
        <p class="loading" style="margin-top:12px;font-size:0.85rem;color:#888;">
          Diagnostic mode: bare YouTube iframe only. Use YouTube&apos;s native fullscreen. Check console for dimension logs.
        </p>
      `;
    } else {
      // allowfullscreen attributes hata diye: "allow" me fullscreen already hai
      playerHtml = `
        <div class="player-container">
          <div class="video-responsive">
            <iframe
              src="${escapeHtml(embedUrl)}"
              title="${escapeHtml(movie.title)}"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            ></iframe>
          </div>
          <div class="player-controls" aria-hidden="false">
            <button type="button" class="fullscreen-btn" aria-label="Enter fullscreen" title="Fullscreen">
              <svg class="fs-icon fs-icon-enter" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path fill="currentColor" d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/>
              </svg>
              <svg class="fs-icon fs-icon-exit" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path fill="currentColor" d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/>
              </svg>
            </button>
          </div>
        </div>
      `;
    }

    wrapper.innerHTML = `
      ${playerHtml}
      ${buildMovieTbBelowPlayerHtml(movie, movieId)}
    `;

    // Advertisement box me Hilltop banner (DOM ready hone ke baad)
    injectBannerAd();

    if (PLAYER_DIAGNOSTIC) {
      initDiagnosticPlayer();
    } else {
      initVideoPlayer();
      initYouTubeTracking();
    }

    initMovieTbBelowPlayer(movie, movieId);

    // Inject external Ad Provider script
    if (!document.querySelector('script[src*="ad-provider.js"]')) {
      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://a.magsrv.com/ad-provider.js';
      document.head.appendChild(script);
    }
    (window.AdProvider = window.AdProvider || []).push({ "serve": {} });

    if (PLAYER_DEBUG || PLAYER_DIAGNOSTIC) {
      initPlayerDimensionLogging();
    }

  } catch (error) {
    console.error("Error loading movie details:", error);
    wrapper.innerHTML = `<p class="loading">Error loading movie data.</p>`;
  }
}

/* =========================================================
   NEW RELEASE page: Poster + Details + "Get Movie on Telegram"
   ========================================================= */
function detailRow(label, value) {
  if (!value) return '';
  return `
    <div class="info-label">${escapeHtml(label)}</div>
    <div class="info-value">${escapeHtml(value)}</div>
  `;
}

function renderNewReleasePage(wrapper, movie, id) {
  const title = firstPresent(movie.title, 'Movie');
  const poster = resolveRelatedPoster(movie);
  const summary = firstPresent(movie.summary, movie.description, movie.synopsis);
  const year = firstPresent(movie.year, movie.releaseYear);
  const language = firstPresent(movie.language);
  const format = firstPresent(movie.format);
  const director = firstPresent(movie.director);
  const starCast = firstPresent(movie.starCast, movie.cast, movie.stars);

  const tagParts = [
    format ? `<span class="tag">${escapeHtml(format)}</span>` : '',
    year ? `<span>${escapeHtml(year)}</span>` : '',
    language ? `<span>${escapeHtml(language)}</span>` : ''
  ].filter(Boolean);
  const tagsHtml = tagParts.join('<span class="meta-dot"></span>');

  // Button kahan jaayega:
  //  USE_TIMER_PAGE = true  -> download.html (12 sec timer, phir Join Telegram)
  //  USE_TIMER_PAGE = false -> seedha Telegram (Worker) link
  const joinUrl = firstPresent(movie.joinLink, TELEGRAM_JOIN_URL);
  const ctaHref = USE_TIMER_PAGE ? `download.html?id=${encodeURIComponent(id)}` : joinUrl;
  const ctaAttrs = USE_TIMER_PAGE ? 'rel="nofollow"' : 'target="_blank" rel="nofollow noopener"';

  wrapper.innerHTML = `
    <div class="nr-detail">
      <div class="nr-poster-col">
        <img class="nr-poster" src="${escapeHtml(poster)}" alt="${escapeHtml(title)} movie poster" fetchpriority="high" decoding="async"
          onerror="this.onerror=null;this.src='assets/images/placeholder.jpg';">

        <a class="nr-download-btn poster-telegram-strip" id="nr-download-btn" href="${escapeHtml(ctaHref)}" ${ctaAttrs}>
          <i class="fa-brands fa-telegram" aria-hidden="true"></i> Get Movie on Telegram
        </a>
      </div>

      <div class="movie-info-card nr-info">
        <h1>${escapeHtml(title)}</h1>
        ${tagsHtml ? `<div class="movie-tags">${tagsHtml}</div>` : ''}

        <div class="info-grid">
          ${detailRow('Category', categoryNames[movie.category] || 'New Releases')}
          ${detailRow('Release Year', year)}
          ${detailRow('Language', language)}
          ${detailRow('Quality', format)}
          ${detailRow('Director', director)}
          ${detailRow('Star Cast', starCast)}
        </div>

        ${summary ? `<div class="summary-box">${escapeHtml(summary)}</div>` : ''}
      </div>
    </div>

    <div class="movietb-below-player nr-below">
      <section class="movietb-ad-placeholder" aria-label="Advertisement">
        <span class="movietb-ad-label">Advertisement</span>
        <div class="movietb-ad-frame" id="movietb-ad-frame"></div>
      </section>

      <section class="movietb-related" aria-label="More New Releases">
        <h2 class="movietb-related-heading">More From This Category</h2>
        <div class="movietb-related-grid" id="movietb-related-grid">
          <p class="movietb-related-status">Loading related titles...</p>
        </div>
      </section>
    </div>
  `;

 const tgBtn = document.getElementById('nr-download-btn');
  tgBtn?.addEventListener('click', () => {
    if (typeof gtag === 'function') {
      gtag('event', 'get_movie_click', {
        movie_id: id,
        video_title: title
      });
    }
  });

  if (typeof initTelegramButtonEffects === 'function') {
    initTelegramButtonEffects(tgBtn);
  }

  if (typeof injectBannerAd === 'function') {
    injectBannerAd();
  }

  if (typeof loadRelatedMovies === 'function') {
    loadRelatedMovies(movie, id);
  }
}


function initTelegramButtonEffects(btn) {
  if (!btn || btn.dataset.effectsBound === 'true') return;
  btn.dataset.effectsBound = 'true';

  // 1. Pointer / Touch ke hisaab se interactive light-glass spot & subtle tilt
  const updatePointerGlow = (clientX, clientY) => {
    const rect = btn.getBoundingClientRect();
    const x = Math.max(0, Math.min(clientX - rect.left, rect.width));
    const y = Math.max(0, Math.min(clientY - rect.top, rect.height));
    const px = ((x / rect.width) * 100).toFixed(1);
    const py = ((y / rect.height) * 100).toFixed(1);

    const tiltY = (((x / rect.width) - 0.5) * 8).toFixed(2);
    const tiltX = (((0.5 - (y / rect.height)) * 8)).toFixed(2);

    btn.style.setProperty('--glow-x', `${px}%`);
    btn.style.setProperty('--glow-y', `${py}%`);
    btn.style.transform = `perspective(600px) rotateX(${tiltX}deg) rotateY(${tiltY}deg) translateY(-1px)`;
  };

  btn.addEventListener('pointermove', (e) => {
    updatePointerGlow(e.clientX, e.clientY);
  });

  btn.addEventListener('pointerleave', () => {
    btn.style.removeProperty('--glow-x');
    btn.style.removeProperty('--glow-y');
    btn.style.transform = '';
  });

  // 2. Periodic shimmer + attention pulse (har 3.2s mein ek clean sweep)
  const pulseTimer = setInterval(() => {
    if (!document.body.contains(btn)) {
      clearInterval(pulseTimer);
      return;
    }
    if (btn.matches(':hover')) return;

    btn.classList.remove('is-shimmering');
    void btn.offsetWidth; // reflow trigger taaki animation dobara chale
    btn.classList.add('is-shimmering');
  }, 3200);

  // 3. Click/Tap par glass ripple wave
  btn.addEventListener('click', (e) => {
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const x = e.clientX ? e.clientX - rect.left - size / 2 : rect.width / 2 - size / 2;
    const y = e.clientY ? e.clientY - rect.top - size / 2 : rect.height / 2 - size / 2;

    const ripple = document.createElement('span');
    ripple.className = 'tg-glass-ripple';
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;

    btn.appendChild(ripple);
    setTimeout(() => ripple.remove(), 650);
  });
}

/* =========================================================
   Below-player banner ad (Hilltop)
   ========================================================= */
function injectBannerAd() {
  const adFrame = document.getElementById('movietb-ad-frame');
  if (!adFrame || adFrame.querySelector('script')) return;

  adFrame.innerHTML = '';

  const s = document.createElement('script');
  s.type = 'text/javascript';
  s.src = HILLTOP_BANNER_SRC;
  s.async = true;
  s.referrerPolicy = 'no-referrer-when-downgrade';
  adFrame.appendChild(s);
}

function initVideoPlayer() {
  const playerContainer = document.querySelector('.player-container');
  const fsBtn = document.querySelector('.fullscreen-btn');

  if (!playerContainer || !fsBtn) return;

  let orientationLocked = false;
  let usingNativeFullscreen = false;

  function getFullscreenElement() {
    return (
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement ||
      null
    );
  }

  function isNativeFullscreen() {
    const el = getFullscreenElement();
    return el === playerContainer;
  }

  function isPlayerFullscreen() {
    return playerContainer.classList.contains('is-player-fullscreen') || isNativeFullscreen();
  }
  
  function requestNativeFullscreen() {
    const el = playerContainer;
    if (el.requestFullscreen) return el.requestFullscreen();
    if (el.webkitRequestFullscreen) return el.webkitRequestFullscreen();
    if (el.mozRequestFullScreen) return el.mozRequestFullScreen();
    if (el.msRequestFullscreen) return el.msRequestFullscreen();
    return Promise.reject(new Error('Fullscreen not supported'));
  }

  function exitNativeFullscreen() {
    if (document.exitFullscreen) return document.exitFullscreen();
    if (document.webkitExitFullscreen) return document.webkitExitFullscreen();
    if (document.mozCancelFullScreen) return document.mozCancelFullScreen();
    if (document.msExitFullscreen) return document.msExitFullscreen();
    return Promise.resolve();
  }

  function lockLandscape() {
    if (!screen.orientation || typeof screen.orientation.lock !== 'function') {
      return Promise.resolve();
    }
    return screen.orientation.lock('landscape').then(() => {
      orientationLocked = true;
    }).catch(() => {});
  }

  function unlockOrientation() {
    if (!orientationLocked) return;
    if (screen.orientation && typeof screen.orientation.unlock === 'function') {
      try {
        screen.orientation.unlock();
      } catch (_) {}
    }
    orientationLocked = false;
  }

  function updateButtonState() {
    const active = isPlayerFullscreen();
    fsBtn.classList.toggle('is-fullscreen', active);
    fsBtn.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen');
    fsBtn.setAttribute('title', active ? 'Exit fullscreen' : 'Fullscreen');
  }

  function clearFullscreenInlineStyles() {
    playerContainer.style.removeProperty('width');
    playerContainer.style.removeProperty('height');
    playerContainer.style.removeProperty('top');
    playerContainer.style.removeProperty('left');
    playerContainer.style.removeProperty('right');
    playerContainer.style.removeProperty('bottom');
  }

  function syncFullscreenLayout() {
    if (!isPlayerFullscreen()) return;

    requestAnimationFrame(() => {
      if (isNativeFullscreen()) {
        clearFullscreenInlineStyles();
        return;
      }

      const vp = window.visualViewport;

      if (vp) {
        playerContainer.style.setProperty('width', `${vp.width}px`);
        playerContainer.style.setProperty('height', `${vp.height}px`);
        playerContainer.style.setProperty('top', `${vp.offsetTop}px`);
        playerContainer.style.setProperty('left', `${vp.offsetLeft}px`);
        playerContainer.style.setProperty('right', 'auto');
        playerContainer.style.setProperty('bottom', 'auto');
      } else {
        clearFullscreenInlineStyles();
      }
    });
  }

  function setFullscreenPageState(active) {
    document.body.classList.toggle('player-fullscreen-active', active);
    document.documentElement.classList.toggle('player-fullscreen-active', active);
    document.documentElement.style.overflow = active ? 'hidden' : '';
  }

  function cleanupFullscreen() {
    usingNativeFullscreen = false;
    playerContainer.classList.remove('is-player-fullscreen');
    setFullscreenPageState(false);
    clearFullscreenInlineStyles();
    updateButtonState();
  }

  function enterFullscreen() {
    window.scrollTo(0, 0);

    playerContainer.classList.add('is-player-fullscreen');
    setFullscreenPageState(true);

    updateButtonState();
    syncFullscreenLayout();

    requestNativeFullscreen()
      .then(() => {
        usingNativeFullscreen = true;
        syncFullscreenLayout();
        return lockLandscape();
      })
      .catch(() => {
        lockLandscape().finally(syncFullscreenLayout);
      });
  }

  function exitFullscreen() {
    unlockOrientation();

    if (isNativeFullscreen()) {
      exitNativeFullscreen().catch(() => {}).finally(cleanupFullscreen);
    } else {
      cleanupFullscreen();
    }
  }

  function toggleFullscreen() {
    if (isPlayerFullscreen()) {
      exitFullscreen();
    } else {
      enterFullscreen();
    }
  }

  fsBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleFullscreen();
  });

  ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach((eventName) => {
    document.addEventListener(eventName, () => {
      if (isNativeFullscreen()) {
        usingNativeFullscreen = true;
        playerContainer.classList.add('is-player-fullscreen');
        setFullscreenPageState(true);
        syncFullscreenLayout();
      } else if (usingNativeFullscreen) {
        cleanupFullscreen();
        unlockOrientation();
      }
      updateButtonState();
    });
  });

  let layoutSyncFrame = null;
  function scheduleLayoutSync() {
    if (layoutSyncFrame !== null) return;
    layoutSyncFrame = requestAnimationFrame(() => {
      layoutSyncFrame = null;
      syncFullscreenLayout();
    });
  }

  window.addEventListener('orientationchange', () => {
    scheduleLayoutSync();
    setTimeout(scheduleLayoutSync, 150);
  });
  window.addEventListener('resize', scheduleLayoutSync);

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', scheduleLayoutSync);
    window.visualViewport.addEventListener('scroll', scheduleLayoutSync);
  }

  updateButtonState();
}

function logPlayerDimensions(label) {
  const playerContainer = document.querySelector('.player-container');
  const videoResponsive = document.querySelector('.video-responsive');
  const iframe = document.querySelector('.video-responsive iframe');

  const vp = window.visualViewport;

  const row = (name, el) => {
    if (!el) return { element: name, missing: true };
    const rect = el.getBoundingClientRect();
    return {
      element: name,
      rect_x: Math.round(rect.x),
      rect_y: Math.round(rect.y),
      rect_width: Math.round(rect.width),
      rect_height: Math.round(rect.height),
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight
    };
  };

  const viewport = {
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    visualViewport_width: vp ? Math.round(vp.width) : null,
    visualViewport_height: vp ? Math.round(vp.height) : null,
    visualViewport_offsetTop: vp ? Math.round(vp.offsetTop) : null,
    orientation: window.matchMedia('(orientation: landscape)').matches ? 'landscape' : 'portrait'
  };

  const layoutFillsViewport =
    playerContainer &&
    iframe &&
    Math.abs(playerContainer.getBoundingClientRect().y) <= 1 &&
    Math.abs(iframe.getBoundingClientRect().y) <= 1 &&
    Math.abs(playerContainer.getBoundingClientRect().width - window.innerWidth) <= 2 &&
    Math.abs(playerContainer.getBoundingClientRect().height - window.innerHeight) <= 2;

  console.group(`[PlayerDebug] ${label}`);
  console.log('viewport', viewport);
  console.table([
    row('playerContainer', playerContainer),
    row('videoResponsive', videoResponsive),
    row('iframe', iframe)
  ]);
  console.log('document.fullscreenElement', document.fullscreenElement);
  console.log('layoutFillsViewport', layoutFillsViewport);
  if (layoutFillsViewport) {
    console.info(
      'If a black/title band is still visible, it is rendered INSIDE the cross-origin YouTube iframe — not from our page layout.'
    );
  } else {
    console.warn('Layout gap detected in OUR page — inspect rect_y and heights above.');
  }
  console.groupEnd();
}

function initPlayerDimensionLogging() {
  const log = (label) => {
    requestAnimationFrame(() => {
      setTimeout(() => logPlayerDimensions(label), 100);
    });
  };

  log('initial');

  ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach((eventName) => {
    document.addEventListener(eventName, () => log(`fullscreenchange → ${document.fullscreenElement ? 'entered' : 'exited'}`));
  });

  window.addEventListener('orientationchange', () => log('orientationchange'));
  window.addEventListener('resize', () => log('resize'));

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => log('visualViewport.resize'));
  }
}

function initDiagnosticPlayer() {
  console.info('[PlayerDiagnostic] Bare YouTube iframe — no custom fullscreen UI. Use YouTube native fullscreen to compare.');
  const iframe = document.getElementById('yt-diagnostic-iframe');
  if (iframe) {
    iframe.addEventListener('load', () => logPlayerDimensions('diagnostic iframe loaded'));
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function firstPresent(...values) {
  for (const value of values) {
    if (value == null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return '';
}

function reactionStorageKey(id) {
  return `movietb-reaction-${id}`;
}

function ratingSessionKey(id) {
  return `movietb-rated-session-${id}`;
}

function hashSeed(value) {
  let hash = 2166136261;
  const text = String(value || '');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getSocialBaseline(id) {
  const seed = hashSeed(id);
  const likeBuckets = [4600, 10000, 29000, 40000, 92000, 1100000];
  const likes = likeBuckets[seed % likeBuckets.length] + (seed % 37);
  const ratingCount = 284 + (seed % 2200);
  const averageTenths = 36 + (seed % 14);
  return {
    likes,
    ratingCount,
    ratingSum: (averageTenths / 10) * ratingCount
  };
}

function readReactionState(id) {
  const baseline = getSocialBaseline(id);
  try {
    const raw = localStorage.getItem(reactionStorageKey(id));
    const parsed = raw ? JSON.parse(raw) : {};
    const vote = parsed.vote === 'like' || parsed.vote === 'dislike' ? parsed.vote : '';
    const rating = Number(parsed.rating);
    return {
      vote,
      rating: Number.isFinite(rating) && rating >= 1 && rating <= 5 ? Math.round(rating) : 0,
      ratedThisSession: sessionStorage.getItem(ratingSessionKey(id)) === '1',
      baseline
    };
  } catch {
    return { vote: '', rating: 0, ratedThisSession: false, baseline };
  }
}

function writeReactionState(id, state) {
  try {
    localStorage.setItem(reactionStorageKey(id), JSON.stringify({
      vote: state.vote || '',
      rating: state.rating || 0
    }));
    if (state.ratedThisSession) {
      sessionStorage.setItem(ratingSessionKey(id), '1');
    }
  } catch {
    /* ignore quota / private mode */
  }
}

function getDisplayedLikeCount(state) {
  const offset = state.vote === 'like' ? 1 : (state.vote === 'dislike' ? -1 : 0);
  return Math.max(0, state.baseline.likes + offset);
}

function getRatingStats(state) {
  const baseCount = state.baseline.ratingCount;
  const baseSum = state.baseline.ratingSum;
  const hasUserRating = state.rating >= 1;
  const count = hasUserRating ? baseCount + 1 : baseCount;
  const sum = hasUserRating ? baseSum + state.rating : baseSum;
  const average = count > 0 ? sum / count : 0;
  return { count, average };
}

function formatCompactCount(count) {
  const n = Math.max(0, Number(count) || 0);
  const trim = (value) => {
    const rounded = Math.round(value * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  };
  if (n >= 1000000) return `${trim(n / 1000000)}M`;
  if (n >= 1000) return `${trim(n / 1000)}K`;
  return n.toLocaleString('en-US');
}

function formatRatingLabel(state) {
  return `${getRatingStats(state).average.toFixed(1)}/5`;
}

function formatRatingCount(state) {
  const { count } = getRatingStats(state);
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'Rating' : 'Ratings'}`;
}

function infoRow(label, value) {
  if (!value) return '';
  return `
    <div class="movietb-info-row">
      <dt>${escapeHtml(label)}</dt>
      <dd>${escapeHtml(value)}</dd>
    </div>
  `;
}

function collectMovieInfoRows(movie) {
  const categoryLabel = categoryNames[movie.category] || firstPresent(movie.category);
  const summary = firstPresent(movie.summary, movie.description, movie.synopsis);
  const director = firstPresent(movie.director);
  const starCast = firstPresent(movie.starCast, movie.cast, movie.stars);
  const release = firstPresent(movie.releaseDate, movie.year, movie.releaseYear, movie.date);
  const language = firstPresent(movie.language);
  const format = firstPresent(movie.format);
  const genre = firstPresent(movie.genre);
  const duration = firstPresent(movie.duration, movie.runtime);

  return {
    summary,
    director,
    starCast,
    previewRows: [
      infoRow('Summary', summary),
      infoRow('Director', director),
      infoRow('Cast', starCast)
    ].join(''),
    expandedRows: [
      infoRow('Summary', summary),
      infoRow('Director', director),
      infoRow('Star Cast', starCast),
      infoRow('Category', categoryLabel),
      infoRow('Release', release),
      infoRow('Language', language),
      infoRow('Format', format),
      infoRow('Genre', genre),
      infoRow('Duration', duration)
    ].join('')
  };
}

function resolveRelatedPoster(movie) {
  const poster = firstPresent(movie.posterUrl, movie.thumbnail, movie.poster);
  if (poster) return poster;
  const ytId = getYouTubeId(movie.embedUrl || movie.trailerUrl || '');
  if (ytId) return `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
  return 'assets/images/placeholder.jpg';
}

function shuffleOnce(items) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// NOTE: ad injection ab yahan nahi hota. loadMovieDetails() me innerHTML ke
// baad injectBannerAd() call hota hai.
function buildMovieTbBelowPlayerHtml(movie, id) {
  const state = readReactionState(id);
  const info = collectMovieInfoRows(movie);
  const title = firstPresent(movie.title, 'Movie details');
  const hasInfo = Boolean(info.previewRows.trim() || info.expandedRows.trim());

  return `
    <div class="movietb-below-player">
      <section class="movietb-reactions" aria-label="Movie reactions">
        <div class="movietb-vote-pill" role="group" aria-label="Like or dislike this movie">
          <button type="button" class="movietb-react-btn" data-vote="like" aria-label="Like this movie" aria-pressed="${state.vote === 'like'}">
            <span aria-hidden="true">👍</span>
            <span class="movietb-like-count">${formatCompactCount(getDisplayedLikeCount(state))}</span>
          </button>
          <span class="movietb-vote-divider" aria-hidden="true"></span>
          <button type="button" class="movietb-react-btn" data-vote="dislike" aria-label="Dislike this movie" aria-pressed="${state.vote === 'dislike'}">
            <span aria-hidden="true">👎</span>
          </button>
        </div>
        <div class="movietb-rating" aria-label="Movie rating">
          <div class="movietb-stars" role="group" aria-label="Rate this movie">
            ${[1, 2, 3, 4, 5].map((star) => `
              <button type="button" class="movietb-star" data-star="${star}" aria-label="Rate ${star} star${star > 1 ? 's' : ''}" aria-pressed="${state.rating >= star}">★</button>
            `).join('')}
          </div>
          <div class="movietb-rating-copy">
            <strong class="movietb-rating-score">${formatRatingLabel(state)}</strong>
            <span class="movietb-rating-count">${formatRatingCount(state)}</span>
          </div>
        </div>
      </section>

      <section class="movietb-movie-info" aria-label="Movie information">
        <div class="movietb-info-top">
          <h1 class="movietb-movie-title">${escapeHtml(title)}</h1>
          ${hasInfo ? `<button type="button" class="movietb-info-toggle" aria-expanded="false">View</button>` : ''}
        </div>
        ${hasInfo ? `
          <dl class="movietb-info-preview">${info.previewRows}</dl>
          <div class="movietb-info-expand-wrap">
            <dl class="movietb-info-expanded">${info.expandedRows}</dl>
          </div>
        ` : ''}
      </section>

      <section class="movietb-ad-placeholder" aria-label="Advertisement">
        <span class="movietb-ad-label">Advertisement</span>
        <div class="movietb-ad-frame" id="movietb-ad-frame"></div>
      </section>

      <section class="movietb-related" aria-label="More from this category">
        <h2 class="movietb-related-heading">More From This Category</h2>
        <div class="movietb-related-grid" id="movietb-related-grid">
          <p class="movietb-related-status">Loading related titles...</p>
        </div>
      </section>
    </div>
  `;
}

function applyReactionUi(root, state) {
  root.querySelectorAll('.movietb-react-btn').forEach((btn) => {
    const active = btn.dataset.vote === state.vote;
    btn.classList.toggle('is-active', active);
    btn.classList.toggle('is-liked', btn.dataset.vote === 'like' && active);
    btn.classList.toggle('is-disliked', btn.dataset.vote === 'dislike' && active);
    btn.setAttribute('aria-pressed', String(active));
  });

  const likeCount = root.querySelector('.movietb-like-count');
  if (likeCount) {
    const exact = getDisplayedLikeCount(state);
    likeCount.textContent = formatCompactCount(exact);
    likeCount.title = exact.toLocaleString('en-US');
  }

  root.querySelectorAll('.movietb-star').forEach((btn) => {
    const star = Number(btn.dataset.star);
    const active = state.rating >= star;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  const score = root.querySelector('.movietb-rating-score');
  const count = root.querySelector('.movietb-rating-count');
  if (score) score.textContent = formatRatingLabel(state);
  if (count) count.textContent = formatRatingCount(state);
}

function initMovieTbBelowPlayer(movie, id) {
  const root = document.querySelector('.movietb-below-player');
  if (!root) return;

  const state = readReactionState(id);
  applyReactionUi(root, state);

  root.querySelectorAll('.movietb-react-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextVote = btn.dataset.vote;
      state.vote = state.vote === nextVote ? '' : nextVote;
      writeReactionState(id, state);
      applyReactionUi(root, state);
    });
  });

  root.querySelectorAll('.movietb-star').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.ratedThisSession || state.rating > 0) return;
      const star = Number(btn.dataset.star);
      if (!star) return;
      state.rating = star;
      state.ratedThisSession = true;
      writeReactionState(id, state);
      applyReactionUi(root, state);
      root.querySelector('.movietb-stars')?.classList.add('is-locked');
    });
  });

  if (state.ratedThisSession || state.rating > 0) {
    root.querySelector('.movietb-stars')?.classList.add('is-locked');
  }

  const toggle = root.querySelector('.movietb-info-toggle');
  const infoCard = root.querySelector('.movietb-movie-info');
  if (toggle && infoCard) {
    toggle.addEventListener('click', () => {
      const expanded = infoCard.classList.toggle('is-expanded');
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.textContent = expanded ? 'Hide' : 'View';
    });
  }

  loadRelatedMovies(movie, id);
}

async function loadRelatedMovies(movie, currentId) {
  const grid = document.getElementById('movietb-related-grid');
  if (!grid) return;

  const category = firstPresent(movie.category);
  if (!category) {
    grid.innerHTML = `<p class="movietb-related-status">No related titles available.</p>`;
    return;
  }

  try {
    const relatedMovies = await getMovieDetailsCachedValue(`related:${category}`, async () => {
      const q = query(
        collection(db, 'movies'),
        where('category', '==', category),
        limit(14)
      );
      const snapshot = await getDocs(q);
      return snapshot.docs.map((item) => ({ id: item.id, data: item.data() }));
    }, (value) => Array.isArray(value) && value.every((item) =>
      item && typeof item.id === 'string' && item.data &&
      typeof item.data === 'object' && !Array.isArray(item.data)
    ));
    const seenTitles = new Set();
    const related = shuffleOnce(relatedMovies)
      .filter((item) => item.id !== currentId)
      .filter((item) => {
        const title = String(firstPresent(item.data.title, 'Untitled')).trim().toLowerCase();
        if (seenTitles.has(title)) return false;
        seenTitles.add(title);
        return true;
      })
      .slice(0, 10);

    if (!related.length) {
      grid.innerHTML = `<p class="movietb-related-status">No other titles in this category yet.</p>`;
      return;
    }

    grid.innerHTML = related.map((item) => {
      const data = item.data;
      const poster = resolveRelatedPoster(data);
      const title = firstPresent(data.title, 'Untitled');
      const meta = firstPresent(
        categoryNames[data.category] || data.category,
        data.year,
        data.language
      );
      const href = `movie.html?id=${encodeURIComponent(item.id)}`;

      return `
        <a class="movietb-related-card movietb-card" href="${href}" aria-label="Open ${escapeHtml(title)}">
          <div class="movietb-related-poster">
            <img src="${escapeHtml(poster)}" alt="${escapeHtml(title)} poster" loading="lazy" decoding="async"
              onerror="this.onerror=null;this.src='assets/images/placeholder.jpg';">
          </div>
          <h3>${escapeHtml(title)}</h3>
          ${meta ? `<p>${escapeHtml(meta)}</p>` : ''}
        </a>
      `;
    }).join('');
  } catch (error) {
    console.error('Error loading related movies:', error);
    grid.innerHTML = `<p class="movietb-related-status">Unable to load related titles.</p>`;
  }
}

// Reliable YouTube Iframe Progress Tracking
// Ab ye sirf YouTube player render hone ke baad call hota hai aur
// max 30 sec tak iframe dhundta hai (pehle hamesha chalta rehta tha).
function initYouTubeTracking() {
  if (!window.YT && !document.querySelector('script[src*="youtube.com/iframe_api"]')) {
    const tag = document.createElement('script');
    tag.src = "https://www.youtube.com/iframe_api";
    const firstScriptTag = document.getElementsByTagName('script')[0];
    firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
  }

  let attempts = 0;
  const trackerInterval = setInterval(function () {
    attempts += 1;
    if (attempts > 60) {
      clearInterval(trackerInterval);
      return;
    }

    const iframe = document.querySelector('.video-responsive iframe[src*="youtube.com"]');
    if (iframe && window.YT && window.YT.Player) {
      clearInterval(trackerInterval);

      const src = iframe.getAttribute('src');
      if (src && src.indexOf('enablejsapi=1') === -1) {
        iframe.setAttribute('src', src + (src.indexOf('?') === -1 ? '?' : '&') + 'enablejsapi=1');
      }

      const trackedPoints = { 25: false, 50: false, 75: false };
      let progressCheckTimer = null;

      new YT.Player(iframe, {
        events: {
          'onStateChange': function (event) {
            const player = event.target;

            if (event.data === YT.PlayerState.PLAYING) {
              if (typeof gtag === 'function' && !player.hasTrackedStart) {
                gtag('event', 'video_start', {
                  'video_title': document.title,
                  'video_provider': 'youtube'
                });
                player.hasTrackedStart = true;
              }

              if (!progressCheckTimer) {
                progressCheckTimer = setInterval(function () {
                  const duration = player.getDuration();
                  const currentTime = player.getCurrentTime();
                  if (duration > 0) {
                    const percent = Math.floor((currentTime / duration) * 100);
                    [25, 50, 75].forEach(function (pt) {
                      if (percent >= pt && !trackedPoints[pt]) {
                        trackedPoints[pt] = true;
                        if (typeof gtag === 'function') {
                          gtag('event', 'video_progress', {
                            'video_percent': pt,
                            'video_title': document.title
                          });
                        }
                      }
                    });
                  }
                }, 1000);
              }
            } else if (event.data === YT.PlayerState.PAUSED || event.data === YT.PlayerState.ENDED) {
              if (progressCheckTimer) {
                clearInterval(progressCheckTimer);
                progressCheckTimer = null;
              }
              if (event.data === YT.PlayerState.ENDED && typeof gtag === 'function') {
                gtag('event', 'video_complete', {
                  'video_title': document.title,
                  'video_provider': 'youtube'
                });
              }
            }
          }
        }
      });
    }
  }, 500);
}

// Entry point
// (Purana "Timer Download Page Redirection Link" code hata diya: wo page load
//  par chalta tha jab button DOM me tha hi nahi. Ab Download Now button
//  renderNewReleasePage() khud banata hai.)
loadMovieDetails();