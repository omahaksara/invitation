#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

class FakeRange {
  constructor(sheet, row, col, rows = 1, cols = 1) {
    Object.assign(this, { sheet, row, col, rows, cols });
  }
  getValues() {
    return Array.from({ length: this.rows }, (_, r) =>
      Array.from({ length: this.cols }, (_, c) =>
        this.sheet.cells.get((this.row + r) + ":" + (this.col + c)) ?? ""
      )
    );
  }
  setValues(values) {
    values.forEach((line, r) => line.forEach((value, c) =>
      this.sheet.cells.set((this.row + r) + ":" + (this.col + c), value)
    ));
    return this;
  }
  setValue(value) { return this.setValues([[value]]); }
}

class FakeSheet {
  constructor(name) { this.name = name; this.cells = new Map(); this.frozenRows = 0; }
  getRange(row, col, rows = 1, cols = 1) { return new FakeRange(this, row, col, rows, cols); }
  setFrozenRows(value) { this.frozenRows = value; }
  getLastRow() {
    let last = 0;
    for (const key of this.cells.keys()) last = Math.max(last, Number(key.split(":")[0]));
    return last;
  }
  appendRow(values) {
    const row = this.getLastRow() + 1;
    this.getRange(row, 1, 1, values.length).setValues([values]);
  }
}

class FakeSpreadsheet {
  constructor() { this.sheets = new Map(); this.inserted = []; }
  getName() { return "Omah Aksara TEST"; }
  getSheetByName(name) { return this.sheets.get(name) || null; }
  insertSheet(name) {
    if (this.sheets.has(name)) throw new Error("Sheet already exists: " + name);
    const sheet = new FakeSheet(name);
    this.sheets.set(name, sheet);
    this.inserted.push(name);
    return sheet;
  }
}

const spreadsheet = new FakeSpreadsheet();
const production = spreadsheet.insertSheet("RSVP");
production.getRange(1, 1, 2, 2).setValues([["slug", "name"], ["venni-rama", "production-row"]]);
const properties = new Map([["OA_ADMIN_SPREADSHEET_ID", "test-sheet-id"]]);
const cache = new Map([["OA_ADMIN_SESSION_valid-session", "valid"]]);
const cacheApi = {
  get: key => cache.get(key) ?? null,
  put: (key, value) => cache.set(key, value),
  remove: key => cache.delete(key)
};
let uuid = 0;

const context = vm.createContext({
  console,
  Date,
  JSON,
  Math,
  Object,
  String,
  Number,
  Array,
  RegExp,
  Error,
  PropertiesService: { getScriptProperties: () => ({
    getProperty: key => properties.get(key) ?? null,
    setProperty: (key, value) => properties.set(key, value),
    deleteProperty: key => properties.delete(key)
  }) },
  SpreadsheetApp: { openById: id => {
    assert.equal(id, "test-sheet-id", "Admin Studio must use only the configured spreadsheet");
    return spreadsheet;
  } },
  CacheService: { getScriptCache: () => cacheApi },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Utilities: { getUuid: () => "test-order-" + (++uuid) }
});

const backend = fs.readFileSync(path.resolve(__dirname, "../backend/admin-studio/Code.gs"), "utf8");
vm.runInContext(backend, context, { filename: "backend/admin-studio/Code.gs" });

const setup = vm.runInContext("setupAdminWorkspace()", context);
assert.equal(setup.ok, true);
assert.deepEqual(Array.from(setup.tabs).sort(), ["Admin_Drafts", "Admin_Orders", "Admin_PublishLog"].sort());
assert.deepEqual(Array.from(spreadsheet.inserted).sort(), ["Admin_Drafts", "Admin_Orders", "Admin_PublishLog"].sort());

const productionAfterSetup = production.getRange(1, 1, 2, 2).getValues();
assert.deepEqual(productionAfterSetup, [["slug", "name"], ["venni-rama", "production-row"]],
  "Existing RSVP production rows must remain unchanged");

assert.throws(
  () => vm.runInContext('listAdminOrders("not-a-session")', context),
  /Sesi admin berakhir/,
  "Every CRM operation must require a valid admin session"
);

const created = vm.runInContext(
  'saveAdminOrder("valid-session", {customerName:"=IMPORTXML(\\"https://bad.example\\")", couple:"Ani & Budi", customerContact:"+628123", packageName:"Premium", theme:"karsa", eventDate:"2027-01-01", status:"new", slug:"ani-budi", notes:"catatan"})',
  context
);
assert.equal(created.ok, true);
const orders = vm.runInContext('listAdminOrders("valid-session")', context);
assert.equal(orders.length, 1);
assert.equal(orders[0].customerName, "'=IMPORTXML(\\"https://bad.example\\")",
  "Spreadsheet formula injection must be neutralized");
assert.equal(orders[0].couple, "Ani & Budi");
assert.equal(orders[0].status, "new");

const updated = vm.runInContext(
  'updateAdminOrderStatus("valid-session", "' + created.orderId + '", "paid", "ani-budi")',
  context
);
assert.equal(updated.status, "paid");
assert.equal(vm.runInContext('listAdminOrders("valid-session")', context)[0].status, "paid");

assert.throws(
  () => vm.runInContext('saveAdminOrder("valid-session", {customerName:"", couple:""})', context),
  /wajib diisi/,
  "CRM must reject missing customer/couple names"
);
assert.throws(
  () => vm.runInContext('updateAdminOrderStatus("valid-session", "missing", "paid")', context),
  /tidak ditemukan/,
  "CRM must reject unknown order IDs"
);

console.log("Admin Studio integration tests passed: isolated Admin tabs, production-row preservation, session enforcement, CRM create/list/update, and spreadsheet formula-injection protection.");
