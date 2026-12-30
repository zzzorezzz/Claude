"""The built-in player: mpv, started and followed by the app.

mpv plays in its own window. The app talks to it over mpv's JSON IPC
connection (a named pipe on Windows, a Unix socket on a Mac) to learn which
file is playing and how far in you are, so it can save your place, resume
later and mark an episode watched when you reach its end.
"""

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

SAVE_EVERY = 45        # seconds between saving your place while watching (and at every pause and stop)
RESUME_FROM = 30       # don't bother resuming in the first 30 seconds


def find_mpv():
    """The mpv bundled with the app, or one that's installed."""
    candidates = []
    if os.environ.get("WATCHLIST_MPV"):
        candidates.append(Path(os.environ["WATCHLIST_MPV"]))
    if getattr(sys, "frozen", False):
        base = Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
        candidates += [base / "mpv" / "mpv.exe", base / "mpv" / "mpv"]
        # Watchlist.app/Contents/MacOS/Watchlist -> Contents/Resources/mpv.app
        contents = Path(sys.executable).resolve().parent.parent
        candidates.append(contents / "Resources" / "mpv.app" / "Contents" / "MacOS" / "mpv")
    if sys.platform == "win32":
        for env in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
            if os.environ.get(env):
                candidates.append(Path(os.environ[env]) / "mpv" / "mpv.exe")
    elif sys.platform == "darwin":
        candidates += [Path("/Applications/mpv.app/Contents/MacOS/mpv"),
                       Path("/opt/homebrew/bin/mpv"), Path("/usr/local/bin/mpv")]
    for c in candidates:
        if c.is_file():
            return str(c)
    return shutil.which("mpv") or ""


SKIP_SCRIPT = Path(__file__).resolve().parent / "mpv_scripts" / "watchlist_skip.lua"


# The player's look: modern controls (uosc) with the app's colours, kept in a
# config folder of the app's own (scripts/, fonts/ and script-opts/ inside it).
UI_DIR = Path(__file__).resolve().parent / "mpv_config"


def _config_dir():
    """The player's settings folder. mpv keeps small files of its own next to its settings
    (its caches); inside the Mac app those would be changes to the app itself, which macOS
    blocks ("prevented from modifying apps"). So the packaged app's player uses a copy kept
    with your data, refreshed when the app is updated."""
    if not (getattr(sys, "frozen", False) and sys.platform != "win32"):
        return UI_DIR
    from . import __version__
    from .config import default_data_dir
    target = default_data_dir() / "player"
    try:
        stamp = target / ".version"
        if not stamp.is_file() or stamp.read_text().strip() != __version__:
            if target.exists():
                shutil.rmtree(target, ignore_errors=True)
            shutil.copytree(UI_DIR, target)
            stamp.write_text(__version__)
        return target
    except OSError:
        return UI_DIR


def ui_args(theme="violet"):
    """Modern controls when they're bundled (in the app's colour theme); otherwise mpv's own, tidied up."""
    if (UI_DIR / "scripts" / "uosc" / "main.lua").is_file():
        from .config import THEMES
        accent, second, bg = THEMES.get(theme) or THEMES["violet"]
        text = "111111" if theme == "mono" else "ffffff"
        colors = (f"foreground={accent},foreground_text={text},background={bg},background_text=e6e9f2,"
                  f"curtain={bg},success=4ade80,error=ff6b81,match={second},heatmap={second}")
        # The controls hide after 5 seconds without the mouse moving or a key pressed (even
        # with the mouse resting over them), and come back when it moves or a key is used.
        return [f"--config-dir={_config_dir()}", "--osc=no", "--osd-bar=no", "--border=yes", "--cursor-autohide=5000",
                "--osd-font-size=30", "--osd-border-size=1.5", "--osd-color=#FFE6E9F2", "--osd-shadow-offset=1",
                f"--script-opts-append=uosc-color={colors}",
                f"--script-opts-append=uosc-chapter_ranges=openings:{second}55,endings:{second}55,ads:ff6b8166"]
    return ["--script-opts-append=osc-layout=bottombar", "--script-opts-append=osc-seekbarstyle=bar",
            "--script-opts-append=osc-hidetimeout=900", "--script-opts-append=osc-fadeduration=150",
            "--osd-font-size=30", "--osd-border-size=1.5"]


def script_args(skip_intro, theme="violet"):
    """Loads the opening/ending skipper (Shift+S toggles it while watching) and the player's look."""
    args = ui_args(theme)
    if SKIP_SCRIPT.is_file():
        args += [f"--script={SKIP_SCRIPT}", f"--script-opts-append=watchlist-skip={'yes' if skip_intro else 'no'}"]
    return args


_started = []    # every mpv this app started (so quitting the app closes them all)


def kill_children():
    """End every player window this app started that is still open."""
    for proc in list(_started):
        try:
            if proc.poll() is None:
                proc.kill()
        except OSError:
            pass


def web_log():
    """Where the player writes what happened, for videos from your own sites (so a
    stream that won't play can say why)."""
    path = Path(tempfile.gettempdir()) / "watchanything-mpv.log"
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass
    return str(path)


def why_it_stopped(session):
    """A short reason from the player's log when it closed without playing ("" if unknown)."""
    try:
        lines = (Path(tempfile.gettempdir()) / "watchanything-mpv.log").read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return ""
    for line in reversed(lines[-200:]):
        m = re.search(r"HTTP error (\d{3})|(\d{3}) (?:Forbidden|Not Found|Unauthorized)", line)
        if m:
            code = m.group(1) or m.group(2)
            return {"403": "the site refused it (403 - it may only play on its own page)", "404": "it's gone (404)",
                    "401": "it needs a sign-in (401)"}.get(code, f"the site answered {code}")
    for line in reversed(lines[-200:]):
        if re.search(r"Failed to open|Failed to recognize file format|No video or audio streams|Errors when loading file", line):
            return line.split("]", 1)[-1].strip()[:140]
    return ""


def finished(pos, dur):
    """Seen enough of it to count as watched: 90% in, or into the last two minutes of something
    longer than ten (a short of a minute or two isn't watched by being opened)."""
    return bool(dur) and dur > 0 and pos is not None and (pos / dur >= 0.9 or (dur > 600 and dur - pos <= 120))


def resume_point(saved):
    """Where to start a file again, from its saved {"pos", "dur"} (0 = the start)."""
    if not saved:
        return 0
    pos, dur = saved.get("pos") or 0, saved.get("dur") or 0
    if pos < RESUME_FROM or finished(pos, dur):
        return 0
    return max(0, pos - 5)


class _Connection:
    """mpv's JSON IPC: a named pipe on Windows, a Unix socket elsewhere."""

    def __init__(self, address, timeout=20):
        deadline = time.monotonic() + timeout
        while True:
            try:
                if sys.platform == "win32":
                    self._file = open(address, "r+b", buffering=0)  # noqa: SIM115
                    self._sock = None
                else:
                    self._sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                    self._sock.connect(address)
                    self._file = self._sock.makefile("rb")
                return
            except OSError:
                if self._sock_open():
                    self._sock.close()
                if time.monotonic() > deadline:
                    raise
                time.sleep(0.1)

    def _sock_open(self):
        return getattr(self, "_sock", None) is not None

    def send(self, *commands):
        # Everything is sent up front: on Windows, writing to the pipe while a
        # read is waiting on it can block, so after this we only read.
        data = b"".join(json.dumps({"command": c}).encode() + b"\n" for c in commands)
        if self._sock:
            self._sock.sendall(data)
        else:
            self._file.write(data)

    def messages(self):
        while True:
            try:
                line = self._file.readline()
            except (OSError, ValueError):
                return
            if not line:
                return
            try:
                yield json.loads(line)
            except ValueError:
                continue

    def close(self):
        for thing in (self._file, self._sock):
            try:
                if thing:
                    thing.close()
            except OSError:
                pass


def _file_opt(name, value):
    """One of loadfile's options, its value quoted as mpv reads it (%length%value)."""
    return f"{name}=%{len(value.encode('utf-8'))}%{value}"


class Session:
    """One run of mpv: a playlist of entries, followed until mpv closes.

    entries: [{"path", "sub", "key", "label"}] where key identifies what the
    file is ("1:3" for season 1 episode 3, "movie" for a film).
    """

    def __init__(self, mpv, item_id, entries, start=0, extra_args=(), on_progress=None,
                 on_finished=None, on_exit=None, audio_langs="", first=0, playlist=False):
        """`playlist`: every entry goes to mpv as one playlist (a whole season, each found
        when it opens), starting at entries[first]; titles and subtitles are set as each opens."""
        self.mpv, self.item_id, self.entries = mpv, item_id, entries
        playlist = playlist or len(entries) > 40     # (more don't fit on a command line)
        self.playlist, self._seek_to = playlist, (start if playlist and start else 0)
        self.start_at, self.extra_args, self.audio_langs = start, list(extra_args), audio_langs
        self.on_progress = on_progress or (lambda *a: None)
        self.on_finished = on_finished or (lambda *a: None)
        self.on_exit = on_exit or (lambda *a: None)
        self.index, self.pos, self.dur, self.paused = first, None, None, False
        self.pos_at = 0.0            # when pos was last reported (time.monotonic())
        self.stalled, self.stall_seen = False, -1e9   # waiting for its video (and when it last did)
        self.listeners = []          # called with every message from mpv (watch parties)
        self._pending_sub = None
        self._swapping = None        # the path of the episode's other file coming in (swap)
        # Between files (one ended, the next not known yet): where it is and how long it is are
        # the next file's, kept until mpv says which entry that is (it can be slow to).
        self._between, self._held, self._opened_at = False, {}, 0.0
        self.loaded = False          # the current entry's file is open (its extra tracks can be added)
        self.connected, self.error, self.ended = False, "", False
        self.stopping = False        # closed by the app (stop)
        self.done = set()
        self._untold = []            # watched to the end, but the list couldn't be written: told again
        self._untold_at = 0.0
        self.proc = None
        self._last_save = 0.0
        tag = uuid.uuid4().hex[:10]
        self.address = (rf"\\.\pipe\watchlist-mpv-{tag}" if sys.platform == "win32"
                        else os.path.join(tempfile.gettempdir(), f"watchlist-mpv-{tag}.sock"))

    def command(self):
        base = list(self.mpv) if isinstance(self.mpv, (list, tuple)) else [self.mpv]
        # (keep-open: a file's end - the real one or a site's video stopping early - is the
        # player script's to say what happens, when it's there: watchlist_skip.lua)
        scripted = any(str(a).startswith("--script=") and "watchlist_skip" in str(a) for a in self.extra_args)
        cmd = base + [f"--input-ipc-server={self.address}", "--force-window=immediate",
               f"--keep-open={'always' if scripted else 'no'}", "--keep-open-pause=no", "--idle=no", "--save-position-on-quit=no", "--resume-playback=no", "--terminal=no",
               "--sub-auto=fuzzy", "--slang=en,eng,english", "--autofit-larger=90%x90%",
               "--title=${media-title} - Watch Anything",
               # Video sites' chunks can be named like pictures (.image, .jpg...): newer FFmpeg
               # (the Mac's) turns those down unless told not to.
               "--demuxer-lavf-o-append=extension_picky=0"]
        if self.audio_langs:
            cmd.append(f"--alang={self.audio_langs}")
        cmd += self.extra_args
        if self.playlist:
            if self._seek_to:
                # (where you stopped: the first episode is asked for from there, not jumped to)
                cmd.append(f"--script-opts-append=watchlist-start={int(self._seek_to)}")
                self._seek_to = 0
            listing = self._listing = Path(tempfile.gettempdir()) / f"watchanything-{self.address[-10:]}.m3u"
            lines = ["#EXTM3U"]
            for entry in self.entries:
                lines += [f"#EXTINF:-1,{(entry.get('label') or '').replace(chr(10), ' ')}", entry["path"]]
            listing.write_text("\n".join(lines) + "\n", encoding="utf-8")
            return cmd + [f"--playlist={listing}", f"--playlist-start={self.index}"]
        if self.index:
            cmd.append(f"--playlist-start={self.index}")   # (the episodes before it are there for Previous)
        for i, entry in enumerate(self.entries):
            cmd.append("--{")
            if entry.get("label"):
                cmd.append(f"--force-media-title={entry['label']}")
            if entry.get("sub"):
                cmd.append(f"--sub-file={entry['sub']}")
            if i == self.index and self.start_at:
                cmd.append(f"--start={int(self.start_at)}")
            cmd += [entry["path"], "--}"]
        return cmd

    def start(self):
        kwargs = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL,
                  "stderr": subprocess.DEVNULL}
        if sys.platform == "win32":
            kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
        self.proc = subprocess.Popen(self.command(), **kwargs)
        _started.append(self.proc)
        threading.Thread(target=self._follow, daemon=True).start()
        return self

    # ---- following playback

    def current(self):
        return self.entries[self.index] if 0 <= self.index < len(self.entries) else None

    def _save(self, force=False):
        entry = self.current()
        if self._untold and time.monotonic() - self._untold_at > 5:
            self._tell_finished()
        if entry and self.pos is not None and (force or time.monotonic() - self._last_save >= SAVE_EVERY):
            self._last_save = time.monotonic()
            try:
                self.on_progress(self.item_id, entry, self.pos, self.dur)
            except Exception:  # noqa: BLE001 - (the list's file is held by another program: again in a few seconds)
                self._last_save -= SAVE_EVERY - 4

    def _tell_finished(self):
        """Episodes watched to their end that the list doesn't know of yet."""
        self._untold_at = time.monotonic()
        for entry in list(self._untold):
            try:
                self.on_finished(self.item_id, entry)
            except Exception:  # noqa: BLE001 - told again later
                return
            self._untold.remove(entry)

    def _wrap_up_current(self, reached_end=False):
        entry = self.current()
        if not entry or entry["key"] in self.done:
            return
        if reached_end or finished(self.pos, self.dur):
            self.done.add(entry["key"])
            self._untold.append(entry)
            self._tell_finished()
        else:
            self._save(force=True)

    def _follow(self):
        conn = None
        try:
            conn = _Connection(self.address)
            self.connected = True
            conn.send(["observe_property", 1, "time-pos"], ["observe_property", 2, "duration"],
                      ["observe_property", 3, "playlist-pos"], ["observe_property", 4, "pause"],
                      ["observe_property", 5, "path"], ["observe_property", 6, "paused-for-cache"])
            for msg in conn.messages():
                event = msg.get("event")
                if event == "property-change":
                    name, data = msg.get("name"), msg.get("data")
                    if self._between and self._opened_at and time.monotonic() - self._opened_at > 2:
                        self._arrived()        # (opened a while ago and mpv never said it's another entry: the same one)
                    if name in ("time-pos", "duration") and data is not None and self._between:
                        self._held[name] = float(data)      # (the next file's: not this entry's)
                    elif name == "time-pos" and data is not None:
                        self.pos, self.pos_at = float(data), time.monotonic()
                        self._save()
                    elif name == "duration" and data is not None:
                        self.dur = float(data)
                    elif name == "paused-for-cache":
                        if self.pos is not None:
                            self.pos, self.pos_at = self.position(), time.monotonic()
                        self.stalled = bool(data)
                        self.stall_seen = time.monotonic()
                    elif name == "pause":
                        if self.pos is not None:
                            # Estimates of where playback is restart from here.
                            self.pos, self.pos_at = self.position(), time.monotonic()
                        self.paused = bool(data)
                        if self.paused:
                            self._save(force=True)
                    elif name == "playlist-pos" and isinstance(data, int) and data >= 0 and data != self.index:
                        # (while another file of the episode comes in, the positions shift for a
                        # moment - and mpv may never report them: the file opening decides)
                        if self._swapping is None:
                            self._moved_to(data)
                    elif name == "path" and isinstance(data, str):
                        # The file opening says which episode it is, for sure (the playlist's
                        # position can come late, not at all, or be off while a file is swapped).
                        cur = self.current()
                        if self._swapping is not None and data == self._swapping:
                            self._swapping = None        # (the same episode's other file: still it)
                            self.pos, self.dur = None, None
                            self._arrived()
                        elif not (cur and cur.get("path") == data):
                            at = next((i for i, e in enumerate(self.entries) if e.get("path") == data), None)
                            if at is not None:
                                self._swapping = None
                                self._moved_to(at)
                        else:
                            self._arrived()              # (the same entry again)
                elif event == "end-file":
                    if msg.get("reason") == "eof":
                        # (watched only when it got near its end - a video that stopped early
                        # isn't: player script and app get it again)
                        self._wrap_up_current()
                    self._between, self._opened_at = True, 0.0
                elif event == "start-file":
                    self._between, self._opened_at = True, 0.0
                elif event == "file-loaded":
                    self._opened_at = time.monotonic()
                    self._loaded()
                for listener in list(self.listeners):
                    try:
                        listener(self, msg)
                    except Exception:  # noqa: BLE001 - a listener mustn't stop playback being followed
                        pass
        except OSError as e:
            self.error = f"couldn't connect to the player ({e})"
        finally:
            if conn:
                conn.close()
            if self.proc:
                try:
                    self.proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    pass
            try:
                self._wrap_up_current()
                for _ in range(6):               # (the last chance to tell it: a cloud app lets go in a moment)
                    if not self._untold:
                        break
                    time.sleep(1)
                    self._tell_finished()
            finally:
                self.ended = True
            if getattr(self, "_listing", None):
                try:
                    self._listing.unlink()           # (the playlist mpv was given: not left behind)
                except OSError:
                    pass
            if sys.platform != "win32":
                try:
                    os.unlink(self.address)
                except OSError:
                    pass
            self.on_exit(self)

    def position(self):
        """Where playback is now (moving on from the last report while playing)."""
        if self.pos is None:
            return None
        if self.paused or self.stalled:
            return self.pos
        return self.pos + max(0.0, time.monotonic() - self.pos_at)

    def send(self, *commands):
        """Send commands to mpv on a connection of their own. (On Windows the
        following connection only reads, so commands can't go through it.)"""
        if self.ended or not self.connected:
            return False
        try:
            conn = _Connection(self.address, timeout=3)
        except OSError:
            return False
        try:
            conn.send(*commands)
            if sys.platform != "win32":
                time.sleep(0.05)   # let mpv read them before the socket closes
            return True
        except OSError:
            return False
        finally:
            conn.close()

    def _moved_to(self, index):
        """Another entry of the playlist is opening: the one before is wrapped up, and its title
        shows straight away (not the last one's while this one loads)."""
        self._wrap_up_current()
        self.index, self.pos, self.dur, self.loaded = index, None, None, False
        self._arrived()
        entry = self.current()
        if entry and entry.get("label") and (self.playlist or entry.get("appended")):
            threading.Thread(target=self.send, args=(["set_property", "force-media-title", entry["label"]],),
                             daemon=True).start()
        for listener in list(self.listeners):
            try:
                listener(self, {"event": "property-change", "name": "playlist-pos", "data": index, "moved": True})
            except Exception:  # noqa: BLE001
                pass

    def _arrived(self):
        """mpv said which entry the file opening is: what it reported of it meanwhile is that entry's."""
        if not self._between:
            return
        self._between = False
        held, self._held = self._held, {}
        if "duration" in held:
            self.dur = held["duration"]
        if "time-pos" in held:
            self.pos, self.pos_at = held["time-pos"], time.monotonic()

    def _loaded(self):
        """A file opened: its subtitles and other versions (added later) go in."""
        entry, cmds = self.current(), []
        if self._pending_sub:
            cmds.append(["sub-add", self._pending_sub, "select"])
            self._pending_sub = None
        if self._seek_to:
            cmds.append(["seek", int(self._seek_to), "absolute"])        # (where you stopped, the first one only)
            self._seek_to = 0
        if entry and (entry.get("appended") or self.playlist):
            if entry.get("label"):
                cmds.append(["set_property", "force-media-title", entry["label"]])
            if entry.get("sub"):
                cmds.append(["sub-add", entry["sub"], "select"])
        for track in (entry or {}).get("extras") or []:
            cmds.append(_track_command(track))
        self.loaded = True
        if cmds:
            self.send(*cmds)

    def add_tracks(self, entry, tracks):
        """Other versions of an entry: [{"kind": "audio" / "sub", "url", "title", "lang"}].
        Added to the open file now (when it's the one playing), and whenever it opens."""
        entry.setdefault("extras", []).extend(tracks)
        if entry is self.current() and self.loaded:
            return self.send(*[_track_command(t) for t in tracks])
        return True

    def append(self, entry):
        """One more entry at the end of the playlist (the next episode, found meanwhile)."""
        entry = dict(entry, appended=True)
        self.entries.append(entry)
        if not self.send(["loadfile", entry["path"], "append"]):
            self.entries.pop()
            return None
        return entry

    @staticmethod
    def _file_opts(entry, at=None):
        """mpv's options for one file: where it starts, and - a site's video - asked for as from its page."""
        opts = [f"start={max(0, int(at))}"] if at is not None else []
        if entry.get("web"):
            # (a site's video: sent as from its page - another server may want another Referer)
            headers = entry.get("headers") or {}
            if entry.get("referer"):
                opts.append(_file_opt("referrer", entry["referer"]))
            if headers.get("User-Agent"):
                opts.append(_file_opt("user-agent", headers["User-Agent"]))
            fields = [f"{k}: {v}" for k, v in headers.items() if k in ("Origin", "Cookie") and v]
            if fields:
                opts.append(_file_opt("http-header-fields", ",".join(x.replace(",", "\\,") for x in fields)))
        return ",".join(opts)

    def swap(self, entry, at=0):
        """The episode playing, swapped for another file of it (its dub, say) from where it is."""
        i = self.index
        entry = dict(entry, appended=True)
        self._swapping = entry["path"]
        self.entries[i] = entry
        self.loaded = False
        return self.send(["loadfile", entry["path"], "insert-next-play", -1, self._file_opts(entry, at)],
                         ["playlist-remove", i])

    def replace_at(self, index, entry, at=0):
        """An entry of the playlist that couldn't be opened, swapped for another file of it, which
        plays now (not the entry after it, which mpv moved on to)."""
        entry = dict(entry, appended=True)
        self.entries[index] = entry
        self.loaded = False
        return self.send(["loadfile", entry["path"], "insert-at-play", index, self._file_opts(entry, at)],
                         ["playlist-remove", index + 1])

    def jump(self, index):
        """Play another entry of the playlist (a watch party's host moved to it)."""
        self.send(["playlist-play-index", int(index)])

    def replace(self, entry):
        """Play a different file in the same window (a watch party moving on)."""
        self._wrap_up_current()
        self.entries, self.index, self.pos, self.dur = [entry], 0, None, None
        self._pending_sub = entry.get("sub")
        cmds = [["set_property", "force-media-title", entry.get("label") or Path(entry["path"]).name],
                ["loadfile", entry["path"], "replace"]]
        return self.send(*cmds)

    def closed_by_you(self):
        """Whether it ended because its window was closed (or the app closed it) - not because
        what it was given wouldn't play."""
        return self.ended and (self.stopping or (self.proc is not None and self.proc.poll() == 0))

    def stop(self):
        """Close the player window (saving your place first)."""
        self.stopping = True
        self._save(force=True)
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()

    def status(self):
        entry = self.current()
        return {"active": not self.ended, "item_id": self.item_id,
                "label": entry.get("label") if entry else "", "key": entry["key"] if entry else "",
                "file": Path(entry["path"]).name if entry else "", "pos": self.pos, "dur": self.dur,
                "paused": self.paused, "connected": self.connected, "error": self.error}


def _track_command(track):
    """mpv's command adding an audio or subtitle track from another file, not chosen
    (you switch to it in the player)."""
    return ["audio-add" if track["kind"] == "audio" else "sub-add", track["url"],
            "select" if track.get("select") else "auto", track.get("title") or "", track.get("lang") or ""]


class Player:
    """At most one built-in player window at a time."""

    def __init__(self):
        self._lock = threading.Lock()
        self.session = None

    def play(self, session):
        with self._lock:
            if self.session and not self.session.ended:
                self.session.stop()
            self.session = session.start()
            return self.session

    def take(self):
        """Stop the current session and hand back where it was (for switching to VLC)."""
        with self._lock:
            session = self.session
            if not session or session.ended:
                return None
            session.stop()
            return session

    def status(self):
        with self._lock:
            return self.session.status() if self.session else {"active": False}
