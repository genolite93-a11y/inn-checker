const API_BASE = window.location.origin;

let currentResults = [];

// DOM Elements
const innInput = document.getElementById('innInput');
const checkBtn = document.getElementById('checkBtn');
const batchInput = document.getElementById('batchInput');
const checkBatchBtn = document.getElementById('checkBatchBtn');
const loadingIndicator = document.getElementById('loadingIndicator');
const errorContainer = document.getElementById('errorContainer');
const resultsContainer = document.getElementById('resultsContainer');
const actionsBar = document.getElementById('actionsBar');
const exportCsvBtn = document.getElementById('exportCsvBtn');
const clearResultsBtn = document.getElementById('clearResultsBtn');
const reportEmailInput = document.getElementById('reportEmail');

// Event Listeners
checkBtn.addEventListener('click', handleSingleCheck);
innInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') handleSingleCheck();
});

checkBatchBtn.addEventListener('click', handleBatchCheck);
exportCsvBtn.addEventListener('click', exportToCSV);
clearResultsBtn.addEventListener('click', clearResults);

async function handleSingleCheck() {
  const inn = innInput.value.trim();
  if (!inn) return showError('Введите ИНН');
  
  hideError();
  showLoading(true);
  
  try {
    const response = await fetch(`${API_BASE}/api/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inn }),
    });
    
    const data = await response.json();
    
    if (!response.ok) {
      throw new Error(data.error || 'Ошибка при проверке');
    }
    
    currentResults = [data.result];
    renderResults(currentResults);
    
    // Automatically fetch and show the structured report
    fetchReportAndDisplay(data.result.inn, 0);
  } catch (err) {
    showError(err.message);
  } finally {
    showLoading(false);
  }
}

async function handleBatchCheck() {
  const text = batchInput.value.trim();
  if (!text) return showError('Введите ИНН для пакетной проверки');
  
  const inns = text
    .split(/[\n,]+/)
    .map(s => s.trim().replace(/\D/g, ''))
    .filter(s => s.length > 0);
  
  if (inns.length === 0) return showError('Не найдено валидных ИНН');
  if (inns.length > 20) return showError('Максимум 20 ИНН за раз');
  
  hideError();
  showLoading(true);
  
  try {
    const response = await fetch(`${API_BASE}/api/check-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inns }),
    });
    
    const data = await response.json();
    
    if (!response.ok) {
      throw new Error(data.error || 'Ошибка при пакетной проверке');
    }
    
    currentResults = data.results;
    renderResults(currentResults);
    
    // Automatically fetch and show reports for each result
    data.results.forEach((item, index) => {
      if (!item.error && item.result) {
        fetchReportAndDisplay(item.result.inn, index);
      }
    });
  } catch (err) {
    showError(err.message);
  } finally {
    showLoading(false);
  }
}

function renderResults(results) {
  resultsContainer.innerHTML = '';
  
  if (results.length === 0) {
    resultsContainer.innerHTML = '<p class="no-results">Нет результатов для отображения</p>';
    actionsBar.style.display = 'none';
    return;
  }
  
  results.forEach((item, index) => {
    const card = document.createElement('div');
    card.className = 'result-card';
    card.innerHTML = buildResultCardHTML(item, index);
    resultsContainer.appendChild(card);
  });
  
  actionsBar.style.display = 'flex';
}

function getStatusBadge(status, dissolved) {
  if (dissolved) return '<span class="badge badge-error">Ликвидировано</span>';
  if (status === 'Действующее') return '<span class="badge badge-success">Действующее</span>';
  if (status) return `<span class="badge badge-warning">${status}</span>`;
  return '';
}

function buildResultCardHTML(item, index) {
  if (item.error) {
    return `
      <div class="card-header">
        <h3>❌ ИНН: ${item.inn}</h3>
        <span class="badge badge-error">Ошибка</span>
      </div>
      <div class="card-body">
        <p class="error-text">${item.error}</p>
      </div>
    `;
  }
  
  const r = item.result || item;
  const fromCache = item.fromCache ? '<span class="badge badge-info">Из кэша</span>' : '';
  
  // Build sections (no duplicates — report section shows the 4 blocks)
  const briefReportHTML = buildBriefReportSection(r.briefReport);
  const branchesHTML = buildBranchesSection(r);
  
  return `
    <div class="card-header">
      <h3>${r.name || 'Наименование не найдено'}</h3>
      <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
        ${getStatusBadge(r.status, r.dissolved)}
        ${fromCache}
      </div>
    </div>
    
    <div class="card-body">
      <!-- Основная информация -->
      <section class="info-section">
        <h4>📋 Основная информация</h4>
        <div class="info-grid">
          <div class="info-item">
            <span class="info-label">ИНН:</span>
            <span class="info-value">${r.inn || '—'}</span>
          </div>
          <div class="info-item">
            <span class="info-label">ОГРН:</span>
            <span class="info-value">${r.ogrn || '—'}</span>
          </div>
          ${r.kpp ? `<div class="info-item">
            <span class="info-label">КПП:</span>
            <span class="info-value">${r.kpp}</span>
          </div>` : ''}
          ${r.okpo ? `<div class="info-item">
            <span class="info-label">ОКПО:</span>
            <span class="info-value">${r.okpo}</span>
          </div>` : ''}
          <div class="info-item">
            <span class="info-label">Дата регистрации:</span>
            <span class="info-value">${r.registrationDate ? formatDate(r.registrationDate) : '—'}</span>
          </div>
          <div class="info-item">
            <span class="info-label">ОПФ:</span>
            <span class="info-value">${r.opf || '—'}</span>
          </div>
          <div class="info-item full-width">
            <span class="info-label">Юридический адрес:</span>
            <span class="info-value">${r.address || '—'}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Руководитель:</span>
            <span class="info-value">${r.head || '—'}</span>
          </div>
          ${r.headPosition ? `<div class="info-item">
            <span class="info-label">Должность:</span>
            <span class="info-value">${r.headPosition}</span>
          </div>` : ''}
        </div>
      </section>
      
      ${briefReportHTML}
      
      ${branchesHTML}
    </div>
    
    <!-- Report section (auto-loaded: 4 blocks of structured data) -->
    <div class="report-section" id="report-section-${r.inn}-${index}">
      <div class="report-loader"><div class="spinner" style="width:24px;height:24px;margin:0 auto;"></div><p style="text-align:center;margin-top:0.5rem;">Формирование отчёта...</p></div>
    </div>
    
    <div class="card-footer">
      <button class="btn btn-sm btn-outline" onclick="exportSingleCSV(${index})">📥 Экспорт CSV</button>
    </div>
  `;
}

// --- Report functions ---

let reportCache = {};

async function fetchReportAndDisplay(inn, index) {
  const section = document.getElementById(`report-section-${inn}-${index}`);
  if (!section) return;
  
  if (reportCache[`${inn}-${index}`]) {
    section.innerHTML = reportCache[`${inn}-${index}`];
    return;
  }
  
  // Get email from the input field
  const email = reportEmailInput ? reportEmailInput.value.trim() : '';
  
  try {
    const res = await fetch(`${API_BASE}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inn, email }),
    });
    const data = await res.json();
    
    if (!res.ok) {
      section.innerHTML = `<div class="status-badge status-error">❌ ${data.error || 'Ошибка формирования отчёта'}</div>`;
      return;
    }
    
    const html = buildReportHTML(data.report, data.emailSent);
    reportCache[`${inn}-${index}`] = html;
    section.innerHTML = html;
  } catch (err) {
    section.innerHTML = `<div class="status-badge status-error">❌ ${err.message}</div>`;
  }
}

function buildReportHTML(report, emailSent) {
  const b = report.blocks;
  const hasRisks = report.hasRisks;
  
  let riskBadge;
  if (hasRisks) {
    if (emailSent) {
      riskBadge = '<div class="status-badge status-danger" style="margin-bottom:1rem;">⚠️ <strong>Обнаружены риски!</strong> Уведомление направлено юристу.</div>';
    } else {
      riskBadge = '<div class="status-badge status-danger" style="margin-bottom:1rem;">⚠️ <strong>Обнаружены риски!</strong> Настройте SMTP в .env для отправки уведомлений юристу.</div>';
    }
  } else {
    riskBadge = '<div class="status-badge status-success" style="margin-bottom:1rem;">✅ <strong>Риски не обнаружены.</strong></div>';
  }
  
  // Arbitration info line
  const arbitrationInfo = (b.courtCases.arbitrationCount || b.courtCases.generalCount)
    ? `<p style="color:var(--text-light);font-size:0.82rem;padding:0 0 0.5rem 0;">
        Из них: ${b.courtCases.generalCount || 0} — суды общей юрисдикции, 
        ${b.courtCases.arbitrationCount || 0} — арбитражные суды
       </p>`
    : '';
  
  // Block 1: Court cases
  const courtBlock = `
    <div class="report-block ${b.courtCases.count > 0 ? 'report-block-risk' : 'report-block-clean'}">
      <div class="report-block-header">
        <span class="report-block-icon">⚖️</span>
        <span class="report-block-title">Блок 1. Судебные дела (контрагент — ответчик)</span>
        <span class="report-block-value ${b.courtCases.count > 0 ? 'report-value-danger' : 'report-value-safe'}">${b.courtCases.formatted}</span>
      </div>
      ${arbitrationInfo}
      ${b.courtCases.count > 0 && b.courtCases.items ? `
        <div class="report-block-details">
          ${b.courtCases.items.map(c => `
            <div class="report-item">
              <div class="report-item-title">${c.number || '№ не указан'} ${c.courtType ? '<span style="font-weight:400;color:var(--text-light);font-size:0.8rem;">(' + c.courtType + ')</span>' : ''}</div>
              <div class="report-item-meta">
                ${c.startDate ? `<span>📅 ${formatDate(c.startDate)}</span>` : ''}
                ${c.claimAmount || c.sum ? `<span>💰 ${((c.claimAmount || c.sum || 0)).toLocaleString('ru-RU')} ₽</span>` : ''}
                ${c.category ? `<span>📂 ${c.category}</span>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      ` : '<p style="color:var(--text-light);font-size:0.875rem;padding:0.5rem 0;">Нет дел за последние 3 года</p>'}
    </div>
  `;
  
  // Block 2: Executions
  const execBlock = `
    <div class="report-block ${b.executions.count > 0 ? 'report-block-risk' : 'report-block-clean'}">
      <div class="report-block-header">
        <span class="report-block-icon">📋</span>
        <span class="report-block-title">Блок 2. Исполнительные производства</span>
        <span class="report-block-value ${b.executions.count > 0 ? 'report-value-danger' : 'report-value-safe'}">${b.executions.formatted}</span>
      </div>
      ${b.executions.count > 0 && b.executions.items ? `
        <div class="report-block-details">
          ${b.executions.items.slice(0, 5).map(p => {
            const sumStr = p.sum ? p.sum.toLocaleString('ru-RU') + ' ₽' : '—';
            return `
              <div class="report-item">
                <div class="report-item-meta">
                  ${p.number ? `<span>№ ${p.number}</span>` : ''}
                  <span>💰 ${sumStr}</span>
                  ${p.department ? `<span>${p.department}</span>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : ''}
    </div>
  `;
  
  // Block 3: Taxes
  const taxBlock = `
    <div class="report-block ${b.taxes.totalSum > 0 ? 'report-block-risk' : 'report-block-clean'}">
      <div class="report-block-header">
        <span class="report-block-icon">💰</span>
        <span class="report-block-title">Блок 3. Задолженность по налогам</span>
        <span class="report-block-value ${b.taxes.totalSum > 0 ? 'report-value-danger' : 'report-value-safe'}">${b.taxes.formatted}</span>
      </div>
      ${b.taxes.totalSum > 0 ? '<p style="color:var(--text-light);font-size:0.85rem;padding:0.5rem 0;">Обнаружена задолженность перед бюджетом</p>' : ''}
    </div>
  `;
  
  // Block 4: Bankruptcy
  const bankrBlock = `
    <div class="report-block ${b.bankruptcy.count > 0 || b.bankruptcy.hasProcedure ? 'report-block-risk' : 'report-block-clean'}">
      <div class="report-block-header">
        <span class="report-block-icon">📉</span>
        <span class="report-block-title">Блок 4. Банкротство</span>
        <span class="report-block-value ${b.bankruptcy.count > 0 || b.bankruptcy.hasProcedure ? 'report-value-danger' : 'report-value-safe'}">${b.bankruptcy.hasProcedure ? 'Проводится' : 'Не проводится'}</span>
      </div>
      <div class="report-block-details">
        <div class="report-item">
          <div class="report-item-title">Статус:</div>
          <div class="report-item-meta">
            <span>${b.bankruptcy.formatted}</span>
          </div>
        </div>
      </div>
    </div>
  `;
  
  return `
    <div class="report-container">
      <h4 style="margin-bottom:0.5rem;">📊 Структурированный отчёт по рискам</h4>
      <p style="color:var(--text-light);font-size:0.85rem;margin-bottom:1rem;">Контрагент: ${report.companyName} (ИНН: ${report.inn})</p>
      ${riskBadge}
      ${courtBlock}
      ${execBlock}
      ${taxBlock}
      ${bankrBlock}
      ${hasRisks && emailSent ? '<p style="color:var(--text-light);font-size:0.8rem;margin-top:0.75rem;">📧 Уведомление о рисках направлено на email юриста.</p>' : ''}
    </div>
  `;
}

function buildBriefReportSection(briefReport) {
  if (!briefReport) return '';
  
  const sections = [];
  const classes = ['brief-report-section'];
  
  if (briefReport.green) {
    classes.push('has-green');
    sections.push(`
      <div class="brief-marker-group">
        <h5 style="color:var(--success-dark);margin-bottom:0.5rem;font-size:0.9rem;">✅ Зелёные маркеры — положительные факторы</h5>
        <ul class="brief-marker-list">
          <li>✓ Организация сдаёт бухгалтерскую отчётность регулярно</li>
          <li>✓ Уставный капитал соответствует требованиям законодательства</li>
          <li>✓ Юридический адрес совпадает с фактическим местоположением</li>
          <li>✓ Руководитель не числится массовым в других организациях</li>
          <li>✓ Организация не имеет массовых регистраций по адресу</li>
          <li>✓ Отсутствуют решения о предстоящем исключении из ЕГРЮЛ</li>
        </ul>
      </div>
    `);
  }
  
  if (briefReport.yellow) {
    classes.push('has-yellow');
    sections.push(`
      <div class="brief-marker-group">
        <h5 style="color:var(--warning-dark);margin-bottom:0.5rem;font-size:0.9rem;">🟡 Жёлтые маркеры — факторы, требующие внимания</h5>
        <ul class="brief-marker-list">
          <li>⚠ Изменения в руководстве за последний год</li>
          <li>⚠ Изменения в уставном капитале или реорганизация</li>
          <li>⚠ Наличие недействительных записей в ЕГРЮЛ</li>
          <li>⚠ Смена юридического адреса в пределах одного региона</li>
          <li>⚠ Отсутствие сотрудников по данным отчётности</li>
          <li>⚠ Организация зарегистрирована менее 3 месяцев назад</li>
        </ul>
      </div>
    `);
  }
  
  if (briefReport.red) {
    classes.push('has-red');
    sections.push(`
      <div class="brief-marker-group">
        <h5 style="color:var(--danger-dark);margin-bottom:0.5rem;font-size:0.9rem;">🔴 Красные маркеры — критические риски</h5>
        <ul class="brief-marker-list">
          <li>✗ Организация находится в процессе ликвидации или реорганизации</li>
          <li>✗ Наличие решений о предстоящем исключении из ЕГРЮЛ</li>
          <li>✗ Руководитель или учредитель дисквалифицирован</li>
          <li>✗ Массовый руководитель или массовый учредитель (>50 компаний)</li>
          <li>✗ Адрес массовой регистрации (>50 компаний по одному адресу)</li>
          <li>✗ Недостоверные сведения в ЕГРЮЛ</li>
        </ul>
      </div>
    `);
  }
  
  if (sections.length === 0) return '';
  
  return `
    <section class="${classes.join(' ')}">
      <h4>📊 Краткий отчет по контрагенту</h4>
      ${sections.join('')}
    </section>
  `;
}

function buildBranchesSection(r) {
  if (!r.branchesCount || r.branchesCount === 0) return '';
  
  return `
    <section class="info-section">
      <h4>🏢 Филиалы (${r.branchesCount})</h4>
      <p style="color:var(--text-light);font-size:0.875rem;">Организация имеет ${r.branchesCount} филиал(а/ов)</p>
    </section>
  `;
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  try {
    const date = new Date(dateStr);
    return date.toLocaleDateString('ru-RU');
  } catch {
    return dateStr;
  }
}

function showLoading(show) {
  loadingIndicator.style.display = show ? 'flex' : 'none';
  checkBtn.disabled = show;
  checkBatchBtn.disabled = show;
}

function showError(message) {
  errorContainer.style.display = 'block';
  errorContainer.innerHTML = `
    <div class="error-content">
      <span class="error-icon">⚠️</span>
      <span>${message}</span>
      <button class="btn-close" onclick="hideError()">×</button>
    </div>
  `;
}

function hideError() {
  errorContainer.style.display = 'none';
}

function clearResults() {
  currentResults = [];
  resultsContainer.innerHTML = '';
  actionsBar.style.display = 'none';
  innInput.value = '';
  batchInput.value = '';
  if (reportEmailInput) reportEmailInput.value = '';
}

function exportSingleCSV(index) {
  if (!currentResults[index]) return;
  const item = currentResults[index];
  const csv = buildCSVRows([item]);
  downloadCSV(csv, `inn_check_${item.result?.inn || item.inn || index}.csv`);
}

function exportToCSV() {
  if (currentResults.length === 0) return;
  const csv = buildCSVRows(currentResults);
  downloadCSV(csv, 'inn_check_batch.csv');
}

function buildCSVRows(results) {
  const headers = [
    'ИНН',
    'Наименование',
    'ОГРН',
    'КПП',
    'Дата регистрации',
    'Юридический адрес',
    'Руководитель',
    'ОПФ',
    'Статус',
    'Филиалы',
    'Кол-во судебных дел',
    'Кол-во исполнительных производств',
    'Сумма исков ФССП',
    'Кол-во уведомлений о банкротстве',
    'Кол-во налоговых записей',
    'Источник'
  ];
  
  const rows = [headers.join(';')];
  
  results.forEach(item => {
    if (item.error) {
      rows.push([
        item.inn,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        item.error
      ].join(';'));
      return;
    }
    
    const r = item.result || item;
    
    rows.push([
      r.inn || '',
      r.name || '',
      r.ogrn || '',
      r.kpp || '',
      r.registrationDate ? formatDate(r.registrationDate) : '',
      r.address || '',
      r.head || '',
      r.opf || '',
      r.dissolved ? 'Ликвидировано' : (r.status || ''),
      r.branchesCount ? String(r.branchesCount) : '0',
      r.courtcases?.data?.length || '0',
      r.executions?.summary?.total || '0',
      r.executions?.summary?.totalSum ? String(r.executions.summary.totalSum) : '0',
      r.bankruptcy?.data?.length || '0',
      r.taxes?.data?.length || '0',
      item.fromCache ? 'Кэш' : 'OK'
    ].join(';'));
  });
  
  return '\ufeff' + rows.join('\n'); // BOM for Excel
}

function downloadCSV(csv, filename) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}
