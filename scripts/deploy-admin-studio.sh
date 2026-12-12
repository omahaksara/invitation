#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
SOURCE="$ROOT/backend/admin-studio"
SCRIPT_ID="${1:-}"
DEPLOYMENT_ID="${2:-}"

if ! command -v clasp >/dev/null 2>&1; then
  echo "clasp belum terpasang. Jalankan: npm install -g @google/clasp" >&2
  exit 1
fi
if [[ -z "$SCRIPT_ID" ]]; then
  echo "Pemakaian: $0 <APPS_SCRIPT_ID> [DEPLOYMENT_ID]" >&2
  echo "SCRIPT_ID didapat dari URL editor Apps Script: /projects/<SCRIPT_ID>/edit" >&2
  exit 1
fi
for file in Code.gs Index.html appsscript.json; do
  [[ -f "$SOURCE/$file" ]] || { echo "File sumber tidak ditemukan: $SOURCE/$file" >&2; exit 1; }
done

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cp "$SOURCE/Code.gs" "$SOURCE/Index.html" "$SOURCE/appsscript.json" "$TMP/"
printf '{"scriptId":"%s","rootDir":"."}\n' "$SCRIPT_ID" > "$TMP/.clasp.json"

if ! clasp login --status >/dev/null 2>&1; then
  echo "Login Google diperlukan. Jalankan 'clasp login' lalu ulangi." >&2
  exit 1
fi

echo "PERINGATAN: Script ID harus milik proyek Apps Script BARU khusus Admin Studio."
echo "JANGAN gunakan Script ID backend RSVP/buku tamu produksi."
read -r -p "Ketik ADMIN STUDIO BARU untuk melanjutkan: " confirmation
if [[ "$confirmation" != "ADMIN STUDIO BARU" ]]; then
  echo "Dibatalkan. Tidak ada file yang diunggah." >&2
  exit 1
fi

echo "Mengunggah Admin Studio tanpa force overwrite..."
(cd "$TMP" && clasp push)

if [[ -n "$DEPLOYMENT_ID" ]]; then
  echo "Memperbarui deployment yang dipilih..."
  (cd "$TMP" && clasp deploy -i "$DEPLOYMENT_ID" -d "Omah Aksara Admin Studio")
else
  echo "Membuat deployment web app baru..."
  (cd "$TMP" && clasp deploy -d "Omah Aksara Admin Studio")
fi

echo
echo "Salin Web app URL dari output clasp."
echo "Di pengaturan deployment, pastikan Execute as: Me dan Who has access: Only myself."
echo "Script ini hanya mengunggah tiga file Admin Studio; backend RSVP/buku tamu tidak disentuh."
