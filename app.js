/* 佛法英文词汇背诵 —— 单页网页 App（无构建步骤）
 * 复习算法：ts-fsrs（FSRS），进度存在本机 localStorage，按学习者分开。
 */
(function () {
  'use strict';

  var F = window.FSRS;
  var scheduler = F.fsrs(F.generatorParameters({ request_retention: 0.9, maximum_interval: 3650, enable_fuzz: true }));
  var Rating = F.Rating;
  var GRADES = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy];
  var GRADE_LABELS = ['忘了', '难', '记得', '很熟'];
  var USERS = ['w', '同修'];
  var KEY = 'dv1:';
  var DAY_START_HOUR = 4;          // 早上 4 点换日，晚课后学的仍算当天
  var MATURE_DAYS = 21;            // 间隔满 21 天算「已熟」
  var REQUEUE_WITHIN_MIN = 20;     // 20 分钟内到期的卡，本轮稍后再出
  var PAGE = 60;
  var DEFAULTS = { newPerDay: 10, reviewLimit: 40, slowRate: 0.6, swipe: false };

  var $main = document.getElementById('main');
  var $app = document.getElementById('app');

  /* ---------- 存储 ---------- */
  function load(k, d) {
    try { var v = localStorage.getItem(KEY + k); return v ? JSON.parse(v) : d; } catch (e) { return d; }
  }
  function save(k, v) {
    try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { toast('保存失败：手机存储空间可能不足'); }
  }
  var G = load('global', { user: USERS[0], installDismissed: false });
  function userData(u) {
    var d = load('u:' + u, null) || {};
    d.cards = d.cards || {};
    d.days = d.days || {};
    d.settings = Object.assign({}, DEFAULTS, d.settings || {});
    d.lastBackup = d.lastBackup || null;
    return d;
  }
  var U = userData(G.user);
  function saveUser() { save('u:' + G.user, U); }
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
    if (!e) return 'new';
    if (e.known) return 'mature';
    var c = e.c;
    if (c.state === 2 && c.scheduled_days >= MATURE_DAYS) return 'mature';
    return 'learning';
  }
  var STATUS_ZH = { 'new': '新', learning: '学习中', mature: '已熟' };

  /* ---------- 词表 ---------- */
  var WORDS = [], BY_ID = {}, DATA_INFO = {};
  function loadWords() {
    return fetch('data/words.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      DATA_INFO = { version: j.version || '', updated: j.updated || '', note: j.note || '' };
      WORDS = (j.words || []).filter(function (w) { return w && w.id && w.zh && w.en; });
      WORDS.sort(function (a, b) { return (a.rank || 9999) - (b.rank || 9999); });
      BY_ID = {};
      WORDS.forEach(function (w) { BY_ID[w.id] = w; });
    });
  }

  /* ---------- 今日安排 ---------- */
  function counts() {
    var now = new Date(), end = dayEnd(), t = today();
    var dueReview = 0, dueLearn = 0, learning = 0, seen = 0;
    Object.keys(U.cards).forEach(function (id) {
      if (!BY_ID[id]) return;
      seen++;
      var e = U.cards[id], c = e.c, due = new Date(c.due);
      var st = statusOf(id);
      if (st === 'learning') learning++;
      if (c.state === 1 || c.state === 3) { if (due <= end) dueLearn++; }
      else if (due <= end) dueReview++;
    });
    var reviewsLeft = Math.max(0, U.settings.reviewLimit - t.r);
    var backlog = dueReview > reviewsLeft;
    var unseen = WORDS.length - seen;
    var newLeft = backlog ? 0 : Math.max(0, Math.min(U.settings.newPerDay - t.n, unseen));
    return {
      newLeft: newLeft, learning: learning, due: Math.min(dueReview, reviewsLeft) + dueLearn,
      dueAll: dueReview + dueLearn, backlog: backlog, seen: seen, total: WORDS.length, now: now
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
    if (!backlog) {
      var want = Math.max(0, U.settings.newPerDay - t.n);
      for (var i = 0; i < WORDS.length && newIds.length < want; i++) {
        if (!U.cards[WORDS[i].id]) newIds.push(WORDS[i].id);
      }
    }
    // 先复习，新词每隔几张插一个，学习中的放最前
    var q = learn.map(function (x) { return x[0]; });
    var r = rev.map(function (x) { return x[0]; });
    var gap = newIds.length ? Math.max(1, Math.floor(r.length / newIds.length)) : 0;
    var ri = 0;
    newIds.forEach(function (id) {
      for (var k = 0; k < gap && ri < r.length; k++) q.push(r[ri++]);
      q.push(id);
    });
    while (ri < r.length) q.push(r[ri++]);
    return q;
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
    if (w.tts === false) toast('手机语音读梵藏词不准，请以拼读为准');
  }
  function humanUrl(w) {
    var q = encodeURIComponent(w.en.replace(/^the\s+/i, ''));
    return w.tts === false ? 'https://youglish.com/pronounce/' + q + '/english' : 'https://www.merriam-webster.com/dictionary/' + q;
  }

  /* ---------- 录我读 ---------- */
  var rec = { stream: null, mr: null, chunks: [], url: null, state: 0, wantStop: false };
  function recSupported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }
  function recStart() {
    if (!recSupported()) { toast('这个浏览器不支持录音'); return; }
    stopAudio();
    rec.state = 1; rec.wantStop = false; paintRec();
    var go = function (stream) {
      rec.stream = stream;
      var mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].filter(function (m) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m); })[0];
      try { rec.mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream); }
      catch (e) { rec.state = 0; paintRec(); toast('录音启动失败'); return; }
      rec.chunks = [];
      rec.mr.ondataavailable = function (e) { if (e.data && e.data.size) rec.chunks.push(e.data); };
      rec.mr.onstop = function () {
        if (rec.url) URL.revokeObjectURL(rec.url);
        var blob = new Blob(rec.chunks, { type: rec.mr.mimeType || 'audio/mp4' });
        rec.url = blob.size ? URL.createObjectURL(blob) : null;
        rec.state = rec.url ? 2 : 0; paintRec();
        if (rec.url) playMine();
      };
      rec.mr.start();
      if (rec.wantStop) recStop();
    };
    if (rec.stream && rec.stream.active) go(rec.stream);
    else navigator.mediaDevices.getUserMedia({ audio: true }).then(go).catch(function () {
      rec.state = 0; paintRec(); toast('没有麦克风权限：请在设置里允许');
    });
  }
  function recStop() {
    if (rec.state !== 1) return;
    if (!rec.mr || rec.mr.state !== 'recording') { rec.wantStop = true; return; }
    rec.mr.stop();
  }
  function recReset() {
    if (rec.mr && rec.mr.state === 'recording') { try { rec.mr.stop(); } catch (e) {} }
    if (rec.url) URL.revokeObjectURL(rec.url);
    rec.url = null; rec.state = 0; rec.mr = null;
  }
  function recRelease() {
    recReset();
    if (rec.stream) { rec.stream.getTracks().forEach(function (t) { t.stop(); }); rec.stream = null; }
  }
  function playMine() { if (!rec.url) return; stopAudio(); var a = new Audio(rec.url); curAudio = a; a.play().catch(function () {}); }
  function paintRec() {
    var b = document.querySelector('.rec');
    if (!b) return;
    b.classList.toggle('on', rec.state === 1);
    b.textContent = rec.state === 1 ? '松开结束' : (rec.state === 2 ? '按住重录' : '按住 录我读');
    var mine = document.getElementById('recLinks');
    if (mine) mine.hidden = rec.state !== 2;
  }

  /* ---------- 界面状态 ---------- */
  var S = {
    screen: 'home', queue: [], total: 0, done: 0, cur: null, hist: [], missed: [], played: '',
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
    var studying = S.screen === 'front' || S.screen === 'back' || S.screen === 'done';
    $app.classList.toggle('studying', studying);
    document.getElementById('tabbar').innerHTML = navHtml();
    document.getElementById('topnav').innerHTML = navHtml() + '<span class="sp"></span><span class="who">' + esc(G.user) + '</span>';
    var h = '';
    switch (S.screen) {
      case 'front': h = frontHtml(); break;
      case 'back': h = answerHtml(BY_ID[S.cur], true); break;
      case 'word': h = answerHtml(BY_ID[S.wordId], false); break;
      case 'done': h = doneHtml(); break;
      case 'library': h = libraryHtml(); break;
      case 'settings': h = settingsHtml(); break;
      case 'error': h = errorHtml(); break;
      default: h = homeHtml();
    }
    $main.innerHTML = h;
    $main.scrollTop = 0;
    paintRec();
  }

  function homeHtml() {
    var c = counts();
    var canStart = c.newLeft + c.due > 0;
    var h = '<div class="page home">';
    h += '<div class="bar"><span>' + cnDate(new Date()) + '</span><button data-act="tab" data-v="settings">' + esc(G.user) + '</button></div>';
    h += '<div class="today">— 今日 —</div>';
    h += '<div class="stats"><div><b>' + c.newLeft + '</b><span>新词</span></div><div><b>' + c.learning + '</b><span>学习中</span></div><div><b class="accent">' + c.due + '</b><span>待复习</span></div></div>';
    h += '<button class="btn-main" data-act="start"' + (canStart ? '' : ' disabled') + '>' + (canStart ? '开始' : '已毕') + '</button>';
    h += '<div class="total">已学 ' + c.seen + ' 词 · 共 ' + c.total.toLocaleString('en-US') + ' 词</div>';
    if (c.backlog) h += '<div class="note">复习积压，今天先不加新词</div>';
    else if (!canStart && c.total) h += '<div class="note">今天的功课做完了</div>';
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
    var pos = Math.min(S.done + 1, S.total);
    var pct = S.total ? Math.min(100, (S.done + (S.screen === 'back' ? 1 : 0.5)) / S.total * 100) : 0;
    return '<div class="progress"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
      '<div class="studybar"><button data-act="end">结束</button><span>' + pos + ' / ' + S.total + '</span>' +
      '<button data-act="undo"' + (S.hist.length ? '' : ' disabled') + '>撤销</button></div>';
  }

  function frontHtml() {
    var w = BY_ID[S.cur];
    var isNew = !U.cards[S.cur];
    return '<div class="stack">' + studyTop() +
      '<div class="page front">' +
      '<button class="hit" data-act="flip" aria-label="翻开"><span class="zh">' + esc(w.zh) + '</span>' +
      (w.note ? '<span class="gloss">' + esc(w.note) + '</span>' : '') +
      '<span class="hint">先说出英文，点任意处翻开</span></button>' +
      '<button class="btn-main" data-act="flip">翻开</button>' +
      (isNew ? '<button class="skip" data-act="known">已会，跳过</button>' : '') +
      '</div></div>';
  }

  function answerHtml(w, rating) {
    if (!w) return homeHtml();
    var h = '<div class="stack">' + (rating ? studyTop() : '');
    h += '<div class="page answer' + (rating ? '' : ' word') + '" id="answer">';
    if (!rating) h += '<button class="back" data-act="tab" data-v="' + (S.from || 'library') + '">返回' + (S.from === 'done' ? '' : '词库') + '</button>';
    h += '<div class="cols"><div class="col">';
    h += '<div class="zh">' + esc(w.zh) + '</div>';
    h += '<div class="word-en">' + esc(w.en) + '</div>';
    h += '<div class="say">';
    if (w.say) h += '<span class="k">拼读</span><span class="v">' + sayHtml(w.say) + '</span>';
    if (w.ipa) h += '<span class="k">音标</span><span class="v ipa">' + esc(w.ipa) + '</span>';
    h += '</div>';
    var norm = function (x) { return String(x).toLowerCase().replace(/^(the|a|an)\s+/, '').trim(); };
    var alts = (w.alt || []).filter(function (a, k, arr) {
      return norm(a) !== norm(w.en) && arr.findIndex(function (b) { return norm(b) === norm(a); }) === k;
    });
    var tip = w.tip || (alts.length ? '也说 ' + alts.join(' / ') : '');
    if (w.tts === false && !w.audio) tip = (tip ? tip + '；' : '') + '梵藏词，手机读不准，以拼读为准';
    if (tip) h += '<div class="tip">' + esc(tip) + '</div>';
    h += '</div><div class="col col2">';
    if (!rating && w.note) h += '<div class="gloss2">' + esc(w.note) + '</div>';
    if (w.ex || w.exzh) {
      h += '<div class="rule"></div><div class="ex">' + (w.ex ? '<div class="e">' + esc(w.ex) + '</div>' : '') + (w.exzh ? '<div class="z">' + esc(w.exzh) + '</div>' : '') + '</div>';
      h += '<div class="exbar">' + (w.ex ? '<button data-act="playEx">听例句</button>' : '') + (w.src ? '<span>' + esc(w.src) + '</span>' : '') + '</div>';
    }
    if (w.bo || w.skt) h += '<div class="bo">' + (w.bo ? '<span class="t" lang="bo">' + esc(w.bo) + '</span>' : '') + (w.bo && w.skt ? '　' : '') + (w.skt ? '<i>' + esc(w.skt) + '</i>' : '') + '</div>';
    h += '</div></div><div class="spacer" style="min-height:12px"></div>';
    h += '<div class="actions">';
    var std = w.tts === false && w.audio ? '标准读音' : '正常读';
    h += '<div class="plays"><button class="pb' + (S.played === 'n' ? ' on' : '') + '" data-act="play">' + std + '</button>' +
      '<button class="pb' + (S.played === 's' ? ' on' : '') + '" data-act="slow">慢读</button>' +
      '<a href="' + esc(humanUrl(w)) + '" target="_blank" rel="noopener">听真人</a></div>';
    if (recSupported()) {
      h += '<div class="recrow"><button class="rec" data-rec="1">按住 录我读</button>' +
        '<span id="recLinks" hidden><button class="lnk" data-act="mine">我的</button><button class="lnk" data-act="std">标准</button></span></div>';
    }
    if (rating) {
      var now = new Date(), card = getCard(S.cur) || F.createEmptyCard(now), prev = scheduler.repeat(card, now);
      h += '<div class="rates">' + GRADES.map(function (g, i) {
        var due = new Date(prev[g].card.due);
        return '<button data-act="rate" data-v="' + i + '"><b>' + GRADE_LABELS[i] + '</b><small>' + fmtInterval(due - now) + '</small></button>';
      }).join('') + '</div>';
      if (U.settings.swipe) h += '<div class="swipehint">← 左滑 忘了　·　右滑 记得 →</div>';
    }
    h += '</div></div></div>';
    return h;
  }

  function doneHtml() {
    var h = '<div class="page done"><h1>今日已毕</h1><div class="sub">复习 ' + Object.keys(S.words || {}).length + ' 词</div>';
    if (S.missed.length) {
      h += '<div class="lab">今天忘了的，稍后会再出现</div><div class="list">';
      S.missed.forEach(function (id) {
        var w = BY_ID[id]; if (!w) return;
        h += '<div class="li"><button class="main-hit" data-act="open" data-v="' + esc(id) + '" data-from="done"><span class="z">' + esc(w.zh) + '</span><span class="en-col"><b>' + esc(w.en) + '</b></span></button><button class="read" data-act="read" data-v="' + esc(id) + '">读</button></div>';
      });
      h += '</div>';
    }
    return h + '<div class="spacer" style="min-height:40px"></div><button class="btn-main" data-act="tab" data-v="home">回首页</button></div>';
  }

  function libraryList() {
    var q = S.q.trim().toLowerCase();
    return WORDS.filter(function (w) {
      if (S.filter !== 'all' && statusOf(w.id) !== S.filter) return false;
      if (!q) return true;
      return (w.zh + ' ' + w.en + ' ' + (w.alt || []).join(' ') + ' ' + (w.skt || '')).toLowerCase().indexOf(q) >= 0;
    });
  }
  function libraryHtml() {
    var h = '<div class="page listpage"><div class="title">词库</div>';
    h += '<label class="search"><input id="q" type="search" placeholder="搜索" aria-label="搜索词库" value="' + esc(S.q) + '" autocomplete="off"></label>';
    h += '<div class="filters">' + [['all', '全部'], ['new', '新'], ['learning', '学习中'], ['mature', '已熟']].map(function (f) {
      return '<button data-act="filter" data-v="' + f[0] + '" aria-pressed="' + (S.filter === f[0]) + '">' + f[1] + '</button>';
    }).join('') + '</div>';
    h += '<div id="libList">' + libraryRows() + '</div>';
    return h + '</div>';
  }
  function libraryRows() {
    var list = libraryList();
    var h = '<div class="count">' + list.length + ' 词</div><div class="list">';
    list.slice(0, S.shown).forEach(function (w) {
      var st = statusOf(w.id);
      h += '<div class="li"><button class="main-hit" data-act="open" data-v="' + esc(w.id) + '" data-from="library">' +
        '<span class="sdot ' + st + '" role="img" aria-label="' + STATUS_ZH[st] + '"></span>' +
        '<span class="z">' + esc(w.zh) + '</span><span class="en-col"><b>' + esc(w.en) + '</b>' + (w.say ? '<small>' + esc(w.say) + '</small>' : '') + '</span></button>' +
        '<button class="read" data-act="read" data-v="' + esc(w.id) + '">读</button></div>';
    });
    h += '</div>';
    if (list.length > S.shown) h += '<button class="more" data-act="more">显示更多（还有 ' + (list.length - S.shown) + ' 词）</button>';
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
    h += '<div class="sec">学习者</div>';
    USERS.forEach(function (u) {
      h += '<button class="set" data-act="user" data-v="' + esc(u) + '"><span>' + esc(u) + '</span><span class="val zhv">' + (G.user === u ? '当前' : '') + '</span></button>';
    });
    h += '<div class="small">每人的进度分开记，在同一台手机上也可以切换。</div>';
    h += '<div class="sec">学习</div>';
    h += stepper('newPerDay', s.newPerDay, '每日新词', s.newPerDay);
    h += stepper('reviewLimit', s.reviewLimit, '每日复习上限', s.reviewLimit);
    h += stepper('slowRate', s.slowRate, '慢读语速', s.slowRate.toFixed(1) + '×');
    h += '<button class="set" data-act="swipe" aria-pressed="' + s.swipe + '"><span>左右滑评分</span><span class="val zhv">' + (s.swipe ? '开' : '关') + '</span></button>';
    h += '<div class="sec">备份</div>';
    h += '<button class="set" data-act="export"><span>导出进度</span><span class="val zhv muted">' + (U.lastBackup ? cnDate(new Date(U.lastBackup)) : '') + '</span></button>';
    h += '<button class="set" data-act="import"><span>从备份恢复</span><span></span></button>';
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
  function startSession() {
    var q = buildQueue();
    if (!q.length) { toast('今天没有要学的'); return; }
    S.queue = q; S.total = q.length; S.done = 0; S.hist = []; S.missed = []; S.words = {};
    next();
  }
  function next() {
    recReset();
    S.played = '';
    if (!S.queue.length) { S.screen = 'done'; S.cur = null; recRelease(); render(); return; }
    S.cur = S.queue.shift();
    S.screen = 'front';
    render();
  }
  function snapshot() {
    var t = today();
    return {
      id: S.cur, prev: U.cards[S.cur] ? JSON.parse(JSON.stringify(U.cards[S.cur])) : null,
      day: { n: t.n, r: t.r }, queue: S.queue.slice(), total: S.total, done: S.done, missed: S.missed.slice(), words: Object.assign({}, S.words)
    };
  }
  function rate(i) {
    var id = S.cur, now = new Date(), t = today();
    var snap = snapshot();
    var existing = getCard(id);
    var card = existing || F.createEmptyCard(now);
    var wasReview = existing && existing.state === 2;
    var res = scheduler.next(card, now, GRADES[i]);
    U.cards[id] = { c: res.card };
    if (!existing) t.n++; else if (wasReview) t.r++;
    if (i === 0 && S.missed.indexOf(id) < 0) S.missed.push(id);
    S.hist.push(snap);
    S.done++;
    S.words[id] = 1;
    var dueIn = new Date(res.card.due) - now;
    // 只有「忘了」的本轮稍后再出现；其他学习中的卡留到下一轮，进度分母不跳
    if (i === 0 && dueIn <= REQUEUE_WITHIN_MIN * 60e3 && S.queue.length) {
      S.queue.splice(Math.min(3, S.queue.length), 0, id);
      S.total++;
    }
    saveUser();
    next();
  }
  function markKnown() {
    var id = S.cur, now = new Date();
    var snap = snapshot();
    var res = scheduler.next(F.createEmptyCard(now), now, Rating.Easy);
    U.cards[id] = { c: res.card, known: true };
    S.hist.push(snap);
    S.done++;
    S.words[id] = 1;
    // 不占当天新词名额：补一个新词进来
    var t = today();
    if (!counts().backlog && t.n < U.settings.newPerDay) {
      for (var k = 0; k < WORDS.length; k++) {
        var nid = WORDS[k].id;
        if (!U.cards[nid] && S.queue.indexOf(nid) < 0) { S.queue.push(nid); S.total++; break; }
      }
    }
    saveUser();
    next();
  }
  function undo() {
    var s = S.hist.pop();
    if (!s) return;
    if (s.prev) U.cards[s.id] = s.prev; else delete U.cards[s.id];
    var t = today(); t.n = s.day.n; t.r = s.day.r;
    S.queue = s.queue; S.total = s.total; S.done = s.done; S.missed = s.missed; S.words = s.words;
    S.cur = s.id; S.screen = 'back'; S.played = '';
    saveUser();
    recReset();
    render();
  }

  /* ---------- 备份 ---------- */
  function exportData() {
    var all = {};
    USERS.forEach(function (u) { all[u] = u === G.user ? U : userData(u); });
    var payload = { app: 'dharma-vocab', format: 1, exportedAt: new Date().toISOString(), users: all };
    var name = 'dharma-vocab-backup-' + dayKey() + '.json';
    var text = JSON.stringify(payload);
    var done = function () {
      U.lastBackup = Date.now(); saveUser();
      USERS.forEach(function (u) { if (u !== G.user) { var d = userData(u); d.lastBackup = U.lastBackup; save('u:' + u, d); } });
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
        if (j.app !== 'dharma-vocab' || !j.users) throw new Error('bad');
        var names = Object.keys(j.users).filter(function (u) { return USERS.indexOf(u) >= 0; });
        if (!names.length) throw new Error('bad');
        if (!window.confirm('用备份（' + (j.exportedAt || '').slice(0, 10) + '）覆盖 ' + names.join('、') + ' 的进度？')) return;
        names.forEach(function (u) { save('u:' + u, j.users[u]); });
        U = userData(G.user);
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
      case 'tab': if (S.screen === 'front' || S.screen === 'back') recRelease(); S.screen = v; S.shown = PAGE; render(); break;
      case 'start': startSession(); break;
      case 'flip': S.screen = 'back'; S.played = ''; render(); break;
      case 'known': markKnown(); break;
      case 'rate': rate(Number(v)); break;
      case 'undo': undo(); break;
      case 'end': recRelease(); stopAudio(); S.screen = S.done ? 'done' : 'home'; render(); break;
      case 'play': S.played = 'n'; markPlayed(); playWord(curWord(), false); break;
      case 'slow': S.played = 's'; markPlayed(); playWord(curWord(), true); break;
      case 'std': playWord(curWord(), false); break;
      case 'mine': playMine(); break;
      case 'playEx': var w = curWord(); if (w && w.ex) speak(w.ex, 0.85); break;
      case 'read': if (BY_ID[v]) playWord(BY_ID[v], false); break;
      case 'open': S.wordId = v; S.from = b.getAttribute('data-from') || 'library'; S.screen = 'word'; S.played = ''; recReset(); render(); break;
      case 'filter': S.filter = v; S.shown = PAGE; refreshLib(); markFilters(); break;
      case 'more': S.shown += PAGE; refreshLib(); break;
      case 'user': if (G.user !== v) { G.user = v; saveGlobal(); U = userData(v); toast('已切换到 ' + v); } render(); break;
      case 'step': stepSetting(b.getAttribute('data-k'), Number(b.getAttribute('data-d'))); break;
      case 'swipe': U.settings.swipe = !U.settings.swipe; saveUser(); render(); break;
      case 'export': exportData(); break;
      case 'import': document.getElementById('importFile').click(); break;
      case 'dismissInstall': G.installDismissed = true; saveGlobal(); render(); break;
      case 'reload': boot(); break;
    }
  });
  function curWord() { return BY_ID[S.screen === 'word' ? S.wordId : S.cur]; }
  function markPlayed() {
    var bs = document.querySelectorAll('.plays .pb');
    if (bs[0]) bs[0].classList.toggle('on', S.played === 'n');
    if (bs[1]) bs[1].classList.toggle('on', S.played === 's');
  }
  function refreshLib() { var el = document.getElementById('libList'); if (el) el.innerHTML = libraryRows(); }
  function markFilters() {
    document.querySelectorAll('.filters button').forEach(function (x) { x.setAttribute('aria-pressed', String(x.getAttribute('data-v') === S.filter)); });
  }
  var STEPS = { newPerDay: [5, 50, 5], reviewLimit: [10, 200, 10], slowRate: [0.4, 0.9, 0.1] };
  function stepSetting(k, d) {
    var r = STEPS[k]; if (!r) return;
    var v = Math.round((U.settings[k] + d * r[2]) * 10) / 10;
    U.settings[k] = Math.min(r[1], Math.max(r[0], v));
    saveUser(); render();
  }
  document.addEventListener('input', function (e) {
    if (e.target.id === 'q') { S.q = e.target.value; S.shown = PAGE; refreshLib(); }
  });
  document.getElementById('importFile').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (f) importData(f);
    e.target.value = '';
  });

  // 按住录音
  document.addEventListener('pointerdown', function (e) {
    var b = e.target.closest('[data-rec]');
    if (b) { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (x) {} recStart(); return; }
    if (S.screen === 'back' && U.settings.swipe && e.target.closest('#answer') && !e.target.closest('button,a')) { swipeX = e.clientX; swipeY = e.clientY; }
  });
  var swipeX = null, swipeY = null;
  function endRec(e) { if (e.target.closest && e.target.closest('[data-rec]')) recStop(); else if (rec.state === 1) recStop(); }
  document.addEventListener('pointerup', function (e) {
    endRec(e);
    if (swipeX != null && S.screen === 'back') {
      var dx = e.clientX - swipeX, dy = Math.abs(e.clientY - swipeY);
      swipeX = null;
      if (Math.abs(dx) > 70 && dy < 60) rate(dx > 0 ? 2 : 0);
    }
  });
  document.addEventListener('pointercancel', endRec);
  document.addEventListener('contextmenu', function (e) { if (e.target.closest('[data-rec]')) e.preventDefault(); });

  // 回到前台时换日刷新首页
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && S.screen === 'home') render();
    if (document.visibilityState === 'hidden') stopAudio();
  });

  /* ---------- 启动 ---------- */
  function boot() {
    loadWords().then(function () { S.screen = 'home'; render(); }).catch(function () { S.screen = 'error'; render(); });
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  boot();

  // 供测试用
  window.__dv = { S: S, counts: counts, buildQueue: buildQueue, get U() { return U; }, fmtInterval: fmtInterval, dayKey: dayKey };
})();
