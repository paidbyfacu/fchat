# Changelog

All notable changes to FChat. Installations with automatic updates get each version through the **Update FChat** workflow; the version you run is in **Settings › Updates**.

## 1.2.0 · 2026-12-12

### Added

- **Unified Login for new Meta apps.** Meta now recommends Facebook Login for Business with a configuration for new apps. In **Connect your accounts**, step 3 has a **How your app logs in** choice: with **Unified Login** you paste the App ID, the App secret and the Configuration ID, and **Connect Instagram** opens the Facebook login, where you tick your Instagram accounts. The access is a system-user token that never expires, so FChat does not renew it. It needs a free business portfolio with your Instagram account in it. The step by step is in [docs/meta-setup.md](docs/meta-setup.md#unified-login-for-new-apps).
- **New variables `META_APP_ID`, `META_APP_SECRET` and `META_CONFIG_ID`** to set Unified Login from Vercel instead of the dashboard. All three are needed, and they take priority over `IG_APP_ID` and `IG_APP_SECRET`.
- **`IG_ACCESS_TOKEN` also takes a system-user token**, starting with `EAA`, from your business portfolio. FChat tells it apart from an Instagram Login token on its own and never tries to renew it.
- When the Instagram account is linked to a Facebook Page, FChat uses that Page's token, the one Meta documents for messaging, and subscribes the Page to notifications if the account cannot be subscribed directly.

### Unchanged for existing installations

- **Installations that already use Instagram Login keep working with nothing to change.** Each account keeps the login it was connected with, its access is still renewed every day, and both logins can live side by side. Automatic updates still never touch `.github`.

### Changed

- **The line goes out evenly.** People waiting in line are spread over the hour at the pace of your cap, about one every 18 seconds with the default 200 per hour, in comment order. Lower `IG_PRIVATE_REPLIES_PER_HOUR` if Instagram keeps throttling you. Before, turns handed out while sending slowly after an Instagram limit stayed far apart even after the slow phase ended.
- **Shorter slow restart.** After Instagram lets private replies through again, they restart slowly for 35 minutes instead of one hour.

### Fixed

- **Nobody loses their place in line.** When someone's turn came while the hourly cap was full, they went to the end of the line. Now they keep their place and go out first when there is room.

## 1.1.4 · 2026-12-12

### Added

- **Queue page.** A new **Queue** item in the menu, with a counter, lists everyone who commented and is still waiting for their first DM, in the order they will get it: turn, when it goes out, the comment, the post and the automation. It refreshes every few seconds. Filter by post or by state, copy the usernames, or remove people you already sent the link to by hand: they never get the DM, not even if they comment again on that post.
- **Instagram status on the Queue page.** For each account it always says whether Instagram is throttling private replies or DMs, since when and when the next test send goes out. It also shows the private replies sent in the last hour against your cap and, when the cap is reached, **Hourly limit reached** with a countdown to the next send, so you can tell your own cap apart from an Instagram limit. The latest sends are listed below.
- **Prioritize post.** With a post selected on the Queue page, **Prioritize post** sends everyone waiting for that post first, then the rest in their usual order. It applies once, to the people waiting at that moment: new comments join the end of the line as usual.
- **Skip comments already answered.** A new switch in each automation's settings, off by default. When it is on, FChat does not send the private reply to a comment you already answered yourself, under the comment or from the Inbox. It is checked right before sending, so it also applies to people already waiting in line. If Instagram cannot be read at that moment, the DM goes out anyway.
- **Keyword by DM clears the queue.** If someone who is still waiting in the queue for a comment sends the same keyword by DM, they get the flow by DM right away, leave the queue and never get the private reply too. When the DM goes out, FChat answers under their comment with your public reply texts, if the automation has any.

### Changed

- **Faster gap between private replies:** each one now goes out between 1 and 8 seconds after the previous one, instead of 5 to 60 seconds.
- **Hourly cap for private replies:** 200 per hour per account by default, instead of 650. Instagram can throttle an account at about 130 per hour, well below its documented 750, so the cap is what holds back a viral post. Change it with `IG_PRIVATE_REPLIES_PER_HOUR`, and the gap with `IG_PRIVATE_REPLY_GAP_MIN_SEC` and `IG_PRIVATE_REPLY_GAP_MAX_SEC`.

## 1.1.3 · 2026-12-11

### Changed

- **Random gap between private replies.** Each private reply to a comment now goes out between 5 and 60 seconds after the previous one of the same account, at random, instead of right away while there is room under the cap. That is about 110 per hour at most, at a steady, irregular pace, because Instagram can throttle an account well below its documented 750 per hour. People still get their DM in the order they commented.
- The gap only applies to private replies. DMs to people who tapped the button and DMs from the keyword by DM trigger still go out right away.
- Change it with `IG_PRIVATE_REPLY_GAP_MIN_SEC` and `IG_PRIVATE_REPLY_GAP_MAX_SEC`, in seconds. Set both to `0` to turn it off and go back to the 1.1.2 behavior.

## 1.1.2 · 2026-12-11

### Added

- **Keyword by DM.** Each automation with keywords has a new switch, **Also trigger it when someone sends the word by DM**. When someone writes one of the keywords in a direct message, they get the flow without the first DM: straight to the follow request or the link. The person wrote first, so these are normal DMs inside the 24-hour window and they do not use Instagram's private reply quota.
- To keep DM triggers safe, FChat answers the same person at most once every 10 minutes and 5 times a day per automation, never answers a DM without one of the keywords, and ignores its own messages. If someone was still waiting on the comment flow's first button, the DM flow replaces it, so they never get the same messages twice.
- When you publish, FChat warns you if another automation answers the same keyword by DM. By DM the oldest one replies.

### Fixed

- **Instagram rate limits no longer lose people.** Before, a send blocked by Instagram's rate limit was retried up to 6 times and then failed, and each retry used up more quota. Now, when Instagram says the limit was reached, every send of that kind pauses, the person keeps their place in line, and only one test send goes out per pause. A rate limit never makes a run fail: only Instagram's own deadlines do, 7 days for the private reply to a comment and 24 hours for DMs.
- Pauses grow if Instagram keeps refusing, from 3 minutes up to 1 hour, and the wait Instagram reports, when it reports one, is always respected. After a long pause, private replies restart slowly for one hour.
- A pause on private replies to comments does not stop the DMs to people who already tapped the button.

### Changed

- **Own send cap for private replies:** 40 per minute and 650 per hour per account, below Instagram's documented 750 per hour, with a short random wait before each one. Past the cap, people wait in line in the order they commented. Change it with `IG_PRIVATE_REPLIES_PER_MINUTE` and `IG_PRIVATE_REPLIES_PER_HOUR`.
- On Vercel, the queue keeps draining by itself after each webhook and while people are waiting in line, instead of waiting for the daily cron.

## 1.1.1 · 2026-11-27

### Fixed

- **A post's own automation now beats a global one.** If an automation for any post and an automation for a specific post used the same keyword, the global one could answer on that post instead of the post's own flow. Now, when a comment fires both, only the post's automation runs, so the person gets a single DM. This also applies to the automation for the next post once its post is assigned.
- Comments on that post that only match the global automation's keywords, or that hit one of the post automation's blocking words, still get the global flow. Posts without their own automation work as before.
- A paused, stopped or unpublished post automation never blocks the global one.
- Priority uses exactly the same keyword comparison as firing: case, accents, punctuation and extra spaces are ignored, and keywords match whole words inside the comment.

### Changed

- When you publish an automation that overlaps with another one, the notice now says which one will answer on which posts.
- The README explains how automations that could answer the same comment are combined.

### Priority order

When several active automations could answer the same comment, only the first one runs:

1. An automation for specific posts or for the next post, over one for any post.
2. An automation with keywords, over one for any comment.
3. The oldest one.

## 1.1.0 · 2026-11-23

- Dashboard in English and Spanish, with a language selector in Settings.

## 1.0.4 · 2026-11-23

- Public repository in English, with brand, contribution guide and terms.

## 1.0.0 · 2026-11-22

- First public version: inbox, top menu, guided installation and automatic updates.
