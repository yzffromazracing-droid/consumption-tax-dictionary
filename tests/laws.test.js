const test = require("node:test");
const assert = require("node:assert/strict");
const LAWS = require("../scripts/laws.json");
const TaxSearch = require("../js/search.js");

const data = Object.fromEntries(LAWS.map((l) => [l.key, require(`../js/law-${l.key}.js`)]));

test("消費税法・施行令・施行規則の条文がある", () => {
  for (const l of LAWS) {
    const law = data[l.key];
    assert.equal(law.title, l.title);
    assert.match(law.url, /^https:\/\/laws\.e-gov\.go\.jp\/law\//);
    assert.match(law.asOf, /^\d{4}-\d{2}-\d{2}$/);
    const main = law.articles.filter((a) => a.type === "main");
    assert.ok(main.length > 50, `${l.title} の本則が少ない`);
    for (const a of law.articles) {
      assert.ok(["main", "appdx", "suppl"].includes(a.type));
      assert.ok(a.label && a.title && a.category, `${l.title} ${a.label} の項目が足りない`);
      assert.ok(a.body.length > 0, `${l.title} ${a.label} の本文がない`);
      for (const b of a.body) assert.ok(["h", "p", "t"].includes(b[0]));
    }
    assert.ok(main.every((a) => /^第.+章/.test(a.category)), `${l.title} の本則に章がない`);
  }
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
