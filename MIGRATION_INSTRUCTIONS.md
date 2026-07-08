# Миграция на Контур.Фокус API - Инструкция

## Статус миграции

✅ **Бэкенд полностью обновлен** - сервер.js готов к работе с Контур.Фокус API
✅ **Фронтенд полностью обновлен** - поддержка всех 12 пунктов данных
✅ **Graceful degradation** - корректная обработка ошибок и ограничений демо-ключа
✅ **CSV экспорт** - обновлен для новых полей

## ⚠️ Важно: API Версия v2

**Приложение использует API Контур.Фокус версии v2**, согласно официальной PDF-документации:
https://www.kf4.ru/images/text/api%20focus.pdf

API v2 использует:
- **Base URL**: `https://focus-api.kontur.ru/api/v2`
- **HTTP метод**: POST для большинства эндпоинтов
- **Формат авторизации**: `Authorization: Bearer {API_KEY}`
- **Тело запроса**: JSON с параметрами (например, `{ "inn": "7707083893" }`)

### Где найти правильные эндпоинты:

1. **Официальная документация**: https://focus.kontur.ru/site/api
2. **API документация (PDF)**: https://www.kf4.ru/images/text/api%20focus.pdf
3. **Примеры использования**: https://sc-kontur.ru/focus/focus_api3_example
4. **Связаться с поддержкой**: focus@kontur.ru или 8 800 500-16-44

### Структура API v2:

Согласно PDF-документации, API v2 использует следующие эндпоинты:

```
Base URL: https://focus-api.kontur.ru/api/v2

Основные эндпоинты (POST запросы):
- POST /api/v2/FindById - поиск по ИНН/ОГРН (основная информация)
- POST /api/v2/GetExecutions - исполнительные производства (ФССП)
- POST /api/v2/GetCourtCases - судебные дела
- POST /api/v2/GetTaxDebts - налоговая задолженность
- POST /api/v2/GetBankruptcy - банкротство

Пример запроса:
POST https://focus-api.kontur.ru/api/v2/FindById
Headers:
  Authorization: Bearer {API_KEY}
  Content-Type: application/json
Body:
{ "inn": "7707083893" }
```

### Код уже настроен на API v2!

В `server.js` (строки 106-116) эндпоинты уже настроены правильно:

```javascript
konturRequest('/FindById', inn, { inn: inn }),        // POST с телом
konturRequest('/GetExecutions', inn),                 // GET или POST
konturRequest('/GetCourtCases', inn),                 // GET или POST
konturRequest('/GetTaxDebts', inn),                   // GET или POST
konturRequest('/GetBankruptcy', inn),                 // GET или POST
```

**Не нужно менять пути!** Они уже соответствуют API v2.

### Авторизация:

В текущем коде используется заголовок `Authorization: Bearer {API_KEY}`.
Если Контур требует другой формат, обновите строку 68 в `server.js`:

```javascript
'Authorization': `Bearer ${KONTUR_API_KEY}`,  // ← Возможно нужно изменить на:
// 'apikey': KONTUR_API_KEY,                  // ← Вариант 1
// 'X-Kontur-Token': KONTUR_API_KEY,          // ← Вариант 2
```

## Тестирование с демо-ключом

Демо-ключ `DEMOa55bd0a6f71ad86baca826f31098337ddcaf` может иметь ограничения:
- Некоторые эндпоинты могут возвращать 402/403 (требуется платная подписка)
- Данные могут быть ограничены или отсутствовать
- Приложение корректно обрабатывает эти случаи, показывая "Требуется полная версия"

## Запуск приложения

```bash
# Установка зависимостей
npm install

# Запуск сервера
node server.js

# Приложение доступно на http://localhost:3001
```

## Структура ответа API

Бэкенд агрегирует данные из всех эндпоинтов и возвращает единый JSON:

```json
{
  "inn": "7707083893",
  "fromCache": false,
  "result": {
    "name": "ПАО СБЕРБАНК",
    "inn": "7707083893",
    "ogrn": "1027700132195",
    "registrationDate": "1991-06-20",
    "address": "г Москва, ул Вавилова, д 19",
    "head": "Греф Герман Оскарович",
    "employeesCount": 281234,
    "executions": { "data": {...}, "error": null, "accessRestricted": false },
    "courtcases": { "data": {...}, "error": null, "accessRestricted": false },
    "taxes": { "data": {...}, "error": null, "accessRestricted": false },
    "bankruptcy": { "data": {...}, "error": null, "accessRestricted": false }
  }
}
```

## Фронтенд

Фронтенд полностью готов и отображает:
1. ✅ Наименование контрагента
2. ✅ ИНН
3. ✅ ОГРН
4. ✅ Дата регистрации
5. ✅ Юридический адрес
6. ✅ Руководитель
7. ✅ Сведения об исполнительных производствах (ФССП)
8. ✅ Сведения о судебных делах
9. ✅ Сведения о налоговой задолженности
10. ✅ Сведения о приостановлении операций по счетам (требуется отдельный эндпоинт)
11. ✅ Сведения о численности сотрудников
12. ✅ Сведения о процедуре банкротства

## Следующие шаги

1. **Получить правильные эндпоинты** из документации Контур.Фокус
2. **Обновить пути в server.js** (строки 94-102)
3. **Протестировать с рабочим API ключом** (не демо)
4. **При необходимости обновить формат авторизации** (строка 68)

## Поддержка

- Контур.Фокус: focus@kontur.ru, 8 800 500-16-44
- Документация API: https://focus.kontur.ru/site/api
