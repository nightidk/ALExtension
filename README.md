<p align="center">
  <img src="extension/128.png" width="76" alt="">
</p>
<h1 align="center">AniLoad</h1>
<p align="center"><strong>Русский</strong> · <a href="README.en.md">English</a></p>
<p align="center">Видео YouTube со звуком в MP4 и отдельные аудиодорожки в M4A</p>
<p align="center">
  <a href="https://github.com/nightidk/ALExtension/actions/workflows/ci.yml"><img src="https://github.com/nightidk/ALExtension/actions/workflows/ci.yml/badge.svg?branch=main" alt="Проверки main"></a>
  <a href="https://github.com/nightidk/ALExtension/releases/latest"><img src="https://img.shields.io/github/v/release/nightidk/ALExtension?color=d8143f&amp;label=%D1%80%D0%B5%D0%BB%D0%B8%D0%B7" alt="Последний релиз"></a>
</p>
<p align="center">
  <a href="https://github.com/nightidk/ALExtension/releases/latest"><strong>Скачать расширение</strong></a> ·
  <a href="#установка">Установка</a> ·
  <a href="https://github.com/nightidk/ALExtension/issues">Сообщить об ошибке</a>
</p>

---

<img align="right" src="docs/popup.png" width="294" alt="Меню AniLoad с выбором MP4 и качества 1080p">

### Как сохранить ролик

1. Откройте видео на YouTube. Для Shorts откройте меню расширения.
2. Выберите максимальное качество от 360p до 2160p или **Только звук**.
3. Нажмите **Скачать**. Оставьте вкладку открытой до появления окна сохранения.
4. Выберите папку и имя файла.

Расширение загружает доступные дорожки и объединяет их в браузере без перекодирования. Плеер можно поставить на паузу. Для работы не нужны отдельная программа, локальный сервер или запись экрана.

<img src="docs/inline.png" width="320" alt="Кнопка скачивания под названием видео на тестовой странице">

<br clear="all">

## Установка

Выберите архив в разделе [Releases](https://github.com/nightidk/ALExtension/releases/latest). Для проверки файлов рядом с архивами опубликован `SHA256SUMS`.

| Браузер | Архив | Страница расширений |
| --- | --- | --- |
| Vivaldi | `AniLoad-<версия>.zip` | `vivaldi://extensions` |
| Chrome | `AniLoad-<версия>.zip` | `chrome://extensions` |
| Edge | `AniLoad-<версия>.zip` | `edge://extensions` |
| Firefox | `AniLoad-<версия>-Firefox.zip` | `about:debugging#/runtime/this-firefox` |

**Vivaldi, Chrome и Edge.** Распакуйте архив в отдельную постоянную папку, откройте страницу расширений и включите режим разработчика. Нажмите **Загрузить распакованное расширение** и выберите папку, в которой лежит `manifest.json`. Для обновления распакуйте файлы в папку установленной версии и нажмите кнопку перезагрузки на карточке AniLoad. Обновите открытые вкладки YouTube.

**Firefox 140 и новее.** На странице отладки нажмите **Загрузить временное дополнение** и выберите ZIP для Firefox или файл `manifest.json` в корне распакованного архива. После перезапуска браузера дополнение нужно загрузить снова.

## Если загрузка прервалась

- **Ошибка 403.** AniLoad пробует альтернативные дорожки того же разрешения или языка, затем повторно запрашивает ссылки через 2, 4, 8 и 12 секунд. Номер попытки виден под кнопкой. При постоянном отказе проверьте, что YouTube и `*.googlevideo.com` используют одно подключение.
- **Требуется подтверждение.** Откройте видео в том же профиле браузера и проверьте, доступно ли воспроизведение. Иногда YouTube не выдаёт прямые ссылки даже для доступного видео.
- **Нет подходящих дорожек.** Качество ограничено доступными форматами. Прямые эфиры, DRM и видео, доступные только через SABR, не поддерживаются.
- **Недостаточно места.** Для сборки временно нужны и исходные дорожки, и итоговый файл.

В сообщении об ошибке укажите версии браузера и расширения, формат и текст ошибки. Не публикуйте cookies, заголовки авторизации или подписанные адреса медиадорожек.

## Данные и разрешения

Firefox запрашивает согласие на передачу данных о посещении страниц и содержимом сайта. Для получения обложки и дорожек AniLoad передаёт сервисам YouTube идентификатор выбранного видео и использует параметры плеера со страницы. Расширение не отправляет историю браузера разработчику.

Браузер сам прикладывает cookies к запросам YouTube на том же сайте. Для загруженного в плеер видео или при обновлении ссылок AniLoad может также запросить публичный вариант без cookies. Данные посетителя используются только в запросах к YouTube. Дорожки приходят с `*.googlevideo.com` без cookies, обложки — с `i.ytimg.com`.

| Разрешение | Назначение |
| --- | --- |
| `downloads` | Сохранение файла и открытие папки загрузок |
| `storage` | Выбранное качество и статусы загрузок текущего сеанса |
| `offscreen` | Фоновая сборка файла в Chromium |

Используйте AniLoad для материалов, которые вам разрешено сохранять.

## Разработка

Для сборки ZIP достаточно Python 3.12. Исходная папка `extension` готова к загрузке в Chromium. Команда сборки создаёт два архива и `SHA256SUMS` в `dist/`. Начиная с 1.0.1 файлы расширения лежат в корне ZIP. Для отправки на addons.mozilla.org выберите готовый архив с окончанием `-Firefox.zip`.

```sh
python package_extension.py
```

Для тестов нужны Node.js 24, Python 3.12, FFmpeg и ffprobe в PATH. В Linux для установки системных зависимостей браузера можно добавить `--with-deps` к команде Playwright.

```sh
npm ci --ignore-scripts
python -m pip install -r requirements-dev.txt
python -m playwright install chromium
npm test
```

Тесты используют локальную страницу и синтетические дорожки. Скриншоты сохраняются в `test-results/`. Отдельный сетевой тест `python tests/live.py bunny 360` запускается вручную с временным профилем.

### Зависимости

В комплект входит [Mediabunny 1.66.8](https://www.npmjs.com/package/mediabunny/v/1.66.8) под [MPL 2.0](extension/mediabunny-LICENSE.txt). CI сверяет встроенную библиотеку и текст лицензии с пакетом из npm. Профили плеера сверены с [исходным кодом yt-dlp](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/youtube/_base.py).

## Лицензия

© 2026 nightidk. Исходный код AniLoad распространяется на условиях [Mozilla Public License 2.0](LICENSE) (`MPL-2.0`). Исходники каждой опубликованной версии доступны по соответствующему [тегу релиза](https://github.com/nightidk/ALExtension/tags).
