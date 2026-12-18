// ==UserScript==
// @name         Steam Workshop Comment Search
// @namespace    https://github.com/DeonHolo/SteamWorkshopCommentSearch
// @version      1.3.0
// @description  Load and live-search all comments on any Steam Workshop item page with parallel batch fetching, keyword highlighting, and author filtering.
// @author       DeonHolo
// @match        https://steamcommunity.com/sharedfiles/filedetails/*
// @match        https://steamcommunity.com/workshop/filedetails/*
// @icon         https://steamcommunity.com/favicon.ico
// @grant        none
// @license      MIT
// @homepageURL  https://github.com/DeonHolo/SteamWorkshopCommentSearch
// @supportURL   https://github.com/DeonHolo/SteamWorkshopCommentSearch/issues
// ==/UserScript==

(function () {
  'use strict';

  const BATCH_SIZE = 500;
  const MAX_CONCURRENCY = 4;
  const REQUEST_DELAY_MS = 100;
  const MAX_RETRIES = 4;
  const MAX_RENDERED_RESULTS = 500;
  const CACHE_DB_NAME = 'swcs_comment_cache_v1';
  const CACHE_STORE_NAME = 'threads';
  const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  const CACHE_MAX_ITEMS = 15;

  function openCacheDb() {
    return new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      try {
        const req = indexedDB.open(CACHE_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(CACHE_STORE_NAME)) {
            db.createObjectStore(CACHE_STORE_NAME, { keyPath: 'fileId' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function readCache(fileId) {
    const db = await openCacheDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(CACHE_STORE_NAME, 'readonly');
        const req = tx.objectStore(CACHE_STORE_NAME).get(String(fileId));
        req.onsuccess = () => {
          const entry = req.result;
          if (!entry || Date.now() - entry.savedAt > CACHE_TTL_MS) return resolve(null);
          resolve(entry);
        };
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function writeCache(fileId, batchesMap, total, allLoadedFlag) {
    const db = await openCacheDb();
    if (!db) return;
    const entries = Array.from(batchesMap.entries());
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(CACHE_STORE_NAME);
        store.put({
          fileId: String(fileId),
          savedAt: Date.now(),
          total,
          allLoaded: allLoadedFlag,
          batches: entries,
        });
        const allReq = store.getAllKeys();
        allReq.onsuccess = () => {
          const keys = allReq.result || [];
          if (keys.length > CACHE_MAX_ITEMS) {
            const metaReq = store.getAll();
            metaReq.onsuccess = () => {
              const sorted = (metaReq.result || []).sort((a, b) => a.savedAt - b.savedAt);
              for (let i = 0; i < sorted.length - CACHE_MAX_ITEMS; i++) {
                store.delete(sorted[i].fileId);
              }
            };
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (_) {
        resolve();
      }
    });
  }

  async function deleteCache(fileId) {
    const db = await openCacheDb();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
        tx.objectStore(CACHE_STORE_NAME).delete(String(fileId));
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (_) {
        resolve();
      }
    });
  }

  function collectCreatorIdentities(ownerId) {
    const miniprofiles = new Set();
    const profileUrls = new Set();
    if (ownerId) {
      profileUrls.add(`https://steamcommunity.com/profiles/${ownerId}`);
      // Convert 64-bit SteamID to 32-bit account/miniprofile ID when valid
      try {
        const id64 = BigInt(ownerId);
        const base = BigInt('76561197960265728');
        if (id64 > base) miniprofiles.add(String(id64 - base));
      } catch (_) {}
    }

    document.querySelectorAll('.creatorsBlock .friendBlock, .rightDetailsBlock .friendBlock').forEach((block) => {
      const mp = block.getAttribute('data-miniprofile');
      if (mp) miniprofiles.add(String(mp).trim());
      const link = block.querySelector('a.friendBlockLinkOverlay, a[href*="/profiles/"], a[href*="/id/"]');
      if (link && link.href) {
        const norm = link.href.replace(/\/+$/, '').toLowerCase();
        profileUrls.add(norm);
        const mp2 = link.getAttribute('data-miniprofile');
        if (mp2) miniprofiles.add(String(mp2).trim());
      }
    });

    return { miniprofiles, profileUrls };
  }

  function findCommentThreadInfo() {
    const threadEl = document.querySelector('[id^="commentthread_PublishedFile_Public_"][id$="_area"]');
    if (!threadEl) return null;

    const match = threadEl.id.match(/^commentthread_PublishedFile_Public_(\d+)_(\d+)_area$/);
    if (!match) return null;

    const ownerId = match[1];
    const fileId = match[2];
    const threadKey = `PublishedFile_Public_${ownerId}_${fileId}`;
    const postsContainer = document.getElementById(`commentthread_${threadKey}_posts`);
    if (!postsContainer) return null;

    const totalEl = document.getElementById(`commentthread_${threadKey}_totalcount`);
    const totalCount = totalEl ? parseInt(totalEl.textContent.replace(/[^\d]/g, ''), 10) || 0 : 0;

    let extendedData = '';
    try {
      const threadObj = window.g_rgCommentThreads && window.g_rgCommentThreads[threadKey];
      if (threadObj && threadObj.m_rgCommentData && threadObj.m_rgCommentData.extended_data) {
        extendedData = threadObj.m_rgCommentData.extended_data;
      }
    } catch (_) {}

    return {
      threadEl,
      postsContainer,
      ownerId,
      fileId,
      totalCount,
      extendedData,
      creators: collectCreatorIdentities(ownerId),
      endpoint: `/comment/PublishedFile_Public/render/${ownerId}/${fileId}/`,
    };
  }

  function injectStyles() {
    if (document.getElementById('swcs-styles')) return;
    const style = document.createElement('style');
    style.id = 'swcs-styles';
    style.textContent = `
      #swcs-bar {
        margin: 0 0 10px 0;
        padding: 0;
        background: rgba(0, 0, 0, 0.25);
        border: 1px solid rgba(103, 193, 245, 0.14);
        border-radius: 2px;
        font-family: inherit;
        color: #8f98a0;
      }
      #swcs-header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 10px;
        background: rgba(22, 32, 45, 0.65);
        border-bottom: 1px solid rgba(0, 0, 0, 0.45);
        font-size: 13px;
      }
      #swcs-title {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: #8f98a0;
        font-weight: normal;
      }
      #swcs-title img, #swcs-title svg {
        width: 16px;
        height: 16px;
        opacity: 0.85;
        vertical-align: middle;
        flex-shrink: 0;
      }
      #swcs-author-toggle {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: #8f98a0;
        cursor: pointer;
        user-select: none;
        margin-left: 8px;
      }
      #swcs-author-toggle:hover {
        color: #c6d4df;
      }
      #swcs-author-only {
        appearance: none;
        -webkit-appearance: none;
        width: 14px;
        height: 14px;
        margin: 0;
        background: rgba(0, 0, 0, 0.55);
        border: 1px solid #3c4b5c;
        border-radius: 1px;
        cursor: pointer;
        display: inline-grid;
        place-content: center;
        flex-shrink: 0;
      }
      #swcs-author-only:hover {
        border-color: #67c1f5;
      }
      #swcs-author-only:checked::before {
        content: "";
        width: 8px;
        height: 8px;
        background: #67c1f5;
        clip-path: polygon(14% 44%, 0 65%, 50% 100%, 100% 16%, 80% 0%, 43% 62%);
      }
      #swcs-controls {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        padding: 8px 10px;
      }
      #swcs-search-wrap {
        flex: 1 1 220px;
        min-width: 180px;
        background: rgba(0, 0, 0, 0.65);
        border: 1px solid #000000;
        box-shadow: 0 1px 0 rgba(255, 255, 255, 0.1), inset 0 1px 2px rgba(0, 0, 0, 0.6);
        border-radius: 3px;
        padding: 0 8px;
        display: flex;
        align-items: center;
      }
      #swcs-search-wrap:focus-within {
        border-color: #417a9b;
      }
      #swcs-search {
        width: 100%;
        height: 26px;
        background: transparent;
        border: none;
        color: #c6d4df;
        font-family: inherit;
        font-size: 13px;
        outline: none;
      }
      #swcs-search::placeholder {
        color: #6a7b8c;
        font-style: italic;
      }
      #swcs-bar .swcs-btn {
        display: inline-block;
        padding: 0 10px;
        height: 26px;
        line-height: 26px;
        border: 1px solid rgba(103, 193, 245, 0.25);
        border-radius: 2px;
        background: rgba(103, 193, 245, 0.14);
        color: #67c1f5;
        font-family: inherit;
        font-size: 12px;
        cursor: pointer;
        text-decoration: none;
        white-space: nowrap;
      }
      #swcs-bar .swcs-btn:hover:not(:disabled) {
        background: rgba(103, 193, 245, 0.28);
        color: #ffffff;
        border-color: rgba(103, 193, 245, 0.45);
      }
      #swcs-bar .swcs-btn:disabled {
        opacity: 0.45;
        cursor: default;
      }
      #swcs-bar .swcs-btn-secondary {
        background: rgba(255, 255, 255, 0.08);
        border-color: rgba(255, 255, 255, 0.12);
        color: #c6d4df;
      }
      #swcs-bar .swcs-btn-secondary:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.16);
        color: #ffffff;
        border-color: rgba(255, 255, 255, 0.25);
      }
      #swcs-bar .swcs-btn-stop {
        display: none;
        background: rgba(163, 51, 51, 0.28);
        border-color: rgba(196, 77, 77, 0.45);
        color: #f0b3b3;
      }
      #swcs-bar .swcs-btn-stop:hover {
        background: rgba(196, 77, 77, 0.45);
        color: #ffffff;
      }
      #swcs-status {
        font-size: 12px;
        color: #8f98a0;
      }
      #swcs-status b {
        color: #c6d4df;
        font-weight: normal;
      }
      #swcs-show-more-wrap {
        text-align: center;
        margin: 8px 0 12px 0;
      }
      mark.swcs-hl {
        background: rgba(103, 193, 245, 0.35);
        color: #ffffff;
        padding: 0 2px;
        border-radius: 2px;
        border-bottom: 1px solid #67c1f5;
      }
    `;
    document.head.appendChild(style);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function fetchBatch(endpoint, start, count, extendedData, signal, onRateLimit) {
    const body = new URLSearchParams({
      start: String(start),
      totalcount: '0',
      count: String(count),
      sessionid: window.g_sessionID || '',
      extended_data: extendedData || '',
      feature2: '-1',
    });

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: body.toString(),
        signal,
      });

      if (res.status === 429) {
        if (onRateLimit) onRateLimit();
        await sleep(1200 * attempt);
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return res.json();
    }
    throw new Error('Rate limited by Steam (HTTP 429). Try again in a moment.');
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlightMatches(root, query) {
    if (!query) return;
    const regex = new RegExp(escapeRegex(query), 'gi');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && regex.test(node.nodeValue)) {
        textNodes.push(node);
      }
      regex.lastIndex = 0;
    }

    for (const textNode of textNodes) {
      const text = textNode.nodeValue;
      const frag = document.createDocumentFragment();
      let lastIndex = 0;
      let match;
      regex.lastIndex = 0;
      while ((match = regex.exec(text)) !== null) {
        if (match.index > lastIndex) {
          frag.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
        }
        const mark = document.createElement('mark');
        mark.className = 'swcs-hl';
        mark.textContent = match[0];
        frag.appendChild(mark);
        lastIndex = regex.lastIndex;
      }
      if (lastIndex < text.length) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex)));
      }
      textNode.parentNode.replaceChild(frag, textNode);
    }
  }

  function parseCommentsHtml(html, creators) {
    const temp = document.createElement('div');
    temp.innerHTML = html;
    const items = [];
    temp.querySelectorAll('.commentthread_comment').forEach((el) => {
      const textEl = el.querySelector('.commentthread_comment_text');
      const authorEl = el.querySelector('.commentthread_comment_author');
      const text = textEl ? textEl.textContent : '';
      const author = authorEl ? authorEl.textContent : '';

      // Check ONLY the author header / avatar (never the comment body)
      let isAuthor = false;
      if (authorEl) {
        if (authorEl.querySelector('.commentthread_author_badge, .author_badge, .commentthread_author_link .author_badge')) {
          isAuthor = true;
        }
        const authorLink = authorEl.querySelector('a.commentthread_author_link, a[href*="/profiles/"], a[href*="/id/"]');
        if (!isAuthor && authorLink && creators) {
          const mp = authorLink.getAttribute('data-miniprofile');
          if (mp && creators.miniprofiles.has(String(mp).trim())) isAuthor = true;
          if (!isAuthor && authorLink.href) {
            const norm = authorLink.href.replace(/\/+$/, '').toLowerCase();
            if (creators.profileUrls.has(norm)) isAuthor = true;
          }
        }
        // Check [author] ONLY inside the author header line, excluding quoted text
        if (!isAuthor && /\[author\]/i.test(author)) {
          isAuthor = true;
        }
      }
      if (!isAuthor && creators) {
        const avatarEl = el.querySelector('.commentthread_comment_avatar [data-miniprofile]');
        const mp = avatarEl && avatarEl.getAttribute('data-miniprofile');
        if (mp && creators.miniprofiles.has(String(mp).trim())) isAuthor = true;
      }

      items.push({
        id: el.id || '',
        html: el.outerHTML,
        haystack: (text + ' ' + author).toLowerCase(),
        isAuthor,
      });
    });
    return items;
  }

  function init() {
    const info = findCommentThreadInfo();
    if (!info) return;

    injectStyles();

    const nativeIcon = info.threadEl.querySelector('.commentthread_header img, .commentthread_count img');
    const iconHtml = nativeIcon
      ? nativeIcon.outerHTML
      : `<svg viewBox="0 0 16 16" fill="#8f98a0" aria-hidden="true"><path d="M2 2h12v9H6l-4 3V2z"/></svg>`;

    const bar = document.createElement('div');
    bar.id = 'swcs-bar';
    bar.innerHTML = `
      <div id="swcs-header">
        <div style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;">
          <span id="swcs-title">${iconHtml}<span>Search comments</span></span>
          <label id="swcs-author-toggle" title="Only show comments marked as [author]">
            <input id="swcs-author-only" type="checkbox" />
            <span>Author only</span>
          </label>
        </div>
        <div id="swcs-status">Ready</div>
      </div>
      <div id="swcs-controls">
        <button id="swcs-load-btn" class="swcs-btn" type="button">Load all${info.totalCount ? ` (${info.totalCount.toLocaleString()})` : ''}</button>
        <button id="swcs-stop-btn" class="swcs-btn swcs-btn-stop" type="button">Stop</button>
        <div id="swcs-search-wrap">
          <input id="swcs-search" type="text" placeholder="Search loaded comments..." />
        </div>
        <button id="swcs-clear-btn" class="swcs-btn swcs-btn-secondary" type="button">Clear</button>
      </div>
    `;

    info.postsContainer.parentNode.insertBefore(bar, info.postsContainer);

    const loadBtn = bar.querySelector('#swcs-load-btn');
    const stopBtn = bar.querySelector('#swcs-stop-btn');
    const searchInput = bar.querySelector('#swcs-search');
    const authorOnlyCheckbox = bar.querySelector('#swcs-author-only');
    const clearBtn = bar.querySelector('#swcs-clear-btn');
    const statusEl = bar.querySelector('#swcs-status');

    let abortController = null;
    let indexedComments = parseCommentsHtml(info.postsContainer.innerHTML, info.creators);
    const batches = new Map();
    let knownTotal = info.totalCount || 0;
    let allLoaded = false;
    let renderLimit = MAX_RENDERED_RESULTS;

    function rebuildIndex() {
      const seen = new Set();
      const combined = [];
      const keys = Array.from(batches.keys()).sort((a, b) => a - b);
      for (const k of keys) {
        for (const item of batches.get(k)) {
          if (item.id && seen.has(item.id)) continue;
          if (item.id) seen.add(item.id);
          combined.push(item);
        }
      }
      if (combined.length > 0) indexedComments = combined;
    }

    function renderMatches() {
      const query = searchInput.value.trim();
      const queryLower = query.toLowerCase();
      const authorOnly = authorOnlyCheckbox.checked;

      const matches = [];
      for (let i = 0; i < indexedComments.length; i++) {
        const item = indexedComments[i];
        if (authorOnly && !item.isAuthor) continue;
        if (queryLower && !item.haystack.includes(queryLower)) continue;
        matches.push(item);
      }

      const slice = matches.slice(0, renderLimit);
      const html = slice.map((m) => m.html).join('');
      info.postsContainer.innerHTML = html;

      if (query) {
        info.postsContainer.querySelectorAll('.commentthread_comment_text').forEach((el) => {
          highlightMatches(el, query);
        });
      }

      const existingMore = document.getElementById('swcs-show-more-wrap');
      if (existingMore) existingMore.remove();

      if (matches.length > renderLimit) {
        const wrap = document.createElement('div');
        wrap.id = 'swcs-show-more-wrap';
        const btn = document.createElement('button');
        btn.id = 'swcs-show-more-btn';
        btn.className = 'swcs-btn swcs-btn-secondary';
        btn.type = 'button';
        btn.textContent = `Show more (${slice.length.toLocaleString()} / ${matches.length.toLocaleString()} shown)`;
        btn.addEventListener('click', () => {
          renderLimit += MAX_RENDERED_RESULTS;
          renderMatches();
        });
        wrap.appendChild(btn);
        info.postsContainer.parentNode.insertBefore(wrap, info.postsContainer.nextSibling);
      }

      if (query || authorOnly) {
        const suffix = matches.length > renderLimit ? ` (showing first ${renderLimit.toLocaleString()})` : '';
        statusEl.textContent = `Found ${matches.length.toLocaleString()} matches out of ${indexedComments.length.toLocaleString()} loaded comments${suffix}.`;
      } else if (allLoaded) {
        const suffix = matches.length > renderLimit ? ` (showing first ${renderLimit.toLocaleString()} to keep page fast)` : '';
        statusEl.textContent = `All ${indexedComments.length.toLocaleString()} comments loaded & indexed${suffix}.`;
      } else {
        statusEl.textContent = `${indexedComments.length.toLocaleString()} comments currently loaded.`;
      }
    }

    let debounceTimer = null;
    searchInput.addEventListener('input', () => {
      renderLimit = MAX_RENDERED_RESULTS;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(renderMatches, 120);
    });
    authorOnlyCheckbox.addEventListener('change', () => {
      renderLimit = MAX_RENDERED_RESULTS;
      renderMatches();
    });
    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      authorOnlyCheckbox.checked = false;
      renderLimit = MAX_RENDERED_RESULTS;
      renderMatches();
      searchInput.focus();
    });

    stopBtn.addEventListener('click', () => {
      if (abortController) abortController.abort();
    });

    loadBtn.addEventListener('click', async () => {
      if (abortController) return;
      abortController = new AbortController();
      loadBtn.disabled = true;
      stopBtn.style.display = 'inline-block';

      if (allLoaded) {
        batches.clear();
        allLoaded = false;
        await deleteCache(info.fileId);
      }

      let concurrency = MAX_CONCURRENCY;

      const onRateLimit = () => {
        if (concurrency > 1) concurrency = Math.max(1, concurrency - 1);
      };

      const countFetched = () => {
        let sum = 0;
        for (const arr of batches.values()) sum += arr.length;
        return sum;
      };

      try {
        // Fetch batch 0 first if not already cached, to confirm exact total_count
        let stopEarly = false;
        if (!batches.has(0)) {
          statusEl.textContent = `Fetching comments 1–${BATCH_SIZE}${knownTotal ? ` of ${knownTotal.toLocaleString()}` : ''}...`;
          const firstData = await fetchBatch(info.endpoint, 0, BATCH_SIZE, info.extendedData, abortController.signal, onRateLimit);
          if (firstData.total_count) knownTotal = parseInt(firstData.total_count, 10) || knownTotal;
          const firstItems = firstData.comments_html ? parseCommentsHtml(firstData.comments_html, info.creators) : [];
          batches.set(0, firstItems);
          stopEarly = firstItems.length < BATCH_SIZE;
        }

        // Queue only missing offsets (resumes cleanly after Stop)
        const offsets = [];
        for (let start = BATCH_SIZE; start < knownTotal; start += BATCH_SIZE) {
          if (!batches.has(start)) offsets.push(start);
        }

        let cursor = 0;

        async function worker() {
          while (!stopEarly && cursor < offsets.length && !abortController.signal.aborted) {
            const start = offsets[cursor++];
            const data = await fetchBatch(info.endpoint, start, BATCH_SIZE, info.extendedData, abortController.signal, onRateLimit);
            if (!data.comments_html || !data.comments_html.trim()) {
              stopEarly = true;
              break;
            }
            const items = parseCommentsHtml(data.comments_html, info.creators);
            if (items.length === 0) {
              stopEarly = true;
              break;
            }
            batches.set(start, items);
            const loadedSoFar = countFetched();
            statusEl.textContent = `Loading ${Math.min(loadedSoFar, knownTotal).toLocaleString()} of ${knownTotal.toLocaleString()} comments...`;
            if (REQUEST_DELAY_MS > 0) await sleep(REQUEST_DELAY_MS);
          }
        }

        const workers = [];
        for (let i = 0; i < Math.min(concurrency, offsets.length); i++) {
          workers.push(worker());
        }
        await Promise.all(workers);

        rebuildIndex();
        allLoaded = true;
        loadBtn.textContent = `Reload all (${indexedComments.length.toLocaleString()})`;
        renderLimit = MAX_RENDERED_RESULTS;
        renderMatches();
        writeCache(info.fileId, batches, knownTotal, true);
      } catch (err) {
        rebuildIndex();
        const loadedSoFar = indexedComments.length;
        if (knownTotal && loadedSoFar < knownTotal) {
          loadBtn.textContent = `Resume (${loadedSoFar.toLocaleString()} / ${knownTotal.toLocaleString()})`;
        }
        if (batches.size > 0) {
          writeCache(info.fileId, batches, knownTotal, false);
        }
        if (err.name === 'AbortError') {
          statusEl.textContent = `Stopped. ${loadedSoFar.toLocaleString()} comments saved (click Resume to continue).`;
          renderMatches();
        } else {
          statusEl.textContent = `Error: ${err.message} (${loadedSoFar.toLocaleString()} saved — click Resume to continue).`;
          renderMatches();
        }
      } finally {
        abortController = null;
        loadBtn.disabled = false;
        stopBtn.style.display = 'none';
      }
    });

    // Restore cached comments after a page refresh (up to 24 hours)
    readCache(info.fileId).then((cached) => {
      if (!cached || !Array.isArray(cached.batches) || cached.batches.length === 0) return;
      if (abortController) return;
      for (const [k, v] of cached.batches) {
        batches.set(k, v);
      }
      if (cached.total && (!knownTotal || cached.total > knownTotal)) {
        knownTotal = cached.total;
      }
      rebuildIndex();
      const loadedSoFar = indexedComments.length;
      if (cached.allLoaded && (!info.totalCount || loadedSoFar >= info.totalCount)) {
        allLoaded = true;
        loadBtn.textContent = `Reload all (${loadedSoFar.toLocaleString()})`;
        statusEl.textContent = `Restored ${loadedSoFar.toLocaleString()} cached comments.`;
      } else {
        loadBtn.textContent = `Resume (${loadedSoFar.toLocaleString()} / ${(knownTotal || loadedSoFar).toLocaleString()})`;
        statusEl.textContent = `Restored ${loadedSoFar.toLocaleString()} cached comments (click Resume to load the rest).`;
      }
    });
  }

  init();
})();
