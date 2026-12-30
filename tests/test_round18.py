"""Round 18 (1.5): a site's video that stops early isn't the episode's end (got again, from where
it was); finding is faster and steadier (two servers at once, no Sub-press wait, AnikotoTV
without the hidden browser, one playlist read, retries, checked caches); shows still airing (next
and last episodes, Latest episodes, unaired greyed out); the list and torrents keep what's yours;
nothing opens the computer to the internet."""
import functools
import http.server
import json
import os
import subprocess
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from watchlist import config, metadata, player, remote, scrape, subfinder, webtools
from watchlist.server import App
from watchlist.store import new_item

SITE = {"id": "s1", "name": "Site", "url": "https://site.test/search?q={title}"}


def answer(body):
    r = mock.MagicMock()
    r.__enter__.return_value.read.return_value = body
    r.__enter__.return_value.geturl.return_value = "https://cdn.test/x"
    return r


# ---- the player: a file's end is the player script's to say

class PlayerCommandTest(unittest.TestCase):
    def test_kept_open_at_its_end_only_with_the_script_that_says_what_happens(self):
        e = [{"path": "a.mkv", "key": "1:1"}]
        with_script = player.Session("mpv", "x", e, extra_args=player.script_args(False)).command()
        without = player.Session("mpv", "x", e).command()
        self.assertIn("--keep-open=always", with_script)
        self.assertIn("--keep-open-pause=no", with_script)
        self.assertIn("--keep-open=no", without)               # (the build's own test player: it ends)
        for args in (with_script, without):
            self.assertIn("--resume-playback=no", args)
            self.assertNotIn("seg_max_retry", " ".join(args))      # (a turned-away piece isn't asked four times)

    def test_a_playlist_opens_its_first_episode_where_you_stopped(self):
        s = player.Session("mpv", "x", [{"path": "http://127.0.0.1:1/online/a", "key": "1:1"}], start=312, playlist=True,
                           extra_args=player.script_args(False))
        args = s.command()
        self.assertIn("--script-opts-append=watchlist-start=312", args)
        self.assertEqual(s._seek_to, 0)                          # (not jumped to after it opens)
        Path(s._listing).unlink(missing_ok=True)


MPV = player.find_mpv()
FFMPEG = Path(__file__).resolve().parent.parent / "packaging" / "ffmpeg" / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg")


@unittest.skipUnless(MPV and FFMPEG.exists(), "needs the bundled mpv and ffmpeg")
class RealPlayerEndsTest(unittest.TestCase):
    """The real mpv with the app's player script."""

    @classmethod
    def setUpClass(cls):
        cls.dir = Path(tempfile.mkdtemp(prefix="wa-r18-"))
        for name, secs in (("ep1.mp4", 14), ("ep2.mp4", 4)):
            subprocess.run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=duration={secs}:size=160x120:rate=10",
                            "-pix_fmt", "yuv420p", str(cls.dir / name)], check=True)
        hls = cls.dir / "hls"
        hls.mkdir()
        subprocess.run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=60:size=160x120:rate=10",
                        "-pix_fmt", "yuv420p", "-c:v", "libx264", "-g", "20", "-f", "hls", "-hls_time", "4",
                        "-hls_playlist_type", "vod", str(hls / "v.m3u8")], check=True)
        # (keyframes 10 s apart: a seek lands well past where it was aimed, as on many sites)
        sparse = cls.dir / "sparse"
        sparse.mkdir()
        subprocess.run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=40:size=160x120:rate=10",
                        "-pix_fmt", "yuv420p", "-c:v", "libx264", "-g", "100", "-keyint_min", "100", "-sc_threshold", "0",
                        "-f", "hls", "-hls_time", "10", "-hls_playlist_type", "vod", str(sparse / "v.m3u8")], check=True)

    def serve(self, folder, handler=http.server.SimpleHTTPRequestHandler):
        class Quiet(handler):
            def log_message(self, *a):
                pass
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(folder)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_address[1]}/v.m3u8"

    def session(self, entries, **kw):
        done, finished, told = threading.Event(), [], []
        s = player.Session(MPV, "t", entries, playlist=True, on_exit=lambda sess: done.set(),
                           on_finished=lambda item, e: finished.append(e["key"]),
                           extra_args=["--vo=null", "--ao=null", "--force-window=no", "--cache=no", *player.script_args(False)], **kw)
        s.listeners.append(lambda sess, m: told.append(m.get("args")) if m.get("event") == "client-message" else None)
        return s, done, finished, told

    def test_played_to_its_end_the_next_one_plays_and_the_player_closes_after_the_last(self):
        s, done, finished, _ = self.session([{"path": str(self.dir / "ep1.mp4"), "key": "1:1"},
                                              {"path": str(self.dir / "ep2.mp4"), "key": "1:2"}], start=8)
        s.start()
        self.assertTrue(done.wait(40), "the player closes after the last episode")
        self.assertEqual(finished, ["1:1", "1:2"])

    def test_skipping_ahead_with_the_arrow_then_playing_to_the_end_moves_on(self):
        url = self.serve(self.dir / "sparse")
        s, done, finished, told = self.session([{"path": url, "key": "1:1"}, {"path": url + "?2", "key": "1:2"}])
        s.start()
        self.addCleanup(s.stop)
        end = time.time() + 20
        while time.time() < end and not (s.pos and s.pos > 1):
            time.sleep(0.1)
        s.send(["seek", 3, "relative"])                 # (lands at the next keyframe, 10 s)
        time.sleep(1.5)
        s.send(["set_property", "speed", 8])
        end = time.time() + 25
        while time.time() < end and s.index == 0 and not s.ended:
            time.sleep(0.2)
        self.assertEqual((s.index, [a for a in told if a and str(a[0]).startswith("watchlist-early")]), (1, []))

    def test_a_sites_video_whose_pieces_stop_coming_isnt_its_end(self):
        broken = {"on": False}

        class Handler(http.server.SimpleHTTPRequestHandler):
            def do_GET(self):
                if broken["on"] and self.path.endswith(".ts") and int("".join(c for c in self.path if c.isdigit()) or 0) >= 4:
                    self.send_error(403)              # (its address ran out)
                    return
                super().do_GET()

            def log_message(self, *a):
                pass
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(self.dir / "hls")))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        url = f"http://127.0.0.1:{server.server_address[1]}/v.m3u8"
        s, done, finished, told = self.session([{"path": url, "key": "1:1"}, {"path": url + "?2", "key": "1:2"}])
        s.start()
        self.addCleanup(s.stop)
        end = time.time() + 20
        while time.time() < end and not (s.pos and s.pos > 2):
            time.sleep(0.2)
        broken["on"] = True
        s.send(["seek", 40, "absolute"])
        end = time.time() + 12
        ours = lambda: [a for a in told if a and str(a[0]).startswith("watchlist-early")]     # noqa: E731 - (uosc talks too)
        while time.time() < end and not ours():
            time.sleep(0.2)
        self.assertEqual(ours(), [["watchlist-early-end", "40"]])      # (the app gets it again, from 0:40)
        self.assertEqual((s.current()["key"], finished), ("1:1", []))  # (not the next one, not watched)


class GotAgainTest(unittest.TestCase):
    def setUp(self):
        self.app = App(tempfile.mkdtemp(prefix="wa-r18-"))
        self.addCleanup(self.app.shutdown)
        self.app.torrents.port = 9
        self.item = self.app.store.add(dict(new_item("anime", {"source": "mal", "source_id": "1", "title": "Show",
                                                               "seasons": [{"number": 1, "episodes": 12}]}), format="series"))
        self.found = {"url": "https://cdn.test/old.m3u8", "referer": "https://site.test/w/1?ep=3", "headers": {}, "page": "p",
                      "stream": {"id": "click||HD-1|sub", "label": "HD-1", "kind": "sub"}}
        self.app._online_found[(self.item["id"], "1:3")] = (SITE, self.found, time.time())

    def test_a_video_that_stopped_early_is_got_again_and_plays_on_from_there(self):
        session = mock.Mock(item_id=self.item["id"], ended=False)
        session.current.return_value = {"key": "1:3", "web": True}
        new = dict(self.found, url="https://cdn.test/new.m3u8")
        with mock.patch.object(self.app.scraper, "resolve", return_value=new) as resolve, \
                mock.patch.object(self.app, "_site_subs", return_value=[]):
            self.app._early_end(session, "812.5")
        self.assertEqual(resolve.call_args.kwargs["stream"], "click||HD-1|sub:sub:HD-1")      # (the same server)
        self.assertTrue(resolve.call_args.kwargs["fresh"])
        entry, at = session.swap.call_args[0]
        self.assertEqual((entry["path"], at), ("https://cdn.test/new.m3u8", 812.5))
        self.assertEqual(self.app._online_found[(self.item["id"], "1:3")][1]["url"], "https://cdn.test/new.m3u8")

    def test_moved_on_while_it_was_got_again_the_episode_playing_now_stays(self):
        session = mock.Mock(item_id=self.item["id"], ended=False)
        session.current.side_effect = [{"key": "1:3", "web": True}, {"key": "1:4", "web": True}]   # (> pressed meanwhile)
        with mock.patch.object(self.app.scraper, "resolve", return_value=dict(self.found, url="https://cdn.test/new.m3u8")), \
                mock.patch.object(self.app, "_site_subs", return_value=[]):
            self.app._early_end(session, "812.5")
        session.swap.assert_not_called()

    def test_a_video_this_app_didnt_find_says_what_to_do(self):
        session = mock.Mock(item_id=self.item["id"], ended=False)
        session.current.return_value = {"key": "1:9", "web": True}            # (a party host's own video)
        self.app._early_end(session, "60")
        self.assertIn("press S", session.send.call_args[0][0][1])

    def test_a_video_that_hasnt_started_isnt_taken_for_playing_and_stays_the_finders(self):
        session = mock.Mock(index=0, pos=None, ended=False)
        self.assertEqual(self.app._web_started(session, wait=0.3), (False, "it didn't start in 0.3 seconds"))
        self.assertTrue(session.starting)           # (closed and replaced by the next server: not found again alongside)
        session.pos = 3.0
        self.assertEqual(self.app._web_started(session, wait=0.3), (True, ""))
        self.assertFalse(session.starting)

    def test_the_first_episode_not_opening_is_left_to_the_finder(self):
        session = mock.Mock(item_id=self.item["id"], ended=False, starting=True,
                            entries=[{"key": "1:3", "label": "E3"}, {"key": "1:4"}])
        with mock.patch.object(self.app, "_online_find") as find:
            self.app._open_failed(session, "0")                     # (it tries the next server itself)
        find.assert_not_called()

    def test_an_episode_that_couldnt_be_opened_is_found_again_in_its_place_once(self):
        session = mock.Mock(item_id=self.item["id"], ended=False, starting=False,
                            entries=[{"key": "1:2"}, {"key": "1:3", "label": "E3", "track": "sub"}])
        new = dict(self.found, url="https://cdn.test/again.m3u8")
        with mock.patch.object(self.app, "_online_find", return_value=(SITE, new)) as find, \
                mock.patch.object(self.app, "_site_subs", return_value=[]):
            self.app._open_failed(session, "1")
            self.app._open_failed(session, "1")                       # (again at once: not a loop)
        find.assert_called_once()
        self.assertTrue(find.call_args.kwargs["fresh"])
        index, entry = session.replace_at.call_args[0]
        self.assertEqual((index, entry["path"]), (1, "https://cdn.test/again.m3u8"))

    def test_the_next_episode_from_another_site_is_asked_for_as_from_its_own_page(self):
        playing = mock.Mock(ended=False, entries=[], web_headers={"Referer": "https://first.test/"})
        other = {"url": "https://cdn2.test/v.m3u8", "referer": "https://second.test/w/4", "headers": {}}
        self.app.player.session = playing
        with mock.patch.object(self.app, "_episode_video", return_value=(SITE, other)), \
                mock.patch.object(self.app, "_link_around"), mock.patch.object(self.app, "_web_entry", return_value={"party": {}}):
            url = self.app.online_video(self.item["id"], 1, 4, SITE["id"], "")
        self.assertIn(f"/hls/{self.app.torrents.token}/", url)               # (through the app, with its own Referer)


# ---- finding: faster and steadier

class FinderTest(unittest.TestCase):
    def test_a_server_that_doesnt_answer_gets_the_next_one_tried_alongside_it(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        s.catch = lambda *a, **k: None
        s._catcher = lambda: True
        html = '<a data-server-id="1">Slow</a><a data-server-id="2">Quick</a>'
        page = "https://site.test/watch/ep-1"

        def stream_video(site, page_url, entry, prefs, x, text, final, caught_none=False):
            if x["label"] == "Slow":
                time.sleep(12)
                raise scrape.ScrapeError("nothing")
            time.sleep(0.2)
            return {"url": "https://cdn.test/quick.m3u8", "referer": page, "headers": {}, "qualities": []}
        item = {"id": "i", "title": "Show", "format": "series", "type": "tv", "source": "tmdb", "source_id": "tv/1"}
        with mock.patch.object(s, "episode_page", return_value=(page, {"url": page}, [])), \
                mock.patch.object(scrape, "fetch", return_value=(html, page)), \
                mock.patch.object(s, "_stream_video", side_effect=stream_video), \
                mock.patch.object(s, "_labelled_streams", return_value=False):
            t = time.time()
            got = s.resolve(SITE, item, 1, 1)
        self.assertEqual(got["url"], "https://cdn.test/quick.m3u8")
        self.assertLess(time.time() - t, 11)                    # (not the slow one's whole wait)

    def test_another_title_named_after_it_isnt_followed(self):
        self.assertTrue(scrape._another_of_it("https://m.test/watch/x/death-note-rewrite", "https://m.test/watch/y/death-note"))
        self.assertFalse(scrape._another_of_it("https://m.test/watch/death-note-dub/ep-2", "https://m.test/watch/death-note"))
        self.assertFalse(scrape._another_of_it("https://a.test/watch/show-fc8mq/ep-3", "https://a.test/watch/show-fc8mq/ep-1"))

    def test_finding_says_what_its_doing_to_the_window_waiting_for_it(self):
        app = App(tempfile.mkdtemp(prefix="wa-r18-"))
        self.addCleanup(app.shutdown)
        t = threading.Thread(target=app.scraper._note, args=("Searching Miruro for https://x.test/q Show",))
        t.start()
        t.join()
        from watchlist.server import Handler
        h = Handler.__new__(Handler)
        h.app = app
        self.assertEqual(h.api_finding({}), {"note": "Searching Miruro for  Show"})
        webtools.background()
        try:
            app.scraper._note("Looking ahead at episode 4")          # (the background's: not what you wait for)
        finally:
            webtools._here.background = False
        self.assertEqual(h.api_finding({})["note"], "Searching Miruro for  Show")

    def test_a_site_whose_episodes_go_by_tmdbs_id_is_gone_straight_to_after_the_first_title(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        site = dict(SITE, url="https://tv.test/search?q={title}")
        item = {"id": "i", "title": "Show", "format": "series", "type": "tv", "source": "tmdb", "source_id": "tv/1396"}
        entry = {"url": "https://tv.test/title/tv/1396", "name": "Show", "score": 100}
        index = {"eps": [], "final": entry["url"], "itself": False, "cached": False}
        with mock.patch.object(s, "_episode_index", return_value=index) as read, \
                mock.patch.object(scrape, "_page_title", side_effect=lambda u: "Show" if "/watch/1396/" in u else "Nothing"):
            first = s._episode_on(site, item, entry, 1, 1, 3, None)[0]
            self.assertEqual(read.call_count, 1)
            other = dict(item, id="j", source_id="tv/60059")
            again = s._episode_on(site, other, dict(entry, url="https://tv.test/title/tv/60059"),
                                  1, 1, 2, None)[0]                      # (another title: its page isn't read)
        self.assertEqual(first, "https://tv.test/watch/1396/1/3")
        self.assertEqual(s.memory["_sites"][site["url"]]["watch_by_id"], {"tv": 0})
        self.assertEqual(read.call_count, 1)
        self.assertEqual(again, "https://tv.test/watch/60059/1/2")

    def test_a_watch_page_only_guessed_isnt_learned_for_the_site(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        site = dict(SITE, url="https://tv.test/search?q={title}")
        item = {"id": "i", "title": "Show", "format": "series", "type": "tv", "source": "tmdb", "source_id": "tv/1396"}
        entry = {"url": "https://tv.test/title/tv/1396", "name": "Show", "score": 100}
        index = {"eps": [], "final": entry["url"], "itself": False, "cached": False}
        with mock.patch.object(s, "_episode_index", return_value=index), \
                mock.patch.object(scrape, "_page_title", return_value=False):       # (nothing answered: a guess)
            self.assertTrue(s._episode_on(site, item, entry, 1, 1, 3, None)[0])
        self.assertNotIn("watch_by_id", (s.memory.get("_sites") or {}).get(site["url"]) or {})

    def test_forty_files_in_one_language_are_six_to_choose_from_numbered(self):
        listed = [{"url": f"https://subs.test/{n}.srt", "label": "English", "lang": "en"} for n in range(40)]
        listed.append({"url": "https://subs.test/fr.srt", "label": "French", "lang": "fr"})
        got = scrape.subtitle_tracks([], None, listed)
        self.assertEqual([x["label"] for x in got],
                         ["English", "English 2", "English 3", "English 4", "English 5", "English 6", "French"])

    def test_subtitles_dressed_up_as_a_picture_are_kept_and_read(self):
        ass = "https://cdn.test/a/337c.jpeg"
        self.assertTrue(webtools.disguised_sub(ass, "application/octet-stream", []))      # (Miruro's ASS)
        self.assertFalse(webtools.disguised_sub(ass, "image/jpeg", []))                    # (a real picture)
        self.assertFalse(webtools.disguised_sub("https://cdn.test/a/x.js", "application/octet-stream", []))
        self.assertFalse(webtools.disguised_sub(ass, "application/octet-stream", [ass]))
        self.assertTrue(webtools.disguised_sub(ass, "script", []))                         # (asked for by a script)
        many = [f"https://cdn.test/seg-{n}.jpg" for n in range(40)]
        self.assertFalse(webtools.disguised_sub(ass, "application/octet-stream", many))   # (a few dozen at most)
        files = {ass: "[Script Info]\nTitle: Episode 3\n\n[Events]\n" + "".join(
                     f"Dialogue: 0,0:00:{n:02d}.00,0:00:{n:02d}.90,Default,,0,0,0,,Line {n} is said here\n" for n in range(40)),
                 "https://cdn.test/a/4ab6.jpeg": "WEBVTT\n\n1\n00:00:00.000 --> 00:00:05.000\n/a/6f68.jpeg#xywh=0,0,160,90\n"}
        pieces = [f"https://cdn.test/seg-{n}.jpg" for n in range(20)]           # (a video's pieces named so)
        with mock.patch.object(scrape, "_read_sub", side_effect=lambda u, h: files.get(u, "")) as read, \
                mock.patch.object(scrape, "_peek_sub", side_effect=lambda u, h: u in files) as peek, \
                mock.patch.object(scrape, "fetch", side_effect=scrape.ScrapeError("no page")):
            got = scrape.site_subtitles([], None, pictures=pieces + list(files))
        self.assertEqual([(x["url"], x["format"], x["lang"]) for x in got], [(ass, "ass", "en")])   # (not the thumbnails)
        self.assertEqual(peek.call_count, 22)
        self.assertEqual(sorted(c.args[0] for c in read.call_args_list), sorted(files))           # (only those read whole)

    def test_a_file_named_as_a_picture_is_peeked_at_for_subtitles(self):
        for head, yes in ((b"[Script Info]\nTitle: x", True), (b"\xef\xbb\xbfWEBVTT\n\n", True), (b"1\r\n00:00:01,000 --> ", True),
                          (b"\xff\xd8\xff\xe0JFIF", False), (b"G@\x11\x10\x00", False)):
            with mock.patch("urllib.request.urlopen", return_value=answer(head)) as opened:
                self.assertEqual(scrape._peek_sub("https://cdn.test/a/1.jpeg", {"Referer": "https://site.test/"}), yes, head)
            self.assertEqual(opened.call_args[0][0].get_header("Range"), "bytes=0-1023")

    def test_the_browsers_error_page_isnt_a_page(self):
        self.assertTrue(scrape._browser_error("chrome-error://chromewebdata/"))
        self.assertFalse(scrape._browser_error("https://anizone.to/anime/x"))

    def test_an_episode_address_that_goes_elsewhere_doesnt_exist(self):
        with mock.patch.object(scrape, "fetch", return_value=("", "https://a.test/watch/show/ep-1")):
            self.assertFalse(scrape._exists("https://a.test/watch/show/ep-9"))
        with mock.patch.object(scrape, "fetch", return_value=("", "https://a.test/")):
            self.assertFalse(scrape._exists("https://a.test/watch/show"))
        with mock.patch.object(scrape, "fetch", return_value=("", "https://a.test/watch/show")):
            self.assertFalse(scrape._exists("https://a.test/watch/show/ep-9"))      # (up to the title's page)
        with mock.patch.object(scrape, "fetch", return_value=("", "https://a.test/watch/show?id=1")):
            self.assertFalse(scrape._exists("https://a.test/watch/show?ep=9"))      # (its episode dropped)
        with mock.patch.object(scrape, "fetch", return_value=("", "https://a.test/watch/show/ep-9")):
            self.assertTrue(scrape._exists("https://a.test/watch/show/ep-9"))
        with mock.patch.object(scrape, "fetch", return_value=("", "https://a.test/w/show-123?id=ab9")):
            self.assertTrue(scrape._exists("https://a.test/watch/show-123/ep-9"))   # (the site's own address for it)

    def test_a_playlist_is_read_once_for_the_checks_on_one_video_only(self):
        body = b"#EXTM3U\n#EXTINF:600,\na.ts\n#EXTINF:600,\nb.ts\n"
        with mock.patch("urllib.request.urlopen", return_value=answer(body)) as opened:
            scrape._READS.cache = {}
            try:
                self.assertFalse(scrape.scrambled_playlist("https://cdn.test/v.m3u8"))
                self.assertEqual(scrape.hls_length("https://cdn.test/v.m3u8"), 1200)
            finally:
                scrape._READS.cache = None
            self.assertEqual(opened.call_count, 1)
            scrape.scrambled_playlist("https://cdn.test/v.m3u8")
            self.assertEqual(opened.call_count, 2)               # (outside one video's checks: read afresh)

    def test_a_video_found_a_while_ago_is_checked_before_its_used(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        page = "https://site.test/watch/ep-1"
        item = {"id": "i", "title": "Show", "format": "series", "type": "tv", "source": "tmdb", "source_id": "tv/1"}
        key = f"{page}||"
        s._remember("i", SITE, videos={key: {"url": "https://cdn.test/old.m3u8", "referer": page, "headers": {},
                                             "at": time.time() - 3600}})
        with mock.patch.object(s, "episode_page", return_value=(page, {"url": page}, [])), \
                mock.patch.object(scrape, "refused", return_value=True) as refused, \
                mock.patch.object(s, "_catcher", return_value=False), \
                mock.patch.object(scrape, "fetch", return_value=("<p>nothing</p>", page)):
            with self.assertRaises(scrape.ScrapeError):
                s.resolve(SITE, item, 1, 1)                        # (its address ran out: not used)
        refused.assert_called()

    def test_the_background_never_moves_the_title_to_another_result(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        item = {"id": "i", "title": "Show", "format": "series", "type": "anime", "source": "mal", "source_id": "1"}
        s._entry = lambda *a, **k: ({"url": "https://s.test/a", "name": "Show", "score": 90}, [{"url": "https://s.test/b", "name": "Show (Dub)", "score": 90}])
        s._episode_on = mock.Mock(return_value=(None, {}, "https://s.test/a"))
        webtools.background()
        try:
            with self.assertRaises(scrape.ScrapeError):
                s.episode_page(SITE, item, 1, 9)
        finally:
            webtools._here.background = False
        self.assertEqual(s._episode_on.call_count, 1)             # (not tried on "Show (Dub)")


# ---- shows still airing

class AiringTest(unittest.TestCase):
    def setUp(self):
        self.app = App(tempfile.mkdtemp(prefix="wa-r18-"))
        self.addCleanup(self.app.shutdown)

    def test_tmdbs_next_and_last_episodes_are_kept(self):
        self.assertEqual(metadata._tmdb_episode({"season_number": 2, "episode_number": 5, "air_date": "2026-12-30", "name": "Five"}),
                         {"s": 2, "e": 5, "date": "2026-12-30", "name": "Five"})
        self.assertIsNone(metadata._tmdb_episode(None))

    def test_anilists_schedule_for_anime_from_myanimelist(self):
        reply = json.dumps({"data": {"Page": {"media": [{"idMal": 61942, "status": "RELEASING", "episodes": 13,
                                                          "nextAiringEpisode": {"episode": 6, "airingAt": 1800000000}}]}}}).encode()
        with mock.patch("urllib.request.urlopen", return_value=answer(reply)) as opened, mock.patch("time.sleep"):
            got = metadata.anilist_airing(["61942"])
        self.assertEqual(got, {"61942": {"status": "RELEASING", "episodes": 13, "next": {"e": 6, "at": 1800000000}}})
        sent = json.loads(opened.call_args[0][0].data)
        self.assertEqual(sent["variables"]["ids"], [61942])      # (only MyAnimeList's numbers go)
        patch = self.app._anilist_patch({"seasons": [{"number": 1, "episodes": 0}]}, got["61942"])
        self.assertEqual((patch["aired"], patch["next_air"]["e"], patch["last_air"]["e"], patch["episodes_total"]), (5, 6, 5, 13))

    def test_a_show_whose_next_episode_is_out_is_looked_at_again(self):
        now = time.time()
        item = self.app.store.add(dict(new_item("tv", {"source": "tmdb", "source_id": "tv/1", "title": "Show",
                                                        "airing_status": "Returning Series",
                                                        "next_air": {"s": 1, "e": 4, "at": int(now - 600)}}),
                                       format="series"))
        self.app._air_checked = {item["id"]: now - 3600}          # (looked at an hour ago - before the episode came out)
        with mock.patch.object(self.app, "refresh_metadata") as refresh, mock.patch("time.sleep"):
            self.app.refresh_airing(now)
        refresh.assert_called_once()
        with mock.patch.object(self.app, "refresh_metadata") as refresh, mock.patch("time.sleep"):
            self.app.refresh_airing(now + 60)
        refresh.assert_not_called()                              # (just looked at)

    def test_latest_episodes_new_ones_not_watched_then_the_coming_week(self):
        day = lambda d: time.strftime("%Y-%m-%d", time.localtime(time.time() + d * 86400))  # noqa: E731
        a = self.app.store.add(dict(new_item("tv", {"source": "tmdb", "source_id": "tv/1", "title": "New",
                                                     "last_air": {"s": 2, "e": 5, "date": day(-2)}}), format="series"))
        self.app.store.update(a["id"], {"progress": {"season": 2, "episode": 5}})
        self.app.store.add(dict(new_item("anime", {"source": "mal", "source_id": "2", "title": "Soon",
                                                        "next_air": {"s": 1, "e": 7, "at": int(time.time() + 2 * 86400)}}), format="series"))
        c = self.app.store.add(dict(new_item("tv", {"source": "tmdb", "source_id": "tv/3", "title": "Seen",
                                                     "last_air": {"s": 1, "e": 3, "date": day(-1)}}), format="series"))
        self.app.store.update(c["id"], {"progress": {"season": 1, "episode": 4}})
        got = self.app.latest()["episodes"]
        self.assertEqual([(x["title"], x["when"], x["e"]) for x in got], [("New", "new", 5), ("Soon", "soon", 7)])
        self.assertNotIn(c["id"], [x["item_id"] for x in got])  # (watched already)


# ---- your list and your downloads

class ListTest(unittest.TestCase):
    def setUp(self):
        from watchlist import store
        p = mock.patch.object(store, "CHECK_EVERY", 0)
        p.start()
        self.addCleanup(p.stop)
        self.root = Path(tempfile.mkdtemp(prefix="wa-r18-"))
        self.cloud = self.root / "cloud"
        self.cloud.mkdir()

    def test_what_was_saved_while_the_sync_folder_was_away_comes_back(self):
        app = App(self.root / "pc")
        app.set_sync_folder(str(self.cloud))
        app.store.add(new_item("movie", {"title": "Before", "source": "tmdb", "source_id": "movie/1"}))
        self.cloud.rename(self.root / "gone")
        self.cloud.write_text("")                     # (a file where the folder was: it can't be made again)
        app.store.add(new_item("movie", {"title": "While away", "source": "tmdb", "source_id": "movie/2"}))
        self.assertTrue(app.store.away)
        app.shutdown()
        self.cloud.unlink()
        (self.root / "gone").rename(self.cloud)
        again = App(self.root / "pc")
        self.addCleanup(again.shutdown)
        self.assertEqual(sorted(i["title"] for i in again.store.list()), ["Before", "While away"])
        data = json.loads((self.cloud / "watchlist.json").read_text(encoding="utf-8"))
        self.assertIn("While away", [i["title"] for i in data["items"]])     # (and the sync folder has it again)

    def test_a_finished_episodes_place_doesnt_come_back_from_the_other_computer(self):
        a, b = App(self.root / "a"), App(self.root / "b")
        self.addCleanup(a.shutdown)
        self.addCleanup(b.shutdown)
        for app in (a, b):
            app.set_sync_folder(str(self.cloud))
        item = a.store.add(new_item("tv", {"title": "Show", "source": "tmdb", "source_id": "tv/1"}))
        a.store.update(item["id"], {"positions": {"1:3": {"pos": 600, "dur": 1400, "at": time.time()}}})
        self.assertIn("1:3", b.store.get(item["id"])["positions"])
        a.store.update(item["id"], {"positions": {"1:3": None}})              # (finished)
        b.store.update(item["id"], {"review": {"stars": 4, "text": "", "at": time.time()}})
        self.assertEqual(a.store.get(item["id"])["positions"], {})
        self.assertEqual(b.store.get(item["id"])["positions"], {})

    def test_a_place_saved_on_the_other_computer_a_moment_ago_stays(self):
        a, b = App(self.root / "a"), App(self.root / "b")
        self.addCleanup(a.shutdown)
        self.addCleanup(b.shutdown)
        for app in (a, b):
            app.set_sync_folder(str(self.cloud))
        item = a.store.add(new_item("tv", {"title": "Show", "source": "tmdb", "source_id": "tv/1"}))
        from watchlist import store
        with mock.patch.object(store, "CHECK_EVERY", 60):
            a.store.get(item["id"])                                            # (a looked a moment ago)
            b._save_position(item["id"], {"key": "1:2"}, 600, 1400)
            a._save_position(item["id"], {"key": "1:3"}, 300, 1400)            # (within that moment)
        self.assertEqual(sorted(a.store.get(item["id"])["positions"]), ["1:2", "1:3"])
        self.assertEqual(sorted(b.store.get(item["id"])["positions"]), ["1:2", "1:3"])
        a._finished_entry(item["id"], {"key": "1:3"})
        self.assertEqual(sorted(b.store.get(item["id"])["positions"]), ["1:2"])

    def test_a_title_deleted_on_the_other_computer_stops_its_torrents_here(self):
        app = App(self.root / "t")
        self.addCleanup(app.shutdown)
        item = app.store.add(new_item("tv", {"title": "Gone", "source": "tmdb", "source_id": "tv/9"}))
        app.store.delete(item["id"])
        app.torrents.records = {"h": {"item_id": item["id"]}, "k": {"item_id": "still-here"}}
        with mock.patch.object(app.torrents, "forget_item") as forget:
            app.forget_deleted_torrents()
        forget.assert_called_once_with(item["id"])

    def test_a_title_back_in_the_list_keeps_its_torrents(self):
        app = App(self.root / "t2")
        self.addCleanup(app.shutdown)
        item = app.store.add(new_item("tv", {"title": "Back", "source": "tmdb", "source_id": "tv/8"}))
        app.torrents.records = {"h": {"item_id": item["id"]}}
        with mock.patch.object(app.store, "deleted_ids", return_value={item["id"]}), \
                mock.patch.object(app.torrents, "forget_item") as forget:
            app.forget_deleted_torrents()                  # (deleted there, then changed there after: it's back)
        forget.assert_not_called()

    def test_a_file_a_phone_plays_isnt_deleted(self):
        app = App(self.root / "p")
        self.addCleanup(app.shutdown)
        app.web_sessions["dev"] = mock.Mock(ended=False, entries=[{"path": "D:/dl/ep1.mkv"}])
        app.web_jobs.by_device["dev"] = mock.Mock(source="D:/dl/ep2.mkv")
        self.assertTrue({"D:/dl/ep1.mkv", "D:/dl/ep2.mkv"} <= app.torrents._playing_paths())


# ---- nothing opens this computer to the internet

class SecurityTest(unittest.TestCase):
    def test_the_phone_link_listens_on_home_and_tailscale_addresses_only(self):
        for ip, ok in (("192.168.1.20", True), ("10.0.0.5", True), ("172.20.1.1", True), ("100.101.102.103", True),
                       ("8.8.8.8", False), ("127.0.0.1", False), ("169.254.1.1", False)):
            self.assertEqual(remote._usable(ip), ok, ip)

    def test_an_ai_helpers_plain_http_address_only_on_this_computer(self):
        self.assertTrue(config.clean_ai_custom([{"name": "Local", "url": "http://127.0.0.1:11434/v1", "kind": "openai"}]))
        with self.assertRaises(ValueError):
            config.clean_ai_custom([{"name": "Elsewhere", "url": "http://evil.test/v1", "kind": "openai"}])

    def test_a_subtitle_is_only_taken_from_a_web_address(self):
        with self.assertRaises(subfinder.SubError):
            subfinder.download({"url": "file:///C:/Windows/win.ini"})

    def test_a_phone_moving_an_ai_helper_elsewhere_doesnt_take_its_key_with_it(self):
        from watchlist.server import MASK, Handler
        app = App(tempfile.mkdtemp(prefix="wa-r18-"))
        self.addCleanup(app.shutdown)
        app.settings.update({"ai_custom": [{"id": "h1", "name": "Mine", "url": "https://api.mine.test/v1", "kind": "openai", "key": "sk-secret"}]})
        h = Handler.__new__(Handler)
        h.app, h.remote = app, True

        def put(url):
            h.api_put_settings({"ai_custom": [{"id": "h1", "name": "Mine", "url": url, "kind": "openai", "key": MASK}]})
            return app.settings.get()["ai_custom"][0]["key"]
        self.assertEqual(put("https://api.mine.test/v1/"), "sk-secret")      # (left where it was: kept)
        self.assertEqual(put("https://phone-chose.test/v1"), "")             # (moved by a phone: typed again)


if __name__ == "__main__":
    unittest.main()
