#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const backend = read("backend/admin-studio/Code.gs");
const html = read("backend/admin-studio/Index.html");
const manifest = JSON.parse(read("backend/admin-studio/appsscript.json"));
const readme = read("backend/admin-studio/README.md");
const deployScript = read("scripts/deploy-admin-studio.sh");

new vm.Script(backend, { filename: "backend/admin-studio/Code.gs" });
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map((match) => match[1])
  .filter((source) => source.trim());
assert.ok(scripts.length > 0, "Admin Studio must include its client script");
scripts.forEach((source, index) => new vm.Script(source, {
  filename: "backend/admin-studio/Index.html#script-" + index
}));

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
assert.equal(new Set(ids).size, ids.length, "HTML IDs must be unique");

assert.equal(manifest.webapp.executeAs, "USER_DEPLOYING");
assert.equal(manifest.webapp.access, "MYSELF");
assert.ok(manifest.oauthScopes.includes("https://www.googleapis.com/auth/drive"));
assert.ok(manifest.oauthScopes.includes("https://www.googleapis.com/auth/script.external_request"));
assert.ok(manifest.oauthScopes.includes("https://www.googleapis.com/auth/spreadsheets"));

[
  "verifyAdminPassword",
  "saveInvitationDraft",
  "listInvitationDrafts",
  "listPublishedInvitations",
  "getInvitationDraft",
  "publishInvitation",
  "listAdminOrders",
  "saveAdminOrder",
  "updateAdminOrderStatus"
].forEach((name) => assert.match(backend, new RegExp("function " + name + "\\s*\\(")));

assert.match(backend, /PropertiesService\.getScriptProperties\(\)/);
assert.match(backend, /CacheService\.getScriptCache\(\)/);
assert.match(backend, /OA_INVITATION_API_URL/);
assert.match(backend, /OA_ADMIN_DEFAULT_API_URL/);
assert.match(backend, /deriveAdminPasswordHash_/);
assert.match(backend, /OA_ADMIN_PASSWORD_ITERATIONS/);
assert.match(backend, /video\/mp4/);
assert.match(backend, /DriveApp\.createFolder\(/);
assert.match(backend, /OA_ADMIN_SPREADSHEET_ID/);
assert.match(backend, /function setupAdminWorkspace\s*\(/);
assert.match(backend, /Admin_Drafts/);
assert.match(backend, /Admin_Orders/);
assert.match(backend, /Admin_PublishLog/);
assert.match(backend, /SpreadsheetApp\.openById\(/);
assert.match(backend, /upsertAdminDraftIndex_/);
assert.match(backend, /appendAdminPublishLog_/);
assert.match(backend, /adminSheetText_/);
assert.match(backend, /assets-staging-/);
assert.match(backend, /assets-backup-/);
assert.match(backend, /admin-notes\.txt/);
assert.match(backend, /previousAssets\.setName\("assets"\)/);

assert.match(backend, /data\.status !== "draft"/);
assert.match(backend, /data\.status = "published"/);
assert.match(backend, /OA_GITHUB_TOKEN/);
assert.doesNotMatch(backend, /gh[pousr]_[A-Za-z0-9]{20,}/, "Do not commit GitHub credentials");
assert.match(html, /google\.script\.run/);
assert.match(html, /saveInvitationDraft/);
assert.match(html, /publishInvitation/);
assert.match(backend, /\/git\/trees/);
assert.match(backend, /\/git\/commits/);
assert.match(backend, /force: false/);
assert.match(backend, /basePath[\s\S]*baseCommitSha/, "Publish must check slug against the exact base commit");
assert.match(html, /id="extraAccounts"/);
assert.match(html, /function renderDraftPreview/);
assert.match(html, /view=portfolio/);
assert.match(html, /demoMode=true/);
assert.match(html, /previewAssetMap/);
assert.match(html, /id="previewStatus"/);
assert.match(html, /id="generateSlug"/);
assert.match(html, /id="newProject"/);
assert.match(html, /function resetProject/);
assert.match(html, /id="copyCustomerMessage"/);
assert.match(html, /id="copyPublishedMessage"/);
assert.match(html, /https:\/\/wa\.me\//);
assert.match(html, /rsvp:\{enabled:f\.rsvp,whatsappNumber:wa/);
assert.match(html, /function customerMessage/);
assert.doesNotMatch(html, /c=demo-katalog&theme=/);

assert.match(html, /id="storyFiles"/);
assert.match(html, /story-\x27\+\(i\+1\)/);
assert.match(html, /x\.foto\|\|x\.photo\|\|x\.image/);
assert.match(html, /id="videoUrl"/);
assert.match(html, /id="quoteArabic"/);
assert.match(html, /id="seoDescription"/);
assert.match(html, /preserveQr/);
assert.match(html, /s\.dirty/);
assert.match(html, /f\.music=f\.music&&/);
assert.match(html, /f\.gallery=f\.gallery&&/);
assert.match(readme, /satu Git commit/);
assert.match(readme, /OA_ADMIN_SPREADSHEET_ID/);
assert.match(readme, /tab produksi yang sudah ada tidak diubah/i);

assert.match(readme, /Only myself/);
assert.match(readme, /bukan halaman anonim/i);
assert.match(deployScript, /ADMIN STUDIO BARU/);
assert.doesNotMatch(deployScript, /clasp push --force/, "CLI must not force-overwrite an Apps Script project");
assert.match(readme, /jangan.*password|Jangan.*password/i);

assert.match(html, /id="ordersPanel"/, "Admin Studio must expose the order CRM panel");
assert.match(html, /function showOrders\s*\(/, "Order CRM must be reachable from navigation");
assert.match(html, /\.listAdminOrders\(/, "Order CRM must load persisted orders");
assert.match(html, /\.saveAdminOrder\(/, "Order CRM must create orders");
assert.match(html, /\.updateAdminOrderStatus\(/, "Order CRM must update order status");
assert.match(html, /data-orders="1"/, "Order CRM navigation entry is required");

console.log("Admin Studio checks passed: Apps Script syntax, UI syntax, unique IDs, manifest security, private draft flow, and publish flow.");
