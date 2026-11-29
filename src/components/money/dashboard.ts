// Renders the decrypted money report. Only UI chrome lives in this file; every number
// comes from the decrypted payload at runtime. Everything clickable drills into rows.

export type Tx = {
  d: string; t: string; a: number; usd?: number; acct: string;
  who: string; cat: string; b: string; memo?: string; slip: boolean;
};
export type Data = {
  lang: 'en' | 'th' | 'zh';
  // Summary pages carry monthly category totals instead of single payments: no list, no detail sheet.
  summary?: boolean;
  title: string; period: string; lede: string;
  fx: number;
  need: { value: number; label: string; parts: [string, number][] };
  buckets: Record<string, string>;
  spendBuckets: string[];
  tx: Tx[];
  investing: null | { title: string; rows: [string, string, string][] };
  notes: string[];
  ask: string;
  daily?: { title: string; unit: string; days: number; items: [string, number, string | null][]; total: number };
};

type Row = Tx & { i: number; m: string; s: string };
type Range = { from: string; to: string } | null;
type Kind = 'spend' | 'in' | 'all';
type Filters = { kind: Kind; bucket: string | null; range: Range; cat: string | null; acct: string | null; q: string };
type State = Filters & { sort: 'date' | 'amount'; shown: number; catsAll: boolean };

// Back in Bangkok from July; Jan–Jun was the US exchange semester.
const BACK_FROM = '2026-07';
const PAGE = 30;
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const BUCKET_COLOR: Record<string, string> = { everyday: COLORS[0], room: COLORS[1], us: COLORS[2], oneoff: COLORS[3] };
const HOME_COLOR = '#2b2a27';
const CTX_COLOR = '#9a9387';

const MONTHS = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  th: ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'],
  zh: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
};
const MONTHS_LONG = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  th: ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'],
  zh: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
};
const DAYS = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  th: ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'],
  zh: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
};

const STR = {
  en: {
    perMonth: 'THB a month', sum: (s: string, v: string) => `Adds up to ${s}, rounded to ${v}`, estimate: 'estimate, no bills yet',
    kEveryday: 'Everyday, per month', kEverydaySub: (r: string) => `Average ${r}, back in Bangkok`,
    kUs: 'Per month in the US', kUsSub: (r: string) => `Average ${r}, includes Berkeley rent`,
    kHome: 'From home, in total', kHomeSub: (m: string) => m,
    kNone: 'Months with nothing from home', kNoneVal: (a: number, b: number) => `${a} of ${b}`, kNoneSub: (d: string) => `Last transfer ${d}`,
    kTotal: 'Spent in total', kTotalSub: (r: string) => `${r}, all accounts`,
    chartTitle: 'Spending by month', chartHint: 'Tap a month or a colour to see the payments behind it.',
    chartOnly: (c: string) => `Only: ${c}`, ctxChart: (b: string) => `${b}, by month (not spending)`,
    catTitle: 'Where it went', listTitle: 'Transactions',
    spending: 'Spending', moneyIn: 'Money in', everything: 'Everything',
    newest: 'Newest', largest: 'Largest', allAccts: 'All accounts',
    search: 'Search payee, category or amount', clear: 'Clear', clearAll: 'Clear filters',
    rows: (n: number) => `${fmt(n)} ${n === 1 ? 'transaction' : 'transactions'}`,
    out: 'out', in: 'in', toList: 'See list',
    more: (n: number) => `Show ${fmt(n)} more`, all: (n: number) => `Show all ${fmt(n)}`,
    noMatch: 'Nothing matches these filters.',
    allCats: (n: number) => `All ${n} categories`, fewerCats: 'Fewer categories',
    ctxTitle: 'Not spending', ctxSub: 'Money that moved but was not spent. Shown so nothing is hidden; never added to spending.',
    ctxOut: 'Money out', ctxIn: 'Money in', count: (n: number) => `${n} ${n === 1 ? 'row' : 'rows'}`,
    usdNote: 'Already counted as US spending on Chase',
    investSee: (n: number) => `See the ${n} investing transfers`,
    notesTitle: 'Notes', foot: 'From real bank statements and saved slips · bigf.me',
    fCat: 'Category', fBucket: 'Group', fAcct: 'Account', fMonth: 'Month', fUsd: 'In dollars', fSource: 'Source', fMemo: 'Memo',
    slipYes: 'Payee read from a saved bank slip', slipNo: 'From the bank statement (no slip)',
    notSpend: 'Not counted as spending', atFx: (fx: number) => `at ${fx} THB per dollar`,
    samePayee: (n: number) => `All ${n} with this payee`, close: 'Close', prev: 'Previous', next: 'Next',
    filterBy: 'Show only this', removeFilter: (f: string) => `Remove filter: ${f}`,
    searchChip: (q: string) => `“${q}”`, of: (a: number, b: number) => `${a} of ${b}`,
    gfSent: 'Sent', gfBack: 'Got back', gfNet: 'Net',
    gfSub: 'Every payment to and from this person, across all groups (some are spending, some are not).',
    money: (v: string) => `฿${v}`, cur: '฿', unit: ' THB', suffix: '', total: 'Total', net: 'net',
    paidBack: (a: string, b: string) => ` · paid ${a}, got back ${b}`,
    pAll: 'All', pUs: (r: string) => `US semester ${r}`, pTh: (r: string) => `Thailand ${r}`, pAria: 'Period',
  },
  th: {
    perMonth: 'บาท ต่อเดือน', sum: (s: string, v: string) => `รวมได้ ${s} ปัดเป็น ${v}`, estimate: 'ประมาณการ ยังไม่มีบิล',
    kEveryday: 'ใช้จ่ายประจำวัน ต่อเดือน', kEverydaySub: (r: string) => `เฉลี่ย ${r} หลังกลับมากรุงเทพ`,
    kUs: 'ต่อเดือน ตอนอยู่อเมริกา', kUsSub: (r: string) => `เฉลี่ย ${r} รวมค่าห้องที่นั่น`,
    kHome: 'เงินจากที่บ้าน รวม', kHomeSub: (m: string) => m,
    kNone: 'เดือนที่ไม่ได้รับเงินจากบ้าน', kNoneVal: (a: number, b: number) => `${a} จาก ${b}`, kNoneSub: (d: string) => `ครั้งล่าสุด ${d}`,
    kTotal: 'ใช้ไปทั้งหมด', kTotalSub: (r: string) => `${r} ทุกบัญชี`,
    chartTitle: 'ใช้จ่ายแต่ละเดือน', chartHint: 'แตะเดือนหรือแถบสี เพื่อดูรายการจริงข้างใน',
    chartOnly: (c: string) => `เฉพาะ ${c}`, ctxChart: (b: string) => `${b} แต่ละเดือน (ไม่ใช่ค่าใช้จ่าย)`,
    catTitle: 'ใช้ไปกับอะไร', listTitle: 'รายการ',
    spending: 'ค่าใช้จ่าย', moneyIn: 'เงินเข้า', everything: 'ทั้งหมด',
    newest: 'ล่าสุด', largest: 'มากสุด', allAccts: 'ทุกบัญชี',
    search: 'ค้นหาร้าน คน หมวด หรือจำนวนเงิน', clear: 'ล้าง', clearAll: 'ล้างตัวกรอง',
    rows: (n: number) => `${fmt(n)} รายการ`,
    out: 'จ่าย', in: 'รับ', toList: 'ดูรายการ',
    more: (n: number) => `ดูเพิ่มอีก ${fmt(n)}`, all: (n: number) => `ดูทั้งหมด ${fmt(n)}`,
    noMatch: 'ไม่มีรายการที่ตรงกับตัวกรองนี้',
    allCats: (n: number) => `ดูทุกหมวด (${n})`, fewerCats: 'ย่อลง',
    ctxTitle: 'เงินที่ไม่นับเป็นค่าใช้จ่าย', ctxSub: 'เงินที่เข้าออกบัญชีแต่ไม่ได้ใช้จ่าย แสดงไว้ให้ครบ ไม่ได้รวมในยอดใช้จ่าย',
    ctxOut: 'เงินออก', ctxIn: 'เงินเข้า', count: (n: number) => `${n} รายการ`,
    usdNote: 'นับไปแล้วในค่าใช้จ่ายช่วงอเมริกา (Chase)',
    investSee: (n: number) => `ดูรายการลงทุน ${n} รายการ`,
    notesTitle: 'หมายเหตุ', foot: 'ข้อมูลจากรายการเดินบัญชีและสลิปจริง · bigf.me',
    fCat: 'หมวด', fBucket: 'กลุ่ม', fAcct: 'บัญชี', fMonth: 'เดือน', fUsd: 'ยอดดอลลาร์', fSource: 'ที่มา', fMemo: 'บันทึกในสลิป',
    slipYes: 'ชื่อผู้รับอ่านจากสลิปที่บันทึกไว้', slipNo: 'จากรายการเดินบัญชี (ไม่มีสลิป)',
    notSpend: 'ไม่นับเป็นค่าใช้จ่าย', atFx: (fx: number) => `คิดเรท ${fx} บาท/ดอลลาร์`,
    samePayee: (n: number) => `รายการกับผู้รับนี้ทั้งหมด (${n})`, close: 'ปิด', prev: 'ก่อนหน้า', next: 'ถัดไป',
    filterBy: 'ดูเฉพาะอันนี้', removeFilter: (f: string) => `เอาตัวกรองออก: ${f}`,
    searchChip: (q: string) => `“${q}”`, of: (a: number, b: number) => `${a} จาก ${b}`,
    gfSent: 'โอนไป', gfBack: 'ได้คืน', gfNet: 'สุทธิ',
    gfSub: 'ทุกรายการกับคนนี้ รวมทุกกลุ่ม',
    money: (v: string) => `${v} บาท`, cur: '', unit: ' บาท', suffix: ' บาท', total: 'รวม', net: 'หักออก',
    paidBack: (a: string, b: string) => ` · จ่าย ${a} เพื่อนคืน ${b}`,
    pAll: 'ทั้งหมด', pUs: (r: string) => `อเมริกา ${r}`, pTh: (r: string) => `ไทย ${r}`, pAria: 'ช่วงเวลา',
  },
  zh: {
    perMonth: '泰铢 / 月', sum: (s: string, v: string) => `合计 ${s}，约 ${v}`, estimate: '估算，还没有账单',
    kEveryday: '日常开销，每月', kEverydaySub: (r: string) => `回曼谷后 ${r} 平均`,
    kUs: '在美国时，每月', kUsSub: (r: string) => `${r} 平均，含美国房租`,
    kHome: '家里给的，合计', kHomeSub: (m: string) => m,
    kNone: '没有收到家里钱的月份', kNoneVal: (a: number, b: number) => `${a} / ${b} 个月`, kNoneSub: (d: string) => `最近一次 ${d}`,
    kTotal: '总共花了', kTotalSub: (r: string) => `${r}，所有账户`,
    chartTitle: '每月开销', chartHint: '点月份或颜色，看那一类花了多少。',
    chartOnly: (c: string) => `只看：${c}`, ctxChart: (b: string) => `${b}，每月（不算开销）`,
    catTitle: '花在哪里', listTitle: '明细',
    spending: '开销', moneyIn: '收入', everything: '全部',
    newest: '最新', largest: '最大', allAccts: '所有账户',
    search: '搜索', clear: '清除', clearAll: '清除筛选',
    rows: (n: number) => `${fmt(n)} 笔`,
    out: '支出', in: '收入', toList: '看分类',
    more: (n: number) => `再看 ${fmt(n)} 笔`, all: (n: number) => `看全部 ${fmt(n)} 笔`,
    noMatch: '没有符合的内容。',
    allCats: (n: number) => `看全部 ${n} 类`, fewerCats: '收起',
    ctxTitle: '不算开销的钱', ctxSub: '进出账户但不是花掉的钱。列出来是为了完整，没有算进开销。',
    ctxOut: '转出', ctxIn: '转入', count: (n: number) => `${n} 笔`,
    usdNote: '已经算在美国期间的开销里（Chase）',
    investSee: (n: number) => `看 ${n} 笔投资`,
    notesTitle: '说明', foot: '数据来自银行流水和转账单据 · bigf.me',
    fCat: '类别', fBucket: '分组', fAcct: '账户', fMonth: '月份', fUsd: '美元', fSource: '来源', fMemo: '备注',
    slipYes: '收款人来自保存的转账单据', slipNo: '来自银行流水（没有单据）',
    notSpend: '不算开销', atFx: (fx: number) => `按 1 美元 = ${fx} 泰铢`,
    samePayee: (n: number) => `这个收款人的全部 ${n} 笔`, close: '关闭', prev: '上一个', next: '下一个',
    filterBy: '只看这个', removeFilter: (f: string) => `去掉筛选：${f}`,
    searchChip: (q: string) => `“${q}”`, of: (a: number, b: number) => `${a} / ${b}`,
    gfSent: '转出', gfBack: '收回', gfNet: '净额',
    gfSub: '和这个人之间的全部转账。',
    money: (v: string) => `${v} 泰铢`, cur: '', unit: ' 泰铢', suffix: ' 泰铢', total: '合计', net: '已扣除',
    paidBack: (a: string, b: string) => ` · 付了 ${a}，朋友还了 ${b}`,
    pAll: '全部', pUs: (r: string) => `美国 ${r}`, pTh: (r: string) => `泰国 ${r}`, pAria: '时间段',
  },
};

const ACCT = {
  en: { KTB: 'Krungthai', MAKE: 'KBank MAKE', Chase: 'Chase (US)', TTB: 'ttb' } as Record<string, string>,
  th: { KTB: 'กรุงไทย', MAKE: 'KBank MAKE', Chase: 'Chase (อเมริกา)', TTB: 'ทีทีบี' } as Record<string, string>,
  zh: { KTB: '泰京银行', MAKE: '开泰 MAKE', Chase: 'Chase（美国）', TTB: 'TTB' } as Record<string, string>,
};

// ---------- formatting ----------
const MINUS = '−';
function fmt(n: number) { return Math.round(Math.abs(n)).toLocaleString('en-US'); }
function fmtExact(n: number) {
  const v = Math.abs(n);
  return Number.isInteger(Math.round(v * 100) / 100) && Math.abs(v - Math.round(v)) < 0.005
    ? Math.round(v).toLocaleString('en-US')
    : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
const signed = (n: number) => (n < 0 ? MINUS : n > 0 ? '+' : '') + fmt(n);
const usdFmt = (n: number) => '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------- tiny DOM helpers ----------
type Kid = Node | string | number | null | undefined | false | Kid[];
type Props = Record<string, unknown> | null;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, p?: Props, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (p) for (const k in p) {
    const v = p[k];
    if (v == null || v === false) continue;
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v as EventListener);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  append(n, kids);
  return n;
}
function append(n: Node, kids: Kid[]) {
  for (const c of kids) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(n, c);
    else n.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
}
const NS = 'http://www.w3.org/2000/svg';
function s(parent: Element, tag: string, a: Record<string, string | number | undefined>, text?: string) {
  const n = document.createElementNS(NS, tag);
  for (const k in a) if (a[k] != null) n.setAttribute(k, String(a[k]));
  if (text != null) n.textContent = text;
  parent.appendChild(n);
  return n;
}
const sw = (color: string, hollow = false) =>
  h('i', { class: hollow ? 'mv-sw is-hollow' : 'mv-sw', style: hollow ? `border-color:${color}` : `background:${color}`, 'aria-hidden': 'true' });

// ---------- mount ----------
export function mount(root: HTMLElement, tip: HTMLElement, D: Data) {
  const L = D.lang === 'th' || D.lang === 'zh' ? D.lang : 'en';
  const T = STR[L];
  const isTh = L === 'th';
  const isZh = L === 'zh';
  const summary = !!D.summary;
  const spendSet = new Set(D.spendBuckets);
  const bucketLabel = (b: string) => D.buckets[b] || b;
  const bucketColor = (b: string) => (b === 'home' ? HOME_COLOR : BUCKET_COLOR[b] || CTX_COLOR);
  const acctLabel = (a: string) => ACCT[L][a] || a;

  const TX: Row[] = D.tx.map((t, i) => ({
    ...t, i, m: t.d.slice(0, 7),
    s: [t.who, t.cat, t.memo || '', bucketLabel(t.b), t.acct, acctLabel(t.acct), String(Math.round(Math.abs(t.a))), fmt(t.a)].join(' ').toLowerCase(),
  }));
  // Spending is net: friend paybacks and refunds sit in spend buckets as positive rows.
  const isSpend = (r: Tx) => spendSet.has(r.b);

  const allMonths = (() => {
    const ms = TX.map((r) => r.m).sort();
    const out: string[] = [];
    let [y, m] = ms[0].split('-').map(Number);
    const [y2, m2] = ms[ms.length - 1].split('-').map(Number);
    while (y < y2 || (y === y2 && m <= m2)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
    return out;
  })();
  const mi = (m: string) => Number(m.slice(5, 7)) - 1;
  const mShort = (m: string) => MONTHS[L][mi(m)];
  const mLong = (m: string) => MONTHS_LONG[L][mi(m)];
  const rangeLabel = (r: { from: string; to: string }) => (r.from === r.to ? mLong(r.from) : `${mShort(r.from)}–${mShort(r.to)}`);
  const fullRange = { from: allMonths[0], to: allMonths[allMonths.length - 1] };
  const dayOf = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
  const dayLabel = (d: string) => `${DAYS[L][dayOf(d)]} ${Number(d.slice(8, 10))} ${mShort(d.slice(0, 7))}`;
  const dateLong = (d: string) => isZh
    ? `${d.slice(0, 4)}年${mLong(d.slice(0, 7))}${Number(d.slice(8, 10))}日`
    : `${Number(d.slice(8, 10))} ${mLong(d.slice(0, 7))} ${Number(d.slice(0, 4)) + (isTh ? 543 : 0)}`;
  const shortDate = (d: string) => (isZh ? `${mShort(d.slice(0, 7))}${Number(d.slice(8, 10))}日` : `${Number(d.slice(8, 10))} ${mShort(d.slice(0, 7))}`);
  const money = (n: number) => T.money(fmt(n));

  // Thai has no spaces between words; keep each phrase whole and only break at spaces.
  const say = (text: string) => {
    if (!isTh) return [text];
    const out: Kid[] = [];
    text.split(' ').forEach((w, i) => { if (i) out.push(' '); out.push(h('span', { class: 'mv-ph' }, w)); });
    return out;
  };

  // ---------- aggregates ----------
  const usMonths = allMonths.filter((m) => m < BACK_FROM);
  const backMonths = allMonths.filter((m) => m >= BACK_FROM);
  const usRange = usMonths.length ? { from: usMonths[0], to: usMonths[usMonths.length - 1] } : null;
  const backRange = backMonths.length ? { from: backMonths[0], to: backMonths[backMonths.length - 1] } : null;
  const sum = (rows: Row[]) => rows.reduce((a, r) => a + r.a, 0);
  const spendRows = TX.filter(isSpend);
  const everydayBack = backRange ? -sum(spendRows.filter((r) => r.b === 'everyday' && r.m >= backRange.from)) / backMonths.length : 0;
  const usAvg = usRange ? -sum(spendRows.filter((r) => r.m <= usRange.to)) / usMonths.length : 0;
  const homeRows = TX.filter((r) => r.b === 'home');
  const homeTotal = sum(homeRows);
  const homeByMonth = new Map<string, number>();
  homeRows.forEach((r) => homeByMonth.set(r.m, (homeByMonth.get(r.m) || 0) + r.a));
  const homeMonths = allMonths.filter((m) => (homeByMonth.get(m) || 0) > 0);
  const lastHome = homeRows.map((r) => r.d).sort().pop();
  const totalSpent = -sum(spendRows);

  // ---------- state ----------
  const S: State = { kind: 'spend', bucket: null, range: null, cat: null, acct: null, q: '', sort: 'date', shown: PAGE, catsAll: false };
  const blank: Filters = { kind: 'spend', bucket: null, range: null, cat: null, acct: null, q: '' };
  const sameRange = (a: Range, b: Range) => (!a && !b) || (!!a && !!b && a.from === b.from && a.to === b.to);
  const isPreset = (p: Partial<Filters>) => {
    const f = { ...blank, ...p };
    return f.kind === S.kind && f.bucket === S.bucket && sameRange(f.range, S.range) && f.cat === S.cat && f.acct === S.acct && f.q === S.q;
  };
  const hasFilters = () => !isPreset({});
  const inRange = (r: Row, rg: Range) => !rg || (r.m >= rg.from && r.m <= rg.to);
  const base = (r: Row) => (S.bucket ? r.b === S.bucket : S.kind === 'spend' ? isSpend(r) : S.kind === 'in' ? r.a > 0 : true);
  const qn = () => S.q.trim().toLowerCase();
  const filtered = (except?: 'cat') => {
    const q = qn();
    return TX.filter((r) => base(r) && inRange(r, S.range) && (except === 'cat' || !S.cat || r.cat === S.cat) && (!S.acct || r.acct === S.acct) && (!q || r.s.includes(q)));
  };

  const listeners: (() => void)[] = [];
  let pendingScroll: HTMLElement | null = null;
  function set(p: Partial<State>, scrollTo?: HTMLElement | null) {
    Object.assign(S, p);
    if (!('shown' in p)) S.shown = PAGE;
    update();
    if (scrollTo) { pendingScroll = scrollTo; requestAnimationFrame(() => { pendingScroll?.scrollIntoView({ behavior: 'smooth', block: 'start' }); pendingScroll = null; }); }
  }
  function preset(p: Partial<Filters>, scrollTo?: HTMLElement | null) {
    if (isPreset(p) && hasFilters()) { searchInput.value = ''; set({ ...blank }); return; }
    set({ ...blank, ...p }, scrollTo);
    searchInput.value = S.q;
  }
  function update() { listeners.forEach((f) => f()); }

  document.title = `${D.title} · ${D.period}`;
  root.replaceChildren();
  root.classList.add('is-ready');

  // ---------- header ----------
  root.append(
    h('header', { class: 'mv-head' },
      h('h1', { class: 'mv-title' }, say(D.title)),
      h('p', { class: 'mv-period' }, D.period),
      D.lede ? h('p', { class: 'mv-lede' }, D.lede) : null,
    ),
  );

  // ---------- hero: what a month costs now ----------
  const partFilter = (label: string): Partial<Filters> | null => {
    if (/everyday|ประจำวัน|日常/i.test(label)) return { bucket: 'everyday', range: backRange };
    if (/rent|room|ห้อง|房租/i.test(label)) return { bucket: 'room' };
    return null;
  };
  const partColor = (label: string) => {
    const f = partFilter(label);
    return f?.bucket ? bucketColor(f.bucket) : '#cfc8b9';
  };
  const partsSum = D.need.parts.reduce((a, [, v]) => a + v, 0);
  const partBtns: { el: HTMLElement; f: Partial<Filters> }[] = [];
  const heroBar = h('div', { class: 'mv-hero-bar', 'aria-hidden': 'true' },
    D.need.parts.map(([l, v]) => h('i', { style: `flex:${v} 1 0;background:${partColor(l)}` })));
  const heroParts = h('ul', { class: 'mv-parts' },
    D.need.parts.map(([l, v]) => {
      const f = partFilter(l);
      const inner = [
        h('span', { class: 'mv-part-l' }, sw(partColor(l)), h('span', null, l)),
        h('span', { class: 'mv-part-v mv-num' }, fmt(v)),
        f ? h('span', { class: 'mv-go', 'aria-hidden': 'true' }, '›') : h('span', { class: 'mv-go is-none', 'aria-hidden': 'true' }),
      ];
      if (!f) return h('li', null, h('div', { class: 'mv-part is-static', title: T.estimate }, inner));
      const b = h('button', { type: 'button', class: 'mv-part', 'aria-pressed': 'false', onclick: () => preset(f, jumpTo()) }, inner);
      partBtns.push({ el: b, f });
      return h('li', null, b);
    }));
  root.append(
    h('section', { class: 'mv-hero', 'aria-label': D.need.label },
      h('p', { class: 'mv-hero-label' }, say(D.need.label)),
      h('div', { class: 'mv-hero-grid' },
        h('p', { class: 'mv-hero-fig' },
          h('span', { class: 'mv-hero-value' }, fmt(D.need.value)),
          h('span', { class: 'mv-hero-unit' }, T.perMonth)),
        h('div', { class: 'mv-hero-side' },
          heroBar, heroParts,
          Math.round(partsSum) !== Math.round(D.need.value) ? h('p', { class: 'mv-hero-sum' }, T.sum(fmt(partsSum), fmt(D.need.value))) : null,
        ),
      ),
    ),
  );

  // ---------- per day: plain numbers, no prose ----------
  if (D.daily) {
    const dd = D.daily;
    root.append(h('section', { class: 'mv-daily', 'aria-label': dd.title },
      h('div', { class: 'mv-daily-head' },
        h('h2', { class: 'mv-h3' }, dd.title),
        h('p', { class: 'mv-daily-total mv-num' }, fmt(dd.total), h('span', null, ` ${dd.unit}`))),
      h('ul', { class: 'mv-daily-list' }, dd.items.map(([label, v, cat]) => h('li', null,
        h('button', { type: 'button', class: 'mv-daily-item', onclick: () => preset(cat ? { bucket: 'everyday', range: backRange, cat } : { bucket: 'everyday', range: backRange }, jumpTo()) },
          h('span', { class: 'mv-daily-v mv-num' }, fmt(v)),
          h('span', { class: 'mv-daily-l' }, label)))))));
  }

  // ---------- key numbers ----------
  type Key = { v: string; money: boolean; l: string; sub: string; f: Partial<Filters>; pressable: boolean };
  const keys: Key[] = [];
  if (backRange) keys.push({ v: fmt(everydayBack), money: true, l: T.kEveryday, sub: T.kEverydaySub(rangeLabel(backRange)), f: { bucket: 'everyday', range: backRange }, pressable: true });
  if (usRange) keys.push({ v: fmt(usAvg), money: true, l: T.kUs, sub: T.kUsSub(rangeLabel(usRange)), f: { range: usRange }, pressable: true });
  keys.push({ v: fmt(homeTotal), money: true, l: T.kHome, sub: T.kHomeSub(homeMonths.map(mShort).join(' · ')), f: { bucket: 'home' }, pressable: true });
  keys.push({ v: T.kNoneVal(allMonths.length - homeMonths.length, allMonths.length), money: false, l: T.kNone, sub: lastHome ? T.kNoneSub(shortDate(lastHome)) : '', f: { bucket: 'home' }, pressable: false });
  keys.push({ v: fmt(totalSpent), money: true, l: T.kTotal, sub: T.kTotalSub(rangeLabel(fullRange)), f: {}, pressable: false });
  const keyBtns: { el: HTMLElement; f: Partial<Filters> }[] = [];
  root.append(h('ul', { class: 'mv-keys' }, keys.map((k) => {
    const b = h('button', { type: 'button', class: 'mv-key', 'aria-pressed': 'false', onclick: () => preset(k.f, jumpTo()) },
      h('span', { class: 'mv-key-l' }, k.l),
      h('span', { class: 'mv-key-v' }, k.money && T.cur ? h('span', { class: 'mv-key-cur' }, T.cur) : null, k.v, k.money && T.suffix ? h('small', null, T.suffix) : null),
      h('span', { class: 'mv-key-sub' }, k.sub));
    if (k.pressable) keyBtns.push({ el: b, f: k.f });
    return h('li', null, b);
  })));

  // ---------- filter bar (the one place every filter shows) ----------
  const fbChips = h('div', { class: 'mv-fb-chips' });
  const fbSum = h('p', { class: 'mv-fb-sum', 'aria-live': 'polite' });
  const fbClear = h('button', { type: 'button', class: 'mv-fb-clear', onclick: () => { searchInput.value = ''; set({ ...blank }); } }, T.clearAll);
  // Where "see the rows" scrolls: the list on full pages, the categories on summary pages.
  const jumpTo = () => (summary ? catSec : listSec);
  const fbJump = h('button', { type: 'button', class: 'mv-fb-jump', onclick: () => jumpTo().scrollIntoView({ behavior: 'smooth', block: 'start' }) }, T.toList, h('span', { 'aria-hidden': 'true' }, ' ↓'));
  // Period switch: the US semester and back-in-Thailand months are different lives; let the reader split them.
  const periods: [string, Range][] = [[T.pAll, null]];
  if (usRange) periods.push([T.pUs(rangeLabel(usRange)), usRange]);
  if (backRange) periods.push([T.pTh(rangeLabel(backRange)), backRange]);
  const periodBtns = periods.map(([l, rg]) => {
    const b = h('button', { type: 'button', onclick: () => set({ range: rg }) }, l);
    listeners.push(() => b.setAttribute('aria-pressed', String(sameRange(S.range, rg))));
    return b;
  });
  const periodSeg = h('div', { class: 'mv-seg mv-period-seg', role: 'group', 'aria-label': T.pAria }, ...periodBtns);
  const fb = h('div', { class: 'mv-fb' }, h('div', { class: 'mv-fb-in' }, periodSeg, fbChips, h('div', { class: 'mv-fb-row' }, fbSum, h('div', { class: 'mv-fb-act' }, fbClear, fbJump))));
  root.append(fb);
  new ResizeObserver(() => root.style.setProperty('--fb-h', fb.offsetHeight + 'px')).observe(fb);

  const chip = (label: Kid, onRemove: (() => void) | null, color?: string, hollow = false) => {
    if (!onRemove) return h('span', { class: 'mv-chip is-static' }, color ? sw(color, hollow) : null, label);
    return h('button', { type: 'button', class: 'mv-chip', 'aria-label': T.removeFilter(typeof label === 'string' ? label : ''), onclick: onRemove },
      color ? sw(color, hollow) : null, h('span', null, label), h('span', { class: 'mv-chip-x', 'aria-hidden': 'true' }, '×'));
  };
  listeners.push(() => {
    const kids: Kid[] = [];
    if (S.bucket) kids.push(chip(bucketLabel(S.bucket), () => set({ bucket: null }), bucketColor(S.bucket), !spendSet.has(S.bucket) && S.bucket !== 'home'));
    else if (S.kind !== 'spend') kids.push(chip(S.kind === 'in' ? T.moneyIn : T.everything, () => set({ kind: 'spend' })));
    else kids.push(chip(T.spending, null));
    kids.push(S.range ? chip(rangeLabel(S.range), () => set({ range: null })) : chip(rangeLabel(fullRange), null));
    if (S.cat) kids.push(chip(S.cat, () => set({ cat: null })));
    if (S.acct) kids.push(chip(acctLabel(S.acct), () => set({ acct: null })));
    if (S.q.trim()) kids.push(chip(T.searchChip(S.q.trim()), () => { searchInput.value = ''; set({ q: '' }); }));
    fbChips.replaceChildren(...(kids as Node[]));
    const rows = filtered();
    const out = -rows.filter((r) => r.a < 0).reduce((a, r) => a + r.a, 0);
    const inn = rows.filter((r) => r.a > 0).reduce((a, r) => a + r.a, 0);
    const parts: Kid[] = summary ? [] : [h('b', null, T.rows(rows.length))];
    if (out) parts.push(h('span', null, `${parts.length ? ' · ' : ''}${T.out} `, h('b', { class: 'mv-num' }, money(out))));
    if (inn) parts.push(h('span', null, `${parts.length ? ' · ' : ''}${T.in} `, h('b', { class: 'mv-num' }, money(inn))));
    fbSum.replaceChildren(...(parts as Node[]));
    fbClear.hidden = !hasFilters();
    fb.classList.toggle('is-active', hasFilters());
    partBtns.forEach(({ el, f }) => el.setAttribute('aria-pressed', String(isPreset(f))));
    keyBtns.forEach(({ el, f }) => el.setAttribute('aria-pressed', String(isPreset(f))));
  });

  // ---------- explorer: chart + categories + list ----------
  const explorer = h('section', { class: 'mv-explorer' });
  root.append(explorer);

  // chart
  const chartTitle = h('h2', { class: 'mv-h2' }, say(T.chartTitle));
  const chartSub = h('p', { class: 'mv-sub' }, T.chartHint);
  const legend = h('div', { class: 'mv-legend', role: 'group', 'aria-label': T.fBucket });
  const chartWrap = h('div', { class: 'mv-chart' });
  explorer.append(h('div', { class: 'mv-chart-sec' }, chartTitle, chartSub, legend, chartWrap));

  type Series = { key: string; label: string; color: string };
  let chartKey = '';
  let chartSvg: SVGSVGElement | null = null;
  let lastW = 0;

  const chartModel = () => {
    const ctx = S.bucket && !spendSet.has(S.bucket) && S.bucket !== 'home' ? S.bucket : null;
    const q = qn();
    const keep = (r: Row) => (!S.cat || r.cat === S.cat) && (!S.acct || r.acct === S.acct) && (!q || r.s.includes(q));
    let series: Series[];
    const vals = new Map<string, number>();
    if (ctx) {
      series = [{ key: ctx, label: bucketLabel(ctx), color: CTX_COLOR }];
      TX.forEach((r) => { if (r.b === ctx && keep(r)) vals.set(r.m + '|' + ctx, (vals.get(r.m + '|' + ctx) || 0) + Math.abs(r.a)); });
    } else {
      TX.forEach((r) => { if (isSpend(r) && keep(r)) vals.set(r.m + '|' + r.b, (vals.get(r.m + '|' + r.b) || 0) - r.a); });
      series = D.spendBuckets.filter((b) => allMonths.some((m) => vals.get(m + '|' + b))).map((b) => ({ key: b, label: bucketLabel(b), color: bucketColor(b) }));
    }
    const showHome = !ctx && !S.cat && !S.acct && !q;
    return { ctx, series, vals, showHome };
  };

  let model = chartModel();

  function drawLegend() {
    const items: Kid[] = model.series.map((se) => h('button', {
      type: 'button', class: 'mv-leg', 'data-b': se.key, 'aria-pressed': String(S.bucket === se.key),
      onclick: () => set({ bucket: S.bucket === se.key ? null : se.key }),
    }, sw(se.color), h('span', null, se.label)));
    if (model.showHome) items.push(h('button', { type: 'button', class: 'mv-leg', 'data-b': 'home', 'aria-pressed': String(S.bucket === 'home'), onclick: () => set({ bucket: S.bucket === 'home' ? null : 'home' }) }, sw(HOME_COLOR), h('span', null, bucketLabel('home'))));
    legend.replaceChildren(...(items as Node[]));
    legend.classList.toggle('has-sel', !!S.bucket);
  }

  function niceScale(max: number) {
    if (max <= 0) return { top: 1, step: 1 };
    const raw = max / 3, p = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => v >= raw)!;
    return { top: Math.ceil(max / step) * step, step };
  }

  function drawChart() {
    const W = Math.floor(chartWrap.clientWidth);
    if (!W) return;
    lastW = W;
    const { series, vals, showHome } = model;
    const val = (m: string, k: string) => vals.get(m + '|' + k) || 0;
    const totals = allMonths.map((m) => series.reduce((a, se) => a + val(m, se.key), 0));
    const home = allMonths.map((m) => (showHome ? homeByMonth.get(m) || 0 : 0));
    const spendMax = Math.max(0, ...totals);
    // One axis. A home transfer far above the spending scale is drawn broken and labelled.
    const homeFit = Math.max(0, ...home.filter((v) => v <= spendMax * 1.3));
    const { top: max, step } = niceScale(Math.max(spendMax, homeFit, 1));
    const homeOn = home.some((v) => v > 0);
    const svg = document.createElementNS(NS, 'svg') as SVGSVGElement;
    svg.setAttribute('class', 'mvc');
    const horizontal = W < 620;
    const GAP = 2, R = 3;
    let H = 0;
    const ticks: number[] = [];
    for (let t = 0; t <= max + 0.001; t += step) ticks.push(t);
    const tickLabel = (t: number) => (t === 0 ? '0' : fmt(t));

    const segPath = (o: 'h' | 'v', x: number, y: number, w: number, hh: number, round: boolean) => {
      if (o === 'h') {
        const r = round ? Math.min(R, w, hh / 2) : 0;
        return `M${x},${y}H${x + w - r}${r ? `Q${x + w},${y} ${x + w},${y + r}` : ''}V${y + hh - r}${r ? `Q${x + w},${y + hh} ${x + w - r},${y + hh}` : ''}H${x}Z`;
      }
      const r = round ? Math.min(R, hh, w / 2) : 0; // vertical: x,y is the bottom-left, grows up
      return `M${x},${y}V${y - hh + r}${r ? `Q${x},${y - hh} ${x + r},${y - hh}` : ''}H${x + w - r}${r ? `Q${x + w},${y - hh} ${x + w},${y - hh + r}` : ''}V${y}Z`;
    };

    if (horizontal) {
      const labelW = isTh ? 46 : 38, padR = 70, top = 22;
      const rowH = homeOn ? 46 : 36, barH = 13, homeH = 5;
      const len = W - labelW - padR;
      const x = (v: number) => labelW + (Math.min(v, max) / max) * len;
      H = top + allMonths.length * rowH;
      const grid = s(svg, 'g', { class: 'mvc-grid', 'aria-hidden': 'true' });
      ticks.forEach((t, i) => {
        s(grid, 'line', { x1: x(t) + 0.5, x2: x(t) + 0.5, y1: top - 4, y2: H, class: t === 0 ? 'mvc-base' : '' });
        s(grid, 'text', { x: x(t), y: 11, 'text-anchor': i === 0 ? 'start' : 'middle', class: 'mvc-tick' }, tickLabel(t));
      });
      allMonths.forEach((m, i) => {
        const y0 = top + i * rowH;
        const cy = y0 + (homeOn ? 16 : rowH / 2);
        const g = s(svg, 'g', { class: 'mvc-col', 'data-m': m, tabindex: 0, role: 'button', 'aria-label': `${mLong(m)} ${fmt(totals[i])}${home[i] ? `, ${bucketLabel('home')} ${fmt(home[i])}` : ''}` });
        s(g, 'rect', { x: 0, y: y0, width: W, height: rowH, class: 'mvc-hit' });
        s(g, 'text', { x: 0, y: cy + 4.5, class: 'mvc-month' }, mShort(m));
        let cx = labelW;
        const segs = series.map((se) => ({ se, v: val(m, se.key) })).filter((o) => o.v > 0);
        segs.forEach((o, j) => {
          const last = j === segs.length - 1;
          const full = (o.v / max) * len;
          const w = Math.max(0, full - (last ? 0 : GAP));
          if (w >= 0.5) s(g, 'path', { d: segPath('h', cx, cy - barH / 2, w, barH, last), fill: o.se.color, class: 'mvc-seg', 'data-b': o.se.key });
          s(g, 'rect', { x: cx, y: y0, width: Math.max(full, 6), height: homeOn ? 24 : rowH, class: 'mvc-seghit', 'data-b': o.se.key });
          cx += full;
        });
        const zero = totals[i] <= 0;
        s(g, 'text', { x: zero ? labelW : cx + 6, y: cy + 4.5, class: zero ? 'mvc-total is-zero' : 'mvc-total' }, zero ? '0' : fmt(totals[i]));
        if (home[i] > 0) {
          const hy = cy + barH / 2 + 5;
          const w = x(home[i]) - labelW;
          const broken = home[i] > max;
          s(g, 'path', { d: segPath('h', labelW, hy, w, homeH, true), fill: HOME_COLOR, class: 'mvc-seg mvc-home', 'data-b': 'home' });
          if (broken) {
            const bx = labelW + w - 18;
            s(g, 'path', { d: `M${bx},${hy - 2}L${bx + 4},${hy - 2}L${bx + 1},${hy + homeH + 2}L${bx - 3},${hy + homeH + 2}Z`, class: 'mvc-break' });
          }
          s(g, 'text', { x: labelW + w + 6, y: hy + 5.5, class: 'mvc-homeval' }, '+' + fmt(home[i]));
          s(g, 'rect', { x: labelW, y: y0 + 24, width: Math.max(w + 70, 40), height: rowH - 24, class: 'mvc-seghit', 'data-b': 'home' });
        }
      });
    } else {
      const gutter = homeOn ? (isTh ? 92 : 76) : 64, Tp = 28, B = homeOn ? 58 : 34;
      H = homeOn ? 364 : 340;
      const plotH = H - Tp - B;
      const n = allMonths.length;
      const cw = (W - gutter) / n;
      const bw = Math.min(34, cw * 0.4);
      const hw = homeOn ? Math.min(10, cw * 0.12) : 0;
      const gap = homeOn ? 4 : 0;
      const y = (v: number) => Tp + plotH - (Math.min(v, max) / max) * plotH;
      const grid = s(svg, 'g', { class: 'mvc-grid', 'aria-hidden': 'true' });
      ticks.forEach((t) => {
        s(grid, 'line', { x1: gutter, x2: W, y1: Math.round(y(t)) + 0.5, y2: Math.round(y(t)) + 0.5, class: t === 0 ? 'mvc-base' : '' });
        s(grid, 'text', { x: gutter - 10, y: y(t) + 4, 'text-anchor': 'end', class: 'mvc-tick' }, tickLabel(t));
      });
      if (homeOn) {
        s(grid, 'rect', { x: 0, y: H - 18, width: 8, height: 8, rx: 2, fill: HOME_COLOR });
        s(grid, 'text', { x: 13, y: H - 10, class: 'mvc-homelab' }, bucketLabel('home'));
        s(grid, 'line', { x1: 0, x2: W, y1: H - 30.5, y2: H - 30.5, class: '' });
      }
      allMonths.forEach((m, i) => {
        const gx = gutter + cw * i;
        const groupW = bw + gap + hw;
        const bx = gx + (cw - groupW) / 2;
        const g = s(svg, 'g', { class: 'mvc-col', 'data-m': m, tabindex: 0, role: 'button', 'aria-label': `${mLong(m)} ${fmt(totals[i])}${home[i] ? `, ${bucketLabel('home')} ${fmt(home[i])}` : ''}` });
        s(g, 'rect', { x: gx + 1, y: 0, width: cw - 2, height: H, class: 'mvc-hit' });
        s(g, 'text', { x: gx + cw / 2, y: H - B + 22, 'text-anchor': 'middle', class: 'mvc-month' }, mShort(m));
        // From-home strip: one aligned value per month under the axis, so labels never collide.
        if (homeOn) s(g, 'text', { x: gx + cw / 2, y: H - 8, 'text-anchor': 'middle', class: home[i] ? 'mvc-homeval' : 'mvc-homeval is-zero' }, home[i] ? '+' + fmt(home[i]) : '–');
        let acc = 0;
        const segs = series.map((se) => ({ se, v: val(m, se.key) })).filter((o) => o.v > 0);
        segs.forEach((o, j) => {
          const last = j === segs.length - 1;
          const y0 = y(acc), y1 = y(acc + o.v);
          acc += o.v;
          const hh = Math.max(0, y0 - y1 - (last ? 0 : GAP));
          if (hh >= 0.5) s(g, 'path', { d: segPath('v', bx, y0, bw, hh, last), fill: o.se.color, class: 'mvc-seg', 'data-b': o.se.key });
          const top = Math.min(y1, y0 - 8);
          s(g, 'rect', { x: bx - 6, y: top, width: bw + 12, height: y0 - top, class: 'mvc-seghit', 'data-b': o.se.key });
        });
        const zero = totals[i] <= 0;
        const ty = y(totals[i]) - 9;
        s(g, 'text', { x: bx + bw / 2, y: ty, 'text-anchor': 'middle', class: zero ? 'mvc-total is-zero' : 'mvc-total' }, zero ? '0' : fmt(totals[i]));
        if (home[i] > 0) {
          const hx = bx + bw + gap;
          const yb = y(0), yt = y(home[i]);
          s(g, 'path', { d: segPath('v', hx, yb, hw, yb - yt, true), fill: HOME_COLOR, class: 'mvc-seg mvc-home', 'data-b': 'home' });
          if (home[i] > max) s(g, 'path', { d: `M${hx - 2},${yt + 22}L${hx + hw + 2},${yt + 16}L${hx + hw + 2},${yt + 20}L${hx - 2},${yt + 26}Z`, class: 'mvc-break' });
          s(g, 'rect', { x: hx - 4, y: yt, width: hw + 8, height: yb - yt, class: 'mvc-seghit', 'data-b': 'home' });
        }
      });
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));
    bindChart(svg);
    chartWrap.replaceChildren(svg);
    chartSvg = svg;
    highlight();
  }

  function highlight() {
    if (!chartSvg) return;
    chartSvg.classList.toggle('has-m', !!S.range);
    chartSvg.querySelectorAll<SVGGElement>('.mvc-col').forEach((g) => {
      const m = g.dataset.m!;
      const on = !S.range || (m >= S.range.from && m <= S.range.to);
      g.classList.toggle('is-on', !!S.range && on);
      g.classList.toggle('is-dim', !on);
    });
    const hasB = !!S.bucket && !model.ctx;
    chartSvg.querySelectorAll<SVGElement>('.mvc-seg').forEach((p) => p.classList.toggle('is-off', hasB && p.dataset.b !== S.bucket));
  }

  // tooltip (mouse only; touch taps filter directly and the filter bar shows the result)
  const hideTip = () => { tip.style.display = 'none'; };
  addEventListener('scroll', hideTip, { passive: true });
  function tipFor(m: string, hoverB?: string) {
    const rows: Kid[] = [h('div', { class: 'mv-tip-h' }, mLong(m))];
    let total = 0;
    model.series.forEach((se) => {
      const v = model.vals.get(m + '|' + se.key) || 0;
      if (!v) return;
      total += v;
      rows.push(h('div', { class: 'mv-tip-r' + (hoverB === se.key ? ' is-hover' : '') }, h('span', null, sw(se.color), se.label), h('b', null, fmt(v))));
    });
    if (model.series.length > 1 || !total) rows.push(h('div', { class: 'mv-tip-r is-sum' }, h('span', null, T.total), h('b', null, fmt(total))));
    const hv = model.showHome ? homeByMonth.get(m) || 0 : 0;
    if (hv) rows.push(h('div', { class: 'mv-tip-r is-home' + (hoverB === 'home' ? ' is-hover' : '') }, h('span', null, sw(HOME_COLOR), bucketLabel('home')), h('b', null, '+' + fmt(hv))));
    tip.replaceChildren(...(rows as Node[]));
  }
  function placeTip(x: number, y: number) {
    tip.style.display = 'block';
    const w = tip.offsetWidth, hh = tip.offsetHeight;
    let left = x + 16, top = y + 16;
    if (left + w > innerWidth - 8) left = x - w - 16;
    if (top + hh > innerHeight - 8) top = y - hh - 16;
    tip.style.transform = `translate(${Math.round(Math.max(8, left))}px, ${Math.round(Math.max(8, top))}px)`;
  }

  function monthClick(m: string, extend: boolean) {
    if (extend && S.range) {
      const from = m < S.range.from ? m : S.range.from;
      const to = m > S.range.to ? m : S.range.to;
      set({ range: { from, to } });
      return;
    }
    // A month tap means the whole month: drop a colour picked in the chart, keep other filters.
    const chartBucket = !!S.bucket && (spendSet.has(S.bucket) || S.bucket === 'home');
    const same = S.range && S.range.from === m && S.range.to === m && !chartBucket;
    set({ range: same ? null : { from: m, to: m }, bucket: chartBucket ? null : S.bucket });
  }
  function segClick(m: string, b: string) {
    const same = S.range && S.range.from === m && S.range.to === m && S.bucket === b;
    if (same) set({ bucket: null });
    else set({ range: { from: m, to: m }, bucket: b });
  }

  function bindChart(svg: SVGSVGElement) {
    svg.addEventListener('click', (e) => {
      const t = e.target as Element;
      const g = t.closest<SVGGElement>('.mvc-col');
      if (!g) return;
      const m = g.dataset.m!;
      const b = (t.closest('[data-b]') as SVGElement | null)?.dataset.b;
      hideTip();
      if (b && !model.ctx) segClick(m, b);
      else monthClick(m, (e as MouseEvent).shiftKey);
    });
    svg.addEventListener('keydown', (e) => {
      const g = (e.target as Element).closest<SVGGElement>('.mvc-col');
      if (!g) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); monthClick(g.dataset.m!, e.shiftKey); }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        const cols = [...svg.querySelectorAll<SVGGElement>('.mvc-col')];
        const k = cols.indexOf(g) + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1);
        cols[Math.max(0, Math.min(cols.length - 1, k))].focus();
      }
    });
    svg.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const t = e.target as Element;
      const g = t.closest<SVGGElement>('.mvc-col');
      if (!g) { hideTip(); return; }
      tipFor(g.dataset.m!, (t.closest('[data-b]') as SVGElement | null)?.dataset.b);
      placeTip(e.clientX, e.clientY);
    });
    svg.addEventListener('pointerleave', hideTip);
  }

  new ResizeObserver(() => { if (Math.floor(chartWrap.clientWidth) !== lastW) drawChart(); }).observe(chartWrap);
  listeners.push(() => {
    model = chartModel();
    const key = JSON.stringify([model.ctx, S.cat, S.acct, qn()]);
    chartTitle.replaceChildren(...(say(model.ctx ? T.ctxChart(bucketLabel(model.ctx)) : T.chartTitle) as Node[]));
    chartSub.textContent = S.cat || S.acct || qn() ? [S.cat ? T.chartOnly(S.cat) : '', S.acct ? T.chartOnly(acctLabel(S.acct)) : '', qn() ? T.chartOnly(T.searchChip(S.q.trim())) : ''].filter(Boolean).join(' · ') : T.chartHint;
    drawLegend();
    if (key !== chartKey) { chartKey = key; drawChart(); } else highlight();
  });

  // categories + list side by side on wide screens
  const grid = h('div', { class: summary ? 'mv-ex-grid is-summary' : 'mv-ex-grid' });
  explorer.append(grid);

  const catSec = h('div', { class: 'mv-cats-sec' });
  const catHead = h('h2', { class: 'mv-h3' }, T.catTitle);
  const catSub = h('p', { class: 'mv-sub' });
  const catList = h('ol', { class: 'mv-cats' });
  const catMore = h('button', { type: 'button', class: 'mv-textbtn', onclick: () => set({ catsAll: !S.catsAll, shown: S.shown }) });
  catSec.append(catHead, catSub, catList, catMore);
  grid.append(catSec);

  const selDesc = () => {
    const bits: string[] = [];
    bits.push(S.bucket ? bucketLabel(S.bucket) : S.kind === 'spend' ? T.spending : S.kind === 'in' ? T.moneyIn : T.everything);
    bits.push(rangeLabel(S.range || fullRange));
    if (S.acct) bits.push(acctLabel(S.acct));
    return bits.join(' · ');
  };

  listeners.push(() => {
    const rows = filtered('cat');
    const by = new Map<string, { v: number; n: number }>();
    let back = 0, backN = 0, backCat = '';
    const backBy = new Map<string, number>();
    const outCats = new Set(rows.filter((r) => r.a < 0).map((r) => r.cat));
    rows.forEach((r) => {
      if (r.a > 0 && spendSet.has(r.b)) {
        if (outCats.has(r.cat)) { backBy.set(r.cat, (backBy.get(r.cat) || 0) + r.a); return; }
        back += r.a; backN++; backCat = r.cat; return;
      }
      const o = by.get(r.cat) || { v: 0, n: 0 }; o.v += Math.abs(r.a); o.n++; by.set(r.cat, o);
    });
    // Net each category by the paybacks that followed its bills.
    backBy.forEach((b, c) => { const o = by.get(c); if (o) o.v = Math.max(0, o.v - b); });
    const list = [...by.entries()].sort((a, b) => b[1].v - a[1].v);
    const tot = list.reduce((a, [, o]) => a + o.v, 0) || 1;
    const maxV = list[0]?.[1].v || 1;
    const LIMIT = 8;
    const selIdx = S.cat ? list.findIndex(([c]) => c === S.cat) : -1;
    const shown = S.catsAll || list.length <= LIMIT + 1 ? list : list.slice(0, Math.max(LIMIT, selIdx + 1));
    catSub.textContent = selDesc();
    catList.classList.toggle('has-sel', !!S.cat);
    catList.replaceChildren(...shown.map(([c, o]) => h('li', null,
      h('button', { type: 'button', class: 'mv-cat', 'aria-pressed': String(S.cat === c), onclick: () => set({ cat: S.cat === c ? null : c }) },
        h('span', { class: 'mv-cat-top' },
          h('span', { class: 'mv-cat-name' }, c, summary ? null : h('span', { class: 'mv-cat-n' }, ` ${o.n}`),
            backBy.get(c) ? h('span', { class: 'mv-cat-back' }, T.paidBack(fmt(o.v + backBy.get(c)!), fmt(backBy.get(c)!))) : null),
          h('span', { class: 'mv-cat-v mv-num' }, fmt(o.v)),
          h('span', { class: 'mv-cat-p mv-num' }, `${Math.round((o.v / tot) * 100)}%`)),
        h('span', { class: 'mv-cat-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.max(0.6, (o.v / maxV) * 100)}%` }))))));
    if (back > 0) catList.append(h('li', null,
      h('button', { type: 'button', class: 'mv-cat is-back', 'aria-pressed': String(S.cat === backCat), onclick: () => set({ cat: S.cat === backCat ? null : backCat }) },
        h('span', { class: 'mv-cat-top' },
          h('span', { class: 'mv-cat-name' }, backCat, summary ? null : h('span', { class: 'mv-cat-n' }, ` ${backN}`)),
          h('span', { class: 'mv-cat-v mv-num' }, '−' + fmt(back)),
          h('span', { class: 'mv-cat-p mv-num' }, T.net)))));
    if (!list.length) catList.append(h('li', { class: 'mv-empty' }, T.noMatch));
    catMore.hidden = list.length <= LIMIT + 1;
    catMore.textContent = S.catsAll ? T.fewerCats : T.allCats(list.length);
  });

  // list
  const listSec = h('div', { class: 'mv-list-sec', id: 'mv-list' });
  const searchInput = h('input', { type: 'search', class: 'mv-search', placeholder: T.search, 'aria-label': T.search, enterkeyhint: 'search', autocomplete: 'off', spellcheck: 'false' });
  let qTimer = 0;
  searchInput.addEventListener('input', () => { clearTimeout(qTimer); qTimer = window.setTimeout(() => set({ q: searchInput.value }), 160); });
  searchInput.addEventListener('keydown', (e) => { if (e.key === 'Escape' && searchInput.value) { e.stopPropagation(); searchInput.value = ''; set({ q: '' }); } });
  const seg = (opts: [string, string][], get: () => string, put: (v: string) => void, label: string) => {
    const g = h('div', { class: 'mv-seg', role: 'group', 'aria-label': label });
    const btns = opts.map(([v, l]) => h('button', { type: 'button', 'data-v': v, onclick: () => put(v) }, l));
    g.append(...btns);
    listeners.push(() => btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === get()))));
    return g;
  };
  const acctN = new Map<string, number>();
  TX.forEach((r) => acctN.set(r.acct, (acctN.get(r.acct) || 0) + 1));
  const accts = [...acctN.keys()].sort((a, b) => acctN.get(b)! - acctN.get(a)!);
  const kindSeg = seg([['spend', T.spending], ['in', T.moneyIn], ['all', T.everything]], () => (S.bucket ? '' : S.kind), (v) => set({ kind: v as Kind, bucket: null }), T.spending);
  const sortSeg = seg([['date', T.newest], ['amount', T.largest]], () => S.sort, (v) => set({ sort: v as State['sort'] }), T.newest);
  const acctSeg = seg([['', T.allAccts], ...accts.map((a) => [a, a] as [string, string])], () => S.acct || '', (v) => set({ acct: v || null }), T.fAcct);
  const listBody = h('div', { class: 'mv-list' });
  const listMore = h('div', { class: 'mv-list-more' });
  listSec.append(
    h('div', { class: 'mv-list-head' }, h('h2', { class: 'mv-h3' }, T.listTitle), sortSeg),
    h('div', { class: 'mv-controls' }, searchInput, h('div', { class: 'mv-controls-row' }, kindSeg, acctSeg)),
    listBody, listMore,
  );
  if (!summary) grid.append(listSec);

  let current: Row[] = [];
  const rowEl = (r: Row, withDate: boolean) => {
    const spend = spendSet.has(r.b) || r.b === 'home';
    return h('button', { type: 'button', class: 'mv-row', 'data-i': r.i, onclick: () => openSheet(r.i) },
      h('span', { class: 'mv-row-main' },
        h('span', { class: 'mv-row-who' }, r.who),
        h('span', { class: 'mv-row-meta' },
          sw(bucketColor(r.b), !spend),
          h('span', { class: 'mv-row-cat' }, r.cat),
          h('span', { class: 'mv-row-dot', 'aria-hidden': 'true' }, '·'),
          h('span', null, r.acct),
          withDate ? [h('span', { class: 'mv-row-dot', 'aria-hidden': 'true' }, '·'), h('span', null, shortDate(r.d))] : r.t ? [h('span', { class: 'mv-row-dot', 'aria-hidden': 'true' }, '·'), h('span', { class: 'mv-row-time' }, r.t)] : null)),
      h('span', { class: 'mv-row-amt' },
        h('span', { class: 'mv-num' + (r.a > 0 ? ' is-in' : '') }, signed(r.a)),
        r.usd != null ? h('small', { class: 'mv-num' }, (r.usd < 0 ? MINUS : '') + usdFmt(r.usd)) : null));
  };

  listeners.push(() => {
    const rows = filtered();
    rows.sort(S.sort === 'date'
      ? (a, b) => (b.d + b.t).localeCompare(a.d + a.t) || b.i - a.i
      : (a, b) => Math.abs(b.a) - Math.abs(a.a) || (b.d + b.t).localeCompare(a.d + a.t));
    current = rows;
    const vis = rows.slice(0, S.shown);
    const kids: Kid[] = [];
    if (!rows.length) kids.push(h('div', { class: 'mv-empty' }, h('p', null, T.noMatch), h('button', { type: 'button', class: 'mv-textbtn', onclick: () => { searchInput.value = ''; set({ ...blank }); } }, T.clearAll)));
    if (S.sort === 'date') {
      const days = new Map<string, Row[]>();
      vis.forEach((r) => { if (!days.has(r.d)) days.set(r.d, []); days.get(r.d)!.push(r); });
      days.forEach((rs, d) => {
        const all = rows.filter((r) => r.d === d);
        const net = all.reduce((a, r) => a + r.a, 0);
        kids.push(h('div', { class: 'mv-day' },
          h('div', { class: 'mv-day-h' }, h('span', null, dayLabel(d)), h('span', { class: 'mv-num' }, signed(net))),
          rs.map((r) => rowEl(r, false))));
      });
    } else {
      kids.push(h('div', { class: 'mv-day' }, vis.map((r) => rowEl(r, true))));
    }
    listBody.replaceChildren(...(kids as Node[]));
    const left = rows.length - vis.length;
    listMore.replaceChildren(...(left > 0 ? [
      h('button', { type: 'button', class: 'mv-more', onclick: () => set({ shown: S.shown + 50 }) }, T.more(Math.min(50, left))),
      left > 50 ? h('button', { type: 'button', class: 'mv-textbtn', onclick: () => set({ shown: rows.length }) }, T.all(rows.length)) : null,
      h('span', { class: 'mv-list-count' }, T.of(vis.length, rows.length)),
    ].filter(Boolean) as Node[] : []));
  });

  // ---------- not spending ----------
  const ctxBuckets = Object.keys(D.buckets).filter((b) => !spendSet.has(b));
  const ctxStats = ctxBuckets.map((b) => {
    const rs = TX.filter((r) => r.b === b);
    return { b, n: rs.length, out: -rs.filter((r) => r.a < 0).reduce((a, r) => a + r.a, 0), inn: rs.filter((r) => r.a > 0).reduce((a, r) => a + r.a, 0) };
  }).filter((o) => o.n);
  const ctxBtns: { el: HTMLElement; b: string }[] = [];
  const ctxItem = (o: (typeof ctxStats)[number], dir: 'out' | 'in') => {
    const v = dir === 'out' ? o.out : o.inn;
    const other = dir === 'out' ? o.inn : o.out;
    const el = h('button', { type: 'button', class: 'mv-ctx', 'aria-pressed': 'false', onclick: () => preset({ bucket: o.b }, jumpTo()) },
      h('span', { class: 'mv-ctx-l' }, sw(bucketColor(o.b), o.b !== 'home'), h('span', null, bucketLabel(o.b))),
      h('span', { class: 'mv-ctx-v mv-num' }, (dir === 'out' ? MINUS : '+') + fmt(v)),
      h('span', { class: 'mv-ctx-sub' }, [
        summary ? '' : T.count(o.n),
        other ? `${dir === 'out' ? T.in : T.out} ${fmt(other)}` : '',
        o.b === 'usd' ? T.usdNote : '',
      ].filter(Boolean).join(' · ')),
    );
    ctxBtns.push({ el, b: o.b });
    return h('li', null, el);
  };
  const outs = ctxStats.filter((o) => o.out >= o.inn).sort((a, b) => b.out - a.out);
  const ins = ctxStats.filter((o) => o.inn > o.out).sort((a, b) => (a.b === 'home' ? -1 : b.b === 'home' ? 1 : b.inn - a.inn));
  // People summary (full page only: rows whose payee is the girlfriend)
  function gfBlock() {
    const rs = TX.filter((r) => /irlfriend/.test(r.who));
    if (!rs.length) return null;
    const sent = -rs.filter((r) => r.a < 0).reduce((a, r) => a + r.a, 0);
    const back = rs.filter((r) => r.a > 0).reduce((a, r) => a + r.a, 0);
    // Title and search term come from the decrypted rows: the most common payee, minus "paid back".
    const names = new Map<string, number>();
    rs.forEach((r) => { const n = r.who.replace(/\s+paid back$/i, '').split(':')[0].trim(); names.set(n, (names.get(n) || 0) + 1); });
    const full = [...names.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const name = full.split('(')[0].trim();
    const f: Partial<Filters> = { q: name.toLowerCase(), kind: 'all' };
    const cell = (l: string, v: string, n: number) => h('span', { class: 'mv-gf-cell' }, h('span', { class: 'mv-gf-l' }, l, h('span', { class: 'mv-cat-n' }, ` ${n}`)), h('span', { class: 'mv-gf-v mv-num' }, v));
    const el = h('button', { type: 'button', class: 'mv-gf', 'aria-pressed': 'false', onclick: () => preset(f, jumpTo()) },
      h('span', { class: 'mv-gf-h' }, h('span', { class: 'mv-h4' }, full), h('span', { class: 'mv-go', 'aria-hidden': 'true' }, '›')),
      h('span', { class: 'mv-gf-row' },
        cell(T.gfSent, MINUS + fmt(sent), rs.filter((r) => r.a < 0).length),
        cell(T.gfBack, '+' + fmt(back), rs.filter((r) => r.a > 0).length),
        cell(T.gfNet, signed(back - sent), rs.length)),
      h('span', { class: 'mv-gf-sub' }, T.gfSub));
    listeners.push(() => el.setAttribute('aria-pressed', String(isPreset(f))));
    return el;
  }
  root.append(h('section', { class: 'mv-ctx-sec' },
    h('h2', { class: 'mv-h2' }, say(T.ctxTitle)),
    h('p', { class: 'mv-sub mv-sub-wide' }, T.ctxSub),
    gfBlock(),
    h('div', { class: 'mv-ctx-grid' },
      ins.length ? h('div', null, h('h3', { class: 'mv-h4' }, T.ctxIn), h('ul', { class: 'mv-ctx-list' }, ins.map((o) => ctxItem(o, 'in')))) : null,
      outs.length ? h('div', null, h('h3', { class: 'mv-h4' }, T.ctxOut), h('ul', { class: 'mv-ctx-list' }, outs.map((o) => ctxItem(o, 'out')))) : null,
    )));
  listeners.push(() => ctxBtns.forEach(({ el, b }) => el.setAttribute('aria-pressed', String(isPreset({ bucket: b })))));

  // ---------- investing (full page) ----------
  if (D.investing && D.investing.rows.length) {
    const nInv = TX.filter((r) => r.b === 'invest').length;
    root.append(h('section', { class: 'mv-inv-sec' },
      h('h2', { class: 'mv-h2' }, say(D.investing.title)),
      h('ul', { class: 'mv-inv' }, D.investing.rows.map(([k, d, v]) => h('li', null,
        h('span', { class: 'mv-inv-k' }, k),
        h('span', { class: 'mv-inv-v mv-num' }, v),
        h('span', { class: 'mv-inv-d' }, d)))),
      nInv ? h('button', { type: 'button', class: 'mv-textbtn', onclick: () => preset({ bucket: 'invest' }, jumpTo()) }, T.investSee(nInv), ' ›') : null,
    ));
  }

  // ---------- notes + ask ----------
  if (D.notes?.length) root.append(h('section', { class: 'mv-notes-sec' }, h('h2', { class: 'mv-h3' }, T.notesTitle), h('ul', { class: 'mv-notes' }, D.notes.map((n) => h('li', null, n)))));
  if (D.ask) root.append(h('p', { class: 'mv-ask' }, say(D.ask)));
  root.append(h('p', { class: 'mv-foot' }, T.foot));

  // ---------- detail sheet ----------
  const sheetBack = h('div', { class: 'mv-sheet-back', hidden: true });
  const sheet = h('div', { class: 'mv-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'mv-sheet-who', hidden: true });
  document.body.append(sheetBack, sheet);
  let openIdx = -1;
  let lastFocus: HTMLElement | null = null;
  const pos = () => current.findIndex((r) => r.i === openIdx);

  function openSheet(i: number) {
    if (sheet.hidden) lastFocus = document.activeElement as HTMLElement;
    openIdx = i;
    renderSheet();
    if (sheet.hidden) {
      sheet.hidden = false; sheetBack.hidden = false;
      document.documentElement.classList.add('mv-noscroll');
      requestAnimationFrame(() => { sheet.classList.add('is-open'); sheetBack.classList.add('is-open'); });
    }
    sheet.querySelector<HTMLElement>('.mv-sheet-close')?.focus({ preventScroll: true });
  }
  function closeSheet() {
    if (sheet.hidden) return;
    sheet.classList.remove('is-open'); sheetBack.classList.remove('is-open');
    document.documentElement.classList.remove('mv-noscroll');
    setTimeout(() => { sheet.hidden = true; sheetBack.hidden = true; sheet.style.transform = ''; }, 180);
    const back = listBody.querySelector<HTMLElement>(`[data-i="${openIdx}"]`) || lastFocus;
    back?.focus({ preventScroll: true });
    openIdx = -1;
  }
  function step(d: number) {
    const p = pos();
    if (p < 0) return;
    const n = current[p + d];
    if (!n) return;
    if (p + d >= S.shown) set({ shown: S.shown + 50 });
    openSheet(n.i);
  }
  const drill = (p: Partial<Filters>) => { closeSheet(); preset(p, jumpTo()); };

  function renderSheet() {
    const r = TX[openIdx];
    const p = pos();
    const spend = spendSet.has(r.b);
    const samePayee = r.who !== r.cat ? TX.filter((x) => x.who === r.who).length : 0;
    const field = (k: string, v: Kid, action?: () => void) => h('div', { class: 'mv-f' },
      h('dt', null, k),
      h('dd', null, action ? h('button', { type: 'button', class: 'mv-f-btn', onclick: action, title: T.filterBy }, v, h('span', { class: 'mv-go', 'aria-hidden': 'true' }, '›')) : v));
    sheet.replaceChildren();
    append(sheet, [
      h('div', { class: 'mv-sheet-grip', 'aria-hidden': 'true' }),
      h('div', { class: 'mv-sheet-top' },
        h('div', { class: 'mv-sheet-nav' },
          h('button', { type: 'button', class: 'mv-iconbtn', 'aria-label': T.prev, disabled: p <= 0, onclick: () => step(-1) }, '‹'),
          h('span', { class: 'mv-sheet-pos mv-num' }, p >= 0 ? T.of(p + 1, current.length) : ''),
          h('button', { type: 'button', class: 'mv-iconbtn', 'aria-label': T.next, disabled: p < 0 || p >= current.length - 1, onclick: () => step(1) }, '›')),
        h('button', { type: 'button', class: 'mv-iconbtn mv-sheet-close', 'aria-label': T.close, onclick: closeSheet }, '×')),
      h('p', { class: 'mv-sheet-date' }, dateLong(r.d), r.t ? ` · ${r.t}` : ''),
      h('p', { class: 'mv-sheet-amt' + (r.a > 0 ? ' is-in' : '') },
        h('span', { class: 'mv-num' }, (r.a < 0 ? MINUS : r.a > 0 ? '+' : '') + fmtExact(r.a)),
        h('span', { class: 'mv-sheet-unit' }, T.unit)),
      h('h2', { class: 'mv-sheet-who', id: 'mv-sheet-who' }, r.who),
      // Owner-only: hand the payment time to the "Find Slip" Shortcut, which opens the matching bank slip in Photos.
      L === 'en' && r.t && /^(KTB|MAKE|TTB)$/.test(r.acct)
        ? h('a', { class: 'mv-sliplink', href: `shortcuts://run-shortcut?name=${encodeURIComponent('Find Slip')}&input=text&text=${encodeURIComponent(`${r.d} ${r.t}`)}` }, 'Find slip in Photos ›')
        : null,
      h('dl', { class: 'mv-fields' },
        field(T.fCat, r.cat, () => drill({ cat: r.cat, kind: spend ? 'spend' : 'all' })),
        field(T.fBucket, [sw(bucketColor(r.b), !spend && r.b !== 'home'), bucketLabel(r.b), !spend ? h('span', { class: 'mv-f-note' }, ` · ${T.notSpend}`) : null], () => drill({ bucket: r.b })),
        field(T.fMonth, mLong(r.m), () => drill({ range: { from: r.m, to: r.m }, kind: spend ? 'spend' : 'all' })),
        field(T.fAcct, acctLabel(r.acct), () => drill({ acct: r.acct, kind: spend ? 'spend' : 'all' })),
        r.usd != null ? field(T.fUsd, [h('span', { class: 'mv-num' }, (r.usd < 0 ? MINUS : '') + usdFmt(r.usd)), h('span', { class: 'mv-f-note' }, ` · ${T.atFx(D.fx)}`)]) : null,
        field(T.fSource, r.slip ? h('span', { class: 'mv-slip' }, h('span', { class: 'mv-slip-mark', 'aria-hidden': 'true' }, '✓'), T.slipYes) : h('span', { class: 'mv-f-note' }, T.slipNo)),
        r.memo ? field(T.fMemo, r.memo) : null,
      ),
      samePayee > 1 ? h('button', { type: 'button', class: 'mv-more mv-sheet-more', onclick: () => drill({ q: r.who, kind: 'all' }) }, T.samePayee(samePayee)) : null,
    ]);
  }
  sheetBack.addEventListener('click', closeSheet);
  sheet.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    if (e.key === 'Tab') {
      const f = [...sheet.querySelectorAll<HTMLElement>('button:not([disabled])')];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!sheet.hidden) closeSheet(); else hideTip(); } });
  // drag the sheet down to close (phone)
  let dragY = -1;
  sheet.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const t = e.target as HTMLElement;
    if (t.closest('.mv-sheet-grip, .mv-sheet-top') && !t.closest('button')) { dragY = e.clientY; sheet.setPointerCapture(e.pointerId); }
  });
  sheet.addEventListener('pointermove', (e) => { if (dragY >= 0) sheet.style.transform = `translateY(${Math.max(0, e.clientY - dragY)}px)`; });
  const endDrag = (e: PointerEvent) => {
    if (dragY < 0) return;
    const dy = e.clientY - dragY;
    dragY = -1;
    if (dy > 90) closeSheet(); else sheet.style.transform = '';
  };
  sheet.addEventListener('pointerup', endDrag);
  sheet.addEventListener('pointercancel', endDrag);

  update();
}
