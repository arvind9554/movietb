import { db } from './firebase-config.js?v=4';
import {
  collection,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import * as mainModule from './main.js?v=4';
import { registerPublicCacheInvalidation } from './public-cache-invalidation.js?v=4';

const { createMovieCard } = mainModule;
// Safety: agar main.js abhi purani ho (createPosterCard nahi hai) to page nahi tootega,
// bas New Releases purane cards me dikhengi aur console me warning aayegi.
const createPosterCard = mainModule.createPosterCard || mainModule.createMovieCard;
const applyPosterGrid = mainModule.applyPosterGrid || (() => {});

if (!mainModule.createPosterCard) {
  console.warn('[MovieTB] js/main.js purani hai (createPosterCard nahi mila). ' +
    'Naya main.js upload karo, tab New Releases poster cards me dikhengi.');
}

const urlParams = new URLSearchParams(window.location.search);
const normalizedCatParam = String(urlParams.get('cat') || '')
  .trim()
  .toLowerCase()
  .replace(/[\s_]+/g, '-');
const catParam = normalizedCatParam === 'bhojpuri'
  ? 'bhojpuri-movies'
  : normalizedCatParam;

const headingMap = {
  'latest-trailers': 'Latest Trailers',
  'new-releases': 'New Releases',
  'hollywood-english': 'Hollywood (English)',
  'south-dubbed-movies': 'Bollywood Movies',
  'classic-cinema': 'Hollywood (Hindi)',
  'movie-reviews': 'Web Series',
  'story-tv': 'Story TV',
  'bhojpuri-movies': 'Bhojpuri Movies',
};

// Sirf in categories me portrait poster cards dikhenge
const POSTER_CATEGORIES = ['new-releases'];
const PAGE_SIZE = 20;
const CATEGORY_CACHE_TTL_MS = 15 * 60 * 1000;
const categoryPageMemoryCache = new Map();
let categoryCacheGeneration = 0;

let categoryContainer = null;
let loadMoreButton = null;
let usePosterCards = false;
let lastLoadedDocId = null;
let hasMorePages = false;
let isLoadingMore = false;

registerPublicCacheInvalidation(() => {
  categoryCacheGeneration += 1;
  categoryPageMemoryCache.clear();
});

function getCreatedMs(movie) {
  const createdAt = movie.createdAt;
  if (createdAt && typeof createdAt.toMillis === 'function') return createdAt.toMillis();
  if (createdAt && createdAt.seconds) return createdAt.seconds * 1000;
  return 0;
}

function getCategoryPageCacheKey(cursorId) {
  return `movietb:category-page:v4:${catParam}:${cursorId || 'first'}`;
}

function isValidCategoryPage(value) {
  return value && Array.isArray(value.docs) &&
    value.docs.length <= PAGE_SIZE &&
    (value.docs.length > 0 || value.hasMore === false) &&
    value.docs.every((item) => item && typeof item.id === 'string' &&
      item.data && typeof item.data === 'object' && !Array.isArray(item.data)) &&
    typeof value.hasMore === 'boolean';
}

async function getCachedCategoryPage(cursorId) {
  const cacheKey = getCategoryPageCacheKey(cursorId);
  const now = Date.now();
  const memoryEntry = categoryPageMemoryCache.get(cacheKey);
  if (memoryEntry && memoryEntry.expiresAt > now && isValidCategoryPage(memoryEntry.value)) {
    if (memoryEntry.value.docs.length > 0) return memoryEntry.value;
  }
  categoryPageMemoryCache.delete(cacheKey);

  try {
    const serialized = localStorage.getItem(cacheKey);
    if (serialized) {
      const entry = JSON.parse(serialized);
      if (entry && Number.isFinite(entry.expiresAt) && entry.expiresAt > now &&
          isValidCategoryPage(entry.value) && entry.value.docs.length > 0) {
        categoryPageMemoryCache.set(cacheKey, entry);
        return entry.value;
      }
      localStorage.removeItem(cacheKey);
    }
  } catch (error) {
    // Continue with Firestore when storage is unavailable or malformed.
  }

  const generation = categoryCacheGeneration;
  const value = await fetchCategoryPage(cursorId);
  if (generation !== categoryCacheGeneration) {
    return getCachedCategoryPage(cursorId);
  }
  if (!value.docs.length) {
    categoryPageMemoryCache.delete(cacheKey);
    try {
      localStorage.removeItem(cacheKey);
    } catch (error) {
      // Empty pages are never persisted; storage cleanup is optional.
    }
    return value;
  }

  const entry = { expiresAt: Date.now() + CATEGORY_CACHE_TTL_MS, value };
  categoryPageMemoryCache.set(cacheKey, entry);
  try {
    localStorage.setItem(cacheKey, JSON.stringify(entry));
  } catch (error) {
    // Keep using the fetched page in memory if storage is unavailable.
  }
  return value;
}

function buildCategoryQuery(cursorId) {
  const constraints = [
    where('category', '==', catParam),
    orderBy(documentId(), 'asc')
  ];
  if (cursorId) constraints.push(startAfter(cursorId));
  constraints.push(limit(PAGE_SIZE));
  return query(collection(db, 'movies'), ...constraints);
}

async function fetchCategoryPage(cursorId) {
  let snapshot;
  try {
    snapshot = await getDocs(buildCategoryQuery(cursorId));
  } catch (error) {
    console.warn(
      '[MovieTB] Document-ID category query failed; retrying with category-only pagination.',
      error
    );
    const constraints = [where('category', '==', catParam)];
    if (cursorId) {
      constraints.push(orderBy(documentId(), 'asc'));
      constraints.push(startAfter(cursorId));
    }
    constraints.push(limit(PAGE_SIZE));
    snapshot = await getDocs(query(collection(db, 'movies'), ...constraints));
  }

  const docs = snapshot.docs.map((item) => ({ id: item.id, data: item.data() }));
  return {
    docs,
    hasMore: docs.length === PAGE_SIZE
  };
}

function renderCategoryDocs(docs) {
  let pageDocs = docs.slice();
  if (usePosterCards) {
    pageDocs.sort((a, b) => getCreatedMs(b.data) - getCreatedMs(a.data));
  }

  return pageDocs
    .map((item) => (usePosterCards
      ? createPosterCard(item.data, item.id)
      : createMovieCard(item.data, item.id)))
    .join('');
}

function ensureLoadMoreButton(container) {
  let button = document.getElementById('load-more-movies');
  if (!button) {
    const wrapper = document.createElement('div');
    wrapper.className = 'category-load-more';
    wrapper.style.textAlign = 'center';
    wrapper.style.margin = '24px 0';

    button = document.createElement('button');
    button.id = 'load-more-movies';
    button.type = 'button';
    button.className = 'hero-btn hero-btn-primary';
    button.textContent = 'Load More';
    button.dataset.movieTbGenerated = 'true';
    button.style.display = 'none';
    wrapper.appendChild(button);
    container.insertAdjacentElement('afterend', wrapper);
  }

  if (button.dataset.paginationBound !== 'true') {
    button.addEventListener('click', loadMoreCategoryMovies);
    button.dataset.paginationBound = 'true';
  }
  return button;
}

function setLoadMoreVisible(visible) {
  if (!loadMoreButton) return;
  loadMoreButton.hidden = !visible;
  if (loadMoreButton.dataset.movieTbGenerated === 'true') {
    loadMoreButton.style.display = visible ? 'inline-flex' : 'none';
  }
}

async function loadMoreCategoryMovies() {
  if (isLoadingMore || !hasMorePages || !lastLoadedDocId) return;

  isLoadingMore = true;
  loadMoreButton.disabled = true;
  loadMoreButton.textContent = 'Loading...';
  try {
    const page = await getCachedCategoryPage(lastLoadedDocId);
    if (page.docs.length) {
      categoryContainer.insertAdjacentHTML('beforeend', renderCategoryDocs(page.docs));
      lastLoadedDocId = page.docs[page.docs.length - 1].id;
      hasMorePages = page.hasMore;
    } else {
      hasMorePages = false;
    }
    setLoadMoreVisible(hasMorePages);
  } catch (error) {
    console.error('Error fetching more category movies:', error);
  } finally {
    isLoadingMore = false;
    loadMoreButton.disabled = false;
    loadMoreButton.textContent = 'Load More';
  }
}

async function loadCategoryMovies() {
  const container = document.getElementById('category-movies-grid');
  const heading = document.getElementById('category-heading');
  const pageTitle = document.getElementById('cat-page-title');

  if (!container || !heading || !pageTitle) {
    console.error('[MovieTB] Category page is missing required content elements.');
    return;
  }

  if (!catParam || !headingMap[catParam]) {
    window.location.href = 'index.html';
    return;
  }

  heading.innerText = headingMap[catParam];
  pageTitle.innerText = `${headingMap[catParam]} - MovieTB`;

  categoryContainer = container;
  usePosterCards = POSTER_CATEGORIES.includes(catParam);
  loadMoreButton = ensureLoadMoreButton(container);
  setLoadMoreVisible(false);

  try {
    const page = await getCachedCategoryPage(null);

    if (!page.docs.length) {
      container.innerHTML = `<p class="loading">No movies found in this category.</p>`;
      return;
    }

    container.innerHTML = renderCategoryDocs(page.docs);
    lastLoadedDocId = page.docs[page.docs.length - 1].id;
    hasMorePages = page.hasMore;
    setLoadMoreVisible(hasMorePages);

  } catch (error) {
    console.error("Error fetching category:", error);
    container.innerHTML = `<p class="loading">Unable to load movies. Please refresh.</p>`;
  }
}

loadCategoryMovies();