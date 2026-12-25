(function () {
  "use strict";

  var CATEGORIES = TAX_DATA.CATEGORIES;
  var KANI_TYPES = TAX_DATA.KANI_TYPES;
  var ITEMS = TAX_DATA.ITEMS;
  var CFA_BY_ID = {};
  TAX_DATA.CFA_ARTICLES.forEach(function (a) {
    CFA_BY_ID[a.id] = a;
  });
  var CAT_ORDER = ["k10", "k8", "hi", "fu", "men"];
  var NTA = typeof NTA_DATA !== "undefined" ? NTA_DATA : { FETCHED_AT: "", TYPES: {}, ARTICLES: [] };
  var TSUTATSU = typeof TSUTATSU_DATA !== "undefined" ? TSUTATSU_DATA : { FETCHED_AT: "", TYPES: {}, ARTICLES: [] };
  var KANI = typeof KANI_DATA !== "undefined" ? KANI_DATA : { FETCHED_AT: "", SOURCES: [], TYPES: {}, ENTRIES: [] };
  var INVOICE = typeof INVOICE_DATA !== "undefined" ? INVOICE_DATA : { FETCHED_AT: "", OVERVIEW: [], QA: [] };
  var invArticles = INVOICE.QA.map(function (q) {
    return {
      type: "qa",
      no: q.no,
      title: q.title,
      category: q.category,
      question: q.question,
      summary: q.summary,
      revised: q.revised,
      url: q.url,
    };
  });
  var docTabs = {}; // 通達・国税庁の記事・インボイスQ&Aのタブ（横断検索から開く）
  var ARTICLE_BY_URL = {};
  NTA.ARTICLES.forEach(function (a) {
    ARTICLE_BY_URL[a.url] = a;
  });

  var state = { q: "", cat: "", account: "" };

  // 件数の表示。言い方を変えて探した結果（検索語どおりには見つからなかった）ときはその旨を添える
  function countText(results) {
    return results.length + " 件" + (results.approx ? "（そのままの言葉では見つからなかったため、言葉を区切って近いものを表示しています）" : "");
  }

  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      if (key === "text") node.textContent = attrs[key];
      else if (key === "class") node.className = attrs[key];
      else node.setAttribute(key, attrs[key]);
    });
    (children || []).forEach(function (child) {
      if (child) node.appendChild(child);
    });
    return node;
  }

  function badge(cat) {
    return el("span", { class: "badge badge-" + cat, text: CATEGORIES[cat].short });
  }

  /* ---------- 辞書 ---------- */

  function buildFilters() {
    var chips = $("cat-filters");
    var all = [{ code: "", label: "すべて" }].concat(
      CAT_ORDER.map(function (code) {
        return { code: code, label: CATEGORIES[code].short };
      })
    );
    all.forEach(function (c) {
      var btn = el("button", {
        class: "chip" + (c.code ? " chip-" + c.code : "") + (c.code === state.cat ? " is-active" : ""),
        type: "button",
        "data-cat": c.code,
        "aria-pressed": String(c.code === state.cat),
        text: c.label,
      });
      btn.addEventListener("click", function () {
        state.cat = c.code;
        Array.prototype.forEach.call(chips.children, function (b) {
          var active = b.getAttribute("data-cat") === state.cat;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-pressed", String(active));
        });
        render();
      });
      chips.appendChild(btn);
    });

    var accounts = {};
    ITEMS.forEach(function (item) {
      item.accounts.forEach(function (a) {
        accounts[a] = true;
      });
    });
    var select = $("account-filter");
    Object.keys(accounts)
      .sort(function (a, b) {
        return a.localeCompare(b, "ja");
      })
      .forEach(function (a) {
        select.appendChild(el("option", { value: a, text: a }));
      });
    select.addEventListener("change", function () {
      state.account = select.value;
      render();
    });
  }

  function articleLabel(a) {
    return (a.type === "taxanswer" ? "No." + a.no + " " : "") + a.title;
  }

  /* ---------- 文章の中の条文番号 → 法令タブへのリンク ---------- */

  var LAW_KEY_PANEL = { hou: "law", rei: "lawrei", kisoku: "lawkisoku", sochi: "lawsochi", sochirei: "lawsochirei", sochikisoku: "lawsochikisoku" };
  var LAW_NAMES = {
    hou: "消費税法",
    rei: "消費税法施行令",
    kisoku: "消費税法施行規則",
    sochi: "租税特別措置法",
    sochirei: "租税特別措置法施行令",
    sochikisoku: "租税特別措置法施行規則",
  };
  // 租税特別措置法の本文では「法」「令」「規則」は租税特別措置法・同施行令・同施行規則
  var SOCHI_ABBREV = [["規則", "sochikisoku"], ["令", "sochirei"], ["法", "sochi"]];

  function lawHash(law, no) {
    return "#law-" + law + "-" + encodeURIComponent(no);
  }

  // 文章を、条文番号をリンクにした要素の配列にする（ctx は js/lawref.js の説明を参照）
  function linkLaws(text, ctx) {
    if (typeof LawRef === "undefined" || typeof TAX_LAW_INDEX === "undefined") return [document.createTextNode(text)];
    return LawRef.split(text, ctx, TAX_LAW_INDEX).map(function (seg) {
      if (!seg.law) return document.createTextNode(seg.text);
      return el("a", {
        class: "law-ref",
        href: lawHash(seg.law, seg.no),
        "data-law": seg.law,
        "data-no": seg.no,
        title: LAW_NAMES[seg.law] + " " + seg.label + "（" + seg.title + "）",
        text: seg.text,
      });
    });
  }

  // 条文番号をリンクにした段落などの要素
  function linkedEl(tag, attrs, text, ctx) {
    return el(tag, attrs, ctx ? linkLaws(text, ctx) : [document.createTextNode(text)]);
  }

  function externalLink(url, text, cls) {
    return el("a", { href: url, target: "_blank", rel: "noopener", class: cls || "", text: text });
  }

  function renderRefs(item) {
    if (!item.refs || !item.refs.length) return null;
    var list = el("ul", { class: "refs" });
    item.refs.forEach(function (url) {
      var a = ARTICLE_BY_URL[url];
      var label = a ? NTA.TYPES[a.type].label + "　" + articleLabel(a) : url;
      list.appendChild(el("li", {}, [externalLink(url, label)]));
    });
    return el("div", {}, [el("p", { class: "refs-title", text: "国税庁の関連記事" }), list]);
  }

  function renderCfaRefs(item) {
    if (!item.cfaRefs || !item.cfaRefs.length) return null;
    var list = el("ul", { class: "refs" });
    item.cfaRefs.forEach(function (id) {
      var a = CFA_BY_ID[id];
      if (a) list.appendChild(el("li", {}, [externalLink(a.url, a.title)]));
    });
    if (!list.children.length) return null;
    return el("div", {}, [el("p", { class: "refs-title", text: "こども家庭庁の関連記事" }), list]);
  }

  function renderExamples(item) {
    if (!item.examples || !item.examples.length) return null;
    var list = el("ul", { class: "examples" });
    item.examples.forEach(function (ex) {
      list.appendChild(el("li", { text: ex }));
    });
    return el("div", { class: "examples-block" }, [el("p", { class: "examples-title", text: "具体例" }), list]);
  }

  var KIHON_BY_NO = {};
  TSUTATSU.ARTICLES.forEach(function (a) {
    if (a.type === "kihon") KIHON_BY_NO[a.no] = a;
  });

  function renderTsutatsuRefs(item) {
    if (!item.tsutatsu || !item.tsutatsu.length) return null;
    var list = el("ul", { class: "refs" });
    item.tsutatsu.forEach(function (no) {
      var a = KIHON_BY_NO[no];
      if (!a) return;
      list.appendChild(el("li", {}, [externalLink(a.url, "基本通達　" + a.no + " " + a.title)]));
    });
    if (!list.children.length) return null;
    return el("div", {}, [el("p", { class: "refs-title", text: "関連する通達" }), list]);
  }

  // 簡易課税の事業区分（この取引を売上げとして行った場合の区分とみなし仕入率）
  function renderKani(item) {
    var children = [el("p", { class: "examples-title", text: "簡易課税の事業区分" })];
    if (item.kani && item.kani.length) {
      var list = el("ul", { class: "kani" });
      item.kani
        .map(function (row, i) {
          return { type: row[0], text: row[1], i: i };
        })
        .sort(function (a, b) {
          return a.type - b.type || a.i - b.i;
        })
        .forEach(function (row) {
          var t = KANI_TYPES[row.type];
          list.appendChild(
            el("li", { class: "kani-row" }, [
              el("span", { class: "kani-type kani-" + row.type }, [
                el("span", { text: t.label.replace("事業", "") + " " + t.rate }),
                el("span", { class: "kani-kind", text: t.kind }),
              ]),
              el("span", { class: "kani-text", text: row.text }),
            ])
          );
        });
      children.push(list);
      children.push(
        el("p", { class: "kani-note" }, [
          externalLink("https://www.nta.go.jp/taxes/shiraberu/taxanswer/shohi/6509.htm", "事業区分の考え方（タックスアンサー No.6509）"),
        ])
      );
    }
    var note = item.kaniNote;
    if (!note && (item.cat === "hi" || item.cat === "fu")) {
      note = CATEGORIES[item.cat].short + "の取引は課税売上げに当たらないため、簡易課税の事業区分の対象外です（みなし仕入率の計算に含めません）。";
    }
    if (note) children.push(el("p", { class: "kani-note", text: note }));
    if (children.length === 1) return null;
    return el("div", { class: "examples-block" }, children);
  }

  function renderItem(item) {
    var body = el("div", { class: "item-body" }, [
      el("p", { class: "item-desc", text: item.desc }),
      renderExamples(item),
      renderKani(item),
      item.note ? el("p", { class: "item-note", text: item.note }) : null,
      el("dl", { class: "item-meta" }, [
        el("dt", { text: "勘定科目" }),
        el("dd", { text: item.accounts.join("、") }),
        item.keywords.length ? el("dt", { text: "関連語" }) : null,
        item.keywords.length ? el("dd", { text: item.keywords.join("、") }) : null,
      ]),
      renderTsutatsuRefs(item),
      renderRefs(item),
      renderCfaRefs(item),
    ]);
    var summary = el("summary", { class: "item-head" }, [
      badge(item.cat),
      el("span", { class: "item-name", text: item.name }),
    ]);
    return el("li", { class: "item item-" + item.cat }, [el("details", {}, [summary, body])]);
  }

  function render() {
    var results = TaxSearch.search(ITEMS, state.q, { cat: state.cat, account: state.account });
    var list = $("results");
    list.textContent = "";
    results.forEach(function (item) {
      list.appendChild(renderItem(item));
    });
    if (!results.length) {
      list.appendChild(
        el("li", { class: "empty" }, [
          el("p", { text: "該当する項目が見つかりませんでした。" }),
          el("p", { text: "別の言い方や勘定科目名で検索するか、「判定フロー」タブで判定してみてください。" }),
        ])
      );
    }
    // 1件だけヒットしたら開いておく
    if (results.length === 1) list.querySelector("details").open = true;
    $("count").textContent = countText(results) + (state.q.trim() ? "（法令・通達・国税庁の記事・インボイスQ&Aの検索結果は一覧の下にあります）" : "");
    renderCross();
  }

  /* ---------- 横断検索：法令・通達・国税庁の記事・インボイスQ&A ---------- */

  // 横断検索の語で、ほかのタブも探して件数と上位の項目を出す（押すとそのタブで開く）
  var CROSS_TOP = 3;
  var crossTimer = null;
  function crossSources() {
    var list = [];
    Object.keys(LAW_PANELS).forEach(function (panel) {
      list.push({ panel: panel, label: LAW_NAMES[LAW_PANELS[panel]], articles: lawArticles[panel], tab: lawTabs[panel], law: true });
    });
    list.push({ panel: "tsu", label: "消費税法基本通達", articles: TSUTATSU.ARTICLES, tab: docTabs.tsu });
    list.push({ panel: "nta", label: "国税庁の記事（タックスアンサー・質疑応答事例）", articles: NTA.ARTICLES, tab: docTabs.nta });
    list.push({ panel: "inv", label: "インボイスQ&A", articles: invArticles, tab: docTabs.inv });
    return list;
  }

  function crossLabel(src, a) {
    if (src.law) return a.label + "（" + a.title + "）";
    if (src.panel === "tsu") return a.no + " " + a.title;
    if (src.panel === "inv") return "問" + a.no + " " + a.title;
    return (a.type === "taxanswer" ? "No." : "事例 ") + a.no + " " + a.title;
  }

  function openCross(src, query, a) {
    showTab(src.panel);
    var go = function () {
      var tab = src.law ? lawTabs[src.panel] : src.tab;
      if (tab) tab.show(query, a ? a.no : "", "");
    };
    if (src.law) openLaw(src.panel, go);
    else go();
  }

  function renderCross() {
    var box = $("cross-results");
    if (!box) return;
    var q = state.q.trim();
    box.textContent = "";
    box.hidden = !q;
    if (!q) return;
    // 法令の条文は大きいので、横断検索で使うときに読み込む（読み込めたら出し直す）
    var waiting = Object.keys(LAW_PANELS).filter(function (panel) {
      return !lawArticles[panel];
    });
    if (waiting.length) {
      clearTimeout(crossTimer);
      crossTimer = setTimeout(function () {
        waiting.forEach(function (panel) {
          openLaw(panel, function () {
            if (state.q.trim()) renderCross();
          });
        });
      }, 300);
    }
    box.appendChild(el("h2", { class: "cross-title", text: "法令・通達・国税庁の記事・インボイスQ&Aの検索結果" }));
    var any = false;
    crossSources().forEach(function (src) {
      var head = el("div", { class: "cross-head" });
      var block = el("div", { class: "cross-block" }, [head]);
      box.appendChild(block);
      if (!src.articles) {
        head.appendChild(el("span", { class: "cross-name", text: src.label }));
        head.appendChild(el("span", { class: "cross-count", text: "読み込み中…" }));
        return;
      }
      var hits = TaxSearch.searchArticles(src.articles, q, {});
      head.appendChild(el("span", { class: "cross-name", text: src.label }));
      head.appendChild(el("span", { class: "cross-count", text: hits.length + " 件" + (hits.approx ? "（言い方を変えて探した結果）" : "") }));
      if (!hits.length) return;
      any = true;
      var more = el("button", { class: "btn btn-ghost cross-more", type: "button", text: "このタブですべて見る" });
      more.addEventListener("click", function () {
        openCross(src, q, null);
      });
      head.appendChild(more);
      var ul = el("ul", { class: "cross-list" });
      hits.slice(0, CROSS_TOP).forEach(function (a) {
        var b = el("button", { class: "cross-link", type: "button", text: crossLabel(src, a) });
        b.addEventListener("click", function () {
          openCross(src, q, a);
        });
        ul.appendChild(el("li", {}, [b]));
      });
      block.appendChild(ul);
    });
    if (!any && !waiting.length) box.appendChild(el("p", { class: "cross-none", text: "ほかのタブにも該当するものはありませんでした。" }));
  }

  /* ---------- 判定フロー ---------- */

  var FLOW = {
    start: {
      q: "その取引は国内で行われるものですか？",
      hint: "物品は引渡し時の所在地、サービスは提供地で判定します。海外での宿泊・仕入などは国外取引です。",
      yes: "business",
      no: "r_fu_abroad",
    },
    business: {
      q: "事業者が「事業として」行うものですか？",
      hint: "雇用契約に基づく給与の支払い、個人の生活用資産の売却などは事業に当たりません。",
      yes: "consideration",
      no: "r_fu_business",
    },
    consideration: {
      q: "反対給付としての「対価」を受け取る（支払う）取引ですか？",
      hint: "寄附金・祝金・補助金・配当・保険金・損害賠償金・罰金・税金などは対価に当たりません。",
      yes: "transfer",
      no: "deemed",
    },
    deemed: {
      q: "個人事業者の家事消費、または法人が役員へ資産を贈与するものですか？",
      hint: "これらは無償でも「みなし譲渡」として課税対象になります。",
      yes: "exempt",
      no: "r_fu_consideration",
    },
    transfer: {
      q: "資産の譲渡・貸付け、または役務（サービス）の提供ですか？",
      hint: "借入れ・預金の移動・立替金・減価償却などの会計処理は該当しません。",
      yes: "exempt",
      no: "r_fu_transfer",
    },
    exempt: {
      q: "非課税取引に当たりますか？",
      hint: "土地の譲渡・貸付け／有価証券／利子・保険料／切手・印紙・商品券／行政手数料／保険診療／介護・福祉／助産／火葬・埋葬／身体障害者用物品／学校の授業料等／教科書／住宅の家賃（1か月以上）",
      yes: "r_hi",
      no: "export",
    },
    export: {
      q: "輸出や国際取引として免税になるものですか？",
      hint: "商品の輸出／国際線・国際貨物輸送／国際通信・国際郵便／非居住者への役務提供（国内で便益を受けるものを除く）など",
      yes: "r_men",
      no: "reduced",
    },
    reduced: {
      q: "軽減税率の対象（飲食料品または新聞の定期購読）ですか？",
      hint: "酒類・外食（店内飲食）・ケータリングを除く飲食料品の譲渡、週2回以上発行される新聞の定期購読が対象です。",
      yes: "r_k8",
      no: "r_k10",
    },
    r_fu_abroad: { result: "fu", reason: "国外取引のため、国内の消費税の課税対象外です。" },
    r_fu_business: { result: "fu", reason: "事業として行う取引ではないため、課税対象外です。" },
    r_fu_consideration: { result: "fu", reason: "対価を得て行う取引ではないため、課税対象外です。" },
    r_fu_transfer: { result: "fu", reason: "資産の譲渡等に当たらないため、課税対象外です。" },
    r_hi: { result: "hi", reason: "課税対象の取引ですが、非課税取引に該当します。" },
    r_men: { result: "men", reason: "課税取引ですが、輸出免税等により税率0%となります。" },
    r_k8: { result: "k8", reason: "軽減税率（8%）が適用される課税取引です。" },
    r_k10: { result: "k10", reason: "標準税率（10%）が適用される課税取引です。" },
  };

  var flowHistory = [];

  function renderFlow() {
    var root = $("flow");
    root.textContent = "";

    var trail = el("ol", { class: "flow-trail" });
    flowHistory.forEach(function (step) {
      trail.appendChild(
        el("li", {}, [
          el("span", { text: FLOW[step.node].q }),
          el("strong", { text: step.answer ? "はい" : "いいえ" }),
        ])
      );
    });
    if (flowHistory.length) root.appendChild(trail);

    var current = flowHistory.length ? FLOW[flowHistory[flowHistory.length - 1].next] : FLOW.start;
    var card;
    if (current.result) {
      var cat = CATEGORIES[current.result];
      card = el("div", { class: "flow-card flow-result result-" + current.result }, [
        el("p", { class: "flow-step", text: "判定結果" }),
        el("h2", {}, [badge(current.result), el("span", { text: " " + cat.label })]),
        el("p", { text: current.reason }),
        el("p", { class: "flow-hint", text: cat.desc }),
      ]);
      var showBtn = el("button", { class: "btn", type: "button", text: "この区分の項目を辞書で見る" });
      showBtn.addEventListener("click", function () {
        state.cat = current.result;
        state.q = "";
        $("q").value = "";
        Array.prototype.forEach.call($("cat-filters").children, function (b) {
          var active = b.getAttribute("data-cat") === state.cat;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-pressed", String(active));
        });
        render();
        showTab("dict");
      });
      card.appendChild(el("div", { class: "flow-actions" }, [showBtn]));
    } else {
      var nodeKey = flowHistory.length ? flowHistory[flowHistory.length - 1].next : "start";
      var yes = el("button", { class: "btn btn-yes", type: "button", text: "はい" });
      var no = el("button", { class: "btn btn-no", type: "button", text: "いいえ" });
      yes.addEventListener("click", function () {
        flowHistory.push({ node: nodeKey, answer: true, next: current.yes });
        renderFlow();
      });
      no.addEventListener("click", function () {
        flowHistory.push({ node: nodeKey, answer: false, next: current.no });
        renderFlow();
      });
      card = el("div", { class: "flow-card" }, [
        el("p", { class: "flow-step", text: "質問 " + (flowHistory.length + 1) }),
        el("h2", { text: current.q }),
        el("p", { class: "flow-hint", text: current.hint }),
        el("div", { class: "flow-actions" }, [yes, no]),
      ]);
    }
    root.appendChild(card);

    if (flowHistory.length) {
      var back = el("button", { class: "btn btn-ghost", type: "button", text: "1つ戻る" });
      back.addEventListener("click", function () {
        flowHistory.pop();
        renderFlow();
      });
      var reset = el("button", { class: "btn btn-ghost", type: "button", text: "最初から" });
      reset.addEventListener("click", function () {
        flowHistory = [];
        renderFlow();
      });
      root.appendChild(el("div", { class: "flow-nav" }, [back, reset]));
    }
  }

  /* ---------- 区分の解説 ---------- */

  function renderGuide() {
    var root = $("guide-cats");
    CAT_ORDER.forEach(function (code) {
      var cat = CATEGORIES[code];
      var count = ITEMS.filter(function (i) {
        return i.cat === code;
      }).length;
      root.appendChild(
        el("div", { class: "guide-cat guide-" + code }, [
          el("h2", {}, [badge(code), el("span", { text: " " + cat.label })]),
          el("p", { text: cat.desc }),
          el("p", { class: "guide-meta", text: "税率：" + cat.rate + "　／　辞書の収録数：" + count + " 件" }),
        ])
      );
    });
  }

  /* ---------- 国税庁の記事・通達（共通の一覧） ---------- */

  var PAGE_SIZE = 50;

  /* ---------- 国税庁の記事の全文 ---------- */

  // js/nta-body.js（約1.3MB）は最初に記事を開いたとき・検索したときに読み込む
  var ntaBodyState = typeof NTA_BODIES !== "undefined" ? "loaded" : "idle";
  var ntaBodyWaiting = [];

  function loadNtaBodies(callback) {
    if (ntaBodyState === "loaded") return callback(true);
    if (ntaBodyState === "failed") return callback(false);
    ntaBodyWaiting.push(callback);
    if (ntaBodyState === "loading") return;
    ntaBodyState = "loading";
    var script = document.createElement("script");
    script.src = "js/nta-body.js";
    function done(ok) {
      ntaBodyState = ok ? "loaded" : "failed";
      if (ok) attachNtaFullText();
      var waiting = ntaBodyWaiting;
      ntaBodyWaiting = [];
      waiting.forEach(function (cb) {
        cb(ok);
      });
    }
    script.onload = function () {
      done(typeof NTA_BODIES !== "undefined");
    };
    script.onerror = function () {
      done(false);
    };
    document.head.appendChild(script);
  }

  function NTA_BODY(url) {
    return typeof NTA_BODIES !== "undefined" ? NTA_BODIES[url] : null;
  }

  // 本文を検索できるよう、各記事に本文の文字列（検索用に正規化したもの）を持たせる
  function attachNtaFullText() {
    NTA.ARTICLES.forEach(function (a) {
      var blocks = NTA_BODY(a.url);
      if (!blocks) return;
      a.fullNorm = TaxSearch.normalize(
        blocks
          .map(function (b) {
            if (b[0] === "t") {
              return b[1]
                .map(function (row) {
                  return row
                    .map(function (c) {
                      return c.x;
                    })
                    .join(" ");
                })
                .join(" ");
            }
            return b[b.length - 1];
          })
          .join(" ")
      );
    });
  }

  // 全文のブロック（scripts/build-nta.js の bodyBlocks）を表示用の要素にする。テキストは textContent で入れる
  var NTA_LAW_CTX = { self: null, abbrev: false };

  function renderArticleBlocks(blocks) {
    var box = el("div", { class: "article-body" });
    var list = null;
    blocks.forEach(function (b) {
      if (b[0] !== "li") list = null;
      if (b[0] === "h") {
        box.appendChild(el(b[1] <= 2 ? "h4" : "h5", { class: "article-h", text: b[2] }));
      } else if (b[0] === "p") {
        box.appendChild(linkedEl("p", { class: "article-p" }, b[1], NTA_LAW_CTX));
      } else if (b[0] === "li") {
        if (!list) {
          list = el("ul", { class: "article-ul" });
          box.appendChild(list);
        }
        list.appendChild(linkedEl("li", { class: "article-p" }, b[1], NTA_LAW_CTX));
      } else if (b[0] === "t") {
        var table = el("table", { class: "article-table" });
        b[1].forEach(function (row) {
          var tr = el("tr");
          row.forEach(function (c) {
            var attrs = {};
            if (c.r > 1) attrs.rowspan = String(c.r);
            if (c.c > 1) attrs.colspan = String(c.c);
            tr.appendChild(linkedEl(c.h ? "th" : "td", attrs, c.x, NTA_LAW_CTX));
          });
          table.appendChild(tr);
        });
        box.appendChild(el("div", { class: "article-table-wrap" }, [table]));
      }
    });
    return box;
  }

  /*
   * 国税庁の記事・通達の一覧タブを作る。
   * prefix : 要素IDの接頭辞（例：nta → #nta-q, #nta-results …）
   * data   : { TYPES, ARTICLES }
   * opts.noLabel(a) : 見出し行に出す番号・分類の文字列
   * opts.extra(a)   : 詳細に追加する要素の配列（任意）
   * opts.before(a)  : 詳細の本文の前に置く要素の配列（任意）
   * opts.hideTypes  : 種別が1つだけのとき種別ボタンを出さない
   * opts.fullText   : 全文の読み込み関数 load(callback)。指定すると、記事を開いたときに要旨の代わりに
   *                   全文を表示し、検索語を入れたときは本文も検索対象にする（任意）
   */
  function setupDocTab(prefix, data, opts) {
    var st = { q: "", type: "", category: "", limit: PAGE_SIZE };
    var chips = $(prefix + "-type-filters");
    var select = $(prefix + "-category-filter");

    [{ code: "", label: "すべて" }]
      .concat(
        Object.keys(data.TYPES).map(function (code) {
          return { code: code, label: data.TYPES[code].label };
        })
      )
      .forEach(function (t) {
        var btn = el("button", {
          class: "chip" + (t.code === st.type ? " is-active" : ""),
          type: "button",
          "data-type": t.code,
          "aria-pressed": String(t.code === st.type),
          text: t.label,
        });
        btn.addEventListener("click", function () {
          st.type = t.code;
          Array.prototype.forEach.call(chips.children, function (b) {
            var active = b.getAttribute("data-type") === st.type;
            b.classList.toggle("is-active", active);
            b.setAttribute("aria-pressed", String(active));
          });
          fillCategories();
          renderList(true);
        });
        chips.appendChild(btn);
      });
    if (opts.hideTypes) chips.hidden = true;
    select.addEventListener("change", function (e) {
      st.category = e.target.value;
      renderList(true);
    });
    $(prefix + "-q").addEventListener("input", function (e) {
      st.q = e.target.value;
      renderList(true);
      // 本文も検索できるよう、最初の検索で全文を読み込む（読み込めたら結果を出し直す）
      if (opts.fullText && st.q.trim() && !fullLoaded) {
        opts.fullText(function (ok) {
          if (ok && !fullLoaded) {
            fullLoaded = true;
            renderList(false);
          }
        });
      }
    });
    var fullLoaded = false;

    // 種別に応じて分類の選択肢を作り直す（国税庁の目次順）
    function fillCategories() {
      var seen = {};
      var cats = [];
      data.ARTICLES.forEach(function (a) {
        if (st.type && a.type !== st.type) return;
        var key = a.type + "|" + a.category;
        if (seen[key]) return;
        seen[key] = true;
        cats.push({ key: key, type: a.type, category: a.category });
      });
      select.textContent = "";
      select.appendChild(el("option", { value: "", text: "すべての分類" }));
      var found = false;
      cats.forEach(function (c) {
        if (c.key === st.category) found = true;
        var label = st.type ? c.category : data.TYPES[c.type].label + "：" + c.category;
        select.appendChild(el("option", { value: c.key, text: label }));
      });
      if (!found) st.category = "";
      select.value = st.category;
    }

    function renderOne(a) {
      var summary = el("summary", { class: "item-head article-head" }, [
        el("span", { class: "badge article-type", text: data.TYPES[a.type].label }),
        el("span", { class: "article-title" }, [
          el("span", { class: "article-no", text: opts.noLabel(a) }),
          el("span", { class: "item-name", text: a.title }),
        ]),
      ]);
      var summaryText = linkedEl("p", { class: "article-summary" }, a.summary, opts.lawCtx ? opts.lawCtx(a) : null);
      var full = opts.fullText || opts.body ? el("div", { class: "article-full" }) : null;
      var body = el(
        "div",
        { class: "item-body" },
        (opts.before ? opts.before(a) : []).concat([
          summaryText,
          full,
          el("p", {}, [externalLink(a.url, opts.linkLabel || "国税庁の原文を開く ↗", "article-link")]),
        ]).concat(opts.extra ? opts.extra(a) : [])
      );
      var details = el("details", {}, [summary, body]);
      if (full && opts.body) {
        // 開いたときに本文を組み立てる（全件を最初から作ると重いため）
        details.addEventListener("toggle", function () {
          if (!details.open || full.childNodes.length) return;
          summaryText.hidden = true;
          full.appendChild(opts.body(a));
          if (opts.onOpen) opts.onOpen(a, details);
        });
      } else if (full) {
        // 開いたときに全文を読み込んで、要旨と差し替える
        details.addEventListener("toggle", function () {
          if (!details.open || full.childNodes.length) return;
          full.appendChild(el("p", { class: "article-loading", text: "全文を読み込んでいます…" }));
          opts.fullText(function (ok) {
            full.textContent = "";
            var blocks = ok && NTA_BODY(a.url);
            if (!blocks) {
              full.appendChild(el("p", { class: "article-loading", text: "全文を読み込めませんでした。原文をご覧ください。" }));
              return;
            }
            summaryText.hidden = true;
            full.appendChild(renderArticleBlocks(blocks));
          });
        });
      }
      var li = el("li", { class: "item article" + (a.status ? " is-abolished" : "") }, [details]);
      li.setAttribute("data-no", a.no);
      return li;
    }

    function renderList(resetLimit) {
      if (resetLimit) st.limit = PAGE_SIZE;
      // 分類の値は「種別|分類」（種別をまたいで同名の分類があるため）
      var sep = st.category.indexOf("|");
      var results = TaxSearch.searchArticles(data.ARTICLES, st.q, {
        type: sep >= 0 ? st.category.slice(0, sep) : st.type,
        category: sep >= 0 ? st.category.slice(sep + 1) : "",
      });
      var list = $(prefix + "-results");
      list.textContent = "";
      results.slice(0, st.limit).forEach(function (a) {
        list.appendChild(renderOne(a));
      });
      if (!results.length) {
        list.appendChild(el("li", { class: "empty" }, [el("p", { text: "該当する項目が見つかりませんでした。" })]));
      }
      if (results.length > st.limit) {
        var more = el("button", {
          class: "btn btn-ghost more",
          type: "button",
          text: "さらに表示（残り " + (results.length - st.limit) + " 件）",
        });
        more.addEventListener("click", function () {
          st.limit += PAGE_SIZE;
          renderList(false);
        });
        list.appendChild(el("li", { class: "empty" }, [more]));
      }
      if (results.length === 1) list.querySelector("details").open = true;
      $(prefix + "-count").textContent = countText(results);
    }

    function setType(type) {
      st.type = type;
      Array.prototype.forEach.call(chips.children, function (b) {
        var active = b.getAttribute("data-type") === st.type;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
    }

    $(prefix + "-fetched").textContent = data.FETCHED_AT;
    if (opts.initialType) setType(opts.initialType);
    fillCategories();
    renderList(true);

    return {
      // 番号で検索して、その項目を開いて画面に出す
      show: function (query, no, type) {
        setType(type || "");
        st.category = "";
        fillCategories();
        $(prefix + "-q").value = query;
        st.q = query;
        renderList(true);
        var target = null;
        Array.prototype.forEach.call($(prefix + "-results").children, function (li) {
          if (!target && li.getAttribute("data-no") === no) target = li;
        });
        if (!target) return;
        var details = target.querySelector("details");
        details.open = true;
        // 上部に固定した見出し（タブ）に隠れないようにずらす
        var header = document.querySelector(".site-header");
        var offset = header ? header.offsetHeight + 8 : 0;
        window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY - offset);
      },
    };
  }

  /* ---------- 法令（消費税法・施行令・施行規則） ---------- */

  // パネル名 → 法令のデータ（js/law-*.js は法令タブを開いたときに読み込む。合わせて約2MBあるため）
  var LAW_PANELS = { law: "hou", lawrei: "rei", lawkisoku: "kisoku", lawsochi: "sochi", lawsochirei: "sochirei", lawsochikisoku: "sochikisoku" };
  var LAW_TYPES = { main: { label: "本則" }, appdx: { label: "別表" }, suppl: { label: "附則" } };
  var lawState = {};

  // 条文のブロック（scripts/build-laws.js の body）を表示用の要素にする。テキストは textContent で入れる
  function renderLawBody(blocks, ctx) {
    var box = el("div", { class: "article-body law-body" });
    blocks.forEach(function (b) {
      if (b[0] === "h") {
        box.appendChild(el("p", { class: "law-cap", text: b[1] }));
      } else if (b[0] === "p") {
        box.appendChild(linkedEl("p", { class: "law-p law-indent-" + Math.min(b[2] || 0, 4) }, b[1], ctx));
      } else if (b[0] === "t") {
        var table = el("table", { class: "article-table" });
        b[1].forEach(function (row) {
          var tr = el("tr");
          row.forEach(function (cell) {
            tr.appendChild(linkedEl("td", {}, cell, ctx));
          });
          table.appendChild(tr);
        });
        box.appendChild(el("div", { class: "article-table-wrap" }, [table]));
      }
    });
    return box;
  }

  function lawBodyText(blocks) {
    return blocks
      .map(function (b) {
        if (b[0] === "t") {
          return b[1]
            .map(function (row) {
              return row.join(" ");
            })
            .join(" ");
        }
        return b[1];
      })
      .join(" ");
  }

  // 本則・別表の「第○条」はその法令自身の条。附則は改正法の条などと区別できないため、法令名を書いたものだけリンクにする
  function lawCtx(law, a) {
    if (a.type === "suppl") return { self: null, abbrev: false };
    if (/^sochi/.test(law.key)) return { self: law.key, abbrev: true, abbrevNames: SOCHI_ABBREV };
    return { self: law.key, abbrev: true };
  }

  var lawTabs = {};
  var lawArticles = {}; // 横断検索で使う条文（法令タブを開いたときに用意）

  function setupLawPanel(panel, law) {
    $(panel + "-source").href = law.url;
    $(panel + "-asof").textContent = law.asOf;
    var articles = law.articles.map(function (a) {
      return {
        type: a.type,
        no: a.no,
        label: a.label,
        title: a.title,
        category: a.category,
        summary: a.summary,
        body: a.body,
        url: law.url,
        fullNorm: TaxSearch.normalize(lawBodyText(a.body)), // 本文も検索できるようにする
      };
    });
    lawArticles[panel] = articles;
    lawTabs[panel] = setupDocTab(
      panel,
      {
        FETCHED_AT: law.fetchedAt,
        TYPES: Object.keys(LAW_TYPES).reduce(function (types, code) {
          // 別表のない法令には「別表」のボタンを出さない
          if (law.articles.some(function (a) { return a.type === code; })) types[code] = LAW_TYPES[code];
          return types;
        }, {}),
        ARTICLES: articles,
      },
      {
        initialType: "main",
        linkLabel: "e-Gov法令検索で原文を開く ↗",
        noLabel: function (a) {
          return a.label + "　" + a.category;
        },
        body: function (a) {
          return renderLawBody(a.body, lawCtx(law, a));
        },
        lawCtx: function (a) {
          return lawCtx(law, a);
        },
      }
    );
  }

  var lawWaiting = {};

  function openLaw(panel, callback) {
    var key = LAW_PANELS[panel];
    if (!key) return;
    if (callback) (lawWaiting[panel] = lawWaiting[panel] || []).push(callback);
    function flush() {
      var list = lawWaiting[panel] || [];
      lawWaiting[panel] = [];
      list.forEach(function (cb) {
        cb();
      });
    }
    if (lawState[panel] === "loaded") return flush();
    if (lawState[panel] === "loading") return;
    lawState[panel] = "loading";
    var script = document.createElement("script");
    script.src = "js/law-" + key + ".js";
    script.onload = function () {
      var law = typeof TAX_LAWS !== "undefined" && TAX_LAWS[key];
      if (!law) return script.onerror();
      lawState[panel] = "loaded";
      $(panel + "-results").textContent = "";
      setupLawPanel(panel, law);
      flush();
    };
    script.onerror = function () {
      lawState[panel] = "";
      lawWaiting[panel] = [];
      var list = $(panel + "-results");
      list.textContent = "";
      list.appendChild(el("li", { class: "empty" }, [el("p", { text: "条文を読み込めませんでした。時間をおいて開き直すか、e-Gov法令検索の原文をご覧ください。" })]));
    };
    document.head.appendChild(script);
  }

  /* ---------- 簡易課税の事業区分 ---------- */

  var KANI_PREVIEW = 8; // 検索語がないとき、各区分で最初に表示する件数
  var KANI_KIND = { i: "業種", n: "留意事項", e: "具体例", c: "事例" };

  function kaniTypeLabel(types) {
    return types
      .map(function (n) {
        return KANI_TYPES[n].label.replace("事業", "");
      })
      .join("または");
  }

  function renderKaniEntry(entry, type) {
    var src = KANI.SOURCES[entry.src];
    var kind = entry.of ? "e" : entry.k; // 留意事項の〔例〕は具体例として表示
    var head = [el("span", { class: "kani-kind-tag kani-kind-" + kind, text: KANI_KIND[kind] })];
    // 複数の区分にまたがる・「おおむね」の場合は区分を明示する
    if (entry.t.length > 1 || entry.approx) {
      head.push(el("span", { class: "kani-also", text: (entry.approx ? "おおむね" : "") + kaniTypeLabel(entry.t) }));
    }
    var body = [el("div", { class: "kani-entry-head" }, head)];
    if (entry.k === "i") {
      body.push(el("p", { class: "kani-entry-title", text: entry.min.join("・") }));
      body.push(el("p", { class: "kani-entry-sub", text: "日本標準産業分類　" + entry.maj + " › " + entry.mid }));
      if (entry.food) {
        body.push(
          el("p", {
            class: "kani-entry-food",
            text: "軽減税率の対象となる飲食料品の譲渡に係る部分は第2種事業、それ以外は第3種事業（令和元年10月1日の属する課税期間から）",
          })
        );
      }
      if (entry.kw) body.push(el("p", { class: "kani-entry-sub", text: "関連語：" + entry.kw.join("、") }));
    } else {
      if (entry.title) body.push(el("p", { class: "kani-entry-title", text: entry.title }));
      body.push(el("p", { class: "kani-entry-text", text: entry.text }));
      if (entry.of) body.push(el("p", { class: "kani-entry-sub", text: "「" + entry.of + "」の例" }));
      if (entry.min) body.push(el("p", { class: "kani-entry-sub", text: "業種：" + entry.min.join("・") }));
    }
    if (src) body.push(el("p", { class: "kani-entry-src" }, [externalLink(src.url, src.title + " ↗")]));
    return el("li", { class: "item kani-entry kani-entry-" + type }, body);
  }

  function setupKaniTab() {
    var st = { q: "", type: "", expanded: {} };
    var chips = $("kani-type-filters");
    [{ code: "", label: "すべて" }]
      .concat(
        [1, 2, 3, 4, 5, 6].map(function (n) {
          var t = KANI_TYPES[n];
          return { code: String(n), label: t.label.replace("事業", "") + " " + t.kind };
        })
      )
      .forEach(function (c) {
        var btn = el("button", {
          class: "chip" + (c.code === st.type ? " is-active" : ""),
          type: "button",
          "data-type": c.code,
          "aria-pressed": String(c.code === st.type),
          text: c.label,
        });
        btn.addEventListener("click", function () {
          st.type = c.code;
          Array.prototype.forEach.call(chips.children, function (b) {
            var active = b.getAttribute("data-type") === st.type;
            b.classList.toggle("is-active", active);
            b.setAttribute("aria-pressed", String(active));
          });
          render();
        });
        chips.appendChild(btn);
      });
    $("kani-q").addEventListener("input", function (e) {
      st.q = e.target.value;
      st.expanded = {};
      render();
    });

    function renderSection(n, entries) {
      var t = KANI_TYPES[n];
      var info = KANI.TYPES[n] || { def: "", points: [] };
      var head = el("div", { class: "kani-sec-head" }, [
        el("span", { class: "kani-type kani-" + n }, [
          el("span", { text: t.label.replace("事業", "") + " " + t.rate }),
          el("span", { class: "kani-kind", text: t.kind }),
        ]),
        el("div", { class: "kani-sec-def" }, [
          el("p", { class: "kani-sec-title", text: t.label + "（" + t.kind + "）みなし仕入率 " + t.rate }),
          el("p", { class: "kani-sec-text", text: info.def }),
        ]),
      ]);
      var children = [head];
      if (info.points.length) {
        var pts = el("ul", { class: "kani-points" });
        info.points.forEach(function (p) {
          pts.appendChild(el("li", { text: p }));
        });
        children.push(el("details", { class: "kani-points-box" }, [el("summary", { text: "判定のポイント（No.6509）" }), pts]));
      }
      var list = el("ul", { class: "results kani-list" });
      var limit = st.q || st.type || st.expanded[n] ? entries.length : KANI_PREVIEW;
      entries.slice(0, limit).forEach(function (e) {
        list.appendChild(renderKaniEntry(e, n));
      });
      children.push(list);
      if (entries.length > limit) {
        var more = el("button", {
          class: "btn btn-ghost more",
          type: "button",
          text: t.label.replace("事業", "") + "をすべて表示（残り " + (entries.length - limit) + " 件）",
        });
        more.addEventListener("click", function () {
          st.expanded[n] = true;
          render();
        });
        children.push(more);
      }
      return el("section", { class: "kani-sec", "aria-label": t.label }, children);
    }

    function render() {
      var results = TaxSearch.searchKani(KANI.ENTRIES, st.q, { type: st.type });
      var box = $("kani-results");
      box.textContent = "";
      var shown = 0;
      [1, 2, 3, 4, 5, 6].forEach(function (n) {
        if (st.type && String(n) !== st.type) return;
        var entries = results.filter(function (e) {
          return e.t.indexOf(n) >= 0;
        });
        if (!entries.length && st.q) return;
        shown++;
        box.appendChild(renderSection(n, entries));
      });
      if (!shown) {
        box.appendChild(
          el("div", { class: "empty" }, [
            el("p", { text: "該当する業種・具体例が見つかりませんでした。" }),
            el("p", { text: "別の言い方（業種名など）で検索するか、各区分の定義から判定してください。" }),
          ])
        );
      }
      $("kani-count").textContent = st.q ? countText(results) : "収録 " + KANI.ENTRIES.length + " 件";
    }

    $("kani-fetched").textContent = KANI.FETCHED_AT;
    render();
  }

  /* ---------- インボイス制度 ---------- */

  function renderInvoiceOverview() {
    var root = $("inv-overview");
    INVOICE.OVERVIEW.forEach(function (o, i) {
      var body = el("div", { class: "item-body" });
      o.sections.forEach(function (sec) {
        if (sec.heading) body.appendChild(el(sec.level === 2 ? "h3" : "h4", { class: "inv-heading", text: sec.heading }));
        sec.paragraphs.forEach(function (t) {
          body.appendChild(el("p", { class: "inv-paragraph", text: t }));
        });
      });
      body.appendChild(el("p", {}, [externalLink(o.url, "国税庁の原文を開く ↗", "article-link")]));
      if (o.asOf) body.appendChild(el("p", { class: "article-asof", text: "記事の基準：" + o.asOf }));
      var details = el("details", {}, [
        el("summary", { class: "item-head" }, [el("span", { class: "item-name", text: o.title })]),
        body,
      ]);
      if (i === 0) details.open = true;
      root.appendChild(el("div", { class: "item article inv-card" }, [details]));
    });
  }

  /* ---------- 税制改正タブ ---------- */

  // 手で書いた要約の中の「消費税法第37条」などを、法令タブへのリンクにする
  (function linkStaticPanel(root) {
    if (!root) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        return n.parentNode.closest("a") || !/[条別]/.test(n.nodeValue) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      },
    });
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (n) {
      var parts = linkLaws(n.nodeValue, NTA_LAW_CTX);
      if (parts.length < 2) return;
      var frag = document.createDocumentFragment();
      parts.forEach(function (p) { frag.appendChild(p); });
      n.parentNode.replaceChild(frag, n);
    });
  })($("tab-kaisei"));

  /* ---------- タブ ---------- */

  // 辞書タブの下に置いたメニュー（パネル名 → 上段のタブ）
  var TAB_GROUP = { ratecut: "dict", flow: "dict", guide: "dict", kani: "dict", lawrei: "law", lawkisoku: "law", lawsochi: "law", lawsochirei: "law", lawsochikisoku: "law" };

  var currentTab = "dict";

  // 法令タブの指定の条を開く
  function goToLaw(law, no) {
    var panel = LAW_KEY_PANEL[law];
    var entry = null;
    Object.keys(TAX_LAW_INDEX[law] || {}).forEach(function (k) {
      if (TAX_LAW_INDEX[law][k][0] === no) entry = TAX_LAW_INDEX[law][k];
    });
    if (!panel || !entry) return;
    showTab(panel, true);
    openLaw(panel, function () {
      // 条番号での検索：「第30条の2」、別表は「別表第一」
      var query = entry[3] === "appdx" ? no : "第" + no.replace(/の/, "条の") + (no.indexOf("の") < 0 ? "条" : "");
      lawTabs[panel].show(query, no, entry[3]);
    });
  }

  function parseLawHash(hash) {
    var m = /^#law-(hou|rei|kisoku|sochi|sochirei|sochikisoku)-(.+)$/.exec(hash || "");
    return m ? { law: m[1], no: decodeURIComponent(m[2]) } : null;
  }

  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a.law-ref");
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    var law = a.getAttribute("data-law");
    var no = a.getAttribute("data-no");
    try {
      // 今の画面（タブと位置）を覚えてから移動する
      var here = history.state && history.state.law ? history.state : { tab: currentTab };
      history.replaceState({ tab: here.tab, law: here.law, no: here.no, scroll: window.scrollY }, "", location.href);
      history.pushState({ law: law, no: no }, "", lawHash(law, no));
    } catch (err) {
      /* file:// などで履歴を使えないときは移動だけする */
    }
    goToLaw(law, no);
  });

  // ページ内の目次リンク（#rc-rates など）の行き先を含むタブを開いて、その位置に移る
  function goToAnchor(hash) {
    var target = null;
    try {
      target = hash && hash.length > 1 ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    } catch (err) {
      target = null;
    }
    var panel = target && target.closest(".panel");
    if (!panel) return false;
    showTab(panel.id.replace(/^tab-/, ""), true);
    target.scrollIntoView();
    return true;
  }

  window.addEventListener("popstate", function (e) {
    // 目次リンクを押したとき（状態のない履歴）はタブを切り替えない
    if (!e.state && !parseLawHash(location.hash) && goToAnchor(location.hash)) return;
    var s = e.state || parseLawHash(location.hash);
    if (s && s.law) {
      goToLaw(s.law, s.no);
      // 条文を開いたあと、元の位置に戻す
      if (s.scroll) setTimeout(function () { window.scrollTo(0, s.scroll); }, 0);
      return;
    }
    showTab((s && s.tab) || "dict", true);
    if (s && s.scroll) window.scrollTo(0, s.scroll);
  });

  function showTab(name, fromHistory) {
    var group = TAB_GROUP[name] || name;
    currentTab = name;
    if (!fromHistory) {
      try {
        history.replaceState({ tab: name }, "", location.pathname + location.search);
      } catch (err) {
        /* 履歴を使えないときは何もしない */
      }
    }
    document.querySelectorAll(".tab").forEach(function (t) {
      var active = t.getAttribute("data-tab") === group;
      t.classList.toggle("is-active", active);
      t.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".subtab").forEach(function (t) {
      var active = t.getAttribute("data-tab") === name;
      t.classList.toggle("is-active", active);
      t.setAttribute("aria-selected", String(active));
    });
    $("dict-subtabs").hidden = group !== "dict";
    $("law-subtabs").hidden = group !== "law";
    if (group === "law") openLaw(name);
    document.querySelectorAll(".panel").forEach(function (p) {
      p.hidden = p.id !== "tab-" + name;
    });
    window.scrollTo(0, 0);
  }

  document.querySelectorAll(".tab, .subtab").forEach(function (t) {
    t.addEventListener("click", function () {
      showTab(t.getAttribute("data-tab"));
    });
  });

  $("q").addEventListener("input", function (e) {
    state.q = e.target.value;
    // 検索欄は画面上部にあり、ほかのタブを見ているときに入力したら横断検索の画面に切り替える
    if ($("tab-dict").hidden) showTab("dict");
    render();
  });

  $("item-total").textContent = "収録 " + ITEMS.length + " 項目";

  // こども家庭庁タブ（各記事と、その記事を関連記事にしている辞書項目）
  TAX_DATA.CFA_ARTICLES.forEach(function (a) {
    var uses = ITEMS.filter(function (item) {
      return item.cfaRefs && item.cfaRefs.indexOf(a.id) !== -1;
    }).map(function (item) {
      return item.name;
    });
    $("cfa-list").appendChild(el("li", { class: "item item-cfa" }, [
      externalLink(a.url, a.title, "cfa-title"),
      uses.length ? el("p", { class: "cfa-uses", text: "辞書の関連項目：" + uses.join("、") }) : null,
    ]));
  });

  buildFilters();
  render();
  docTabs.tsu = setupDocTab("tsu", TSUTATSU, {
    // 基本通達では「法」「令」「規則」は消費税法・施行令・施行規則のこと
    lawCtx: function () {
      return { self: null, abbrev: true };
    },
    noLabel: function (a) {
      return a.no + "　" + a.category + (a.section ? "　" + a.section : "");
    },
    extra: function (a) {
      return a.status ? [el("p", { class: "article-status", text: "この通達は" + a.status + "されています。" })] : [];
    },
  });
  renderInvoiceOverview();
  docTabs.inv = setupDocTab(
    "inv",
    {
      FETCHED_AT: INVOICE.FETCHED_AT,
      TYPES: { qa: { label: "インボイスQ&A" } },
      ARTICLES: invArticles,
    },
    {
      hideTypes: true,
      lawCtx: function () {
        return NTA_LAW_CTX;
      },
      noLabel: function (a) {
        return "問" + a.no + "　" + a.category;
      },
      before: function (a) {
        return [el("p", { class: "inv-question" }, [el("strong", { text: "問　" }), document.createTextNode(a.question)])];
      },
      extra: function (a) {
        return a.revised ? [el("p", { class: "article-asof", text: a.revised })] : [];
      },
    }
  );
  docTabs.nta = setupDocTab("nta", NTA, {
    fullText: loadNtaBodies,
    lawCtx: function () {
      return NTA_LAW_CTX;
    },
    noLabel: function (a) {
      return (a.type === "taxanswer" ? "No." : "事例 ") + a.no + "　" + a.category;
    },
    extra: function (a) {
      return a.asOf ? [el("p", { class: "article-asof", text: "記事の基準：" + a.asOf })] : [];
    },
  });
  renderFlow();
  renderGuide();
  setupKaniTab();
  var startLaw = parseLawHash(location.hash);
  if (startLaw) goToLaw(startLaw.law, startLaw.no);
  else goToAnchor(location.hash);
})();
