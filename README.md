# Archive: 92 photoreal exercise media files (2026-12-22)

These are 46 MP4 demonstrations and 46 WebP posters named `cga-photoreal-*`. They were found untracked in `production-source/media/` on 2026-12-22 at 04:56 UTC.

Main's `.gitignore` excludes that folder's generated media, so the files are kept here as a recoverable archive. This branch shares no history with main and is never deployed.

Files:
- `cga-photoreal-media-20261222.tar.gz`: all 92 files.
- `MANIFEST.csv`: file name, size, SHA-256 and timestamp.
- `SHA256SUMS`: checksums for each file.
- `ARCHIVE.sha256`: checksum of the tarball.

To restore:

    sha256sum -c ARCHIVE.sha256
    mkdir restore && tar -xzf cga-photoreal-media-20261222.tar.gz -C restore
    (cd restore && sha256sum -c ../SHA256SUMS)

These files have not been reviewed. Before any of them goes into the app, it must pass individual review and the source-asset pipeline.
