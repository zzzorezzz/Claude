"""Streaming a show's episodes from a torrent (a magnet link you add to it).

- Adding a magnet only fetches the torrent's list of files (from the people
  sharing it); nothing is downloaded yet. Each video file is matched to an
  episode the same way your downloads are, and you can correct it.
- Playing an episode downloads just that file (and its subtitle, if the
  torrent has one), in order, from the part you're watching. The built-in
  player streams it while it downloads, through the app's own local server,
  so it starts within seconds and skipping ahead fetches that part first.
  While you watch, the next episode downloads too.
- An episode you watched to the end credits is deleted a few minutes later,
  unless "Keep downloaded episodes" is ticked for that show; one you stopped
  part way through is kept. Everything can also be done by hand in the
  Torrents window: pause, resume, choose files, delete files or a torrent.

A pack holding a whole anime franchise (seasons, films, OVAs) is worked out
by packs.py once its list of files arrives: each file is given to the
MyAnimeList entry it belongs to ("assign"), so Season 2's files show up on
Haikyuu!! Second Season, the films on the films, and so on. You can check
and change that in the torrent's "Matched to" window.

Files go in "Watchlist torrents" inside your downloads folder (which the
download sorting skips), or in the app's data folder without one.
"""

import json
import os
import random
import secrets
import shutil
import threading
import time
import urllib.parse
import warnings
from pathlib import Path

from . import config, packs, scanner
from .config import read_json, write_json

# libtorrent 2.1 renamed a few things; the old names still work everywhere.
warnings.filterwarnings("ignore", category=DeprecationWarning, module=r"watchlist\.torrents")

try:
    import libtorrent as lt
except ImportError:  # pragma: no cover - the app still works without torrents
    try:
        from . import lt_android as lt      # on a phone: libtorrent for Android (jlibtorrent)
    except Exception:  # noqa: BLE001
        lt = None

DIR_NAME = "Watchlist torrents"
DELETE_AFTER = 5 * 60         # an episode watched to the end is deleted this long after
OLD_AFTER = 12 * 3600         # any torrent file not played this long after it arrived is deleted (unless kept)
IDLE_STOP = 600             # seconds a torrent nothing is chosen of stays connected
CLEAN_EVERY = 30 * 60         # how often the torrents folder is looked through for those
READ_AHEAD = 32 * 1024 * 1024  # bytes asked for urgently ahead of what's being played
WAIT_FOR_DATA = 90            # seconds a stream waits for a piece before giving up
METADATA_WAIT = 60            # seconds to wait for a magnet's list of files
RESUME_EVERY = 5 * 60         # how often what each torrent has is written down (so a start doesn't check it all again)
RETRY_AFTER = 60              # a torrent stopped by a disk error (full) is tried again this often
PRIORITIES = {0: "Skip", 1: "Normal", 4: "High", 7: "Now"}
# What has to be there before the player opens: the start (where the file says
# what it is), from where you're watching on, and the end (an MKV's index).
BUFFER_START = 2 * 1024 * 1024
BUFFER_AHEAD = 16 * 1024 * 1024
BUFFER_END = 2 * 1024 * 1024


class TorrentError(Exception):
    pass


def available():
    return lt is not None


def _hash_of(obj):
    """The info-hash (as hex) of a torrent handle or add_torrent_params."""
    try:
        hashes = obj.info_hashes() if callable(getattr(obj, "info_hashes", None)) else obj.info_hashes
        return str(hashes.get_best())
    except AttributeError:
        return str(obj.info_hash() if callable(getattr(obj, "info_hash", None)) else obj.info_hash)


def _is_pad(fs, i):
    return bool(fs.file_flags(i) & lt.file_storage.flag_pad_file)


def kind_of(path):
    ext = Path(path).suffix.lower()
    return "video" if ext in scanner.VIDEO_EXTS else "subtitle" if ext in scanner.SUB_EXTS else "other"


def _keep_file(path, dest, tries=40):
    """A finished file moved out to be kept (as your download). Windows lets go of a file libtorrent
    just closed a moment later: tried again for a few seconds, never deleted instead."""
    dest = Path(dest)
    if not os.path.exists(path):
        return dest.exists()
    if dest.exists():
        if dest.stat().st_size == os.path.getsize(path):
            return True                   # (it's there already, whole)
        n = 2                             # (another file of that name - part of one, or a different one: beside it)
        while dest.with_name(f"{dest.stem} ({n}){dest.suffix}").exists():
            n += 1
        dest = dest.with_name(f"{dest.stem} ({n}){dest.suffix}")
    size = os.path.getsize(path)

    def undo():
        """What was written of it before it failed (the disk full) goes - the file itself is still there."""
        try:
            if os.path.exists(path) and dest.exists() and dest.stat().st_size != size:
                dest.unlink()
        except OSError:
            pass
        return False
    for _ in range(tries):
        try:
            Path(dest).parent.mkdir(parents=True, exist_ok=True)
            shutil.move(path, dest)
            return True
        except PermissionError:
            time.sleep(0.25)
        except OSError:
            return undo()
    try:
        shutil.copy2(path, dest)          # (still held: a copy - the torrent's own goes with it)
        return True
    except OSError:
        return undo()


class _Handles(dict):
    """The added torrents' handles; one that's no longer valid is added again as it's used."""

    def __init__(self, heal):
        super().__init__()
        self._heal = heal

    def _fresh(self, h, handle):
        try:
            if handle is not None and not handle.is_valid():
                return self._heal(h)
        except Exception:  # noqa: BLE001 - (it's handed out as it is)
            pass
        return handle

    def get(self, h, default=None):
        handle = super().get(h, default)
        return self._fresh(h, handle) if handle is not default else default

    def __getitem__(self, h):
        return self._fresh(h, super().__getitem__(h))

    def values(self):
        return [self[h] for h in list(self.keys())]

    def items(self):
        return [(h, self[h]) for h in list(self.keys())]


class _Peeker:
    """Looking inside torrents that aren't added, one by one as they come:
    add() starts fetching a torrent's list of files, poll() gives every one
    that has arrived (its seeders kept up to date), close() lets them go."""

    def __init__(self, torrents):
        self.t = torrents
        self.handles = {}
        self.found = {}
        self.folder = torrents.dir / "peek"
        self.folder.mkdir(parents=True, exist_ok=True)

    def add(self, magnet):
        """The torrent's info hash ("" for a magnet that can't be read)."""
        if not lt:
            return ""
        t = self.t
        try:
            p = lt.parse_magnet_uri(magnet)
        except Exception:  # noqa: BLE001 - a broken magnet: skipped
            return ""
        h = _hash_of(p)
        with t.lock:
            t._start()
            rec = t.records.get(h)
            if rec and rec.get("files"):
                self.found[h] = {"files": rec["files"], "seeds": None, "name": rec.get("name") or ""}
                return h
            if h in t.handles or h in self.handles:
                return h
            meta = self.folder / f"{h}.torrent"
            if meta.exists():
                try:
                    p = lt.add_torrent_params()
                    p.ti = lt.torrent_info(str(meta))
                    p.file_priorities = [0] * p.ti.num_files()
                except Exception:  # noqa: BLE001 - fetched again
                    p = lt.parse_magnet_uri(magnet)
            p.save_path = str(self.folder)
            p.flags |= lt.torrent_flags.upload_mode
            p.flags &= ~lt.torrent_flags.auto_managed
            p.flags &= ~lt.torrent_flags.paused
            try:
                self.handles[h] = t.ses.add_torrent(p)
            except Exception:  # noqa: BLE001
                return ""
        return h

    def poll(self):
        for h, handle in list(self.handles.items()):
            try:
                st = handle.status()
            except Exception:  # noqa: BLE001
                continue
            if h not in self.found and st.has_metadata:
                ti = handle.torrent_file()
                fs = ti.files()
                self.found[h] = {"name": ti.name(), "seeds": None,
                                 "files": [{"index": i, "path": fs.file_path(i), "size": fs.file_size(i)}
                                           for i in range(fs.num_files()) if not _is_pad(fs, i)]}
                try:
                    (self.folder / f"{h}.torrent").write_bytes(lt.bencode({"info": lt.bdecode(ti.metadata())}))
                except Exception:  # noqa: BLE001
                    pass
                handle.scrape_tracker()
            if h in self.found and (st.num_complete >= 0 or st.list_seeds):
                self.found[h]["seeds"] = max(st.num_complete, st.list_seeds)
        return {h: dict(v) for h, v in self.found.items()}

    def waiting(self):
        self.poll()
        return [h for h in self.handles if h not in self.found]

    def all_seeded(self):
        self.poll()
        return all(self.found.get(h, {}).get("seeds") is not None for h in self.handles)

    def close(self):
        with self.t.lock:
            for handle in self.handles.values():
                try:
                    self.t.ses.remove_torrent(handle)
                except Exception:  # noqa: BLE001
                    pass
            self.handles = {}


class Torrents:
    SETTINGS = {"user_agent": "WatchAnything", "listen_interfaces": "0.0.0.0:6881,[::]:6881",
                "enable_dht": True, "enable_lsd": True, "enable_upnp": False, "enable_natpmp": False,
                # As fast as the big torrent apps: more people at once, found quicker, and the
                # ones that don't answer given up on sooner.
                "connections_limit": 500, "connection_speed": 50, "peer_connect_timeout": 7,
                "max_peerlist_size": 4000, "active_downloads": 8, "active_limit": 30}

    def __init__(self, app, data_dir):
        self.app = app
        self.dir = Path(data_dir) / "torrents"
        self.dir.mkdir(parents=True, exist_ok=True)
        self.state_path = self.dir / "torrents.json"
        state = read_json(self.state_path, {})
        self.records = state.get("torrents", {}) if isinstance(state, dict) else {}
        self.keep = state.get("keep", {}) if isinstance(state, dict) else {}
        # When each file in the torrents folder was first seen there (its path -> time):
        # the time it arrived, not the file's own dates.
        self.seen = state.get("seen", {}) if isinstance(state, dict) else {}
        # Finished files that couldn't be moved to your downloads (the disk full): never cleaned up.
        self.stay = [str(p) for p in state.get("stay") or []] if isinstance(state, dict) else []
        # (the list of torrents is there but another program held it: nothing's written over it, and
        # nothing's deleted as "left over", until the app starts again)
        self.unread = str(self.state_path) in config.UNREADABLE
        self._take_back(state if isinstance(state, dict) else {})
        self.port_in = int(state.get("port") or 0) if isinstance(state, dict) else 0     # (the port others reach it on)
        self._last_clean = time.time() - CLEAN_EVERY + 120      # the first look, two minutes after starting
        self._last_have = 0.0
        self.lock = threading.RLock()
        self.handles = _Handles(self._heal)
        self._peekers = []           # looks inside torrents that aren't added (_Peeker), open now
        self.ses = None
        self.error = "" if lt else "Torrents need libtorrent, which is missing from this copy of the app."
        self.token = secrets.token_hex(8)
        self.port = 0                       # the app's local server, for stream links
        self.reading = {}                   # (hash, index) -> when a stream last read it
        self.buffers = {}                   # (hash, index) -> the pieces wanted before playing
        self._pieces = {}                   # (hash, piece) -> bytes, from read_piece
        self._piece_cond = threading.Condition()
        self._dirty = False
        self._stop = False
        self.external_ip = ""               # this computer as the internet sees it (for watch-party guests)
        if lt and self.records:
            self._start()
        for h, rec in self.records.items():
            if rec.get("files") and not rec.get("plan"):
                self._quick(rec)
                self._plan_soon(h)          # added before packs were worked out
            elif rec.get("files") and (rec.get("plan") or {}).get("status") in ("working", "failed")                     and "quick" not in rec:
                self._quick(rec)

    # ---- the libtorrent session

    def _start(self):
        if self.ses or not lt:
            return
        settings = dict(self.SETTINGS)
        if settings.get("listen_interfaces", "").endswith(":6881"):
            # A port of its own, picked once: 6881 is the one internet providers slow down most.
            port = self.port_in or random.randint(49160, 65000)
            if port != self.port_in:
                self.port_in = port
                self._save_soon()
            settings["listen_interfaces"] = f"0.0.0.0:{port},[::]:{port}"
        self.ses = lt.session(dict(settings, alert_mask=lt.alert_category.error | lt.alert_category.status
                                   | lt.alert_category.storage))
        for h, rec in list(self.records.items()):
            try:
                self._add_handle(h, rec)
            except Exception as e:  # noqa: BLE001 - one broken torrent mustn't stop the rest
                rec["error"] = str(e)
        threading.Thread(target=self._loop, daemon=True).start()

    def _add_handle(self, h, rec):
        self._release_peek(h)
        meta = self.dir / f"{h}.torrent"
        if meta.exists():
            p = self._resumed(h, rec) or lt.add_torrent_params()
            if p.ti is None:
                p.ti = lt.torrent_info(str(meta))
            prio = self._priorities(rec, p.ti.num_files())
            p.file_priorities = prio
        else:
            p = lt.parse_magnet_uri(rec["magnet"])
            p.flags |= lt.torrent_flags.upload_mode       # only the list of files, for now
        p.save_path = rec["save_path"]
        p.flags &= ~lt.torrent_flags.auto_managed
        if rec.get("paused") or rec.get("done") or rec.get("held"):
            p.flags |= lt.torrent_flags.paused
        else:
            p.flags &= ~lt.torrent_flags.paused
        handle = self.ses.add_torrent(p)
        dict.__setitem__(self.handles, h, handle)
        if meta.exists():
            handle.set_flags(lt.torrent_flags.sequential_download)
        return handle

    def _resume_path(self, h):
        return self.dir / f"{h}.resume"

    def _resumed(self, h, rec):
        """What libtorrent wrote down about a torrent last time (so its files aren't checked
        from scratch), or None: when there's none, or a file it had is gone or shorter now."""
        path = self._resume_path(h)
        if not hasattr(lt, "read_resume_data") or not path.exists():
            return None
        for index, size in (rec.get("on_disk") or {}).items():
            f = next((f for f in rec.get("files") or [] if str(f["index"]) == index), None)
            try:
                if f and os.path.getsize(self.path_of(rec, f)) < size:
                    raise OSError
            except OSError:
                self._forget_resume(h)             # (checked again, from what's really there)
                return None
        try:
            return lt.read_resume_data(path.read_bytes())
        except Exception:  # noqa: BLE001 - unreadable: checked from scratch
            self._forget_resume(h)
            return None

    def _forget_resume(self, h):
        self._resume_path(h).unlink(missing_ok=True)
        rec = self.records.get(h)
        if rec:
            rec.pop("on_disk", None)

    def _save_resume(self, wait=0.0):
        """Ask libtorrent what each torrent has (written down as its answers come, in _alert).
        `wait`: seconds to wait for the answers (when the app closes)."""
        if not self.ses or not hasattr(lt, "save_resume_data_alert"):
            return
        asked = 0
        for h, handle in list(dict.items(self.handles)):
            rec = self.records.get(h)
            try:
                if rec and rec.get("files") and handle.is_valid() and handle.need_save_resume_data():
                    handle.save_resume_data(lt.save_resume_flags_t.flush_disk_cache)
                    asked += 1
            except Exception:  # noqa: BLE001
                continue
        deadline = time.time() + wait
        while wait and asked and time.time() < deadline:
            for a in self.ses.pop_alerts():
                if isinstance(a, (lt.save_resume_data_alert, lt.save_resume_data_failed_alert)):
                    asked -= 1
                self._alert(a)
            self.ses.wait_for_alert(100)

    def _wrote_resume(self, a):
        h = _hash_of(a.handle)
        rec = self.records.get(h)
        if not rec:
            return
        try:
            data = lt.write_resume_data_buf(a.params)
            tmp = self._resume_path(h).with_suffix(".tmp")
            tmp.write_bytes(data)
            tmp.replace(self._resume_path(h))
        except Exception:  # noqa: BLE001 - checked from scratch next time
            return
        # (each file's size now: one that's gone or shorter at the next start means checking again)
        sizes = {}
        for f in rec.get("files") or []:
            try:
                size = os.path.getsize(self.path_of(rec, f))
            except OSError:
                continue
            if size:
                sizes[str(f["index"])] = size
        rec["on_disk"] = sizes
        self._save_soon()

    @staticmethod
    def _priorities(rec, count):
        prio = [0] * count
        for k, v in (rec.get("priorities") or {}).items():
            if int(k) < count:
                prio[int(k)] = int(v)
        return prio

    def _save_soon(self):
        self._dirty = True

    def _save(self):
        with self.lock:
            write_json(self.state_path, self._state(), durable=True)
            self._dirty = False

    def _state(self):
        return {"torrents": self.records, "keep": self.keep, "seen": self.seen, "port": self.port_in, "stay": self.stay}

    def _take_back(self, state):
        """A list of torrents set aside because another program held it when the app last started
        (config.write_json: .kept-...): what's in it is taken back in, before anything's looked at as
        left over. Until that works, nothing's deleted (unread)."""
        for kept in sorted(self.state_path.parent.glob(f"{self.state_path.name}.kept-*")):
            try:
                with open(kept, encoding="utf-8") as fh:
                    old = json.load(fh)
                for mine, key in ((self.records, "torrents"), (self.keep, "keep"), (self.seen, "seen")):
                    for k, v in (old.get(key) or {}).items():
                        mine.setdefault(k, v)
                self.stay += [str(p) for p in old.get("stay") or [] if str(p) not in self.stay]
                if self.unread:
                    continue                 # (the newer one is held now: both, the next time)
                write_json(self.state_path, dict(state, torrents=self.records, keep=self.keep, seen=self.seen, stay=self.stay),
                           durable=True)
                os.replace(kept, kept.with_name(kept.name.replace(".kept-", ".back-")))
            except (OSError, ValueError, AttributeError, TypeError):
                self.unread = True

    # ---- the background loop: alerts, newly found file lists, cleaning up

    def _loop(self):
        last_tick = 0.0
        last_resume = time.time()
        while not self._stop:
            try:
                if time.time() - last_resume >= RESUME_EVERY:
                    last_resume = time.time()
                    self._save_resume()
                self.ses.wait_for_alert(250)
                for a in self.ses.pop_alerts():
                    self._alert(a)
                if time.time() - last_tick >= 1:
                    last_tick = time.time()
                    self._tick()
            except Exception as e:  # noqa: BLE001 - keep the loop alive
                self.error = f"torrents: {e}"
                time.sleep(1)

    def _alert(self, a):
        if isinstance(a, lt.read_piece_alert):
            with self._piece_cond:
                self._pieces[(_hash_of(a.handle), a.piece)] = bytes(a.buffer) if a.buffer else b""
                if len(self._pieces) > 48:
                    for k in list(self._pieces)[:16]:
                        self._pieces.pop(k, None)
                self._piece_cond.notify_all()
        elif isinstance(a, lt.external_ip_alert):
            self.external_ip = str(a.external_address)
        elif hasattr(lt, "save_resume_data_alert") and isinstance(a, lt.save_resume_data_alert):
            with self.lock:
                self._wrote_resume(a)
        elif isinstance(a, (lt.torrent_error_alert, lt.file_error_alert)):
            rec = self.records.get(_hash_of(a.handle))
            if rec:
                rec["error"] = a.message()

    def _tick(self):
        with self.lock:
            for h, handle in list(self.handles.items()):
                rec = self.records.get(h)
                if not rec:
                    continue
                if not rec.get("files") and handle.status().has_metadata:
                    self._got_metadata(h, handle, rec)
            self._prefetch_next()
            self._stop_when_done()
            self._delete_watched()
            self._note_used()
            if time.time() - self._last_have >= 10:
                self._last_have = time.time()
                self._note_have()
            self._retry_errors()
        if time.time() - self._last_clean >= CLEAN_EVERY:
            self._last_clean = time.time()
            threading.Thread(target=self.clean_old, daemon=True).start()
        with self.lock:
            if self._dirty:
                self._save()

    def _got_metadata(self, h, handle, rec):
        ti = handle.torrent_file()
        fs = ti.files()
        try:
            data = lt.bencode({"info": lt.bdecode(ti.metadata())})
            (self.dir / f"{h}.torrent").write_bytes(data)
        except Exception:  # noqa: BLE001 - it can still be fetched again next time
            pass
        rec["name"] = ti.name()
        rec["files"] = [{"index": i, "path": fs.file_path(i), "size": fs.file_size(i)}
                        for i in range(fs.num_files()) if not _is_pad(fs, i)]
        self._quick(rec)
        handle.prioritize_files(self._priorities(rec, fs.num_files()))
        handle.unset_flags(lt.torrent_flags.upload_mode)
        handle.set_flags(lt.torrent_flags.sequential_download)
        rec.pop("error", None)
        self._save_soon()
        self._plan_soon(h)

    def _quick(self, rec):
        """A pack of an anime: until it's worked out with MyAnimeList's facts, its
        files go by their names (see packs.quick_own), so another season's
        episode 1 never plays as this one's."""
        try:
            item = self.app.store.get(rec["item_id"])
        except KeyError:
            return
        if item.get("source") != "mal":
            return
        files = [{"key": f["index"], "rel": f["path"], "size": f["size"]}
                 for f in rec.get("files") or [] if kind_of(f["path"]) == "video"]
        try:
            quick = packs.quick_own(files, item) if len(files) > 1 else None
        except Exception:  # noqa: BLE001 - a name it can't read: the whole torrent stays the title's
            quick = None
        if quick is None:
            rec.pop("quick", None)
        else:
            rec["quick"] = {str(k): v for k, v in quick.items()}

    # ---- adding and removing

    def _save_dir(self):
        folder = self.app.settings.get()["downloads_folder"]
        base = Path(folder) / DIR_NAME if folder and os.path.isdir(folder) else self.dir / "files"
        base.mkdir(parents=True, exist_ok=True)
        return str(base)

    def add(self, item_id, magnet):
        if not lt:
            raise TorrentError(self.error)
        magnet = (magnet or "").strip()
        if not magnet.startswith("magnet:?"):
            raise TorrentError("paste a magnet link (it starts with magnet:?)")
        try:
            p = lt.parse_magnet_uri(magnet)
        except Exception as e:  # noqa: BLE001 - libtorrent raises its own errors
            raise TorrentError("that magnet link can't be read") from e
        h = _hash_of(p)
        with self.lock:
            self._start()
            if h in self.records:
                rec = self.records[h]
                if rec["item_id"] != item_id and not self._owns_any(rec, item_id):
                    raise TorrentError(f"that torrent is already added to {self._title(rec['item_id']) or 'another title'}")
                return self.view(h)
            peeked = self.dir / "peek" / f"{h}.torrent"
            if peeked.exists():
                peeked.replace(self.dir / f"{h}.torrent")    # its list of files is known already
            rec = {"hash": h, "item_id": item_id, "magnet": magnet, "name": p.name or "", "save_path": self._save_dir(),
                   "added": time.time(), "paused": False, "priorities": {}, "overrides": {}, "finished": {},
                   "files": []}
            self.records[h] = rec
            self._add_handle(h, rec)
            self._save()
        return self.view(h)

    def replace_for(self, item_id, keep, keep_done=None):
        """A new magnet for a title: its other torrents go (one connection per title).
        `keep_done`: their fully downloaded files stay (moved out, as your downloads); by
        default when "Keep downloaded episodes" is ticked for the title. A pack other titles
        still use stays for them: only this title's files in it go."""
        if keep_done is None:
            keep_done = bool(self.keep.get(item_id))
        with self.lock:
            old = [h for h, rec in self.records.items() if rec["item_id"] == item_id and h != keep]
            shared = {}
            for h in old:
                rec, cache = self.records[h], {}
                owners = {self._owner(rec, f, cache)[0] for f in rec.get("files") or []}
                others = sorted(o for o in owners if o and o != item_id and self._in_list(o))
                if others:
                    shared[h] = others[0]
        for h in old:
            if h in shared:
                self._let_go(h, item_id, shared[h], keep_done)
            elif keep_done:
                self.remove_keeping(h)
            else:
                self.remove(h)

    def _in_list(self, item_id):
        try:
            self.app.store.get(item_id)
            return True
        except KeyError:
            return False

    def _let_go(self, h, item_id, heir, keep_done):
        """A pack that's no longer this title's, but other titles still use: it's given to one of
        them, and this title's own files in it aren't its any more (not downloaded, and deleted -
        moved out as your downloads when finished and kept)."""
        with self.lock:
            rec = self.records.get(h)
            if rec is None:
                return
            cache = {}
            mine = [f for f in rec.get("files") or [] if self._owner(rec, f, cache)[0] == item_id]
            self._note_have()
            done = [f for f in mine if keep_done and self._finished(rec, f)]
            rec["item_id"] = heir
            for f in mine:
                rec["overrides"][str(f["index"])] = "none"
            if done:
                handle = self.handles.pop(h, None)
                if handle is not None:
                    self.ses.remove_torrent(handle)          # (its files are let go of, to move them)
                    time.sleep(0.4)
                folder = self.app.settings.get()["downloads_folder"]
                target = Path(folder) if folder and os.path.isdir(folder) else self.dir / "kept"
                for f in done:
                    if not _keep_file(self.path_of(rec, f), target / f["path"]):
                        self.stay.append(self.path_of(rec, f))       # (couldn't be moved: it stays where it is)
                        mine.remove(f)
                self._forget_resume(h)
                self._add_handle(h, rec)
            self._save()
        if mine:
            self.delete_files(h, [f["index"] for f in mine])

    def remove_keeping(self, h):
        """A torrent taken away, but what it downloaded whole is kept: moved into your downloads
        folder (or the app's own "kept" folder without one), where it's a download like any other.
        What it hadn't finished goes."""
        with self.lock:
            rec = self.records.get(h)
            if rec is None:
                return {"ok": False}
            # (while libtorrent checks the files after a start they look unfinished: what it had
            # finished before counts too)
            self._note_have()
            files = rec.get("files") or []
            done = [(self.path_of(rec, f), f["path"]) for f in files if self._finished(rec, f)]
            # (noted as whole, yet short on the disk: its last bytes are still being written)
            writing = [f for f in files if (rec.get("have") or {}).get(str(f["index"])) and not self._finished(rec, f)
                       and os.path.isfile(self.path_of(rec, f))]
            folder = self.app.settings.get()["downloads_folder"]
            target = Path(folder) if folder and os.path.isdir(folder) else self.dir / "kept"
        self.remove(h, delete_files=False)
        until = time.time() + 6              # (libtorrent writes what it still holds as the torrent goes)
        while writing and time.time() < until:
            done += [(self.path_of(rec, f), f["path"]) for f in writing if self._finished(rec, f)]
            writing = [f for f in writing if not self._finished(rec, f)]
            if writing:
                time.sleep(0.2)
        kept, stay = [], []
        for path, rel in done:
            (kept if _keep_file(path, target / rel) else stay).append(path)
        if stay:
            with self.lock:
                self.stay += stay            # (couldn't be moved - the disk full: they stay where they are)
                self._save()
        self._later(self._tidy_all, rec)
        return {"ok": True, "kept": len(kept), "stayed": len(stay)}

    def _later(self, step, rec):
        """A tidy-up two seconds on (libtorrent lets go of the files first); called off if the app closes meanwhile."""
        timer = threading.Timer(2, step, args=(rec,))
        timer.daemon = True
        self._timers = [t for t in getattr(self, "_timers", []) if t.is_alive()] + [timer]
        timer.start()

    def _tidy_all(self, rec):
        """After a torrent kept its finished files: what's left of it (unfinished ones) goes."""
        root = Path(rec["save_path"])
        stay = {os.path.normcase(p) for p in self.stay}
        for f in rec.get("files") or []:
            if os.path.normcase(self.path_of(rec, f)) in stay:
                continue
            try:
                (root / f["path"]).unlink(missing_ok=True)
            except OSError:
                pass
        self._tidy(rec)

    def remove(self, h, delete_files=True):
        with self.lock:
            rec = self.records.pop(h, None)
            handle = self.handles.pop(h, None)
            if handle is not None:
                self.ses.remove_torrent(handle, lt.options_t.delete_files if delete_files else 0)
            (self.dir / f"{h}.torrent").unlink(missing_ok=True)
            self._resume_path(h).unlink(missing_ok=True)
            self._save()
        if rec and delete_files:
            # What libtorrent leaves behind (its .parts file, empty folders).
            self._later(self._tidy, rec)
        return {"ok": bool(rec)}

    @staticmethod
    def _tidy(rec):
        root = Path(rec["save_path"])
        for f in rec.get("files") or []:
            top = root / Path(f["path"]).parts[0]
            if top.is_dir() and not any(p.is_file() for p in top.rglob("*")):
                shutil.rmtree(top, ignore_errors=True)
        for parts in root.glob(f".{rec['hash']}*.parts"):
            parts.unlink(missing_ok=True)

    def reassign(self, old_id, new_id):
        """A title merged into another (Use MyAnimeList instead): its torrents are the other's now."""
        with self.lock:
            for rec in self.records.values():
                if rec["item_id"] == old_id:
                    rec["item_id"] = new_id
                for k, v in list((rec.get("overrides") or {}).items()):
                    if isinstance(v, dict) and v.get("item") == old_id:
                        rec["overrides"][k] = dict(v, item=new_id)
            if old_id in self.keep:
                self.keep[new_id] = self.keep.get(new_id) or self.keep.pop(old_id)
                self.keep.pop(old_id, None)
            self._save_soon()

    def forget_item(self, item_id):
        gone = []
        with self.lock:
            for h in [h for h, r in self.records.items() if r["item_id"] == item_id]:
                rec = self.records[h]
                others = {o for f in rec.get("files") or [] for o in [self._owner(rec, f)[0]] if o and o != item_id}
                if others:
                    rec["item_id"] = sorted(others)[0]     # a pack other titles still use: kept for them
                else:
                    gone.append(h)
        for h in gone:
            self.remove(h, delete_files=True)
        self.keep.pop(item_id, None)
        self._save_soon()

    # ---- which title each file is

    def _title(self, item_id):
        try:
            return self.app.store.get(item_id)["title"]
        except KeyError:
            return ""

    def _owner(self, rec, f, cache=None):
        """(item id, season, episode) a file belongs to: what you chose by hand,
        else what the pack's matching gave it, else the torrent's title (season
        and episode then from its name). (None, ...) for a file of no title in
        your list."""
        idx = str(f["index"])
        override = (rec.get("overrides") or {}).get(idx)
        if override == "none":
            return None, None, None
        if isinstance(override, dict):
            return override.get("item"), override.get("season"), override.get("episode")
        if isinstance(override, str) and ":" in override:
            s, e = (int(x) for x in override.split(":"))
            return rec["item_id"], s, e
        assign = (rec.get("assign") or {}).get(idx)
        if assign is not None:
            sid, ep = assign
            if not sid:
                return None, None, None
            cache = {} if cache is None else cache
            if sid not in cache:
                found = self.app.store.find_source("mal", sid)
                cache[sid] = found["id"] if found else None
            return cache[sid], (1 if ep else None), ep
        quick = rec.get("quick")
        if isinstance(quick, dict) and (rec.get("plan") or {}).get("status") != "single":
            # The pack isn't worked out yet: only the files whose names say they're
            # this title's (not another season's, or a film's) count as its own.
            if idx not in quick:
                return None, None, None
            ep = quick[idx]
            return rec["item_id"], (1 if ep else None), ep
        return rec["item_id"], None, None

    def _owns_any(self, rec, item_id):
        cache = {}
        return any(self._owner(rec, f, cache)[0] == item_id for f in rec.get("files") or [])

    def _records_of(self, item_id):
        return [h for h, r in self.records.items() if r["item_id"] == item_id or self._owns_any(r, item_id)]

    # ---- what's in a torrent

    def _rec(self, h):
        rec = self.records.get(h)
        if not rec:
            raise TorrentError("that torrent isn't added any more")
        return rec

    def _file(self, rec, index):
        f = next((f for f in rec.get("files") or [] if f["index"] == index), None)
        if not f:
            raise TorrentError("that file isn't in the torrent")
        return f

    def path_of(self, rec, f):
        return os.path.join(rec["save_path"], f["path"])

    def _progress(self, h):
        handle = self.handles.get(h)
        try:
            return handle.file_progress() if handle is not None else []
        except Exception:  # noqa: BLE001 - a torrent being re-added
            return []

    def complete(self, rec, f, progress=None):
        progress = self._progress(rec["hash"]) if progress is None else progress
        done = progress[f["index"]] if f["index"] < len(progress) else 0
        return f["size"] > 0 and done >= f["size"] and os.path.isfile(self.path_of(rec, f))

    def _finished(self, rec, f):
        """Downloaded whole: now, or before libtorrent started checking it again (and still all there)."""
        if self.complete(rec, f):
            return True
        try:
            # (at least its size: libtorrent can leave a file a little bigger on Windows)
            return bool((rec.get("have") or {}).get(str(f["index"]))) and os.path.getsize(self.path_of(rec, f)) >= f["size"]
        except OSError:
            return False

    @staticmethod
    def _checking(handle):
        try:
            return str(handle.status().state).endswith(("checking_files", "checking_resume_data"))
        except Exception:  # noqa: BLE001
            return True

    def _note_have(self):
        """Which files are downloaded whole, written down (they look unfinished for a while
        after a start, while libtorrent checks them)."""
        for h, rec in self.records.items():
            handle = dict.get(self.handles, h)
            if handle is None or not rec.get("files") or self._checking(handle):
                continue
            progress = self._progress(h)
            have = rec.setdefault("have", {})
            for f in rec["files"]:
                key = str(f["index"])
                if self.complete(rec, f, progress):
                    if not have.get(key):
                        have[key] = True
                        self._save_soon()
                elif have.get(key) and not os.path.isfile(self.path_of(rec, f)):
                    have.pop(key, None)
                    self._save_soon()

    def _retry_errors(self):
        """A torrent libtorrent stopped over a disk error (the disk was full, a drive was away):
        tried again every minute, so it carries on once there's room, without a restart."""
        now = time.time()
        for h, rec in self.records.items():
            handle = dict.get(self.handles, h)
            if handle is None or rec.get("paused") or now - rec.get("retried", 0) < RETRY_AFTER:
                continue
            try:
                errc = getattr(handle.status(), "errc", None)
                if not errc or not errc.value():
                    continue
                rec["retried"] = now
                if shutil.disk_usage(rec["save_path"]).free < 64 * 1024 * 1024:
                    continue                    # (still full)
                handle.clear_error()
                if not rec.get("done") and not rec.get("held"):
                    handle.resume()
                rec.pop("error", None)
                self._save_soon()
            except Exception:  # noqa: BLE001 - tried again next minute
                continue

    def videos(self, item, rec=None):
        """The torrent's video files as videos the rest of the app understands:
        finished ones by their real path, the rest by a stream link."""
        out, cache = [], {}
        recs = [rec] if rec else list(self.records.values())
        for rec in recs:
            progress = self._progress(rec["hash"])
            for f in rec.get("files") or []:
                if kind_of(f["path"]) != "video":
                    continue
                owner, s, e = self._owner(rec, f, cache)
                if owner != item["id"]:
                    continue
                v = self._describe(f["path"], f["size"])
                if item.get("format") == "movie" and owner != rec["item_id"]:
                    v.update(season=None, episodes=[], kind="movie")       # a pack's film, given to the film
                elif e:
                    v.update(season=s, episodes=[e], kind="episode" if s else "special")
                elif owner != rec["item_id"]:
                    v.update(season=1, episodes=v["episodes"][:1] or [1], kind="episode")   # a one-episode OVA
                done = progress[f["index"]] if f["index"] < len(progress) else 0
                whole = self.complete(rec, f, progress)
                v.update(path=self.path_of(rec, f) if whole else self.stream_url(rec["hash"], f["index"], f["path"]),
                         torrent={"hash": rec["hash"], "index": f["index"], "complete": whole,
                                  "rank": self._rank(rec),
                                  "progress": round(done / f["size"], 3) if f["size"] else 0},
                         stream=not whole, dl=False)
                out.append(v)
        return out

    _described = {}

    @classmethod
    def _describe(cls, rel, size):
        """What a file in a torrent is (worked out once: packs can hold hundreds)."""
        from .library import Library
        key = (rel, size)
        if key not in cls._described:
            season, eps = scanner.parse_episode(Path(rel).parts)
            v = {"rel": rel, "name": Path(rel).name, "size": size, "season": season, "episodes": list(eps), "year": None}
            cls._described[key] = Library.describe(v)
        return dict(cls._described[key], episodes=list(cls._described[key]["episodes"]))

    def episodes(self, item):
        """{"s:e": {"hash", "index", "complete", "progress", "name"}} for the
        episodes a show's torrents have."""
        vids = sorted(self.videos(item), key=lambda v: v["torrent"].get("rank", 0)) if item.get("format") == "series" else []
        found = scanner.episode_map(item, vids) if vids else {}           # (the first magnet's file for one both have)
        return {f"{s}:{e}": dict(v["torrent"], name=v["name"]) for (s, e), v in found.items()}

    @staticmethod
    def _rank(rec):
        return rec.get("rank", rec.get("added", 0))

    def move(self, h, step):
        """One of a title's magnets earlier (-1) or later (+1) in its order."""
        with self.lock:
            rec = self._rec(h)
            mine = sorted((self.records[x] for x in self._records_of(rec["item_id"])), key=self._rank)
            for n, r in enumerate(mine):
                r["rank"] = n
            i = mine.index(rec)
            j = max(0, min(len(mine) - 1, i + step))
            mine[i]["rank"], mine[j]["rank"] = j, i
            self._save()

    def download_whole(self, h, index):
        """A file downloaded whole, now, without playing it: every part as it comes (not from
        the start in order, as for watching - that's slower), at full priority. It's deleted by
        the same rules as any other (after watching, or unplayed) unless the title keeps its."""
        with self.lock:
            rec = self._rec(h)
            handle = self.handles.get(h)
            if handle is None:
                raise TorrentError("that torrent isn't loaded")
            self._wait_for_files(h, rec)
            self._file(rec, index)
            rec["priorities"][str(index)] = 7
            rec.setdefault("whole", {})[str(index)] = True
            rec["finished"].pop(str(index), None)
            if rec.get("paused") or rec.pop("held", None):
                rec["paused"] = False
                handle.resume()
            self._wake(h, rec)
            handle.file_priority(index, 7)
            now = time.time()
            if not any(now - at < 120 for (rh, _), at in self.reading.items() if rh == h):
                handle.unset_flags(lt.torrent_flags.sequential_download)      # (nothing streaming from it)
            self._save_soon()

    def stream_url(self, h, index, path):
        return (f"http://127.0.0.1:{self.port}/stream/{self.token}/{h}/{index}/"
                f"{urllib.parse.quote(Path(path).name)}")

    def parse_url(self, path):
        """(hash, index) for one of this app's stream links, else None."""
        prefix = f"http://127.0.0.1:{self.port}/stream/{self.token}/"
        if not isinstance(path, str) or not path.startswith(prefix):
            return None
        parts = path[len(prefix):].split("/")
        if len(parts) < 2 or parts[0] not in self.records or not parts[1].isdigit():
            return None
        return parts[0], int(parts[1])

    def owns(self, item_id, path):
        """A stream link or downloaded file of one of this title's torrents."""
        found = self.find_file(path) if isinstance(path, str) else None
        if not found:
            return False
        rec = self.records[found[0]]
        f = next((f for f in rec.get("files") or [] if f["index"] == found[1]), None)
        if not f:
            return False
        owner = self._owner(rec, f)[0]
        # (A file of no title yet - an extra, or one the pack hasn't placed - is still its torrent's;
        # and any file of the title's own torrent is one you can play for it.)
        return owner == item_id or rec["item_id"] == item_id

    def find_file(self, path):
        """(hash, index) of a torrent's downloaded file, by its path."""
        found = self.parse_url(path)
        if found:
            return found
        real = os.path.realpath(path) if isinstance(path, str) else ""
        for h, rec in self.records.items():
            for f in rec.get("files") or []:
                if os.path.realpath(self.path_of(rec, f)) == real:
                    return h, f["index"]
        return None

    def magnet(self, h):
        rec = self.records.get(h)
        return rec["magnet"] if rec else ""

    def ready_subtitles(self, h, index):
        """The torrent's subtitles for a video that are downloaded already."""
        rec = self.records.get(h)
        if not rec:
            return []
        return [self.path_of(rec, f) for f in self._subtitle_files(rec, index) if self.complete(rec, f)]

    def _subtitle_files(self, rec, index):
        try:
            video = self._file(rec, index)
        except TorrentError:
            return []
        stem = scanner._clean(Path(video["path"]).stem).lower()
        _, eps = scanner.parse_episode(Path(video["path"]).parts)
        out = []
        for f in rec.get("files") or []:
            if kind_of(f["path"]) != "subtitle":
                continue
            s_stem = scanner._clean(Path(f["path"]).stem).lower()
            _, s_eps = scanner.parse_episode(Path(f["path"]).parts)
            if s_stem.startswith(stem) or (eps and s_eps and set(eps) == set(s_eps)):
                out.append(f)
        return out

    # ---- playing

    def prepare(self, h, index):
        """Get a file ready to stream: wanted now, downloaded in order, and not
        on its way to being deleted."""
        with self.lock:
            rec = self._rec(h)
            handle = self.handles.get(h)
            if handle is None:
                raise TorrentError("that torrent isn't loaded")
            self._wait_for_files(h, rec)
            f = self._file(rec, index)
            rec["priorities"][str(index)] = 7
            rec["finished"].pop(str(index), None)
            # This episode alone, as fast as it can come: other episodes wait (the
            # next one comes once this one is all here).
            progress = self._progress(h)
            whole = rec.get("whole") or {}
            for other, prio in list(rec["priorities"].items()):
                if other == str(index) or not prio or whole.get(other):
                    continue                     # ("Download whole" carries on)
                try:
                    of = self._file(rec, int(other))
                except TorrentError:
                    continue
                if kind_of(of["path"]) == "video" and not self.complete(rec, of, progress):
                    rec["priorities"][other] = 0
                    handle.file_priority(int(other), 0)
            if rec.get("paused") or rec.pop("held", None):
                rec["paused"] = False
                handle.resume()
            self._wake(h, rec)
            handle.file_priority(index, 7)
            handle.set_flags(lt.torrent_flags.sequential_download)
            self._save_soon()
            return rec, f

    def buffer(self, h, index, at=0.0):
        """Get a file ready to start playing at `at` (0-1 of the way through):
        those parts first, urgently. {"need", "have" (bytes), "ready", "rate",
        "peers", "seeds", "done" (0-1 of the whole file)}."""
        with self.lock:
            rec = self._rec(h)
            handle = self.handles.get(h)
            if handle is None:
                raise TorrentError("that torrent isn't loaded")
            f = self._file(rec, index)
            ti = handle.torrent_file()
            if ti is None:
                raise TorrentError("the torrent's list of files isn't here yet")
            fs = ti.files()
            offset, plen, size = fs.file_offset(index), ti.piece_length(), f["size"]

            def pieces(a, b):
                a, b = max(0, a), min(size, b)
                return set(range((offset + a) // plen, (offset + max(a + 1, b) - 1) // plen + 1)) if b > a else set()
            start = int(size * max(0.0, min(float(at or 0), 0.97)))
            want = sorted(pieces(0, BUFFER_START) | pieces(start, start + BUFFER_AHEAD) | pieces(size - BUFFER_END, size))
            key = (h, index)
            if self.buffers.get(key, {}).get("at") != at:
                # The end and the start first (the player looks at both before anything plays).
                head = pieces(0, BUFFER_START)
                tail = pieces(size - BUFFER_END, size)
                order = sorted(want, key=lambda p: (0 if p in head else 1 if p in tail else 2, p))
                for n, piece in enumerate(order):
                    if not handle.have_piece(piece):
                        handle.set_piece_deadline(piece, 100 + 40 * n)
                self.buffers[key] = {"at": at, "pieces": want}
            have = sum(1 for p in want if handle.have_piece(p))
            st = handle.status()
            progress = self._progress(h)
        whole = min(size, len(want) * plen)
        return {"need": whole, "have": min(whole, have * plen), "ready": have == len(want),
                "rate": st.download_rate, "peers": st.num_peers, "seeds": st.num_seeds,
                "done": round((progress[index] if index < len(progress) else 0) / size, 3) if size else 0}

    def _wait_for_files(self, h, rec):
        deadline = time.time() + METADATA_WAIT
        while not rec.get("files"):
            handle = self.handles.get(h)
            if handle is not None and handle.status().has_metadata:
                self._got_metadata(h, handle, rec)
                break
            if time.time() > deadline:
                raise TorrentError("nobody sharing this torrent could be reached to get its list of files")
            self.lock.release()
            try:
                time.sleep(0.5)
            finally:
                self.lock.acquire()

    def my_address(self):
        """"ip:port" where other people's apps can connect to this one's torrents
        (a watch-party guest downloads straight from the host this way), or ""."""
        if not self.ses or not self.external_ip:
            return ""
        try:
            port = self.ses.listen_port()
        except Exception:  # noqa: BLE001
            return ""
        ip = self.external_ip
        return f"[{ip}]:{port}" if ":" in ip else f"{ip}:{port}"

    def add_peer(self, h, address):
        """Connect a torrent to someone known to have it (the watch-party host)."""
        handle = self.handles.get(h)
        host, _, port = (address or "").rpartition(":")
        host = host.strip("[]")
        if handle is None or not host or not port.isdigit():
            return False
        try:
            handle.connect_peer((host, int(port)))
            return True
        except Exception:  # noqa: BLE001 - an address that can't be used
            return False

    def file_in(self, h, index):
        """(path in the torrent, size) of one file, once the list of files is known."""
        with self.lock:
            rec = self._rec(h)
            self._wait_for_files(h, rec)
            f = self._file(rec, index)
            return f["path"], f["size"]

    def hash_of_magnet(self, magnet):
        try:
            return _hash_of(lt.parse_magnet_uri(magnet))
        except Exception as e:  # noqa: BLE001
            raise TorrentError("that magnet link can't be read") from e

    def wait_for_files(self, h):
        """Until a torrent's list of files is known (a minute at most)."""
        with self.lock:
            self._wait_for_files(h, self._rec(h))

    def subtitles(self, h, index, wait=20):
        """The torrent's subtitle files for a video, downloaded first (they're small)."""
        rec = self._rec(h)
        subs = self._subtitle_files(rec, index)
        if not subs:
            return []
        handle = self.handles[h]
        with self.lock:
            for f in subs:
                rec["priorities"][str(f["index"])] = 7
                handle.file_priority(f["index"], 7)
            self._save_soon()
        deadline = time.time() + wait
        while time.time() < deadline and not all(self.complete(rec, f) for f in subs):
            time.sleep(0.3)
        return [self.path_of(rec, f) for f in subs if self.complete(rec, f)]

    def read(self, h, index, start, end):
        """The bytes start..end (inclusive) of a file, as they arrive."""
        rec = self._rec(h)
        f = self._file(rec, index)
        handle = self.handles[h]
        ti = handle.torrent_file()
        # (The handle is looked up again as it goes: deleting another file puts the torrent back.)
        fs = ti.files()
        offset, plen = fs.file_offset(index), ti.piece_length()
        last_piece = (offset + f["size"] - 1) // plen
        key = (h, index)
        handle.clear_piece_deadlines()
        pos = start
        while pos <= end:
            self.reading[key] = time.time()
            handle = self.handles.get(h) or handle
            piece = (offset + pos) // plen
            ahead = max(4, READ_AHEAD // plen)
            for n, p in enumerate(range(piece, min(piece + ahead, last_piece) + 1)):
                if not handle.have_piece(p):
                    handle.set_piece_deadline(p, 300 + 150 * n)
            if piece != last_piece and not handle.have_piece(last_piece):
                handle.set_piece_deadline(last_piece, 600)      # players look at the end first
            data = self._piece(h, handle, piece)
            begin = offset + pos - piece * plen
            chunk = data[begin:begin + (end - pos + 1)]
            if not chunk:
                return
            yield chunk
            pos += len(chunk)

    def _piece(self, h, handle, piece):
        deadline = time.time() + WAIT_FOR_DATA
        try:
            while not handle.have_piece(piece):
                if time.time() > deadline:
                    raise TorrentError("the torrent stopped sending data")
                time.sleep(0.05)
        except RuntimeError as e:                 # (libtorrent: "invalid torrent handle used" - it was removed)
            raise TorrentError("the torrent was removed") from e
        if getattr(lt, "PIECES_FROM_DISK", False):
            return lt.piece_bytes(handle, piece, self.records[h]["save_path"])
        key = (h, piece)
        with self._piece_cond:
            readers = self.__dict__.setdefault("_piece_readers", {})
            readers[key] = readers.get(key, 0) + 1
            try:
                self._pieces.pop(key, None)
                handle.read_piece(piece)
                until = time.time() + 15
                while key not in self._pieces:
                    if not self._piece_cond.wait(timeout=max(0.01, until - time.time())) and time.time() >= until:
                        raise TorrentError("couldn't read the downloaded data")
                return self._pieces[key]
            finally:
                # (two streams can read the same piece: it goes once the last of them has it)
                readers[key] -= 1
                if readers[key] <= 0:
                    readers.pop(key, None)
                    self._pieces.pop(key, None)

    def size(self, h, index):
        return self._file(self._rec(h), index)["size"]

    def finished_watching(self, h, index):
        """Watched to the end credits: deleted in a few minutes (unless kept)."""
        with self.lock:
            rec = self.records.get(h)
            if rec:
                rec["finished"][str(index)] = time.time()
                self._save_soon()

    def _prefetch_next(self):
        """While an episode streams, the one after it and the one before it download too:
        quietly while it's still coming, then as fast as it once it's all here. Moving to
        another episode moves them with it (only the episode being watched counts)."""
        now = time.time()
        recent = [(at, key) for key, at in self.reading.items() if now - at <= 30]
        for at, (h, index) in sorted(recent)[-1:]:
            rec = self.records.get(h)
            f = next((f for f in (rec or {}).get("files") or [] if f["index"] == index), None)
            try:
                # (a file the pack hasn't placed yet: its torrent's own title)
                item = self.app.store.get(self._owner(rec, f)[0] or rec["item_id"]) if f else None
            except KeyError:
                item = None
            if not item:
                continue
            eps = self.episodes(item)
            here = next((k for k, v in eps.items() if v["hash"] == h and v["index"] == index), None)
            if not here:
                continue
            done = eps[here]["complete"]
            s, e = (int(x) for x in here.split(":"))
            nxt = eps.get(f"{s}:{e + 1}") or eps.get(f"{s + 1}:1")
            last_before = max((k for k in eps if k.startswith(f"{s - 1}:")), key=lambda k: int(k.split(":")[1]),
                              default=None) if s > 1 else None
            prev = eps.get(f"{s}:{e - 1}") or (eps.get(last_before) if last_before else None)
            for ep in (nxt, prev):
                if not ep or ep["complete"]:
                    continue
                # (while this one comes: just a little; once it's all here: as fast as it)
                want = 7 if done else 1
                other = self.records.get(ep["hash"])
                handle = self.handles.get(ep["hash"])
                if other is not None and handle is not None and int(other["priorities"].get(str(ep["index"]), 0)) < want:
                    other["priorities"][str(ep["index"])] = want
                    handle.file_priority(ep["index"], want)
                    self._wake(ep["hash"], other)          # (a torrent stopped as done: going again)
                    self._save_soon()

    def stop_streaming(self):
        """The player was closed: the torrents it was playing from stop downloading (what's
        downloaded stays). Playing one of their episodes again starts them again."""
        with self.lock:
            hashes = {h for (h, _), at in self.reading.items() if time.time() - at < 600}
            for h in hashes:
                rec, handle = self.records.get(h), self.handles.get(h)
                if rec is None or handle is None or rec.get("paused"):
                    continue
                rec["held"] = True
                handle.pause()
            with self._piece_cond:
                self._pieces.clear()
            self.reading.clear()
            if hashes:
                self._save_soon()

    def _stop_when_done(self):
        """Everything wanted is downloaded: the torrent stops, so it doesn't keep
        uploading (sharing) in the background. It starts again when you play or
        ask for something it doesn't have yet."""
        now = time.time()
        idle = self.__dict__.setdefault("_idle", {})        # (a torrent nothing's chosen of -> since when)
        for h, rec in self.records.items():
            handle = self.handles.get(h)
            if handle is None or rec.get("paused") or rec.get("done") or not rec.get("files"):
                continue
            if any(now - at < 120 for (rh, _), at in self.reading.items() if rh == h):
                continue                     # still streaming from it
            progress = self._progress(h)
            wanted = [f for f in rec["files"] if int(rec["priorities"].get(str(f["index"]), 0)) > 0]
            if not wanted:
                # (nothing chosen of it yet: kept ready for a while - playing it starts faster - then it rests)
                if now - idle.setdefault(h, now) < IDLE_STOP:
                    continue
            else:
                idle.pop(h, None)
            if all(self.complete(rec, f, progress) for f in wanted):
                idle.pop(h, None)
                rec["done"] = True
                handle.pause()
                self._save_soon()

    def _wake(self, h, rec):
        """A torrent stopped because it was done: going again (something new is wanted)."""
        if rec.get("done") and not rec.get("paused"):
            rec["done"] = False
            handle = self.handles.get(h)
            if handle is not None:
                handle.resume()

    def _delete_watched(self):
        now = time.time()
        playing = self._playing_paths()
        for h, rec in list(self.records.items()):
            # Deleting puts the torrent back for a moment: not while any of its
            # episodes is streaming (it happens once you stop).
            if any(now - at < 120 for (rh, _), at in self.reading.items() if rh == h):
                continue
            gone = []
            for index, at in list((rec.get("finished") or {}).items()):
                if now - at < DELETE_AFTER:
                    continue
                try:
                    f = self._file(rec, int(index))
                except TorrentError:
                    rec["finished"].pop(index, None)
                    continue
                if self.keep.get(self._owner(rec, f)[0] or rec["item_id"]):
                    continue                 # (kept: "Keep downloaded episodes" is ticked for the title)
                if self.path_of(rec, f) in playing or self.stream_url(h, f["index"], f["path"]) in playing:
                    continue
                gone.append(int(index))
            if gone:
                self.delete_files(h, gone)   # (together: the torrent taken out and put back once)

    def _note_used(self):
        """Remember when each file was last streamed (a file in use isn't old)."""
        for (h, index), at in list(self.reading.items()):
            rec = self.records.get(h)
            if rec is None:
                continue
            used = rec.setdefault("used", {})
            if at - used.get(str(index), 0) > 600:
                used[str(index)] = round(at)
                self._save_soon()

    def _folders(self):
        """The torrents folders (only these are ever cleaned)."""
        out = {str(Path(r["save_path"])) for r in self.records.values() if r.get("save_path")}
        folder = self.app.settings.get()["downloads_folder"]
        if folder and os.path.isdir(folder):
            out.add(str(Path(folder) / DIR_NAME))
        out.add(str(self.dir / "files"))
        return [f for f in out if Path(f).name in (DIR_NAME, "files") and os.path.isdir(f)]

    def clean_old(self, now=None):
        """Every so often, in the background: files in the torrents folder that
        arrived at least 12 hours ago and haven't been played since are deleted,
        unless they're a show's with "Keep downloaded episodes" on. Files of no
        torrent (left over) go the same way. Returns how many were deleted."""
        now = now or time.time()
        deleted = 0
        if self.unread:
            return 0
        playing = self._playing_paths() | set(self.stay)
        with self.lock:
            known = {}                                          # path -> (hash, index)
            for h, rec in self.records.items():
                for f in rec.get("files") or []:
                    known[os.path.normcase(self.path_of(rec, f))] = (h, f["index"])
            on_disk = set()
            for folder in self._folders():
                for root, _dirs, names in os.walk(folder):
                    for name in names:
                        on_disk.add(os.path.join(root, name))
            self.seen = {p: t for p, t in self.seen.items() if p in on_disk}
            for p in on_disk:
                self.seen.setdefault(p, now)
            self._save_soon()
            todo = []
            for p in on_disk:
                h, index = known.get(os.path.normcase(p)) or (None, None)
                rec = self.records.get(h) or {}
                if h and int((rec.get("priorities") or {}).get(str(index), 0)) > 0 and not (rec.get("have") or {}).get(str(index)) \
                        and not rec.get("paused") and not rec.get("held") and not rec.get("done"):
                    self.seen[p] = now                          # (still coming: its time starts when it's all here)
                    continue
                if now - self.seen[p] < OLD_AFTER or p in playing:
                    continue
                found = known.get(os.path.normcase(p))
                if not found:
                    m = Path(p).name
                    if m.startswith(".") and m.endswith(".parts") and any(m[1:].startswith(h) for h in self.records):
                        continue                                # an active torrent's own bookkeeping
                    todo.append((p, None))
                    continue
                h, index = found
                rec = self.records[h]
                if any(now - at < OLD_AFTER for (rh, ri), at in self.reading.items() if rh == h and ri == index):
                    continue
                if now - (rec.get("used") or {}).get(str(index), 0) < OLD_AFTER:
                    continue
                f = self._file(rec, index)
                if self.keep.get(self._owner(rec, f)[0] or rec["item_id"]) or self.keep.get(rec["item_id"]):
                    continue
                if self.stream_url(h, index, f["path"]) in playing:
                    continue
                todo.append((p, found))
        # (a torrent's files together: it's taken out and put back once, not once a file)
        by_torrent = {}
        for p, found in todo:
            if found:
                by_torrent.setdefault(found[0], []).append((p, found[1]))
                continue
            try:
                os.remove(p)
                deleted += 1
            except OSError:
                continue
            self.seen.pop(p, None)
        for h, files in by_torrent.items():
            try:
                self.delete_files(h, [i for _, i in files])
            except (OSError, TorrentError):
                continue
            deleted += len(files)
            for p, _ in files:
                self.seen.pop(p, None)
        for folder in self._folders():                          # folders left empty
            for root, dirs, names in sorted(os.walk(folder), key=lambda x: -len(x[0])):
                if root != folder and not os.listdir(root):
                    try:
                        os.rmdir(root)
                    except OSError:
                        pass
        if deleted:
            self._save_soon()
        return deleted

    def clean_leftovers(self):
        """When the app starts: what's left of torrents that are gone (removed in the Torrents
        window, or with a title) - their downloaded files in the torrents folders, their saved
        .torrent files, peeks at torrents never added - is deleted now, not some hours later.
        Only the app's own torrents folders are looked in. Returns how many things went."""
        gone = 0
        if self.unread or self.state_path.with_suffix(self.state_path.suffix + ".broken").exists():
            # (the list of torrents couldn't be read: every download would look left over - kept
            # until it's sorted out, rather than deleted)
            return 0
        playing = self._playing_paths() | set(self.stay)
        with self.lock:
            known = {os.path.normcase(self.path_of(rec, f)) for rec in self.records.values() for f in rec.get("files") or []}
            hashes = set(self.records)
            waiting = any(not rec.get("files") for rec in self.records.values())     # (a list of files not here yet)
            folders = self._folders()
        if not waiting:
            for folder in folders:
                for root, _dirs, names in os.walk(folder):
                    for name in names:
                        p = os.path.join(root, name)
                        if os.path.normcase(p) in known or p in playing:
                            continue
                        if name.startswith(".") and name.endswith(".parts") and any(name[1:].startswith(h) for h in hashes):
                            continue                         # (a torrent's own bookkeeping)
                        try:
                            os.remove(p)
                            gone += 1
                        except OSError:
                            pass
                for root, _dirs, _names in sorted(os.walk(folder), key=lambda x: -len(x[0])):
                    if root != folder and not os.listdir(root):
                        try:
                            os.rmdir(root)
                        except OSError:
                            pass
        for saved in list(self.dir.glob("*.torrent")) + list(self.dir.glob("*.resume")):
            if saved.stem not in hashes:
                saved.unlink(missing_ok=True)
                gone += 1
        for peek in (self.dir / "peek").glob("*"):
            if time.time() - peek.stat().st_mtime > 3600 and peek.stem not in hashes:
                peek.unlink(missing_ok=True)
                gone += 1
        return gone

    def _playing_paths(self):
        """Every file something is playing or about to: the player here, a phone's player (its
        episodes, sent from here or being converted for it) - none of them deleted meanwhile."""
        paths = set()
        session = self.app.player.session
        if session and not session.ended:
            paths |= {e["path"] for e in session.entries}
        sessions = getattr(self.app, "web_sessions", None)
        for web in list(sessions.values()) if isinstance(sessions, dict) else []:
            if not getattr(web, "ended", False):
                paths |= {e.get("path") for e in getattr(web, "entries", []) if e.get("path")}
        jobs = getattr(getattr(self.app, "web_jobs", None), "by_device", None)
        for job in list(jobs.values()) if isinstance(jobs, dict) else []:
            if isinstance(getattr(job, "source", None), str) and job.source:
                paths.add(job.source)
        return paths

    # ---- doing things by hand

    def set_keep(self, item_id, keep):
        with self.lock:
            self.keep[item_id] = bool(keep)
            self._save()

    def set_priority(self, h, index, priority):
        if priority not in PRIORITIES:
            raise TorrentError("unknown priority")
        with self.lock:
            rec = self._rec(h)
            self._file(rec, index)
            rec["priorities"][str(index)] = priority
            handle = self.handles.get(h)
            if handle is not None and rec.get("files"):
                handle.file_priority(index, priority)
                if priority:
                    self._wake(h, rec)
            self._save_soon()

    def set_episode(self, h, index, key, item_id=None):
        """Which episode a file is ("s:e", of item_id when it's another title
        than the torrent's), not an episode ("none"), or automatic (None)."""
        with self.lock:
            rec = self._rec(h)
            self._file(rec, index)
            if key in (None, ""):
                rec["overrides"].pop(str(index), None)
            elif key == "none":
                rec["overrides"][str(index)] = key
            elif isinstance(key, str) and key.count(":") == 1 and all(x.isdigit() for x in key.split(":")):
                s, e = (int(x) for x in key.split(":"))
                if item_id and item_id != rec["item_id"]:
                    rec["overrides"][str(index)] = {"item": item_id, "season": s, "episode": e}
                else:
                    rec["overrides"][str(index)] = key
            else:
                raise TorrentError("episode must look like 1:5")
            self._save_soon()

    def pause(self, h, paused=True):
        with self.lock:
            rec = self._rec(h)
            rec["paused"] = bool(paused)
            rec["done"] = False              # (resumed by hand: it checks again)
            handle = self.handles.get(h)
            if handle is not None:
                handle.pause() if paused else handle.resume()
            self._save_soon()

    def delete_file(self, h, index):
        return self.delete_files(h, [index])

    def delete_files(self, h, indexes):
        """Delete downloaded files and stop downloading them. (libtorrent keeps
        its files open, so the torrent is taken out and put back around it.)"""
        with self.lock:
            rec = self._rec(h)
            files = [self._file(rec, i) for i in indexes]
            for f in files:
                for kept in ("finished", "have", "whole"):
                    (rec.get(kept) or {}).pop(str(f["index"]), None)
                rec["priorities"][str(f["index"])] = 0
            handle = self.handles.pop(h, None)
            if handle is not None:
                self.ses.remove_torrent(handle)
                time.sleep(0.4)
            for f in files:
                path = Path(self.path_of(rec, f))
                for _ in range(10):
                    try:
                        path.unlink(missing_ok=True)
                        break
                    except PermissionError:      # Windows: still closing
                        time.sleep(0.3)
            self._forget_resume(h)           # (what it wrote down had these files)
            self._add_handle(h, rec)
            self._save()
        return {"ok": True}

    # ---- looking inside torrents that aren't added (Get magnet compares them)

    def peek_many(self, magnets, wait=45):
        """{info hash: {"files", "seeds", "name"}} for torrents that aren't added:
        each one's list of files, fetched from the people sharing it (nothing
        else is downloaded), then let go. Seeds is what its trackers say, or
        how many were reached; None when unknown."""
        peeker = self.peeker()
        try:
            for m in magnets:
                peeker.add(m)
            deadline = time.time() + wait
            settle = None
            while time.time() < deadline and peeker.waiting():
                time.sleep(0.3)
            while peeker.handles and not peeker.all_seeded():
                settle = settle or time.time() + 6
                if time.time() > min(settle, deadline + 6):
                    break
                time.sleep(0.3)
            return peeker.poll()
        finally:
            peeker.close()

    def peeker(self):
        peeker = _Peeker(self)
        with self.lock:
            self._peekers = [p for p in self._peekers if p.handles] + [peeker]
        return peeker

    def _release_peek(self, h):
        """A torrent being added that's also being looked inside: the look lets it go first (else
        it would take the added one's handle with it as it closes), and libtorrent is given a moment
        to finish letting it go."""
        for peeker in list(self._peekers):
            handle = peeker.handles.pop(h, None)
            if handle is None:
                continue
            try:
                self.ses.remove_torrent(handle)
            except Exception:  # noqa: BLE001
                pass
            for _ in range(50):
                try:
                    if not handle.is_valid():
                        break
                except Exception:  # noqa: BLE001
                    break
                time.sleep(0.1)

    def _heal(self, h):
        """A handle libtorrent let go of, for a torrent that's still added: added again."""
        with self.lock:
            rec = self.records.get(h)
            if rec is None:
                dict.pop(self.handles, h, None)
                return None
            try:
                return self._add_handle(h, rec)
            except Exception:  # noqa: BLE001 - it stays gone (shown as not loaded)
                dict.pop(self.handles, h, None)
                return None

    # ---- packs: which title each file is, worked out across the franchise

    def _plan_soon(self, h):
        threading.Thread(target=self.make_plan, args=(h,), daemon=True).start()

    def make_plan(self, h, use_ai=True):
        """Work out a torrent that may hold a whole anime franchise. Only an
        anime from MyAnimeList is worked out this way (other shows are one
        title with seasons); a torrent of one entry's episodes stays as it was."""
        rec = self.records.get(h)
        if not rec or not rec.get("files"):
            return
        settings = self.app.settings.get()
        try:
            item = self.app.store.get(rec["item_id"])
        except KeyError:
            return
        files = [{"key": f["index"], "rel": f["path"], "size": f["size"]}
                 for f in rec["files"] if kind_of(f["path"]) == "video"]
        if item.get("source") != "mal" or not settings.get("mal_client_id") or len(files) < 2:
            with self.lock:
                rec["plan"] = {"status": "single"}
                self._save_soon()
            return
        with self.lock:
            rec["plan"] = dict(rec.get("plan") or {}, status="working")
        try:
            result = packs.plan(settings, item["source_id"], files, use_ai=use_ai)
        except Exception as e:  # noqa: BLE001 - MyAnimeList unreachable: try again next start
            with self.lock:
                rec["plan"] = {"status": "failed", "error": str(e)[:200]}
                self._save_soon()
            return
        targets = {v[0] for g in result["groups"] for v in g["parts"].values() if v[0]}
        with self.lock:
            if targets <= {item["source_id"]}:
                rec["plan"] = {"status": "single"}
                rec.pop("assign", None)
                rec.pop("quick", None)
            else:
                rec["plan"] = {
                    "status": "ready", "by": result["by"], "anchor": item["source_id"],
                    "entries": [{k: e.get(k) for k in ("source_id", "title", "kind", "media_type", "episodes", "year",
                                                       "relation", "poster")} for e in result["entries"]],
                    "groups": [{"id": g["id"], "kind": g["kind"], "label": g["label"], "season": g["season"],
                                "files": g["files"], "episodes": [[k, n] for k, n in g["episodes"].items()],
                                "sample": g["sample"], "why": g["why"], "by": g["by"], "sure": g["sure"]}
                               for g in result["groups"]]}
                rec["assign"] = {str(k): v for g in result["groups"] for k, v in g["parts"].items()}
            self._save()

    def wait_for_plan(self, h, wait=90):
        """Until a pack is worked out (so its files are on the right titles)."""
        deadline = time.time() + wait
        while time.time() < deadline:
            rec = self.records.get(h)
            if not rec or (rec.get("plan") or {}).get("status") not in (None, "", "working"):
                return
            time.sleep(0.3)

    def _missing(self, rec):
        """MyAnimeList entries the pack has files of that aren't in your list."""
        sids = {v[0] for v in (rec.get("assign") or {}).values() if v and v[0]}
        return sorted(sid for sid in sids if not self.app.store.find_source("mal", sid))

    def plan_view(self, h):
        rec = self._rec(h)
        plan = rec.get("plan") or {}
        if plan.get("status") != "ready":
            return {"hash": h, "status": plan.get("status") or ("loading" if not rec.get("files") else "working"),
                    "error": plan.get("error", "")}
        in_list = {}
        for e in plan["entries"]:
            found = self.app.store.find_source("mal", e["source_id"])
            in_list[e["source_id"]] = found["id"] if found else None
        titles = {e["source_id"]: e["title"] for e in plan["entries"]}
        assign = rec.get("assign") or {}
        groups = []
        for g in plan["groups"]:
            parts = [assign.get(str(k)) or [None, None] for k in g["files"]]
            targets = []
            for sid, ep in parts:
                t = next((t for t in targets if t["source_id"] == sid), None)
                if not t:
                    t = {"source_id": sid, "title": titles.get(sid, "") if sid else "", "item_id": in_list.get(sid),
                         "files": 0, "first": ep, "last": ep}
                    targets.append(t)
                t["files"] += 1
                if ep:
                    t["first"] = min(t["first"] or ep, ep)
                    t["last"] = max(t["last"] or ep, ep)
            groups.append({"id": g["id"], "kind": g["kind"], "label": g["label"], "count": len(g["files"]),
                           "sample": g["sample"], "why": g["why"], "by": g["by"], "sure": g["sure"],
                           "targets": targets})
        return {"hash": h, "status": "ready", "by": plan["by"], "name": rec.get("name") or "",
                "entries": [dict(e, item_id=in_list[e["source_id"]]) for e in plan["entries"]],
                "groups": groups, "missing": self._missing(rec)}

    def set_group(self, h, gid, source_id):
        """Point a group of a pack's files at another entry (None: at nothing)."""
        with self.lock:
            rec = self._rec(h)
            plan = rec.get("plan") or {}
            g = next((g for g in plan.get("groups") or [] if g["id"] == gid), None)
            if not g:
                raise TorrentError("that group isn't in the torrent any more")
            if source_id is not None and source_id not in {e["source_id"] for e in plan["entries"]}:
                raise TorrentError("that isn't one of the franchise's entries")
            group = dict(g, episodes={k: n for k, n in g["episodes"]})
            ents = [dict(e, names=[e["title"]]) for e in plan["entries"]]
            for k, v in packs.regroup(group, ents, source_id, plan["anchor"]).items():
                rec.setdefault("assign", {})[str(k)] = v
                rec["overrides"].pop(str(k), None)
            g.update(why="you chose it", by="you", sure=True)
            self._save()
        return self.plan_view(h)

    # ---- for the Torrents window

    def view(self, h):
        rec = self._rec(h)
        handle = self.handles.get(h)
        st = handle.status() if handle is not None else None
        progress = self._progress(h)
        item = None
        try:
            item = self.app.store.get(rec["item_id"])
        except KeyError:
            pass
        cache, owners = {}, {}
        for f in rec.get("files") or []:
            if kind_of(f["path"]) == "video":
                owners[f["index"]] = self._owner(rec, f, cache)[0]
        eps, titles = {}, {}
        for owner in {o for o in owners.values() if o}:
            try:
                it = self.app.store.get(owner)
            except KeyError:
                continue
            titles[owner] = it["title"]
            if it.get("format") == "series":
                for key, v in self.episodes(it).items():
                    if v["hash"] == h:
                        eps[v["index"]] = key
            else:
                eps.update({i: "film" for i, o in owners.items() if o == owner})
        files = []
        for f in rec.get("files") or []:
            done = progress[f["index"]] if f["index"] < len(progress) else 0
            override = rec["overrides"].get(str(f["index"]))
            owner = owners.get(f["index"])
            files.append({"index": f["index"], "path": f["path"], "size": f["size"], "done": done,
                          "kind": kind_of(f["path"]), "priority": int(rec["priorities"].get(str(f["index"]), 0)),
                          "episode": eps.get(f["index"]), "item_id": owner, "item_title": titles.get(owner, ""),
                          "override": (f'{override["season"]}:{override["episode"]}' if isinstance(override, dict)
                                       else override),
                          "complete": self.complete(rec, f, progress),
                          "finished_at": rec["finished"].get(str(f["index"]))})
        state = "paused" if rec.get("paused") else "done" if rec.get("done") else "loading" if not rec.get("files") else (
            str(st.state).split(".")[-1] if st else "stopped")
        return {"hash": h, "item_id": rec["item_id"], "title": item["title"] if item else "", "name": rec.get("name") or "",
                "magnet": rec["magnet"], "save_path": rec["save_path"], "added": rec["added"], "state": state,
                "paused": bool(rec.get("paused")), "error": rec.get("error", ""),
                "down": st.download_rate if st else 0, "up": st.upload_rate if st else 0,
                "peers": st.num_peers if st else 0, "seeds": st.num_seeds if st else 0,
                "wanted": st.total_wanted if st else 0, "wanted_done": st.total_wanted_done if st else 0,
                "keep": bool(self.keep.get(rec["item_id"])), "files": files,
                "plan": {"status": (rec.get("plan") or {}).get("status", ""),
                         "titles": len({o for o in owners.values() if o}),
                         "missing": len(self._missing(rec))}}

    def all(self, item_id=None):
        with self.lock:
            hashes = list(self.records) if item_id is None else self._records_of(item_id)
            return {"available": bool(lt), "error": self.error, "keep_after": DELETE_AFTER,
                    "torrents": [self.view(h) for h in hashes]}

    def _export_missing(self, limit=64 * 1024 * 1024):
        """Files downloaded whole whose bytes are still only in libtorrent's .parts file (they came
        in pieces shared with a file being played while they themselves were skipped): written out,
        so what's written down about the torrent is what's on disk (else it's checked again)."""
        if getattr(lt, "PIECES_FROM_DISK", False):
            return 0
        written = 0
        for h, rec in list(self.records.items()):
            handle = dict.get(self.handles, h)
            if handle is None or not rec.get("files"):
                continue
            try:
                ti = handle.torrent_file()
                progress = self._progress(h)
            except Exception:  # noqa: BLE001
                continue
            if ti is None:
                continue
            fs, plen = ti.files(), ti.piece_length()
            for f in rec["files"]:
                path = self.path_of(rec, f)
                done = progress[f["index"]] if f["index"] < len(progress) else 0
                wanted = int((rec.get("priorities") or {}).get(str(f["index"]), 0)) > 0
                if not wanted or not f["size"] or f["size"] > limit or done < f["size"] or os.path.isfile(path):
                    continue
                offset = fs.file_offset(f["index"])
                data = b""
                try:
                    for piece in range(offset // plen, (offset + f["size"] - 1) // plen + 1):
                        data += self._piece(h, handle, piece)
                except TorrentError:
                    continue
                start = offset - (offset // plen) * plen
                if len(data) < start + f["size"]:
                    continue                     # (libtorrent couldn't read it all: checked again instead)
                try:
                    Path(path).parent.mkdir(parents=True, exist_ok=True)
                    Path(path).write_bytes(data[start:start + f["size"]])
                    written += 1
                except OSError:
                    continue
        return written

    def shutdown(self):
        for timer in getattr(self, "_timers", []):
            timer.cancel()                       # (what's left over goes at the next start: clean_leftovers)
        try:
            if self.ses and not self._stop:
                self._export_missing()           # (while the alerts that bring its pieces are still read)
        except Exception:  # noqa: BLE001 - checked again next time instead
            pass
        self._stop = True
        if self.ses:
            try:
                # (stopped first: what's written down is then what's on disk, nothing half-written)
                self.ses.pause()
                self._save_resume(wait=3)
            except Exception:  # noqa: BLE001 - checked from scratch next time
                pass
            self._save()
