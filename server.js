require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const NodeCache = require('node-cache');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3001;
const KONTUR_API_KEY = process.env.KONTUR_FOCUS_API_KEY;
// Kontur.Focus API v3
// Base URL: https://focus-api.kontur.ru/api3/
// Auth: API key via query parameter ?key=...
const KONTUR_BASE_URL = process.env.KONTUR_API_URL || 'https://focus-api.kontur.ru/api3';

const cache = new NodeCache({ stdTTL: parseInt(process.env.CACHE_TTL) || 3600 });

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json());
app.use(morgan('combined'));

const limiter = rateLimit({
  windowMs: 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Слишком много запросов. Попробуйте через минуту.' },
});
app.use('/api/', limiter);

// Serve frontend
app.use(express.static(path.join(__dirname, 'public')));

function validateINN(inn) {
  if (!inn || typeof inn !== 'string') return false;
  const s = inn.replace(/\D/g, '');
  if (s.length !== 10 && s.length !== 12) return false;
  const d = s.split('').map(Number);
  if (s.length === 10) {
    const c = ((2*d[0]+4*d[1]+10*d[2]+3*d[3]+5*d[4]+9*d[5]+4*d[6]+6*d[7]+8*d[8]) % 11) % 10;
    return c === d[9];
  }
  const c1 = ((7*d[0]+2*d[1]+4*d[2]+10*d[3]+3*d[4]+5*d[5]+9*d[6]+4*d[7]+6*d[8]+8*d[9]) % 11) % 10;
  const c2 = ((3*d[0]+7*d[1]+2*d[2]+4*d[3]+10*d[4]+3*d[5]+5*d[6]+9*d[7]+4*d[8]+6*d[9]+8*d[10]) % 11) % 10;
  return c1 === d[10] && c2 === d[11];
}

// Generic API request helper for Kontur.Focus API v3
async function konturRequest(endpoint, queryParams = {}) {
  if (!KONTUR_API_KEY) {
    return { error: 'KONTUR_FOCUS_API_KEY не настроен', data: null };
  }
  
  try {
    const params = new URLSearchParams({ key: KONTUR_API_KEY });
    Object.entries(queryParams).forEach(([k, v]) => params.append(k, v));
    
    const url = `${KONTUR_BASE_URL}${endpoint}?${params.toString()}`;
    console.log(`GET ${url}`);
    
    const response = await axios.get(url, {
      headers: { 'Accept': 'application/json' },
      timeout: 15_000,
    });
    
    console.log(`Response status: ${response.status}`);
    return { error: null, data: response.data };
  } catch (err) {
    console.error(`Error for ${endpoint}:`, err.message);
    if (err.response) {
      const status = err.response.status;
      if (status === 403) {
        return { error: 'Доступно в полной версии', data: null, accessRestricted: true };
      } else if (status === 404) {
        // API v3 returns HTML page for unknown endpoints
        return { error: 'Данные не найдены', data: null };
      } else if (status === 402) {
        return { error: 'Требуется оплата', data: null, accessRestricted: true };
      }
      return { error: `Ошибка API (${status})`, data: null };
    }
    if (err.code === 'ECONNABORTED') {
      return { error: 'Таймаут запроса', data: null };
    }
    return { error: err.message || 'Ошибка запроса', data: null };
  }
}

async function fetchContragentData(inn) {
  const cacheKey = `kontur_${inn}`;
  const cached = cache.get(cacheKey);
  if (cached) return { data: cached, fromCache: true };

  // Kontur.Focus API v3: /req returns array of company results by INN/OGRN
  const reqRes = await konturRequest('/req', { inn });

  // The response is an array; find exact INN match
  let companyData = null;
  if (Array.isArray(reqRes.data) && reqRes.data.length > 0) {
    companyData = reqRes.data.find(item => item.inn === inn) || reqRes.data[0];
  }

  if (!companyData) {
    cache.set(cacheKey, { error: `Организация с ИНН ${inn} не найдена` });
    return { data: { error: `Организация с ИНН ${inn} не найдена` }, fromCache: false };
  }

  // Parse UL (юрлицо) or IP (ИП) data
  const entity = companyData.UL || companyData.IP || {};
  const legalName = entity.legalName || {};
  const addressData = entity.legalAddress?.parsedAddressRF || entity.legalAddress?.parsedAddressRFFias || {};
  const heads = entity.heads || [];
  const statusInfo = entity.status || {};
  const briefReport = companyData.briefReport?.summary || {};

  const result = {
    // Basic info from /req
    name: legalName.short || legalName.full || null,
    fullName: legalName.full || null,
    inn: companyData.inn,
    ogrn: companyData.ogrn,
    kpp: entity.kpp || null,
    okpo: entity.okpo || null,
    opf: entity.opf || null,
    registrationDate: entity.registrationDate || null,
    address: addressData.oneLineFormatOfAddress || null,
    head: heads.length > 0 ? heads[0].fio : null,
    headPosition: heads.length > 0 ? heads[0].position : null,
    status: statusInfo.statusString || null,
    dissolved: statusInfo.dissolved || false,
    branchesCount: (entity.branches && Array.isArray(entity.branches)) ? entity.branches.length : 0,
    phoneCount: companyData.contactPhones?.count || 0,
    emailCount: companyData.contactEmails?.count || 0,
    
    // Brief report risk indicators
    briefReport: {
      green: briefReport.greenStatements || false,
      yellow: briefReport.yellowStatements || false,
      red: briefReport.redStatements || false,
    },
    
    // Employees count not directly available in /req
    employeesCount: null,
    
    // Include actual branch list for frontend display
    branches: entity.branches || [],

    // Extended data (endpoints exist but return 404 with demo key)
    courtcases: { data: null, error: 'Недоступно в демо-версии', accessRestricted: true },
    executions: { data: null, error: 'Недоступно в демо-версии', accessRestricted: true },
    taxes: { data: null, error: 'Недоступно в демо-версии', accessRestricted: true },
    bankruptcy: { data: null, error: 'Недоступно в демо-версии', accessRestricted: true },
  };

  cache.set(cacheKey, result);
  return { data: result, fromCache: false };
}

app.post('/api/check', async (req, res) => {
  const { inn } = req.body;
  if (!inn) return res.status(400).json({ error: 'Требуется ИНН' });
  
  const cleaned = String(inn).replace(/\D/g, '');
  if (!validateINN(cleaned)) {
    return res.status(400).json({ error: `Неверный формат ИНН "${cleaned}". Допустимо 10 цифр (юрлицо) или 12 цифр (ИП).` });
  }
  
  try {
    const { data, fromCache } = await fetchContragentData(cleaned);
    
    if (data.error) {
      return res.status(404).json({ error: data.error });
    }
    
    return res.json({ inn: cleaned, fromCache, result: data });
  } catch (err) {
    if (!KONTUR_API_KEY) {
      return res.status(502).json({ error: 'KONTUR_FOCUS_API_KEY не настроен. Проверьте файл .env' });
    }
    return res.status(500).json({ error: err.message || 'Внутренняя ошибка сервера' });
  }
});

app.post('/api/check-batch', async (req, res) => {
  const { inns } = req.body;
  if (!Array.isArray(inns) || inns.length === 0) {
    return res.status(400).json({ error: 'Body должен содержать массив "inns"' });
  }
  if (inns.length > 20) {
    return res.status(400).json({ error: 'Максимум 20 ИНН за раз' });
  }
  
  const results = [];
  for (const rawInn of inns) {
    const cleaned = String(rawInn).replace(/\D/g, '');
    if (!validateINN(cleaned)) {
      results.push({ inn: rawInn, error: 'Неверный формат ИНН' });
      continue;
    }
    try {
      const { data, fromCache } = await fetchContragentData(cleaned);
      if (data.error) {
        results.push({ inn: cleaned, error: data.error });
      } else {
        results.push({ inn: cleaned, fromCache, result: data });
      }
    } catch (err) {
      results.push({ inn: cleaned, error: err.message || 'Ошибка запроса' });
    }
  }
  
  return res.json({ results });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    cacheKeys: cache.keys().length,
    apiKeyConfigured: !!KONTUR_API_KEY,
    apiProvider: 'Kontur.Focus'
  });
});

app.delete('/api/cache', (req, res) => {
  cache.flushAll();
  res.json({ message: 'Кэш очищен' });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`INN Checker running on port ${PORT}`);
  console.log(`API Provider: Kontur.Focus`);
  console.log(`API key configured: ${!!KONTUR_API_KEY}`);
});
