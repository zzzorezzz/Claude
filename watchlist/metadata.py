"""Online info: TMDB for movies and TV, MyAnimeList for anime.

TMDB also answers "where can I watch this?" per country, which is how the app
knows whether a title is on Netflix or HBO Max in Pakistan.
"""

import html
import re
import unicodedata
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait

from . import net

UA = "WatchAnything/1.0 (personal desktop app)"
TIMEOUT = 15

TMDB_API = "https://api.themoviedb.org/3"
TMDB_IMG = "https://image.tmdb.org/t/p/"
MAL_API = "https://api.myanimelist.net/v2"
JIKAN_API = "https://api.jikan.moe/v4"

TMDB_ANIMATION = 16

# TMDB watch-provider IDs (names are matched too, in case IDs change).
NETFLIX_IDS = {8, 1796}
HBOMAX_IDS = {384, 1899, 1825}


class MetadataError(Exception):
    pass


_ssl_context = None


def ssl_context():
    """Trusted certificates for HTTPS. Windows provides its own; the Python
    inside a packaged Mac app finds none, so use the bundled certifi list."""
    global _ssl_context
    if _ssl_context is None:
        ctx = ssl.create_default_context()
        if not ctx.cert_store_stats().get("x509_ca"):
            try:
                import certifi
                ctx = ssl.create_default_context(cafile=certifi.where())
            except (ImportError, OSError):
                pass
        _ssl_context = ctx
    return _ssl_context


def _get_json(url, headers=None, service="the server"):
    try:
        return net.request_json(url, service, headers, timeout=TIMEOUT)
    except net.NetError as e:
        if e.status in (401, 403):
            raise MetadataError(f"{service} rejected your key - check it in Settings") from e
        if e.status == 404:
            raise MetadataError(f"{service} doesn't have that title") from e
        if e.status == 429:
            raise MetadataError(f"{service} is rate limiting - try again in a few seconds") from e
        raise MetadataError(str(e)) from e


class _Cache:
    def __init__(self, ttl):
        self.ttl = ttl
        self._data = {}
        self._lock = threading.Lock()

    def get(self, key):
        with self._lock:
            hit = self._data.get(key)
            if hit and time.time() - hit[0] < self.ttl:
                return hit[1]
        return None

    def put(self, key, value):
        with self._lock:
            self._data[key] = (time.time(), value)


_season_cache = _Cache(6 * 3600)
_provider_cache = _Cache(6 * 3600)
_related_cache = _Cache(24 * 3600)


def _year(date):
    date = str(date or "")
    return int(date[:4]) if date[:4].isdigit() else None


def _clean_text(text):
    text = html.unescape(re.sub(r"<[^>]+>", "", text or ""))
    text = re.sub(r"\s*\[Written by MAL Rewrite\]\s*$", "", text)
    text = re.sub(r"\s*\(Source:[^)]*\)\s*$", "", text)
    return text.strip()


def _unique(values):
    seen, out = set(), []
    for v in values:
        v = (v or "").strip()
        if v and v.lower() not in seen:
            seen.add(v.lower())
            out.append(v)
    return out


def norm_title(text):
    text = re.sub(r"[^a-z0-9]+", " ", (text or "").lower().replace("&", " and "))
    return " ".join(text.split())


# ---------------------------------------------------------------- TMDB

class TMDB:
    service = "TMDB"

    def __init__(self, key):
        self.key = (key or "").strip()
        if not self.key:
            raise MetadataError("add your TMDB token in Settings first")

    def _get(self, path, **params):
        headers = {}
        if self.key.startswith("eyJ") and "." in self.key:
            headers["Authorization"] = f"Bearer {self.key}"
        else:
            params["api_key"] = self.key
        query = urllib.parse.urlencode({k: v for k, v in params.items() if v is not None})
        return _get_json(f"{TMDB_API}{path}?{query}", headers, self.service)

    @staticmethod
    def image(path, size="w500"):
        return f"{TMDB_IMG}{size}{path}" if path else ""

    def search(self, query, media):
        data = self._get(f"/search/{media}", query=query, include_adult="false")
        return [self.result(r, media) for r in data.get("results", [])[:20]]

    def alike(self, source_id, limit=20):
        """Titles like this one: TMDB's recommendations (what people who liked it
        watched), then its similar titles."""
        cached = _alike_cache.get(("tmdb", source_id))
        if cached is not None:
            return cached
        media, _, tid = source_id.partition("/")
        out, seen = [], set()
        for path in ("recommendations", "similar"):
            try:
                rows = self._get(f"/{media}/{tid}/{path}").get("results", [])
            except MetadataError:
                continue
            for r in rows:
                if r.get("id") not in seen and r.get("id") != int(tid or 0):
                    seen.add(r.get("id"))
                    out.append(self.result(r, media))
        out = out[:limit]
        _alike_cache.put(("tmdb", source_id), out)
        return out

    def trending(self, media):
        """What's popular this week (new releases rise here first)."""
        cached = _alike_cache.get(("trending", media))
        if cached is not None:
            return cached
        rows = [self.result(r, media) for r in self._get(f"/trending/{media}/week").get("results", [])]
        _alike_cache.put(("trending", media), rows)
        return rows

    def result(self, r, media):
        """A search or discover result, in the app's shape."""
        title = r.get("title") or r.get("name") or ""
        return {
            "source": "tmdb", "source_id": f"{media}/{r['id']}",
            "title": title,
            "original_title": r.get("original_title") or r.get("original_name") or "",
            "year": _year(r.get("release_date") or r.get("first_air_date")),
            "date": r.get("release_date") or r.get("first_air_date") or "",
            "overview": r.get("overview") or "",
            "poster": self.image(r.get("poster_path"), "w342"),
            "rating": round(r["vote_average"], 1) if r.get("vote_count") else None,
            "votes": r.get("vote_count") or 0,
            "popularity": r.get("popularity") or 0,
            "format": "movie" if media == "movie" else "series",
            "genre_ids": r.get("genre_ids") or [],
            "language": r.get("original_language") or "",
        }

    @staticmethod
    def pick_trailer(videos):
        vids = [v for v in (videos or {}).get("results", []) if v.get("site") == "YouTube"]
        for want in ("Trailer", "Teaser"):
            matches = [v for v in vids if v.get("type") == want]
            matches.sort(key=lambda v: (not v.get("official"), v.get("iso_639_1") != "en"))
            if matches:
                return matches[0]["key"]
        return ""

    def details(self, source_id):
        media, _, tid = source_id.partition("/")
        if media not in ("movie", "tv") or not tid.isdigit():
            raise MetadataError("unknown TMDB title")
        d = self._get(f"/{media}/{tid}", append_to_response="credits,videos,external_ids",
                      include_video_language="en,null")
        title = d.get("title") or d.get("name") or ""
        original = d.get("original_title") or d.get("original_name") or ""
        imdb = d.get("imdb_id") or (d.get("external_ids") or {}).get("imdb_id")
        links = {"tmdb": f"https://www.themoviedb.org/{media}/{tid}"}
        if imdb:
            links["imdb"] = f"https://www.imdb.com/title/{imdb}/"
        item = {
            "source": "tmdb", "source_id": source_id, "tmdb_ref": source_id,
            "title": title, "original_title": original if original != title else "",
            "aliases": _unique([title, original]),
            "year": _year(d.get("release_date") or d.get("first_air_date")),
            "date": d.get("release_date") or d.get("first_air_date") or "",
            "overview": d.get("overview") or "", "tagline": d.get("tagline") or "",
            "poster": self.image(d.get("poster_path")),
            "backdrop": self.image(d.get("backdrop_path"), "w1280"),
            "genres": [g["name"] for g in d.get("genres", [])],
            "language": d.get("original_language") or "",
            "rating": round(d["vote_average"], 1) if d.get("vote_count") else None,
            "rating_source": "TMDB", "votes": d.get("vote_count"),
            "popularity": d.get("popularity") or 0,
            "cast": [c["name"] for c in (d.get("credits") or {}).get("cast", [])[:10]],
            "trailer": self.pick_trailer(d.get("videos")),
            "links": links,
        }
        if media == "movie":
            collection = d.get("belongs_to_collection") or {}
            item.update(format="movie", media_type="movie", runtime=d.get("runtime") or None,
                        revenue=d.get("revenue") or None,
                        studios=[c["name"] for c in d.get("production_companies", [])[:3]],
                        airing_status=d.get("status") or "",
                        tmdb_collection=collection.get("id"))
        else:
            # Season 0 is "Specials" on TMDB; it's kept when it has episodes.
            # (each season's year: an anime site lists a show's seasons as titles of their own years)
            seasons = [{"number": s["season_number"], "episodes": s.get("episode_count") or 0,
                        **({"year": int(s["air_date"][:4])} if str(s.get("air_date") or "")[:4].isdigit() else {})}
                       for s in d.get("seasons", [])
                       if (s.get("season_number") or 0) > 0 or s.get("episode_count")]
            item["media_type"] = "tv"
            runtimes = d.get("episode_run_time") or []
            item.update(format="series", seasons=seasons,
                        episodes_total=d.get("number_of_episodes"),
                        runtime=runtimes[0] if runtimes else None,
                        studios=[n["name"] for n in d.get("networks", [])[:3]],
                        airing_status=d.get("status") or "",
                        next_air=_tmdb_episode(d.get("next_episode_to_air")),
                        last_air=_tmdb_episode(d.get("last_episode_to_air")))
        return item

    def collection(self, collection_id):
        """The other films in a movie series (TMDB "collection")."""
        d = self._get(f"/collection/{int(collection_id)}")
        return [{
            "source": "tmdb", "source_id": f"movie/{p['id']}", "title": p.get("title") or "",
            "original_title": p.get("original_title") or "", "year": _year(p.get("release_date")),
            "date": p.get("release_date") or "", "overview": p.get("overview") or "", "poster": self.image(p.get("poster_path"), "w342"),
            "format": "movie", "media_type": "MOVIE", "media_kind": "movie", "type": "movie",
            "relation": "Same film series",
        } for p in sorted(d.get("parts", []), key=lambda p: p.get("release_date") or "9999")]

    def search_titles(self, query, media):
        """Search results with the extra fields the automatic sorter needs."""
        rows = self.search(query, media)
        for r in rows:
            r["media_kind"] = "movie" if media == "movie" else "tv"
            r["type"] = "movie" if media == "movie" else "tv"
        return rows

    def season(self, tv_id, number):
        key = (tv_id, number)
        cached = _season_cache.get(key)
        if cached is not None:
            return cached
        d = self._get(f"/tv/{tv_id}/season/{number}")
        episodes = [{
            "number": e.get("episode_number"),
            "name": e.get("name") or "",
            "overview": e.get("overview") or "",
            "air_date": e.get("air_date") or "",
            "runtime": e.get("runtime"),
            "still": self.image(e.get("still_path"), "w300"),
        } for e in d.get("episodes", []) if e.get("episode_number")]
        _season_cache.put(key, episodes)
        return episodes

    def providers(self, ref, region):
        """Streaming services for a title in one country."""
        key = (ref, region)
        cached = _provider_cache.get(key)
        if cached is not None:
            return cached
        media, _, tid = ref.partition("/")
        d = self._get(f"/{media}/{tid}/watch/providers")
        country = (d.get("results") or {}).get(region) or {}
        result = {"link": country.get("link", ""), "services": []}
        seen = set()
        for kind in ("flatrate", "free", "ads", "rent", "buy"):
            for p in country.get(kind, []):
                if p.get("provider_id") in seen:
                    continue
                seen.add(p.get("provider_id"))
                result["services"].append({"id": p.get("provider_id"),
                                           "name": p.get("provider_name", ""),
                                           "kind": kind,
                                           "logo": self.image(p.get("logo_path"), "w92")})
        _provider_cache.put(key, result)
        return result

    def find_anime(self, titles, year, fmt):
        """Best-effort match of a MyAnimeList entry to its TMDB entry."""
        media = "movie" if fmt == "movie" else "tv"
        tried = set()
        candidates = []
        for t in titles:
            for variant in (t, _strip_season(t)):
                if variant and variant.lower() not in tried:
                    tried.add(variant.lower())
                    candidates.append(variant)
        for strict in (True, False):
            for query in candidates[:4]:
                try:
                    data = self._get(f"/search/{media}", query=query, include_adult="false")
                except MetadataError:
                    continue
                for r in data.get("results", [])[:8]:
                    if TMDB_ANIMATION not in r.get("genre_ids", []):
                        continue
                    if r.get("original_language") not in ("ja", "zh", "ko"):
                        continue
                    ryear = _year(r.get("release_date") or r.get("first_air_date"))
                    if strict and year and ryear and abs(ryear - year) > 1:
                        continue
                    return f"{media}/{r['id']}"
        return ""


def _strip_season(title):
    t = re.sub(r"\b(season\s*\d+|\d+(st|nd|rd|th)\s+season|part\s*\d+|cour\s*\d+|"
               r"final season|the final season)\b.*$", "", title or "", flags=re.I)
    return t.strip(" :-")


def service_of(provider):
    """'netflix', 'hbomax' or None for a provider from TMDB.providers()."""
    name = provider.get("name", "").lower()
    if provider.get("id") in NETFLIX_IDS or name.startswith("netflix"):
        return "netflix"
    if provider.get("id") in HBOMAX_IDS or name in ("max", "hbo max", "max amazon channel",
                                                    "hbo max amazon channel"):
        return "hbomax"
    return None


# ---------------------------------------------------------- MyAnimeList

MAL_SEARCH_FIELDS = ("id,title,main_picture,alternative_titles,start_date,synopsis,mean,"
                     "media_type,num_episodes,num_list_users")
MAL_DETAIL_FIELDS = ("id,title,main_picture,alternative_titles,start_date,end_date,synopsis,"
                     "mean,rank,popularity,num_list_users,num_scoring_users,media_type,status,"
                     "genres,num_episodes,average_episode_duration,studios,rating")

def _tmdb_episode(ep):
    """TMDB's next / last episode of a show as {"s", "e", "date", "name"} (None when there's none)."""
    if not isinstance(ep, dict) or not ep.get("episode_number"):
        return None
    return {"s": ep.get("season_number") or 1, "e": ep["episode_number"], "date": ep.get("air_date") or "",
            "name": ep.get("name") or ""}


ANILIST = "https://graphql.anilist.co"
_ANILIST_QUERY = """query ($ids: [Int], $page: Int) { Page(page: $page, perPage: 50) {
  media(idMal_in: $ids, type: ANIME) { idMal status episodes nextAiringEpisode { episode airingAt } } } }"""


def anilist_airing(mal_ids):
    """When airing anime (by MyAnimeList's numbers - nothing else is sent) have their next episode
    out, from AniList's schedule (free, no key), 50 a request: {mal id: {"status", "episodes",
    "next": {"e", "at"} or None}}. {} when AniList can't be reached."""
    import json
    ids = sorted({int(x) for x in mal_ids if str(x).isdigit()})
    out = {}
    for i in range(0, len(ids), 50):
        body = json.dumps({"query": _ANILIST_QUERY, "variables": {"ids": ids[i:i + 50], "page": 1}}).encode()
        req = urllib.request.Request(ANILIST, data=body, headers={"Content-Type": "application/json", "Accept": "application/json",
                                                                   "User-Agent": "WatchAnything"})
        try:
            with urllib.request.urlopen(req, timeout=15, context=ssl_context()) as r:
                data = json.loads(r.read(4 << 20).decode("utf-8", "replace"))
        except (urllib.error.URLError, OSError, ValueError):
            return out
        for m in ((data.get("data") or {}).get("Page") or {}).get("media") or []:
            if not m.get("idMal"):
                continue
            nxt = m.get("nextAiringEpisode") or None
            out[str(m["idMal"])] = {"status": m.get("status") or "", "episodes": m.get("episodes"),
                                    "next": {"e": nxt["episode"], "at": nxt["airingAt"]} if nxt and nxt.get("episode") else None}
        time.sleep(0.7)                       # (AniList asks for at most 90 a minute)
    return out


COVER_IDS = {}             # MyAnimeList cover -> its title's number (for another cover when its server can't be reached)


def anilist_covers(mal_ids):
    """AniList's covers of anime by MyAnimeList's numbers (nothing else is sent): {mal id: address,
    "" when it has none}. Only what was answered: nothing for the rest when it can't be reached."""
    import json
    ids, out = sorted({int(x) for x in mal_ids if str(x).isdigit()}), {}
    query = """query ($ids: [Int]) { Page(perPage: 50) { media(idMal_in: $ids, type: ANIME) { idMal coverImage { extraLarge large } } } }"""
    for i in range(0, len(ids), 50):
        body = json.dumps({"query": query, "variables": {"ids": ids[i:i + 50]}}).encode()
        req = urllib.request.Request(ANILIST, data=body, headers={"Content-Type": "application/json", "Accept": "application/json",
                                                                   "User-Agent": "WatchAnything"})
        try:
            with urllib.request.urlopen(req, timeout=15, context=ssl_context()) as r:
                data = json.loads(r.read(4 << 20).decode("utf-8", "replace"))
        except (urllib.error.URLError, OSError, ValueError):
            return out
        out.update({str(n): "" for n in ids[i:i + 50]})
        for m in ((data.get("data") or {}).get("Page") or {}).get("media") or []:
            pic = m.get("coverImage") or {}
            url = pic.get("extraLarge") or pic.get("large") or ""
            if m.get("idMal") and url.startswith("https://"):
                out[str(m["idMal"])] = url
    return out


MAL_STATUS = {"finished_airing": "Finished airing", "currently_airing": "Currently airing",
              "not_yet_aired": "Not yet aired"}


class MAL:
    service = "MyAnimeList"

    def __init__(self, client_id):
        self.client_id = (client_id or "").strip()
        if not self.client_id:
            raise MetadataError("add your MyAnimeList Client ID in Settings first")

    def _get(self, path, **params):
        query = urllib.parse.urlencode(params)
        return _get_json(f"{MAL_API}{path}?{query}", {"X-MAL-CLIENT-ID": self.client_id},
                         self.service)

    @staticmethod
    def _titles(a):
        alt = a.get("alternative_titles") or {}
        english = alt.get("en") or ""
        romaji = a.get("title") or ""
        return (english or romaji), romaji, _unique([english, romaji, alt.get("ja")]
                                                  + list(alt.get("synonyms") or []))

    @staticmethod
    def _picture(a):
        pic = a.get("main_picture") or {}
        url = pic.get("large") or pic.get("medium") or ""
        if url and a.get("id"):
            if len(COVER_IDS) > 20000:
                COVER_IDS.clear()
            COVER_IDS[url] = str(a["id"])
        return url

    def _summary(self, a):
        title, romaji, _ = self._titles(a)
        return {
            "source": "mal", "source_id": str(a["id"]), "title": title,
            "original_title": romaji if romaji != title else "",
            "year": _year(a.get("start_date")), "date": a.get("start_date") or "",
            "overview": _clean_text(a.get("synopsis")),
            "poster": self._picture(a), "rating": a.get("mean"),
            "format": "movie" if a.get("media_type") == "movie" else "series",
            "media_type": (a.get("media_type") or "").upper().replace("_", " "),
            "media_kind": a.get("media_type") or "",
            "type": "anime",
            "episodes_total": a.get("num_episodes") or None,
            "aliases": self._titles(a)[2],
        }

    def alike(self, mal_id, limit=20):
        """Anime like this one: MyAnimeList's user recommendations."""
        cached = _alike_cache.get(("mal", str(mal_id)))
        if cached is not None:
            return cached
        rows = self._get(f"/anime/{int(mal_id)}", fields="recommendations").get("recommendations") or []
        ids = [str((r.get("node") or {}).get("id")) for r in rows if (r.get("node") or {}).get("id")][:limit]

        def one(i):
            try:
                return self._summary(self._get(f"/anime/{i}", fields=MAL_SEARCH_FIELDS))
            except MetadataError:
                return None
        with ThreadPoolExecutor(8) as pool:
            out = [r for r in pool.map(one, ids) if r]
        _alike_cache.put(("mal", str(mal_id)), out)
        return out

    def airing_now(self, limit=40):
        """The most popular anime airing right now."""
        cached = _alike_cache.get(("mal-airing",))
        if cached is not None:
            return cached
        rows = self._get("/anime/ranking", ranking_type="airing", limit=limit, fields=MAL_SEARCH_FIELDS).get("data", [])
        out = [self._summary(r["node"]) for r in rows if r.get("node")]
        _alike_cache.put(("mal-airing",), out)
        return out

    def related(self, mal_id):
        """Sequels, prequels, side stories, spin-offs, OVAs, specials, films...
        directly related to an anime on MyAnimeList."""
        cached = _related_cache.get(("mal", str(mal_id)))
        if cached is not None:
            return cached
        rows = self._get(f"/anime/{int(mal_id)}", fields="related_anime").get("related_anime") or []
        out = []
        for row in rows[:30]:
            node = row.get("node") or {}
            if not node.get("id"):
                continue
            try:
                entry = self._summary(self._get(f"/anime/{node['id']}", fields=MAL_SEARCH_FIELDS))
            except MetadataError:
                entry = {"source": "mal", "source_id": str(node["id"]), "title": node.get("title", ""),
                         "original_title": "", "year": None, "overview": "", "rating": None,
                         "poster": self._picture(node), "format": "series", "media_type": "",
                         "media_kind": "", "type": "anime", "episodes_total": None, "aliases": []}
            entry["relation"] = row.get("relation_type_formatted") or row.get("relation_type", "")
            out.append(entry)
        _related_cache.put(("mal", str(mal_id)), out)
        return out

    # Links worth following through a franchise ("character" links lead to crossovers).
    _FOLLOW = {"sequel", "prequel", "side_story", "parent_story", "full_story", "summary",
               "alternative_setting", "alternative_version", "spin_off"}

    def franchise(self, mal_id, limit=45, on_progress=None):
        """Everything connected to an anime, following MyAnimeList's links from
        entry to entry (sequels of sequels, the OVAs of the second season...),
        up to `limit` entries. Each found entry is a summary with its "relation"
        (and "via": the entry it's linked from, when that isn't this one)."""
        cached = _related_cache.get(("franchise", str(mal_id)))
        if cached is not None:
            return cached
        fields = MAL_SEARCH_FIELDS + ",related_anime"
        start = str(int(mal_id))
        seen = {start}
        found = {}                 # id -> summary
        names = {}
        # Every entry's page is asked for the moment a link to it is found (not
        # level by level), several at once: a long franchise comes in a few seconds.
        with ThreadPoolExecutor(12) as pool:
            pending = {pool.submit(self._expand, start, fields): start}
            while pending:
                done, _ = wait(pending, return_when=FIRST_COMPLETED)
                for fut in done:
                    node_id = pending.pop(fut)
                    page = fut.result()
                    if not page:
                        continue
                    if node_id in found:
                        found[node_id].update({k: v for k, v in self._summary(page).items() if k != "relation"})
                    names[node_id] = self._titles(page)[0]
                    for row in page.get("related_anime") or []:
                        node = row.get("node") or {}
                        rid = str(node.get("id") or "")
                        kind = row.get("relation_type") or ""
                        if not rid or rid in seen or kind == "character" or len(found) >= limit:
                            continue
                        seen.add(rid)
                        found[rid] = {"source": "mal", "source_id": rid, "title": node.get("title", ""),
                                      "original_title": "", "year": None, "overview": "", "rating": None,
                                      "poster": self._picture(node), "format": "series", "media_type": "",
                                      "media_kind": "", "type": "anime", "episodes_total": None, "aliases": [],
                                      "relation": row.get("relation_type_formatted") or kind.replace("_", " ").title(),
                                      "via": names[node_id] if node_id != start else ""}
                        # Every entry is looked up (for its year and kind); only story links are followed further.
                        pending[pool.submit(self._expand, rid, fields if kind in self._FOLLOW else MAL_SEARCH_FIELDS)] = rid
                if on_progress:
                    on_progress(len(found))
        out = sorted(found.values(), key=lambda r: (r.get("year") or 9999, r["title"]))[:limit]
        _related_cache.put(("franchise", str(mal_id)), out)
        return out

    def _expand(self, mal_id, fields):
        try:
            return self._get(f"/anime/{mal_id}", fields=fields)
        except MetadataError:
            return None

    def user_list(self, user):
        """A public MyAnimeList list: [{"mal_id", "title", "status", "watched"}]."""
        user = (user or "").strip()
        if not re.fullmatch(r"[\w-]{2,32}", user):
            raise MetadataError("that doesn't look like a MyAnimeList user name")
        url = (f"{MAL_API}/users/{urllib.parse.quote(user)}/animelist?"
               + urllib.parse.urlencode({"fields": "list_status", "limit": 1000, "nsfw": "true"}))
        out = []
        for _ in range(20):
            data = _get_json(url, {"X-MAL-CLIENT-ID": self.client_id}, self.service)
            for row in data.get("data", []):
                node, st = row.get("node") or {}, row.get("list_status") or {}
                if node.get("id"):
                    out.append({"mal_id": str(node["id"]), "title": node.get("title", ""),
                                "status": st.get("status", ""), "watched": st.get("num_episodes_watched") or 0})
            url = (data.get("paging") or {}).get("next")
            if not url or not url.startswith(MAL_API):
                break
        return out

    def search(self, query):
        query = query.strip()
        # A pasted MyAnimeList link always finds exactly that show.
        link = re.search(r"myanimelist\.net/anime/(\d+)", query)
        if link:
            return [self._summary(self._get(f"/anime/{link.group(1)}", fields=MAL_SEARCH_FIELDS))]
        if len(query) < 3:
            raise MetadataError("type at least 3 letters to search MyAnimeList")
        # Without nsfw=true, MAL's API silently drops every show it marks as
        # NSFW (ecchi, hentai and more) even though the website lists them.
        data = self._get("/anime", q=query[:64], limit=50, nsfw="true", fields=MAL_SEARCH_FIELDS)
        return [self._summary(row["node"]) for row in data.get("data", [])]

    def details(self, mal_id):
        if not str(mal_id).isdigit():
            raise MetadataError("unknown MyAnimeList title")
        a = self._get(f"/anime/{mal_id}", fields=MAL_DETAIL_FIELDS)
        title, romaji, aliases = self._titles(a)
        fmt = "movie" if a.get("media_type") == "movie" else "series"
        episodes = a.get("num_episodes") or 0
        duration = a.get("average_episode_duration")
        return {
            "source": "mal", "source_id": str(a["id"]), "format": fmt,
            "media_type": a.get("media_type") or "",
            "title": title, "original_title": romaji if romaji != title else "",
            "aliases": aliases, "year": _year(a.get("start_date")), "date": a.get("start_date") or "",
            "overview": _clean_text(a.get("synopsis")),
            "poster": self._picture(a),
            "genres": [g["name"] for g in a.get("genres", [])],
            "rating": a.get("mean"), "rating_source": "MyAnimeList",
            "votes": a.get("num_scoring_users"),
            "mal_members": a.get("num_list_users"), "mal_rank": a.get("rank"),
            "popularity": a.get("num_list_users") or 0,
            "runtime": round(duration / 60) if duration else None,
            "studios": [s["name"] for s in a.get("studios", [])],
            "seasons": [] if fmt == "movie" else [{"number": 1, "episodes": episodes}],
            "episodes_total": episodes or None,
            "airing_status": MAL_STATUS.get(a.get("status"), ""),
            "links": {"mal": f"https://myanimelist.net/anime/{a['id']}"},
        }


def jikan_trailer(mal_id):
    """MyAnimeList's trailer for an anime, via the free Jikan API."""
    try:
        data = _get_json(f"{JIKAN_API}/anime/{int(mal_id)}", service="Jikan").get("data") or {}
    except (MetadataError, ValueError):
        return ""
    trailer = data.get("trailer") or {}
    if trailer.get("youtube_id"):
        return trailer["youtube_id"]
    m = re.search(r"/embed/([\w-]{11})", trailer.get("embed_url") or "")
    return m.group(1) if m else ""


# ------------------------------------------------------------- facade

def search(settings, item_type, query):
    query = (query or "").strip()
    if not query:
        return []
    if item_type == "anime":
        return MAL(settings["mal_client_id"]).search(query)
    media = "movie" if item_type == "movie" else "tv"
    return TMDB(settings["tmdb_api_key"]).search(query, media)


_twin_cache = _Cache(24 * 3600)
_alike_cache = _Cache(6 * 3600)


def tmdb_is_anime(r):
    """A TMDB search result or title that's Japanese animation - an anime, which
    the app always takes from MyAnimeList instead."""
    if r.get("source") != "tmdb":
        return False
    animated = 16 in (r.get("genre_ids") or []) or "Animation" in (r.get("genres") or [])
    return animated and r.get("language") == "ja"


def _plain(text):
    return norm_title(unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode())


def mal_matches(settings, r, limit=8):
    """MyAnimeList entries that could be the same anime as a TMDB title, best first."""
    if not settings.get("mal_client_id"):
        return []
    names = _unique([r.get("title"), r.get("original_title"), *(r.get("aliases") or [])])
    want = {_plain(n) for n in names if _plain(n)}
    film = r.get("format") == "movie" or str(r.get("source_id", "")).startswith("movie/")
    seen, scored = set(), []
    for name in [n for n in names if len(_plain(n)) >= 3][:2]:
        try:
            rows = search(settings, "anime", name)[:15]
        except MetadataError:
            continue
        for rank, m in enumerate(rows):
            if m["source_id"] in seen:
                continue
            seen.add(m["source_id"])
            mine = {_plain(x) for x in (m["title"], m.get("original_title"), *(m.get("aliases") or [])) if x}
            near = not r.get("year") or not m.get("year") or abs(m["year"] - r["year"]) <= 1
            same_kind = film == (m.get("media_kind") == "movie")
            scored.append(((bool(want & mine) and near and same_kind, bool(want & mine), near, same_kind, -rank), m))
    return [m for _, m in sorted(scored, key=lambda x: x[0], reverse=True)][:limit]


def mal_twin(settings, r):
    """The MyAnimeList entry for a TMDB anime: the same name, the same year
    (give or take one) and a film for a film. None when there isn't a clear one."""
    key = (r.get("source_id"), r.get("title"))
    hit = _twin_cache.get(key)
    if hit is not None:
        return hit or None
    names = {_plain(n) for n in (r.get("title"), r.get("original_title"), *(r.get("aliases") or [])) if n}
    film = r.get("format") == "movie" or str(r.get("source_id", "")).startswith("movie/")
    found = None
    for m in mal_matches(settings, r):
        mine = {_plain(x) for x in (m["title"], m.get("original_title"), *(m.get("aliases") or [])) if x}
        near = not r.get("year") or not m.get("year") or abs(m["year"] - r["year"]) <= 1
        if names & mine and near and film == (m.get("media_kind") == "movie"):
            found = m
            break
    _twin_cache.put(key, found or {})
    return found


def details(settings, item_type, source, source_id):
    """Full info for a search result, ready to store."""
    if source == "mal":
        item = MAL(settings["mal_client_id"]).details(source_id)
        _enrich_anime(settings, item)
        return item
    if source == "tmdb":
        return TMDB(settings["tmdb_api_key"]).details(source_id)
    raise MetadataError("unknown source")


def related(settings, item):
    """Titles related to one in your list: for anime, MyAnimeList's relations; for
    films, the rest of their series on TMDB. (TV spin-offs come from Gemini.)"""
    if item.get("source") == "mal" and settings.get("mal_client_id"):
        return MAL(settings["mal_client_id"]).related(item["source_id"])
    if item.get("format") == "movie" and item.get("tmdb_collection") and settings.get("tmdb_api_key"):
        own = item.get("source_id")
        return [r for r in TMDB(settings["tmdb_api_key"]).collection(item["tmdb_collection"])
                if r["source_id"] != own]
    return []


def _enrich_anime(settings, item):
    """Fill in what MAL's API lacks: a trailer, a wide backdrop and a TMDB match
    (TMDB is needed for the Netflix / HBO Max check)."""
    item["trailer"] = jikan_trailer(item["source_id"])
    if not settings.get("tmdb_api_key"):
        return
    try:
        tmdb = TMDB(settings["tmdb_api_key"])
        ref = tmdb.find_anime(item["aliases"], item["year"], item["format"])
        if not ref:
            return
        item["tmdb_ref"] = ref
        extra = tmdb.details(ref)
        item["backdrop"] = extra.get("backdrop", "")
        item["cast"] = extra.get("cast", [])
        if not item["trailer"]:
            item["trailer"] = extra.get("trailer", "")
        item["links"]["tmdb"] = extra["links"]["tmdb"]
    except MetadataError:
        pass


def test_keys(settings):
    """Check both keys; returns {"tmdb": msg-or-None, "mal": msg-or-None}."""
    out = {}
    try:
        TMDB(settings["tmdb_api_key"])._get("/configuration")
        out["tmdb"] = None
    except MetadataError as e:
        out["tmdb"] = str(e)
    try:
        MAL(settings["mal_client_id"])._get("/anime", q="naruto", limit=1)
        out["mal"] = None
    except MetadataError as e:
        out["mal"] = str(e)
    return out
