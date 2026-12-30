# AMO Listing — тексты для addons.mozilla.org

Скопировать в поля при создании листинга на https://addons.mozilla.org/developers/

---

## Name
Tab Audio Share

## Summary (краткое, ≤250 симв.)
Share a browser tab **with its audio** during any screen-share in Firefox. Firefox
can't capture tab audio natively — this adds a tab picker so sites (Meet, Discord,
video calls) receive video **and** sound. Works entirely locally.

## Description (полное)
Firefox cannot share a tab's audio: it has no `tabCapture` API and `getDisplayMedia`
does not capture tab/system audio. Tab Audio Share fills that gap.

When any website asks to share your screen, this extension shows a menu of tabs that
are currently playing media. Pick one, and the website receives a normal video stream
**with the tab's audio included** — just like Chrome's "share tab audio". There is
always a "use Firefox's native picker" option too.

You can also show **any window or the whole screen with the sound of a tab**: choose the tab
whose sound you want, then choose the window in Firefox's own dialog.

**How it works (fully local):** it captures the chosen tab's HTML5 `<video>/<audio>`
via `captureStream()` and relays it to the requesting tab through a local WebRTC
connection inside your own browser. Nothing is sent to any server.

**Great for:** sharing a YouTube video, a movie, a music tab, or any media playback
into a web video call — with sound.

**Limitations (honest):**
• Works with HTML5 `<video>/<audio>` only.
• DRM content (Netflix, Disney+, Spotify, etc.) cannot be captured.
• System audio and non-media page sound are not captured.
• "Video with sound" captures the tab's media element, not the full page. To show a whole
  page, window or screen, pick "Window or screen + this tab's sound".

**Privacy:** no data collection, no telemetry, no remote servers. See privacy policy.

## Categories
- Photos, Music & Videos
- (доп.) Other

## Tags / keywords
screen share, tab audio, screen sharing, webrtc, video call, getdisplaymedia

## Privacy Policy URL / текст
Загрузить содержимое PRIVACY.md (или разместить на chikad.ca/privacy-tab-audio).

## Support email
support@chikad.ca

## Support site / Homepage
https://chikad.ca

---

## Заметка для ревьюеров (Notes to reviewer) — ВАЖНО
> This extension needs `<all_urls>` + content scripts on all sites because a user can
> initiate a screen-share on any website, and we must (a) offer the tab picker on that
> site and (b) read the `<video>/<audio>` element of the tab the user explicitly picks.
>
> We override `navigator.mediaDevices.getDisplayMedia` to insert our tab picker. When
> the user picks a tab, we return a `MediaStream` captured via `element.captureStream()`,
> relayed through a **local WebRTC loopback between two of the user's own tabs**. The
> "native" menu option calls the original `getDisplayMedia`.
>
> No data is collected or sent anywhere. All code is unminified; the uploaded package
> is the complete source (no build step / bundler).

## Скриншоты (подготовить 2–3, PNG/JPG)
1. Меню выбора вкладки поверх сайта-звонка.
2. Видео+звук вкладки, приехавшие в звонок.
3. (опц.) кнопка «Родное окно Firefox» в меню.
