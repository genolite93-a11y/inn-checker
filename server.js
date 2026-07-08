require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const NodeCache = require('node-cache');
const nodemailer = require('nodemailer');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3001;
const KONTUR_API_KEY = process.env.KONTUR_FOCUS_API_KEY;
// Kontur.Focus API v3
// Base URL: https://focus-api.kontur.ru/api3/
// Auth: API key via query parameter ?key=...
const KONTUR_BASE_URL = process.env.KONTUR_API_URL || 'https://focus-api.kontur.ru/api3';

const cache = new NodeCache({ stdTTL: parseInt(process.env.CACHE_TTL) || 3600 });

// Email configuration
const EMAIL_HOST = process.env.SMTP_HOST || '';
const EMAIL_PORT = parseInt(process.env.SMTP_PORT) || 587;
const EMAIL_USER = process.env.SMTP_USER || '';
const EMAIL_PASS = process.env.SMTP_PASS || '';
const EMAIL_FROM = process.env.EMAIL_FROM || process.env.SMTP_USER || '';
const RISK_EMAIL_TO = process.env.RISK_EMAIL_TO || '';

// Nodemailer transporter (lazy init)
let transporter = null;
function getTransporter() {
  if (!transporter && EMAIL_HOST && EMAIL_USER && EMAIL_PASS) {
    transporter = nodemailer.createTransport({
      host: EMAIL_HOST,
      port: EMAIL_PORT,
      secure: EMAIL_PORT === 465,
      auth: { user: EMAIL_USER, pass: EMAIL_PASS },
    });
  }
  return transporter;
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json());
app.use(morgan('combined'));

// Disable caching for frontend assets during development
app.use('/assets', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

const RATE_LIMIT_MAX = parseInt(process.env.RATE_LIMIT_MAX) || 0;
if (RATE_LIMIT_MAX > 0) {
  const limiter = rateLimit({
    windowMs: 60_000,
    max: RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Слишком много запросов. Попробуйте через минуту.' },
  });
  app.use('/api/', limiter);
}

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

  // Kontur.Focus API v3: multiple endpoints run in parallel for speed
  const [reqRes, fsspRes, taxesRes, courtRes, arbitrationRes, bankruptcyRes] = await Promise.all([
    konturRequest('/req', { inn }),
    konturRequest('/fssp', { inn }),
    konturRequest('/taxes', { inn }),
    konturRequest('/generalCourtCases', { inn }),
    konturRequest('/arbitrationCases', { inn }),
    konturRequest('/companyBankruptcyIntentions', { inn }),
  ]);

  // Parse /req response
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

  // Parse /fssp executive proceedings
  let fsspData = [];
  if (Array.isArray(fsspRes.data)) {
    const match = fsspRes.data.find(item => item.inn === inn);
    fsspData = match?.fssp || [];
  }

  // Calculate FSSP summary
  const activeFsspCount = fsspData.filter(p => !p.returnedToClaimer && !p.cancelDate).length;
  const totalFsspSum = fsspData
    .filter(p => p.sum && !p.returnedToClaimer)
    .reduce((sum, p) => sum + p.sum, 0);

  // Parse /taxes response
  let taxesData = [];
  if (Array.isArray(taxesRes.data)) {
    const match = taxesRes.data.find(item => item.inn === inn);
    taxesData = match?.taxes || [];
  }

  // Parse /generalCourtCases response (general jurisdiction courts)
  let courtCasesData = [];
  if (Array.isArray(courtRes.data)) {
    const match = courtRes.data.find(item => item.inn === inn);
    courtCasesData = match?.courtCases || [];
  }

  // Also fetch arbitration court cases
  let arbitrationData = [];
  if (Array.isArray(arbitrationRes.data)) {
    const match = arbitrationRes.data.find(item => item.inn === inn);
    arbitrationData = match?.arbitrationCases || match?.courtCases || [];
  }

  // Parse /companyBankruptcyIntentions response
  let bankruptcyData = [];
  if (Array.isArray(bankruptcyRes.data)) {
    const match = bankruptcyRes.data.find(item => item.inn === inn);
    bankruptcyData = match?.intentionDetails || [];
  }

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

    // Executive proceedings (FSSP)
    executions: {
      data: fsspData,
      error: null,
      accessRestricted: false,
      summary: {
        total: fsspData.length,
        active: activeFsspCount,
        totalSum: totalFsspSum,
      },
    },

    // Tax debts (/api3/taxes)
    taxes: {
      data: taxesData,
      error: null,
      accessRestricted: false,
      summary: {
        total: taxesData.length,
      },
    },

    // Court cases from general jurisdiction courts
    courtcases: {
      data: courtCasesData,
      error: null,
      accessRestricted: false,
      summary: {
        total: courtCasesData.length,
      },
    },

    // Arbitration court cases
    arbitration: {
      data: arbitrationData,
      error: null,
      accessRestricted: false,
      summary: {
        total: arbitrationData.length,
      },
    },

    // Bankruptcy intentions (/api3/companyBankruptcyIntentions)
    bankruptcy: {
      data: bankruptcyData,
      error: null,
      accessRestricted: false,
      summary: {
        total: bankruptcyData.length,
      },
    },
  };

  cache.set(cacheKey, result);
  return { data: result, fromCache: false };
}

// --- Build structured 4-block risk report ---
function buildStructuredReport(data) {
  const threeYearsAgo = new Date();
  threeYearsAgo.setFullYear(threeYearsAgo.getFullYear() - 3);

  // Block 1: Court cases (counterparty as defendant, last 3 years)
  // Includes both general jurisdiction courts and arbitration courts
  function filterDefendantCases(cases) {
    if (!Array.isArray(cases)) return [];
    return cases.filter(c => {
      const startDate = c.startDate ? new Date(c.startDate) : null;
      const dateInRange = !startDate || startDate >= threeYearsAgo;
      // Check if counterparty is defendant by participant role
      const isDefendant = c.participants
        ? c.participants.some(p => {
            const role = (p.role || '').toLowerCase();
            return role.includes('ответчик') || role === 'defendant' || role.includes('должник');
          })
        : false;
      return dateInRange && isDefendant;
    });
  }

  let courtCases = filterDefendantCases(data.courtcases?.data);
  let arbitrationCases = filterDefendantCases(data.arbitration?.data);

  // Merge both lists for combined count, but mark arbitration ones
  const allCourtCases = [
    ...courtCases.map(c => ({ ...c, courtType: 'Общей юрисдикции' })),
    ...arbitrationCases.map(c => ({ ...c, courtType: 'Арбитражный' })),
  ];
  const totalCourtSum = allCourtCases.reduce((sum, c) => sum + (c.claimAmount || c.sum || c.amount || 0), 0);

  // Block 2: Active FSSP executions
  const executions = data.executions || {};
  const activeExecCount = executions.summary ? executions.summary.active || 0 : 0;
  const activeExecSum = executions.summary ? executions.summary.totalSum || 0 : 0;

  // Block 3: Tax debt total
  const taxes = data.taxes || {};
  const totalTaxSum = Array.isArray(taxes.data)
    ? taxes.data.reduce((sum, t) => sum + (t.sum || t.amount || 0), 0)
    : 0;

  // Block 4: Bankruptcy
  const bankruptcy = data.bankruptcy || {};
  const bankruptcyItems = Array.isArray(bankruptcy.data) ? bankruptcy.data : [];
  const bankruptcyCount = bankruptcyItems.length;

  // Detect active bankruptcy procedure status
  let hasProcedure = false;
  let procedureStage = null;
  let procedureDate = null;
  for (const b of bankruptcyItems) {
    if (b.debtorInfo) {
      hasProcedure = true;
      procedureStage = b.stage || b.litigation || 'Возбуждена';
      procedureDate = b.publishDate || b.date || null;
      break;
    }
  }

  const allCount = allCourtCases.length;
  const hasRisks =
    allCount > 0 ||
    activeExecCount > 0 ||
    totalTaxSum > 0 ||
    bankruptcyCount > 0 ||
    hasProcedure;

  return {
    companyName: data.name || data.fullName || 'Неизвестно',
    inn: data.inn,
    hasRisks,
    blocks: {
      courtCases: {
        count: allCount,
        totalSum: totalCourtSum,
        formatted: allCount > 0
          ? `${allCount} дел, ${totalCourtSum.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`
          : `0 дел, 0,00 ₽`,
        items: allCourtCases.slice(0, 10),
        arbitrationCount: arbitrationCases.length,
        generalCount: courtCases.length,
      },
      executions: {
        count: activeExecCount,
        totalSum: activeExecSum,
        formatted: activeExecCount > 0
          ? `${activeExecCount} производств, ${activeExecSum.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`
          : `0 производств, 0,00 ₽`,
        items: Array.isArray(executions.data) ? executions.data.slice(0, 10) : [],
      },
      taxes: {
        totalSum: totalTaxSum,
        formatted: totalTaxSum > 0
          ? `${totalTaxSum.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`
          : `0,00 ₽`,
        items: Array.isArray(taxes.data) ? taxes.data.slice(0, 10) : [],
      },
      bankruptcy: {
        count: bankruptcyCount,
        hasProcedure,
        procedureStage,
        procedureDate,
        formatted: hasProcedure
          ? `Проводится процедура ${procedureStage}${procedureDate ? ' с ' + new Date(procedureDate).toLocaleDateString('ru-RU') : ''}. Подано ${bankruptcyCount} заявлени${bankruptcyCount === 1 ? 'е' : 'я'} о банкротстве.`
          : `Не проводится. Заявлений о банкротстве: ${bankruptcyCount}.`,
        items: bankruptcyItems.slice(0, 10),
      },
    },
  };
}

// --- Send risk email notification ---
async function sendRiskEmail(report, customEmail) {
  const tr = getTransporter();
  const recipients = [];
  if (customEmail) recipients.push(customEmail);
  if (RISK_EMAIL_TO) {
    RISK_EMAIL_TO.split(',').forEach(e => {
      const trimmed = e.trim();
      if (trimmed) recipients.push(trimmed);
    });
  }
  if (!tr || recipients.length === 0) {
    console.log(`Email not configured (SMTP: ${!!EMAIL_HOST}, recipients: ${recipients.length})`);
    return false;
  }

  const b = report.blocks;
  const riskParts = [];

  if (b.courtCases.count > 0) {
    riskParts.push(`Блок 1. Судебные дела (контрагент — ответчик)
Количество: ${b.courtCases.count}
Сумма требований: ${b.courtCases.formatted}`);
  }

  if (b.executions.count > 0) {
    riskParts.push(`Блок 2. Исполнительные производства
Количество: ${b.executions.count}
Сумма задолженности: ${b.executions.formatted}`);
  }

  if (b.taxes.totalSum > 0) {
    riskParts.push(`Блок 3. Задолженность по налогам
Сумма: ${b.taxes.formatted}`);
  }

  if (b.bankruptcy.count > 0 || b.bankruptcy.hasProcedure) {
    riskParts.push(`Блок 4. Банкротство
${b.bankruptcy.formatted}`);
  }

  const body = `Результаты проверки контрагента

Наименование: ${report.companyName}
ИНН: ${report.inn}

${riskParts.join('\n\n')}

--
Автоматическая проверка контрагентов
`;

  try {
    await tr.sendMail({
      from: EMAIL_FROM,
      to: recipients.join(', '),
      subject: `Проверка контрагента \u2013 ${report.companyName} (\u0418\u041D\u041D: ${report.inn})`,
      text: body,
    });
    console.log(`[EMAIL] Risk notification sent for ${report.inn} -> ${RISK_EMAIL_TO}`);
    return true;
  } catch (err) {
    console.error(`[EMAIL] Failed to send: ${err.message}`);
    return false;
  }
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

app.post('/api/report', async (req, res) => {
  const { inn, email } = req.body;
  if (!inn) return res.status(400).json({ error: 'Требуется ИНН' });

  const cleaned = String(inn).replace(/\D/g, '');
  if (!validateINN(cleaned)) {
    return res.status(400).json({ error: `Неверный формат ИНН "${cleaned}"` });
  }

  try {
    const { data, fromCache } = await fetchContragentData(cleaned);
    if (data.error) return res.status(404).json({ error: data.error });

    const report = buildStructuredReport(data);

    // Send email if risks are found (fire-and-forget)
    let emailSent = false;
    if (report.hasRisks) {
      emailSent = await sendRiskEmail(report, email);
    }

    return res.json({
      inn: cleaned,
      fromCache,
      report,
      emailSent,
    });
  } catch (err) {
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
