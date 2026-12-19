#!/usr/bin/env node
/*
 * 辞書の項目を1日1件、Facebookページに投稿する。
 *
 *   node scripts/facebook-post.js [--dry-run] [--date=YYYY-MM-DD] [--image=画像.png]
 *
 * 環境変数:
 *   FB_PAGE_ID           : 投稿先のFacebookページID
 *   FB_PAGE_ACCESS_TOKEN : ページアクセストークン（pages_manage_posts 権限）
 *   SITE_URL             : 投稿に添えるサイトのURL（任意）
 *   HOMEPAGE_URL         : 投稿の最後に添える運営者のホームページのURL（任意。既定は HOMEPAGE_URL 定数）
 *   POST_RECORD          : 投稿できたときに、日付・見出し・本文・投稿IDを書き出す JSON ファイル（任意。
 *                          ホームページの「税の豆知識」欄に載せるため。試しや投稿済みで飛ばした日は書き出さない）
 *   FB_GRAPH_VERSION     : Graph APIのバージョン（任意。既定 v23.0）
 *
 * 項目は日付（日本時間）から決まるので、160日で全項目を一巡する。
 * --image を指定し、そのファイルがあれば写真付きで投稿する（本文は写真の説明文になる）。
 * --dry-run またはトークン未設定のときは投稿せず本文を表示するだけ。
 */
"use strict";

var fs = require("fs");
var path = require("path");

// 投稿の最後に添える運営者のホームページ（空にすると載せない）
var HOMEPAGE_URL = "https://yzffromazracing-droid.github.io/azuma-tax-account-cyberoffice/";
var data = require("../js/data.js");
var nta = require("../js/nta.js");
var tsutatsu = require("../js/tsutatsu.js");

var DAY_MS = 24 * 60 * 60 * 1000;
var JST_OFFSET_MS = 9 * 60 * 60 * 1000;

// 日本時間の日付を 1970-01-01 からの日数にする
function dayIndex(date) {
  return Math.floor((date.getTime() + JST_OFFSET_MS) / DAY_MS);
}

function pickItem(date, items) {
  items = items || data.ITEMS;
  var n = dayIndex(date) % items.length;
  return items[(n + items.length) % items.length];
}

function hashtag(s) {
  return "#" + s.replace(/[\s・（）()／/、%％]/g, "");
}

// 飲食料品の税率引下げ（改正案。index.html の「税率引下げ」タブと同じ内容）
// 新聞の定期購読は引下げの対象外で8%のまま
var RATECUT_URL = "https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/zeiritsuhikisage.htm";
function rateCutNote(item) {
  if (item.cat !== "k8") return null;
  if (item.name.indexOf("新聞") !== -1) {
    return [
      "📢 税率引下げ（改正案）",
      "令和9年（2027年）4月1日〜令和11年（2029年）3月31日の2年間、飲食料品の税率が8%→1%に引き下げられる予定ですが、新聞の定期購読は対象外で8%のままです。",
      "国税庁 消費税率引下げ特設サイト：" + RATECUT_URL,
    ];
  }
  return [
    "📢 税率引下げ（改正案）",
    "令和9年（2027年）4月1日〜令和11年（2029年）3月31日の2年間は、8%→1%に引き下げられる予定です（法案成立前の改正案のため、今後変わることがあります）。",
    "・令和9年3月31日までに行った仕入れは、売るのが4月以後でも8%",
    "・外食・ケータリング・酒類は10%のまま",
    "国税庁 消費税率引下げ特設サイト：" + RATECUT_URL,
  ];
}

// 項目に付けた国税庁の関連記事（refs）と消費税法基本通達（tsutatsu）のリンク。投稿が長くなりすぎないよう件数を絞る
var MAX_NTA_LINKS = 3;
var MAX_TSUTATSU_LINKS = 2;
function ntaLinks(item) {
  var lines = [];
  (item.refs || []).slice(0, MAX_NTA_LINKS).forEach(function (url) {
    var a = nta.ARTICLES.filter(function (x) { return x.url === url; })[0];
    var label = a ? nta.TYPES[a.type].label + (a.type === "taxanswer" ? " No." + a.no + " " : " ") + a.title : "国税庁";
    lines.push("・" + label);
    lines.push(url);
  });
  (item.tsutatsu || []).slice(0, MAX_TSUTATSU_LINKS).forEach(function (no) {
    var a = tsutatsu.ARTICLES.filter(function (x) { return x.no === no && x.type === "kihon"; })[0];
    if (!a) return;
    lines.push("・消費税法基本通達 " + a.no + " " + a.title);
    lines.push(a.url);
  });
  return lines;
}

function buildMessage(item, siteUrl, homepageUrl) {
  if (homepageUrl === undefined) homepageUrl = HOMEPAGE_URL;
  var cat = data.CATEGORIES[item.cat];
  var lines = [];
  lines.push("【今日の消費税区分】" + item.name);
  lines.push("");
  lines.push("▶ 区分：" + cat.label);
  lines.push("▶ 主な勘定科目：" + item.accounts.join("、"));
  lines.push("");
  lines.push(item.desc);
  if (item.examples && item.examples.length) {
    lines.push("");
    lines.push("■ 具体例");
    item.examples.forEach(function (ex) { lines.push("・" + ex); });
  }
  if (item.kani && item.kani.length) {
    lines.push("");
    lines.push("■ 簡易課税の事業区分");
    item.kani.forEach(function (k) {
      var t = data.KANI_TYPES[k[0]];
      lines.push("・" + t.label + "（" + t.kind + "・みなし仕入率" + t.rate + "）：" + k[1]);
    });
  }
  if (item.note) {
    lines.push("");
    lines.push("⚠ 注意：" + item.note);
  }
  var rateCut = rateCutNote(item);
  if (rateCut) {
    lines.push("");
    rateCut.forEach(function (l) { lines.push(l); });
  }
  var links = ntaLinks(item);
  if (links.length) {
    lines.push("");
    lines.push("■ 国税庁の関連ページ");
    links.forEach(function (l) { lines.push(l); });
  }
  if (siteUrl) {
    lines.push("");
    lines.push(rateCut
      ? "税率引下げの詳細（対象品目・経過措置・特例）は「消費税区分辞書」の「税率引下げ」で確認できます。"
      : "ほかの取引の区分は「消費税区分辞書」で検索できます。");
    lines.push(siteUrl);
  }
  if (homepageUrl) {
    lines.push("");
    lines.push("■ HPアドレス");
    lines.push(homepageUrl);
  }
  lines.push("");
  var tags = ["#消費税", hashtag(cat.short), "#経理", "#インボイス"];
  if (rateCut) tags.push("#税率引下げ");
  lines.push(tags.join(" "));
  return lines.join("\n");
}

async function post(pageId, token, message, link, version, imageFile) {
  var base = "https://graph.facebook.com/" + (version || "v23.0") + "/" + encodeURIComponent(pageId);
  var url;
  var body;
  if (imageFile) {
    // 写真投稿。リンクは本文中のURLで代える
    url = base + "/photos";
    body = new FormData();
    body.set("caption", message);
    body.set("access_token", token);
    body.set("source", new Blob([fs.readFileSync(imageFile)], { type: "image/png" }), path.basename(imageFile));
  } else {
    url = base + "/feed";
    body = new URLSearchParams({ message: message, access_token: token });
    if (link) body.set("link", link);
  }
  var res = await fetch(url, { method: "POST", body: body });
  var json = await res.json().catch(function () { return {}; });
  if (!res.ok || json.error) {
    var err = json.error || {};
    throw new Error("Facebook API error " + res.status + ": " + (err.message || JSON.stringify(json)));
  }
  return json;
}

// 投稿の前に、トークンの持ち主と FB_PAGE_ID が合っているかをログに出す。
// CI の変数がマスクされていても、一致・不一致で原因を見分けられる
// （ログは公開されることがあるので、持ち主の名前やIDは出さない）。
// 個人（ユーザー）のトークンが入っていて、そのユーザーが FB_PAGE_ID のページを管理している場合は、
// そのページのトークンを取り出して使う。ユーザーのトークンには期限があるので、ページのトークンに入れ替えるよう案内する。
// 戻り値は投稿に使うトークン。
async function resolveToken(pageId, token, version) {
  var base = "https://graph.facebook.com/" + (version || "v23.0");
  try {
    var me = await (await fetch(base + "/me?fields=id&access_token=" + encodeURIComponent(token))).json();
    if (me.error) {
      console.error("トークンの確認：使えません（" + me.error.message + "）");
      return token;
    }
    if (String(me.id) === String(pageId).trim()) {
      console.log("トークンの確認：持ち主と FB_PAGE_ID が一致");
      return token;
    }
    var accounts = await (await fetch(base + "/me/accounts?fields=id,access_token&limit=100&access_token=" + encodeURIComponent(token))).json();
    var page = (accounts.data || []).filter(function (a) { return String(a.id) === String(pageId).trim(); })[0];
    if (page && page.access_token) {
      console.log("トークンの確認：個人（ユーザー）のトークンです。管理しているページのトークンを取り出して投稿します。" +
        "ユーザーのトークンには期限があるので、FB_PAGE_ACCESS_TOKEN を me/accounts の結果にあるページの access_token に入れ替えてください。");
      return page.access_token;
    }
    console.log("トークンの確認：持ち主と FB_PAGE_ID が不一致" +
      (accounts.error ? "（me/accounts を読めません：" + accounts.error.message + "）"
        : "（このトークンで管理できるページ " + (accounts.data || []).length + " 件の中に FB_PAGE_ID のページがありません）"));
  } catch (e) {
    console.error("トークンの確認に失敗：" + e.message);
  }
  return token;
}

// 投稿せずにトークンだけを確かめる（--check-token）。持ち主と FB_PAGE_ID の一致、
// トークンの種類と有効期限をログに出す（ログは公開されることがあるので、名前やIDは出さない）。
async function checkToken(pageId, token, version) {
  var base = "https://graph.facebook.com/" + (version || "v23.0");
  var me = await (await fetch(base + "/me?fields=id&access_token=" + encodeURIComponent(token))).json();
  if (me.error) {
    console.log("トークンの確認：使えません（" + me.error.message + "）");
    return false;
  }
  var same = String(me.id) === String(pageId).trim();
  console.log("トークンの確認：持ち主と FB_PAGE_ID が" + (same ? "一致" : "不一致（ページのトークンでないか、ページIDが違います）"));
  var dbg = await (await fetch(base + "/debug_token?input_token=" + encodeURIComponent(token) + "&access_token=" + encodeURIComponent(token))).json();
  var d = dbg.data || {};
  if (dbg.error || !d.type) {
    console.log("トークンの種類・期限：確認できません" + (dbg.error ? "（" + dbg.error.message + "）" : ""));
    return same;
  }
  var exp = d.expires_at ? new Date(d.expires_at * 1000).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) + "（日本時間）" : "なし（期限なし）";
  console.log("トークンの種類：" + (d.type === "PAGE" ? "ページ（Page）" : d.type === "USER" ? "個人（User）" : d.type));
  console.log("トークンの有効期限：" + exp);
  return same && d.type === "PAGE" && !d.expires_at;
}

// 今日（日本時間）すでに「【今日の消費税区分】」の投稿がページにあるかを調べる。
// GitHub の定期実行の遅れに備えて別の仕組みから強制実行することがあるので、二重投稿を防ぐ。
// 調べられなかったときは false（投稿する）を返す。
async function alreadyPostedToday(pageId, token, version, now) {
  var url = "https://graph.facebook.com/" + (version || "v23.0") + "/" + encodeURIComponent(pageId) +
    "/published_posts?fields=created_time,message&limit=10&access_token=" + encodeURIComponent(token);
  try {
    var json = await (await fetch(url)).json();
    if (json.error || !Array.isArray(json.data)) {
      console.log("今日の投稿の確認：できませんでした" + (json.error ? "（" + json.error.message + "）" : "") + "。投稿を続けます。");
      return false;
    }
    var today = dayIndex(now || new Date());
    return json.data.some(function (p) {
      return p.message && p.message.indexOf("【今日の消費税区分】") === 0 &&
        dayIndex(new Date(p.created_time)) === today;
    });
  } catch (e) {
    console.log("今日の投稿の確認：できませんでした（" + e.message + "）。投稿を続けます。");
    return false;
  }
}

async function main() {
  var args = process.argv.slice(2);
  var dryRun = args.indexOf("--dry-run") !== -1;
  var dateArg = args.filter(function (a) { return a.indexOf("--date=") === 0; })[0];
  var imageArg = args.filter(function (a) { return a.indexOf("--image=") === 0; })[0];
  var imageFile = imageArg ? imageArg.slice(8) : "";
  if (imageFile && !fs.existsSync(imageFile)) {
    console.error(imageFile + " がないため写真なしで投稿します。");
    imageFile = "";
  }
  // --date は日本時間のその日の正午として扱う
  var date = dateArg ? new Date(dateArg.slice(7) + "T12:00:00+09:00") : new Date();
  if (isNaN(date.getTime())) {
    console.error("invalid --date");
    process.exit(2);
  }

  var siteUrl = process.env.SITE_URL || "";
  var item = pickItem(date);
  var homepageUrl = process.env.HOMEPAGE_URL !== undefined ? process.env.HOMEPAGE_URL : HOMEPAGE_URL;
  var message = buildMessage(item, siteUrl, homepageUrl);

  var pageId = process.env.FB_PAGE_ID;
  var token = process.env.FB_PAGE_ACCESS_TOKEN;
  if (args.indexOf("--check-token") !== -1) {
    if (!pageId || !token) {
      console.log("FB_PAGE_ID / FB_PAGE_ACCESS_TOKEN が未設定です。");
      process.exit(1);
    }
    var ok = await checkToken(pageId, token, process.env.FB_GRAPH_VERSION);
    console.log(ok ? "結果：このトークンで毎日の投稿に使えます。" : "結果：このままでは投稿に失敗するか、期限で止まります。");
    return;
  }
  if (dryRun || !pageId || !token) {
    if (!dryRun) console.error("FB_PAGE_ID / FB_PAGE_ACCESS_TOKEN が未設定のため投稿せず本文を表示します。");
    console.log(message);
    return;
  }

  token = await resolveToken(pageId, token, process.env.FB_GRAPH_VERSION);
  if (args.indexOf("--force") === -1 && await alreadyPostedToday(pageId, token, process.env.FB_GRAPH_VERSION)) {
    console.log("skipped: 今日はすでに投稿済みのため、投稿しませんでした（" + item.name + "）");
    return;
  }
  var result = await post(pageId, token, message, siteUrl, process.env.FB_GRAPH_VERSION, imageFile);
  console.log("posted: " + (result.post_id || result.id) + " (" + item.name + (imageFile ? "・写真付き" : "") + ")");
  writeRecord(process.env.POST_RECORD, {
    date: new Date(dayIndex(date) * 86400000).toISOString().slice(0, 10),
    tax: "consumption",
    title: item.name,
    message: message,
    post_id: result.post_id || result.id || "",
    posted_at: new Date().toISOString()
  });
}

// 投稿した内容をファイルに書き出す（ホームページの「税の豆知識」欄用）。失敗しても投稿は済んでいるので止めない
function writeRecord(file, record) {
  if (!file) return;
  try {
    fs.writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
  } catch (e) {
    console.error("投稿の記録を書き出せませんでした：" + e.message);
  }
}

if (require.main === module) {
  main().catch(function (e) {
    console.error(e.message);
    process.exit(1);
  });
}

module.exports = { dayIndex: dayIndex, pickItem: pickItem, buildMessage: buildMessage, HOMEPAGE_URL: HOMEPAGE_URL, rateCutNote: rateCutNote, ntaLinks: ntaLinks, post: post, checkToken: checkToken, alreadyPostedToday: alreadyPostedToday };
