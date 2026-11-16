"""Round 17 (1.4.1): the right season and the right episode - a site's own episode address, the
episode the page really went to, MyAnimeList's number on a result's page, each season's year,
asked when it's still close, "Is this the right one?", Find it myself teaching the whole title,
and the order of your sites."""
import tempfile
import time
import unittest
from unittest import mock

from watchlist import scrape, webtools
from watchlist.server import App

MIRURO = "https://www.miruro.test/watch/abc/my-hero-academia-vigilantes-season-2"
SITE = {"id": "s1", "name": "Site", "url": "https://site.test/search?q={title}"}


def tmdb_show(**kw):
    return dict({"id": "v", "title": "My Hero Academia: Vigilantes", "source": "tmdb", "source_id": "tv/1234", "type": "anime",
                 "format": "series", "year": 2025, "seasons": [{"number": 1, "episodes": 13, "year": 2025},
                                                               {"number": 2, "episodes": 13, "year": 2026}]}, **kw)


def mal_show(**kw):
    return dict({"id": "m", "title": "Vigilante: Boku no Hero Academia Illegals 2nd Season", "source": "mal", "source_id": "61942",
                 "type": "anime", "format": "series", "year": 2026, "seasons": [{"number": 1, "episodes": 13}]}, **kw)


class EpisodeAddressTest(unittest.TestCase):
    def setUp(self):
        self.s = scrape.Scraper(tempfile.mkdtemp())
        self.s._episode_index = lambda *a, **k: {"eps": {}, "final": MIRURO, "itself": True, "cached": False}

    def test_a_one_season_title_takes_its_own_episodes_number_not_s_and_e(self):
        # (Miruro: "?s=2&e=3" was ignored - it played the episode it remembered, S2E5)
        url, _, _ = self.s._episode_on(SITE, tmdb_show(), {"url": MIRURO, "name": "My Hero Academia: Vigilantes Season 2"},
                                       2, 2, 3, 16)
        self.assertEqual(url, MIRURO + "?ep=3")

    def test_a_site_whose_addresses_are_tmdbs_still_gets_s_and_e(self):
        page = "https://tv.test/watch/1234"
        self.s._episode_index = lambda *a, **k: {"eps": {}, "final": page, "itself": True, "cached": False}
        url, _, _ = self.s._episode_on(SITE, tmdb_show(), {"url": page, "name": "My Hero Academia: Vigilantes"}, 2, 2, 3, 16)
        self.assertEqual(url, page + "?s=2&e=3")

    def test_the_whole_shows_page_counts_on_through_the_seasons(self):
        url, _, _ = self.s._episode_on(SITE, tmdb_show(), {"url": MIRURO, "name": "My Hero Academia: Vigilantes"}, 2, 2, 3, 16)
        self.assertEqual(url, MIRURO + "?ep=16")


class WentElsewhereTest(unittest.TestCase):
    def test_episode_numbers_in_addresses(self):
        for url, n in [("https://a.test/w/x?ep=3", 3), ("https://a.test/watch/x-5uow1/ep-16", 16), ("https://a.test/episode-7/", 7),
                       ("https://a.test/watch/1396", None), (f"https://a.test/x{scrape.CLICK_MARK}Episode%202", None)]:
            self.assertEqual(scrape.episode_in(url), n, url)
        self.assertEqual(scrape.went_elsewhere(3, {"href": "https://a.test/w/x?ep=5", "marked": 0}), 5)
        self.assertIsNone(scrape.went_elsewhere(3, {"href": "https://a.test/w/x?ep=3", "marked": 3}))
        # (a site whose ?ep= is an id - HiAnime's - and whose list marks the episode's number: not moved)
        self.assertIsNone(scrape.went_elsewhere(2142, {"href": "https://a.test/watch/x-100?ep=2142", "marked": 3}))
        self.assertIsNone(scrape.went_elsewhere(None, {"href": "https://a.test/w/x?ep=5"}))

    def test_a_page_that_went_to_another_episode_is_opened_again_without_what_it_remembers(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        cleans, where = [], iter([{"href": MIRURO + "?ep=5", "marked": 5}, {"href": MIRURO + "?ep=3", "marked": 3}])

        def catch(target, click=None):
            cleans.append(webtools._clean())
            return {"url": f"https://cdn.test/{len(cleans)}.m3u8", "headers": {"Referer": target}, "where": next(where)}
        s.catch = catch
        with mock.patch.multiple(scrape, scrambled_playlist=lambda *a, **k: False, scrambled_video=lambda *a, **k: False,
                                 refused=lambda *a, **k: False, hls_length=lambda *a, **k: None,
                                 master_playlist=lambda url, *a, **k: url, site_subtitles=lambda *a, **k: []), \
                mock.patch.object(s, "_catcher", return_value=True):
            got = s._catch_stream(MIRURO + "?ep=3", None)
        self.assertEqual(cleans, [False, True])
        self.assertEqual(got["url"], "https://cdn.test/2.m3u8")
        self.assertFalse(webtools._clean())

    def test_one_that_goes_there_again_isnt_taken(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        s.catch = lambda target, click=None: {"url": "https://cdn.test/5.m3u8", "headers": {}, "where": {"href": MIRURO + "?ep=5"}}
        with mock.patch.object(s, "_catcher", return_value=True):
            self.assertIsNone(s._catch_stream(MIRURO + "?ep=3", None))

    def test_where_a_page_is_comes_back_from_it(self):
        opts = {}
        self.assertTrue(webtools.where_signal(webtools.WHERE + '%7B%22h%22%3A%22https%3A%2F%2Fa.test%2Fx%3Fep%3D5%22%2C%22a%22%3A5%7D', opts))
        self.assertEqual(opts["where"], {"href": "https://a.test/x?ep=5", "marked": 5})


class WhichTitleTest(unittest.TestCase):
    def test_each_seasons_year_is_what_an_anime_site_is_matched_on(self):
        self.assertEqual(scrape.wanted_of(tmdb_show(), 2)["year"], 2026)
        self.assertEqual(scrape.wanted_of(tmdb_show(), 1)["year"], 2025)
        self.assertIsNone(scrape.season_year(tmdb_show(seasons=[{"number": 1, "episodes": 13}, {"number": 2, "episodes": 13}]), 2))
        self.assertEqual(scrape.wanted_of(mal_show())["year"], 2026)

    def test_ids_and_years_on_a_page(self):
        self.assertEqual(scrape.page_ids('<a href="https://myanimelist.net/anime/61942">MAL</a> anilist.co/anime/195322'),
                         {"mal": {"61942"}, "anilist": {"195322"}})
        self.assertEqual(scrape.page_ids('{"idMal": 61942, "anilistId": "195322"}')["mal"], {"61942"})
        self.assertEqual(scrape.page_year("<div>TV Series Completed 13 Episodes 2025 Official Site</div>"), 2025)
        self.assertEqual(scrape.page_year("<li>Premiered: Winter 2026</li>"), 2026)
        self.assertIsNone(scrape.page_year("<p>no year here</p>"))

    def test_the_result_whose_page_names_the_titles_myanimelist_number_is_it(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        pages = {"https://s.test/a/1": '<a href="https://myanimelist.net/anime/60001">MAL</a>',
                 "https://s.test/a/2": '<a href="https://myanimelist.net/anime/61942">MAL</a>'}
        s._episodes = lambda url, fresh=False: ({}, url, None, pages[url])
        ranked = [{"url": "https://s.test/a/1", "name": "Vigilantes", "score": 70},
                  {"url": "https://s.test/a/2", "name": "Vigilantes Season 2", "score": 66}]
        got, by_id = s._by_ids(mal_show(), ranked, False)
        self.assertTrue(by_id)
        self.assertEqual([c["url"] for c in got], ["https://s.test/a/2"])  # (the other page is another title's: left out)

    def test_named_alike_told_apart_by_the_seasons_year_on_their_pages(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        pages = {"https://az.test/anime/s1": "<div>13 Episodes 2025</div>", "https://az.test/anime/s2": "<div>13 Episodes 2026</div>"}
        s._episodes = lambda url, fresh=False: ({}, url, None, pages[url])
        alike = [{"url": "https://az.test/anime/s1", "name": "Vigilante: Boku no Hero Academia Illegals", "score": 100},
                 {"url": "https://az.test/anime/s2", "name": "Vigilante: Boku no Hero Academia Illegals", "score": 100}]
        s._page_years(alike)
        self.assertEqual(s._by_year(alike, dict(tmdb_show(), year=2026))["url"], "https://az.test/anime/s2")
        self.assertEqual(s._by_year(alike, dict(tmdb_show(), year=2025))["url"], "https://az.test/anime/s1")

    def test_two_with_the_same_number_of_episodes_arent_a_guess(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        s._episodes = lambda url, fresh=False: ({(None, n): f"{url}/{n}" for n in range(1, 14)}, url, None, "")
        alike = [{"url": "https://az.test/a", "name": "X"}, {"url": "https://az.test/b", "name": "X (2026)"}]
        self.assertIsNone(s._by_episodes(alike, tmdb_show(), 2))


class ReviewFixesTest(unittest.TestCase):
    def test_a_weak_match_left_after_another_titles_is_asked_about(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        s.search = lambda site, item, season: [{"url": "https://s.test/a/1", "name": "Vigilantes", "score": 80, "names": ["Vigilantes"]},
                                               {"url": "https://s.test/a/9", "name": "Vigilantes Recap", "score": 55, "names": ["x"]}]
        s._by_ids = lambda item, ranked, by_id: ([c for c in ranked if c["url"].endswith("9")], False)
        with self.assertRaises(scrape.ScrapeError) as e:
            s._entry(SITE, mal_show(id="w"), None)
        self.assertTrue(e.exception.choices)

    def test_an_id_in_the_address_isnt_a_way_to_the_episodes(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        s.learn_episode(tmdb_show(id="t2"), SITE, 1, 3, "https://tv.test/tv/1399")
        self.assertFalse((s.remembered("t2", SITE) or {}).get("patterns"))
        s.learn_episode(tmdb_show(id="t3"), SITE, 1, 3, "https://hi.test/watch/x-100?ep=2142")
        self.assertFalse((s.remembered("t3", SITE) or {}).get("patterns"))

    def test_another_title_chosen_forgets_the_old_titles_address(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        item = mal_show(id="t4")
        s.learn_episode(item, SITE, 1, 3, "https://ak.test/watch/old-1/ep-3")
        s._entry(SITE, item, None, pin="https://ak.test/watch/new-2")
        self.assertEqual((s.remembered("t4", SITE) or {}).get("patterns"), {})

    def test_your_episode_pages_of_the_same_title_are_kept(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        item = mal_show(id="t5")
        s.set_episode(item, SITE, 1, 7, "https://ak.test/watch/show-1/ep-7")
        s.set_episode(item, SITE, 1, 8, "https://other.test/x")
        s.learn_episode(item, SITE, 1, 3, "https://ak.test/watch/show-1/ep-3")
        eps = s.remembered("t5", SITE)["episodes"]
        self.assertEqual(sorted(eps.values()), ["https://ak.test/watch/show-1/ep-3", "https://ak.test/watch/show-1/ep-7"])

    def test_a_card_word_comes_off_but_not_a_titles_own(self):
        page = scrape.parse('<a href="/w/1">Loading... Play BURN THE WITCH #0.8</a><a href="/w/2">Play It Cool, Guys</a>'
                            '<a href="/watch/abc/my-hero-academia-vigilantes">Play My Hero Academia: Vigilantes</a>'
                            '<a href="/w/play-it-cool-guys-2">Play It Cool, Guys 2</a>', "https://s.test/")
        self.assertEqual([c["name"] for c in scrape.candidates(page, "https://s.test/search?q=x")],
                         ["BURN THE WITCH #0.8", "Play It Cool, Guys", "My Hero Academia: Vigilantes", "Play It Cool, Guys 2"])

    def test_a_tv_sites_whole_show_is_matched_on_the_shows_year(self):
        self.assertEqual(scrape.wanted_of(tmdb_show(type="tv"), 2)["year"], 2025)


class TitleCheckTest(unittest.TestCase):
    def setUp(self):
        self.app = App(tempfile.mkdtemp(prefix="wa-r17-"))
        self.app.settings.update({"video_sites": [{"name": "Site", "url": SITE["url"], "types": ["anime"]}]})
        self.site = self.app.settings.get()["video_sites"][0]
        self.item = mal_show(id="it")
        self.app.scraper._remember("it", self.site, entries={"": {"url": "https://s.test/a/1", "name": "Vigilantes", "at": time.time()}},
                                   others=[{"url": "https://s.test/a/1", "name": "Vigilantes", "score": 70, "year": 2025},
                                           {"url": "https://s.test/a/2", "name": "Vigilantes Season 2", "score": 66}])

    def tearDown(self):
        self.app.shutdown()

    def test_asked_once_until_you_say_its_right(self):
        with mock.patch.object(self.app, "_video_sites", return_value=[self.site]):
            first = self.app.title_check(self.item, self.site["id"])
            self.assertEqual((first["name"], first["year"], len(first["choices"])), ("Vigilantes", 2025, 2))
            self.assertIsNone(self.app.title_check(self.item, self.site["id"]))           # (shown once)
            self.assertIsNotNone(self.app.title_check(self.item, self.site["id"], mark=False))
            self.app.confirm_title(self.item, {"site": self.site["id"]})
            self.assertIsNone(self.app.title_check(self.item, self.site["id"], mark=False))
            # (asked for in the player - the wrong title - after "Yes": still the choices)
            self.assertEqual(len(self.app.title_check(self.item, self.site["id"], mark=False, asked=True)["choices"]), 2)

    def test_the_wrong_title_pressed_in_the_player_asks_in_the_window(self):
        session = mock.Mock(item_id="it")
        session.current.return_value = {"key": "1:3", "web": True}
        self.app._online_found[("it", "1:3")] = (self.site, {"url": "https://cdn.test/v.m3u8"}, time.time())
        with mock.patch.object(self.app, "_video_sites", return_value=[self.site]), \
                mock.patch.object(self.app.store, "get", return_value=self.item), \
                mock.patch("watchlist.launcher.bring_to_front"):
            self.app._wrong_title(session)
        ask = self.app.title_ask()
        self.assertEqual((ask["item_id"], ask["episode"], ask["url"]), ("it", 3, "https://s.test/a/1"))
        self.assertIsNone(self.app.title_ask())                       # (asked once)


class FoundYourselfTest(unittest.TestCase):
    def test_the_page_you_found_is_the_title_and_the_way_to_every_episode(self):
        s = scrape.Scraper(tempfile.mkdtemp())
        item = tmdb_show(id="t")
        # (the second season's 3rd episode is the site's 16th: it counts on through the seasons)
        s.learn_episode(item, SITE, 2, 3, "https://ak.test/watch/vigilantes-5uow1/ep-16")
        entry, _ = s._entry(SITE, item, 2)
        self.assertEqual((entry["url"], entry["pinned"]), ("https://ak.test/watch/vigilantes-5uow1/ep-16", True))
        s._episode_index = lambda *a, **k: {"eps": {}, "final": entry["url"], "itself": False, "cached": False}
        url, _, _ = s._episode_on(SITE, item, entry, 2, 2, 5, 18)
        self.assertEqual(url, "https://ak.test/watch/vigilantes-5uow1/ep-18")
        self.assertEqual(s.linked_episodes(item["id"], SITE).get("2:3") or
                         (s.remembered(item["id"], SITE)["episodes"]).get("2:2:3"), "https://ak.test/watch/vigilantes-5uow1/ep-16")

    def test_addresses_with_the_number_last(self):
        self.assertEqual(scrape._numbered("http://az.test/anime/kzjpyxh5/3", 3, "{n}"), "http://az.test/anime/kzjpyxh5/{n}")
        self.assertEqual(scrape._numbered("https://m.test/w/x?ep=3&lang=en", 3, "{n}"), "https://m.test/w/x?ep={n}&lang=en")


class SiteOrderTest(unittest.TestCase):
    def test_the_setting_is_kept_and_checked(self):
        app = App(tempfile.mkdtemp(prefix="wa-r17-"))
        try:
            self.assertEqual(app.settings.get()["site_order"], "fastest")
            app.settings.update({"site_order": "mine"})
            self.assertEqual(app.settings.get()["site_order"], "mine")
            with self.assertRaises(ValueError):
                app.settings.update({"site_order": "slowest"})
        finally:
            app.shutdown()


if __name__ == "__main__":
    unittest.main()
