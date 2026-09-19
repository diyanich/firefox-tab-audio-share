# Публикация на AMO — пошагово (для завтра)

## 0. Что уже готово
- `manifest.json` — id `tab-audio-share@chikad.chat`, MV3, data_collection=none, автор/homepage.
- `PRIVACY.md` — политика (сбор данных = none).
- `AMO_LISTING.md` — готовые тексты листинга + заметка ревьюеру.
- Код неминифицированный, без бандла (zip = исходники).
- Сборка: `npx web-ext build --overwrite-dest` → `web-ext-artifacts/tab_audio_share-<ver>.zip`.

## 1. Аккаунт и ключи (делаешь ты)
1. Войти: https://addons.mozilla.org/developers/
2. Раздел **Manage API Keys** → сгенерировать: получишь **JWT issuer** (`user:...`)
   и **JWT secret**. Сохрани — secret показывается один раз.

## 2. Два варианта выката

### Вариант А — публичный листинг (для всех, авто-апдейты) — РЕКОМЕНДУЮ
Проще через веб-интерфейс:
1. https://addons.mozilla.org/developers/addon/submit/ → **On this site**.
2. Загрузить `web-ext-artifacts/tab_audio_share-0.1.0.zip`.
3. Пройдёт валидатор → заполнить листинг текстами из `AMO_LISTING.md`, добавить
   скриншоты и privacy policy (из `PRIVACY.md`).
4. В поле **Notes to reviewer** вставить блок «Заметка для ревьюеров» из AMO_LISTING.md.
5. Submit → ждать ревью (из-за `<all_urls>` + перехвата getDisplayMedia — вероятно
   ручное, от дней до ~2 недель).

Либо то же самое из терминала:
```
cd ~/firefox-tab-audio-share
npx web-ext sign \
  --api-key="<JWT issuer>" \
  --api-secret="<JWT secret>" \
  --channel=listed
```

### Вариант Б — self-distribution (подписанный .xpi, хостишь сам)
```
cd ~/firefox-tab-audio-share
npx web-ext sign \
  --api-key="<JWT issuer>" \
  --api-secret="<JWT secret>" \
  --channel=unlisted
```
Готовый подписанный `.xpi` появится в `web-ext-artifacts/` — раздаёшь ссылкой,
ставится в обычный Firefox. Апдейты — либо вручную, либо через `update_url`.

## 3. Перед подачей — быстрый чеклист
- [ ] Поднять `version` в manifest, если пересобираешь (AMO не принимает тот же номер дважды).
- [ ] `npx web-ext lint` → 0 ошибок.
- [ ] Проверить работу после Reload в about:debugging.
- [ ] Скриншоты сняты (см. AMO_LISTING.md).
- [ ] Privacy policy готова к вставке.

## 4. Если ревью попросит сузить права
Запасной ход: убрать глобальный перехват getDisplayMedia, оставить запуск только с
иконки (событие `tab-audio-share:track`) и `activeTab` вместо `<all_urls>`. Это резко
упрощает ревью, но теряет «прозрачность на любом сайте». Обсудим, если попросят.
```
```
