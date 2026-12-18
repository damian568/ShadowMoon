# 🌙 ShadowMoon

An ad-free manga, manhwa and manhua reader for iPhone, built with **React Native + Expo (TypeScript)**. Titles and chapters come from the free [MangaDex API](https://api.mangadex.org/docs/).

## Features

- **Dark or Light** (Settings → *Appearance*, for signed-in readers of Light Novels): colours for the whole app, saved with your account (`users/{uid}/prefs/appearance`) and restored when you sign in. Without an account, and for Manga & Manhwa, the app is always dark. Colours live in `src/theme.ts`: new styles use `themedStyles(() => StyleSheet.create({...}))`, and components that use colours call `useScheme()` so they re-render when the scheme changes.
- **Manga, Light Novels or Anime** (Settings → *I read / watch*): switch what the app is for. Light novels are text only, with a reader made for long reading (adjustable text size, remembers where you are, marks a chapter read at its end). Each choice has its **own library, sources, Discover, Search and updates**; switching never deletes anything, and one account syncs all of them.
- **Anime** (Settings → *I read / watch* → *Anime*): track anime with data from the free [AniList API](https://docs.anilist.co). ShadowMoon has no video of its own: **Watch** opens the official streaming site or app AniList lists for the anime (Crunchyroll, Netflix, official YouTube channels…), and everything else is kept here:
  - **Lists**: ▶️ **Watching**, 🔖 **Planned**, ✅ **Completed**, ✖️ **Dropped**, and ♥ Favourite.
  - **Episodes watched**: tick ◯ on an episode and every episode before it counts as watched; tap an episode for more (watch it, mark it, *watched up to here*). Progress counts against all the episodes the anime will have (e.g. `7 of 12`), so a running anime is only Completed once its last episode is watched.
  - **Where I stopped**: save the episode and the minute you stopped at (`Episode 8 · 12:34`); *Continue* starts there. It is cleared when that episode is marked watched.
  - **My dates**: the day you started is filled in when you start watching, and the day you finished when it becomes Completed; tap either to change it.
  - **Airing**: the release date and the end date (or *Still airing*), episodes and length, and when the next episodes come out with a countdown.
  - **Search filters**: in Anime mode Search has a *Filters* button: **genres** (an anime must have every genre you pick), **format** (TV, Movie, ONA, OVA, Special, TV short), **airing** (Airing, Finished, Upcoming) and **year**. They work with a title or without one (browsing by Popular, Top rated or New); each chosen filter shows as a chip next to the button, tap it to remove it.
  - **Seasons**: each anime page lists every season of its series (TV seasons, movies, specials), in the order they came out, with the open one marked and each one's list and progress; tap one to open it. Spin-offs, side stories and other versions are under *Related*. **I've watched…** opens the list of seasons to tick the ones you already watched (*All before this one* ticks every earlier season at once): a ticked season gets every episode marked and goes to Completed (Watching if it still airs), an unticked one is cleared; your start and finish days are not changed. AniList only links an anime to the season before and after it, so the series is followed a step at a time (a long series takes a few seconds the first time) and then kept for every season of it.
  - **Based on the manga**: each anime page shows the manga, manhwa or manhua it was made from (AniList's *source*; light novels are left out) and whether it is in your Manga & Manhwa library. When you mark an anime **Completed**, that comic is looked up on your manga sources (the one chosen in Settings first, then the others) and saved to **For later**, unless the series is already in your manga library. *Save to read later* does the same by hand; Settings → Watching → *Save the manga when I finish* turns the automatic part off. See `src/utils/sourceManga.ts`.
  - **Calendar tab** (replaces Updates in Anime mode): Monday to Sunday, which episodes come out each day and at what time, in the phone's own time zone. *My anime* shows your library (not the dropped ones), *All airing* everything; arrows move between weeks. New episodes found by the update check show at the top and as a badge.
  - The anime source is `src/providers/anilistAnime.ts` (episodes are its "chapters", keyed `ep-<n>`, so library, sync, profiles and the update check work as for manga); the page is `src/app/anime/[id].tsx`, the calendar `src/app/(tabs)/calendar.tsx`, and the day/time helpers `src/utils/animeTime.ts`. Where you stopped and your dates are synced with the account (newer change wins).
- **Discover**: Popular Manhwa, Popular Manga, Freshly Updated, Top Rated, Popular Manhua and a *Continue Reading* row.
- **Search**: by title, with filters for Manga / Manhwa / Manhua and sorting by Popular / Updated / Top rated / New. Results load as you scroll. The search bar and the source/filter chips slide away while you scroll down and come back when you scroll up.
- **Switch source** (Library → *Select*): pick titles, then *Switch source*. For each one, only the sources that have the same series are shown; tapping one moves the title there with its favourite, list and every chapter read. Titles are matched by name (case, accents, punctuation and tags such as "(Uncensored)" are ignored; see `src/utils/sameTitle.ts`). If the title is already in the library on that source, the two are combined.
- **Library lists**: ♥ **Favourite**, 📖 **Reading**, ✅ **Read**, 🔖 **For later**. Favourite is a separate flag, so a title can be a favourite *and* in a list.
- **Progress %**: every title shows the percentage of all chapters you've read (e.g. `42% · 63/150`). The Library also shows your overall percentage and chapters read.
- **Updates from the API**: new chapters are checked automatically when the app opens or comes back to the foreground (interval is configurable). New chapters show as badges and on the **Updates** tab. Pull down to check manually.
- **Reader**:
  - Vertical scroll (webtoon style) for manhwa/manhua, and right-to-left paging with pinch-to-zoom for manga. Switch modes at any time.
  - A chapter is marked read automatically when you reach its last page.
  - Prev/Next chapter buttons.
  - Data-saver mode.
- **Chapter list**: tap ◯ to mark read or unread. Long-press for *mark all previous as read*.
- **Official-only titles**: some popular titles are licensed, so MangaDex links them to the publisher's site. Those chapters open in an in-app browser, and you can still track progress on them.
- **Private**: no ads, no tracking. Your library is stored on your phone, and accounts are optional.
- **Optional account and sync**: sign in with an email and password and your favourites, lists, read chapters and reading position sync through Firebase (Authentication + Firestore). Sign in on a new phone and everything comes back. Each account can only read and write its own data (see the Firestore rules below). Without an account the app works exactly as before.
- **Profile**: Settings → Account → your name opens the account page, where you can change the picture of the open profile and see its library grouped by Reading, Done, For later and Favourites. The settings icon at the top right opens *Account settings*, where you change your nickname, email and password. Changing the email sends a confirmation link to the new address; the email changes once you open it.
- **Profiles** (Settings → Account → *Profile*): one account holds up to **10 profiles**, and every profile is its own reader with its own library, reading progress, settings and Dark/Light choice. Switch profile on the Profiles screen; the open profile's changes are saved first, then the phone shows the other profile. Names are unique within the account. The Profiles screen lists the profiles to switch between and adds new ones; the icon at its top right turns on edit mode, where a profile can be renamed (pencil) or deleted (bin), and the tick turns it off. The first profile and the one that is open cannot be deleted. Every profile has a **picture**: tap its round icon to choose one of 30 icons and one of 10 colours (or go back to the first letter of its name); the choice is saved with the profile in the account. You can also **take a photo or choose one from the gallery**: Settings → Account → tap the picture (it changes the profile that is open). The photo is cropped square, shrunk to a small JPEG (about 256 px) and saved inside the profile in the account, so it follows the profile to every phone; it needs the camera and photo libraries (`expo-image-picker`, `expo-image-manipulator`), which are native, see *Versions and updates*. The first profile uses the account's original cloud paths (`users/{uid}/library`, `users/{uid}/prefs/...`), so everything an account saved before profiles still belongs to it; the other profiles live under `users/{uid}/profiles/{profileId}/...` and the list under `users/{uid}/prefs/profiles` (all covered by the same Firestore rules). Each phone remembers which profile it has open. See `src/utils/profiles.ts` and `src/store/profiles.tsx`.
- **Diagnostics** (Settings → *Diagnostics*): a list of problems saved on the phone so they can be fixed later. The app saves a problem whenever a title page, chapter list, chapter text or search does not load, a page picture will not show after its retries, an update check fails (once per source, with a count), a JavaScript error happens, the phone reports low memory, or the app closed on its own (with the last thing it was doing). **Slow loads are saved too**, even when they worked: a title page, chapter list, chapter text or search that took 8 s or more, a page picture that took 10 s or more, or a source's chapter list in an update check that took 15 s or more (a slow one is one entry with a count and the latest time). **Add a note** saves something you noticed by hand, together with the last things the app did. The same problem again is counted, not repeated; up to 150 are kept, each with the app version and time. Remove one with its ✕, copy everything as text with *Copy the report*, or clear it all. Nothing is sent anywhere. A screen reports its failures by passing a description as the last argument of `useAsync`, other code calls `reportProblem(kind, title, detail)` from `src/store/diagnostics.ts`; the logic is in `src/utils/diagnostics.ts`.
- **Signing out resets the phone** to a fresh install (empty library, default settings). Your library stays in your account and comes back when you sign in. Before clearing anything the app saves pending changes, and asks first if they could not be saved (for example when offline).

## Tech stack

| Part | Choice |
|---|---|
| Language | TypeScript |
| App framework | React Native 0.88 + Expo SDK 58 |
| Navigation | Expo Router (file-based, `src/app/`) |
| Backend / data | MangaDex public REST API for titles, chapters and pages (no server of our own needed) |
| Extra scores, anime | AniList GraphQL API: community score shown on each title page (tap it to open AniList), and all anime data (lists, episodes, airing schedule, official streaming links) |
| Storage | AsyncStorage (on-device); optional cloud copy in Firestore (`users/{uid}/library/{title}`) |
| Accounts | Firebase Authentication (email and password), Firebase JS SDK. Config in `src/firebase/config.ts` |
| Images | expo-image (memory + disk cache) |

```
src/
  providers/types.ts      The Provider contract + shared types
  providers/mangadex.ts   MangaDex provider (search, details, chapters, pages, throttling)
  providers/index.ts      Provider registry, id routing and caches (the only API screens use)
  api/anilist.ts          AniList community scores
  store/reducer.ts    Library state logic (lists, progress, updates)
  store/library.tsx   React context + persistence
  store/updates.tsx   Automatic new-chapter checker
  app/(tabs)/         Discover, Search, Library, Updates, Settings
  app/manga/[id].tsx  Title details + chapter list
  app/reader/[chapterId].tsx  Reader
assets/               App icon, splash, Android icons (generated by tools/make-icons.mjs)
```

## Adding a provider (content source)

A provider serves one *kind* of content: manga sources (the default) give chapters made of images; **novel** sources set `kind: 'novel'` and implement `getChapterText(chapterId)` (the paragraphs of a chapter) instead of `getChapterPages`. The app shows only the sources of the kind chosen in Settings, and a saved title belongs to the library of its source's kind. In a novel source, give readable chapters `pages: 1` and set `type: 'novel'` on its titles.

Every source is a small plug-in in `src/providers/`. The screens never talk to MangaDex directly; they go through `src/providers/index.ts`, so a new source needs no screen changes.

1. Create `src/providers/mysource.ts` that exports an object implementing `Provider` (see `src/providers/types.ts`):
   - `search`, `getManga`, `getChapters` and `getChapterPages` are required.
   - `getMangaByIds` (batch lookup for update checks) and `getStats` are optional.
   - `types` and `sorts` say which filters your source supports; the UI hides the rest.
   - Providers use their **own raw ids**; the registry adds a `mysource:` prefix automatically.
2. Register it once, in `src/providers/index.ts`: `registerProvider(mysourceProvider)` (or push it into the `providers` array).
3. Once there are two or more providers, a **Source** picker appears in Settings. Your library keeps titles from every source.
4. Check it with `npx --yes tsx tools/test-providers.mts` (uses fake providers, plus one live MangaDex call). Copy its fake provider as a starting point for your own checks.

Only add sources that have a documented API and allow apps to use it. Known limits: pages are loaded without custom request headers, so sources that require a `Referer` header for images need small reader changes first.

## Run it on your iPhone

You need [Node.js](https://nodejs.org) (24 LTS recommended), then in this folder:

```bash
npm install
```

### Option A: instant and free, with Expo Go (good for trying it out)

1. Install **Expo Go** from the App Store on your iPhone.
2. On your PC, run `npx expo start`.
3. Scan the QR code with the iPhone Camera app. ShadowMoon opens inside Expo Go.
   - Your PC and iPhone must be on the same Wi-Fi. If the connection fails, use `npx expo start --tunnel`.

Expo Go is a "container" app, so this way ShadowMoon doesn't get its own icon on the home screen.

### Option B: a real installed app with the ShadowMoon icon (no Mac needed)

Apple only lets you install your own apps if they are signed with an **Apple Developer account** ($99/year). Expo builds the app in the cloud, so you don't need a Mac:

```bash
npm install -g eas-cli
eas login                      # free Expo account
eas device:create              # register your iPhone (open the link on the phone)
eas build -p ios --profile preview
```

When the build finishes, open the link or QR code on your iPhone and tap **Install**. On iOS 16+ you need to enable **Settings → Privacy & Security → Developer Mode** once.

Alternatively, run `eas build -p ios --profile production` then `eas submit -p ios` to send the build to **TestFlight** and install it from there.

## Accounts and sync (Firebase)

Accounts are optional. To run your own copy with sync:

1. Create a Firebase project, turn on **Authentication → Email/Password**, and create a **Firestore** database in production mode.
2. Register a **Web app** and paste its config into `src/firebase/config.ts` (these values identify the project; they are not secrets).
3. Publish these Firestore rules, which let each signed-in user read and write only their own area:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

How the merge works is described at the top of `src/sync/merge.ts`. In short: every change is time-stamped per field and per chapter, so chapters read on two phones are all kept, an explicit "mark as unread" is not undone by another phone, and the newest favourite, status and reading position win. Times come from each phone's clock. Settings are saved with the profile too, so they come back when you sign in or switch to it: every setting has its own change time and the more recent change of each wins, so two phones changing different settings keep both (see `src/sync/settingsSync.ts`; the cloud copy is `prefs/settings` inside the profile's area, covered by the same Firestore rules). The Dark/Light choice is saved separately (`prefs/appearance`). All settings are reset to their defaults on the phone when you sign out, and restored from the account when you sign in. Settings chosen before the account's first sign-in on this phone become the account's.

## Versions and updates

- **The version number** (`version` in `app.json`, kept equal to `package.json`, shown in Settings) goes up with every feature update: **1.1.0, 1.2.0 (profiles), 1.3.0 (profile pictures), 1.4.0 (search bar hides while scrolling), 1.5.0 (profile photos, **needs a new APK**), 1.6.0…, 1.8.0 (Diagnostics keeps saved problems), 1.9.0 (Anime), 1.10.0 (anime seasons), 1.11.0 (anime search filters), 1.12.0 (tick seasons already watched)**. A fix with no new feature may use the last number (1.1.1). A full redesign makes it **2.0.0**.
- **Updates reach installed apps over the air** (EAS Update, channel `preview`). An installed app only accepts an update with the same `runtimeVersion` (also in `app.json`, a fixed text such as `"1.0.0"`). It is fixed on purpose, so the visible version can go up without cutting installed apps off from updates.
- **Change `runtimeVersion` only when you build a new APK/app** (for example after adding a library with native code, or changing native settings), and set it to the version of that build. Everyone then needs the new APK, and apps with the old one stop getting updates. A test (`src/__tests__/versions.test.ts`) checks the two version files agree.
- **When an update exists**, the app shows a "Checking for updates…" screen at start-up, before the home page; if one is found it shows the download with a progress bar and restarts into it. It never waits longer than a few seconds for the check, and **Skip for now** keeps the current version. Settings → *App updates* checks by hand. **Expo Go cannot download real updates** (it always opens the project's current code), so there the start-up screen is a short **preview** with a pretend check and download; Settings → *App updates* can turn it off or play it.

## Notes

- MangaDex is run by volunteers. The app keeps requests under its rate limit (~5/s). Please support the scanlation groups and official releases.
- The chapter language can be changed in **Settings** (English by default).
- To regenerate the icons: `npm i --no-save sharp && node tools/make-icons.mjs assets`.
- Pushes to `main` publish an over-the-air update to the `preview` channel via the GitHub Actions workflow in `.github/workflows/eas-update.yml`.
