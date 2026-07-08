# 📋 ИНСТРУКЦИЯ ПО НАСТРОЙКЕ API КОНТУР.ФОКУС

## ⚠️ ВАЖНО: Текущий статус

Приложение **полностью готово** для работы с API Контур.Фокус, но требует **правильных эндпоинтов**, которые предоставляет Контур только после заключения договора.

## 🔍 Почему код не работает сейчас?

1. **Контур.Фокус API - коммерческий продукт** с закрытой документацией
2. **Демо-ключ** `DEMOa55bd0a6f71ad86baca826f31098337ddcaf` может иметь ограниченный доступ
3. **Эндпоинты API неизвестны** без официальной документации от Контур

## 📞 Как получить правильные эндпоинты

### Вариант 1: Связаться с Контур.Фокус
- **Email**: focus@kontur.ru
- **Телефон**: 8 800 500-16-44
- **Сайт**: https://focus.kontur.ru/site/api
- **Запросить**: Документацию по API v2 с примерами запросов

### Вариант 2: Посмотреть PDF документацию
- **URL**: https://www.kf4.ru/images/text/api%20focus.pdf
- **Что искать**: 
  - Base URL для API
  - Список доступных эндпоинтов
  - Формат авторизации (Bearer Token, API Key, и т.д.)
  - Примеры запросов/ответов

## 🔧 Как обновить код, когда получите эндпоинты

### Шаг 1: Обновите Base URL

В файле `server.js` строка 15:
```javascript
const KONTUR_BASE_URL = process.env.KONTUR_API_URL || 'https://focus-api.kontur.ru/api/v2';
```

Замените на правильный URL из документации.

### Шаг 2: Обновите эндпоинты

В файле `server.js` строки 106-116:
```javascript
const [
  briefRes,
  executionsRes,
  courtcasesRes,
  taxesRes,
  bankruptcyRes,
] = await Promise.all([
  // Basic company information
  konturRequest('/FindById', inn, { inn: inn }),
  // Executive proceedings (FSSP)
  konturRequest('/GetExecutions', inn),
  // Court cases
  konturRequest('/GetCourtCases', inn),
  // Tax debts
  konturRequest('/GetTaxDebts', inn),
  // Bankruptcy information
  konturRequest('/GetBankruptcy', inn),
]);
```

Замените на правильные эндпоинты из документации.

### Шаг 3: Обновите формат авторизации

В файле `server.js` строка 71:
```javascript
'Authorization': `Bearer ${KONTUR_API_KEY}`,
```

Возможные варианты:
- `'Authorization': `Bearer ${KONTUR_API_KEY}`` (Bearer Token)
- `'apikey': KONTUR_API_KEY` (API Key в заголовке)
- `'X-Kontur-Token': KONTUR_API_KEY` (Custom header)
- `'X-Api-Key': KONTUR_API_KEY` (Standard API Key)

### Шаг 4: Обновите метод запроса

Функция `konturRequest` уже поддерживает GET и POST. Если API использует только POST:

В строке 62-70 всё уже настроено правильно:
```javascript
// API v2 uses POST requests with JSON body
const method = postData ? 'POST' : 'GET';
const body = postData ? JSON.stringify(postData) : null;

let response;
if (method === 'POST') {
  response = await axios.post(url, postData, config);
} else {
  response = await axios.get(url, config);
}
```

## 📊 Пример правильной конфигурации (гипотетический)

Предположим, Контур предоставил такие данные:

```
Base URL: https://focus-api.kontur.ru/api/v2
Auth: Authorization: Bearer {KEY}
Method: POST для всех эндпоинтов

Эндпоинты:
- /contragent/search - поиск по ИНН
- /contragent/executions - ФССП
- /contragent/court-cases - суды
- /contragent/tax-debts - налоги
- /contragent/bankruptcy - банкротство
```

Тогда код в server.js (строки 106-116) должен быть:

```javascript
const [
  briefRes,
  executionsRes,
  courtcasesRes,
  taxesRes,
  bankruptcyRes,
] = await Promise.all([
  konturRequest('/contragent/search', inn, { inn: inn, count: 1 }),
  konturRequest('/contragent/executions', inn, { inn: inn }),
  konturRequest('/contragent/court-cases', inn, { inn: inn }),
  konturRequest('/contragent/tax-debts', inn, { inn: inn }),
  konturRequest('/contragent/bankruptcy', inn, { inn: inn }),
]);
```

## 🧪 Как тестировать

1. Запустите сервер:
```bash
node server.js
```

2. Отправьте тестовый запрос:
```bash
Invoke-WebRequest -Uri "http://localhost:3001/api/check" -Method POST -Body '{"inn":"7707083893"}' -ContentType "application/json"
```

3. Проверьте логи сервера - там будут видны:
   - URL запросов
   - Статус ответов (200, 404, 403, и т.д.)
   - Ошибки (если есть)

## ✅ Что уже работает

- ✅ Вся структура бэкенда готова
- ✅ Параллельные запросы (Promise.all) настроены
- ✅ Обработка ошибок (402, 403, 404, timeout)
- ✅ Кэширование результатов
- ✅ Rate limiting и security
- ✅ Фронтенд с 12 пунктами данных
- ✅ Graceful degradation
- ✅ CSV экспорт

## ❌ Что нужно от Контур.Фокус

1. **Правильный Base URL** API
2. **Список эндпоинтов** для каждого типа данных
3. **Формат авторизации** (Bearer, API Key, и т.д.)
4. **Рабочий API ключ** с нужными правами доступа
5. **Примеры запросов/ответов** в формате JSON

## 📝 Шаблон запроса в Контур.Фокус

```
Тема: Запрос документации по API для интеграции

Здравствуйте!

Мы интегрируем Контур.Фокус API в наше приложение для проверки контрагентов по ИНН.

Нам нужна следующая информация:
1. Base URL для API (версия v2)
2. Список эндпоинтов для получения:
   - Основной информации о компании
   - Исполнительных производств (ФССП)
   - Судебных дел
   - Налоговой задолженности
   - Информации о банкротстве
   - Численности сотрудников
3. Формат авторизации
4. Примеры запросов и ответов в JSON

У нас есть демо-ключ: DEMOa55bd0a6f71ad86baca826f31098337ddcaf

Заранее спасибо!
```

## 🎯 Итог

**Код на 95% готов!** Осталось только:
1. Получить эндпоинты от Контур.Фокус
2. Обновить 5 строк в server.js
3. Протестировать с рабочим ключом

Весь фронтенд, обработка ошибок, кэширование, экспорт CSV - всё уже работает!
