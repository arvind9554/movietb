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

function safeEarningImageUrl(value) {
  const url = String(value || '').trim();
  if (!url) return '';
  if (/[\u0000-\u001F\u007F]/.test(url) || url.includes('\\')) return '';
  if (url.startsWith('./') || (url.startsWith('/') && !url.startsWith('//'))) return url;
  if (!/^https:\/\//i.test(url)) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname && !parsed.username && !parsed.password
      ? parsed.href
      : '';
  } catch (_) {
    return '';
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

  const firstPost = posts[0];
  const firstImage = safeEarningImageUrl(firstPost.imageUrl) || 'https://movietb.com/assets/images/placeholder.jpg';
  document.getElementById('earning-og-image')?.setAttribute('content', firstImage);
  document.getElementById('earning-twitter-image')?.setAttribute('content', firstImage);

  let schema = document.getElementById('movietb-earning-schema');
  if (!schema) {
    schema = document.createElement('script');
    schema.id = 'movietb-earning-schema';
    schema.type = 'application/ld+json';
    document.head.appendChild(schema);
  }
  schema.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Online Earning Guides',
    itemListElement: posts.map((post, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: post.title || 'Earning Guide',
      description: post.summary || post.details || '',
      ...(safeEarningImageUrl(post.imageUrl) ? { image: safeEarningImageUrl(post.imageUrl) } : {})
    }))
  });

  grid.innerHTML = posts.map(post => `
    <article class="earning-post-card">
      ${safeEarningImageUrl(post.imageUrl) ? `<img class="earning-post-image" src="${escapeHtml(safeEarningImageUrl(post.imageUrl))}" alt="${escapeHtml(post.title || 'Earning guide')} earning guide image" loading="lazy" decoding="async" onerror="this.style.display='none'">` : ''}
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
