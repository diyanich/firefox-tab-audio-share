# AMO Listing — переводы Summary и Description

Английский оригинал — в `AMO_LISTING.md`. Вставлять в Developer Hub → Edit Product Page,
переключая язык в выпадающем списке над полями. Name везде остаётся «Tab Audio Share».
Summary ≤250 символов.

---

## ru — Русский

### Summary
Раздавайте вкладку браузера **со звуком** при демонстрации экрана в Firefox. Firefox сам не умеет захватывать звук вкладки — расширение добавляет меню выбора вкладки, и сайты (Meet, Discord, видеозвонки) получают видео **и** звук. Всё работает локально.

### Description
Firefox не умеет раздавать звук вкладки: у него нет API `tabCapture`, а `getDisplayMedia` не захватывает звук вкладки и системы. Tab Audio Share закрывает этот пробел.

Когда любой сайт просит показать экран, расширение открывает меню вкладок, в которых сейчас играет медиа. Выберите вкладку — и сайт получит обычный видеопоток **вместе со звуком вкладки**, как «Поделиться звуком вкладки» в Chrome. Родное окно выбора Firefox тоже всегда доступно.

**Как это работает (полностью локально):** расширение захватывает HTML5 `<video>/<audio>` выбранной вкладки через `captureStream()` и передаёт его в запросившую вкладку по локальному WebRTC-соединению внутри вашего же браузера. Ничего не отправляется ни на какие серверы.

**Отлично подходит, чтобы** показать в видеозвонке ролик с YouTube, фильм, музыку или любое другое воспроизведение — со звуком.

**Ограничения (честно):**
• Работает только с HTML5 `<video>/<audio>`.
• Контент с DRM (Netflix, Disney+, Spotify и т. п.) захватить нельзя.
• Системный звук и звуки страницы, не относящиеся к медиа, не захватываются.
• Захватывается медиаэлемент вкладки, а не вся страница целиком; чтобы показать всю страницу, выберите родное окно Firefox (но тогда без звука вкладки — это ограничение Firefox).

**Приватность:** никакого сбора данных, телеметрии и внешних серверов. См. политику конфиденциальности.

---

## de — Deutsch

### Summary
Teile einen Browser-Tab **mit Ton** bei jeder Bildschirmfreigabe in Firefox. Firefox kann Tab-Audio nicht selbst erfassen – diese Erweiterung fügt eine Tab-Auswahl hinzu, sodass Websites (Meet, Discord, Videocalls) Bild **und** Ton erhalten. Komplett lokal.

### Description
Firefox kann den Ton eines Tabs nicht teilen: Es gibt keine `tabCapture`-API, und `getDisplayMedia` erfasst weder Tab- noch System-Audio. Tab Audio Share schließt diese Lücke.

Sobald eine Website die Bildschirmfreigabe anfordert, zeigt die Erweiterung ein Menü mit allen Tabs, in denen gerade Medien laufen. Wähle einen aus, und die Website erhält einen normalen Videostream **inklusive Tab-Ton** – genau wie „Tab-Audio teilen“ in Chrome. Die Firefox-eigene Auswahl steht ebenfalls jederzeit zur Verfügung.

**So funktioniert es (komplett lokal):** Die Erweiterung erfasst das HTML5-`<video>/<audio>` des gewählten Tabs per `captureStream()` und leitet es über eine lokale WebRTC-Verbindung innerhalb deines eigenen Browsers an den anfragenden Tab weiter. Es wird nichts an einen Server gesendet.

**Ideal für:** YouTube-Videos, Filme, Musik oder jede andere Medienwiedergabe in einem Web-Videocall zu teilen – mit Ton.

**Einschränkungen (ehrlich):**
• Funktioniert nur mit HTML5-`<video>/<audio>`.
• DRM-Inhalte (Netflix, Disney+, Spotify usw.) können nicht erfasst werden.
• System-Audio und Seitengeräusche außerhalb von Medien werden nicht erfasst.
• Erfasst wird das Medienelement des Tabs, nicht die komplette Seite; für die ganze Seite die Firefox-eigene Auswahl nutzen (dann aber ohne Tab-Ton – eine Einschränkung von Firefox).

**Datenschutz:** keine Datenerfassung, keine Telemetrie, keine externen Server. Siehe Datenschutzerklärung.

---

## fr — Français

### Summary
Partagez un onglet **avec son audio** lors de tout partage d’écran dans Firefox. Firefox ne sait pas capturer le son d’un onglet : cette extension ajoute un sélecteur d’onglets pour que les sites (Meet, Discord, visios) reçoivent l’image **et** le son. 100 % local.

### Description
Firefox ne peut pas partager le son d’un onglet : il n’a pas d’API `tabCapture`, et `getDisplayMedia` ne capture ni le son de l’onglet ni celui du système. Tab Audio Share comble ce manque.

Lorsqu’un site demande à partager votre écran, l’extension affiche la liste des onglets qui lisent actuellement un média. Choisissez-en un, et le site reçoit un flux vidéo normal **avec le son de l’onglet** — comme « Partager l’audio de l’onglet » dans Chrome. L’option « sélecteur natif de Firefox » reste toujours disponible.

**Fonctionnement (entièrement local) :** l’extension capture le `<video>/<audio>` HTML5 de l’onglet choisi via `captureStream()` et le transmet à l’onglet demandeur par une connexion WebRTC locale, à l’intérieur de votre propre navigateur. Rien n’est envoyé à un serveur.

**Idéal pour :** partager une vidéo YouTube, un film, de la musique ou toute autre lecture dans un appel vidéo web — avec le son.

**Limites (en toute transparence) :**
• Fonctionne uniquement avec les éléments HTML5 `<video>/<audio>`.
• Les contenus protégés par DRM (Netflix, Disney+, Spotify, etc.) ne peuvent pas être capturés.
• Le son du système et les sons de la page hors médias ne sont pas capturés.
• C’est l’élément média de l’onglet qui est capturé, pas le rendu complet de la page ; pour capturer toute la page, utilisez le sélecteur natif de Firefox (mais sans le son de l’onglet — une limite de Firefox).

**Confidentialité :** aucune collecte de données, aucune télémétrie, aucun serveur distant. Voir la politique de confidentialité.

---

## es — Español

### Summary
Comparte una pestaña **con su audio** en cualquier uso compartido de pantalla en Firefox. Firefox no puede capturar el audio de una pestaña: esta extensión añade un selector para que los sitios (Meet, Discord, videollamadas) reciban vídeo **y** sonido. Todo en local.

### Description
Firefox no puede compartir el audio de una pestaña: no tiene la API `tabCapture` y `getDisplayMedia` no captura el audio de la pestaña ni del sistema. Tab Audio Share resuelve ese problema.

Cuando cualquier sitio web te pide compartir la pantalla, la extensión muestra un menú con las pestañas que están reproduciendo contenido. Elige una y el sitio recibirá un flujo de vídeo normal **con el audio de la pestaña incluido**, igual que «Compartir audio de la pestaña» en Chrome. La opción del selector nativo de Firefox siempre está disponible.

**Cómo funciona (totalmente en local):** captura el `<video>/<audio>` HTML5 de la pestaña elegida mediante `captureStream()` y lo envía a la pestaña que lo solicitó a través de una conexión WebRTC local dentro de tu propio navegador. No se envía nada a ningún servidor.

**Ideal para:** compartir un vídeo de YouTube, una película, música o cualquier reproducción en una videollamada web, con sonido.

**Limitaciones (con sinceridad):**
• Solo funciona con `<video>/<audio>` HTML5.
• El contenido con DRM (Netflix, Disney+, Spotify, etc.) no se puede capturar.
• No se captura el audio del sistema ni otros sonidos de la página que no sean multimedia.
• Se captura el elemento multimedia de la pestaña, no la página completa; para capturar toda la página, usa el selector nativo de Firefox (pero sin el audio de la pestaña: es una limitación de Firefox).

**Privacidad:** sin recopilación de datos, sin telemetría, sin servidores remotos. Consulta la política de privacidad.

---

## pt-BR — Português (Brasil)

### Summary
Compartilhe uma aba do navegador **com o áudio** em qualquer compartilhamento de tela no Firefox. O Firefox não captura o áudio de abas — esta extensão adiciona um seletor para que sites (Meet, Discord, chamadas) recebam vídeo **e** som. Tudo local.

### Description
O Firefox não consegue compartilhar o áudio de uma aba: ele não tem a API `tabCapture`, e o `getDisplayMedia` não captura o áudio da aba nem do sistema. O Tab Audio Share resolve isso.

Quando qualquer site pede para compartilhar sua tela, a extensão mostra um menu com as abas que estão reproduzindo mídia. Escolha uma, e o site recebe um stream de vídeo normal **com o áudio da aba incluído** — igual ao “Compartilhar áudio da guia” do Chrome. A opção de usar o seletor nativo do Firefox está sempre disponível.

**Como funciona (totalmente local):** a extensão captura o `<video>/<audio>` HTML5 da aba escolhida via `captureStream()` e o repassa para a aba que fez o pedido por meio de uma conexão WebRTC local dentro do seu próprio navegador. Nada é enviado para nenhum servidor.

**Ótimo para:** compartilhar um vídeo do YouTube, um filme, música ou qualquer reprodução de mídia em uma chamada de vídeo na web — com som.

**Limitações (com sinceridade):**
• Funciona apenas com `<video>/<audio>` HTML5.
• Conteúdo com DRM (Netflix, Disney+, Spotify etc.) não pode ser capturado.
• O áudio do sistema e sons da página que não sejam de mídia não são capturados.
• É capturado o elemento de mídia da aba, não a página inteira; para capturar a página toda, use o seletor nativo do Firefox (mas sem o áudio da aba — uma limitação do Firefox).

**Privacidade:** sem coleta de dados, sem telemetria, sem servidores remotos. Veja a política de privacidade.

---

## pl — Polski

### Summary
Udostępniaj kartę przeglądarki **razem z dźwiękiem** podczas udostępniania ekranu w Firefoksie. Firefox nie przechwytuje dźwięku karty — to rozszerzenie dodaje wybór karty, więc strony (Meet, Discord, wideorozmowy) dostają obraz **i** dźwięk. W pełni lokalnie.

### Description
Firefox nie potrafi udostępnić dźwięku karty: nie ma API `tabCapture`, a `getDisplayMedia` nie przechwytuje dźwięku karty ani systemu. Tab Audio Share wypełnia tę lukę.

Gdy dowolna strona prosi o udostępnienie ekranu, rozszerzenie pokazuje menu kart, w których właśnie odtwarzane są multimedia. Wybierz jedną, a strona otrzyma zwykły strumień wideo **razem z dźwiękiem karty** — tak jak „Udostępnij dźwięk karty” w Chrome. Zawsze dostępna jest też opcja natywnego okna wyboru Firefoksa.

**Jak to działa (w pełni lokalnie):** rozszerzenie przechwytuje element HTML5 `<video>/<audio>` wybranej karty przez `captureStream()` i przekazuje go do karty, która o niego poprosiła, przez lokalne połączenie WebRTC wewnątrz Twojej przeglądarki. Nic nie jest wysyłane na żaden serwer.

**Świetne do:** udostępnienia filmu z YouTube, filmu, muzyki lub dowolnego innego odtwarzania w wideorozmowie w przeglądarce — z dźwiękiem.

**Ograniczenia (uczciwie):**
• Działa tylko z HTML5 `<video>/<audio>`.
• Treści z DRM (Netflix, Disney+, Spotify itp.) nie da się przechwycić.
• Dźwięk systemowy i dźwięki strony spoza multimediów nie są przechwytywane.
• Przechwytywany jest element multimedialny karty, a nie cała strona; aby pokazać całą stronę, wybierz natywne okno Firefoksa (ale wtedy bez dźwięku karty — to ograniczenie Firefoksa).

**Prywatność:** brak zbierania danych, brak telemetrii, brak zdalnych serwerów. Zobacz politykę prywatności.

---

## ja — 日本語

### Summary
Firefox の画面共有で、ブラウザーのタブを**音声付きで**共有できます。Firefox は標準ではタブの音声を取り込めませんが、この拡張機能がタブ選択メニューを追加し、Meet や Discord などのサイトに映像**と**音声を届けます。すべてローカルで動作します。

### Description
Firefox はタブの音声を共有できません。`tabCapture` API がなく、`getDisplayMedia` もタブやシステムの音声を取り込まないためです。Tab Audio Share はこの不足を補います。

どのサイトで画面共有を求められても、この拡張機能はメディアを再生中のタブの一覧を表示します。タブを選ぶと、サイトには**タブの音声を含む**通常の映像ストリームが渡されます。Chrome の「タブの音声を共有」と同じ感覚です。Firefox 標準の選択ダイアログもいつでも選べます。

**仕組み（完全にローカル）：** 選んだタブの HTML5 `<video>/<audio>` を `captureStream()` で取り込み、ブラウザー内のローカル WebRTC 接続で共有を要求したタブへ中継します。外部のサーバーには何も送信しません。

**こんなときに：** YouTube の動画、映画、音楽など、あらゆるメディア再生を Web のビデオ通話で音声付きで共有したいとき。

**制限事項：**
• HTML5 の `<video>/<audio>` のみに対応しています。
• DRM で保護されたコンテンツ（Netflix、Disney+、Spotify など）は取り込めません。
• システムの音声や、メディア以外のページの音は取り込めません。
• 取り込むのはタブ内のメディア要素で、ページ全体の表示ではありません。ページ全体を共有したい場合は Firefox 標準のダイアログを選んでください（ただし Firefox の制限により、タブの音声は含まれません）。

**プライバシー：** データ収集、テレメトリー、外部サーバーは一切ありません。プライバシーポリシーをご覧ください。

---

## zh-CN — 简体中文

### Summary
在 Firefox 中进行屏幕共享时，带**声音**共享浏览器标签页。Firefox 本身无法捕获标签页音频——本扩展添加了标签页选择菜单，让网站（Meet、Discord、视频通话）同时收到画面**和**声音。完全在本地运行。

### Description
Firefox 无法共享标签页的声音：它没有 `tabCapture` API，`getDisplayMedia` 也不会捕获标签页或系统音频。Tab Audio Share 弥补了这一缺陷。

当任何网站请求共享屏幕时，本扩展会显示正在播放媒体的标签页列表。选择其中一个，网站就会收到一个普通的视频流，**并且包含该标签页的声音**——就像 Chrome 的“共享标签页音频”一样。你也随时可以选择使用 Firefox 原生的选择窗口。

**工作原理（完全本地）：** 通过 `captureStream()` 捕获所选标签页中的 HTML5 `<video>/<audio>`，再通过浏览器内部的本地 WebRTC 连接转发给发起请求的标签页。不会向任何服务器发送任何数据。

**适用场景：** 在网页视频通话中带声音分享 YouTube 视频、电影、音乐或任何其他媒体播放。

**限制说明：**
• 仅支持 HTML5 `<video>/<audio>`。
• 无法捕获受 DRM 保护的内容（Netflix、Disney+、Spotify 等）。
• 不捕获系统声音以及页面中非媒体元素发出的声音。
• 捕获的是标签页中的媒体元素，而不是整个页面的画面；如需共享整个页面，请选择 Firefox 原生窗口（但此时没有标签页声音——这是 Firefox 的限制）。

**隐私：** 不收集任何数据，没有遥测，不使用远程服务器。请参阅隐私政策。
