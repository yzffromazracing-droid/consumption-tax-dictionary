#!/usr/bin/env node
/*
 * e-Gov法令検索（法令API Version 2）から消費税法・消費税法施行令・消費税法施行規則の現行条文（JSON）を取得して保存する。
 *
 *   node scripts/fetch-laws.js <保存先ディレクトリ>
 *
 * 保存したJSONから js/law-*.js を作るには scripts/build-laws.js を使う。
 */
"use strict";

var fs = require("fs");
var path = require("path");
var LAWS = require("./laws.json");

var API = "https://laws.e-gov.go.jp/api/2/law_data/";

var dir = process.argv[2];
if (!dir) {
  console.error("usage: node scripts/fetch-laws.js <saveDir>");
  process.exit(2);
}
fs.mkdirSync(dir, { recursive: true });

(async function () {
  for (var i = 0; i < LAWS.length; i++) {
    var law = LAWS[i];
    var res = await fetch(API + law.lawId + "?response_format=json", { headers: { "User-Agent": "consumption-tax-dictionary" } });
    if (!res.ok) throw new Error(law.title + ": HTTP " + res.status);
    var json = await res.text();
    JSON.parse(json); // 壊れたデータを保存しない
    fs.writeFileSync(path.join(dir, law.lawId + ".json"), json);
    console.log("saved " + law.title + "（" + json.length + " 文字）");
  }
})().catch(function (e) {
  console.error(e.message);
  process.exit(1);
});
