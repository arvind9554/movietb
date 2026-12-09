import { db } from './firebase-config.js?v=4';
import { collection, getDocs } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { createMovieCard, renderSkeletonCards } from './main.js?v=4';
import { registerPublicCacheInvalidation } from './public-cache-invalidation.js?v=4';

const urlParams = new URLSearchParams(window.location.search);
const searchQuery = urlParams.get('q');

const MIN_SEARCH_QUERY_LENGTH = 2;
const MAX_SEARCH_RESULTS = 40;
const SEARCH_CACHE_TTL_MS = 15 * 60 * 1000;
const SEARCH_READ_TIMEOUT_MS = 10 * 1000;
const SEARCH_CATALOG_STORAGE_KEY = 'movietb:search:movie-catalog:v4';
let movieCatalogMemoryCache = null;
let movieCatalogMemoryExpiresAt = 0;
let movieCatalogGeneration = 0;

registerPublicCacheInvalidation(() => {
  movieCatalogGeneration += 1;
  movieCatalogMemoryCache = null;
  movieCatalogMemoryExpiresAt = 0;
});

function isValidMovieCatalog(value) {
  return Array.isArray(value) && value.every((movie) =>
    movie && typeof movie === 'object' && !Array.isArray(movie) && movie.title
  );
}

function cacheMovieCatalog(movies) {
  const entry = {
    expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
    movies
  };
  movieCatalogMemoryCache = movies;
  movieCatalogMemoryExpiresAt = entry.expiresAt;

  try {
    localStorage.setItem(SEARCH_CATALOG_STORAGE_KEY, JSON.stringify(entry));
  } catch (error) {
    // Keep using the in-memory result if browser storage is unavailable.
  }
}

function removeStoredMovieCatalog() {
  try {
    localStorage.removeItem(SEARCH_CATALOG_STORAGE_KEY);
  } catch (error) {
    // Storage cleanup is optional.
  }
}

function readCachedMovieCatalog(now) {
  if (isValidMovieCatalog(movieCatalogMemoryCache)) {
    return {
      movies: movieCatalogMemoryCache,
      isFresh: movieCatalogMemoryExpiresAt > now
    };
  }

  try {
    const serialized = localStorage.getItem(SEARCH_CATALOG_STORAGE_KEY);
    if (!serialized) return null;

    const entry = JSON.parse(serialized);
    if (entry && Number.isFinite(entry.expiresAt) && isValidMovieCatalog(entry.movies)) {
      movieCatalogMemoryCache = entry.movies;
      movieCatalogMemoryExpiresAt = entry.expiresAt;
      return { movies: entry.movies, isFresh: entry.expiresAt > now };
    }

    removeStoredMovieCatalog();
  } catch (error) {
    // Fall through to Firestore when storage is unavailable or malformed.
    removeStoredMovieCatalog();
  }

  return null;
}

function normalizeSearchText(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function containsSearchToken(text, token) {
  if (/^\d+$/.test(token)) {
    return new RegExp(`(^|[^a-z0-9])${token}($|[^a-z0-9])`).test(text);
  }
  return text.includes(token);
}

function containsExactSearchPhrase(text, phrase) {
  const tokens = phrase.split(' ');
  const firstIsNumber = /^\d+$/.test(tokens[0]);
  const lastIsNumber = /^\d+$/.test(tokens[tokens.length - 1]);
  if (!firstIsNumber && !lastIsNumber) return text.includes(phrase);

  const escapedPhrase = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = firstIsNumber ? '(^|[^a-z0-9])' : '';
  const end = lastIsNumber ? '($|[^a-z0-9])' : '';
  return new RegExp(`${start}${escapedPhrase}${end}`).test(text);
}

async function getMovieCatalog() {
  const now = Date.now();
  const cached = readCachedMovieCatalog(now);
  if (cached && cached.isFresh) return cached.movies;

  const generation = movieCatalogGeneration;
  try {
    let timeoutId;
    const snapshot = await Promise.race([
      getDocs(collection(db, "movies")),
      new Promise((resolve, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error('Search catalog read timed out.')),
          SEARCH_READ_TIMEOUT_MS
        );
      })
    ]).finally(() => clearTimeout(timeoutId));

    if (generation !== movieCatalogGeneration) return getMovieCatalog();
    const movies = [];
    snapshot.forEach((doc) => {
      const movieData = doc.data();
      if (movieData && movieData.title) {
        movies.push({ id: doc.id, ...movieData });
      }
    });
    cacheMovieCatalog(movies);
    return movies;
  } catch (error) {
    if (cached && cached.movies.length) {
      console.warn('[MovieTB] Search catalog read failed; using cached results.', error);
      return cached.movies;
    }
    throw error;
  }
}

async function performSearch() {
  const container = document.getElementById('search-results-grid');
  const heading = document.getElementById('search-query-heading');

  if (!container) return;

  const trimmedQuery = (searchQuery || '').trim().replace(/\s+/g, ' ');
  const cleanQuery = normalizeSearchText(trimmedQuery);
  if (trimmedQuery) {
    const title = `Search "${trimmedQuery}" - MovieTB`;
    const description = `Browse MovieTB search results for ${trimmedQuery}, including movies, trailers and web series.`;
    const canonical = `https://www.movietb.com/search.html?q=${encodeURIComponent(trimmedQuery)}`;
    document.title = title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', description);
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonical);
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', canonical);
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', title);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', description);
    document.querySelector('meta[name="twitter:url"]')?.setAttribute('content', canonical);
    document.querySelector('meta[name="twitter:title"]')?.setAttribute('content', title);
    document.querySelector('meta[name="twitter:description"]')?.setAttribute('content', description);

    let breadcrumbSchema = document.getElementById('movietb-search-breadcrumb');
    if (!breadcrumbSchema) {
      breadcrumbSchema = document.createElement('script');
      breadcrumbSchema.id = 'movietb-search-breadcrumb';
      breadcrumbSchema.type = 'application/ld+json';
      document.head.appendChild(breadcrumbSchema);
    }
    breadcrumbSchema.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://movietb.com/' },
        { '@type': 'ListItem', position: 2, name: `Search: ${trimmedQuery}`, item: canonical }
      ]
    });
  }
  if (heading) {
    heading.innerText = trimmedQuery ? `Search Results for: "${trimmedQuery}"` : 'Search Results';
  }

  if (!cleanQuery) {
    container.innerHTML = '<p class="loading">Please enter a search term.</p>';
    return;
  }
  if (cleanQuery.length < MIN_SEARCH_QUERY_LENGTH) {
    container.innerHTML = `<p class="loading">Please enter at least ${MIN_SEARCH_QUERY_LENGTH} characters.</p>`;
    return;
  }

  // Show Skeleton Loader
  renderSkeletonCards(container, 8);

  try {
    const allMovies = await getMovieCatalog();

    // Intent Flags
    const isHollywoodTarget = cleanQuery.includes('hollywood');
    const isBollywoodTarget = cleanQuery.includes('bollywood');
    const isHindiTarget = cleanQuery.includes('hindi');
    const isBhojpuriTarget = cleanQuery.includes('bhojpuri');
    const isTrailerTarget = cleanQuery.includes('trailer') || cleanQuery.includes('teaser');
    const isStoryTvTarget = cleanQuery.includes('story') || cleanQuery.includes('tv') || cleanQuery.includes('serial');
    
    const isSeriesTarget = cleanQuery.includes('series') || 
                           cleanQuery.includes('webseries') || 
                           cleanQuery.includes('web series') || 
                           cleanQuery.includes('episode') || 
                           cleanQuery.includes('ep') || 
                           cleanQuery.includes('season');

    const has2026 = cleanQuery.includes('2026');

    // Split query words
    const queryWords = cleanQuery.split(' ');
    const isMultiWordQuery = queryWords.length > 1;
    const restrictToPrimaryFields = isMultiWordQuery ||
      queryWords.some((word) => word.length === 1 || /^\d+$/.test(word));

    let filteredMovies = [];

    allMovies.forEach((movie) => {
      const title = normalizeSearchText(movie.title);
      const normalizedTitle = normalizeSearchText(movie.normalizedTitle);
      const aliases = Array.isArray(movie.aliases) ? movie.aliases : [movie.aliases];
      const primaryText = normalizeSearchText(
        [title, normalizedTitle, ...aliases.map(normalizeSearchText)].filter(Boolean).join(' ')
      );
      const cat = normalizeSearchText(movie.category);
      const lang = normalizeSearchText(movie.language);
      const year = normalizeSearchText(movie.releaseYear || movie.year || movie.date);
      const desc = normalizeSearchText(movie.description);
      const type = normalizeSearchText(movie.type);
      const tags = normalizeSearchText(Array.isArray(movie.tags) ? movie.tags.join(' ') : movie.tags);

      const fullMovieText = `${title} ${cat} ${lang} ${year} ${desc} ${tags} ${type}`;
      const hasExactPhraseMatch = containsExactSearchPhrase(primaryText, cleanQuery);
      const hasAllPrimaryWords = queryWords.every((word) => containsSearchToken(primaryText, word));
      const hasAllTitleWords = queryWords.every((word) => containsSearchToken(title, word));
      const hasDirectTitleMatch = hasExactPhraseMatch || hasAllTitleWords;
      const hasStrictMultiWordMatch = isMultiWordQuery &&
        (hasExactPhraseMatch || hasAllPrimaryWords);
      const hasSearchMatch = isMultiWordQuery
        ? hasStrictMultiWordMatch
        : restrictToPrimaryFields
          ? containsSearchToken(primaryText, cleanQuery)
          : fullMovieText.includes(cleanQuery);

      // 🛑 STRICT EXCLUSIONS (Bypass if query matches movie title)
      if (!hasDirectTitleMatch) {
        if (!isSeriesTarget && (cat.includes('series') || type.includes('series') || title.includes('season') || title.includes('s01') || title.includes('episode') || title.includes('ep '))) return;
        if (!isTrailerTarget && (cat.includes('trailer') || title.includes('trailer') || cat.includes('teaser'))) return;
        if (!isStoryTvTarget && !isSeriesTarget && (cat.includes('story tv') || cat.includes('story-tv') || cat.includes('serial'))) return;

        if (isHollywoodTarget) {
          const isHollywoodExplicit = cat.includes('hollywood') || tags.includes('hollywood') || title.includes('hollywood');
          const isEnglishLang = lang.includes('english') || cat.includes('english');
          if (!isHollywoodExplicit && !isEnglishLang) return;
        }
      }

      if (!hasSearchMatch) return;

      let score = 0;
      if (title === cleanQuery) score = 400;
      else if (title.startsWith(cleanQuery)) score = 350;
      else if (hasExactPhraseMatch) score = 300;
      else if (hasAllTitleWords) score = 200;
      else if (hasAllPrimaryWords) score = 100;
      else score = 10;

      filteredMovies.push({ movie, score });
    });

    filteredMovies.sort((a, b) => b.score - a.score);
    const matchedMovies = filteredMovies.map(item => item.movie);

    if (matchedMovies.length > 0) {
      renderMoviesList(container, matchedMovies.slice(0, MAX_SEARCH_RESULTS));
    } else {
      container.innerHTML = '<p class="loading">No matching movies found.</p>';
    }

  } catch (error) {
    console.error("Search error:", error);
    container.innerHTML = `<p class="loading">Connection issue. Please refresh the page.</p>`;
  }
}

function renderMoviesList(container, movies) {
  let html = '';
  movies.forEach((movie) => {
    html += createMovieCard(movie, movie.id);
  });
  container.innerHTML = html;
}

performSearch();