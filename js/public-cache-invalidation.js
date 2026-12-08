const PUBLIC_CACHE_PREFIXES = [
  'movietb:homepage:v1:',
  'movietb:category-page:v1:',
  'movietb:search:',
  'movietb:movie-details:',
  'movietb:download:',
  'movietb:blog-post:'
];
const INVALIDATION_KEY = 'movietb:public-cache-invalidation:v1';
const INVALIDATION_EVENT = 'movietb:public-cache-invalidated';

function clearStoredPublicCaches() {
  ['sessionStorage', 'localStorage'].forEach((storageName) => {
    try {
      const storage = window[storageName];
      const keys = [];
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (key && PUBLIC_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
          keys.push(key);
        }
      }
      keys.forEach((key) => storage.removeItem(key));
    } catch (error) {
      console.warn(`[MovieTB] Could not clear public ${storageName} caches.`, error);
    }
  });
}

function readInvalidationToken() {
  let sessionToken = '';
  let localToken = '';
  try {
    sessionToken = sessionStorage.getItem(INVALIDATION_KEY) || '';
  } catch (error) {
    console.warn('[MovieTB] Could not read the session cache invalidation marker.', error);
  }
  try {
    localToken = localStorage.getItem(INVALIDATION_KEY) || '';
  } catch (error) {
    console.warn('[MovieTB] Could not read the shared cache invalidation marker.', error);
  }
  return `${sessionToken}|${localToken}`;
}

export function invalidatePublicMovieCaches() {
  clearStoredPublicCaches();
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  try {
    sessionStorage.setItem(INVALIDATION_KEY, token);
  } catch (error) {
    console.warn('[MovieTB] Could not persist the session cache invalidation marker.', error);
  }
  try {
    localStorage.setItem(INVALIDATION_KEY, token);
  } catch (error) {
    console.warn('[MovieTB] Could not broadcast the cache invalidation marker.', error);
  }

  window.dispatchEvent(new Event(INVALIDATION_EVENT));
}

export function registerPublicCacheInvalidation(clearMemoryCache) {
  let lastToken = readInvalidationToken();

  function invalidateIfChanged() {
    const token = readInvalidationToken();
    if (token === lastToken) return;
    lastToken = token;
    clearStoredPublicCaches();
    clearMemoryCache();
  }

  function handleStorage(event) {
    if (event.key === INVALIDATION_KEY) invalidateIfChanged();
  }

  window.addEventListener('storage', handleStorage);
  window.addEventListener('pageshow', invalidateIfChanged);
  window.addEventListener(INVALIDATION_EVENT, invalidateIfChanged);

  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener('pageshow', invalidateIfChanged);
    window.removeEventListener(INVALIDATION_EVENT, invalidateIfChanged);
  };
}
