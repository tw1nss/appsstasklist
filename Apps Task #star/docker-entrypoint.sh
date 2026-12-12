#!/bin/sh
set -e

# Pastikan folder persistent volume upload selalu ada dan dapat ditulis oleh user nextjs (UID 1001)
mkdir -p /app/uploads/proofs
chown -R nextjs:nodejs /app/uploads

# Jalankan proses aplikasi dengan non-root user nextjs
exec su-exec nextjs:nodejs "$@"
