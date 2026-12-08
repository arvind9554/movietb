import { db } from './firebase-config.js?v=4';
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { registerPublicCacheInvalidation } from './public-cache-invalidation.js?v=4';

const urlParams = new URLSearchParams(window.location.search);
const movieId = urlParams.get('id');

const DOWNLOAD_CACHE_TTL_MS = 15 * 60 * 1000;
const downloadMovieMemoryCache = new Map();
let downloadCacheGeneration = 0;

registerPublicCacheInvalidation(() => {
  downloadCacheGeneration += 1;
  downloadMovieMemoryCache.clear();
});

const titleEl = document.getElementById('dl-title');
const metaEl = document.getElementById('dl-meta');
const posterEl = document.getElementById('dl-poster');
const timerEl = document.getElementById('timer-box');
const btnDownload = document.getElementById('btn-download');

let targetWorkerUrl = "";

async function getCachedDownloadMovie(id) {
  const cacheKey = `movietb:download:movie:${encodeURIComponent(id)}:v4`;
  const now = Date.now();
  const memoryEntry = downloadMovieMemoryCache.get(cacheKey);
  if (memoryEntry && memoryEntry.expiresAt > now) return memoryEntry.value;
  downloadMovieMemoryCache.delete(cacheKey);

  try {
    const serialized = localStorage.getItem(cacheKey);
    if (serialized) {
      const entry = JSON.parse(serialized);
      const isValidMovie = entry && (entry.value === null ||
        (typeof entry.value === 'object' && !Array.isArray(entry.value)));
      if (entry && Number.isFinite(entry.expiresAt) && entry.expiresAt > now &&
          isValidMovie) {
        downloadMovieMemoryCache.set(cacheKey, entry);
        return entry.value;
      }
      localStorage.removeItem(cacheKey);
    }
  } catch (error) {
    console.warn('[MovieTB] Download cache read failed; fetching the movie.', error);
  }

  const generation = downloadCacheGeneration;
  const snapshot = await getDoc(doc(db, 'movies', id));
  const value = snapshot.exists() ? snapshot.data() : null;
  if (generation !== downloadCacheGeneration) {
    return getCachedDownloadMovie(id);
  }

  const entry = { expiresAt: Date.now() + DOWNLOAD_CACHE_TTL_MS, value };
  downloadMovieMemoryCache.set(cacheKey, entry);
  try {
    localStorage.setItem(cacheKey, JSON.stringify(entry));
  } catch (error) {
    console.warn('[MovieTB] Download cache write failed; keeping the movie in memory.', error);
  }
  return value;
}

async function initDownloadPage() {
  if (!movieId) {
    titleEl.textContent = "Invalid Movie Link";
    timerEl.style.display = "none";
    return;
  }

  try {
    const data = await getCachedDownloadMovie(movieId);

    if (data) {
      const msgId = data.telegramMsgId || data.messageId || data.msgId;

      titleEl.textContent = data.title || "Movie Download";
      metaEl.textContent = `${data.year || ''} ${data.quality ? '• ' + data.quality : ''} ${data.language ? '• ' + data.language : ''}`;
      
      if (data.posterUrl) {
        posterEl.src = data.posterUrl;
        posterEl.style.display = "inline-block";
      }

      // Cloudflare Worker URL set karein
      if (msgId) {
        targetWorkerUrl = `https://dry-credit-08ff.arvindkp9336.workers.dev?id=${encodeURIComponent(msgId)}`;
      } else {
        targetWorkerUrl = "#";
      }

      startTimer(12);
    } else {
      titleEl.textContent = "Movie Not Found";
      timerEl.style.display = "none";
    }
  } catch (err) {
    console.error("Error loading download page:", err);
    titleEl.textContent = "Error Loading File";
  }
}

function startTimer(seconds) {
  let timeLeft = seconds;
  timerEl.textContent = timeLeft;

  const interval = setInterval(() => {
    timeLeft--;
    timerEl.textContent = timeLeft;

    if (timeLeft <= 0) {
      clearInterval(interval);
      timerEl.style.display = "none";
      btnDownload.disabled = false;
      btnDownload.textContent = "⚡ Download / Fast Stream";
      
      btnDownload.addEventListener('click', () => {
        if (targetWorkerUrl && targetWorkerUrl !== "#") {
          window.location.href = targetWorkerUrl;
        } else {
          alert("Download link currently unavailable.");
        }
      });
    }
  }, 1000);
}

initDownloadPage();