/*
 * 文章の中の条文番号（「法第30条第1項」「第三十条の二」「消法30①」「別表第一」など）を見つけて、
 * 法令タブの条文へのリンク先（法令と条番号）を決める。ブラウザ・Node共通。
 *
 *   LawRef.split(text, ctx, index) → [{ text }, { text, law, no, label, title }, …]
 *
 * ctx.self   : 「第○条」とだけ書いた条番号が指す法令（hou / rei / kisoku。法令の本文以外は null）
 * ctx.abbrev : 「法第」「令第」「規則第」を消費税法・施行令・施行規則の略称として扱う（通達・条文の本文）
 * ctx.abbrevNames : 略称が指す法令を変えるとき（租税特別措置法の本文：[["規則","sochikisoku"],["令","sochirei"],["法","sochi"]]）
 * index      : js/law-index.js の TAX_LAW_INDEX（{ hou: { "30": [条番号, 表示名, 見出し, 種別] … } … }）
 *
 * ほかの法律（「所得税法第2条」「関税法（昭和二十九年法律第六十一号）第二十九条」）や
 * 「新消費税法」「附則第三条」などはリンクにしない。「法第30条及び第32条」のように続けて書いた条番号は前の法令を引き継ぐ。
 */
(function (root) {
  "use strict";

  var KANJI = { "〇": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9 };
  var UNIT = { "十": 10, "百": 100, "千": 1000 };
  var NUM = "[0-9０-９]+|[〇一二三四五六七八九十百千]+";
  var RE = new RegExp(
    "(別表)?第(" + NUM + ")(条)?((?:の(?:" + NUM + "))*)" + "|(消法|消令|消規|措法|措令|措規)\\s?([0-9０-９]+)((?:の[0-9０-９]+)*)",
    "g"
  );
  var SHORT = { "消法": "hou", "消令": "rei", "消規": "kisoku", "措法": "sochi", "措令": "sochirei", "措規": "sochikisoku" };
  // 続けて書いた条番号の間に入る語（「第三十条第一項及び第三十二条」「第2条から第5条まで」）
  var GAP = /^[第〇一二三四五六七八九十百千0-9０-９の条項号、,，及び並びに又は若しくはからまでと・]*$/;
  var KANJI_CHAR = /[一-龥々]/;

  function toNumber(s) {
    s = String(s).normalize("NFKC");
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    var total = 0;
    var cur = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch in KANJI) cur = KANJI[ch];
      else if (ch in UNIT) {
        total += (cur || 1) * UNIT[ch];
        cur = 0;
      }
    }
    return total + cur;
  }

  // 「の二の三」→「の2の3」
  function branches(s) {
    if (!s) return "";
    return s
      .split("の")
      .slice(1)
      .map(function (n) {
        return "の" + toNumber(n);
      })
      .join("");
  }

  function endsWithName(before, name) {
    if (before.slice(-name.length) !== name) return null;
    var prev = before.charAt(before.length - name.length - 1);
    return KANJI_CHAR.test(prev) ? "x" : "ok"; // 「新消費税法」「所得税法」などは別の法令
  }

  // 条番号の直前の文字列から法令を決める。null は「第○条」とだけ書いたもの、"x" はほかの法令
  function lawBefore(before, ctx) {
    var b = before.replace(/（[^（）]*号）$/, ""); // 「関税法（昭和二十九年法律第六十一号）」の法令番号
    var names = [
      ["租税特別措置法施行規則", "sochikisoku"],
      ["租税特別措置法施行令", "sochirei"],
      ["租税特別措置法", "sochi"],
      ["消費税法施行規則", "kisoku"],
      ["消費税法施行令", "rei"],
      ["消費税法", "hou"],
    ];
    // 「法」「令」「規則」が指す法令（租税特別措置法の本文では租税特別措置法・同施行令・同施行規則）
    if (ctx.abbrev) names = names.concat(ctx.abbrevNames || [["規則", "kisoku"], ["令", "rei"], ["法", "hou"]]);
    for (var i = 0; i < names.length; i++) {
      var r = endsWithName(b, names[i][0]);
      if (r) return r === "ok" ? names[i][1] : "x";
    }
    if (KANJI_CHAR.test(b.slice(-1))) return "x"; // 「附則第三条」「措置法第」など
    if (b !== before) return "x";
    return null;
  }

  function split(text, ctx, index) {
    text = String(text);
    ctx = ctx || {};
    var out = [];
    var pos = 0;
    var last = null; // 直前の条番号 { end, law }
    var m;
    RE.lastIndex = 0;
    while ((m = RE.exec(text))) {
      var law;
      var key;
      if (m[5]) {
        law = SHORT[m[5]];
        key = toNumber(m[6]) + branches(m[7]);
      } else {
        if (!m[1] && !m[3]) continue; // 「第一項」「第三号」は条番号ではない
        law = lawBefore(text.slice(0, m.index), ctx);
        if (law === null) {
          law = last && GAP.test(text.slice(last.end, m.index)) ? last.law : ctx.self || "x";
        }
        key = (m[1] ? "別表" : "") + toNumber(m[2]) + branches(m[4]);
      }
      last = { end: m.index + m[0].length, law: law };
      var entry = law !== "x" && index && index[law] && index[law][key];
      if (!entry) continue;
      if (m.index > pos) out.push({ text: text.slice(pos, m.index) });
      out.push({ text: m[0], law: law, no: entry[0], label: entry[1], title: entry[2], type: entry[3] });
      pos = m.index + m[0].length;
    }
    if (pos < text.length) out.push({ text: text.slice(pos) });
    return out;
  }

  var api = { split: split, toNumber: toNumber };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.LawRef = api;
})(typeof self !== "undefined" ? self : this);
