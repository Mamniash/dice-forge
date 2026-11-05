# Dice Forge

Собственная версия кубиков Owlbear Rodeo с совместимостью Dice+ для Forge и Forge Combat Helper.

Основа — открытый Owlbear Rodeo Dice: оригинальные модели, материалы, физика и звуки.

## Развернуть на Vercel

Импортируй этот репозиторий как новый проект. Настройки уже заданы в `vercel.json`:

- Framework: Vite
- Root Directory: корень репозитория
- Install Command: `npm ci --ignore-scripts --no-audit --no-fund`
- Build Command: `npm run build`
- Output Directory: `dist`

После размещения добавь в Owlbear ссылку `https://ТВОЙ-ДОМЕН/manifest.json`.
Включи **Dice Forge** в комнате и выключи оригинальный **Dice+**. В настройках Forge оставь интеграцию **Dice+**: наша версия принимает её запросы. Combat Helper менять не нужно для поддержанных формул и режимов.

## Поддерживается

- Автоматические 3D-броски при закрытой основной панели.
- Массовые спасы Helper с отдельными модификаторами, преимуществом и помехой.
- `d4`, `d6`, `d8`, `d10`, `d12`, `d20`, `d100`; арифметика и скобки; `kh/kl/dh/dl`; подписи и несколько бросков через запятую.
- Режимы «мне» и «всем». Секретные результаты не записываются в общие метаданные.

## Ограничения

Версия 0.1 — прототип. Нет режимов `dm`/`gm_only`, взрывающихся кубиков, специальных перебросов и таблиц Dice+. Максимум — 100 физических кубиков и 40 выражений в одном запросе. Настоящий Dice+ одновременно включать нельзя.

Сборка, 12 автоматических тестов и 3D-броски с двумя клиентами в макете SDK проверены. В настоящей комнате Forge и на российском подключении проверка ещё нужна.

## Разработка

```sh
npm ci --ignore-scripts
npm test
npm run build
```

Подробности — в [README-DICE-FORGE.md](README-DICE-FORGE.md).

## Происхождение

Основа: [owlbear-rodeo/dice](https://github.com/owlbear-rodeo/dice), Copyright (C) 2023 Owlbear Rodeo, GNU GPLv3. Лицензия — [LICENSE](LICENSE), исходный README — [README-UPSTREAM.md](README-UPSTREAM.md), версия основы — [UPSTREAM.txt](UPSTREAM.txt).

Дополнения Dice Forge подготовлены для Alexander, 2026-11-05.
