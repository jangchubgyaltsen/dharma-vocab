/* 佛法英文词汇背诵 —— 单页网页 App（无构建步骤）
 * 复习算法：ts-fsrs（FSRS），进度存在本机 localStorage，按学习者分开。
 */
(function () {
  'use strict';

  var F = window.FSRS;
  // 不用分钟级的学习步：本轮里没记住的靠「本轮再来」练熟，FSRS 只记每个词当天第一次的结果
  var scheduler = F.fsrs(F.generatorParameters({ request_retention: 0.9, maximum_interval: 3650, enable_fuzz: true, learning_steps: [], relearning_steps: [] }));
  var Rating = F.Rating;
  var GRADES = [Rating.Again, Rating.Good];
  var GRADE_LABELS = ['不记得', '记得'];
  var GROUP = 5;                   // 新词每组 5 个：先逐个认识，再打乱考
  var KEY = 'dv1:';
  var DAY_START_HOUR = 4;          // 早上 4 点换日，晚课后学的仍算当天
  var MATURE_DAYS = 21;            // 间隔满 21 天算「已熟」
  var PAGE = 60;
  var DEFAULTS = { newPerDay: 10, phrasePerDay: 2, quizEvery: 7, reviewLimit: 40, slowRate: 0.6 };

  var $main = document.getElementById('main');
  var $app = document.getElementById('app');

  /* ---------- 存储 ---------- */
  function load(k, d) {
    try { var v = localStorage.getItem(KEY + k); return v ? JSON.parse(v) : d; } catch (e) { return d; }
  }
  function save(k, v) {
    try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { toast('保存失败：手机存储空间可能不足'); }
  }
  var G = load('global', { installDismissed: false });
  // 每台手机只记一个人的进度；旧版按人分开存的，取当时选中的那个人
  function fixData(d) {
    d = d || {};
    d.cards = d.cards || {};
    d.days = d.days || {};
    d.quizzes = d.quizzes || [];
    d.pending = d.pending || [];  // 看过介绍、还没考的新词（中途退出时留着，下次先考）
    d.assumed = d.assumed || {};  // 按测试成绩判断已会的词：不进新词，小测里抽查（1 推断，2 测试里答对过）
    d.relearn = d.relearn || [];  // 抽查答错、从「已会」退回的词：新词里优先学
    d.lv = d.lv || {};            // 水平估计：items 作答记录 [难度, 对1/错0]；no 测试里答错过的词
    d.lv.items = d.lv.items || []; d.lv.no = d.lv.no || {};
    d.settings = Object.assign({}, DEFAULTS, d.settings || {});
    d.lastBackup = d.lastBackup || null;
    return d;
  }
  var U = load('me', null);
  if (!U) U = load('u:' + (G.user || 'w'), null);
  U = fixData(U);
  function saveUser() { save('me', U); }
  function saveGlobal() { save('global', G); }
  if (navigator.storage && navigator.storage.persist) { try { navigator.storage.persist(); } catch (e) {} }

  /* ---------- 日期 ---------- */
  function dayKey(d) {
    var x = new Date((d || new Date()).getTime() - DAY_START_HOUR * 3600e3);
    return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayEnd() {
    var n = new Date(), e = new Date(n.getFullYear(), n.getMonth(), n.getDate(), DAY_START_HOUR);
    if (e <= n) e = new Date(e.getTime() + 86400e3);
    return e;
  }
  function today() {
    var k = dayKey();
    if (!U.days[k]) U.days[k] = { n: 0, r: 0 };
    return U.days[k];
  }
  var CN = '〇一二三四五六七八九十';
  function cnNum(n) {
    if (n <= 10) return CN[n];
    if (n < 20) return '十' + CN[n - 10];
    return CN[Math.floor(n / 10)] + '十' + (n % 10 ? CN[n % 10] : '');
  }
  function cnCount(n) { return n === 2 ? '两' : cnNum(n); }
  function cnDate(d) { return cnNum(d.getMonth() + 1) + '月' + cnNum(d.getDate()) + '日'; }
  function fmtInterval(ms) {
    var m = Math.max(1, Math.round(ms / 60e3));
    if (m < 60) return cnCount(m) + '分钟后';
    var h = Math.round(m / 60);
    if (h < 24) return cnCount(h) + '小时后';
    var d = Math.round(h / 24);
    if (d === 1) return '明天';
    if (d < 31) return cnCount(d) + '天后';
    var mo = Math.round(d / 30);
    if (mo < 12) return cnCount(mo) + '个月后';
    var y = Math.round(d / 36.5) / 10;
    return (y % 1 ? y : cnCount(y)) + '年后';
  }

  /* ---------- 卡片 ---------- */
  function revive(c) {
    if (!c) return c;
    var x = Object.assign({}, c);
    x.due = new Date(c.due);
    if (c.last_review) x.last_review = new Date(c.last_review);
    return x;
  }
  function getCard(id) { var e = U.cards[id]; return e ? revive(e.c) : null; }
  function statusOf(id) {
    var e = U.cards[id];
    if (!e) return U.assumed[id] ? 'mature' : 'new';
    if (e.known) return 'mature';
    var c = e.c;
    if (c.state === 2 && c.scheduled_days >= MATURE_DAYS) return 'mature';
    return 'learning';
  }
  var STATUS_ZH = { 'new': '新', learning: '学习中', mature: '已熟' };

  /* ---------- 词表 ---------- */
  var WORDS = [], PHRASES = [], BY_ID = {}, DATA_INFO = {}, B_MID = 1;
  function loadWords() {
    return fetch('data/words.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      DATA_INFO = { version: j.version || '', updated: j.updated || '', note: j.note || '' };
      var all = (j.words || []).filter(function (w) { return w && w.id && w.zh && w.en; });
      all.sort(function (a, b) { return (a.rank || 9999) - (b.rank || 9999); });
      // 名词和禅修引导语分开：引导语单独按「每日引导语」数量安排，不进小测
      WORDS = all.filter(function (w) { return w.kind !== 'phrase'; });
      PHRASES = all.filter(function (w) { return w.kind === 'phrase'; });
      BY_ID = {};
      all.forEach(function (w) { BY_ID[w.id] = w; });
      return fetch('data/difficulty.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    }).then(function (d) {
      var B = (d && d.b) || {};
      // 没算过难度的新词：按词表位置估一个
      WORDS.forEach(function (w, i) { w.b = typeof B[w.id] === 'number' ? B[w.id] : 0.3 + 2 * i / Math.max(1, WORDS.length); });
      var bs = WORDS.map(function (w) { return w.b; }).sort(function (a, b) { return a - b; });
      B_MID = bs.length ? bs[bs.length >> 1] : 1;
    });
  }

  /* ---------- 今日安排 ---------- */
  function counts() {
    var now = new Date(), end = dayEnd(), t = today();
    var dueReview = 0, dueLearn = 0, learning = 0, seen = 0;
    Object.keys(U.cards).forEach(function (id) {
      if (!BY_ID[id]) return;
      if (BY_ID[id].kind !== 'phrase') seen++;
      var e = U.cards[id], c = e.c, due = new Date(c.due);
      var st = statusOf(id);
      if (st === 'learning') learning++;
      if (c.state === 1 || c.state === 3) { if (due <= end) dueLearn++; }
      else if (due <= end) dueReview++;
    });
    var reviewsLeft = Math.max(0, U.settings.reviewLimit - t.r);
    var backlog = dueReview > reviewsLeft;
    var nAssumed = 0;
    Object.keys(U.assumed).forEach(function (id) { if (BY_ID[id] && !U.cards[id]) nAssumed++; });
    var unseen = WORDS.length - seen - nAssumed;
    var pSeen = PHRASES.filter(function (w) { return U.cards[w.id]; }).length;
    var pend = (U.pending || []).filter(function (id) { return BY_ID[id] && !U.cards[id]; }).length;
    var newLeft = backlog ? pend : Math.max(0, Math.min(U.settings.newPerDay - t.n, unseen)) +
      Math.max(0, Math.min(U.settings.phrasePerDay - (t.p || 0), PHRASES.length - pSeen));
    return {
      newLeft: newLeft, learning: learning, due: Math.min(dueReview, reviewsLeft) + dueLearn,
      dueAll: dueReview + dueLearn, backlog: backlog, seen: seen, known: nAssumed, total: WORDS.length, now: now
    };
  }
  function buildQueue() {
    var end = dayEnd(), t = today();
    var learn = [], rev = [];
    Object.keys(U.cards).forEach(function (id) {
      if (!BY_ID[id]) return;
      var c = U.cards[id].c, due = new Date(c.due);
      if (due > end) return;
      if (c.state === 1 || c.state === 3) learn.push([id, due]); else rev.push([id, due]);
    });
    var byDue = function (a, b) { return a[1] - b[1]; };
    learn.sort(byDue); rev.sort(byDue);
    var reviewsLeft = Math.max(0, U.settings.reviewLimit - t.r);
    var backlog = rev.length > reviewsLeft;
    rev = rev.slice(0, reviewsLeft);
    var newIds = [];
    // 上次看过介绍但没考完的词：这次先考，记得就不再重看
    U.pending = U.pending.filter(function (id) { return BY_ID[id] && !U.cards[id]; });
    var pend = U.pending.slice();
    var pw = pend.filter(function (id) { return BY_ID[id].kind !== 'phrase'; }).length, pp = pend.length - pw;
    if (!backlog) {
      var want = Math.max(0, U.settings.newPerDay - t.n - pw);
      // 抽查答错退回的词先学，再按词表顺序；测出已会的跳过
      U.relearn = U.relearn.filter(function (id) { return BY_ID[id] && !U.cards[id] && !U.assumed[id]; });
      var order = U.relearn.map(function (id) { return BY_ID[id]; }).concat(WORDS);
      for (var i = 0; i < order.length && newIds.length < want; i++) {
        var nid = order[i].id;
        if (!U.cards[nid] && !U.assumed[nid] && pend.indexOf(nid) < 0 && newIds.indexOf(nid) < 0) newIds.push(nid);
      }
      var wantP = Math.max(0, U.settings.phrasePerDay - (t.p || 0) - pp), np = 0;
      for (var k = 0; k < PHRASES.length && np < wantP; k++) {
        if (!U.cards[PHRASES[k].id] && pend.indexOf(PHRASES[k].id) < 0) { newIds.push(PHRASES[k].id); np++; }
      }
    }
    // 先复习（到期的），再学新词：每组先逐个认识（i），整组看完后打乱顺序考（q）
    var q = shuffle(pend).map(function (id) { return { id: id, m: 'q' }; });
    q = q.concat(learn.concat(rev).map(function (x) { return { id: x[0], m: 't' }; }));
    for (var g = 0; g < newIds.length; g += GROUP) {
      var grp = newIds.slice(g, g + GROUP);
      grp.forEach(function (id) { q.push({ id: id, m: 'i' }); });
      shuffle(grp.slice()).forEach(function (id) { q.push({ id: id, m: 'q' }); });
    }
    return q;
  }

  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  /* ---------- 读音 ---------- */
  var voice = null;
  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    var vs = speechSynthesis.getVoices().filter(function (v) { return /^en[-_]US/i.test(v.lang); });
    var pref = ['Samantha', 'Ava', 'Allison', 'Susan', 'Alex', 'Google US English', 'Microsoft Aria', 'Microsoft Jenny'];
    voice = null;
    for (var i = 0; i < pref.length && !voice; i++) {
      for (var j = 0; j < vs.length; j++) if (vs[j].name.indexOf(pref[i]) >= 0) { voice = vs[j]; break; }
    }
    if (!voice) voice = vs.filter(function (v) { return /enhanced|premium/i.test(v.name); })[0] || vs[0] || null;
  }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  var curAudio = null;
  function stopAudio() {
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) {}
    if (curAudio) { try { curAudio.pause(); } catch (e) {} curAudio = null; }
  }
  function speak(text, rate) {
    stopAudio();
    if (!('speechSynthesis' in window)) { toast('这个浏览器不能朗读'); return; }
    var u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = rate || 0.9;
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  }
  function playWord(w, slow) {
    var rate = slow ? U.settings.slowRate : 0.9;
    if (w.audio) {
      stopAudio();
      var a = new Audio('audio/' + w.audio);
      a.playbackRate = slow ? Math.max(0.5, U.settings.slowRate + 0.1) : 1;
      if ('preservesPitch' in a) a.preservesPitch = true;
      curAudio = a;
      a.play().catch(function () { speak(w.en, rate); });
      return;
    }
    speak(w.en, rate);
  }
  /* ---------- 界面状态 ---------- */
  var S = {
    screen: 'home', queue: [], total: 0, done: 0, cur: null, hist: [], missed: [], played: '', seen: false,
    wordId: null, from: 'library', filter: 'all', q: '', shown: PAGE
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function sayHtml(say) {
    if (!say) return '';
    var parts = String(say).split('·');
    return parts.map(function (t, i) {
      var hi = /[A-Z]/.test(t) && t === t.toUpperCase();
      return '<span' + (hi ? ' class="hi"' : '') + '>' + esc(t) + '</span>' + (i < parts.length - 1 ? '<span class="dot">·</span>' : '');
    }).join('');
  }

  var toastTimer = null;
  function toast(msg) {
    var t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  function isStandalone() {
    return window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  }

  /* ---------- 渲染 ---------- */
  function navHtml() {
    var tabs = [['home', '学习'], ['library', '词库'], ['settings', '我的']];
    var cur = S.screen === 'word' ? 'library' : S.screen;
    return tabs.map(function (t) {
      return '<button data-act="tab" data-v="' + t[0] + '"' + (cur === t[0] ? ' aria-current="page"' : '') + '>' + t[1] + '</button>';
    }).join('');
  }
  function render() {
    var studying = /^(front|back|intro|done|quiz|quizDone)$/.test(S.screen);
    $app.classList.toggle('studying', studying);
    placeFab();
    document.getElementById('tabbar').innerHTML = navHtml();
    document.getElementById('topnav').innerHTML = navHtml() + '<span class="sp"></span><button class="who" data-act="tab" data-v="settings">' + esc(G.name || '') + '</button>';
    var h = '';
    switch (S.screen) {
      case 'front': case 'back': case 'intro': h = cardHtml(); break;
      case 'word': h = answerHtml(BY_ID[S.wordId]); break;
      case 'done': h = doneHtml(); break;
      case 'quiz': h = quizHtml(); break;
      case 'quizDone': h = quizDoneHtml(); break;
      case 'library': h = libraryHtml(); break;
      case 'settings': h = settingsHtml(); break;
      case 'error': h = errorHtml(); break;
      default: h = homeHtml();
    }
    $main.innerHTML = h;
    $main.classList.toggle('scrollable', S.screen === 'done' || S.screen === 'quizDone');
    $main.scrollTop = 0;
    fitCard();
  }

  function homeHtml() {
    var c = counts();
    var resumable = U.sess && U.sess.day === dayKey() && Date.now() - U.sess.t < RESUME_MS;
    var canStart = c.newLeft + c.due > 0 || resumable;
    var h = '<div class="page home">';
    h += '<div class="bar"><span>' + cnDate(new Date()) + '</span><button data-act="tab" data-v="settings">' + esc(G.name || '') + '</button></div>';
    h += '<div class="today">— 今日 —</div>';
    h += '<div class="stats"><div><b>' + c.newLeft + '</b><span>新词</span></div><div><b>' + c.learning + '</b><span>学习中</span></div><div><b class="accent">' + c.due + '</b><span>待复习</span></div></div>';
    var firstRun = c.total && !(U.quizzes && U.quizzes.length) && c.seen === 0 && !U.pending.length;
    var quizNow = !firstRun && c.total && c.seen > 0 && quizDue();
    if (firstRun || quizNow) h += '<button class="btn-main" data-act="' + (firstRun ? 'placeStart' : 'quizStart') + '">开始</button>';
    else h += '<button class="btn-main" data-act="start"' + (canStart ? '' : ' disabled') + '>' + (canStart ? (resumable ? '继续' : '开始') : '已毕') + '</button>';
    h += '<div class="total">已学 ' + c.seen + ' 词' + (c.known ? ' · 已会 ' + c.known : '') + ' · 共 ' + c.total.toLocaleString('en-US') + ' 词</div>';
    if (c.backlog) h += '<div class="note">复习积压，今天先不加新词</div>';
    else if (!canStart && c.total) h += '<div class="note">今天的功课做完了</div>';
    if (c.total) {
      var first = !(U.quizzes && U.quizzes.length);
      if (firstRun) h += '<button class="quizlink" data-act="start">跳过测试</button>';
      else if (quizNow) h += '<button class="quizlink" data-act="start">跳过测试</button>';
    }
    h += '<div class="spacer"></div>';
    if (!isStandalone() && !G.installDismissed) {
      h += '<div class="rowline"><span>点 Safari 下方「分享」→「添加到主屏幕」</span><button data-act="dismissInstall">知道了</button></div>';
    }
    var days = U.lastBackup ? Math.floor((Date.now() - U.lastBackup) / 86400e3) : null;
    if (c.seen > 0 && (days === null || days >= 7)) {
      h += '<div class="rowline muted"><span>' + (days === null ? '还没有备份过进度' : '上次备份：' + days + ' 天前') + '</span><button data-act="export">导出</button></div>';
    }
    return h + '</div>';
  }

  function studyTop() {
    // 进度按「词」算：每个新词要先看一次、再考一次，按卡片数算会显得翻倍
    var left = {}, all = {};
    (S.item ? [S.item] : []).concat(S.queue || []).forEach(function (x) { left[x.id] = 1; all[x.id] = 1; });
    Object.keys(S.words || {}).forEach(function (id) { all[id] = 1; });
    var nAll = Object.keys(all).length, nDone = nAll - Object.keys(left).length;
    var pct = S.total ? Math.min(100, (S.done + (S.screen === 'back' ? 1 : 0.5)) / S.total * 100) : 0;
    return '<div class="progress"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
      '<div class="studybar"><button data-act="end">结束</button><span>' + nDone + ' / ' + nAll + '</span>' +
      '<button data-act="undo"' + (S.hist.length ? '' : ' disabled') + '>撤销</button></div>';
  }

  var BOOK = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 6.5C10.2 5.2 7.4 4.6 4 4.8v13c3.4-.2 6.2.4 8 1.7 1.8-1.3 4.6-1.9 8-1.7v-13c-3.4-.2-6.2.4-8 1.7zM12 6.5v13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  var SPK = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3.5 9.2v5.6h3.8L12 18.6V5.4L7.3 9.2z" fill="currentColor"/><path d="M15.2 9a4.2 4.2 0 0 1 0 6M17.8 6.4a8 8 0 0 1 0 11.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  var GLOBE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3.4 12h17.2M12 3.4c2.4 2.3 3.6 5.2 3.6 8.6s-1.2 6.3-3.6 8.6c-2.4-2.3-3.6-5.2-3.6-8.6S9.6 5.7 12 3.4z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
  // 英文词：点一下复制（选字已关掉）；地球：用 Google 搜这个词。
  // 添加到主屏幕后打开时，外部链接在 App 里弹出内置浏览器，看完点「完成」回来，不切到 Safari。
  function searchUrl(w) { return 'https://www.google.com/search?q=' + encodeURIComponent(w.kind === 'phrase' ? w.en : '"' + w.en + '" Buddhism'); }
  function enHtml(w) {
    return '<div class="enrow"><button class="word-en" data-act="copy" aria-label="复制 ' + esc(w.en) + '">' + esc(w.en) + '</button>' +
      '<a class="ico web" href="' + esc(searchUrl(w)) + '" target="_blank" rel="noopener" aria-label="用 Google 搜索">' + GLOBE + '</a></div>';
  }
  function copyText(t) {
    var ok = function () { toast('已复制 ' + t); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(ok, function () { fallbackCopy(t) ? ok() : toast('复制失败'); });
    } else if (fallbackCopy(t)) ok(); else toast('复制失败');
  }
  function fallbackCopy(t) {
    var a = document.createElement('textarea');
    a.value = t; a.setAttribute('readonly', ''); a.style.cssText = 'position:fixed;top:0;left:0;opacity:0;-webkit-user-select:text;user-select:text';
    document.body.appendChild(a); a.select(); a.setSelectionRange(0, t.length);
    var r = false; try { r = document.execCommand('copy'); } catch (e) {}
    a.remove(); return r;
  }
  function pronHtml(w) {
    var h = '';
    var bN = '<button class="ico' + (S.played === 'n' ? ' on' : '') + '" data-act="play" aria-label="朗读">' + SPK + '</button>';
    var bS = '<button class="ico' + (S.played === 's' ? ' on' : '') + '" data-act="slow" aria-label="慢读">' + SPK + '<span>慢</span></button>';
    h += '<div class="say">';
    if (w.say) h += '<span class="v">' + sayHtml(w.say) + '</span>' + bN;
    if (w.ipa) h += '<span class="v ipa">' + esc(w.ipa) + '</span>' + bS;
    if (!w.say && !w.ipa) h += '<span></span><span></span><span>' + bN + bS + '</span>';
    else if (!w.say || !w.ipa) h += '<span></span><span></span>' + (w.say ? bS : bN);
    h += '</div>';
    return h;
  }
  function srcHtml(w) {
    return w.kind === 'phrase' && w.src ? '<div class="psrc">' + esc(w.src) + '</div><button class="ctxbtn" data-act="ctx" aria-label="看上下文">' + BOOK + '</button>' : '';
  }
  function tipHtml(w) {
    var norm = function (x) { return String(x).toLowerCase().replace(/^(the|a|an)\s+/, '').trim(); };
    var alts = (w.alt || []).filter(function (a, k, arr) {
      return norm(a) !== norm(w.en) && arr.findIndex(function (b) { return norm(b) === norm(a); }) === k;
    });
    var tip = w.tip || (alts.length ? '≈ ' + alts.join(' / ') : '');
    return tip ? '<div class="tip">' + esc(tip) + '</div>' : '';
  }
  function exHtml(w) {
    var h = '';
    if (w.ex || w.exzh) {
      h += '<div class="rule"></div><div class="ex">' + (w.ex ? '<div class="e">' + esc(w.ex) + '</div>' : '') + (w.exzh ? '<div class="z">' + esc(w.exzh) + '</div>' : '') + '</div>';
      h += '<div class="exbar">' + (w.ex ? '<button data-act="playEx" aria-label="听例句">' + SPK + '</button>' : '') + (w.src && w.src.indexOf('堪布') >= 0 ? '<button data-act="ctx" aria-label="看上下文">' + BOOK + '</button>' : '') + '</div>' +
        (w.src ? '<div class="exsrc">' + esc(w.src) + '</div>' : '');
    }
    return h;
  }
  function boHtml(w) {
    var h = '';
    if (w.bo || w.skt) h += '<div class="bo">' + (w.bo ? '<span class="t" lang="bo">' + esc(w.bo) + '</span>' : '') + (w.bo && w.skt ? '　' : '') + (w.skt ? '<i>' + esc(w.skt) + '</i>' : '') + '</div>';
    return h;
  }
  // 词库里的词条页
  function answerHtml(w) {
    if (!w) return homeHtml();
    var h = '<div class="stack"><div class="page answer word' + (w.kind === 'phrase' ? ' phr' : '') + '" id="answer">';
    h += '<button class="back" data-act="tab" data-v="' + (S.from || 'library') + '">返回' + (S.from === 'library' ? '词库' : '') + '</button>';
    h += '<div class="cols"><div class="col"><div class="zh">' + esc(w.zh) + '</div>' + enHtml(w) + pronHtml(w) + tipHtml(w) + srcHtml(w);
    h += '</div><div class="col col2">' + (w.note ? '<div class="gloss2">' + esc(w.note) + '</div>' : '') + exHtml(w) + boHtml(w);
    h += '</div></div><div class="spacer" style="min-height:24px"></div></div></div>';
    return h;
  }
  // 学习卡片：正面中文，点一下翻面；翻面后左右滑或点按钮
  function cardHtml() {
    var w = BY_ID[S.cur];
    if (!w) return homeHtml();
    var intro = S.screen === 'intro', flipped = intro || S.screen === 'back';
    var h = '<div class="stack fill">' + studyTop();
    h += '<div class="page deckpage' + (flipped ? ' flipped' : '') + (flipped || S.seen ? ' seen' : '') + (intro ? ' intro' : '') + '">';
    h += '<div class="deck"><div class="card enter' + (w.kind === 'phrase' ? ' phr' : '') + '" id="card"><div class="inner">';
    if (!intro) {
      h += '<div class="face f"><div class="zh">' + esc(w.zh) + '</div>' + (w.note ? '<div class="gloss">' + esc(w.note) + '</div>' : '') +
        '</div>';
    }
    h += '<div class="face b"><div class="scroll"><div class="body">';
    h += '<div class="zh">' + esc(w.zh) + '</div>' + enHtml(w) + pronHtml(w) + tipHtml(w) + srcHtml(w);
    if (intro && w.note) h += '<div class="gloss2">' + esc(w.note) + '</div>';
    h += exHtml(w) + boHtml(w) + '</div></div></div>';
    h += '</div><div class="stamp yes">记得</div><div class="stamp no">不记得</div></div></div>';
    h += '<div class="actions">';
    if (intro) {
      h += '<button class="btn-main" data-act="gotit">记住了</button><button class="skip" data-act="known">早就会了</button>';
    } else {
      var drill = S.item && S.item.drill, now = new Date(), card = getCard(S.cur) || F.createEmptyCard(now);
      var prev = drill ? null : scheduler.repeat(card, now);
      h += '<button class="btn-main flipbtn" data-act="flip">翻开</button>';
      h += '<div class="rates">' + GRADES.map(function (g, i) {
        var sub = drill || !i ? '' : fmtInterval(new Date(prev[g].card.due) - now);
        return '<button data-act="rate" data-v="' + i + '"><b>' + (i ? '' : '← ') + GRADE_LABELS[i] + (i ? ' →' : '') + '</b><small>' + sub + '</small></button>';
      }).join('') + '</div>';
    }
    h += '</div></div></div>';
    return h;
  }

  function doneHtml() {
    var h = '<div class="page done"><h1>今日已毕</h1><div class="sub">复习 ' + Object.keys(S.words || {}).length + ' 词</div>';
    if (S.missed.length) {
      h += '<div class="lab">没记住 ' + S.missed.length + '</div><div class="list">';
      S.missed.forEach(function (id) {
        var w = BY_ID[id]; if (!w) return;
        h += '<div class="li' + (w.kind === 'phrase' ? ' ph' : '') + '"><button class="main-hit" data-act="open" data-v="' + esc(id) + '" data-from="done"><span class="z">' + esc(w.zh) + '</span><span class="en-col"><b>' + esc(w.en) + '</b></span></button><button class="read" data-act="read" data-v="' + esc(id) + '" aria-label="朗读">' + SPK + '</button></div>';
      });
      h += '</div>';
    }
    return h + '<div class="spacer" style="min-height:40px"></div><button class="btn-main" data-act="tab" data-v="home">回首页</button></div>';
  }

  function libraryList() {
    var q = S.q.trim().toLowerCase();
    return (S.filter === 'phrase' ? PHRASES : WORDS).filter(function (w) {
      if (S.filter !== 'all' && S.filter !== 'phrase' && statusOf(w.id) !== S.filter) return false;
      if (!q) return true;
      return (w.zh + ' ' + w.en + ' ' + (w.alt || []).join(' ') + ' ' + (w.skt || '')).toLowerCase().indexOf(q) >= 0;
    });
  }
  function libraryHtml() {
    var h = '<div class="page listpage"><div class="title">词库</div>';
    h += '<label class="search"><input id="q" type="search" placeholder="搜索" aria-label="搜索词库" value="' + esc(S.q) + '" autocomplete="off"></label>';
    h += '<div class="filters">' + [['all', '全部'], ['new', '新'], ['learning', '学习中'], ['mature', '已熟'], ['phrase', '引导语']].map(function (f) {
      return '<button data-act="filter" data-v="' + f[0] + '" aria-pressed="' + (S.filter === f[0]) + '">' + f[1] + '</button>';
    }).join('') + '</div>';
    h += '<div id="libList">' + libraryRows() + '</div>';
    return h + '</div>';
  }
  function libraryRows() {
    var list = libraryList();
    var unit = S.filter === 'phrase' ? ' 句' : ' 词';
    var h = '<div class="count">' + list.length + unit + '</div><div class="list">';
    list.slice(0, S.shown).forEach(function (w) {
      var st = statusOf(w.id);
      h += '<div class="li' + (w.kind === 'phrase' ? ' ph' : '') + '"><button class="main-hit" data-act="open" data-v="' + esc(w.id) + '" data-from="library">' +
        '<span class="sdot ' + st + '" role="img" aria-label="' + STATUS_ZH[st] + '"></span>' +
        '<span class="z">' + esc(w.zh) + '</span><span class="en-col"><b>' + esc(w.en) + '</b>' + (w.say ? '<small>' + esc(w.say) + '</small>' : '') + '</span></button>' +
        '<button class="read" data-act="read" data-v="' + esc(w.id) + '" aria-label="朗读">' + SPK + '</button></div>';
    });
    h += '</div>';
    if (list.length > S.shown) h += '<button class="more" data-act="more">显示更多（还有 ' + (list.length - S.shown) + unit + '）</button>';
    return h;
  }

  function stepper(key, val, label, disp) {
    return '<div class="set"><span>' + label + '</span><span class="stepper">' +
      '<button data-act="step" data-k="' + key + '" data-d="-1" aria-label="减少">−</button>' +
      '<span class="val">' + disp + '</span>' +
      '<button data-act="step" data-k="' + key + '" data-d="1" aria-label="增加">+</button></span></div>';
  }
  function settingsHtml() {
    var s = U.settings;
    var h = '<div class="page listpage"><div class="title">我的</div>';
    h += '<button class="set" data-act="rename"><span>名字</span><span class="val zhv">' + esc(G.name || '') + '</span></button>';
    h += '<div class="sec">学习</div>';
    h += '<button class="set" data-act="quizStart"><span>做一次小测</span><span class="val zhv muted">' + (U.quizzes.length ? '上次 ' + U.quizzes[U.quizzes.length - 1].ok + '/' + U.quizzes[U.quizzes.length - 1].n : '') + '</span></button>';
    h += '<button class="set" data-act="placeStart"><span>测水平</span><span class="val zhv muted">' + (nAssumed() ? '已会 ' + nAssumed() : '') + '</span></button>';
    h += goalsHtml();
    h += stepper('slowRate', s.slowRate, '慢读语速', s.slowRate.toFixed(1) + '×');
    h += '<div class="sec">备份</div>';
    h += '<button class="set" data-act="export"><span>导出进度</span><span class="val zhv muted">' + (U.lastBackup ? cnDate(new Date(U.lastBackup)) : '') + '</span></button>';
    h += '<button class="set" data-act="import"><span>从备份恢复</span><span></span></button>';
    h += '<button class="set danger" data-act="reset"><span>重置进度</span><span></span></button>';
    h += '<div class="small">进度只存在这台手机的浏览器里。换手机、清浏览器数据前，请先导出。添加到主屏幕后打开，数据不会被系统自动清掉。</div>';
    h += '<div class="sec">词表</div>';
    h += '<div class="small">共 ' + WORDS.length + ' 词' + (DATA_INFO.version ? ' · 版本 ' + esc(DATA_INFO.version) : '') + (DATA_INFO.updated ? ' · ' + esc(DATA_INFO.updated) : '') + '。' + (DATA_INFO.note ? esc(DATA_INFO.note) : '') + '</div>';
    h += '<div class="small">复习安排用 FSRS 算法（ts-fsrs）。</div>';
    return h + '</div>';
  }
  function errorHtml() {
    return '<div class="page listpage"><div class="title">打不开词表</div><div class="small" style="text-align:center">请检查网络后重试。</div><button class="more" data-act="reload">重试</button></div>';
  }

  /* ---------- 学习流程 ---------- */
  // 中途退出：3 小时内回来就从原处接着学；超过 3 小时（或过了一天）就重排，先考上次看过的新词
  var RESUME_MS = 3 * 3600e3;
  function saveSess() {
    if (!S.item) { U.sess = null; return; }
    U.sess = { t: Date.now(), day: dayKey(), queue: [S.item].concat(S.queue), total: S.total, done: S.done, missed: S.missed.slice(), words: Object.assign({}, S.words) };
  }
  function startSession() {
    var ss = U.sess;
    U.sess = null;
    if (ss && ss.day === dayKey() && Date.now() - ss.t < RESUME_MS) {
      var rq = ss.queue.filter(function (x) { return BY_ID[x.id] && !(x.m === 'i' && U.cards[x.id]); });
      if (rq.length) {
        S.queue = rq; S.total = ss.total; S.done = ss.done; S.hist = []; S.missed = ss.missed || []; S.words = ss.words || {};
        next(); return;
      }
    }
    var q = buildQueue();
    if (!q.length) { toast('今天没有要学的'); return; }
    S.queue = q; S.total = q.length; S.done = 0; S.hist = []; S.missed = []; S.words = {};
    next();
  }
  function next() {
    S.played = '';
    if (!S.queue.length) { S.screen = 'done'; S.cur = null; S.item = null; U.sess = null; saveUser(); render(); return; }
    S.item = S.queue.shift();
    saveSess(); saveUser();
    S.cur = S.item.id;
    S.seen = false;
    S.screen = S.item.m === 'i' ? 'intro' : 'front';
    render();
  }
  function snapshot() {
    var t = today();
    return {
      id: S.cur, item: S.item, prev: U.cards[S.cur] ? JSON.parse(JSON.stringify(U.cards[S.cur])) : null,
      day: { n: t.n, r: t.r, p: t.p || 0 }, queue: S.queue.map(function (x) { return Object.assign({}, x); }), total: S.total, done: S.done, missed: S.missed.slice(), words: Object.assign({}, S.words)
    };
  }
  function rate(i) {
    var it = S.item, id = it.id, now = new Date(), t = today();
    var snap = snapshot();
    if (!it.drill) {
      // 每个词每轮只把第一次的结果交给 FSRS
      var existing = getCard(id);
      var res = scheduler.next(existing || F.createEmptyCard(now), now, GRADES[i]);
      U.cards[id] = { c: res.card };
      if (existing) t.r++; else if (BY_ID[id] && BY_ID[id].kind === 'phrase') t.p = (t.p || 0) + 1; else t.n++;
    }
    if (i === 0) {
      if (S.missed.indexOf(id) < 0) S.missed.push(id);
      // 没记住：隔几张再考，直到这轮记得为止
      S.queue.splice(Math.min(3, S.queue.length), 0, { id: id, m: it.m === 'i' ? 'q' : it.m, drill: true });
      S.total++;
    }
    S.hist.push(snap);
    S.done++;
    S.words[id] = 1;
    unpend(id);
    saveUser();
    next();
  }
  function unpend(id) { var k = U.pending.indexOf(id); if (k >= 0) U.pending.splice(k, 1); }
  function gotIt() {
    S.hist.push(snapshot());
    if (S.item && S.item.m === 'i' && U.pending.indexOf(S.cur) < 0) { U.pending.push(S.cur); saveUser(); }
    S.done++;
    next();
  }
  function markKnown() {
    var id = S.cur, now = new Date();
    var snap = snapshot();
    var res = scheduler.next(F.createEmptyCard(now), now, Rating.Easy);
    U.cards[id] = { c: res.card, known: true };
    unpend(id);
    var before = S.queue.length;
    S.queue = S.queue.filter(function (x) { return x.id !== id; });
    S.total -= before - S.queue.length;
    S.hist.push(snap);
    S.done++;
    S.words[id] = 1;
    saveUser();
    next();
  }
  function undo() {
    var s = S.hist.pop();
    if (!s) return;
    if (s.prev) U.cards[s.id] = s.prev; else delete U.cards[s.id];
    var t = today(); t.n = s.day.n; t.r = s.day.r; t.p = s.day.p;
    S.queue = s.queue; S.total = s.total; S.done = s.done; S.missed = s.missed; S.words = s.words;
    S.cur = s.id; S.item = s.item; S.screen = s.item.m === 'i' ? 'intro' : 'back'; S.seen = true; S.played = '';
    saveUser();
    render();
  }

  /* ---------- 名字、重置 ---------- */
  (function () {
    var b = document.createElement('button');
    b.className = 'fab'; b.setAttribute('data-act', 'feedback'); b.setAttribute('aria-label', '反馈、改进建议');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4.5 5.5h15v10h-8l-4.5 3.5v-3.5h-2.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8.5 9.5h7M8.5 12h4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    document.body.appendChild(b);
    // 可以拖：按住拖到别处，松手贴到最近的左边或右边；位置记住（平时和学习时各记一个）
    var d = null, dragged = false, M = 8;
    b.addEventListener('pointerdown', function (e) {
      if (e.button > 0) return;
      var r = b.getBoundingClientRect();
      d = { x: e.clientX, y: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, moving: false, id: e.pointerId };
    });
    window.addEventListener('pointermove', function (e) {
      if (!d || e.pointerId !== d.id) return;
      if (!d.moving) {
        if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 8) return;
        d.moving = true; b.classList.add('dragging');
        try { b.setPointerCapture(e.pointerId); } catch (x) {}
      }
      var w = b.offsetWidth, h = b.offsetHeight;
      b.style.right = 'auto'; b.style.bottom = 'auto';
      b.style.left = Math.min(innerWidth - w - M, Math.max(M, e.clientX - d.ox)) + 'px';
      b.style.top = Math.min(innerHeight - h - M, Math.max(M, e.clientY - d.oy)) + 'px';
    });
    function up(e) {
      if (!d || e.pointerId !== d.id) return;
      var was = d.moving; d = null;
      if (!was) return;
      dragged = true; b.classList.remove('dragging');
      var r = b.getBoundingClientRect();
      var mode = $app.classList.contains('studying') ? 's' : 'n';
      G.fabPos = G.fabPos || {};
      G.fabPos[mode] = { side: r.left + r.width / 2 < innerWidth / 2 ? 'l' : 'r', y: r.top / innerHeight };
      saveGlobal(); placeFab();
    }
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    // 拖完松手不算点击
    b.addEventListener('click', function (e) { if (dragged) { dragged = false; e.stopPropagation(); e.preventDefault(); } }, true);
  })();
  function placeFab() {
    var b = document.querySelector('.fab'); if (!b) return;
    var mode = $app.classList.contains('studying') ? 's' : 'n';
    var p = G.fabPos && G.fabPos[mode];
    if (!p) { b.style.left = b.style.top = b.style.right = b.style.bottom = ''; return; }
    var w = b.offsetWidth || 42, h = b.offsetHeight || 42, M = 8;
    b.style.right = 'auto'; b.style.bottom = 'auto';
    b.style.left = (p.side === 'l' ? M : innerWidth - w - M) + 'px';
    b.style.top = Math.min(innerHeight - h - M, Math.max(M, p.y * innerHeight)) + 'px';
  }
  window.addEventListener('resize', placeFab);
  /* ---------- 更新说明：每次上线在最前面加一条（n 加一），更新后第一次打开弹一次 ---------- */
  var NEWS = [
    { n: 4, d: '12月26日', items: [
      ['✓', '没网、信号差也能打开']
    ] },
    { n: 3, d: '12月17日', items: [
      ['≈', '打字题：同义说法也算对'],
      ['⌂', '测完页面能往下滑回首页']
    ] },
    { n: 2, d: '12月15日', items: [
      ['≈', '小测：同义词四选一']
    ] },
    { n: 1, d: '12月12日', items: [
      ['◎', '测水平：已会的词自动跳过'],
      ['✕', '测完：答错的词排在最上面'],
      ['↺', '重置进度：重新测水平'],
      ['✦', '更新后弹这张卡片']
    ] }
  ];
  function showNews() {
    var latest = NEWS[0].n;
    if (G.newsSeen == null) {
      // 老用户（已经起过名字）第一次看到这个功能：给他看最新一条；新用户不弹
      G.newsSeen = G.name ? latest - 1 : latest; saveGlobal();
    }
    var fresh = NEWS.filter(function (x) { return x.n > G.newsSeen; });
    if (!fresh.length || document.querySelector('.modal')) return;
    var items = [];
    fresh.forEach(function (x) { items = items.concat(x.items); });
    var m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = '<div class="sheet news"><div class="mt">更新</div><div class="nd">' + esc(fresh[0].d) + '</div><ul>' +
      items.slice(0, 8).map(function (it) { return '<li><i>' + esc(it[0]) + '\uFE0E</i><span>' + esc(it[1]) + '</span></li>'; }).join('') +
      '</ul><button class="btn-main" type="button" data-act="newsOk">好</button></div>';
    document.body.appendChild(m);
  }

  function askName() {
    var m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = '<form class="sheet" data-form="name"><div class="mt">你的名字</div>' +
      '<input id="nameInput" maxlength="12" autocomplete="off" placeholder="显示在右上角" value="' + esc(G.name || '') + '">' +
      '<button class="btn-main" type="submit">好</button></form>';
    document.body.appendChild(m);
    setTimeout(function () { var i = document.getElementById('nameInput'); if (i) i.focus(); }, 50);
  }
  function saveName() {
    var i = document.getElementById('nameInput');
    var v = i ? i.value.trim() : '';
    if (!v) { if (i) i.focus(); return; }
    G.name = v; saveGlobal();
    var m = document.querySelector('.modal'); if (m) m.remove();
    render();
  }
  document.addEventListener('submit', function (e) {
    if (e.target.getAttribute('data-form') === 'name') { e.preventDefault(); saveName(); }
    if (e.target.getAttribute('data-form') === 'feedback') { e.preventDefault(); sendFeedback(); }
  });
  /* ---------- 反馈：发到 Google 表单（回复存进表单主人的 Google 表格） ---------- */
  var FEEDBACK = {
    url: 'https://docs.google.com/forms/d/e/1FAIpQLSe-PSccIchL9GX2n2uyeKmPs8lKXyb4vUkB23KzoYUxklcr3A/formResponse',
    text: 'entry.319823495',   // 反馈内容
    info: 'entry.1199262923'   // 附带信息：名字、页面、当前词、版本
  };
  var APP_VER = 'dv-v9';
  function feedbackInfo() {
    var w = curWord();
    var dev = /iPhone|iPad|Android|Mac|Windows/.exec(navigator.userAgent);
    return ['名字：' + (G.name || ''), '页面：' + S.screen, w ? '词：' + w.id + ' ' + w.zh + ' / ' + w.en : '',
      '词表 ' + (DATA_INFO.version || '') + ' · ' + APP_VER, dev ? dev[0] : '', isStandalone() ? '主屏幕' : '浏览器',
      new Date().toLocaleString('zh-CN')].filter(Boolean).join(' | ');
  }
  function askFeedback() {
    if (document.querySelector('.modal')) return;
    var w = curWord();
    var m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = '<form class="sheet" data-form="feedback"><div class="mt">反馈 · 改进建议</div>' +
      '<textarea id="fbText" rows="5" maxlength="2000" placeholder="哪里不好用、哪个词或读音不对、想加什么……"></textarea>' +
      '<button class="btn-main" type="submit">发送</button><button class="skip" type="button" data-act="closeModal">取消</button></form>';
    document.body.appendChild(m);
    setTimeout(function () { var t = document.getElementById('fbText'); if (t) t.focus(); }, 50);
  }
  function sendFeedback() {
    var t = document.getElementById('fbText');
    var v = t ? t.value.trim() : '';
    if (!v) { if (t) t.focus(); return; }
    var q = G.fbQueue || [];
    q.push({ text: v, info: feedbackInfo() });
    G.fbQueue = q; saveGlobal();
    closeModal();
    flushFeedback(true);
  }
  // 先存在本机，发出去了才删；没网时留着，下次打开或联网后再发
  var flushing = false;
  function flushFeedback(fromUser) {
    var q = G.fbQueue || [];
    if (!q.length || flushing) return;
    flushing = true;
    var it = q[0];
    var body = new URLSearchParams();
    body.append(FEEDBACK.text, it.text); body.append(FEEDBACK.info, it.info);
    fetch(FEEDBACK.url, { method: 'POST', mode: 'no-cors', body: body }).then(function () {
      G.fbQueue = (G.fbQueue || []).slice(1); saveGlobal();
      flushing = false;
      if (fromUser) toast('已发送，谢谢！');
      if (G.fbQueue.length) flushFeedback(false);
    }, function () {
      flushing = false;
      if (fromUser) toast('现在没有网络，已存下，联网后自动发送');
    });
  }
  window.addEventListener('online', function () { flushFeedback(false); });
  function closeModal() { var m = document.querySelector('.modal'); if (m) m.remove(); }

  function resetProgress() {
    if (!window.confirm('清除全部学习进度，从头开始？\n清除后不能恢复，除非你之前导出过备份。')) return;
    U.cards = {}; U.days = {}; U.assumed = {}; U.relearn = []; U.lv = { items: [], no: {} }; U.quizzes = []; U.pending = []; U.sess = null;
    saveUser();
    toast('进度已清除');
    S.screen = 'home'; render();
  }

  /* ---------- 每周小测 ---------- */
  var QUIZ_N = 20, QUIZ_DAYS = 7;
  var QZ = null;
  function normAns(s) {
    s = String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    s = s.replace(/[’'`]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    s = s.replace(/^(the|a|an|to) /, '');
    return s.replace(/(es|s)$/, '');
  }
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    var p = [], i, j;
    for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) {
      var q = [i];
      for (j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = q;
    }
    return p[b.length];
  }
  function checkAns(w, given) {
    var g = normAns(given);
    if (!g) return { ok: false };
    var all = [w.en].concat(w.alt || []);
    for (var k = 0; k < all.length; k++) if (normAns(all[k]) === g) return { ok: true, exact: k === 0 };
    // 拼写差一点：主词和所有同义说法都算
    for (k = 0; k < all.length; k++) {
      var t = normAns(all[k]), lim = t.length >= 10 ? 2 : (t.length >= 5 ? 1 : 0);
      if (lim && lev(g, t) <= lim) return { ok: true, near: true, exact: k === 0 };
    }
    return { ok: false };
  }
  function blankEx(w) {
    if (!w.ex) return null;
    var cands = [w.en].concat(w.alt || []);
    for (var k = 0; k < cands.length; k++) {
      var e = cands[k].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      var re = new RegExp('(^|[^A-Za-z])(' + e + ')(s|es)?(?![A-Za-z])', 'i');
      if (re.test(w.ex)) return w.ex.replace(re, function (m, a) { return a + '＿＿＿＿'; });
    }
    return null;
  }
  function weightedPick(list, n, wf) {
    var pool = list.map(function (x) { return { x: x, k: Math.pow(Math.random(), 1 / Math.max(0.01, wf(x))) }; });
    pool.sort(function (a, b) { return b.k - a.k; });
    return pool.slice(0, n).map(function (p) { return p.x; });
  }
  function firstStudyTime() {
    var t = 0;
    Object.keys(U.cards).forEach(function (id) {
      var c = U.cards[id].c, r = c && (c.last_review || c.due);
      var v = r ? new Date(r).getTime() : 0;
      if (v && (!t || v < t)) t = v;
    });
    return t;
  }
  function quizDue() {
    var last = (U.quizzes || [])[U.quizzes ? U.quizzes.length - 1 : 0];
    var every = U.settings.quizEvery;
    if (!every) return false;
    // 没做过小测（跳过了入门测试）：从第一次学习那天开始算
    var from = last ? last.t : firstStudyTime();
    return from ? Date.now() - from >= every * 86400e3 : false;
  }
  /* ---------- 水平估计（Rasch 模型 / 一参数 IRT） ----------
   * 每个词有难度 b（data/difficulty.json：英文越少见、词越多越难）。学习者水平 θ，答对几率 = 1/(1+e^-(θ-b))。
   * 入门测试按当前估计出题（自适应），测完把「答对几率很高」的没学过的词标为已会、跳过不学；
   * 这些词之后在小测里抽查，答错就退回待学，水平估计也随之调整。 */
  function sig(x) { return 1 / (1 + Math.exp(-x)); }
  function estLevel() {
    var items = U.lv.items.slice(-60), lp = [], gs = [], i, k, mx = -1e9;
    for (i = 0; i <= 160; i++) {
      var g = -4 + i * 0.0625, v = -(g - B_MID) * (g - B_MID) / (2 * 1.5 * 1.5);
      for (k = 0; k < items.length; k++) { var p = sig(g - items[k][0]); v += Math.log(items[k][1] ? p : 1 - p); }
      gs.push(g); lp.push(v); if (v > mx) mx = v;
    }
    var sw = 0, sm = 0, ss = 0;
    for (i = 0; i < gs.length; i++) { var w = Math.exp(lp[i] - mx); sw += w; sm += w * gs[i]; }
    var th = sm / sw;
    for (i = 0; i < gs.length; i++) ss += Math.exp(lp[i] - mx) * (gs[i] - th) * (gs[i] - th);
    return { th: th, sd: Math.sqrt(ss / sw) };
  }
  function nAssumed() { return Object.keys(U.assumed).filter(function (id) { return BY_ID[id] && !U.cards[id]; }).length; }
  function applyLevel() {
    if (!U.lv.items.length) return;
    var L = estLevel();
    WORDS.forEach(function (w) {
      if (U.cards[w.id]) return;
      var p = sig(L.th - L.sd - w.b);  // 保守：用水平估计的下限
      if (!U.assumed[w.id] && p >= 0.8 && !U.lv.no[w.id] && U.relearn.indexOf(w.id) < 0) U.assumed[w.id] = 1;
      else if (U.assumed[w.id] === 1 && p < 0.6) delete U.assumed[w.id];
    });
    U.lv.th = L.th; U.lv.sd = L.sd;
  }
  function untested(extra) {
    return WORDS.filter(function (w) { return !U.cards[w.id] && !U.assumed[w.id] && !U.lv.no[w.id] && !(extra && extra[w.id]); });
  }
  function nearLevel(list, n) {
    var t = (U.lv.items.length ? estLevel().th : B_MID - 0.5) - 0.3;
    var c = list.slice().sort(function (a, b) { return Math.abs(a.b - t) - Math.abs(b.b - t); });
    return shuffle(c.slice(0, Math.max(n * 3, 8))).slice(0, n).map(function (w) { return w.id; });
  }
  var PLACE_MIN = 12, PLACE_MAX = 20;
  function nextPlaceItem() {
    var used = {}; QZ.items.forEach(function (it) { used[it.id] = 1; });
    var id = nearLevel(untested(used), 1)[0];
    return id ? { id: id, type: 'type', unseen: true } : null;
  }
  // 同义词：别名里真正不同的说法（去掉只差大小写、the、单复数、拼写的）
  function synAlts(w) {
    var seen = {}; seen[normAns(w.en)] = 1;
    return (w.alt || []).filter(function (a) {
      var k = normAns(a);
      if (!k || seen[k] || /[()]/.test(a)) return false;
      for (var s0 in seen) if (lev(s0, k) <= 1 || subToks(s0, k)) return false;
      seen[k] = 1; return true;
    });
  }
  // 一个说法的词是另一个的子集（refuge ⊂ taking refuge、dedicate ≈ dedication）就不算同义词
  function stemToks(s) { return s.split(' ').map(function (t) { return t.replace(/(ing|ion|ed|e|s)$/, ''); }).filter(function (t) { return t && !/^(of|the|a|an|to|for|in)$/.test(t); }); }
  function subToks(a, b) {
    var x = stemToks(a), y = stemToks(b);
    function inn(p, q) { return p.every(function (t) { return q.indexOf(t) >= 0; }); }
    return inn(x, y) || inn(y, x);
  }
  function buildQuiz() {
    var learned = Object.keys(U.cards).filter(function (id) { return BY_ID[id] && BY_ID[id].kind !== 'phrase' && !U.cards[id].known; });
    var nL = Math.min(learned.length, QUIZ_N - 6);
    var pickL = weightedPick(learned, nL, function (id) {
      var c = U.cards[id].c;
      return 1 + (c.lapses || 0) * 2 + (c.stability < 7 ? 2 : 0) + (c.difficulty || 5) / 5;
    });
    // 抽查「已会」的词（推断出来的优先），其余用没学过的词接着测水平
    var known = Object.keys(U.assumed).filter(function (id) { return BY_ID[id] && !U.cards[id]; });
    var pickC = weightedPick(known, Math.min(known.length, 3), function (id) { return U.assumed[id] === 1 ? 3 : 1; });
    var pickU = nearLevel(untested(), QUIZ_N - pickL.length - pickC.length);
    var items = pickL.map(function (id, k) {
      var w = BY_ID[id], t = ['type', 'listen', 'cloze', 'syn'][k % 4];
      if (t === 'syn' && !synAlts(w).length) t = 'type';
      if (t === 'cloze' && !blankEx(w)) t = 'type';
      if (t === 'listen' && w.tts === false && !w.audio) t = 'type';
      return { id: id, type: t, unseen: false };
    }).concat(pickC.map(function (id) { return { id: id, type: 'type', check: true }; }))
      .concat(pickU.map(function (id) { return { id: id, type: 'type', unseen: true }; }));
    items = shuffle(items);
    items.forEach(function (it) {
      if (it.type === 'syn') {
        var sw = BY_ID[it.id], alts = synAlts(sw), mine = {};
        it.ans = alts[Math.floor(Math.random() * alts.length)];
        [sw.en].concat(sw.alt || []).forEach(function (a) { mine[normAns(a)] = 1; });
        var pool = [], used = {};
        shuffle(WORDS.filter(function (x) { return x.id !== sw.id && x.zh !== sw.zh && x.kind !== 'phrase'; })).some(function (x) {
          var xs = [x.en].concat(x.alt || []);
          if (xs.some(function (a) { return mine[normAns(a)]; })) return false;
          var c = Math.random() < 0.5 && synAlts(x).length ? synAlts(x)[0] : x.en, k = normAns(c);
          if (used[k]) return false;
          used[k] = 1; pool.push(c); return pool.length >= 3;
        });
        it.opts = shuffle([it.ans].concat(pool));
        return;
      }
      if (it.type !== 'listen') return;
      var w = BY_ID[it.id], others = shuffle(WORDS.filter(function (x) { return x.id !== it.id && x.zh !== w.zh && x.en.toLowerCase() !== w.en.toLowerCase(); })).slice(0, 3);
      it.opts = shuffle([w].concat(others)).map(function (x) { return x.id; });
    });
    return items;
  }
  function startQuiz(place) {
    if (!WORDS.length) { toast('词表还没加载好'); return; }
    QZ = { items: [], i: 0, res: [], place: !!place, k0: nAssumed() };
    var first = place ? nextPlaceItem() : null;
    QZ.items = place ? (first ? [first] : []) : buildQuiz();
    if (!QZ.items.length) { toast('没有可以测的词了'); QZ = null; return; }
    S.screen = 'quiz'; render(); autoPlayQuiz();
  }
  function autoPlayQuiz() {
    var it = QZ && QZ.items[QZ.i];
    if (it && it.type === 'listen' && !QZ.shown) setTimeout(function () { playWord(BY_ID[it.id], false); }, 250);
    var inp = document.getElementById('qzIn'); if (inp) setTimeout(function () { inp.focus(); }, 80);
  }
  function quizHtml() {
    var it = QZ.items[QZ.i], w = BY_ID[it.id], n = QZ.place ? PLACE_MAX : QZ.items.length, r = QZ.shown;
    var h = '<div class="stack fill"><div class="progress"><i style="width:' + ((QZ.i + (r ? 1 : 0)) / n * 100).toFixed(1) + '%"></i></div>';
    h += '<div class="studybar"><button data-act="quizEnd">结束</button><span>' + (QZ.place ? '测水平 · ' + (QZ.i + 1) : '小测 · ' + (QZ.i + 1) + ' / ' + n) + '</span><span style="width:44px"></span></div>';
    h += '<div class="page quiz"><div class="qbox">';
    if (it.type === 'syn') {
      h += '<div class="qlab">≈</div><div class="qen">' + esc(w.en) + '</div><div class="qhint">' + esc(w.zh) + '</div>';
      h += '<div class="qopts syn">' + it.opts.map(function (o) {
        var cls = r ? (o === it.ans ? ' right' : (o === r.pick ? ' wrong' : '')) : '';
        return '<button class="qopt' + cls + '" data-act="quizPick" data-v="' + esc(o) + '"' + (r ? ' disabled' : '') + '>' + esc(o) + '</button>';
      }).join('') + '</div>';
    } else if (it.type === 'listen') {
      h += '<div class="qlab">听英文，选中文意思</div><button class="qplay" data-act="quizPlay" aria-label="再听一次">' + SPK + '</button>';
      h += '<div class="qopts">' + it.opts.map(function (oid) {
        var cls = r ? (oid === it.id ? ' right' : (oid === r.pick ? ' wrong' : '')) : '';
        return '<button class="qopt' + cls + '" data-act="quizPick" data-v="' + esc(oid) + '"' + (r ? ' disabled' : '') + '>' + esc(BY_ID[oid].zh) + '</button>';
      }).join('') + '</div>';
    } else {
      if (it.type === 'cloze') {
        h += '<div class="qlab">填出空着的英文词</div><div class="qex">' + esc(blankEx(w)) + '</div>' + (w.exzh ? '<div class="qexzh">' + esc(w.exzh) + '</div>' : '');
        h += '<div class="qhint">' + esc(w.zh) + '</div>';
      } else {
        h += '<div class="qlab">' + (it.unseen ? '没学过也没关系，会就写' : '写出英文') + '</div><div class="qzh">' + esc(w.zh) + '</div>' + (w.note ? '<div class="qnote">' + esc(w.note) + '</div>' : '');
      }
      h += '<form data-form="quiz" class="qform"><input id="qzIn" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="英文" value="' + esc(r ? r.given : '') + '"' + (r ? ' disabled' : '') + '>';
      if (!r) h += '<button class="btn-main" type="submit">确定</button><button class="skip" type="button" data-act="quizSkip">不会</button>';
      h += '</form>';
    }
    if (r) {
      h += '<div class="qres ' + (r.ok ? 'ok' : 'no') + '"><b>' + (r.ok ? (r.near ? '对了，拼写差一点' : '对了') : (r.skip ? '没关系' : '不对')) + '</b>';
      h += '<div class="qans">' + esc(w.zh) + ' · <span class="en">' + esc(w.en) + '</span> <button class="ico" data-act="quizPlay" aria-label="朗读">' + SPK + '</button></div>';
      if (w.say && it.type !== 'syn') h += '<div class="qsay">' + sayHtml(w.say) + '</div>';
      if (synAlts(w).length) h += '<div class="qsay en">≈ ' + synAlts(w).map(esc).join(' · ') + '</div>';
      if (r.ok && r.given && !r.exact) h += '<div class="qsay">✓ ' + esc(r.given) + '</div>';
      if (it.check && !r.ok) h += '<div class="qsay">放回待学</div>';
      h += '</div><button class="btn-main qnext" data-act="quizNext">' + (QZ.place || QZ.i + 1 < n ? '下一题' : '看结果') + '</button>';
    }
    return h + '</div></div></div>';
  }
  function quizAnswer(res) {
    var it = QZ.items[QZ.i], now = new Date();
    QZ.shown = res; QZ.res.push({ id: it.id, ok: res.ok, unseen: it.unseen, check: it.check });
    if (it.unseen || it.check) {
      // 没学过的词、已会的抽查：记下来估水平；答对标已会，答错以后不再推断它已会
      U.lv.items.push([Math.round(BY_ID[it.id].b * 100) / 100, res.ok ? 1 : 0]);
      if (res.ok) U.assumed[it.id] = 2;
      else {
        U.lv.no[it.id] = 1;
        if (U.assumed[it.id]) { delete U.assumed[it.id]; if (U.relearn.indexOf(it.id) < 0) U.relearn.push(it.id); }
      }
    } else if (!it.unseen && !res.ok && it.type !== 'syn' && U.cards[it.id]) {
      U.cards[it.id] = { c: scheduler.next(getCard(it.id), now, Rating.Again).card };
    }
    saveUser(); render();
    if (!res.ok && BY_ID[it.id].tts !== false) setTimeout(function () { playWord(BY_ID[it.id], false); }, 200);
  }
  function quizNext() {
    QZ.shown = null; QZ.i++;
    if (QZ.place && QZ.i >= QZ.items.length) {
      // 自适应：至少 12 题；水平估计够稳（标准差 < 0.5）或满 20 题就停
      var L = estLevel(), nx = QZ.i < PLACE_MAX && (QZ.i < PLACE_MIN || L.sd >= 0.5) ? nextPlaceItem() : null;
      if (nx) QZ.items.push(nx);
    }
    if (QZ.i >= QZ.items.length) { finishQuiz(); return; }
    render(); autoPlayQuiz();
  }
  function finishQuiz() {
    var r = QZ.res, ok = r.filter(function (x) { return x.ok; }).length;
    var L = r.filter(function (x) { return !x.unseen && !x.check; }), Un = r.filter(function (x) { return x.unseen; });
    applyLevel();
    var back = r.filter(function (x) { return x.check && !x.ok; }).length;
    U.quizzes = (U.quizzes || []).concat([{ t: Date.now(), ok: ok, n: r.length, place: QZ.place ? 1 : 0, k: nAssumed() - QZ.k0 + back, back: back,
      lOk: L.filter(function (x) { return x.ok; }).length, lN: L.length, uOk: Un.filter(function (x) { return x.ok; }).length, uN: Un.length }]);
    saveUser(); S.screen = 'quizDone'; render();
    if (U.quizzes.length === 1) askGoals();  // 第一次测完：选学习目标
  }
  // 整个词表一格一个词（按词表顺序）：深色已会、强调色在学、空心没学
  function wmapHtml() {
    return '<div class="wmap" aria-hidden="true">' + WORDS.map(function (w) {
      return '<i' + (U.cards[w.id] ? ' class="l"' : U.assumed[w.id] ? ' class="k"' : '') + '></i>';
    }).join('') + '</div><div class="wkey"><span><i class="k"></i>已会</span><span><i class="l"></i>在学</span><span><i></i>待学</span></div>';
  }
  function quizDoneHtml() {
    var q = U.quizzes[U.quizzes.length - 1], r = QZ ? QZ.res : [];
    var h = '<div class="page done"><h1>' + q.ok + ' / ' + q.n + '</h1>';
    if (q.lN) h += '<div class="sub">学过的词答对 ' + q.lOk + ' / ' + q.lN + '</div>';
    var miss = r.filter(function (x) { return !x.ok; });
    if (miss.length) {
      h += '<div class="lab">答错 ' + miss.length + '</div><div class="list">';
      miss.forEach(function (x) {
        var w = BY_ID[x.id];
        h += '<div class="li' + (w.kind === 'phrase' ? ' ph' : '') + '"><button class="main-hit" data-act="open" data-v="' + esc(x.id) + '" data-from="quizDone"><span class="z">' + esc(w.zh) + '</span><span class="en-col"><b>' + esc(w.en) + '</b></span></button><button class="read" data-act="read" data-v="' + esc(x.id) + '" aria-label="朗读">' + SPK + '</button></div>';
      });
      h += '</div>';
    }
    if (q.place || q.k || q.back) {
      h += '<div class="skipbig">' + (q.k > 0 ? '<div><b>' + q.k + '</b><span>已会 · 跳过</span></div>' : '') +
        (q.back ? '<div><b class="back">' + q.back + '</b><span>放回待学</span></div>' : '') + '</div>';
      h += wmapHtml();
    }
    var hist = U.quizzes.slice(-6);
    if (hist.length > 1) h += '<div class="lab">最近几次</div><div class="qhist">' + hist.map(function (x) { return '<span>' + cnDate(new Date(x.t)) + '<b>' + x.ok + '/' + x.n + '</b></span>'; }).join('') + '</div>';
    return h + '<div class="spacer" style="min-height:40px"></div><button class="btn-main" data-act="tab" data-v="home">回首页</button></div>';
  }
  document.addEventListener('submit', function (e) {
    if (e.target.getAttribute('data-form') !== 'quiz') return;
    e.preventDefault();
    var v = document.getElementById('qzIn').value;
    if (!v.trim()) return;
    var res = checkAns(BY_ID[QZ.items[QZ.i].id], v); res.given = v.trim();
    quizAnswer(res);
  });

  /* ---------- 备份 ---------- */
  function exportData() {
    var payload = { app: 'dharma-vocab', format: 2, exportedAt: new Date().toISOString(), name: G.name || '', data: U };
    var name = 'dharma-vocab-backup-' + dayKey() + '.json';
    var text = JSON.stringify(payload);
    var done = function () {
      U.lastBackup = Date.now(); saveUser();
      toast('已导出 ' + name);
      render();
    };
    try {
      var file = new File([text], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: name }).then(done).catch(function (e) { if (e && e.name !== 'AbortError') download(text, name, done); });
        return;
      }
    } catch (e) {}
    download(text, name, done);
  }
  function download(text, name, cb) {
    var url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    var a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    cb();
  }
  function importData(file) {
    var r = new FileReader();
    r.onload = function () {
      try {
        var j = JSON.parse(r.result);
        if (j.app !== 'dharma-vocab') throw new Error('bad');
        var d = j.data;
        if (!d && j.users) { var ks = Object.keys(j.users); d = j.users[G.user] || j.users[ks[0]]; }
        if (!d || !d.cards) throw new Error('bad');
        if (!window.confirm('用备份（' + (j.exportedAt || '').slice(0, 10) + '）覆盖这台手机上的进度？')) return;
        U = fixData(d); saveUser();
        toast('已恢复');
        S.screen = 'home'; render();
      } catch (e) { toast('不是这个 App 的备份文件'); }
    };
    r.readAsText(file);
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    var act = b.getAttribute('data-act'), v = b.getAttribute('data-v');
    switch (act) {
      case 'tab': stopAudio(); S.screen = v; S.shown = PAGE; render(); break;
      case 'start': startSession(); break;
      case 'flip': flip(); break;
      case 'known': markKnown(); break;
      case 'gotit': gotIt(); break;
      case 'rate': fly(Number(v)); break;
      case 'undo': undo(); break;
      case 'end': stopAudio(); S.screen = S.done ? 'done' : 'home'; render(); break;
      case 'play': S.played = 'n'; markPlayed(); playWord(curWord(), false); break;
      case 'slow': S.played = 's'; markPlayed(); playWord(curWord(), true); break;
      case 'ctx': openCtx(curWord()); break;
      case 'ctxClose': closeCtx(); break;
      case 'playEx': var w = curWord(); if (w && w.ex) speak(w.ex, 0.85); break;
      case 'read': if (BY_ID[v]) playWord(BY_ID[v], false); break;
      case 'open': S.wordId = v; S.from = b.getAttribute('data-from') || 'library'; S.screen = 'word'; S.played = ''; render(); break;
      case 'filter': S.filter = v; S.shown = PAGE; refreshLib(); markFilters(); break;
      case 'more': S.shown += PAGE; refreshLib(); break;
      case 'rename': askName(); break;
      case 'feedback': askFeedback(); break;
      case 'closeModal': closeModal(); break;
      case 'saveName': saveName(); break;
      case 'copy': var cw = curWord(); if (cw) copyText(cw.en); break;
      case 'reset': resetProgress(); break;
      case 'quizStart': startQuiz(false); break;
      case 'placeStart': startQuiz(true); break;
      case 'quizPlay': if (QZ) playWord(BY_ID[QZ.items[QZ.i].id], false); break;
      case 'quizPick': var qi = QZ.items[QZ.i]; quizAnswer({ ok: qi.type === 'syn' ? v === qi.ans : v === qi.id, pick: v }); break;
      case 'quizSkip': quizAnswer({ ok: false, skip: true, given: '' }); break;
      case 'quizNext': quizNext(); break;
      case 'newsOk': G.newsSeen = NEWS[0].n; saveGlobal(); closeModal(); break;
      case 'quizEnd': stopAudio(); if (QZ && QZ.res.length >= 5) finishQuiz(); else { S.screen = 'home'; render(); } break;
      case 'goalsOk': var gm = document.getElementById('goals'); if (gm) gm.remove(); break;
      case 'step': stepSetting(b.getAttribute('data-k'), Number(b.getAttribute('data-d'))); break;
      case 'export': exportData(); break;
      case 'import': document.getElementById('importFile').click(); break;
      case 'dismissInstall': G.installDismissed = true; saveGlobal(); render(); break;
      case 'reload': boot(); break;
    }
  });
  /* ---------- 书中上下文：例句前后各一段，中英对照，点开才下载 ---------- */
  var CTX = null;
  function loadCtx() {
    if (CTX) return Promise.resolve(CTX);
    return fetch('data/context.json').then(function (r) { return r.json(); }).then(function (j) { CTX = j; return j; });
  }
  function markSent(t, sent) {
    var h = esc(t);
    if (!sent) return h;
    var m = esc(sent.replace(/[。.！!？?]+$/, '')), i = h.toLowerCase().indexOf(m.toLowerCase());
    if (i < 0) return h;
    return h.slice(0, i) + '<mark>' + h.slice(i, i + m.length) + '</mark>' + h.slice(i + m.length);
  }
  function openCtx(w) {
    if (!w) return;
    var box = document.createElement('div');
    box.className = 'ctxview'; box.id = 'ctxview';
    box.innerHTML = '<div class="ctxhead"><span>书中上下文</span><button data-act="ctxClose">关闭</button></div><div class="ctxbody"><p class="ctxmsg">正在载入…</p></div>';
    document.body.appendChild(box);
    var body = box.querySelector('.ctxbody');
    loadCtx().then(function (c) {
      var x = c[w.id];
      if (!x) { body.innerHTML = '<p class="ctxmsg">这一句暂时没找到上下文。</p>'; return; }
      var en = w.kind === 'phrase' ? w.en : w.ex, zh = w.kind === 'phrase' ? w.zh : w.exzh, h = '';
      x.en.forEach(function (e, i) {
        var cur = i === x.k;
        h += '<div class="ctxpara' + (cur ? ' cur' : '') + '"><p class="cen">' + (cur ? markSent(e, en) : esc(e)) + '</p><p class="czh">' + (cur ? markSent(x.zh[i], zh) : esc(x.zh[i] || '')) + '</p></div>';
      });
      h += '<p class="ctxsrc">' + esc(w.src || '') + '</p>';
      body.innerHTML = h;
      var c0 = body.querySelector('.cur'); if (c0) c0.scrollIntoView({ block: 'center' });
    }).catch(function () { body.innerHTML = '<p class="ctxmsg">没有网络，暂时打不开。</p>'; });
  }
  function closeCtx() { var b = document.getElementById('ctxview'); if (b) b.remove(); }
  function curWord() { return BY_ID[S.screen === 'word' ? S.wordId : S.cur]; }
  function markPlayed() {
    var bs = document.querySelectorAll('.say .ico');
    if (bs[0]) bs[0].classList.toggle('on', S.played === 'n');
    if (bs[1]) bs[1].classList.toggle('on', S.played === 's');
  }
  function refreshLib() { var el = document.getElementById('libList'); if (el) el.innerHTML = libraryRows(); }
  function markFilters() {
    document.querySelectorAll('.filters button').forEach(function (x) { x.setAttribute('aria-pressed', String(x.getAttribute('data-v') === S.filter)); });
  }
  var STEPS = { newPerDay: [5, 50, 5], phrasePerDay: [0, 10, 1], reviewLimit: [10, 200, 10], slowRate: [0.4, 0.9, 0.1] };
  var QUIZ_EVERY = [7, 14, 30, 0];
  function quizEveryLabel(v) { return v === 7 ? '每周' : v === 14 ? '每两周' : v === 30 ? '每月' : '不测'; }
  function goalsHtml() {
    var s = U.settings;
    return stepper('newPerDay', s.newPerDay, '每日新词', s.newPerDay) +
      stepper('phrasePerDay', s.phrasePerDay, '每日禅修引导语', s.phrasePerDay ? s.phrasePerDay + ' 句' : '不学') +
      stepper('reviewLimit', s.reviewLimit, '每日复习上限', s.reviewLimit) +
      stepper('quizEvery', s.quizEvery, '小测', quizEveryLabel(s.quizEvery));
  }
  function askGoals() {
    var m = document.createElement('div');
    m.className = 'modal'; m.id = 'goals';
    m.innerHTML = '<div class="sheet goals"><div class="mt">学习目标</div><div id="goalsBody">' + goalsHtml() + '</div><button class="btn-main" data-act="goalsOk">好</button></div>';
    document.body.appendChild(m);
  }
  function stepSetting(k, d) {
    if (k === 'quizEvery') {
      var i = QUIZ_EVERY.indexOf(U.settings.quizEvery); if (i < 0) i = 0;
      U.settings.quizEvery = QUIZ_EVERY[Math.min(QUIZ_EVERY.length - 1, Math.max(0, i + d))];
      saveUser(); render(); var gb = document.getElementById('goalsBody'); if (gb) gb.innerHTML = goalsHtml(); return;
    }
    var r = STEPS[k]; if (!r) return;
    var v = Math.round((U.settings[k] + d * r[2]) * 10) / 10;
    U.settings[k] = Math.min(r[1], Math.max(r[0], v));
    saveUser(); render();
    var gb = document.getElementById('goalsBody'); if (gb) gb.innerHTML = goalsHtml();
  }
  document.addEventListener('input', function (e) {
    if (e.target.id === 'q') { S.q = e.target.value; S.shown = PAGE; refreshLib(); }
  });
  document.getElementById('importFile').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (f) importData(f);
    e.target.value = '';
  });

  /* ---------- 卡片：翻面与左右滑 ---------- */
  // 卡片不滚动：内容放不下就整体缩小
  function fitCard() {
    var sc = document.querySelector('.face.b .scroll'), b = sc && sc.querySelector('.body');
    if (!b) return;
    b.style.transform = '';
    var k = Math.min(1, sc.clientHeight / b.scrollHeight, sc.clientWidth / b.scrollWidth);
    if (k < 1) b.style.transform = 'scale(' + Math.max(0.5, k * 0.98).toFixed(3) + ')';
  }
  window.addEventListener('resize', fitCard);
  // 禁止双指缩放（iOS）
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  function flip() {
    if (S.screen !== 'front' && S.screen !== 'back') return;
    S.screen = S.screen === 'front' ? 'back' : 'front';
    S.seen = true;
    var pg = document.querySelector('.deckpage');
    if (pg) { pg.classList.toggle('flipped', S.screen === 'back'); pg.classList.add('seen'); }
  }
  var flying = false;
  function fly(i) {
    if (flying || !S.seen) return;
    var c = document.getElementById('card');
    if (!c || REDUCED) { rate(i); return; }
    flying = true;
    var dir = i ? 1 : -1;
    c.classList.remove('enter');
    c.style.transition = 'transform .28s ease-in, opacity .28s ease-in';
    c.style.transform = 'translateX(' + dir * 130 + '%) rotate(' + dir * 18 + 'deg)';
    c.style.opacity = '0';
    stamp(c, dir * 200);
    setTimeout(function () { flying = false; rate(i); }, 240);
  }
  function stamp(c, dx) {
    var y = c.querySelector('.stamp.yes'), n = c.querySelector('.stamp.no');
    if (y) y.style.opacity = Math.max(0, Math.min(1, dx / 90));
    if (n) n.style.opacity = Math.max(0, Math.min(1, -dx / 90));
  }
  var REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var drag = null;
  document.addEventListener('pointerdown', function (e) {
    var c = e.target.closest('#card');
    if (!c || flying || S.screen === 'intro' || e.button > 0) return;
    drag = { x: e.clientX, y: e.clientY, dx: 0, moved: false, c: c, onBtn: !!e.target.closest('button,a'), id: e.pointerId };
  });
  document.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) return;
      drag.moved = true;
      drag.c.classList.remove('enter');
      drag.c.style.transition = 'none';
    }
    // 没翻面前只能轻轻拖动，不能评分
    drag.dx = S.seen ? dx : dx * 0.2;
    drag.c.style.transform = 'translateX(' + drag.dx + 'px) rotate(' + drag.dx / 20 + 'deg)';
    if (S.seen) stamp(drag.c, drag.dx);
  });
  function endDrag(e, cancel) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag; drag = null;
    if (d.moved) {
      if (!cancel && S.seen && Math.abs(d.dx) > 90) { fly(d.dx > 0 ? 1 : 0); return; }
      d.c.style.transition = 'transform .2s ease-out';
      d.c.style.transform = '';
      stamp(d.c, 0);
    } else if (!cancel && !d.onBtn) {
      flip();
    }
  }
  document.addEventListener('pointerup', function (e) { endDrag(e, false); });
  document.addEventListener('pointercancel', function (e) { endDrag(e, true); });
  // 电脑上：空格翻面，← → 评分
  document.addEventListener('keydown', function (e) {
    if (e.target.closest && e.target.closest('input,textarea')) return;
    if (document.getElementById('ctxview')) { if (e.key === 'Escape') closeCtx(); return; }
    if (S.screen === 'front' || S.screen === 'back') {
      if (e.key === ' ') { e.preventDefault(); flip(); }
      else if (e.key === 'ArrowRight') fly(1);
      else if (e.key === 'ArrowLeft') fly(0);
    } else if (S.screen === 'intro' && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); gotIt(); }
  });

  // 回到前台时换日刷新首页
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && S.screen === 'home') render();
    if (document.visibilityState === 'hidden') stopAudio();
  });

  /* ---------- 启动 ---------- */
  function boot() {
    loadWords().then(function () { S.screen = 'home'; render(); if (!G.name && G.newsSeen == null) { G.newsSeen = NEWS[0].n; saveGlobal(); } if (!G.name && !document.querySelector('.modal')) askName(); else showNews(); flushFeedback(false); }).catch(function () { S.screen = 'error'; render(); });
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  boot();

  // 供测试用
  window.__dv = { S: S, render: function () { render(); }, counts: counts, buildQueue: buildQueue, get U() { return U; }, fmtInterval: fmtInterval, dayKey: dayKey };
})();
