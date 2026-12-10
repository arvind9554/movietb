import { db } from './firebase-config.js?v=5';
import { collection, getDocs } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { createMovieCard, renderSkeletonCards } from './main.js?v=5';
import { registerPublicCacheInvalidation } from './public-cache-invalidation.js?v=5';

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

const DEVANAGARI_CONSONANTS = new Map(Object.entries({
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'gh', 'ज़': 'z',
  'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f'
}));

const DEVANAGARI_VOWELS = new Map(Object.entries({
  'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u',
  'ऊ': 'u', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au',
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u',
  'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  'ं': 'n', 'ँ': 'n', 'ः': 'h', '़': ''
}));

const DEVANAGARI_LONG_VOWELS = new Map(Object.entries({
  'आ': 'aa', 'ई': 'ee', 'ऊ': 'oo', 'ा': 'aa', 'ी': 'ee', 'ू': 'oo'
}));

function transliterateDevanagari(value, preserveLongVowels = false) {
  const characters = Array.from(value);
  let romanized = '';
  const vowelMap = preserveLongVowels
    ? new Map([...DEVANAGARI_VOWELS, ...DEVANAGARI_LONG_VOWELS])
    : DEVANAGARI_VOWELS;

  for (let index = 0; index < characters.length; index += 1) {
    let character = characters[index];
    if (DEVANAGARI_CONSONANTS.has(character)) {
      if (characters[index + 1] === '़' &&
          DEVANAGARI_CONSONANTS.has(`${character}़`)) {
        character += '़';
        index += 1;
      }

      romanized += DEVANAGARI_CONSONANTS.get(character);
      if (characters[index + 1] === '्') {
        index += 1;
      } else if (DEVANAGARI_VOWELS.has(characters[index + 1]) &&
                 characters[index + 1] !== 'ं' &&
                 characters[index + 1] !== 'ँ' &&
                 characters[index + 1] !== 'ः') {
        romanized += vowelMap.get(characters[index + 1]);
        index += 1;
      } else {
        romanized += 'a';
      }
    } else if (DEVANAGARI_VOWELS.has(character)) {
      romanized += vowelMap.get(character);
    } else if (character >= '०' && character <= '९') {
      romanized += String(character.charCodeAt(0) - '०'.charCodeAt(0));
    } else {
      romanized += character;
    }
  }

  return romanized;
}

function removeFinalInherentVowel(value) {
  return value.split(' ').map((word) =>
    /^[a-z]+a$/.test(word) ? word.slice(0, -1) : word
  ).join(' ');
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
  const romanizedQuery = normalizeSearchText(transliterateDevanagari(cleanQuery));
  const longRomanizedQuery = normalizeSearchText(transliterateDevanagari(cleanQuery, true));
  const isDevanagariQuery = /[\u0900-\u097f]/.test(cleanQuery);
  const queryVariants = [...new Set([
    cleanQuery,
    romanizedQuery,
    longRomanizedQuery,
    ...(isDevanagariQuery
      ? [
          normalizeSearchText(removeFinalInherentVowel(romanizedQuery)),
          normalizeSearchText(removeFinalInherentVowel(longRomanizedQuery))
        ]
      : [])
  ])]
    .filter(Boolean)
    .map((query) => {
      const words = query.split(' ');
      return {
        query,
        words,
        isMultiWord: words.length > 1,
        restrictToPrimaryFields: words.length > 1 ||
          words.some((word) => word.length === 1 || /^\d+$/.test(word))
      };
    });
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
      const queryMatches = queryVariants.map((variant) => {
        const hasExactPhraseMatch = containsExactSearchPhrase(primaryText, variant.query);
        const hasAllPrimaryWords = variant.words.every((word) =>
          containsSearchToken(primaryText, word)
        );
        const hasAllTitleWords = variant.words.every((word) =>
          containsSearchToken(title, word)
        );
        const hasStrictMultiWordMatch = variant.isMultiWord &&
          (hasExactPhraseMatch || hasAllPrimaryWords);
        const hasSearchMatch = variant.isMultiWord
          ? hasStrictMultiWordMatch
          : variant.restrictToPrimaryFields
            ? containsSearchToken(primaryText, variant.query)
            : fullMovieText.includes(variant.query);

        return {
          ...variant,
          hasExactPhraseMatch,
          hasAllPrimaryWords,
          hasAllTitleWords,
          hasDirectTitleMatch: hasExactPhraseMatch || hasAllTitleWords,
          hasSearchMatch
        };
      });
      const hasDirectTitleMatch = queryMatches.some((match) => match.hasDirectTitleMatch);
      const matchedQuery = queryMatches.find((match) => match.hasSearchMatch);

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

      if (!matchedQuery) return;

      let score = 0;
      if (title === matchedQuery.query) score = 400;
      else if (title.startsWith(matchedQuery.query)) score = 350;
      else if (matchedQuery.hasExactPhraseMatch) score = 300;
      else if (matchedQuery.hasAllTitleWords) score = 200;
      else if (matchedQuery.hasAllPrimaryWords) score = 100;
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