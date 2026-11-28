/* SAKU — data layer: localStorage persistence, safe migration, validation, CRUD, calculations.
 * Storage key and record shapes stay compatible with the original app:
 *   saku-pelajar-v1 = { transactions:[{id,type,title,amount,category,date,note?}], goals:[{id,name,target,saved}] }
 * The upgrade only ADDS optional fields (note, goalId, version). */
(function (g) {
  'use strict';
  const Saku = (g.Saku = g.Saku || {});
  const U = Saku.utils;
  const today = U.today;

  const KEY = 'saku-pelajar-v1';
  const BACKUP_KEY = 'saku-pelajar-v1-backup'; // untouched copy of the pre-upgrade data
  const VERSION = 3;

  let state = { version: VERSION, transactions: [], goals: [], budgets: { total: 0, categories: {} } };
  let loadInfo = { skipped: 0, migrated: false, corrupt: false };

  const lsGet = (k) => { try { return g.localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { g.localStorage.setItem(k, v); return true; } catch (e) { return false; } };

  function migrate(parsed) {
    const info = { skipped: 0 };
    const src = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    const used = new Set();
    const uid = (wanted) => {
      let id = Number.isFinite(Number(wanted)) && wanted !== null && wanted !== '' ? Number(wanted) : Date.now();
      while (used.has(id)) id += 1;
      used.add(id);
      return id;
    };

    const transactions = [];
    (Array.isArray(src.transactions) ? src.transactions : []).forEach((t) => {
      if (!t || typeof t !== 'object') { info.skipped++; return; }
      const amount = Math.round(Number(t.amount));
      if ((t.type !== 'income' && t.type !== 'expense') || !Number.isFinite(amount) || amount <= 0) { info.skipped++; return; }
      let date = typeof t.date === 'string' ? t.date.slice(0, 10) : '';
      if (!U.isValidDate(date)) date = U.today();
      transactions.push({
        ...t,
        id: uid(t.id),
        type: t.type,
        title: String(t.title == null ? '' : t.title).trim() || 'Tanpa judul',
        amount,
        category: String(t.category == null ? '' : t.category).trim() || 'Lainnya',
        date,
        note: typeof t.note === 'string' ? t.note : '',
      });
    });

    const goals = [];
    (Array.isArray(src.goals) ? src.goals : []).forEach((gl) => {
      if (!gl || typeof gl !== 'object') { info.skipped++; return; }
      const target = Math.round(Number(gl.target));
      let saved = Math.round(Number(gl.saved));
      if (!Number.isFinite(target) || target <= 0) { info.skipped++; return; }
      if (!Number.isFinite(saved) || saved < 0) saved = 0;
      goals.push({ ...gl, id: uid(gl.id), name: String(gl.name == null ? '' : gl.name).trim() || 'Target', target, saved, deadline: U.isValidDate(gl.deadline) ? gl.deadline : '' });
    });

    const cleanN = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 && n <= U.MAX_AMOUNT ? n : 0; };
    const b = src.budgets && typeof src.budgets === 'object' ? src.budgets : {};
    const budgets = { total: cleanN(b.total), categories: {} };
    Object.entries(b.categories && typeof b.categories === 'object' ? b.categories : {}).forEach(([k, v]) => { if (cleanN(v)) budgets.categories[k] = cleanN(v); });
    return { data: { ...src, version: VERSION, transactions, goals, budgets }, skipped: info.skipped };
  }

  function persist() {
    return lsSet(KEY, JSON.stringify(state));
  }

  function load() {
    const raw = lsGet(KEY);
    let parsed = null;
    let corrupt = false;
    if (raw) {
      try { parsed = JSON.parse(raw); } catch (e) { corrupt = true; }
    }
    // Always keep an untouched copy of whatever was there before the first upgraded write.
    if (raw && lsGet(BACKUP_KEY) === null) lsSet(BACKUP_KEY, raw);
    const { data, skipped } = migrate(parsed);
    const needsWrite = !raw || corrupt || !parsed || parsed.version !== VERSION || JSON.stringify(parsed) !== JSON.stringify(data);
    state = data;
    loadInfo = { skipped, migrated: !!raw && needsWrite, corrupt };
    if (needsWrite) persist();
    return loadInfo;
  }

  /** Run a mutation; roll back in-memory state if the write to storage fails. */
  function commit(mutator) {
    const snapshot = JSON.stringify(state);
    mutator();
    if (!persist()) {
      state = JSON.parse(snapshot);
      return false;
    }
    return true;
  }
  const STORAGE_ERR = { ok: false, errors: { _form: 'Gagal menyimpan data. Penyimpanan perangkat mungkin penuh.' } };

  function nextId() {
    const used = new Set([...state.transactions, ...state.goals].map((x) => x.id));
    let id = Date.now();
    while (used.has(id)) id += 1;
    return id;
  }

  /* ---------- validation ---------- */
  function validateTransaction(inp) {
    const errors = {};
    const type = inp.type === 'income' || inp.type === 'expense' ? inp.type : null;
    if (!type) errors.type = 'Pilih jenis transaksi.';
    const title = String(inp.title == null ? '' : inp.title).trim();
    if (!title) errors.title = 'Nama transaksi wajib diisi.';
    else if (title.length > 45) errors.title = 'Maksimal 45 karakter.';
    const amount = U.parseMoney(inp.amount);
    if (!Number.isFinite(amount)) errors.amount = 'Nominal tidak valid. Contoh: 15, 150, 1jt, 500k.';
    else if (amount <= 0) errors.amount = 'Nominal harus lebih dari 0.';
    const category = String(inp.category == null ? '' : inp.category).trim();
    if (!category) errors.category = 'Pilih kategori.';
    else if (category.length > 40) errors.category = 'Kategori terlalu panjang.';
    if (!U.isValidDate(inp.date)) errors.date = 'Tanggal tidak valid.';
    const note = String(inp.note == null ? '' : inp.note).trim();
    if (note.length > 120) errors.note = 'Maksimal 120 karakter.';
    return { ok: Object.keys(errors).length === 0, errors, value: { type, title, amount, category, date: inp.date, note } };
  }

  function validateGoal(inp) {
    const errors = {};
    const name = String(inp.name == null ? '' : inp.name).trim();
    if (!name) errors.name = 'Nama target wajib diisi.';
    else if (name.length > 40) errors.name = 'Maksimal 40 karakter.';
    const target = U.parseMoney(inp.target);
    if (!Number.isFinite(target)) errors.target = 'Nominal tidak valid. Contoh: 150, 1jt, 500k.';
    else if (target <= 0) errors.target = 'Target harus lebih dari 0.';
    const saved = U.parseMoney(inp.saved === '' || inp.saved == null ? '0' : inp.saved);
    if (!Number.isFinite(saved)) errors.saved = 'Nominal tidak valid. Contoh: 0, 15, 1jt.';
    const deadline = String(inp.deadline == null ? '' : inp.deadline).trim();
    if (deadline && !U.isValidDate(deadline)) errors.deadline = 'Tanggal tidak valid.';
    return { ok: Object.keys(errors).length === 0, errors, value: { name, target, saved, deadline } };
  }

  /* ---------- transactions ---------- */
  const getTransaction = (id) => state.transactions.find((t) => t.id === id) || null;

  function addTransaction(inp) {
    const v = validateTransaction(inp);
    if (!v.ok) return v;
    let item;
    if (!commit(() => { item = { id: nextId(), ...v.value }; state.transactions.push(item); })) return STORAGE_ERR;
    return { ok: true, item };
  }
  function updateTransaction(id, inp) {
    const existing = getTransaction(id);
    if (!existing) return { ok: false, errors: { _form: 'Transaksi tidak ditemukan.' } };
    const v = validateTransaction(inp);
    if (!v.ok) return v;
    if (!commit(() => { Object.assign(getTransaction(id), v.value); })) return STORAGE_ERR; // same record, no duplicate
    return { ok: true, item: getTransaction(id) };
  }
  function deleteTransaction(id) {
    if (!getTransaction(id)) return { ok: false, errors: { _form: 'Transaksi tidak ditemukan.' } };
    if (!commit(() => { state.transactions = state.transactions.filter((t) => t.id !== id); })) return STORAGE_ERR;
    return { ok: true };
  }

  /* ---------- goals ---------- */
  const getGoal = (id) => state.goals.find((x) => x.id === id) || null;

  function addGoal(inp) {
    const v = validateGoal(inp);
    if (!v.ok) return v;
    let item;
    if (!commit(() => { item = { id: nextId(), ...v.value }; state.goals.push(item); })) return STORAGE_ERR;
    return { ok: true, item };
  }
  function updateGoal(id, inp) {
    if (!getGoal(id)) return { ok: false, errors: { _form: 'Target tidak ditemukan.' } };
    const v = validateGoal(inp);
    if (!v.ok) return v;
    if (!commit(() => { Object.assign(getGoal(id), v.value); })) return STORAGE_ERR;
    return { ok: true, item: getGoal(id) };
  }
  function deleteGoal(id) {
    if (!getGoal(id)) return { ok: false, errors: { _form: 'Target tidak ditemukan.' } };
    if (!commit(() => { state.goals = state.goals.filter((x) => x.id !== id); })) return STORAGE_ERR;
    return { ok: true };
  }
  /** Add money to a goal. If deduct=true, also records an expense (category "Tabungan") so the balance stays accurate. */
  function addToGoal(id, rawAmount, deduct, date) {
    const goal = getGoal(id);
    if (!goal) return { ok: false, errors: { _form: 'Target tidak ditemukan.' } };
    const amount = U.parseMoney(rawAmount);
    if (!Number.isFinite(amount)) return { ok: false, errors: { amount: 'Nominal tidak valid. Contoh: 15, 150, 1jt, 500k.' } };
    if (amount <= 0) return { ok: false, errors: { amount: 'Nominal harus lebih dari 0.' } };
    if (deduct && amount > balance()) {
      return { ok: false, errors: { amount: `Saldo tidak cukup (tersedia ${U.rupiah(Math.max(0, balance()))}). Hilangkan centang untuk menabung tanpa memotong saldo.` } };
    }
    const wasDone = goal.saved >= goal.target;
    if (!commit(() => {
      const gl = getGoal(id);
      gl.saved += amount;
      if (deduct) {
        state.transactions.push({
          id: nextId(), type: 'expense', title: `Tabungan: ${gl.name}`.slice(0, 45), amount,
          category: 'Tabungan', date: date && U.isValidDate(date) ? date : U.today(), note: '', goalId: gl.id,
        });
      }
    })) return STORAGE_ERR;
    return { ok: true, amount, completed: !wasDone && getGoal(id).saved >= getGoal(id).target };
  }

  /* ---------- calculations (always from real transaction data) ---------- */
  const sum = (list, type) => list.filter((t) => t.type === type).reduce((a, t) => a + t.amount, 0);
  const inMonth = (key) => state.transactions.filter((t) => t.date.startsWith(key));
  function balance() { return sum(state.transactions, 'income') - sum(state.transactions, 'expense'); }
  function totals() {
    const income = sum(state.transactions, 'income');
    const expense = sum(state.transactions, 'expense');
    return { income, expense, balance: income - expense };
  }
  function monthSummary(key) {
    const list = inMonth(key);
    const income = sum(list, 'income');
    const expense = sum(list, 'expense');
    return { income, expense, net: income - expense, count: list.length };
  }
  function monthlySeries(endKey, count) {
    const out = [];
    for (let i = count - 1; i >= 0; i--) {
      const key = U.addMonths(endKey, -i);
      out.push({ key, ...monthSummary(key) });
    }
    return out;
  }
  function expenseByCategory(key) {
    const map = new Map();
    inMonth(key).filter((t) => t.type === 'expense').forEach((t) => map.set(t.category, (map.get(t.category) || 0) + t.amount));
    const total = [...map.values()].reduce((a, b) => a + b, 0);
    return {
      total,
      items: [...map.entries()].map(([name, amount]) => ({ name, amount, pct: total ? (amount / total) * 100 : 0 })).sort((a, b) => b.amount - a.amount),
    };
  }
  const sortedTransactions = () => [...state.transactions].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);


  /* ---------- budgets ---------- */
  const BUDGET_EXCLUDE = 'Tabungan'; // money moved to a goal is not "spending"
  function validateBudgets(inp) {
    const errors = {};
    const one = (raw, key) => {
      const t = String(raw == null ? '' : raw).trim();
      if (!t) return 0;
      const n = U.parseMoney(t);
      if (!Number.isFinite(n)) { errors[key] = 'Nominal tidak valid.'; return 0; }
      return n;
    };
    const total = one(inp.total, 'total');
    const categories = {};
    Object.entries(inp.categories || {}).forEach(([name, raw]) => { const n = one(raw, 'cat:' + name); if (n > 0) categories[name] = n; });
    return { ok: Object.keys(errors).length === 0, errors, value: { total, categories } };
  }
  function setBudgets(inp) {
    const v = validateBudgets(inp);
    if (!v.ok) return v;
    if (!commit(() => { state.budgets = v.value; })) return STORAGE_ERR;
    return { ok: true };
  }
  const getBudgets = () => state.budgets;
  function budgetSpent(list) { return list.filter((t) => t.type === 'expense' && t.category !== BUDGET_EXCLUDE).reduce((a, t) => a + t.amount, 0); }
  function budgetStatus(key) {
    const list = inMonth(key);
    const spent = budgetSpent(list);
    const total = state.budgets.total;
    const cats = Object.entries(state.budgets.categories).map(([name, limit]) => {
      const s2 = list.filter((t) => t.type === 'expense' && t.category === name).reduce((a, t) => a + t.amount, 0);
      return { name, limit, spent: s2, pct: Math.round((s2 / limit) * 100) };
    }).sort((a, b) => b.pct - a.pct);
    return { total, spent, pct: total ? Math.round((spent / total) * 100) : 0, categories: cats, has: total > 0 || cats.length > 0 };
  }
  /** "Safe to spend today": remaining monthly budget (or month income if no budget) spread over the days left. */
  function dailyAllowance() {
    const key = U.currentMonth();
    const t = today();
    const [y, m, d] = t.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const daysLeft = daysInMonth - d + 1;
    const list = inMonth(key);
    const spent = budgetSpent(list);
    const income = sum(list, 'income');
    const base = state.budgets.total > 0 ? state.budgets.total : income;
    if (base <= 0) return null;
    const remaining = base - spent;
    const spentToday = budgetSpent(list.filter((x) => x.date === t));
    // what was available at the start of today, spread evenly, minus what is already spent today
    const perDay = Math.max(0, Math.floor((remaining + spentToday) / daysLeft));
    return { mode: state.budgets.total > 0 ? 'budget' : 'income', base, spent, remaining, daysLeft, perDay, spentToday, left: perDay - spentToday };
  }

  /* ---------- time series & insights ---------- */
  function dailySeries(key) {
    const [y, m] = key.split('-').map(Number);
    const n = new Date(y, m, 0).getDate();
    const out = new Array(n).fill(0);
    inMonth(key).filter((t) => t.type === 'expense' && t.category !== BUDGET_EXCLUDE).forEach((t) => { out[Number(t.date.slice(8, 10)) - 1] += t.amount; });
    return out;
  }
  function lastDays(n) {
    const [y, m, d] = today().split('-').map(Number);
    const map = new Map();
    state.transactions.filter((t) => t.type === 'expense' && t.category !== BUDGET_EXCLUDE).forEach((t) => map.set(t.date, (map.get(t.date) || 0) + t.amount));
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const dt = new Date(y, m - 1, d - i);
      const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      out.push({ date: k, value: map.get(k) || 0 });
    }
    return out;
  }
  function insights() {
    const key = U.currentMonth();
    const prev = U.addMonths(key, -1);
    const cur = monthSummary(key);
    const last = monthSummary(prev);
    const out = [];
    const cats = expenseByCategory(key);
    if (cats.items.length) {
      const top = cats.items[0];
      out.push({ tone: 'warn', icon: 'bolt', title: 'Paling boros', text: `${top.name} menyedot ${Math.round(top.pct)}% pengeluaranmu bulan ini (${U.rupiah(top.amount)}).`, cat: top.name });
    }
    if (last.expense > 0 && cur.expense > 0) {
      const diff = Math.round(((cur.expense - last.expense) / last.expense) * 100);
      out.push({ tone: diff > 0 ? 'bad' : 'good', icon: diff > 0 ? 'up' : 'down', title: 'Vs bulan lalu', text: diff === 0 ? 'Pengeluaranmu sama persis dengan bulan lalu.' : `Pengeluaran ${diff > 0 ? 'naik' : 'turun'} ${Math.abs(diff)}% dibanding ${U.monthLabel(prev)} (total bulan lalu ${U.rupiah(last.expense)}).` });
    }
    const day = Number(today().slice(8, 10));
    if (cur.expense > 0) out.push({ tone: 'info', icon: 'wallet', title: 'Rata-rata harian', text: `Kamu keluar sekitar ${U.rupiah(Math.round(cur.expense / day))} per hari bulan ini.` });
    if (cur.income > 0 && cur.expense >= 0 && cur.count > 1) {
      const rate = Math.round(((cur.income - cur.expense) / cur.income) * 100);
      out.push({ tone: rate >= 20 ? 'good' : rate >= 0 ? 'info' : 'bad', icon: 'piggy', title: 'Rasio menabung', text: rate >= 0 ? `${rate}% pemasukan bulan ini masih tersisa.${rate >= 20 ? ' Bagus, sisihkan ke target!' : ''}` : 'Pengeluaran sudah melebihi pemasukan bulan ini.' });
    }
    const big = inMonth(key).filter((t) => t.type === 'expense' && t.category !== BUDGET_EXCLUDE).sort((a, b) => b.amount - a.amount)[0];
    if (big && cats.items.length > 1) out.push({ tone: 'info', icon: 'target', title: 'Terbesar', text: `Pengeluaran tunggal terbesar: "${big.title}" ${U.rupiah(big.amount)} (${U.formatDate(big.date)}).` });
    return out;
  }
  /** Most-repeated recent entries, for one-tap re-adding. */
  function frequent(limit) {
    const [y, m, d] = today().split('-').map(Number);
    const c = new Date(y, m - 1, d - 90);
    const cutoff = `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, '0')}-${String(c.getDate()).padStart(2, '0')}`;
    const map = new Map();
    state.transactions.filter((t) => !t.goalId && t.date >= cutoff).forEach((t) => {
      const k = `${t.type}|${t.title.toLowerCase()}|${t.category}`;
      const e = map.get(k) || { type: t.type, title: t.title, category: t.category, amount: t.amount, count: 0, last: '' };
      e.count++;
      if (t.date >= e.last) { e.last = t.date; e.amount = t.amount; }
      map.set(k, e);
    });
    return [...map.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last)).slice(0, limit);
  }

  /* ---------- backup / restore ---------- */
  function exportJSON() {
    return JSON.stringify({ app: 'saku', exportedAt: new Date().toISOString(), ...state }, null, 1);
  }
  function inspectBackup(text) {
    let parsed;
    try { parsed = JSON.parse(text); } catch (e) { return { ok: false, error: 'Teks bukan JSON yang valid.' }; }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.transactions) || !Array.isArray(parsed.goals)) return { ok: false, error: 'Format cadangan SAKU tidak dikenali.' };
    const { data, skipped } = migrate(parsed);
    return { ok: true, data, skipped, transactions: data.transactions.length, goals: data.goals.length };
  }
  /** Replace all data with a backup. The current data is kept under a separate key first. */
  function importBackup(text) {
    const info = inspectBackup(text);
    if (!info.ok) return info;
    lsSet('saku-pelajar-v1-prerestore', JSON.stringify(state));
    const prev = state;
    state = info.data;
    if (!persist()) { state = prev; return { ok: false, error: 'Gagal menyimpan. Penyimpanan perangkat mungkin penuh.' }; }
    return { ok: true, transactions: info.transactions, goals: info.goals, skipped: info.skipped };
  }

  Saku.store = {
    KEY, BACKUP_KEY, load, migrate, validateTransaction, validateGoal,
    getTransactions: () => state.transactions, getGoals: () => state.goals, sortedTransactions,
    getTransaction, addTransaction, updateTransaction, deleteTransaction,
    getGoal, addGoal, updateGoal, deleteGoal, addToGoal,
    balance, totals, monthSummary, monthlySeries, expenseByCategory,
    validateBudgets, setBudgets, getBudgets, budgetStatus, dailyAllowance,
    dailySeries, lastDays, insights, frequent, exportJSON, inspectBackup, importBackup,
  };
})(typeof window !== 'undefined' ? window : globalThis);
