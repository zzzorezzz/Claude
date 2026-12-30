"""Your list: saved titles and collections.

The list lives in one JSON file. With sync turned on, that file sits in a
cloud folder (Google Drive, OneDrive, Dropbox, iCloud Drive...) that both
computers sync, so it can change underneath us at any time. To cope:

- every title and collection carries a "modified" time, and deletions leave a
  tombstone, so two copies can be merged without losing either side's edits;
- before every read and write the file is checked for outside changes and
  merged in, and "conflicted copy" files made by cloud apps are merged too;
- things that only make sense on one computer (which folder holds a show's
  files) are kept in a separate local file that is never synced.
"""

import copy
import shutil
import threading
import time
import uuid
from pathlib import Path

from .config import read_json, write_json

TYPES = ("movie", "tv", "anime")
FORMATS = ("movie", "series")

# Fields filled from TMDB / MyAnimeList. Refreshing an entry replaces these.
METADATA_FIELDS = (
    "title", "original_title", "aliases", "year", "overview", "tagline", "poster",
    "backdrop", "genres", "rating", "rating_source", "votes", "popularity",
    "revenue", "mal_members", "mal_rank", "runtime", "cast", "studios", "seasons",
    "episodes_total", "airing_status", "trailer", "links", "tmdb_ref", "format",
    "media_type", "tmdb_collection", "date", "language",
    # A show still airing: its next episode and the last one out ({"s", "e", "date", "at"}) and,
    # for an anime, how many are out (TMDB's details; AniList's schedule for MyAnimeList's).
    "next_air", "last_air", "aired",
)

# How often (seconds) to look for changes the other computer made.
CHECK_EVERY = 2.0

# Per-computer fields: kept in the local file, never synced.
LOCAL_DEFAULTS = {
    "local_folder": "",
    "local_file": "",
    # Set with "Not working": Watch now goes online until it's fixed.
    "local_broken": False,
    # "Play this with" on the title's page: "" (use anything), "file", "torrent",
    # "scraped" (your video sites) or "online" (your streaming services).
    "play_with": "",
    # Your own video sites for this title: the one preferred, one per episode (chosen by
    # right-click), the site each episode is linked to, and "keep connected" (that link
    # is played whatever the preferred site says).
    "online_site": "",
    "online_site_eps": {},
    "online_links": {},
    "keep_site": False,
    # The torrent attached stays attached ("Get magnet" doesn't swap it).
    "keep_magnet": False,
    # The streaming service this title opens on (Troubleshoot → streaming service).
    "online_service": "",
    # Your subtitle files, one per episode ({"1:3": path}), and whether ones found online are
    # kept (else deleted 12 hours after they came).
    "subs": {},
    "keep_subs": True,
}


def _blank_item() -> dict:
    now = time.time()
    return {
        "id": uuid.uuid4().hex[:12],
        "type": "movie", "format": "movie", "source": "", "source_id": "",
        "title": "", "original_title": "", "aliases": [], "year": None,
        "overview": "", "tagline": "", "poster": "", "backdrop": "", "genres": [],
        "rating": None, "rating_source": "", "votes": None, "popularity": 0,
        "revenue": None, "mal_members": None, "mal_rank": None, "runtime": None,
        "cast": [], "studios": [], "seasons": [], "episodes_total": None,
        "airing_status": "", "trailer": "", "links": {}, "tmdb_ref": "",
        "next_air": None, "last_air": None, "aired": None,
        # tv / ova / ona / special / tv_special / movie (from MyAnimeList or TMDB).
        "media_type": "", "tmdb_collection": None,
        # Things you control.
        "collections": [],
        "progress": {"season": 1, "episode": 1},
        # Where you stopped in each episode ("1:3") or film ("movie"): {"pos", "dur", "at"}.
        "positions": {},
        "added": now,
        "last_played": None,
        # "Currently watching" on Home: True (playing anything puts it there, or you added it),
        # False (you took it off), None (never played).
        "watching": None,
        "favorite": None,    # one of your favourites since then
        "in_watched": None,  # in your Watched list since then
        "watched_at": None,  # a film: when it was last played to the end
        # Your own review, only in this app: {"stars": 1-5, "text", "at"}.
        "review": None,
        "opened_at": None,   # when its page was last opened (for "Recently opened")
        # False: only in a collection (added from a shared one), not in your everyday rows.
        "listed": True,
        "pending": False,    # added straight away; its full info is still being fetched
        "updated": now,      # when the online info was last fetched
        "modified": now,     # when anything about it last changed (for sync)
    }


def new_item(item_type: str, metadata: dict) -> dict:
    if item_type not in TYPES:
        raise ValueError("type must be movie, tv or anime")
    item = _blank_item()
    item["type"] = item_type
    item["source"] = metadata.get("source", "")
    item["source_id"] = str(metadata.get("source_id", ""))
    for key in METADATA_FIELDS:
        if key in metadata and metadata[key] is not None:
            item[key] = metadata[key]
    if metadata.get("format") not in FORMATS:
        # (what a search result says before its full info comes: a show unless it's a film)
        film = item_type == "movie" or str(metadata.get("media_type") or "").lower() == "movie"
        item["format"] = "movie" if film else "series"
    if not str(item["title"]).strip():
        raise ValueError("title can't be empty")
    return item


def next_episode(item: dict):
    """The (season, episode) after the current progress, or None when finished."""
    season = item["progress"]["season"]
    episode = item["progress"]["episode"]
    counts = {s["number"]: s["episodes"] for s in item.get("seasons", [])}
    count = counts.get(season, 0)
    if count and episode >= count:
        later = sorted(n for n in counts if n > season)
        return (later[0], 1) if later else None
    return season, episode + 1


class Busy(OSError):
    """The list file is there but can't be opened right now (a cloud app or another program
    holding it, a file still downloading)."""


def _read_quiet(path: Path):
    """Read a JSON file that another program (a cloud app) may be writing right
    now. Returns None if it isn't there or isn't a list file (damaged); raises Busy when
    it can't be opened yet. Never moves or changes it."""
    import json
    busy = False
    for _ in range(5):
        try:
            with open(path, encoding="utf-8") as fh:
                data = json.load(fh)
            return data if isinstance(data, dict) else None
        except (FileNotFoundError, NotADirectoryError):
            return None                  # (not there - its folder or drive gone too)
        except OSError:
            busy = True
            time.sleep(0.2)
        except ValueError:
            busy = False
            time.sleep(0.2)
    if busy:
        raise Busy(f"{path} can't be opened right now")
    return None


class Store:
    def __init__(self, shared_path: Path, local_path: Path):
        self._lock = threading.RLock()
        self.local_path = Path(local_path)
        local = read_json(self.local_path, {})
        self._local = {k: v for k, v in local.items() if isinstance(v, dict)} if isinstance(local, dict) else {}
        self._items, self._collections, self._deleted = {}, {}, {}
        self.version = 0
        self.places = 0                  # moves on when only a place in an episode was saved (moved_since)
        self._moved = {}                 # title -> `places` when its place last moved
        self.path = Path(shared_path)
        # This computer's own copy (kept up to date while the list is in a sync folder: it's
        # what's used when that folder isn't there).
        self.mirror = self.local_path.with_name("watchlist.json")
        self.away = None                 # the sync folder's list, while it can't be reached
        self.blocked = False             # the list file couldn't be opened: nothing's written over it
        self._seen = None
        self._checked_at = 0.0
        with self._lock:
            self._load()
            self._take_mirror()
            self._migrate()

    # ---- files

    def _files(self):
        """The list file plus any conflicted copies a cloud app left next to it."""
        files = [self.path]
        if self.path.parent.is_dir():
            files += sorted(p for p in self.path.parent.glob(f"{self.path.stem}*.json")
                            if p != self.path)
        return files

    @staticmethod
    def _mark(row):
        """What tells two versions of a title apart: when it changed, which fields, its places."""
        places = row.get("positions")
        places = sorted((k, p.get("at") if isinstance(p, dict) else None, bool(isinstance(p, dict) and p.get("done")))
                        for k, p in places.items()) if isinstance(places, dict) else None
        return row.get("modified"), repr(row.get("fm")), repr(places)

    def _rows(self):
        """Each title's and collection's last change ({id: _mark}): whether reading another copy
        brought anything in."""
        return {k: self._mark(v) for store in (self._items, self._collections)
                for k, v in store.items()} | {f"deleted:{k}": v for k, v in self._deleted.items()}

    def _take_mirror(self):
        """This computer's own copy put together with the sync folder's list (what was saved to it
        while the folder couldn't be reached - the app closed before it was back - isn't lost),
        and written to the folder when it brought anything in."""
        if self.path == self.mirror or not self.mirror.exists():
            return
        try:
            data = _read_quiet(self.mirror)
        except Busy:
            return
        if not data:
            return
        before = self._rows()
        self._merge(data)
        if self._rows() != before and not self.blocked:
            try:
                self._save()
            except OSError:
                pass

    def _signature(self):
        sig = []
        for p in self._files():
            try:
                st = p.stat()
                sig.append((str(p), st.st_mtime_ns, st.st_size, st.st_ino))
            except OSError:
                pass
        return tuple(sig)

    def _load(self):
        self.blocked = False
        for p in self._files():
            try:
                data = _read_quiet(p)
            except Busy:
                if p == self.path:
                    self.blocked = True          # (read again at the next look, never written over)
                continue
            if data is None:
                if p == self.path and p.exists():
                    # Unreadable even after retrying: keep a copy before we write over it.
                    backup = self.local_path.with_name(f"unreadable-list-{int(time.time())}.json")
                    try:
                        shutil.copy2(p, backup)
                    except OSError:
                        pass
                continue
            self._merge(data)
        self._seen = None if self.blocked else self._signature()

    def _merge(self, data):
        for kind, store in (("items", self._items), ("collections", self._collections)):
            rows = data.get(kind)
            for row in rows if isinstance(rows, list) else []:
                if not isinstance(row, dict) or not row.get("id") or not isinstance(row["id"], str):
                    continue                     # (a damaged copy's row: passed over)
                if kind == "collections" and not isinstance(row.get("name"), str):
                    continue
                if kind == "items" and not (isinstance(row.get("title"), str) and isinstance(row.get("collections", []), list)):
                    continue
                if not isinstance(row.get("modified"), (int, float)):
                    when = row.get("added") or row.get("created") or 0
                    row["modified"] = when if isinstance(when, (int, float)) else 0
                mine = store.get(row["id"])
                if mine is None:
                    store[row["id"]] = row
                elif mine is not row and self._mark(row) != self._mark(mine):
                    store[row["id"]] = self._combine(mine, row)
        deleted = data.get("deleted")
        for obj_id, when in (deleted if isinstance(deleted, dict) else {}).items():
            if isinstance(when, (int, float)) and when > self._deleted.get(obj_id, 0):
                self._deleted[obj_id] = when
        for obj_id, when in self._deleted.items():
            for store in (self._items, self._collections):
                if obj_id in store and store[obj_id]["modified"] <= when:
                    del store[obj_id]
        # Fill in fields newer versions of the app added.
        blank = _blank_item()
        for item in self._items.values():
            if "in_watched" not in item:
                # One version kept the Watched list in "watched_at", which the player
                # also sets when a film is played to the end: only a series could
                # have been put there by hand.
                item["in_watched"] = item.get("watched_at") if item.get("format") == "series" else None
            for key, value in blank.items():
                item.setdefault(key, copy.deepcopy(value))
        for col in self._collections.values():
            col.setdefault("type", None)

    def _migrate(self):
        """Older versions kept each show's folder inside the shared list."""
        moved = False
        for item_id, item in self._items.items():
            found = {k: item.pop(k) for k in LOCAL_DEFAULTS if k in item}
            if found:
                moved = True
                if any(found.values()) and item_id not in self._local:
                    self._local[item_id] = found
        if moved:
            self._save()
            self._save_local()

    def _check(self, force=False):
        """Merge in changes made elsewhere (another computer via the cloud).

        Looking at the file costs real time on a cloud drive (Google Drive's
        virtual drive in particular), so it's done at most every CHECK_EVERY
        seconds - except right before writing, when it always happens."""
        now = time.monotonic()
        if not force and now - self._checked_at < CHECK_EVERY:
            return
        self._checked_at = now
        if self._signature() != self._seen:
            mine = self._rows()
            self._load()
            self.version += 1
            if not self.blocked and not force and self._newer_here(mine):
                try:
                    self._save()
                except OSError:
                    pass

    def _newer_here(self, before):
        """Whether the file just read lacks something this computer had (a title, a change newer than
        the file's): merged here, it's written back so the other computer gets it too."""
        try:
            data = _read_quiet(self.path)
        except Busy:
            return False
        if not isinstance(data, dict):
            return False
        theirs = {}
        for kind in ("items", "collections"):
            for row in data.get(kind) if isinstance(data.get(kind), list) else []:
                if isinstance(row, dict) and isinstance(row.get("id"), str):
                    theirs[row["id"]] = self._mark(row)
        now = self._rows()
        return any(k in now and not k.startswith("deleted:") and theirs.get(k) != now[k] for k in before)

    def _open(self):
        """Ready to be changed: the other computer's latest read first. Raises Busy - before anything
        is changed - when the list's file can't be opened."""
        self._check(force=True)
        if self.blocked:
            raise Busy("your list's file can't be opened right now (a cloud app or another program is "
                       "using it) - nothing was changed; try again in a moment")

    def _save(self, quiet=False):
        """`quiet`: nothing the window needs to draw again for (`version` stays)."""
        self._check(force=True)  # never overwrite what the other computer just wrote
        if self.blocked:
            raise Busy("your list's file can't be opened right now (a cloud app or another program is "
                       "using it) - nothing was changed; try again in a moment")
        data = {"version": 2, "items": list(self._items.values()), "collections": list(self._collections.values()),
                "deleted": self._deleted}
        try:
            write_json(self.path, data, compact=True, durable=True)
        except OSError:
            if self.path == self.mirror:
                raise
            # The sync folder went away (a drive unplugged, the cloud app stopped): this computer's
            # own copy is used until it's back (App.retry_sync), nothing lost meanwhile.
            self.away, self.path = self.path, self.mirror
            write_json(self.path, data, compact=True, durable=True)
        if self.path != self.mirror:
            try:
                write_json(self.mirror, data, compact=True)
            except OSError:
                pass
        self._seen = self._signature()
        if not quiet:
            self.version += 1

    def _save_local(self):
        write_json(self.local_path, self._local, compact=True)

    def use_file(self, shared_path: Path):
        """Switch to another list file (turning sync on/off), merging both."""
        with self._lock:
            self.path, self.away = Path(shared_path), None
            self._load()
            self._take_mirror()
            self._save()

    def current_version(self, force=False):
        with self._lock:
            self._check(force)
            return self.version

    # ---- items

    def _view(self, item):
        view = copy.deepcopy(item)
        view.update(LOCAL_DEFAULTS)
        view.update(self._local.get(item["id"], {}))
        if isinstance(view.get("positions"), dict):
            view["positions"] = {k: v for k, v in view["positions"].items() if not (isinstance(v, dict) and v.get("done"))}
        return view

    def _find(self, item_id):
        if item_id not in self._items:
            raise KeyError(item_id)
        return self._items[item_id]

    @staticmethod
    def _after(obj):
        """Now, or just after the object's last change if the other computer's
        clock is ahead of ours, so this change always counts as the newest."""
        return max(time.time(), obj.get("modified", 0) + 0.001)

    def _touch(self, obj, fields=()):
        """Changed now; `fields`: which of its fields (each remembers when it was changed last, so
        two computers' versions of a title are put together field by field - see _combine)."""
        obj["modified"] = self._after(obj)
        if fields:
            changed = obj.setdefault("fm", {})
            for f in fields:
                changed[f] = obj["modified"]

    @staticmethod
    def _combine(a, b):
        """Two versions of a title (or collection), from this computer and the other: each field as the
        one that changed it last has it - a review written there and a place saved here both stay.
        Places in episodes go episode by episode (the latest of each)."""
        newer, older = (b, a) if b["modified"] > a["modified"] else (a, b)
        out = dict(newer)
        nfm, ofm = newer.get("fm") or {}, older.get("fm") or {}
        nfm, ofm = (nfm if isinstance(nfm, dict) else {}), (ofm if isinstance(ofm, dict) else {})
        for f, when in ofm.items():
            if f in older and isinstance(when, (int, float)) and when > nfm.get(f, 0):
                out[f] = older[f]
        if isinstance(a.get("positions"), dict) and isinstance(b.get("positions"), dict):
            at = lambda p: p.get("at", 0) if isinstance(p, dict) and isinstance(p.get("at", 0), (int, float)) else 0
            places = dict(older["positions"])
            for k, p in newer["positions"].items():
                if k not in places or at(p) >= at(places[k]):
                    places[k] = p
            out["positions"] = places
        changed = dict(ofm)
        changed.update({f: t for f, t in nfm.items() if t >= changed.get(f, 0)})
        if changed:
            out["fm"] = changed
        return out

    @staticmethod
    def _still_shown(item):
        """A title that was only in a collection (not in your everyday list) and is in none now:
        in your list, rather than on no page at all."""
        if item.get("listed") is False and not item["collections"]:
            item["listed"] = True

    def list(self):
        with self._lock:
            self._check()
            return [self._view(i) for i in self._items.values()]

    def get(self, item_id):
        with self._lock:
            self._check()
            return self._view(self._find(item_id))

    def find_source(self, source, source_id):
        with self._lock:
            self._check()
            for item in self._items.values():
                if item["source"] == source and item["source_id"] == str(source_id):
                    return self._view(item)
        return None

    def add(self, item: dict):
        with self._lock:
            self._open()   # (the other computer's latest first: its changes aren't written over)
            item = copy.deepcopy(item)
            local = {k: item.pop(k) for k in LOCAL_DEFAULTS if k in item}
            item["collections"] = [c for c in item.get("collections", []) if c in self._collections]
            self._touch(item)
            self._items[item["id"]] = item
            if any(local.values()):
                self._local[item["id"]] = local
                self._save_local()
            self._save()
            return self._view(item)

    def update(self, item_id, patch: dict):
        """Apply an already-validated patch."""
        with self._lock:
            self._open()
            item = self._find(item_id)
            if "last_played" in patch and "watching" not in patch:
                patch = dict(patch, watching=True)       # (played: it's one you're watching)
            local = {k: v for k, v in patch.items() if k in LOCAL_DEFAULTS}
            shared = {k: v for k, v in patch.items() if k not in LOCAL_DEFAULTS}
            if local:
                self._local.setdefault(item_id, {}).update(copy.deepcopy(local))
                self._save_local()
            if shared:
                shared = copy.deepcopy(shared)
                if isinstance(shared.get("positions"), dict):
                    # (only the episodes named change - the other computer's place in another one,
                    # merged in just now, stays. A place taken away (None: the episode finished)
                    # stays as "done", with when, so the other computer's older place for it doesn't
                    # come back with the next sync)
                    now = time.time()
                    places = dict(item["positions"]) if isinstance(item.get("positions"), dict) else {}
                    for k, v in shared["positions"].items():
                        places[k] = {"done": True, "at": now} if v is None else v
                    shared["positions"] = places
                quiet = set(shared) == {"positions"}
                item.update(shared)
                self._touch(item, shared)
                self._save(quiet)
                if quiet:
                    self.places += 1
                    self._moved[item_id] = self.places
            return self._view(item)

    def moved_since(self, n):
        """The titles whose place in an episode was saved after `places` was `n`."""
        with self._lock:
            return [self._view(self._items[i]) for i, at in self._moved.items() if at > n and i in self._items]

    def update_many(self, patches: dict):
        """Several titles' info ({id: patch}) saved in one go; ones that aren't there any more - or that
        are matched to something else by now than the "_of" they were fetched for - are passed over."""
        with self._lock:
            self._open()
            changed = False
            for item_id, patch in patches.items():
                item = self._items.get(item_id)
                of = patch.get("_of")
                patch = {k: v for k, v in patch.items() if k not in LOCAL_DEFAULTS and k not in ("positions", "_of")}
                if item is None or not patch or (of and tuple(of) != (item.get("source"), item.get("source_id"))):
                    continue
                new = {k: copy.deepcopy(v) for k, v in patch.items() if item.get(k) != v}
                changed = changed or any(k != "updated" for k in new)
                item.update(new)
                self._touch(item, new)
            # (only looked at again, nothing new: no need for the window to draw everything again)
            self._save(quiet=not changed)

    def deleted_ids(self):
        """The titles (and collections) deleted - here or on the other computer."""
        with self._lock:
            self._check()
            return set(self._deleted)

    def delete(self, item_id):
        with self._lock:
            self._open()
            self._deleted[item_id] = self._after(self._find(item_id))
            del self._items[item_id]
            if self._local.pop(item_id, None) is not None:
                self._save_local()
            self._save()

    # ---- collections and folders

    def collections(self):
        with self._lock:
            self._check()
            return copy.deepcopy(list(self._collections.values()))

    def add_collection(self, name: str, kind=None):
        """kind None: a collection any title can join. kind "tv"/"anime"/"movie":
        a folder inside that section, which holds each title at most once."""
        name = (name or "").strip()
        if not name:
            raise ValueError("give it a name")
        with self._lock:
            self._open()
            if any(c["name"].lower() == name.lower() and c.get("type") == kind
                   for c in self._collections.values()):
                raise ValueError(f'you already have one called "{name}"')
            col = {"id": uuid.uuid4().hex[:10], "name": name, "type": kind, "created": time.time()}
            self._touch(col)
            self._collections[col["id"]] = col
            self._save()
            return copy.deepcopy(col)

    def update_collection(self, col_id, patch: dict):
        """Change a collection's other fields (how it's shared, or followed)."""
        with self._lock:
            self._open()
            col = self._collections.get(col_id)
            if col is None:
                raise KeyError(col_id)
            fields = {k: v for k, v in patch.items() if k not in ("id", "name", "type")}
            col.update(copy.deepcopy(fields))
            self._touch(col, fields)
            self._save()
            return copy.deepcopy(col)

    def rename_collection(self, col_id, name: str):
        name = (name or "").strip()
        if not name:
            raise ValueError("give it a name")
        with self._lock:
            self._open()
            col = self._collections.get(col_id)
            if col is None:
                raise KeyError(col_id)
            col["name"] = name
            self._touch(col, ("name",))
            self._save()
            return copy.deepcopy(col)

    def delete_collection(self, col_id):
        with self._lock:
            self._open()
            if col_id not in self._collections:
                raise KeyError(col_id)
            self._deleted[col_id] = self._after(self._collections.pop(col_id))
            for item in self._items.values():
                if col_id in item["collections"]:
                    item["collections"] = [c for c in item["collections"] if c != col_id]
                    self._still_shown(item)
                    self._touch(item, ("collections", "listed"))
            self._save()

    def move_to_folder(self, item_id, folder_id):
        """Put a title in one of its section's folders ("" = no folder)."""
        with self._lock:
            self._open()
            item = self._find(item_id)
            folders = {c["id"] for c in self._collections.values() if c.get("type") == item["type"]}
            if folder_id and folder_id not in folders:
                raise KeyError(folder_id)
            item["collections"] = [c for c in item["collections"] if c not in folders]
            if folder_id:
                item["collections"].append(folder_id)
            self._touch(item, ("collections",))
            self._save()
            return self._view(item)

    def set_item_collections(self, item_id, col_ids):
        with self._lock:
            self._open()
            item = self._find(item_id)
            item["collections"] = [c for c in dict.fromkeys(col_ids) if c in self._collections]
            self._still_shown(item)
            self._touch(item, ("collections", "listed"))
            self._save()
            return self._view(item)
