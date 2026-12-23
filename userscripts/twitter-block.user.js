// ==UserScript==
// @name         Ultimate Twitter Block
// @namespace    twitter-block-userscript
// @version      2.4.5
// @description  Add one-click block/mute buttons to tweets, profiles, and search suggestions on Twitter/X
// @author       nemut.ai
// @match        https://x.com/*
// @match        https://twitter.com/*
// @updateURL    https://raw.githubusercontent.com/satomasahiro2005/ultimate-twitter-block/main/userscripts/twitter-block.user.js
// @downloadURL  https://raw.githubusercontent.com/satomasahiro2005/ultimate-twitter-block/main/userscripts/twitter-block.user.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  if (window.__twblockInjected) return;
  window.__twblockInjected = true;

  const PROCESSED = 'data-twblock';
  const AUTHOR_ATTR = 'data-twblock-author';
  const QUOTED_ATTR = 'data-twblock-quoted';
  const RETWEETER_ATTR = 'data-twblock-retweeter';
  const RETRY_ATTR = 'data-twblock-retry';
  const HIDDEN_LAYER_ATTR = 'data-twblock-hidden-layer';
  const COLLAPSED_ATTR = 'data-twblock-collapsed';
  // x-web の j/k が止まる場所の印と、畳んでいる間それを預かっておく印
  const XWEB_STOP_ATTRS = ['data-timeline-entry', 'data-navigation-stop'];
  const PARKED_STOP_ATTR = 'data-twblock-stop';
  const MAX_TWEET_RETRIES = 5;
  const RESERVED_PATHS = new Set([
    'home', 'explore', 'search', 'notifications', 'messages',
    'settings', 'i', 'compose', 'login', 'logout', 'signup',
    'tos', 'privacy', 'about', 'help', 'jobs', 'download',
    'bookmarks', 'lists', 'topics', 'communities', 'connect_people',
    'intent', 'hashtag', 'account', 'notifications_timeline',
  ]);
  const PROFILE_SUBPATHS = new Set([
    'with_replies', 'media', 'likes', 'highlights', 'articles',
    'followers', 'following', 'verified_followers',
  ]);
  const ICON_CACHE_VERSION = 4;
  const BLOCK_MENU_LABEL_RE = /\bBlock\b|ブロック|屏蔽/;
  const UNBLOCK_MENU_LABEL_RE = /\bUnblock\b|ブロック解除|取消屏蔽/;
  const MUTE_MENU_LABEL_RE = /\bMute\b|ミュート|隐藏/;
  const UNMUTE_MENU_LABEL_RE = /\bUnmute\b|ミュート解除|取消隐藏/;
  const CONVERSATION_MENU_LABEL_RE = /\bconversation\b|会話|对话|此对话/;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICON_DEBUG_STORAGE_KEY = 'twblock:debug-icons';
  const MAX_ICON_DEBUG_HISTORY = 20;
  const MAX_ICON_SIGNATURES = 8;
  const BLOCK_ICON_SIGNATURES = new Set(['498278e7']);
  const MUTE_ICON_SIGNATURES = new Set(['d3853445', 'f46a0eeb']);
  const ICON_SHAPE_ATTRS = {
    path: ['d', 'transform', 'fill-rule', 'clip-rule', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit'],
    circle: ['cx', 'cy', 'r', 'transform', 'stroke-width'],
    ellipse: ['cx', 'cy', 'rx', 'ry', 'transform', 'stroke-width'],
    rect: ['x', 'y', 'width', 'height', 'rx', 'ry', 'transform', 'stroke-width'],
    line: ['x1', 'y1', 'x2', 'y2', 'transform', 'stroke-width', 'stroke-linecap'],
    polyline: ['points', 'transform', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'],
    polygon: ['points', 'transform', 'stroke-width', 'stroke-linejoin', 'fill-rule', 'clip-rule'],
  };
  const ICON_GROUP_ATTRS = ['transform'];
  const FALLBACK_BLOCK_ICON =
    '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.8" fill="none"/>' +
    '<path d="M7.5 7.5l9 9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
    '</svg>';
  const FALLBACK_MUTE_ICON =
    '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">' +
    '<path d="M0 0h24v24H0z" fill="none"/>' +
    '<path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z" fill="currentColor"/>' +
    '</svg>';

  // ---- SVGアイコン（ストレージ or パッシブ取得で動的設定） ----
  let BLOCK_ICON = '';
  let MUTE_ICON = '';
  let iconDebugEnabled = false;
  const iconDebugHistory = [];

  const CHECK_ICON =
    '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" fill="currentColor"/></svg>';

  
  // ---- ストレージ抽象（ユーザースクリプト版: localStorage） ----
  const STORE_PREFIX = 'twblock_';
  const storeListeners = [];

  function notifyStoreListeners(changes) {
    storeListeners.forEach((cb) => { try { cb(changes); } catch (err) { /* noop */ } });
  }

  const store = {
    // chrome.storage.local.get と同じく、文字列・配列・オブジェクト(既定値)・null を受ける
    get(keys) {
      const out = {};
      let list;
      let defaults = null;
      if (keys === null || keys === undefined) {
        list = [];
        for (let i = 0; i < localStorage.length; i++) {
          const raw = localStorage.key(i);
          if (raw && raw.indexOf(STORE_PREFIX) === 0) list.push(raw.slice(STORE_PREFIX.length));
        }
      } else if (Array.isArray(keys)) {
        list = keys;
      } else if (typeof keys === 'object') {
        defaults = keys;
        list = Object.keys(keys);
      } else {
        list = [keys];
      }
      for (const key of list) {
        if (defaults && Object.prototype.hasOwnProperty.call(defaults, key)) out[key] = defaults[key];
        try {
          const raw = localStorage.getItem(STORE_PREFIX + key);
          if (raw !== null) out[key] = JSON.parse(raw);
        } catch (err) { /* 壊れた値は無視する */ }
      }
      return Promise.resolve(out);
    },
    set(obj) {
      const changes = {};
      for (const [key, value] of Object.entries(obj)) {
        try {
          // undefined を JSON.stringify すると "undefined" が書き込まれて読み戻せなくなる
          if (value === undefined) localStorage.removeItem(STORE_PREFIX + key);
          else localStorage.setItem(STORE_PREFIX + key, JSON.stringify(value));
        } catch (err) {
          // 書けなかったものは「変わった」と言わない
          continue;
        }
        changes[key] = { newValue: value };
      }
      if (Object.keys(changes).length) notifyStoreListeners(changes);
      return Promise.resolve();
    },
    remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const changes = {};
      for (const key of list) {
        try {
          localStorage.removeItem(STORE_PREFIX + key);
          changes[key] = { newValue: undefined };
        } catch (err) { /* noop */ }
      }
      if (Object.keys(changes).length) notifyStoreListeners(changes);
      return Promise.resolve();
    },
    onChanged(callback) {
      storeListeners.push(callback);
    },
    getPageScriptUrl() { return ''; },
  };

  // 他タブでの変更も拾う（拡張版の storage.onChanged にあたる部分）
  window.addEventListener('storage', (event) => {
    if (!event.key || event.key.indexOf(STORE_PREFIX) !== 0) return;
    let newValue;
    try { newValue = event.newValue === null ? undefined : JSON.parse(event.newValue); } catch (err) { return; }
    const changes = {};
    changes[event.key.slice(STORE_PREFIX.length)] = { newValue };
    notifyStoreListeners(changes);
  });


  // ---- i18n（init時にキャッシュして、処理中は chrome.* を触らない） ----
  
  const _M = {"en":{"extName":"Ultimate Twitter Block","extDescription":"Add one-click block & mute buttons to every tweet, retweet, quote tweet, and profile on Twitter/X. Native UI design.","blockLabel":"Block","muteLabel":"Mute","blockedStatus":"Blocked","mutedStatus":"Muted","unblockLabel":"Unblock","unmuteLabel":"Unmute","toastBlocked":"Blocked @$1","toastMuted":"Muted @$1","toastUnblocked":"Unblocked @$1","toastUnmuted":"Unmuted @$1","errorTimeout":"Timed out","errorOccurred":"An error occurred","popupDescription":"One-click block & mute from tweets and profiles","settingsLabel":"Settings","sectionButtons":"Button Display","showBlockButton":"Show block button","showMuteButton":"Show mute button","confirmBlockFollowingLabel":"Confirm before blocking followed users","confirmBlockFollowing":"You are following @$1. Block anyway?","sectionLanguage":"Language","languageFollowSite":"Follow Twitter","languageFollowBrowser":"Follow browser","sectionStats":"Statistics","statsBlockedLabel":"Blocked","statsMutedLabel":"Muted","resetStats":"Reset Statistics","sectionReset":"Reset","resetHint":"Reset everything (statistics, icons, settings, and the local block/mute history) to defaults","fullReset":"Full Reset Extension","confirmReset":"Reset all data (statistics and settings)?","switchToBlockLabel":"Switch to block","forceShowLabel":"Show anyway","showPostLabel":"Show","reloadLabel":"Refresh view","errorNoAuth":"Could not read your session. Interact with the page and try again.","errorForbidden":"Your session expired. Reload the page.","errorRateLimited":"Rate limited. Wait a moment and try again.","errorNetwork":"Network error","reloadAfterProfileBlockLabel":"Reload the page after blocking from a profile","toastStateSynced":"Synced the state of @$1","errorHttp":"Request failed (HTTP $1)","confirmBlockUnknown":"Could not check whether you follow @$1. Block anyway?","supportLabel":"Support","versionLabel":"Version","supportTwitterLabel":"Twitter","supportGithubLabel":"GitHub"},"ja":{"extName":"Ultimate Twitter Block","extDescription":"Twitter/Xのタイムラインにワンクリックのブロック＆ミュートボタンを追加。ツイート・RT・引用RT・プロフィールに対応。","blockLabel":"ブロック","muteLabel":"ミュート","blockedStatus":"ブロック済み","mutedStatus":"ミュート済み","unblockLabel":"ブロック解除","unmuteLabel":"ミュート解除","toastBlocked":"@$1 をブロックしました","toastMuted":"@$1 をミュートしました","toastUnblocked":"@$1 のブロックを解除しました","toastUnmuted":"@$1 のミュートを解除しました","errorTimeout":"タイムアウトしました","errorOccurred":"エラーが発生しました","popupDescription":"ツイートやプロフィールに表示されるボタンでワンクリックブロック＆ミュート","settingsLabel":"設定","sectionButtons":"ボタン表示","showBlockButton":"ブロックボタンを表示","showMuteButton":"ミュートボタンを表示","confirmBlockFollowingLabel":"フォロー中のユーザーをブロックする前に確認する","confirmBlockFollowing":"@$1 はフォロー中です。ブロックしますか？","sectionLanguage":"表示言語","languageFollowSite":"Twitterに合わせる","languageFollowBrowser":"ブラウザに合わせる","sectionStats":"統計","statsBlockedLabel":"ブロック","statsMutedLabel":"ミュート","resetStats":"統計をリセット","sectionReset":"リセット","resetHint":"統計・アイコン・設定・ブロック/ミュートのローカル記録をすべて初期状態に戻します","fullReset":"拡張機能を完全リセット","confirmReset":"すべてのデータ（統計・設定）をリセットしますか？","switchToBlockLabel":"ブロックに切替","forceShowLabel":"強制的に表示","showPostLabel":"表示","reloadLabel":"表示を更新","errorNoAuth":"認証情報が取得できません。ページを操作してから再試行してください。","errorForbidden":"セッションが期限切れです。ページを再読み込みしてください。","errorRateLimited":"レート制限に達しました。しばらく待ってから再試行してください。","errorNetwork":"通信エラーが発生しました","reloadAfterProfileBlockLabel":"プロフィールでブロックしたらページを再読み込みする","toastStateSynced":"@$1 の状態を同期しました","errorHttp":"リクエストが失敗しました (HTTP $1)","confirmBlockUnknown":"@$1 をフォローしているか確認できませんでした。ブロックしますか？","supportLabel":"サポート","versionLabel":"バージョン","supportTwitterLabel":"Twitter","supportGithubLabel":"GitHub"},"zh_CN":{"extName":"Ultimate Twitter Block","extDescription":"在 Twitter/X 上为每条推文、转发、引用推文和个人资料添加一键屏蔽与隐藏按钮。原生界面风格。","blockLabel":"屏蔽","muteLabel":"隐藏","blockedStatus":"已屏蔽","mutedStatus":"已隐藏","unblockLabel":"取消屏蔽","unmuteLabel":"取消隐藏","toastBlocked":"已屏蔽 @$1","toastMuted":"已隐藏 @$1","toastUnblocked":"已对 @$1 取消屏蔽","toastUnmuted":"已对 @$1 取消隐藏","errorTimeout":"请求超时","errorOccurred":"发生错误","popupDescription":"在推文和个人资料中一键屏蔽与隐藏","settingsLabel":"设置","sectionButtons":"按钮显示","showBlockButton":"显示屏蔽按钮","showMuteButton":"显示隐藏按钮","confirmBlockFollowingLabel":"屏蔽已关注用户前先确认","confirmBlockFollowing":"你已关注 @$1。仍要屏蔽吗？","sectionLanguage":"显示语言","languageFollowSite":"跟随 Twitter","languageFollowBrowser":"跟随浏览器","sectionStats":"统计","statsBlockedLabel":"屏蔽","statsMutedLabel":"隐藏","resetStats":"重置统计","sectionReset":"重置","resetHint":"将统计、图标、设置以及本地的屏蔽/隐藏记录全部恢复为默认值","fullReset":"完全重置扩展","confirmReset":"要重置所有数据（统计和设置）吗？","switchToBlockLabel":"切换为屏蔽","forceShowLabel":"强制显示","showPostLabel":"显示","reloadLabel":"刷新显示","errorNoAuth":"无法获取登录信息。请先在页面上操作后重试。","errorForbidden":"会话已过期。请重新载入页面。","errorRateLimited":"已达到频率限制。请稍后再试。","errorNetwork":"网络错误","reloadAfterProfileBlockLabel":"在个人资料页屏蔽后重新载入页面","toastStateSynced":"已同步 @$1 的状态","errorHttp":"请求失败 (HTTP $1)","confirmBlockUnknown":"无法确认你是否关注 @$1。仍要屏蔽吗？","supportLabel":"支持","versionLabel":"版本","supportTwitterLabel":"Twitter","supportGithubLabel":"GitHub"}};
  // 既定はブラウザの表示言語
  const _lang = (navigator.language || '').toLowerCase();
  const _L = _lang.indexOf('ja') === 0 ? 'ja' : (_lang.indexOf('zh') === 0 ? 'zh_CN' : 'en');

  function _fallbackMsg(key, subs) {
    const table = _M[_L] || _M.en;
    let out = table[key];
    if (out == null) out = _M.en[key];
    if (out == null) return '';
    if (subs && subs.length) {
      out = out.replace(/\$(\d)/g, (whole, digit) => {
        const value = subs[Number(digit) - 1];
        return value === undefined ? whole : value;
      });
    }
    return out;
  }

  // 拡張版は messages.json を読みに行くが、こちらは埋め込み済みなので選ぶだけ
  function fetchLocaleTable(locale) {
    return Promise.resolve(_M[locale] || null);
  }


  // 「Xの表示言語に合わせる」を選んだときだけ、ここに表が入る
  let localeTable = null;

  function applySubstitutions(text, subs) {
    if (!subs || !subs.length) return text;
    return text.replace(/\$(\d)/g, (whole, digit) => {
      const value = subs[Number(digit) - 1];
      return value === undefined ? whole : value;
    });
  }

  function _msg(key, subs) {
    if (localeTable && localeTable[key] != null) {
      return applySubstitutions(localeTable[key], subs);
    }
    return _fallbackMsg(key, subs);
  }

  const i18n = {};
  // 拡張の更新直後は古いコンテンツスクリプトが残り、chrome.* が
  // "Extension context invalidated" を投げる。文言が出ないだけで済ませる。
  function cacheI18n() {
    for (const k of I18N_CACHE_KEYS) {
      try { i18n[k] = _msg(k); } catch (err) { i18n[k] = ''; }
    }
  }
  function msg(key, sub) {
    try {
      if (sub != null) return _msg(key, [String(sub)]);
      return i18n[key] || _msg(key) || key;
    } catch (err) {
      return i18n[key] || key;
    }
  }

  // ---- 表示言語 ----
  // 'x' = Xの表示言語に合わせる / 'browser' = ブラウザに任せる / それ以外は固定
  const SUPPORTED_LOCALES = ['en', 'ja', 'zh_CN'];

  function normalizeLocale(tag) {
    const t = String(tag || '').toLowerCase();
    if (t.indexOf('ja') === 0) return 'ja';
    if (t.indexOf('zh') === 0) return 'zh_CN';
    if (t.indexOf('en') === 0) return 'en';
    return null;
  }

  // X の表示言語。<html lang> が本命で、取れなければ lang cookie
  function getSiteLocale() {
    const fromHtml = normalizeLocale(document.documentElement.lang);
    if (fromHtml) return fromHtml;
    const cookie = document.cookie.match(/(?:^|;\s*)lang=([^;]*)/);
    return cookie ? normalizeLocale(decodeURIComponent(cookie[1])) : null;
  }

  function resolveLocale() {
    if (language === 'browser') return null;
    if (SUPPORTED_LOCALES.indexOf(language) !== -1) return language;
    return getSiteLocale();
  }

  // 表を読み直して、表示中の文言も差し替える
  let appliedLocale = '(初期)';
  async function applyLocale() {
    const locale = resolveLocale();
    const key = locale || '(既定)';
    if (key === appliedLocale) return;
    appliedLocale = key;
    localeTable = locale ? await fetchLocaleTable(locale) : null;
    cacheI18n();
  }

  const I18N_CACHE_KEYS = [
    'blockLabel', 'muteLabel', 'blockedStatus', 'mutedStatus',
    'unblockLabel', 'unmuteLabel', 'switchToBlockLabel', 'forceShowLabel', 'showPostLabel',
    'reloadLabel',
    'errorTimeout', 'errorOccurred', 'errorNoAuth', 'errorForbidden',
    'errorRateLimited', 'errorNetwork', 'errorHttp',
    'toastBlocked', 'toastMuted', 'toastUnblocked', 'toastUnmuted',
    'toastStateSynced', 'confirmBlockFollowing', 'confirmBlockUnknown',
  ];

  
  function injectCSS() {
    if (document.getElementById('twblock-style')) return;
    const style = document.createElement('style');
    style.id = 'twblock-style';
    style.textContent = "/* ========== Ultimate Twitter Block ========== */\r\n\r\n/* ボタンコンテナ（共通） */\r\n.twblock-btn-container {\r\n  display: flex;\r\n  align-items: center;\r\n  flex-shrink: 0;\r\n}\r\n\r\n/* ツイートヘッダー: Grok/caret行内に配置 (Grok/caretと同サイズ) */\r\n.twblock-btn-container.twblock-tweet {\r\n  flex: 0 0 auto;\r\n  gap: 8px;\r\n}\r\n\r\n.twblock-btn-container.twblock-tweet .twblock-btn {\r\n  width: 20px;\r\n  height: 20px;\r\n  position: relative;\r\n  overflow: visible;\r\n}\r\n\r\n/* ホバー時の丸は見た目専用。クリック判定は ::after が持つ */\r\n.twblock-btn-container.twblock-tweet .twblock-btn::before {\r\n  content: '';\r\n  position: absolute;\r\n  top: 50%;\r\n  left: 50%;\r\n  width: 34px;\r\n  height: 34px;\r\n  margin: -17px;\r\n  border-radius: 50%;\r\n  transition: background-color 0.15s ease;\r\n  pointer-events: none;\r\n}\r\n\r\n/* クリック判定を広げる。左右はボタン間の隙間(8px)の半分ずつだけ取り、\r\n   隣のボタンと取り合いにならないようにする */\r\n.twblock-btn-container.twblock-tweet .twblock-btn::after {\r\n  content: '';\r\n  position: absolute;\r\n  top: 50%;\r\n  left: 50%;\r\n  width: 28px;\r\n  height: 32px;\r\n  margin: -16px -14px;\r\n}\r\n\r\n/* 狭い画面ではヘッダーに Follow ボタンが出る。この行は上揃えのことがあり\r\n   （iPhone 実測）、背の高いものだけが下にはみ出す。行の揃え方に関係なく、\r\n   Follow や caret と中心を合わせる */\r\ndiv:has([data-testid$=\"-follow\"], [data-testid$=\"-unfollow\"]) > .twblock-btn-container.twblock-tweet:not(.twblock-repost) {\r\n  align-self: center;\r\n}\r\n\r\n/* Follow が 32px の pill で出るとき（PCの狭い窓）だけ、X のボタンと釣り合うように丸で囲う。\r\n   スマホの Follow は 24px で、そこに 32px の丸を付けると grok や ⋯ より大きい輪になり、\r\n   しかも上揃えの行で 4px 下にはみ出す。だから小さいときは素のアイコンのままにする。\r\n   pill かどうかは content.js が判定して .twblock-pill を付ける。\r\n   :has() も残してあるので、窓を広げて Follow が消えれば印が残っていても丸は消える */\r\ndiv:has([data-testid$=\"-follow\"], [data-testid$=\"-unfollow\"]) > .twblock-btn-container.twblock-tweet.twblock-pill:not(.twblock-repost) {\r\n  gap: 6px;\r\n}\r\n\r\ndiv:has([data-testid$=\"-follow\"], [data-testid$=\"-unfollow\"]) > .twblock-btn-container.twblock-tweet.twblock-pill:not(.twblock-repost) .twblock-btn {\r\n  width: 32px;\r\n  height: 32px;\r\n  /* 輪郭だけ Follow ボタンの色を薄く借りる。アイコン自体は caret や ⋯ と同じ灰色のまま\r\n     （--twblock-follow-tone は content.js が隣の Follow ボタンから実測して入れる） */\r\n  border: 1px solid color-mix(in srgb, var(--twblock-follow-tone, currentColor) 35%, transparent);\r\n  border-radius: 9999px;\r\n}\r\n\r\n/* ホバーの丸も同じ大きさに。margin は直径の半分（既定の -17px は 34px 用） */\r\ndiv:has([data-testid$=\"-follow\"], [data-testid$=\"-unfollow\"]) > .twblock-btn-container.twblock-tweet.twblock-pill:not(.twblock-repost) .twblock-btn::before {\r\n  width: 32px;\r\n  height: 32px;\r\n  margin: -16px;\r\n}\r\n\r\n/* この行では X の caret や ⋯ が白なので、アイコンもそれに合わせる（行から継承する）。\r\n   :not(:hover) にしてあるのは、ホバー時の赤/青を上書きしないため */\r\ndiv:has([data-testid$=\"-follow\"], [data-testid$=\"-unfollow\"]) > .twblock-btn-container.twblock-tweet.twblock-pill:not(.twblock-repost) .twblock-btn:not(:hover) {\r\n  color: inherit;\r\n}\r\n\r\n.twblock-btn-container.twblock-tweet .twblock-btn svg {\r\n  width: 18.75px;\r\n  height: 18.75px;\r\n  position: relative;\r\n}\r\n\r\n/* ツイートボタン: ホバー背景は::beforeで表示、ボタン自体は透明 */\r\n.twblock-btn-container.twblock-tweet .twblock-block:hover:not(:disabled),\r\n.twblock-btn-container.twblock-tweet .twblock-mute:hover:not(:disabled) {\r\n  background-color: transparent;\r\n}\r\n\r\n.twblock-btn-container.twblock-tweet .twblock-block:hover:not(:disabled)::before {\r\n  background-color: rgba(244, 33, 46, 0.1);\r\n}\r\n\r\n.twblock-btn-container.twblock-tweet .twblock-mute:hover:not(:disabled)::before {\r\n  background-color: rgba(255, 173, 31, 0.1);\r\n}\r\n\r\n.twblock-btn-container.twblock-tweet .twblock-success:hover {\r\n  background-color: transparent !important;\r\n}\r\n\r\n.twblock-btn-container.twblock-tweet .twblock-block.twblock-success:hover::before {\r\n  background-color: rgba(244, 33, 46, 0.1);\r\n}\r\n\r\n.twblock-btn-container.twblock-tweet .twblock-mute.twblock-success:hover::before {\r\n  background-color: rgba(255, 173, 31, 0.1);\r\n}\r\n\r\n\r\n/* ---- x-web（ログアウト中の新しいフロント）に馴染ませる ----\r\n   x-web は色を CSS 変数で外に出していないので、行の文字色（テーマで白/黒が変わる）\r\n   から作る。実測（ダーク）: 本文 #fff / 補足 rgba(255,255,255,.6) /\r\n   輪郭 rgba(255,255,255,.15)。ライトでも同じ比率で黒から作られる */\r\n\r\n/* ボタン: ヘッダーの ⋯（と会話の本体の Grok）と同じ 32px の枠・16px のアイコンを\r\n   行の gap-1（4px）で並べ、中心どうし 36px。⋯ を下の共有の列に置くと（下の data-twblock-more）、\r\n   こちらの2つは下の Grok・ブックマークの列に来る（2026-12 実測）。\r\n   -8px は ⋯ と同じ -my-2（行の高さを押し広げない） */\r\n.twblock-btn-container.twblock-tweet.twblock-xweb {\r\n  gap: 4px;\r\n  margin: -8px 0;\r\n}\r\n\r\n.twblock-btn-container.twblock-tweet.twblock-xweb .twblock-btn {\r\n  width: 32px;\r\n  height: 32px;\r\n}\r\n\r\n/* 色: X の ⋯（--x-fg-tertiary）は暗くて見えにくく、下の段（--x-fg-secondary）では濃すぎる。\r\n   その中間にして、ヘッダーの ⋯ と会話の本体の Grok も同じ色にそろえる（ホバーの色は X のまま）。\r\n   変数の無い版（2026-10 のログアウト版）では行の文字色を継ぐ */\r\n.twblock-btn-container.twblock-tweet.twblock-xweb .twblock-btn:not(:hover):not(.twblock-success),\r\nbutton[data-twblock-more]:not(:hover),\r\ndiv:has(> .twblock-btn-container.twblock-xweb-compact) > span:not(.twblock-btn-container) button:not(:hover) {\r\n  color: color-mix(in srgb, var(--x-fg-secondary) 50%, var(--x-fg-tertiary));\r\n}\r\n\r\n/* ⋯ を下の共有と同じ列に置く。⋯（32px）の行の右の余白は一覧が 5px（-me-[5px]）、会話の本体が\r\n   2px（-me-0.5）で、どちらも ⋯ の中心が共有（36px）の中心より左に来る。6px にしてそろえる */\r\ndiv:has(> button[data-twblock-more]) {\r\n  margin-inline-end: -6px;\r\n}\r\n\r\n.twblock-btn-container.twblock-tweet.twblock-xweb .twblock-btn svg {\r\n  width: 16px;\r\n  height: 16px;\r\n}\r\n\r\n.twblock-btn-container.twblock-tweet.twblock-xweb .twblock-btn::before {\r\n  width: 32px;\r\n  height: 32px;\r\n  margin: -16px;\r\n}\r\n\r\n.twblock-btn-container.twblock-tweet.twblock-xweb .twblock-btn::after {\r\n  width: 32px;\r\n  height: 32px;\r\n  margin: -16px;\r\n}\r\n\r\n/* 会話の本体はヘッダーが [こちら][Grok][⋯]（Grok は ⋯ のすぐ左）。形は上と同じなので\r\n   印（.twblock-xweb-compact）は色をそろえる相手の Grok を見つけるためだけに使う */\r\n\r\n/* 畳んだ投稿のバー。投稿の余白は外側の entry（px-horizontal py-vertical）が持つので、\r\n   こちらは余白を足さず、アバターの左端に文字をそろえる */\r\n[data-timeline-entry] > article > .twblock-hidden-bar,\r\n[data-navigation-stop] > article > .twblock-hidden-bar {\r\n  padding: 0;\r\n  min-height: 32px;\r\n  font-family: inherit;\r\n}\r\n\r\n/* 引用カードの中は X 自身が 12px（p-3）の余白を取っている */\r\narticle [data-timeline-entry] > article > .twblock-hidden-bar,\r\narticle [data-navigation-stop] > article > .twblock-hidden-bar {\r\n  padding: 12px;\r\n}\r\n\r\n[data-timeline-entry] > article > .twblock-hidden-bar .twblock-hidden-label,\r\n[data-navigation-stop] > article > .twblock-hidden-bar .twblock-hidden-label {\r\n  color: color-mix(in srgb, currentColor 60%, transparent);\r\n  font-size: 15px;\r\n  line-height: 20px;\r\n}\r\n\r\n/* X の輪郭ボタン（「@ポスト」など）を 32px にしたもの */\r\n[data-timeline-entry] > article > .twblock-hidden-bar .twblock-show-btn,\r\n[data-navigation-stop] > article > .twblock-hidden-bar .twblock-show-btn {\r\n  height: 32px;\r\n  padding: 0 16px;\r\n  border-radius: 9999px;\r\n  font-family: inherit;\r\n  font-size: 14px;\r\n  font-weight: 500;\r\n  line-height: 16px;\r\n}\r\n\r\n/* 「ブロックに切替」の赤だけは残す */\r\n[data-timeline-entry] > article > .twblock-hidden-bar .twblock-show-btn:not(.twblock-bar-danger),\r\n[data-navigation-stop] > article > .twblock-hidden-bar .twblock-show-btn:not(.twblock-bar-danger) {\r\n  border-color: color-mix(in srgb, currentColor 15%, transparent);\r\n  color: inherit;\r\n}\r\n\r\n[data-timeline-entry] > article > .twblock-hidden-bar .twblock-show-btn:hover:not(:disabled),\r\n[data-navigation-stop] > article > .twblock-hidden-bar .twblock-show-btn:hover:not(:disabled) {\r\n  background-color: color-mix(in srgb, currentColor 10%, transparent);\r\n}\r\n\r\n/* RT(\"reposted\")行の親をflex-rowに変更して横並びにする */\r\n.twblock-repost-row {\r\n  flex-direction: row !important;\r\n  align-items: center;\r\n  gap: 4px;\r\n}\r\n\r\n/* RT(\"reposted\")行: テキスト(16px/20px line-height)とアイコンの中心を揃える */\r\n.twblock-btn-container.twblock-repost {\r\n  gap: 4px;\r\n  margin-top: -2px;\r\n  margin-bottom: -2px;\r\n}\r\n\r\n/* 行が詰まっているので丸い背景は出さないが、押せる範囲は確保する */\r\n.twblock-btn-container.twblock-repost .twblock-btn::before {\r\n  display: none;\r\n}\r\n\r\n.twblock-btn-container.twblock-repost .twblock-btn::after {\r\n  width: 24px;\r\n  height: 26px;\r\n  margin: -13px -12px;\r\n}\r\n\r\n/* x-web の「〇〇 reposted」の行: 行の gap-2（8px）を classic と同じ 4px に詰め、\r\n   アイコンは行のリポストのアイコン（16px）と同じ大きさ・同じ色（行の text-secondary）にする */\r\n.twblock-btn-container.twblock-repost.twblock-xweb-repost {\r\n  margin-left: -4px;\r\n}\r\n\r\n/* 幅が狭いか名前が長いと、ボタンの分だけ「〇〇 reposted」が2行に折り返し、ボタンが行の間に\r\n   落ちる（390px で実測）。折り返さずに末尾を省略し、ボタンは名前のすぐ右に置く */\r\ndiv:has(> .twblock-xweb-repost) > div:has(> a[href]) {\r\n  min-width: 0;\r\n  overflow: hidden;\r\n  text-overflow: ellipsis;\r\n  white-space: nowrap;\r\n}\r\n\r\n.twblock-btn-container.twblock-repost.twblock-xweb-repost .twblock-btn:not(:hover):not(.twblock-success) {\r\n  color: var(--x-fg-secondary, currentColor);\r\n}\r\n\r\n.twblock-btn-container.twblock-repost.twblock-xweb-repost .twblock-btn svg {\r\n  width: 16px;\r\n  height: 16px;\r\n}\r\n\r\n/* プロフィール: Followボタンと同じ高さ(36px)の丸ボタン */\r\n.twblock-btn-container.twblock-profile {\r\n  gap: 8px;\r\n  align-self: flex-start;\r\n  margin-right: 8px;\r\n}\r\n\r\n/* X はプロフィールの操作行にボタンを後から足すことがある（サブスク等）。\r\n   Followボタンの直前に挿しても、後から生えたものがこちらとFollowの間に割り込むので、\r\n   同じプロフィールでもリロードのたびに並び順が変わる。\r\n   DOM上の位置に関係なく「X のボタン群 → こちら → Follow」に固定する。\r\n   :has() が無い環境では order を付けないでおく（付けるとFollowより右へ行ってしまう） */\r\n@supports selector(:has(*)) {\r\n  .twblock-btn-container.twblock-profile {\r\n    order: 1;\r\n  }\r\n\r\n  div:has(> .twblock-btn-container.twblock-profile) > [data-testid=\"placementTracking\"] {\r\n    order: 2;\r\n  }\r\n\r\n}\r\n\r\n.twblock-btn-container.twblock-profile .twblock-btn {\r\n  width: 36px;\r\n  height: 36px;\r\n  border-radius: 50%;\r\n  border: 1px solid light-dark(rgb(207, 217, 222), rgb(83, 100, 113));\r\n  color: light-dark(rgb(15, 20, 26), rgb(230, 233, 234));\r\n}\r\n\r\n.twblock-btn-container.twblock-profile .twblock-btn svg {\r\n  width: 20px;\r\n  height: 20px;\r\n}\r\n\r\n/* 検索候補(typeahead): Xボタンの左に配置 */\r\n.twblock-btn-container.twblock-typeahead {\r\n  gap: 4px;\r\n  flex-shrink: 0;\r\n  margin-left: auto;\r\n}\r\n\r\n.twblock-btn-container.twblock-typeahead .twblock-btn {\r\n  width: 20px;\r\n  height: 20px;\r\n}\r\n\r\n.twblock-btn-container.twblock-typeahead .twblock-btn svg {\r\n  width: 18px;\r\n  height: 18px;\r\n}\r\n\r\n/* サイドバー / フォロー一覧: 32px丸ボタン */\r\n.twblock-btn-container.twblock-sidebar {\r\n  gap: 4px;\r\n  flex-shrink: 0;\r\n  /* Verified Followers / Following の行は justify-content: space-between なので、\r\n     Followボタンと別のflexアイテムとして置くと空きスペースを山分けされて真ん中に飛ぶ。\r\n     auto マージンで余白を全部こちら側に吸わせて、Followボタンの隣に寄せる。\r\n     余白が無い行（Followers など）では 0 に解決されるので位置は変わらない */\r\n  margin-left: auto;\r\n}\r\n\r\n/* Followボタンを包み直す（reparent）とReactのDOM差分が壊れるので、\r\n   間隔は隣接兄弟セレクタだけで確保する（Issue #14）。\r\n   X 側は 12px だが、ここを 4px にすると v2.2.4（ラッパーで margin を 0 にして\r\n   gap:4px を当てていた）と同じ見た目になる。実ページで採寸して確認済み。\r\n   コンテナの直後は必ず Follow ボタンの親なので、他の要素には当たらない */\r\n.twblock-btn-container.twblock-sidebar + * {\r\n  margin-left: 4px !important;\r\n}\r\n\r\n.twblock-btn-container.twblock-sidebar .twblock-btn {\r\n  width: 32px;\r\n  height: 32px;\r\n  border-radius: 50%;\r\n  border: 1px solid light-dark(rgb(207, 217, 222), rgb(83, 100, 113));\r\n  color: light-dark(rgb(15, 20, 26), rgb(230, 233, 234));\r\n}\r\n\r\n.twblock-btn-container.twblock-sidebar .twblock-btn svg {\r\n  width: 18px;\r\n  height: 18px;\r\n}\r\n\r\n/* ---- x-web（ログイン中）: ユーザー行・プロフィール・ホバーカード ----\r\n   x-web の輪郭ボタン（メッセージ・もっと見る・Following）と同じ形にする。\r\n   色は x-web が外に出していないので、x-web の投稿ボタンと同じく文字色から作る */\r\n.twblock-btn-container.twblock-xweb-user,\r\n.twblock-btn-container.twblock-xweb-profile,\r\n.twblock-btn-container.twblock-xweb-hover {\r\n  gap: 8px;\r\n}\r\n\r\n/* ホバーカード: [メッセージ][Follow] の塊の gap-1.5（6px）と同じ間隔 */\r\n.twblock-btn-container.twblock-xweb-hover {\r\n  gap: 6px;\r\n}\r\n\r\n.twblock-btn-container.twblock-xweb-user .twblock-btn,\r\n.twblock-btn-container.twblock-xweb-profile .twblock-btn,\r\n.twblock-btn-container.twblock-xweb-hover .twblock-btn {\r\n  border-radius: 50%;\r\n  border: 1px solid color-mix(in srgb, currentColor 15%, transparent);\r\n}\r\n\r\n.twblock-btn-container.twblock-xweb-user .twblock-btn:not(:hover):not(.twblock-success),\r\n.twblock-btn-container.twblock-xweb-profile .twblock-btn:not(:hover):not(.twblock-success),\r\n.twblock-btn-container.twblock-xweb-hover .twblock-btn:not(:hover):not(.twblock-success) {\r\n  color: inherit;\r\n}\r\n\r\n/* ユーザー行: Follow は 32px（h-8）。行は名前の塊と Follow の justify-between なので、\r\n   auto マージンで Follow 側へ寄せる。行の gap は 12px（gap-3）で、こちらの内側の\r\n   8px と揃えるため右へ 4px 詰める */\r\n.twblock-btn-container.twblock-xweb-user {\r\n  margin-left: auto;\r\n  margin-right: -4px;\r\n}\r\n\r\n.twblock-btn-container.twblock-xweb-user .twblock-btn {\r\n  width: 32px;\r\n  height: 32px;\r\n}\r\n\r\n.twblock-btn-container.twblock-xweb-user .twblock-btn svg {\r\n  width: 16px;\r\n  height: 16px;\r\n}\r\n\r\n/* プロフィールとホバーカード: 隣のメッセージ等と同じ 36px（h-9）、アイコン 18px */\r\n.twblock-btn-container.twblock-xweb-profile .twblock-btn,\r\n.twblock-btn-container.twblock-xweb-hover .twblock-btn {\r\n  width: 36px;\r\n  height: 36px;\r\n}\r\n\r\n.twblock-btn-container.twblock-xweb-profile .twblock-btn svg,\r\n.twblock-btn-container.twblock-xweb-hover .twblock-btn svg {\r\n  width: 18px;\r\n  height: 18px;\r\n}\r\n\r\n/* スマホ幅で操作行に入りきらないとき（content.js の fitProfileRow が付ける）:\r\n   X の [もっと見る][メッセージ][通知][Follow] は1行のまま、こちらはその下の行に右寄せ */\r\n.twblock-btn-container.twblock-xweb-profile.twblock-xweb-below {\r\n  order: 99;\r\n  flex-basis: 100%;\r\n  justify-content: flex-end;\r\n}\r\n\r\n/* ホバーカード: Followボタンとの間隔を少し広めに */\r\n.twblock-btn-container.twblock-hovercard + * {\r\n  margin-left: 8px !important;\r\n}\r\n\r\n/* ホバーカードの行は 64px のアバターが高さを決めていて align-items: stretch。\r\n   X の Followボタン(36px)はその箱の上端に置かれるので、共通の center 揃えの\r\n   ままだと自分のボタンだけ 14px 下にずれる（実測: 中心 719 対 705）。\r\n   X と同じく上端に寄せ、36pxのpillと32pxの丸の差 (36-32)/2 を足して中心を揃える */\r\n.twblock-btn-container.twblock-hovercard {\r\n  align-items: flex-start;\r\n  padding-top: 2px;\r\n}\r\n\r\n\r\n/* 個別ボタン（デフォルト: 34x34, アイコン20x20） */\r\n.twblock-btn {\r\n  display: inline-flex;\r\n  align-items: center;\r\n  justify-content: center;\r\n  width: 34px;\r\n  height: 34px;\r\n  border-radius: 50%;\r\n  border: none;\r\n  background: transparent;\r\n  cursor: pointer;\r\n  padding: 0;\r\n  transition: background-color 0.15s ease, color 0.15s ease;\r\n  color: light-dark(rgb(83, 100, 113), rgb(113, 118, 123));\r\n  outline: none;\r\n}\r\n\r\n.twblock-btn:focus-visible {\r\n  box-shadow: 0 0 0 2px rgb(29, 155, 240);\r\n}\r\n\r\n.twblock-btn svg {\r\n  width: 20px;\r\n  height: 20px;\r\n  fill: currentColor;\r\n  pointer-events: none;\r\n}\r\n\r\n/* ブロックボタン: ホバーで赤 */\r\n.twblock-block:hover:not(:disabled) {\r\n  background-color: rgba(244, 33, 46, 0.1);\r\n  color: rgb(244, 33, 46);\r\n}\r\n\r\n/* ミュートボタン: ホバーでオレンジ */\r\n.twblock-mute:hover:not(:disabled) {\r\n  background-color: rgba(255, 173, 31, 0.1);\r\n  color: rgb(255, 173, 31);\r\n}\r\n\r\n/* ローディング状態 */\r\n.twblock-loading {\r\n  opacity: 0.5;\r\n  pointer-events: none;\r\n}\r\n\r\n.twblock-loading svg {\r\n  animation: twblock-spin 0.8s linear infinite;\r\n}\r\n\r\n@keyframes twblock-spin {\r\n  from { transform: rotate(0deg); }\r\n  to { transform: rotate(360deg); }\r\n}\r\n\r\n/* 成功状態: 緑 (クリックで解除可能) */\r\n.twblock-success {\r\n  color: rgb(0, 186, 124) !important;\r\n}\r\n\r\n/* 解除のホバー色は、その操作の色に合わせる */\r\n.twblock-block.twblock-success:hover {\r\n  background-color: rgba(244, 33, 46, 0.1) !important;\r\n  color: rgb(244, 33, 46) !important;\r\n}\r\n\r\n.twblock-mute.twblock-success:hover {\r\n  background-color: rgba(255, 173, 31, 0.1) !important;\r\n  color: rgb(255, 173, 31) !important;\r\n}\r\n\r\n/* エラー状態 */\r\n.twblock-error {\r\n  color: rgb(244, 33, 46) !important;\r\n  animation: twblock-shake 0.3s ease;\r\n}\r\n\r\n@keyframes twblock-shake {\r\n  0%, 100% { transform: translateX(0); }\r\n  25% { transform: translateX(-3px); }\r\n  75% { transform: translateX(3px); }\r\n}\r\n\r\n/* 引用ツイートのカードは min-height:64px を持っていて、畳むと 57px のバーだけが残る。\r\n   flex の縦並びなので余りが全部下に落ち、下だけ 5px 長く見える。\r\n   畳んだ親は可視の子がバー1枚だけなので、中央に置いて差を分ける。\r\n   横並びの親では主軸が水平で、バーが width:100% なので何も起きない */\r\n[data-twblock-collapsed] {\r\n  justify-content: center;\r\n}\r\n\r\n/* ---- ブロック/ミュート後の非表示バー ---- */\r\n/* 畳んだ投稿の中身。JSでも display:none を入れているが、画像の遅延ロードのように\r\n   後から足される子はここで隠す。これが無いと隠し直すために毎フレーム走ることになる */\r\n[data-twblock-collapsed] > *:not(.twblock-hidden-bar) {\r\n  display: none !important;\r\n}\r\n\r\n.twblock-hidden-bar {\r\n  display: flex;\r\n  align-items: center;\r\n  /* X の reset は自前のクラスにしか box-sizing を当てないので、こちらは\r\n     初期値の content-box のままになる。width:100% と padding が足し算になり、\r\n     cellInnerDiv のような伸び縮みしない親では右へ32pxはみ出して、\r\n     右端に寄せたボタンがツイートの外に出る */\r\n  box-sizing: border-box;\r\n  /* 幅いっぱいに広げたので、center だと文字が真ん中に飛ぶ。本文と同じ左寄せ */\r\n  justify-content: flex-start;\r\n  flex-wrap: wrap;\r\n  gap: 8px 12px;\r\n  padding: 14px 16px;\r\n  font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, Helvetica, Arial, sans-serif;\r\n  /* article[data-testid=\"tweet\"] は flex の行なので、指定しないと文字幅まで縮む。\r\n     縮むと下線も文字の下だけになり、X のセル区切り線と1px差で二重に見える。\r\n     区切り線は X 側が持っているので、こちらは線を引かない */\r\n  width: 100%;\r\n}\r\n\r\n.twblock-hidden-label {\r\n  color: rgb(113, 118, 123);\r\n  font-size: 14px;\r\n}\r\n\r\n/* ボタン群は行の右端へ。ブロック/ミュートを押した直後のカーソルがそこにいる */\r\n.twblock-hidden-bar:not(.twblock-notice-bar) .twblock-show-btn:first-of-type {\r\n  margin-left: auto;\r\n}\r\n\r\n.twblock-show-btn {\r\n  background: none;\r\n  border: 1px solid light-dark(rgb(207, 217, 222), rgb(83, 100, 113));\r\n  border-radius: 16px;\r\n  color: light-dark(rgb(15, 20, 26), rgb(239, 243, 244));\r\n  font-size: 13px;\r\n  padding: 4px 14px;\r\n  cursor: pointer;\r\n  transition: background-color 0.15s ease;\r\n  white-space: nowrap;\r\n}\r\n\r\n.twblock-show-btn:hover:not(:disabled) {\r\n  background-color: light-dark(rgba(15, 20, 25, 0.1), rgba(239, 243, 244, 0.1));\r\n}\r\n\r\n.twblock-show-btn:disabled {\r\n  opacity: 0.5;\r\n  cursor: default;\r\n}\r\n\r\n/* ミュート→ブロックの切り替え */\r\n.twblock-show-btn.twblock-bar-danger {\r\n  border-color: rgba(244, 33, 46, 0.5);\r\n  color: rgb(244, 33, 46);\r\n}\r\n\r\n.twblock-show-btn.twblock-bar-danger:hover:not(:disabled) {\r\n  background-color: rgba(244, 33, 46, 0.1);\r\n}\r\n\r\n/* API側で解除できないときの逃げ道 */\r\n.twblock-show-btn.twblock-bar-force {\r\n  border-style: dashed;\r\n  color: rgb(113, 118, 123);\r\n}\r\n\r\n/* ---- プロフィールでブロックした直後の通知バー ----\r\n   X 純正の「You have muted posts from this account. Unmute」に合わせる。\r\n   枠も背景も持たず、15px/20px のグレー本文＋アクセント色のテキストリンク。\r\n   採寸値: color rgb(113,118,123) / link rgb(29,155,240) / margin 12px 0 / padding 0 */\r\n.twblock-notice-bar {\r\n  display: block;\r\n  margin: 12px 0;\r\n  padding: 0;\r\n  border: none;\r\n  font-size: 15px;\r\n  line-height: 20px;\r\n}\r\n\r\n.twblock-notice-bar .twblock-hidden-label {\r\n  font-size: 15px;\r\n  line-height: 20px;\r\n}\r\n\r\n.twblock-notice-bar .twblock-show-btn {\r\n  border: none;\r\n  border-radius: 0;\r\n  padding: 0;\r\n  margin-left: 8px;\r\n  background: none;\r\n  font-size: 15px;\r\n  line-height: 20px;\r\n  color: var(--twblock-accent, rgb(29, 155, 240));\r\n}\r\n\r\n.twblock-notice-bar .twblock-show-btn:hover:not(:disabled) {\r\n  background: none;\r\n  text-decoration: underline;\r\n}\r\n\r\n/* ---- トースト通知 ---- */\r\n.twblock-toast {\r\n  position: fixed;\r\n  bottom: 40px;\r\n  left: 50%;\r\n  transform: translateX(-50%);\r\n  background: rgb(29, 155, 240);\r\n  color: rgb(255, 255, 255);\r\n  padding: 12px 24px;\r\n  border-radius: 4px;\r\n  font-size: 15px;\r\n  font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif;\r\n  z-index: 10000;\r\n  animation: twblock-toast-in 0.3s ease;\r\n}\r\n\r\n.twblock-toast-hide {\r\n  opacity: 0;\r\n  transition: opacity 0.3s ease;\r\n}\r\n\r\n@keyframes twblock-toast-in {\r\n  from { opacity: 0; transform: translateX(-50%) translateY(10px); }\r\n  to { opacity: 1; transform: translateX(-50%) translateY(0); }\r\n}\r\n";
    (document.head || document.documentElement).appendChild(style);
  }


  function normalizeSpace(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function hashString(value) {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  }

  function getIconSignatureSet(action) {
    return action === 'block' ? BLOCK_ICON_SIGNATURES : MUTE_ICON_SIGNATURES;
  }

  function rememberIconSignature(action, signature) {
    if (!signature) return;
    const set = getIconSignatureSet(action);
    if (set.has(signature)) return;
    // 誤マッチした署名が無限に溜まらないよう上限を設ける
    if (set.size >= MAX_ICON_SIGNATURES) {
      const oldest = set.values().next().value;
      set.delete(oldest);
    }
    set.add(signature);
  }

  function loadStoredIconSignatures(signatures) {
    if (!signatures || typeof signatures !== 'object') return;
    ['block', 'mute'].forEach((action) => {
      const values = Array.isArray(signatures[action]) ? signatures[action] : [];
      values.forEach((value) => {
        if (typeof value === 'string' && value) rememberIconSignature(action, value);
      });
    });
  }

  function getStoredIconSignatures() {
    return {
      block: Array.from(BLOCK_ICON_SIGNATURES),
      mute: Array.from(MUTE_ICON_SIGNATURES),
    };
  }

  // アイコンはどちらの画面のメニューから取ったかも覚える。classic と x-web では
  // X 自身のアイコンの形が違うので、今の画面のものでなければ取り直す
  function currentIconUi() {
    return document.getElementById('react-root') ? 'classic' : 'xweb';
  }
  let iconsUi = '';

  function persistIcons() {
    store.set({
      icons: {
        version: ICON_CACHE_VERSION,
        ui: iconsUi,
        block: BLOCK_ICON,
        mute: MUTE_ICON,
        signatures: getStoredIconSignatures(),
      },
    });
  }

  function getPaintState(node, attrName) {
    const tag = node.tagName.toLowerCase();
    const value = normalizeSpace(node.getAttribute(attrName));
    if (attrName === 'fill') {
      const strokeValue = normalizeSpace(node.getAttribute('stroke'));
      const hasVisibleStroke = strokeValue && strokeValue !== 'none';
      if (node.hasAttribute('fill')) return value === 'none' ? 'none' : 'paint';
      return (tag === 'line' || hasVisibleStroke) ? 'none' : 'paint';
    }
    if (!node.hasAttribute('stroke')) return 'none';
    return value === 'none' ? 'none' : 'paint';
  }

  function appendIconSignatureParts(node, parts) {
    Array.from(node.children).forEach((child) => {
      const tag = child.tagName.toLowerCase();
      if (tag === 'g') {
        const transform = normalizeSpace(child.getAttribute('transform'));
        if (transform) parts.push('g:transform=' + transform);
        appendIconSignatureParts(child, parts);
        if (transform) parts.push('/g');
        return;
      }

      const attrs = ICON_SHAPE_ATTRS[tag];
      if (!attrs) return;

      const attrParts = [];
      attrs.forEach((attr) => {
        const value = normalizeSpace(child.getAttribute(attr));
        if (value) attrParts.push(attr + '=' + value);
      });
      attrParts.push('fill=' + getPaintState(child, 'fill'));
      attrParts.push('stroke=' + getPaintState(child, 'stroke'));
      parts.push(tag + ':' + attrParts.join(','));
    });
  }

  function getIconSignature(svgEl) {
    if (!svgEl) return '';
    const parts = ['viewBox=' + (normalizeSpace(svgEl.getAttribute('viewBox')) || '0 0 24 24')];
    appendIconSignatureParts(svgEl, parts);
    return hashString(parts.join('|'));
  }

  function copySvgAttributes(source, target, attrs) {
    attrs.forEach((attr) => {
      const value = normalizeSpace(source.getAttribute(attr));
      if (value) target.setAttribute(attr, value);
    });
  }

  function applySanitizedPaint(source, target) {
    const tag = source.tagName.toLowerCase();
    const fillValue = normalizeSpace(source.getAttribute('fill'));
    const strokeValue = normalizeSpace(source.getAttribute('stroke'));
    const hasVisibleStroke = strokeValue && strokeValue !== 'none';

    if (source.hasAttribute('fill')) {
      target.setAttribute('fill', fillValue === 'none' ? 'none' : 'currentColor');
    } else if (tag === 'line' || hasVisibleStroke) {
      target.setAttribute('fill', 'none');
    } else {
      target.setAttribute('fill', 'currentColor');
    }

    if (source.hasAttribute('stroke')) {
      target.setAttribute('stroke', strokeValue === 'none' ? 'none' : 'currentColor');
    }
  }

  function sanitizeSvgNode(node) {
    const tag = node.tagName.toLowerCase();

    if (tag === 'g') {
      const group = document.createElementNS(SVG_NS, 'g');
      copySvgAttributes(node, group, ICON_GROUP_ATTRS);
      Array.from(node.children).forEach((child) => {
        const sanitizedChild = sanitizeSvgNode(child);
        if (sanitizedChild) group.appendChild(sanitizedChild);
      });
      return (group.childNodes.length || group.attributes.length) ? group : null;
    }

    const attrs = ICON_SHAPE_ATTRS[tag];
    if (!attrs) return null;

    const sanitized = document.createElementNS(SVG_NS, tag);
    copySvgAttributes(node, sanitized, attrs);
    applySanitizedPaint(node, sanitized);
    return sanitized;
  }

  function buildInlineIconSvg(svgEl) {
    if (!svgEl) return '';
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', normalizeSpace(svgEl.getAttribute('viewBox')) || '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('aria-hidden', 'true');
    Array.from(svgEl.children).forEach((child) => {
      const sanitizedChild = sanitizeSvgNode(child);
      if (sanitizedChild) svg.appendChild(sanitizedChild);
    });
    return svg.childNodes.length ? svg.outerHTML : '';
  }

  function getMenuItemLabelMatch(text) {
    if (BLOCK_MENU_LABEL_RE.test(text) && !UNBLOCK_MENU_LABEL_RE.test(text)) return 'block';
    if (MUTE_MENU_LABEL_RE.test(text) &&
        !UNMUTE_MENU_LABEL_RE.test(text) &&
        !CONVERSATION_MENU_LABEL_RE.test(text)) return 'mute';
    return '';
  }

  function describeMenuItem(item) {
    const text = normalizeSpace(item.textContent || '');
    const svgEl = item.querySelector('svg');
    const signature = getIconSignature(svgEl);
    let signatureMatch = '';
    if (signature) {
      if (BLOCK_ICON_SIGNATURES.has(signature)) signatureMatch = 'block';
      else if (MUTE_ICON_SIGNATURES.has(signature)) signatureMatch = 'mute';
    }

    return {
      text,
      signature,
      signatureMatch,
      labelMatch: getMenuItemLabelMatch(text),
      matchedBy: '',
      iconMarkup: buildInlineIconSvg(svgEl),
    };
  }

  function buildMenuIconSnapshot(menuItems, reason) {
    return {
      reason,
      timestamp: new Date().toISOString(),
      entries: Array.from(menuItems).map(describeMenuItem),
    };
  }

  function loadIconDebugFlag() {
    try {
      iconDebugEnabled = window.localStorage.getItem(ICON_DEBUG_STORAGE_KEY) === '1';
    } catch (err) {
      iconDebugEnabled = false;
    }
  }

  function setIconDebugEnabled(enabled) {
    iconDebugEnabled = Boolean(enabled);
    try {
      if (iconDebugEnabled) window.localStorage.setItem(ICON_DEBUG_STORAGE_KEY, '1');
      else window.localStorage.removeItem(ICON_DEBUG_STORAGE_KEY);
    } catch (err) {
      // Ignore storage access errors.
    }
    console.info('[twblock] icon debug ' + (iconDebugEnabled ? 'enabled' : 'disabled'));
  }

  function logIconDebugSnapshot(snapshot) {
    const rows = snapshot.entries.map((entry) => ({
      text: entry.text,
      signature: entry.signature,
      signatureMatch: entry.signatureMatch,
      labelMatch: entry.labelMatch,
      matchedBy: entry.matchedBy,
    }));
    console.groupCollapsed('[twblock] icon debug: ' + snapshot.reason);
    if (rows.length) console.table(rows);
    else console.info('[twblock] no menu items found');
    console.log(snapshot);
    console.groupEnd();
  }

  // 履歴を読めるのはデバッグイベント経由だけなので、切っている間は溜めない。
  // 有効化: localStorage.twblock_icon_debug = '1' → リロード、
  // その後 window.dispatchEvent(new CustomEvent('twblock:debug-icons', { detail: { action: 'history' } }))
  function recordIconDebugSnapshot(snapshot) {
    if (!iconDebugEnabled) return;
    iconDebugHistory.push(snapshot);
    if (iconDebugHistory.length > MAX_ICON_DEBUG_HISTORY) {
      iconDebugHistory.shift();
    }
    logIconDebugSnapshot(snapshot);
  }

  function dumpCurrentMenuIcons(reason) {
    const snapshot = buildMenuIconSnapshot(document.querySelectorAll('[role="menuitem"]'), reason || 'manual-dump');
    recordIconDebugSnapshot(snapshot);
    return snapshot;
  }

  function installIconDebugHooks() {
    if (window.__twblockIconDebugHooksInstalled) return;
    window.__twblockIconDebugHooksInstalled = true;

    window.addEventListener('twblock:debug-icons', (event) => {
      const action = event.detail && typeof event.detail.action === 'string'
        ? event.detail.action
        : 'dump';

      if (action === 'on') {
        setIconDebugEnabled(true);
        return;
      }
      if (action === 'off') {
        setIconDebugEnabled(false);
        return;
      }
      if (action === 'history') {
        console.log(iconDebugHistory.slice());
        return;
      }

      dumpCurrentMenuIcons('manual-' + action);
    });
  }

  function getIcon(action) {
    if (action === 'block') return BLOCK_ICON || FALLBACK_BLOCK_ICON;
    return MUTE_ICON || FALLBACK_MUTE_ICON;
  }

  // ---- エラーメッセージ（pageScript はコードだけ返し、文言はここで解決する） ----
  const ERROR_MESSAGE_KEYS = {
    TIMEOUT: 'errorTimeout',
    NO_AUTH: 'errorNoAuth',
    FORBIDDEN: 'errorForbidden',
    RATE_LIMITED: 'errorRateLimited',
    NETWORK: 'errorNetwork',
  };

  function errorMessage(result) {
    if (!result) return msg('errorOccurred');
    const key = ERROR_MESSAGE_KEYS[result.error];
    if (key) return msg(key);
    if (typeof result.error === 'string' && result.error.indexOf('HTTP_') === 0) {
      return msg('errorHttp', result.error.slice(5));
    }
    return msg('errorOccurred');
  }

  // 「もうその状態ではない」= 解除操作としては達成済みとみなすAPIエラーコード
  //   272 You are not muting the specified user.（実測: HTTP 403 で返る）
  //   34 / 50 ページ・ユーザーが存在しない, 63 凍結済み
  const CLEARED_ERROR_CODES = new Set([272, 34, 50, 63]);

  function isUndoSettled(result) {
    if (!result) return false;
    if (result.success) return true;
    return CLEARED_ERROR_CODES.has(Number(result.code));
  }

  // ---- 設定 ----
  let showBlock = true;
  let showMute = true;
  let confirmBlockFollowing = true;
  let reloadAfterProfileBlock = false;
  let language = 'x';

  // ---- ブロック/ミュート状態の永続化 ----
  // 記録はアカウントで分けない（同じ相手はどのアカウントでも見たくない、という運用）。
  // v1 は 1ユーザー1状態だったが、ブロックとミュートは同時に持てるので {b, m} に変えた。
  const STORAGE_KEY = 'blockedUsersV2';
  const LEGACY_STORAGE_KEY = 'blockedUsers';

  // キーは小文字化した screen_name、値は { b: 0|1, m: 0|1 }
  const blockedUsers = new Map();
  // 自分で書いた内容で onChanged が跳ね返ってきたときの空回りを防ぐ
  let lastWrittenSnapshot = '';
  // まだストレージに書けていないローカル変更のキー。
  // 保存デバウンス中に他タブの内容で上書きされて消えるのを防ぐ
  const pendingSaveKeys = new Set();

  function nameKey(screenName) {
    return String(screenName || '').toLowerCase();
  }

  function normalizeState(value) {
    if (!value) return null;
    if (typeof value === 'string') {
      if (value === 'block') return { b: 1, m: 0 };
      if (value === 'mute') return { b: 0, m: 1 };
      return null;
    }
    const state = { b: value.b ? 1 : 0, m: value.m ? 1 : 0 };
    return (state.b || state.m) ? state : null;
  }

  function normalizeStateMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [name, value] of Object.entries(raw)) {
      const state = normalizeState(value);
      if (!state) continue;
      const key = nameKey(name);
      const prev = out[key];
      out[key] = prev ? { b: prev.b || state.b, m: prev.m || state.m } : state;
    }
    return out;
  }

  function getUserState(screenName) {
    return blockedUsers.get(nameKey(screenName)) || null;
  }

  function stateHas(state, action) {
    if (!state) return false;
    return action === 'block' ? Boolean(state.b) : Boolean(state.m);
  }

  function primaryAction(state) {
    if (!state) return null;
    return state.b ? 'block' : 'mute';
  }

  function setUserState(screenName, action, on) {
    const key = nameKey(screenName);
    const current = blockedUsers.get(key) || { b: 0, m: 0 };
    const next = { b: current.b, m: current.m };
    if (action === 'block') next.b = on ? 1 : 0;
    else next.m = on ? 1 : 0;
    if (next.b || next.m) blockedUsers.set(key, next);
    else blockedUsers.delete(key);
    pendingSaveKeys.add(key);
    saveBlockedUsers();
    return blockedUsers.get(key) || null;
  }

  let initialLoadDone = false;
  function loadBlockedUsers() {
    return store.get([STORAGE_KEY, LEGACY_STORAGE_KEY]).then((data) => {
      blockedUsers.clear();
      let current = (data[STORAGE_KEY] && typeof data[STORAGE_KEY] === 'object') ? data[STORAGE_KEY] : null;

      // v1（値が 'block' / 'mute' の文字列）からの移行を1度だけ行う
      const legacy = data[LEGACY_STORAGE_KEY];
      if (!current && legacy && typeof legacy === 'object') {
        current = normalizeStateMap(legacy);
        store.set({ [STORAGE_KEY]: current });
        store.remove(LEGACY_STORAGE_KEY);
      }

      const normalized = normalizeStateMap(current);
      for (const [key, state] of Object.entries(normalized)) blockedUsers.set(key, state);
      lastWrittenSnapshot = JSON.stringify(Object.fromEntries(blockedUsers));
      initialLoadDone = true;
    });
  }

  let saveTimer = null;
  function saveBlockedUsers() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(flushBlockedUsers, 150);
  }

  function flushBlockedUsers() {
    saveTimer = null;
    const snapshot = Object.fromEntries(blockedUsers);
    lastWrittenSnapshot = JSON.stringify(snapshot);
    pendingSaveKeys.clear();
    return store.set({ [STORAGE_KEY]: snapshot });
  }

  function countStat(action) {
    store.get('stats').then((data) => {
      const stats = (data.stats && typeof data.stats === 'object') ? data.stats : { blocked: 0, muted: 0 };
      if (action === 'block') stats.blocked = (Number(stats.blocked) || 0) + 1;
      else stats.muted = (Number(stats.muted) || 0) + 1;
      store.set({ stats });
    });
  }

  // ---- アイコン更新（ストレージ or パッシブ監視） ----
  let iconsExtracted = false;

  // ストレージから保存済みアイコンを読み込み
  function loadStoredIcons() {
    return store.get('icons').then((data) => {
      if (data.icons) {
        // 形式が変わったら捨てる。ここで見ていなかったので、定数を上げても効いていなかった
        if (data.icons.version !== ICON_CACHE_VERSION) return;
        if (data.icons.block) BLOCK_ICON = data.icons.block;
        if (data.icons.mute) MUTE_ICON = data.icons.mute;
        loadStoredIconSignatures(data.icons.signatures);
        // ui の無い記録は x-web が配られる前に classic で取ったもの
        iconsUi = data.icons.ui || 'classic';
        // 別の画面のアイコンは取り直すまでのつなぎに使う
        iconsExtracted = Boolean(BLOCK_ICON && MUTE_ICON) && iconsUi === currentIconUi();
      }
    });
  }

  // 設定を読み込み
  function loadSettings() {
    return store.get('settings').then((data) => {
      applySettings(data.settings);
    });
  }

  function applySettings(settings) {
    const s = settings || {};
    showBlock = s.showBlock !== false;
    showMute = s.showMute !== false;
    confirmBlockFollowing = s.confirmBlockFollowing !== false;
    reloadAfterProfileBlock = s.reloadAfterProfileBlock === true;
    language = typeof s.language === 'string' ? s.language : 'x';
  }

  // 既存ボタンのアイコンを一括差し替え
  function replaceAllButtonIcons() {
    document.querySelectorAll('.twblock-block:not(.twblock-success)').forEach(btn => {
      if (btn.classList.contains('twblock-loading')) return;
      btn.innerHTML = getIcon('block');
    });
    document.querySelectorAll('.twblock-mute:not(.twblock-success)').forEach(btn => {
      if (btn.classList.contains('twblock-loading')) return;
      btn.innerHTML = getIcon('mute');
    });
  }

  // メニューアイテムからBlock/MuteのSVGを抽出する共通ロジック
  function extractIconsFromMenuItems(menuItems) {
    const snapshot = buildMenuIconSnapshot(menuItems, 'extract');
    let foundBlock = false;
    let foundMute = false;
    let nextBlockIcon = BLOCK_ICON;
    let nextMuteIcon = MUTE_ICON;

    for (const entry of snapshot.entries) {
      if (!entry.iconMarkup) continue;

      if (!foundBlock && entry.signatureMatch === 'block') {
        nextBlockIcon = entry.iconMarkup;
        foundBlock = true;
        entry.matchedBy = 'signature:block';
        rememberIconSignature('block', entry.signature);
      }
      if (!foundMute && entry.signatureMatch === 'mute') {
        nextMuteIcon = entry.iconMarkup;
        foundMute = true;
        entry.matchedBy = 'signature:mute';
        rememberIconSignature('mute', entry.signature);
      }

      if (!foundBlock && entry.labelMatch === 'block') {
        nextBlockIcon = entry.iconMarkup;
        foundBlock = true;
        entry.matchedBy = 'label:block';
        rememberIconSignature('block', entry.signature);
      }
      if (!foundMute && entry.labelMatch === 'mute') {
        nextMuteIcon = entry.iconMarkup;
        foundMute = true;
        entry.matchedBy = 'label:mute';
        rememberIconSignature('mute', entry.signature);
      }
    }

    snapshot.foundBlock = foundBlock;
    snapshot.foundMute = foundMute;
    snapshot.blockSignatureCount = BLOCK_ICON_SIGNATURES.size;
    snapshot.muteSignatureCount = MUTE_ICON_SIGNATURES.size;
    recordIconDebugSnapshot(snapshot);

    const ui = currentIconUi();
    const changed = (foundBlock && nextBlockIcon !== BLOCK_ICON) || (foundMute && nextMuteIcon !== MUTE_ICON) ||
      (foundBlock && foundMute && iconsUi !== ui);
    if (foundBlock) BLOCK_ICON = nextBlockIcon;
    if (foundMute) MUTE_ICON = nextMuteIcon;
    if (foundBlock && foundMute) iconsUi = ui;
    iconsExtracted = Boolean(BLOCK_ICON && MUTE_ICON) && iconsUi === ui;
    if (changed) {
      persistIcons();
      replaceAllButtonIcons();
    }
    return foundBlock || foundMute;
  }

  // アクティブ取得: layersを非表示にしてメニューを開き、アイコン抽出後にEscapeで閉じる
  let extractRetries = 0;
  let extractStarted = false;
  function extractIconsOnce() {
    if (iconsExtracted || extractStarted) return;
    if (currentIconUi() === 'xweb') { extractXwebIconsOnce(); return; }

    // アイコン抽出は caret を自分でクリックし、閉じるために Escape を撃つ。
    // 入力中に走らせると焦点を奪い、Escape が投稿欄に入ってしまう。後回しにする
    if (isComposing()) {
      if (++extractRetries <= 20) setTimeout(extractIconsOnce, 3000);
      return;
    }

    // 自分のツイートのメニューには Block/Mute が無いので、他人のツイートのcaretを選ぶ
    const me = getMyScreenName();
    let caret = null;
    for (const tweet of document.querySelectorAll('article[data-testid="tweet"]')) {
      const author = extractAuthorScreenName(tweet);
      if (author && me && nameKey(author) === nameKey(me)) continue;
      const c = tweet.querySelector('[data-testid="caret"]');
      if (c) { caret = c; break; }
    }
    if (!caret) caret = document.querySelector('[data-testid="caret"]');

    const layers = document.getElementById('layers');
    if (!caret || !layers) {
      if (++extractRetries <= 5) {
        setTimeout(extractIconsOnce, 2000);
      }
      return;
    }

    extractStarted = true;

    // 自分が開ける前から居た子を控えておく（後始末の対象を自分の分だけに絞る）
    const layerChildrenBefore = new Set(Array.from(layers.children));

    // メニューが閉じきるまで layers を隠しておく
    layers.style.visibility = 'hidden';
    let finished = false;
    let hardTimeout = null;
    const finish = () => {
      if (finished) return;
      finished = true;
      mo.disconnect();
      clearTimeout(hardTimeout);
      // Escape が効かずメニューが残っていたら、開けた分だけ畳んでおく。
      // 押していないメニューが出っぱなしになるより良い。
      // 印を付けておき、メニューでなくなった時点で releaseHiddenLayers が必ず戻す
      if (document.querySelectorAll('[role="menuitem"]').length) {
        for (const child of layers.children) {
          if (layerChildrenBefore.has(child)) continue;
          child.style.display = 'none';
          child.setAttribute(HIDDEN_LAYER_ATTR, '1');
        }
      }
      layers.style.visibility = '';
    };

    // X はメニューを開くとメニュー要素にフォーカスを移し、そこで Escape を待っている。
    // document や caret に投げても閉じない（実機で確認済み）
    const closeMenu = () => {
      const target = document.activeElement || document.body;
      const opts = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true };
      target.dispatchEvent(new KeyboardEvent('keydown', opts));
      target.dispatchEvent(new KeyboardEvent('keyup', opts));
    };

    let extracted = false;
    const mo = new MutationObserver(() => {
      const menuItems = document.querySelectorAll('[role="menuitem"]');
      if (!extracted) {
        if (menuItems.length === 0) return;
        extracted = true;
        extractIconsFromMenuItems(menuItems);
        closeMenu();
        // フォーカスが移る前に撃ってしまった場合に備えてもう一度
        setTimeout(closeMenu, 300);
        return;
      }
      // 抽出後: メニューが閉じたのを確認してから visibility を戻す
      if (menuItems.length === 0) finish();
    });

    mo.observe(layers, { childList: true, subtree: true });
    caret.click();

    // タイムアウト: 3秒以内に閉じきらなければ強制的に復帰させる
    hardTimeout = setTimeout(() => {
      closeMenu();
      setTimeout(finish, 200);
    }, 3000);
  }

  // x-web: ⋯ は base-ui のメニューで、body 直下のポータルに [role="menu"] として出る
  // （#layers も data-testid="caret" も無い）。開いている間だけメニューを見えなくし、
  // アイコンを取ったら焦点のある要素に Escape を投げて閉じる（実物で確認済み）
  const triedXwebMenus = new WeakSet();
  function extractXwebIconsOnce() {
    if (isComposing()) {
      if (++extractRetries <= 20) setTimeout(extractIconsOnce, 3000);
      return;
    }
    // 自分の投稿のメニューには Block/Mute が無く、ブロック/ミュート済みの人のは
    // 「解除」になっていて拾えない。引用カードには ⋯ が無い
    const me = getMyScreenName();
    let more = null;
    for (const article of document.querySelectorAll(XWEB_ARTICLE_SELECTOR)) {
      if (article.parentElement.closest('article')) continue;
      const author = extractXwebAuthor(article);
      if (!author || (me && nameKey(author) === nameKey(me))) continue;
      if (primaryAction(getUserState(author))) continue;
      more = findXwebMoreButton(article);
      if (more && !triedXwebMenus.has(more)) break;
      more = null;
    }
    // 使う人がメニューを開いているときは触らない（そちらはパッシブ取得が拾う）
    if (!more || document.querySelector('[role="menu"]')) {
      if (++extractRetries <= 5) setTimeout(extractIconsOnce, 2000);
      return;
    }

    extractStarted = true;
    triedXwebMenus.add(more);
    const hide = document.createElement('style');
    hide.textContent = '[role="presentation"]:has(> [role="menu"]) { visibility: hidden !important; }';
    (document.head || document.documentElement).appendChild(hide);

    const menuItems = () => document.querySelectorAll('[role="menu"] [role="menuitem"]');
    const closeMenu = () => {
      const target = document.activeElement || document.body;
      const opts = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true };
      target.dispatchEvent(new KeyboardEvent('keydown', opts));
      target.dispatchEvent(new KeyboardEvent('keyup', opts));
    };
    let extracted = false;
    let finished = false;
    let poll = null;
    let hardTimeout = null;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearInterval(poll);
      clearTimeout(hardTimeout);
      // Escape が効かずに残っていたら、⋯ をもう一度押して閉じる（トリガーは開閉の切替）
      if (menuItems().length) more.click();
      hide.remove();
      // base-ui は閉じると ⋯ に焦点を戻す。押していないボタンに焦点の輪を残さない
      if (document.activeElement === more) more.blur();
      // 片方しか拾えなかったら、別の投稿でもう一度
      if (!iconsExtracted && ++extractRetries <= 5) {
        extractStarted = false;
        setTimeout(extractIconsOnce, 2000);
      }
    };
    poll = setInterval(() => {
      const items = menuItems();
      if (!extracted) {
        if (!items.length) return;
        extracted = true;
        extractIconsFromMenuItems(items);
        closeMenu();
        setTimeout(closeMenu, 300);
        return;
      }
      if (!items.length) finish();
    }, 50);
    hardTimeout = setTimeout(() => {
      closeMenu();
      setTimeout(finish, 200);
    }, 3000);
    more.click();
  }

  // x-web のパッシブ取得: 使う人が ⋯ を開いたときにも拾う（classic の #layers 監視の代わり）
  let lastXwebMenu = null;
  function captureXwebMenuIcons() {
    const menu = document.querySelector('[role="menu"][data-open]');
    if (!menu || menu === lastXwebMenu) return;
    const items = menu.querySelectorAll('[role="menuitem"]');
    if (!items.length) return;
    lastXwebMenu = menu;
    extractIconsFromMenuItems(items);
  }

  // 文字を打っている最中か。焦点が投稿欄にあるか、下書きが残っていれば触らない
  function isComposing() {
    const active = document.activeElement;
    if (active && (active.isContentEditable || active.getAttribute('role') === 'textbox')) return true;
    for (const box of document.querySelectorAll('[data-testid^="tweetTextarea_"]')) {
      if (box.textContent && box.textContent.trim()) return true;
    }
    return false;
  }

  // 抽出のために隠した #layers の子を、メニューでなくなったら戻す。
  // X はこのコンテナを後のモーダルに使い回すので、隠しっぱなしにはできない
  function releaseHiddenLayers() {
    document.querySelectorAll('[' + HIDDEN_LAYER_ATTR + ']').forEach((el) => {
      if (el.querySelector('[role="menuitem"]')) return;
      el.style.display = '';
      el.removeAttribute(HIDDEN_LAYER_ATTR);
    });
  }

  // パッシブ監視: ユーザーが⋯メニューを開いた時にアイコンを抽出・更新
  let layersDebounceTimer = null;
  let layersRetries = 0;
  function observeLayers() {
    const layers = document.getElementById('layers');
    if (!layers) {
      // 見つからない環境で永久にタイマーを積まないよう上限を持たせる
      if (++layersRetries <= 30) setTimeout(observeLayers, 1000);
      return;
    }

    const layersObserver = new MutationObserver(() => {
      if (layersDebounceTimer) clearTimeout(layersDebounceTimer);
      layersDebounceTimer = setTimeout(() => {
        layersDebounceTimer = null;
        releaseHiddenLayers();
        const menuItems = document.querySelectorAll('[role="menuitem"]');
        if (menuItems.length > 0) extractIconsFromMenuItems(menuItems);
      }, 300);
    });

    layersObserver.observe(layers, { childList: true, subtree: true });
  }

  
  // ---- ページスクリプト（@grant none: そのままページコンテキストで実行される） ----
  function injectPageScript() {
(function () {
  'use strict';

  if (window.__twblockPageScriptLoaded) return;
  window.__twblockPageScriptLoaded = true;

  let capturedHeaders = null;

  function captureHeaders(headers) {
    if (!headers) return;
    const normalized = {};
    for (const [key, value] of Object.entries(headers)) {
      normalized[String(key).toLowerCase()] = value;
    }
    if (!normalized.authorization || !normalized['x-csrf-token']) return;
    capturedHeaders = {
      authorization: normalized.authorization,
      'x-csrf-token': normalized['x-csrf-token'],
      'x-twitter-active-user': normalized['x-twitter-active-user'] || 'yes',
      'x-twitter-auth-type': normalized['x-twitter-auth-type'] || 'OAuth2Session',
      'x-twitter-client-language': normalized['x-twitter-client-language'] || document.documentElement.lang || 'en',
    };
  }

  // Twitterのfetchをインターセプトして認証ヘッダーを取得
  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const [url, options] = args;
    if (typeof url === 'string' && url.includes('/i/api/')) {
      if (options && options.headers) {
        const headers =
          options.headers instanceof Headers
            ? Object.fromEntries(options.headers.entries())
            : options.headers;
        captureHeaders(headers);
      }
    }
    return originalFetch.apply(this, args);
  };

  // フォールバック: XMLHttpRequestもインターセプト
  const origOpen = XMLHttpRequest.prototype.open;
  const origSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._twblockUrl = url;
    this._twblockHeaders = {};
    return origOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    if (this._twblockHeaders) {
      this._twblockHeaders[name.toLowerCase()] = value;
    }
    return origSetRequestHeader.call(this, name, value);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    if (this._twblockUrl && this._twblockUrl.includes('/i/api/')) {
      captureHeaders(this._twblockHeaders);
    }
    return origSend.apply(this, args);
  };

  // ct0 cookieからCSRFトークンを取得
  function getCsrfToken() {
    const match = document.cookie.match(/ct0=([^;]+)/);
    return match ? match[1] : null;
  }

  // 公開ベアラートークン（Twitter Web Appに埋め込まれている固定値）
  const BEARER_TOKEN =
    'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs' +
    '%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

  function getHeaders() {
    if (capturedHeaders) return { ...capturedHeaders };
    const csrf = getCsrfToken();
    if (csrf) {
      return {
        authorization: 'Bearer ' + decodeURIComponent(BEARER_TOKEN),
        'x-csrf-token': csrf,
        'x-twitter-active-user': 'yes',
        'x-twitter-auth-type': 'OAuth2Session',
        'x-twitter-client-language': document.documentElement.lang || 'en',
      };
    }
    return null;
  }

  const API_BASE = 'https://x.com/i/api/1.1/';

  // レスポンス本文から Twitter API の errors[].code を取り出す。
  // 表示用の文言は content.js 側で i18n から解決するので、ここでは返さない。
  async function readErrorCode(response) {
    try {
      const data = await response.clone().json();
      if (data && Array.isArray(data.errors) && data.errors.length) {
        const code = Number(data.errors[0].code);
        return Number.isFinite(code) ? code : null;
      }
    } catch (err) {
      // JSON以外のエラー本文は無視する
    }
    return null;
  }

  async function apiPost(url, body, headers) {
    return originalFetch(url, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      credentials: 'include',
      body,
    });
  }

  // ブロック/ミュートAPIを呼び出す
  async function performAction(action, screenName) {
    const headers = getHeaders();
    if (!headers) {
      return { success: false, error: 'NO_AUTH' };
    }

    const endpoints = {
      block: API_BASE + 'blocks/create.json',
      unblock: API_BASE + 'blocks/destroy.json',
      mute: API_BASE + 'mutes/users/create.json',
      unmute: API_BASE + 'mutes/users/destroy.json',
    };

    const url = endpoints[action];
    if (!url) {
      return { success: false, error: 'INVALID_ACTION' };
    }

    const body = 'screen_name=' + encodeURIComponent(screenName);

    try {
      const response = await apiPost(url, body, headers);

      if (response.ok) {
        const data = await response.json().catch(() => null);
        return { success: true, data };
      }

      let last = response;
      let code = await readErrorCode(response);

      // 403: CSRFトークン失効 → ct0 cookieから再取得してリトライ。
      // ct0 が変わっていないときは再送しないので、code 272 のような
      // 「APIとしての明示的な拒否」で余計なリクエストは飛ばない。
      if (response.status === 403) {
        const freshCsrf = getCsrfToken();
        if (freshCsrf && freshCsrf !== headers['x-csrf-token']) {
          const retryHeaders = { ...headers, 'x-csrf-token': freshCsrf };
          const retryResponse = await apiPost(url, body, retryHeaders);
          if (retryResponse.ok) {
            capturedHeaders = retryHeaders;
            const data = await retryResponse.json().catch(() => null);
            return { success: true, data };
          }
          // 判定材料は「最後に返ってきた応答」で上書きする。
          // 1回目がHTMLエラーページで2回目が code 272、のような組み合わせを取りこぼさない
          last = retryResponse;
          code = await readErrorCode(retryResponse);
        }
      }

      if (last.status === 429) {
        return { success: false, error: 'RATE_LIMITED', code };
      }

      // 401 は実質「ログインが切れている」なので 403 と同じ案内にする
      if (last.status === 403 || last.status === 401) {
        return { success: false, error: 'FORBIDDEN', code };
      }

      return { success: false, error: 'HTTP_' + last.status, code };
    } catch (err) {
      return { success: false, error: 'NETWORK', code: null };
    }
  }

  // フォロー状態を確認するAPI
  // 判定できなかったときは following:false ではなく unknown:true を返す。
  // false を返すと「フォロー中の相手をブロックする前に確認」が黙って無効になる
  async function checkFollowing(screenName) {
    const headers = getHeaders();
    if (!headers) {
      return { following: false, unknown: true };
    }

    try {
      const url = API_BASE + 'friendships/show.json?source_screen_name=&target_screen_name=' + encodeURIComponent(screenName);
      const response = await originalFetch(url, {
        method: 'GET',
        headers: { ...headers },
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json().catch(() => null);
        const source = data && data.relationship && data.relationship.source;
        if (!source) return { following: false, unknown: true };
        return { following: source.following === true };
      }
      return { following: false, unknown: true };
    } catch (err) {
      return { following: false, unknown: true };
    }
  }

  // content.jsからのメッセージを受信
  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || typeof data.requestId !== 'string') return;

    let result = null;
    if (data.type === '__TWBLOCK_ACTION') {
      result = await performAction(data.action, data.screenName);
    } else if (data.type === '__TWBLOCK_CHECK_FOLLOWING') {
      result = await checkFollowing(data.screenName);
    } else {
      return;
    }

    window.postMessage(
      { type: '__TWBLOCK_RESULT', requestId: data.requestId, ...result },
      '*'
    );
  });

  // x-web は自分の名前を DOM に出さない（classic の AppTabBar_Profile_Link が無い）。
  // サーバーがログイン中のページに埋める __INITIAL_DATA__.viewerScreenName を渡す
  function xwebViewer() {
    try {
      const d = window.__INITIAL_DATA__;
      const name = d && d.viewerScreenName;
      return typeof name === 'string' && /^[A-Za-z0-9_]{1,15}$/.test(name) ? name : null;
    } catch (err) {
      return null;
    }
  }

  // 準備完了を通知
  window.postMessage({ type: '__TWBLOCK_READY', viewer: xwebViewer() }, '*');
})();
  }


  // ---- メッセージブリッジ ----
  const pending = new Map();
  // タイムアウト後に遅れて届いた結果を拾うための記録
  const lateRequests = new Map();
  let reqId = 0;

  async function postRequest(payload, timeoutMs, timeoutValue, onLate) {
    await waitForPageScript();
    return new Promise((resolve) => {
      const id = '__twb_' + ++reqId;
      pending.set(id, resolve);
      window.postMessage(Object.assign({ requestId: id }, payload), '*');
      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          if (onLate) {
            // pageScript が死んでいると溜まる一方なので上限を設ける
            if (lateRequests.size >= 50) {
              lateRequests.delete(lateRequests.keys().next().value);
            }
            lateRequests.set(id, onLate);
          }
          resolve(timeoutValue);
        }
      }, timeoutMs);
    });
  }

  function sendAction(action, screenName) {
    return postRequest(
      { type: '__TWBLOCK_ACTION', action, screenName },
      20000,
      { success: false, error: 'TIMEOUT' },
      (result) => {
        // 遅れて返ってきた結果でローカル状態を実態に合わせる。
        // 解除は「もうその状態でない」も達成として扱う
        const undo = action === 'unblock' || action === 'unmute';
        const settled = undo ? isUndoSettled(result) : Boolean(result && result.success);
        if (!settled) return;
        if (action === 'block') setUserState(screenName, 'block', 1);
        else if (action === 'mute') setUserState(screenName, 'mute', 1);
        else if (action === 'unblock') setUserState(screenName, 'block', 0);
        else if (action === 'unmute') setUserState(screenName, 'mute', 0);
        syncButtons(screenName);
        refreshHiddenForUser(screenName);
        // タイムアウト表示のあとで黙って状態が変わると分からないので知らせる
        showToast(msg('toastStateSynced', screenName));
      }
    );
  }

  function checkFollowing(screenName) {
    return postRequest(
      { type: '__TWBLOCK_CHECK_FOLLOWING', screenName },
      8000,
      { following: false, unknown: true }
    );
  }

  let pageScriptReady = false;
  const readyWaiters = [];

  function waitForPageScript() {
    if (pageScriptReady) return Promise.resolve();
    return new Promise((resolve) => {
      readyWaiters.push(resolve);
      // 準備完了通知を取りこぼしても止まらないよう、待つのは3秒まで
      setTimeout(resolve, 3000);
    });
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data) return;
    if (e.data.type === '__TWBLOCK_READY') {
      pageScriptReady = true;
      while (readyWaiters.length) readyWaiters.shift()();
      const viewer = e.data.viewer;
      if (typeof viewer === 'string' && /^[A-Za-z0-9_]{1,15}$/.test(viewer) && viewer !== xwebViewer) {
        xwebViewer = viewer;
        // 自分の投稿や行に先に付けたボタンを外す
        if (!myScreenName) rescanAll();
      }
      return;
    }
    if (e.data.type !== '__TWBLOCK_RESULT') return;
    const cb = pending.get(e.data.requestId);
    if (cb) {
      pending.delete(e.data.requestId);
      cb(e.data);
      return;
    }
    const late = lateRequests.get(e.data.requestId);
    if (late) {
      lateRequests.delete(e.data.requestId);
      try { late(e.data); } catch (err) { /* noop */ }
    }
  });

  // ---- screen_name 抽出 ----
  function extractScreenName(el) {
    if (!el) return null;
    const links = el.querySelectorAll('a[role="link"]');
    for (const link of links) {
      const href = link.getAttribute('href');
      if (href && /^\/[A-Za-z0-9_]{1,15}$/.test(href)) {
        return href.substring(1);
      }
    }
    const spans = el.querySelectorAll('span');
    for (const span of spans) {
      const m = span.textContent.match(/^@([A-Za-z0-9_]{1,15})$/);
      if (m) return m[1];
    }
    const allLinks = el.querySelectorAll('a[href]');
    for (const link of allLinks) {
      const m = link.getAttribute('href')?.match(/^\/([A-Za-z0-9_]{1,15})\/status\//);
      if (m) return m[1];
    }
    return null;
  }

  function getProfilePathInfo() {
    const parts = window.location.pathname.split('/').filter(Boolean);
    if (parts.length === 0) return null;

    const screenName = parts[0];
    if (!/^[A-Za-z0-9_]{1,15}$/.test(screenName) || RESERVED_PATHS.has(screenName.toLowerCase())) {
      return null;
    }

    if (parts.length === 1) {
      return { screenName };
    }

    // /user/media や /user/likes も本人のページとして扱う
    if (parts.length === 2 && PROFILE_SUBPATHS.has(parts[1].toLowerCase())) {
      return { screenName };
    }

    return null;
  }

  function getProfileScreenName() {
    const info = getProfilePathInfo();
    return info ? info.screenName : null;
  }

  function isViewingProfileTimeline(screenName) {
    const info = getProfilePathInfo();
    return Boolean(info && nameKey(info.screenName) === nameKey(screenName));
  }

  let myScreenName = null;
  // x-web では pageScript が __INITIAL_DATA__ から教えてくれる（メッセージブリッジ参照）
  let xwebViewer = null;
  function getMyScreenName() {
    if (myScreenName) return myScreenName;
    const navLink = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
    if (navLink) {
      const href = navLink.getAttribute('href');
      if (href) { myScreenName = href.replace('/', ''); return myScreenName; }
    }
    return xwebViewer;
  }

  function isMe(screenName) {
    const me = getMyScreenName();
    return Boolean(me && screenName && nameKey(me) === nameKey(screenName));
  }

  // ブロック/ミュートの API は ct0（X のCSRFトークン）が無いと通らない。
  // ログアウト中は X が ct0 を消すので、押しても必ず失敗するボタンは出さない。
  // pageScript の getHeaders も同じ cookie で判定している
  function canAct() {
    return /(?:^|;\s*)ct0=[^;]/.test(document.cookie);
  }

  // ---- Twitterアクセントカラー取得 ----
  const ACCENT_COLORS = new Set([
    'rgb(29, 155, 240)',   // Blue
    'rgb(255, 212, 0)',    // Yellow
    'rgb(249, 24, 128)',   // Pink
    'rgb(120, 86, 255)',   // Purple
    'rgb(255, 122, 0)',    // Orange
    'rgb(0, 186, 124)',    // Green
  ]);
  const DEFAULT_ACCENT = 'rgb(29, 155, 240)';
  let cachedAccentColor = null;

  function loadStoredAccentColor() {
    return store.get('accentColor').then((data) => {
      if (data.accentColor && ACCENT_COLORS.has(data.accentColor)) {
        cachedAccentColor = data.accentColor;
      }
    });
  }

  function getAccentColor() {
    const activeTab = document.querySelector('[role="tab"][aria-selected="true"]');
    if (activeTab) {
      for (const div of activeTab.querySelectorAll('div')) {
        const bg = getComputedStyle(div).backgroundColor;
        if (ACCENT_COLORS.has(bg)) {
          if (bg !== cachedAccentColor) {
            cachedAccentColor = bg;
            store.set({ accentColor: bg });
          }
          return bg;
        }
      }
    }
    return cachedAccentColor || DEFAULT_ACCENT;
  }

  // ---- トースト通知 ----
  function showToast(message) {
    const existing = document.querySelector('.twblock-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'twblock-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.textContent = message;
    toast.style.backgroundColor = getAccentColor();
    document.body.appendChild(toast);

    setTimeout(() => {
      if (!toast.isConnected) return;
      toast.classList.add('twblock-toast-hide');
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

  // ---- 状態バー（非表示バー / プロフィール通知バー 共通） ----
  function makeBarButton(label, extraClass) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'twblock-show-btn' + (extraClass ? ' ' + extraClass : '');
    btn.textContent = label;
    return btn;
  }

  function createStateBar(screenName, options) {
    const bar = document.createElement('div');
    bar.className = 'twblock-hidden-bar' + (options.className ? ' ' + options.className : '');
    bar.setAttribute('data-screen-name', screenName);
    bar._twblockRestore = options.restore || null;
    bar._twblockOptions = options;
    renderStateBar(bar);
    return bar;
  }

  function closeStateBar(bar) {
    if (bar._twblockRestore) {
      try { bar._twblockRestore(); } catch (err) { /* noop */ }
      bar._twblockRestore = null;
    }
    bar.remove();
  }

  function renderStateBar(bar) {
    const screenName = bar.getAttribute('data-screen-name');
    const options = bar._twblockOptions || {};
    const state = getUserState(screenName);
    const action = primaryAction(state);
    if (!action) { closeStateBar(bar); return; }

    const undoAction = action === 'block' ? 'unblock' : 'unmute';
    const statusLabel = action === 'block' ? msg('blockedStatus') : msg('mutedStatus');
    const undoLabel = action === 'block' ? msg('unblockLabel') : msg('unmuteLabel');
    const undoToastKey = action === 'block' ? 'toastUnblocked' : 'toastUnmuted';

    bar.textContent = '';

    // ボタンの並びは「危険なほうが左、戻すほうが右」。
    // ブロック/ミュートは行の右端にあるので、押した直後のカーソルからは
    // 右端のボタンが一番近い。最頻の操作である「戻す」をそこへ置く
    const label = document.createElement('span');
    label.className = 'twblock-hidden-label';
    // プロフィールの通知バーは、その人のページにいるので相手のIDを出さない
    label.textContent = options.nameless ? statusLabel : statusLabel + ' @' + screenName;
    bar.appendChild(label);

    // ログアウト中は解除も切替も API が通らない。記録には触れず、この投稿だけ開く
    if (options.undo !== false && !canAct()) {
      const showBtn = makeBarButton(msg('showPostLabel'));
      showBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeStateBar(bar);
      });
      bar.appendChild(showBtn);
    } else if (options.undo !== false) {
    // ミュート済みからブロックへ切り替え（ボタンの押し間違い救済）。
    // ブロックボタンを隠す設定は「TLを散らかしたくない」であって
    // 「ブロックしない」ではないので、ここには出す
    if (action === 'mute') {
      const upgradeBtn = makeBarButton(msg('switchToBlockLabel'), 'twblock-bar-danger');
      upgradeBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const post = bar.closest('article');
        upgradeBtn.disabled = true;
        upgradeBtn.textContent = '…';

        // 別の場所のバーが古いままだった場合など、すでにブロック済みなら投げ直さない
        if (stateHas(getUserState(screenName), 'block')) {
          refreshHiddenForUser(screenName);
          return;
        }

        if (!(await confirmBlockIfFollowing(screenName))) {
          upgradeBtn.disabled = false;
          upgradeBtn.textContent = msg('switchToBlockLabel');
          return;
        }

        const result = await sendAction('block', screenName);
        if (result.success) {
          setUserState(screenName, 'block', 1);
          countStat('block');
          syncButtons(screenName);
          showToast(msg('toastBlocked', screenName));
          refreshHiddenForUser(screenName);
          keepPostFocus(post);
        } else {
          upgradeBtn.disabled = false;
          upgradeBtn.textContent = msg('switchToBlockLabel');
          showToast(errorMessage(result));
        }
      });
      bar.appendChild(upgradeBtn);
    }

    const undoBtn = makeBarButton(undoLabel);
    undoBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const post = bar.closest('article');
      undoBtn.disabled = true;
      undoBtn.textContent = '…';

      const result = await sendAction(undoAction, screenName);
      if (isUndoSettled(result)) {
        setUserState(screenName, action, 0);
        syncButtons(screenName);
        showToast(result.success ? msg(undoToastKey, screenName) : msg('toastStateSynced', screenName));
        refreshHiddenForUser(screenName);
        keepPostFocus(post);
      } else {
        undoBtn.disabled = false;
        undoBtn.textContent = undoLabel;
        showToast(errorMessage(result));
        appendForceButton(bar, screenName);
      }
    });
    bar.appendChild(undoBtn);
    }

    if (options.reload) {
      const reloadBtn = makeBarButton(msg('reloadLabel'));
      reloadBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.location.reload();
      });
      bar.appendChild(reloadBtn);
    }

  }

  // API側で解除できないときの最後の逃げ道: ローカル記録だけを消して再表示する。
  // ラベルどおり「とにかく出す」ので、block と mute の両方を落とす
  function appendForceButton(bar, screenName) {
    if (bar.querySelector('.twblock-bar-force')) return;
    const forceBtn = makeBarButton(msg('forceShowLabel'), 'twblock-bar-force');
    forceBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setUserState(screenName, 'block', 0);
      setUserState(screenName, 'mute', 0);
      syncButtons(screenName);
      refreshHiddenForUser(screenName);
    });
    bar.appendChild(forceBtn);
  }

  // ---- 畳み/戻し ----
  // 子を配列に控えるのではなく、呼ばれるたびに「いまの子」に対して貼り直す。
  // 画像の遅延ロードで子が増えたり、Reactが中身を作り直したりしても追随できる。
  function setChildrenHidden(el, hidden) {
    for (const child of el.children) {
      if (child.classList && child.classList.contains('twblock-hidden-bar')) continue;
      child.style.display = hidden ? 'none' : '';
    }
    if (hidden) parkInnerStops(el);
    else restoreInnerStops(el);
  }

  // x-web の j/k は印の付いた要素を順にたどり、投稿の中の引用カードも1つに数える。
  // 畳んだ投稿の引用カードは display:none なので、位置が 0 と測られて画面が少し上へずれ、
  // フォーカスも移らず、何度押しても次へ進めない。畳んでいる間だけ印を外しておく
  function parkInnerStops(el) {
    for (const attr of XWEB_STOP_ATTRS) {
      el.querySelectorAll('[' + attr + ']').forEach((stop) => {
        stop.setAttribute(PARKED_STOP_ATTR, attr);
        stop.removeAttribute(attr);
      });
    }
  }

  function restoreInnerStops(el) {
    el.querySelectorAll('[' + PARKED_STOP_ATTR + ']').forEach((stop) => {
      stop.setAttribute(stop.getAttribute(PARKED_STOP_ATTR), '');
      stop.removeAttribute(PARKED_STOP_ATTR);
    });
  }

  // 押したボタンは畳む・戻すと消え、フォーカスが body に落ちる。そのままだと x-web の j/k は
  // 画面の一番上の投稿から数え直すので、操作した投稿にフォーカスを残す
  function keepPostFocus(article) {
    if (!article || !article.isConnected) return;
    const active = document.activeElement;
    if (active && active !== document.body && !article.contains(active)) return;
    const target = isXwebArticle(article) ? article.parentElement : article;
    target.focus({ preventScroll: true });
  }

  function hideElement(el, screenName) {
    if (!primaryAction(getUserState(screenName))) return;
    setChildrenHidden(el, true);
    el.setAttribute(COLLAPSED_ATTR, '1');
    if (el.querySelector(':scope > .twblock-hidden-bar')) return;

    const bar = createStateBar(screenName, {
      restore: () => {
        setChildrenHidden(el, false);
        el.removeAttribute(COLLAPSED_ATTR);
      },
    });
    el.insertBefore(bar, el.firstChild);
  }

  function unhideElement(el) {
    const bar = el.querySelector(':scope > .twblock-hidden-bar');
    if (bar) { closeStateBar(bar); return; }
    // 自分で畳んだものだけ戻す。そうしないと X が付けた inline style を消してしまう
    if (!el.hasAttribute(COLLAPSED_ATTR)) return;
    setChildrenHidden(el, false);
    el.removeAttribute(COLLAPSED_ATTR);
  }

  function hideTweet(tweet, screenName) {
    hideElement(tweet, screenName);
  }

  function unhideTweet(tweet) {
    unhideElement(tweet);
  }

  function hideQuotedTweet(quotedBlock, screenName) {
    hideElement(quotedBlock, screenName);
  }

  function unhideQuotedTweet(quotedBlock) {
    unhideElement(quotedBlock);
  }

  // 画面に出ている同一ユーザーの投稿をまとめて隠す/戻し、バーの中身も作り直す。
  // 同じ人の投稿は複数箇所に出るので、片方で状態を変えたらもう片方も追随させないと
  // 「ミュート解除を押したのにブロック済みに変わる」ような食い違いが出る。
  function refreshHiddenForUser(screenName) {
    const key = nameKey(screenName);
    const action = primaryAction(getUserState(key));
    const onOwnProfile = isViewingProfileTimeline(key);

    const articles = document.querySelectorAll(
      'article[' + AUTHOR_ATTR + '="' + key + '"], article[' + RETWEETER_ATTR + '="' + key + '"]'
    );
    articles.forEach((tweet) => {
      // タイムラインの仮想化で article が別のツイートに使い回されると属性が古くなる。
      // 別人の投稿を畳まないよう、いま表示されている中身で確かめる
      if (!articleStillBelongsTo(tweet, key)) {
        tweet.removeAttribute(AUTHOR_ATTR);
        tweet.removeAttribute(RETWEETER_ATTR);
        return;
      }
      if (action && !onOwnProfile) hideTweet(tweet, screenName);
      else unhideTweet(tweet);
    });

    document.querySelectorAll('[' + QUOTED_ATTR + '="' + key + '"]').forEach((block) => {
      if (action && !onOwnProfile) hideQuotedTweet(block, screenName);
      else unhideQuotedTweet(block);
    });

    refreshStateBars(key);
  }

  function articleStillBelongsTo(tweet, key) {
    // 畳まれている間は本文が display:none なだけで中身は残っているので判定できる
    const author = extractAuthorScreenName(tweet);
    if (author && nameKey(author) === key) return true;
    if (isXwebArticle(tweet)) {
      const xrt = extractXwebReposter(tweet);
      return Boolean(xrt && nameKey(xrt.name) === key);
    }
    const rt = extractRetweetInfo(tweet);
    return Boolean(rt && nameKey(rt.retweeter) === key);
  }

  // 同一ユーザーのバー（非表示バー・プロフィール通知バー）を現在の状態で描き直す
  function refreshStateBars(screenName) {
    const key = nameKey(screenName);
    document.querySelectorAll('.twblock-hidden-bar[data-screen-name]').forEach((bar) => {
      if (nameKey(bar.getAttribute('data-screen-name')) !== key) return;
      renderStateBar(bar);
    });
  }

  // ---- プロフィールでブロックした直後の通知バー ----
  function showProfileNotice(screenName) {
    document.querySelectorAll('.twblock-notice-bar').forEach((el) => el.remove());
    const column = document.querySelector('[data-testid="primaryColumn"]');
    const userName = column && column.querySelector('[data-testid="UserName"]');
    const anchor = userName && userName.parentElement;
    if (!anchor) return;

    const bar = createStateBar(screenName, {
      className: 'twblock-notice-bar',
      // 解除はプロフィールのボタン自体が済み表示になっているので、ここには置かない
      nameless: true,
      undo: false,
      reload: true,
    });
    bar.setAttribute('data-twblock-path', location.pathname);
    // リンクの色は X のテーマ色に合わせる
    bar.style.setProperty('--twblock-accent', getAccentColor());
    anchor.appendChild(bar);
  }

  // ---- ボタン作成 ----
  function createButtons(screenName) {
    if (!showAnyButton()) return null;

    const container = document.createElement('div');
    container.className = 'twblock-btn-container';
    container.setAttribute('data-screen-name', screenName);

    if (showBlock) {
      container.appendChild(createButton(screenName, 'block'));
    }
    if (showMute) {
      container.appendChild(createButton(screenName, 'mute'));
    }

    return container;
  }

  function applyButtonState(btn, screenName, action, active) {
    btn._isActive = active;
    btn.classList.toggle('twblock-success', active);
    if (!btn.classList.contains('twblock-loading')) {
      btn.innerHTML = active ? CHECK_ICON : getIcon(action);
    }
    const label = active
      ? (action === 'block' ? msg('blockedStatus') : msg('mutedStatus'))
      : (action === 'block' ? msg('blockLabel') : msg('muteLabel'));
    const text = label + ' @' + screenName;
    btn.title = text;
    btn.setAttribute('aria-label', text);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  // 指定ユーザーの全ボタンを現在の状態に合わせる
  function syncButtons(screenName) {
    const key = nameKey(screenName);
    const state = blockedUsers.get(key);
    document.querySelectorAll('.twblock-btn-container[data-screen-name]').forEach((container) => {
      const name = container.getAttribute('data-screen-name');
      if (nameKey(name) !== key) return;
      syncContainer(container, name, state);
    });
  }

  function syncContainer(container, screenName, state) {
    const s = state !== undefined ? state : getUserState(screenName);
    const blockBtn = container.querySelector('.twblock-block');
    const muteBtn = container.querySelector('.twblock-mute');
    if (blockBtn) applyButtonState(blockBtn, screenName, 'block', stateHas(s, 'block'));
    if (muteBtn) applyButtonState(muteBtn, screenName, 'mute', stateHas(s, 'mute'));
  }

  async function confirmBlockIfFollowing(screenName) {
    if (!confirmBlockFollowing) return true;
    const followResult = await checkFollowing(screenName);
    // 判定できなかったときに素通しすると、設定がレート制限中だけ黙って無効になる
    if (followResult.unknown) return window.confirm(msg('confirmBlockUnknown', screenName));
    if (!followResult.following) return true;
    return window.confirm(msg('confirmBlockFollowing', screenName));
  }

  function createButton(screenName, action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'twblock-btn twblock-' + action;
    applyButtonState(btn, screenName, action, false);

    const undoAction = action === 'block' ? 'unblock' : 'unmute';

    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      // 確認ダイアログを出している間もクリックを受け付けないようにする
      if (btn.disabled || btn._busy) return;
      btn._busy = true;

      const wasActive = Boolean(btn._isActive);
      const currentAction = wasActive ? undoAction : action;

      // フォロー中ユーザーのブロック確認（ローディング表示前に聞く）
      if (action === 'block' && !wasActive) {
        if (!(await confirmBlockIfFollowing(screenName))) {
          btn._busy = false;
          return;
        }
      }

      btn.disabled = true;
      btn.classList.add('twblock-loading');

      const result = await sendAction(currentAction, screenName);

      btn.classList.remove('twblock-loading');
      btn.disabled = false;
      btn._busy = false;

      const settled = wasActive ? isUndoSettled(result) : result.success;
      if (!settled) {
        btn.classList.add('twblock-error');
        showToast(errorMessage(result));
        setTimeout(() => btn.classList.remove('twblock-error'), 3000);
        syncButtons(screenName);
        return;
      }

      setUserState(screenName, action, wasActive ? 0 : 1);
      syncButtons(screenName);

      if (wasActive) {
        showToast(result.success
          ? msg(action === 'block' ? 'toastUnblocked' : 'toastUnmuted', screenName)
          : msg('toastStateSynced', screenName));
        refreshHiddenForUser(screenName);
        return;
      }

      countStat(action);
      showToast(msg(action === 'block' ? 'toastBlocked' : 'toastMuted', screenName));

      const btnContainer = btn.closest('.twblock-btn-container');
      if (action === 'block' && btnContainer && btnContainer.classList.contains('twblock-profile')) {
        // プロフィールでは X 側の表示が古いままになる。強制リロードはせず、
        // 何が起きたかと再読み込み手段を出す（設定でリロードに戻せる）。
        if (reloadAfterProfileBlock) {
          setTimeout(() => window.location.reload(), 300);
          return;
        }
        showProfileNotice(screenName);
        refreshHiddenForUser(screenName);
        return;
      }

      // 該当ユーザーの投稿（引用RT含む）をまとめて畳む
      const post = btn.closest('article');
      setTimeout(() => {
        refreshHiddenForUser(screenName);
        keepPostFocus(post);
      }, 300);
    });

    return btn;
  }

  // ---- Grok/caretの行を見つけて、その中にボタンを挿入 ----
  function findGrokRow(tweet) {
    const caret = tweet.querySelector('[data-testid="caret"]');
    if (!caret) return null;

    let fallbackRow = null;
    let node = caret.parentElement;
    for (let i = 0; i < 8; i++) {
      if (!node || node === tweet) break;
      const cs = getComputedStyle(node);
      if (cs.display === 'flex' && cs.flexDirection === 'row') {
        const grokBtn = node.querySelector('[aria-label^="Grok"]');
        if (grokBtn) return { row: node, grokBtn, caret };
        // caretの直近の狭い行(67px)ではなく、アクションバー全体の広い行(>200px)を使う
        if (node.contains(caret) && node.offsetWidth > 200) {
          fallbackRow = node;
          break;
        }
      }
      node = node.parentElement;
    }
    return fallbackRow ? { row: fallbackRow, grokBtn: null, caret } : null;
  }

  // ---- RT: リツイーターと元投稿者を分離抽出 ----
  function extractRetweetInfo(tweet) {
    const sc = tweet.querySelector('[data-testid="socialContext"]');
    if (!sc) return null;
    const link = sc.closest('a[href]');
    if (!link) return null;
    const href = link.getAttribute('href');
    if (!href || !/^\/[A-Za-z0-9_]{1,15}$/.test(href)) return null;
    // リンクの直接の親(flex-column) — ここをflex-rowにしてボタンを横並びにする
    const scLinkParent = link.parentElement;
    return { retweeter: href.substring(1), scLinkParent };
  }

  // ツイート本文エリアからscreen_nameを抽出（socialContext内のリンクを除外）
  function extractAuthorScreenName(tweet) {
    if (isXwebArticle(tweet)) return extractXwebAuthor(tweet);
    const userName = tweet.querySelector('[data-testid="User-Name"]');
    if (userName) {
      const result = extractScreenName(userName);
      if (result) return result;
    }
    return null;
  }

  // 何度やっても取れないものを毎パス触り続けないための共通の数え上げ。
  // 上限内なら true（もう一度試してよい）、超えたら false（諦める）
  function countRetry(el) {
    const tries = Number(el.getAttribute(RETRY_ATTR) || 0) + 1;
    if (tries >= MAX_TWEET_RETRIES) {
      el.removeAttribute(RETRY_ATTR);
      return false;
    }
    el.setAttribute(RETRY_ATTR, String(tries));
    return true;
  }

  function isTransparentColor(value) {
    if (!value) return true;
    if (value === 'transparent') return true;
    const m = value.match(/^rgba?\(([^)]+)\)$/);
    if (!m) return false;
    const parts = m[1].split(',');
    return parts.length === 4 && Number(parts[3]) === 0;
  }

  // 行のどこに入れるか。入れ直すときも同じ規則を使う。
  // ヘッダーに Follow ボタンがあるときはその左（UserCell や プロフィールと同じ並び）、
  // 無ければ grok/caret の左
  function headerAnchorNode(row, grokInfo) {
    const follow = row.querySelector('[data-testid$="-follow"], [data-testid$="-unfollow"]');
    if (follow) return follow;
    return (grokInfo && (grokInfo.grokBtn || grokInfo.caret)) || null;
  }

  function placeTweetButtons(grokInfo, buttons) {
    const { row } = grokInfo;
    let anchorChild = null;
    const anchorNode = headerAnchorNode(row, grokInfo);
    for (const child of row.children) {
      if (child.contains(anchorNode)) { anchorChild = child; break; }
    }
    if (anchorChild) {
      row.insertBefore(buttons, anchorChild);
    } else if (grokInfo.grokBtn) {
      row.insertBefore(buttons, row.firstChild);
    } else {
      row.appendChild(buttons);
    }
  }

  // ツイート本体（引用カードでもRT行でもない）のボタン
  function ownHeaderContainer(tweet) {
    let keep = null;
    for (const el of tweet.querySelectorAll('.twblock-btn-container.twblock-tweet')) {
      if (el.classList.contains('twblock-repost')) continue;
      if (el.closest('[' + QUOTED_ATTR + ']')) continue;
      if (el.closest('article') !== tweet) continue;
      if (!keep) keep = el;
      else el.remove();
    }
    return keep;
  }

  // Follow と caret の両方を含む一番内側の要素＝X が組み替えた後の実際の行。
  // getComputedStyle を使わないので毎パス見てよい
  function headerRowOf(tweet, followBtn) {
    const caret = tweet.querySelector('[data-testid="caret"]');
    if (!caret) return null;
    let node = followBtn.parentElement;
    while (node && !node.contains(caret)) node = node.parentElement;
    return node;
  }

  // row の直下の子のうち、node を含むもの
  function childContaining(row, node) {
    for (const child of row.children) {
      if (child.contains(node)) return child;
    }
    return null;
  }

  // ヘッダーに Follow ボタンが出ている記事の後始末。
  // 置き場所（行）と並び順（Follow の後・grok の前）を保ち、色を Follow から借りる。
  // 正しく並んでいる間は DOM の比較だけで済ませ、getComputedStyle は呼ばない
  // isNew: Follow ボタンが作られ直した回。X が行を組み替えるのはこの瞬間なので、
  // ここでだけ findGrokRow（getComputedStyle）を回して行を選び直す。
  // それ以外のパスは並び順の比較だけで済ませる
  function fixHeaderPlacement(tweet, followBtn, isNew) {
    const placed = ownHeaderContainer(tweet);
    if (!placed) return;

    // TL から遷移すると、X はこちらを入れた後で行をもう1段深く包み直す。
    // Follow ボタンは作り直されない（isNew が立たない）ので、毎パス見て直す。
    // 「次の兄弟が Follow を含むか」だけで見ると、外側の行に取り残されていても
    // 内側の行が Follow を含むので正しいと誤認する。行そのものを突き合わせる
    const row = headerRowOf(tweet, followBtn);
    const followChild = row && childContaining(row, followBtn);
    let moved = false;
    if (followChild) {
      if (placed.parentElement !== row || placed.nextElementSibling !== followChild) {
        row.insertBefore(placed, followChild);
        moved = true;
      }
    } else {
      // caret が無い等の想定外。従来の経路に落とす
      const info = findGrokRow(tweet);
      if (info) placeTweetButtons(info, placed);
      moved = true;
    }

    // 作り直された回と、行が変わった回は読み直す。Follow→Following で色が変わるし、
    // 包み直された先では大きさも変わりうる
    if (isNew || moved || !placed.style.getPropertyValue('--twblock-follow-tone')) {
      // Follow は塗り、Following は輪郭なので、塗りがあれば背景色・無ければ文字色を借りる
      const cs = getComputedStyle(followBtn);
      const tone = isTransparentColor(cs.backgroundColor) ? cs.color : cs.backgroundColor;
      if (tone) placed.style.setProperty('--twblock-follow-tone', tone);
      // 同じ getComputedStyle から大きさも見る。PC の狭い窓の Follow は 32px の
      // pill だが、スマホでは 24px で出る。24px に丸を付けると X の grok や ⋯ より
      // 大きい輪ができるので、pill のときだけ丸で囲う。
      // min-height は指定値なのでレイアウトを起こさない。X が置いていないときだけ
      // height を読む
      const minH = parseFloat(cs.minHeight);
      const height = minH > 0 ? minH : parseFloat(cs.height);
      placed.classList.toggle('twblock-pill', height >= 30);
    }
  }

  function hasOwnContainer(row) {
    return Boolean(row.querySelector(':scope > .twblock-btn-container'));
  }

  function showAnyButton() {
    return (showBlock || showMute) && canAct();
  }

  // ---- ボタン挿入: タイムラインツイート ----
  function processTweets() {
    const tweets = document.querySelectorAll(
      'article[data-testid="tweet"]:not([' + PROCESSED + '])'
    );

    tweets.forEach((tweet) => {
      // 内部DOMが未レンダリングならスキップ（次回再試行）
      if (!tweet.querySelector('[data-testid="User-Name"]') ||
          !tweet.querySelector('[data-testid="caret"]')) return;

      try {
        const rtInfo = extractRetweetInfo(tweet);

        // RT者のボタンを"reposted"行に挿入
        if (rtInfo && !isMe(rtInfo.retweeter) && rtInfo.scLinkParent && !hasOwnContainer(rtInfo.scLinkParent)) {
          const rtButtons = createButtons(rtInfo.retweeter);
          if (rtButtons) {
            rtButtons.classList.add('twblock-tweet');
            rtButtons.classList.add('twblock-repost');
            rtInfo.scLinkParent.classList.add('twblock-repost-row');
            rtInfo.scLinkParent.appendChild(rtButtons);
            syncContainer(rtButtons, rtInfo.retweeter);
            // RT者を対象に操作したときも、この記事を畳めるようにする
            tweet.setAttribute(RETWEETER_ATTR, nameKey(rtInfo.retweeter));
          }
        }

        const authorName = extractAuthorScreenName(tweet) || extractScreenName(tweet);
        if (!authorName || isMe(authorName)) {
          tweet.setAttribute(PROCESSED, '1');
          processQuotedTweet(tweet);
          return;
        }

        tweet.setAttribute(AUTHOR_ATTR, nameKey(authorName));

        // 元投稿者のボタンをgrok/caret行に挿入
        const grokInfo = findGrokRow(tweet);
        if (grokInfo && !hasOwnContainer(grokInfo.row)) {
          const buttons = createButtons(authorName);
          if (buttons) {
            buttons.classList.add('twblock-tweet');
            buttons.style.marginLeft = 'auto';
            buttons.style.paddingLeft = '4px';
            placeTweetButtons(grokInfo, buttons);
            syncContainer(buttons, authorName);
          }
        }

        // アクションバーのレイアウトが未確定だと findGrokRow が null を返す。
        // ここで処理済みにするとそのツイートだけ永久にボタンが出ないので、数回は次パスに回す。
        const settled = Boolean(grokInfo) || !showAnyButton();
        if (settled) {
          tweet.setAttribute(PROCESSED, '1');
          tweet.removeAttribute(RETRY_ATTR);
        } else if (!countRetry(tweet)) {
          tweet.setAttribute(PROCESSED, '1');
        }

        // ブロック/ミュート済みユーザーのツイートを自動非表示
        const blockedAction = primaryAction(getUserState(authorName));
        if (blockedAction && !isViewingProfileTimeline(authorName)) {
          hideTweet(tweet, authorName);
        }

        processQuotedTweet(tweet);
      } catch (err) {
        console.warn('[twblock] processTweets', err);
        // 途中で失敗したら挿入済みのものを撤去して次パスでやり直す。
        // 引用ツイート側に立てた印も落とさないと、そこだけ二度と処理されない。
        // ただし毎回同じ所で落ちる相手には諦めて、出したり消したりを繰り返さない
        tweet.querySelectorAll('.twblock-btn-container').forEach((node) => node.remove());
        if (!countRetry(tweet)) {
          tweet.setAttribute(PROCESSED, '1');
          return;
        }
        tweet.removeAttribute(PROCESSED);
        tweet.querySelectorAll('[' + PROCESSED + ']').forEach((node) => node.removeAttribute(PROCESSED));
      }
    });
  }

  // ---- ボタン挿入: 引用ツイート ----
  function processQuotedTweet(parentTweet) {
    const candidates = parentTweet.querySelectorAll(
      'div[role="link"], div[tabindex="0"]'
    );

    candidates.forEach((block) => {
      if (block.hasAttribute(PROCESSED)) return;
      if (block.closest('article') !== parentTweet) return;

      const userName = block.querySelector('[data-testid="User-Name"]');
      if (!userName) return;

      const parentUserName = parentTweet.querySelector('[data-testid="User-Name"]');
      if (userName === parentUserName) return;

      const qtScreenName = extractScreenName(block);
      if (!qtScreenName || isMe(qtScreenName)) return;

      // User-Nameの親flex-rowを探してインラインに挿入
      let targetRow = null;
      let node = userName.parentElement;
      for (let i = 0; i < 5; i++) {
        if (!node || node === block) break;
        const cs = getComputedStyle(node);
        if (cs.display === 'flex' && cs.flexDirection === 'row') {
          targetRow = node;
          break;
        }
        node = node.parentElement;
      }
      if (!targetRow) return;

      block.setAttribute(PROCESSED, '1');
      block.setAttribute(QUOTED_ATTR, nameKey(qtScreenName));

      if (!hasOwnContainer(targetRow)) {
        const buttons = createButtons(qtScreenName);
        if (buttons) {
          // targetRow〜block間の祖先コンテナを広げて全幅にする
          let ancestor = targetRow;
          while (ancestor && ancestor !== block) {
            ancestor.style.flexGrow = '1';
            ancestor.style.minWidth = '0';
            ancestor = ancestor.parentElement;
          }

          buttons.classList.add('twblock-tweet');
          buttons.style.marginLeft = 'auto';
          buttons.style.paddingLeft = '8px';
          targetRow.appendChild(buttons);
          syncContainer(buttons, qtScreenName);
        }
      }

      // ブロック/ミュート済みユーザーの引用ツイートを自動非表示
      const blockedAction = primaryAction(getUserState(qtScreenName));
      if (blockedAction && !isViewingProfileTimeline(qtScreenName)) {
        hideQuotedTweet(block, qtScreenName);
      }
    });
  }

  // ---- x-web（新しいフロント。2026-12 からログイン中にも配られる） ----
  // 応答ヘッダーが x-server: x-web で、data-testid を1つも持たない。
  // 投稿は「入れ物 > article」で、引用カードは投稿の article の中にもう1段
  // 「入れ物 > article」として入る。一覧の入れ物は data-href="/<著者>/status/<id>"
  // を持つ（会話ページの本体だけは持たない）。入れ物の印は版で違う:
  //   ログアウト版（〜2026-10）: [data-timeline-entry]
  //   ログイン版（2026-12 実測）: [data-navigation-stop]（一覧は role="article"、
  //     引用は data-slot="embedded-tweet-frame"、会話の本体は data-href なし）
  // 畳んだ投稿の中の引用カードは、この印を PARKED_STOP_ATTR に預けている（parkInnerStops）
  const XWEB_ENTRY_SELECTOR = ':is([data-timeline-entry], [data-navigation-stop], [' + PARKED_STOP_ATTR + '])';
  const XWEB_ARTICLE_SELECTOR = XWEB_ENTRY_SELECTOR + ' > article';
  const STATUS_PATH_RE = /^\/([A-Za-z0-9_]{1,15})\/status\/\d+$/;

  function isXwebEntry(el) {
    return Boolean(el && el.matches(XWEB_ENTRY_SELECTOR));
  }

  function isXwebArticle(article) {
    return isXwebEntry(article.parentElement);
  }

  // スマホ幅では投稿へのリンクが https://m.x.com/<著者>/status/<id>?launch_app_store=true
  // の絶対URLになる（ユーザーへのリンクは /<名前> のまま）。X のURLなら path だけを見る
  function statusAuthorFromHref(href) {
    if (!href) return null;
    let pathname = href;
    if (href.charAt(0) !== '/') {
      try {
        const url = new URL(href);
        if (!/(^|\.)(x|twitter)\.com$/.test(url.hostname)) return null;
        pathname = url.pathname;
      } catch (err) {
        return null;
      }
    }
    const m = pathname.match(STATUS_PATH_RE);
    return m ? m[1] : null;
  }

  function extractXwebAuthor(article) {
    const entry = article.parentElement;
    const own = statusAuthorFromHref(entry.getAttribute('data-href'));
    if (own) return own;
    // 会話ページの本体: 日時のリンクが /<著者>/status/<id>。引用カードの中のリンクは除く
    for (const link of article.querySelectorAll('a[href*="/status/"]')) {
      if (link.closest(XWEB_ENTRY_SELECTOR) !== entry) continue;
      const author = statusAuthorFromHref(link.getAttribute('href'));
      if (author) return author;
    }
    return null;
  }

  // ヘッダー右端の「もっと見る」。エンゲージメント行のリポスト/共有も
  // aria-haspopup="menu" を持つので、アイコン名で選ぶ。
  // リポストは元の投稿をもう1段 article で包むので、article ではなく
  // entry 単位で自分のものか見る（引用カードは別の entry なので除かれる）
  // ログイン版はアイコンに名前（data-icon）が無い。ヘッダーの「もっと見る」は
  // エンゲージメント行（[data-engagement-action]）より前にある最初のメニューボタン。
  // 共有もメニューだが行の後ろにあるので除かれる
  function findXwebMoreButton(article) {
    const entry = article.parentElement;
    for (const icon of article.querySelectorAll('svg[data-icon="icon-more"]')) {
      const btn = icon.closest('button');
      if (btn && btn.closest(XWEB_ENTRY_SELECTOR) === entry) return btn;
    }
    const engagement = [...article.querySelectorAll('[data-engagement-action]')]
      .find((el) => el.closest(XWEB_ENTRY_SELECTOR) === entry);
    for (const btn of article.querySelectorAll('button[aria-haspopup="menu"]')) {
      if (btn.closest(XWEB_ENTRY_SELECTOR) !== entry || btn.closest('.twblock-btn-container')) continue;
      if (engagement && !(btn.compareDocumentPosition(engagement) & Node.DOCUMENT_POSITION_FOLLOWING)) return null;
      return btn;
    }
    return null;
  }

  function placeXwebPostButtons(article, screenName) {
    const more = findXwebMoreButton(article);
    if (!more || hasOwnContainer(more.parentElement)) return;
    const buttons = createButtons(screenName);
    if (!buttons) return;
    buttons.classList.add('twblock-tweet', 'twblock-xweb');
    // 会話の本体はヘッダーに X 自身の Grok が ⋯ と並ぶ（Grok は幅が狭いと消える span の中）。
    // そこでは [こちら][Grok][⋯] と、Grok を ⋯ のすぐ左に残す（本人の指定）。
    // 一覧の投稿のヘッダーは ⋯ だけ。形はどちらも下の Grok・ブックマーク・共有に合わせる（CSS）
    const row = more.parentElement;
    const xButtons = [...row.children].filter((el) =>
      el !== more && (el.tagName === 'BUTTON' || Boolean(el.querySelector('button'))));
    buttons.classList.toggle('twblock-xweb-compact', xButtons.length > 0);
    row.insertBefore(buttons, xButtons.length ? xButtons[0] : more);
    syncContainer(buttons, screenName);
  }

  // 引用カードには「もっと見る」が無い。アバターと名前の行の右端に置く
  // 2026-12 のログイン版は名前がリンクでなく文字だけ。アバター（alt="@名前"）を含む
  // x-middot-group（アバター・名前・日時）の親が行
  function placeXwebQuotedButtons(article, screenName) {
    const key = nameKey(screenName);
    const entry = article.parentElement;
    let row = null;
    for (const link of article.querySelectorAll('a[href]')) {
      if (nameKey(link.getAttribute('href')) === '/' + key) { row = link.parentElement; break; }
    }
    if (!row) {
      for (const img of article.querySelectorAll('img[alt^="@"]')) {
        if (nameKey(img.getAttribute('alt').slice(1)) !== key || img.closest(XWEB_ENTRY_SELECTOR) !== entry) continue;
        const group = img.closest('.x-middot-group');
        if (group && article.contains(group.parentElement)) row = group.parentElement;
        break;
      }
    }
    if (!row || row === article || hasOwnContainer(row)) return;
    const buttons = createButtons(screenName);
    if (!buttons) return;
    buttons.classList.add('twblock-tweet', 'twblock-xweb');
    buttons.style.marginLeft = 'auto';
    buttons.style.paddingLeft = '8px';
    row.appendChild(buttons);
    syncContainer(buttons, screenName);
  }

  // 2026-12: リポストは article の先頭の行が [リポストのアイコン][<a href="/名前">〇〇 reposted</a>]
  function extractXwebReposter(article) {
    const row = article.firstElementChild;
    if (!row || row.classList.contains('twblock-hidden-bar') ||
        !row.querySelector(':scope > * > svg[data-icon^="icon-repost"], :scope > svg[data-icon^="icon-repost"]')) return null;
    for (const a of row.querySelectorAll('a[href]')) {
      const m = (a.getAttribute('href') || '').match(USER_PATH_RE);
      if (m) return { name: m[1], row };
    }
    return null;
  }

  // classic と同じく「〇〇 reposted」の行の末尾にリポストした人のボタンを置く
  function placeXwebRepostButtons(article) {
    const rt = extractXwebReposter(article);
    if (!rt || isMe(rt.name) || hasOwnContainer(rt.row)) return;
    const buttons = createButtons(rt.name);
    if (!buttons) return;
    buttons.classList.add('twblock-tweet', 'twblock-repost', 'twblock-xweb-repost');
    rt.row.appendChild(buttons);
    syncContainer(buttons, rt.name);
    // リポストした人を対象に操作したときも、この記事を畳めるようにする
    article.setAttribute(RETWEETER_ATTR, nameKey(rt.name));
  }

  function processXweb() {
    const articles = document.querySelectorAll(XWEB_ARTICLE_SELECTOR + ':not([' + PROCESSED + '])');
    articles.forEach((article) => {
      const author = extractXwebAuthor(article);
      if (!author) {
        if (!countRetry(article)) article.setAttribute(PROCESSED, '1');
        return;
      }
      article.setAttribute(PROCESSED, '1');
      article.removeAttribute(RETRY_ATTR);
      const quoted = Boolean(article.parentElement.closest('article'));
      // ヘッダーの ⋯ をこちらのボタンと同じ色にするための印（自分の投稿も同じ見た目にする）
      if (!quoted) {
        const more = findXwebMoreButton(article);
        if (more) more.setAttribute('data-twblock-more', '');
      }
      // 自分の投稿を他の人がリポストしたときも、リポストした人のボタンは出す
      if (!quoted) placeXwebRepostButtons(article);
      if (isMe(author)) return;

      article.setAttribute(quoted ? QUOTED_ATTR : AUTHOR_ATTR, nameKey(author));
      if (quoted) placeXwebQuotedButtons(article, author);
      else placeXwebPostButtons(article, author);

      if (primaryAction(getUserState(author)) && !isViewingProfileTimeline(author)) {
        hideElement(article, author);
      }
    });

    // X はヘッダーを描き直すと、こちらが入れたボタンを落とすことがある（会話の本体で実測）。
    // 処理済みの投稿も毎回見て、無ければ入れ直す
    document.querySelectorAll(XWEB_ARTICLE_SELECTOR).forEach((article) => {
      const author = article.getAttribute(AUTHOR_ATTR);
      if (author) {
        placeXwebPostButtons(article, author);
        return;
      }
      const quotedAuthor = article.getAttribute(QUOTED_ATTR);
      if (quotedAuthor) placeXwebQuotedButtons(article, quotedAuthor);
    });

    // 畳んだ後から描かれた引用カードの分
    document.querySelectorAll(XWEB_ARTICLE_SELECTOR + '[' + COLLAPSED_ATTR + ']').forEach(parkInnerStops);
  }

  // ---- x-web: ユーザー行・プロフィールの操作行・ホバーカード ----
  // 2026-10 の構造は x-web 本体をオフラインで動かすハーネス（tests/xweb-harness）で、
  // 2026-12 の構造はログイン中に配られた実物で採った。
  //  ユーザー行: [data-href="/<名前>"] の入れ物の中に article が無いもの。
  //    名前の塊と Follow 系ボタンが justify-between の行に並ぶ
  //    （フォロー一覧・検索のユーザー・おすすめ・ブロック/ミュート一覧が同じ形）
  //  Follow 系ボタン: aria-label が "Follow @x" / "Unfollow @x" / "Unblock @x" のように
  //    末尾が対象の @名前。2026-10 のホバーカードだけは "Follow" で名前が付かない。
  //    2026-12 からは span.inline-grid で包まれる（文言の切替用）。並べる相手は包みの方
  const USER_PATH_RE = /^\/([A-Za-z0-9_]{1,15})$/;

  function xwebButtonSlot(btn) {
    const parent = btn.parentElement;
    return parent && parent.tagName === 'SPAN' && parent.parentElement ? parent : btn;
  }

  // まだフォローしていない人の Follow は aria-label が "Follow" だけで名前が無く、
  // 文言は表示言語で変わる。名前で見つからなければ並び（形）で決める
  function findXwebFollowButton(scope, screenName) {
    const key = nameKey(screenName);
    for (const btn of scope.querySelectorAll('button[aria-label]')) {
      if (btn.closest('.twblock-btn-container')) continue;
      const m = btn.getAttribute('aria-label').match(/@([A-Za-z0-9_]{1,15})$/);
      if (m && nameKey(m[1]) === key) return btn;
    }
    return null;
  }

  // ユーザー行: 名前のリンクと同じ行（親が同じ）にある最後のボタン
  function findXwebCellAction(entry, screenName) {
    const key = nameKey(screenName);
    const buttons = [...entry.querySelectorAll('button')].filter((b) => !b.closest('.twblock-btn-container'));
    for (let i = buttons.length - 1; i >= 0; i--) {
      const row = buttons[i].parentElement;
      if (!row) continue;
      for (const a of row.querySelectorAll('a[href]')) {
        if (nameKey(a.getAttribute('href')) === '/' + key && !buttons[i].contains(a)) return buttons[i];
      }
    }
    return null;
  }

  // プロフィールの操作行: アイコンだけのボタン（もっと見る・メッセージ・通知）の後ろの、
  // 文字のボタンが Follow 系
  function findXwebProfileFollow(row) {
    const kids = [...row.children].filter((el) => el.tagName === 'BUTTON' && !el.querySelector('svg'));
    return kids.length ? kids[kids.length - 1] : null;
  }

  // row の直下に screenName のコンテナを1つだけ置き、before の直前に並べる。
  // before が null なら行の先頭、atEnd なら行の末尾。X の要素は動かさない（React の差分が壊れる）
  function placeXwebContainer(row, before, screenName, kind, atEnd) {
    let container = null;
    row.querySelectorAll(':scope > .twblock-btn-container').forEach((el) => {
      if (!container && nameKey(el.getAttribute('data-screen-name')) === nameKey(screenName)) container = el;
      else el.remove();
    });
    if (!container) {
      container = createButtons(screenName);
      if (!container) return;
      container.classList.add(kind);
    }
    if (atEnd) {
      if (container !== row.lastElementChild) row.appendChild(container);
    } else {
      const anchor = before || row.firstElementChild;
      if (container !== anchor && container.nextElementSibling !== anchor) row.insertBefore(container, anchor);
    }
    syncContainer(container, screenName);
    return container;
  }

  // スマホ幅では操作行（flex-wrap）に入りきらず、Follow だけが次の行へ落ちる。
  // そのときはこちらを丸ごと行の下に回し、X の並びは1行のまま残す。
  // 入るかどうかは行の幅が変わったときだけ測る
  const watchedProfileRows = new WeakSet();
  function fitProfileRow(row, container) {
    const cs = getComputedStyle(row);
    const gap = parseFloat(cs.columnGap) || 0;
    let total = 0;
    let n = 0;
    for (const el of row.children) {
      if (getComputedStyle(el).position === 'absolute') continue;
      if (el === container) {
        const btns = [...el.children];
        btns.forEach((b) => { total += b.getBoundingClientRect().width; });
        total += (parseFloat(getComputedStyle(el).columnGap) || 0) * Math.max(btns.length - 1, 0);
      } else {
        total += el.getBoundingClientRect().width;
      }
      n++;
    }
    total += gap * Math.max(n - 1, 0);
    container.classList.toggle('twblock-xweb-below', total > row.clientWidth + 0.5);
  }
  function watchProfileRow(row, container) {
    fitProfileRow(row, container);
    if (watchedProfileRows.has(row) || typeof ResizeObserver !== 'function') return;
    watchedProfileRows.add(row);
    new ResizeObserver(() => {
      const c = row.querySelector(':scope > .twblock-btn-container.twblock-xweb-profile');
      if (c) fitProfileRow(row, c);
    }).observe(row);
  }

  function processXwebUserCells() {
    document.querySelectorAll('[data-href]').forEach((entry) => {
      if (!isXwebEntry(entry) && entry.getAttribute('role') !== 'link') return;
      const m = (entry.getAttribute('data-href') || '').match(USER_PATH_RE);
      if (!m || entry.querySelector('article')) return;
      const screenName = m[1];
      if (isMe(screenName)) return;
      // 通知の「〇〇さんがフォローしました」なども /<名前> を持つが Follow ボタンが無い
      const follow = findXwebFollowButton(entry, screenName) || findXwebCellAction(entry, screenName);
      if (!follow || !follow.parentElement) return;
      const slot = xwebButtonSlot(follow);
      placeXwebContainer(slot.parentElement, slot, screenName, 'twblock-xweb-user');
    });
  }

  // 2026-12: アバター（/<名前>/photo へのリンク）の隣が [もっと見る][通知] のアイコン列。
  // Follow とメッセージは下の別の行に幅いっぱいで並ぶ。classic の [⋯][通知][こちら][Follow] と
  // 同じ順になるよう、アイコン列の末尾に置く
  function placeXwebProfileIcons(screenName) {
    const key = nameKey(screenName);
    for (const link of document.querySelectorAll('a[href$="/photo"]')) {
      const m = (link.getAttribute('href') || '').match(/^\/([A-Za-z0-9_]{1,15})\/photo$/);
      if (!m || nameKey(m[1]) !== key || link.closest('[data-href], [data-side]')) continue;
      const row = link.nextElementSibling;
      if (!row || !row.querySelector('button[aria-haspopup="menu"]')) continue;
      // 2026-10 の形はここに Follow まで並ぶ。そちらは processXwebProfileHeader の続きで扱う
      if (findXwebFollowButton(row, screenName) || findXwebProfileFollow(row)) return false;
      placeXwebContainer(row, null, screenName, 'twblock-xweb-profile', true);
      return true;
    }
    return false;
  }

  // 操作行: [もっと見る][メッセージ][通知][Follow]。classic と同じく Follow の直前に置く
  function processXwebProfileHeader() {
    const screenName = getProfileScreenName();
    if (!screenName || isMe(screenName)) return;
    if (placeXwebProfileIcons(screenName)) return;
    for (const icon of document.querySelectorAll('button[aria-haspopup="menu"] svg[data-icon="icon-more-dots-hor"]')) {
      const more = icon.closest('button');
      if (more.closest('[data-timeline-entry], [data-navigation-stop], [data-side], .twblock-btn-container')) continue;
      const row = more.parentElement;
      let follow = findXwebFollowButton(row, screenName);
      if (!follow || follow.parentElement !== row) follow = findXwebProfileFollow(row);
      if (!follow) continue;
      const container = placeXwebContainer(row, follow, screenName, 'twblock-xweb-profile');
      if (container) watchProfileRow(row, container);
      return;
    }
  }

  // ホバーカードは body 直下のポップアップ（data-side を持つ）。先頭の行が
  // [アバター][メッセージ・Follow の塊] なので、塊の先頭に置く
  function processXwebHoverCards() {
    document.querySelectorAll('[data-side][data-open]').forEach((popup) => {
      let avatar = null;
      for (const a of popup.querySelectorAll('a[href]')) {
        if (USER_PATH_RE.test(a.getAttribute('href')) && a.querySelector('img')) { avatar = a; break; }
      }
      if (!avatar || !avatar.parentElement) return;
      const screenName = avatar.getAttribute('href').match(USER_PATH_RE)[1];
      if (isMe(screenName)) return;
      let group = null;
      for (const el of avatar.parentElement.children) {
        if (el !== avatar && !el.classList.contains('twblock-btn-container') && el.querySelector('button')) { group = el; break; }
      }
      if (!group) {
        placeXwebHoverInFollowGroup(popup, screenName);
        return;
      }
      const first = group.firstElementChild && group.firstElementChild.classList.contains('twblock-btn-container')
        ? group.firstElementChild.nextElementSibling
        : group.firstElementChild;
      placeXwebContainer(group, first, screenName, 'twblock-xweb-hover');
    });
  }

  // 2026-12: アバターは包みの中で、[メッセージ][Follow] の塊はその隣。classic と同じく
  // Follow の側（塊の先頭）に置く。カードの幅は w-[324px] で決まっていて、そのままだと
  // Follow の文言が「Foll…」に潰れるので、足りない分だけカードを広げる
  function placeXwebHoverInFollowGroup(popup, screenName) {
    const follow = findXwebFollowButton(popup, screenName);
    if (!follow) return;
    const group = xwebButtonSlot(follow).parentElement;
    const row = group.parentElement;
    if (!row) return;
    const head = group.firstElementChild;
    const container = placeXwebContainer(group,
      head && head.classList.contains('twblock-btn-container') ? head.nextElementSibling : head,
      screenName, 'twblock-xweb-hover');
    if (container) fitXwebHoverCard(popup, row, group, container);
  }

  // こちらを外したときの行の空き（X 本来の余白）を測り、こちらの幅に足りない分だけ
  // カードを広げる。Follow の文言（言語・フォロー状態）で空きが変わるので毎回測る。
  // 外して測って戻すのは同じタスクの中なので、画面には出ない
  function fitXwebHoverCard(popup, row, group, container) {
    let card = null;
    for (let el = row; el && el !== popup.parentElement; el = el.parentElement) {
      if (/(^|\s)w-\[\d+px\]/.test(el.className || '')) { card = el; break; }
    }
    if (!card) return;
    const now = card.offsetWidth;
    const base = card.dataset.twblockBaseWidth ? parseFloat(card.dataset.twblockBaseWidth) : now;
    card.dataset.twblockBaseWidth = String(base);
    const rowGap = parseFloat(getComputedStyle(row).columnGap) || 0;
    const groupGap = parseFloat(getComputedStyle(group).columnGap) || 0;
    container.style.display = 'none';
    let used = 0;
    let n = 0;
    for (const el of row.children) {
      used += el.offsetWidth;
      n++;
    }
    const free = row.clientWidth - used - rowGap * Math.max(n - 1, 0);
    container.style.display = '';
    const need = container.offsetWidth + groupGap;
    // 今の幅で測った空きから、すでに広げた分を引いたものが X 本来の空き
    // offsetWidth は整数に丸められるので、足りないときは 1px 余分に取る
    const deficit = need - (free - (now - base));
    const target = Math.ceil(base + (deficit > 0 ? deficit + 1 : 0));
    if (Math.abs(target - now) >= 1) card.style.width = target + 'px';
  }

  // ---- ボタン挿入: 全Followボタン共通処理 ----
  function processFollowButtons() {
    const followBtns = document.querySelectorAll(
      '[data-testid$="-follow"], [data-testid$="-unfollow"], [data-testid$="-unblock"]'
    );

    followBtns.forEach((btn) => {
      // data-testid は "<ユーザーID>-follow" 形式。値ごと印にしておくと、
      // X が同じDOMノードを別ユーザーに使い回したときに作り直せる
      const stamp = btn.getAttribute('data-testid') || '1';

      // 狭い画面では X がヘッダーに Follow ボタンを足し、そのとき caret/grok を
      // 1段内側の行に包み直す。先に入れたボタンは外側の行（align-items:start,
      // 高さ40px）に取り残されて 6px 浮くので、置き場所と並び順をここで保つ。
      // X は後からこの行を作り直して並べ替えるので、印が付いていても毎回見る
      const ownerTweet = btn.closest('article[data-testid="tweet"]');
      if (ownerTweet) {
        const isNew = btn.getAttribute(PROCESSED) !== stamp;
        btn.setAttribute(PROCESSED, stamp);
        fixHeaderPlacement(ownerTweet, btn, isNew);
        return;
      }

      if (btn.getAttribute(PROCESSED) === stamp) return;

      const hoverCard = btn.closest('[data-testid="HoverCard"]');
      const userCell = btn.closest('[data-testid="UserCell"]');
      const listItem = btn.closest('[role="listitem"]');
      const placement = btn.closest('[data-testid="placementTracking"]');
      // 一覧の行を「プロフィールのFollowボタン」と誤認すると、
      // 行のユーザーではなくプロフィール主に対してブロックが飛ぶ。
      // UserCell がまだ付いていない瞬間があっても取り違えないよう、条件を厚くする。
      const isProfile = Boolean(
        placement && !userCell && !hoverCard && !listItem && getProfileScreenName()
      );

      let screenName;
      if (isProfile) {
        screenName = getProfileScreenName();
      } else {
        const container = userCell || hoverCard || listItem || btn.parentElement;
        screenName = extractScreenName(container);
      }
      if (!screenName) {
        // 描画途中で名前が取れないことがあるので数回は再試行し、それ以上は打ち切る
        if (!countRetry(btn)) btn.setAttribute(PROCESSED, stamp);
        return;
      }
      btn.setAttribute(PROCESSED, stamp);
      if (isMe(screenName)) {
        btn.removeAttribute(RETRY_ATTR);
        return;
      }

      let targetRow = null;
      let startNode = isProfile ? placement.parentElement : btn.parentElement;
      for (let i = 0; i < 4; i++) {
        if (!startNode) break;
        const cs = getComputedStyle(startNode);
        if (cs.display === 'flex' && cs.flexDirection === 'row') {
          targetRow = startNode;
          break;
        }
        startNode = startNode.parentElement;
      }
      if (!targetRow) {
        // 後から flex 行になることがあるので数回は待つが、無限には試さない
        if (!countRetry(btn)) return;
        btn.removeAttribute(PROCESSED);
        return;
      }

      // 挿入位置の基準になる targetRow の直接の子を求める
      let followChild = null;
      for (const child of targetRow.children) {
        if (child.contains(btn)) { followChild = child; break; }
      }
      if (!followChild) {
        if (!countRetry(btn)) return;
        btn.removeAttribute(PROCESSED);
        return;
      }
      // ここまで来たら行は確定した。次に作り直されたときのために数え直す
      btn.removeAttribute(RETRY_ATTR);

      // 重複防止: この「単位」の中のコンテナは1つに畳む。
      // X は再レンダリングでFollowボタンのネスト段数を変えることがあり、
      // 行単位のガードでは前回挿入分を見落として二重になる（Issue #14）。
      const scope = isProfile ? document : (userCell || hoverCard || listItem || targetRow);
      const selector = isProfile
        ? '.twblock-btn-container.twblock-profile'
        : '.twblock-btn-container';
      let reuse = null;
      scope.querySelectorAll(selector).forEach((existing) => {
        if (!reuse && nameKey(existing.getAttribute('data-screen-name')) === nameKey(screenName)) {
          reuse = existing;
        } else {
          existing.remove();
        }
      });

      let buttons = reuse;
      if (!buttons) {
        buttons = createButtons(screenName);
        if (!buttons) return;
      }
      buttons.classList.remove('twblock-profile', 'twblock-sidebar', 'twblock-hovercard');
      buttons.classList.add(isProfile ? 'twblock-profile' : 'twblock-sidebar');
      if (hoverCard) buttons.classList.add('twblock-hovercard');

      // React管理下のFollowボタンは動かさない（reparentするとReactのDOM差分が壊れる）
      if (buttons.parentElement !== targetRow || buttons.nextElementSibling !== followChild) {
        targetRow.insertBefore(buttons, followChild);
      }
      syncContainer(buttons, screenName);
    });
  }

  // ---- ボタン挿入: 検索候補(typeahead)のユーザー ----
  function processTypeahead() {
    const items = document.querySelectorAll(
      '[data-testid="typeaheadRecentSearchesItem"]:not([' + PROCESSED + ']), [data-testid="typeaheadResult"]:not([' + PROCESSED + '])'
    );

    items.forEach((item) => {
      // ユーザー項目のみ（検索クエリは除外）。描画途中もあるので数回は再試行する
      if (!item.querySelector('img')) {
        if (!countRetry(item)) item.setAttribute(PROCESSED, '1');
        return;
      }

      const screenName = extractScreenName(item);
      if (!screenName) {
        if (!countRetry(item)) item.setAttribute(PROCESSED, '1');
        return;
      }
      item.removeAttribute(RETRY_ATTR);
      item.setAttribute(PROCESSED, '1');
      if (isMe(screenName)) return;

      // item > div > div(flex/row) > div(textArea) > div(flex/row): [名前] [Xボタン]
      const container = item.children[0]?.children[0];
      if (!container) return;
      const textArea = container.children[1];
      if (!textArea) return;
      const row = textArea.children[0];
      if (!row || row.querySelector('.twblock-btn-container')) return;

      const buttons = createButtons(screenName);
      if (!buttons) return;
      buttons.classList.add('twblock-typeahead');

      // Xボタン(最後の子)の前に挿入 — insertBefore の基準は直接の子でなければならない
      let anchorChild = null;
      const xBtn = row.querySelector('button');
      if (xBtn) {
        for (const child of row.children) {
          if (child === xBtn || child.contains(xBtn)) { anchorChild = child; break; }
        }
      }
      if (anchorChild) {
        row.insertBefore(buttons, anchorChild);
      } else {
        row.appendChild(buttons);
      }
      syncContainer(buttons, screenName);
    });
  }

  // ---- 設定変更・状態変更時の作り直し ----
  function rescanAll() {
    document.querySelectorAll('.twblock-btn-container').forEach((el) => el.remove());
    // 通知バーは畳みと無関係なので巻き添えにしない（再読み込み導線が消えてしまう）
    document.querySelectorAll('.twblock-hidden-bar:not(.twblock-notice-bar)')
      .forEach((bar) => closeStateBar(bar));
    document.querySelectorAll('[' + PROCESSED + ']').forEach((el) => el.removeAttribute(PROCESSED));
    document.querySelectorAll('[' + RETRY_ATTR + ']').forEach((el) => el.removeAttribute(RETRY_ATTR));
    processAll();
  }

  // ---- メイン処理 ----
  function processAll() {
    lastPassAt = now();
    try { processTweets(); } catch (err) { console.warn('[twblock] processTweets', err); }
    try { processFollowButtons(); } catch (err) { console.warn('[twblock] processFollowButtons', err); }
    try { processTypeahead(); } catch (err) { console.warn('[twblock] processTypeahead', err); }
    try { processXweb(); } catch (err) { console.warn('[twblock] processXweb', err); }
    try { processXwebUserCells(); } catch (err) { console.warn('[twblock] processXwebUserCells', err); }
    try { processXwebProfileHeader(); } catch (err) { console.warn('[twblock] processXwebProfileHeader', err); }
    try { processXwebHoverCards(); } catch (err) { console.warn('[twblock] processXwebHoverCards', err); }
    try { captureXwebMenuIcons(); } catch (err) { console.warn('[twblock] captureXwebMenuIcons', err); }
    // 描画途中で取れなかった要素は、次の変化を待たずに自分で拾い直す。
    // （以前は X が出し続ける無関係な変化がフォールバックを兼ねていた）
    if (document.querySelector('[' + RETRY_ATTR + ']')) schedulePass(RETRY_PASS_DELAY);
  }

  // ---- 変化の取捨とパスの間引き ----
  // X はいいね数のアニメーション（span[app-text-transition-container]）だけで
  // 1秒に200回近く childList を動かす。全部に反応すると processAll が毎フレーム走り、
  // その仕事がキー入力と同じフレームに乗る。実測: 何もしていない画面で 44回/秒。
  // 仕事があるのは「data-testid を持つ要素が増えた」ときだけなので、そこで切る。
  // x-web は data-testid を持たないので、投稿の入れ物（data-timeline-entry / data-navigation-stop）も見る
  function isRelevant(records) {
    for (let i = 0; i < records.length; i++) {
      const added = records[i].addedNodes;
      for (let j = 0; j < added.length; j++) {
        const node = added[j];
        if (node.nodeType !== 1) continue;
        // x-web: data-side はホバーカード、data-slot は Follow などのボタン（押すと作り直される）
        if (node.hasAttribute('data-testid') || node.hasAttribute('data-timeline-entry') ||
            node.hasAttribute('data-navigation-stop') ||
            node.hasAttribute('data-side') || node.getAttribute('data-slot') === 'xds-button') return true;
        if (node.firstElementChild && node.querySelector('[data-testid], [data-timeline-entry], [data-navigation-stop], [data-side], [data-slot="xds-button"]')) return true;
      }
    }
    return false;
  }

  const MIN_PASS_INTERVAL = 100;
  const RETRY_PASS_DELAY = 250;
  const now = () => (window.performance && performance.now ? performance.now() : Date.now());
  let rafScheduled = false;
  let trailingTimer = null;
  let lastPassAt = 0;

  function schedulePass(minDelay) {
    if (rafScheduled || trailingTimer) return;
    const wait = Math.max(MIN_PASS_INTERVAL - (now() - lastPassAt), minDelay || 0);
    if (wait <= 0) {
      // 直前に走っていなければ次の描画フレームで即処理（ツイートと同フレームにボタン表示）
      rafScheduled = true;
      requestAnimationFrame(() => {
        rafScheduled = false;
        processAll();
      });
      return;
    }
    trailingTimer = setTimeout(() => {
      trailingTimer = null;
      processAll();
    }, wait);
  }

  const observer = new MutationObserver((records) => {
    if (!isRelevant(records)) return;
    schedulePass(0);
  });

  let lastUrl = location.href;
  function checkUrlChange() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      // 別のページへ移ったら、前のプロフィールで出した通知バーは持ち越さない
      document.querySelectorAll('.twblock-notice-bar').forEach((el) => {
        if (el.getAttribute('data-twblock-path') !== location.pathname) el.remove();
      });
      setTimeout(processAll, 500);
    }
    // アカウント切替で「自分」が変わったら覚え直す
    const navLink = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
    const href = navLink && navLink.getAttribute('href');
    if (href && myScreenName && href.replace('/', '') !== myScreenName) {
      myScreenName = null;
      rescanAll();
    }
    // ログイン/ログアウトでボタンの有無とバーの中身が変わる
    const authed = canAct();
    if (authed !== lastAuthed) {
      lastAuthed = authed;
      rescanAll();
    }
  }
  let lastAuthed = canAct();

  // ---- ストレージ変更のリアルタイム反映 ----
  store.onChanged((changes) => {
    if (changes.settings) {
      applySettings(changes.settings.newValue);
      // 言語が変わっていれば表を読み直してから作り直す
      applyLocale().then(() => rescanAll());
    }
    if (changes.icons) {
      const newIcons = changes.icons.newValue || {};
      if (newIcons.block) BLOCK_ICON = newIcons.block;
      if (newIcons.mute) MUTE_ICON = newIcons.mute;
      loadStoredIconSignatures(newIcons.signatures);
      iconsExtracted = Boolean(BLOCK_ICON && MUTE_ICON);
      replaceAllButtonIcons();
    }
    if (changes[STORAGE_KEY]) {
      // 初回読み込みの応答待ち中に来た変更は、読み込み結果に上書きされてしまう。
      // 読み込みが終わってから拾い直す
      if (!initialLoadDone) return;
      const next = changes[STORAGE_KEY].newValue || {};
      const snapshot = JSON.stringify(next);
      if (snapshot !== lastWrittenSnapshot) {
        lastWrittenSnapshot = snapshot;
        const merged = normalizeStateMap(next);
        // まだ書けていないローカル変更は他タブの内容より優先する。
        // ここで潰すと「ブロックした直後に投稿が戻る」ことになる
        for (const key of pendingSaveKeys) {
          const local = blockedUsers.get(key);
          if (local) merged[key] = local;
          else delete merged[key];
        }
        blockedUsers.clear();
        for (const [key, state] of Object.entries(merged)) blockedUsers.set(key, state);
        if (pendingSaveKeys.size) saveBlockedUsers();
        rescanAll();
      }
    }
  });

  // ---- 初期化 ----
  async function init() {
    injectCSS();
    loadIconDebugFlag();
    installIconDebugHooks();
    injectPageScript();
    await loadStoredIcons();
    await loadSettings();
    // 文言は設定を読んだ後に決める（Xの言語に合わせる設定があるため）
    await applyLocale();
    await loadStoredAccentColor();
    await loadBlockedUsers();
    setTimeout(processAll, 300);
    observer.observe(document.body, { childList: true, subtree: true });
    setInterval(checkUrlChange, 1000);
    observeLayers();

    // ストレージに未保存ならアクティブ取得（非表示で一瞬）
    if (!iconsExtracted) {
      setTimeout(extractIconsOnce, 2000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
