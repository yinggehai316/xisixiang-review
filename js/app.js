/* 习思想考前速成 —— 纯静态单页应用（hash 路由，无依赖） */
(function () {
  'use strict';

  var D = window.XI_DATA;
  var BANK = D.bank, LECS = D.lectures, ESSAYS = D.essays, SETS = D.sets, EXAMS = D.exams;
  var QBY = {}, LEC = {}, ESSAY_BY_N = {}, ESSAY_LEC = {}, ESSAY_MNEM = {};
  BANK.forEach(function (q) { QBY[q.id] = q; });
  LECS.forEach(function (l) { LEC[l.no] = l; l.essayIds.forEach(function (n) { ESSAY_LEC[n] = l.no; }); });
  ESSAYS.forEach(function (e) { ESSAY_BY_N[e.n] = e; });
  LECS.forEach(function (l) {
    l.items.forEach(function (it) { if (it.essay) { ESSAY_MNEM[it.essay] = it.mnem; } });
  });
  var TYPE = { single: '单选', multi: '多选', judge: '判断', fill: '填空' };
  var TYPE_CLS = { single: 't', multi: 'm', judge: 'j', fill: 'f' };

  /* ---------------- 存储 ---------------- */
  var store = {
    get: function (k, def) { try { var v = localStorage.getItem('xss.' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    set: function (k, v) { try { localStorage.setItem('xss.' + k, JSON.stringify(v)); } catch (e) { /* 忽略隐私模式 */ } }
  };
  var prog = store.get('progress', {});       // { qid: { r: 1|0, n: 次数 } }
  var cramDone = store.get('cram', {});        // { key: true }
  var attempts = store.get('attempts', []);    // 套卷 / 验收记录

  function saveProg() { store.set('progress', prog); }
  function saveCram() { store.set('cram', cramDone); }
  function saveAttempts() { store.set('attempts', attempts.slice(-60)); }

  function mark(qid, ok) {
    var p = prog[qid] || { r: 0, n: 0 };
    p.n = (p.n || 0) + 1;
    p.r = ok ? 1 : 0;
    prog[qid] = p;
    saveProg();
  }
  function stat() {
    var seen = 0, known = 0, unknown = 0;
    Object.keys(prog).forEach(function (id) {
      if (!QBY[id]) return;
      seen++;
      if (prog[id].r === 1) known++; else unknown++;
    });
    return { seen: seen, known: known, unknown: unknown, total: BANK.length, rate: seen ? Math.round(known / seen * 100) : 0 };
  }
  function lecStat(no) {
    var qs = BANK.filter(function (q) { return q.l === no; });
    var k = 0, s = 0;
    qs.forEach(function (q) { if (prog[q.id]) { s++; if (prog[q.id].r === 1) k++; } });
    return { total: qs.length, seen: s, known: k };
  }
  function bestAttempt(kind, id) {
    var best = null;
    attempts.forEach(function (a) {
      if (a.kind === kind && a.id === id) {
        if (!best || (a.score || 0) > (best.score || 0) || ((a.score || 0) === (best.score || 0) && (a.correct / a.count) > (best.correct / best.count))) best = a;
      }
    });
    return best;
  }

  /* ---------------- 小工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1700);
  }
  function stemHTML(q) {
    return esc(q.q).replace(/（\s*）/g, '（<span class="blank">　　</span>）').replace(/\(\s*\)/g, '（<span class="blank">　　</span>）');
  }
  function tagOf(l) { return l ? '<span class="tag ' + l.tag + '">' + l.tag + '</span>' : ''; }
  function lecLabel(no) { return no ? '第' + no + '讲 · ' + LEC[no].short : '综合'; }
  function qMeta(q) {
    return '<div class="qmeta"><span class="qtag ' + TYPE_CLS[q.t] + '">' + TYPE[q.t] + '</span><span class="qtag">' + lecLabel(q.l) + '</span></div>';
  }
  function answerText(q) {
    if (q.t === 'judge') return q.a === 'T' ? '正确（√）' : '错误（×）';
    if (q.t === 'fill') return q.a;
    return q.a.split('').map(function (k) { var i = 'ABCDE'.indexOf(k); return k + '. ' + (q.o[i] || ''); }).join('　');
  }
  function optText(q, k) { var i = 'ABCDE'.indexOf(k); return q.o && q.o[i] != null ? q.o[i] : ''; }

  /* 选项（可交互） */
  function optionsHTML(q, selected, revealed, disabled) {
    selected = selected || [];
    if (q.t === 'judge') {
      var pair = [['T', '正确', '√'], ['F', '错误', '×']];
      return '<div class="qopts tf">' + pair.map(function (p) {
        var k = p[0], cls = '';
        if (revealed) { if (q.a === k) cls = 'ok'; else if (selected.indexOf(k) >= 0) cls = 'bad'; else cls = 'dim'; }
        else if (selected.indexOf(k) >= 0) cls = 'sel';
        return '<button type="button" class="opt ' + cls + '" data-opt="' + k + '"' + (disabled ? ' disabled' : '') + '><span class="k">' + p[2] + '</span><span>' + p[1] + '</span></button>';
      }).join('') + '</div>';
    }
    if (q.t === 'fill') return '';
    return '<div class="qopts">' + q.o.map(function (text, i) {
      var k = 'ABCDE'[i], cls = '';
      if (revealed) { if (q.a.indexOf(k) >= 0) cls = 'ok'; else if (selected.indexOf(k) >= 0) cls = 'bad'; else cls = 'dim'; }
      else if (selected.indexOf(k) >= 0) cls = 'sel';
      return '<button type="button" class="opt ' + cls + '" data-opt="' + k + '"' + (disabled ? ' disabled' : '') + '><span class="k">' + k + '</span><span>' + esc(text) + '</span></button>';
    }).join('') + '</div>';
  }
  /* 选项（只读回顾） */
  function reviewOptsHTML(q, ans) {
    if (q.t === 'fill') return '';
    var sel = (ans && ans.sel) || [];
    return optionsHTML(q, sel, true, true).replace(/<button /g, '<div ').replace(/<\/button>/g, '</div>').replace(/ data-opt="[^"]*"/g, '').replace(/ disabled/g, '');
  }
  function reviewItemHTML(q, ans, label) {
    var ok = ans && ans.ok;
    var sel = (ans && ans.sel) || [];
    var your = q.t === 'judge' ? (sel[0] ? (sel[0] === 'T' ? '正确' : '错误') : '未作答') : (sel.length ? sel.join('') : '未作答');
    return '<div class="review-item">' +
      '<div class="qmeta"><span class="qtag ' + TYPE_CLS[q.t] + '">' + TYPE[q.t] + '</span><span class="qtag">' + lecLabel(q.l) + '</span>' + (label ? '<span class="qtag">' + esc(label) + '</span>' : '') + '</div>' +
      '<div class="rq">' + stemHTML(q) + '</div>' +
      reviewOptsHTML(q, ans) +
      '<div class="ra"><span class="' + (ok ? 'yes' : 'no') + '">' + (ok ? '答对' : (sel.length || q.t === 'fill' ? '答错' : '未作答')) + '</span> · 正确答案：' + esc(answerText(q)) + (q.t !== 'fill' ? ' · 你的答案：' + esc(your) : '') + '</div>' +
      '</div>';
  }

  /* ---------------- 速记内容 ---------------- */
  var CRAM = {
    templates: [
      { k: '说明类', v: 'X 是……的根本要求／本质特征／必然选择，可从以下方面理解：' },
      { k: '原因类', v: 'X 意义重大、势在必行，主要在于：' },
      { k: '做法类', v: '做好 X，应做到（重点抓好以下几个方面）：' }
    ],
    disciplines: [
      '先定性再展开：第一句写“帽子话”（地位、性质、意义），再分点。',
      '分点带序号：每点先关键词，后补一句展开，宁短勿空。',
      '答不出就拆题干：为什么—是什么—怎么做，凑满三点也有分。'
    ],
    confusions: [
      ['最高政治领导力量', '中国共产党'],
      ['党的领导的最高原则', '党中央集中统一领导'],
      ['党的领导的最本质特征／最大优势', '中国共产党领导'],
      ['根本政治制度', '人民代表大会制度'],
      ['基本政治制度', '多党合作和政治协商制度、民族区域自治制度、基层群众自治制度'],
      ['全面深化改革总目标', '完善和发展中国特色社会主义制度、推进国家治理体系和治理能力现代化'],
      ['全面依法治国总目标', '建设中国特色社会主义法治体系、建设社会主义法治国家'],
      ['全面依法治国总抓手', '建设中国特色社会主义法治体系'],
      ['中国式现代化本质要求（9 条）', '党·社·高·民·精·富·生·共·文'],
      ['全过程人民民主', '最广泛、最真实、最管用的民主'],
      ['文化自信“三看”', '灵魂、目标、支撑'],
      ['三不腐', '不敢腐（震慑）、不能腐（制度）、不想腐（教育）'],
      ['强军目标', '听党指挥、能打胜仗、作风优良，世界一流军队'],
      ['总体国家安全观', '以人民安全为宗旨、以政治安全为根本、以经济安全为基础']
    ]
  };
  function cramKeys() {
    var keys = [];
    LECS.forEach(function (l) {
      keys.push('L' + l.no);
      l.numbers.forEach(function (_, i) { keys.push('N' + l.no + '-' + i); });
    });
    CRAM.confusions.forEach(function (_, i) { keys.push('C' + i); });
    return keys;
  }
  function cramCount() {
    var ks = cramKeys(), n = 0;
    ks.forEach(function (k) { if (cramDone[k]) n++; });
    return { done: n, total: ks.length };
  }
  function chk(key) {
    return '<button type="button" class="chk" data-cram="' + key + '" aria-pressed="' + (cramDone[key] ? 'true' : 'false') + '" aria-label="标记已背"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg></button>';
  }
  function updateCramProgress() {
    var el = document.getElementById('cramProg');
    if (!el) return;
    var c = cramCount();
    el.textContent = '已背 ' + c.done + ' / ' + c.total;
  }

  /* ---------------- 首页 ---------------- */
  function setCard(s) {
    return '<a class="card" href="#/set/' + s.id + '">' +
      '<div class="c-top"><span class="tag neutral">' + (s.group === 'mix' ? '综合卷' : s.group === 'type' ? '题型专项' : '分章练习') + '</span>' + (s.time ? '<span class="tag line">' + s.time + ' 分钟</span>' : '') + '</div>' +
      '<div class="c-title">' + esc(s.title) + '</div>' +
      '<div class="c-desc">' + esc(s.desc) + '</div>' +
      '<div class="c-foot"><span>' + esc(s.sub) + '</span><span class="c-num">开始 →</span></div></a>';
  }
  function examCard(e) {
    var b = bestAttempt('exam', e.id);
    var badge = b ? '<span class="badge-score">最好 ' + b.score + ' 分</span>' : '<span class="tag neutral">未考</span>';
    return '<a class="card exam-card" href="#/exam/' + e.id + '">' +
      '<div class="c-top"><span class="tag 必考">' + esc(e.title) + '</span>' + badge + '</div>' +
      '<div class="c-desc">' + esc(e.desc) + '</div>' +
      '<div class="c-foot"><span>' + e.time + ' 分钟 · ' + e.total + ' 分 · 25 单选 + 10 多选 + 10 判断</span><span class="c-num">开始考试 →</span></div></a>';
  }
  function lecCard(l) {
    var s = lecStat(l.no);
    var pct = s.total ? Math.round(s.known / s.total * 100) : 0;
    return '<a class="lec-card" href="#/learn/l' + l.no + '">' +
      '<div class="lec-top"><span class="lec-no">' + pad2(l.no) + '</span><span class="tag ' + l.tag + '">' + l.tag + '</span></div>' +
      '<h3>' + esc(l.short) + '</h3>' +
      '<div class="lec-line">' + esc(l.line) + '</div>' +
      '<div class="pbar' + (pct === 100 ? ' ok' : '') + '"><i style="width:' + pct + '%"></i></div>' +
      '<div class="lec-prog"><span>已会 ' + s.known + ' / ' + s.total + '</span><span>' + (pct ? pct + '%' : '练习 ' + s.total + ' 题') + '</span></div>' +
      '</a>';
  }
  function homeHTML() {
    var st = stat();
    var cc = cramCount();
    var next = LECS.find(function (l) { var s = lecStat(l.no); return s.total && s.known < s.total; }) || LECS[0];
    var heat = LECS.map(function (l) {
      var qs = BANK.filter(function (q) { return q.l === l.no; });
      var cnt = { single: 0, multi: 0, judge: 0, fill: 0 };
      qs.forEach(function (q) { cnt[q.t]++; });
      var s = lecStat(l.no);
      var cell = function (n, max) {
        if (!n) return '<span class="heat-cell zero">·</span>';
        var v = Math.max(8, Math.round(n / max * 85));
        return '<span class="heat-cell" style="--v:' + v + '">' + n + '</span>';
      };
      return '<tr><td><a href="#/learn/l' + l.no + '"><b>' + pad2(l.no) + '</b> ' + esc(l.short) + '</a> ' + tagOf(l) + '</td>' +
        '<td>' + cell(cnt.single, 34) + '</td><td>' + cell(cnt.multi, 14) + '</td><td>' + cell(cnt.judge, 44) + '</td><td>' + cell(cnt.fill, 22) + '</td>' +
        '<td class="mono"><b>' + qs.length + '</b></td><td class="mono">' + s.known + '</td></tr>';
    }).join('');
    var mix = SETS.filter(function (s) { return s.group === 'mix'; });
    var featured = mix.concat(SETS.filter(function (s) { return s.id === 't-single'; }));

    return '<section class="hero"><div class="hero-copy">' +
      '<div class="eyebrow">习近平新时代中国特色社会主义思想概论 · 期末复习</div>' +
      '<h1>习思想<em>考前速成</em></h1>' +
      '<p class="lede"><b>' + D.meta.count + ' 道题，16 个专题</b>，从必考的开始。先背口诀，再刷题，最后用验收卷查漏。</p>' +
      '<div class="row"><a class="btn pri lg" href="#/learn/l' + next.no + '">开始学：第' + next.no + '讲 ' + esc(next.short) + '</a><a class="btn lg" href="#/feed">直接刷题</a></div>' +
      '<div class="stats">' +
      '<div class="stat"><b>' + st.seen + '</b><span>做过</span></div>' +
      '<div class="stat known"><b>' + st.known + '</b><span>会了</span></div>' +
      '<div class="stat unknown"><b>' + st.unknown + '</b><span>不会</span></div>' +
      '<div class="stat"><b>' + (st.seen ? st.rate + '%' : '—') + '</b><span>正确率</span></div>' +
      '</div></div>' +
      '<div class="stamp" aria-hidden="true"><span>期末</span><span>必过</span><span>逢考</span><span>全会</span></div>' +
      '</section>' +

      '<a class="banner" href="#/cram"><span class="b-ic"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/><path d="M9 8h6M9 12h4"/></svg></span>' +
      '<span class="b-txt"><strong>考前 OnePage</strong><span>70% 基础题 + 30% 主观题：16 讲主线、必背数字、大题模板，一页过完</span></span>' +
      '<span class="b-num">已背 ' + cc.done + ' / ' + cc.total + '</span></a>' +

      '<div class="trio">' +
      '<a href="#/learn/l2"><span class="t-k">简答必写</span><strong>中国式现代化</strong><span class="t-d">特色 5 条：人口规模巨大、全体人民共同富裕、物质文明和精神文明相协调、人与自然和谐共生、走和平发展道路。</span></a>' +
      '<a href="#/learn/l16"><span class="t-k">从严治党</span><strong>一体推进“三不腐”</strong><span class="t-d">不敢腐（震慑）· 不能腐（制度）· 不想腐（教育），同时发力、同向发力、综合发力。</span></a>' +
      '<a href="#/cram"><span class="t-k">13 个显著优势</span><strong>背这一句就够</strong><span class="t-d">党·民·法·棋·族／公·文·福·新·才／枪·制·开——按“三句五字”记，考场上再展开。</span></a>' +
      '</div>' +

      '<section class="block"><div class="block-head"><h2>专题</h2><span class="soft small">16 讲 · 按教学顺序</span><a class="more" href="#/learn">全部课程 →</a></div>' +
      '<div class="lec-grid">' + LECS.map(lecCard).join('') + '</div></section>' +

      '<section class="block"><div class="block-head"><h2>套卷</h2><span class="soft small">分章刷、按题型刷、综合卷自测</span><a class="more" href="#/sets">全部套卷 →</a></div>' +
      '<div class="card-grid cols-4">' + featured.map(setCard).join('') + '</div></section>' +

      '<section class="block"><div class="block-head"><h2>验收卷</h2><span class="soft small">90 分钟 · 100 分 · 自动评分</span><a class="more" href="#/exams">全部验收 →</a></div>' +
      '<div class="card-grid cols-2">' + EXAMS.map(examCard).join('') + '</div></section>' +

      '<section class="block"><div class="block-head"><h2>题量分布</h2><span class="soft small">颜色越深，这一列题越多</span></div>' +
      '<div class="table-wrap"><table class="heat"><thead><tr><th>专题</th><th>单选</th><th>多选</th><th>判断</th><th>填空</th><th>合计</th><th>已会</th></tr></thead><tbody>' + heat + '</tbody></table></div>' +
      '<p class="heat-note">题量来自三套课程题库合并去重后的统计，不代表押题；「已会」只统计你在本机答对的题。</p></section>';
  }

  /* ---------------- 速记 ---------------- */
  function cramHTML() {
    var c = cramCount();
    var lines = LECS.map(function (l) {
      return '<div class="cram-line">' + chk('L' + l.no) +
        '<div class="cl-main"><div class="cl-t"><i>第' + l.no + '讲</i>' + esc(l.short) + ' · ' + esc(l.title) + '</div>' +
        '<div class="cl-m">' + esc(l.line) + '</div><div class="cl-d">' + esc(l.mnemonic) + '</div></div></div>';
    }).join('');
    var nums = LECS.map(function (l) {
      return '<div class="num-group"><div class="ng-t">第' + l.no + '讲 · ' + esc(l.short) + '</div>' +
        l.numbers.map(function (t, i) {
          return '<div class="cram-num">' + chk('N' + l.no + '-' + i) + '<span>' + esc(t) + '</span></div>';
        }).join('') + '</div>';
    }).join('');
    var tpl = CRAM.templates.map(function (t) { return '<div class="tpl"><b>' + t.k + '</b>' + esc(t.v) + '</div>'; }).join('');
    var disc = CRAM.disciplines.map(function (d, i) { return '<div class="discipline"><span class="dn">' + (i + 1) + '</span><span>' + esc(d) + '</span></div>'; }).join('');
    var conf = CRAM.confusions.map(function (c, i) {
      return '<tr><td>' + chk('C' + i) + ' ' + esc(c[0]) + '</td><td>' + esc(c[1]) + '</td></tr>';
    }).join('');

    return '<div class="page-head"><div class="crumb"><a href="#/">首页</a><span>/</span><span>考前速记</span></div>' +
      '<h1>考前 OnePage</h1><p class="sub">70% 基础题 + 30% 主观题：16 讲主线、必背数字、大题模板、易混对照。勾选“已背”记录进度，可打印成一页纸。</p></div>' +
      '<div class="cram-actions no-print"><button class="btn sm" data-act="print">打印 / 存 PDF</button><button class="btn sm ghost" data-act="cram-reset">重置勾选</button><span class="cram-prog" id="cramProg">已背 ' + c.done + ' / ' + c.total + '</span></div>' +
      '<section class="cram-card"><h2><span class="n">01</span>16 讲一条线</h2>' + lines + '</section>' +
      '<section class="cram-card"><h2><span class="n">02</span>必背数字清单</h2>' + nums + '</section>' +
      '<section class="cram-card"><h2><span class="n">03</span>大题万能模板</h2><div class="cram-two">' + tpl + '</div>' +
      '<h3 style="margin:14px 0 2px;font-family:var(--serif)">三条答题纪律</h3>' + disc + '</section>' +
      '<section class="cram-card"><h2><span class="n">04</span>易混表述对照</h2><table class="conf"><tbody>' + conf + '</tbody></table></section>';
  }

  /* ---------------- 教学 ---------------- */
  var learnTag = '全部';
  function lecGridCard(l) {
    var s = lecStat(l.no);
    var qn = s.total;
    return '<a class="card" href="#/learn/l' + l.no + '">' +
      '<div class="c-top"><span class="lec-no" style="font-size:1.5rem">' + pad2(l.no) + '</span><span class="tag ' + l.tag + '" style="margin-left:auto">' + l.tag + '</span></div>' +
      '<div class="c-title">' + esc(l.title) + '</div>' +
      '<div class="c-desc">' + esc(l.line) + '</div>' +
      '<div class="c-foot"><span>' + l.items.length + ' 道必背题 · ' + qn + ' 道练习</span><span class="mono">已会 ' + s.known + '/' + qn + '</span></div></a>';
  }
  function learnHTML() {
    var tags = ['全部', '必考', '高频', '常考'];
    var list = LECS.filter(function (l) { return learnTag === '全部' || l.tag === learnTag; });
    return '<div class="page-head"><div class="crumb"><a href="#/">首页</a><span>/</span><span>教学</span></div>' +
      '<h1>16 个专题</h1><p class="sub">每一讲先给“串记口诀”，再列必背题的关键词骨架。背完一串，就去做本讲练习。</p></div>' +
      '<div class="filters"><div class="chips">' + tags.map(function (t) {
        return '<button type="button" class="chip" data-act="learn-tag" data-tag="' + t + '" aria-pressed="' + (learnTag === t ? 'true' : 'false') + '">' + t + '</button>';
      }).join('') + '</div></div>' +
      '<div class="card-grid cols-3">' + list.map(lecGridCard).join('') + '</div>';
  }
  function skelHTML(skel) {
    var parts = String(skel).split(/(?=[①②③④⑤⑥⑦⑧⑨⑩])/).map(function (s) { return s.trim(); }).filter(Boolean);
    return parts.map(function (p) {
      if (/^[①②③④⑤⑥⑦⑧⑨⑩]/.test(p)) return '<p class="pt"><b>' + p.charAt(0) + '</b>' + esc(p.slice(1)) + '</p>';
      return '<p class="lead">' + esc(p) + '</p>';
    }).join('');
  }
  function learnDetailHTML(l) {
    var items = l.items.map(function (it, i) {
      return '<article class="key-item">' +
        '<div class="key-q"><span class="idx">' + (i + 1) + '</span><span>' + esc(it.q) + '</span></div>' +
        '<div class="key-mnem">口诀：' + esc(it.mnem) + '</div>' +
        '<div class="key-skel">' + skelHTML(it.skel) + '</div>' +
        (it.essay ? '<div class="key-foot"><span>来源：' + esc(it.src) + '</span><a href="#/essays/' + it.essay + '">看完整答案 →</a></div>' :
          (it.src === '课后题' || it.src === '总论补充' ? '<div class="key-foot"><span>来源：' + esc(it.src) + '</span></div>' : '')) +
        '</article>';
    }).join('');
    var nums = '<div class="numlist">' + l.numbers.map(function (n) { return '<div class="num-item"><span class="dot"></span><span>' + esc(n) + '</span></div>'; }).join('') + '</div>';
    var mySets = SETS.filter(function (s) { return s.group === 'chapter' && s.lec === l.no; });
    var setBtns = mySets.map(function (s) { return '<a class="btn pri" href="#/set/' + s.id + '">' + esc(mySets.length > 1 ? (s.title.split('·')[1] || s.title).trim() + '（' + s.qids.length + ' 题）' : s.title + '（' + s.qids.length + ' 题）') + '</a>'; }).join('');
    var prev = LEC[l.no - 1], next = LEC[l.no + 1];
    return '<div class="crumb"><a href="#/">首页</a><span>/</span><a href="#/learn">教学</a><span>/</span><span>第' + l.no + '讲</span></div>' +
      '<header class="lec-head"><div class="kicker"><span>第 ' + pad2(l.no) + ' 讲</span>' + tagOf(l) + '<span class="soft">' + esc(l.title) + '</span></div>' +
      '<h1>' + esc(l.short) + '</h1><p class="line">' + esc(l.line) + '</p>' +
      '<div class="mnem"><span class="m-k">本章串记</span><span class="m-v">' + esc(l.mnemonic) + '</span></div>' +
      '<p class="soft" style="margin-top:12px;font-size:.92rem">' + esc(l.intro) + '</p></header>' +
      '<div class="sec-title"><span class="n">必背</span>口诀与骨架<span class="soft small" style="font-family:var(--sans);font-weight:500">共 ' + l.items.length + ' 题</span></div>' +
      items +
      '<div class="sec-title"><span class="n">数字</span>本讲必背清单</div>' + nums +
      '<div class="practice-cta"><div><strong>趁热做本讲练习</strong><span>本讲共 ' + lecStat(l.no).total + ' 道练习题，答错自动进错题本。</span></div><div class="row">' + setBtns + '</div></div>' +
      '<div class="prevnext">' + (prev ? '<a class="btn sm ghost" href="#/learn/l' + prev.no + '">← 第' + prev.no + '讲 ' + esc(prev.short) + '</a>' : '<span></span>') + (next ? '<a class="btn sm ghost" href="#/learn/l' + next.no + '">第' + next.no + '讲 ' + esc(next.short) + ' →</a>' : '<span></span>') + '</div>';
  }

  /* ---------------- 大题 ---------------- */
  var essayFilter = { l: 0, q: '' };
  var openEssay = 0;
  function essayFiltered() {
    var q = essayFilter.q.trim().toLowerCase();
    return ESSAYS.filter(function (e) {
      if (essayFilter.l && ESSAY_LEC[e.n] !== essayFilter.l) return false;
      if (q) {
        var text = (e.q + ' ' + e.a.join(' ')).toLowerCase();
        if (text.indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  function essayItemHTML(e) {
    var lec = ESSAY_LEC[e.n];
    var mnem = ESSAY_MNEM[e.n];
    return '<details class="essay" id="essay-' + e.n + '"' + (openEssay === e.n ? ' open' : '') + '>' +
      '<summary><span class="e-no">' + pad2(e.n) + '</span><span class="e-q">' + esc(e.q) + '</span>' +
      (lec ? '<span class="tag neutral e-tag">第' + lec + '讲</span>' : '') +
      '<svg class="e-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>' +
      '<div class="e-body">' + (mnem ? '<div class="e-mnem">速记口诀：' + esc(mnem) + '</div>' : '') +
      e.a.map(function (p) { return '<p class="ans-p">' + esc(p) + '</p>'; }).join('') + '</div></details>';
  }
  function essayListHTML() {
    var list = essayFiltered();
    if (!list.length) return '<div class="empty"><strong>没有找到对应的题</strong>换个关键词，或切回“全部”。</div>';
    return list.map(essayItemHTML).join('');
  }
  function essaysHTML() {
    var chips = '<button type="button" class="chip" data-act="essay-lec" data-lec="0" aria-pressed="' + (essayFilter.l === 0 ? 'true' : 'false') + '">全部</button>' +
      LECS.map(function (l) {
        return '<button type="button" class="chip" data-act="essay-lec" data-lec="' + l.no + '" aria-pressed="' + (essayFilter.l === l.no ? 'true' : 'false') + '">第' + l.no + '讲</button>';
      }).join('');
    return '<div class="page-head"><div class="crumb"><a href="#/">首页</a><span>/</span><span>大题</span></div>' +
      '<h1>大题背诵 · ' + ESSAYS.length + ' 题</h1><p class="sub">按专题整理的简答、论述题完整答案，直接背得分点。做完课后题速记，再来这里成段地过一遍。</p></div>' +
      '<div class="filters"><div class="chips">' + chips + '</div>' +
      '<label class="search"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" id="essaySearch" placeholder="搜题目或答案关键词…" value="' + esc(essayFilter.q) + '" aria-label="搜索大题"></label></div>' +
      '<div id="essayList">' + essayListHTML() + '</div>';
  }

  /* ---------------- 抖题 ---------------- */
  var feed = { type: 'all', mode: 'all', pool: [], idx: 0, selected: [], answered: false, revealed: false, ok: null, correct: 0, count: 0 };
  function feedBuildPool() {
    var pool = BANK.filter(function (q) {
      if (feed.type !== 'all' && q.t !== feed.type) return false;
      if (feed.mode === 'new' && prog[q.id]) return false;
      if (feed.mode === 'wrong' && !(prog[q.id] && prog[q.id].r === 0)) return false;
      return true;
    });
    return shuffle(pool);
  }
  function feedReset(rebuild) {
    if (rebuild !== false) feed.pool = feedBuildPool();
    feed.idx = 0; feed.selected = []; feed.answered = false; feed.revealed = false; feed.ok = null; feed.correct = 0; feed.count = 0;
  }
  function feedHTML() {
    var types = [['all', '全部'], ['single', '单选'], ['multi', '多选'], ['judge', '判断'], ['fill', '填空']];
    var modes = [['all', '全部题'], ['new', '没做过'], ['wrong', '错题本']];
    return '<div class="page-head"><div class="crumb"><a href="#/">首页</a><span>/</span><span>抖题</span></div>' +
      '<h1>抖题</h1><p class="sub">随机抽题，答完立刻看答案；不会的自动进错题本，会的自动移出。</p></div>' +
      '<div class="feed-wrap"><div class="feed-top">' +
      '<div class="chips" id="feedTypes">' + types.map(function (t) { return '<button type="button" class="chip" data-act="feed-type" data-v="' + t[0] + '" aria-pressed="' + (feed.type === t[0] ? 'true' : 'false') + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="chips" id="feedModes">' + modes.map(function (m) { return '<button type="button" class="chip" data-act="feed-mode" data-v="' + m[0] + '" aria-pressed="' + (feed.mode === m[0] ? 'true' : 'false') + '">' + m[1] + '</button>'; }).join('') + '</div>' +
      '</div><div id="feedBody"></div>' +
      '<p class="feed-tip">键盘：1–4 或 A–D 选答案 · 回车下一题</p></div>';
  }
  function feedBodyHTML() {
    if (!feed.pool.length) {
      if (feed.mode === 'wrong') return '<div class="empty"><strong>错题本是空的</strong>去 <a href="#/sets">套卷</a> 或 <a href="#/feed">抖题</a> 做几题，答错的会自动收进来。</div>';
      return '<div class="empty"><strong>这个筛选下没有题了</strong>换个题型，或切回“全部题”。</div>';
    }
    if (feed.idx >= feed.pool.length) {
      return '<div class="feed-done"><div class="big">这一轮刷完了</div><p class="soft">共 ' + feed.count + ' 题 · 答对 ' + feed.correct + ' 题' + (feed.count ? ' · 正确率 ' + Math.round(feed.correct / feed.count * 100) + '%' : '') + '</p>' +
        '<div class="row" style="justify-content:center;margin-top:16px"><button class="btn pri" data-act="feed-restart">再来一轮</button><a class="btn" href="#/wrong">看错题本</a></div></div>';
    }
    var q = feed.pool[feed.idx];
    var html = '<div class="qcard" id="feedCard">' + qMeta(q) + '<div class="qstem">' + stemHTML(q) + '</div>' + optionsHTML(q, feed.selected, feed.revealed, feed.answered);
    if (q.t === 'fill') {
      if (!feed.revealed && !feed.answered) {
        html += '<div class="fill-row"><button class="btn" data-act="reveal">显示答案</button><span class="soft small">先在心里或纸上默写，再对答案</span></div>';
      } else {
        html += '<div class="answerbox">参考答案：<b>' + esc(q.a) + '</b></div>';
      }
    }
    if (feed.answered) {
      if (q.t === 'fill' && feed.ok == null) {
        html += '<div class="qfb info"><span>对照一下，你答对了吗？</span><span class="ans"><button class="btn sm" data-act="self-ok">我答对了</button><button class="btn sm" data-act="self-bad">没答对</button></span></div>';
      } else {
        html += '<div class="qfb ' + (feed.ok ? 'ok' : 'bad') + '"><strong>' + (feed.ok ? '答对了' : '答错了') + '</strong><span>' + (feed.ok ? '保持这个手感。' : '已加入错题本，正确答案：' + esc(answerText(q))) + '</span><span class="ans"><button class="btn sm ' + (feed.ok ? 'pri' : '') + '" data-act="feed-next">下一题 →</button></span></div>';
      }
    } else if (q.t === 'multi') {
      html += '<div class="qact"><span class="soft small">多选题：选全才得分（支持 4–5 个选项）</span><button class="btn pri" data-act="submit"' + (feed.selected.length ? '' : ' disabled') + '>提交答案</button></div>';
    }
    html += '</div>';
    return '<div class="feed-top"><span class="feed-count">第 ' + (feed.idx + 1) + ' / ' + feed.pool.length + ' 题</span><span class="feed-count">本轮答对 ' + feed.correct + ' / ' + feed.count + '</span></div>' + html;
  }
  function refreshFeedBody() {
    var el = document.getElementById('feedBody');
    if (el) el.innerHTML = feedBodyHTML();
    var t = document.getElementById('feedTypes'), m = document.getElementById('feedModes');
    if (t) Array.prototype.forEach.call(t.children, function (b) { b.setAttribute('aria-pressed', b.dataset.v === feed.type ? 'true' : 'false'); });
    if (m) Array.prototype.forEach.call(m.children, function (b) { b.setAttribute('aria-pressed', b.dataset.v === feed.mode ? 'true' : 'false'); });
  }
  function feedCurrent() { return feed.pool[feed.idx]; }
  function feedSelect(k) {
    var q = feedCurrent();
    if (!q || feed.answered) return;
    if (q.t === 'multi') {
      var i = feed.selected.indexOf(k);
      if (i >= 0) feed.selected.splice(i, 1); else feed.selected.push(k);
      feed.selected.sort();
      refreshFeedBody();
      return;
    }
    if (q.t === 'fill') return;
    feed.selected = [k];
    feedRevealResult();
  }
  function feedRevealResult(auto) {
    var q = feedCurrent();
    if (!q || feed.answered) return;
    feed.answered = true; feed.revealed = true;
    if (q.t === 'fill') { feed.ok = null; refreshFeedBody(); return; }
    var ok;
    if (q.t === 'multi') ok = feed.selected.slice().sort().join('') === q.a.split('').sort().join('');
    else ok = feed.selected[0] === q.a;
    feed.ok = ok; feed.count++; if (ok) feed.correct++;
    mark(q.id, ok);
    refreshFeedBody();
  }
  function feedNext() {
    if (!feed.answered) return;
    feed.idx++; feed.selected = []; feed.answered = false; feed.revealed = false; feed.ok = null;
    refreshFeedBody();
  }
  function feedKey(e) {
    if (view.name !== 'feed' || /input|textarea|select/i.test((e.target.tagName || ''))) return;
    var q = feedCurrent();
    if (!q) return;
    if (e.key === 'Enter') {
      if (feed.answered) { if (q.t === 'fill' && feed.ok == null) return; e.preventDefault(); feedNext(); }
      else if (q.t === 'multi' && feed.selected.length) { e.preventDefault(); feedRevealResult(); }
      return;
    }
    if (feed.answered) return;
    var map = { '1': 'A', '2': 'B', '3': 'C', '4': 'D', '5': 'E', 'a': 'A', 'b': 'B', 'c': 'C', 'd': 'D', 'e': 'E', 'A': 'A', 'B': 'B', 'C': 'C', 'D': 'D', 'E': 'E' };
    if (q.t === 'judge') {
      if (e.key === '1' || e.key === 'ArrowLeft') { feedSelect('T'); e.preventDefault(); }
      if (e.key === '2' || e.key === 'ArrowRight') { feedSelect('F'); e.preventDefault(); }
      return;
    }
    if (q.t === 'fill') { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!feed.revealed) { feed.revealed = true; refreshFeedBody(); } } return; }
    var k = map[e.key];
    if (k && 'ABCDE'.indexOf(k) < q.o.length) { e.preventDefault(); feedSelect(k); }
  }

  /* ---------------- 套卷 / 验收：通用答题器 ---------------- */
  var quiz = null, quizTimer = null;

  function stopQuizTimer() { if (quizTimer) { clearInterval(quizTimer); quizTimer = null; } }
  function startQuizTimer() {
    stopQuizTimer();
    quizTimer = setInterval(function () {
      if (!quiz || quiz.finished || quiz.mode !== 'exam') { stopQuizTimer(); return; }
      var left = Math.max(0, Math.round((quiz.deadline - Date.now()) / 1000));
      quiz.left = left;
      var el = document.getElementById('timer');
      if (el) {
        el.textContent = '剩余 ' + fmtTime(left);
        if (left <= 300) el.classList.add('warn');
      }
      if (left <= 0) submitExam(true);
    }, 500);
  }
  function startSet(id) {
    var s = SETS.filter(function (x) { return x.id === id; })[0];
    if (!s) return false;
    quiz = { kind: 'set', mode: 'practice', id: s.id, title: s.title, sub: s.sub, qs: s.qids.map(function (id) { return QBY[id]; }), i: 0, ans: {}, finished: false, started: Date.now(), reviewOnlyWrong: true };
    return true;
  }
  function startExam(id) {
    var e = EXAMS.filter(function (x) { return x.id === id; })[0];
    if (!e) return false;
    quiz = { kind: 'exam', mode: 'exam', id: e.id, title: e.title, sub: e.desc, qs: e.qids.map(function (id) { return QBY[id]; }), i: 0, ans: {}, finished: false, started: Date.now(), total: e.total, time: e.time, scoreMap: e.score, deadline: Date.now() + e.time * 60000, left: e.time * 60, reviewOnlyWrong: true };
    startQuizTimer();
    return true;
  }
  function ansOf(q) { return quiz.ans[q.id] || (quiz.ans[q.id] = { sel: [], ok: null, revealed: false }); }
  function quizEvaluate(q) {
    var a = ansOf(q);
    if (q.t === 'fill') return a.ok;
    if (a.ok != null) return a.ok;
    var ok;
    if (q.t === 'multi') ok = a.sel.slice().sort().join('') === q.a.split('').sort().join('');
    else ok = a.sel[0] === q.a;
    a.ok = ok;
    if (quiz.mode === 'practice') mark(q.id, ok);
    return ok;
  }
  function quizOption(k) {
    if (!quiz || quiz.finished) return;
    var q = quiz.qs[quiz.i], a = ansOf(q);
    if (quiz.mode === 'practice' && a.ok != null) return;
    if (quiz.mode === 'practice' && q.t === 'fill' && a.revealed && a.ok == null) return;
    if (q.t === 'multi') {
      var i = a.sel.indexOf(k);
      if (i >= 0) a.sel.splice(i, 1); else a.sel.push(k);
      a.sel.sort();
    } else {
      a.sel = [k];
      if (quiz.mode === 'practice') { a.revealed = true; quizEvaluate(q); }
    }
    renderQuiz();
  }
  function quizNext() { if (!quiz || quiz.i >= quiz.qs.length - 1) return; quiz.i++; renderQuiz(); window.scrollTo({ top: 0, behavior: 'auto' }); }
  function quizPrev() { if (!quiz || quiz.i <= 0) return; quiz.i--; renderQuiz(); window.scrollTo({ top: 0, behavior: 'auto' }); }
  function quizGoto(i) { if (!quiz || i < 0 || i >= quiz.qs.length) return; quiz.i = i; renderQuiz(); window.scrollTo({ top: 0, behavior: 'auto' }); }
  function quizAnswerCount() {
    if (!quiz) return { answered: 0, right: 0, wrong: 0 };
    var a = 0, r = 0, w = 0;
    quiz.qs.forEach(function (q) { var x = quiz.ans[q.id]; if (x && (x.ok === true || x.ok === false)) { a++; if (x.ok) r++; else w++; } else if (x && x.sel && x.sel.length && quiz.mode === 'exam') { a++; } });
    return { answered: a, right: r, wrong: w };
  }
  function finishPractice() {
    if (!quiz || quiz.finished) return;
    var un = 0;
    quiz.qs.forEach(function (q) { var a = quiz.ans[q.id]; if (!a || (q.t === 'fill' ? a.ok == null : !a.sel.length)) un++; });
    if (un > 0 && !window.confirm('还有 ' + un + ' 题没作答，确定现在完成练习吗？')) return;
    var right = 0, ansd = 0, wrongIds = [];
    quiz.qs.forEach(function (q) {
      var a = quiz.ans[q.id];
      var done = a && (q.t === 'fill' ? a.ok != null : a.sel.length > 0);
      if (!done) return;
      ansd++;
      if (a.ok) right++; else wrongIds.push(q.id);
    });
    quiz.finished = true;
    quiz.result = { correct: right, answered: ansd, count: quiz.qs.length, wrongIds: wrongIds, ts: Date.now() };
    attempts.push({ kind: 'set', id: quiz.id, title: quiz.title, correct: right, count: quiz.qs.length, score: right, ts: Date.now() });
    saveAttempts();
    quiz.i = 0;
    renderQuiz(); window.scrollTo({ top: 0, behavior: 'auto' });
  }
  function submitExam(auto) {
    if (!quiz || quiz.finished || quiz.mode !== 'exam') return;
    if (!auto) {
      var un = 0;
      quiz.qs.forEach(function (q) { var a = quiz.ans[q.id]; if (!a || !a.sel.length) un++; });
      if (un > 0 && !window.confirm('还有 ' + un + ' 题未作答，确定交卷吗？')) return;
    }
    stopQuizTimer();
    var score = 0, right = 0, wrongIds = [], byType = {};
    quiz.qs.forEach(function (q) {
      var a = quiz.ans[q.id];
      var ok = false;
      if (a && a.sel.length) {
        if (q.t === 'multi') ok = a.sel.slice().sort().join('') === q.a.split('').sort().join('');
        else ok = a.sel[0] === q.a;
        a.ok = ok; a.revealed = true;
        mark(q.id, ok);
      }
      var t = byType[q.t] || (byType[q.t] = { right: 0, total: 0, score: 0, full: 0 });
      t.total++; t.full += quiz.scoreMap[q.t];
      if (ok) { right++; score += quiz.scoreMap[q.t]; t.right++; t.score += quiz.scoreMap[q.t]; }
      else wrongIds.push(q.id);
    });
    var used = Math.min(quiz.total, quiz.time * 60 - quiz.left);
    quiz.finished = true;
    quiz.result = { score: Math.min(score, quiz.total), correct: right, count: quiz.qs.length, wrongIds: wrongIds, byType: byType, used: quiz.time * 60 - quiz.left, ts: Date.now(), auto: !!auto };
    attempts.push({ kind: 'exam', id: quiz.id, title: quiz.title, score: quiz.result.score, total: quiz.total, correct: right, count: quiz.qs.length, ts: Date.now() });
    saveAttempts();
    renderQuiz(); window.scrollTo({ top: 0, behavior: 'auto' });
  }
  function quizRedoWrong() {
    if (!quiz || !quiz.result) return;
    var ids = quiz.result.wrongIds;
    if (!ids.length) return;
    quiz = { kind: 'set', mode: 'practice', id: 'redo', title: '错题重练', sub: '来自上一轮做错或未作答的题', qs: ids.map(function (id) { return QBY[id]; }), i: 0, ans: {}, finished: false, started: Date.now(), reviewOnlyWrong: true };
    renderQuiz(); window.scrollTo({ top: 0, behavior: 'auto' });
  }
  function quizResultHTML() {
    var r = quiz.result;
    var isExam = quiz.mode === 'exam';
    var rate = isExam ? Math.round(r.score / quiz.total * 100) : (r.answered ? Math.round(r.correct / r.answered * 100) : 0);
    var title = isExam ? (r.score >= 90 ? '稳了，继续保持' : r.score >= 80 ? '不错，再补漏洞' : r.score >= 60 ? '及格线上，还能再提' : '基础还不牢，回去背') : (rate >= 90 ? '这一套基本拿下' : rate >= 70 ? '还行，错的再看一遍' : '错的有点多，重刷一轮');
    var stats = isExam
      ? '<div class="r-stats"><div><b>' + r.score + '</b><span>得分 / ' + quiz.total + '</span></div><div><b>' + r.correct + '</b><span>答对题数</span></div><div><b>' + (r.count - r.correct) + '</b><span>错题 / 未答</span></div><div><b>' + fmtTime(r.used) + '</b><span>用时</span></div></div>'
      : '<div class="r-stats"><div><b>' + r.correct + '</b><span>答对</span></div><div><b>' + (r.answered - r.correct) + '</b><span>答错</span></div><div><b>' + (r.count - r.answered) + '</b><span>未作答</span></div><div><b>' + rate + '%</b><span>正确率</span></div></div>';
    var typeLine = '';
    if (isExam && r.byType) {
      typeLine = '<div class="r-stats" style="margin-top:2px">' + ['single', 'multi', 'judge'].map(function (t) {
        var x = r.byType[t]; if (!x) return '';
        return '<div><b>' + x.score + ' / ' + x.full + '</b><span>' + TYPE[t] + ' ' + x.right + '/' + x.total + '</span></div>';
      }).join('') + '</div>';
    }
    var wrongSet = {}; (r.wrongIds || []).forEach(function (id) { wrongSet[id] = 1; });
    var list = quiz.qs.filter(function (q) { return !quiz.reviewOnlyWrong || wrongSet[q.id]; }).map(function (q, i) {
      var idx = quiz.qs.indexOf(q) + 1;
      return reviewItemHTML(q, quiz.ans[q.id] || { sel: [], ok: false }, '第 ' + idx + ' 题');
    }).join('');
    var wrongCount = (r.wrongIds || []).length;
    return '<div class="result"><div class="r-title">' + esc(quiz.title) + ' · ' + (isExam ? '成绩单' : '练习完成') + '</div>' +
      (isExam ? '<div class="score-big">' + r.score + '<small> / ' + quiz.total + ' 分</small></div>' : '<div class="score-big">' + rate + '<small>% 正确率</small></div>') +
      '<div class="r-sub" style="margin-top:6px">' + title + (r.auto ? '（时间到，已自动交卷）' : '') + '</div>' + stats + typeLine + '</div>' +
      '<div class="row no-print" style="margin-bottom:16px"><a class="btn" href="#/' + (isExam ? 'exams' : 'sets') + '">← 返回' + (isExam ? '验收列表' : '套卷列表') + '</a>' +
      (wrongCount ? '<button class="btn pri" data-act="quiz-redo-wrong">重做错题（' + wrongCount + ' 题）</button>' : '') +
      (wrongCount ? '<button class="btn sm ghost" data-act="quiz-toggle-review" style="margin-left:auto">' + (quiz.reviewOnlyWrong ? '显示全部 ' + r.count + ' 题解析' : '只看错题（' + wrongCount + '）') + '</button>' : '') + '</div>' +
      '<div class="sec-title"><span class="n">解析</span>' + (quiz.reviewOnlyWrong ? '错题回顾' : '全部题目解析') + '</div>' + (list || '<div class="empty"><strong>没有错题</strong>这一套全对，漂亮。</div>');
  }
  function quizHTML() {
    var q = quiz.qs[quiz.i];
    var a = quiz.ans[q.id] || { sel: [], ok: null, revealed: false };
    var isExam = quiz.mode === 'exam';
    var practiceRevealed = !isExam && (a.ok != null || (q.t === 'fill' && a.revealed));
    var ac = quizAnswerCount();
    var nav = quiz.qs.map(function (qq, i) {
      var x = quiz.ans[qq.id];
      var cls = '';
      if (isExam) { if (x && x.sel.length) cls = 'done'; }
      else if (x && x.ok === true) cls = 'ok';
      else if (x && x.ok === false) cls = 'bad';
      else if (x && x.revealed && qq.t === 'fill' && x.ok == null) cls = 'done';
      else if (x && x.sel.length) cls = 'done';
      if (i === quiz.i) cls += ' cur';
      return '<button type="button" class="' + cls + '" data-act="quiz-goto" data-i="' + i + '" aria-label="第' + (i + 1) + '题">' + (i + 1) + '</button>';
    }).join('');
    var card = '<div class="qcard">' + qMeta(q) + '<div class="qstem">' + stemHTML(q) + '</div>' +
      optionsHTML(q, a.sel, practiceRevealed, !isExam && (a.ok != null || (q.t === 'fill' && a.revealed && a.ok != null)));
    if (q.t === 'fill') {
      if (isExam) { /* exams have no fill */ }
      else if (!a.revealed) {
        card += '<div class="fill-row"><button class="btn" data-act="reveal">显示答案</button><span class="soft small">先默写，再对答案，最后自评</span></div>';
      } else {
        card += '<div class="answerbox">参考答案：<b>' + esc(q.a) + '</b></div>';
        if (a.ok == null) card += '<div class="qfb info"><span>对照参考答案，你写对了吗？</span><span class="ans"><button class="btn sm" data-act="self-ok">我答对了</button><button class="btn sm" data-act="self-bad">没答对</button></span></div>';
        else card += '<div class="qfb ' + (a.ok ? 'ok' : 'bad') + '"><strong>' + (a.ok ? '已记为会了' : '已记为不会，并加入错题本') + '</strong></div>';
      }
    }
    if (q.t === 'multi' && !isExam && a.ok == null) {
      card += '<div class="qact"><span class="soft small">多选题：选全才得分</span><button class="btn pri" data-act="submit"' + (a.sel.length ? '' : ' disabled') + '>提交答案</button></div>';
    }
    if (!isExam && a.ok != null) {
      card += '<div class="qfb ' + (a.ok ? 'ok' : 'bad') + '"><strong>' + (a.ok ? '答对了' : '答错了') + '</strong><span>' + (a.ok ? '' : '正确答案：' + esc(answerText(q)) + '，已加入错题本。') + '</span></div>';
    }
    card += '</div>';
    var side = '<aside class="quiz-side"><div class="side-card nav-card"><h4>答题卡</h4><div class="qnav">' + nav + '</div>' +
      '<div class="legend">' + (isExam ? '<span><i style="background:var(--wash);border:1px solid var(--line)"></i>已答</span><span><i style="background:var(--sheet);border:1px solid var(--line)"></i>未答</span>' : '<span><i style="background:var(--green-wash);border:1px solid var(--green)"></i>答对</span><span><i style="background:var(--red-wash);border:1px solid var(--red)"></i>答错</span><span><i style="background:var(--wash);border:1px solid var(--line)"></i>已看</span><span><i style="background:var(--sheet);border:1px solid var(--line)"></i>未答</span>') + '</div></div>' +
      '<div class="side-card"><h4>本轮</h4><div class="soft small" style="line-height:1.9">已答 <b class="mono">' + ac.answered + '</b> / ' + quiz.qs.length + (isExam ? '' : '<br>答对 <b class="mono" style="color:var(--green)">' + ac.right + '</b> · 答错 <b class="mono" style="color:var(--red)">' + ac.wrong + '</b>') + '</div></div></aside>';
    var bar = '<div class="quiz-bar"><a class="crumb" style="margin:0" href="#/' + (isExam ? 'exams' : 'sets') + '">← 退出</a>' +
      '<span class="qcount">第 ' + (quiz.i + 1) + ' / ' + quiz.qs.length + ' 题</span>' +
      '<div class="pbar-line"><i style="width:' + Math.round((quiz.i + 1) / quiz.qs.length * 100) + '%"></i></div>' +
      (isExam ? '<span class="timer" id="timer">剩余 ' + fmtTime(quiz.left) + '</span>' : '') +
      '<button class="btn sm ' + (isExam ? 'pri' : '') + '" data-act="quiz-finish">' + (isExam ? '交卷' : '完成练习') + '</button></div>';
    var navbtns = '<div class="quiz-navbtns"><button class="btn sm" data-act="quiz-prev"' + (quiz.i === 0 ? ' disabled' : '') + '>← 上一题</button>' +
      (quiz.i < quiz.qs.length - 1 ? '<button class="btn sm pri" data-act="quiz-next">下一题 →</button>' : '<button class="btn sm pri" data-act="quiz-finish">' + (isExam ? '交卷' : '完成练习') + '</button>') +
      '<span class="grow"></span><span class="soft small">' + esc(quiz.title) + '</span></div>';
    return '<div class="page-head no-print" style="margin-bottom:14px"><div class="crumb"><a href="#/">首页</a><span>/</span><a href="#/' + (isExam ? 'exams' : 'sets') + '">' + (isExam ? '验收' : '套卷') + '</a><span>/</span><span>' + esc(quiz.title) + '</span></div></div>' +
      '<div class="quiz"><div class="quiz-main">' + bar + card + navbtns + '</div>' + side + '</div>';
  }
  function renderQuiz() {
    if (!quiz) return;
    var main = document.getElementById('main');
    var y = window.scrollY;
    main.innerHTML = quiz.finished ? quizResultHTML() : quizHTML();
    if (quiz.finished) window.scrollTo({ top: 0, behavior: 'auto' }); else if (quiz.keepScroll) window.scrollTo({ top: y, behavior: 'auto' });
  }

  /* ---------------- 套卷 / 验收 列表 ---------------- */
  function setsHTML() {
    var mix = SETS.filter(function (s) { return s.group === 'mix'; });
    var types = SETS.filter(function (s) { return s.group === 'type'; });
    var chap = SETS.filter(function (s) { return s.group === 'chapter'; });
    return '<div class="page-head"><div class="crumb"><a href="#/">首页</a><span>/</span><span>套卷</span></div>' +
      '<h1>套卷</h1><p class="sub">分章练习按 16 讲切好；题型专项只练一种题；综合卷按期末卷面结构混合抽题。</p></div>' +
      '<div class="sec-title"><span class="n">综合</span>综合卷</div><div class="card-grid cols-3">' + mix.map(setCard).join('') + '</div>' +
      '<div class="sec-title"><span class="n">题型</span>题型专项</div><div class="card-grid cols-4">' + types.map(setCard).join('') + '</div>' +
      '<div class="sec-title"><span class="n">分章</span>分章专项</div><div class="card-grid cols-4">' + chap.map(setCard).join('') + '</div>';
  }
  function examsHTML() {
    return '<div class="page-head"><div class="crumb"><a href="#/">首页</a><span>/</span><span>验收</span></div>' +
      '<h1>验收卷</h1><p class="sub">90 分钟、100 分、自动评分。25 道单选（每题 2 分）+ 10 道多选（每题 3 分）+ 10 道判断（每题 2 分），交卷后才看解析。</p></div>' +
      '<div class="card-grid cols-2">' + EXAMS.map(examCard).join('') + '</div>' +
      '<div class="cram-card" style="margin-top:20px"><h2 style="font-size:1.05rem">考试须知</h2><div class="soft small" style="line-height:1.9">· 开始后计时，时间到自动交卷；中途退出不保存本次作答。<br>· 多选必须选全才得分，少选、错选不得分；判断题按“正确 / 错误”计分。<br>· 交卷后自动把答错和未作答的题纳入错题本，可在“错题”里重刷。<br>· 成绩与历史最好分保存在本机浏览器，不会上传。</div></div>';
  }

  /* ---------------- 错题本 ---------------- */
  function wrongList() {
    return BANK.filter(function (q) { return prog[q.id] && prog[q.id].r === 0; });
  }
  function wrongHTML() {
    var list = wrongList();
    var body = list.length ? list.map(function (q) {
      return '<div class="review-item">' +
        '<div class="qmeta"><span class="qtag ' + TYPE_CLS[q.t] + '">' + TYPE[q.t] + '</span><span class="qtag">' + lecLabel(q.l) + '</span><span class="qtag">错 ' + (prog[q.id].n || 1) + ' 次</span>' +
        '<button class="btn sm ghost" style="margin-left:auto" data-act="remove-wrong" data-qid="' + q.id + '">移出错题本</button></div>' +
        '<div class="rq">' + stemHTML(q) + '</div>' + reviewOptsHTML(q, { sel: [], ok: false }) +
        '<div class="ra">正确答案：<span class="yes">' + esc(answerText(q)) + '</span></div></div>';
    }).join('') : '<div class="empty"><strong>错题本还是空的</strong>做错的题会自动收进来；现在去 <a href="#/feed">抖题</a> 或 <a href="#/sets">套卷</a> 练几道。</div>';
    return '<div class="page-head"><div class="crumb"><a href="#/">首页</a><span>/</span><span>错题</span></div>' +
      '<h1>错题本</h1><p class="sub">这里只显示“最近一次答错”的题。同一道题再次答对，会自动移出。</p></div>' +
      '<div class="row no-print" style="margin-bottom:16px"><span class="cram-prog">' + list.length + ' 道错题</span>' +
      '<span class="grow"></span><a class="btn pri sm" href="#/feed?mode=wrong">重刷错题</a>' +
      (list.length ? '<button class="btn sm danger" data-act="clear-wrong">清空错题本</button>' : '') + '</div>' + body;
  }

  /* ---------------- 路由与渲染 ---------------- */
  var view = { name: 'home' };
  var pendingExternalSet = null; // 错题重练等
  function parseHash() {
    var raw = location.hash.replace(/^#/, '') || '/';
    var qi = raw.indexOf('?');
    var pathPart = qi >= 0 ? raw.slice(0, qi) : raw;
    var queryPart = qi >= 0 ? raw.slice(qi + 1) : '';
    var seg = pathPart.split('/').filter(Boolean);
    var query = {};
    queryPart.split('&').forEach(function (kv) { if (!kv) return; var p = kv.split('='); query[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); });
    return { seg: seg, query: query };
  }
  function notFoundHTML() {
    return '<div class="empty"><strong>没有这个页面</strong>可能是链接过期了。<div style="margin-top:10px"><a class="btn pri" href="#/">回首页</a></div></div>';
  }
  function setActiveNav(key) {
    var links = document.querySelectorAll('.nav a[data-nav]');
    Array.prototype.forEach.call(links, function (a) { if (a.getAttribute('data-nav') === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }
  function render() {
    var main = document.getElementById('main');
    var r = parseHash(), seg = r.seg;
    // 离开页面时清理答题器
    stopQuizTimer();
    quiz = null;
    main.classList.remove('cram-mode');
    var html = '', navKey = '';
    if (!seg.length) { view = { name: 'home' }; html = homeHTML(); }
    else if (seg[0] === 'cram') { view = { name: 'cram' }; navKey = 'cram'; html = cramHTML(); }
    else if (seg[0] === 'learn' && !seg[1]) { view = { name: 'learn' }; navKey = 'learn'; html = learnHTML(); }
    else if (seg[0] === 'learn' && seg[1]) {
      var m = /^l(\d{1,2})$/.exec(seg[1]);
      var l = m ? LEC[+m[1]] : null;
      if (l) { view = { name: 'learn-detail', lec: l.no }; navKey = 'learn'; html = learnDetailHTML(l); } else html = notFoundHTML();
    }
    else if (seg[0] === 'essays') {
      view = { name: 'essays' }; navKey = 'essays';
      openEssay = seg[1] ? +seg[1] : 0;
      if (openEssay) { essayFilter.l = 0; essayFilter.q = ''; }
      html = essaysHTML();
    }
    else if (seg[0] === 'feed') {
      view = { name: 'feed' }; navKey = 'feed';
      if (r.query.type) feed.type = r.query.type;
      if (r.query.mode) feed.mode = r.query.mode;
      feedReset(true);
      html = feedHTML();
    }
    else if (seg[0] === 'sets') { view = { name: 'sets' }; navKey = 'sets'; html = setsHTML(); }
    else if (seg[0] === 'set' && seg[1]) {
      view = { name: 'quiz' }; navKey = 'sets';
      if (startSet(seg[1])) html = quizHTML(); else html = notFoundHTML();
    }
    else if (seg[0] === 'exams') { view = { name: 'exams' }; navKey = 'exams'; html = examsHTML(); }
    else if (seg[0] === 'exam' && seg[1]) {
      view = { name: 'quiz' }; navKey = 'exams';
      if (startExam(seg[1])) html = quizHTML(); else html = notFoundHTML();
    }
    else if (seg[0] === 'wrong') { view = { name: 'wrong' }; navKey = 'wrong'; html = wrongHTML(); }
    else html = notFoundHTML();
    main.innerHTML = html;
    setActiveNav(navKey);
    if (view.name === 'feed') refreshFeedBody();
    window.scrollTo({ top: 0, behavior: 'auto' });
    var after = view.name === 'essays' && openEssay ? document.getElementById('essay-' + openEssay) : null;
    if (after) setTimeout(function () { after.scrollIntoView({ block: 'start', behavior: 'auto' }); }, 30);
  }

  /* ---------------- 事件 ---------------- */
  function onMainClick(e) {
    var t = e.target.closest('[data-opt],[data-act],[data-cram]');
    if (!t) return;

    if (t.hasAttribute('data-cram')) {
      var key = t.getAttribute('data-cram');
      if (cramDone[key]) delete cramDone[key]; else cramDone[key] = true;
      saveCram();
      t.setAttribute('aria-pressed', cramDone[key] ? 'true' : 'false');
      updateCramProgress();
      return;
    }
    if (t.hasAttribute('data-opt')) {
      var k = t.getAttribute('data-opt');
      if (view.name === 'feed') feedSelect(k);
      else if (view.name === 'quiz') { quizOption(k); }
      return;
    }
    var act = t.getAttribute('data-act');
    if (!act) return;
    switch (act) {
      case 'print': window.print(); break;
      case 'cram-reset':
        if (window.confirm('确定清空“已背”勾选记录吗？')) { cramDone = {}; saveCram(); render(); }
        break;
      case 'learn-tag':
        learnTag = t.getAttribute('data-tag'); render();
        break;
      case 'essay-lec':
        essayFilter.l = +t.getAttribute('data-lec');
        Array.prototype.forEach.call(document.querySelectorAll('[data-act="essay-lec"]'), function (b) { b.setAttribute('aria-pressed', +b.getAttribute('data-lec') === essayFilter.l ? 'true' : 'false'); });
        var el = document.getElementById('essayList'); if (el) el.innerHTML = essayListHTML();
        break;
      case 'feed-type': feed.type = t.getAttribute('data-v'); feedReset(true); refreshFeedBody(); break;
      case 'feed-mode': feed.mode = t.getAttribute('data-v'); feedReset(true); refreshFeedBody(); break;
      case 'feed-next': feedNext(); break;
      case 'submit':
        if (view.name === 'feed') { feedRevealResult(); }
        else if (view.name === 'quiz' && quiz) {
          var sq = quiz.qs[quiz.i], sa = ansOf(sq);
          if (sq.t === 'multi' && sa.ok == null && sa.sel.length) { sa.revealed = true; quizEvaluate(sq); renderQuiz(); }
        }
        break;
      case 'reveal':
        if (view.name === 'feed') { var rq = feedCurrent(); if (rq) { feed.answered = true; feed.revealed = true; feed.ok = null; refreshFeedBody(); } }
        else if (view.name === 'quiz' && quiz) { var q = quiz.qs[quiz.i]; ansOf(q).revealed = true; renderQuiz(); }
        break;
      case 'self-ok': case 'self-bad':
        var ok = act === 'self-ok';
        if (view.name === 'feed') {
          var fq = feedCurrent(); feed.answered = true; feed.ok = ok; feed.count++; if (ok) feed.correct++; mark(fq.id, ok); refreshFeedBody();
        } else if (view.name === 'quiz' && quiz) {
          var qq = quiz.qs[quiz.i]; var aa = ansOf(qq); aa.ok = ok; aa.revealed = true; mark(qq.id, ok); renderQuiz();
        }
        break;
      case 'feed-restart': feedReset(true); refreshFeedBody(); break;
      case 'quiz-next': quizNext(); break;
      case 'quiz-prev': quizPrev(); break;
      case 'quiz-goto': quizGoto(+t.getAttribute('data-i')); break;
      case 'quiz-finish':
        if (quiz) { if (quiz.mode === 'exam') submitExam(false); else finishPractice(); }
        break;
      case 'quiz-redo-wrong': quizRedoWrong(); break;
      case 'quiz-toggle-review':
        if (quiz) { quiz.reviewOnlyWrong = !quiz.reviewOnlyWrong; renderQuiz(); }
        break;
      case 'remove-wrong':
        var qid = t.getAttribute('data-qid');
        if (prog[qid]) { delete prog[qid]; saveProg(); }
        render();
        break;
      case 'clear-wrong':
        if (window.confirm('确定清空错题本吗？所有“不会”的记录都会删除。')) {
          Object.keys(prog).forEach(function (id) { if (prog[id].r === 0) delete prog[id]; });
          saveProg(); render();
        }
        break;
    }
  }
  function onMainInput(e) {
    if (e.target && e.target.id === 'essaySearch') {
      essayFilter.q = e.target.value;
      var el = document.getElementById('essayList');
      if (el) el.innerHTML = essayListHTML();
    }
  }
  function onKey(e) {
    if (view.name === 'feed') { feedKey(e); return; }
    if (view.name === 'quiz' && quiz && !quiz.finished && !/input|textarea|select/i.test((e.target.tagName || ''))) {
      var map = { '1': 'A', '2': 'B', '3': 'C', '4': 'D', '5': 'E', 'a': 'A', 'b': 'B', 'c': 'C', 'd': 'D', 'e': 'E', 'A': 'A', 'B': 'B', 'C': 'C', 'D': 'D', 'E': 'E' };
      var q = quiz.qs[quiz.i];
      if (e.key === 'ArrowRight') { e.preventDefault(); quizNext(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); quizPrev(); return; }
      var k = map[e.key];
      if (k) {
        if (q.t === 'judge') { if (e.key === '1' || e.key === 'A' || e.key === 'a') { e.preventDefault(); quizOption('T'); } else if (e.key === '2' || e.key === 'B' || e.key === 'b') { e.preventDefault(); quizOption('F'); } return; }
        if (q.t === 'single' || q.t === 'multi') { if ('ABCDE'.indexOf(k) < q.o.length) { e.preventDefault(); quizOption(k); } }
      }
    }
  }
  function initTheme() {
    var btn = document.getElementById('themeBtn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var cur = document.documentElement.dataset.theme;
      var isDark = cur ? cur === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
      var next = isDark ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('xss.theme', next); } catch (e) {}
    });
  }
  function init() {
    var main = document.getElementById('main');
    main.addEventListener('click', onMainClick);
    main.addEventListener('input', onMainInput);
    document.addEventListener('keydown', onKey);
    initTheme();
    window.addEventListener('hashchange', render);
    window.addEventListener('beforeunload', function (e) {
      if (quiz && quiz.mode === 'exam' && !quiz.finished) { e.preventDefault(); e.returnValue = ''; return ''; }
    });
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
