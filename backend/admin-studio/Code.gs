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

function doGet() {
  return HtmlService.createHtmlOutputFromFile("Index")
    .setTitle("Omah Aksara Admin Studio")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DENY);
}

/**
 * Run once manually after setting OA_ADMIN_PASSWORD_SETUP_ONCE
 * in this project's Script Properties. The temporary plaintext property
 * is deleted immediately; only a salted SHA-256 hash remains.
 */
function setupAdminPasswordHash() {
  const p = PropertiesService.getScriptProperties();
  const password = p.getProperty("OA_ADMIN_PASSWORD_SETUP_ONCE");
  if (!password || password.length < 12) {
    throw new Error("Set OA_ADMIN_PASSWORD_SETUP_ONCE to a unique password of at least 12 characters, then run again.");
  }
  const salt = Utilities.getUuid() + Utilities.getUuid();
  p.setProperty("OA_ADMIN_PASSWORD_SALT", salt);
  p.setProperty("OA_ADMIN_PASSWORD_HASH", sha256Hex_(salt + password));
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
  const actual = sha256Hex_(salt + String(password || ""));
  if (!constantTimeEqual_(actual, expected)) {
    cache.put("OA_ADMIN_LOGIN_FAILURES", String(fails + 1), 900);
    throw new Error("Password tidak cocok.");
  }
  cache.remove("OA_ADMIN_LOGIN_FAILURES");
  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put("OA_ADMIN_SESSION_" + token, "valid", OA_ADMIN_CACHE_TTL);
  return { ok: true, token: token, expiresIn: OA_ADMIN_CACHE_TTL };
}

function logoutAdmin(token) {
  if (token) CacheService.getScriptCache().remove("OA_ADMIN_SESSION_" + String(token));
  return { ok: true };
}

function getAdminRegistry(token) {
  requireAdmin_(token);
  const registry = githubJson_("GET", "/contents/templates/registry.json?ref=main");
  const parsed = JSON.parse(decodeContent_(registry.content));
  return (parsed.themes || []).filter(function(t) { return t.status === "active"; });
}

/**
 * Create a draft in a dedicated branch and open a PR.
 * Media is uploaded first; data.json is committed last.
 * Existing client slugs are never overwritten by this function.
 */
function saveInvitationDraft(token, draft, mediaFiles) {
  requireAdmin_(token);
  const slug = validateDraft_(draft);
  const cfg = githubConfig_();
  const existing = githubRaw_("GET", "/contents/clients/" + slug + "/data.json?ref=main", null, true);
  if (existing && existing.status === 200) {
    throw new Error("Slug " + slug + " sudah ada. Fitur revisi klien lama harus melalui alur khusus agar data aktif tidak tertimpa.");
  }
  if (existing && existing.status !== 404) throw new Error("Gagal memeriksa slug pada repositori.");
  const files = normalizeMediaFiles_(mediaFiles || []);
  validateAssetReferences_(draft, files);
  const branch = createDraftBranch_(slug);
  files.forEach(function(file) {
    githubJson_("PUT", "/contents/clients/" + slug + "/assets/" + file.filename, {
      message: "Add invitation media for " + slug,
      branch: branch,
      content: file.contentBase64
    });
  });
  const cleanDraft = JSON.parse(JSON.stringify(draft));
  cleanDraft.slug = slug;
  cleanDraft.schemaVersion = 2;
  cleanDraft.status = "draft";
  cleanDraft.demoMode = false;
  githubJson_("PUT", "/contents/clients/" + slug + "/data.json", {
    message: "Add invitation draft data for " + slug,
    branch: branch,
    content: Utilities.base64Encode(JSON.stringify(cleanDraft, null, 2), Utilities.Charset.UTF_8)
  });
  const pr = githubJson_("POST", "/pulls", {
    title: "Invitation draft: " + slug,
    head: branch,
    base: "main",
    body: [
      "## Draft undangan baru: " + slug,
      "",
      "- Dibuat melalui Omah Aksara Admin Studio.",
      "- Status data tetap `draft`; tidak bisa dibuka melalui short link publik.",
      "- Foto dan media disimpan di `clients/" + slug + "/assets/`.",
      "- Periksa tema, semua aset, data acara, endpoint RSVP/buku tamu, dan preview sebelum merge.",
      "- Jangan ubah status menjadi `published` sebelum pemeriksaan rilis lulus."
    ].join("\n")
  });
  return { ok: true, slug: slug, branch: branch, pullRequestUrl: pr.html_url, pullRequestNumber: pr.number };
}

/**
 * Publish is a separate, explicit PR after the draft has been merged and checked.
 * It never edits a published invitation.
 */
function preparePublishPullRequest(token, slugInput) {
  requireAdmin_(token);
  const slug = validSlug_(slugInput);
  if (!slug || slug === "demo-katalog") throw new Error("Slug tidak valid untuk publikasi.");
  const current = githubJson_("GET", "/contents/clients/" + slug + "/data.json?ref=main");
  const data = JSON.parse(decodeContent_(current.content));
  if (data.slug !== slug || data.status !== "draft" || data.demoMode === true) {
    throw new Error("Hanya data draft klien yang bisa disiapkan untuk publikasi.");
  }
  validateDraft_(data);
  const registry = JSON.parse(decodeContent_(githubJson_("GET", "/contents/templates/registry.json?ref=main").content));
  if (!(registry.themes || []).some(function(t) { return t.slug === data.theme && t.status === "active"; })) {
    throw new Error("Tema tidak lagi aktif pada registry.");
  }
  if ((data.features && (data.features.rsvp || data.features.guestbook)) && !(data.integrations && /^https:\/\//i.test(data.integrations.apiUrl || ""))) {
    throw new Error("Endpoint API RSVP/buku tamu belum dikonfigurasi dengan URL HTTPS.");
  }
  if (data.features && data.features.rsvp && !(data.rsvp && /^\d{8,15}$/.test(String(data.rsvp.whatsappNumber || "")))) {
    throw new Error("Nomor WhatsApp RSVP wajib diisi dalam format internasional, misalnya 62812...");
  }
  const branch = createDraftBranch_(slug + "-publish");
  data.status = "published";
  githubJson_("PUT", "/contents/clients/" + slug + "/data.json", {
    message: "Prepare publication for " + slug,
    branch: branch,
    sha: current.sha,
    content: Utilities.base64Encode(JSON.stringify(data, null, 2), Utilities.Charset.UTF_8)
  });
  const pr = githubJson_("POST", "/pulls", {
    title: "Publish invitation: " + slug,
    head: branch,
    base: "main",
    body: [
      "## Siapkan publikasi undangan: " + slug,
      "",
      "Perubahan ini hanya mengubah status draft menjadi published.",
      "Pastikan seluruh aset tersedia, tema dan tampilan sudah diperiksa, serta RSVP/buku tamu diuji pada endpoint yang benar.",
      "Merge PR ini akan membuat undangan dapat diakses publik."
    ].join("\n")
  });
  return { ok: true, slug: slug, pullRequestUrl: pr.html_url, pullRequestNumber: pr.number };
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
      "audio/wav": [".wav", 12 * 1024 * 1024]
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

function sha256Hex_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)
    .map(function(b) { return ("0" + ((b + 256) % 256).toString(16)).slice(-2); })
    .join("");
}

function constantTimeEqual_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
