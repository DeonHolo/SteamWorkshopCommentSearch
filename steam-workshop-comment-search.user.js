// ==UserScript==
// @name         Steam Workshop Comment Search
// @namespace    https://github.com/DeonHolo/SteamWorkshopCommentSearch
// @version      1.0.0
// @description  Load and live-search all comments on any Steam Workshop item page (fetches up to 500 comments per request with keyword highlighting and author filtering).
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
  const REQUEST_DELAY_MS = 350;
  const MAX_RETRIES = 3;

  function findCommentThreadInfo() {
    const threadEl = document.querySelector('[id^="commentthread_PublishedFile_Public_"][id$="_area"]');
    if (!threadEl) return null;

    // ID format: commentthread_PublishedFile_Public_<ownerSteamId>_<publishedFileId>_area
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
      #swcs-clear-btn {
        background: #2a475e;
        color: #c6d4df;
      }
      #swcs-clear-btn:hover {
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
      .swcs-hidden {
        display: none !important;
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

  async function fetchBatch(endpoint, start, count, signal) {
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
        await sleep(1500 * attempt);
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

  function clearHighlights(container) {
    const marks = container.querySelectorAll('mark.swcs-hl');
    marks.forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      parent.replaceChild(document.createTextNode(mark.textContent), mark);
      parent.normalize();
    });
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
    let allLoaded = false;

    function applyFilter() {
      const query = searchInput.value.trim();
      const queryLower = query.toLowerCase();
      const authorOnly = authorOnlyCheckbox.checked;
      const comments = info.postsContainer.querySelectorAll('.commentthread_comment');

      clearHighlights(info.postsContainer);

      let shown = 0;
      comments.forEach((el) => {
        const isAuthor = !!el.querySelector('.commentthread_author_badge, .commentthread_author_link .author_badge') ||
          (el.textContent || '').includes('[author]');
        if (authorOnly && !isAuthor) {
          el.classList.add('swcs-hidden');
          return;
        }

        if (!queryLower) {
          el.classList.remove('swcs-hidden');
          shown++;
          return;
        }

        const textEl = el.querySelector('.commentthread_comment_text');
        const authorEl = el.querySelector('.commentthread_comment_author');
        const haystack = ((textEl ? textEl.textContent : '') + ' ' + (authorEl ? authorEl.textContent : '')).toLowerCase();

        if (haystack.includes(queryLower)) {
          el.classList.remove('swcs-hidden');
          if (textEl) highlightMatches(textEl, query);
          shown++;
        } else {
          el.classList.add('swcs-hidden');
        }
      });

      if (query || authorOnly) {
        statusEl.textContent = `Showing ${shown.toLocaleString()} of ${comments.length.toLocaleString()} loaded comments.`;
      } else if (allLoaded) {
        statusEl.textContent = `All ${comments.length.toLocaleString()} comments loaded.`;
      } else {
        statusEl.textContent = `${comments.length.toLocaleString()} comments currently loaded.`;
      }
    }

    let debounceTimer = null;
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(applyFilter, 120);
    });
    authorOnlyCheckbox.addEventListener('change', applyFilter);
    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      authorOnlyCheckbox.checked = false;
      applyFilter();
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

      const seenIds = new Set();
      const fragment = document.createDocumentFragment();
      let start = 0;
      let total = info.totalCount || 0;
      let loaded = 0;

      try {
        while (true) {
          statusEl.textContent = `Fetching comments ${start + 1}–${start + BATCH_SIZE}${total ? ` of ${total.toLocaleString()}` : ''}...`;
          const data = await fetchBatch(info.endpoint, start, BATCH_SIZE, abortController.signal);

          if (data.total_count) {
            total = parseInt(data.total_count, 10) || total;
          }
          if (!data.comments_html || !data.comments_html.trim()) {
            break;
          }

          const temp = document.createElement('div');
          temp.innerHTML = data.comments_html;
          const batchComments = temp.querySelectorAll('.commentthread_comment');
          if (batchComments.length === 0) break;

          batchComments.forEach((node) => {
            if (node.id && seenIds.has(node.id)) return;
            if (node.id) seenIds.add(node.id);
            fragment.appendChild(node);
            loaded++;
          });

          start += batchComments.length;
          if (total && start >= total) break;
          if (batchComments.length < BATCH_SIZE) break;

          await sleep(REQUEST_DELAY_MS);
        }

        info.postsContainer.innerHTML = '';
        info.postsContainer.appendChild(fragment);
        allLoaded = true;
        statusEl.textContent = `Loaded all ${loaded.toLocaleString()} comments!`;
        applyFilter();
      } catch (err) {
        if (err.name === 'AbortError') {
          if (loaded > 0) {
            info.postsContainer.innerHTML = '';
            info.postsContainer.appendChild(fragment);
          }
          statusEl.textContent = `Stopped. Loaded ${loaded.toLocaleString()} comments so far.`;
          applyFilter();
        } else {
          statusEl.textContent = `Error: ${err.message}`;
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
