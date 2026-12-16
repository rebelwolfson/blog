# devlog

[Блог Dan Mironenko](https://rebelwolfson.github.io/blog/) · [Happy Leaving](https://rebelwolfson.github.io/blog/ru/happy-leaving/)

## Сборка

Нужен Node.js 24. Команда `npm ci && npm run check` собирает сайт и запускает тесты. Откройте `out/devlog.html` для автономного просмотра. Для проверки переходов между документами запустите `python3 -m http.server -d dist`. Для сборки под GitHub Pages укажите `SITE_URL=https://rebelwolfson.github.io/blog/` перед командой сборки.

В Settings → Pages выберите GitHub Actions. В PR выполняются проверки и создаётся артефакт preview. Из main после проверки публикуется dist. Последний шаг запрашивает по HTTP главную, скрипт, стили, статьи и обложки. Повторный запуск доступен через Actions → Blog → Run workflow.

## Новая статья

Добавьте в один PR каталог `posts/<slug>/<locale>/` с файлами index.md, meta.yaml и обложкой. Начните Markdown с одного заголовка первого уровня. Для перевода используйте тот же slug. Пример meta.yaml

```yaml
cover: cover.jpg
description: Короткое описание для плитки и предпросмотра ссылки.
tags: [React, Tailwind CSS]
date: "2026-12-16"
```

Дата необязательна. Сначала идут датированные статьи, от новых к старым. Для обложки подходит jpg, webp или png. Оставляйте важные детали в центре по вертикали. У открытой статьи высота шапки 160px. Шрифты Ubuntu и Ubuntu Mono поставляются вместе с сайтом. Переходы между страницами используют View Transitions, при отсутствии поддержки работают обычные ссылки.

## Telegram

1. Опубликуйте статью в main. Возьмите её адрес из preview → posts/<slug>/<locale>/manifest.yaml.
2. Для первого выпуска откройте статью в [редакторе Instant View](https://instantview.telegram.org/my/), вставьте instant-view.txt, проверьте заголовок, код и таблицу. Сохраните шаблон и возьмите rhash из View in Telegram. В Settings → Secrets and variables → Actions → Variables задайте IV_RHASH. Запустите Blog повторно. В манифесте появится instant_view.
3. Опубликуйте анонс в канале с привязанной группой обсуждения. После появления ветки добавьте в meta.yaml поле `discussion` с полной ссылкой на пост или ветку Telegram. Следующая сборка покажет Discuss on Telegram под статьёй. Сайт ничего не отправляет в канал.
4. После изменения шаблона проверьте [формат Instant View](https://instantview.telegram.org/docs) на телефоне. Кнопки сайта находятся вне основного текста.

## Посещения

Задайте переменную репозитория GOATCOUNTER_CODE со значением поддомена из https://ИМЯ.goatcounter.com и пересоберите main. Счётчик работает на страницах сайта. Автономные HTML и чтение внутри Telegram не учитываются. Пока переменная пуста, запросов к сервису нет.
