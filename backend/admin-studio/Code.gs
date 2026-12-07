/**
 * OMAH AKSARA — ADMIN STUDIO BACKEND
 * Separate Apps Script project. DO NOT paste into the RSVP/Guestbook production project.
 *
 * Script Properties required:
 * OA_GITHUB_TOKEN
 * OA_ADMIN_PASSWORD_SALT
 * OA_ADMIN_PASSWORD_HASH
 * OA_ADMIN_PASSWORD_SETUP_ONCE (temporary, removed by setupAdminPasswordHash)
 *
 * Optional:
 * OA_GITHUB_OWNER=omahaksara
 * OA_GITHUB_REPO=invitation
 */
const OA_ADMIN_CACHE_TTL = 21600;
const OA_ADMIN_API = "https://api.github.com";
const OA_ADMIN_DEFAULT_API_URL = "https://script.google.com/macros/s/AKfycbxTtUh596hMTnZOboQWgFgRzXveS9H_crcGlaYc6hXJPzV_S5jTCQuuLTzd9jFg69Z_Aw/exec";

function doGet() {
  return HtmlService.createHtmlOutputFromFile("Index")
    .setTitle("Omah Aksara Admin Studio")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DENY);
}

/**
 * Run once manually after setting OA_ADMIN_PASSWORD_SETUP_ONCE
 * in this project's Script Properties. The temporary plaintext property
 * is deleted immediately; only a salted PBKDF2-HMAC-SHA256 hash remains.
 */
function setupAdminPasswordHash() {
  const p = PropertiesService.getScriptProperties();
  const password = p.getProperty("OA_ADMIN_PASSWORD_SETUP_ONCE");
  if (!password || password.length < 12) {
    throw new Error("Set OA_ADMIN_PASSWORD_SETUP_ONCE to a unique password of at least 12 characters, then run again.");
  }
  const salt = Utilities.getUuid() + Utilities.getUuid();
  const iterations = 50000;
  p.setProperty("OA_ADMIN_PASSWORD_SALT", salt);
  p.setProperty("OA_ADMIN_PASSWORD_ITERATIONS", String(iterations));
  p.setProperty("OA_ADMIN_PASSWORD_HASH", deriveAdminPasswordHash_(password, salt, iterations));
  p.deleteProperty("OA_ADMIN_PASSWORD_SETUP_ONCE");
  return "Password hash saved. Temporary plaintext property removed.";
}

function verifyAdminPassword(password) {
  const p = PropertiesService.getScriptProperties();
  const expected = p.getProperty("OA_ADMIN_PASSWORD_HASH");
  const salt = p.getProperty("OA_ADMIN_PASSWORD_SALT");
  if (!expected || !salt) throw new Error("Admin password has not been initialized.");
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get("OA_ADMIN_LOGIN_FAILURES") || 0);
  if (fails >= 7) throw new Error("Login temporarily locked. Try again in 15 minutes.");
  const iterations = Number(p.getProperty("OA_ADMIN_PASSWORD_ITERATIONS") || 50000);
  const actual = deriveAdminPasswordHash_(String(password || ""), salt, iterations);
  if (!constantTimeEqual_(actual, expected)) {
    cache.put("OA_ADMIN_LOGIN_FAILURES", String(fails + 1), 900);
    throw new Error("Password tidak cocok.");
  }
  cache.remove("OA_ADMIN_LOGIN_FAILURES");
  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put("OA_ADMIN_SESSION_" + token, "valid", OA_ADMIN_CACHE_TTL);
  return { ok: true, token: token, expiresIn: OA_ADMIN_CACHE_TTL };
}

function getAdminDefaults(token) {
  requireAdmin_(token);
  const props = PropertiesService.getScriptProperties();
  return {
    apiUrl: props.getProperty("OA_INVITATION_API_URL") || OA_ADMIN_DEFAULT_API_URL,
    timezone: props.getProperty("OA_DEFAULT_TIMEZONE") || "Asia/Makassar"
  };
}

function logoutAdmin(token) {
  if (token) CacheService.getScriptCache().remove("OA_ADMIN_SESSION_" + String(token));
  return { ok: true };
}

function listInvitationDrafts(token) {
  requireAdmin_(token);
  const root = getOrCreateDraftRoot_();
  const folders = root.getFolders();
  const drafts = [];
  while (folders.hasNext()) {
    const folder = folders.next();
    const files = folder.getFilesByName("data.json");
    if (!files.hasNext()) continue;
    try {
      const data = JSON.parse(files.next().getBlob().getDataAsString("UTF-8"));
      if (data.status !== "draft") continue;
      drafts.push({
        slug: folder.getName(),
        couple: (data.couple && data.couple.groom && data.couple.bride)
          ? String(data.couple.groom.nickname || "") + " & " + String(data.couple.bride.nickname || "")
          : folder.getName(),
        updated: folder.getLastUpdated().toISOString()
      });
    } catch (ignored) {}
  }
  drafts.sort(function(a, b) { return b.updated.localeCompare(a.updated); });
  return drafts;
}

function listPublishedInvitations(token) {
  requireAdmin_(token);
  const root = getOrCreateDraftRoot_();
  const folders = root.getFolders();
  const items = [];
  while (folders.hasNext()) {
    const folder = folders.next();
    const files = folder.getFilesByName("data.json");
    if (!files.hasNext()) continue;
    try {
      const data = JSON.parse(files.next().getBlob().getDataAsString("UTF-8"));
      if (data.status !== "published" || data.demoMode === true) continue;
      const groom = data.couple && data.couple.groom || {};
      const bride = data.couple && data.couple.bride || {};
      items.push({
        slug: data.slug,
        couple: String(groom.nickname || "") + " & " + String(bride.nickname || ""),
        theme: String(data.theme || ""),
        updated: folder.getLastUpdated().toISOString(),
        url: "https://omahaksara.github.io/invitation/?c=" + encodeURIComponent(data.slug)
      });
    } catch (ignored) {}
  }
  items.sort(function(a, b) { return b.updated.localeCompare(a.updated); });
  return items;
}

function getInvitationDraft(token, slugInput) {
  requireAdmin_(token);
  const slug = validSlug_(slugInput);
  if (!slug) throw new Error("Slug draft tidak valid.");
  const folder = getDraftFolder_(slug);
  if (!folder) throw new Error("Draft tidak ditemukan.");
  const dataFiles = folder.getFilesByName("data.json");
  if (!dataFiles.hasNext()) throw new Error("data.json draft tidak ditemukan.");
  const dataFile = dataFiles.next();
  const data = JSON.parse(dataFile.getBlob().getDataAsString("UTF-8"));
  if (data.status !== "draft") throw new Error("Draft ini sudah diterbitkan.");
  const assetsFolder = getOrCreateChildFolder_(folder, "assets");
  const iterator = assetsFolder.getFiles();
  const media = [];
  let total = 0;
  while (iterator.hasNext()) {
    const file = iterator.next();
    const blob = file.getBlob();
    const bytes = blob.getBytes();
    total += bytes.length;
    if (total > 25 * 1024 * 1024) throw new Error("Draft media melebihi batas pemuatan 25 MB.");
    media.push({
      filename: file.getName(),
      mime: blob.getContentType(),
      contentBase64: Utilities.base64Encode(bytes)
    });
  }
  const noteFiles = folder.getFilesByName("admin-notes.txt");
  const adminNotes = noteFiles.hasNext() ? noteFiles.next().getBlob().getDataAsString("UTF-8") : "";
  return { ok: true, data: data, media: media, adminNotes: adminNotes };
}

function getAdminRegistry(token) {
  requireAdmin_(token);
  const registry = githubJson_("GET", "/contents/templates/registry.json?ref=main");
  const parsed = JSON.parse(decodeContent_(registry.content));
  return (parsed.themes || []).filter(function(t) { return t.status === "active"; });
}

/**
 * Save a draft and all media to a private Google Drive folder.
 * Nothing is written to the public invitation repository at this stage.
 */
function saveInvitationDraft(token, draft, mediaFiles, adminNotes) {
  requireAdmin_(token);
  const slug = validateDraft_(draft);
  const existing = githubRaw_("GET", "/contents/clients/" + slug + "?ref=main", null, true);
  if (existing && existing.status === 200) {
    throw new Error("Folder klien " + slug + " sudah ada di repositori. Jangan menimpa data atau aset lama dari alur pembuatan baru.");
  }
  if (existing && existing.status !== 404) throw new Error("Gagal memeriksa slug pada repositori.");

  const files = normalizeMediaFiles_(mediaFiles || []);
  validateAssetReferences_(draft, files);
  const folder = getOrCreateDraftFolder_(slug);
  const stagingName = "assets-staging-" + Utilities.getUuid().replace(/-/g, "");
  const staging = folder.createFolder(stagingName);
  let previousAssets = null;
  let newAssets = null;
  let dataCommitted = false;

  try {
    files.forEach(function(file) {
      staging.createFile(Utilities.newBlob(
        Utilities.base64Decode(file.contentBase64), file.mime, file.filename
      ));
    });

    const currentAssets = folder.getFoldersByName("assets");
    if (currentAssets.hasNext()) {
      previousAssets = currentAssets.next();
      previousAssets.setName("assets-backup-" + Utilities.getUuid().replace(/-/g, ""));
    }
    staging.setName("assets");
    newAssets = staging;

    const cleanDraft = JSON.parse(JSON.stringify(draft));
    cleanDraft.slug = slug;
    cleanDraft.schemaVersion = 2;
    cleanDraft.status = "draft";
    cleanDraft.demoMode = false;
    const json = JSON.stringify(cleanDraft, null, 2);
    const noteFiles = folder.getFilesByName("admin-notes.txt");
    const noteText = String(adminNotes || "").slice(0, 10000);
    if (noteFiles.hasNext()) noteFiles.next().setContent(noteText);
    else folder.createFile("admin-notes.txt", noteText, MimeType.PLAIN_TEXT);
    const oldData = folder.getFilesByName("data.json");
    if (oldData.hasNext()) {
      oldData.next().setContent(json);
    } else {
      folder.createFile("data.json", json, MimeType.JSON);
    }
    dataCommitted = true;

    if (previousAssets) {
      try { previousAssets.setTrashed(true); } catch (ignored) {}
    }
    let sheetWarning = "";
    try { upsertAdminDraftIndex_(cleanDraft, folder, files.length, adminNotes); }
    catch (sheetError) { sheetWarning = " Draft dan media sudah aman di Drive, tetapi indeks Google Sheet belum tersinkron: " + sheetError.message; }
    return {
      ok: true,
      slug: slug,
      folderName: folder.getName(),
      mediaCount: files.length,
      privateDraft: true,
      sheetSynced: !sheetWarning,
      message: "Draft dan media tersimpan di Google Drive privat; indeks administrasi Google Sheet " + (sheetWarning ? "perlu disinkronkan." : "berhasil diperbarui.") + " Belum ada file yang dipublikasikan." + sheetWarning
    };
  } catch (error) {
    if (!dataCommitted) {
      if (newAssets) {
        try { newAssets.setTrashed(true); } catch (ignored) {}
      } else {
        try { staging.setTrashed(true); } catch (ignored) {}
      }
      if (previousAssets) {
        try { previousAssets.setName("assets"); } catch (ignored) {}
      }
    }
    throw new Error("Penyimpanan draft gagal. Versi aset sebelumnya dipertahankan bila pemulihan Drive berhasil. Detail: " + error.message);
  }
}

/**
 * Publish is explicit. Only when the admin clicks publish are private assets
 * copied into the public invitation repo. All media and data.json are placed
 * in one Git tree and one commit so GitHub Pages never sees a partial client.
 */
function publishInvitation(token, slugInput) {
  requireAdmin_(token);
  const slug = validSlug_(slugInput);
  if (!slug || slug === "demo-katalog") throw new Error("Slug tidak valid untuk publikasi.");
  const folder = getDraftFolder_(slug);
  if (!folder) throw new Error("Draft privat tidak ditemukan di Google Drive.");
  const dataFiles = folder.getFilesByName("data.json");
  if (!dataFiles.hasNext()) throw new Error("File data.json draft tidak ditemukan.");
  const draftDataFile = dataFiles.next();
  const data = JSON.parse(draftDataFile.getBlob().getDataAsString("UTF-8"));
  if (data.slug !== slug || data.status !== "draft" || data.demoMode === true) {
    throw new Error("Hanya draft valid yang bisa dipublikasikan.");
  }
  validateDraft_(data);
  const registry = JSON.parse(decodeContent_(githubJson_("GET", "/contents/templates/registry.json?ref=main").content));
  if (!(registry.themes || []).some(function(t) { return t.slug === data.theme && t.status === "active"; })) {
    throw new Error("Tema tidak lagi aktif pada registry.");
  }
  if (data.features && (data.features.rsvp || data.features.guestbook) &&
      !(data.integrations && /^https:\/\//i.test(data.integrations.apiUrl || ""))) {
    throw new Error("Endpoint API RSVP/buku tamu belum dikonfigurasi dengan URL HTTPS.");
  }
  if (data.features && data.features.rsvp &&
      !(data.rsvp && /^\d{8,15}$/.test(String(data.rsvp.whatsappNumber || "")))) {
    throw new Error("Nomor WhatsApp RSVP wajib diisi dalam format internasional, misalnya 62812...");
  }

  // Refuse to overwrite any existing client. This check is repeated against the
  // exact base commit immediately before the atomic Git ref update below.
  const existing = githubRaw_("GET", "/contents/clients/" + slug + "?ref=main", null, true);
  if (existing && existing.status === 200) {
    throw new Error("Folder klien sudah ada di repositori. Publikasi dibatalkan agar data atau aset lama tidak tertimpa.");
  }
  if (existing && existing.status !== 404) throw new Error("Gagal memeriksa slug pada repositori.");

  const assetsFolder = getOrCreateChildFolder_(folder, "assets");
  const driveFiles = assetsFolder.getFiles();
  const media = [];
  while (driveFiles.hasNext()) {
    const file = driveFiles.next();
    const blob = file.getBlob();
    media.push({
      filename: file.getName(),
      mime: blob.getContentType(),
      contentBase64: Utilities.base64Encode(blob.getBytes())
    });
  }
  const normalized = normalizeMediaFiles_(media);
  validateAssetReferences_(data, normalized);

  // Build one complete Git commit containing all assets and data.json.
  // GitHub Pages can therefore never observe a half-uploaded invitation.
  const baseRef = githubJson_("GET", "/git/ref/heads/main");
  const baseCommitSha = baseRef.object.sha;
  const exactBaseCheck = githubRaw_("GET", "/contents/clients/" + slug + "?ref=" + encodeURIComponent(baseCommitSha), null, true);
  if (exactBaseCheck && exactBaseCheck.status === 200) {
    throw new Error("Folder klien sudah ada pada commit dasar publikasi. Publikasi dibatalkan.");
  }
  if (exactBaseCheck && exactBaseCheck.status !== 404) {
    throw new Error("Tidak dapat memastikan slug unik pada commit dasar.");
  }
  const baseCommit = githubJson_("GET", "/git/commits/" + baseCommitSha);
  // Check the target path against the exact commit used as the new commit's parent.
  // The earlier preflight check is only a fast failure; this closes the race where
  // another publisher creates the slug between preflight and base-ref resolution.
  const basePath = githubRaw_("GET", "/contents/clients/" + slug + "/data.json?ref=" + baseCommitSha, null, true);
  if (basePath && basePath.status === 200) {
    throw new Error("Slug sudah ada pada commit dasar publikasi. Tidak ada data lama yang ditimpa.");
  }
  if (basePath && basePath.status !== 404) {
    throw new Error("Tidak dapat memastikan slug pada commit dasar. Publikasi dibatalkan.");
  }
  const tree = [];

  normalized.forEach(function(file) {
    const blob = githubJson_("POST", "/git/blobs", {
      content: file.contentBase64,
      encoding: "base64"
    });
    tree.push({
      path: "clients/" + slug + "/assets/" + file.filename,
      mode: "100644",
      type: "blob",
      sha: blob.sha
    });
  });

  data.status = "published";
  data.demoMode = false;
  const dataBlob = githubJson_("POST", "/git/blobs", {
    content: JSON.stringify(data, null, 2),
    encoding: "utf-8"
  });
  tree.push({
    path: "clients/" + slug + "/data.json",
    mode: "100644",
    type: "blob",
    sha: dataBlob.sha
  });

  const newTree = githubJson_("POST", "/git/trees", {
    base_tree: baseCommit.commit.tree.sha,
    tree: tree
  });
  const newCommit = githubJson_("POST", "/git/commits", {
    message: "Publish Omah Aksara invitation: " + slug,
    tree: newTree.sha,
    parents: [baseCommitSha]
  });

  try {
    // force:false ensures we never overwrite a concurrent commit on main.
    githubJson_("PATCH", "/git/refs/heads/main", {
      sha: newCommit.sha,
      force: false
    });
  } catch (publishError) {
    // The request may have timed out after GitHub accepted the ref update.
    // Verify the actual public data before reporting failure or retrying.
    let confirmed = true;
    // Confirm every expected blob, not only data.json. Another concurrent
    // publisher may have used the same slug with different media or content.
    for (let i = 0; i < tree.length; i++) {
      try {
        const expected = tree[i];
        const current = githubJson_("GET", "/contents/" + expected.path + "?ref=main");
        if (current.sha !== expected.sha) { confirmed = false; break; }
        if (expected.path === "clients/" + slug + "/data.json") {
          const currentData = JSON.parse(decodeContent_(current.content));
          if (currentData.slug !== slug || currentData.status !== "published") { confirmed = false; break; }
        }
      } catch (ignored) {
        confirmed = false;
        break;
      }
    }
    if (!confirmed) {
      throw new Error("Publikasi tidak terkonfirmasi. Tidak ada file parsial yang ditulis; periksa branch main sebelum mencoba lagi. Detail: " + publishError.message);
    }
  }

  // Only mark the private draft as published after the public commit is verified.
  try {
    draftDataFile.setContent(JSON.stringify(data, null, 2));
    folder.setDescription("Published " + new Date().toISOString() + " — GitHub commit " + newCommit.sha);
  } catch (ignored) {}

  const publishResult = {
    ok: true,
    slug: slug,
    url: "https://omahaksara.github.io/invitation/?c=" + encodeURIComponent(slug),
    commitSha: newCommit.sha,
    mediaCount: normalized.length,
    atomicPublish: true,
    message: "Undangan diterbitkan dalam satu commit. Periksa URL dan lakukan uji RSVP/buku tamu."
  };
  try {
    upsertAdminDraftIndex_(data, folder, normalized.length, "");
    appendAdminPublishLog_(data, publishResult);
  } catch (sheetError) {
    publishResult.sheetSynced = false;
    publishResult.message += " Publikasi berhasil, tetapi pencatatan Google Sheet gagal: " + sheetError.message;
  }
  return publishResult;

}


/**
 * Google Sheet lama dipakai sebagai indeks/CRM Admin Studio.
 * Hanya membuat/menulis tab berawalan Admin_; tab produksi tidak disentuh.
 * Set OA_ADMIN_SPREADSHEET_ID pada Script Properties ke ID spreadsheet yang sudah ada.
 */
const OA_ADMIN_SHEET_HEADERS = {
  Admin_Drafts: ["slug","couple","theme","status","driveFolderId","updatedAt","publishedUrl","mediaCount","adminNotes"],
  Admin_Orders: ["orderId","createdAt","customerName","customerContact","package","theme","couple","eventDate","status","slug","notes"],
  Admin_PublishLog: ["publishedAt","slug","couple","theme","url","commitSha","mediaCount","result"]
};

function getAdminSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty("OA_ADMIN_SPREADSHEET_ID");
  if (!id) throw new Error("Script Property OA_ADMIN_SPREADSHEET_ID belum diatur ke ID Google Sheet Omah Aksara yang sudah ada.");
  return SpreadsheetApp.openById(id);
}

/** Jalankan sekali manual setelah mengatur OA_ADMIN_SPREADSHEET_ID. */
function setupAdminWorkspace() {
  const ss = getAdminSpreadsheet_();
  Object.keys(OA_ADMIN_SHEET_HEADERS).forEach(function(name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = OA_ADMIN_SHEET_HEADERS[name];
    const first = sh.getRange(1, 1, 1, headers.length).getValues()[0];
    const empty = first.every(function(v) { return v === ""; });
    if (empty) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.setFrozenRows(1);
    } else if (headers.some(function(h, i) { return first[i] !== h; })) {
      throw new Error("Header tab " + name + " tidak sesuai. Tidak ada perubahan otomatis pada tab tersebut.");
    }
  });
  return { ok: true, spreadsheetName: ss.getName(), tabs: Object.keys(OA_ADMIN_SHEET_HEADERS) };
}

function adminSheet_(name) {
  if (!Object.prototype.hasOwnProperty.call(OA_ADMIN_SHEET_HEADERS, name)) {
    throw new Error("Tab Admin tidak dikenal.");
  }
  const ss = getAdminSpreadsheet_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    const headers = OA_ADMIN_SHEET_HEADERS[name];
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
  }
  const expected = OA_ADMIN_SHEET_HEADERS[name];
  const actual = sh.getRange(1, 1, 1, expected.length).getValues()[0];
  if (expected.some(function(h, i) { return actual[i] !== h; })) {
    throw new Error("Struktur tab " + name + " berubah. Operasi dihentikan agar data tidak tertulis ke kolom yang salah.");
  }
  return sh;
}


function adminSheetText_(value, maxLength) {
  let text = String(value == null ? "" : value).slice(0, maxLength || 5000);
  return /^[=+@-]/.test(text) ? "'" + text : text;
}

function listAdminOrders(token) {
  requireAdmin_(token);
  const sh = adminSheet_("Admin_Orders");
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 11).getValues().filter(function(row) {
    return row[0];
  }).map(function(row) {
    return {
      orderId: String(row[0]), createdAt: String(row[1]), customerName: String(row[2]),
      customerContact: String(row[3]), packageName: String(row[4]), theme: String(row[5]),
      couple: String(row[6]), eventDate: String(row[7]), status: String(row[8]),
      slug: String(row[9]), notes: String(row[10])
    };
  }).reverse();
}

function saveAdminOrder(token, input) {
  requireAdmin_(token);
  if (!input || typeof input !== "object") throw new Error("Data pesanan tidak valid.");
  const customer = adminSheetText_(input.customerName, 120).trim();
  const couple = adminSheetText_(input.couple, 160).trim();
  if (!customer || !couple) throw new Error("Nama pemesan dan nama pasangan wajib diisi.");
  const allowed = ["new", "waiting-payment", "paid", "in-progress", "review", "published", "cancelled"];
  const status = String(input.status || "new");
  if (allowed.indexOf(status) < 0) throw new Error("Status pesanan tidak dikenal.");
  const sh = adminSheet_("Admin_Orders");
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const id = Utilities.getUuid();
    sh.appendRow([
      id, new Date().toISOString(), customer,
      adminSheetText_(input.customerContact, 120),
      adminSheetText_(input.packageName, 80),
      adminSheetText_(input.theme, 80), couple,
      adminSheetText_(input.eventDate, 40), status,
      validSlug_(input.slug) || "", adminSheetText_(input.notes, 3000)
    ]);
    return { ok: true, orderId: id };
  } finally {
    lock.releaseLock();
  }
}

function updateAdminOrderStatus(token, orderId, status, slugInput) {
  requireAdmin_(token);
  const allowed = ["new", "waiting-payment", "paid", "in-progress", "review", "published", "cancelled"];
  if (allowed.indexOf(String(status)) < 0) throw new Error("Status pesanan tidak dikenal.");
  const id = String(orderId || "").trim();
  if (!id) throw new Error("ID pesanan wajib diisi.");
  const sh = adminSheet_("Admin_Orders");
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const last = sh.getLastRow();
    if (last < 2) throw new Error("Pesanan tidak ditemukan.");
    const ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === id) {
        sh.getRange(i + 2, 9).setValue(status);
        if (slugInput !== undefined) sh.getRange(i + 2, 10).setValue(validSlug_(slugInput) || "");
        return { ok: true, orderId: id, status: status };
      }
    }
    throw new Error("Pesanan tidak ditemukan.");
  } finally {
    lock.releaseLock();
  }
}

function upsertAdminDraftIndex_(data, folder, mediaCount, notes) {
  const sh = adminSheet_("Admin_Drafts");
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const last = sh.getLastRow();
    const rows = last > 1 ? sh.getRange(2, 1, last - 1, 9).getValues() : [];
    let rowNumber = 0;
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][0]) === String(data.slug)) { rowNumber = i + 2; break; }
    }
    const groom = data.couple && data.couple.groom || {};
    const bride = data.couple && data.couple.bride || {};
    const status = data.status === "published" ? "published" : "draft";
    const url = status === "published"
      ? "https://omahaksara.github.io/invitation/?c=" + encodeURIComponent(data.slug)
      : "";
    const values = [[
      String(data.slug || ""), adminSheetText_(String(groom.nickname || "") + " & " + String(bride.nickname || ""), 160),
      adminSheetText_(data.theme || "", 80), status, folder.getId(), new Date().toISOString(),
      url, Number(mediaCount || 0), adminSheetText_(notes || "", 10000)
    ]];
    if (rowNumber) sh.getRange(rowNumber, 1, 1, 9).setValues(values);
    else sh.getRange(sh.getLastRow() + 1, 1, 1, 9).setValues(values);
  } finally {
    lock.releaseLock();
  }
}

function appendAdminPublishLog_(data, result) {
  const sh = adminSheet_("Admin_PublishLog");
  const groom = data.couple && data.couple.groom || {};
  const bride = data.couple && data.couple.bride || {};
  sh.appendRow([
    new Date().toISOString(), String(data.slug || ""),
    adminSheetText_(String(groom.nickname || "") + " & " + String(bride.nickname || ""), 160),
    adminSheetText_(data.theme || "", 80), String(result.url || ""),
    String(result.commitSha || ""), Number(result.mediaCount || 0), "published"
  ]);
}

function getOrCreateDraftRoot_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("OA_ADMIN_DRAFTS_FOLDER_ID");
  if (id) return DriveApp.getFolderById(id);
  const folder = DriveApp.createFolder("Omah Aksara Admin Drafts");
  props.setProperty("OA_ADMIN_DRAFTS_FOLDER_ID", folder.getId());
  return folder;
}

function getOrCreateDraftFolder_(slug) {
  const root = getOrCreateDraftRoot_();
  const folders = root.getFoldersByName(slug);
  return folders.hasNext() ? folders.next() : root.createFolder(slug);
}

function getDraftFolder_(slug) {
  const root = getOrCreateDraftRoot_();
  const folders = root.getFoldersByName(slug);
  return folders.hasNext() ? folders.next() : null;
}

function getOrCreateChildFolder_(parent, name) {
  const folders = parent.getFoldersByName(name);
  return folders.hasNext() ? folders.next() : parent.createFolder(name);
}

function validateDraft_(draft) {
  if (!draft || typeof draft !== "object") throw new Error("Data draft tidak valid.");
  const slug = validSlug_(draft.slug);
  if (!slug || slug === "demo-katalog") throw new Error("Slug kosong, tidak valid, atau reserved.");
  if (Number(draft.schemaVersion) !== 2) throw new Error("Data harus menggunakan schemaVersion 2.");
  if (!draft.couple || !draft.couple.groom || !draft.couple.bride ||
      !String(draft.couple.groom.nickname || "").trim() ||
      !String(draft.couple.bride.nickname || "").trim()) {
    throw new Error("Nama panggilan kedua mempelai wajib diisi.");
  }
  const events = draft.events || {};
  if (!(events.akad && events.akad.dateISO) && !(events.resepsi && events.resepsi.dateISO)) {
    throw new Error("Minimal satu tanggal acara wajib diisi.");
  }
  const registry = JSON.parse(decodeContent_(githubJson_("GET", "/contents/templates/registry.json?ref=main").content));
  if (!(registry.themes || []).some(function(t) { return t.slug === draft.theme && t.status === "active"; })) {
    throw new Error("Tema harus berstatus active pada registry resmi.");
  }
  return slug;
}

function normalizeMediaFiles_(files) {
  if (!Array.isArray(files)) throw new Error("Daftar media tidak valid.");
  if (files.length > 40) throw new Error("Maksimal 40 file per undangan.");
  let total = 0;
  const seen = {};
  return files.map(function(item) {
    const filename = safeFilename_(item.filename);
    const mime = String(item.mime || "").toLowerCase();
    const base64 = String(item.contentBase64 || "").replace(/^data:[^,]+,/, "").replace(/\s/g, "");
    const allowed = {
      "image/webp": [".webp", 6 * 1024 * 1024],
      "image/jpeg": [".jpg", 6 * 1024 * 1024],
      "image/png": [".png", 6 * 1024 * 1024],
      "audio/mpeg": [".mp3", 12 * 1024 * 1024],
      "audio/mp4": [".m4a", 12 * 1024 * 1024],
      "audio/ogg": [".ogg", 12 * 1024 * 1024],
      "audio/wav": [".wav", 12 * 1024 * 1024],
      "video/mp4": [".mp4", 20 * 1024 * 1024]
    };
    if (!allowed[mime]) throw new Error("Jenis media tidak diizinkan: " + mime);
    const ext = allowed[mime][0];
    if (filename.slice(-ext.length) !== ext) throw new Error("Ekstensi file tidak cocok dengan MIME type: " + filename);
    if (seen[filename]) throw new Error("Nama file media duplikat: " + filename);
    seen[filename] = true;
    const bytes = Utilities.base64Decode(base64);
    if (!bytes.length || bytes.length > allowed[mime][1]) throw new Error("Ukuran file melewati batas: " + filename);
    total += bytes.length;
    return { filename: filename, mime: mime, contentBase64: Utilities.base64Encode(bytes), size: bytes.length };
  }).filter(function(x) {
    if (total > 25 * 1024 * 1024) throw new Error("Total media melebihi 25 MB.");
    return true;
  });
}

function validateAssetReferences_(draft, files) {
  const available = {};
  files.forEach(function(f) { available["assets/" + f.filename] = true; });
  const refs = [];
  function walk(value) {
    if (typeof value === "string" && /^assets\//.test(value)) refs.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.keys(value).forEach(function(k) { walk(value[k]); });
  }
  walk(draft);
  refs.forEach(function(path) {
    if (!available[path]) throw new Error("Aset dirujuk tetapi tidak ikut diunggah: " + path);
  });
}

function createDraftBranch_(suffix) {
  const ref = githubJson_("GET", "/git/ref/heads/main");
  const safe = validSlug_(String(suffix).replace(/-publish$/, "")) || "client";
  const stamp = Utilities.formatDate(new Date(), "GMT", "yyyyMMdd-HHmmss");
  const branch = "admin/" + safe + "-" + stamp;
  githubJson_("POST", "/git/refs", { ref: "refs/heads/" + branch, sha: ref.object.sha });
  return branch;
}

function githubConfig_() {
  const p = PropertiesService.getScriptProperties();
  const token = p.getProperty("OA_GITHUB_TOKEN");
  const owner = p.getProperty("OA_GITHUB_OWNER") || "omahaksara";
  const repo = p.getProperty("OA_GITHUB_REPO") || "invitation";
  if (!token) throw new Error("Script Property OA_GITHUB_TOKEN belum diatur.");
  return { token: token, owner: owner, repo: repo };
}

function githubRaw_(method, path, body, allowError) {
  const cfg = githubConfig_();
  const options = {
    method: method,
    muteHttpExceptions: true,
    headers: {
      Authorization: "Bearer " + cfg.token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    }
  };
  if (body) {
    options.contentType = "application/json";
    options.payload = JSON.stringify(body);
  }
  const response = UrlFetchApp.fetch(OA_ADMIN_API + "/repos/" + cfg.owner + "/" + cfg.repo + path, options);
  const status = response.getResponseCode();
  let parsed = {};
  try { parsed = JSON.parse(response.getContentText() || "{}"); } catch (ignored) {}
  if (allowError) return { status: status, data: parsed, response: response };
  if (status < 200 || status >= 300) {
    throw new Error("GitHub API " + status + ": " + String(parsed.message || "Request failed").slice(0, 300));
  }
  return { status: status, data: parsed };
}

function githubJson_(method, path, body) {
  return githubRaw_(method, path, body, false).data;
}

function decodeContent_(content) {
  return Utilities.newBlob(Utilities.base64Decode(String(content || "").replace(/\n/g, ""))).getDataAsString("UTF-8");
}

function safeFilename_(value) {
  const name = String(value || "").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!name || name.length > 100 || name.indexOf("..") >= 0 || name.indexOf("/") >= 0) {
    throw new Error("Nama file tidak aman.");
  }
  return name;
}

function validSlug_(value) {
  const slug = String(value || "").trim().toLowerCase();
  return /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/.test(slug) ? slug : "";
}

function requireAdmin_(token) {
  if (!token || CacheService.getScriptCache().get("OA_ADMIN_SESSION_" + String(token)) !== "valid") {
    throw new Error("Sesi admin berakhir. Silakan login kembali.");
  }
}

function deriveAdminPasswordHash_(password, salt, iterations) {
  // PBKDF2-HMAC-SHA256, one 256-bit output block.
  const saltBlock = Utilities.newBlob(String(salt), "text/plain").getBytes().concat([0, 0, 0, 1]);
  const rounds = Math.max(10000, Math.min(100000, Number(iterations) || 50000));
  let u = Utilities.computeHmacSha256Signature(saltBlock, String(password), Utilities.Charset.UTF_8);
  const result = u.slice();
  for (let round = 1; round < rounds; round++) {
    u = Utilities.computeHmacSha256Signature(u, String(password), Utilities.Charset.UTF_8);
    for (let i = 0; i < result.length; i++) result[i] = (result[i] ^ u[i]) & 255;
  }
  return result.map(function(b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join("");
}

function constantTimeEqual_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
