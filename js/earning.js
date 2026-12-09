import { db } from './firebase-config.js?v=4';
import { collection, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const CACHE_KEY = 'movietb:earning-posts:v1';
const CACHE_TTL_MS = 5 * 60 * 1000;
const grid = document.getElementById('earning-posts-grid');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function createdTime(post) {
  if (post.createdAt?.toMillis) return post.createdAt.toMillis();
  if (post.createdAt?.seconds) return post.createdAt.seconds * 1000;
  if (post.updatedAt?.toMillis) return post.updatedAt.toMillis();
  if (post.updatedAt?.seconds) return post.updatedAt.seconds * 1000;
  return 0;
}

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (!entry || !Array.isArray(entry.posts) || Date.now() - entry.savedAt > CACHE_TTL_MS) return null;
    return entry.posts;
  } catch (_) {
    return null;
  }
}

function writeCache(posts) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), posts }));
  } catch (_) {
    // The public page still works if storage is unavailable.
  }
}

function renderEmpty() {
  if (!grid) return;
  grid.innerHTML = `
    <div class="earning-empty">
      <h2>No earning posts yet</h2>
      <p>Published earning guides will appear here soon.</p>
    </div>
  `;
}

function renderPosts(posts) {
  if (!grid) return;
  if (!posts.length) {
    renderEmpty();
    return;
  }

  grid.innerHTML = posts.map(post => `
    <article class="earning-post-card">
      ${post.imageUrl ? `<img class="earning-post-image" src="${escapeHtml(post.imageUrl)}" alt="${escapeHtml(post.title || 'Earning guide')}" loading="lazy" onerror="this.style.display='none'">` : ''}
      <div class="earning-post-body">
        ${post.category ? `<span class="earning-post-category">${escapeHtml(post.category)}</span>` : ''}
        <h2>${escapeHtml(post.title || 'Untitled Guide')}</h2>
        ${post.summary ? `<p class="earning-post-summary">${escapeHtml(post.summary)}</p>` : ''}
        ${post.details ? `<div class="earning-post-details">${escapeHtml(post.details).replace(/\n/g, '<br>')}</div>` : ''}
      </div>
    </article>
  `).join('');
}

async function loadPosts() {
  const cached = readCache();
  if (cached) {
    renderPosts(cached);
    return;
  }

  try {
    const snapshot = await getDocs(query(
      collection(db, 'earningPosts'),
      where('status', '==', 'published')
    ));
    const posts = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))
      .sort((a, b) => createdTime(b) - createdTime(a));
    writeCache(posts);
    renderPosts(posts);
  } catch (_) {
    if (!cached) renderEmpty();
  }
}

loadPosts();
