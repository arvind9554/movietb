import { db } from './firebase-config.js';
import { collection, getDocs } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { createMovieCard, renderSkeletonCards } from './main.js';
import { registerPublicCacheInvalidation } from './public-cache-invalidation.js';

const urlParams = new URLSearchParams(window.location.search);
const searchQuery = urlParams.get('q');

const MIN_SEARCH_QUERY_LENGTH = 2;
const MAX_SEARCH_RESULTS = 40;
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const SEARCH_READ_TIMEOUT_MS = 10 * 1000;
const SEARCH_CATALOG_STORAGE_KEY = 'movietb:search:movie-catalog:v1';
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
    sessionStorage.setItem(SEARCH_CATALOG_STORAGE_KEY, JSON.stringify(entry));
  } catch (error) {
    // Keep using the in-memory result if browser storage is unavailable.
  }
}

function removeStoredMovieCatalog() {
  try {
    sessionStorage.removeItem(SEARCH_CATALOG_STORAGE_KEY);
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
    const serialized = sessionStorage.getItem(SEARCH_CATALOG_STORAGE_KEY);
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

  const trimmedQuery = (searchQuery || '').trim();
  if (heading) {
    heading.innerText = trimmedQuery ? `Search Results for: "${trimmedQuery}"` : 'Search Results';
  }

  if (!trimmedQuery) {
    container.innerHTML = '<p class="loading">Please enter a search term.</p>';
    return;
  }
  if (trimmedQuery.length < MIN_SEARCH_QUERY_LENGTH) {
    container.innerHTML = `<p class="loading">Please enter at least ${MIN_SEARCH_QUERY_LENGTH} characters.</p>`;
    return;
  }

  // Show Skeleton Loader
  renderSkeletonCards(container, 8);

  try {
    const allMovies = await getMovieCatalog();
    const cleanQuery = trimmedQuery.toLowerCase();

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
    const queryWords = cleanQuery.split(/\s+/).filter(w => w.length > 0);

    let filteredMovies = [];

    allMovies.forEach((movie) => {
      const title = String(movie.title || '').toLowerCase();
      const cat = String(movie.category || '').toLowerCase();
      const lang = String(movie.language || '').toLowerCase();
      const year = String(movie.releaseYear || movie.year || movie.date || '').toLowerCase();
      const desc = String(movie.description || '').toLowerCase();
      const type = String(movie.type || '').toLowerCase();
      const tags = Array.isArray(movie.tags) ? movie.tags.join(' ').toLowerCase() : String(movie.tags || '').toLowerCase();

      const fullMovieText = `${title} ${cat} ${lang} ${year} ${desc} ${tags} ${type}`;

      // Check direct title match or word-level matches
      const hasDirectTitleMatch = title.includes(cleanQuery) || queryWords.every(word => title.includes(word));
      const hasFullTextMatch = queryWords.some(word => fullMovieText.includes(word));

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

      let score = 0;

      // Exact & Partial Title Match Boosting
      if (title === cleanQuery) score += 100;
      else if (title.includes(cleanQuery)) score += 60;
      else if (hasDirectTitleMatch) score += 40;

      // Word level matching
      let matchedWordCount = 0;
      queryWords.forEach((word) => {
        if (fullMovieText.includes(word)) {
          matchedWordCount++;
          if (title.includes(word)) score += 15;
          else score += 5;
        }
      });

      if (matchedWordCount === queryWords.length) {
        score += 20;
      }

      if (score > 0) {
        filteredMovies.push({ movie, score });
      }
    });

    filteredMovies.sort((a, b) => b.score - a.score);
    const matchedMovies = filteredMovies.map(item => item.movie);

    if (matchedMovies.length > 0) {
      renderMoviesList(container, matchedMovies.slice(0, MAX_SEARCH_RESULTS));
    } else {
      showFallback(container, allMovies, `No exact matches for "${searchQuery}". Here are recommended movies:`, 'Recommended');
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

function showFallback(container, allMovies, message, categoryType) {
  const fallbackMovies = allMovies.slice(0, 8);

  let html = `
    <div style="grid-column: 1 / -1; margin-bottom: 12px; color: #b3b3b3;">
      <p>${message}</p>
    </div>
  `;
  fallbackMovies.forEach((movie) => {
    html += createMovieCard(movie, movie.id);
  });

  container.innerHTML = html;
}

performSearch();