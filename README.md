# dc-to-pdf — нормальный PDF из Claude Design

Скилл для **Claude Code**: превращает экспорт из Claude Design (`*.dc.html`) в аккуратный
**PDF формата A4** — честный A4, фоны и градиенты как на экране, авто-разбивка на страницы
и поджатие секций, которые чуть не влезли. Оригинал не трогает, кладёт PDF рядом.

## Зачем
Экспорт `*.dc.html` штатно не печатается в PDF (теряет `support.js`, схлопывает всё в одну
страницу Letter). Этот скилл рендерит вёрстку движком Chrome напрямую и печатает честный A4.

## Установка
Попроси Claude Code:

> Поставь скилл из репозитория https://github.com/aipedagog/dc-to-pdf
> в мою папку скиллов (~/.claude/skills), чтобы он был доступен глобально.

Или вручную:
```bash
git clone https://github.com/aipedagog/dc-to-pdf ~/.claude/skills/dc-to-pdf
```
Нужен **Node 18+** и установленный **Chrome**.

## Использование
```bash
node ~/.claude/skills/dc-to-pdf/scripts/make_pdf.js "/путь/файл.dc.html"
```

## Автор
Скилл из набора **Алёны Быковской / KeyBrain** (курс по Claude Code). Лицензия — MIT.
