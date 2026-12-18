// ==UserScript==
// @name         Steam Workshop Comment Search
// @namespace    https://github.com/DeonHolo/SteamWorkshopCommentSearch
// @version      1.1.0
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

  function findCommentThreadInfo() {
    const threadEl = document.querySelector('[id^="commentthread_PublishedFile_Public_"][id$="_area"]');
    if (!threadEl) return null;

    const match = threadEl.id.match(/^commentthread_PublishedFile_Public_(\d+)_(\d+)_area$/);
    if (!match) return null;

    const ownerId = match[1];
    const fileId = match[2];
    const postsContainer = document.getElementById(`commentthread_PublishedFile_Public_${ownerId}_${fileId}_posts`);
    if (!postsContainer) return null;

    const totalEl = document.getElementById(`commentthread_PublishedFile_Public_${ownerId}_${fileId}_totalcount`);
    const totalCount = totalEl ? parseInt(totalEl.textContent.replace(/[^\d]/g, ''), 10) || 0 : 0;

    return {
      threadEl,
      postsContainer,
      ownerId,
      fileId,
      totalCount,
      endpoint: `/comment/PublishedFile_Public/render/${ownerId}/${fileId}/`,
    };
  }

  function injectStyles() {
    if (document.getElementById('swcs-styles')) return;
    const style = document.createElement('style');
    style.id = 'swcs-styles';
    style.textContent = `
      #swcs-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 10px 12px;
        margin: 8px 0 12px 0;
        background: rgba(0, 0, 0, 0.35);
        border: 1px solid #2a475e;
        border-radius: 3px;
        font-family: Arial, Helvetica, sans-serif;
        font-size: 13px;
        color: #c6d4df;
      }
      #swcs-bar input[type="text"] {
        flex: 1 1 220px;
        min-width: 180px;
        padding: 6px 10px;
        background: #1b2838;
        border: 1px solid #3d5a73;
        border-radius: 2px;
        color: #ffffff;
        font-size: 13px;
        outline: none;
      }
      #swcs-bar input[type="text"]:focus {
        border-color: #66c0f4;
      }
      #swcs-bar button {
        padding: 6px 12px;
        border: none;
        border-radius: 2px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 600;
        transition: background 0.15s ease;
      }
      #swcs-load-btn {
        background: linear-gradient(90deg, #47bfff 0%, #1a44c2 100%);
        color: #ffffff;
      }
      #swcs-load-btn:hover:not(:disabled) {
        filter: brightness(1.12);
      }
      #swcs-load-btn:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      #swcs-stop-btn {
        background: #a33333;
        color: #ffffff;
        display: none;
      }
      #swcs-stop-btn:hover {
        background: #c23f3f;
      }
      #swcs-clear-btn, #swcs-show-more-btn {
        background: #2a475e;
        color: #c6d4df;
      }
      #swcs-clear-btn:hover, #swcs-show-more-btn:hover {
        background: #3d6382;
        color: #ffffff;
      }
      #swcs-author-toggle {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 12px;
        color: #8f98a0;
        cursor: pointer;
        user-select: none;
      }
      #swcs-status {
        width: 100%;
        font-size: 12px;
        color: #66c0f4;
      }
      #swcs-show-more-wrap {
        text-align: center;
        margin: 10px 0;
      }
      mark.swcs-hl {
        background: #f5c542;
        color: #111111;
        padding: 0 2px;
        border-radius: 2px;
      }
    `;
    document.head.appendChild(style);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function fetchBatch(endpoint, start, count, signal, onRateLimit) {
    const body = new URLSearchParams({
      start: String(start),
      totalcount: '0',
      count: String(count),
      sessionid: window.g_sessionID || '',
      extended_data: '',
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

  function parseCommentsHtml(html) {
    const temp = document.createElement('div');
    temp.innerHTML = html;
    const items = [];
    temp.querySelectorAll('.commentthread_comment').forEach((el) => {
      const textEl = el.querySelector('.commentthread_comment_text');
      const authorEl = el.querySelector('.commentthread_comment_author');
      const text = textEl ? textEl.textContent : '';
      const author = authorEl ? authorEl.textContent : '';
      const isAuthor =
        !!el.querySelector('.commentthread_author_badge, .commentthread_author_link .author_badge') ||
        (el.textContent || '').includes('[author]');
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

    const bar = document.createElement('div');
    bar.id = 'swcs-bar';
    bar.innerHTML = `
      <button id="swcs-load-btn" type="button">Load All Comments${info.totalCount ? ` (${info.totalCount.toLocaleString()})` : ''}</button>
      <button id="swcs-stop-btn" type="button">Stop</button>
      <input id="swcs-search" type="text" placeholder="Search loaded comments (keyword, error, mod name, author)..." />
      <label id="swcs-author-toggle" title="Only show comments marked as [author]">
        <input id="swcs-author-only" type="checkbox" /> Author only
      </label>
      <button id="swcs-clear-btn" type="button">Clear</button>
      <div id="swcs-status">Ready. Click "Load All Comments" to fetch all pages, or search currently visible comments.</div>
    `;

    info.postsContainer.parentNode.insertBefore(bar, info.postsContainer);

    const loadBtn = bar.querySelector('#swcs-load-btn');
    const stopBtn = bar.querySelector('#swcs-stop-btn');
    const searchInput = bar.querySelector('#swcs-search');
    const authorOnlyCheckbox = bar.querySelector('#swcs-author-only');
    const clearBtn = bar.querySelector('#swcs-clear-btn');
    const statusEl = bar.querySelector('#swcs-status');

    let abortController = null;
    let indexedComments = parseCommentsHtml(info.postsContainer.innerHTML);
    const batches = new Map();
    let knownTotal = info.totalCount || 0;
    let allLoaded = false;
    let renderLimit = MAX_RENDERED_RESULTS;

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

      const rebuildIndex = () => {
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
      };

      try {
        // Fetch batch 0 first if not already cached, to confirm exact total_count
        let stopEarly = false;
        if (!batches.has(0)) {
          statusEl.textContent = `Fetching comments 1–${BATCH_SIZE}${knownTotal ? ` of ${knownTotal.toLocaleString()}` : ''}...`;
          const firstData = await fetchBatch(info.endpoint, 0, BATCH_SIZE, abortController.signal, onRateLimit);
          if (firstData.total_count) knownTotal = parseInt(firstData.total_count, 10) || knownTotal;
          const firstItems = firstData.comments_html ? parseCommentsHtml(firstData.comments_html) : [];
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
            const data = await fetchBatch(info.endpoint, start, BATCH_SIZE, abortController.signal, onRateLimit);
            if (!data.comments_html || !data.comments_html.trim()) {
              stopEarly = true;
              break;
            }
            const items = parseCommentsHtml(data.comments_html);
            if (items.length === 0) {
              stopEarly = true;
              break;
            }
            batches.set(start, items);
            const loadedSoFar = countFetched();
            statusEl.textContent = `Loaded ${Math.min(loadedSoFar, knownTotal).toLocaleString()} of ${knownTotal.toLocaleString()} comments (${concurrency}x parallel)...`;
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
        loadBtn.textContent = `Reload All Comments (${indexedComments.length.toLocaleString()})`;
        renderLimit = MAX_RENDERED_RESULTS;
        renderMatches();
      } catch (err) {
        rebuildIndex();
        const loadedSoFar = indexedComments.length;
        if (knownTotal && loadedSoFar < knownTotal) {
          loadBtn.textContent = `Resume Loading (${loadedSoFar.toLocaleString()} / ${knownTotal.toLocaleString()})`;
        }
        if (err.name === 'AbortError') {
          statusEl.textContent = `Stopped. Indexed ${loadedSoFar.toLocaleString()} comments so far (click Resume to continue).`;
          renderMatches();
        } else {
          statusEl.textContent = `Error: ${err.message} (${loadedSoFar.toLocaleString()} indexed so far — click Resume to continue).`;
          renderMatches();
        }
      } finally {
        abortController = null;
        loadBtn.disabled = false;
        stopBtn.style.display = 'none';
      }
    });
  }

  init();
})();
