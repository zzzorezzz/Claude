"""Playing from your own video sites: "Play online (my sites)".

You add your site in Settings (Your video sites) with its search link, the
same way as a torrent site: search for any title on it, copy the results
page's address and put {title} where the name was. Nothing is built in.

To play an episode:

1. The site is searched for the title (its name, its other names, and for a
   TV show's later season "<name> season N" too), all at once.
2. Every result is scored against the title: the name, then the season, the
   kind (a film, an OVA or a special isn't the TV series) and words the
   title doesn't have ("To the Top", "Shippuden"). The best one is opened;
   when nothing fits exactly, the closest one is.
3. On its page, the links to its episodes are read ("Episode 5", ".../ep-5",
   "S02E05"). When the page has none, its "Watch" / "Episodes" link is
   followed first.
4. The episode's page is read for the video itself: <video> and <source>
   tags, the page's player settings and scripts (.m3u8 / .mp4 links), and
   the players it embeds (iframes), a couple of levels deep.
5. The video's address goes to the player, which streams it: nothing is
   downloaded first, it plays in a few seconds and seeking works. When the
   page has no video the app can read (a player that only works in a
   browser), the episode's page opens in the browser instead.

What was found (the title's page and its episodes' pages) is remembered, so
the next episode starts straight away.
"""

import concurrent.futures
import difflib
import html
import html.parser
import http.client
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import library, metadata, scanner
from .config import read_json, write_json

MAX_SITES = 10
TYPES = ("anime", "tv", "movie")
MAX_PAGE = 3 * 1024 * 1024
TIMEOUT = 12
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/128.0 Safari/537.36")
VIDEO_EXTS = ("m3u8", "mp4", "webm", "mkv", "mov", "m4v", "mpd")
ENTRY_DAYS = 30          # a title's page on your site is remembered this long
EPISODES_FOR = 3600      # its list of episodes is read again after this, when an episode is missing
SUBS_WAIT = 8           # seconds an episode waits for its subtitles once its video is there
VIDEO_FOR = 3 * 3600   # a video's address is reused this long (found again if the player refuses it)


class ScrapeError(Exception):
    """Nothing playable was found. `page`: the page to open in a browser instead, if any.
    `missing`: the site answered and hasn't got it ("title" or "episode")."""

    def __init__(self, message, page="", choices=None, missing=""):
        super().__init__(message)
        self.page = page
        self.choices = choices or []
        self.missing = missing


# ---- Settings

def new_id():
    return uuid.uuid4().hex[:8]


def clean(sites):
    """Your video sites from Settings, checked. Raises ValueError."""
    if not isinstance(sites, list):
        raise ValueError("video sites must be a list")
    out, seen = [], set()
    for x in sites[:MAX_SITES]:
        if not isinstance(x, dict):
            continue
        name = str(x.get("name") or "").strip()[:40]
        url = str(x.get("url") or "").strip()
        kind = "archive" if x.get("kind") == "archive" else ""
        if kind:
            url = ARCHIVE                  # its own search, by its API
        elif x.get("kind") == "json_api" or _looks_like_json_api(url):
            kind = "json_api"
        if not name and not url:
            continue
        if kind != "archive" and not url.lower().startswith(("http://", "https://")):
            raise ValueError(f'{name or "a video site"}: its search link must start with http:// or https://')
        if kind != "archive" and "{title}" not in url and "{query}" not in url and "{slug}" not in url:
            raise ValueError(f'{name or "a video site"}: press Test beside it to find its search link (or put {{title}} '
                             "in it where the name goes, like https://yoursite/search?q={title})")
        sid = re.sub(r"[^\w-]", "", str(x.get("id") or ""))[:16] or new_id()
        if sid in seen:
            sid = new_id()
        seen.add(sid)
        types = [t for t in TYPES if t in (x.get("types") or [])] or list(TYPES)
        site = {"id": sid, "name": name or ("Internet Archive" if kind else urllib.parse.urlsplit(url).hostname or "My site"),
                "url": url, "types": types, "on": bool(x.get("on", True)),
                "open": "browser" if x.get("open") == "browser" else "player"}
        if kind:
            site["kind"] = kind
        out.append(site)
    return out


def sites_for(settings, item_type):
    return [s for s in settings.get("video_sites") or [] if s["on"] and item_type in s["types"]]


def search_url(site, query):
    q = urllib.parse.quote_plus(query)
    slug = re.sub(r"[^a-z0-9]+", "-", library.norm(query)).strip("-")
    return site["url"].replace("{title}", q).replace("{query}", q).replace("{slug}", slug)


# ---- a site given by its home page: its search link found (its search box, else the usual ones)

_COMMON_SEARCHES = ("/search?q={title}", "/search?keyword={title}", "/filter?keyword={title}", "/search?query={title}",
                    "/explore?q={title}", "/browse?q={title}", "/search/{title}", "/?s={title}", "/search?s={title}",
                    "/search.html?keyword={title}", "/anime?search={title}", "/catalog?search={title}",
                    "/browse?search={title}", "/search?keyword={title}&page=1")
# Two well-known titles of each kind: a real search finds each (a page that only shows what's
# popular may happen to show one).
_SAMPLES = {"anime": [("Naruto", {"title": "Naruto", "type": "anime"}), ("Death Note", {"title": "Death Note", "type": "anime"})],
            "tv": [("Breaking Bad", {"title": "Breaking Bad", "type": "tv", "source": "tmdb", "format": "series"}),
                   ("Game of Thrones", {"title": "Game of Thrones", "type": "tv", "source": "tmdb", "format": "series"})],
            "movie": [("Inception", {"title": "Inception", "type": "movie", "format": "movie"}),
                      ("Interstellar", {"title": "Interstellar", "type": "movie", "format": "movie"})]}
# A result this like the title (out of 100) plays; less (but something like it) asks which it is.
MATCH_TO_PLAY = 65


def _search_forms(text, base):
    """Search links a page's own search boxes make ([address with {title}]): <form>s with a text box,
    and an OpenSearch description's template."""
    out = []
    for m in re.finditer(r"<form\b([^>]*)>(.*?)</form>", text, re.I | re.S):
        attrs, body = m.group(1), m.group(2)
        if re.search(r"method\s*=\s*[\"']?post", attrs, re.I):
            continue
        action = re.search(r"action\s*=\s*[\"']([^\"']*)", attrs, re.I)
        inputs = re.findall(r"<input\b[^>]*>", body, re.I)
        field, extra = None, []
        for tag in inputs:
            name = re.search(r"name\s*=\s*[\"']([^\"']+)", tag, re.I)
            kind = (re.search(r"type\s*=\s*[\"']?(\w+)", tag, re.I) or [None, "text"])[1].lower()
            if not name:
                continue
            if kind in ("search", "text") and field is None:
                field = name.group(1)
            elif kind == "hidden":
                value = re.search(r"value\s*=\s*[\"']([^\"']*)", tag, re.I)
                extra.append((name.group(1), value.group(1) if value else ""))
        if not field:
            continue
        where = urllib.parse.urljoin(base, html.unescape(action.group(1)) if action and action.group(1).strip() else base)
        where = where.split("#")[0].split("?")[0]
        query = urllib.parse.urlencode(extra + [(field, "TITLEHERE")]).replace("TITLEHERE", "{title}")
        out.append(f"{where}?{query}")
    for m in re.finditer(r"<link\b[^>]*opensearchdescription[^>]*>", text, re.I):
        href = re.search(r"href\s*=\s*[\"']([^\"']+)", m.group(0), re.I)
        if href:
            try:
                xml, _ = fetch(urllib.parse.urljoin(base, href.group(1)), limit=65536, timeout=8)
            except ScrapeError:
                continue
            t = re.search(r"<Url\b[^>]*type=[\"']text/html[\"'][^>]*template=[\"']([^\"']+)", xml, re.I) or \
                re.search(r"template=[\"']([^\"']+)[\"'][^>]*type=[\"']text/html", xml, re.I)
            if t:
                out.append(html.unescape(t.group(1)).replace("{searchTerms}", "{title}"))
    return out


def find_search(url, kind="anime", renderer=None, log=None, typer=None):
    """A site's search link ("...{title}...") from its home page: what its own search box makes,
    else the usual shapes - each tried with a well-known title, the first that finds it kept.
    {"url", "how"} or None."""
    note = log.append if log is not None else (lambda _: None)
    if "{title}" in url or "{query}" in url:
        return {"url": url, "how": "given"}
    samples = _SAMPLES.get(kind) or _SAMPLES["anime"]
    home = url if re.match(r"https?://", url) else "https://" + url
    try:
        text, final = fetch(home)
    except ScrapeError as e:
        text, final = "", home
        note(f"Couldn't read {home} ({e})")
    origin = "{0.scheme}://{0.netloc}".format(urllib.parse.urlsplit(final))
    tried = []
    forms = _search_forms(text, final)

    def hits(page_text, page_url, wanted):
        return {c["url"] for c in candidates(parse(page_text, page_url), page_url)
                if max(score(n, wanted) for n in c["names"]) >= 70}

    def finds(t, sample, item, render):
        """(whether searching `t` for `sample` shows it - not only what the home page shows anyway -,
        the addresses on the results page)."""
        wanted = wanted_of(item)
        q = t.replace("{title}", urllib.parse.quote_plus(sample)) if "?" in t else t.replace("{title}", urllib.parse.quote(sample))
        q = q.replace("{slug}", re.sub(r"[^a-z0-9]+", "-", sample.lower()).strip("-"))
        try:
            page_text, page_url = fetch(q, timeout=10)
        except ScrapeError:
            page_text, page_url = "", q
        new = hits(page_text, page_url, wanted) - hits(text, final, wanted)
        shown = page_text, page_url
        if not new and render:
            got = _with_cards(renderer, q)
            if got:
                new = hits(got[0], got[1], wanted) - hits(text, final, wanted)
                shown = got
        return bool(new), {c["url"] for c in candidates(parse(*shown), shown[1])}

    def works(t, render):
        """Both samples found - or, a smaller library, one of them, the other's search showing
        other results (a real search, not a page that shows the same whatever is asked)."""
        got = [finds(t, s, item, render) for s, item in samples]
        return all(ok for ok, _ in got) or (any(ok for ok, _ in got) and got[0][1] != got[1][1])
    if not forms and renderer:
        got = renderer(home)
        if got:
            forms = _search_forms(got[0], got[1])
    for t in forms + [origin + p for p in _COMMON_SEARCHES]:
        if t in tried or not t.startswith(("http://", "https://")):
            continue
        tried.append(t)
        if len(tried) > 14:
            break
        render = bool(renderer) and (t in forms or len(tried) <= 8)
        ok = works(t, render)
        note(f"{t}: {'finds what it has of ' + ' and '.join(x for x, _ in samples) if ok else 'not a search that finds them'}")
        if ok:
            return {"url": t, "how": "its search box" if t in forms else "the usual search link"}
    if typer:
        # A search only its scripts run: the title typed into its box, and the address it went to -
        # or, when it shows its results on the page it's on, the page as it then is.
        sample = samples[0][0]
        got = typer(home, sample) or ("", "")
        moved = got[1] if got[1] != home else ""
        t = _search_template(moved, sample)
        note(f"Typed {sample} into its search box: {moved or 'it stayed where it was'}")
        if t and t not in tried:
            ok = works(t, bool(renderer))
            note(f"{t}: {'finds what it has of ' + ' and '.join(x for x, _ in samples) if ok else 'not a search that finds them'}")
            if ok:
                return {"url": t, "how": "typed into its search box"}

        def typed_finds(s, item):
            page = got if s == sample else (typer(home, s) or ("", ""))
            return (bool(hits(page[0], page[1] or home, wanted_of(item)) - hits(text, final, wanted_of(item))),
                    {c["url"] for c in candidates(parse(page[0], page[1] or home), page[1] or home)})
        typed = [typed_finds(s, item) for s, item in samples] if got[0] else []
        if typed and (all(ok for ok, _ in typed) or (any(ok for ok, _ in typed) and typed[0][1] != typed[1][1])):
            note("Its results show on its page as the title is typed in")
            return {"url": home.split("#")[0] + TYPED + "{title}", "how": "typed into its search box (its results show on its page)"}
    return None


def _with_cards(render, url):
    """A search's results page read in the hidden browser, its cards without links given them
    (webtools.CARD_LINKS_JS) where the renderer can."""
    try:
        return render(url, cards=True)
    except TypeError:                    # (one that can't)
        return render(url)


# A site whose search is only its search box, its results shown on its page as you type: its
# search "link" is its home page with this and the title after it (see Scraper.search).
TYPED = "#wa-type="


def _search_template(url, query):
    """A search link ("...{title}...") from the address a search for `query` went to, or None."""
    for form, mark in ((urllib.parse.quote_plus(query), "{title}"), (urllib.parse.quote(query), "{title}"),
                       (re.sub(r"[^a-z0-9]+", "-", query.lower()).strip("-"), "{slug}"), (query, "{title}")):
        at = url.lower().find(form.lower())
        if form and at >= 0 and url.lower().count(form.lower()) == 1:
            return url[:at] + mark + url[at + len(form):]
    return None


def _looks_like_json_api(url):
    """AnimePahe-style search: /api?m=search&q={title} (or an animepahe host)."""
    low = (url or "").lower()
    return ("animepahe." in low) or ("/api" in low and "m=search" in low)


def _site_origin(site):
    parts = urllib.parse.urlsplit(site["url"])
    return f"{parts.scheme}://{parts.netloc}"


# ---- reading pages

def safe_url(url):
    """An address as it can be asked for: spaces and other characters a request can't carry
    encoded ("English Hi2.vtt" -> "English%20Hi2.vtt"); what's already encoded stays."""
    return urllib.parse.quote(str(url).strip(), safe=":/?#[]@!$&'()*+,;=%~")


def fetch(url, referer="", limit=MAX_PAGE, timeout=TIMEOUT, as_json=False, xhr=False):
    """(text, final url). Raises ScrapeError."""
    url = safe_url(url)
    headers = {"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"}
    if as_json:
        origin = f"{urllib.parse.urlsplit(url).scheme}://{urllib.parse.urlsplit(url).netloc}"
        headers["Accept"] = "application/json, text/plain, */*"
        headers["Referer"] = referer or (origin + "/")
        headers["Origin"] = origin
    else:
        headers["Accept"] = "text/html,application/xhtml+xml,*/*;q=0.8"
        if referer:
            headers["Referer"] = referer
    if xhr:
        headers["X-Requested-With"] = "XMLHttpRequest"
    got = _fetch_impersonate(url, headers, timeout, limit) if as_json else None
    if got is not None:
        return got
    req = urllib.request.Request(safe_url(url), headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=metadata.ssl_context()) as r:
            data = r.read(limit)
            charset = r.headers.get_content_charset() or "utf-8"
            try:
                return data.decode(charset, "replace"), r.geturl()
            except LookupError:                  # (a charset no one knows: "utf8mb4")
                return data.decode("utf-8", "replace"), r.geturl()
    except urllib.error.HTTPError as e:
        raise ScrapeError(f"the site answered {e.code} {e.reason}") from e
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException) as e:
        raise ScrapeError(f"couldn't reach the site ({getattr(e, 'reason', e)})") from e


def _fetch_impersonate(url, headers, timeout, limit):
    """JSON APIs behind Cloudflare: a Chrome TLS fingerprint when curl_cffi is installed."""
    try:
        from curl_cffi import requests as cffi
    except ImportError:
        return None
    try:
        resp = cffi.get(url, headers=headers, impersonate="chrome120", timeout=timeout, allow_redirects=True)
        if resp.status_code >= 400:
            return None
        text = resp.text[:limit] if limit else resp.text
        return text, str(resp.url)
    except Exception:  # noqa: BLE001 - urllib is tried next
        return None


_VOID = {"img", "br", "input", "meta", "link", "source", "hr", "wbr", "area", "base", "col", "track", "embed", "param"}
# Words that mark a link or button as one of an episode's streams (a server, sub or dub,
# a quality, a download), not an episode.
SERVER_WORDS = re.compile(r"\b(?:servers?|mirrors?|sources?|providers?|hosts?|sub(?:bed|s)?|soft-?sub|hard-?sub|dub(?:bed)?|raw|"
                          r"english|japanese|audio|quality|\d{3,4}p|hd-?\d|sd|fhd|download|vidstream\w*|stream\s*\d|player\s*\d|option\s*\d)\b",
                          re.I)
_KIND_OF_STREAM = (("dub", re.compile(r"\bdub|\benglish\b|\beng\b", re.I)), ("raw", re.compile(r"\braw\b", re.I)),
                   ("sub", re.compile(r"\bsub|\bsoft-?sub|\bhard-?sub|\bjapanese\b", re.I)))


def stream_kind(*texts):
    """"sub", "dub", "raw" or "" from what a stream's button and its surroundings say."""
    joined = " ".join(t for t in texts if t)
    for kind, pattern in _KIND_OF_STREAM:
        if pattern.search(joined):
            return kind
    return ""


class _Page(html.parser.HTMLParser):
    """The parts of a page that matter here: links (with their text, title,
    pictures' alt text and what they sit in), embedded players, video tags,
    meta tags, and the buttons that switch an episode's stream (servers)."""

    def __init__(self, base):
        super().__init__(convert_charrefs=True)
        self.base = base
        self.url = base            # (the page's own address, whatever its <base> says)
        self.links = []            # {"href", "text", "title", "num", "attrs", "ctx"}
        self.servers = []          # {"label", "url", "attrs", "ctx"}: an episode's streams
        self._stack = []           # (tag, its class/id/data words) of the elements we're inside
        self._caps = []            # [depth, server] being read
        self.frames = []
        self.videos = []
        self.metas = {}
        self.title = ""
        self._a = None
        self._in_title = False
        self._skip = 0             # inside <script> / <style>
        self.scripts = []

    def _url(self, value):
        value = (value or "").strip()
        if not value or value.startswith(("javascript:", "data:", "blob:", "mailto:", "#", "about:")):
            return ""
        try:
            return urllib.parse.urljoin(self.base, html.unescape(value))
        except ValueError:                       # ("https://[object Object]/x")
            return ""

    def _ctx(self):
        return " ".join(c for _, c in self._stack[-5:] if c)

    def handle_starttag(self, tag, attrs):
        a = {k: (v or "") for k, v in attrs}
        if tag == "base" and a.get("href") and not self.links:
            # (the page's own base: its links are from there, as a browser reads them)
            self.base = urllib.parse.urljoin(self.base, html.unescape(a["href"].strip()))
            return
        own = " ".join(v for k, v in a.items() if k in ("class", "id") or (k.startswith("data-") and len(v) < 40))
        own = " ".join([own] + [k for k in a if k.startswith("data-")])
        # A stream / server button: data saying so, or a class or id with "server" in it.
        is_server = bool(re.search(r"server|mirror|source|provider|stream|embed|player-?btn|episode-?link|data-type", own, re.I)
                         and (a.get("data-type") or any(k.startswith(("data-server", "data-link", "data-embed", "data-src",
                                                                       "data-video", "data-url", "data-id", "data-hash"))
                                                        for k in a)
                              or re.search(r"\bserver", own, re.I)))
        if is_server and re.search(r"comment|\bcm-|vote|reply|report|spoil|emoji|reaction|\blike\b|share|bookmark|rating",
                                   f"{own} {self._ctx()}", re.I):
            is_server = False          # (a comment's buttons - vote, report, reply - say data-type / data-id too)
        if is_server and tag not in ("iframe", "video", "source", "script", "style", "img", "ul", "div", "input") or (
                is_server and tag == "div" and any(k.startswith(("data-server", "data-link", "data-embed", "data-video")) for k in a)):
            url = ""
            for key in ("data-link", "data-embed", "data-src", "data-video", "data-url", "data-iframe", "href"):
                v = a.get(key) or ""
                if v.startswith(("http", "//", "/")) and not v.startswith("/#"):
                    url = self._url(v)
                    break
            server = {"label": "", "url": url, "attrs": own, "ctx": self._ctx(), "tag": tag}
            self.servers.append(server)
            if tag not in _VOID:
                self._caps.append([len(self._stack) + 1, server])
        if tag not in _VOID:
            self._stack.append((tag, own))
        if tag == "a":
            href = self._url(a.get("href"))
            self._a = {"href": href, "text": "", "title": a.get("title") or a.get("data-title") or "",
                       "num": a.get("data-number") or a.get("data-ep") or a.get("data-episode") or "",
                       "attrs": own, "ctx": self._ctx()}
            if not href:
                self._a = None
        elif a.get("data-href") and tag not in _VOID and self._a is None:
            # A link drawn by scripts: a tile that goes to data-href when clicked.
            href = self._url(a["data-href"])
            if href:
                self._a = {"href": href, "text": "", "title": a.get("title") or "", "num": a.get("data-number") or "",
                           "attrs": own, "ctx": self._ctx(), "_tag": tag, "_depth": len(self._stack) - 1}
        elif tag == "img" and self._a is not None:
            alt = a.get("alt") or a.get("title") or ""
            if alt and not self._a["title"]:
                self._a["title"] = alt
        elif tag in ("iframe", "embed", "frame"):
            src = self._url(a.get("src") or a.get("data-src") or a.get("data-lazy-src"))
            if src:
                self.frames.append(src)
        elif tag in ("video", "source"):
            for key in ("src", "data-src", "data-hls", "data-video"):
                src = self._url(a.get(key))
                if src:
                    self.videos.append(src)
        elif tag == "meta":
            key = (a.get("property") or a.get("name") or "").lower()
            if key and a.get("content"):
                self.metas[key] = a["content"]
        elif tag == "title":
            self._in_title = True
        elif tag in ("script", "style"):
            self._skip += 1
        # Players often keep their video in data attributes of a plain element.
        for key in ("data-src", "data-video", "data-file", "data-url", "data-hls", "data-stream"):
            v = a.get(key) or ""
            if tag not in ("a", "iframe", "video", "source", "img") and _VIDEO_URL.search(v):
                self.videos.append(self._url(v))

    def handle_endtag(self, tag):
        if tag not in _VOID:
            for i in range(len(self._stack) - 1, max(-1, len(self._stack) - 8), -1):
                if self._stack[i][0] == tag:
                    depth = i + 1
                    while self._caps and self._caps[-1][0] >= depth:
                        cap = self._caps.pop()
                        cap[1]["label"] = " ".join(cap[1]["label"].split())[:60]
                    del self._stack[i:]
                    break
        if self._a is not None and (tag == "a" if "_tag" not in self._a
                                    else tag == self._a["_tag"] and len(self._stack) <= self._a["_depth"]):
            self._a["text"] = " ".join(self._a["text"].split())
            self.links.append({k: v for k, v in self._a.items() if not k.startswith("_")})
            self._a = None
        elif tag == "title":
            self._in_title = False
        elif tag in ("script", "style"):
            self._skip = max(0, self._skip - 1)

    def handle_data(self, data):
        if self._skip:
            self.scripts.append(data)
            return
        if self._a is not None:
            self._a["text"] += " " + data
        for _, server in self._caps:
            server["label"] += " " + data
        if self._in_title:
            self.title += data


def parse(text, base):
    p = _Page(base)
    try:
        p.feed(text)
        p.close()
    except Exception:  # noqa: BLE001 - broken HTML: keep what was read
        pass
    return p


# ---- step 2: which result is the title

_KIND = {"movie": "movie", "movies": "movie", "film": "movie", "gekijouban": "movie", "ova": "ova", "ovas": "ova",
         "oad": "ova", "oads": "ova", "ona": "ona", "special": "special", "specials": "special", "recap": "special",
         "picture drama": "special"}
_ROMAN = {"ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6}
_PART = re.compile(r"\b(?:part|cour)\s*(\d{1,2})\b")
_FILLER = {"watch", "online", "free", "english", "eng", "sub", "subbed", "dub", "dubbed", "hd", "full", "episodes",
           "episode", "ep", "eps", "the", "a", "an", "of", "and", "season", "series", "tv", "anime", "stream",
           "streaming", "uncensored", "complete", "new", "latest", "s", "x"}


def _season_of_text(text):
    """The season a name says ("Season 2", "2nd Season", "Second Season", "S2", "II"), else None."""
    n = library.norm(text)
    s = scanner.season_of(n)
    if s:
        return s
    m = re.search(r"\b(ii|iii|iv|vi?)\b$", n)
    if m:
        return _ROMAN[m.group(1)]
    return None


def _kind_of_text(text):
    n = library.norm(text)
    for words, kind in _KIND.items():
        if re.search(rf"\b{words}\b", n):
            return kind
    return ""


def _base_words(text):
    """The words of a name without seasons, kinds, numbers and filler."""
    n = library.norm(text)
    n = re.sub(r"\b(?:season|part|cour)\s*\d+\b|\b\d+(?:st|nd|rd|th)\s+season\b", " ", n)
    n = re.sub(r"\b(?:" + "|".join(scanner._SEASON_WORDS) + r")\s+season\b", " ", n)
    return [w for w in n.split() if w not in _FILLER and w not in _KIND and not w.isdigit()
            and w not in _ROMAN and not re.fullmatch(r"s\d{1,2}", w)]


def wanted_of(item, season=None):
    """What's searched for: {"names", "season", "kind", "year", "part"}. For a TV
    show from TMDB the season is the episode's; for an anime (MyAnimeList keeps
    every season as its own title) it's the title's own."""
    names = [n for n in [item.get("title"), item.get("original_title"), *(item.get("aliases") or [])] if n]
    own = None
    for n in names:
        own = own or _season_of_text(n)
    kind = library.item_kind(item)
    part = None
    for n in names:
        m = _PART.search(library.norm(n))
        if m:
            part = int(m.group(1))
            break
    year = item.get("year")
    if item.get("source") == "tmdb" and item.get("format") == "series":
        want = season or 1
        if item.get("type") == "anime":
            # (an anime site lists each season as a title of its own, of that season's year)
            year = season_year(item, want)
    else:
        want = own or 1
    return {"names": names[:10], "season": want, "kind": kind, "year": year, "part": part}


def season_year(item, season):
    """The year a season of a show came out: TMDB's, else the show's for its first season (None
    when it isn't known)."""
    got = next((s.get("year") for s in item.get("seasons") or [] if s.get("number") == season), None)
    if got:
        return int(got)
    return item.get("year") if (season or 1) == 1 else None


# MyAnimeList's and AniList's numbers for a title, as pages show them (a link to it, its data).
_MAL_ID = re.compile(r"myanimelist\.net/anime/(\d{1,7})|[\"']?(?:mal_?id|idMal|malId)[\"']?\s*[:=]\s*[\"']?(\d{1,7})", re.I)
_ANILIST_ID = re.compile(r"anilist\.co/anime/(\d{1,7})|[\"']?(?:anilist_?id|anilistId)[\"']?\s*[:=]\s*[\"']?(\d{1,7})", re.I)


def page_ids(text):
    """{"mal": {...}, "anilist": {...}}: the MyAnimeList / AniList numbers a page names."""
    text = str(text or "")
    return {"mal": {a or b for a, b in _MAL_ID.findall(text)}, "anilist": {a or b for a, b in _ANILIST_ID.findall(text)}}


def page_year(text):
    """The year a title's page says it came out ("Aired: Jan 2026", "Premiered Winter 2026",
    "13 Episodes 2025"), else None."""
    plain = re.sub(r"<(script|style)\b.*?</\1>", " ", str(text or ""), flags=re.S | re.I)
    plain = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html.unescape(plain)))
    m = (re.search(r"\b(?:aired|premiered|released?|release date|first air(?:ed| date)|date aired|start(?:ed)?)\W{0,12}"
                   r"(?:[a-z]{3,9}\.?\s+(?:\d{1,2},?\s+)?)?((?:19|20)\d\d)\b", plain, re.I)
         or re.search(r"\b\d+\s+episodes?\s+((?:19|20)\d\d)\b", plain, re.I))
    return int(m.group(1)) if m else None


def name_variants(names, limit=8):
    """What to search a site for: each name, then shorter forms of it ("Chainsaw Man -
    The Movie: Reze Arc" -> "Chainsaw Man the Movie: Reze Arc", "Chainsaw Man", "Reze Arc"...).
    Sites name things their own way; the results are scored against the full names."""
    out = []

    def add(text):
        text = re.sub(r"\s*[-–:]\s*(?=[-–:])", "", text or "")              # ("X - : Y" once "The Movie" is gone)
        text = re.sub(r"\s+", " ", text).strip(" -:,.")
        if len(text) >= 2 and text.lower() not in {x.lower() for x in out}:
            out.append(text)

    for name in names:
        add(name)
    for name in names:
        plain = re.sub(r"\s*[\(\[][^)\]]*[\)\]]", " ", name)          # (2019), [TV]
        add(plain)
        add(re.sub(r"#\s*(?=\d)", "", plain))                            # "Burn the Witch #0.8" -> "Burn the Witch 0.8"
        add(re.sub(r"\s+-\s+", " ", plain))                              # "X - The Movie: Y" -> "X The Movie: Y"
        for sep in (":", " - ", " – "):
            if sep in plain:
                head, tail = plain.split(sep, 1)
                add(head)
                add(tail)
        add(re.sub(r"(?i)\b(?:the\s+)?movie\b|\ba\s+.+\s+movie\b", " ", plain))  # "El Camino: A Breaking Bad Movie"
        add(re.sub(r"[^\w\s]", " ", plain))
    return out[:limit]


def _fold(word):
    """A word as romaji is spelled more than one way: long vowels ("Kaijuu", "Kouri", "Ookami")
    and the particle "wo" written once ("Kaiju", "Kori", "Okami", "o")."""
    if word == "wo":
        return "o"
    return re.sub(r"(?<=[a-z])(?:ou|oo|uu|aa|ii|ee)", lambda m: m.group(0)[0], word)


def _numbers(text, own=()):
    """The numbers in a name that are part of it ("Kaiju No. 8", "Jujutsu Kaisen 0", "Mob
    Psycho 100") - not a season's, a part's or a year. `own`: decimals that are the title's own
    ("0.8" of "Burn the Witch 0.8"), counted where they're written too."""
    # (a number written with "#" is the name's own, decimals too: "Burn the Witch #0.8" - and its
    # address's "burn-the-witch-08" is the same number)
    hashed = {re.sub(r"\D", "", m) for m in re.findall(r"#\s*(\d+(?:[.,]\d+)?)", str(text or ""))}
    hashed |= {re.sub(r"\D", "", d) for d in own if re.search(rf"(?<![\d.,]){re.escape(d)}(?![\d.,])", str(text or ""))}
    # (not what a card says beside it either: a rating "8.4", "37 eps", "24 min", "37 37")
    text = re.sub(r"\d+[.,]\d+|\b\d+\s*(?:eps?|episodes?|min|mins|minutes|%|/\s*\d+)(?![a-z])", " ", str(text or ""), flags=re.I)
    n = library.norm(text)
    n = re.sub(r"\b(?:season|part|cour|s)\s*\d+\b|\b\d+(?:st|nd|rd|th)\s+season\b|\b(?:19|20)\d\d\b", " ", n)
    words = n.split()
    # (only a number among its words - "Kaiju No 8", "Jujutsu Kaisen 0" - not one a card puts before its name)
    first = next((i for i, w in enumerate(words) if not w.isdigit()), len(words))
    return {w for w in words[first:] if w.isdigit() and len(w) <= 3} | {h for h in hashed if h}


def _own_years(names, year):
    """The years that are part of a title's name ("Blade Runner 2049", "Wonder Woman 1984") - not
    the year it came out, which sites put beside it - or in brackets ("Doctor Who (2005)")."""
    return {y for n in names for y in re.findall(r"(?<![(\[])\b(?:19|20)\d\d\b(?![)\]])", n) if y != str(year or "")}


# What a site adds to a name, and small words that tell no two titles apart.
_BESIDE = {"watch", "online", "free", "hd", "full", "movie", "movies", "film", "tv", "series", "anime", "show", "the", "a", "an",
           "episode", "episodes", "sub", "dub", "subbed", "dubbed", "english", "streaming", "stream", "season"}
_TELLING = {"full", "free", "new", "x"}     # (left out of a name's words, yet "Full House" isn't "House")


def _plain_score(text, wanted):
    """score for a title whose name is only numbers or words sites use for anything ("1917",
    "24", "The 100", "Free!", "X"): the whole names have to be the same."""
    year = str(wanted.get("year") or "")

    def words(n):
        # (its season is looked at by itself: "The 100 Season 2" is "The 100")
        n = library.norm(n)
        all_ = (re.sub(r"\b(?:season\s*\d+|s\d{1,2}|\d+(?:st|nd|rd|th)\s+season)\b", " ", n).split() or n.split())
        own = [w for w in all_ if w not in _BESIDE and w != year]
        return own or [w for w in all_ if w != year] or all_
    mine = words(text)
    for name in wanted["names"]:
        if library.norm(text) and library.norm(text) == library.norm(name):
            return 100
        if mine and not _base_words(name) and mine == words(name):
            return 96
    return 0


def score(text, wanted):
    """0-100: how well a result's name fits the title."""
    if not text:
        return 0
    mine = [_fold(w) for w in _base_words(text)]
    plain = _plain_score(text, wanted) if any(not _base_words(n) for n in wanted["names"]) else 0
    if not mine and not plain:
        return 0
    best = float(plain)
    years = _own_years(wanted["names"], wanted.get("year"))
    said = set(re.findall(r"\b(?:19|20)\d\d\b", text))
    # (a decimal in the title's own name - "Burn the Witch 0.8" - is part of it, not a rating)
    own = {d for name in wanted["names"] for d in re.findall(r"(?<![\d.,])\d+[.,]\d+(?![\d.,])", name)}
    numbers = _numbers(text, own)
    season = _season_of_text(text)
    for name in wanted["names"]:
        theirs = [_fold(w) for w in _base_words(name)]
        if not theirs:
            continue
        a, b = " ".join(mine), " ".join(theirs)
        ratio = difflib.SequenceMatcher(None, a, b).ratio()
        # (a word spelled a little differently - "Shipuden", "Haikyu" - is still that word)
        same = {w for w in set(mine) if w in theirs or (len(w) >= 4 and any(
            len(t) >= 4 and difflib.SequenceMatcher(None, w, t).ratio() >= 0.8 for t in theirs))}
        overlap = min(1.0, len(same) / len(set(theirs)))
        extra = set(mine) - same
        s = 100 * max(ratio, overlap * 0.92)
        if a == b:
            # (spelled the same once romaji's long vowels are put aside: all but exactly it)
            s = 100 if _base_words(text) == _base_words(name) else 98
        # Words the title doesn't have ("to the top", "shippuden", "kai"): another title of the series.
        s -= min(40, 14 * len(extra))
        # A number one name has and the other hasn't ("Jujutsu Kaisen 0" isn't "Jujutsu Kaisen";
        # "Mob Psycho 100 II" is its season 2, already counted): another title.
        odd = (numbers ^ _numbers(name, own)) - {str(season or ""), str(wanted["season"] or "")}
        s -= min(50, 40 * len(odd))
        # A year that's in the title's own name and not in this one: another film ("Blade Runner").
        s -= 40 if years & set(re.findall(r"\b(?:19|20)\d\d\b", name)) - said else 0
        # ("Full House" isn't "House": a word otherwise passed over, in one name only - unless it's
        # the site's own "Full Episodes", "X online free")
        told = {w for w in library.norm(re.sub(r"(?i)\bfull\s+(?:episodes?|movie|series|hd)|\b(?:online|for)\s+free|\bfree\s+(?:online|hd|stream\w*)",
                                               " ", text.replace("×", " x "))).split() if w in _TELLING}
        s -= min(24, 14 * len(told ^ {w for w in library.norm(name.replace("×", " x ")).split() if w in _TELLING})) if mine and s > 0 else 0
        best = max(best, s)
    if best <= 0:
        return 0
    part = _PART.search(library.norm(text))
    if (season or 1) != wanted["season"]:
        best -= 45 if season and wanted["season"] == 1 else 35
    if part and wanted.get("part") and int(part.group(1)) != wanted["part"]:
        best -= 30
    elif part and not wanted.get("part") and int(part.group(1)) > 1:
        best -= 20
    elif not part and (wanted.get("part") or 1) > 1:
        best -= 25                    # part 2 wanted, and this says no part (it's part 1)
    kind = _kind_of_text(text)
    have = wanted["kind"]
    if kind and kind != have and not (kind == "ona" and have == "tv"):
        best -= 40
    elif not kind and have in ("movie", "ova", "special") and wanted.get("year") is None:
        best -= 5
    if wanted.get("year") and re.search(rf"\b{wanted['year']}\b", text):
        best += 4
    if re.search(r"\bdub(bed)?\b", text, re.I):
        best -= 3                     # the subbed version first, when both are there
    return max(0, min(100, round(best)))


def _host(url):
    h = (urllib.parse.urlsplit(url).hostname or "").lower()
    return h[4:] if h.startswith("www.") else h


def _same_site(a, b):
    ha, hb = _host(a), _host(b)
    return bool(ha) and (ha == hb or ha.endswith("." + hb) or hb.endswith("." + ha))


_NAV = re.compile(r"^(home|login|log in|sign in|sign up|register|contact|dmca|faq|privacy|terms|next|prev|previous|"
                  r"more|menu|search|genres?|a-z list|az list|top|popular|trending|random|schedule|news|filter|"
                  r"settings|discover|explore|movies|series|tv|tv shows|anime|categories|watch parties|watch history|"
                  r"\d{1,3}|»|«|>|<|›|‹)$", re.I)


# A picture's stand-in text, not a name ("No Image" on a card without its poster).
_NO_NAME = re.compile(r"^(?:no[ -]?image|image|img|poster|thumbnail|thumb|cover|loading\.*|placeholder|no[ -]?poster)$", re.I)


def candidates(page, search_page):
    """The links on a results page that could be titles: [{"url", "name"}], one per address."""
    by = {}
    for link in page.links:
        href = link["href"].split("#")[0]
        if not href or not _same_site(href, search_page) or href.rstrip("/") == search_page.rstrip("/"):
            continue
        path = urllib.parse.urlsplit(href).path
        if path in ("", "/") or re.search(r"/(search|genre|genres|login|register|tag|tags|category|page|manga|manhwa|novels?|"
                                          r"games?|characters?|people|staff|news|users?|profile|community|forum|quizzes|"
                                          r"tierlists?|cases|trending|schedule|history|collections?|lists?)(?:/|$)", path, re.I):
            continue
        texts = [t for t in (link["title"], link["text"]) if t and not _NAV.match(t.strip())]
        if not texts:
            continue
        texts = [t for t in texts if not _NO_NAME.match(t.strip())]       # (named by its address instead)
        # (a card's words before its name - "Loading... Play BURN THE WITCH" - its name without them too)
        texts += [b for b in (re.sub(r"^(?:\s*(?:loading\.*|play|watch(?:\s+now)?)(?:\s+|$))+", "", t, flags=re.I).strip()
                              for t in texts) if b and b not in texts]
        entry = by.setdefault(href, {"url": href, "names": []})
        entry["names"] += [t[:160] for t in texts]
    out = []
    for e in by.values():
        slug = urllib.parse.unquote(urllib.parse.urlsplit(e["url"]).path.rstrip("/").split("/")[-1])
        slug = re.sub(r"[-_]+", " ", re.sub(r"\.\w{2,5}$", "", slug))
        slug = re.sub(r"\b[0-9a-f]{6,}\b|\b\d{4,}\b", " ", slug)      # ids in the address
        # (...ids of letters and digits - "23ujrm" - and the episode an address is for)
        slug = re.sub(r"\b(?=[a-z]*\d)(?=\d*[a-z])[a-z0-9]{5,10}\b|\b(?:episode|ep)\s*\d+\b", " ", slug, flags=re.I)
        # (...and a short one on the end: "death-note-aa92")
        slug = re.sub(r"\s(?!\d+(?:st|nd|rd|th)\s*$)(?=[a-z]*\d)(?=\d*[a-z])[a-z0-9]{3,4}\s*$", " ", slug, flags=re.I).strip()
        names = list(dict.fromkeys(e["names"] + ([slug] if slug.strip() else [])))
        if not names:
            continue                     # (a poster with no name, and an address of only an id: nothing to go by)
        years = re.findall(r"\b(19[2-9]\d|20[0-4]\d)\b", " ".join(e["names"]) + " " + e["url"])
        # The name with the most letters ("Death Note", not "37 37 37 TV" from a card's numbers) - the
        # address's when the link says no more than a year (its title is beside it, not in it: KickAssAnime).
        worded = [n for n in e["names"] if len(re.findall(r"[^\W\d_]", n)) >= 3]
        name = max(worded or ([" ".join(w.capitalize() for w in slug.split())] if slug.strip() else []) or e["names"] or names,
                   key=lambda n: (len(re.findall(r"[^\W\d_]", n)), len(n)))
        # (shown without a card's "Loading... Play" in front - not "Play It Cool, Guys")
        bare = re.sub(r"^(?:\s*(?:loading\.*|play|watch(?:\s+now)?)(?:\s+|$))+", "", name, flags=re.I).strip()
        if bare and (any(n.lower().startswith("loading") for n in [name, *e["names"]])
                     or (slug.strip() and library.norm(bare) == library.norm(slug))):    # (its address says so: Miruro's)
            name = bare
        out.append({"url": e["url"], "name": name, "names": names, "year": years[0] if years else None})
    return out


def _bare_name(n):
    return library.norm(re.sub(r"[\(\[]\s*(?:19|20)\d\d\s*[\)\]]|\s(?:19|20)\d\d\s*$", " ", n or ""))


def _same_but_year(a, b):
    """Two names that are the same but for a year in one of them ("X" and "X (2026)")."""
    return a != b and _bare_name(a) == _bare_name(b) and bool(_bare_name(a))


def _alike(a, b):
    """Two results that name the same thing (but for a year): which one is meant isn't in the name."""
    def words(n):        # (its own words: "Movie Inception" from an address is "Inception")
        return " ".join(_fold(w) for w in _base_words(_bare_name(n))) + "|" + str(_season_of_text(n) or 1)
    return bool(_bare_name(a["name"])) and words(a["name"]) == words(b["name"]) and a["url"] != b["url"]


def best_entry(found, wanted):
    """The results scored, best first: [{"url", "name", "score"}]."""
    scored = []
    for c in found:
        s = max(score(n, wanted) for n in c["names"])
        # A film (or an OVA...) says so in one of its names - its card's - not always in the one that
        # scored best (its address: "death-note" for the film too): it's still not the series.
        kinds = {_kind_of_text(n) for n in c["names"]} - {""}
        if kinds and wanted["kind"] not in kinds and not (kinds == {"ona"} and wanted["kind"] == "tv") \
                and not any(_kind_of_text(n) for n in c["names"] if score(n, wanted) == s):
            s = max(0, s - 40)
        # A link saying it's an episode is an episode's page, not the title's.
        if re.search(r"\b(?:episode|ep)\s*\d", c["name"], re.I) and not re.search(r"\bepisodes\b", c["name"], re.I):
            s -= 8
        # A result that says its year (the Internet Archive's do): another year is likely another
        # title (a remake), and the right year settles a tie.
        year = str(c.get("year") or "")
        same_year = bool(wanted.get("year")) and year.isdigit() and abs(int(year) - int(wanted["year"])) <= 1
        if wanted.get("year") and year.isdigit() and not same_year:
            s = max(0, s - 6)          # (sites get years wrong too: only a hint)
        scored.append(dict(c, score=s, same_year=same_year))
    scored.sort(key=lambda c: (-c["score"], not c["same_year"], len(c["name"])))
    return scored


# ---- step 3: the episodes on a title's page

_EP_TEXT = [re.compile(r"\b(?:episode|ep|eps|e)\.?\s*[-#:]?\s*(\d{1,4})\b", re.I),
            re.compile(r"^\s*(\d{1,4})\s*$"),
            re.compile(r"第(\d{1,4})[話话集]")]
_EP_HREF = [re.compile(r"(?:episode|ep|eps)[-_/=]?(\d{1,4})(?:\b|_|$)", re.I),
            re.compile(r"[?&](?:ep|episode|e)=(\d{1,4})\b", re.I)]
_SE = [re.compile(r"\bs(\d{1,2})[ ._-]*e(\d{1,4})\b", re.I),
       re.compile(r"/\d{2,}/(\d{1,2})/(\d{1,4})/?(?:[?#]|$)"),
       re.compile(r"[?&]s(?:eason)?=(\d{1,2})&(?:amp;)?e(?:pisode)?=(\d{1,4})\b", re.I),
       re.compile(r"\bseason[ ._-]*(\d{1,2})[ ._/-]*(?:episode|ep)[ ._-]*(\d{1,4})\b", re.I),
       re.compile(r"\b(\d{1,2})x(\d{1,3})\b")]
_WATCH = re.compile(r"\b(watch( now| online| episodes?)?|episodes|play( now)?|all episodes|stream)\b", re.I)
_NOT_WATCH = re.compile(r"\b(parties|party|history|list|later|together|trailer)\b", re.I)


def _shape(url):
    """An address with its numbers taken out: links to a title's episodes share one."""
    parts = urllib.parse.urlsplit(url)
    return re.sub(r"\d+", "#", parts.path + ("?" + parts.query if parts.query else ""))


def episode_links(page):
    """{(season or None, episode): url} from a title's page. A link counts when its
    text or address says it's an episode ("Episode 5", ".../ep-5", "S02E05"); a
    bare number ("5") only as one of a run of them that look alike. Buttons for
    an episode's streams (servers, sub / dub, qualities) are never episodes."""
    strong, weak = [], []
    for link in page.links:
        href = link["href"].split("#")[0]
        text = " ".join(x for x in (link["text"], link["title"]) if x)
        # An episode's own link whose tooltip lists its tracks ("2" titled "2 Sub · Dub").
        path = urllib.parse.unquote(urllib.parse.urlsplit(href).path + "?" + urllib.parse.urlsplit(href).query)
        own_episode = (re.fullmatch(r"(?:episode|ep|eps)\.?\s*\d{1,4}", link["text"].strip(), re.I)
                       or any(p.search(path) for p in _EP_HREF)
                       and (_EP_TEXT[1].search(link["text"]) or _EP_TEXT[0].search(link["text"])))
        if not own_episode and (SERVER_WORDS.search(" ".join((text, link.get("attrs", "")))) or (
                SERVER_WORDS.search(link.get("ctx", "")) and not re.search(r"episode|\bep\b|\beps\b", link.get("ctx", ""), re.I))):
            continue
        found = None
        for p in _SE:
            m = p.search(text) or p.search(urllib.parse.unquote(href))
            if m:
                # (".../3rd-season-53/episode-1": 53 is the site's id for the title, not a season)
                found = (int(m.group(1)) if int(m.group(1)) <= 30 else None, int(m.group(2)))
                break
        bare = False
        if not found:
            m = _EP_TEXT[0].search(text) or _EP_TEXT[2].search(text)
            if m:
                found = (None, int(m.group(1)))
        if not found:
            path = urllib.parse.unquote(urllib.parse.urlsplit(href).path + "?" + urllib.parse.urlsplit(href).query)
            for p in _EP_HREF:
                m = p.search(path)
                if m:
                    found = (None, int(m.group(1)))
                    break
        if not found and link.get("num", "").isdigit():
            found = (None, int(link["num"]))              # data-number="5": the site says so
        if not found and _EP_TEXT[1].search(text):
            found, bare = (None, int(_EP_TEXT[1].search(text).group(1))), True
        if not found or found[1] <= 0 or re.search(r"\b(next|prev|previous)\b", link["text"], re.I):
            continue
        if (bare or found[0] is None) and 1900 <= found[1] <= 2100 and re.search(r"\byears?\b|(?<!\d)(19|20)\d\d(?!\d)", href + " " + text, re.I) \
                and not re.search(r"\b(?:episode|ep)\b", text, re.I):
            continue                     # (a site's "2025" / "2024" year links, not episodes)
        if bare:
            weak.append((found, href, link))
        else:
            strong.append((found, href, link))

    # Other titles' cards on the page ("EP 13" - how many episodes another show has) aren't
    # this one's episodes: when there's a run of links carrying this title's own id or name
    # in their address (/anime/269 -> /watch/269/1, /watch/269/2...), only those count.
    generic = _GENERIC_WORDS
    own_tokens = _own_tokens(getattr(page, "url", page.base))

    def own(href):
        segs = set(re.split(r"[/?&=._-]+", urllib.parse.urlsplit(href).path.lower()))
        return any(t in segs for t in own_tokens)
    if own_tokens:
        mine = [(f, h, l) for f, h, l in strong + weak if own(h)]
        if len({f[1] for f, _, _ in mine}) >= 3:
            strong = [x for x in strong if own(x[1])]
            weak = [x for x in weak if own(x[1])]
    # A link whose address names another title ("/watch/other-show-episode-1-x8") while this
    # page's own name is in its address too ("/watch/bleach-episode-1-g1"): another show's episode.
    own_words = {t for t in own_tokens if t.isalpha()}

    def names_another(href):
        return _names_another(href, own_words)
    if own_words:
        strong = [x for x in strong if not names_another(x[1])]
        weak = [x for x in weak if not names_another(x[1])]

    # A title page can contain several mirrors of the first few episodes as
    # well as the real episode index.  Do not let the first mirror for Episode
    # 1 win merely because it appears first in the HTML: favour the link shape
    # with the widest sequence of distinct episode numbers (for example,
    # /watch/show-episode-1 through /watch/show-episode-24).
    preferred = None
    if strong:
        groups = {}
        for found, href, link in strong:
            key = (_host(href), _shape(href))
            groups.setdefault(key, []).append((found, href, link))
        preferred = max(groups.values(), key=lambda rows: (len({f[1] for f, _, _ in rows}), len(rows)))
        if len({f[1] for f, _, _ in preferred}) < 3:
            preferred = None

    out = {}
    for found, href, _ in (preferred or strong):
        out.setdefault(found, href)
    if weak:
        # Bare numbers: the biggest group of links that look alike (same address but
        # for the number, or in a list called "episodes"), and only a real run of them.
        groups = {}
        for found, href, link in weak:
            named = bool(re.search(r"episode|\bep\b|\beps\b", link.get("ctx", "") + " " + link.get("attrs", ""), re.I))
            groups.setdefault(("named",) if named else ("shape", _shape(href)), []).append((found, href))
        best = max(groups.values(), key=len)
        numbers = {f[1] for f, _ in best}
        if len(numbers) >= 3 or (("named",) in groups and groups[("named",)] is best and len(numbers) >= 1):
            for found, href in best:
                out.setdefault(found, href)
    return out


_GENERIC_WORDS = {"anime", "watch", "series", "movie", "movies", "shows", "title", "details", "episode", "episodes",
                  "season", "seasons", "online", "stream", "free", "english", "dubbed", "subbed", "watchseries"}


def _own_tokens(url):
    """The words and ids of a title page's address that are its own (not "watch", "episode"...)."""
    return [t for t in re.split(r"[/?&=._-]+", urllib.parse.urlsplit(url or "").path.lower())
            if (t.isdigit() and len(t) >= 2) or (len(t) >= 5 and t not in _GENERIC_WORDS)]


def _names_another(href, own_words):
    """Whether an address names another title ("/watch/other-show-episode-1-x8") than the one
    whose own words are given (from "/watch/bleach-episode-1-g1")."""
    if not own_words:
        return False
    last = urllib.parse.unquote(urllib.parse.urlsplit(href).path.rstrip("/").split("/")[-1].lower())
    words = [w for w in re.split(r"[^a-z0-9]+", re.split(r"[-_]?(?:episode|ep)[-_]?\d", last)[0])
             if len(w) >= 3 and w.isalpha() and w not in _GENERIC_WORDS]
    return len(words) >= 2 and not (set(words) & set(own_words))


def _slug_words(url):
    """The words of an address's last part ("/watch/abc/death-note-rewrite" -> death, note, rewrite),
    without an episode's number and the site's own words."""
    last = urllib.parse.unquote(urllib.parse.urlsplit(url or "").path.rstrip("/").split("/")[-1].lower())
    return {w for w in re.split(r"[^a-z0-9]+", re.split(r"[-_]?(?:episode|ep)[-_]?\d", last)[0])
            if len(w) >= 3 and w.isalpha() and w not in _GENERIC_WORDS}


def _browser_error(address):
    """Whether a hidden browser's page is its own error page (the site couldn't be reached)."""
    return str(address or "").startswith(("chrome-error:", "edge-error:", "about:neterror", "data:text/html,chromewebdata"))


def _another_of_it(href, entry_url):
    """Whether a link is to another title named after this one - its sequel, spin-off, recap
    ("death-note-rewrite" from "death-note"): its address has the title's words and more."""
    own, theirs = _slug_words(entry_url), _slug_words(href)
    # (its own dub, its uncensored cut, its "full" page aren't another title)
    return bool(own) and own <= theirs and bool(theirs - own - {"dub", "sub", "raw", "uncensored", "full", "hd", "tv"})


def pick_episode(eps, season, episode, absolute=None):
    """The page of an episode, from {(season or None, episode): url}."""
    if (season, episode) in eps:
        return eps[(season, episode)]
    seasons = {s for s, _ in eps if s is not None}
    if (None, episode) in eps and (not seasons or seasons == {season}):
        return eps[(None, episode)]
    if absolute and (None, absolute) in eps:
        return eps[(None, absolute)]
    if not seasons and (None, episode) in eps:
        return eps[(None, episode)]
    return None


def derive_episode(eps, episode, season=None):
    """An episode's address from the pattern of the ones listed (.../p-3-sub with 1-50
    shown makes .../p-120-sub; .../1396/1/3 makes .../1396/4/4 for another season), or None."""
    if season is not None and any(s is not None for s, _ in eps):
        pattern = None
        for (s2, number), url in eps.items():
            if s2 is None:
                continue
            m = re.search(r"(?<![0-9])" + str(s2) + r"([/&=?_-]+(?:e(?:pisode)?=)?)" + str(number) + r"(?![0-9])", url, re.I)
            if not m:
                continue
            shape = (url[:m.start()], m.group(1), url[m.end():])
            if pattern is None:
                pattern = shape
            elif pattern != shape:
                return None
        return f"{pattern[0]}{season}{pattern[1]}{episode}{pattern[2]}" if pattern else None
    pattern = None
    for (season, number), url in eps.items():
        if season is not None:
            continue
        spots = [m for m in re.finditer(r"(?<![0-9a-zA-Z])" + str(number) + r"(?![0-9])", url)]
        if len(spots) != 1:
            continue
        shape = (url[:spots[0].start()], url[spots[0].end():])
        if pattern is None:
            pattern = shape
        elif pattern != shape:
            return None
    if pattern is None:
        return None
    # (one link: only when its address says that number is the episode's - ?ep=1, /episode-1)
    if len(eps) < 2 and not re.search(r"(?:\bep|episode|[?&]e)[-_=/]?$", pattern[0], re.I):
        return None
    return f"{pattern[0]}{episode}{pattern[1]}"


def cloudflare_check(text):
    """Whether a page is Cloudflare's "Just a moment..." check rather than the site."""
    head = (text or "")[:6000]
    return bool(re.search(r"<title>\s*just a moment|cf_chl_opt|performing security verification", head, re.I))


def _exists(url, referer=""):
    """False when the site says there's no such page (404 / 410), or sends it elsewhere: to its
    home page, or to another episode or the title's page (an episode not out yet - "/ep-9" taken
    to the first episode). Another address for the same page (a site's own way of writing it,
    naming no episode) is the page."""
    try:
        _, final = fetch(url, referer=referer, limit=4096, timeout=8)
    except ScrapeError as e:
        return not re.search(r"\b(404|410)\b", str(e))
    asked, landed = urllib.parse.urlsplit(url), urllib.parse.urlsplit(final or url)
    if asked.path.strip("/") and not landed.path.strip("/"):
        return False
    n, m = episode_in(url), episode_in(final or url)
    if not n or m == n:
        return True
    if m is not None:
        return False
    # (no episode in where it went: up to the title's own page - "/show/ep-9" to "/show", or
    # "?ep=9" dropped - isn't the episode)
    up = landed.path.rstrip("/")
    return not (up == asked.path.rstrip("/") or asked.path.startswith(up + "/"))


def tmdb_id(item):
    """("tv" / "movie", TMDB's id) of a title from TMDB, else (None, None)."""
    m = re.fullmatch(r"(tv|movie)/(\d+)", str(item.get("source_id") or "")) if item.get("source") == "tmdb" else None
    return (m.group(1), m.group(2)) if m else (None, None)


def episode_in(url):
    """The episode number an episode page's address says ("?ep=3", "/ep-3", "/episode-3",
    "?episode=3"), else None."""
    parts = urllib.parse.urlsplit(str(url or "").split(CLICK_MARK)[0])
    q = dict(urllib.parse.parse_qsl(parts.query))
    for k in ("ep", "episode", "e"):
        if str(q.get(k) or "").isdigit():
            return int(q[k])
    m = re.search(r"(?:^|[/_-])(?:ep|episode)[-_]?(\d{1,4})(?:[/?#._-]|$)", parts.path, re.I)
    return int(m.group(1)) if m else None


def _numbered(url, n, to):
    """`url` with the episode number `n` it carries ("?ep=3", "/ep-3", "/episode-3") replaced by `to`."""
    parts = urllib.parse.urlsplit(url)
    query = urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
    if any(k in ("ep", "episode", "e") and v == str(n) for k, v in query):
        query = [(k, to if k in ("ep", "episode", "e") and v == str(n) else v) for k, v in query]
        return urllib.parse.urlunsplit(parts._replace(query=urllib.parse.urlencode(query, safe="{}")))
    path = re.sub(rf"((?:^|[/_-])(?:ep|episode)[-_]?){n}(?=[/?#._-]|$)", lambda m: m.group(1) + to, parts.path, count=1, flags=re.I)
    if path == parts.path:
        path = re.sub(rf"(/){n}(/?)$", lambda m: m.group(1) + to + m.group(2), parts.path)
    return urllib.parse.urlunsplit(parts._replace(path=path))


def went_elsewhere(asked, where):
    """The episode the page an episode was asked of went to instead, by its own address ("?ep=3"
    asked, "?ep=5" now); None when it didn't or can't be told. (What its list marks as playing
    isn't enough: on a site whose ?ep= is an id - HiAnime's "?ep=2142" - its list marks "3".)"""
    if not asked or not where:
        return None
    now = episode_in(where.get("href"))
    return now if now and now != asked else None


def other_episode(url, item, season, episode):
    """Whether a player's address is the show's - by TMDB's id - but for another episode
    (moviesapi.to/tv/1396-1-1 on episode 2's page: a page whose player starts at episode 1)."""
    if not item or not url or season is None or episode is None:
        return False
    kind, tid = tmdb_id(item)
    if kind != "tv":
        return False
    m = re.search(r"(?<![0-9])" + tid + r"[/\-_](\d{1,2})[/\-_](\d{1,4})(?![0-9])", url)
    return bool(m) and (int(m.group(1)), int(m.group(2))) != (int(season), int(episode))


def _tmdb_watch(title_url, item, season=None, episode=None, shape=None):
    """A title page addressed by TMDB's id (/title/tv/1399, /tv/1399) whose "Play" isn't a link:
    the site's watch page for the same id (/watch/1399/4/4, /watch/559969), else None. `shape`:
    which of _watch_shapes the site uses (_watch_shape, learned from a title before)."""
    kind, tid = tmdb_id(item)
    parts = urllib.parse.urlsplit(title_url)
    if not tid or "/watch" in parts.path or not re.search(r"/(?:title/)?(?:tv|movie|series|show)s?/" + tid + r"(?![0-9])", parts.path):
        return None
    origin = f"{parts.scheme}://{parts.netloc}"
    shapes = _watch_shapes(origin, kind, tid, season, episode)
    if isinstance(shape, int) and 0 <= shape < len(shapes):
        return shapes[shape]
    if len(shapes) == 1:
        return shapes[0]
    # Sites say it differently (/watch/1399/4/4, /watch/tv/1399/4/4): the one that's a page of
    # its own - not a 404, not the site's page for any address it doesn't know.
    generic = _page_title(origin + "/watch/0")
    for url in shapes:
        title = _page_title(url)
        if title is not False and title != generic:
            return url
    return shapes[0]


def _watch_shape(title_url, item, season, episode, url):
    """Which of _watch_shapes `url` is - when it's a page of its own (there, and not the site's page
    for any address it doesn't know); None for one that was only a guess (not learned)."""
    kind, tid = tmdb_id(item)
    parts = urllib.parse.urlsplit(title_url)
    origin = f"{parts.scheme}://{parts.netloc}"
    shapes = _watch_shapes(origin, kind, tid, season, episode) if tid else []
    if url not in shapes:
        return None
    title = _page_title(url)
    if title is False or title == _page_title(origin + "/watch/0"):
        return None
    return shapes.index(url)


def _watch_shapes(origin, kind, tid, season=None, episode=None):
    if season is not None and episode is not None:
        return [f"{origin}/watch/{tid}/{season}/{episode}", f"{origin}/watch/{kind}/{tid}/{season}/{episode}"]
    return [f"{origin}/watch/{tid}", f"{origin}/watch/{kind}/{tid}"]


def _page_title(url):
    """A page's <title> ("" when it has none), or False when there's no such page."""
    try:
        text, _ = fetch(url, limit=200_000, timeout=8)
    except ScrapeError as e:
        return False if re.search(r"\b(404|410)\b", str(e)) else ""
    m = re.search(r"<title[^>]*>([^<]*)</title>", text, re.I)
    return html.unescape(m.group(1)).strip() if m else ""


# An episode that's a button on the title's page: the page's address + CLICK_MARK + its name.
CLICK_MARK = "#wa-press="


def _episode_button(url, season, episode):
    """The name of the button for an episode on a title's page ("S01-E01", "Episode 1"), when
    its episodes are buttons there rather than links; else None."""
    try:
        text, _ = fetch(url, timeout=10)
    except ScrapeError:
        return None
    labels = [html.unescape(m.group(1)).strip() for m in
              re.finditer(r"<(?:button|li|span|div|a)\b[^>]*(?:episode|ep-|data-ep|idepisode)[^>]*>\s*([^<]{1,30}?)\s*<", text, re.I)]
    for label in labels:
        m = re.fullmatch(r"(?:s(?:eason)?\s*0*(\d{1,2})\s*[-:x. ]?\s*)?e(?:p(?:isode)?)?\.?\s*0*(\d{1,4})(?:\s*[:\-].*)?", label, re.I) \
            or re.fullmatch(r"0*(\d{1,4})", label)
        if not m:
            continue
        s, e = (m.group(1), m.group(2)) if m.lastindex and m.lastindex >= 2 else (None, m.group(1))
        if int(e) == episode and (season is None or s is None or int(s) == season):
            return label
    # Only another season's buttons shown ("S05-E16"): the season's own button pressed first, then
    # the episode's, named the same way ("S01-E01").
    shaped = next((x for x in labels if re.fullmatch(r"[Ss]\d{1,2}\s*[-x. ]?\s*[Ee]\d{1,4}", x)), None)
    if shaped and season:
        nums = re.findall(r"\d+", shaped)
        name = re.sub(r"\d+", "{}", shaped, count=2).format(str(season).zfill(len(nums[0])), str(episode).zfill(len(nums[1])))
        tab = re.search(r"<(?:button|li|a|span|div)\b[^>]*season[^>]*>\s*(Season\s*0*" + str(season) + r")\s*<", text, re.I)
        if tab:
            return f"{name}|{html.unescape(tab.group(1)).strip()}"
    return None


def _has_id(url, tid):
    """Whether an address has TMDB's id in its path (/tv/1396, /watch/1396?...)."""
    return bool(re.search(r"(?<![0-9])/" + tid + r"(?![0-9])", urllib.parse.urlsplit(url).path))


def _with_se(url, season, episode):
    """The address with ?s= and ?e= set (sites keyed by TMDB's ids: /watch/1396?s=1&e=3)."""
    parts = urllib.parse.urlsplit(url)
    query = [(k, v) for k, v in urllib.parse.parse_qsl(parts.query, keep_blank_values=True) if k not in ("s", "e", "ep")]
    return urllib.parse.urlunsplit(parts._replace(query=urllib.parse.urlencode([("s", str(season)), ("e", str(episode))] + query)))


def _with_ep(url, episode):
    """The address with ?ep= set to an episode."""
    parts = urllib.parse.urlsplit(url)
    query = [(k, v) for k, v in urllib.parse.parse_qsl(parts.query, keep_blank_values=True) if k != "ep"]
    return urllib.parse.urlunsplit(parts._replace(query=urllib.parse.urlencode([("ep", str(episode))] + query)))


def _anikoto_episode_links(page_url, text):
    """Episode index returned by AnikotoTV's XHR endpoint.

    Its anchors deliberately use href="#" and keep the episode number in
    data-num, so the ordinary HTML link parser must not mistake its server
    selectors for the episode list. The watch URL itself is stable, however.
    """
    path = urllib.parse.urlsplit(page_url).path
    if "/ep-" in path:
        head = re.sub(r"/ep-[^/?#]+/?$", "/ep-", page_url.split("?", 1)[0])
    elif re.search(r"/watch/[^/]+/?$", path):
        head = page_url.split("?", 1)[0].rstrip("/") + "/ep-"     # (a copy's watch page without an episode)
    else:
        return {}
    out = {}
    for num in re.findall(r"\bdata-num(?:ber)?=[\"'](\d{1,4})[\"']", text, re.I):
        number = int(num)
        if number > 0:
            out.setdefault((None, number), head + str(number))
    return out


_LISTINGS = {}


def _anikoto_listing(origin, show, referer):
    """An AnikotoTV title's episode catalog (its ajax answer), read once a few minutes - each
    episode's servers are looked up in it, more than once for one play. Raises ScrapeError / ValueError."""
    key = (origin, show)
    got = _LISTINGS.get(key)
    if got and time.time() - got[0] < 300:
        return got[1]
    listing = json.loads(fetch(f"{origin}/ajax/episode/list/{show}", referer=referer, xhr=True)[0])
    _LISTINGS[key] = (time.time(), listing)
    for old in [k for k, v in list(_LISTINGS.items()) if time.time() - v[0] > 600]:
        _LISTINGS.pop(old, None)
    return listing


def _anikoto_servers(page_url, text):
    """An AnikotoTV episode's Sub / Dub server buttons, as HTML the stream finder
    knows ("" when it isn't such a page). The watch page fills them in later by
    its scripts: the episode's ids come from its catalog, the buttons from them."""
    show = re.search(r"\bid=[\"'](?:watch-main|wrapper|main-wrapper)[\"'][^>]*\bdata-id=[\"'](\d+)[\"']", text, re.I)
    num = re.search(r"/ep-(\d+)", urllib.parse.urlsplit(page_url).path)
    if not show or not num:
        return ""
    origin = "{0.scheme}://{0.netloc}".format(urllib.parse.urlsplit(page_url))
    try:
        listing = _anikoto_listing(origin, show.group(1), page_url)
        ids = re.search(r"<a\b[^>]*\bdata-num=[\"']" + num.group(1) + r"[\"'][^>]*\bdata-ids=[\"']([^\"']+)",
                        str(listing.get("result") or ""), re.I)
        if not ids:
            return ""
        got = json.loads(fetch(f"{origin}/ajax/server/list?servers={urllib.parse.quote(ids.group(1))}",
                               referer=page_url, xhr=True)[0])
    except (ScrapeError, ValueError, AttributeError):
        return ""
    return re.sub(r"\sdata-sv-id=", " data-server-id=", str(got.get("result") or ""))


def _track_url(page_url, kind):
    """The episode's address for its sub or dub track, on sites whose address picks it
    (?lang=sub, .../p-1-dub; ReAnime's ?lang=); otherwise the address as it is."""
    if kind not in ("sub", "dub"):
        return page_url
    parts = urllib.parse.urlsplit(page_url)
    if re.search(r"[-_/](?:sub|dub)$", parts.path, re.I):
        return urllib.parse.urlunsplit(parts._replace(path=re.sub(r"(?i)(sub|dub)$", kind, parts.path)))
    if not (_host(page_url).endswith("reanime.to") or re.search(r"(?:^|&)lang=", parts.query)):
        return page_url
    query = [(k, v) for k, v in urllib.parse.parse_qsl(parts.query, keep_blank_values=True) if k != "lang"]
    return urllib.parse.urlunsplit(parts._replace(query=urllib.parse.urlencode(query + [("lang", kind)])))


def watch_links(page, base):
    """The page's "Watch" / "Episodes" links (followed when a title's page lists no episodes)."""
    out = []
    for link in page.links:
        if (_WATCH.search(link["text"] or "") and not _NOT_WATCH.search(link["text"] or "")
                and _same_site(link["href"], base) and link["href"] not in out):
            out.append(link["href"])
    return out[:2]


# ---- step 4: the video on an episode's page

_VIDEO_URL = re.compile(r"https?:(?:\\?/){2}[^\s\"'<>()\\]+?\.(?:m3u8|mp4|webm|mkv|mov|m4v|mpd)(?:[?&][^\s\"'<>\\]*)?",
                        re.I)
_JSON_SRC = re.compile(r"[\"']?(?:file|src|source|url|hls|video_url|videoUrl|stream|playlist)[\"']?\s*[:=]\s*"
                       r"[\"'](https?:[^\"']+)[\"']", re.I)
_JUNK = re.compile(r"(?:preview|trailer|thumb|sprite|poster|banner|/ads?/|advert|vast|promo|sample|intro\.mp4)", re.I)


def _unescape_js(text):
    return (text.replace("\\/", "/").replace("\\u002F", "/").replace("\\u002f", "/")
            .replace("\\u0026", "&").replace("&amp;", "&"))


_PACKED = re.compile(r"eval\(function\(p,a,c,k,e,[rd]\)\{.*?\}\(\s*'(?P<p>(?:[^'\\]|\\.)*)'\s*,\s*(?P<a>\d+)\s*,"
                     r"\s*(?P<c>\d+)\s*,\s*'(?P<k>(?:[^'\\]|\\.)*)'\.split\('\|'\)", re.S)
_B64 = re.compile(r"[\"']([A-Za-z0-9+/]{40,}={0,2})[\"']")


def _base_n(number, base):
    digits = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
    out = ""
    while True:
        number, r = divmod(number, base)
        out = digits[r] + out
        if not number:
            return out


def unpack(text):
    """Scripts packed with the common "eval(function(p,a,c,k,e,d)" packer, unpacked
    (players hide their video's address that way); "" when there are none."""
    out = []
    for m in _PACKED.finditer(text):
        try:
            payload, base, count = m.group("p"), int(m.group("a")), int(m.group("c"))
            words = m.group("k").split("|")
            if base > 62 or count > 100000:
                continue
            table = {_base_n(i, base): (words[i] if i < len(words) and words[i] else _base_n(i, base)) for i in range(count)}
            out.append(re.sub(r"\b\w+\b", lambda w: table.get(w.group(0), w.group(0)), payload.replace("\\'", "'")))
        except (ValueError, IndexError):
            continue
    return "\n".join(out)


def decoded_strings(text):
    """Text hidden in base64 strings (atob("aHR0cHM6Ly...")) that holds a web address."""
    import base64
    out = []
    for m in _B64.finditer(text):
        try:
            plain = base64.b64decode(m.group(1) + "=" * (-len(m.group(1)) % 4)).decode("utf-8")
        except (ValueError, UnicodeDecodeError):
            continue
        if "http" in plain:
            out.append(plain)
    return "\n".join(out[:50])


def videos_in(page, text):
    """Every video address on a page, best first (also inside packed scripts and base64)."""
    text = "\n".join(x for x in (text, unpack(text), decoded_strings(text)) if x)
    found = list(page.videos)
    for key in ("og:video", "og:video:url", "og:video:secure_url", "twitter:player:stream"):
        if page.metas.get(key):
            found.append(urllib.parse.urljoin(page.base, page.metas[key]))
    plain = _unescape_js(text)
    found += _VIDEO_URL.findall(plain)
    for m in _JSON_SRC.finditer(plain):
        if re.search(r"\.(?:" + "|".join(VIDEO_EXTS) + r")\b|/hls/|/manifest|playlist", m.group(1), re.I):
            found.append(m.group(1))
    for link in page.links:
        if re.search(r"\.(?:mp4|mkv|webm|m3u8)(?:\?|$)", link["href"], re.I):
            found.append(link["href"])
    seen, out = set(), []
    for u in found:
        u = _unescape_js(u).strip()
        if u.startswith("//"):
            u = "https:" + u
        if not u.lower().startswith(("http://", "https://")) or u in seen or _JUNK.search(u):
            continue
        seen.add(u)
        out.append(u)
    return sorted(out, key=_video_rank)


def _video_rank(url):
    u = url.lower()
    kind = 0 if ".m3u8" in u else 1 if ".mp4" in u else 2 if ".webm" in u else 3 if ".mkv" in u else 4
    m = re.search(r"(2160|1440|1080|720|480|360)p?", u)
    quality = -int(m.group(1)) if m else 0
    master = 0 if re.search(r"master|playlist|index", u) else 1
    return (kind, master, quality)


def _check(url, referer):
    """Whether an address really gives a video (a quick look at its first bytes)."""
    headers = {"User-Agent": UA, "Range": "bytes=0-2047"}
    if referer:
        headers["Referer"] = referer
    try:
        req = urllib.request.Request(safe_url(url), headers=headers)
        with urllib.request.urlopen(req, timeout=6, context=metadata.ssl_context()) as r:
            kind = (r.headers.get("Content-Type") or "").lower()
            head = r.read(2048)
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
        return False
    if head.lstrip().startswith(b"#EXTM3U"):
        return True
    if "text/html" in kind or head.lstrip()[:1] == b"<" and b"<MPD" not in head[:200]:
        return False
    return True


def find_video(page_url, referer="", depth=2, log=None):
    """{"url", "referer"} for the video on an episode's page. Raises ScrapeError."""
    log = log if log is not None else []
    text, final = fetch(page_url, referer=referer)
    page = parse(text, final)
    found = videos_in(page, text)
    log.append(f"{'  ' * (2 - depth)}Read {final}: {len(found)} video address{'es' if len(found) != 1 else ''}, "
               f"{len(page.frames)} embedded player{'s' if len(page.frames) != 1 else ''}")
    if found:
        with ThreadPoolExecutor(3) as pool:
            ok = list(pool.map(lambda u: _check(u, final), found[:3]))
        for u, good in zip(found[:3], ok):
            if good:
                return {"url": u, "referer": final}
            log.append(f"{'  ' * (2 - depth)}  {u} didn't answer with a video")
    if depth > 0 and page.frames:
        frames = [f for f in dict.fromkeys(page.frames) if not _JUNK.search(f)
                  and not re.search(r"(facebook|twitter|disqus|google|recaptcha|youtube\.com/embed/videoseries)", f)][:4]

        def inside(f):
            try:
                return find_video(f, referer=final, depth=depth - 1, log=log)
            except ScrapeError as e:
                log.append(f"{'  ' * (3 - depth)}{f}: {e}")
                return None
        with ThreadPoolExecutor(4) as pool:
            for got in pool.map(inside, frames):
                if got:
                    return got
    raise ScrapeError("no video the player can use was found on the episode's page", page=final)


# ---- an episode's streams (servers, sub / dub) and a stream's qualities

_NOT_SERVER = re.compile(r"^\s*(?:summary|synopsis|overview|details?|info(?:rmation)?|adaptation|characters?|staff|cast|"
                         r"relations?|related|reviews?|recommendations?|comments?|trailers?|gallery|news|statistics|"
                         r"report|share|bookmark|favou?rite|watch ?list|log ?in|sign ?up)\s*$", re.I)


# A page's frames that are no player: share buttons, comments, chat, sign-in, captchas.
_WIDGET = re.compile(r"facebook|twitter|disqus|google|recaptcha|hcaptcha|turnstile|challenges\.cloudflare|sharethis|addthis|"
                     r"addtoany|theanimecommunity|tawk\.to|crisp\.chat|intercom|discord|reddit|/comments?\b|/chat\b|"
                     r"/widgets?\b|/share\b|/login\b|/sign-?in\b", re.I)


def streams(page):
    """The ways an episode's page offers it: [{"label", "kind", "url", "how"}].
    "how": "page" (another page of the site with that stream), "embed" (a player
    from another site) or "click" (a button its scripts handle: clicked in the
    hidden browser). Its embedded players count too when nothing names them."""
    out, seen = [], set()
    for sv in page.servers:
        label = sv["label"] or re.sub(r".*?(server|mirror)[-_ ]?", "", sv["attrs"], flags=re.I)[:20] or "Stream"
        if not sv["label"] and not sv["url"] and re.search(r"[\s/:]|\b[wh]-\d|\btext-", label):
            continue           # (no name and nowhere to go: its classes - "w-8 h-8 text-white/7" - are no button to press)
        if _NOT_SERVER.match(sv["label"] or ""):
            continue           # (a page's tabs about the title - Summary, Characters - aren't servers)
        kind = stream_kind(sv["label"], sv["attrs"], sv["ctx"])
        url = sv["url"]
        how = "click" if not url else "page" if _same_site(url, page.base) else "embed"
        key = (label.lower(), kind, url)
        if key in seen or (how == "page" and url.split("#")[0] == page.base.split("#")[0] and not sv["label"]):
            continue
        seen.add(key)
        out.append({"label": label, "kind": kind, "url": url, "how": how})
    named = {x["url"] for x in out}
    from . import webtools
    for f in dict.fromkeys(page.frames):
        if f not in named and not _JUNK.search(f) and not _WIDGET.search(f) and not webtools.blocked(f):
            out.append({"label": _host(f) or "Player", "kind": "", "url": f, "how": "embed"})
    for i, x in enumerate(out):
        x["id"] = f"{i}:{x['kind']}:{x['label']}"[:80]
    return out


def _trailer(url):
    from . import webtools
    return bool(url) and webtools.trailer(url)


def clicked_streams(servers):
    """A page player's servers (as the hidden browser read them) as streams to press:
    ([{"id", "label", "kind"}], the one playing or None)."""
    out, playing = [], None
    for x in servers:
        frame = (x.get("frame") or "").replace(":", "~")
        s = {"id": f"click|{frame}|{x['label'].replace(':', '~')}|{x.get('kind') or ''}", "label": x["label"], "kind": x.get("kind") or ""}
        out.append(s)
        if x.get("on") and playing is None:
            playing = s
    return out, playing


def order_streams(found, prefs):
    """Streams in the order they're tried: the one you chose last time on this site,
    then others of the same kind (sub, else what you prefer), raw last."""
    want_kind = prefs.get("kind") or "sub"
    want_label = (prefs.get("label") or "").lower()

    def rank(x):
        return (0 if x["label"].lower() == want_label and x["kind"] == want_kind else 1,
                0 if x["kind"] == want_kind else 1 if not x["kind"] else 2 if x["kind"] != "raw" else 3,
                found.index(x))
    return sorted(found, key=rank)


def qualities(url, headers=None):
    """The qualities an HLS playlist offers: [{"label", "height", "url"}], best first
    ([] for a single-quality stream or anything else)."""
    if ".m3u8" not in url.lower():
        return []
    h = {"User-Agent": (headers or {}).get("User-Agent") or UA,
         **{k: v for k, v in (headers or {}).items() if k in ("Referer", "Origin") and v}}
    try:
        body, base = _read_once(url, h, 512 * 1024)
        text = body.decode("utf-8", "replace")
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
        return []
    out, lines = [], text.splitlines()
    for i, line in enumerate(lines):
        if line.startswith("#EXT-X-STREAM-INF"):
            m = re.search(r"RESOLUTION=\d+x(\d+)", line)
            nxt = next((x.strip() for x in lines[i + 1:i + 3] if x.strip() and not x.startswith("#")), "")
            if nxt:
                height = int(m.group(1)) if m else 0
                out.append({"label": f"{height}p" if height else f"Stream {len(out) + 1}", "height": height,
                            "url": urllib.parse.urljoin(base, nxt)})
    seen, unique = set(), []
    for q in sorted(out, key=lambda q: -q["height"]):
        if q["label"] not in seen:
            seen.add(q["label"])
            unique.append(q)
    return unique if len(unique) > 1 else []


# Subtitle languages: the codes and names sites label them with.
SUB_LANGS = {
    "en": ("english", "eng", "inglés", "anglais", "englisch"),
    "ja": ("japanese", "jpn", "日本語"),
    "es": ("spanish", "spa", "español", "espanol", "castellano", "latino", "latin american"),
    "pt": ("portuguese", "por", "português", "portugues", "brazilian", "brasil"),
    "fr": ("french", "fre", "fra", "français", "francais"),
    "de": ("german", "ger", "deu", "deutsch"),
    "it": ("italian", "ita", "italiano"),
    "ru": ("russian", "rus", "русский"),
    "ar": ("arabic", "ara", "العربية"),
    "zh": ("chinese", "chi", "zho", "中文", "简体", "繁體", "mandarin", "cantonese"),
    "ko": ("korean", "kor", "한국어"),
    "hi": ("hindi", "hin"),
    "id": ("indonesian", "ind", "bahasa indonesia"),
    "ms": ("malay", "msa", "bahasa melayu"),
    "th": ("thai", "tha"),
    "vi": ("vietnamese", "vie", "tiếng việt"),
    "tr": ("turkish", "tur", "türkçe"),
    "pl": ("polish", "pol", "polski"),
    "nl": ("dutch", "dut", "nld", "nederlands"),
    "sv": ("swedish", "swe", "svenska"),
    "fi": ("finnish", "fin", "suomi"),
    "da": ("danish", "dan", "dansk"),
    "nb": ("norwegian", "nor", "norsk"),
    "cs": ("czech", "cze", "ces", "čeština"),
    "hu": ("hungarian", "hun", "magyar"),
    "ro": ("romanian", "rum", "ron", "română"),
    "el": ("greek", "gre", "ell", "ελληνικά"),
    "he": ("hebrew", "heb", "עברית"),
    "uk": ("ukrainian", "ukr", "українська"),
    "fa": ("persian", "per", "fas", "farsi"),
    "ta": ("tamil", "tam"),
    "te": ("telugu", "tel"),
    "bn": ("bengali", "ben", "bangla"),
    "fil": ("filipino", "tagalog", "tgl"),
    "hr": ("croatian", "hrv", "hrvatski"),
    "sr": ("serbian", "srp", "srpski"),
    "bg": ("bulgarian", "bul"),
    "sk": ("slovak", "slk", "slo"),
    "ur": ("urdu", "urd"),
}
LANG_NAMES = {"en": "English", "ja": "Japanese", "es": "Spanish", "pt": "Portuguese", "fr": "French", "de": "German",
              "it": "Italian", "ru": "Russian", "ar": "Arabic", "zh": "Chinese", "ko": "Korean", "hi": "Hindi",
              "id": "Indonesian", "ms": "Malay", "th": "Thai", "vi": "Vietnamese", "tr": "Turkish", "pl": "Polish",
              "nl": "Dutch", "sv": "Swedish", "fi": "Finnish", "da": "Danish", "nb": "Norwegian", "cs": "Czech",
              "hu": "Hungarian", "ro": "Romanian", "el": "Greek", "he": "Hebrew", "uk": "Ukrainian", "fa": "Persian",
              "ta": "Tamil", "te": "Telugu", "bn": "Bengali", "fil": "Filipino", "hr": "Croatian", "sr": "Serbian",
              "bg": "Bulgarian", "sk": "Slovak", "ur": "Urdu"}
# (words that come up all the time in each language's lines: what a file that says nothing is in)
_COMMON = {"en": {"the", "you", "and", "is", "to", "what", "that", "it's", "i'm", "this", "don't", "are", "have"},
           "es": {"que", "el", "los", "no", "es", "y", "lo", "por", "qué", "está", "pero", "eso", "una"},
           "pt": {"não", "você", "é", "um", "uma", "está", "isso", "vou", "ele", "mas", "com", "os"},
           "fr": {"le", "et", "est", "vous", "pas", "je", "c'est", "les", "tu", "une", "qui", "ça"},
           "de": {"der", "die", "und", "ist", "nicht", "ich", "du", "das", "sie", "es", "ein", "was"},
           "it": {"che", "non", "è", "il", "di", "per", "sono", "mi", "un", "ma", "cosa", "ho"},
           "id": {"yang", "aku", "kau", "ini", "itu", "tidak", "apa", "dan", "kamu", "ada", "akan", "dia"}}
_SCRIPTS = (("ja", r"[\u3040-\u30ff]"), ("ko", r"[\uac00-\ud7af]"), ("zh", r"[\u4e00-\u9fff]"), ("ar", r"[\u0600-\u06ff]"),
            ("ru", r"[\u0400-\u04ff]"), ("th", r"[\u0e00-\u0e7f]"), ("he", r"[\u0590-\u05ff]"), ("hi", r"[\u0900-\u097f]"),
            ("el", r"[\u0370-\u03ff]"))
SUB_FILE = re.compile(r"\.(?:vtt|srt|ass|ssa)(?:[?#]|$)", re.I)


def lang_of(text):
    """The language code a subtitle's label, language field or file name says ("" if none):
    "English - Forced" / "eng" / "en-US" / "1_en.srt" -> "en"."""
    text = str(text or "").lower()
    words = re.findall(r"[^\W\d_]+", text)
    for code, names in SUB_LANGS.items():
        if code in words or any(n in words or (len(n) > 4 and n in text) for n in names):
            return code
    return ""


def _url_lang(url):
    """The language a subtitle file's own name (or a value of its address's query) says - in
    words of their own ("1_en.srt", "/eng/", "?lang=fr"), not letters inside a hashed name
    ("3fa91c", "kz81es0q")."""
    parts = urllib.parse.urlsplit(url)
    name = urllib.parse.unquote(parts.path.rsplit("/", 1)[-1])
    name = re.sub(r"\.(?:vtt|srt|ass|ssa|jpe?g|png|txt)$", "", name, flags=re.I)
    values = [v for _, v in urllib.parse.parse_qsl(parts.query)]
    for text in [name, *values, urllib.parse.unquote(parts.path)]:
        words = [w for w in re.split(r"[\s/._\-=&,+()\[\]]+", text.lower()) if w.isalpha()]
        code = next((c for c, names in SUB_LANGS.items()
                     if (len(c) == 2 and c in words and c not in ("it", "id", "de", "no")) or any(n in words for n in names)), "")
        if code:
            return code
    return ""


def _content_lang(text):
    """The language a subtitle file's lines are in, by the script they're written in or their
    most common words ("" when it can't be told)."""
    sample = text[:30000]
    for code, letters in _SCRIPTS:
        if len(re.findall(letters, sample)) > 40:
            return code
    words = re.findall(r"[^\W\d_][\w']*", sample.lower())
    counts = {c: sum(1 for w in words if w in common) for c, common in _COMMON.items()}
    best = max(counts, key=counts.get)
    return best if counts[best] >= 12 else ""


def _unescape_page(text):
    """A page's text with the JSON written inside its strings or attributes undone
    (\\u0022, \\\\\\/, &quot; - once, twice), so the subtitle lists in it read as they are."""
    if "&quot;" in text or "&#34;" in text:
        text = html.unescape(text)
    for _ in range(3):
        before = text
        text = re.sub(r"\\+u0022", '"', text)
        text = re.sub(r"\\+/", "/", text)
        text = re.sub(r'\\+"', '"', text)
        if text == before:
            break
    return text


def _field(chunk, *names):
    for name in names:
        m = re.search(rf"""(?<![\w-])["']?{name}["']?\s*[:=]\s*(?:"([^"]*)"|'([^']*)'|(true|false|\d+))""", chunk, re.I)
        if m:
            return next(g for g in m.groups() if g is not None)
    return None


def page_subtitles(text, base):
    """The subtitle tracks a page names - in its player's settings or the data in it (each
    {"file" / "src" / "url", "label" / "title", "language" / "srclang", "default", "forced"}, as
    jwplayer, plyr and video.js take them; the JSON may be written inside a string or an attribute),
    or its <track> tags: [{"url", "label", "lang", "forced", "default"}]."""
    text = _unescape_page(text or "")
    out, seen = [], set()
    chunks = re.findall(r"<track\b[^>]*>", text, re.I) + re.findall(r"\{[^{}]{0,2000}\}", text)
    for chunk in chunks:
        url = _field(chunk, "file", "src", "url", "path", "link")
        kind = (_field(chunk, "kind", "type") or "").lower()
        if not url or not re.match(r"(?:https?:)?//|/[^/]", url):
            continue
        if re.search(r"thumbnail|sprite|chapters?\b|storyboard|preview|metadata", f"{kind} {url}", re.I):
            continue                          # (the timeline's pictures, its chapters)
        if not (SUB_FILE.search(url) or kind in ("captions", "subtitles", "subtitle", "text/vtt")):
            continue
        url = safe_url(urllib.parse.urljoin(base, url))
        if url in seen:
            continue
        seen.add(url)
        label = (_field(chunk, "label", "title", "name") or "").strip()[:60]
        forced = str(_field(chunk, "forced") or "").lower()
        out.append({"url": url, "label": label, "lang": lang_of(_field(chunk, "srclang", "language", "lang", "code")) or lang_of(label),
                    "forced": forced in ("true", "yes", "1"),
                    "default": str(_field(chunk, "default") or "").lower() in ("true", "yes", "1")})
    return out


def _sub_links(data, base):
    """The subtitle files a JSON list of them names: [{"url", "label", "lang", "forced", "default"}]."""
    out = []

    def walk(x, info):
        if isinstance(x, dict):
            label = next((str(x[k]) for k in ("label", "name", "display", "title") if isinstance(x.get(k), str) and x[k]), "")
            lang = next((str(x[k]) for k in ("lang", "language", "srclang", "code") if isinstance(x.get(k), str) and x[k]), "")
            here = {"label": label or info["label"], "lang": lang_of(lang) or lang_of(label) or info["lang"],
                    "forced": bool(x.get("forced") in (True, "yes", "true")) or info["forced"],
                    "default": bool(x.get("default") in (True, "yes", "true")) or info["default"]}
            for v in x.values():
                walk(v, here)
        elif isinstance(x, list):
            for v in x:
                walk(v, info)
        elif isinstance(x, str) and re.match(r"(?:https?:)?//|/", x) and (
                re.search(r"\.(?:vtt|srt|ass)(?:[?#]|$)|format=(?:srt|vtt)|/subs?/|subtitle", x, re.I)):
            out.append(dict(info, url=safe_url(urllib.parse.urljoin(base, x))))
    walk(data, {"label": "", "lang": "", "forced": False, "default": False})
    return out


def _read_sub(url, headers):
    """A caption file's start ("" when it can't be read)."""
    req = urllib.request.Request(safe_url(url), headers={"User-Agent": (headers or {}).get("User-Agent") or UA,
                                               **{k: v for k, v in (headers or {}).items() if k in ("Referer", "Origin") and v}})
    try:
        with urllib.request.urlopen(req, timeout=8, context=metadata.ssl_context()) as r:
            return r.read(400000).decode("utf-8-sig", "replace")
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
        return ""                             # (one subtitle file that can't be read never stops the video)


def _sub_lines(full):
    """(format, the lines said) of real subtitles; None for preview thumbnails ("sprite.jpg#xywh=0,0,160,90",
    which read as numbers and codes), chapters ("Chapter A", "Opening") or anything else."""
    head = full[:20000]
    if re.search(r"#xywh=|\.(?:jpe?g|png|webp)\b", head, re.I):
        return None                           # (preview thumbnails)
    if re.search(r"^\[Script Info\]|^Dialogue:", head, re.M):
        # ASS / SSA (the anime kind): its lines are "Dialogue: ...,the words" (after its styles
        # and fonts, so the whole file is looked at).
        lines = [re.sub(r"\{[^}]*\}|\\[Nn]", " ", x.split(",", 9)[-1]).strip()
                 for x in re.findall(r"^Dialogue:.*$", full, re.M)]
        cues, kind = lines, "ass"
    else:
        cues = re.findall(r"\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}\s*-->", full)
        lines = [x.strip() for x in re.sub(r"^.*-->.*$|^WEBVTT.*$|^X-TIMESTAMP.*$|^\d+$|^NOTE.*$", "", full, flags=re.M).splitlines()
                 if x.strip()]
        kind = "vtt" if full.lstrip().startswith("WEBVTT") else "srt"
    lines = [x for x in lines if x]
    if not cues or not re.search(r"[^\W\d_]{2}", " ".join(lines[:400])):
        return None
    if len(cues) <= 15 and all(len(x.split()) <= 3 for x in lines):
        return None                           # (chapters - "Prologue", "Opening", "Part A" - not subtitles)
    return kind, lines


def subtitle_tracks(urls, headers=None, listed=()):
    """Every real subtitle track among the caption files a player loaded (`urls`) and those its
    page names (`listed`, page_subtitles): each read, to tell subtitles from thumbnails and
    chapters, and to say what language it's in when nothing else does; a JSON list of subtitles
    is followed to its files. [{"url", "label", "lang", "forced" (signs and songs only), "dub"
    (an English dub's captions), "format", "lines"}]: the whole English subtitles first, then
    English captions for a dub, English signs only, then every other language."""
    good, tried, todo = [], set(), []

    def add(found):
        # (a file named as subtitles in a language - "English - Forced", a .srt - is taken at its
        # word: a site may list sixty; those not said enough of are read)
        for x in found:
            if x["url"] in tried or any(x["url"] == y["url"] for y in todo):
                continue
            if not (x.get("lang") and x.get("label") and SUB_FILE.search(x["url"])):
                todo.append(x)
                continue
            tried.add(x["url"])
            said = f"{x['label']} {urllib.parse.unquote(x['url'].rsplit('/', 1)[-1])}".lower()
            good.append({"url": x["url"], "label": x["label"], "lang": x["lang"], "lines": 0,
                         "format": SUB_FILE.search(x["url"]).group(0).strip("?#").lstrip(".").lower().replace("ssa", "ass"),
                         "forced": bool(x.get("forced")) or bool(re.search(r"forced|signs|songs", said)),
                         "dub": bool(re.search(r"dub|\bcc\b|\bsdh\b|closed caption", said)), "default": bool(x.get("default"))})
    add([dict(x) for x in listed] + [{"url": u} for u in urls])
    while todo and len(tried) < 40:
        batch = []
        while todo and len(batch) < 24:
            x = todo.pop(0)
            if x["url"] not in tried:
                tried.add(x["url"])
                batch.append(x)
        if not batch:
            break
        with concurrent.futures.ThreadPoolExecutor(min(12, len(batch))) as pool:
            texts = list(pool.map(lambda x: _read_sub(x["url"], headers), batch))
        for x, text in zip(batch, texts):
            if not text:
                continue
            if text.lstrip()[:1] in ("{", "["):
                try:
                    add([dict(y, label=y["label"] or x.get("label", ""), lang=y["lang"] or x.get("lang", ""))
                         for y in _sub_links(json.loads(text), x["url"])])          # (a list of subtitles: its files)
                    continue
                except ValueError:
                    pass                      # (not JSON: "[Script Info]" starts an ASS file)
            got = _sub_lines(text)
            if not got:
                continue
            label = x.get("label") or ""
            lang = x.get("lang") or lang_of(label) or _content_lang(" ".join(got[1][:600])) or _url_lang(x["url"])
            said = f"{label} {urllib.parse.unquote(x['url'].rsplit('/', 1)[-1])}".lower()
            good.append({"url": x["url"], "label": label, "lang": lang, "format": got[0], "lines": len(got[1]),
                         "forced": bool(x.get("forced")) or bool(re.search(r"forced|signs|songs", said)),
                         "dub": bool(re.search(r"dub|\bcc\b|\bsdh\b|closed caption", said)),
                         "default": bool(x.get("default"))})
    # An English file far shorter than another English one: the signs and songs only.
    full = max((x["lines"] for x in good if x["lang"] == "en" and not x["forced"]), default=0)
    for x in good:
        if x["lang"] == "en" and not x["forced"] and not x["dub"] and 0 < x["lines"] < 150 and x["lines"] * 3 < full:
            x["forced"] = True
    for x in good:
        name = x["label"] or LANG_NAMES.get(x["lang"]) or "Subtitles"
        if x["forced"] and not re.search(r"forced|signs|songs", name, re.I):
            name += " (signs)"
        if x["dub"] and not re.search(r"dub|\bcc\b|sdh|caption", name, re.I):
            name += " (dub)"
        x["label"] = name
    rank = {True: 0, False: 1}
    good.sort(key=lambda x: (0 if x["lang"] == "en" and not x["forced"] and not x["dub"] else
                             1 if x["lang"] == "en" and not x["forced"] else 2 if x["lang"] == "en" else
                             3 if x["lang"] else 4, rank[x["default"]], x["label"].lower()))
    # (a site listing forty English files: six of each kind are plenty to choose from - and
    # numbered, so the menu doesn't say "English" forty times; the same track as another kind of
    # file - AnikotoTV's .ass and .vtt - named by it)
    kept, seen, formats = [], {}, {}
    for x in good:
        kind = (x["lang"], x["forced"], x["dub"], x["label"])
        seen[kind] = seen.get(kind, 0) + 1
        if seen[kind] > 6:
            continue
        if seen[kind] > 1:
            other = x["format"] not in formats[kind]
            x["label"] = f"{x['label']} ({x['format'].upper()})" if other else f"{x['label']} {seen[kind]}"
        formats.setdefault(kind, set()).add(x["format"])
        kept.append(x)
    return kept[:80]


def pick_subtitle(urls, headers=None):
    """The subtitles to show among the caption files a player loaded ("" if none): the whole
    English ones first (subtitle_tracks)."""
    tracks = subtitle_tracks(urls[:10], headers)
    return tracks[0]["url"] if tracks else ""


def _peek_sub(url, headers):
    """Whether a file named as a picture starts as subtitles do (ASS, WebVTT, SRT, a list of them) -
    its first kilobyte only: a real picture or a video's piece isn't read whole."""
    req = urllib.request.Request(safe_url(url), headers={"User-Agent": (headers or {}).get("User-Agent") or UA, "Range": "bytes=0-1023",
                                               **{k: v for k, v in (headers or {}).items() if k in ("Referer", "Origin") and v}})
    try:
        with urllib.request.urlopen(req, timeout=6, context=metadata.ssl_context()) as r:
            head = r.read(1024)
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
        return False
    text = head.removeprefix(BOM).decode("utf-8", "replace").lstrip()
    return text.startswith(("[Script Info]", "WEBVTT", "[", "{")) or bool(re.match(r"\d+\s*\n\d{1,2}:\d{2}", text))


def site_subtitles(urls, headers=None, pages=(), listed=(), pictures=()):
    """Every subtitle track of an episode (subtitle_tracks): those its player loaded, those it was
    told of (`listed`: [{"url", "label", "lang", "forced", "default"}]), those its pages - the
    episode's, the player's - name (read again here, quickly), and files named as pictures that
    are really subtitles (`pictures`, webtools.disguised_sub: each peeked at first)."""
    listed = [dict(x, lang=lang_of(x.get("lang")) or lang_of(x.get("label"))) for x in listed if x.get("url")]
    pictures = [p for p in dict.fromkeys(pictures) if p not in urls][:40]
    if pictures:
        with concurrent.futures.ThreadPoolExecutor(min(12, len(pictures))) as pool:
            listed += [{"url": p} for p, yes in zip(pictures, pool.map(lambda p: _peek_sub(p, headers), pictures)) if yes]
    seen = {x["url"] for x in listed}

    def read(page):
        try:
            return fetch(page, referer=(headers or {}).get("Referer") or "", timeout=6)
        except Exception:  # noqa: BLE001 - (only a look for more subtitles: never what stops the video)
            return None
    pages = list(dict.fromkeys(p for p in pages if p))
    with concurrent.futures.ThreadPoolExecutor(max(1, len(pages))) as pool:
        texts = [t for t in pool.map(read, pages) if t]
    for text, final in texts:
        for x in page_subtitles(text, final):
            if x["url"] not in seen:
                seen.add(x["url"])
                listed.append(x)
    return subtitle_tracks(list(urls)[:12], headers, listed)


BOM = bytes([0xEF, 0xBB, 0xBF])


# A caught video's playlist, read once for the checks made of it one after another (is it
# scrambled, how long is it, its master, its qualities): only while one video is looked at
# (Scraper._catch_stream), never kept past it.
_READS = threading.local()


def _read_once(url, headers, limit, timeout=8):
    """(body bytes, final address) of `url` asked for with `headers` - read again only when it
    wasn't read for this video yet. Raises what urlopen raises."""
    cache = getattr(_READS, "cache", None)
    key = (url, tuple(sorted(headers.items())))
    if cache is not None and key in cache and len(cache[key][0]) >= min(limit, cache[key][2]):
        body, final, _ = cache[key]
        return body[:limit], final
    req = urllib.request.Request(safe_url(url), headers=headers)
    with urllib.request.urlopen(req, timeout=timeout, context=metadata.ssl_context()) as r:
        body, final = r.read(limit), r.geturl()
    if cache is not None:
        # (the whole of it read, or as much as was asked for: a later, longer read reads again)
        cache[key] = (body, final, len(body) if len(body) < limit else limit + 1)
    return body, final


def scrambled_playlist(url, headers=None):
    """Whether an .m3u8 address answers with something that isn't a playlist (some
    sites' players unscramble theirs in the page). Unreadable counts as fine: the
    player gets to try."""
    if ".m3u8" not in url.lower():
        return False
    h = {"User-Agent": (headers or {}).get("User-Agent") or UA,
         **{k: v for k, v in (headers or {}).items() if k in ("Referer", "Origin", "Cookie") and v}}
    try:
        head = _read_once(url, h, 4 * 1024 * 1024)[0][:64]
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
        return False
    return not head.lstrip().removeprefix(BOM).startswith(b"#EXTM3U")


def _playlist_head(url, headers=None):
    """The start of an HLS playlist ("" when it can't be read)."""
    h = {"User-Agent": (headers or {}).get("User-Agent") or UA,
         **{k: v for k, v in (headers or {}).items() if k in ("Referer", "Origin", "Cookie") and v}}
    try:
        return _read_once(url, h, 4 * 1024 * 1024)[0][:8192].decode("utf-8", "replace")
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
        return ""


_PLAYLIST_FILE = re.compile(r"(/|%2F)([^/%?&=]+)\.m3u8", re.I)


def _sibling(url, name):
    """The address with its playlist's file name changed (also when it's inside another address)."""
    found = list(_PLAYLIST_FILE.finditer(url))
    if not found:
        return ""
    m = found[-1]
    return url[:m.start(2)] + name + url[m.end(2):]


SHORTEST = 180          # seconds: a "video" shorter than this, for an episode or a film, is an ad


def refused(url, headers=None):
    """Whether a video's server turns a request with these headers away (401 / 403 / 404 / 410)."""
    req_headers = {"User-Agent": (headers or {}).get("User-Agent") or UA, "Range": "bytes=0-2047",
                   **{k: v for k, v in (headers or {}).items() if k in ("Referer", "Origin", "Cookie") and v}}
    try:
        req = urllib.request.Request(safe_url(url), headers=req_headers)
        with urllib.request.urlopen(req, timeout=8, context=metadata.ssl_context()) as r:
            r.read(2048)
        return False
    except urllib.error.HTTPError as e:
        return e.code in (401, 403, 404, 410)
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
        return False                     # (slow or unreachable just now: not a refusal)


def video_comes(url, headers=None, within=8):
    """_video_comes, asked twice: one request left unanswered (it happens) isn't a dead server."""
    return _video_comes(url, headers, within / 2) or _video_comes(url, headers, within / 2)


def _video_comes(url, headers, within):
    """Whether a video's server really sends it: the first piece of the playlist's best stream (or
    the file's beginning), at least 128 KB of it - or all - in `within` seconds. A server that hands
    out its playlist and then nothing keeps a player loading for ever."""
    end = time.time() + within
    h = {"User-Agent": (headers or {}).get("User-Agent") or UA,
         **{k: v for k, v in (headers or {}).items() if k in ("Referer", "Origin", "Cookie") and v}}
    try:
        for depth in range(3):
            # (a playlist doesn't always say so in its address: Miruro's)
            named = depth or ".m3u8" in urllib.parse.unquote(url).lower() or "mpegurl" in url.lower()
            body, final = _read_once(url, h, 4 * 1024 * 1024 if named else 64 * 1024, timeout=within)
            if not body.lstrip(b"\xef\xbb\xbf \r\n").startswith(b"#EXTM3U"):
                if named:
                    return bool(body)                  # (not a playlist after all: the player sees)
                break                                  # (the video itself)
            lines = [x.strip() for x in body.decode("utf-8", "replace").splitlines() if x.strip()]
            streams = [(int((re.search(r"[:,]BANDWIDTH=(\d+)", a) or [0, 0])[1]), b) for a, b in zip(lines, lines[1:])
                       if a.startswith("#EXT-X-STREAM-INF") and not b.startswith("#")]
            first = max(streams)[1] if streams else next((x for x in lines if not x.startswith("#")), "")
            if not first:
                return True
            url = urllib.parse.urljoin(final, first)
            if not streams:
                break
        got = 0
        req = urllib.request.Request(safe_url(url), headers=dict(h, Range="bytes=0-262143"))
        with urllib.request.urlopen(req, timeout=max(1, end - time.time()), context=metadata.ssl_context()) as r:
            while got < 128 * 1024:
                piece = r.read1(65536)
                if not piece:
                    return got > 0
                got += len(piece)
                if time.time() > end:
                    return False
        return True
    except urllib.error.HTTPError as e:
        return e.code in (401, 403)            # (turned away: the player asks another way, and may be let in)
    except (urllib.error.URLError, OSError, http.client.HTTPException):
        return False
    except ValueError:
        return True


def hls_length(url, headers=None):
    """How long an HLS video is, in seconds (its first stream's pieces added up), or None."""
    if ".m3u8" not in urllib.parse.unquote(url).lower() and "mpegurl" not in url.lower():
        return None
    req_headers = {"User-Agent": (headers or {}).get("User-Agent") or UA,
                   **{k: v for k, v in (headers or {}).items() if k in ("Referer", "Origin", "Cookie") and v}}

    def read(u):
        try:
            body, final = _read_once(u, req_headers, 4 * 1024 * 1024, timeout=10)
            return body.decode("utf-8", "replace"), final
        except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
            return "", u
    text, final = read(url)
    if "#EXT-X-STREAM-INF" in text:
        lines = text.splitlines()
        for i, line in enumerate(lines):
            if line.startswith("#EXT-X-STREAM-INF"):
                nxt = next((x.strip() for x in lines[i + 1:] if x.strip() and not x.startswith("#")), "")
                if nxt:
                    text, final = read(urllib.parse.urljoin(final, nxt))
                break
    if "#EXTINF" not in text:
        return None
    total = 0.0
    for m in re.finditer(r"#EXTINF:\s*([\d.]+)", text):
        total += float(m.group(1))
    return total or None


def plays_here(url, headers=None):
    """Whether a video found elsewhere (a watch party's host's) plays from this computer too:
    its playlist and its first piece both come (some sites' links work only where they were found)."""
    req_headers = {"User-Agent": (headers or {}).get("User-Agent") or UA,
                   **{k: v for k, v in (headers or {}).items() if k in ("Referer", "Origin", "Cookie") and v}}

    def get(u, n):
        try:
            req = urllib.request.Request(safe_url(u), headers=dict(req_headers, Range=f"bytes=0-{n - 1}"))
            with urllib.request.urlopen(req, timeout=8, context=metadata.ssl_context()) as r:
                return r.read(n), r.geturl()
        except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
            return None, u
    body, final = get(url, 2 * 1024 * 1024)
    if not body:
        return False
    text = body.decode("utf-8", "replace")
    if not text.lstrip().removeprefix("\ufeff").startswith("#EXTM3U"):
        return not scrambled_video(url, headers)        # (a file: it answered)
    for _ in range(2):                               # (the master, then its first stream)
        nxt = next((x.strip() for x in text.splitlines() if x.strip() and not x.startswith("#")), "")
        if not nxt:
            return False
        nxt = urllib.parse.urljoin(final, nxt)
        if "#EXT-X-STREAM-INF" not in text:
            piece, _ = get(nxt, 1024)
            return bool(piece)
        body, final = get(nxt, 2 * 1024 * 1024)
        if not body:
            return False
        text = body.decode("utf-8", "replace")
    return False


def master_playlist(url, headers=None, seen=()):
    """The playlist a player should get: the master (every quality, the audio and subtitle tracks),
    not one of its streams - a stream caught on its own (a server pressed in the page, its player
    already having the master) can be the picture alone, without sound. The master is one the page
    asked for too, else the usual name beside it (master / index / playlist .m3u8)."""
    if ".m3u8" not in urllib.parse.unquote(url).lower():
        return url
    head = _playlist_head(url, headers)
    if not head or "#EXT-X-STREAM-INF" in head or "#EXTINF" not in head:
        return url                     # (a master already, or it can't be told)
    here = _sibling(url, "")
    for other in seen:
        if other != url and _sibling(other, "") == here and "#EXT-X-STREAM-INF" in _playlist_head(other, headers):
            return other
    for name in ("master", "index", "playlist"):
        other = _sibling(url, name)
        if other and other != url and "#EXT-X-STREAM-INF" in _playlist_head(other, headers):
            return other
    return url


def scrambled_video(url, headers=None):
    """Whether a video's address (one that doesn't say it's a playlist) answers with something
    no player can read - neither a playlist nor a video file - its site's own player
    unscrambling it in the page. Unreadable counts as fine: the player gets to try."""
    low = url.lower().split("?")[0]
    if ".m3u8" in low or ".mpd" in low:
        return False
    req = urllib.request.Request(safe_url(url), headers={"User-Agent": (headers or {}).get("User-Agent") or UA, "Range": "bytes=0-1023",
                                               **{k: v for k, v in (headers or {}).items()
                                                  if k in ("Referer", "Origin", "Cookie") and v}})
    try:
        with urllib.request.urlopen(req, timeout=8, context=metadata.ssl_context()) as r:
            head = r.read(1024)
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
        return False
    if len(head) < 16:
        return False
    text = head.lstrip().removeprefix(BOM)
    known = (text.startswith((b"#EXTM3U", b"<MPD", b"<?xml", b"\x1aE\xdf\xa3", b"FLV", b"ID3", b"RIFF", b"OggS", b"fLaC", b"\x00\x00\x01\xba"))
             or head[4:8] in (b"ftyp", b"styp", b"moov", b"moof", b"free", b"sidx", b"mdat")
             or (head[0] == 0x47 and len(head) > 376 and head[188] == 0x47 and head[376] == 0x47))
    return not known


def pick_quality(found, wanted):
    """The quality to play: the one asked for, else the nearest below it, else the best."""
    if not found or not wanted or wanted == "auto":
        return None
    height = int(re.sub(r"\D", "", str(wanted)) or 0)
    return next((q for q in found if q["height"] and q["height"] <= height), found[-1]) if height else None


# ---- yt-dlp: the players of hundreds of video hosts, and plain pages too

class _Quiet:
    def debug(self, msg):
        pass

    def info(self, msg):
        pass

    def warning(self, msg):
        pass

    def error(self, msg):
        pass


def has_ytdlp():
    try:
        import yt_dlp  # noqa: F401
        return True
    except ImportError:
        return False


def ytdlp_video(url, referer=""):
    """{"url", "referer", "headers"} for the video yt-dlp finds at an address (an
    episode's page or the player it embeds), with the exact headers the stream
    wants (so the player isn't turned away). None when yt-dlp isn't there.
    Raises ScrapeError when it finds nothing."""
    try:
        import yt_dlp
    except ImportError:
        return None
    opts = {"quiet": True, "no_warnings": True, "skip_download": True, "noplaylist": True, "socket_timeout": 12,
            "extractor_retries": 1, "logger": _Quiet(), "cachedir": False,
            "http_headers": {"User-Agent": UA, **({"Referer": referer} if referer else {})}}
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False)
    except Exception as e:  # noqa: BLE001 - yt-dlp's own errors: nothing usable there
        raise ScrapeError("yt-dlp found no video there (" + re.sub(r"^ERROR:\s*|\x1b\[[0-9;]*m", "", str(e))[:120] + ")") from e
    while info and info.get("_type") in ("playlist", "multi_video") and info.get("entries"):
        info = next((x for x in info["entries"] if x), None)
    if not info:
        raise ScrapeError("yt-dlp found no video there")
    formats = [f for f in info.get("formats") or [] if f.get("url")]
    hls = [f for f in formats if str(f.get("protocol", "")).startswith("m3u8") and f.get("manifest_url")]
    both = [f for f in formats if f.get("vcodec") != "none" and f.get("acodec") != "none"]
    chosen = hls[-1] if hls else both[-1] if both else (formats[-1] if formats else info)
    video = chosen.get("manifest_url") if hls else chosen.get("url") or info.get("url")
    if not video:
        raise ScrapeError("yt-dlp found no video there")
    headers = dict(chosen.get("http_headers") or info.get("http_headers") or {})
    if chosen.get("cookies") or info.get("cookies"):
        headers["Cookie"] = chosen.get("cookies") or info.get("cookies")
    headers = {k: str(v) for k, v in headers.items() if k in ("Referer", "Origin", "User-Agent", "Cookie") and v}
    return {"url": video, "referer": headers.pop("Referer", "") or referer or url, "headers": headers}


# ---- the Internet Archive (archive.org): its own API, in two steps

ARCHIVE = "https://archive.org"
_ARCHIVE_VIDEO = re.compile(r"\.(mp4|m4v|mkv|webm|ogv|avi|mov|mpeg|mpg)$", re.I)
_ARCHIVE_SKIP = re.compile(r"\.(ia|thumbs)\b|sample|trailer|_thumb", re.I)


def _get_json(url):
    text, _ = fetch(url)
    try:
        return json.loads(text)
    except ValueError as e:
        raise ScrapeError("the Internet Archive's answer couldn't be read") from e


def archive_search(names, rows=40):
    """Step 1: the archive's search (advancedsearch.php) for a title's names, films
    and TV only: [{"url" (its /details/ page), "name", "names", "id", "year"}]."""
    found, seen = [], set()
    for name in names[:3]:
        words = re.sub(r"[^\w\s'-]", " ", name).strip()
        if not words:
            continue
        query = f'title:({words}) AND mediatype:(movies)'
        url = (f"{ARCHIVE}/advancedsearch.php?q={urllib.parse.quote(query)}&fl[]=identifier&fl[]=title&fl[]=year"
               f"&fl[]=downloads&sort[]=downloads+desc&rows={rows}&page=1&output=json")
        try:
            docs = (_get_json(url).get("response") or {}).get("docs") or []
        except ScrapeError:
            continue
        for d in docs:
            ident, title = str(d.get("identifier") or ""), str(d.get("title") or "")
            if ident and title and ident not in seen:
                seen.add(ident)
                year = str(d.get("year") or "")[:4]
                found.append({"url": f"{ARCHIVE}/details/{ident}", "name": title, "id": ident, "year": year,
                              "names": [title] + ([f"{title} {year}"] if year.isdigit() else [])})
    return found


def archive_files(identifier):
    """Step 2: an item's file list (/metadata/<id>): its videos, each with where it
    plays from and how good it is: [{"name", "url", "height", "size", "format", "season", "episodes"}]."""
    data = _get_json(f"{ARCHIVE}/metadata/{urllib.parse.quote(identifier)}")
    server = f"{ARCHIVE}/download/{urllib.parse.quote(identifier)}/"
    out = []
    for f in data.get("files") or []:
        name = str(f.get("name") or "")
        if not _ARCHIVE_VIDEO.search(name) or _ARCHIVE_SKIP.search(name):
            continue
        try:
            height = int(float(f.get("height") or 0))
        except (TypeError, ValueError):
            height = 0
        fmt = str(f.get("format") or "")
        if not height:
            m = re.search(r"(2160|1440|1080|720|576|480|360|240)p", name + " " + fmt, re.I)
            height = int(m.group(1)) if m else (240 if "512Kb" in fmt else 0)
        season, episodes = scanner.parse_episode(Path(name).parts)
        out.append({"name": Path(name).name, "url": server + urllib.parse.quote(name), "height": height,
                    "size": int(f.get("size") or 0), "format": fmt, "season": season, "episodes": list(episodes),
                    "original": f.get("source") == "original"})
    return out

def _json_payload(url, origin="", renderer=None):
    """JSON from an API, or from a hidden browser when the plain request is blocked."""
    text = ""
    try:
        text, _ = fetch(url, referer=(origin + "/") if origin else "", as_json=True)
    except ScrapeError:
        if not renderer:
            raise
        got = renderer(url)
        text = got[0] if got else ""
    if not text:
        return {}
    if "<html" in text[:400].lower():
        if re.search(r"just a moment|cloudflare|cf-chl", text[:4000], re.I):
            raise ScrapeError("the site is asking for a Cloudflare browser check; open its home page in the built-in "
                              "browser, complete the check, then try again")
        m = re.search(r"\{.*\}", text, re.S)
        text = m.group(0) if m else text
    try:
        data = json.loads(text)
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _play_session(url):
    """AnimePahe's /play/{anime_session}/... token, or the last path piece."""
    path = [p for p in urllib.parse.urlsplit(url).path.strip("/").split("/") if p]
    if len(path) >= 2 and path[0] == "play":
        return path[1]
    return path[-1] if path else ""


def json_api_search(site, names, renderer=None):
    """AnimePahe-style search: session IDs and titles from the site's JSON API."""
    found, seen, errors = [], set(), []
    origin = _site_origin(site)
    for name in names[:3]:
        url = search_url(site, name)
        try:
            data = _json_payload(url, origin, renderer)
        except ScrapeError as e:
            errors.append(str(e))
            continue
        for d in data.get("data") or data.get("results") or []:
            if not isinstance(d, dict):
                continue
            ident = str(d.get("session") or d.get("id") or "")
            title = str(d.get("title") or d.get("name") or "")
            if ident and title and ident not in seen:
                seen.add(ident)
                year = str(d.get("year") or "")[:4]
                found.append({"url": f"{origin}/play/{ident}", "name": title, "id": ident, "year": year,
                              "names": [title] + ([f"{title} {year}"] if year.isdigit() else [])})
    if not found and errors:
        raise ScrapeError(f"{site['name']}: {errors[0]}")
    return found


def json_api_episodes(site, identifier, renderer=None):
    """Episode play pages from a release manifest (paginated)."""
    origin = _site_origin(site)
    ident = urllib.parse.quote(str(identifier), safe="")
    out, page_n = [], 1
    while page_n <= 30:
        url = f"{origin}/api?m=release&id={ident}&sort=episode_asc&page={page_n}"
        try:
            data = _json_payload(url, origin, renderer)
        except ScrapeError:
            break
        rows = data.get("data") or data.get("episodes") or []
        if not rows:
            break
        for ep in rows:
            if not isinstance(ep, dict):
                continue
            try:
                ep_num = int(float(ep.get("episode") or ep.get("number") or 0))
            except (TypeError, ValueError):
                ep_num = 0
            session = str(ep.get("session") or "")
            play = (f"{origin}/play/{identifier}/{session}" if session
                    else str(ep.get("url") or ep.get("link") or ""))
            if ep_num > 0 and play:
                out.append({"name": f"Episode {ep_num}", "url": play, "season": None, "episodes": [ep_num]})
        try:
            last = int(data.get("last_page") or 1)
        except (TypeError, ValueError):
            last = page_n
        if page_n >= last:
            break
        page_n += 1
    return out


def archive_versions(files):
    """One episode's (or a film's) copies as qualities, best first: [{"label", "height", "url"}]."""
    ranked = sorted(files, key=lambda f: (-f["height"], -int(f["original"]), -f["size"]))
    out, seen = [], set()
    for f in ranked:
        label = f"{f['height']}p" if f["height"] else (f["format"] or Path(f["name"]).suffix.lstrip(".").upper() or "Video")
        if label in seen:
            continue                       # one copy of each quality (the best one of it)
        seen.add(label)
        out.append({"label": label, "height": f["height"], "url": f["url"]})
    return out[:8]


def archive_episodes(files):
    """{(season or None, episode): [its files]} for an item that's a series."""
    eps = {}
    for f in files:
        for e in f["episodes"][:1]:
            eps.setdefault((f["season"], e), []).append(f)
    return eps


# ---- putting it together

class Scraper:
    """Finds and remembers where each title's episodes are on your sites."""

    def __init__(self, data_dir):
        self.path = Path(data_dir) / "scraped.json"
        self.lock = threading.Lock()
        self.memory = read_json(self.path, {})
        if not isinstance(self.memory, dict):
            self.memory = {}
        # Set by the app: a page read after its JavaScript has run ((html, address) or None),
        # and a video caught from a page's player ({"url", "headers"} or None).
        self.render = None
        self.catch = None
        self.servers = None              # (the servers a page's player lists: webtools.list_servers)
        self.can_render = lambda: True
        self.can_catch = lambda: True
        self.ytdlp = ytdlp_video       # (a stand-in in tests)
        self._here = threading.local()
        self._chosen = {}              # (title, site) -> how many times you chose its page there
        self.log = []                  # what the last search did, step by step (the site's Test)

    # Each search's own steps (several sites are searched at once).
    @property
    def log(self):
        if not hasattr(self._here, "log"):
            self._here.log = []
        return self._here.log

    @log.setter
    def log(self, value):
        self._here.log = value

    def _renderer(self):
        if not (self.render and self.can_render()):
            return None
        render = self.render

        def safe(url, cards=False):
            from . import webtools
            if webtools.stopped():
                raise ScrapeError("called off")      # (what it was for is found already)
            got = _with_cards(render, url) if cards else render(url)
            if webtools.stopped():
                raise ScrapeError("called off")      # (while it waited its turn: not a page without scripts)
            return got if got and isinstance(got[0], str) else None      # (a page that came back empty: not read)
        return safe

    def _catcher(self):
        return self.catch if self.catch and self.can_catch() else None

    def _note(self, text):
        self.log.append(text)
        from . import webtools
        if not getattr(webtools._here, "background", False):
            self.last_note = (time.time(), text)     # (what the search you're waiting for is doing: "Finding...")

    def _read(self, url, enough, referer="", got=None):
        """A page as (text, address): read as it is (`got`: read already), and when that isn't
        `enough` (nothing found that's needed), after its JavaScript has run. Raises ScrapeError
        only when the site shows a Cloudflare check instead of the page."""
        if got is not None:
            text, final = got
        else:
            try:
                text, final = fetch(url, referer=referer)
            except ScrapeError as e:
                text, final = "", url
                self._note(f"Couldn't read {url} ({e})")
        if enough(parse(text, final)) or not self._renderer():
            return text, final
        self._note(f"Nothing usable in {final} as it is - reading it after its scripts have run")
        got = self._renderer()(url)
        if got and (_browser_error(got[1]) or (len(got[0]) < 3000 and not enough(parse(got[0], got[1])))):
            # (the browser's own error page - the connection dropped - or a page still blank:
            # once more before giving up on it)
            again = self._renderer()(url)
            if again and not _browser_error(again[1]) and (_browser_error(got[1]) or enough(parse(again[0], again[1]))):
                got = again
        if got and _browser_error(got[1]) and text:
            # (the site answers - its page was read just now: it's the browser's connection, once more)
            time.sleep(1)
            got = self._renderer()(url) or got
        self._here.unopened = not got or _browser_error(got[1])
        if got and _browser_error(got[1]):
            self._note(f"The hidden browser couldn't open {url}")
            return text, final
        if got:
            if cloudflare_check(got[0]):
                raise ScrapeError("the site shows a Cloudflare check (\"Verify you are human\") instead of this page: "
                                  "open it in the built-in browser, pass the check yourself, then try again", page=url)
            return got[0], got[1]
        self._note("The page couldn't be opened in the hidden browser")
        return text, final

    def prefer_stream(self, site, label, kind):
        """The server that plays on a site (after another didn't): tried first from now on."""
        prefs = self.memory.setdefault("_sites", {}).setdefault(site["url"], {})
        prefs["label"], prefs["kind"] = label, kind or prefs.get("kind") or "sub"
        self._save()

    def _save(self):
        with self.lock:
            write_json(self.path, self.memory, compact=True)

    def remembered(self, item_id, site):
        """What was found for a title on a site. Nothing once the site's link has
        changed in Settings (it's then another site, even with the same name)."""
        mine = self.memory.get(item_id) or {}
        mem = mine.get(site["id"])
        if mem and mem.get("link") != site["url"]:
            return None
        if mem is None:
            # Added again (a new id, the same address): what was linked before still holds.
            old = next((k for k, v in mine.items() if isinstance(v, dict) and v.get("link") == site["url"]), None)
            if old:
                mem = mine[site["id"]] = mine.pop(old)
        return mem

    def unlink(self, item_id, site):
        """Forget what was found for a title on one site (a wrong match): it's searched again."""
        self._begin(item_id, site, choose=True)
        if (self.memory.get(item_id) or {}).pop(site["id"], None) is not None:
            self._save()

    def forget(self, item_id):
        if self.memory.pop(item_id, None) is not None:
            self._save()

    def search(self, site, item, season=None):
        """The site's results for a title, scored: [{"url", "name", "score"}]."""
        wanted = wanted_of(item, season)
        if site.get("kind") == "archive":
            ranked = best_entry(archive_search(wanted["names"]), wanted)
            self._note(f"Searched the Internet Archive for {', '.join(wanted['names'][:3])}: {len(ranked)} results"
                       + (" - best: " + "; ".join(f"{c['name']} ({c['score']}%)" for c in ranked[:3]) if ranked else ""))
            return ranked
        if site.get("kind") == "json_api":
            ranked = best_entry(json_api_search(site, wanted["names"], renderer=self._renderer()), wanted)
            self._note(f"Searched {site['name']} (JSON API) for {', '.join(wanted['names'][:3])}: {len(ranked)} results"
                       + (" - best: " + "; ".join(f"{c['name']} ({c['score']}%)" for c in ranked[:3]) if ranked else ""))
            return ranked
        queries = name_variants(wanted["names"])
        if wanted["season"] > 1 and item.get("source") == "tmdb":
            queries.insert(1, f"{wanted['names'][0]} season {wanted['season']}")

        errors = []
        clear = threading.Event()

        def one(q):
            url = search_url(site, q)
            if TYPED in url:
                # (a search only its page's scripts run, its results shown on the page)
                home, _, typed = url.partition(TYPED)
                from . import webtools
                got = webtools.type_search(home, urllib.parse.unquote_plus(typed)) if self._renderer() else None
                if not got:
                    errors.append("its search box couldn't be used")
                    return []
                return candidates(parse(got[0], got[1]), got[1])
            try:
                text, final = fetch(url)
            except ScrapeError as e:
                errors.append(str(e))
                text, final = "", url
            found = candidates(parse(text, final), final)
            weak = not found or max(score(n, wanted) for c in found for n in c["names"]) < 50
            if weak and self._renderer() and not clear.is_set():
                # Results the site only shows with JavaScript (the page as it is may hold
                # nothing but its menus: "Trending", "Schedule"...).
                got = self._renderer()(url, cards=True)
                shown = candidates(parse(got[0], got[1]), got[1]) if got and not _browser_error(got[1]) else []
                bare = len(shown) <= 3 and q == queries[0] and max(
                    [score(n, wanted) for c in shown for n in c["names"]] or [0]) < 50
                if (not shown or bare) and not clear.is_set():
                    # (a hidden browser just started, a page that answered with its error page, or one
                    # with next to nothing on it yet: its results are often there the second time)
                    got = self._renderer()(url, cards=True)
                    shown = candidates(parse(got[0], got[1]), got[1]) if got and not _browser_error(got[1]) else []
                if got:
                    if shown:
                        known = {c["url"] for c in shown}
                        found = shown + [c for c in found if c["url"] not in known]
                        if errors:
                            errors.pop()
            return found

        from . import webtools
        found, seen, asked = [], set(), []
        pool = ThreadPoolExecutor(2)
        try:
            for at in range(0, len(queries), 2):
                batch = queries[at:at + 2]
                asked += batch
                going = [pool.submit(webtools.carried(one, clear), q) for q in batch]
                for job in concurrent.futures.as_completed(going):
                    for r in job.result():
                        if r["url"] not in seen:
                            seen.add(r["url"])
                            found.append(r)
                    ranked = best_entry(found, wanted)
                    if ranked and ranked[0]["score"] >= 85:
                        clear.set()             # (a clear match: the other names aren't needed, nor waited for)
                        break
                if clear.is_set():
                    break
        finally:
            pool.shutdown(wait=False, cancel_futures=True)
        if not found and errors and len(errors) == len(asked):
            raise ScrapeError(f"{site['name']}: {errors[0]}")
        ranked = best_entry(found, wanted)
        kind, tid = tmdb_id(item)
        if tid:
            same = re.compile(r"(?<![0-9])/" + tid + r"(?![0-9])")
            hits = [dict(c, score=100) for c in ranked if same.search(urllib.parse.urlsplit(c["url"]).path)
                    and not re.search(r"/(movie|film)s?/" if kind == "tv" else r"/(tv|series|show)s?/", c["url"], re.I)]
            if hits:
                ranked = hits + [c for c in ranked if c["url"] not in {h["url"] for h in hits}]
        self._note(f"Searched {site['name']} for {', '.join(asked)}: {len(ranked)} results"
                   + (" - best: " + "; ".join(f"{c['name']} ({c['score']}%)" for c in ranked[:3]) if ranked else ""))
        return ranked

    def _entry(self, site, item, season, pin=""):
        """(entry url, entry name, other results) for a title, remembered."""
        mem = self.remembered(item["id"], site) or {}
        key = str(season or "")
        entries = mem.get("entries") or {}
        if pin:
            got = {"url": pin, "name": (next((c["name"] for c in mem.get("others") or [] if c["url"] == pin), pin)),
                   "at": time.time(), "pinned": True}
            if _play_session(pin):
                got["id"] = _play_session(pin)
            entries[key] = got
            self._remember(item["id"], site, entries=entries, episodes={}, videos={}, patterns={})
            return got, mem.get("others") or []
        got = entries.get(key)
        if got and (got.get("pinned") or got.get("confirmed") or time.time() - got.get("at", 0) < ENTRY_DAYS * 86400):
            others = mem.get("others") or []
            twins = [c for c in others if c["url"] != got["url"] and c.get("score", 0) >= got.get("score", 0) - 3
                     and _same_but_year(c["name"], got["name"])]
            if twins and not got.get("pinned") and not got.get("alike") and item.get("format") == "series":
                # (chosen before results named alike were told apart by their episodes: once more)
                pick = (self._by_year([got, *twins], dict(item, year=wanted_of(item, season)["year"]))
                        or self._by_episodes([got, *twins], item, season) or got)
                if pick["url"] != got["url"]:
                    got = {"url": pick["url"], "name": pick["name"], "score": pick.get("score", 0), "at": time.time()}
                    entries[key] = dict(got, alike=True)
                    self._remember(item["id"], site, entries=entries, episodes={}, eplists={}, videos={})
                    return entries[key], others
                entries[key] = dict(got, alike=True)
                self._remember(item["id"], site, entries=entries)
            return entries[key], others
        kind, tid = tmdb_id(item)
        prefs = self.memory.setdefault("_sites", {}).setdefault(site["url"], {})
        known = (prefs.get("by_tmdb") or {}).get(kind or "") if tid else ""
        if known:
            # This site's addresses are TMDB's ids (learned from a title found before): no search.
            url = known.replace("{id}", tid)
            if _exists(url):
                got = {"url": url, "name": item["title"], "score": 90, "at": time.time()}
                self._note(f"Opened {url} (this site's address for the title's TMDB id)")
                entries[key] = got
                self._remember(item["id"], site, entries=entries, episodes={})
                return got, mem.get("others") or []
        ranked = self.search(site, item, season)
        if tid and (not ranked or ranked[0]["score"] < 60):
            # A site whose search isn't links (ShuttleTV): its usual address for TMDB's id -
            # when its page is about this title (on another site, that address is another show).
            origin = "{0.scheme}://{0.netloc}".format(urllib.parse.urlsplit(site["url"]))
            guess = f"{origin}/watch/{tid}"
            fit = self._page_fits(guess, wanted_of(item, season))
            if fit is not False:
                ranked = [{"url": guess, "name": item["title"], "score": 60, "names": [item["title"]]}] + ranked
                self._note(f"Nothing clear in the search: trying {guess} (the title's TMDB id)")
            else:
                self._note(f"Nothing clear in the search ({guess} is another title's page)")
        others = [{"url": c["url"], "name": c["name"], "score": c["score"], **({"year": c["year"]} if c.get("year") else {})}
                  for c in ranked[:8]]
        by_id = bool(ranked and tid and _has_id(ranked[0]["url"], tid))
        if ranked and 40 <= ranked[0]["score"] < MATCH_TO_PLAY and not by_id:
            # Only a little like it (another name for it - or another show): you pick, the closest
            # first, rather than it playing; what you pick is remembered.
            self._remember(item["id"], site, others=others)
            raise ScrapeError(f"is one of these on {site['name']} {item['title']}?", choices=others)
        if not ranked or ranked[0]["score"] < 40:
            self._remember(item["id"], site, others=others)
            raise ScrapeError(f"{site['name']} has nothing that looks like {item['title']}"
                              + (f" (closest: {ranked[0]['name']})" if ranked else ""), choices=others,
                              missing="title" if ranked else "")
        ranked, by_id = self._by_ids(item, ranked, by_id)
        if not ranked:
            self._remember(item["id"], site, others=others)
            raise ScrapeError(f"{site['name']} has nothing that's {item['title']} (its pages are other titles')", choices=others, missing="title")
        if ranked[0]["score"] < MATCH_TO_PLAY and not by_id:
            self._remember(item["id"], site, others=others)
            raise ScrapeError(f"is one of these on {site['name']} {item['title']}?", choices=others)
        best = ranked[0]
        near = 6 if best["score"] >= 80 else 10
        rival = next((c for c in ranked[1:5] if c["score"] >= best["score"] - near and not _alike(c, best)
                      and library.norm(c["name"]) != library.norm(best["name"])), None)
        if rival and best["score"] < 90 and not by_id:
            # Too close to call: you pick (and it's remembered).
            self._remember(item["id"], site, others=others)
            raise ScrapeError(f"which of these on {site['name']} is {item['title']}?", choices=others)
        twins = [c for c in ranked[1:4] if c["score"] >= best["score"] - 3 and _alike(c, best)]
        if twins and not by_id:
            alike = [best, *twins]
            year = wanted_of(item, season)["year"]
            if year:
                self._page_years(alike)
            pick = self._by_year(alike, dict(item, year=year))      # (no year known for the season: none guessed)
            if not pick and item.get("format") == "series":
                pick = self._by_episodes(alike, item, season)
            if not pick:
                # (named the same - a remake, a show's two seasons - and nothing tells them apart)
                self._remember(item["id"], site, others=others)
                first = [c for c in others if any(c["url"] == a["url"] for a in alike)]
                raise ScrapeError(f"{site['name']} has more than one {best['name']}: which is it?",
                                  choices=first + [c for c in others if c not in first])
            best = pick
        got = {"url": best["url"], "name": best["name"], "score": best["score"], "at": time.time(), "alike": True}
        if best.get("id"):
            got["id"] = best["id"]
        self._note(f"Opened {best['name']} ({best['score']}% match): {best['url']}")
        if tid and _has_id(best["url"], tid) and best["score"] >= 75:
            # (its addresses carry TMDB's ids: the next title goes straight there)
            prefs.setdefault("by_tmdb", {})[kind] = re.sub(r"(?<![0-9])" + tid + r"(?![0-9])", "{id}", best["url"], count=1)
        entries[key] = got
        self._remember(item["id"], site, entries=entries, others=others, episodes={})
        return got, others

    def _page_years(self, results):
        """The year each result's page says, for those that don't say it beside them or in their name."""
        todo = [c for c in results if not c.get("year") and not re.search(r"\b(19[2-9]\d|20[0-4]\d)\b", c["name"])]
        if not todo:
            return
        from . import webtools

        def year(c):
            try:
                return page_year(self._episodes_once(c["url"])[3])
            except ScrapeError:
                return None
        with concurrent.futures.ThreadPoolExecutor(min(3, len(todo))) as pool:
            for c, y in zip(todo, pool.map(webtools.carried(year), todo)):
                if y:
                    c["year"] = y

    def _by_ids(self, item, ranked, by_id):
        """Results whose pages say which title they are - MyAnimeList's number (Miruro, and the
        many sites that link it) - when the title is from MyAnimeList and the best isn't clear
        (not 90%+, or another as good): the one that is it chosen, those that are another title
        left out. Each page read also says its year, for results that don't. (ranked, by_id)"""
        mal = str(item.get("source_id") or "") if item.get("source") == "mal" else ""
        if by_id or not ranked or not mal.isdigit():
            return ranked, by_id
        best = ranked[0]["score"]
        close = [c for c in ranked[:5] if c["score"] >= max(40, best - 25)]
        if best >= 90 and len([c for c in close if c["score"] >= best - 12]) < 2:
            return ranked, by_id

        def facts(c):
            try:
                _, _, _, text = self._episodes_once(c["url"])
            except ScrapeError:
                return None
            return page_ids(text), page_year(text)
        from . import webtools
        with concurrent.futures.ThreadPoolExecutor(min(3, len(close))) as pool:
            read = dict(zip((c["url"] for c in close), pool.map(webtools.carried(facts), close)))
        same, other = [], set()
        for c in close:
            got = read.get(c["url"])
            if not got:
                continue
            ids, year = got
            if year and not c.get("year"):
                c["year"] = year
            if mal in ids["mal"] and len(ids["mal"]) <= 2:
                same.append(c)
            elif len(ids["mal"]) == 1:
                other.add(c["url"])                  # (its page is another title's)
        if len(same) == 1:
            pick = dict(same[0], score=max(same[0]["score"], 95))
            self._note(f"{pick['name']}'s page names the title's MyAnimeList number ({mal}): it's that one")
            return [pick] + [c for c in ranked if c["url"] != pick["url"] and c["url"] not in other], True
        if other:
            self._note("Left out (their pages name other titles' MyAnimeList numbers): "
                       + ", ".join(c["name"] for c in ranked if c["url"] in other))
        return [c for c in ranked if c["url"] not in other], by_id

    def _by_episodes(self, alike, item, season=None):
        """Of results named alike (a show's first season and its second, a remake), the one whose
        episode list fits the season's number of episodes (the title's, for one from
        MyAnimeList); None when that doesn't tell them apart."""
        if item.get("source") == "tmdb" and season:
            total = next((s.get("episodes") or 0 for s in item.get("seasons") or [] if s.get("number") == season), 0)
        else:
            total = sum(s.get("episodes") or 0 for s in item.get("seasons") or []) or int(item.get("episodes") or 0)
        counts = []
        for c in alike:
            try:
                eps = self._episodes_once(c["url"])[0] if total else {}
            except ScrapeError:
                eps = {}
            counts.append(len({n for _, n in eps}))
        if not total or not any(counts):
            return None
        off = [abs(n - total) if n else 10 ** 6 for n in counts]
        pick = min(range(len(alike)), key=lambda i: (off[i], i))
        self._note("Results named alike: " + ", ".join(f"{c['name']} ({n} episodes)" for c, n in zip(alike, counts))
                   + f" - {alike[pick]['name']} fits the season's {total}")
        if sum(1 for o in off if o == off[pick]) > 1:
            return None                     # (as near as each other - both 13, or 12 and 16 for 14: you're asked)
        return alike[pick]

    @staticmethod
    def _by_year(alike, item):
        """Of results named alike, the one of the title's year (a remake's, the original's, a show's
        second season - `item` carrying the season's year): the only one whose year - said by the
        site, in its name or on its page - isn't another; None when unclear."""
        want = item.get("year")
        if not want:
            return None
        # (a year that's part of the title's name says nothing about when this one came out)
        own = _own_years([n for n in [item.get("title"), item.get("original_title"), *(item.get("aliases") or [])] if n], want)
        in_name = lambda c: [y for y in re.findall(r"\b(19[2-9]\d|20[0-4]\d)\b", c["name"]) if y not in own]  # noqa: E731

        def fits(c):
            """True / False for a result that says its year, None for one that doesn't. A year in
            its name sets it apart from one named alike ("X (2026)": exactly that year); a year
            the site shows beside it may be a year out."""
            named = in_name(c)
            if named:
                return int(named[0]) == int(want)
            return abs(int(c["year"]) - int(want)) <= 1 if str(c.get("year") or "").isdigit() else None
        # (only one not of another year: "X (2026)" isn't the 2026 one when "X" doesn't say its year)
        left = [c for c in alike if fits(c) is not False]
        if len(left) == 1:
            return left[0]

        def year_of(c):
            named = in_name(c)
            got = named[0] if named else str(c.get("year") or "")
            return int(got) if got.isdigit() else None
        # (each says its year - beside it, in its name or on its page: a show's seasons a year apart,
        # "13 Episodes 2025" and "(2026)" - the one nearest the year wanted, when only one is)
        years = [year_of(c) for c in left]
        if left and None not in years:
            off = [abs(y - int(want)) for y in years]
            if off.count(min(off)) == 1 and min(off) <= 1:
                return left[off.index(min(off))]
        return None

    @staticmethod
    def _page_fits(url, wanted):
        """Whether a page's own title is about what's wanted: True, False, or None (it doesn't say)."""
        try:
            text, _ = fetch(url, limit=200_000, timeout=8)
        except ScrapeError as e:
            return False if re.search(r"\b(404|410)\b", str(e)) else None     # (no such page: not it)
        names = re.findall(r"<title[^>]*>([^<]{2,200})</title>|<meta[^>]+property=[\"']og:title[\"'][^>]+content=[\"']([^\"']{2,200})", text, re.I)
        names = [html.unescape(a or b) for a, b in names if (a or b).strip()]
        names = [re.split(r"\s+[|–-]\s+(?:watch|stream|free|online)?", n, flags=re.I)[0] for n in names]
        # (a title that's only the site's own name says nothing about which show it is)
        site = re.sub(r"[^a-z0-9]", "", urllib.parse.urlsplit(url).netloc.lower().removeprefix("www.").split(".")[0])
        names = [n for n in names if re.sub(r"[^a-z0-9]", "", n.lower()) not in ("", site)
                 and not re.fullmatch(r"(?:watch|home|loading|404|not found|error)[\s.!]*", n.strip(), re.I)]
        if not names:
            return None
        return max(score(n, wanted) for n in names) >= 40

    def _begin(self, item_id, site, choose=False):
        """A look-up of a title on a site starts here (what it writes down counts only as long as you
        haven't chosen otherwise meanwhile: _remember). `choose`: it's you choosing, now."""
        key = (item_id, site["id"])
        with self.lock:
            if choose:
                self._chosen[key] = self._chosen.get(key, 0) + 1
            mine = self._here.__dict__.setdefault("begun", {})
            mine[key] = self._chosen.get(key, 0)

    def _remember(self, item_id, site, **patch):
        from . import webtools
        if webtools.stopped():
            return                           # (another site had it first: what's half read here isn't kept)
        begun = self._here.__dict__.get("begun") or {}
        key = (item_id, site["id"])
        if key in begun and begun[key] != self._chosen.get(key, 0):
            return                           # (you chose the title on that site while this was looking)
        with self.lock:
            sites = self.memory.setdefault(item_id, {})
            mem = sites.get(site["id"])
            if not mem or mem.get("link") != site["url"]:
                mem = sites[site["id"]] = {"link": site["url"]}      # a new link: start afresh
            mem.update(patch, name=site["name"])
        self._save()

    def _episodes_once(self, url):
        """_episodes, read once a few minutes (a result's page looked at for its MyAnimeList number,
        its year and its episodes in one search)."""
        memo = self.__dict__.setdefault("_page_memo", {})
        got = memo.get(url)
        if got and time.time() - got[0] < 300:
            return got[1]
        out = self._episodes(url)
        if getattr(self._here, "unopened", False) and not out[0]:
            return out                       # (not opened just now: no saying it has none)
        for old in [k for k, v in list(memo.items()) if time.time() - v[0] > 300]:
            memo.pop(old, None)
        memo[url] = (time.time(), out)
        return out

    def _episodes(self, entry_url, fresh=False):
        """{(season, episode): url} on a title's page (following its Watch link if needed)."""
        # AnikotoTV - and the many sites built like it (anichi, animesogo, hianimez...) - loads its
        # complete episode catalog asynchronously. The initial watch page otherwise contains only a
        # handful of current server/mirror controls, which looks like a six-episode series.
        def anikoto_id(page_text):
            return (re.search(r"\bdata-anime-id=[\"'](\d+)[\"']", page_text, re.I)
                    or re.search(r"\bid=[\"'](?:watch-main|wrapper|main-wrapper)[\"'][^>]*\bdata-id=[\"'](\d+)[\"']", page_text, re.I))
        self._here.unopened = False
        try:
            raw = fetch(entry_url)
        except ScrapeError as e:
            raw = ("", entry_url)
            self._note(f"Couldn't read {entry_url} ({e})")
        if anikoto_id(raw[0]):
            text, final = raw                    # (its catalog comes from one quick request: no hidden browser)
        else:
            text, final = self._read(entry_url, lambda p: bool(episode_links(p) or watch_links(p, entry_url)), got=raw)
        page = parse(text, final)
        eps = episode_links(page)
        show = anikoto_id(text)
        if not show and len(eps) < 12:
            # (a page without the id - hianimez's title page: its watch page, named like it, has it)
            slug = re.sub(r"/ep-[^/]*$", "", urllib.parse.urlsplit(final).path.rstrip("/")).split("/")[-1]
            watch = next((x["href"] for x in page.links if re.search(r"/watch/" + re.escape(slug) + r"(?:/|$)", x["href"])), "")
            if watch and watch != final:
                try:
                    show = anikoto_id(fetch(watch, referer=final)[0])
                except ScrapeError:
                    show = None
        if show:
            base = final
            if "/watch/" not in urllib.parse.urlsplit(final).path:
                # (the title's page: its own watch page - the one named like it)
                slug = urllib.parse.urlsplit(final).path.rstrip("/").split("/")[-1]
                base = next((x["href"] for x in page.links
                             if re.search(r"/watch/" + re.escape(slug) + r"(?:/|$)", x["href"])), "")
            parts = urllib.parse.urlsplit(final)
            try:
                rows = _anikoto_listing(f"{parts.scheme}://{parts.netloc}", show.group(1), base) if base else {}
                catalog = _anikoto_episode_links(base, str(rows.get("result") or rows.get("html") or "")) if isinstance(rows, dict) else {}
                if len(catalog) > len(eps):
                    eps = catalog
                    self._note(f"Read the site's complete episode index (built like AnikotoTV's): {len(eps)} episode links")
            except (ScrapeError, ValueError):
                pass
        if not eps:
            own_words = {t for t in _own_tokens(entry_url) if t.isalpha()}
            for link in watch_links(page, final):
                if _names_another(link, own_words) or _another_of_it(link, entry_url) or link.split("#")[0] == final.split("#")[0]:
                    continue                         # (another title's "Watch" - a recommendation, a sequel - or itself)
                t2, f2 = self._read(link, lambda p: bool(episode_links(p)), referer=final)
                eps = episode_links(parse(t2, f2))
                if eps:
                    self._note(f"Followed its link {link}")
                    break
        if len(eps) == 1:
            # One episode link on a title's page is often only its "Watch now" (episode 1): the
            # list is on the episode's page (AnimeX, anv.to).
            only = next(iter(eps.values()))
            if _another_of_it(only, entry_url):
                eps = {}                         # (another title's - its sequel's, spin-off's - not an episode of this one)
        if len(eps) == 1:
            only = next(iter(eps.values()))
            try:
                t2, f2 = self._read(only, lambda p: len(episode_links(p)) > 1, referer=final)
                more = episode_links(parse(t2, f2))
                if len(more) > 1:
                    self._note(f"Its one episode link's page lists {len(more)}: {only}")
                    eps = more
            except ScrapeError:
                pass
        self._note(f"{final}: {len(eps)} episode link{'s' if len(eps) != 1 else ''}")
        return eps, final, page, text

    def _episode_index(self, site, item, entry, tv_season, fresh=False):
        """A title's episodes on a site, read once and kept a while (so linking every
        episode reads the title's page once): {"eps": {(season, n): url}, "final", "itself"}
        where "itself" says the title's page plays its episodes itself (?ep=)."""
        mem = self.remembered(item["id"], site) or {}
        lists = dict(mem.get("eplists") or {})
        k = str(tv_season or "")
        got = lists.get(k)
        if got and got.get("entry") == entry["url"] and not fresh and time.time() - got.get("at", 0) < EPISODES_FOR:
            eps = {}
            for key, url in (got.get("eps") or {}).items():
                a, _, b = key.partition(":")
                eps[(int(a) if a else None, int(b))] = url
            return {"eps": eps, "final": got.get("final") or entry["url"], "itself": got.get("itself"), "cached": True}
        eps, final, page, text = self._episodes(entry["url"])
        if not eps and len((text or "").strip()) < 200:
            self._here.unsure = True         # (it didn't answer just now: a guess may play, but isn't kept)
            return {"eps": {}, "final": final, "itself": False, "cached": False}
        if eps and len(eps) < 5 and min(n for _, n in eps) > 3:
            eps = {}            # a few numbered links (related films, "Movie 2"...) aren't an episode list
        itself = not eps and bool(re.search(r"(?:^|&)ep=", urllib.parse.urlsplit(final).query)
                                  or re.search(r"\bepisodes?\b", text[:400000], re.I) or videos_in(page, text))
        if not eps and getattr(self._here, "unopened", False):
            self._here.unsure = True         # (nor when the browser couldn't open it: read again the next time)
            return {"eps": {}, "final": final, "itself": itself, "cached": False}
        lists[k] = {"at": time.time(), "entry": entry["url"], "final": final, "itself": itself,
                    "eps": {f"{'' if a is None else a}:{b}": url for (a, b), url in eps.items()}}
        self._remember(item["id"], site, eplists=lists)
        return {"eps": eps, "final": final, "itself": itself, "cached": False}

    def episode_page(self, site, item, season, episode, pin=""):
        """(page url of the episode or film, entry, others)."""
        movie = item.get("format") == "movie" or library.item_kind(item) == "movie"
        tv_season = season if item.get("source") == "tmdb" and item.get("format") == "series" else None
        self._begin(item["id"], site, choose=bool(pin))
        self._here.unsure = False
        entry, others = self._entry(site, item, tv_season, pin)
        if movie:
            return self._movie_page(site, item, entry), entry, others
        mem = self.remembered(item["id"], site) or {}
        cached = (mem.get("episodes") or {})
        key = f"{tv_season or ''}:{season}:{episode}"
        if key in cached:
            return cached[key], entry, others
        absolute = None
        if item.get("seasons") and season and season > 1:
            absolute = sum(s.get("episodes") or 0 for s in item["seasons"] if 0 < s["number"] < season) + episode
        url, eps, final = self._episode_on(site, item, entry, tv_season, season, episode, absolute)
        from . import webtools
        # (another result tried for a missing episode only for what you asked for: the background's
        # look-ahead - an episode not out yet - never moves the title to its dub's or sequel's page)
        if not url and not entry.get("pinned") and not entry.get("confirmed") and not getattr(webtools._here, "background", False):
            # (a result as good as it - the same name, another season or year - may be the one with it)
            floor = max(MATCH_TO_PLAY, (entry.get("score") or 0) - 8)
            for alt in others:
                if alt["url"] == entry["url"] or (alt.get("score") or 0) < floor:
                    continue
                self._note(f"{entry['name']} has no episode {episode}: trying {alt['name']} ({alt['score']}% match)")
                try:
                    got = self._episode_on(site, item, alt, tv_season, season, episode, absolute, fallback=False)
                except ScrapeError:
                    continue
                if got[0]:
                    url, eps, final = got
                    entry = {"url": alt["url"], "name": alt["name"], "score": alt["score"], "at": time.time()}
                    entries = dict(mem.get("entries") or {})
                    entries[str(tv_season or "")] = entry
                    self._remember(item["id"], site, entries=entries, episodes={})
                    cached = {}
                    break
        if not url:
            raise ScrapeError(f"episode {episode} wasn't found on {site['name']}'s page for {entry['name']}"
                              + (f" (it lists {len(eps)} episodes)" if eps else ""), page=final, missing="episode" if eps else "")
        if not getattr(self._here, "unsure", False):
            # (added to what's there now: another episode's may have been found meanwhile)
            now = dict((self.remembered(item["id"], site) or {}).get("episodes") or {}) if cached else {}
            self._remember(item["id"], site, episodes=dict(now, **{key: url}))
        return url, entry, others

    def _episode_on(self, site, item, entry, tv_season, season, episode, absolute, fallback=True):
        """(the episode's page on a title's page or None, its episodes, the page's address).
        `fallback` False: only an episode it lists (not one guessed from its address)."""
        want_season = season if tv_season else None
        url = None
        # A site whose title pages show no episodes - its watch pages go by TMDB's id (Atlantic's
        # /watch/1396/1/3) - known from a title before: straight there, the page not read for them.
        kind = tmdb_id(item)[0]
        by_id = ((self.memory.get("_sites") or {}).get(site["url"]) or {}).get("watch_by_id") or {}
        if fallback and not entry.get("pinned") and kind in by_id and (tv_season is not None or episode == 1):
            watch = _tmdb_watch(entry["url"], item, season, episode, shape=by_id[kind])
            if watch:
                self._note(f"The site's episodes go by TMDB's id: {watch}")
                return watch, [], entry["url"]
        for fresh in (False, True):
            idx = self._episode_index(site, item, entry, tv_season, fresh=fresh)
            eps, final = idx["eps"], idx["final"]
            # (the whole show's page - named as the show, no season, part or arc - whose list goes on past
            # this season's episodes: it counts on through the seasons, season 2's 3rd is its 64th)
            whole = not _season_of_text(entry.get("name") or "") and not re.search(
                r"\b(?:arc|part|cour|season|saga|chapter|final)\b", entry.get("name") or "", re.I)
            here = next((s.get("episodes") or 0 for s in item.get("seasons") or [] if s.get("number") == season), 0)
            # (only when it goes well past this season, and past the ones before it: a season's own page
            # with a special more is numbered from 1)
            top = max((n for _, n in eps), default=0)
            counts_on = bool(tv_season and season > 1 and absolute and whole and here and eps
                             and all(s is None for s, _ in eps) and top > here + max(2, here * 0.15)
                             and top > absolute - episode)
            if counts_on:
                url = eps.get((None, absolute))
            else:
                url = pick_episode(eps, want_season, episode, absolute) or pick_episode(eps, None, episode, absolute)
            if not url and eps:
                url = derive_episode(eps, absolute if counts_on else episode)      # a list that shows only some (1-50 of 500)
                if url and not _exists(url, final):
                    url = None
            if not url and eps and tv_season is not None:
                url = derive_episode(eps, episode, season)  # (another season, from the one shown)
                if url and not _exists(url, final):
                    url = None
            if not url and not eps:
                button = _episode_button(final, season if tv_season else None, episode)
                if button:
                    url = f"{final.split('#')[0]}{CLICK_MARK}{urllib.parse.quote(button)}"
                    self._note(f"The episodes are buttons on the page: pressing \"{button}\" there")
            pattern = ((self.remembered(item["id"], site) or {}).get("patterns") or {}).get(str(tv_season or ""))
            if not url and pattern and entry.get("pinned"):
                # (the address of an episode you found yourself, with this one's number)
                n = episode + int(pattern.get("offset") or 0)
                if n > 0:
                    url = pattern["url"].replace("{n}", str(n))
                    self._note(f"The way to its episodes you found: {url}")
            if not url and not eps and fallback and (episode == 1 or idx["itself"] or tv_season is not None):
                # The title's page plays its episodes itself, chosen by ?ep= (Miruro, ani.pm),
                # or by ?s= and ?e= (TV shows on a site keyed by TMDB's ids).
                # (?s= and ?e= only on a site whose addresses are TMDB's: a title of one season - an
                # anime site's "Season 2" - takes its own episode's number; Miruro ignores anything else
                # and plays the last one watched)
                tid = tmdb_id(item)[1]
                if tv_season is not None and tid and re.search(rf"(?<!\d){tid}(?!\d)", final):
                    url = _with_se(final, season, episode)
                else:
                    # (the whole show's page counts on)
                    n = absolute if tv_season is not None and absolute and whole and season > 1 else episode
                    url = _with_ep(final, n)
                watch = _tmdb_watch(entry["url"], item, season, episode)
                if watch:
                    url = watch          # (a title page by TMDB id: its watch page by the same id)
                    shape = _watch_shape(entry["url"], item, season, episode, watch)
                    if shape is not None and kind:
                        with self.lock:
                            prefs = self.memory.setdefault("_sites", {}).setdefault(site["url"], {})
                            prefs["watch_by_id"] = dict(prefs.get("watch_by_id") or {}, **{kind: shape})
                        self._save()
                self._note(f"No episode links on the page: trying {url}")
            if url or not idx.get("cached"):
                break                                   # (else read again: a new episode may be out)
        return url, eps, final

    def title_check(self, item, site, season=None, mark=True, asked=False):
        """The title a site's episodes come from, for you to check the first time it plays from
        there: {"url", "name", "year", "choices"}; None when you chose it or said it's right (or,
        with `mark`, were shown it already). `asked`: you asked for the choices (the wrong title)."""
        mem = self.remembered(item["id"], site) or {}
        key = str(season if item.get("source") == "tmdb" and item.get("format") == "series" else "")
        got = (mem.get("entries") or {}).get(key)
        if not got or (not asked and (got.get("pinned") or got.get("confirmed") or (mark and got.get("told")))):
            return None
        if mark:
            self._begin(item["id"], site)
            entries = dict(mem.get("entries") or {})
            entries[key] = dict(got, told=True)
            self._remember(item["id"], site, entries=entries)
        others = [c for c in mem.get("others") or [] if c.get("url")]
        if not any(c["url"] == got["url"] for c in others):
            others = [{"url": got["url"], "name": got.get("name") or got["url"], "score": got.get("score") or 0}] + others
        year = next((c.get("year") for c in others if c["url"] == got["url"] and c.get("year")), None)
        return {"url": got["url"], "name": got.get("name") or got["url"], "year": year, "choices": others[:8]}

    def confirm_entry(self, item, site, season=None):
        """You said the title found on a site is the right one: kept (like one you chose)."""
        self._begin(item["id"], site)
        mem = self.remembered(item["id"], site) or {}
        key = str(season if item.get("source") == "tmdb" and item.get("format") == "series" else "")
        entries = dict(mem.get("entries") or {})
        if key in entries:
            entries[key] = dict(entries[key], confirmed=True)
            self._remember(item["id"], site, entries=entries)

    def pin_entry(self, item, site, url):
        """The title on a site, chosen by you (its episodes are matched again)."""
        self._begin(item["id"], site, choose=True)
        mem = self.remembered(item["id"], site) or {}
        name = next((c["name"] for c in mem.get("others") or [] if c["url"] == url), url)
        entries = {k: dict(v, url=url, name=name, pinned=True, at=time.time()) for k, v in (mem.get("entries") or {}).items()}
        entries = entries or {"": {"url": url, "name": name, "pinned": True, "at": time.time()}}
        self._remember(item["id"], site, entries=entries, episodes={}, eplists={}, videos={}, patterns={})

    def learn_episode(self, item, site, season, episode, url):
        """An episode's page you found yourself (Find it myself): the title on the site from then
        on (its page lists the others), and its address the way to every other episode -
        "/ep-3", "?ep=3", "/3" with the episode's number, counted as the site counts them
        (one that numbers on through the seasons: 16 for the second season's third)."""
        self._begin(item["id"], site, choose=True)
        mem = self.remembered(item["id"], site) or {}
        tv_season = season if item.get("source") == "tmdb" and item.get("format") == "series" else None
        key = str(tv_season or "")
        name = next((c["name"] for c in mem.get("others") or [] if c["url"] == url), item["title"])
        entries = dict(mem.get("entries") or {})
        entries[key] = {"url": url, "name": name, "pinned": True, "at": time.time()}
        patterns = dict(mem.get("patterns") or {})
        absolute = (sum(s.get("episodes") or 0 for s in item.get("seasons") or [] if 0 < s["number"] < season) + episode
                    if tv_season and season > 1 else episode)
        n = episode_in(url)
        last = urllib.parse.urlsplit(url).path.rstrip("/").rsplit("/", 1)[-1]
        if not n and last.isdigit():
            n = int(last)                    # ("/anime/kzjpyxh5/3": the episode's number last)
        if n in (episode, absolute):         # (not an id that's there: "/tv/1399", "?ep=2142")
            patterns[key] = {"url": _numbered(url, n, "{n}"), "offset": n - episode}
            base = patterns[key]["url"].split("{n}")[0]
        else:
            patterns.pop(key, None)
            n, base = None, url
        # (the title's other episode pages kept - yours given before too - another title's not)
        episodes = {k: v for k, v in (mem.get("episodes") or {}).items() if v.startswith(base)}
        self._remember(item["id"], site, entries=entries, patterns=patterns, episodes=episodes, eplists={}, videos={})
        self._note(f"Kept {url} as {item['title']} on {site['name']}" + (f" (episode {episode} is its {n})" if n else ""))
        self.set_episode(item, site, season, episode, url)

    def set_episode(self, item, site, season, episode, url):
        """An episode's page, given by you."""
        self._begin(item["id"], site)
        mem = self.remembered(item["id"], site) or {}
        tv_season = season if item.get("source") == "tmdb" and item.get("format") == "series" else None
        cached = dict(mem.get("episodes") or {})
        cached[f"{tv_season or ''}:{season}:{episode}"] = url
        self._remember(item["id"], site, episodes=cached)

    def _movie_page(self, site, item, entry):
        """A film's page to play: the title's own "Watch" / "Play" page (or one with its TMDB
        id and /watch/ in it) when it has one, else the title's page."""
        mem = self.remembered(item["id"], site) or {}
        got = (mem.get("movie_page") or {})
        if got.get("entry") == entry["url"]:
            return got["url"]
        url = entry["url"]
        if "/watch" not in urllib.parse.urlsplit(url).path:
            _, tid = tmdb_id(item)
            try:
                text, final = self._read(url, lambda p: bool(watch_links(p, url)))
            except ScrapeError:
                text, final = "", url
            unread = len((text or "").strip()) < 200
            page = parse(text, final)
            mine = [x["href"] for x in page.links if _same_site(x["href"], final) and "/watch" in x["href"]
                    and (not tid or tid in x["href"]) and not _NOT_WATCH.search(x["text"] or "")]
            pick = (mine or watch_links(page, final) or [_tmdb_watch(url, item)])[0]
            if pick:
                self._note(f"The film's own watch page: {pick}")
                url = pick
            if unread:
                return url                       # (it didn't answer just now: looked at again next time)
        self._remember(item["id"], site, movie_page={"entry": entry["url"], "url": url})
        return url

    def unlink_episode(self, item_id, site, season, episode):
        """Forget one episode's page on a site (it's matched again the next time)."""
        mem = self.remembered(item_id, site)
        if not mem:
            return
        tail = f":{season}:{episode}"
        gone = [k for k in (mem.get("episodes") or {}) if k.endswith(tail)]
        pages = {mem["episodes"][k] for k in gone}
        for k in gone:
            del mem["episodes"][k]
        mem["videos"] = {k: v for k, v in (mem.get("videos") or {}).items() if k.split("|")[0] not in pages}
        self._save()

    def linked_episodes(self, item_id, site):
        """{"season:episode": page} matched on a site so far."""
        mem = self.remembered(item_id, site) or {}
        out = {}
        for k, url in (mem.get("episodes") or {}).items():
            parts = k.split(":")
            if len(parts) == 3:
                out[f"{parts[1]}:{parts[2]}"] = url
        return out

    def resolve(self, site, item, season=None, episode=None, pin="", stream="", quality="", skip=(),
                track="", fresh=False, remember=True, page=""):
        """Everything needed to play: {"url" (the video, or "" when only the page
        works), "page", "referer", "headers", "entry", "others", "site",
        "streams" (the episode's sub / dub / server choices), "stream" (the one
        playing), "qualities", "quality"}. The episode's streams are tried in
        order (the one you chose before first) until one gives a video; `skip`
        leaves out streams that didn't play. `track` ("sub" / "dub") finds that version
        without changing the one you chose; `fresh` doesn't reuse a video found a few
        minutes ago; `remember` False finds `stream` without making it the site's choice (checking
        each server). Raises ScrapeError."""
        self.log = []
        if site.get("kind") == "archive":
            return self._archive(site, item, season, episode, pin, quality)
        if page and site.get("kind") not in ("json_api", "archive"):
            # (the episode's page as given - a watch party host's - and remembered as this episode's)
            page_url, entry, others = page, {"url": pin or page, "name": item.get("title") or ""}, []
            if item.get("format") == "series" and episode:
                tv_season = season if item.get("source") == "tmdb" else None
                mem = self.remembered(item["id"], site) or {}
                cached = dict(mem.get("episodes") or {})
                if cached.get(f"{tv_season or ''}:{season}:{episode}") != page:
                    cached[f"{tv_season or ''}:{season}:{episode}"] = page
                    self._remember(item["id"], site, episodes=cached)
        elif site.get("kind") == "json_api":
            page_url, entry, others = self._json_api_episode(site, item, season, episode, pin)
        else:
            page_url, entry, others = self.episode_page(site, item, season, episode, pin)
        press = None
        page_key = page_url              # (an episode that's a button keeps its press: each its own video)
        if CLICK_MARK in page_url:
            page_url, _, press = page_url.partition(CLICK_MARK)
            press = urllib.parse.unquote(press)
        out = {"page": page_url, "entry": entry, "others": others, "site": site["name"], "url": "", "referer": "",
               "headers": {}, "subtitle": "", "subtitles": [], "streams": [], "stream": None, "qualities": [], "quality": ""}
        self._note(f"The episode's page: {page_url}")
        if site.get("open") == "browser":
            return out

        prefs = self.memory.setdefault("_sites", {}).setdefault(site["url"], {})
        asked = (stream.split(":", 2) + ["", ""])[:3] if stream else None     # [id, kind, label]
        if not remember:
            prefs = dict(prefs)
        if track:
            prefs = dict(prefs, kind=track, label="")
        elif stream:
            prefs["kind"], prefs["label"] = asked[1], asked[2]
        if quality:
            prefs["quality"] = quality
        mem = self.remembered(item["id"], site) or {}
        cache_key = f"{page_key}|{prefs.get('kind', '')}|{prefs.get('label', '')}"
        hit = (mem.get("videos") or {}).get(cache_key)
        if hit and not skip and not fresh and time.time() - hit.get("at", 0) < VIDEO_FOR \
                and (time.time() - hit.get("at", 0) < 300
                     or not refused(hit["url"], dict(hit.get("headers") or {}, Referer=hit.get("referer") or ""))):
            # (one found more than a few minutes ago is checked first: its address may have run out)
            out.update({k: hit.get(k) for k in ("url", "referer", "headers", "subtitle", "subtitles", "streams", "stream", "qualities")})
            out["cached"] = True
            self._note(f"Used the video found a few minutes ago: {hit['url']}")
            return self._with_quality(out, prefs)
        # (the videos the title's other episodes played: one caught again here is another
        # episode's - a page that went back to its first episode - not this one's)
        self._here.taken = {v.get("url") for k, v in (mem.get("videos") or {}).items()
                            if k.split("|")[0] != page_key and v.get("url")}
        self._here.episode = (item, season, episode)

        # JavaScript-first sites often expose a row of mirror controls before
        # the real player. Start their normal autoplay path first: it avoids
        # guessing that one of those controls is an episode or server button.
        # Autoplay is the sub track, so a dub (or raw) choice clicks its button instead -
        # unless the site's address says which track it plays.
        want = prefs.get("kind") or "sub"
        auto_url = _track_url(page_url, want)
        # ...but a page that names its sub and dub servers gets the one asked for clicked: what
        # its player starts with is whatever was chosen there last (Dub, after a dub was played).
        one = bool(asked and (asked[2] or asked[0].startswith("click|")))      # (one server asked for by name)
        labelled = not one and auto_url == page_url and self._labelled_streams(page_url)
        anime = item.get("type") == "anime"
        quiet = []                       # (videos whose server sends nothing just now: (server, video, version))
        auto_missed = False              # (the hidden browser found nothing on the page as it is)
        listed = []                      # (...and the servers it listed, the one it played last)
        if self._catcher() and (want == "sub" or auto_url != page_url) and not labelled and "auto" not in skip and not one:
            # Sub: chosen on the page too when it has a switch for it (a player that remembers
            # the last choice made there would start with the dub after one was played) - an
            # anime's: a show's or film's page has no Sub to press (and looking for one is slow).
            # (a site found before to have no Sub to press isn't looked over for one again: seconds each time)
            site_prefs = self.memory.setdefault("_sites", {}).setdefault(site["url"], {})
            switch = None if auto_url != page_url or not anime or (site_prefs.get("no_sub_switch") or 0) >= 3 else {
                "id": "switch:sub", "label": "Sub", "kind": "sub", "url": "", "how": "click", "exact": True, "quick": True}
            if press:
                label, _, first = press.partition("|")
                switch = {"id": "episode", "label": label, "kind": "", "url": "", "how": "click", "exact": True}
                if first:
                    switch["first"] = first           # (its season's button, pressed before it)
            got = self._catch_stream(auto_url, switch)
            last = getattr(self._here, "last_catch", None) or {}
            if switch and switch["id"] == "switch:sub" and (last.get("no_click") or last.get("pressed")):
                # (none on this site's pages three times running: not looked for again - one pressed
                # starts the count again)
                site_prefs["no_sub_switch"] = 0 if last.get("pressed") else int(site_prefs.get("no_sub_switch") or 0) + 1
                self._save()
            if not got and switch and switch["id"] == "switch:sub":
                # (pressing its Sub got nothing: the page as it plays by itself - Sub, on most sites -
                # unless it was left to play by itself already, there being nothing to press. One that
                # played nothing and listed no servers was stuck: opened again, once)
                switch = None
                if not last.get("gave_up") or not last.get("servers"):
                    got = self._catch_stream(auto_url, None)
            version = ""                     # (what plays, when the page's list doesn't say it)
            if got and auto_url == page_url and got.get("servers"):
                playing = clicked_streams(got["servers"])[1]
                other = bool(playing and playing["kind"] in ("sub", "dub") and playing["kind"] != want)
                last = getattr(self._here, "last_catch", None) or {}
                if other and last.get("pressed") and last.get("old_list"):
                    version = want           # (its Sub was pressed after that list: that's what plays)
                elif other:
                    # The page plays the version it remembers (Dub, after a dub was played): opened
                    # without what it remembers - or that version's servers pressed, when it has some.
                    self._note(f"  ...but that's its {playing['kind']}: opening it again without what the site remembers")
                    anew = self._catch_stream(auto_url, None, clean=True)
                    now = clicked_streams((anew or {}).get("servers") or [])[1]
                    if anew and not (now and now["kind"] in ("sub", "dub") and now["kind"] != want):
                        got = anew
                    elif any(x.get("kind") == want for x in got["servers"]):
                        self._here.missed_servers, got = got["servers"], None
            if got and skip and auto_url == page_url:
                # (the server it starts with didn't play a moment ago: its others, not that one again)
                rest, playing = clicked_streams(got.get("servers") or [])
                if playing and playing["id"] in skip and any(x["kind"] == playing["kind"] and x["id"] not in skip for x in rest):
                    self._here.missed_servers, got = got["servers"], None
            if got and got.get("silent") and auto_url == page_url and len(got.get("servers") or []) > 1:
                quiet.append((None, got, version))        # (kept: with nothing better, the player gets to try it)
                self._here.missed_servers, got = got["servers"], None
            auto_missed = not got and switch is None and auto_url == page_url
            listed = [] if got else getattr(self._here, "missed_servers", [])
            if got:
                out.update(url=got["url"], referer=got["referer"], headers=got.get("headers") or {}, subtitle=got.get("subtitle") or "",
                           subtitles=got.get("subtitles") or [])
                if auto_url != page_url:
                    out["stream"] = {"id": f"lang:{want}", "label": want.title(), "kind": want}
                if got.get("servers"):
                    out["streams"], playing = clicked_streams(got["servers"])
                    if version:
                        playing = {"id": f"switch:{version}", "label": version.title(), "kind": version}
                        out["streams"].insert(0, playing)
                    out["stream"] = out["stream"] or playing
                out["qualities"] = got["qualities"] if "qualities" in got else [
                    {k: q[k] for k in ("label", "height", "url")} for q in qualities(got["url"], out["headers"] | {"Referer": out["referer"]})]
                if got.get("silent"):
                    return self._with_quality(dict(out, silent=True), prefs)       # (not kept: looked for again)
                videos = {k: v for k, v in (mem.get("videos") or {}).items()
                          if time.time() - v.get("at", 0) < VIDEO_FOR}
                videos[cache_key] = {k: out[k] for k in ("url", "referer", "headers", "subtitle", "subtitles", "streams", "stream", "qualities")} | {"at": time.time()}
                self._remember(item["id"], site, videos=videos)
                return self._with_quality(out, prefs)

        if asked and asked[0].startswith("click|") and self._catcher():
            text, final = "", page_url            # (pressed in the page's player: nothing to read first)
        else:
            # (the page as it is, with the servers AnikotoTV - and sites built like it - fill in by
            # two quick requests: read after its scripts have run only when that has nothing)
            try:
                text, final = fetch(page_url)
            except ScrapeError:
                text, final = "", page_url
            text += _anikoto_servers(final, text)
            if not (streams(parse(text, final)) or videos_in(parse(text, final), "")):
                text, final = self._read(page_url, lambda p: bool(streams(p) or videos_in(p, "")))
                text += _anikoto_servers(final, text)          # (AnikotoTV's, and sites built like it: "" elsewhere)
        page = parse(text, final)
        found = order_streams([x for x in streams(page) if not _trailer(x.get("url") or "")
                               and not re.fullmatch(r"(?:www\.)?(?:youtube\.com|youtu\.be)|trailers?", x["label"].strip(), re.I)
                               and not other_episode(x.get("url") or "", item, season, episode)], prefs)
        if listed and not found:
            # The page's player played nothing by itself: each of the servers it lists, pressed
            # in it (the one it started with last - it's the one that didn't work).
            more, playing = clicked_streams(listed)
            more = [dict(x, url="", how="click", exact=True, frame=x["id"].split("|")[1].replace("~", ":"))
                    for x in more if x is not playing] + ([dict(playing, url="", how="click", exact=True,
                                                               frame=playing["id"].split("|")[1].replace("~", ":"))]
                                                          if playing else [])
            found = order_streams(more, prefs)
            self._note(f"Nothing played by itself; its servers: {', '.join(x['label'] for x in found[:8])}")
        if asked and asked[0].startswith("click|") and not any(x["label"].lower() == asked[2].lower() for x in found):
            # One of the servers the page's player lists (not in the page as it is): pressed there.
            found.insert(0, {"id": asked[0], "label": asked[2], "kind": asked[1], "url": "", "how": "click", "exact": True,
                             "frame": asked[0].split("|")[1].replace("~", ":")})
        if want != "sub" and auto_url == page_url and not any(x["kind"] == want for x in found) and not asked:
            # No dub server button: the player's own Sub / Dub switch, clicked by its name.
            found.insert(0, {"id": f"switch:{want}", "label": want.title(), "kind": want, "url": "", "how": "click", "exact": True})
        out["streams"] = [{k: x[k] for k in ("id", "label", "kind")} for x in found]
        if found:
            names = ", ".join(x["label"] + (f" ({x['kind']})" if x["kind"] else "") for x in found[:8])
            self._note(f"{len(found)} stream{'s' if len(found) != 1 else ''}: {names}")
        tries = [x for x in found if x["id"] not in skip][:4] or ([] if found else [None])
        if asked and not remember:
            tries = tries[:1]                 # (that server, checked: not the others instead)
        errors = []
        here = {k: getattr(self._here, k, None) for k in ("taken", "episode")}
        here["log"] = self.log                         # (the servers' steps in this search's log)

        def attempt(x):
            for k, v in here.items():
                setattr(self._here, k, v)          # (what this find knows, in a thread of its own)
            try:
                got = self._stream_video(site, page_url, entry, prefs, x, text, final, caught_none=auto_missed)
                if _trailer(got["url"]):
                    raise ScrapeError("that's a trailer, not the episode")
                if not str(got["url"]).startswith(("http://", "https://")):
                    raise ScrapeError(f"no video there ({str(got['url'])[:40]})")      # (about:blank, a player's own blob:)
                if f"url:{got['url']}" in skip:
                    raise ScrapeError("the same video as the one that didn't play")
                if got["url"] in (here["taken"] or ()):
                    raise ScrapeError("the same video another episode played - not this one's")
                if got.get("silent"):
                    quiet.append((x, got, ""))
                    raise ScrapeError("its server sends no video just now")
                return got, None
            except ScrapeError as e:
                return None, e

        # (a server that hasn't answered in 8 seconds gets the next one tried alongside it - a site
        # whose first server is down isn't half a minute per server - the first in order taken
        # when it plays)
        from . import webtools
        pool = ThreadPoolExecutor(2) if len(tries) > 1 and self._catcher() else None
        pending = {}

        enough = threading.Event()

        # (one that's pressed and gives nothing makes way in 10 seconds for the next of its kind)
        tries = [dict(x, brief=True) if x and x.get("how") != "page" and any(y["kind"] == x["kind"] for y in tries[i + 1:]) else x
                 for i, x in enumerate(tries)]

        def start(i):
            if pool and i < len(tries) and i not in pending:
                pending[i] = pool.submit(webtools.carried(attempt, enough), tries[i])

        def outcomes():
            """(server, video, error) as they come in: the first in order, then - when one hasn't
            answered in 8 s, or didn't play - the next alongside; a video from either is taken."""
            if not pool:
                for x in tries:
                    yield (x, *attempt(x))
                return
            start(0)
            nxt, told = 1, set()
            while len(told) < len(tries):
                running = [f for j, f in pending.items() if j not in told and not f.done()]
                done = concurrent.futures.wait(running, timeout=8, return_when=concurrent.futures.FIRST_COMPLETED)[0]                     if running else set()
                for j in sorted(j for j, f in pending.items() if j not in told and f.done()):
                    told.add(j)
                    yield (tries[j], *pending[j].result())
                alive = sum(1 for j, f in pending.items() if j not in told and not f.done())
                if (not done or alive < 2) and nxt < len(tries):
                    start(nxt)
                    nxt += 1
                elif not alive and nxt >= len(tries) and len(told) < len(tries):
                    break
        def ended():
            """What came of them all; at the end, a video whose server was silent (better than none)."""
            yield from outcomes()
            if quiet:
                x, got, version = quiet[0]
                yield x or ({"id": f"switch:{version}", "label": version.title(), "kind": version} if version else None), got, None
        for x, got, err in ended():
            if err is not None:
                errors.append(f"{x['label'] if x else 'the page'}: {err}")
                self._note(f"  {errors[-1]}")
                continue
            out.update(url=got["url"], referer=got["referer"], headers=got.get("headers") or {}, subtitle=got.get("subtitle") or "",
                       subtitles=got.get("subtitles") or [], stream=({k: x[k] for k in ("id", "label", "kind")} if x else None))
            if got.get("servers") and not out["streams"]:
                out["streams"], playing = clicked_streams(got["servers"])
                out["stream"] = out["stream"] or playing
            out["qualities"] = got["qualities"] if "qualities" in got else [
                {k: q[k] for k in ("label", "height", "url")} for q in qualities(got["url"], out["headers"] | {"Referer": out["referer"]})]
            if got.get("silent"):
                enough.set()
                if pool:
                    pool.shutdown(wait=False, cancel_futures=True)
                return self._with_quality(dict(out, silent=True), prefs)
            videos = {k: v for k, v in (mem.get("videos") or {}).items() if time.time() - v.get("at", 0) < VIDEO_FOR}
            videos[cache_key] = {k: out[k] for k in ("url", "referer", "headers", "subtitle", "subtitles", "streams", "stream", "qualities")} | {"at": time.time()}
            self._remember(item["id"], site, videos=videos)
            enough.set()                           # (one still trying another server stops: its hidden page is needed)
            if pool:
                pool.shutdown(wait=False, cancel_futures=True)
            return self._with_quality(out, prefs)

        if pool:
            pool.shutdown(wait=False, cancel_futures=True)
        raise ScrapeError("; ".join(errors) if errors else "no video the player can use was found on the episode's page",
                          page=page_url)


    def _archive(self, site, item, season, episode, pin, quality):
        """The Internet Archive: the item found by its search, its file list from
        its metadata, the episode's file (or the film's), and its other copies as qualities."""
        tv_season = season if item.get("source") == "tmdb" and item.get("format") == "series" else None
        entry, others = self._entry(site, item, tv_season, pin)
        ident = entry["url"].rstrip("/").split("/")[-1]
        prefs = self.memory.setdefault("_sites", {}).setdefault(site["url"], {})
        if quality:
            prefs["quality"] = quality
        files = archive_files(ident)
        self._note(f"{entry['name']} ({ident}): {len(files)} video file{'s' if len(files) != 1 else ''}")
        if not files:
            raise ScrapeError(f"{entry['name']} on the Internet Archive has no video files", page=entry["url"])
        movie = item.get("format") == "movie" or library.item_kind(item) == "movie"
        if movie:
            chosen = files
        else:
            eps = archive_episodes(files)
            index = {k: str(i) for i, k in enumerate(eps)}
            absolute = None
            if item.get("seasons") and season and season > 1:
                absolute = sum(s.get("episodes") or 0 for s in item["seasons"] if 0 < s["number"] < season) + episode
            key = pick_episode(index, season if tv_season else None, episode, absolute) or pick_episode(index, None, episode, absolute)
            if key is None and not eps and episode == 1:
                chosen = files                 # one video: the whole thing
            elif key is None:
                raise ScrapeError(f"episode {episode} isn't among {entry['name']}'s files"
                                  + (f" (it has {len(eps)} episodes)" if eps else ""), page=entry["url"])
            else:
                chosen = eps[list(eps)[int(key)]]
        versions = archive_versions(chosen)
        self._note(f"The file{'s' if len(versions) != 1 else ''}: " + ", ".join(v["label"] for v in versions))
        out = {"page": entry["url"], "entry": entry, "others": others, "site": site["name"], "url": versions[0]["url"],
               "referer": "", "headers": {}, "streams": [], "stream": None,
               "qualities": versions if len(versions) > 1 else [], "quality": ""}
        return self._with_quality(out, prefs)

    def _json_api_episode(self, site, item, season, episode, pin):
        """The play page of an episode from a JSON search + release list (not the video itself)."""
        tv_season = season if item.get("source") == "tmdb" and item.get("format") == "series" else None
        entry, others = self._entry(site, item, tv_season, pin)
        ident = entry.get("id") or _play_session(entry["url"])
        if not ident:
            raise ScrapeError(f"{site['name']} didn't give a session for {entry['name']}", page=entry["url"])
        entry["id"] = ident
        mem = self.remembered(item["id"], site) or {}
        cached = mem.get("episodes") or {}
        key = f"{tv_season or ''}:{season}:{episode}"
        if key in cached:
            return cached[key], entry, others
        files = json_api_episodes(site, ident, renderer=self._renderer())
        self._note(f"{entry['name']}: {len(files)} episode{'s' if len(files) != 1 else ''} from the release list")
        if not files:
            raise ScrapeError(f"{entry['name']} has no episodes on {site['name']}", page=entry["url"])
        movie = item.get("format") == "movie" or library.item_kind(item) == "movie"
        if movie:
            url = files[0]["url"]
        else:
            hit = next((f for f in files if episode in f["episodes"]), None)
            if hit is None and episode == 1:
                hit = files[0]
            if hit is None:
                raise ScrapeError(f"episode {episode} wasn't found on {site['name']} for {entry['name']}"
                                  + f" (it lists {len(files)} episodes)", page=entry["url"], missing="episode")
            url = hit["url"]
        cached = dict(cached)
        cached[key] = url
        self._remember(item["id"], site, episodes=cached)
        return url, entry, others

    def _with_quality(self, out, prefs):
        q = pick_quality(out.get("qualities") or [], prefs.get("quality"))
        out["master"] = out["url"]
        if q:
            out["url"], out["quality"] = q["url"], q["label"]
        else:
            out["quality"] = "auto" if out.get("qualities") else ""
        return out

    def _stream_video(self, site, page_url, entry, prefs, x, text, final, caught_none=False):
        """{"url", "referer", "headers"} for one of an episode's streams (None: the page as it is;
        `caught_none`: the hidden browser already found nothing on it as it is)."""
        target, ref = (page_url, entry["url"]) if x is None else (x["url"] or page_url, page_url)
        of = f" of {x['label']}" if x else ""
        catch_on = bool(self._catcher())
        if catch_on and x is None and caught_none:
            self._note("(the hidden browser found nothing on it a moment ago - not opened again)")
        elif catch_on:
            got = self._catch_stream(page_url, x)
            if got:
                prefs["browser"], prefs["way"] = True, "browser"
                return got
            self._note("The hidden browser didn't catch a video - reading the page and its hosts")
        if x is None or x["how"] in ("embed", "page"):
            way = "" if catch_on else (prefs.get("way") or ("browser" if prefs.get("browser") else ""))
            if way not in ("ytdlp", "browser"):
                try:
                    got = find_video(target, referer=ref, log=self.log)
                    self._note(f"Found the video{of}: {got['url']}")
                    return got
                except ScrapeError as e:
                    self._note(f"Not found by reading {target} ({e})")
            if way != "browser":
                try:
                    got = self.ytdlp(target, referer=ref)
                    if got:
                        self._note(f"yt-dlp found the video{of}: {got['url']}")
                        prefs["way"] = "ytdlp"
                        return got
                    self._note("(yt-dlp isn't in this copy of the app)")
                except ScrapeError as e:
                    self._note(f"  {e}")
            if catch_on or not self._catcher():
                raise ScrapeError("its video was found neither by reading the page nor by yt-dlp")
        elif catch_on:
            raise ScrapeError("its video was found neither by reading the page nor by yt-dlp")
        if not self._catcher():
            raise ScrapeError("this stream's button only works in a browser")
        got = self._catch_stream(page_url, x)
        if not got:
            raise ScrapeError("its player didn't ask for a video within half a minute")
        prefs["browser"], prefs["way"] = True, "browser"
        return got

    @staticmethod
    def _labelled_streams(page_url):
        """Whether the episode's page (as it is, quickly read) has sub and dub server buttons."""
        try:
            text, final = fetch(page_url, timeout=8)
        except ScrapeError:
            return False
        text += _anikoto_servers(final, text)          # (AnikotoTV's, and sites built like it: "" elsewhere)
        kinds = {x["kind"] for x in streams(parse(text, final))}
        return {"sub", "dub"} <= kinds

    def _catch_stream(self, page_url, x, clean=False):
        """The video a hidden window's player requests, or None. `clean`: the page opened without
        what the site remembers (the version or episode played there last)."""
        if not self._catcher():
            return None
        choosing = f" and choosing {x['label']}" if x else ""
        self._note(f"Opening the episode in a hidden browser window{choosing}…")
        target = x["url"] if x and x["how"] == "page" and x.get("url") else page_url
        click = None
        if x and x["how"] != "page":
            click = {"label": x["label"], "kind": x["kind"], "exact": bool(x.get("exact"))}
            if x.get("quick"):
                click["quick"] = True                  # (a nicety: not worth the full half minute)
            if x.get("first"):
                click["first"] = x["first"]
            if x.get("brief"):
                click["brief"] = True                  # (others to try: not waited half a minute for)
            if x.get("frame"):
                click["frame"] = x["frame"]            # (a server listed in another site's player)
        from . import webtools
        want = getattr(self._here, "episode", None) or (None, None, None)
        taken = getattr(self._here, "taken", None) or ()
        asked = episode_in(target)
        for clean in ((True,) if clean else (False, True)):
            webtools.unwanted(lambda video, referer: video in taken or other_episode(referer, *want))
            webtools.clean_next(clean)
            try:
                caught = self.catch(target, click=click)
            finally:
                webtools.unwanted(None)
                webtools.clean_next(False)
            self._here.last_catch = caught
            moved = went_elsewhere(asked, (caught or {}).get("where")) if caught and caught.get("url") else None
            if not moved or clean:
                break
            # (a site that plays the episode it remembers you watching last - its "continue
            # watching" - rather than the one asked for: once more without what it remembers)
            self._note(f"  ...but the page went to episode {moved}, not {asked}: opening it again without what the site remembers")
        if moved:
            self._note(f"  ...it went to episode {moved} again: not this episode's video")
            return None
        self._here.missed_servers = []
        if not caught or not caught.get("url"):
            # (nothing played - but the servers its page listed are worth a try each)
            self._here.missed_servers = (caught or {}).get("servers") or []
            return None
        headers = caught.get("headers") or {}
        self._note(f"Caught the video its player asked for: {caught['url']}")
        # Its subtitles - every language its player loaded or was told of, and those its pages
        # name - looked for while it's checked (not after).
        subs_found = {}
        subs_job = threading.Thread(target=webtools.carried(lambda: subs_found.update(subs=site_subtitles(
            caught.get("subs") or [], dict(headers, Referer=headers.get("Referer") or page_url),
            pages=(page_url, headers.get("Referer")), listed=caught.get("listed") or (),
            pictures=caught.get("pictures") or ()))), daemon=True)
        subs_job.start()
        _READS.cache = {}
        try:
            return self._check_caught(caught, headers, page_url, subs_job, subs_found)
        finally:
            _READS.cache = None

    def _check_caught(self, caught, headers, page_url, subs_job, subs_found):
        """A caught video checked (not another episode's, not scrambled, not refused, not an ad,
        its whole playlist): what _catch_stream gives, or None."""
        if caught["url"] in (getattr(self._here, "taken", None) or ()):
            self._note("  ...but it's the video another episode played (the page went to that episode): not this one")
            return None
        if other_episode(headers.get("Referer") or "", *(getattr(self._here, "episode", None) or (None, None, None))):
            self._note(f"  ...but its player is another episode's ({headers.get('Referer')}): not this one")
            return None
        if scrambled_playlist(caught["url"], headers) or scrambled_video(caught["url"], headers):
            self._note("  ...but it isn't a video a player can read (only the site's own player unscrambles it)")
            return None
        sent = dict(headers, Referer=headers.get("Referer") or page_url)
        cache = getattr(_READS, "cache", None)

        def beside(fn, *args):
            """`fn` on a thread of its own, with what's been read of this video."""
            def run():
                _READS.cache = cache
                try:
                    return fn(*args)
                finally:
                    _READS.cache = None
            return checks.submit(run)
        with ThreadPoolExecutor(4) as checks:
            comes = beside(video_comes, caught["url"], sent)
            turned = beside(refused, caught["url"], sent)
            lasts = beside(hls_length, caught["url"], sent)
            whole = beside(master_playlist, caught["url"], headers, caught.get("videos") or ())
        first = caught["url"]
        if turned.result():
            # (a player asking for two copies - one a backup that turns players other than its own
            # away: ani.pm's settlar.io - the other that opens)
            # (only for one that opens: a server that turns this app's own request away may still
            # let the player in - another way of asking - so with nothing better it's kept)
            other = next((v for v in caught.get("videos") or [] if v != caught["url"] and not refused(v, sent)), None)
            if other:
                self._note(f"  ...but it turns the player away: another it asked for instead ({other[:120]})")
                caught = dict(caught, url=other)
        same = caught["url"] == first
        length = lasts.result() if same else hls_length(caught["url"], sent)
        if length is not None and length < SHORTEST:
            self._note(f"  ...but it's {int(length)} seconds long: an ad, not the episode")
            return None
        video = whole.result() if same else master_playlist(caught["url"], headers, caught.get("videos") or ())
        if video != caught["url"]:
            self._note(f"  ...one stream of a playlist: its whole playlist instead ({video[:120]})")
            if video in (getattr(self._here, "taken", None) or ()):
                self._note("  ...but that's the video another episode played: not this one")
                return None
        referer = headers.get("Referer") or page_url
        found_qualities = [{k: q[k] for k in ("label", "height", "url")}
                           for q in qualities(video, {k: v for k, v in headers.items() if k != "Referer"} | {"Referer": referer})]
        subs_job.join(SUBS_WAIT)
        if subs_job.is_alive():
            self._note("  ...its subtitles are taking long: playing without waiting for them")
        silent = not (comes.result() if same else video_comes(caught["url"], sent))
        if silent:
            self._note("  ...but no video comes from its server just now")
        subs = subs_found.get("subs") or []
        self._note(f"  ...its subtitles: {', '.join(x['label'] for x in subs) or 'none'}")
        return {"url": video, "referer": referer,
                "headers": {k: v for k, v in headers.items() if k != "Referer"},
                "subtitle": subs[0]["url"] if subs else "", "subtitles": subs, "servers": caught.get("servers") or [],
                "qualities": found_qualities, **({"silent": True} if silent else {})}

    def episode_servers(self, found):
        """Every server of the episode's page found ([{"id", "label", "kind"}]): those found with it,
        else the ones its player lists (the page opened again, hidden)."""
        have = found.get("streams") or []
        kinds = {x["kind"] for x in have if x["kind"]}
        if have and len(kinds) != 1:
            return have                  # (sub and dub both seen already, or no languages at all - one that says neither doesn't count)
        if not found.get("page") or not self.servers or not self.can_catch():
            return have
        # (only one language's servers seen while it played - sub, or dub when the dub was chosen:
        # its page listed again - a Sub / Dub menu's other language has its own servers)
        listed, _ = clicked_streams(self.servers(found["page"]) or [])
        seen = {(x["label"].lower(), x["kind"]) for x in have}
        return have + [x for x in listed if (x["label"].lower(), x["kind"]) not in seen]

    def diagnose(self, site, item, season=None, episode=None):
        """The site's Test: everything again from scratch (nothing remembered is
        used), each step written down. {"ok", "steps", "url", "error"}."""
        mem = self.memory.get(item["id"], {}).pop(site["id"], None) or {}
        pinned = {k: v for k, v in (mem.get("entries") or {}).items() if v.get("pinned")}
        if pinned and mem.get("link") == site["url"]:
            self._remember(item["id"], site, entries=pinned)    # (a title you picked yourself is kept)
        self.memory.get("_sites", {}).pop(site["url"], None)
        try:
            got = self.resolve(site, item, season, episode)
            return {"ok": True, "steps": list(self.log), "url": got["url"], "page": got["page"], "error": ""}
        except ScrapeError as e:
            return {"ok": False, "steps": list(self.log), "url": "", "page": e.page, "error": str(e)}


def test_site(site, query):
    """Searches a site and shows what's read: {"count", "examples", "url"}."""
    wanted = {"names": [query], "season": 1, "kind": "tv", "year": None, "part": None}
    if site.get("kind") == "archive":
        found = best_entry(archive_search([query]), wanted)
        return {"url": ARCHIVE, "query": query, "count": len(found),
                "examples": [{"name": c["name"], "score": c["score"]} for c in found[:5]]}
    if site.get("kind") == "json_api":
        found = best_entry(json_api_search(site, [query]), wanted)
        return {"url": search_url(site, query), "query": query, "count": len(found),
                "examples": [{"name": c["name"], "score": c["score"]} for c in found[:5]]}
    url = search_url(site, query)
    text, final = fetch(url)
    found = best_entry(candidates(parse(text, final), final), {"names": [query], "season": 1, "kind": "tv",
                                                                "year": None, "part": None})
    return {"url": url, "query": query, "count": len(found),
            "examples": [{"name": c["name"], "score": c["score"]} for c in found[:5]]}

