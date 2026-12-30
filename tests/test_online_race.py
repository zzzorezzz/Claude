"""Every site searched at once when none is chosen. Settings' "my sites in their order": the first
in order plays if it has the video within RACE_WAIT seconds of another; else the one that has it.
"Whichever finds it first" (the default): the first to have it. One only."""
import tempfile
import time
import unittest

from watchlist import scrape
from watchlist.server import App, OnlineError


class OnlineRaceTest(unittest.TestCase):
    def setUp(self):
        self.app = App(tempfile.mkdtemp())
        self.app.RACE_WAIT = 0.6
        self.app.settings.update({"site_order": "mine"})
        self.sites = [{"id": "a", "name": "A", "url": "https://a.example/s?q={title}"},
                      {"id": "b", "name": "B", "url": "https://b.example/s?q={title}"}]
        self.item = {"id": "x", "title": "X", "format": "series"}

    def race(self, plan):
        """plan: site id -> (seconds, found or an error message)."""
        def resolve(site, item, season, episode, track="", fresh=False):
            secs, got = plan[site["id"]]
            time.sleep(secs)
            if isinstance(got, str):
                raise scrape.ScrapeError(got)
            return got
        self.app.scraper.resolve = resolve
        return self.app._online_race(self.item, "1:1", 1, 1, "", self.sites)

    def test_the_first_site_wins_when_it_comes_in_time(self):
        site, got = self.race({"a": (0.3, {"url": "A"}), "b": (0.05, {"url": "B"})})
        self.assertEqual((site["id"], got["url"]), ("a", "A"))

    def test_another_site_plays_when_the_first_takes_too_long(self):
        t0 = time.time()
        site, got = self.race({"a": (3.0, {"url": "A"}), "b": (0.05, {"url": "B"})})
        self.assertEqual((site["id"], got["url"]), ("b", "B"))
        self.assertLess(time.time() - t0, 2.0)

    def test_by_default_whichever_finds_it_first_plays(self):
        self.app.settings.update({"site_order": "fastest"})
        t0 = time.time()
        site, got = self.race({"a": (1.5, {"url": "A"}), "b": (0.05, {"url": "B"})})
        self.assertEqual((site["id"], got["url"]), ("b", "B"))
        self.assertLess(time.time() - t0, 1.0)

    def test_another_site_plays_when_the_first_has_nothing(self):
        site, got = self.race({"a": (0.05, "not there"), "b": (0.2, {"url": "B"})})
        self.assertEqual(site["id"], "b")

    def test_a_site_that_only_opens_in_the_browser_waits_for_one_with_a_video(self):
        self.app.settings.update({"site_order": "fastest"})
        self.assertEqual(self.race({"a": (0.05, {"url": ""}), "b": (0.4, {"url": "B"})})[0]["id"], "b")
        self.assertEqual(self.race({"a": (0.05, {"url": ""}), "b": (0.1, "not there")})[0]["id"], "a")
        self.app.settings.update({"site_order": "mine"})                  # (yours in order, and it's the first)
        self.assertEqual(self.race({"a": (0.05, {"url": ""}), "b": (0.3, {"url": "B"})})[0]["id"], "a")

    def test_a_server_that_sends_nothing_is_the_last_resort(self):
        self.app.settings.update({"site_order": "fastest"})
        self.assertEqual(self.race({"a": (0.05, {"url": "A", "silent": True}), "b": (0.4, {"url": "B"})})[0]["id"], "b")
        self.assertEqual(self.race({"a": (0.05, {"url": "A", "silent": True}), "b": (0.1, "not there")})[0]["id"], "a")

    def test_nothing_anywhere_says_why(self):
        with self.assertRaises(OnlineError) as e:
            self.race({"a": (0.05, "not there"), "b": (0.05, "nor here")})
        self.assertIn("A: not there", str(e.exception))
        self.assertIn("B: nor here", str(e.exception))


if __name__ == "__main__":
    unittest.main()
