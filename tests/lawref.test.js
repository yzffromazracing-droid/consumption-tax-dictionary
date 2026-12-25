const test = require("node:test");
const assert = require("node:assert/strict");
const LawRef = require("../js/lawref.js");
const INDEX = require("../js/law-index.js");

const links = (text, ctx) =>
  LawRef.split(text, ctx, INDEX)
    .filter((s) => s.law)
    .map((s) => `${s.text}→${s.law}:${s.no}`);

test("分けた文字列をつなぐと元の文章に戻る", () => {
  const text = "事業者（第九条第一項本文の規定により…）が、法第三十条から第三十六条まで、所得税法第二条";
  assert.equal(LawRef.split(text, { self: "hou", abbrev: true }, INDEX).map((s) => s.text).join(""), text);
});

test("漢数字・算用数字の条番号", () => {
  assert.equal(LawRef.toNumber("三十"), 30);
  assert.equal(LawRef.toNumber("百二十"), 120);
  assert.equal(LawRef.toNumber("五十七"), 57);
  assert.equal(LawRef.toNumber("３０"), 30);
});

test("条文の本文：第○条はその法令、法第・令第は消費税法・施行令", () => {
  assert.deepEqual(links("第九条第一項本文の規定、第三十条から第三十六条まで", { self: "hou", abbrev: true }), [
    "第九条→hou:9",
    "第三十条→hou:30",
    "第三十六条→hou:36",
  ]);
  assert.deepEqual(links("法第三十条第一項及び第三十二条に規定する。第四十六条", { self: "rei", abbrev: true }), [
    "第三十条→hou:30",
    "第三十二条→hou:32",
    "第四十六条→rei:46",
  ]);
  assert.deepEqual(links("令第四十六条、規則第十五条の五、法別表第二第一号", { self: "kisoku", abbrev: true }), [
    "第四十六条→rei:46",
    "第十五条の五→kisoku:15の5",
    "別表第二→hou:別表第二",
  ]);
});

test("ほかの法律・附則・新旧の法令はリンクにしない", () => {
  const ctx = { self: "hou", abbrev: true };
  assert.deepEqual(links("関税法（昭和二十九年法律第六十一号）第二十九条（保税地域の種類）", ctx), []);
  assert.deepEqual(links("所得税法第二条第一項第五号及び第七条", ctx), []);
  assert.deepEqual(links("附則第三条、同法第五条、新消費税法第二条", ctx), []);
  assert.deepEqual(links("民法第667条、措置法第86条", { self: null, abbrev: true }), []);
});

test("通達・国税庁の記事の書き方", () => {
  assert.deepEqual(links("法第30条第1項、令第46条", { self: null, abbrev: true }), ["第30条→hou:30", "第46条→rei:46"]);
  assert.deepEqual(links("消費税法第30条、消費税法施行令第14条", { self: null, abbrev: false }), [
    "第30条→hou:30",
    "第14条→rei:14",
  ]);
  assert.deepEqual(links("（消法30①、消令46、消法 57の4）", { self: null, abbrev: false }), [
    "消法30→hou:30",
    "消令46→rei:46",
    "消法 57の4→hou:57の4",
  ]);
  // 国税庁の記事では「法第」を消費税法とみなさない
  assert.deepEqual(links("法第30条", { self: null, abbrev: false }), []);
});

test("ない条番号はリンクにしない", () => {
  assert.deepEqual(links("消費税法第999条", { self: null, abbrev: false }), []);
});

test("租税特別措置法：本文の「法」「令」は租税特別措置法・同施行令、ほかの文章でも法令名と「措法」でリンク", () => {
  const ctx = { self: "sochirei", abbrev: true, abbrevNames: [["規則", "sochikisoku"], ["令", "sochirei"], ["法", "sochi"]] };
  assert.deepEqual(links("法第八十六条の四第一項の規定、消費税法第四十二条", ctx), ["第八十六条の四→sochi:86の4", "第四十二条→hou:42"]);
  assert.deepEqual(links("租税特別措置法第86条の4、措法86の5", { self: null, abbrev: false }), ["第86条の4→sochi:86の4", "措法86の5→sochi:86の5"]);
  // 消費税法の本文の「法」は消費税法のまま
  assert.deepEqual(links("法第八十六条", { self: "rei", abbrev: true }), []);
});
