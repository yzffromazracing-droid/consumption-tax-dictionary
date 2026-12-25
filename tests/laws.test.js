const test = require("node:test");
const assert = require("node:assert/strict");
const LAWS = require("../scripts/laws.json");
const TaxSearch = require("../js/search.js");

const data = Object.fromEntries(LAWS.map((l) => [l.key, require(`../js/law-${l.key}.js`)]));

test("消費税法・施行令・施行規則と租税特別措置法（消費税関係）の条文がある", () => {
  for (const l of LAWS) {
    const law = data[l.key];
    assert.equal(law.title, l.title);
    assert.match(law.url, /^https:\/\/laws\.e-gov\.go\.jp\/law\//);
    assert.match(law.asOf, /^\d{4}-\d{2}-\d{2}$/);
    const main = law.articles.filter((a) => a.type === "main");
    // 租税特別措置法などは消費税に関する部分だけ
    assert.ok(main.length > (l.section || l.chapter ? 5 : 50), `${l.title} の本則が少ない`);
    for (const a of law.articles) {
      assert.ok(["main", "appdx", "suppl"].includes(a.type));
      assert.ok(a.label && a.title && a.category, `${l.title} ${a.label} の項目が足りない`);
      assert.ok(a.body.length > 0, `${l.title} ${a.label} の本文がない`);
      for (const b of a.body) assert.ok(["h", "p", "t"].includes(b[0]));
    }
    assert.ok(main.every((a) => /^第.+章/.test(a.category)), `${l.title} の本則に章がない`);
    if (l.section || l.chapter) assert.ok(law.articles.every((a) => a.type === "main" && /消費税法/.test(a.category)), `${l.title} に消費税以外の章がある`);
  }
});

test("租税特別措置法（消費税関係）：第6章第1節と、それを受けた施行令・施行規則の条", () => {
  const nos = (key) => data[key].articles.map((a) => a.no);
  assert.deepEqual(nos("sochi"), ["85", "86", "86の2", "86の3", "86の4", "86の5", "86の6", "86の7"]);
  assert.ok(nos("sochirei").includes("46の2") && nos("sochirei").includes("46の5"));
  assert.ok(!nos("sochirei").some((n) => /^4[78]/.test(n)), "揮発油などの条が入っている");
  assert.ok(nos("sochikisoku").includes("37の3") && nos("sochikisoku").includes("32"));
  assert.ok(!nos("sochikisoku").includes("40の6"), "自動車重量税の条が入っている");
});

test("主な条文の見出しと本文", () => {
  const find = (key, no) => data[key].articles.find((a) => a.no === no);
  assert.equal(find("hou", "30").title, "仕入れに係る消費税額の控除");
  assert.equal(find("hou", "9").title, "小規模事業者に係る納税義務の免除");
  assert.match(find("hou", "2").body[1][1], /^一　国内/);
  assert.equal(find("hou", "2").body[1][2], 1); // 号は字下げ
  assert.ok(data.hou.articles.some((a) => a.type === "appdx" && a.label.startsWith("別表第一")));
  assert.ok(find("rei", "48"), "施行令第48条がない");
  assert.ok(find("kisoku", "1"), "施行規則第1条がない");
});

test("条番号「第30条」「30条の2」で探せる", () => {
  const arts = data.hou.articles;
  assert.equal(TaxSearch.searchArticles(arts, "第30条")[0].no, "30");
  assert.equal(TaxSearch.searchArticles(arts, "30")[0].no, "30");
  assert.equal(TaxSearch.searchArticles(arts, "第12条の4")[0].no, "12の4");
  assert.equal(TaxSearch.searchArticles(arts, "仕入れに係る消費税額の控除")[0].no, "30");
});

test("法令の検索：実務の言い方（仕入税額控除・簡易課税・インボイス）でも条文が見つかる", () => {
  const TaxSearch = require("../js/search.js");
  const vm = require("node:vm");
  const fs = require("node:fs");
  const path = require("node:path");
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "js", "law-hou.js"), "utf8"), ctx);
  const text = (blocks) => blocks.map((b) => (b[0] === "t" ? b[1].flat().join("") : b[1])).join("");
  const arts = ctx.TAX_LAWS.hou.articles.map((a) => ({ ...a, fullNorm: TaxSearch.normalize(text(a.body)) }));
  const first = (q) => TaxSearch.searchArticles(arts, q, { type: "main" })[0];
  assert.equal(first("仕入税額控除").no, "30");
  assert.equal(first("簡易課税").no, "37");
  assert.equal(first("インボイス").no, "57の2");
  assert.ok(TaxSearch.searchArticles(arts, "免税事業者", { type: "main" }).some((a) => a.no === "9"));
});
