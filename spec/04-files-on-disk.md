## 4. Files on disk

Each project owns a directory `<GAMES_DIR>/<slug>/`. The **working tree** on
disk is the source of truth for file content — there is no `files` table. The
listing is a `readdir`, and the same bytes are what the public plays.

### Path validation (⚠️ security boundary)

A **project path** is the API's identifier for a file inside the working tree.
It must satisfy all of:

- Non-empty, ≤ 200 characters, `/`-separated, relative.
- No leading `/`, no backslashes, no C0 control characters or DEL.
- No Unicode format characters anywhere: soft hyphen, zero-width
  spaces and joiners, bidi overrides, BOM. macOS treats several as
  ignorable, so `.gi<ZWSP>t` opens the real `.git` directory, and a bidi
  override makes a filename render as something other than what it is.
- No empty segments (`a//b`), no segment equal to `.` or `..`.
- No segment equal to `.git`, compared case-insensitively — that is the
  repository's own metadata. Note this is equality, not a prefix test:
  `.gitignore` and `.gitattributes` are ordinary files and stay allowed,
  and the format-character ban above is what closes the spoofing route that
  a prefix test would otherwise be needed for.
- No segment with leading or trailing whitespace.
- ≤ 8 path segments.

The validator returns a reason string rather than throwing, so a tool can
hand an LLM its own correction; route handlers use a wrapper that converts
the reason to a 400.

After validation the path is resolved against the project directory and the
result must still be inside it (prefix comparison including a trailing
separator). Both checks run on every read, write, delete, move, and public
serve. Symlinks are never created by the app; a symlink placed by hand is not
followed for serving (`lstat` check).

### Caps

- Per file: 10 MB.
- Per project: 200 MB total, 500 files.
- Injected into an agent's context: see §8.

### Mime for serving

Chosen from the extension, not from any client claim:

`.html .css .js .mjs .json .txt .md .csv .svg .png .jpg .jpeg .gif .webp .ico
.mp3 .ogg .wav .m4a .aac .opus .flac .webm .mp4 .m4v .mov .glb .gltf .woff
.woff2 .ttf`

Every file answers one byte range with a 206 (`parseRange`), and a range
outside the file with a 416. iOS Safari plays no `<video>` from a server that
will not; several ranges in one request, or any `If-Range`, get the whole
file.

`.glb` and `.gltf` are 3D models, ahead of any renderer the studio carries
(ideas/modularity.md): a loader's `fetch` reads any type, so they are for a
direct visit and for the upload guess, which sends them to `assets/models/`
by extension, a model having no shape to measure.

The four audio types past `.wav` are what a phone or a tablet exports music
as. Without them an uploaded track is served as an opaque download and an
`<audio>` asked to play it gets silence with nothing said about why.

Any other extension is stored normally but served as
`application/octet-stream` with `Content-Disposition: attachment`.

### The media store

`<MEDIA_DIR>/ab/<hash>.<ext>` (`server/media.js`, ideas/galleries.md): pictures,
movies and music outside any game's git, each kept once under its sha256, with
a `media` row (§3). Nothing serves it or writes it from a route yet;
galleries are its first user.

- ⚠️ **The kind is sniffed from the first 12 bytes** — PNG, JPEG, GIF, WebP;
  MP4 (named ISO brands only), QuickTime, WebM; MP3, M4A, Ogg, WAV — and
  anything else is a 415. That is what keeps an SVG or a page, which a
  browser would run, out of it, and an iPhone's HEIC (an `ftyp` whose brand
  is not a movie's) from being kept as a movie nothing plays. The extension
  is the sniffed kind's, so serving it is `serveFile` as for any file.
- No cap on a file: the per-file 10 MB above is git's. An upload is stopped
  mid-stream only where it passes the uploader's 1 GB (§10).
- The bytes stream to `tmp/` while hashed and counted, and only a whole,
  recognised file is renamed to its name — a refusal or a dropped upload
  leaves nothing. A name already there is the same bytes, so nothing is
  replaced.
- ⚠️ **Made clean before it is named** (`server/clean.js`, since
  2026-11-03): everything a camera or an app wrote about a file — EXIF, GPS,
  XMP, IPTC, comments, tags — taken off, and nothing it looks or sounds like
  touched, so a phone's location never lands in the store. A JPEG keeps its
  JFIF, its ICC colour profile, Adobe's colour flag and its Orientation,
  rewritten as an EXIF of that one tag; every scan is kept byte for byte
  (tables between a progressive JPEG's scans included), and whatever follows
  the end — a phone's second picture, with an EXIF of its own — goes. A PNG
  keeps the chunks that draw it, an APNG's included; a WebP loses its EXIF
  and XMP chunks and the flags that announced them. All three in plain JS,
  no ffmpeg; a GIF is clean as it comes. A movie or a song needs ffmpeg:
  its first picture and first sound copied, not re-encoded, into a file of
  the same kind with nothing else (`-c copy -map_metadata -1`), which drops a
  phone's location and timecode tracks and keeps its rotation — during the
  upload, a second or two for a big movie, so the store never holds the
  located one. With no ffmpeg a movie is kept as it came, `clean = 0`. A
  picture this cannot follow is kept as it came too. At boot, every file a
  gallery shows that is not clean is put through the same door and its items
  moved onto the clean bytes (`cleanGalleries`), its compressed copy with
  it; the old bytes stay, as below, but nothing reaches them.
- **Compressed copies** (`server/compress.js`, since 2026-11-03): with ffmpeg
  on the server (`FFMPEG`, else the PATH; ffprobe beside it, or `FFPROBE`),
  every file added to a gallery is offered to it after the upload has
  answered — one at a time, at the lowest priority, an hour at most each. The
  common, easy kinds only: a JPEG, or a PNG with no see-through, becomes a
  JPEG at most 2048 px on its long side; a PNG with see-through a PNG that
  size; an animated GIF a silent looping H.264 MP4; a movie an H.264 MP4 at
  most 1920 px on its long side; a WAV an M4A. Kept only at **half the
  original's size or less** — except a movie whose original is HEVC, kept
  whatever its size, because Chrome plays an iPhone's HEVC badly or not at
  all. What ffmpeg writes goes through `putMedia` like any upload, sniffed
  and named. ⚠️ A photo is turned upright from its EXIF Orientation, read here
  with ffmpeg's own turning off (`-noautorotate`), because some ffmpeg
  versions turn a JPEG by it and others do not; a movie's rotation ffmpeg
  applies the same in every version. Every copy is written with no metadata
  (`-map_metadata -1`) and stored as clean. With no
  ffmpeg nothing is compressed and everything else is as it was; at boot,
  every gallery file not yet tried is queued, so a studio that gains ffmpeg
  catches up by itself.
- **A movie's poster** (`posterOne`, 2027-01-01): after its compressed
  copy, one frame of a movie as a JPEG at most 960 a side — a second in,
  where a movie has usually stopped being black, and its first frame when
  it is shorter than that (past the end ffmpeg writes nothing and says
  nothing) — read from the compressed copy where there is one. It is what a
  gallery's card shows of a movie: a phone's browser draws nothing of one
  nobody has played, so a card was the see-through checker. Another media
  in the store, through `putMedia`, kept only if it sniffs as a picture;
  tried once (`posters`, §3), and at boot every movie with no row is
  queued, so the movies from before get theirs at the first boot. With no
  ffmpeg there is none, and a card is the movie itself from a moment in
  (`#t=0.1`, which is what makes Safari draw a frame) on a plain panel.
  Either way a movie's card wears a play mark, in the studio and behind a
  share link, and the opened movie wears the poster until it plays.
- ⚠️ **Never changed and never deleted by the studio.** A name is enough to
  know a file has been backed up: `npm run backup -- <db> <mediaDest>` copies,
  after the database's snapshot, every file `mediaDest` lacks, through a
  `.part` so an interrupted copy is not taken for a made one. Every deploy
  keeps one such folder, `~/backups/media`, only ever added to.
