"""Watch together, built in.

The app talks to a Syncplay server itself (Syncplay's free public server by
default), so no other program is needed. Each of you plays your own copy in
the built-in player and the server keeps you in step: pausing, playing and
skipping on either side happens on both. It follows Syncplay's own rules
(protocols.py and client.py in the Syncplay source), so people using the
Syncplay app can join a room too.

On top of Syncplay, each player tells the room which title and episode it's
playing (and, for a torrent, its magnet). The party isn't tied to a player
window: whatever the host plays, on any title, the guests' apps follow,
finding their own copy (or streaming the host's torrent, getting it ready
first), and opening their player if it was closed. While a guest gets ready,
the room is told how far along it is, so the host sees "on the way 40%".
A guest leaving changes nothing for the host; the host ending it ends it
for everyone, and the host closing the player closes the guests' players
(the party stays on).

The host says what it's about to play before its own copy is ready ("on the
way"), with the torrent's exact file and the host's address, so everyone gets
ready at the same time - a guest can download straight from the host. A link
the host opens in the browser (Watch online) opens for the guests too.
"""

import json
import math
import os
import socket
import ssl
import threading
import time

from . import relay

PROTOCOL_VERSION = "1.2.255"     # what Syncplay clients send, for old servers
SYNCPLAY_VERSION = "1.7.7"
FEATURES = {"sharedPlaylists": False, "chat": True, "uiMode": "CLI", "featureList": True,
            "readiness": True, "managedRooms": True, "persistentRooms": True, "setOthersReadiness": False}
SEEK_THRESHOLD = 1.0             # Syncplay's numbers (constants.py)
REWIND_THRESHOLD = 4.0
SLOWDOWN_THRESHOLD = 1.5
SLOWDOWN_RESET = 0.1
SLOWDOWN_RATE = 0.95
# Behind the others (Syncplay only ever corrects whoever is ahead): a little behind plays a
# little faster until caught up; further behind jumps to where they are.
SPEEDUP_THRESHOLD = 0.6
SPEEDUP_RATE = 1.05
FASTFORWARD_THRESHOLD = 2.0
FASTFORWARD_EXTRA = 0.25
# A player waiting for its video (buffering) falls back a little: that isn't you skipping back.
STALL_GRACE = 4.0                # seconds after a wait in which a small step back is the wait's
STALL_STEP = 10.0                # how far back a wait can leave it
LOOP_WINDOW, LOOP_MAX = 20.0, 3  # the same few seconds again and again: stop jumping back
PING_WEIGHT = 0.85
TICK = 0.2                       # how often the player is checked
# What a guest is doing, as the room sees it (in the "file" each person sets).
WAITING_STATUSES = ("idle", "finding", "preparing", "needs-file")
# A chat message from the host's app asking the guests' apps to open a link.
OPEN_LINK = "[Watch Anything] open: "
# ...and one saying someone chose another server (or site) for the episode playing: everyone
# moves to it (JSON: "k" the episode, "h" the site's server, "l" the server's name, "d" sub / dub,
# "w" 1 for the site as it plays by itself). Short: some servers allow 150 characters.
SERVER = "[Watch Anything] server: "
# ...and one making someone else the host (everyone follows them from then on).
NEW_HOST = "[Watch Anything] host: "
# The longest line taken from a server (a room's list, everyone's pictures in it); a longer
# one is passed over. What the others in the room send comes through as it is, so it's checked.
MAX_LINE = 4 * 1024 * 1024
RECONNECT_FOR = 60               # seconds a dropped connection is tried again
HOST_BACK_FOR = 40               # ...and the others wait for a host whose connection dropped
MAX_POSITION = 1e7               # seconds: further into a video than this is a made-up place


class PartyError(Exception):
    pass


def _number(x):
    """`x` as a real, finite number, or None (what someone sent isn't trusted to be one)."""
    if isinstance(x, bool) or not isinstance(x, (int, float)):
        return None
    x = float(x)
    return x if math.isfinite(x) else None


def _count(x):
    """`x` as a small whole number (Syncplay's counts of changes in flight), or None."""
    return x if isinstance(x, int) and not isinstance(x, bool) and 0 <= x < 1 << 31 else None


def _dict(x):
    return x if isinstance(x, dict) else {}


def clean_file(file_):
    """What someone said they're playing, as the rest of the app can count on it (a dict with
    a name, numbers for duration and size and a dict "watchlist"), or None."""
    if not isinstance(file_, dict) or not file_:
        return None
    out = dict(file_)
    out["name"] = str(file_.get("name") or "")[:500] if isinstance(file_.get("name"), (str, type(None))) else ""
    for key in ("duration", "size"):
        n = _number(file_.get(key))
        out[key] = n if n is not None and n >= 0 else 0
    meta = file_.get("watchlist")
    if meta is not None:
        meta = dict(_dict(meta))
        for key in ("label", "status", "key", "avatar"):
            if key in meta and not isinstance(meta[key], str):
                meta.pop(key)
        for key in ("progress", "eta"):
            if key in meta and meta[key] is not None and _number(meta[key]) is None:
                meta.pop(key)
        out["watchlist"] = meta
    return out


class _Ping:
    """Syncplay's round-trip and delay estimate (protocols.PingService)."""

    def __init__(self):
        self.rtt, self.fd, self.avg = 0.0, 0.0, 0.0

    def receive(self, timestamp, sender_rtt):
        if not timestamp:
            return
        self.rtt = time.time() - timestamp
        if self.rtt < 0 or sender_rtt < 0:
            return
        if not self.avg:
            self.avg = self.rtt
        self.avg = self.avg * PING_WEIGHT + self.rtt * (1 - PING_WEIGHT)
        self.fd = self.avg / 2 + (self.rtt - sender_rtt) if sender_rtt < self.rtt else self.avg / 2


class Connection:
    """JSON lines to and from a Syncplay server, encrypted when it allows."""

    def __init__(self, host, port, timeout=10, context=None):
        self.host, self.port, self.tls = host, port, False
        self._lock = threading.Lock()
        self._buf = b""
        self._skipping = False           # (in the middle of a line too long to keep)
        try:
            self.sock = self._connect(timeout, context)
        except (OSError, ssl.SSLError):
            # A server without a proper certificate: connect without encryption.
            self.sock = self._connect(timeout, None, tls=False)

    def _connect(self, timeout, context, tls=True):
        sock = socket.create_connection((self.host, self.port), timeout=timeout)
        sock.settimeout(timeout)
        self.sock, self._buf = sock, b""
        if tls:
            self.send({"TLS": {"startTLS": "send"}})
            reply = self.read() or {}
            if "true" in str((reply.get("TLS") or {}).get("startTLS", "")):
                ctx = context or ssl.create_default_context()
                sock = ctx.wrap_socket(sock, server_hostname=self.host)
                self.tls = True
        self.sock = sock
        return sock

    def send(self, message):
        data = json.dumps(message).encode("utf-8") + b"\r\n"
        with self._lock:
            self.sock.sendall(data)

    def read(self):
        """The next message, or None when the server has closed the connection. A line too
        long to be one is passed over, as is one that isn't a message."""
        while True:
            for sep in (b"\r\n", b"\n"):
                if sep in self._buf:
                    line, self._buf = self._buf.split(sep, 1)
                    line = line.strip()
                    if self._skipping:
                        self._skipping = False   # (the rest of the long one: passed over)
                        break
                    if not line:
                        break
                    try:
                        msg = json.loads(line.decode("utf-8"))
                    except (ValueError, RecursionError):
                        break
                    if isinstance(msg, dict):
                        return msg
                    break
            else:
                if len(self._buf) > MAX_LINE:
                    self._buf, self._skipping = b"", True
                chunk = self.sock.recv(65536)
                if not chunk:
                    return None
                self._buf += chunk
                continue

    def close(self):
        # shutdown() first: it tells the server at once, and wakes the reading thread.
        for step in (lambda: self.sock.shutdown(socket.SHUT_RDWR), self.sock.close):
            try:
                step()
            except OSError:
                pass


class Party:
    """One watch party: a connection to the room and the built-in player.

    role "host" leads (its player moves on to the next episode by itself);
    "guest" follows `leader` (the host's name): it plays the same episode,
    found by `resolve(file)`, and leaves when the leader does."""

    def __init__(self, server, room, name, role, resolve=None, leader=None, context=None, on_end=None,
                 open_player=None, invite="", avatar="", open_link=None):
        if server.startswith("relay:"):
            self.server_host, self.server_port = server, 0     # (through the backup relay: relay.py)
        else:
            host, _, port = server.partition(":")
            self.server_host, self.server_port = host, int(port or 8999)
        self.server, self.room, self.name, self.role = server, room, name, role
        self.resolve, self.leader, self.context = resolve, leader, context
        self.on_end = on_end or (lambda party, reason: None)
        # A guest's player opened for what the host plays (when there isn't one open).
        self.open_player = open_player
        self.invite = invite
        self.avatar = avatar             # a small picture of you ("data:image/jpeg;base64,..."), shown to the others
        self.open_link = open_link       # a guest: opens a link the host shared (Watch online)
        self.on_role = None              # the app: told when you become the host or a guest
        self.on_server = None            # the app: told when someone chose another server
        self._following = None           # a guest: the key of what the host plays that's being followed
        self.mine = {"status": "idle"}   # a guest getting ready: what it's doing, how far along
        self._mine_sent = 0.0
        self._switch_gen = 0
        self.me = name
        self.people = {}             # name -> file info
        self.session = None
        self.conn = None
        self.active = False
        self.ended = ""
        self.missing = ""            # what the leader plays that this computer doesn't have
        self.lock = threading.RLock()
        self._joined = threading.Event()
        self._listed = threading.Event()
        self._ping = _Ping()
        self._client_ignoring = 0
        self._server_ignoring = 0
        self._player_pos, self._player_paused, self._player_at = 0.0, True, None
        self._global_pos, self._global_paused, self._global_at = 0.0, True, None
        self._speed_changed = False
        self._speed = 1.0            # (slowed to let the others catch up, or sped up to catch them)
        self._jumps_back = []        # when the room moved this player back (a loop shows itself)
        self._quiet_until = 0.0      # just moved the player ourselves: don't read that as you
        self._file_key = None        # what's loaded, as announced
        self._announced = False
        self._init_pending = False   # a guest's new file waits for the room's position
        # A dropped connection: since when, when the server was last called, back but not listed yet,
        # refused; and back before the host is.
        self._lost_at, self._called_at, self._rejoined, self._refused = None, 0.0, False, False
        self._no_host = self._was_alone = False
        self._leader_file = None
        self._rejoin = None          # what you were doing when the connection dropped (told again on joining)
        self._last_leader_key = None
        self._hold_until = 0.0       # the host waiting for everyone before playing

    # ---- connecting

    def _open(self, timeout):
        """A connection to the party's server, with your name and room said."""
        relayed = relay.parse(self.server)
        conn = relay.Connection(*relayed, timeout=timeout) if relayed \
            else Connection(self.server_host, self.server_port, timeout, self.context)
        conn.send({"Hello": {"username": self.name, "room": {"name": self.room},
                             "version": PROTOCOL_VERSION, "realversion": SYNCPLAY_VERSION,
                             "features": FEATURES}})
        return conn

    def connect(self, timeout=10):
        try:
            self.conn = self._open(timeout)
        except OSError as e:
            where = "the backup relay" if self.server.startswith("relay:") else f"the watch-party server {self.server}"
            raise PartyError(f"couldn't connect to {where} ({e})") from e
        self.active = True
        threading.Thread(target=self._read_loop, daemon=True).start()
        if not self._joined.wait(timeout):
            where = "the backup relay" if self.server.startswith("relay:") else f"the watch-party server {self.server}"
            self.leave(f"{where} didn't answer")
            raise PartyError(f"{where} didn't answer")
        if self.ended:
            raise PartyError(self.ended)
        self.conn.send({"List": None})
        self._listed.wait(5)
        # Everyone sees you (and your picture) straight away, before anything plays.
        if self.people.get(self.me) is None:
            self._set_file({"name": "", "duration": 0, "size": 0, "watchlist": {"status": "idle"}})
        threading.Thread(target=self._tick_loop, daemon=True).start()
        return self

    def _set_file(self, file_):
        """Tell the room what you're doing (your picture goes along)."""
        meta = dict(file_.get("watchlist") or {})
        if self.avatar:
            meta["avatar"] = self.avatar
        if self.role == "host":
            meta["host"] = True
        file_ = dict(file_, watchlist=meta)
        self.people[self.me] = file_
        try:
            self.conn.send({"Set": {"file": file_}})
        except OSError:
            pass
        return file_

    def announce_upcoming(self, meta, label):
        """The host is getting something ready: everyone starts getting it ready
        now too (not once the host's copy is ready)."""
        if self.role != "host" or not self.active:
            return
        with self.lock:
            current = (self.people.get(self.me) or {}).get("watchlist") or {}
            if current.get("key") == meta.get("key") and current.get("status") in ("preparing", "watching"):
                return
            self._set_file({"name": label, "duration": 0, "size": 0,
                            "watchlist": dict(meta, label=label, status="preparing")})

    def make_host(self, name):
        """The host hands the party to `name`: everyone follows them from now on (you too)."""
        if self.role != "host" or name == self.me or name not in self.people:
            raise PartyError("only the host can do that, for someone in the party")
        try:
            self.conn.send({"Chat": f"{NEW_HOST}{name}"})
        except OSError as e:
            raise PartyError(f"couldn't tell the party ({e})") from e
        self._become("guest", name)

    def _become(self, role, leader=None):
        """You're the host now, or a guest following `leader`."""
        with self.lock:
            self.role, self.leader = role, (None if role == "host" else leader)
            self._last_leader_key = self._following = None
            mine = dict(self.people.get(self.me) or {"name": "", "duration": 0, "size": 0})
            meta = dict(mine.get("watchlist") or {})
            meta.pop("host", None)
            self._set_file(dict(mine, watchlist=meta))            # (the room learns who's host now)
            self._init_pending = role == "guest"
        if self.on_role:
            try:
                self.on_role(self)
            except Exception:  # noqa: BLE001
                pass
        if role == "guest":
            self.osd(f"{leader} is the host now", 5)
            self._follow_leader()
        else:
            self.osd("You're the host now - what you play, everyone watches", 6)

    def share_server(self, choice):
        """You chose another server for the episode playing: everyone's player moves to it."""
        if not self.active:
            return
        try:
            self.conn.send({"Chat": SERVER + json.dumps(choice, separators=(",", ":"))[:150 - len(SERVER)]})
        except OSError:
            pass

    def share_link(self, url, label=""):
        """The host opened a link (Watch online): the guests' apps open it too."""
        if self.role != "host" or not self.active:
            return
        try:
            self.conn.send({"Chat": f"{OPEN_LINK}{url}" + (f" ({label})" if label else "")})
        except OSError:
            pass

    def attach(self, session, hold=False):
        """Follow this player window (until it's closed; the party carries on).
        `hold`: the host's player waits, paused, until everyone's ready (then plays for all)."""
        with self.lock:
            self.session = session
            self._hold_until = time.time() + 180 if hold else 0.0
            self._announced = False
            self._file_key = None
            self._player_at = None
            self._init_pending = self.role == "guest"
        session.listeners.append(self._player_message)

    def leave(self, reason="you left"):
        with self.lock:
            if not self.active and self.ended:
                return
            if self.role == "host" and self.conn and self._joined.is_set():
                # (said, not only gone: the others needn't wait for you to come back)
                self._set_file({"name": "", "duration": 0, "size": 0, "watchlist": {"status": "ended"}})
            self.active = False
            self.ended = self.ended or reason
        self._joined.set()               # (still joining: that's over now, not after the wait)
        self._listed.set()
        if self.conn:
            self.conn.close()
        self.on_end(self, self.ended)

    # ---- what others see

    def leader_name(self):
        if self.role == "host":
            return self.me
        if self.leader and self.leader in self.people:
            return self.leader
        host = next((n for n, f in self.people.items()
                     if n != self.me and ((f or {}).get("watchlist") or {}).get("host")), None)
        return host or next((n for n, f in self.people.items() if n != self.me and f), self.leader)

    def leader_file(self):
        name = self.leader_name()
        return self.people.get(name) if name else None

    @staticmethod
    def person_state(file_):
        """("watching" | "finding" | "preparing" | "needs-file" | "idle", meta) from a file a person set."""
        file_ = _dict(file_)
        meta = _dict(file_.get("watchlist"))
        status = meta.get("status")
        if status in WAITING_STATUSES:
            return status, meta
        if file_ and file_.get("duration"):
            return "watching", meta
        return "idle", meta

    def status(self):
        with self.lock:
            entry = self.session.current() if self.session and not self.session.ended else None
            leader = self.leader_name()
            people = []
            for n, f in sorted(self.people.items(), key=lambda x: (x[0] != leader, x[0].lower())):
                state, meta = self.person_state(f)
                if n == self.me and self.role == "guest" and self.mine.get("status") in WAITING_STATUSES[1:]:
                    state, meta = self.mine["status"], self.mine
                pic = ((f or {}).get("watchlist") or {}).get("avatar") or (self.avatar if n == self.me else "")
                people.append({"name": n, "me": n == self.me, "leader": n == leader, "state": state,
                               "label": meta.get("label") or (f or {}).get("name", ""),
                               "progress": meta.get("progress"), "eta": meta.get("eta"),
                               "avatar": pic if isinstance(pic, str) and pic.startswith("data:image/") else ""})
            lead_state, lead_meta = self.person_state(self.leader_file())
            return {"active": self.active, "role": self.role, "room": self.room, "server": self.server,
                    "me": self.me, "leader": leader, "people": people, "invite": self.invite,
                    "host_playing": lead_meta.get("label") if lead_state == "watching" else "",
                    "playing": (entry or {}).get("label", ""), "player_open": bool(entry),
                    "missing": self.missing, "mine": dict(self.mine),
                    "ended": self.ended, "encrypted": bool(self.conn and self.conn.tls),
                    "via": getattr(self, "via", "syncplay")}

    def report(self, status, progress=None, eta=None, label=None):
        """A guest getting ready: tell the room (so the host sees it next to your name)."""
        with self.lock:
            changed = status != self.mine.get("status")
            self.mine = {"status": status, "label": label if label is not None else self.mine.get("label", ""),
                         "progress": progress, "eta": eta}
            if self.role != "guest" or not self.conn or not self.active:
                return
            if not changed and time.time() - self._mine_sent < 1.0:
                return
            self._mine_sent = time.time()
            self._set_file({"name": self.mine["label"] or "", "duration": 0, "size": 0,
                            "watchlist": {k: v for k, v in self.mine.items() if v is not None}})

    def osd(self, text, seconds=4):
        if self.session:
            self.session.send(["show-text", text, int(seconds * 1000)])

    # ---- messages from the server

    def _read_loop(self):
        reason = "the connection to the watch party was lost"
        while self.active:
            try:
                self.conn.sock.settimeout(30)
                while self.active:
                    msg = self.conn.read()
                    if msg is None:
                        break
                    if not isinstance(msg, dict):
                        continue
                    for command, value in msg.items():
                        try:
                            self._handle(command, value)
                        except Exception:  # noqa: BLE001 - one strange message is dropped, not the party
                            pass
            except (OSError, ValueError):
                pass
            if not self.active or not self._listed.is_set() or not self._back():
                break
        if self.active:
            self.leave(reason)
        elif self._refused:
            self.on_end(self, self.ended)        # (the server wouldn't have you back)

    def _back(self):
        """The connection dropped (Wi-Fi for a moment, the server started again): the same room
        joined again, for up to a minute - the player stays open. False when it couldn't be."""
        now = time.time()
        if self._lost_at is None:
            self._lost_at = now
            self.osd("Lost the watch party for a moment - joining it again…", 5)
        # (counted from when it was lost until the server says hello: one that takes the call and
        # hangs up - a relay whose server is gone - isn't called again and again for ever)
        until = self._lost_at + RECONNECT_FOR
        wait = 0.5
        if now - self._called_at < 5:
            time.sleep(2)
        while self.active and time.time() < until:
            self._called_at = time.time()
            try:
                conn = self._open(8)
            except (OSError, PartyError):
                time.sleep(wait)
                wait = min(5, wait * 2)
                continue
            with self.lock:
                if not self.active:
                    conn.close()
                    return False
                old, self.conn = self.conn, conn
                mine = self.people.get(self.me)
                self._client_ignoring = self._server_ignoring = 0
                self._global_at = self._player_at = None
                self._announced, self._file_key = False, None
                self._init_pending = self.role == "guest"
                self._rejoin = mine
                self._rejoined = True
            try:
                old.close()
            except Exception:  # noqa: BLE001 - gone already
                pass
            return True
        return False

    def _handle(self, command, value):
        with self.lock:
            if command == "Hello":
                name = _dict(value).get("username")
                self.me = name if isinstance(name, str) and name else self.me
                self.people.setdefault(self.me, None)
                self._joined.set()
                self._lost_at = None
                if self._rejoin is not None:
                    # (back after a dropped connection: who's here now, and what you're doing)
                    mine, self._rejoin = self._rejoin, None
                    self.conn.send({"List": None})
                    self._set_file(mine)
                    self.osd("Back in the watch party", 3)
            elif command == "Error":
                message = _dict(value).get("message")
                self.ended = message if isinstance(message, str) and message else "the watch-party server refused"
                self._refused = self._listed.is_set()
                self._joined.set()
                self.active = False
            elif command == "List":
                # Servers that don't keep rooms apart list everyone: only this room counts.
                led = self.leader_name()
                self.people = {name: clean_file(_dict(info).get("file"))
                               for name, info in _dict(_dict(value).get(self.room)).items()}
                self.people.setdefault(self.me, None)
                self._listed.set()
                if self._rejoined and self.role == "guest" and not self._host_here():
                    # (back before the host is: what you watch stays as it is until they're back)
                    if not self._no_host:
                        self._no_host = self._was_alone = True
                        self.osd("Waiting for the host to come back…", 5)
                        threading.Thread(target=self._end_after_leader_left, args=(led or "The host", False), daemon=True).start()
                self._rejoined = False
                self._follow_leader()
            elif command == "Set":
                self._handle_set(_dict(value))
            elif command == "State":
                self._handle_state(_dict(value))
            elif command == "Chat":
                value = _dict(value)
                msg, who = value.get("message"), value.get("username")
                if not isinstance(msg, str) or not isinstance(who, str):
                    return
                if msg.startswith(NEW_HOST):
                    name = msg[len(NEW_HOST):].strip()
                    if who == self.leader_name() and who != self.me and name:
                        role = "host" if name == self.me else "guest"
                        threading.Thread(target=self._become, args=(role, name), daemon=True).start()
                    return
                if msg.startswith(SERVER):
                    if who != self.me and self.on_server:
                        try:
                            choice = json.loads(msg[len(SERVER):])
                        except (ValueError, RecursionError):
                            return
                        if not isinstance(choice, dict):
                            return
                        self.osd(f"{who} switched to {choice.get('l') or 'another server'} - switching you too", 4)
                        threading.Thread(target=self.on_server, args=(self, choice), daemon=True).start()
                    return
                if msg.startswith(OPEN_LINK):
                    if self.role == "guest" and who == self.leader_name() and self.open_link:
                        url = msg[len(OPEN_LINK):].split(" ")[0]
                        if url.lower().startswith(("http://", "https://")):
                            threading.Thread(target=self.open_link, args=(url,), daemon=True).start()
                            self.osd(f"{who} opened a page - it's open on your computer too", 5)
                else:
                    self.osd(f'{who}: {msg}', 6)

    def _handle_set(self, settings):
        users = _dict(settings.get("user"))
        for name, info in users.items():
            info = _dict(info)
            if _dict(info.get("room")).get("name", self.room) != self.room:
                if name in self.people and name != self.me:
                    info = {"event": {"left": True}}   # moved to another room
                else:
                    continue
            event = _dict(info.get("event"))
            if event.get("left"):
                was_leader = self.role == "guest" and name != self.me and name == self.leader_name()
                said = ((self.people.get(name) or {}).get("watchlist") or {}).get("status") == "ended"
                self.people.pop(name, None)
                if was_leader:
                    self.osd(f"{name} left - the watch party is over" if said else f"Lost {name} - waiting for them to come back…", 5)
                    threading.Thread(target=self._end_after_leader_left, args=(name, said), daemon=True).start()
                elif name != self.me:
                    self.osd(f"{name} left the watch party")
                continue
            if event.get("joined"):
                self.people.setdefault(name, None)
                if name != self.me:
                    self.osd(f"{name} joined the watch party"
                             + (" - press Space when you're both ready" if self.role == "host" else ""), 6)
            if "file" in info:
                before, _ = self.person_state(self.people.get(name))
                self.people[name] = clean_file(info["file"])
                if name != self.me:
                    after, meta = self.person_state(self.people[name])
                    if self.role == "host" and after != before:
                        what = meta.get("label") or "the episode"
                        if after in ("finding", "preparing") and before not in ("finding", "preparing"):
                            self.osd(f"{name} is on the way - getting {what} ready", 5)
                        elif after == "needs-file":
                            self.osd(f"{name} doesn't have {what} yet", 5)
                        elif after == "watching" and before in ("finding", "preparing", "needs-file"):
                            self.osd(f"{name} is here and ready", 4)
                    self._follow_leader()

    def _host_here(self):
        """Who's hosting, of those here now ("" when nobody says they are)."""
        return next((n for n, f in self.people.items() if n != self.me and ((f or {}).get("watchlist") or {}).get("host")), "")

    def _end_after_leader_left(self, name, said=True):
        """The host left: the party's over - unless they only lost the connection and are back
        within half a minute (perhaps under a name with a mark added: the old one's still there)."""
        until = time.time() + (3 if said else HOST_BACK_FOR)
        while time.time() < until and self.active:
            time.sleep(0.5)
            with self.lock:
                back = "" if said else self._host_here()
                if back:
                    self.leader = back
                    self._no_host = False
                    self._follow_leader()
                    return
        if not self.active or self.role == "host":
            return
        if self.session and not self.session.ended:
            self.session.stop()
        self.leave(f"{name} left")

    # ---- a guest following the host

    def _follow_leader(self):
        if self.role != "guest" or not self.resolve or self._no_host:
            return
        file_ = self.leader_file()
        state, meta = self.person_state(file_)
        if state == "idle" and self._following:
            # The host closed the player: yours closes too (the party stays on).
            self._following = self._last_leader_key = None
            self._switch_gen += 1
            session = self.session
            self.mine = {"status": "idle"}
            if session and not session.ended:
                self.osd(f"{self.leader_name()} closed the player", 2)
                threading.Thread(target=lambda: (time.sleep(1.0), session.stop()), daemon=True).start()
            return
        if state not in ("watching", "preparing"):
            return                     # the host isn't playing anything (yet)
        # The same thing the host is getting ready, then playing, is followed once.
        key = meta.get("key") or (file_ or {}).get("name") or ""
        if not key or key == self._last_leader_key:
            return
        self._last_leader_key = self._following = key
        self._switch_gen += 1
        threading.Thread(target=self._switch_to, args=(file_, self._switch_gen), daemon=True).start()

    def wanted_position(self):
        """Where the room is now: a guest getting ready gets that part first."""
        return self._global_position()

    def _switch_to(self, file_, gen):
        label = (file_.get("watchlist") or {}).get("label") or file_.get("name", "that episode")
        self.report("finding", label=label)
        session = self.session
        if session and not session.ended:
            # The host moved on: what's playing here waits (it isn't the room's any more), and
            # says the host's episode is on its way - not two people on different episodes.
            current = session.current() or {}
            wanted = (file_.get("watchlist") or {}).get("key")
            if not wanted or (current.get("party") or {}).get("key") != wanted:
                session.send(["set_property", "pause", True],
                             ["script-message-to", "watchlist_skip", "show-loading",
                              f"{self.leader_name()} moved to {label} - getting it ready…"])
        try:
            entry = self.resolve(file_, report=lambda *a, **k: gen == self._switch_gen and self.report(*a, **k),
                                 at=self.wanted_position() / file_["duration"] if file_.get("duration") else 0)
        except Exception:  # noqa: BLE001 - shown as "needs the file"
            entry = None
        with self.lock:
            if gen != self._switch_gen or not self.active:
                return                 # the host has moved on again
            self.missing = "" if entry else label
        if not entry:
            self.report("needs-file", label=label)
            self.osd(f"You don't have {label} - choose it in Watch Anything to keep watching", 8)
            return
        self.use(entry)

    def use(self, entry):
        """Play `entry` for the party: in the open player, or a new one."""
        with self.lock:
            self.missing = ""
            self.mine = {"status": "idle", "label": entry.get("label") or ""}
            session = self.session
            jump = None
            if session and not session.ended:
                current = session.current()
                if current and (current.get("path") == entry["path"]
                                or (entry.get("key") and current.get("key") == entry.get("key"))):
                    return
                # (the season is in this player already: that episode of it)
                jump = next((i for i, e in enumerate(getattr(session, "entries", None) or [])
                             if entry.get("key") and e.get("key") == entry["key"]), None)
                self._init_pending = True
                self._announced = False
                self._file_key = None
        if session and not session.ended:
            if jump is not None and hasattr(session, "jump"):
                session.jump(jump)
            else:
                session.replace(entry)
            self.osd(f"Now playing {entry.get('label') or ''}".strip())
        elif self.open_player:
            self.open_player(self, entry)

    # ---- keeping the players together (Syncplay's client.py)

    def _player_message(self, session, msg):
        if msg.get("event") == "property-change" and msg.get("name") in ("duration", "playlist-pos"):
            with self.lock:
                if msg.get("name") == "playlist-pos":
                    if not msg.get("moved"):
                        return                   # (mpv's own count: the player says when it really moved)
                    self._announced = False
                    if self.role == "guest":
                        self._init_pending = True
                    elif self.active and any(p != self.me for p in self.people):
                        # The host moved to another episode: it waits, paused, until everyone has
                        # it ready (as when it was first played), then plays for all.
                        self._hold_until = time.time() + 180
                        threading.Thread(target=session.send, args=(["set_property", "pause", True],),
                                         daemon=True).start()

    def _tick_loop(self):
        while self.active:
            time.sleep(TICK)
            session = self.session
            if not session:
                continue
            if session.ended:
                self._player_closed(session)
                continue
            try:
                with self.lock:
                    self._announce_file(session)
                    self._release_hold(session)
                    self._update_player(session)
            except Exception:  # noqa: BLE001 - one bad turn isn't the end of keeping in step
                pass

    def _release_hold(self, session):
        """The host's new episode starts for everyone when they all have it ready
        (or someone doesn't have it, or it's taking more than three minutes)."""
        if not self._hold_until or not self._ready(session):
            return
        if not session.paused:
            self._hold_until = 0.0           # you pressed play yourself
            return
        mine = ((self.people.get(self.me) or {}).get("watchlist") or {}).get("key")
        waiting = []
        for name, f in self.people.items():
            if name == self.me:
                continue
            state, meta = self.person_state(f)
            if state in ("finding", "preparing") or (state == "watching" and meta.get("key") != mine) \
                    or (state == "idle" and time.time() < self._hold_until - 170):
                waiting.append(name)
        if waiting and time.time() < self._hold_until:
            return
        if session.send(["set_property", "pause", False]) is False:
            return                           # (the player didn't get it: tried again in a moment)
        self._hold_until = 0.0
        self.osd("Everyone's ready - playing for all of you" if not waiting else "Playing (not everyone was ready)", 3)

    def _player_closed(self, session):
        """A player window was closed: the party carries on without it. The host
        pausing everyone and saying so; a guest just stops following along."""
        with self.lock:
            if self.session is not session:
                return
            self.session = None
            self._announced = False
            self._file_key = None
            self._player_at = None
            if self.role == "host":
                pos = self._global_position()
                self._global_pos, self._global_paused, self._global_at = pos, True, time.time()
                self._send_state(pos, True, False, None, True)
                self._set_file({"name": "", "duration": 0, "size": 0, "watchlist": {"status": "idle"}})

    def _announce_file(self, session):
        """Tell the room what's playing once its length is known."""
        entry = session.current()
        if self._announced or not entry or not session.dur or session.pos is None:
            return
        meta = dict(entry.get("party") or {})
        meta["label"] = entry.get("label") or ""
        meta["status"] = "watching"
        try:
            size = os.path.getsize(entry["path"])
        except OSError:
            size = 0
        self._set_file({"name": entry.get("name") or os.path.basename(entry["path"]), "duration": round(session.dur, 3),
                        "size": size, "watchlist": meta})
        self._announced = True
        self._file_key = entry["path"]
        if self.role == "host":
            # The host decides where a new episode starts (its own place in it).
            pos = session.position() or 0.0
            self._player_pos, self._player_paused, self._player_at = pos, session.paused, time.time()
            self._global_pos, self._global_paused, self._global_at = pos, session.paused, time.time()
            self._send_state(pos, session.paused, True, None, True)

    def _ready(self, session):
        return session.connected and session.dur is not None and session.pos is not None and self._announced

    def _player_position(self):
        if self._player_at is None:
            return self._global_position() if self._global_at else 0.0
        if self._player_paused:
            return self._player_pos
        return self._player_pos + (time.time() - self._player_at)

    def _global_position(self):
        if self._global_at is None:
            return 0.0
        if self._global_paused:
            return self._global_pos
        return self._global_pos + (time.time() - self._global_at)

    def _changes(self, paused, position):
        pause_change = (self._player_paused if self._player_at else True) != paused and \
            (self._global_paused if self._global_at else True) != paused
        seeked = abs(self._player_position() - position) > SEEK_THRESHOLD and \
            abs(self._global_position() - position) > SEEK_THRESHOLD
        return pause_change, seeked

    def _update_player(self, session):
        """You paused, played or skipped: tell the room."""
        if not self._ready(session) or self._init_pending:
            return
        if time.time() < self._quiet_until:
            return
        paused, position = session.paused, session.position()
        pause_change, seeked = self._changes(paused, position)
        first = self._player_at is None
        was_paused = self._player_paused
        if not first and was_paused and not paused and self._global_at and not self._global_paused \
                and abs(self._global_position() - position) > SEEK_THRESHOLD:
            # You pressed play while the others were playing: you join them where they are
            # (they aren't pulled back to where you were).
            position = self._global_position()
            self._quiet_until = time.time() + 1.0
            session.send(["seek", position, "absolute"])
            pause_change = seeked = False
        elif seeked and not paused and self._stall_step(session, position):
            seeked = False               # (it waited for its video: not a skip)
        self._player_pos, self._player_paused, self._player_at = position, paused, time.time()
        if self._global_at and not first and (pause_change or seeked):
            self._send_state(position, paused, seeked, None, True)
            # (what you did is the room's now - as far as this player knows until it hears back;
            # else pressing play after your own pause would look like joining others who play)
            self._global_pos, self._global_paused, self._global_at = position, paused, time.time()

    def _stall_step(self, session, position):
        """Whether a step back is the player having waited for its video (buffering)."""
        behind = self._player_position() - position
        stalled = getattr(session, "stalled", False) or \
            time.monotonic() - getattr(session, "stall_seen", -1e9) < STALL_GRACE
        return stalled and 0 < behind < STALL_STEP

    def _handle_state(self, state):
        latency = None
        age = 0.0
        ignore = _dict(state.get("ignoringOnTheFly"))
        if _count(ignore.get("server")) is not None:
            self._server_ignoring = ignore["server"]
            self._client_ignoring = 0
        elif "client" in ignore and ignore["client"] == self._client_ignoring:
            self._client_ignoring = 0
        playstate = state.get("playstate")
        playstate = playstate if isinstance(playstate, dict) else None
        ping = _dict(state.get("ping"))
        latency = _number(ping.get("latencyCalculation"))
        if _number(ping.get("clientLatencyCalculation")) is not None:
            self._ping.receive(_number(ping["clientLatencyCalculation"]), _number(ping.get("serverRtt")) or 0)
            age = self._ping.fd
        session = self.session
        ready = session is not None and not session.ended and self._ready(session)
        if playstate is not None and not self._client_ignoring and ready:
            position = _number(playstate.get("position") or 0.0)
            paused = playstate.get("paused")
            set_by = playstate.get("setBy")
            if isinstance(paused, bool) and position is not None and 0 <= position < MAX_POSITION:
                if not paused:
                    position += age
                self._apply_room_state(session, position, paused, bool(playstate.get("doSeek")),
                                       set_by if isinstance(set_by, str) else None)
        if ready and not self._init_pending and self._player_at is not None and time.time() >= self._quiet_until:
            position = session.position()
            paused = session.paused
            pause_change, seeked = self._changes(paused, position)
            if seeked and not paused and self._stall_step(session, position):
                seeked = False
            self._send_state(position, paused, seeked, latency, pause_change)
        else:
            self._send_state(None, None, False, latency, False)

    def _apply_room_state(self, session, position, paused, do_seek, set_by):
        if self.role == "guest" and self._no_host:
            return                   # (the server started again and the host isn't back: the room's place is nobody's)
        if self.role == "guest" and self._init_pending:
            if self._was_alone and not set_by:
                return               # (the host is back, their place isn't said yet)
            self._was_alone = False
            # Starting a file: go to where the room is, playing or paused like the room.
            leader = self.leader_file() or {}
            mine = self.people.get(self.me) or {}
            if leader.get("watchlist") and mine.get("watchlist") and \
                    leader["watchlist"].get("key") != mine["watchlist"].get("key"):
                return   # still on another episode; the switch is on its way
            self._quiet_until = time.time() + 1.5
            session.send(["seek", position, "absolute"], ["set_property", "pause", paused])
            self._player_pos, self._player_paused, self._player_at = position, paused, time.time()
            self._global_pos, self._global_paused, self._global_at = position, paused, time.time()
            self._init_pending = False
            return
        pause_changed = paused != self._global_paused or paused != self._player_paused
        diff = self._player_position() - position
        first = self._global_at is None
        self._global_pos, self._global_paused, self._global_at = position, paused, time.time()
        if first:
            return
        commands = []
        if do_seek and set_by != self.me and 0 < diff < STALL_STEP and self._looping():
            # The room keeps moving everyone back a few seconds (someone's video keeps waiting):
            # this player carries on instead of going round the same seconds again.
            self.osd("Someone's video keeps stopping to load - carrying on", 3)
        elif do_seek and set_by != self.me:
            if 0 < diff < STALL_STEP:
                self._jumps_back.append(time.time())
            commands.append(["seek", position, "absolute"])
            self._player_pos, self._player_at = position, time.time()
            if set_by:
                self.osd(f"{set_by} skipped", 2)
        elif diff > REWIND_THRESHOLD and set_by != self.me:
            commands.append(["seek", position, "absolute"])
            self._player_pos, self._player_at = position, time.time()
        elif -diff > FASTFORWARD_THRESHOLD and not paused and not self._player_paused and set_by != self.me:
            # Behind the others: to where they are.
            commands.append(["seek", position + FASTFORWARD_EXTRA, "absolute"])
            self._player_pos, self._player_at = position + FASTFORWARD_EXTRA, time.time()
            if self._speed != 1.0:
                commands.append(["set_property", "speed", 1.0])
                self._speed, self._speed_changed = 1.0, False
        elif not do_seek and not paused:
            if diff > SLOWDOWN_THRESHOLD and self._speed == 1.0 and set_by != self.me:
                commands.append(["set_property", "speed", SLOWDOWN_RATE])
                self._speed, self._speed_changed = SLOWDOWN_RATE, True
            elif -diff > SPEEDUP_THRESHOLD and self._speed == 1.0 and set_by != self.me and not self._player_paused:
                commands.append(["set_property", "speed", SPEEDUP_RATE])
                self._speed, self._speed_changed = SPEEDUP_RATE, True
            elif self._speed != 1.0 and (abs(diff) < SLOWDOWN_RESET or (self._speed == SLOWDOWN_RATE and diff < 0)
                                         or (self._speed == SPEEDUP_RATE and diff > 0)):
                commands.append(["set_property", "speed", 1.0])
                self._speed, self._speed_changed = 1.0, False
        if pause_changed and paused != self._player_paused:
            if paused and set_by != self.me:
                commands.append(["seek", position, "absolute"])
            commands.append(["set_property", "pause", paused])
            self._player_paused = paused
            self._player_at = time.time()
            if set_by and set_by != self.me:
                self.osd(f"{set_by} {'paused' if paused else 'pressed play'}", 2)
        if commands:
            self._quiet_until = time.time() + 1.0
            if session.send(*commands) is False:
                # (the player didn't get them - busy opening a video: what it really does is what's
                # known, so the room's next word tries again, instead of the two staying apart)
                self._player_pos, self._player_paused, self._player_at = session.position() or position, session.paused, time.time()
                self._quiet_until = 0.0

    def _looping(self):
        now = time.time()
        self._jumps_back = [t for t in self._jumps_back if now - t < LOOP_WINDOW]
        return len(self._jumps_back) >= LOOP_MAX

    def _send_state(self, position, paused, do_seek, latency, state_change):
        state = {}
        if (self._client_ignoring == 0 or self._server_ignoring != 0) and position is not None and paused is not None:
            state["playstate"] = {"position": position, "paused": paused}
            if do_seek:
                state["playstate"]["doSeek"] = True
        state["ping"] = {"clientLatencyCalculation": time.time(), "clientRtt": self._ping.rtt}
        if latency:
            state["ping"]["latencyCalculation"] = latency
        if state_change and "playstate" in state:
            # (only a change that went: one that didn't is never answered, and waiting for that
            # answer would shut this player out of the party - nothing it hears or does counts)
            self._client_ignoring += 1
        if self._server_ignoring or self._client_ignoring:
            state["ignoringOnTheFly"] = {}
            if self._server_ignoring:
                state["ignoringOnTheFly"]["server"] = self._server_ignoring
                self._server_ignoring = 0
            if self._client_ignoring:
                state["ignoringOnTheFly"]["client"] = self._client_ignoring
        try:
            self.conn.send({"State": state})
        except OSError:
            pass
