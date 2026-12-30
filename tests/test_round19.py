"""Round 19 (1.6): the whole app read again from the ground up. Titles that are only a number, a
year that's part of a name, later seasons on a page that counts on, what you chose never undone;
a player you closed stays closed, a busy list file doesn't lose your place, long shows play, two
episodes in one file; keys never sent to a phone, a file held by another program isn't damage,
kept episodes only deleted once moved, both computers' places kept; parties that survive a
dropped connection; less written and sent; favourites."""
import gzip
import http.client
import io
import json
import os
import socket
import tempfile
import threading
import time
import types
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

from watchlist import cdp, config, hlsfix, metadata, party, player, remote, scrape, subfinder, torrents, webplay, webtools
from watchlist.server import App, make_server, num, remote_listener
from watchlist.store import Busy, Store, new_item
from tests.fake_syncplay import FakeSyncplayServer

SITE = {"id": "s1", "name": "Site", "url": "https://site.test/search?q={title}"}


def wanted(name, year=None, kind="movie", season=1):
    return {"names": [name], "season": season, "kind": kind, "year": year, "part": None}


def series(source="mal", source_id="1", title="Show", seasons=((1, 12),), **more):
    return dict(new_item("anime" if source == "mal" else "tv", dict({
        "source": source, "source_id": source_id, "title": title,
        "seasons": [{"number": n, "episodes": e} for n, e in seasons]}, **more)), format="series")


class AppTest(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="wa-r19-"))
        self.app = App(self.dir)
        self.addCleanup(self.app.shutdown)


# ---- the right title

class NamesTest(unittest.TestCase):
    def test_a_title_that_is_only_a_number_or_common_words_is_found(self):
        for name in ("1917", "24", "The 100", "86", "Free!", "X"):
            self.assertGreaterEqual(scrape.score(name, wanted(name)), 90, name)
        self.assertGreaterEqual(scrape.score("The 100 Season 2", wanted("The 100", 2014, "tv", 2)), 90)
        self.assertLess(scrape.score("The 100 Season 3", wanted("The 100", 2014, "tv", 2)), scrape.MATCH_TO_PLAY)
        self.assertEqual(scrape.score("...", wanted("!!!")), 0)
        self.assertGreaterEqual(scrape.score("Doctor Who", wanted("Doctor Who (2005)", 2006, "tv")), 90)
        self.assertEqual(scrape.score("SPY×FAMILY", wanted("SPY x FAMILY", kind="tv")), 100)
        self.assertGreaterEqual(scrape.score("Watch 1917 Online Free", wanted("1917", 2019)), 90)
        for other, name in (("1918", "1917"), ("24 Hours", "24"), ("Free Guy", "Free!"), ("The 101", "The 100")):
            self.assertLess(scrape.score(other, wanted(name)), 40, other)

    def test_a_year_thats_part_of_the_name_tells_two_films_apart(self):
        found = [{"names": [n], "name": n, "url": n} for n in ("Blade Runner", "Blade Runner 2049")]
        best = scrape.best_entry(found, wanted("Blade Runner 2049", 2017))
        self.assertEqual((best[0]["name"], best[0]["score"]), ("Blade Runner 2049", 100))
        self.assertLess(best[1]["score"], scrape.MATCH_TO_PLAY)
        alike = [dict(b, score=100) for b in best]
        self.assertEqual(scrape.Scraper._by_year(alike, {"title": "Blade Runner", "year": 1982})["name"], "Blade Runner")
        pick = scrape.Scraper._by_year(alike, {"title": "Blade Runner 2049", "year": 2017})
        self.assertNotEqual((pick or {}).get("name"), "Blade Runner")

    def test_full_house_isnt_house(self):
        self.assertLess(scrape.score("Full House", wanted("House", kind="tv")), 90)
        self.assertEqual(scrape.score("House Full Episodes", wanted("House", kind="tv")), 100)

    def test_the_right_seasons_subtitles_come_first(self):
        item = series("tmdb", "tv/1", "Show", ((1, 10), (2, 10)), year=2018)
        item["seasons"][1]["year"] = 2020
        subs = [{"name": "Show", "release": f"Show.S0{s}E03.WEB", "season": s, "episode": 3, "downloads": 5, "year": y}
                for s, y in ((1, 2018), (2, 2020))]
        self.assertEqual(subfinder.rank(item, 2, 3, subs)[0]["season"], 2)


class FinderTest(unittest.TestCase):
    def setUp(self):
        self.s = scrape.Scraper(tempfile.mkdtemp())
        self.item = dict(series("tmdb", "tv/9", "One Piece", ((1, 61), (2, 16))), id="i")

    def test_a_later_season_on_a_page_that_counts_on(self):
        eps = {(None, n): f"https://s.test/op/ep-{n}" for n in range(1, 201)}
        idx = {"eps": eps, "final": "https://s.test/op", "itself": False, "cached": False}
        with mock.patch.object(self.s, "_episode_index", return_value=idx):
            entry = {"url": "https://s.test/op", "name": "One Piece"}
            self.assertEqual(self.s._episode_on(SITE, self.item, entry, 2, 2, 3, 64)[0], "https://s.test/op/ep-64")
            # (a page named as the season itself numbers its own)
            entry = {"url": "https://s.test/op2", "name": "One Piece Season 2"}
            self.assertEqual(self.s._episode_on(SITE, self.item, entry, 2, 2, 3, 64)[0], "https://s.test/op/ep-3")

    def test_a_seasons_own_page_with_a_special_more_is_numbered_from_1(self):
        item = dict(series("tmdb", "tv/9", "Show", ((1, 12), (2, 12))), id="i")
        entry = {"url": "https://s.test/op", "name": "Show"}
        for top, want in ((13, "ep-3"), (24, "ep-15")):
            idx = {"eps": {(None, n): f"https://s.test/op/ep-{n}" for n in range(1, top + 1)}, "final": "https://s.test/op", "itself": False, "cached": False}
            with mock.patch.object(self.s, "_episode_index", return_value=idx):
                self.assertTrue(self.s._episode_on(SITE, item, entry, 2, 2, 3, 15)[0].endswith(want), top)

    def test_what_a_search_called_off_half_read_isnt_kept(self):
        stop = threading.Event()
        stop.set()
        webtools.carried(lambda: self.s._remember("i", SITE, episodes={"1:3": "guess"}), stop)()
        self.assertFalse(self.s.remembered("i", SITE))
        off = threading.Event()
        self.s.render, self.s.can_render = (lambda url: off.set()), (lambda: True)          # (called off while it waited its turn)
        with self.assertRaises(scrape.ScrapeError):
            webtools.carried(lambda: self.s._renderer()("https://s.test/"), off)()

    def test_the_title_you_choose_isnt_undone_by_a_lookup_already_going_on(self):
        self.s._remember("i", SITE, entries={"2": {"url": "wrong", "name": "W"}})
        started, chosen = threading.Event(), threading.Event()

        def slow(*a, **k):
            started.set()
            chosen.wait(5)
            return "https://s.test/wrong/ep-3", {}, "wrong"
        with mock.patch.object(self.s, "_episode_on", side_effect=slow), \
                mock.patch.object(self.s, "_entry", return_value=({"url": "wrong", "name": "W", "score": 90}, [])):
            t = threading.Thread(target=self.s.episode_page, args=(SITE, self.item, 2, 3))
            t.start()
            started.wait(5)
            self.s.pin_entry(self.item, SITE, "right")
            chosen.set()
            t.join(5)
        mem = self.s.remembered("i", SITE)
        self.assertEqual((mem["entries"]["2"]["url"], mem["episodes"]), ("right", {}))

    def test_a_page_that_didnt_answer_isnt_written_down(self):
        with mock.patch.object(self.s, "_episodes", return_value=({}, "https://s.test/op", scrape.parse("", "https://s.test/op"), "")), \
                mock.patch.object(self.s, "_entry", return_value=({"url": "https://s.test/op", "name": "One Piece", "score": 95}, [])), \
                mock.patch.object(scrape, "_episode_button", return_value=""), mock.patch.object(scrape, "_tmdb_watch", return_value=None):
            url, _, _ = self.s.episode_page(SITE, self.item, 1, 3)
        self.assertIn("ep=3", url)                                   # (tried...)
        self.assertFalse((self.s.remembered("i", SITE) or {}).get("episodes"))          # (...not remembered)

    def test_the_first_clear_match_isnt_kept_waiting_by_the_titles_other_name(self):
        def fetch(url, **k):
            if "slow" in url:
                time.sleep(3)
                return "", url
            return '<a href="/anime/one-piece">One Piece</a>', url
        item = dict(self.item, original_title="slow name")
        with mock.patch.object(scrape, "fetch", side_effect=fetch):
            t = time.time()
            ranked = self.s.search(SITE, item, 1)
        self.assertEqual(ranked[0]["name"], "One Piece")
        self.assertLess(time.time() - t, 2)

    def test_a_results_page_with_nothing_on_it_yet_is_looked_at_again(self):
        pages = ['<a href="/latest">Episode</a>', '<a href="/anime/one-piece">One Piece</a>']
        self.s.can_render, seen = (lambda: True), []

        def render(url, cards=False):
            seen.append(url)
            return pages[min(len(seen), 2) - 1], url
        self.s.render = render
        with mock.patch.object(scrape, "fetch", return_value=("", "https://site.test/search")):
            self.assertEqual(self.s.search(SITE, self.item, 1)[0]["name"], "One Piece")
        self.assertEqual(len(seen), 2)

    def test_once_a_server_plays_the_others_stop_looking(self):
        stop, seen = threading.Event(), []
        run = webtools.carried(lambda: (stop.set(), seen.append(webtools.stopped())), stop)
        self.assertFalse(webtools.stopped())
        run()
        self.assertEqual((seen, webtools.stopped()), ([True], False))
        # (one look-up inside another: called off still, once the inner one is done)
        webtools.carried(lambda: (webtools.carried(lambda: None)(), seen.append(webtools.stopped())), stop)()
        self.assertEqual(seen, [True, True])

    def test_no_sub_button_and_a_video_already_there_is_that_video(self):
        now = time.time()
        self.assertTrue(webtools.no_such_button({}, [("v", {}, now - 8)], now - 9))
        self.assertFalse(webtools.no_such_button({}, [("v", {}, now - 1)], now - 7))
        self.assertFalse(webtools.no_such_button({"clicked_at": now}, [("v", {}, now - 9)], now - 30))
        self.assertTrue(webtools.waited_enough(None, {}, [("v", {}, now - 9)], now - 10))
        self.assertFalse(webtools.waited_enough({"label": "HD-1"}, {"clicked_at": now}, [("v", {}, now - 9)], now - 10))

    def test_a_page_that_got_stuck_is_opened_once_more(self):
        item, good = dict(series(), id="i"), {"url": "https://cdn.test/v.m3u8", "headers": {}, "subs": [], "servers": []}
        for servers, opens in (([], 2), ([{"label": "HD-1", "kind": "sub", "on": True}], 1)):
            s, asked = scrape.Scraper(tempfile.mkdtemp()), []

            def catch(url, click=None):
                asked.append((click or {}).get("label"))
                return good if len(asked) > 1 else {"url": "", "headers": {}, "subs": [], "servers": servers, "gave_up": True}
            s.catch, s.can_catch = catch, lambda: True
            with mock.patch.object(s, "episode_page", return_value=("https://s.test/ep-1", [], "e")), \
                    mock.patch.object(scrape, "fetch", return_value=("<html></html>", "https://s.test/ep-1")), \
                    mock.patch.object(scrape, "qualities", return_value=[]), mock.patch.object(s, "_check_caught", side_effect=lambda *a, **k: dict(good, referer="")):
                try:
                    s.resolve(SITE, item, 1, 1)
                except scrape.ScrapeError:
                    pass
            self.assertEqual([a for a in asked[:2] if a in ("Sub", None)], ["Sub", None][:opens], servers)

    def test_a_search_page_with_nothing_on_it_yet_is_waited_for(self):
        links = iter([0, 0, 0, 60, 60, 60])

        class Page:
            loaded = threading.Event()

            def go(self, url):
                self.loaded.set()

            def run(self, js):
                if "getElementsByTagName" in js:
                    return next(links)
                return "https://s.test/search" if js == "location.href" else "<html>results</html>" if "outerHTML" in js else None

            def close(self):
                pass
        got = cdp.render("https://s.test/search", settle=0.3, open_page=lambda *a, **k: Page(), cards=True)
        self.assertEqual((got[0], next(links)), ("<html>results</html>", 60))         # (read once they were there and settled)
        self.assertFalse(webtools.still_empty(0, False))                               # (an episode's page: as before)

    def test_a_server_that_gives_a_playlist_and_no_video_is_known(self):
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        stop = threading.Event()

        class Site(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                name = self.path.strip("/")
                if name.startswith("refused"):
                    self.send_error(403)
                    return
                if name.startswith("busy"):
                    self.send_error(429)
                    return
                body = (b"#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n/low\n#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=9,BANDWIDTH=5\n/%s\n" % name.split("-")[1].split(".")[0].encode()
                        if name.startswith("master") else b"#EXTM3U\n#EXTINF:4,\n/piece-%s\n" % name.encode() if name in ("good", "dead", "low") else b"x" * 200000)
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                if name in ("piece-dead", "piece-low", "dead.mp4"):
                    self.wfile.write(body[:900])
                    self.wfile.flush()
                    stop.wait(5)                              # (and nothing more)
                    return
                self.wfile.write(body)
        server = ThreadingHTTPServer(("127.0.0.1", 0), Site)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.addCleanup(stop.set)
        at = f"http://127.0.0.1:{server.server_address[1]}/"
        for name, comes in (("master-good.m3u8", True), ("master-dead.m3u8", False), ("master-good", True), ("master-dead", False),
                            ("film.mp4", True), ("dead.mp4", False), ("refused.m3u8", True), ("busy.m3u8", False)):
            self.assertIs(scrape.video_comes(at + name, {}, within=1), comes, name)
        self.assertFalse(scrape.video_comes("http://127.0.0.1:9/x.m3u8", {}, within=1))

    def test_a_piece_thats_never_answered_or_stops_half_way_is_asked_for_again(self):
        """The player waits for ever on a request its server leaves unanswered; through the app it doesn't."""
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        piece, asked, stop = bytes(range(256)) * 2000, [], threading.Event()

        class Site(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                n = sum(1 for p, _ in asked if p == self.path)
                asked.append((self.path, self.headers.get("Range")))
                if self.path == "/silent" and n == 0:
                    stop.wait(5)
                    return
                at = int((self.headers.get("Range") or "bytes=0-").split("=")[1].split("-")[0]) if self.path != "/nor" else 0
                self.send_response(206 if at else 200)
                self.send_header("Content-Length", str(len(piece) - at))
                self.end_headers()
                if self.path in ("/half", "/nor", "/cut") and n == 0:
                    self.wfile.write(piece[at:300000])
                    self.wfile.flush()
                    if self.path != "/cut":
                        stop.wait(5)
                    return
                self.wfile.write(piece[at:])
        server = ThreadingHTTPServer(("127.0.0.1", 0), Site)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        for undo in (server.server_close, server.shutdown, stop.set):
            self.addCleanup(undo)
        base = f"http://127.0.0.1:{server.server_address[1]}"
        sid = hlsfix.local_url("http://127.0.0.1:1/hls/t", base + "/v.m3u8", {}, "").split("/")[5]
        with mock.patch.object(hlsfix, "ANSWER", 0.4):
            for path in ("/fine", "/silent", "/half", "/cut", "/nor"):
                self.assertEqual(hlsfix.serve(sid, base + path, "b")[1], piece, path)
        self.assertRegex([r for p, r in asked if p == "/half"][1], r"^bytes=[1-9]\d+-$")           # (from where it was)

    def test_sub_pressed_counts_when_the_pages_list_was_told_before_it(self):
        """FLCL on Miruro, from its dub: the list still said "dub", so its sub was thrown away."""
        dub = [{"label": "sun DL", "kind": "dub", "on": True, "frame": ""}, {"label": "bee", "kind": "dub", "on": False, "frame": ""}]
        both = [dict(dub[0]), {"label": "sun S-SUB", "kind": "sub", "on": False, "frame": ""}]
        item = dict(series(source_id="227", title="FLCL", seasons=((1, 6),)), id="i1")
        page = "https://site.test/watch/flcl?ep=1"

        def played(catches, track="sub", skip=()):
            with tempfile.TemporaryDirectory() as tmp:
                scraper, opened = scrape.Scraper(Path(tmp) / "m.json"), []
                scraper.render = None

                def catch(url, click=None):
                    opened.append((click or {}).get("label", "") + ("clean" if webtools._clean() else ""))
                    return dict({"headers": {}, "subs": []}, **catches[min(len(opened), len(catches)) - 1])
                scraper.catch = catch
                with mock.patch.object(scraper, "episode_page", lambda *a: (page, {"url": page, "name": "FLCL"}, [])), \
                        mock.patch.object(scraper, "_check_caught", lambda caught, headers, *a: {
                            "url": caught["url"], "referer": page, "headers": {}, "servers": caught.get("servers") or [], "qualities": []}), \
                        mock.patch.object(scrape, "site_subtitles", lambda *a, **k: []), \
                        mock.patch.object(scrape, "fetch", lambda url, **k: ("<html><body>x</body></html>", url)):
                    got = scraper.resolve(SITE, item, 1, 1, track=track, skip=skip)
                return got["url"][-5:], (got["stream"] or {}).get("kind"), opened
        sub, dubbed = "https://v.test/s.mp4", "https://v.test/d.mp4"
        self.assertEqual(played([{"url": sub, "servers": dub, "pressed": True, "old_list": True}]), ("s.mp4"[-5:], "sub", ["Sub"]))
        # (nothing pressed and it says dub: that's what it remembers playing - opened without that)
        self.assertEqual(played([{"url": ""}, {"url": dubbed, "servers": dub}, {"url": sub, "servers": [dict(both[1], on=True)]}]), ("s.mp4", "sub", ["Sub", "", "clean"]))
        # (still the dub: the sub server it lists is pressed)
        self.assertEqual(played([{"url": dubbed, "servers": both}, {"url": dubbed, "servers": both}, {"url": sub, "pressed": True}])[:2], ("s.mp4", "sub"))
        # (a title that only has a dub plays it, and says so)
        self.assertEqual(played([{"url": dubbed, "servers": dub}])[:2], ("d.mp4", "dub"))
        now = time.time()
        self.assertTrue(webtools.list_is_old({"clicked_at": now, "servers_at": now - 1}))
        self.assertFalse(webtools.list_is_old({"clicked_at": now - 2, "servers_at": now}))
        self.assertFalse(webtools.list_is_old({"servers_at": now}))
        stuck = {"clicked_at": now - 11}
        self.assertTrue(webtools.press_again({"label": "Dub", "kind": "dub", "exact": True}, stuck, []))
        stuck["clicked_at"] = now - 11
        self.assertFalse(webtools.press_again({"label": "Dub", "kind": "dub", "exact": True}, stuck, []))      # (once)
        self.assertFalse(webtools.press_again({"label": "HD-2", "kind": "sub"}, {"clicked_at": now - 11}, []))

    def test_a_page_whose_connection_drops_is_opened_again_at_once(self):
        def opened(answers):
            page = cdp._Page.__new__(cdp._Page)
            page.session, page.loaded, asked = "s", threading.Event(), []
            page.b = types.SimpleNamespace(call=lambda method, params, session: asked.append(params["url"]) or answers[len(asked) - 1])
            with mock.patch.object(cdp.time, "sleep"):
                page.go("https://s.test/1")
            return len(asked)
        dropped = {"errorText": "net::ERR_QUIC_PROTOCOL_ERROR"}
        self.assertEqual(opened([{}]), 1)
        self.assertEqual(opened([dropped, {}]), 2)
        self.assertEqual(opened([dropped] * 3), 3)
        self.assertEqual(opened([{"errorText": "net::ERR_ABORTED"}]), 1)       # (a download: not a failure)

    def test_a_title_page_that_couldnt_be_opened_isnt_kept_as_having_no_episodes(self):
        raw = "<html><body>" + "<p>Episode list loading</p>" * 40 + "</body></html>"
        full = "<html><body>" + "".join(f'<a href="/anime/x/{n}">Episode {n}</a>' for n in range(1, 13)) + "</body></html>"
        error = ("<html></html>", "chrome-error://chromewebdata/")
        site = {"id": "s1", "name": "S", "url": "https://s.test"}
        item = {"id": "i1", "type": "anime", "title": "X", "source": "mal", "format": "series"}
        entry = {"url": "https://s.test/anime/x", "name": "X", "score": 100}
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(scrape.time, "sleep"), \
                mock.patch.object(scrape, "fetch", lambda url, **k: (raw, url)):
            for pages, found in (([error, error, (full, entry["url"])], 12), ([error] * 3, 0)):
                scraper = scrape.Scraper(Path(tmp) / f"{found}.json")
                answers = list(pages)
                scraper.render = lambda url, **k: answers.pop(0)
                scraper._begin("i1", site)
                self.assertEqual(len(scraper._episode_index(site, item, entry, None)["eps"]), found)
            self.assertTrue(scraper._here.unsure)
            answers = [(full, entry["url"])]                          # (nothing kept: read again, and there)
            self.assertEqual(len(scraper._episode_index(site, item, entry, None)["eps"]), 12)

    def test_the_browsers_own_error_page_is_opened_again(self):
        self.assertLess(webtools.CLICK_JS.index("location.protocol"), webtools.CLICK_JS.index("nothing-to-click"))
        error = {"where": {"href": "chrome-error://chromewebdata/", "marked": 0}, "no_click": True}
        self.assertFalse(webtools.failed_page(error, []))             # (it may try again by itself, a moment)
        error["failed_at"] = time.time() - 2
        self.assertTrue(webtools.failed_page(error, []))
        self.assertEqual(error, {"reloads": 1})                       # (its "no Sub here" isn't the site's)
        for _ in range(2):
            error.update(where={"href": "chrome-error://chromewebdata/"}, failed_at=time.time() - 2)
            again = webtools.failed_page(error, [])
        self.assertFalse(again)                                       # (twice, then it's the site)
        self.assertFalse(webtools.came_to_nothing(error, [], time.time() - 9))
        error["failed_at"] = time.time() - 6
        self.assertTrue(webtools.came_to_nothing(error, [], time.time() - 9))
        self.assertFalse(webtools.failed_page({"where": {"href": "https://s.test/1"}, "failed_at": 1}, []))
        now = time.time()
        self.assertTrue(webtools.came_to_nothing({"gave_up": True}, [], now - 16))
        self.assertTrue(webtools.came_to_nothing({"clicked_at": now - 9}, [], now - 11, True))       # (Sub pressed, nothing since)
        self.assertFalse(webtools.came_to_nothing({"clicked_at": now - 4}, [], now - 11, True))
        self.assertFalse(webtools.came_to_nothing({"clicked_at": now - 9}, [], now - 11))              # (a server you chose: longer)
        for opts, found, since in (({}, [], 16), ({"gave_up": True}, [("v", {}, now)], 16), ({"gave_up": True}, [], 9),
                                   ({"gave_up": True, "servers": {"x": 1}}, [], 16)):
            self.assertFalse(webtools.came_to_nothing(opts, found, now - since))

    def test_a_connection_cut_half_way_is_the_sites_trouble(self):
        r = mock.MagicMock()
        r.__enter__.return_value.read.side_effect = http.client.IncompleteRead(b"x")
        with mock.patch("urllib.request.urlopen", return_value=r), self.assertRaises(scrape.ScrapeError):
            scrape.fetch("https://s.test/")

    def test_one_broken_link_isnt_the_end_of_the_page(self):
        page = scrape.parse('<a href="/ep-1">Episode 1</a><a href="https://[object Object]/x">?</a><a href="/ep-2">Episode 2</a>', "https://s.test/")
        self.assertEqual([x["href"] for x in page.links if x["href"]], ["https://s.test/ep-1", "https://s.test/ep-2"])

    def test_a_playlist_that_moved_has_its_pieces_beside_where_it_is(self):
        class Moved(io.BytesIO):
            def geturl(self):
                return "https://cdn2.test/real/v.m3u8"
        hlsfix._streams["r19"] = {"headers": {}, "at": time.time()}
        with mock.patch.object(hlsfix, "_open", return_value=Moved(b"#EXTM3U\n#EXTINF:4,\npiece.jpg\n")):
            _, body = hlsfix.open_piece("r19", "https://cdn.test/v.m3u8", "http://127.0.0.1:1/hls/t")
        self.assertIn(b"cdn2.test%2Freal%2Fpiece.jpg", body)


# ---- playing

class PlayTest(AppTest):
    def test_a_long_show_goes_to_the_player_as_a_playlist(self):
        entries = [{"path": f"D:/Shows/A very long folder name indeed/Show - {n:03d}.mkv", "key": f"1:{n}", "label": f"E{n}"} for n in range(1, 401)]
        s = player.Session("mpv", "x", entries, start=60, first=3, extra_args=player.script_args(False))
        args = s.command()
        self.addCleanup(lambda: Path(s._listing).unlink(missing_ok=True))
        self.assertLess(len(" ".join(args)), 8000)
        self.assertIn("--playlist-start=3", args)
        self.assertIn("--script-opts-append=watchlist-start=60", args)

    def test_a_save_that_fails_is_tried_again_and_the_player_still_followed(self):
        calls, busy = [], [True]

        def save(*a):
            calls.append(a)
            if busy[0]:
                raise Busy("held")
        s = player.Session("mpv", "x", [{"path": "a", "key": "1:1"}], on_progress=save, on_finished=save)
        s.pos, s.dur = 100.0, 1400.0
        s._save(force=True)                                     # (doesn't raise)
        s.pos = 1390.0
        s._wrap_up_current()
        self.assertEqual(len(s._untold), 1)
        busy[0], s._untold_at = False, 0
        s._save(force=True)
        self.assertEqual((s._untold, calls[-2][1]["key"]), ([], "1:1"))

    def test_a_player_you_close_while_it_loads_stays_closed(self):
        item = self.app.store.add(series())
        found = {"url": "https://cdn.test/v.m3u8", "referer": "", "headers": {}, "page": "p", "entry": {"url": "e"},
                 "stream": {"id": "a", "label": "HD-1", "kind": "sub"}}
        session = mock.Mock(ended=True)
        session.closed_by_you.return_value = True
        with mock.patch.object(self.app, "_video_sites", return_value=[SITE]), mock.patch.object(self.app, "_episode_video", return_value=(SITE, found)), \
                mock.patch.object(player, "find_mpv", return_value="mpv"), mock.patch.object(self.app, "_session", return_value=session), \
                mock.patch.object(self.app.player, "play") as play, mock.patch.object(self.app, "_web_started", return_value=(False, "closed")), \
                mock.patch.object(self.app.scraper, "resolve") as again:
            got = self.app.play_scraped(item, {"season": 1, "episode": 1})
        self.assertTrue(got["superseded"])
        self.assertEqual((play.call_count, again.call_count), (1, 0))       # (not the next server in its place)

    def test_something_else_played_meanwhile_isnt_replaced(self):
        item = self.app.store.add(series())
        found = {"url": "https://cdn.test/v.m3u8", "referer": "", "headers": {}, "page": "p", "entry": {}, "stream": {"id": "a", "label": "HD-1", "kind": "sub"}}
        session = mock.Mock(ended=False)
        session.closed_by_you.return_value = False

        def started(s, ready=None):
            self.app._play_seq += 1                                 # (a file of yours played while it loads)
            return False, "slow"
        with mock.patch.object(self.app, "_video_sites", return_value=[SITE]), mock.patch.object(self.app, "_episode_video", return_value=(SITE, found)), \
                mock.patch.object(player, "find_mpv", return_value="mpv"), mock.patch.object(self.app, "_session", return_value=session), \
                mock.patch.object(self.app.player, "play") as play, mock.patch.object(self.app, "_web_started", side_effect=started):
            self.assertTrue(self.app.play_scraped(item, {"season": 1, "episode": 1})["superseded"])
        self.assertEqual(play.call_count, 1)

    def test_another_site_plays_it_when_the_first_ones_server_is_dead(self):
        """The Ramparts of Ice, episode 8: AnikotoTV's servers gave their playlist and no video, one
        after another, while Miruro had it all along."""
        item = self.app.store.add(series(title="Ramparts"))
        sites = [dict(SITE, id=n, name=n) for n in ("AnikotoTV", "AniZone", "Miruro")]
        self.app.START_WAIT, self.app.LOOK_LATE, self.app.CHOSEN_WAIT = 0, 0.2, 0.3
        opened, asked = [], []

        def play(plan, starts, **body):
            """plan: site -> (seconds, "ok", "silent" or None); starts: the sites whose video starts."""
            opened.clear(), asked.clear(), self.app._online_found.clear()

            def resolve(site, *a, skip=(), **k):
                asked.append((site["name"], tuple(skip)))
                secs, how = plan[site["name"]]
                time.sleep(secs)
                if not how:
                    raise scrape.ScrapeError("not there", missing="title")
                return {"url": f"https://{site['name']}.test/{len(skip)}.m3u8", "referer": "", "headers": {}, "page": "p", "entry": {"url": "e"},
                        "stream": {"id": f"s{len(skip)}", "label": f"HD-{len(skip)}", "kind": "sub"}, **({"silent": True} if how == "silent" else {})}

            def session(mpv, item, entries, *a, first=0, **k):
                opened.append(entries[first]["path"].split("/")[2].split(".")[0])
                s = mock.Mock(ended=False, index=0, pos=1 if opened[-1] in starts else None)
                s.closed_by_you.return_value = False
                return s
            real = self.app._web_started
            with mock.patch.object(self.app, "_video_sites", return_value=sites), mock.patch.object(self.app.scraper, "resolve", side_effect=resolve), \
                    mock.patch.object(player, "find_mpv", return_value="mpv"), mock.patch.object(self.app, "_session", side_effect=session), \
                    mock.patch.object(self.app.player, "play"), mock.patch.object(self.app, "_online_extras"), mock.patch.object(self.app, "_link_around"), \
                    mock.patch.object(self.app, "_web_started", side_effect=lambda s, ready=None: real(s, wait=0.4, ready=ready)), \
                    mock.patch.object(self.app, "_playable", side_effect=lambda f: f["url"]), \
                    mock.patch.object(self.app, "title_check", return_value=None):
                return self.app.play_scraped(item, dict({"season": 1, "episode": 1}, **body))
        # (the first to be found has no video coming: not opened at all)
        got = play({"AnikotoTV": (0, "silent"), "AniZone": (9, "ok"), "Miruro": (0.3, "ok")}, ["Miruro"])
        self.assertEqual((got["site"], opened), ("Miruro", ["Miruro"]))
        # (it's opened and doesn't start: the site that has it by then, not its three other servers first)
        got = play({"AnikotoTV": (0, "ok"), "AniZone": (0, None), "Miruro": (0.4, "ok")}, ["Miruro"])
        self.assertEqual((got["ok"], got["site"], opened), (True, "Miruro", ["AnikotoTV", "Miruro"]))
        self.assertEqual(got["instead"], "AnikotoTV couldn't play it just now - playing it from Miruro instead")
        self.assertEqual(self.app._online_found[(item["id"], "1:1")][0]["name"], "Miruro")
        # (the site you chose is slow: another joins in, and you're told)
        got = play({"AnikotoTV": (3, "ok"), "AniZone": (0, None), "Miruro": (0, "ok")}, ["Miruro"], site="AnikotoTV")
        self.assertEqual((got["site"], got["instead"]), ("Miruro", "AnikotoTV was taking too long - playing it from Miruro instead"))
        # (...and has it in time: the others aren't even asked)
        got = play({"AnikotoTV": (0, "ok"), "AniZone": (0, "ok"), "Miruro": (0, "ok")}, ["AnikotoTV"], site="AnikotoTV")
        self.assertEqual((got["site"], got["instead"], asked), ("AnikotoTV", "", [("AnikotoTV", ())]))
        # (no other site has it: its next server)
        got = play({"AnikotoTV": (0, "ok"), "AniZone": (0, None), "Miruro": (0, None)}, [])
        self.assertFalse(got["ok"])
        self.assertEqual([s for n, s in asked if n == "AnikotoTV"][:3], [(), ("s0",), ("s0", "s1")])
        # (a silent server is still tried when there's nothing else)
        got = play({"AnikotoTV": (0, "silent"), "AniZone": (0, None), "Miruro": (0, None)}, ["AnikotoTV"])
        self.assertEqual((got["ok"], got["site"]), (True, "AnikotoTV"))

    def test_a_video_the_player_sits_waiting_for_goes_through_the_app(self):
        found = {"url": "https://cdn.test/v.m3u8", "headers": {}, "referer": "https://s.test/"}
        s = mock.Mock(ended=False, index=0, pos=None, paused=False, stalled=False, stall_seen=0, start_at=90, item_id="i")
        entry = {"key": "1:1", "path": found["url"], "web": True}
        s.current.side_effect = lambda: entry
        s.position.side_effect = lambda: s.pos
        s.swap.side_effect = lambda e, at: entry.update(path=e["path"])
        self.app.STALLED = 0.3
        self.app._online_found[("i", "1:1")] = (SITE, found, time.time())
        watching = threading.Thread(target=self.app._watch_stalls, args=(s,), daemon=True)
        watching.start()
        self.addCleanup(setattr, s, "ended", True)

        def soon(what):
            end = time.time() + 6
            while not what() and time.time() < end:
                time.sleep(0.05)
            return what()
        self.assertTrue(soon(lambda: s.swap.called))                        # (never started: from where it was to start)
        self.assertEqual((s.swap.call_args[0][1], "/hls/" in entry["path"]), (90, True))
        s.pos, entry["key"], entry["path"] = 700, "1:2", "https://cdn.test/2.m3u8"
        self.app._online_found[("i", "1:2")] = (SITE, found, time.time())
        time.sleep(1.2)
        self.assertEqual(s.swap.call_count, 1)                                # (playing: left alone)
        s.stalled, s.stall_seen = True, time.monotonic()
        self.assertTrue(soon(lambda: s.swap.call_count == 2))
        self.assertEqual(s.swap.call_args[0][1], 700)
        entry["key"], s.pos, s.stalled = "1:3", None, False                   # (one still being looked for: waited for)
        time.sleep(1.2)
        self.assertEqual(s.swap.call_count, 2)

    def test_you_are_told_when_another_site_plays_it(self):
        item = self.app.store.add(series(title="FLCL"))
        sites = [dict(SITE, id=n, name=n) for n in ("AniZone", "AnikotoTV")]
        video = {"url": "https://cdn.test/v.m3u8", "referer": "", "headers": {}, "page": "p", "entry": {"url": "e"},
                 "stream": {"id": "a", "label": "HD-1", "kind": "sub"}}
        session = mock.Mock(ended=False)

        def played(error, site="AniZone"):
            self.app._online_found.clear()

            def resolve(s, *a, **k):
                if s["name"] == "AniZone" and error:
                    raise error
                return dict(video)
            with mock.patch.object(self.app, "_video_sites", return_value=sites), mock.patch.object(self.app.scraper, "resolve", side_effect=resolve), \
                    mock.patch.object(player, "find_mpv", return_value="mpv"), mock.patch.object(self.app, "_session", return_value=session), \
                    mock.patch.object(self.app.player, "play"), mock.patch.object(self.app, "_web_started", return_value=(True, "")), \
                    mock.patch.object(self.app, "_online_extras"), mock.patch.object(self.app, "_link_around"), \
                    mock.patch.object(self.app, "title_check", return_value=None):
                return self.app.play_scraped(item, {"season": 1, "episode": 1, "site": site})
        got = played(scrape.ScrapeError("nothing that looks like it", missing="title"))
        self.assertEqual((got["site"], got["instead"]), ("AnikotoTV", "AniZone doesn't have FLCL - playing it from AnikotoTV instead"))
        self.assertIn("doesn't have FLCL", str(session.send.call_args_list))          # (in the player too)
        self.assertIn("doesn't have this episode", played(scrape.ScrapeError("x", missing="episode"))["instead"])
        self.assertIn("couldn't play it just now", played(scrape.ScrapeError("timed out"))["instead"])
        self.assertEqual(played(None)["instead"], "")
        self.assertEqual(played(scrape.ScrapeError("x", missing="title"), site="AnikotoTV")["instead"], "")     # (the one chosen has it)

    def test_a_dub_chosen_before_that_isnt_out_plays_the_sub(self):
        from watchlist.server import OnlineError
        item, asked = self.app.store.add(series()), []
        self.app._online_track[item["id"]] = "dub"

        def video(item, s, e, track="", **k):
            asked.append(track)
            raise OnlineError("no dub" if track else "stop here")
        with mock.patch.object(self.app, "_video_sites", return_value=[SITE]), mock.patch.object(self.app, "_episode_video", side_effect=video):
            self.assertEqual(self.app.play_scraped(item, {"season": 1, "episode": 1})["error"], "stop here")
            self.assertEqual(asked, ["dub", ""])
            self.app.play_scraped(item, {"season": 1, "episode": 1, "track": "dub"})
        self.assertEqual(asked, ["dub", "", "dub"])               # (asked for now: said when there's none)

    def test_season_0_is_a_season(self):
        self.assertEqual((num(0, 2), num(None, 2), num("", None, 3), num("0")), (0, 2, 3, 0))

    def test_two_episodes_in_one_file_are_watched_together(self):
        item = self.app.store.add(series())
        self.app._finished_entry(item["id"], {"key": "1:1", "covers": [(1, 1), (1, 2)]})
        self.assertEqual(self.app.store.get(item["id"])["progress"], {"season": 1, "episode": 3})

    def test_every_linked_episode_stays_linked(self):
        item = self.app.store.add(series())
        for n in range(1, 6):
            self.app._online_linked(item, f"1:{n}", SITE)           # (each time with the title as it was at the start)
        self.assertEqual(len(self.app.store.get(item["id"])["online_links"]), 5)


# ---- your list and files

class ListTest(AppTest):
    def test_a_cover_that_cant_be_reached_has_another(self):
        """MyAnimeList's picture server can't be reached from some networks: AniList's cover, asked for once."""
        mal = "https://cdn.myanimelist.net/images/anime/%s.jpg"
        self.app.store.add(series(source_id="227", title="FLCL", poster=mal % "1/2l"))
        metadata.MAL._picture({"id": 5, "main_picture": {"large": mal % "3/4l"}})           # (a search result, not in the list)
        asked = []

        def anilist(ids):
            asked.append(set(ids))
            return {"227": "https://s4.anilist.co/flcl.jpg", "5": ""}
        urls = [mal % "1/2l", mal % "3/4l", mal % "9/9l", "https://evil.test/x.jpg", 7]
        with mock.patch.object(metadata, "anilist_covers", side_effect=anilist):
            for _ in range(2):
                self.assertEqual(self.app.covers(urls), {"covers": {mal % "1/2l": "https://s4.anilist.co/flcl.jpg"}})
        self.assertEqual(asked, [{"227", "5"}])
        with mock.patch.object(metadata, "anilist_covers", return_value={}):                 # (AniList not reached: nothing kept)
            self.app.store.add(series(source_id="6", title="Trigun", poster=mal % "6/6l"))
            self.assertEqual(self.app.covers([mal % "6/6l"]), {"covers": {}})
        with mock.patch.object(metadata, "anilist_covers", return_value={"6": "https://s4.anilist.co/t.jpg"}):
            self.assertEqual(len(self.app.covers([mal % "6/6l"])["covers"]), 1)

    def test_a_place_saved_here_before_the_other_computers_isnt_lost(self):
        shared = self.dir / "cloud" / "watchlist.json"
        shared.parent.mkdir()
        a, b = (Store(shared, self.dir / x / "local.json") for x in "ab")
        item = a.add(series())
        b.get(item["id"])
        at = time.time()
        with mock.patch("watchlist.store.CHECK_EVERY", 0):
            b.get(item["id"])
            old = shared.read_bytes()
            a.update(item["id"], {"positions": {"1:1": {"pos": 5, "dur": 9, "at": at}}})
            shared.write_bytes(old)                               # (b hasn't got it yet, and saves its own)
            b._seen = None
            b.update(item["id"], {"positions": {"1:2": {"pos": 6, "dur": 9, "at": at + 1}}})
            a._seen = None
            self.assertEqual(sorted(a.get(item["id"])["positions"]), ["1:1", "1:2"])
            self.assertEqual(sorted(b.get(item["id"])["positions"]), ["1:1", "1:2"])

    def test_nothing_changes_when_the_list_file_is_held(self):
        item = self.app.store.add(series())
        with mock.patch.object(self.app.store, "_check", side_effect=lambda force=False: setattr(self.app.store, "blocked", True)), \
                self.assertRaises(Busy):
            self.app.store.delete(item["id"])
        self.app.store.blocked = False
        self.assertEqual(self.app.store.get(item["id"])["title"], "Show")

    def test_a_place_saved_tells_the_window_of_that_title_only(self):
        item = self.app.store.add(series())
        self.app.store.add(series(source_id="2", title="Other"))
        v, n = self.app.store.version, self.app.store.places
        self.app._save_position(item["id"], {"key": "1:1"}, 50, 1400)
        self.assertEqual(self.app.store.version, v)
        self.assertEqual([i["id"] for i in self.app.store.moved_since(n)], [item["id"]])

    def test_many_titles_info_is_written_once(self):
        ids = [self.app.store.add(series(source_id=str(n), title=f"S{n}"))["id"] for n in range(5)]
        with mock.patch("watchlist.store.write_json") as write:
            self.app.store.update_many({i: {"rating": 8.0, "updated": 1} for i in ids})
        self.assertEqual(write.call_count, 1)
        v = self.app.store.version
        self.app.store.update_many({i: {"rating": 8.0, "updated": 2} for i in ids})
        self.assertEqual(self.app.store.version, v)                 # (nothing new: nothing to draw again)

    def test_a_title_matched_again_meanwhile_keeps_its_new_info(self):
        item = self.app.store.add(series(source_id="1", title="Wrong"))
        patches = {}
        with mock.patch("watchlist.metadata.details", return_value={"title": "Wrong", "rating": 1.0}):
            self.app.refresh_metadata(item, patches)
        self.app.store.update(item["id"], {"source_id": "999", "title": "Right"})
        self.app._saved_together(patches)
        got = self.app.store.get(item["id"])
        self.assertEqual((got["title"], got["source_id"], "_of" in got), ("Right", "999", False))

    def test_favourites_are_kept(self):
        server = make_server(self.app, 0)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        item = self.app.store.add(series())

        def put(on):
            r = urllib.request.Request(f"http://127.0.0.1:{server.server_address[1]}/api/items/{item['id']}", json.dumps({"favorite": on}).encode(),
                                       {"Content-Type": "application/json", "X-Watchlist": "1"}, method="PUT")
            return json.loads(urllib.request.urlopen(r, timeout=10).read())["favorite"]
        self.assertGreater(put(True), 0)
        self.assertIsNone(put(False))


class FilesTest(AppTest):
    def test_a_file_another_program_holds_isnt_damaged(self):
        p = self.dir / "x.json"
        p.write_text('{"a": 1}')
        real, n = open, []

        def held(path, *a, **k):
            if Path(path) == p and len(n) < 3:
                n.append(1)
                raise PermissionError("held")
            return real(path, *a, **k)
        with mock.patch("builtins.open", held), mock.patch("time.sleep"):
            self.assertEqual(config.read_json(p, {}), {"a": 1})
            n.clear()
            with mock.patch("builtins.open", side_effect=PermissionError("held")):
                self.assertEqual(config.read_json(p, {}), {})
        self.assertFalse(p.with_suffix(".json.broken").exists())
        config.write_json(p, {"b": 2})                            # (what was in it is kept beside it)
        kept = list(self.dir.glob("x.json.kept-*"))
        self.assertEqual(json.loads(kept[0].read_text()), {"a": 1})

    def test_no_downloads_go_when_the_list_of_torrents_couldnt_be_read(self):
        t = self.app.torrents
        t.unread = True
        self.assertEqual((t.clean_leftovers(), t.clean_old(time.time() + 10 ** 7)), (0, 0))

    def test_a_list_of_torrents_set_aside_is_taken_back_the_next_time(self):
        folder = self.dir / "t2"
        folder.mkdir()
        rec = {"hash": "a" * 40, "save_path": str(folder), "files": [{"path": "ep.mkv", "index": 0, "size": 4}], "item_id": "x"}
        (folder / "torrents.json").write_text("{}")
        (folder / "torrents.json.kept-1").write_text(json.dumps({"torrents": {"a" * 40: rec}, "keep": {"x": True}, "stay": ["D:/s.mkv"]}))
        t = torrents.Torrents.__new__(torrents.Torrents)
        t.state_path, t.records, t.keep, t.seen, t.stay, t.unread = folder / "torrents.json", {}, {}, {}, [], False
        t._take_back({})
        self.assertEqual((list(t.records), t.keep, t.stay, t.unread), (["a" * 40], {"x": True}, ["D:/s.mkv"], False))
        self.assertEqual(list(json.loads((folder / "torrents.json").read_text())["torrents"]), ["a" * 40])
        self.assertFalse(list(folder.glob("*.kept-*")))              # (once)
        (folder / "torrents.json.kept-2").write_text("not a list")
        t._take_back({})
        self.assertTrue(t.unread)                                 # (can't be read: nothing's deleted)

    def test_an_episode_still_being_written_as_its_torrent_goes_is_kept(self):
        t = self.app.torrents
        folder = self.dir / "tor"
        folder.mkdir()
        (folder / "ep.mkv").write_bytes(b"x" * 60)                  # (its last 40 bytes not on the disk yet)
        t.records["h"] = {"hash": "h", "save_path": str(folder), "files": [{"path": "ep.mkv", "index": 0, "size": 100}], "have": {"0": True}}
        with mock.patch.object(t, "complete", return_value=False), mock.patch.object(t, "_note_have"):
            threading.Timer(0.6, lambda: (folder / "ep.mkv").write_bytes(b"x" * 100)).start()
            got = t.remove_keeping("h")
        self.assertEqual(got["kept"], 1)
        self.assertEqual((t.dir / "kept" / "ep.mkv").stat().st_size, 100)

    def test_two_streams_can_read_the_same_piece(self):
        t = torrents.Torrents.__new__(torrents.Torrents)
        t._pieces, t._piece_cond = {}, threading.Condition()
        both, got = threading.Barrier(2), []

        class Handle:
            def have_piece(self, n):
                return True

            def read_piece(self, n):
                def answer():
                    both.wait(5)
                    with t._piece_cond:
                        t._pieces[("h", n)] = b"data"
                        t._piece_cond.notify_all()
                threading.Thread(target=answer, daemon=True).start()
        with mock.patch.object(torrents.lt, "PIECES_FROM_DISK", False, create=True):
            ts = [threading.Thread(target=lambda: got.append(t._piece("h", Handle(), 1))) for _ in range(2)]
            [x.start() for x in ts]
            [x.join(8) for x in ts]
        self.assertEqual(got, [b"data", b"data"])

    def test_kept_means_moved(self):
        src, out = self.dir / "ep.mkv", self.dir / "dl" / "ep.mkv"
        src.write_bytes(b"x" * 100)
        out.parent.mkdir()
        out.write_bytes(b"part")                                  # (part of one of that name is there already)
        self.assertTrue(torrents._keep_file(str(src), out))
        self.assertEqual(((out.parent / "ep (2).mkv").stat().st_size, out.read_bytes()), (100, b"part"))
        src.write_bytes(b"y" * 100)
        with mock.patch.object(torrents.shutil, "move", side_effect=OSError("disk full")):
            self.assertFalse(torrents._keep_file(str(src), self.dir / "other" / "ep.mkv"))
        self.assertTrue(src.exists())

    def test_what_couldnt_be_moved_stays(self):
        t = self.app.torrents
        folder = self.dir / "dl"
        folder.mkdir()
        (folder / "a.mkv").write_bytes(b"1")
        t.stay = [str(folder / "a.mkv")]
        t._tidy_all({"save_path": str(folder), "hash": "h", "files": [{"path": "a.mkv", "index": 0}]})
        self.assertTrue((folder / "a.mkv").exists())

    def test_a_hundred_subtitles_are_matched_in_a_moment(self):
        folder = self.dir / "Shows"
        folder.mkdir()
        for n in range(1, 151):
            (folder / f"Show - {n:03d}.mkv").write_bytes(b"0")
            (folder / f"Show - {n:03d}.en.srt").write_text("1")
        self.app.store.add(series(seasons=((1, 150),)))
        self.app.settings.update({"downloads_folder": str(folder)})
        t = time.time()
        self.app.library.scan(force=True)
        self.assertLess(time.time() - t, 6)
        subs = self.app.library.subtitles_for(str(folder / "Show - 077.mkv"))
        self.assertEqual([Path(s["path"]).name for s in subs], ["Show - 077.en.srt"])


# ---- the phone, the port, the party

class PhoneTest(AppTest):
    def test_a_phone_never_gets_a_key_back(self):
        from watchlist.server import MASK, Handler
        self.app.settings.update({"tmdb_api_key": "secret-key"})
        h = Handler.__new__(Handler)
        h.app, h.remote = self.app, True
        self.assertEqual(h.api_put_settings({"sounds": True})["settings"]["tmdb_api_key"], MASK)
        h.remote = False
        self.assertEqual(h.api_put_settings({"sounds": True})["settings"]["tmdb_api_key"], "secret-key")

    def test_the_apps_files_come_compressed_and_once(self):
        lan = remote_listener(self.app, "127.0.0.1", 0)
        port = lan.server_address[1]
        threading.Thread(target=lan.serve_forever, daemon=True).start()
        self.addCleanup(lan.shutdown)
        self.app.remote._allowed = {f"127.0.0.1:{port}"}

        def get(path, **headers):
            c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
            c.request("GET", path, headers=dict({"Host": f"127.0.0.1:{port}"}, **headers))
            r = c.getresponse()
            return r, r.read()
        r, body = get("/app.js", **{"Accept-Encoding": "gzip"})
        self.assertEqual(r.getheader("Content-Encoding"), "gzip")
        self.assertIn(b"function render()", gzip.decompress(body))
        r2, body2 = get("/app.js", **{"If-None-Match": r.getheader("ETag")})
        self.assertEqual((r2.status, body2), (304, b""))
        self.assertEqual(get("/motion.js")[0].status, 200)
        self.assertEqual(get("/api/state")[0].status, 401)             # (nothing of yours without its key)

    def test_the_network_cards_are_only_looked_at_when_an_address_changed(self):
        remote._seen.update(plain=None, at=0.0, found=[], ts=None)
        with mock.patch.object(remote, "_plain_addresses", return_value=frozenset({"192.168.1.5"})) as plain, \
                mock.patch.object(remote, "interface_addresses", return_value=[("192.168.1.5", "Wi-Fi")]) as slow, \
                mock.patch.object(remote, "tailscale", return_value={"ips": [], "name": ""}):
            for _ in range(5):
                remote.network()
            self.assertEqual(slow.call_count, 1)
            plain.return_value = frozenset({"192.168.1.9"})
            remote.network()
            self.assertEqual(slow.call_count, 2)

    def test_two_quick_starts_leave_one_conversion(self):
        jobs, made = webplay.Jobs(self.dir / "phone"), []

        class Job:
            def __init__(self, *a, **k):
                self.stopped, self.used, self.folder = False, time.time(), Path("x")
                made.append(self)

            def run(self):
                time.sleep(0.1)

            def stop(self):
                self.stopped = True
        with mock.patch.object(webplay.transcode, "Job", Job):
            ts = [threading.Thread(target=jobs.start, args=("dev", "f", {}, "x")) for _ in range(3)]
            [t.start() for t in ts]
            [t.join() for t in ts]
            self.assertEqual(sum(1 for j in made if not j.stopped), 1)
            jobs.close()                                          # (the app closes)
            self.assertTrue(all(j.stopped for j in made))

    @unittest.skipUnless(os.name == "nt", "Windows' ports")
    def test_a_second_copy_of_the_app_finds_the_port_taken(self):
        first = make_server(None, 0)
        self.addCleanup(first.server_close)
        with self.assertRaises(OSError):
            make_server(None, first.server_address[1]).server_close()


class PartyTest(unittest.TestCase):
    def test_a_guest_made_host_leads_at_once(self):
        p = party.Party("127.0.0.1:1", "r", "Ann", "guest")
        p.conn = mock.Mock()
        p._init_pending = True
        p._become("host")
        self.assertFalse(p._init_pending)

    def test_a_dropped_connection_joins_again(self):
        server = FakeSyncplayServer()
        self.addCleanup(server.stop)
        host = party.Party(server.address, "room", "Ann", "host").connect()
        guest = party.Party(server.address, "room", "Ben", "guest").connect()
        self.addCleanup(lambda: [host.leave(), guest.leave()])
        guest.conn.sock.shutdown(socket.SHUT_RDWR)
        end = time.time() + 10
        old = guest.conn
        while time.time() < end and (guest.conn is old or not any(n.startswith("Ben") for n in host.people)):
            time.sleep(0.1)
        self.assertTrue(guest.active and guest.conn is not old)

    def test_a_server_that_only_hangs_up_isnt_called_for_ever(self):
        p, calls, ends = party.Party("127.0.0.1:1", "r", "Ben", "guest", on_end=lambda _, why: ends.append(why)), [], []
        conn = mock.Mock()
        conn.read.return_value = None

        def opened(timeout):
            calls.append(1)
            return conn
        p.conn, p.active = conn, True
        p._listed.set()
        with mock.patch.object(p, "_open", side_effect=opened), mock.patch.object(party, "RECONNECT_FOR", 1), mock.patch.object(party, "time", wraps=time) as t:
            t.sleep.side_effect = lambda s: time.sleep(s / 4)
            p._read_loop()
        self.assertLess(len(calls), 6)
        self.assertEqual(len(ends), 1)

    def test_back_before_the_host_the_guests_player_stays(self):
        p = party.Party("127.0.0.1:1", "r", "Ben", "guest", resolve=lambda *a: None)
        p.active, p.conn, p.session, p._following, p._rejoined = True, mock.Mock(), mock.Mock(ended=False), "1:3", True
        p.people = {"Ben": None, "Ann": {"name": "x", "watchlist": {"host": True}}}
        p._handle("List", {"r": {"Ben": {}}})
        self.assertTrue(p._no_host)
        p._apply_room_state(p.session, 0.0, True, True, None)
        time.sleep(1.2)
        self.assertEqual((p.session.stop.call_count, [c for c in p.session.send.call_args_list if "seek" in str(c)]), (0, []))
        p.people["Ann"] = {"name": "x", "duration": 9, "watchlist": {"host": True, "key": "1:3"}}
        end = time.time() + 5
        while p._no_host and time.time() < end:
            time.sleep(0.1)
        self.assertEqual((p._no_host, p.leader), (False, "Ann"))
        p.active = False

    def test_guests_wait_for_a_host_whose_connection_dropped(self):
        p = party.Party("127.0.0.1:1", "r", "Ben", "guest", leader="Ann")
        p.active, p.conn = True, mock.Mock()
        p.people = {"Ben": None}
        threading.Timer(0.8, lambda: p.people.update({"Ann_": {"name": "", "watchlist": {"host": True}}})).start()
        p._end_after_leader_left("Ann", said=False)
        self.assertEqual((p.active, p.leader), (True, "Ann_"))


if __name__ == "__main__":
    unittest.main()
