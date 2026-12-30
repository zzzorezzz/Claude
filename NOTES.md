# Notes: where we left off, and how the builds work

## Round 1.6.2 (2026-12-30): an episode that only loads

Docs: `dist/1.6.2/`. Tests: in `tests/test_round19.py`.

- **Unanswered requests**: AnikotoTV's CDNs leave one now and then; mpv's curl backend never asks again (`--network-timeout` doesn't help - tried; `--curl-enabled=no` plays nothing). `App._watch_stalls` (a thread per session with a site's video): waiting for `STALLED` 7 s -> `session.swap` to the relay (`hlsfix.local_url`), which asks again (`_open_again`, `_rest` carries a piece on with Range); 25 s more -> `_early_end`. Playlist entries still being found (`/online/`) don't count: only once `_online_found` has them.
- **A server that sends nothing**: `scrape.video_comes` (first piece of the best stream, twice 4 s; 401/403 count as coming) in `_check_caught` -> `silent`: other servers first, kept as the last resort (`quiet`), never remembered, not reused by `_episode_video`. `brief` presses give way after 10 s when another of the same kind follows.
- **Other sites**: `_Finds` / `_look_on` (several sites searched, `late`), `_online_race(chosen=)` (your chosen site alone for `LOOK_LATE` 8 s; background look-ups still go in order), `_racing.kept` (play_scraped keeps the race going until `_web_started`), `_next_find` (a site that has it, else whichever is first of this site's next server and the others). `_web_started(ready=)` gives up after `START_WAIT` 15 s when another is ready.

## Round 1.6.1 (2026-12-30): what the user found trying 1.6

Docs: `dist/1.6.1/`. Tests: in `tests/test_round19.py`.

- **Covers**: the user's network resets every connection to myanimelist.net (site, API and cdn; any browser). `img` error on a MAL cover -> `otherCover` -> POST `/api/covers` -> `App.covers` (MAL id from the list's posters or `metadata.COVER_IDS`, filled by `MAL._picture`) -> `anilist_covers`, kept a month in `covers.json`. `retryPictures` (focus, online, every 2 min). Searching MyAnimeList still needs its API.
- **Sub / Dub** (`resolve`'s auto path): the page's server list may be older than the press (`webtools.list_is_old` -> `caught["old_list"]`): then the version pressed is what plays. A page that plays the other version unpressed is opened `clean`, then that version's servers are pressed. `press_again`: a Sub / Dub press without a video in 10 s, once.
- **Another site**: `ScrapeError.missing` ("title" / "episode", only when the site answered) -> `found["instead"]` -> `App._instead` -> toast and OSD.
- **Search pages**: `render(cards=True)` doesn't take a page with 3 links or fewer for settled (`still_empty`): Atlantic's results came after the look on 4 of 6 fresh browsers.
- Top bar: `/watched` marks only Watched (Collections only in the phone's bar, which has no Watched).

## Round 1.6 (2026-12-30): read again from the ground up; motion

Docs: `dist/1.6/`. Tests: `tests/test_round19.py`. Four independent reviews of the whole app (59 findings), then two of the 1.6 diff (12 interface, 11 Python): all fixed unless listed under "Not done".

- **Motion** (`web/motion.js`, loaded before phone.js; "Motion" section at the end of `style.css`): the ten animations of the user's video. `glideAll` (highlight in `.nav`/tabs/segments), `holdButton` (700 ms; `confirmModal` uses it when the ok label starts with Delete/Remove/End/Stop sharing/Sign out), `buttonWorks` (`api()` marks the pressed button), `menuGrowsFrom`/`menuGoes`, `swinging`, elastic pull (wheel; not on Apple, which has its own), `heartHTML`. Closing windows move to `#modal-out` for 170 ms - style both with `:is(#modal-root, #modal-out) .overlay`. A new web file needs `sw.js`, `remote.py` SHELL and `__main__.py`'s web_files check.
- **Interface**: `setView` skips identical HTML (`view._html`) - anything else that writes `#view` must go through it; `setHTML` likewise for lists. `/api/version?places=` + `moved` (places saved without a new list version). Favourites = item `favorite` (time or null), synced.
- **Finder**: `_plain_score` (names that are only numbers/common words), `_own_years`, `counts_on` (a whole show's page numbered on through the seasons), `_begin`/`_chosen` (your pick isn't undone by a lookup already going), `webtools.carried(fn, stop)`/`stopped()` (losers of a race stop; nothing they read is remembered), `no_such_button` (quick Sub: given up in the same page; only the page script's NO_CLICK counts towards `no_sub_switch`), a page with no video and no servers is opened once more.
- **Pages that get stuck** (`webtools`, used by `cdp.py` too): `failed_page` (the browser's own error page - a dropped connection - is opened again after 1.2 s, twice at most), `came_to_nothing` (ends a catch early so it can be opened again: 8 s after a quick Sub press without a video - Miruro's player sometimes never starts after it, in 1.5 too -, 15 s with nothing at all, or still on the error page). `CLICK_JS` doesn't run on the error page: its "no such button" used to count towards `no_sub_switch`. `cdp._Page.go` tries a dropped connection again at once (`errorText`); a title page the browser couldn't open (`_here.unopened`) is `unsure`: nothing kept. On the user's connection a brand-new Chromium profile gets ERR_QUIC_PROTOCOL_ERROR / ERR_CONNECTION_RESET on about 1 page in 4 (one lasting profile: 0 of 30; WebView2: 0 of 63), so tests with fresh profiles look worse than the app is. `--disable-quic` makes it worse, not better.
- **Data**: `config.read_json` waits for a held file, then `UNREADABLE` -> `write_json` keeps it as `.kept-<time>`; `Torrents._take_back` merges a kept `torrents.json` on the next start (renamed `.back-`), and nothing's deleted while `unread`. `store._open()` before any change; `update_many` patches carry `_of` (source, id).
- **Party**: a dropped connection rejoins for 60 s from when it was lost (`_lost_at`, until a Hello); a guest back before the host waits (`_no_host`); a host leaving says status "ended".
- **Server**: `_OnlyServer` takes the port exclusively (a second copy finds it taken); gzip + ETag for the phone's listener; `_shown_settings` masks keys to phones in GET and PUT.
- **Not done**: subtitles that arrive after the 8 s wait aren't added later; ffmpeg isn't throttled on long phone films; Miruro subtitles on Android.

## Round 1.5 (2026-12-27): the early end, faster finding, airing shows, the whole app judged

Docs: `dist/1.5/`. Tests: `tests/test_round18.py` (real-mpv ones need `WATCHLIST_MPV` + `packaging/ffmpeg`).

- **Early end** (Miruro "seek skips to the next episode"): `--keep-open=always` only with the watchlist_skip script (`scripted`); the Lua script decides the end: `at_the_end` (90% / last 120 s) -> `move_on`; else from a site -> `script-message watchlist-early-end <pos>` (pos = seek target until playback continues from it, else what was played); 3 at the same place -> OSD only. `App._early_end` -> `_found_again` (same server, fresh) -> `session.swap` (not if the key changed meanwhile). `watchlist-open-failed <index>` -> `_open_failed` (only once something played - the first is play_scraped's; once per 180 s) -> `session.replace_at`. Playlist start via `watchlist-start` script opt.
- **Finder**: `outcomes()` - two servers at once (the next after 8 s or a failure, any success taken); `no_sub_switch` counted (3 misses); `_read_once` (`_READS` thread-local per video's checks); `_anikoto_listing` (5-min `_LISTINGS`) + raw AnikotoTV servers; cached videos > 300 s checked with `refused()`; `_another_of_it`, `_browser_error`, `_exists` (redirects home / to another episode / up to the title = missing; a site's own address naming no episode = there); background never switches titles. `Scraper.last_note` (not thread-local) -> `/api/finding`.
- **Airing**: `metadata._tmdb_episode`, `anilist_airing` (MAL ids only); `App._airing_loop` (45 s, then 30 min; also `forget_deleted_torrents`), `refresh_airing`, `_anilist_patch`, `latest()` -> `/api/latest`; UI `episodeOut`, `.ep.unaired`, `drawLatest`.
- **Store**: `update()` positions are per key (None = finished -> `{"done": True, "at"}` tombstone, hidden by `_view`); callers send only the key they change. `_take_mirror` at start / use_file; write-back when the cloud copy lacks ours.
- **Security**: no UPnP/NAT-PMP anywhere (party direct = LAN only, torrents `enable_upnp` False); `remote._usable` private + Tailscale only; phone can't move an AI key to another URL; `ai_custom` http only for localhost; subtitles http(s) only.
- **Late 1.5** (after live checks): `_web_started` waits 25 s then (False) - play_scraped `session.stop()`s it and tries the next server (`starting` stays True on False); `seg_max_retry` removed (AnikotoTV's CDN 429s: mpv hammered ~4000 requests/100 s). Miruro subs: ASS at `.../a/*.jpeg` (octet-stream) - `webtools.disguised_sub` -> `opts["pictures"]` (request-time Fetch/XHR or non-picture answer, max 40, never in `subs`/videos) -> `scrape.site_subtitles(pictures=)` peeks 1 KB (`_peek_sub`). `watch_by_id` site pref (learned only when `_watch_shape` finds the page). `subtitle_tracks`: 12 readers, 6 per kind, "X 2" / "X (VTT)".
- Live 2026-12-27: Bingr (bingr.one: no DNS) and ShuttleTV (connection refused) are down. AnikotoTV's CDN gives 429s on and off (1.4.1 too).
- Reviewed twice by independent agents: 10 + 4 findings, all fixed (see the dist report).

## Round 1.4.1 (2026-11-17): the right season and episode, "Is this the right one?", site order

Docs: `dist/1.4.1/`. Tests: `tests/test_round17.py` (+ `tests/test_online_race.py` now sets `site_order`).

- **Episode address** (`Scraper._episode_on`): `?s=&e=` only when the page address carries the TMDB id; else `?ep=` with the season's own number, or the absolute number only for an entry that is the whole show (no season / part / arc in its name). (Miruro ignored `?s=2&e=3` and played its "continue watching" episode: S2E5.)
- **Where the page went**: `webtools.WHERE_JS` (catch windows; top frame reports href + the list's marked episode via `WHERE`, `where_signal` -> `caught["where"]`). `_catch_stream`: `episode_in(target)` vs `went_elsewhere()` (by the page's own address only - HiAnime's `?ep=` is an id and its list marks the number); once more with `CLEAN_JS` (localStorage/sessionStorage cleared at document start; `webtools.clean_next()` thread-local, `opts["clean"]` on Windows), then refused.
- **Which title**: `_by_ids` (MAL items: close results' pages read once - `_episodes_once`, 5 min memo - for MyAnimeList numbers, `page_ids`; also `page_year`) ; `season_year()` + TMDB seasons' `year` (metadata.py) used by `wanted_of` for anime only; `_page_years` + rewritten `_by_year` (name year exact, else the unique nearest year when all say one); `_by_episodes(alike, item, season)` uses the season's count and returns None on a tie -> choices. MATCH_TO_PLAY re-checked after `_by_ids`. `candidates` drops a card's "Loading... Play" from the shown name when the address shows it isn't the title's.
- **Is this the right one?**: `Scraper.title_check/confirm_entry` (`told`, `confirmed` - kept like `pinned`), `App.title_check/confirm_title/_wrong_title/title_ask`, play_scraped returns `check` + mpv OSD; Shift+W (`input.conf` W -> `wrong-title` -> `watchlist-wrong-title`) sets `_title_ask`, `/api/version` returns `ask` (local only), `/api/title-ask` (LOCAL_ONLY), `/api/items/<id>/site-title`. app.js `titleCheck` (toast card) / `chooseSiteTitle` -> `pickSiteTitle` (shows years, "playing now").
- **Find it myself**: `Scraper.learn_episode` (pinned entry = the page; `patterns[key] = {"url" with {n}, "offset"}` only when the address's number is the episode's or its absolute; earlier episode pages of the same title kept). Pin paths clear `patterns`.
- **Site order**: settings `site_order` ("fastest" default, "mine"); `_online_race`: fastest = first to have it, mine = RACE_WAIT 90 s for the first.
- Reviewed by an independent agent; all 10 findings fixed (see dist report).
- **Builds**: GitHub's Mac lost the local torrent seeder in `TorrentTest` three runs in a row (then the 8-minute limit, which covers the retry): `TorrentTest` is now skipped on GitHub's Mac as on its Windows (it still runs here and on Linux). Android 13's emulator crashed once (video decoding), passed on re-run.

## Round 1.4 (2026-11-13): every subtitle a site has, Sub / Dub on the right episode, quiet hidden pages

Docs: `dist/1.4/` (update log, guide, `Watch Anything - Report.md`). Tests: `tests/test_round16.py`.

- **Subtitles** (`scrape.py`): `page_subtitles(html, base)` reads subtitle lists written into a page (`_unescape_page` undoes escaped quotes (backslash-u0022), `\\\/`, `&quot;` - AniZone's Livewire snapshot) and `<track>` tags; `webtools.SUBS_JS` (catch windows, WebView2 and Chromium/phone) wraps fetch/XHR and reports subtitle lists in JSON answers + `<track>`s through `SUBS` (`subs_signal` -> `opts["listed"]`, returned as `caught["listed"]`). `site_subtitles(urls, headers, pages, listed)` puts them together (pages read in parallel, any error ignored) -> `subtitle_tracks()`: labelled files with a language are taken at their word (AniZone lists 64), the rest read (`_sub_lines`: thumbnails / chapters dropped; language from label, then `_content_lang`, then `_url_lang` - whole words only, a hashed name isn't a language); a short English file beside a long one = forced. Order: whole English, English dub captions, English forced, other languages. `found["subtitles"]` = [{"url", "label", "lang", "forced", "dub", "format", "lines"}], `found["subtitle"]` = the first. `pick_subtitle` kept (first of `subtitle_tracks`).
- **Player** (`server.py`): `_site_subs(found, choose)` -> every track for mpv via `_sub_link` (`/subs/<token>/<sid>.<srt|ass|vtt>`, Handler `_site_sub`, local only, fetched with the site's Referer: Miruro's `.jpeg` subs load); chosen: whole English for sub, English forced for dub, none when you have saved subs ("Your subtitles", first in `extras`; `_web_entry` sets `added_sub`/`added_mine`). `watchlist_skip.lua` `follow_sound()`: on `current-tracks/audio/lang` change or when external subs arrive, English sound -> forced/signs track or `sid=no`, other -> whole English; only when `user-data/watchlist/source` is set (cleared at start-file; the app sets it for site episodes) and never over "Your subtitles"/"AI subtitles"/"Found subtitles". Phone: `web_media` sends every track (dub: forced first; saved subs first with `mine`), `player.js` `wpSubsForSound()` once per episode and on audio change.
- **Sub / Dub / servers**: `App._another_episodes()` - a switch (`_switch_version`, `use_server`) whose video another episode of the title already uses isn't played. `episode_servers`: re-lists the page when exactly one language was seen (a server naming none doesn't count). `scrape._WIDGET` + `webtools.blocked` keep share/comment frames out of `streams()`.
- **Matching**: `_numbers(text, own)` counts "#"-numbers and the title's own decimals ("Burn the Witch #0.8"); `candidates` adds names without "Play"/"Watch now"/"Loading..." in front; `name_variants` adds the name without "#".
- **Quiet**: `webtools._hidden_window` sets `opts["hidden"]` -> `_hook` sets `IsMuted` for every hidden window (render too, not only catch) and adds `MUTE_JS`; `droidweb.Page(hidden=True)` adds `MUTE_JS` (the visible "Find it myself" page passes `hidden=False`). Chromium already ran with `--mute-audio`.
- Two regexes had a literal backspace (bash heredoc `\b`) since 1.3.9 (`scrape.streams`, `server` search-link rank): fixed. Never write `\b` etc. through a bash heredoc: use Write-tool files.
- **Builds**: run 43423981334 (commit b235a53): Windows, Android 30/33 green; Mac failed once (TorrentTest's local seeder, then the 8-minute limit, which covers the retry too) and passed when re-run. GitHub live (43423981190): AnikotoTV, Atlantic, Bingr OK; AniZone / Miruro 403 (they block GitHub); ShuttleTV mostly timed out.
- Live (this PC): AniZone "Ramparts of Ice" ep 1 -> 64 tracks; mpv: ja audio -> English, en audio -> English - Forced, back -> English. Miruro: its English `.jpeg` sub loads; Burn the Witch #0.8 opens on Miruro (AniZone doesn't have it); Tatsuki Fujimoto 17-26 dub -> Sub plays ep 1's sub. ShuttleTV was unreachable from this PC (timeout with curl too).

## Round 1.3.9 (2026-11-13): the whole app checked through and fixed

Docs: `dist/1.3.9/` (update log, guide, `Watch Anything - Report.md`). Tests for this round: `tests/test_round15.py`, `tests/test_round15_sites.py`, `tests/test_party_hardening.py`, plus new cases in `tests/test_torrents.py`.

- **Torrents** (`torrents.py`): resume data (`_save_resume` every RESUME_EVERY and at shutdown after `ses.pause()`, `_wrote_resume` writes `<hash>.resume` + `rec["on_disk"]` sizes, `_resumed` skips it when a file is gone or shorter; `delete_files` / `remove` / `_let_go` forget it). `rec["have"]` (`_note_have`, every 10 s, not while checking) + `_finished()` so Keep / `remove_keeping` don't lose files during a recheck. `replace_for(keep_done=None)` = the title's Keep; a pack other titles use goes to `_let_go` (overrides "none" for this title's files, the record given to another owner). `prepare` leaves `rec["whole"]` files alone. `_retry_errors`: a torrent in an error state (`status().errc`) is `clear_error()`ed every RETRY_AFTER when the disk has room. `reassign(old, new)` for Use MyAnimeList instead. A file whose data arrived only in the `.parts` file while skipped still makes libtorrent reject resume data (it rechecks: safe).
- **Episode names** (`scanner.py`): `_RANGE`, `_S_EP`, `_HALF` (-> season 0, no episode); `episode_map` counts a season "from the start of the show" only when that season's lowest episode is past both its size and the seasons before it.
- **Store / sync** (`store.py`): `Busy` (a list file that can't be opened) -> `blocked` (read again at the next check, `_save` refuses); every write does `_check(force=True)` first; `mirror` (data/watchlist.json) written on every synced save; a failed write to the sync folder sets `away` and saves to the mirror (`App.retry_sync` goes back); `_merge` type-checks rows; `_still_shown` lists titles left in no collection. `config.write_json`: a tmp name per thread, retried replace.
- **Your sites** (`server.py`): `_online_site_now` (the site moved to: next episodes from it), `_online_gen` + `_online_choice()` (a server / site / version chosen: what was being found ahead under the last choice isn't kept), `_finding` events carry `wanted` (another site's look-up isn't waited for), `_play_seq` (only the latest play opens), browser-only sites skipped for the player. `scrape.resolve` caches by `page_key` (with `#wa-press=`). `webtools.carried()` passes "background" to pool threads. `webtools.CARD_LINKS_JS` (render `cards=True` for searches): result cards without links pressed with pushState/replaceState/window.open held back, their addresses put in a hidden box outside `<body>` (the site may redraw).
- **Player** (`player.py`): `_between` / `_held` / `_arrived()`: after end-file/start-file, time-pos and duration wait until mpv says which entry it is (path / playlist-pos), or 2 s after file-loaded.
- **Phone**: `transcode.keyframe_before` + `Job.past` (SEEK_PAST 0.15 s, ffmpeg's 3/23 s B-frame back-off) so a copied video's `start` is its real key frame; `-output_ts_offset` on the subtitles. `player.js`: `WP.begin` (one "start at"), `wpClose(already, which)`, Escape order, `launch.offline`. `phone.js`: `awaySaved`, `savePiecesGone`. `sw.js` v2 caches player.js. `server._web_ended` stops the job only for the device's current session. Keys masked to phones (`SECRET_SETTINGS`, `MASK`). `_sub_allowed` for phone subtitle paths. `webplay.open_remote` only http(s).
- **Parties** (agent-written, reviewed): `partyserver.py` validates every message (bad -> dropped, direct sender cut off), per-client outbox + writer thread (MAX_QUEUED), DROP_AFTER 45 s, `close_port` (UPnP DeletePortMapping) on stop + atexit; `relay.py` envelopes `n`/`t`/`s`/`g` (`_envelope`, `_Numbered`), REPLAY_WINDOW, IDLE; older-format relay messages are dropped.
- **UI** (`app.js`): `openModal` focuses the window + `modalsInert()`; `closeModal` gives focus back; `closeMenu()` also hides the top-bar dropdowns; review drafts kept across `drawTitle`; view-transition promises caught.
- **Sites**: `TYPE_SEARCH_JS` waits up to 6 s for a search box (pressing a search button - an SVG icon too - every 1.5 s) and doesn't press Enter when results show as you type (no form). anime.nexus and MeguAnimes' searches are now found. Sweep of the 25 "search not found / not readable" sites (scratchpad `sweep139.jsonl`): searches now found for anisnatch, watchroo, AnimeNoSub, MeguAnimes (MeguAnimes plays 1 of 2); the rest still not found (several are Cloudflare / moved / empty pages).

### Added on 2026-11-13 (the report's suggestions, in 1.3.9)
- **AI subtitles** (`aisubs.py`): `providers()` (Groq `whisper-large-v3`, an OpenAI helper's `whisper-1`), `audio()` (ffmpeg mp3 16 kHz mono; headers only for web sources), `transcribe()` (multipart, `verbose_json`, made-up lines and no_speech_prob > 0.6 dropped), `Job` (FIRST 60 s, then PIECE 300 s, at most AHEAD 600 s past you; another language -> `/audio/translations`). `App.ai_subs` (one job per episode, saved with `_save_sub` when done), `_ai_subs_player` (mpv: `sub-add` then `sub-reload`; `alt+s` / menu -> `watchlist-ai-subs`), `api_web_ai_subs` (a `live` sub ticket, read fresh each time). Android's own player doesn't have it.
- **Teach it**: `App.teach_start/teach_view/teach_stop` + `/api/video-sites/teach`; `picker.Job.pages` (every page the watched window went to; Windows' window is now also polled every second for script-made address changes); the search link is `scrape._search_template` of the first page that looks like a search. LOCAL_ONLY.
- **Field-by-field sync**: `Store._touch(obj, fields)` records `fm` (field -> when changed); `_combine` puts two versions together field by field, `positions` entry by entry.
- **Relay keys per guest** (`relay.py`): RFC 3526 group 14 DH; the host's public half is checked against `fingerprint()` in the invite (`WA-...-R1-xxxx-xxxx-xxxx-xxxx`); guest messages `{"s", "x"}` with `x` sealed with the agreed key; `hi`/`key` messages for the exchange. Invites without a fingerprint are refused (older hosts).
- Settings `wrap.beforeClose` (generic in `closeModal`); phone saved "Try again"; `torrents._export_missing` at shutdown; `Handler._drain` before an early refusal.
- **Builds**: final run 43398637797 (commit 9c0fbcf, all four jobs green); the exe, dmg and apk (Android 13 job's) are in `dist/1.3.9/` with the update log, guide and `Watch Anything - Report.md`. GitHub's Windows job skips `tests/test_torrents.TorrentTest` (CI=true on win32): its machines kept dropping the local test seeder. Two Android 13 emulator runs crashed decoding video (not the app).

- **Testing here**: scratchpad `uiserve.py` (a test copy with fake TMDB/MAL; `PHONE=1` adds 127.0.0.2), `ui_phone.py` / `phone_run.sh` (pairs a headless phone and plays), `bbb.py` (Big Buck Bunny end to end). Playwright's `wait_for_function` is blocked by the app's CSP: poll with `page.evaluate`.

## Round 1.3.8.4 (2026-11-12): the right episode, matching that asks once, 117 sites

Reports: `dist/1.3.8.4/Watch Anything - Full check report.md` (sites, the whole-app check, what's left) and `... - Report and features.md` (every feature). Next chat: `NEXT_CHAT_PROMPT.md`.

- **Wrong episode**: `webtools.MENU_NAMED_JS` (`menuNamed`): a "Server" menu is named by its own few words, never an episode's button (Miruro's hold their summary). `Scraper._here.taken` (videos other episodes played) and `_here.episode` + `other_episode()` (a player addressed `{tmdb id}/{s}/{e}` for another episode) are refused in `_catch_stream` and `resolve`; `webtools.unwanted(skip)` makes both catchers wait past them.
- **Matching** (`scrape.score`, `_entry`): `_fold` (romaji long vowels, wo/o), `_numbers` (a number one name has and the other hasn't: -40; not a card's "37 eps", "8.4", leading counts), MATCH_TO_PLAY 65, ask between 40 and 65, a rival within 6/10 points under 90 asks, `_alike` (same own words, same season) twins go to `_by_episodes` then `_by_year`, else ask ("has more than one X: which is it?"); a kind said on any of a card's names counts (`best_entry`); `_NO_NAME` ("No Image") and year-only links named by their address slug (short ids stripped). Picking another entry clears its videos.
- **Sites**: Anikoto/HiAnime copies (`watch-main` / `wrapper` / `main-wrapper` data-id; `/ajax/episode/list/{id}`, data-num or data-number; also from the title's own /watch/ page); one episode link followed to its list; `derive_episode` from one `?ep=1`-style link; `find_search(typer=webtools.type_search)` types into a site's box (`TYPE_SEARCH_JS`, `render(then=...)`), and `TYPED` ("#wa-type={title}") for results shown as you type; `works()` accepts a smaller library; `_NOT_SERVER` labels and comment buttons aren't servers; `refused()` swaps a 403 copy for another caught one; only http(s) videos; `cdp._opened` retries a page while Chromium starts.
- **Player**: `watchlist_skip.lua` `shortcuts` (uosc `open-menu` from `input-bindings`; ? / F1; `#!` only on menu lines in input.conf - uosc reads it even in comments). Phone player: `WP_KEYS`, `wpKeys()`, right-click -> `wpMenu`.
- **Fixes from the review**: `REMOTE_KEEPS_OFF` settings and a phone can't move a title's folder; `clean_leftovers` stops when `torrents.json.broken` exists; `write_json(durable=True)` only for the list and torrents.json (fsync on every save made CI's Windows tests time out); CSP allows `blob:` media/connect/worker (saved iPad videos, hls.js); `player.finished` two-minute rule only over 10 minutes; `_body` refuses negative lengths; `.wp-btn svg { pointer-events: none }`; `_piece` turns libtorrent's invalid-handle RuntimeError into TorrentError.
- **Testing**: `tests/live_app.py` finds `packaging/mpv/mpv.exe` itself (without mpv, Play opens the page in the real browser). The site sweep lives in the session scratchpad (`sweep_one.py`, `sweep.py` with SLOT_BASE for separate Chromium profiles, `sweep_sum.py`); at most 3 hidden browsers at once or results are wrong.

## Round 1.3.8 (2026-11-09): parties together, every server, a better finder

- **Party sync** (`party.py`): behind > 2 s seeks forward (FASTFORWARD), behind > 0.6 s plays at 1.05x; pressing play while the room plays seeks to the room (no doSeek sent); a step back within STALL_STEP while the player waits (`stalled` / `stall_seen` on player.Session from mpv's paused-for-cache, WebSession / PhoneSession from the phone's "stall") isn't a seek; LOOP_MAX jumps back in LOOP_WINDOW stop following them. The phone's player starts muted with "Tap for sound" when play() is refused (Safari autoplay).
- **Servers**: `webtools.SERVERS_JS` (every frame) reads a page's server lists (boxes named server/source/mirror/provider/embed, a "Server" heading's list, a <select>, a "Server" dropdown opened once) and reports them to SERVERS; `catch_video` returns "servers", `list_servers` only lists. `scrape.clicked_streams` makes them streams "click|<frame>|<label>|<kind>", pressed by CLICK_JS in that frame. `resolve(stream=..., remember=False)` finds one without making it the site's choice. `App.server_list / _check_servers / use_server / _other_site`; mpv: uosc `open-menu`/`update-menu` ("watchlist-servers", S, Ctrl+F, two controls buttons); phone: menu + "Other site"; Android: "Servers" dialog (`android.servers/use_server/other_site`).
- **Finder**: no Sub click for non-anime; `by_tmdb` address templates per site; fuzzy words and a softer year in `score`; MATCH_TO_PLAY 55 (25-55 asks); a guessed /watch/<id> only when its page isn't another show's or a 404; `find_search` (home page -> search link, two sample titles must both be found) and {slug}; <base href>; this title's own episode links over other cards; the page's "Play now" and *play-button* classes; MANIFEST_JS on Windows and Mac too; `webtools.trailer` by host (not "youtube" anywhere); `scrambled_video`; a page that played nothing has its listed servers tried; no second 30 s catch of the same page; 15 s when other servers exist.
- **Keys**: mpv UP/DOWN/wheel volume, - = audio delay, z x subtitle delay; phone player the same (no audio delay in a browser).
- Live tests: `tests/live_sites.py` checks each server of the first title; `python -m tests.live_sites x.json extra` runs `livecheck.EXTRA_SITES` (everythingmoe's lists). Nepu, AnimePahe, VidBox's player sit behind Cloudflare Turnstile; Gotaku's and ReAnime's videos are scrambled for their own players: not worked around.

## Round "Use on your phone" (2026-11-06)

Not built yet (exe/dmg/apk); everything committed on `claude/blissful-mendel-jghzf5`.

**Fixes first:** Home → Currently watching (`watching` on an item: set by any play in `Store.update` when `last_played` is in the patch; ⋯ → Where I am / take off; + Add one). Shared collections: `livecollections.py` (WLC3 link = a 16-byte key; the collection is a retained, encrypted MQTT message on the relay brokers; the sharer re-posts on change and every 6 h, followers look every 30 min; `follow_ids` so titles the follower took out stay out). Watch party Next after a Sub/Dub or other-source swap: `player.Session` now decides the episode from mpv's `path` (the swap latch stuck when mpv coalesced playlist-pos changes); the host is held on every episode change (`moved` events only). Extra files: also skips any file a title plays from (`_sources`); the user's report wasn't reproduced on a copy of their data.

**The phone (Parts 1-5):**
- `remote.py`: Access (listeners per LAN/Tailscale IP on `phone_port`, refreshed every 30 s; allowed Host names; `_answers` self-check spots a firewall), Devices (pair requests with 6-digit codes, rate limit 5 per 10 min per IP, `devices.json` keeps sha256 of the token), Awake (SetThreadExecutionState / caffeinate). `server.remote_listener` is Handler with `remote=True`; `_remote_gate` lets in only SHELL files, `/api/ping`, `/api/pair/*` and `/stream/web/*` without the `wa_device` cookie; LOCAL_ONLY routes. `_request` (thread-local) carries the device and turns `open_link` into `open_here`.
- `webplay.py`: Tickets (HMAC, 8 h max, 2 h idle), WebSession (same interface as player.Session; numbered commands, `wait()` for SSE), `rewrite()` for site HLS, Jobs (one per device, idle 2 min, 1 h, 5 GB). `transcode.py`: find/probe/plan/encoder/Job (HLS fMP4 with var_stream_map: video plus one rendition per audio track; WebVTT sidecars; `-ss` restarts reset timestamps with setpts/asetpts).
- Server: `web_media` (site: remote ticket; file: direct or job), `web_seek`, `/api/web/<sid>/{open,state,seek,source,version,events}`, `_web_stream` (file ranges, job files with `#EXT-X-START`, the remote proxy, subtitles). The play endpoints and party start/join/open branch on `_web_device()`; `party_device`.
- Front: `phone.js` (REMOTE, pairing and unreachable screens, the PC's Allow/Deny pop-up, the Settings card with QR codes, tab bar, Lists sheet, Add to Home Screen tip, service worker on https only, speed test), `player.js` (the phone's player; hls.js except on Apple's WebKit), `sw.js`, `manifest.webmanifest`, `icons/`.
- Testing here: Playwright (WebKit iPhone for layout; Edge at phone size for playback, since WebKit on Windows has no H.264), loopback 127.0.0.2/.3 as "the phone's address" (the user's Windows firewall blocks python.exe on Private networks: don't change it). A real iPhone's Safari wasn't tried.
- ffmpeg: `packaging/ffmpeg` (git-ignored); CI fetches BtbN 8.1 shared (Windows) and eugeneware b6.1.1 arm64 (Mac). The self-test reports `ffmpeg` and `phone`.


## Where we left off (2026-10-30)

Branch: `claude/blissful-mendel-jghzf5`. All work is committed and pushed. No pull request has been opened.

Latest builds:

| Platform | State | Run |
|---|---|---|
| Android (APK) | Phone player, torrents, watch parties. Built and emulator-checked before round 10. | [run 40896330674](https://github.com/zzzorezzz/Claude/actions/runs/40896330674) |
| Windows (exe) | Round 10, the ad blocker, video sites (streams, qualities, yt-dlp) and the Internet Archive source. Built, tests green. | [run 41033130778](https://github.com/zzzorezzz/Claude/actions/runs/41033130778) |
| Mac (dmg) | Round 9 + the profile-picture fix. | built with the `[mac]` commit `b757170` |

Windows has everything, including the ani-cli-style video sites and yt-dlp (run 41022598257). Mac and Android don't have round 10. Build only the one the user asks for. `gh` is signed in on the user's PC.

### Round 10 (2026-10-30)

- **Your video sites** (`watchlist/scrape.py`, Settings → Your video sites): "Play online (my sites)" searches the user's own site, scores the results against the title (season, kind, extra words, part), opens the entry, finds the episode links (following a Watch/Episodes link), then the video (video/source tags, player settings in scripts, iframes two levels deep). It checks the first bytes of the video and plays it in mpv with `--referrer`. Each site can be set to open in a browser window instead. What it finds is remembered in `scraped.json`: entries for 30 days, the episode pages, and video addresses for 10 minutes. Watch parties carry the video URL (`party["url"]`).
- **Play this with** on the title page (`play_with`, kept per computer in `local.json`). The automatic order: file, then torrent, then ask between video sites and services (with only one set up, that one is used).
- **Torrents**:
  - `packs.quick_own` matches pack files by name straight away, until the MyAnimeList plan is ready.
  - The season chain leaves out side stories and ONAs, and follows season numbers in the entries' names.
  - `clean_old` deletes torrent files 48 h after they arrive (first seen in the folder) unless they've been played since or the show is kept.
- **Title page**:
  - The side shows the Find everything connected button, then Related: up to 5 similar names (`/api/items/<id>/similar`).
  - One folded **Extra stuff** section: torrent files that aren't episodes, as a folder tree, plus extras and same-folder files.
- **App**:
  - Select (multi-select) on the category, Watched and collection pages.
  - Sounds (WebAudio, Settings → Look).
  - Setup prompt and step-by-step guide (`setup_prompt` setting; Settings → Setup guide).
  - Picture cropper.
  - The party panel sits above the windows (z-index 150).
  - The built-in browser is the default (a one-time migration for saved settings).
- **Player**: the controls auto-hide after 5 s (`--cursor-autohide=5000` + uosc `autohide=yes`).
- **Android**: the HLS module (`media3-exoplayer-hls`) and the Referer header for site videos. Not built yet.

### After round 10 (2026-10-30)

- **Changing a video site's link** starts it afresh. The scraper's memory is tied to the link, not the site id. With several sites, there's a button per site.
- **Ad blocker** (`watchlist/webtools.py`, Settings → Browser → Block ads and pop-ups, `adblock` setting). On Windows it patches pywebview's `EdgeChrome.on_webview_ready` / `on_new_window_request`:
  - WebResourceRequested refuses requests to `AD_HOSTS` and `AD_PATH`.
  - NewWindowRequested is handled, so pop-ups aren't opened.
  - `ADBLOCK_JS` hides ad boxes and removes invisible click layers.
  - The app's own windows (127.0.0.1) are left alone. On a Mac the script runs after each load.
- **Scraper fallbacks**:
  - `webtools.render` reads a page after its JavaScript has run in a hidden window, for search results and episode lists.
  - `webtools.catch_video` opens the episode in a hidden, muted window, clicks play in every frame (`AUTOPLAY_JS`), and takes the first `.m3u8` / `.mp4` request with its Referer, Origin and User-Agent. This is Windows only. Sites that need it are remembered (`_sites` in `scraped.json`).
  - `scrape.unpack` handles the `eval(function(p,a,c,k,e,d)` packer and base64 strings.
  - Tried for real on this PC in a hidden WebView2 window (pywebview 6.2, from a scratch venv): it caught an m3u8 inside an embedded player in 3 s, and the pop-under script was blocked.
- **Test an episode** next to each video site: `/api/video-sites/diagnose` shows every step.
- **Try <next site>** while searching, on failure and while playing. A skipped site never starts playing later (`_scrape_runs`).
- Kept generic on purpose: no per-host decryption for particular video hosts.

### Video sites, ani-cli style (2026-10-30)

The user wanted it to work like ani-cli on their own (legal) sites. ani-cli's providers aren't used; only the same steps, done generically in `scrape.py`:
- **Episodes:** `episode_links` skips stream/server buttons (`SERVER_WORDS`, ancestors' class/id via the parser's `_stack`), and only accepts bare numbers as a run of look-alike links.
- **Streams:**
  - `streams(page)` returns `[{label, kind sub/dub/raw, url, how page/embed/click}]`, and `order_streams` puts the last choice first (`_sites[url]` prefs: `kind`, `label`, `quality`, `way`).
  - `resolve` tries up to 4 streams. For each: the page as it is, then `ytdlp_video` (the yt-dlp Python API, with its exact headers incl. Cookie), then `webtools.catch_video(click={label, kind})`.
  - CLICK_JS clicks the button in the hidden window and pings `CLICKED`. Only requests after that count.
- **Quality:** `qualities()` parses an HLS master, and `pick_quality` chooses. The play window shows stream and quality chips.
- **Player closing at once:** mpv writes `--log-file` (`player.web_log`). `_web_started` waits up to 12 s; if mpv ended, `why_it_stopped` reads the log (403…) and play_scraped tries the next stream (`skip`), up to 3.
- **yt-dlp in the builds:** `pip install yt-dlp`, `--hidden-import yt_dlp --collect-submodules yt_dlp`, and the exe self-check requires `yt_dlp`. Android doesn't have it.
- **Tried for real here** (scratch venv with pywebview, libtorrent, yt-dlp): the hidden window clicked "HD-1" under Dub and caught only the dub stream. All 307 tests pass.

### Waiting for the next Windows build (run 41032153407 was cancelled by the user; build only when they ask)

- **Internet Archive source** (2026-10-30, commit after f98dbdd): "+ Add the Internet Archive" in Settings → Your video sites (site `kind: "archive"`, url `https://archive.org`, no `{title}` needed).
  - `scrape.archive_search` calls `advancedsearch.php` (`mediatype:movies`, sorted by downloads, with the year).
  - `scrape.archive_files` reads `/metadata/<id>` for the video files with their heights.
  - `archive_episodes` maps a series' files by episode number; `archive_versions` gives one copy per quality.
  - `Scraper._archive` plugs into `resolve`, so qualities, the play window and mpv work as for other sites.
  - `best_entry` now uses a result's year (another year −15; the right year wins ties).
  - Tried live against archive.org: Night of the Living Dead (1968) → its 1080p…240p files.
- Claude declined a generic "JSON API mode" shaped like AnimePahe's API; the Internet Archive was offered instead.
- Also not done, on purpose: making the hidden browser better at clicking through sub/dub server lists and capturing the video from embedded third-party players (aimed at unlicensed streaming sites). Don't extend the scraper in that direction.
- Claude also declined tuning the hidden browser's stream clicking for Anikoto (an unlicensed anime site), per the user's own rule about unlicensed streaming sites. The video-site tools stay generic, for the user's own or legal sites.

### Not tested yet

- A real phone ↔ real computer party, and a phone joining as a guest.
- The scraper against the user's real site (only tested with a local fake site). Sites that build their player with JavaScript only open in the browser.
- Round 10 in the built Windows app (built, not tried by hand yet); Mac and Android aren't built.

### Setup guide

The user's guide steps, plus one they asked for: "Your country, name and picture" (optional). They didn't want the Windows "Run anyway" / firewall step. Add nothing else unless asked.

### Possible next steps

- Bigger emulator screen for nicer screenshots (the emulator is 320x640).
- jlibtorrent 2.0.12.9 copies its native library to the cache on each start. 2.0.15.0 fixes that once it's on FrostWire's Maven repo.

### Rules from the user (keep following)

- Never put TMDB / MyAnimeList / AI keys in the repo. They live in `settings.json` in the app's data folder.
- Don't build scrapers or downloaders for unlicensed streaming sites. "Your torrent sites" is generic, for the user's own sites.
- Commit and push only to this branch. No PRs unless asked.
- When the user asks a question or says "explain first / don't build", answer without building.

## How the builds work

Everything builds on GitHub Actions in one workflow, `.github/workflows/build-exe.yml`. It runs on pushes to `claude/**`, `main` and `master`, or by hand (**Run workflow**, which builds all three). The commit message decides which jobs run:

| Commit message contains | Windows | Mac | Android |
|---|---|---|---|
| nothing special | ✔ | | |
| `[mac]` | ✔ | ✔ | |
| `[mac] [mac only]` | | ✔ | |
| `[android]` | ✔ | | ✔ |
| `[android] [android only]` | | | ✔ |

Each job runs the full test suite first (`python -m tests.ci`: if a test hangs it prints every thread's stack and stops after 8 minutes, and a failed run is tried once more, for the timing-dependent torrent tests). The results are the run's **Artifacts**:
- `WatchAnything-windows`: `Watch Anything.exe`
- `WatchAnything-mac`: `WatchAnything.dmg`
- `WatchAnything-android`: `WatchAnything.apk`
- `android-screenshots`

Artifacts download as zips.

### Windows exe (`windows` job, windows-latest)

1. Installs `libtorrent` from pip, then PyInstaller 6.22.1, pywebview 6.2 and certifi.
2. Downloads mpv (the built-in player) and the uosc controls. The uosc scripts and fonts are git-ignored and fetched at build time.
3. `pyinstaller main.py --onefile --windowed`, with `packaging/watchlist.ico` and the `watchlist/web` and `mpv_config` data, gives `dist/Watch Anything.exe`.
4. Checks the exe has everything it needs (`python -m watchlist` self-report), that mpv plays and is followed, and that the exe starts and serves the app.

### Mac dmg (`mac` job, macos-latest, Apple Silicon)

1. Same steps as Windows: libtorrent, mpv and uosc, then PyInstaller builds `Watch Anything.app` with `packaging/watchlist.icns`.
2. Checks the app doesn't register as the default for any file type, has everything it needs, plays with mpv and starts.
3. `hdiutil create` makes `WatchAnything.dmg`, with an Applications shortcut for drag-to-install.
4. The app isn't signed. Users open it once through System Settings → Privacy & Security → **Open Anyway** (see README).

### Android apk (`android` job, ubuntu-latest)

The project is in `android/`. It uses Gradle 8.5, AGP 8.2.2, JDK 17, compileSdk 34 and minSdk 24, for arm64-v8a and x86_64 only.

1. Copies `watchlist/` into `android/app/src/main/python/`, without the mpv files (git-ignored there).
2. Chaquopy 15.0.1 bundles Python 3.12 and runs `watchlist.android.start()`. That starts the same server on port 8765, and `MainActivity`'s WebView loads it.
3. Dependencies:
   - Media3 ExoPlayer 1.2.1: the phone player, `PlayerActivity`.
   - jlibtorrent 2.0.12.9 (`com.frostwire:jlibtorrent` plus the `-android-arm64` and `-android-x86_64` jars), from FrostWire's Maven repo `https://dl.frostwire.com/maven`. This is declared in `android/settings.gradle.kts`.
4. `gradle -p android assembleDebug` gives `WatchAnything.apk`. It's a debug-signed APK, installed by sideloading.
5. `reactivecircus/android-emulator-runner` (API 30, x86_64) runs `android/smoke-test.sh`. That installs and starts the app and checks `/api/ping`. It then runs `android/torrent-test.sh`, which streams Big Buck Bunny (Creative Commons) from its torrent and hosts a watch party with it. Look for `TORRENT TEST: OK` and `PARTY TEST: OK` in the job log.

How the phone pieces fit together:

| Piece | Where | What it does |
|---|---|---|
| Java → Python | `watchlist/android.py` | `start(bridge, files_dir)`, and `player_event(session, json)` from the player twice a second |
| Python → Java | `MainActivity.Bridge` | `openUrl`, `openPlayer(json)`, `playerCommand(session, json)` (seek, pause, play, speed, text, replace, close) |
| JS → Java | `window.Android` | `play`, `openUrl`, `share`, `hasFiles`, `askForFiles` |
| Progress | `POST /api/android/progress` | Where you are in an episode, and when it's finished |
| Torrents | `watchlist/lt_android.py` | Mimics the subset of libtorrent's Python API that `torrents.py` uses. Stream pieces are read from the downloaded files (`PIECES_FROM_DISK`), because jlibtorrent doesn't pass `read_piece` data to Java. |

### Developing without CI

- Tests: `python -m unittest discover -s tests -t .` (CI uses `python -m tests.ci`). Without libtorrent, 7 tests in `test_sites` fail locally; a venv with `pip install libtorrent` runs them all. The phone pieces are tested with a stand-in Java module, in `tests/test_android.py` and `PhoneTest` in `tests/test_round9.py`.
- JS syntax check: `node --check watchlist/web/app.js`.
- This cloud session can't reach Google's or FrostWire's Maven repos, so Android only builds on CI.
