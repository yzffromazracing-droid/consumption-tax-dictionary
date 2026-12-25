#!/usr/bin/env node
/*
 * fetch-laws.js で保存した e-Gov法令API のJSONから js/law-*.js（scripts/laws.json の法令ごと）を生成する。
 *
 *   node scripts/build-laws.js <保存先ディレクトリ> [出力ディレクトリ=js]
 *
 * 条ごとに、見出し・章・本文（項・号を字下げした段落と表）に整理する。
 * 本則・別表・附則（制定時の附則と、改正法の附則）を収録する。
 * 租税特別措置法・同施行令・同施行規則は消費税に関する部分だけを収録する（scripts/laws.json の
 * section：その節の条、chapter：その章の条、refs：その章のうち本文が消費税の特例の条を引く条。附則は収録しない）。
 * あわせて、条文番号のリンク用の索引 js/law-index.js を作る。
 */
"use strict";

var fs = require("fs");
var path = require("path");
var LAWS = require("./laws.json");
var LawRef = require("../js/lawref.js");

var SUMMARY_LEN = 120;

var dir = process.argv[2];
var outDir = process.argv[3] || path.join(__dirname, "..", "js");
if (!dir) {
  console.error("usage: node scripts/build-laws.js <jsonDir> [outDir]");
  process.exit(2);
}

function kids(node) {
  return (node && node.children) || [];
}

function find(node, tag) {
  return kids(node).find(function (c) {
    return c && c.tag === tag;
  });
}

function findAll(node, tag) {
  return kids(node).filter(function (c) {
    return c && c.tag === tag;
  });
}

// 要素の文字列（ルビの読みは除く）
function text(node) {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (node.tag === "Rt") return "";
  if (node.tag === "Column") {
    return findAll(node, "Sentence").map(text).join("") || kids(node).map(text).join("");
  }
  var parts = kids(node);
  if (parts.some(function (c) { return c && c.tag === "Column"; })) {
    return parts
      .filter(function (c) { return c && c.tag === "Column"; })
      .map(text)
      .join("　");
  }
  return parts.map(text).join("");
}

function clean(s) {
  return String(s).replace(/[\r\n\t]+/g, "").trim();
}

// 表（TableStruct）を行×セルの文字列にする
function table(node) {
  var t = find(node, "Table");
  return findAll(t, "TableRow").map(function (row) {
    return kids(row)
      .filter(function (c) { return c && (c.tag === "TableColumn" || c.tag === "TableHeaderColumn"); })
      .map(function (col) {
        return clean(
          kids(col)
            .map(function (c) {
              if (c && c.tag === "Sentence") return text(c);
              if (c && c.tag && /^(Item|Subitem\d+)$/.test(c.tag)) return " " + itemLine(c) + " ";
              return text(c);
            })
            .join("")
        );
      });
  });
}

// 号・号の細分の1行（「一　…」）
function itemLine(node) {
  var title = "";
  var sentence = "";
  kids(node).forEach(function (c) {
    if (!c || !c.tag) return;
    if (/Title$/.test(c.tag)) title = clean(text(c));
    else if (/Sentence$/.test(c.tag)) sentence = clean(text(c));
  });
  return (title ? title + "　" : "") + sentence;
}

// 項・号・号の細分を [種類, 文字列, 字下げ] のブロックにする
function blocks(node, depth, out) {
  kids(node).forEach(function (c) {
    if (!c || !c.tag) return;
    if (c.tag === "Paragraph") {
      var cap = find(c, "ParagraphCaption");
      if (cap) out.push(["h", clean(text(cap))]);
      var num = clean(text(find(c, "ParagraphNum")));
      var sentence = clean(text(find(c, "ParagraphSentence")));
      out.push(["p", (num ? num + "　" : "") + sentence, 0]);
      blocks(c, 1, out);
    } else if (c.tag === "Item" || /^Subitem\d+$/.test(c.tag)) {
      out.push(["p", itemLine(c), depth]);
      blocks(c, depth + 1, out);
    } else if (c.tag === "TableStruct") {
      out.push(["t", table(c)]);
    } else if (c.tag === "List") {
      findAll(c, "ListSentence").forEach(function (ls) {
        out.push(["p", clean(text(ls)), depth]);
      });
    }
  });
  return out;
}

function blockText(b) {
  if (b[0] === "t") {
    return b[1]
      .map(function (row) {
        return row.join(" ");
      })
      .join(" ");
  }
  return b[1];
}

function summaryOf(body) {
  var s = body
    .filter(function (b) { return b[0] === "p"; })
    .map(function (b) { return b[1]; })
    .join(" ");
  return s.length > SUMMARY_LEN ? s.slice(0, SUMMARY_LEN) + "…" : s;
}

// 条番号（Num属性「42_2」）を検索用の「42の2」にする
function numKey(num) {
  return String(num || "").replace(/_/g, "の");
}

function buildLaw(law, json) {
  var info = json.revision_info || {};
  var lawBody = find(json.law_full_text, "LawBody");
  var articles = [];
  var lastCaption = "";

  function addArticle(a, type, category, prefix) {
    var title = clean(text(find(a, "ArticleTitle")));
    var cap = clean(text(find(a, "ArticleCaption")));
    if (cap) lastCaption = cap;
    var body = blocks(a, 1, []);
    // 削除された条（本文が「削除」だけ）は載せない
    if (body.length === 1 && body[0][0] === "p" && /^削除$/.test(body[0][1])) return;
    articles.push({
      type: type,
      no: (prefix || "") + numKey(a.attr && a.attr.Num),
      label: (prefix || "") + title,
      title: (cap || lastCaption || title).replace(/^（|）$/g, ""),
      category: category,
      summary: summaryOf(body),
      body: body,
    });
  }

  // 租税特別措置法などは消費税に関する部分だけを載せる（laws.json の section / chapter / refs）
  var partial = !!(law.section || law.chapter);
  var refRe = law.refs ? new RegExp(law.refs) : null;
  if (partial) {
    var main = find(lawBody, "MainProvision");
    kids(main).forEach(function (c) {
      if (!c || c.tag !== "Chapter") return;
      var chapter = clean(text(find(c, "ChapterTitle")));
      if (law.chapter && chapter.indexOf(law.chapter) < 0) return;
      (function walk(node, cat, inSection) {
        kids(node).forEach(function (n) {
          if (!n || !n.tag) return;
          if (n.tag === "Article") {
            if (law.section && !inSection) return; // 節を指定したときは、その節の条だけ
            // 見出し・条番号を除いた本文に、消費税の特例の条（laws.json の refs）を引く文言があるものだけ
            var bodyOnly = { children: kids(n).filter(function (k) { return k && k.tag !== "ArticleTitle" && k.tag !== "ArticleCaption"; }) };
            if (!refRe || refRe.test(clean(text(bodyOnly)))) addArticle(n, "main", cat);
          } else if (n.tag === "Section") {
            var sec = clean(text(find(n, "SectionTitle")));
            if (!law.section || sec.indexOf(law.section) >= 0) walk(n, chapter + "　" + sec, true);
          } else if (/^(Subsection|Division)$/.test(n.tag)) walk(n, cat, inSection);
        });
      })(c, chapter, false);
    });
  }

  kids(lawBody).forEach(function (part) {
    if (!part || !part.tag || partial) return;
    if (part.tag === "MainProvision") {
      lastCaption = "";
      kids(part).forEach(function (c) {
        if (!c || !c.tag) return;
        if (c.tag === "Chapter") {
          var chapter = clean(text(find(c, "ChapterTitle")));
          (function walk(node, cat) {
            kids(node).forEach(function (n) {
              if (!n || !n.tag) return;
              if (n.tag === "Article") addArticle(n, "main", cat);
              else if (/^(Section|Subsection|Division)$/.test(n.tag)) walk(n, cat);
            });
          })(c, chapter);
        } else if (c.tag === "Article") {
          addArticle(c, "main", "本則");
        }
      });
    } else if (part.tag === "AppdxTable") {
      var title = clean(text(find(part, "AppdxTableTitle")));
      var rel = clean(text(find(part, "RelatedArticleNum")));
      var body = [];
      kids(part).forEach(function (c) {
        if (c && c.tag === "TableStruct") body.push(["t", table(c)]);
        else if (c && /^(Item|Paragraph)$/.test(c.tag)) blocks({ children: [c] }, 0, body);
      });
      articles.push({
        type: "appdx",
        no: (title.match(/^別表第[〇一二三四五六七八九十]+(?:の[〇一二三四五六七八九十]+)*/) || [title])[0],
        label: title,
        title: rel ? title + rel : title,
        category: "別表",
        summary: summaryOf(body) || title,
        body: body,
      });
    } else if (part.tag === "SupplProvision") {
      var amend = part.attr && part.attr.AmendLawNum;
      var category = amend ? "附則（" + amend + "）" : "附則（制定時）";
      var prefix = "附則";
      lastCaption = "";
      var arts = findAll(part, "Article");
      if (arts.length) {
        arts.forEach(function (a) {
          addArticle(a, "suppl", category, prefix);
        });
      } else {
        var pbody = blocks(part, 1, []);
        if (!pbody.length) return;
        articles.push({
          type: "suppl",
          no: "",
          label: "附則",
          title: amend ? amend + " 附則" : "附則",
          category: category,
          summary: summaryOf(pbody),
          body: pbody,
        });
      }
    }
  });

  return {
    key: law.key,
    title: law.title,
    lawId: law.lawId,
    lawNum: clean(text(find(json.law_full_text, "LawNum"))),
    asOf: info.amendment_enforcement_date || "",
    revisionId: info.law_revision_id || "",
    url: "https://laws.e-gov.go.jp/law/" + law.lawId,
    part: law.part || "",
    articles: articles,
  };
}

// 文章の中の条文番号からリンクするための索引（本則と別表。附則は改正法ごとに番号が重なるので含めない）
function refKey(a) {
  var m = a.no.match(/^(別表)?第?([〇一二三四五六七八九十]+|\d+)((?:の[〇一二三四五六七八九十\d]+)*)$/);
  if (!m) return null;
  var br = m[3]
    .split("の")
    .slice(1)
    .map(function (n) {
      return "の" + LawRef.toNumber(n);
    })
    .join("");
  return (m[1] ? "別表" : "") + LawRef.toNumber(m[2]) + br;
}

var index = {};

var fetchedAt = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

LAWS.forEach(function (law) {
  var file = path.join(dir, law.lawId + ".json");
  var json = JSON.parse(fs.readFileSync(file, "utf8"));
  var data = buildLaw(law, json);
  data.fetchedAt = fetchedAt;
  var out =
    "/*\n" +
    " * " + law.title + "（" + data.lawNum + "）の条文（自動生成）\n" +
    " *\n" +
    " *   出典：e-Gov法令検索（" + data.url + "）\n" +
    " *   施行日：" + data.asOf + " 時点の現行法令　取得日：" + fetchedAt + "\n" +
    " *   生成：node scripts/fetch-laws.js <dir> && node scripts/build-laws.js <dir>\n" +
    " *\n" +
    " * 各条：type（main 本則 / appdx 別表 / suppl 附則）、no（検索用の条番号「30の2」）、label（「第三十条の二」）、\n" +
    " *       title（見出し）、category（章・附則の改正法）、summary（冒頭）、body（[\"h\",見出し] / [\"p\",文,字下げ] / [\"t\",表]）\n" +
    " *\n" +
    " * 手で編集せず、スクリプトで再生成すること。\n" +
    " */\n" +
    "(function (root) {\n" +
    "  \"use strict\";\n" +
    "  var LAW = " + JSON.stringify(data) + ";\n" +
    "  if (typeof module !== \"undefined\" && module.exports) module.exports = LAW;\n" +
    "  else (root.TAX_LAWS = root.TAX_LAWS || {})[" + JSON.stringify(law.key) + "] = LAW;\n" +
    "})(typeof self !== \"undefined\" ? self : this);\n";
  index[law.key] = {};
  data.articles.forEach(function (a) {
    if (a.type === "suppl") return;
    var key = refKey(a);
    if (key) index[law.key][key] = [a.no, a.label, a.title, a.type];
  });
  var outFile = path.join(outDir, "law-" + law.key + ".js");
  fs.writeFileSync(outFile, out);
  var counts = {};
  data.articles.forEach(function (a) {
    counts[a.type] = (counts[a.type] || 0) + 1;
  });
  console.log(outFile + "：" + JSON.stringify(counts) + "（" + Math.round(out.length / 1024) + " KB）");
});

var indexOut =
  "/*\n" +
  " * 消費税法・施行令・施行規則と租税特別措置法・同施行令・同施行規則（消費税関係）の条番号の索引（自動生成。scripts/build-laws.js）\n" +
  " * 文章の中の条文番号（js/lawref.js）から法令タブの条文へリンクするために使う。\n" +
  " * { 法令: { 条番号（「30の2」「別表1」）: [条番号, 表示名, 見出し, 種別] } }\n" +
  " */\n" +
  "(function (root) {\n" +
  "  \"use strict\";\n" +
  "  var INDEX = " + JSON.stringify(index) + ";\n" +
  "  if (typeof module !== \"undefined\" && module.exports) module.exports = INDEX;\n" +
  "  else root.TAX_LAW_INDEX = INDEX;\n" +
  "})(typeof self !== \"undefined\" ? self : this);\n";
fs.writeFileSync(path.join(outDir, "law-index.js"), indexOut);
console.log(path.join(outDir, "law-index.js") + "（" + Math.round(indexOut.length / 1024) + " KB）");
