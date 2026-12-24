// ===== SUPABASE ERROR SUPPRESSOR =====
// Suppress Supabase BroadcastChannel errors
(function(){try{if(typeof BroadcastChannel==='undefined')return;const O=BroadcastChannel;function S(n){const b=new O(n);b.postMessage=function(m){try{O.prototype.postMessage.call(b,JSON.parse(JSON.stringify(m)));}catch(e){}};return b;}S.prototype=O.prototype;window.BroadcastChannel=S;}catch(e){}})();
(function(){const w=console.warn.bind(console);console.warn=function(...a){const s=a.join(' ');if(s.includes('BroadcastChannel')||s.includes('DataCloneError')||s.includes('postMessage'))return;w(...a);};const e=console.error.bind(console);console.error=function(...a){const s=a.join(' ');if(s.includes('DataCloneError')||s.includes('postMessage')&&s.includes('Headers'))return;e(...a);};})();

// ╔══════════════════════════════════════════════════════╗
// ║  SECTION A: CONSTANTS & CONFIGURATION               ║
// ╚══════════════════════════════════════════════════════╝
const SUPER_ADMIN_PW = null; // ย้ายไป Supabase แล้ว  //
const ADMIN_PW = 'teacher123';  // เหลือไว้ compatibility (ไม่ใช้แล้ว)

// ⚠️ Super Admin ตอนนี้ login ผ่าน Supabase Auth จริง (ไม่ใช่แค่รหัสผ่านอย่างเดียวแล้ว)
// ต้องสร้างบัญชีนี้ใน Supabase Dashboard → Authentication → Add user ด้วยอีเมลนี้
// แล้ว insert แถวใน teachers table ที่มี id ตรงกับ user นี้ และ is_super_admin = true
// (ดูรายละเอียดใน SQL setup script ของหน้า setup wizard)
const SUPER_ADMIN_EMAIL = 'ford1benten@gmail.com'; // ← แก้เป็นอีเมลจริงที่สร้างใน Supabase Auth

// ╔══════════════════════════════════════════════════════╗
// ║  SECTION B: SUPABASE + LOCAL STORAGE LAYER          ║
// ╚══════════════════════════════════════════════════════╝
// ============================================================
//  SUPABASE + LOCAL FALLBACK LAYER
// ============================================================
let SB = null;          // Supabase client
let USE_SUPABASE = false;
let realtimeChannel = null;
let CURRENT_TEACHER = null;  // { id, display_name } or null if superadmin

// LocalStorage helpers (fallback)
function lsGet(k){try{const v=localStorage.getItem(k);return v?JSON.parse(v):null;}catch(e){return null;}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}

// ป้องกัน XSS: แปลงอักขระอันตรายก่อนแสดงผลทุกครั้งที่ insert ข้อมูลที่มาจากผู้ใช้/import ลงใน HTML
function escapeHtml(str){
  if(str===null||str===undefined) return '';
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');
}

// ---- ค่า Supabase ที่ฝังไว้ในไฟล์ ----
const FIXED_SB_URL = 'https://yfglsapfxtredrypqjda.supabase.co';
const FIXED_SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlmZ2xzYXBmeHRyZWRyeXBxamRhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc4ODE1NDcsImV4cCI6MjA5MzQ1NzU0N30.OJaG2eZwznl17EtObNAKfqQ2h712UmMLZIWw9jJJNzo';

  // ---- ชำระเงิน ----
  async function savePaymentInfo(){
  const info = {
    bank: document.getElementById('pay-bank').value.trim(),
    account: document.getElementById('pay-account').value.trim(),
    name: document.getElementById('pay-name').value.trim(),
    amount: document.getElementById('pay-amount').value.trim()
  };
  await SB.from('settings').upsert({key:'payment_info',value:info},{onConflict:'key'});
  toast2('บันทึกข้อมูลการชำระเงินแล้ว ✅');
}

async function loadPaymentSettings(){
  if(!USE_SUPABASE||!SB) return;
  const {data} = await SB.from('settings').select('value').eq('key','payment_info').maybeSingle();
  if(data&&data.value){
    const p = data.value;
    if(p.bank) document.getElementById('pay-bank').value=p.bank;
    if(p.account) document.getElementById('pay-account').value=p.account;
    if(p.name) document.getElementById('pay-name').value=p.name;
    if(p.amount) document.getElementById('pay-amount').value=p.amount;
  }
}

// ╔══════════════════════════════════════════════════════╗
// ║  SECTION C: PLAN & SUBSCRIPTION MANAGEMENT          ║
// ╚══════════════════════════════════════════════════════╝
// ===== PLAN MANAGEMENT =====
let _cachedPlans = null;

async function loadPlansSettings() {
  if(!USE_SUPABASE||!SB) return;
  try {
    const {data} = await SB.from('settings').select('value').eq('key','plans').maybeSingle();
    _cachedPlans = (data&&data.value&&data.value.length) ? data.value : [
      {name:'รายเดือน', days:30, price:'199'},
      {name:'รายปี', days:365, price:'1,490'},
      {name:'2 ปี', days:730, price:'2,490'},
    ];
    renderPlansList();
    loadPricingToRegister();
  } catch(e) {}
}

function renderPlansList() {
  const el = document.getElementById('plans-list');
  if(!el || !_cachedPlans) return;
  if(!_cachedPlans.length) { el.innerHTML='<div style="font-size:13px;color:var(--text3);text-align:center;padding:8px;">ยังไม่มีแผน</div>'; return; }
  el.innerHTML = _cachedPlans.map((p,i) => `
    <div style="background:#fff;border-radius:12px;border:1.5px solid var(--border);padding:12px;margin-bottom:8px;">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
        <span style="font-size:14px;font-weight:700;color:var(--text);flex:1;">${p.name}</span>
        <span style="font-size:13px;font-weight:800;color:var(--green-dark);">฿${p.price}</span>
        <span style="font-size:12px;color:var(--text2);">${p.days} วัน</span>
        <button onclick="deletePlan(${i})" style="padding:4px 8px;font-size:11px;border-radius:6px;border:1.5px solid var(--red-light);background:var(--red-light);color:var(--red);cursor:pointer;font-family:Sarabun,sans-serif;">ลบ</button>
      </div>
      <div style="display:flex;gap:6px;">
        <input type="text" value="${p.name}" placeholder="ชื่อแผน"
          style="flex:2;font-size:12px;padding:6px 8px;border-radius:8px;border:1.5px solid var(--border);font-family:Sarabun,sans-serif;"
          onchange="_cachedPlans[${i}].name=this.value">
        <input type="number" value="${p.days}" placeholder="วัน" min="1"
          style="flex:1;font-size:12px;padding:6px 8px;border-radius:8px;border:1.5px solid var(--border);text-align:center;font-family:Sarabun,sans-serif;"
          onchange="_cachedPlans[${i}].days=parseInt(this.value)||30">
        <input type="text" value="${p.price}" placeholder="ราคา"
          style="flex:1;font-size:12px;padding:6px 8px;border-radius:8px;border:1.5px solid var(--border);text-align:center;font-family:Sarabun,sans-serif;"
          onchange="_cachedPlans[${i}].price=this.value">
        <button onclick="savePlans()" style="padding:6px 10px;font-size:12px;font-weight:700;border-radius:8px;border:none;background:linear-gradient(135deg,var(--blue),var(--blue-dark));color:#fff;cursor:pointer;white-space:nowrap;font-family:Sarabun,sans-serif;">&#x1F4BE; บันทึก</button>
      </div>
    </div>`).join('');
}

async function addPlan() {
  const name = document.getElementById('plan-name-input').value.trim();
  const days = parseInt(document.getElementById('plan-days-input').value);
  const price = document.getElementById('plan-price-input').value.trim();
  if(!name||!days||!price) { toast2('กรอกให้ครบ','warn'); return; }
  if(!_cachedPlans) _cachedPlans = [];
  _cachedPlans.push({name, days, price});
  await savePlans();
  document.getElementById('plan-name-input').value='';
  document.getElementById('plan-days-input').value='';
  document.getElementById('plan-price-input').value='';
}

async function deletePlan(idx) {
  if(!confirm('ลบแผนนี้?')) return;
  _cachedPlans.splice(idx,1);
  await savePlans();
}

async function savePlans() {
  await SB.from('settings').upsert({key:'plans',value:_cachedPlans},{onConflict:'key'});
  renderPlansList();
  loadPricingToRegister();
  toast2('บันทึกแผนแล้ว ✅');
}

async function loadPricingToRegister() {
  // โหลด pricing ไปแสดงในหน้าสมัคร
  const el = document.getElementById('plan-price-display');
  const el2 = document.getElementById('plan-period-display');
  if(!el) return;
  let plans = _cachedPlans;
  if(!plans) {
    try {
      const {data} = await SB.from('settings').select('value').eq('key','plans').maybeSingle();
      plans = (data&&data.value&&data.value.length) ? data.value : [{name:'รายปี',days:365,price:'1,490'}];
    } catch(e) { plans = [{name:'รายปี',days:365,price:'1,490'}]; }
  }
  if(plans.length) {
    const cheapest = plans.reduce((a,b) => parseInt(a.price.replace(/,/g,'')) < parseInt(b.price.replace(/,/g,'')) ? a : b);
    el.textContent = '฿'+cheapest.price;
    el2.textContent = cheapest.name + ' ('+cheapest.days+' วัน)';
    const featEl = document.getElementById('reg-features-list');
    if(featEl && plans.length > 1) {
      featEl.innerHTML = plans.map(p=>`<span style="display:inline-block;background:#fff;border:1.5px solid var(--border);border-radius:8px;padding:3px 10px;font-size:12px;font-weight:700;color:var(--text);margin:2px;">฿${p.price} / ${p.name}</span>`).join('');
    }
  }
}

// ---- ตรวจว่าเคย setup ไว้แล้วหรือยัง ----
function checkSetupOnLoad() {
  // ลอง restore saved config ก่อน, ใช้ FIXED ถ้าไม่มี
  const saved = lsGet('sb_config');
  const url = (saved && saved.url) || FIXED_SB_URL;
  const key = (saved && saved.key) || FIXED_SB_KEY;
  document.getElementById('sb-url').value = url;
  document.getElementById('sb-key').value = key;
  connectSupabase(true); // auto-connect silently
}

// Auto restore session หลัง page reload (ถ้าครูเคย login อยู่)
async function tryRestoreSession(){
  var ok=await _tryRestoreOnce();
  if(ok)return true;
  var has=false;try{has=!!localStorage.getItem('sb-session');}catch(e){}
  if(has&&!CURRENT_TEACHER){ // มี session ค้างอยู่แต่โหลดไม่สำเร็จ (เน็ต/ล็อกชั่วคราว) ลองอีกรอบก่อนส่งไปหน้า login
    await new Promise(function(r){setTimeout(r,600);});
    ok=await _tryRestoreOnce();
    if(!ok){await new Promise(function(r){setTimeout(r,1500);});ok=await _tryRestoreOnce();}
  }
  if(ok)return true;
  return await _tryRestoreStudent();
}
async function _tryRestoreStudent(){
  try{
    var s=JSON.parse(sessionStorage.getItem('tg_stu_sess')||'null');
    if(!s||!s.sid||!s.teacher||!s.teacher.id||Date.now()-(s.at||0)>30*864e5)return false;
    STU_SELECTED_TEACHER=s.teacher;
    return await loginStudent(s.sid,true);
  }catch(e){return false;}
}
async function _tryRestoreOnce(){
  if(!USE_SUPABASE||!SB) return false;
  try{
    let session = null;
    try {
      const {data, error} = await SB.auth.getSession();
      if(error || !data || !data.session) return false;
      session = data.session;
    } catch(lockErr) { return false; }
    const uid = session.user.id;
    const {data:teacher, error:tErr} = await SB.from('teachers').select('*').eq('id',uid).single();
    if(tErr || !teacher) { 
      // teacher table might not exist yet — don't sign out, just return false
      if(tErr && (tErr.code === '42P01' || (tErr.message||'').includes('does not exist'))) return false;
      await SB.auth.signOut(); 
      return false; 
    }
    // ===== Super Admin: เด้งเข้าหน้า Super Admin แทน ไม่เช็ค status='approved' =====
    if(teacher.is_super_admin) {
      CURRENT_TEACHER = null;
      showScreen('s-superadmin');
      loadSuperAdminPanel();
      if(typeof loadAnthropicKey === 'function') loadAnthropicKey();
      return true;
    }
    if(teacher.status !== 'approved') { await SB.auth.signOut(); return false; }
    CURRENT_TEACHER={id:uid,display_name:teacher.display_name,email:teacher.email,
      username:teacher.username||'',first_name:teacher.first_name||'',last_name:teacher.last_name||'',
      plan:teacher.plan||'free',plan_expires_at:teacher.plan_expires_at||null};
    await loadFromSupabase();
    await loadGlobalBypassIds(); // โหลด bypass IDs ก่อน render เพื่อให้ isPremium() ถูกต้องทันที
    setTimeout(()=>setupRealtime(),500);
    document.getElementById('teacher-topbar-name').textContent=teacher.display_name;if(teacher.avatar_url) updateTopbarAvatar(teacher.avatar_url);
    document.getElementById('teacher-topbar-email').textContent=teacher.email||'';
    // เช็คและแจ้งเตือนอายุการใช้งาน
await checkAndNotifyExpiry(teacher);
    showScreen('s-admin');
    populateScanSelects();
    await checkAndDowngradePremium();
    checkLockedDataOnLoad();
    applyTermTheme(DB.currentTerm||1);
    showTermSelectModal('teacher', (t) => { renderDashboard(); });
    await checkAndNotifyExpiry(teacher);
    return true;
  }catch(e){
    console.error('[tryRestoreSession]', e);
    return false; 
  }
}

async function connectSupabase(silent = false) {
  const url = document.getElementById('sb-url').value.trim();
  const key = document.getElementById('sb-key').value.trim();
  const errEl = document.getElementById('setup-err');
  const statusEl = document.getElementById('setup-status');
  const statusText = document.getElementById('setup-status-text');
  const btn = document.getElementById('setup-connect-btn');

  errEl.textContent = '';
  if(!url || !key) { errEl.textContent = 'กรุณากรอก URL และ Key ให้ครบ'; return; }
  if(!url.startsWith('https://')) { errEl.textContent = 'URL ต้องขึ้นต้นด้วย https://'; return; }

  statusEl.style.display = 'flex';
  statusEl.className = 'setup-status loading';
  statusText.textContent = 'กำลังเชื่อมต่อ...';
  btn.disabled = true;

  try {
    // สร้าง Supabase client
    SB = supabase.createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: 'sb-session'
      }
    });

    // ทดสอบ DB connectivity ด้วย REST API โดยตรง (ไม่ใช้ auth lock)
    const { error: dbErr } = await SB.from('teachers').select('id').limit(1);
    if(dbErr) {
      const code = dbErr.code || '';
      const msg = dbErr.message || '';
      // ยอมรับ: table ยังไม่มี หรือ permission denied (RLS) — แสดงว่า DB เชื่อมต่อได้
      const isOk = code === '42P01' || msg.includes('does not exist') || msg.includes('relation')
                || code === 'PGRST116' || code === '42501' || msg.includes('permission');
      if(!isOk) throw new Error(msg || 'Database error: ' + code);
    }

    // เชื่อมต่อสำเร็จ
    USE_SUPABASE = true;
    lsSet('sb_config', {url, key});
    statusEl.className = 'setup-status ok';
    statusText.textContent = '✅ เชื่อมต่อสำเร็จ!';

    const restored = await tryRestoreSession();
    if(!restored) setTimeout(() => setupRealtime(), 500);
    setTimeout(()=>loadTeacherListForStudent(), 200);
    setTimeout(()=>loadContactLinksForLogin(), 400);setTimeout(()=>checkMaintenanceMode(), 600);
    setTimeout(()=>checkAnnouncement(), 800);
    setTimeout(()=>loadFeatureFlags(), 900);
    // loadGlobalBypassIds จะถูกเรียกใน loginTeacher/tryRestoreSession/activateFreeTeacher แทน
    // เพื่อป้องกัน race condition ที่ bypass IDs โหลดทีหลัง render → กลายเป็น premium เมื่อคลิ้ก
    setTimeout(() => {
      document.getElementById('setup-overlay').style.display = 'none';
    }, silent ? 0 : 600);

  } catch(e) {
    const msg = e.message || String(e);
    // DataCloneError = BroadcastChannel issue but connection may still work
    if(e.name === 'DataCloneError' || msg.includes('postMessage') || msg.includes('DataCloneError')) {
      // Connection likely succeeded — ignore this non-critical error
      // DataCloneError suppressed — non-fatal, session works via localStorage
      USE_SUPABASE = true;
      lsSet('sb_config', {url, key});
      statusEl.className = 'setup-status ok';
      statusText.textContent = '✅ เชื่อมต่อสำเร็จ!';
      const restored = await tryRestoreSession();
      if(!restored) setTimeout(() => setupRealtime(), 500);
      setTimeout(()=>loadTeacherListForStudent(), 200);
      setTimeout(()=>loadContactLinksForLogin(), 400);setTimeout(()=>checkMaintenanceMode(), 600);
      setTimeout(()=>checkAnnouncement(), 800);
      setTimeout(() => { document.getElementById('setup-overlay').style.display = 'none'; }, silent ? 0 : 600);
      return;
    }
    SB = null;
    USE_SUPABASE = false;
    statusEl.className = 'setup-status err';
    statusText.textContent = '❌ เชื่อมต่อไม่ได้';
    let thMsg = msg;
    if(msg.includes('Invalid API key') || msg.includes('invalid_api_key') || msg.includes('401'))
      thMsg = '🔑 API Key ไม่ถูกต้อง — ตรวจสอบ anon key ใหม่';
    else if(msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('fetch'))
      thMsg = '🌐 ไม่สามารถเชื่อมต่อได้ — ตรวจสอบ URL และอินเตอร์เน็ต';
    else if(msg.includes('404') || msg.includes('not found'))
      thMsg = '🔗 URL ไม่ถูกต้อง — ตรวจสอบ Project URL';
    else if(msg.includes('CORS'))
      thMsg = '⚠️ CORS error — ตรวจสอบ Site URL ใน Supabase Authentication';
    errEl.textContent = thMsg;
    console.error('[Supabase connect error]', msg);
    btn.disabled = false;
  }
}

function skipToAdminLogin(){
  // ปิด setup overlay แล้วเปิดหน้า login ปกติ
  document.getElementById('setup-overlay').style.display='none';
  showScreen('s-login');
  // scroll ลงไปที่ admin bar
  setTimeout(()=>{
    const btn=document.getElementById('admin-bar-btn');
    if(btn){btn.scrollIntoView({behavior:'smooth'});setTimeout(()=>toggleAdminBar(),300);}
  },400);
}

function useLocalMode() {
  USE_SUPABASE = false;
  loadDB();
  document.getElementById('setup-overlay').style.display = 'none';
  toast('โหมดออฟไลน์ (localStorage)', 'warn');
}

function copySQL() {
  const sql = document.getElementById('sql-block').textContent;
  navigator.clipboard.writeText(sql).then(() => {
    toast('คัดลอก SQL แล้ว ✅');
  }).catch(() => {
    // fallback
    const ta = document.createElement('textarea');
    ta.value = sql;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    toast('คัดลอก SQL แล้ว ✅');
  });
}

// ============================================================
//  DATA LAYER — อ่าน/เขียนผ่าน Supabase หรือ localStorage
// ============================================================
let DB = {
  rooms: [],
  subjects: [
    {name:'คณิตศาสตร์',total:100,hwCount:10},
    {name:'วิทยาศาสตร์',total:100,hwCount:10},
    {name:'ภาษาไทย',total:100,hwCount:10},
    {name:'ภาษาอังกฤษ',total:100,hwCount:10},
    {name:'สังคมศึกษา',total:100,hwCount:10}
  ],
  students: [],
  homeworks: [],
  submissions: {},
  currentTerm: 1,
  seqNums: {} // {room: {sid: seqNum}} เลขที่นักเรียน
};

// ── ระบบเทอม ──────────────────────────────────────
// กรองชิ้นงานตาม currentTerm (ใช้ทดแทน DB.homeworks.filter ตรงๆ)
function termHWs(arr) {
  const t = DB.currentTerm || 1;
  return (arr || DB.homeworks).filter(h => (h.term || 1) === t);
}
// ── ใช้ data-term บน <html> เพื่อ switch CSS theme ──
function applyTermTheme(t) {
  document.documentElement.dataset.term = t || 1;
}

// ── คลังธีม (ธีมตามเทศกาล) ──
var THEMES=[
  {id:'default',name:'ปกติ',period:'ธีมมาตรฐาน',ready:true,bar:'linear-gradient(135deg,#4F8EF7,#7C3AED)',bg:'#F0F4FF'},
  {id:'xmas',name:'คริสต์มาส',period:'ธ.ค. · ครบชุด',ready:true,fx:'snow',bar:'linear-gradient(135deg,#E53935,#C62828 50%,#A31515)',bg:'#FFF6F0',gar:'themes/xmas/g1.webp',stk:['s05','s06','s02','s03']},
  {id:'newyear',name:'ปีใหม่',period:'31 ธ.ค. - 2 ม.ค.',ready:true,fx:'confetti',bar:'linear-gradient(135deg,#8B5CF6,#6D28D9 50%,#4C1D95)',bg:'#F8F4FF',gar:'themes/newyear/g1.webp',stk:['crown', 'hat', 'gift', 'star']},
  {id:'songkran',name:'สงกรานต์',period:'13-15 เม.ย.',ready:true,fx:'drop',bar:'linear-gradient(135deg,#22D3EE,#0891B2 50%,#0E7490)',bg:'#ECFEFF',gar:'themes/songkran/g1.webp',stk:['gun1', 'plum', 'bowl', 'girl']},
  {id:'valentine',name:'วาเลนไทน์',period:'14 ก.พ.',ready:true,fx:'heart',bar:'linear-gradient(135deg,#FB7185,#E11D48 50%,#BE123C)',bg:'#FFF1F5',gar:'themes/valentine/g1.webp',stk:['giftheart', 'love', 'bear', 'rose']},
  {id:'childrensday',name:'วันเด็ก',period:'ม.ค. (เสาร์ที่ 2)',ready:true,fx:'star',bar:'linear-gradient(135deg,#FB923C,#F97316 50%,#EA580C)',bg:'#FFF8EE',gar:'themes/childrensday/g1.webp',stk:['rocket', 'bear', 'trophy', 'star']},
  {id:'bear',name:'หมีเขียว',period:'ธีมน่ารัก ใช้ได้ทั้งปี',ready:true,fx:'leaf',bar:'linear-gradient(135deg,#84B94A,#5E9E34 50%,#437A26)',bg:'#F6FAEC',gar:'themes/bear/g1.webp',stk:['head', 'boba', 'frog', 'acorn']},
  {id:'loykrathong',name:'ลอยกระทง',period:'พ.ย.',ready:false,bar:'linear-gradient(135deg,#F97316,#7C2D12)',bg:'#FFF7ED'}
];
var _siteTheme={id:'default',decor:true,fx:true,bg:true};
function _txFx(on,type){
  var el=document.getElementById('tx-fx');
  if(!on||!type){if(el)el.remove();return;}
  if(el&&el.dataset.t===type)return;
  if(el)el.remove();
  el=document.createElement('div');el.id='tx-fx';el.dataset.t=type;
  var h='';
  for(var i=0;i<26;i++)h+='<i style="left:'+(Math.random()*100).toFixed(1)+'vw;--s:'+(5+Math.random()*7).toFixed(1)+'px;--d:'+(8+Math.random()*9).toFixed(1)+'s;--dl:-'+(Math.random()*14).toFixed(1)+'s;--x:'+((Math.random()-.5)*120).toFixed(0)+'px;"></i>';
  el.innerHTML=h;document.body.appendChild(el);
}
function applyTheme(cfg){
  cfg=cfg||{};
  var th=THEMES.filter(function(t){return t.id===cfg.id&&t.ready;})[0];
  var id=th?th.id:'default';
  _siteTheme={id:id,decor:cfg.decor!==false,fx:cfg.fx!==false,bg:cfg.bg!==false};
  var r=document.documentElement;
  if(id==='default')r.removeAttribute('data-theme');else r.setAttribute('data-theme',id);
  var on=id!=='default';
  r.classList.toggle('tx-decor',on&&_siteTheme.decor);
  r.classList.toggle('tx-bg',on&&_siteTheme.bg);
  r.classList.toggle('tx-fx',on&&_siteTheme.fx&&!!(th&&th.fx));
  _txFx(on&&_siteTheme.fx,th&&th.fx);
}
var _thmTry=0,_thmAt=0;
document.addEventListener('visibilitychange',function(){if(!document.hidden&&SB&&Date.now()-_thmAt>300000)loadSiteTheme();});
async function loadSiteTheme(){
  try{var c=JSON.parse(localStorage.getItem('site_theme_cache')||'null');if(c)applyTheme(c);}catch(e){}
  try{
    if(!USE_SUPABASE||!SB){if((_thmTry=(_thmTry||0)+1)<=8)setTimeout(loadSiteTheme,700);return;}
    _thmAt=Date.now();
    var res=await SB.from('settings').select('value').eq('key','site_theme').maybeSingle();
    var v=res&&res.data&&res.data.value;
    applyTheme(v||{id:'default'});
    try{localStorage.setItem('site_theme_cache',JSON.stringify(_siteTheme));}catch(e){}
  }catch(e){}
}
function themeGridRender(){
  var g=document.getElementById('thm-grid');if(!g)return;
  var d=document.getElementById('thm-decor'),f=document.getElementById('thm-fx'),b=document.getElementById('thm-bg');
  if(d)d.checked=_siteTheme.decor;if(f)f.checked=_siteTheme.fx;if(b)b.checked=_siteTheme.bg;
  g.innerHTML=THEMES.map(function(t){
    var act=t.id===_siteTheme.id,pv='<div class="thm-pv" style="background:'+t.bg+'"><div class="thm-bar" style="background:'+t.bar+'"></div>';
    if(t.gar)pv+='<div class="thm-gar" style="background-image:url('+t.gar+')"></div>';
    (t.stk||[]).forEach(function(s,i){pv+='<img class="thm-stk" style="left:'+(6+i*38)+'px" src="themes/'+t.id+'/st/'+s+'.webp" alt="">';});
    if(act)pv+='<span class="thm-tag">ใช้งานอยู่</span>';else if(!t.ready)pv+='<span class="thm-tag s">รอรูป</span>';
    pv+='</div>';
    return '<div class="thm-card'+(act?' act':'')+(t.ready?'':' soon')+'">'+pv+'<div class="thm-bd"><div class="thm-nm">'+escapeHtml(t.name)+'</div><div class="thm-dt">'+escapeHtml(t.period)+'</div>'
      +(t.ready?'<button class="thm-btn" onclick="themeSet(\''+t.id+'\')">'+(act?'กำลังใช้':'ใช้ธีมนี้')+'</button>':'<button class="thm-btn" onclick="toast(\'ส่งรูปชุดสติกเกอร์และพวงมาลัยของธีมนี้มา แล้วจะเพิ่มให้\',\'warn\')">เพิ่มรูปตกแต่ง</button>')
      +'</div></div>';
  }).join('');
}
async function themeSave(cfg){
  var msg=document.getElementById('thm-msg');
  try{
    var r=await SB.from('settings').upsert({key:'site_theme',value:cfg},{onConflict:'key'});
    if(r&&r.error)throw r.error;
    applyTheme(cfg);try{localStorage.setItem('site_theme_cache',JSON.stringify(_siteTheme));}catch(e){}
    themeGridRender();
    if(msg)msg.textContent='บันทึกแล้ว · ผู้ใช้อื่นจะเห็นธีมใหม่เมื่อเปิดหรือรีเฟรชหน้า';
    toast('เปลี่ยนธีมแล้ว ✅');
  }catch(e){toast('บันทึกธีมไม่สำเร็จ: '+(e&&e.message||e),'err');}
}
function themeSet(id){themeSave({id:id,decor:_siteTheme.decor,fx:_siteTheme.fx,bg:_siteTheme.bg});}
function themeOptChange(){
  var d=document.getElementById('thm-decor'),f=document.getElementById('thm-fx'),b=document.getElementById('thm-bg');
  themeSave({id:_siteTheme.id,decor:!!(d&&d.checked),fx:!!(f&&f.checked),bg:!!(b&&b.checked)});
}
function _sgsResetCfg() {
  // รีเซ็ต _sgsCfg กลับเป็น default (เพื่อไม่ให้ข้อมูลเทอมเก่าค้างในฟอร์ม)
  _sgsCfg.sections.forEach(function(s){s.hws=[];s.max=s.id==='mid'||s.id==='final'?30:20;s.minScore=0;});
}

function setStudentTerm(t) {
  DB.currentTerm = t;
  try { localStorage.setItem('hw_currentTerm', t); } catch(e) {}
  applyTermTheme(t);
  document.querySelectorAll('.term-tab').forEach(b => {
    b.classList.toggle('on', parseInt(b.dataset.term) === t);
  });
  if(_currentStuDB) renderStudentView(_currentStuDB.student, _currentStuDB);
}

// ── Term Select Modal ──
let _termSelectCallback = null; // function(term) เรียกเมื่อเลือกเทอมเสร็จ
function showTermSelectModal(role, callback) {
  _termSelectCallback = callback;
  const iconEl = document.getElementById('term-select-icon');
  const titleEl = document.getElementById('term-select-title');
  const subEl = document.getElementById('term-select-sub');
  if(iconEl) iconEl.textContent = role === 'student' ? '🎒' : '👨‍🏫';
  if(titleEl) titleEl.textContent = 'เลือกภาคเรียน';
  if(subEl) subEl.textContent = role === 'student'
    ? 'กรุณาเลือกภาคเรียนที่ต้องการตรวจสอบคะแนน'
    : 'กรุณาเลือกภาคเรียนก่อนใช้งาน เพื่อป้องกันการแสกนงานผิดภาคเรียน';
  const overlay = document.getElementById('term-select-overlay');
  if(overlay){ overlay.style.display='flex'; overlay.classList.add('open'); }
}
function confirmTermSelect(t) {
  const overlay = document.getElementById('term-select-overlay');
  if(overlay){ overlay.style.display='none'; overlay.classList.remove('open'); }
  DB.currentTerm = t;
  _sgsCfgCache = {}; // clear SGS cache on term change
  _sgsResetCfg();    // reset SGS form data on term change
  try { localStorage.setItem('hw_currentTerm', t); } catch(e) {}
  applyTermTheme(t);
  updateTopbarTermBadge(t);
  document.querySelectorAll('.term-tab').forEach(b => {
    b.classList.toggle('on', parseInt(b.dataset.term) === t);
  });
  if(_termSelectCallback) { const cb = _termSelectCallback; _termSelectCallback = null; cb(t); }
}
function updateTopbarTermBadge(t) {
  const iconEl = document.getElementById('topbar-term-icon');
  const labelEl = document.getElementById('topbar-term-label');
  if(iconEl) iconEl.textContent = t === 2 ? '🍂' : '☀️';
  if(labelEl) labelEl.textContent = 'เทอม ' + t;
}

function loadDB(){const d=lsGet('hwdb5');if(d)DB=d;try{const t=localStorage.getItem('hw_currentTerm');if(t)DB.currentTerm=parseInt(t)||1;}catch(e){}if(!DB.currentTerm)DB.currentTerm=1;applyTermTheme(DB.currentTerm);}
function saveDB(){if(!USE_SUPABASE)lsSet('hwdb5',DB);}

async function loadFromSupabase() {
  try{ if(CURRENT_TEACHER) sigLoad(); }catch(_){}
  if(!SB) return;
  // filter by teacher_id if logged in as teacher
  const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : null;
  const tidFilter = q => tid ? q.eq('teacher_id', tid) : q;

  const [stuData, hwData, subData, setData] = await Promise.all([
    sbFetchAll('students', tidFilter),
    sbFetchAll('homeworks', tidFilter),
    sbFetchAll('submissions', tidFilter),
    sbFetchAll('settings')
  ]);
  hwData.sort((a,b)=>(a.num||0)-(b.num||0));
  const stuRes = {data: stuData}, hwRes = {data: hwData}, subRes = {data: subData}, setRes = {data: setData};

  DB.students = (stuRes.data || []).map(r => ({id: r.id, name: r.name, room: r.room, status: r.status||'active'}));
  DB.homeworks = (hwRes.data || []).map(r => ({num: r.num, title: r.title, subject: r.subject||'', maxScore: r.max_score||100,passScore:(r.pass_score==null?null:Number(r.pass_score)), deadline: r.deadline||'', fileUrl: r.file_url||'', fileName: r.file_name||'', room: r.room||'', term: r.term||1, note: r.note||''}));

  const subs = {};
  // สร้าง map: (hw_num + room) → term เพื่อแยก submissions ต่างเทอม
  const _hwTermMap = {};
  (hwRes.data || []).forEach(r => { _hwTermMap[r.num + '_' + (r.room||'') + '_t' + (r.term||1)] = r.term || 1; });
  (subRes.data || []).forEach(r => {
    const _sTerm = r.term || _hwTermMap[r.hw_num + '_' + (r.room||'') + '_t' + (r.term||1)] || 1;
    const key = subKey(r.student_id, r.hw_num, r.room, _sTerm);
    subs[key] = {
      sid: r.student_id, hwNum: r.hw_num, hwTitle: r.hw_title,
      room: r.room, score: r.score, maxScore: r.max_score||100, term: _sTerm,
      ts: r.submitted_at ? new Date(r.submitted_at).toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'}) : ''
    };
  });
  DB.submissions = subs;

  // settings: subjects, rooms (per teacher or global)
  const settingsKey = tid ? 'subjects_'+tid : 'subjects';
  const roomsKey = tid ? 'rooms_'+tid : 'rooms';
  const settingsMap = {};
  (setRes.data || []).forEach(r => { settingsMap[r.key] = r.value; });
  if(settingsMap[settingsKey]) {
    DB.subjects = settingsMap[settingsKey];
  } else if(settingsMap['subjects']) {
    DB.subjects = settingsMap['subjects'];
  }
  // migrate string array to object array
  if(DB.subjects.length > 0 && typeof DB.subjects[0] === 'string') {
    DB.subjects = DB.subjects.map(s => ({name:s,total:100,hwCount:10}));
  }
  // DB.rooms = union ของ settings rooms + rooms จาก students จริง
  // ป้องกัน out-of-sync เช่น downgrade จาก premium → ห้องเรียนแสดงผิด
  const settingsRooms = Array.isArray(settingsMap[roomsKey]) ? settingsMap[roomsKey] : [];
  const studentRooms = [...new Set(DB.students.map(s => s.room).filter(Boolean))];
  DB.rooms = [...new Set([...settingsRooms, ...studentRooms])].sort((a,b) =>
    a.localeCompare(b, 'th', {numeric:true, sensitivity:'base'})
  );
  // โหลด seqNums (เลขที่นักเรียนในห้อง)
  const seqNumsKey = tid ? 'seq_nums_'+tid : 'seq_nums';
  // รองรับคีย์เก่าที่เคยบันทึกซ้อน tid (seq_nums_<tid>_<tid>) จากบัคเดิม
  DB.hwNotes = (tid ? settingsMap['hw_notes_'+tid] : null) || {};
  DB.calcCfg = (tid ? settingsMap['hw_calc_'+tid+'_'+tid] : null) || settingsMap[tid?'hw_calc_'+tid:'hw_calc'] || {};
  DB.calcPub = (tid ? settingsMap['online_links_pub_'+tid] : null) || {}; // คะแนนรายส่วนที่เปิดให้นักเรียนดู (คีย์ online_links_* ให้ anon อ่านได้)
  DB.seqNums = settingsMap[seqNumsKey] || (tid ? settingsMap['seq_nums_'+tid+'_'+tid] : null) || {}; // {room: {sid: seqNum}}
  setTimeout(function(){try{_syncHwNotesToColumn();}catch(e){}},1500);
  setTimeout(function(){try{refreshInboxBadge();}catch(e){}},2500); // นักเรียน (anon) อ่านหมายเหตุจากตาราง homeworks เท่านั้น
}

// ---- Realtime subscription ----
function setupRealtime() {
  setTimeout(_onbMaybeAuto, 3500);
  setTimeout(()=>{ if(CURRENT_TEACHER) autoBackupIfDue(); }, 8000);
  if(!SB) return;
  if(realtimeChannel) { try{SB.removeChannel(realtimeChannel);}catch(e){} realtimeChannel=null; }
  // ถ้ายังไม่มี CURRENT_TEACHER → รอจนกว่าจะล็อกอิน setupRealtime จะถูกเรียกใหม่
  if(!CURRENT_TEACHER) return;
  const channelName = 'db-changes-'+CURRENT_TEACHER.id;
  realtimeChannel = SB.channel(channelName)
   .on('postgres_changes', {event:'*', schema:'public', table:'submissions'}, async () => {
  await reloadSubmissions();
  if(document.getElementById('s-admin')?.classList.contains('on')) {
    renderDashboard();
    renderStudentIfOpen();
  }
  if(document.getElementById('s-stu')?.classList.contains('on') && _currentStuId) {
    await refreshStudentView();
  }
})
    .on('postgres_changes', {event:'*', schema:'public', table:'students'}, async () => {
      await reloadStudents();
      if(document.getElementById('s-admin')?.classList.contains('on')) { renderDashboard(); if(document.getElementById('ap-manage')?.classList.contains('on')) renderManage(); }
    })
    .on('postgres_changes', {event:'*', schema:'public', table:'homeworks'}, async () => {
      await reloadHomeworks();
      if(document.getElementById('s-admin')?.classList.contains('on')) renderDashboard();
    })
    .on('postgres_changes', {event:'UPDATE', schema:'public', table:'teachers', filter:`id=eq.${CURRENT_TEACHER?.id || '00000000-0000-0000-0000-000000000000'}`}, async (payload) => {
      // super admin เปลี่ยน plan — อัปเดต CURRENT_TEACHER และ UI ทันที
      if(!CURRENT_TEACHER) return;
      // 🔒 guard: ตรวจว่า event นี้เป็นของ CURRENT_TEACHER จริง ๆ
      // ถ้า id ไม่มีหรือไม่ตรงกัน → return ทันที (ป้องกัน event ของครูคนอื่น)
      if(!payload.new?.id || payload.new.id !== CURRENT_TEACHER.id) return;
      const newRecord = payload.new;
      const oldPlan = CURRENT_TEACHER.plan;
      // อัพเดต plan — ถ้า field ไม่มีใน payload ให้ใช้ค่าเดิม
      CURRENT_TEACHER.plan = ('plan' in newRecord) ? (newRecord.plan || 'free') : CURRENT_TEACHER.plan;
      CURRENT_TEACHER.plan_expires_at = ('plan_expires_at' in newRecord) ? newRecord.plan_expires_at : CURRENT_TEACHER.plan_expires_at;
      renderPlanBanner();
      // แจ้งเตือนถ้า plan เปลี่ยน
      if(oldPlan !== CURRENT_TEACHER.plan) {
        if(CURRENT_TEACHER.plan === 'premium') {
          toast('🎉 อัปเกรดเป็น Premium แล้ว! ปลดล็อคทุกฟีเจอร์', 'ok');
        } else {
          toast('ℹ️ Plan เปลี่ยนเป็น Free', 'warn');
        }
      }
    })
    .subscribe();
  showRealtimeDot();
}

function showRealtimeDot() {
  const tb = document.getElementById('teacher-topbar-name');
  if(tb && !document.getElementById('rt-dot')) {
    const dot = document.createElement('span');
    dot.id = 'rt-dot';
    dot.title = 'Realtime เชื่อมต่ออยู่';
    dot.innerHTML = ' <span class="realtime-dot"></span>';
    tb.parentNode.insertBefore(dot, tb.nextSibling);
  }
}

// รหัสนักเรียนอาจซ้ำกันข้ามห้อง (เช่นเลขที่ 1-40 ใช้ซ้ำทุกห้อง) และ "เลขที่งาน" ก็รีเซ็ตใหม่ทุกห้องเช่นกัน
// ดังนั้น key ที่ใช้อ้างอิงการส่งงานของนักเรียนแต่ละคน ต้องรวม "ห้อง" เข้าไปด้วยเสมอ ไม่งั้นข้อมูลจะไปทับกันข้ามห้อง
// เลขที่นักเรียน: นับเฉพาะคนที่ยังเรียนอยู่ในห้องเดียวกัน เรียงตามรหัส (คนลาออก/ย้าย/ลาพัก = '-')
var STU_ST_LABEL={'withdrawn':'⛔ ลาออก','transferred':'🔄 ย้ายออก','leave':'💤 ลาพัก'};
function stuCmp(a,b){
  var sa=((DB.seqNums||{})[a.room]||{})[a.id]||999,sb=((DB.seqNums||{})[b.room]||{})[b.id]||999;
  return (a.room||'').localeCompare(b.room||'')||(sa-sb)||String(a.id).localeCompare(String(b.id));
}
function stuNo(s){
  if(!s||(s.status&&s.status!=='active'))return '-';
  var act=(DB.students||[]).filter(function(x){return x.room===s.room&&(!x.status||x.status==='active');}).sort(stuCmp);
  for(var i=0;i<act.length;i++){if(act[i].id===s.id)return i+1;}
  return '-';
}
// จัดเลขที่ห้องใหม่: ใส่นักเรียน movedId ที่ตำแหน่ง wantPos คนที่เหลือเลื่อนลงไปเป็นเลขถัดไป (ไม่มีเลขว่าง/ซ้ำ)
function _renumberRoom(room,movedId,wantPos){
  if(!room)return;
  if(!DB.seqNums)DB.seqNums={};
  var m=DB.seqNums[room]=DB.seqNums[room]||{};
  var act=(DB.students||[]).filter(function(x){return x.room===room&&(!x.status||x.status==='active');}).sort(stuCmp);
  var moved=null;
  if(movedId){for(var i=0;i<act.length;i++){if(act[i].id===movedId){moved=act.splice(i,1)[0];break;}}}
  if(moved){var pos=Math.max(1,Math.min(parseInt(wantPos)||1,act.length+1));act.splice(pos-1,0,moved);}
  act.forEach(function(x,i){m[x.id]=i+1;});
}
function subKey(sid, hwNum, room, term) {
  return sid + '_' + hwNum + '_' + (room || '') + '_t' + (term || 1);
}
// คะแนนเต็มที่แท้จริงต้องยึดจาก "ชิ้นงานปัจจุบัน" (h.maxScore) เป็นหลักเสมอ
// ค่า sub.maxScore ที่บันทึกไว้ตอนตรวจอาจเป็นค่าเก่า/ผิดพลาดจากก่อนมีการตรวจสอบ ใช้เป็นแค่ fallback เท่านั้น
function authMaxScore(h, sub) {
  return (h && h.maxScore) || (sub && sub.maxScore) || 100;
}
// คะแนนที่ "นับ" ของชิ้นงานหนึ่ง: ถ้ายังไม่มีคะแนนเจาะจงถือว่าได้เต็ม, ถ้ามีคะแนนแต่เกินคะแนนเต็ม (ข้อมูลเก่าที่ผิดพลาด) ให้ตัดไม่ให้เกิน
function clampedItemScore(sub, max) {
  if (sub.score === null || sub.score === undefined) return max;
  const sc = Number(sub.score) || 0;
  return sc > max ? max : sc;
}

// Supabase/PostgREST จำกัดจำนวนแถวที่ได้ต่อ 1 คำขอไว้ที่ 1000 แถวเป็นค่า default
// query ไหนที่ดึงข้อมูลทั้งหมดของครู (เช่น submissions ทุกห้อง) แล้วมีมากกว่า 1000 แถว
// จะโดนตัดข้อมูลทิ้งแบบเงียบๆ โดยไม่ error — ทำให้ข้อมูลที่เพิ่งบันทึกใหม่หายไปจากหน้าครู
// (แต่หน้านักเรียนซึ่ง query กรองด้วย student_id เจาะจงจะไม่โดนปัญหานี้ เพราะแถวไม่มีทางถึง 1000)
// ฟังก์ชันนี้จึงวนดึงข้อมูลทีละหน้า (1000 แถว/หน้า) จนกว่าจะครบทุกแถวจริงๆ
async function sbFetchAll(table, applyFilters) {
  const PAGE = 1000;
  let from = 0;
  let all = [];
  while (true) {
    let q = SB.from(table).select('*');
    if (applyFilters) q = applyFilters(q);
    q = q.range(from, from + PAGE - 1);
    const {data, error} = await q;
    if (error) throw error;
    all = all.concat(data || []);
    if (!data || data.length < PAGE) break;
    from += PAGE;
  }
  return all;
}

async function reloadSubmissions() {
  if(!SB) return;
  const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : null;
  const data = await sbFetchAll('submissions', q => tid ? q.eq('teacher_id', tid) : q);
  const subs = {};
  // สร้าง map: (hw_num + room) → term เพื่อแยก submissions ต่างเทอม
  const _hwTermMap2 = {};
  (DB.homeworks||[]).forEach(h => { _hwTermMap2[h.num + '_' + (h.room||'') + '_t' + (h.term||1)] = h.term || 1; });
  (data||[]).forEach(r => {
    const _sTerm = r.term || _hwTermMap2[r.hw_num + '_' + (r.room||'') + '_t' + (r.term||1)] || 1;
    const key = subKey(r.student_id, r.hw_num, r.room, _sTerm);
    subs[key] = {sid:r.student_id,hwNum:r.hw_num,hwTitle:r.hw_title,room:r.room,
      score: r.score !== null && r.score !== undefined ? Number(r.score) : null, maxScore:r.max_score||100, term:_sTerm,
      ts:r.submitted_at?new Date(r.submitted_at).toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'}):''};
  });
  DB.submissions = subs;
}

async function reloadStudents() {
  if(!SB) return;
  const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : null;
  const data = await sbFetchAll('students', q => tid ? q.eq('teacher_id', tid) : q);
  DB.students = (data||[]).map(r=>({id:r.id,name:r.name,room:r.room,status:r.status||'active'}));
  // รวมห้องจากนักเรียนเข้ากับห้องที่มีอยู่แล้ว (ไม่ทับของเดิม เพราะห้องที่ยังไม่มีนักเรียนต้องไม่หาย) + กรองค่าว่างออก
  const studentRooms = DB.students.map(s=>s.room).filter(Boolean);
  DB.rooms = [...new Set([...(DB.rooms||[]), ...studentRooms])].sort((a,b)=>
    a.localeCompare(b,'th',{numeric:true,sensitivity:'base'})
  );
}

async function reloadHomeworks() {
  if(!SB) return;
  const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : null;
  const data = await sbFetchAll('homeworks', q => tid ? q.eq('teacher_id', tid) : q);
  data.sort((a,b)=>(a.num||0)-(b.num||0));
  DB.homeworks = (data||[]).map(r=>({num:r.num,title:r.title,subject:r.subject||'',maxScore:r.max_score||100,passScore:(r.pass_score==null?null:Number(r.pass_score)),deadline:r.deadline||'',fileUrl:r.file_url||'',fileName:r.file_name||'',room:r.room||'',term:r.term||1,note:r.note||''}));
  // อัพเดต UI ทั้งหมด
  renderManage();
  renderDashboard();   // ← อัพเดต stat card งานทั้งหมด
  populateHWDropdown();
}

let _currentStuId = null;
let _hwRoom = '';
let _editStuFromRoom = '';

function renderStudentIfOpen() {
  if(_currentStuId) {
    const s = (_currentStuDB&&_currentStuDB.student) || DB.students.find(x => x.id === _currentStuId);
    if(s) renderStudentView(s, _currentStuDB||null);
  }
}

// ============================================================
//  CRUD helpers — Supabase or localStorage
// ============================================================
async function sbAddStudent(stu) {
  if(USE_SUPABASE) {
    const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : '';
    const {error} = await SB.from('students').insert({id:stu.id,name:stu.name,room:stu.room,teacher_id:tid});
    if(error) throw error;
    await reloadStudents();
  } else {
    DB.students.push(stu);
    if(!DB.rooms.includes(stu.room)) DB.rooms.push(stu.room);
    saveDB();
  }
}

async function sbUpdateStudent(oldId, stu) {
  if(USE_SUPABASE) {
    const {error} = await SB.from('students').update({id:stu.id,name:stu.name,room:stu.room}).eq('id', oldId).eq('teacher_id', CURRENT_TEACHER?CURRENT_TEACHER.id:'');
    if(error) throw error;
    // ถ้า id เปลี่ยน ต้องย้าย submissions
    if(oldId !== stu.id) {
      const tid2 = CURRENT_TEACHER ? CURRENT_TEACHER.id : '';
      let subQ = SB.from('submissions').select('*').eq('student_id', oldId);
      if(tid2) subQ = subQ.eq('teacher_id', tid2);
      const {data: subs} = await subQ;
      for(const s of (subs||[])) {
        await SB.from('submissions').update({student_id: stu.id}).eq('id', s.id);
      }
    }
    await reloadStudents();
    // รีโหลด submissions เพื่ออัพเดต key ใน DB.submissions ให้ตรงกับ ID ใหม่
    try { await reloadSubmissions(); } catch(e) {}
  } else {
    const s = DB.students.find(x => x.id === oldId);
    if(s) { s.id=stu.id; s.name=stu.name; s.room=stu.room; }
    if(oldId !== stu.id) {
      const newSubs = {};
      Object.entries(DB.submissions).forEach(([k,v]) => {
        if(v.sid===oldId) { newSubs[subKey(stu.id, v.hwNum, v.room, v.term||1)]={...v,sid:stu.id}; }
        else newSubs[k]=v;
      });
      DB.submissions = newSubs;
    }
    saveDB();
  }
}
function updateTopbarAvatar(url) {
  const el = document.getElementById('teacher-topbar-avatar');
  if(!el) return;
  if(url) {
    if(typeof CURRENT_TEACHER!=='undefined'&&CURRENT_TEACHER)CURRENT_TEACHER.avatar_url=url;
    el.innerHTML = `<img src="${url}" style="width:36px;height:36px;border-radius:10px;object-fit:cover;background:rgba(255,255,255,.35);">`;
    try{teacherApplyBg();teacherProfileCardRender();}catch(e){}
  }
}
async function sbDeleteStudent(id) {
  if(USE_SUPABASE) {
    const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : '';
    await SB.from('submissions').delete().eq('student_id', id).eq('teacher_id', tid);
    const {error} = await SB.from('students').delete().eq('id', id).eq('teacher_id', tid);
    if(error) throw error;
    await reloadStudents();
  } else {
    DB.students = DB.students.filter(s => s.id !== id);
    saveDB();
  }
}

async function sbAddHomework(hw) {
  if(USE_SUPABASE) {
    const tid=CURRENT_TEACHER?CURRENT_TEACHER.id:'';
    const _row={
      num:hw.num,teacher_id:tid,room:hw.room||'',title:hw.title,
      subject:hw.subject||'',max_score:hw.maxScore||100,
      deadline:hw.deadline&&hw.deadline.trim()!==''?hw.deadline:null,
      file_url:hw.fileUrl||null,file_name:hw.fileName||null,
      term:hw.term||DB.currentTerm||1
    };
    if(hw.note!==undefined)_row.note=hw.note||null;
    if(hw.passScore!==undefined)_row.pass_score=hw.passScore;
    let {error}=await SB.from('homeworks').upsert(_row,{onConflict:'num,teacher_id,room,term'});
    if(error&&_row.pass_score!==undefined&&/pass_score/i.test(error.message||'')){ // ฐานข้อมูลยังไม่มีคอลัมน์ pass_score
      delete _row.pass_score;
      ({error}=await SB.from('homeworks').upsert(_row,{onConflict:'num,teacher_id,room,term'}));
    }
    if(error&&_row.note!==undefined&&/note/i.test(error.message||'')){ // ฐานข้อมูลยังไม่มีคอลัมน์ note
      delete _row.note;
      ({error}=await SB.from('homeworks').upsert(_row,{onConflict:'num,teacher_id,room,term'}));
    }
    if(error)throw error;
    await reloadHomeworks();
  } else {
    const existing=DB.homeworks.find(h=>h.num===hw.num&&h.room===(hw.room||''));
    if(existing){existing.title=hw.title;existing.subject=hw.subject;existing.maxScore=hw.maxScore;if(hw.passScore!==undefined)existing.passScore=hw.passScore;existing.deadline=hw.deadline||null;existing.fileUrl=hw.fileUrl||'';existing.fileName=hw.fileName||'';}
    else{DB.homeworks.push(hw);DB.homeworks.sort((a,b)=>a.num-b.num);}
    saveDB();renderManage();populateHWDropdown();renderSubjectsFull();
  }
}

// เปลี่ยนเลข "ครั้งที่" ของงาน โดยย้ายคะแนนที่ส่งแล้ว (submissions) ตามไปด้วย
async function sbRenameHomework(oldNum,newNum,room,term,newTitle){
  if(oldNum===newNum)return;
  if(USE_SUPABASE){
    const tid=CURRENT_TEACHER?CURRENT_TEACHER.id:'';
    const r1=await SB.from('homeworks').update({num:newNum}).eq('num',oldNum).eq('teacher_id',tid).eq('room',room||'').eq('term',term);
    if(r1.error)throw r1.error;
    const upd={hw_num:newNum};if(newTitle)upd.hw_title=newTitle;
    const r2=await SB.from('submissions').update(upd).eq('hw_num',oldNum).eq('teacher_id',tid).eq('room',room||'').eq('term',term);
    if(r2.error){ // ย้อนกลับเลขงาน ไม่ให้คะแนนแยกจากงาน
      await SB.from('homeworks').update({num:oldNum}).eq('num',newNum).eq('teacher_id',tid).eq('room',room||'').eq('term',term);
      throw r2.error;
    }
    await reloadHomeworks();await reloadSubmissions();
  } else {
    DB.homeworks.forEach(h=>{if(h.num===oldNum&&(h.room||'')===(room||'')&&(h.term||1)===term)h.num=newNum;});
    const ns={};
    Object.entries(DB.submissions).forEach(([k,v])=>{
      if(v.hwNum===oldNum&&(v.room||'')===(room||'')&&(v.term||1)===term){const nv={...v,hwNum:newNum};if(newTitle)nv.hwTitle=newTitle;ns[subKey(v.sid,newNum,v.room,v.term||1)]=nv;}
      else ns[k]=v;
    });
    DB.submissions=ns;saveDB();
  }
}
async function sbDeleteHomework(num,room,term){
  if(USE_SUPABASE){const tid=CURRENT_TEACHER?CURRENT_TEACHER.id:'';let q=SB.from('homeworks').delete().eq('num',num).eq('teacher_id',tid).eq('term',term||DB.currentTerm||1);if(room!==undefined)q=q.eq('room',room);const{error}=await q;if(error)throw error;await reloadHomeworks();}else{DB.homeworks=DB.homeworks.filter(h=>!(h.num===num&&(h.term||1)===(term||DB.currentTerm||1)&&(room===undefined||h.room===room)));saveDB();}
}

async function sbRecordSubmission(sub) {
  // sub = {sid, hwNum, hwTitle, room, score, maxScore}
  if(USE_SUPABASE) {
    const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : '';
    const _subTerm = sub.term || (DB.currentTerm||1);
    const _old=await SB.from('submissions').select('*').eq('student_id',sub.sid).eq('hw_num',sub.hwNum).eq('room',sub.room||'').eq('teacher_id',tid).eq('term',_subTerm);
    await SB.from('submissions').delete().eq('student_id',sub.sid).eq('hw_num',sub.hwNum).eq('room',sub.room||'').eq('teacher_id',tid).eq('term',_subTerm);
    const {error} = await SB.from('submissions').insert({
      student_id: sub.sid, hw_num: sub.hwNum, hw_title: sub.hwTitle,
      room: sub.room, score: sub.score, max_score: sub.maxScore, teacher_id: tid, term: _subTerm
    });
    if(error){ // คืนค่าเดิมถ้าบันทึกใหม่ไม่สำเร็จ ไม่ให้คะแนนเดิมหาย
      if(_old&&_old.data&&_old.data.length){try{await SB.from('submissions').insert(_old.data.map(function(r){var c=Object.assign({},r);delete c.id;return c;}));}catch(e2){}}
      throw error;
    }
    if(!sub.noReload){await reloadSubmissions();renderDashboard();}
  } else {
    const key = subKey(sub.sid, sub.hwNum, sub.room, sub.term||1);
    DB.submissions[key] = {...sub, ts: ts()};
    saveDB();
    // อัพเดต UI ทันที
    renderDashboard();
  }
}

async function sbDeleteSubmission(sub){
  const _t=sub.term||(DB.currentTerm||1);
  if(USE_SUPABASE){
    const tid=CURRENT_TEACHER?CURRENT_TEACHER.id:'';
    const {error}=await SB.from('submissions').delete().eq('student_id',sub.sid).eq('hw_num',sub.hwNum).eq('room',sub.room||'').eq('teacher_id',tid).eq('term',_t);
    if(error)throw error;
    if(!sub.noReload)await reloadSubmissions();
  } else {
    delete DB.submissions[subKey(sub.sid,sub.hwNum,sub.room,_t)];saveDB();
  }
  if(!sub.noReload)renderDashboard();
}


async function sbSaveSettings(key, value) {
  if(USE_SUPABASE) {
    const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : '';
    const scopedKey = tid ? key+'_'+tid : key;
    const {error} = await SB.from('settings').upsert({key:scopedKey, value}, {onConflict: 'key'});
    if(error) throw error;
  } else {
    saveDB();
    // re-render subjects ถ้า tab subjects เปิดอยู่
    if(document.getElementById('subj-full-list')) renderSubjectsFull();
  }
}

async function sbImportStudents(students) {
  if(USE_SUPABASE) {
    const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : '';
    const rows = students.map(s => ({id:s.id, name:s.name, room:s.room, teacher_id:tid}));
    const CHUNK = 200;
    for(let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);

      // กุญแจหลักของตาราง students คือ (id, teacher_id) → ครูหลายคนมีนักเรียนรหัสเดียวกันได้ ข้ามเฉพาะที่ครูคนนี้มีอยู่แล้ว (เดิม: id อย่างเดียว → upsert ที่ id ส่งทีเดียวทั้งก้อน (ข้ามรหัสที่มีอยู่แล้ว)
      let {error} = await SB.from('students').upsert(chunk, {onConflict:'id,teacher_id', ignoreDuplicates:true});

      if(error) {
        // Fallback: insert ทีละแถว (ครั้งละ 10 แถวพร้อมกัน) ข้าม duplicate
        let anyFail = null;
        for(let j = 0; j < chunk.length; j += 10) {
          const res = await Promise.all(chunk.slice(j, j + 10).map(row => SB.from('students').insert(row)));
          res.forEach(r => {
            const e2 = r.error;
            if(!e2) return;
            if(e2.code === '23505' || (e2.message||'').includes('duplicate')) return;
            anyFail = e2;
          });
        }
        if(anyFail) throw anyFail;
      }

      const pct = Math.round(Math.min((i + CHUNK) / rows.length * 100, 100));
      const bar = document.getElementById('ap-bar');
      const sub = document.getElementById('ap-sub');
      if(bar) bar.style.width = pct + '%';
      if(sub) sub.textContent = 'บันทึกแล้ว ' + Math.min(i + CHUNK, rows.length) + ' / ' + rows.length + ' คน...';
    }
    await reloadStudents();
  } else {
    let added = 0;
    students.forEach(s => {
      if(!DB.students.find(x=>x.id===s.id)) {
        DB.students.push(s);
        if(!DB.rooms.includes(s.room)) DB.rooms.push(s.room);
        added++;
      }
    });
    saveDB();
    return added;
  }
  return students.length;
}

// ============================================================
//  APP LOGIC (same as before, now async where needed)
// ============================================================
let qr = null, scanning = false, curRoom = 'all';

function toggleAdminBar(forceClose){
  const panel = document.getElementById('admin-login-panel');
  const btn = document.getElementById('admin-bar-btn');
  const isOpen = panel.style.display !== 'none';
  if(isOpen || forceClose){
    panel.style.display = 'none';
    btn.textContent = '⬡ ผู้ดูแลระบบ';
    document.getElementById('admin-pw').value = '';
    document.getElementById('admin-err').textContent = '';
  } else {
    panel.style.display = 'block';
    btn.textContent = '✕ ปิด';
    setTimeout(()=>{
      document.getElementById('admin-pw').focus();
      panel.scrollIntoView({behavior:'smooth', block:'nearest'});
    }, 100);
  }
}

function togglePw(id,btn){const el=document.getElementById(id);if(el.type==='password'){el.type='text';btn.textContent='ซ่อน';}else{el.type='password';btn.textContent='แสดง';}}

function toast(msg,type='ok'){
  // Route to whichever toast bar is in the active screen
  const screenOn = document.querySelector('.screen.on');
  const t = screenOn ? screenOn.querySelector('.tbar') : null;
  if(!t)return;
  t.textContent=msg;
  t.className='tbar on t-'+type;
  clearTimeout(t._t);
  t._t=setTimeout(()=>t.classList.remove('on'),2800);
}

function showScreen(id){
  if('scrollRestoration' in history) history.scrollRestoration='manual';
  document.querySelectorAll('.screen').forEach(s=>s.classList.remove('on'));
  document.getElementById(id).classList.add('on');
  if(id!=='s-stu'){document.body.style.background='';document.documentElement.style.background='';}
  if(id==='s-admin'){try{teacherApplyBg();}catch(e){}}
  document.documentElement.scrollTop=0;
  document.body.scrollTop=0;
}

async function loginAdmin(){
  const input = document.getElementById('admin-pw');
  const pw = input ? input.value.trim() : '';
  const errEl = document.getElementById('admin-err');
  if(errEl) errEl.textContent = '';
  if(!pw){ if(errEl) errEl.textContent='กรุณากรอกรหัสผ่าน'; return; }

  // ปิดปุ่มระหว่างตรวจสอบ
  const btn = document.querySelector('#admin-login-panel button[onclick="loginAdmin()"]');
  if(btn){ btn.textContent='⏳ กำลังตรวจสอบ...'; btn.disabled=true; }

  try {
    if(USE_SUPABASE && SB) {
      // ===== Login ผ่าน Supabase Auth จริง (ไม่ใช่แค่เทียบรหัสผ่านอย่างเดียวแล้ว) =====
      const {data:authData, error:authErr} = await SB.auth.signInWithPassword({
        email: SUPER_ADMIN_EMAIL, password: pw
      });
      if(authErr || !authData?.user) {
        if(errEl) errEl.textContent = 'รหัสผ่านไม่ถูกต้อง';
        if(input) input.select();
        return;
      }
      // ตรวจสิทธิ์ super admin จากตาราง teachers (ป้องกันคนอื่นสวมรอย)
      const {data:tRow, error:tErr} = await SB.from('teachers').select('is_super_admin').eq('id', authData.user.id).maybeSingle();
      if(tErr || !tRow || !tRow.is_super_admin) {
        await SB.auth.signOut();
        if(errEl) errEl.textContent = 'บัญชีนี้ไม่มีสิทธิ์ Super Admin';
        return;
      }

      // ปิด maintenance ตรงๆ โดยไม่ผ่าน toggleMaintenanceMode
      try {
        await SB.from('settings').upsert(
          {key:'maintenance_mode', value:{enabled:false}},
          {onConflict:'key'}
        );
      } catch(e) {}
      document.getElementById('maintenance-overlay').style.display = 'none';
      CURRENT_TEACHER = null;
      showScreen('s-superadmin');
      loadSuperAdminPanel();
      loadAnthropicKey();
    } else {
      // Fallback ถ้าไม่ได้เชื่อมต่อ Supabase
      if(errEl) errEl.textContent='ต้องเชื่อมต่อ Supabase ก่อน';
    }
  } catch(e) {
    if(errEl) errEl.textContent='เกิดข้อผิดพลาด: '+e.message;
  } finally {
    if(btn){ btn.textContent='🔐 เข้าสู่ระบบแอดมิน'; btn.disabled=false; }
  }
}

// ╔══════════════════════════════════════════════════════╗
// ║  SECTION D: AUTHENTICATION & LOGIN                  ║
// ╚══════════════════════════════════════════════════════╝
// ===== SUPABASE AUTH — Email-based login =====

async function loginTeacher(){
  const email=document.getElementById('teacher-email-input').value.trim();
  const pw=document.getElementById('teacher-pw-input').value;
  const errEl=document.getElementById('teacher-err');
  errEl.textContent='';
  if(!email||!pw){errEl.textContent='กรุณากรอกอีเมลและรหัสผ่าน';return;}
  if(!USE_SUPABASE){errEl.textContent='ต้องเชื่อมต่อ Supabase';return;}
  try{
    const {data:authData,error:authErr}=await SB.auth.signInWithPassword({email,password:pw});
    if(authErr){
      if(authErr.message.includes('Invalid login')||authErr.message.includes('invalid_credentials'))
        errEl.textContent='อีเมลหรือรหัสผ่านไม่ถูกต้อง';
      else if(authErr.message.includes('Email not confirmed'))
        errEl.textContent='กรุณายืนยันอีเมลก่อน (ตรวจสอบกล่องจดหมาย)';
      else errEl.textContent='เกิดข้อผิดพลาด: '+authErr.message;
      return;
    }
    const uid=authData.user.id;
    // ดึงข้อมูลครูจาก teachers table
    const {data:teacher,error:tErr}=await SB.from('teachers').select('*').eq('id',uid).single();
    if(tErr||!teacher){errEl.textContent='ไม่พบข้อมูลครูในระบบ กรุณาติดต่อแอดมิน';await SB.auth.signOut();return;}
    // ถ้าเป็นบัญชี Super Admin ที่มาเข้าฟอร์มครูผิด → พาไปหน้า Super Admin แทน
    if(teacher.is_super_admin){
      CURRENT_TEACHER=null;
      showScreen('s-superadmin');
      loadSuperAdminPanel();
      if(typeof loadAnthropicKey==='function') loadAnthropicKey();
      return;
    }
    // rejected → แจ้งให้สมัครใหม่ (ใช้อีเมลเดิมได้)
    if(teacher.status==='rejected'){
      errEl.textContent='บัญชีนี้ถูกปฏิเสธ — คุณสามารถสมัครใหม่ด้วยอีเมลเดิมได้';
      await SB.auth.signOut();return;
    }
    // plan_expires_at หมดอายุ → downgrade เป็น free แต่ยังเข้าได้ปกติ
    if(teacher.plan_expires_at && new Date(teacher.plan_expires_at) < new Date()){
      const {error: downErr} = await SB.from('teachers').update({plan:'free', plan_expires_at:null}).eq('id',uid);
      if(!downErr) {
        // DB update สำเร็จ → อัพเดต local ด้วย
        teacher.plan = 'free'; teacher.plan_expires_at = null;
        toast('แพลน Premium หมดอายุแล้ว — ดาวน์เกรดเป็น Free อัตโนมัติ','warn');
      }
      // ถ้า DB update ล้มเหลว → ไม่แก้ local, getTeacherPlan() จะ return 'free' เองเพราะ expires_at หมดแล้ว
    }
    // expires_at (legacy) หมดอายุ → downgrade แต่ไม่บล็อก
    if(teacher.expires_at && new Date(teacher.expires_at) < new Date()){
      const {error: legacyDownErr} = await SB.from('teachers').update({status:'approved', plan:'free', expires_at:null}).eq('id',uid);
      if(!legacyDownErr) { teacher.plan = 'free'; teacher.expires_at = null; }
    }
    // เข้าสู่ระบบสำเร็จ
    // เช็ค maintenance mode — bypass accounts ผ่านได้
    const {data:maintData} = await SB.from('settings').select('value').eq('key','maintenance_mode').maybeSingle();
    const maintOn = maintData && maintData.value && maintData.value.enabled === true;
    if(maintOn) {
      const bypass = await checkIdInBypassList(email) || await checkIdInBypassList(uid);
      if(!bypass) {
        await SB.auth.signOut();
        errEl.textContent='ระบบอยู่ในโหมดปรับปรุง กรุณาลองใหม่ภายหลัง';
        // แสดง maintenance overlay
        showMaintenancePage(maintData.value);
        return;
      }
      // bypass account — แสดง badge แจ้งเตือน
      toast('🔓 เข้าระบบสำเร็จ (โหมดทดสอบ)','warn');
    }
    await loadGlobalBypassIds(); // โหลด bypass IDs ก่อน render เพื่อให้ isPremium() ถูกต้องทันที
    CURRENT_TEACHER={id:uid,display_name:teacher.display_name,email:teacher.email,username:teacher.username||'',first_name:teacher.first_name||'',last_name:teacher.last_name||'',plan:teacher.plan||'free',plan_expires_at:teacher.plan_expires_at||null};
    await loadFromSupabase();
    setTimeout(()=>setupRealtime(),500);
    document.getElementById('teacher-topbar-name').textContent=teacher.display_name;if(teacher.avatar_url) updateTopbarAvatar(teacher.avatar_url);
    document.getElementById('teacher-topbar-email').textContent=teacher.email||'';
    document.getElementById('teacher-email-input').value='';
    document.getElementById('teacher-pw-input').value='';
    showScreen('s-admin');
    populateScanSelects();
    applyTermTheme(DB.currentTerm||1);
    showTermSelectModal('teacher', (t) => { renderDashboard(); renderPlanBanner(); startExpiryCountdown(teacher.expires_at); });
  }catch(e){errEl.textContent='เกิดข้อผิดพลาด: '+e.message;}
}

async function registerTeacher(){
  const firstName=document.getElementById('reg-first-name').value.trim();
  const lastName=document.getElementById('reg-last-name').value.trim();
  const username=document.getElementById('reg-username').value.trim();
  const email=document.getElementById('reg-teacher-email').value.trim();
  const pw=document.getElementById('reg-teacher-pw').value;
  const pw2=document.getElementById('reg-teacher-pw2').value;
  const errEl=document.getElementById('reg-err');
  errEl.textContent='';
  if(!firstName||!lastName||!username||!email||!pw){errEl.textContent='กรอกให้ครบทุกช่อง';return;}
  if(username.length<3){errEl.textContent='Username ต้องมีอย่างน้อย 3 ตัวอักษร';return;}
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){errEl.textContent='รูปแบบอีเมลไม่ถูกต้อง';return;}
  if(pw!==pw2){errEl.textContent='รหัสผ่านไม่ตรงกัน';return;}
  if(pw.length<6){errEl.textContent='รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร';return;}
  if(!USE_SUPABASE){errEl.textContent='ต้องเชื่อมต่อ Supabase';return;}

  const displayName='ครู'+firstName+' '+lastName;

  try{
    // ตรวจ username ซ้ำกับคนอื่น (ไม่นับอีเมลเดิมของตัวเอง)
    const {data:uCheck}=await SB.from('teachers').select('id,email').eq('username',username);
    if(uCheck&&uCheck.length>0&&uCheck[0].email!==email){
      errEl.textContent='Username นี้ถูกใช้แล้ว';return;
    }

    // --- ลองสมัครใหม่ผ่าน Supabase Auth ---
    const {data:authData,error:authErr}=await SB.auth.signUp({
      email, password:pw,
      options:{data:{display_name:displayName,username,first_name:firstName,last_name:lastName}}
    });

    let uid = authData?.user?.id;

    if(authErr){
      // อีเมลมีอยู่แล้วใน Auth → ลอง signIn เพื่อดู status ในตาราง teachers
      if(authErr.message.includes('already registered') || authErr.message.includes('User already registered')){
        const {data:signInData,error:signInErr}=await SB.auth.signInWithPassword({email,password:pw});
        if(signInErr){
          // password ผิด → อีเมลถูกใช้โดยคนอื่นจริง
          errEl.textContent='อีเมลนี้ถูกใช้แล้ว หากเป็นบัญชีของคุณ กรุณาเข้าสู่ระบบ';return;
        }
        uid = signInData.user.id;
        // ดูสถานะในตาราง teachers
        const {data:oldTeacher}=await SB.from('teachers').select('id,status').eq('id',uid).maybeSingle();
        if(oldTeacher && oldTeacher.status !== 'rejected'){
          // บัญชีปกติอยู่ → ไม่ให้สมัครซ้ำ
          errEl.textContent='อีเมลนี้ถูกใช้แล้ว กรุณาเข้าสู่ระบบ';
          await SB.auth.signOut();return;
        }
        // status=rejected หรือไม่มีใน teachers → ล้างข้อมูลเดิมแล้วสมัครใหม่
        await SB.from('teachers').delete().eq('id',uid);
        // อัปเดต password ใหม่ (user กำลัง sign in อยู่)
        await SB.auth.updateUser({password:pw});
      } else {
        errEl.textContent='เกิดข้อผิดพลาด: '+authErr.message;return;
      }
    }

    // บันทึกลง teachers table — status='approved', plan='free' ใช้งานได้ทันที
    const {error:upsertErr}=await SB.from('teachers').upsert({
      id:uid, email, username, first_name:firstName, last_name:lastName,
      display_name:displayName, status:'approved', plan:'free',
      plan_expires_at:null, expires_at:null, slip_url:null, slip_uploaded_at:null,
      subject_tags:_profileTagsGet('reg-tags')
    },{onConflict:'id'});
    if(upsertErr) throw upsertErr;

    // อัพโหลดรูปโปรไฟล์ถ้ามี
    const avatarFile = document.getElementById('reg-avatar-input').files[0];
    if(avatarFile){
      const avatarUrl = await uploadAvatar(avatarFile, uid);
      if(avatarUrl) await SB.from('teachers').update({avatar_url:avatarUrl}).eq('id',uid);
    }

    // เข้าสู่ระบบได้เลย
    CURRENT_TEACHER={
      id:uid, display_name:displayName, email, username,
      status:'approved', plan:'free', plan_expires_at:null
    };
    await loadFromSupabase();
    setTimeout(()=>setupRealtime(),500);
    document.getElementById('teacher-topbar-name').textContent=displayName;
    document.getElementById('teacher-topbar-email').textContent=email;
    document.getElementById('teacher-email-input').value='';
    document.getElementById('teacher-pw-input').value='';
    showScreen('s-admin');
    populateScanSelects();
    applyTermTheme(DB.currentTerm||1);
    showTermSelectModal('teacher', (t) => { renderDashboard(); renderPlanBanner(); });
  }catch(e){errEl.textContent='เกิดข้อผิดพลาด: '+e.message;}
}

async function sendResetPassword(){
  const email=document.getElementById('forgot-email').value.trim();
  const errEl=document.getElementById('forgot-err');
  errEl.textContent='';
  if(!email){errEl.textContent='กรุณากรอกอีเมล';return;}
  if(!USE_SUPABASE){errEl.textContent='ต้องเชื่อมต่อ Supabase';return;}
  try{
    const {error}=await SB.auth.resetPasswordForEmail(email,{
      redirectTo: window.location.href.split('?')[0]+'?reset=1'
    });
    if(error)throw error;
    document.getElementById('forgot-success').style.display='block';
    document.getElementById('forgot-email').value='';
  }catch(e){errEl.textContent='เกิดข้อผิดพลาด: '+e.message;}
}

// ตรวจสอบ password reset redirect
async function checkResetRedirect(){
  // Supabase v2: ตรวจสอบ URL hash หรือ query param สำหรับ password reset
  const hash=window.location.hash;
  const params=new URLSearchParams(window.location.search);
  const isReset=(hash&&hash.includes('type=recovery'))||(params.get('type')==='recovery');
  if(isReset){
    // รอให้ Supabase Auth โหลด session จาก hash ก่อน
    setTimeout(async()=>{
      const {data:{session}}=await SB.auth.getSession();
      if(session) showResetPasswordModal();
    }, 1000);
  }
}

function showResetPasswordModal(){
  document.getElementById('reset-pw-modal').style.display='flex';
}
function closeResetPwModal(){
  document.getElementById('reset-pw-modal').style.display='none';
  // clear hash
  history.replaceState(null,'',window.location.pathname);
}
async function doResetPassword(){
  const pw=document.getElementById('reset-new-pw').value;
  const pw2=document.getElementById('reset-new-pw2').value;
  const errEl=document.getElementById('reset-pw-err');
  errEl.textContent='';
  if(pw!==pw2){errEl.textContent='รหัสผ่านไม่ตรงกัน';return;}
  if(pw.length<6){errEl.textContent='อย่างน้อย 6 ตัวอักษร';return;}
  try{
    const {error}=await SB.auth.updateUser({password:pw});
    if(error)throw error;
    document.getElementById('reset-pw-success').style.display='block';
    document.getElementById('reset-new-pw').value='';
    document.getElementById('reset-new-pw2').value='';
    await SB.auth.signOut();
    setTimeout(()=>closeResetPwModal(),2000);
  }catch(e){errEl.textContent='เกิดข้อผิดพลาด: '+e.message;}
}

function showProfileModal(){
  if(!CURRENT_TEACHER||!USE_SUPABASE) return;
  SB.from('teachers').select('*').eq('id',CURRENT_TEACHER.id).single().then(({data})=>{
    if(!data) return;
    document.getElementById('profile-first-name').value=data.first_name||'';
    document.getElementById('profile-last-name').value=data.last_name||'';
    document.getElementById('profile-username').value=data.username||'';
    document.getElementById('profile-display-name').value=data.display_name||'';
    _profileTagsRender(Array.isArray(data.subject_tags)?data.subject_tags:[]);
    _profileSchoolInit(data);sigRender();sigLoad().then(sigRender);
    (function(){var cb=document.getElementById('profile-rank-on');if(cb)cb.checked=!(DB.calcPub&&DB.calcPub.__rank&&DB.calcPub.__rank.off);})();
    document.getElementById('profile-email').value=data.email||'';
    // โหลดรูปโปรไฟล์
const prev = document.getElementById('profile-avatar-preview');
if(data.avatar_url) {
  prev.innerHTML = `<img src="${data.avatar_url}" style="width:80px;height:80px;border-radius:50%;object-fit:cover;">`;
}
    _profileChar='';profileCharRender(data.avatar_url);
    document.getElementById('profile-err').textContent='';
    document.getElementById('profile-success').style.display='none';
    document.getElementById('teacher-profile-modal').style.display='flex';
    // auto-update display name preview
    const fn=document.getElementById('profile-first-name');
    const ln=document.getElementById('profile-last-name');
    const dn=document.getElementById('profile-display-name');
    const updateDN=()=>{if(fn.value.trim()||ln.value.trim())dn.value='ครู'+fn.value.trim()+' '+ln.value.trim();};
    fn.oninput=updateDN; ln.oninput=updateDN;
  });
}

function closeProfileModal(){
  document.getElementById('teacher-profile-modal').style.display='none';
}

async function saveProfile(){
  const firstName=document.getElementById('profile-first-name').value.trim();
  const lastName=document.getElementById('profile-last-name').value.trim();
  const username=document.getElementById('profile-username').value.trim();
  const errEl=document.getElementById('profile-err');
  errEl.textContent='';
  if(!firstName||!lastName){errEl.textContent='กรุณากรอกชื่อและนามสกุล';return;}
  if(!username||username.length<3){errEl.textContent='Username ต้องมีอย่างน้อย 3 ตัวอักษร';return;}
  try{
    // ตรวจ username ซ้ำ (ยกเว้นของตัวเอง)
    const {data:existing}=await SB.from('teachers').select('id').eq('username',username).neq('id',CURRENT_TEACHER.id);
    if(existing&&existing.length>0){errEl.textContent='Username นี้ถูกใช้แล้ว';return;}
    const displayName='ครู'+firstName+' '+lastName;
    const {error}=await SB.from('teachers').update({
      first_name:firstName, last_name:lastName, username, display_name:displayName
    }).eq('id',CURRENT_TEACHER.id);
    if(error)throw error;
    try{
      var _rcb=document.getElementById('profile-rank-on');
      if(_rcb){var _wasOff=!!(DB.calcPub&&DB.calcPub.__rank&&DB.calcPub.__rank.off);
        if(_rcb.checked===_wasOff){DB.calcPub=DB.calcPub||{};if(_rcb.checked)delete DB.calcPub.__rank;else DB.calcPub.__rank={off:true};await sbSaveSettings('online_links_pub',DB.calcPub);}}
    }catch(e4){}
    // โรงเรียน + กลุ่มสาระ (แยกบันทึก เพื่อไม่ให้กระทบข้อมูลอื่น)
    try{
      var _sch=(document.getElementById('profile-school').value||'').trim().slice(0,80),_grp=document.getElementById('profile-subject-group').value||'';
      const {error:se}=await SB.from('teachers').update({school:_sch||null,subject_group:_grp||null}).eq('id',CURRENT_TEACHER.id);
      if(se){errEl.textContent='บันทึกโรงเรียนไม่สำเร็จ: '+se.message;}
      else{CURRENT_TEACHER.school=_sch||null;CURRENT_TEACHER.subject_group=_grp||null;}
    }catch(e3){errEl.textContent='บันทึกโรงเรียนไม่สำเร็จ';}
    // แท็กวิชา (แยกบันทึก: ถ้ายังไม่ได้เพิ่มคอลัมน์ในฐานข้อมูล ข้อมูลอื่นยังบันทึกได้)
    var _tagErr='';
    try{const {error:te}=await SB.from('teachers').update({subject_tags:_profileTagsGet()}).eq('id',CURRENT_TEACHER.id);if(te)_tagErr=te.message||'error';}catch(e2){_tagErr=e2.message||'error';}
    if(_tagErr){errEl.textContent='บันทึกแท็กวิชาไม่สำเร็จ (ยังไม่ได้เพิ่มคอลัมน์ subject_tags ในฐานข้อมูล): '+_tagErr;}
    // อัปเดต local state
    // อัพโหลดรูปถ้ามีการเลือกใหม่
const avatarFile = document.getElementById('profile-avatar-input').files[0];
if(avatarFile) {
  const avatarUrl = await uploadAvatar(avatarFile, CURRENT_TEACHER.id);
  if(avatarUrl) {
    await SB.from('teachers').update({avatar_url: avatarUrl}).eq('id', CURRENT_TEACHER.id);
    CURRENT_TEACHER.avatar_url = avatarUrl;
    updateTopbarAvatar(avatarUrl);
  }
}
    if(!avatarFile&&_profileChar){
      const {error:ce}=await SB.from('teachers').update({avatar_url:_profileChar}).eq('id',CURRENT_TEACHER.id);
      if(ce){errEl.textContent='บันทึกรูปการ์ตูนไม่สำเร็จ: '+ce.message;}
      else{CURRENT_TEACHER.avatar_url=_profileChar;updateTopbarAvatar(_profileChar);_profileChar='';}
    }
    CURRENT_TEACHER.display_name=displayName;
    document.getElementById('teacher-topbar-name').textContent=displayName;
    document.getElementById('profile-display-name').value=displayName;
    if(!_tagErr&&!errEl.textContent){document.getElementById('profile-success').style.display='block';
    setTimeout(()=>{document.getElementById('profile-success').style.display='none';},2000);}
  }catch(e){errEl.textContent='เกิดข้อผิดพลาด: '+e.message;}
}

function showChangePwModal(){
  if(!CURRENT_TEACHER){return;}
  document.getElementById('change-pw-email-display').textContent=CURRENT_TEACHER.email||'';
  document.getElementById('change-current-pw').value='';
  document.getElementById('change-new-pw').value='';
  document.getElementById('change-new-pw2').value='';
  document.getElementById('change-pw-err').textContent='';
  document.getElementById('change-pw-success').style.display='none';
  document.getElementById('change-pw-modal').style.display='flex';
}

function closeChangePwModal(){
  document.getElementById('change-pw-modal').style.display='none';
}

async function doChangePassword(){
  const currentPw=document.getElementById('change-current-pw').value;
  const newPw=document.getElementById('change-new-pw').value;
  const newPw2=document.getElementById('change-new-pw2').value;
  const errEl=document.getElementById('change-pw-err');
  errEl.textContent='';
  if(!currentPw||!newPw){errEl.textContent='กรอกให้ครบทุกช่อง';return;}
  if(newPw!==newPw2){errEl.textContent='รหัสผ่านใหม่ไม่ตรงกัน';return;}
  if(newPw.length<6){errEl.textContent='รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร';return;}
  if(!USE_SUPABASE||!CURRENT_TEACHER){errEl.textContent='ไม่ได้เชื่อมต่อ';return;}
  try{
    // Re-authenticate ด้วย current password ก่อน
    const {error:signInErr}=await SB.auth.signInWithPassword({
      email:CURRENT_TEACHER.email, password:currentPw
    });
    if(signInErr){errEl.textContent='รหัสผ่านปัจจุบันไม่ถูกต้อง';return;}
    // เปลี่ยนรหัสผ่าน
    const {error:updateErr}=await SB.auth.updateUser({password:newPw});
    if(updateErr)throw updateErr;
    document.getElementById('change-pw-success').style.display='block';
    document.getElementById('change-current-pw').value='';
    document.getElementById('change-new-pw').value='';
    document.getElementById('change-new-pw2').value='';
    setTimeout(()=>closeChangePwModal(),2000);
  }catch(e){errEl.textContent='เกิดข้อผิดพลาด: '+e.message;}
}

function showRegForm(show){
  if(show){loadPricingToRegister();_profileTagsRender([],'reg-tags');}
  document.getElementById('teacher-login-form').style.display=show?'none':'block';
  document.getElementById('teacher-reg-form').style.display=show?'block':'none';
  document.getElementById('teacher-forgot-form').style.display='none';
  document.getElementById('reg-success').style.display='none';
  document.getElementById('reg-err').textContent='';
}

function showForgotForm(show){
  document.getElementById('teacher-login-form').style.display=show?'none':'block';
  document.getElementById('teacher-reg-form').style.display='none';
  document.getElementById('teacher-forgot-form').style.display=show?'block':'none';
  document.getElementById('forgot-success').style.display='none';
  document.getElementById('forgot-err').textContent='';
}

// ===== CONTACT ADMIN MANAGEMENT =====
const CONTACT_ICONS = {
  line: '💬', facebook: '📘', email: '📧', phone: '📞', other: '🔗'
};

async function loadContactLinksForLogin(){
  if(!USE_SUPABASE||!SB) return;
  try{
    const {data} = await SB.from('settings').select('value').eq('key','admin_contacts').single();
    const contacts = (data&&data.value) ? data.value : [];
    renderContactAdminLinks(contacts);
  }catch(e){ /* silently fail */ }
}

async function loadContactSettings(){
  loadPaymentSettings();
  loadPlansSettings(); // โหลด plans ด้วย
  loadBypassIds();     // โหลด bypass ids ด้วย
  if(!USE_SUPABASE) return;
  const {data} = await SB.from('settings').select('value').eq('key','admin_contacts').single();
  const contacts = (data&&data.value) ? data.value : [];
  renderContactSettingsList(contacts);
  renderContactAdminLinks(contacts);
}

function renderContactSettingsList(contacts){
  const el = document.getElementById('contact-settings-list');
  if(!el) return;
  if(!contacts.length){
    el.innerHTML = '<div style="font-size:13px;color:var(--text3);text-align:center;padding:8px;">ยังไม่มีข้อมูลติดต่อ</div>';
    return;
  }
  el.innerHTML = contacts.map((c,i) => `
    <div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);">
      <span style="font-size:18px;">${CONTACT_ICONS[c.type]||'🔗'}</span>
      <div style="flex:1;min-width:0;">
        <div style="font-size:13px;font-weight:700;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.label}</div>
        <div style="font-size:11px;color:var(--text3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.value}</div>
      </div>
      <button onclick="removeContact(${i})" style="padding:4px 10px;font-size:12px;font-weight:600;border-radius:8px;border:1.5px solid var(--red-light);background:var(--red-light);color:var(--red);cursor:pointer;flex-shrink:0;">ลบ</button>
    </div>`).join('');
}

function renderContactAdminLinks(contacts){
  const el = document.getElementById('contact-admin-links');
  if(!el) return;
  if(!contacts||!contacts.length){
    el.innerHTML = '<div style="font-size:12px;color:rgba(255,255,255,0.4);text-align:center;">ยังไม่มีข้อมูลติดต่อ</div>';
    return;
  }
  el.innerHTML = contacts.map(c => {
    const icon = CONTACT_ICONS[c.type]||'🔗';
    const isLink = c.value.startsWith('http')||c.value.startsWith('mailto:')||c.value.startsWith('tel:');
    const href = isLink ? c.value : (c.type==='email'?'mailto:'+c.value : c.type==='phone'?'tel:'+c.value : c.value);
    return isLink || c.type==='email' || c.type==='phone'
      ? `<a href="${href}" target="_blank" rel="noopener"
           style="display:flex;align-items:center;gap:10px;background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.2);border-radius:12px;padding:10px 14px;text-decoration:none;transition:all .2s;"
           onmouseover="this.style.background='rgba(255,255,255,0.22)'" onmouseout="this.style.background='rgba(255,255,255,0.15)'">
          <span style="font-size:20px;">${icon}</span>
          <div>
            <div style="font-size:14px;font-weight:700;color:#fff;">${c.label}</div>
            <div style="font-size:11px;color:rgba(255,255,255,0.6);">${c.type==='email'||c.type==='phone'?c.value:'กดเพื่อเปิด'}</div>
          </div>
          <svg style="margin-left:auto;" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
        </a>`
      : `<div style="display:flex;align-items:center;gap:10px;background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.15);border-radius:12px;padding:10px 14px;">
          <span style="font-size:20px;">${icon}</span>
          <div><div style="font-size:14px;font-weight:700;color:#fff;">${c.label}</div><div style="font-size:12px;color:rgba(255,255,255,0.7);margin-top:2px;">${c.value}</div></div>
        </div>`;
  }).join('');
}

async function addContactChannel(){
  const type = document.getElementById('contact-type').value;
  const label = document.getElementById('contact-label').value.trim();
  const value = document.getElementById('contact-value').value.trim();
  if(!label||!value){toast2('กรอกชื่อและข้อมูลติดต่อด้วย','warn');return;}
  const {data} = await SB.from('settings').select('value').eq('key','admin_contacts').maybeSingle();
const contacts = (data&&data.value) ? data.value : [];
  contacts.push({type,label,value});
  const {error} = await SB.from('settings').upsert({key:'admin_contacts',value:contacts},{onConflict:'key'});
  if(error){toast2('บันทึกไม่สำเร็จ: '+error.message,'err');return;}
  document.getElementById('contact-label').value='';
  document.getElementById('contact-value').value='';
  renderContactSettingsList(contacts);
  renderContactAdminLinks(contacts);
  toast2('เพิ่มช่องทางติดต่อแล้ว ✅');
}

async function removeContact(idx){
  const {data} = await SB.from('settings').select('value').eq('key','admin_contacts').maybeSingle();
const contacts = (data&&data.value) ? data.value : [];
  contacts.splice(idx,1);
  await SB.from('settings').upsert({key:'admin_contacts',value:contacts},{onConflict:'key'});
  renderContactSettingsList(contacts);
  renderContactAdminLinks(contacts);
  toast2('ลบแล้ว','warn');
}

// Super Admin functions
async function loadSuperAdminPanel(){
  if(!USE_SUPABASE||!SB){
    const notConn = '<div style="background:#FEF3C7;border-radius:12px;padding:20px;text-align:center;margin-bottom:12px;">'
      +'<div style="font-size:32px;margin-bottom:8px;">⚠️</div>'
      +'<div style="font-size:15px;font-weight:700;color:#92400E;margin-bottom:4px;">ยังไม่ได้เชื่อมต่อ Supabase</div>'
      +'<div style="font-size:13px;color:#B45309;">กรุณากลับไปตั้งค่าก่อน หรือรีโหลดหน้าเว็บ</div>'
      +'<button onclick="logout()" style="margin-top:12px;padding:8px 20px;border-radius:20px;border:1.5px solid #B45309;background:#FEF3C7;color:#92400E;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">← กลับหน้าหลัก</button>'
      +'</div>';
    document.getElementById('sa-pending-list').innerHTML = notConn;
    document.getElementById('sa-approved-list').innerHTML = '';
    document.getElementById('sa-rejected-list').innerHTML = '';
    document.getElementById('sa-pending-badge').style.display = 'none';
    return;
  }
  try{
    // แสดง loading
    document.getElementById('sa-pending-list').innerHTML='<div style="text-align:center;padding:16px;color:var(--text3);">⏳ กำลังโหลด...</div>';
    const {data,error}=await SB.from('teachers').select('id,email,username,first_name,last_name,display_name,status,created_at,expires_at,slip_url,slip_uploaded_at,plan,plan_expires_at').order('created_at');
    if(error)throw error;
    renderTeacherList(data||[]);
    loadContactSettings();
    loadMaintenanceStatus();
    loadAnnouncementSettings();
    loadFeatureFlags(true);
  }catch(e){
    const msg = e.message||String(e);
    const isNoTable = msg.includes('does not exist')||msg.includes('relation');
    const errHtml = isNoTable
      ? '<div style="background:#FEE2E2;border-radius:12px;padding:20px;text-align:center;">'
        +'<div style="font-size:28px;margin-bottom:8px;">📋</div>'
        +'<div style="font-size:15px;font-weight:700;color:#B91C1C;margin-bottom:4px;">ยังไม่ได้สร้าง Tables</div>'
        +'<div style="font-size:13px;color:#991B1B;">กรุณาไปรัน SQL ใน Supabase SQL Editor ก่อน</div></div>'
      : '<div style="background:#FEE2E2;border-radius:12px;padding:16px;text-align:center;font-size:13px;color:#B91C1C;">❌ '+msg+'</div>';
    document.getElementById('sa-pending-list').innerHTML = errHtml;
    document.getElementById('sa-approved-list').innerHTML = '';
    document.getElementById('sa-rejected-list').innerHTML = '';
  }
}

function toast2(msg,type='ok'){
  const t=document.getElementById('toast-sa');
  if(!t)return;
  t.textContent=msg;
  t.className='tbar on t-'+type;
  clearTimeout(t._t);
  t._t=setTimeout(()=>t.classList.remove('on'),2800);
}

let _teacherSearchQuery = '';
let _cachedTeachers = [];

function filterTeachers(q) {
  _teacherSearchQuery = q.toLowerCase();
  renderTeacherList(_cachedTeachers || []);
}

// ============================================================
// SA UNIFIED TEACHER LIST — filter + detail sheet
// ============================================================
let _saStatusFilter = 'pending';

function setSAFilter(status, btn) {
  _saStatusFilter = status;
  // tab highlight
  ['pending','active','expired','all'].forEach(k => {
    const el = document.getElementById('sa-tab-' + k);
    if(!el) return;
    const isActive = k === status;
    el.style.borderBottom = isActive ? '3px solid var(--blue)' : '3px solid transparent';
    el.style.color = isActive ? 'var(--blue-dark)' : 'var(--text2)';
    el.style.background = isActive ? 'var(--blue-light)' : '#fff';
    if(k === 'pending') {
      el.style.background = isActive ? '#FEF3C7' : '#fff';
      el.style.borderBottom = isActive ? '3px solid #F59E0B' : '3px solid transparent';
      el.style.color = isActive ? '#B45309' : 'var(--text2)';
    }
  });
  renderTeacherList(_cachedTeachers);
}

function _filterByTab(teachers) {
  const now = new Date();
  switch(_saStatusFilter) {
    case 'pending':
      return teachers.filter(t => t.status === 'pending' || t.status === 'slip_uploaded');
    case 'active':
      return teachers.filter(t => {
        if(t.status !== 'approved') return false;
        if(t.expires_at && new Date(t.expires_at) < now) return false;
        return true;
      });
    case 'expired':
      return teachers.filter(t =>
        t.status === 'expired' ||
        t.status === 'rejected' ||
        (t.status === 'approved' && t.expires_at && new Date(t.expires_at) < now) ||
        (t.plan === 'premium' && t.plan_expires_at && new Date(t.plan_expires_at) < now)
      );
    default:
      return teachers;
  }
}

function _isPlanExpired(t) {
  if(t.plan !== 'premium') return false;
  return t.plan_expires_at && new Date(t.plan_expires_at) < new Date();
}

function renderTeacherList(teachers) {
  _cachedTeachers = teachers;
  renderSAStats(teachers);

  // Update pending badge
  const pendingCount = teachers.filter(t => t.status === 'pending' || t.status === 'slip_uploaded').length;
  const pb = document.getElementById('sa-pending-badge');
  if(pb) { pb.textContent = pendingCount || ''; pb.style.display = pendingCount ? '' : 'none'; }

  // Apply search + tab filter
  const q = _teacherSearchQuery;
  let list = q
    ? teachers.filter(t =>
        (t.display_name || '').toLowerCase().includes(q) ||
        (t.username || '').toLowerCase().includes(q) ||
        (t.email || '').toLowerCase().includes(q))
    : teachers;
  list = _filterByTab(list);

  // Sort: slip_uploaded first, then pending, then by name
  const order = { slip_uploaded:0, pending:1, approved:2, expired:3, rejected:4 };
  list = [...list].sort((a,b) => (order[a.status]||9)-(order[b.status]||9) || (a.display_name||'').localeCompare(b.display_name||''));

  const allEl = document.getElementById('sa-all-list');
  if(!allEl) return;

  if(!list.length) {
    allEl.innerHTML = '<div style="text-align:center;padding:32px 16px;color:var(--text3);font-size:14px;">ไม่พบผู้ใช้งาน</div>';
    return;
  }

  allEl.innerHTML = list.map(t => {
    const isPrem = t.plan === 'premium';
    const planExpired = _isPlanExpired(t);
    const now = new Date();
    const accExpired = t.expires_at && new Date(t.expires_at) < now;

    // Status badge config
    const statusCfg = {
      pending:       { bg:'#FEF3C7', color:'#B45309', label:'⏳ รออนุมัติ' },
      slip_uploaded: { bg:'#DBEAFE', color:'#1D4ED8', label:'💳 ส่งสลิปแล้ว' },
      approved:      { bg:'#DCFCE7', color:'#15803D', label:'✅ ใช้งาน' },
      expired:       { bg:'#F1F5F9', color:'#64748B', label:'🔒 หมดอายุ' },
      rejected:      { bg:'#FEE2E2', color:'#B91C1C', label:'❌ ปฏิเสธ' },
    };
    const sCfg = (accExpired && t.status === 'approved')
      ? { bg:'#F1F5F9', color:'#64748B', label:'🔒 บัญชีหมดอายุ' }
      : (statusCfg[t.status] || statusCfg.pending);

    // Plan badge
    let planBadge = '';
    if(t.status === 'approved' && !accExpired) {
      if(isPrem && !planExpired) {
        const daysLeft = t.plan_expires_at ? Math.ceil((new Date(t.plan_expires_at)-now)/86400000) : null;
        planBadge = `<span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:10px;background:linear-gradient(135deg,#EDE9FE,#DDD6FE);color:#6D28D9;border:1px solid #C4B5FD;white-space:nowrap;">💎 Premium${daysLeft!==null?' ('+daysLeft+'ว.)':''}</span>`;
      } else if(isPrem && planExpired) {
        planBadge = `<span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:10px;background:#FEE2E2;color:#B91C1C;border:1px solid #FCA5A5;white-space:nowrap;">💎 Premium หมดอายุ</span>`;
      } else {
        planBadge = `<span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:10px;background:#F1F5F9;color:#64748B;border:1px solid #E2E8F0;white-space:nowrap;">🎁 Free</span>`;
      }
    }

    // Avatar
    const avatarBg = isPrem ? 'linear-gradient(135deg,#EDE9FE,#DDD6FE)' : 'linear-gradient(135deg,#DBEAFE,#BFDBFE)';
    const avatarColor = isPrem ? '#6D28D9' : '#1D4ED8';
    const avatarHtml = t.avatar_url
      ? `<img src="${t.avatar_url}" style="width:42px;height:42px;border-radius:50%;object-fit:cover;flex-shrink:0;">`
      : `<div style="width:42px;height:42px;border-radius:50%;background:${avatarBg};color:${avatarColor};font-weight:800;display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0;">${(t.display_name||'?').substring(0,2)}</div>`;

    return `<div onclick="openSADetail('${t.id}')"
      style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:#fff;border-radius:12px;margin-bottom:6px;cursor:pointer;border:1.5px solid #EFF1F5;transition:box-shadow .15s;"
      onmouseover="this.style.boxShadow='0 2px 12px rgba(37,99,235,0.1)';this.style.borderColor='var(--blue)'"
      onmouseout="this.style.boxShadow='';this.style.borderColor='#EFF1F5'">
      ${avatarHtml}
      <div style="flex:1;min-width:0;">
        <div style="font-size:14px;font-weight:700;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${t.display_name||'-'}</div>
        <div style="font-size:11px;color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${t.username?'@'+t.username+' · ':''}${t.email||''}</div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0;">
        <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:10px;background:${sCfg.bg};color:${sCfg.color};white-space:nowrap;">${sCfg.label}</span>
        ${planBadge}
      </div>
      <span style="font-size:16px;color:#CBD5E1;flex-shrink:0;">›</span>
    </div>`;
  }).join('');
}

function openSADetail(tid) {
  const t = (_cachedTeachers || []).find(x => x.id === tid);
  if(!t) return;
  const overlay = document.getElementById('sa-detail-overlay');
  const content = document.getElementById('sa-detail-content');
  if(!overlay || !content) return;

  const now = new Date();
  const isPrem = t.plan === 'premium';
  const planExpired = _isPlanExpired(t);
  const accExpired = t.expires_at && new Date(t.expires_at) < now;
  const expInfo = getExpiryInfo(t.expires_at);
  const planExpInfo = getExpiryInfo(t.plan_expires_at);

  const statusLabel = accExpired && t.status==='approved' ? '🔒 บัญชีหมดอายุ'
    : t.status==='pending' ? '⏳ รออนุมัติ'
    : t.status==='slip_uploaded' ? '💳 ส่งสลิปแล้ว'
    : t.status==='approved' ? '✅ ใช้งาน'
    : t.status==='expired' ? '🔒 หมดอายุ' : '❌ ปฏิเสธ';

  const avatarHtml = t.avatar_url
    ? `<img src="${t.avatar_url}" style="width:56px;height:56px;border-radius:50%;object-fit:cover;border:3px solid ${isPrem?'#A78BFA':'#BFDBFE'};">`
    : `<div style="width:56px;height:56px;border-radius:50%;background:${isPrem?'linear-gradient(135deg,#EDE9FE,#DDD6FE)':'linear-gradient(135deg,#DBEAFE,#BFDBFE)'};color:${isPrem?'#6D28D9':'#1D4ED8'};font-weight:800;display:flex;align-items:center;justify-content:center;font-size:18px;">${(t.display_name||'?').substring(0,2)}</div>`;

  content.innerHTML = `
    <!-- Profile row -->
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;">
      ${avatarHtml}
      <div style="flex:1;min-width:0;">
        <div style="font-size:17px;font-weight:800;color:var(--text);">${t.display_name||'-'}</div>
        <div style="font-size:12px;color:var(--text2);margin-top:2px;">${t.username?'@'+t.username+' · ':''}${t.email||''}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
          <span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;background:${
            t.status==='approved'?'#DCFCE7':t.status==='pending'||t.status==='slip_uploaded'?'#FEF3C7':'#FEE2E2'
          };color:${
            t.status==='approved'?'#15803D':t.status==='pending'||t.status==='slip_uploaded'?'#B45309':'#B91C1C'
          };">${statusLabel}</span>
          ${isPrem && !planExpired
            ? `<span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;background:linear-gradient(135deg,#EDE9FE,#DDD6FE);color:#6D28D9;border:1px solid #C4B5FD;">💎 Premium</span>`
            : isPrem && planExpired
            ? `<span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;background:#FEE2E2;color:#B91C1C;">💎 Premium หมดอายุ</span>`
            : `<span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;background:#F1F5F9;color:#64748B;">🎁 Free</span>`
          }
        </div>
      </div>
    </div>

    <!-- Info rows -->
    <div style="background:#F8FAFC;border-radius:12px;padding:12px 14px;margin-bottom:14px;">
      <div style="display:grid;grid-template-columns:auto 1fr;gap:6px 12px;font-size:13px;">
        <span style="color:var(--text3);white-space:nowrap;">อายุบัญชี</span>
        <span style="font-weight:600;">${renderExpireBadge(t.expires_at)}</span>
        ${isPrem ? `<span style="color:var(--text3);white-space:nowrap;">Premium</span>
        <span style="font-weight:600;">${renderExpireBadge(t.plan_expires_at)}</span>` : ''}
        ${t.slip_url ? `<span style="color:var(--text3);">สลิป</span><a href="${t.slip_url}" target="_blank" style="color:var(--blue);font-weight:600;">💳 ดูสลิป</a>` : ''}
        <span style="color:var(--text3);">สมัครเมื่อ</span>
        <span>${t.created_at ? new Date(t.created_at).toLocaleDateString('th-TH',{day:'numeric',month:'short',year:'2-digit'}) : '-'}</span>
      </div>
    </div>

    <!-- Action Buttons -->
    <div style="font-size:12px;font-weight:700;color:var(--text2);margin-bottom:8px;text-transform:uppercase;letter-spacing:.5px;">การดำเนินการ</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
      ${t.status!=='approved'
        ? `<button onclick="approveTeacher('${t.id}');closeSADetail()" style="padding:11px;font-size:13px;font-weight:700;border-radius:10px;border:none;background:linear-gradient(135deg,var(--green),var(--green-dark));color:#fff;cursor:pointer;font-family:Sarabun,sans-serif;">✅ อนุมัติ</button>`
        : `<button onclick="openSetExpiry('${t.id}','${t.expires_at||''}');closeSADetail()" style="padding:11px;font-size:13px;font-weight:700;border-radius:10px;border:1.5px solid var(--yellow);background:var(--yellow-light);color:#B45309;cursor:pointer;font-family:Sarabun,sans-serif;">⏱ ต่ออายุ</button>`
      }
      <button onclick="openSetPlan('${t.id}','${t.plan||'free'}');closeSADetail()" style="padding:11px;font-size:13px;font-weight:700;border-radius:10px;border:1.5px solid #C4B5FD;background:linear-gradient(135deg,#FAF5FF,#EDE9FE);color:#6D28D9;cursor:pointer;font-family:Sarabun,sans-serif;">💎 เปลี่ยน Plan</button>
      <button onclick="viewTeacherData('${t.id}','${t.display_name}');closeSADetail()" style="padding:11px;font-size:13px;font-weight:700;border-radius:10px;border:1.5px solid var(--blue);background:var(--blue-light);color:var(--blue-dark);cursor:pointer;font-family:Sarabun,sans-serif;">👁 ดูข้อมูล</button>
      ${t.status!=='rejected'
        ? `<button onclick="rejectTeacher('${t.id}');closeSADetail()" style="padding:11px;font-size:13px;font-weight:700;border-radius:10px;border:1.5px solid #FCA5A5;background:#FFF5F5;color:#B91C1C;cursor:pointer;font-family:Sarabun,sans-serif;">✕ ปฏิเสธ</button>`
        : '<div></div>'
      }
    </div>
    <button onclick="deleteTeacher('${t.id}');closeSADetail()" style="width:100%;padding:10px;font-size:13px;font-weight:700;border-radius:10px;border:none;background:#FEE2E2;color:#B91C1C;cursor:pointer;font-family:Sarabun,sans-serif;">🗑 ลบบัญชีนี้</button>
  `;

  overlay.style.display = 'flex';
}

function closeSADetail() {
  const overlay = document.getElementById('sa-detail-overlay');
  if(overlay) overlay.style.display = 'none';
}

function toggleTeacherDetail(id) {
  const el = document.getElementById(id);
  if(!el) return;
  const isHidden = el.style.display === 'none';
  el.style.display = isHidden ? 'block' : 'none';
  const btn = el.previousElementSibling.querySelector('button[onclick*="toggleTeacherDetail"]');
  if(btn) btn.textContent = isHidden ? '▴ ซ่อน' : '▾ ดู';
}

function approveTeacher(tid) {
  // โหลด payment_info เพื่อดึงราคา
  const modal = document.getElementById('approve-modal');
  document.getElementById('approve-tid').value = tid;

  // โหลด plans จาก settings
  loadPlansIntoModal();
  modal.style.display = 'flex';
}

async function loadPlansIntoModal() {
  try {
    const {data} = await SB.from('settings').select('value').eq('key','plans').maybeSingle();
    const plans = (data && data.value && data.value.length) ? data.value : [
      {name:'รายเดือน', days:30, price:'199'},
      {name:'รายปี', days:365, price:'1,490'},
      {name:'2 ปี', days:730, price:'2,490'},
    ];
    const container = document.getElementById('approve-plans');
    container.innerHTML = plans.map((p,i) => `
      <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;border:1.5px solid var(--border);cursor:pointer;background:#fff;margin-bottom:6px;transition:all .15s;" 
        onclick="selectPlan(this,${p.days})">
        <input type="radio" name="approve-plan" value="${p.days}" ${i===0?'checked':''} style="accent-color:var(--blue);width:16px;height:16px;flex-shrink:0;">
        <div style="flex:1;">
          <div style="font-size:14px;font-weight:700;color:var(--text);">${p.name}</div>
          <div style="font-size:12px;color:var(--text2);">${p.days} วัน</div>
        </div>
        <div style="font-size:16px;font-weight:800;color:var(--green-dark);">฿${p.price}</div>
      </label>`).join('');
    // เลือก default
    const firstLabel = container.querySelector('label');
    if(firstLabel) firstLabel.style.borderColor = 'var(--blue)';
  } catch(e) {}
}

function selectPlan(el, days) {
  document.querySelectorAll('#approve-plans label').forEach(l => l.style.borderColor = 'var(--border)');
  el.style.borderColor = 'var(--blue)';
  el.style.background = 'var(--blue-light)';
}

async function confirmApproveTeacher() {
  const tid = document.getElementById('approve-tid').value;
  const checked = document.querySelector('input[name="approve-plan"]:checked');
  const days = checked ? parseInt(checked.value) : 365;
  const note = document.getElementById('approve-note').value.trim();

  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + days);

  const {error} = await SB.from('teachers').update({
    status: 'approved',
    expires_at: expiresAt.toISOString(),
    approved_note: note || null
  }).eq('id', tid);

  if(error){toast2('ไม่สำเร็จ: '+error.message,'err');return;}
  closeApproveModal();
  toast2('✅ อนุมัติแล้ว · ใช้งานได้ '+days+' วัน');
  loadSuperAdminPanel();
}

function closeApproveModal() {
  document.getElementById('approve-modal').style.display = 'none';
}

async function rejectTeacher(tid){
  if(!confirm('ยืนยันปฏิเสธการเข้าถึงของครูคนนี้?\n\nครูจะสามารถสมัครใหม่ด้วยอีเมลเดิมได้'))return;
  try {
    // ดึงอีเมลของครูคนนี้ก่อน
    const {data:teacher} = await SB.from('teachers').select('email,id').eq('id',tid).single();
    if(!teacher) throw new Error('ไม่พบข้อมูลครู');

    // อัพเดต status เป็น rejected
    const {error} = await SB.from('teachers').update({status:'rejected'}).eq('id',tid);
    if(error) throw error;

    // ลบออกจาก teachers table เพื่อปลดล็อกอีเมล
    // (Supabase Auth จะยังอยู่แต่ไม่มีผลเพราะระบบเช็ค teachers table)
    // แนะนำให้รัน SQL นี้ใน Supabase เพื่อลบ Auth user:
    // DELETE FROM auth.users WHERE id = 'tid';

    toast2('ปฏิเสธการเข้าถึงแล้ว — ครูสามารถสมัครใหม่ได้','warn');
    loadSuperAdminPanel();
  } catch(e) {
    toast2('ไม่สำเร็จ: '+e.message,'err');
  }
}

async function deleteTeacher(tid){
  if(!confirm('ยืนยันลบบัญชีครูนี้? (ข้อมูลนักเรียนและงานของครูจะยังอยู่)'))return;
  const {error}=await SB.from('teachers').delete().eq('id',tid);
  if(error){toast2('ไม่สำเร็จ: '+error.message,'err');return;}
  toast2('ลบบัญชีแล้ว','warn');loadSuperAdminPanel();
}

async function viewTeacherData(tid,tname){
  if(!USE_SUPABASE)return;
  // Switch to teacher view mode inside superadmin
  CURRENT_TEACHER={id:tid,display_name:tname};
  await loadFromSupabase();
  document.getElementById('sa-teacher-view-name').textContent='ดูข้อมูลของ: '+tname;
  document.getElementById('sa-teacher-view-panel').style.display='block';
  renderSATeacherData();
}

function closeSATeacherView(){
  CURRENT_TEACHER=null;
  document.getElementById('sa-teacher-view-panel').style.display='none';
}

function renderSATeacherData(){
  const rooms=[...new Set(DB.students.map(s=>s.room))].filter(Boolean).sort();
  document.getElementById('sa-tv-stats').innerHTML=`
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
      <div style="background:var(--blue-light);border-radius:12px;padding:12px;text-align:center;"><div style="font-size:22px;font-weight:700;">${DB.students.length}</div><div style="font-size:12px;color:var(--text2);">นักเรียน</div></div>
      <div style="background:var(--green-light);border-radius:12px;padding:12px;text-align:center;"><div style="font-size:22px;font-weight:700;">${DB.homeworks.length}</div><div style="font-size:12px;color:var(--text2);">ชิ้นงาน</div></div>
      <div style="background:var(--purple-light);border-radius:12px;padding:12px;text-align:center;"><div style="font-size:22px;font-weight:700;">${Object.keys(DB.submissions).length}</div><div style="font-size:12px;color:var(--text2);">การส่งงาน</div></div>
      <div style="background:var(--yellow-light);border-radius:12px;padding:12px;text-align:center;"><div style="font-size:22px;font-weight:700;">${rooms.length}</div><div style="font-size:12px;color:var(--text2);">ห้องเรียน</div></div>
    </div>`;

  document.getElementById('sa-tv-students').innerHTML=DB.students.length?
    `<table class="mini-tbl"><thead><tr><th>รหัส</th><th>ชื่อ</th><th>ห้อง</th><th>ส่งงาน</th></tr></thead><tbody>`+
    DB.students.map(s=>{
      const done=termHWs().filter(h=>DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]).length;
      return `<tr><td style="font-size:12px;">${escapeHtml(s.id)}</td><td style="font-size:13px;">${escapeHtml(s.name)}</td><td style="font-size:12px;">${escapeHtml(s.room)}</td><td style="text-align:center;font-weight:700;color:var(--green-dark);">${done}/${termHWs().length}</td></tr>`;
    }).join('')+`</tbody></table>`
    :'<div style="font-size:13px;color:var(--text3);text-align:center;padding:12px;">ยังไม่มีนักเรียน</div>';
}

// ครูที่ถูกเลือกโดยนักเรียน (สำหรับการเข้าดูงาน)


let _allTeachers = [];

// ===== แท็กวิชาของครู (ไม่บังคับ) — ใช้กรองรายชื่อครูในหน้านักเรียน =====
var TEACHER_TAGS=['วิทยาศาสตร์','คณิตศาสตร์','ภาษาไทย','ภาษาอังกฤษ','สังคมศึกษา','สุขศึกษา-พลศึกษา','ศิลปะ','การงานอาชีพ','คอมพิวเตอร์','ภาษาต่างประเทศ','อื่น ๆ'];
var _stuTag='';
function _tagChipCss(on){return 'flex:none;padding:6px 12px;border-radius:999px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;border:1.5px solid '+(on?'#2563EB':'#CBD5E1')+';background:'+(on?'#2563EB':'#fff')+';color:'+(on?'#fff':'#475569')+';';}
function renderStuTagChips(){
  var box=document.getElementById('stu-tag-chips');if(!box)return;
  var used={};(_allTeachers||[]).forEach(function(t){(t.subject_tags||[]).forEach(function(g){used[g]=1;});});
  var tags=TEACHER_TAGS.filter(function(g){return used[g];});
  if(!tags.length){box.style.display='none';return;}
  box.style.display='flex';box.innerHTML='';
  [''].concat(tags).forEach(function(g){
    var b=document.createElement('button');b.type='button';b.textContent=g||'ทั้งหมด';b.style.cssText=_tagChipCss(_stuTag===g);
    b.onclick=function(){_stuTag=g;renderStuTagChips();var q=document.getElementById('stu-teacher-search');filterTeacherList(q?q.value:'');};
    box.appendChild(b);
  });
}
function _profileTagsRender(sel,boxId){
  var box=document.getElementById(boxId||'profile-tags');if(!box)return;
  box.innerHTML='';
  TEACHER_TAGS.forEach(function(g){
    var b=document.createElement('button');b.type='button';b.textContent=g;var on=sel.indexOf(g)>=0;b.style.cssText=_tagChipCss(on);b.dataset.on=on?'1':'';
    b.onclick=function(){var o=this.dataset.on==='1';this.dataset.on=o?'':'1';this.style.cssText=_tagChipCss(!o);};
    box.appendChild(b);
  });
}
function _profileTagsGet(boxId){return [].slice.call(document.querySelectorAll('#'+(boxId||'profile-tags')+' button')).filter(function(b){return b.dataset.on==='1';}).map(function(b){return b.textContent;});}

async function loadTeacherListForStudent(){
  if(!USE_SUPABASE||!SB){return;}
  try{
    let {data,error}=await SB.from('teachers').select('id,display_name,username,first_name,last_name,avatar_url,subject_tags').eq('status','approved').order('display_name');
    if(error){ // ยังไม่ได้เพิ่มคอลัมน์ subject_tags → โหลดแบบเดิม
      const r2=await SB.from('teachers').select('id,display_name,username,first_name,last_name,avatar_url').eq('status','approved').order('display_name');
      data=r2.data;error=r2.error;
    }
    if(error||!data||!data.length){
      document.getElementById('stu-teacher-search').placeholder='— ยังไม่มีครูในระบบ —';
      return;
    }
    _allTeachers = data;
    renderStuTagChips();
    renderTeacherDropdown(data);
  }catch(e){
    document.getElementById('stu-teacher-search').placeholder='— โหลดไม่สำเร็จ —';
  }
}

function renderTeacherDropdown(teachers){
  const dd = document.getElementById('teacher-dropdown');
  if(!teachers.length){
    dd.innerHTML='<div style="padding:12px;font-size:13px;color:var(--text3);text-align:center;">ไม่พบครู</div>';
    return;
  }
  dd.innerHTML = '';
  teachers.forEach(function(t){
    const div = document.createElement('div');
    div.style.cssText='padding:12px 14px;font-size:14px;font-weight:600;color:var(--text);cursor:pointer;border-bottom:1px solid var(--border);transition:background .15s;';
    div.style.display = 'flex';
div.style.alignItems = 'center';
div.style.gap = '10px';
const avatarEl = document.createElement('div');
if(t.avatar_url) {
  avatarEl.innerHTML = `<img src="${t.avatar_url}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;flex-shrink:0;">`;
} else {
  avatarEl.style.cssText = 'width:36px;height:36px;border-radius:50%;background:var(--blue-light);color:var(--blue-dark);font-weight:700;display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0;';
  avatarEl.textContent = (t.display_name||'?').substring(0,2);
}
const nameEl = document.createElement('div');
nameEl.innerHTML = `<div style="font-size:14px;font-weight:700;color:var(--text);">${t.display_name}</div>${t.username?`<div style="font-size:12px;color:var(--text3);">@${t.username}</div>`:''}${(t.subject_tags&&t.subject_tags.length)?`<div style="margin-top:3px;display:flex;flex-wrap:wrap;gap:4px;">${t.subject_tags.map(g=>`<span style="font-size:11px;font-weight:600;padding:1px 8px;border-radius:999px;background:#EFF6FF;color:#1D4ED8;">${g}</span>`).join('')}</div>`:''}`;
div.appendChild(avatarEl);
div.appendChild(nameEl);
    div.addEventListener('mouseover', function(){ this.style.background='var(--bg)'; });
    div.addEventListener('mouseout', function(){ this.style.background='#fff'; });
    div.addEventListener('click', function(){
      selectTeacher(t.id, t.display_name, t.username||'');
    });
    dd.appendChild(div);
  });
}

function filterTeacherList(q){
  const dd = document.getElementById('teacher-dropdown');
  dd.style.display = 'block';
  const base=_stuTag?_allTeachers.filter(t=>(t.subject_tags||[]).indexOf(_stuTag)>=0):_allTeachers;
  if(!q.trim()){renderTeacherDropdown(base);return;}
  const filtered = base.filter(t=>
    t.display_name.toLowerCase().includes(q.toLowerCase()) ||
    (t.username||'').toLowerCase().includes(q.toLowerCase())
  );
  renderTeacherDropdown(filtered);
}

var STU_SELECTED_TEACHER=null;
function selectTeacher(id, name, username){
  var _tt=(typeof _allTeachers!=='undefined'&&_allTeachers.find)?_allTeachers.find(function(x){return x.id===id;}):null;
  STU_SELECTED_TEACHER = {id, display_name:name, username, avatar_url:(_tt&&_tt.avatar_url)||''};
  document.getElementById('stu-teacher-search').value = name;
  document.getElementById('stu-teacher-select').value = id;
  document.getElementById('teacher-dropdown').style.display = 'none';
}

async function loginStudent(autoSid,auto){
  const sid=(auto&&autoSid)?String(autoSid):document.getElementById('stu-id').value.trim();
  const errEl=document.getElementById('stu-err');
  errEl.textContent='';
  if(!sid){errEl.textContent='กรุณากรอกเลขประจำตัว';return false;}
  if(!STU_SELECTED_TEACHER){errEl.textContent='กรุณาเลือกครูผู้สอนก่อน';return false;}
  if(!USE_SUPABASE){errEl.textContent='ต้องเชื่อมต่อ Supabase';return false;}
  try{
    // โหลดข้อมูลของครูคนที่เลือก
    const tid=STU_SELECTED_TEACHER.id;
    const {data:stuData,error:stuErr}=await SB.from('students').select('*').eq('id',sid).eq('teacher_id',tid).single();
    if(stuErr||!stuData){if(auto){try{sessionStorage.removeItem('tg_stu_sess');}catch(e){}STU_SELECTED_TEACHER=null;errEl.textContent='';return false;}errEl.textContent='ไม่พบรหัสนักเรียนนี้ในรายชื่อของ'+STU_SELECTED_TEACHER.display_name;return false;}
    // โหลด submissions ของนักเรียนคนนี้จากครูคนนี้
    const {data:subData}=await SB.from('submissions').select('*').eq('student_id',sid).eq('teacher_id',tid);
    const {data:hwData}=await SB.from('homeworks').select('*').eq('teacher_id',tid).eq('room',stuData.room).order('num');
    let _notes={};
    try{const nr=await SB.from('settings').select('value').eq('key','hw_notes_'+tid).maybeSingle();_notes=(nr&&nr.data&&nr.data.value)||{};}catch(e){}
    const _onl=await onlLoadForStudent(tid,stuData.room);
    const _cpub=await calcPubLoadForStudent(tid);
    const stuDB={
      online:_onl,calcpub:_cpub,
      student:{id:stuData.id,name:stuData.name,room:stuData.room},
      homeworks:(hwData||[]).map(r=>({num:r.num,title:r.title,subject:r.subject||'',maxScore:r.max_score||100,passScore:(r.pass_score==null?null:Number(r.pass_score)),deadline:r.deadline||'',fileUrl:r.file_url||'',fileName:r.file_name||'',room:r.room||'',term:r.term||1,note:r.note||_notes[_hwNoteKey(r.room||'',r.term||1,r.num)]||''})),
      submissions:{}
    };
    (subData||[]).forEach(r=>{
      // ใช้ r.term จาก DB ก่อน (เพราะ submissions มีคอลัมน์ term แล้ว)
      // ถ้าไม่มีค่อย fallback ไปหาจาก homework (กรองด้วย term ด้วยเพื่อกัน dup)
      const _rTerm = r.term || (stuDB.homeworks||[]).find(h=>h.num===r.hw_num&&h.room===(r.room||'')&&(h.term||1)===(r.term||1))?.term||1;
      stuDB.submissions[subKey(r.student_id,r.hw_num,r.room,_rTerm)]={
        sid:r.student_id,hwNum:r.hw_num,hwTitle:r.hw_title,room:r.room,
        score:r.score,maxScore:r.max_score||100,term:_rTerm,
        ts:r.submitted_at?new Date(r.submitted_at).toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'}):''
      };
    });
    _currentStuId=sid;
    _currentStuDB=stuDB;
    _currentStuTeacher=STU_SELECTED_TEACHER;
    try{sessionStorage.setItem('tg_stu_sess',JSON.stringify({sid:sid,teacher:STU_SELECTED_TEACHER,at:Date.now()}));}catch(e){}
    showScreen('s-stu');
    document.getElementById('stu-id').value='';
    // โชว์ modal เลือกเทอมเสมอ
    showTermSelectModal('student',(t)=>{ applyTermTheme(t); renderStudentView(stuDB.student,stuDB); });
    return true;
  }catch(e){if(!auto)errEl.textContent='เกิดข้อผิดพลาด: '+e.message;return false;}
}

function logout(){
  try{sessionStorage.removeItem('tg_stu_sess');}catch(e){}
  if(scanning)stopScan();
  _currentStuId=null;
  _currentStuDB=null;
  _currentStuTeacher=null;
  STU_SELECTED_TEACHER=null;
  CURRENT_TEACHER=null;
  if(USE_SUPABASE&&SB){SB.auth.signOut().catch(()=>{});}
  showScreen('s-login');
  // Reset student teacher dropdown on logout
  setTimeout(()=>{
    if(USE_SUPABASE) loadTeacherListForStudent();
  }, 300);
}

let _currentStuDB = null;   // temp DB for student view
let _currentStuTeacher = null; // teacher info for student view
let _stuTotalScore = 0, _stuTotalMax = 0; // คะแนนดิบปัจจุบันของนักเรียน ใช้กับตัวแปลงคะแนน
function calcGradeConversion(){
  const input=document.getElementById('grade-conv-input');
  const result=document.getElementById('grade-conv-result');
  if(!input||!result) return;
  const target=parseFloat(input.value);
  if(input.value===''||isNaN(target)||target<=0){
    result.innerHTML='';
    return;
  }
  if(!_stuTotalMax){
    result.innerHTML='';
    return;
  }
  const converted=(_stuTotalScore/_stuTotalMax)*target;
  const rounded=Math.round(converted*100)/100;
  result.innerHTML=`ถ้าคะแนนเต็มรวมคือ <b>${target}</b> คุณจะได้ <b style="color:var(--purple);font-size:16px;">${rounded}</b> คะแนน (จาก ${target})`;
}

// ===== ตัวละครประจำตัวนักเรียน (สุ่มคงที่จากรหัส + สุ่มใหม่ได้ เก็บในเครื่อง) =====
var STU_AVATARS=['🐱','🐶','🦊','🐼','🐨','🦁','🐯','🐸','🐵','🐰','🐻','🐧','🦄','🐙','🦉','🐢','🐳','🦋','🐝','🐞','🤖','👽','🦖','🐲'];
var STU_AV_N=39;
var STU_AV_COL=["#EA8A1A", "#A16207", "#EC4899", "#16A34A", "#EA580C", "#E879A0", "#F97316", "#8B5CF6", "#64748B", "#D97706", "#DC2626", "#5B7DB1", "#EC6FA0", "#6B7280", "#F97316", "#16A34A", "#3B82F6", "#D4A106", "#8B7FB8", "#6B7A99", "#EA8A1A", "#EC4899", "#E879A0", "#3B82F6", "#D4A106", "#DB5C8A", "#F97316", "#A16207", "#22A55A", "#475569", "#64748B", "#D9A404", "#EA8A1A", "#E11D74", "#A16207", "#D97706", "#5B6B8C", "#D4A106", "#E05A4F"];
function _stuMix(h,t,f){var a=[1,3,5].map(function(i){return parseInt(h.substr(i,2),16);}),b=[1,3,5].map(function(i){return parseInt(t.substr(i,2),16);});return '#'+a.map(function(v,i){var x=Math.round(v+(b[i]-v)*f);return (x<16?'0':'')+x.toString(16);}).join('');}
function _stuLum(h){var c=[1,3,5].map(function(i){var v=parseInt(h.substr(i,2),16)/255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];}
// ตัวละครที่ใช้จริง: ค่าที่สุ่มไว้บนเซิร์ฟเวอร์ → (ของเดิมในเครื่อง) → ค่าเริ่มต้นจากรหัส  ยูนิคอน (7) ได้จากการสุ่มเท่านั้น
var STU_UNI=7,_stuAvSrv={},_stuAvBusy=false;
function stuAvIdx(sid){
  var st=_stuAvSrv[_stuAvKey(sid)];
  if(st&&typeof st.idx==='number'&&st.idx>=0)return st.idx;
  var i=_stuHash('a'+stuAvatarSeed(sid))%STU_AV_N;
  return i===STU_UNI?STU_UNI+1:i;
}
function stuAvLeft(sid){var st=_stuAvSrv[_stuAvKey(sid)];return st&&typeof st.left==='number'?st.left:3;}
async function stuAvLoad(sid){
  var k=_stuAvKey(sid);
  if(_stuAvSrv[k]||!_currentStuTeacher)return;
  _stuAvSrv[k]={idx:null,left:3,loading:true};
  try{
    var r=await SB.rpc('get_my_avatar',{p_teacher:String(_currentStuTeacher.id),p_student:String(sid)});
    if(r.error)throw r.error;
    var d=r.data||{};
    _stuAvSrv[k]={idx:(typeof d.idx==='number'?d.idx:null),left:(typeof d.left==='number'?d.left:3)};
    if(_currentStuDB&&_currentStuId===sid)renderStudentView(_currentStuDB.student,_currentStuDB);
  }catch(e){delete _stuAvSrv[k];}
}

function stuAvTheme(sid){var base=STU_AV_COL[stuAvIdx(sid)]||'#7C3AED',c=base,n=0;while(1.05/(_stuLum(c)+0.05)<2.8&&n<8){c=_stuMix(c,'#000000',0.12);n++;}
  return {c1:c,c2:_stuMix(c,'#000000',0.22),tint:_stuMix(base,'#FFFFFF',0.78),page:_stuMix(base,'#FFFFFF',0.9),shadow:'rgba('+[1,3,5].map(function(i){return parseInt(c.substr(i,2),16);}).join(',')+',0.32)'};}
function stuApplyAvTheme(sid){var sl=document.getElementById('stu-score-slot');if(!sl)return;var t=stuAvTheme(sid);sl.style.setProperty('--term-hero','linear-gradient(135deg,'+t.c1+','+t.c2+')');sl.style.setProperty('--av-shadow',t.shadow);document.body.style.background=t.page;document.documentElement.style.background=t.page;}
var STU_AV_BG=[['#FDE68A','#F59E0B'],['#BFDBFE','#3B82F6'],['#FBCFE8','#EC4899'],['#BBF7D0','#22C55E'],['#DDD6FE','#8B5CF6'],['#FECACA','#EF4444'],['#A5F3FC','#06B6D4'],['#FED7AA','#F97316']];
function _stuHash(str){var h=2166136261;str=String(str);for(var i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
function _stuAvKey(sid){return 'tg_avatar_'+(_currentStuTeacher?_currentStuTeacher.id:'')+'_'+sid;}
function stuAvatarSeed(sid){var v=null;try{v=localStorage.getItem(_stuAvKey(sid));}catch(e){}return v!==null&&v!==''&&!isNaN(parseInt(v))?parseInt(v):_stuHash(sid);}
async function stuAvatarReroll(){
  var sid=_currentStuId;if(!sid||_stuAvBusy)return;
  var k=_stuAvKey(sid);
  if(stuAvLeft(sid)<=0){toast('วันนี้สุ่มครบ 3 ครั้งแล้ว พรุ่งนี้มาสุ่มใหม่นะ 🎲','warn');return;}
  _stuAvBusy=true;
  var btn=document.getElementById('stu-av-btn');if(btn)btn.style.opacity='.5';
  try{
    var r=await SB.rpc('roll_my_avatar',{p_teacher:String(_currentStuTeacher.id),p_student:String(sid)});
    if(r.error)throw r.error;
    var d=r.data||{};
    if(d.error==='limit'){_stuAvSrv[k]={idx:d.idx,left:0};toast('วันนี้สุ่มครบ 3 ครั้งแล้ว พรุ่งนี้มาสุ่มใหม่นะ 🎲','warn');}
    else{
      _stuAvSrv[k]={idx:d.idx,left:d.left};
      if(_currentStuDB)renderStudentView(_currentStuDB.student,_currentStuDB);
      if(d.rare)stuUnicornFx();
      else toast(d.left>0?'ได้ตัวละครใหม่แล้ว! วันนี้เหลือสุ่มได้อีก '+d.left+' ครั้ง':'ได้ตัวละครใหม่แล้ว! วันนี้สุ่มครบ 3 ครั้งแล้ว');
    }
  }catch(e){toast('สุ่มไม่สำเร็จ ลองใหม่อีกครั้ง','err');}
  finally{_stuAvBusy=false;var b2=document.getElementById('stu-av-btn');if(b2)b2.style.opacity='';}
}
// เอฟเฟกต์ตอนสุ่มได้ยูนิคอน (ตัวหายาก)
function stuUnicornFx(){
  _stuUniCss();
  var cols=['#ef4444','#f59e0b','#eab308','#22c55e','#06b6d4','#6366f1','#d946ef'],h='';
  for(var i=0;i<70;i++){
    h+='<i style="position:absolute;top:0;left:'+(Math.random()*100)+'%;width:'+(6+Math.random()*6)+'px;height:'+(10+Math.random()*8)+'px;background:'+cols[i%cols.length]+';border-radius:2px;animation:uniFall '+(2.2+Math.random()*1.8)+'s linear '+(Math.random()*1.2)+'s forwards;"></i>';
  }
  var old=document.getElementById('uni-fx');if(old)old.remove();
  var o=document.createElement('div');o.id='uni-fx';
  o.style.cssText='position:fixed;inset:0;z-index:9999;background:rgba(88,28,135,.55);display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:pointer;';
  o.innerHTML=h+'<div style="position:relative;text-align:center;animation:uniPop .6s ease-out both;">'
    +'<div style="font-size:26px;font-weight:900;color:#fff;text-shadow:0 2px 10px rgba(0,0,0,.4);">✨ สุ่มได้ตัวหายาก! ✨</div>'
    +'<div style="margin:14px auto;width:150px;height:150px;border-radius:50%;padding:6px;box-sizing:border-box;" class="uni-ring"><div style="width:100%;height:100%;border-radius:50%;background:#F3E8FF;display:flex;align-items:center;justify-content:center;"><img src="avatars/s08.png" alt="" style="width:86%;height:86%;object-fit:contain;"></div></div>'
    +'<div style="font-size:22px;font-weight:800;color:#fff;text-shadow:0 2px 8px rgba(0,0,0,.4);">🦄 ยูนิคอน</div>'
    +'<div style="font-size:13px;color:#F3E8FF;margin-top:6px;">แตะเพื่อปิด</div></div>';
  o.onclick=function(){o.remove();};
  document.body.appendChild(o);
  setTimeout(function(){if(o.parentNode)o.remove();},6000);
}
function _stuUniCss(){
  if(document.getElementById('uni-fx-css'))return;
  var st=document.createElement('style');st.id='uni-fx-css';
  st.textContent='@keyframes uniFall{0%{transform:translateY(-12vh) rotate(0);opacity:1}100%{transform:translateY(112vh) rotate(720deg);opacity:.9}}'
   +'@keyframes uniPop{0%{transform:scale(.3);opacity:0}60%{transform:scale(1.12);opacity:1}100%{transform:scale(1);opacity:1}}'
   +'@keyframes uniSpin{to{transform:rotate(360deg)}}@keyframes uniTw{0%,100%{opacity:.2;transform:scale(.6)}50%{opacity:1;transform:scale(1.1)}}'
   +'.uni-ring{background:conic-gradient(#ef4444,#f59e0b,#eab308,#22c55e,#06b6d4,#6366f1,#d946ef,#ef4444)!important;animation:uniSpin 3s linear infinite}';
  document.head.appendChild(st);
}
function stuAvatarHtml(sid,size,ring,badge){
  var ai=stuAvIdx(sid),em=STU_AVATARS[ai%STU_AVATARS.length],bg=[stuAvTheme(sid).tint],uni=(ai===STU_UNI),left=stuAvLeft(sid);
  if(uni)_stuUniCss();
  var inner='<img src="avatars/s'+(ai<9?'0':'')+(ai+1)+'.png" alt="" draggable="false" style="width:86%;height:86%;object-fit:contain;display:block;" onerror="this.outerHTML=this.getAttribute(\'data-em\')" data-em="'+em+'">';
  var face='<div style="width:100%;height:100%;border-radius:50%;background:'+bg[0]+';border:'+(uni?'0':'3px solid '+(ring||'#fff'))+';box-shadow:0 3px 10px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;font-size:'+Math.round(size*0.55)+'px;box-sizing:border-box;overflow:hidden;">'+inner+'</div>';
  var core=uni?'<div class="uni-ring" style="width:100%;height:100%;border-radius:50%;padding:4px;box-sizing:border-box;box-shadow:0 0 14px rgba(217,70,239,.55);"><div style="width:100%;height:100%;border-radius:50%;overflow:hidden;">'+face+'</div></div>'
    +'<span style="position:absolute;left:-4px;top:2px;font-size:'+Math.round(size*0.2)+'px;animation:uniTw 1.6s ease-in-out infinite;">✨</span><span style="position:absolute;right:2px;top:-6px;font-size:'+Math.round(size*0.16)+'px;animation:uniTw 1.6s ease-in-out .8s infinite;">✨</span>'
    :face;
  return '<div style="position:relative;width:'+size+'px;height:'+size+'px;flex:none;">'+core
    +(badge?'<div style="position:absolute;top:-6px;right:-6px;font-size:'+Math.round(size*0.34)+'px;">'+badge+'</div>':'')
    +'<button type="button" id="stu-av-btn" onclick="stuAvatarReroll()" title="สุ่มตัวละครใหม่ (เหลือ '+left+'/3 วันนี้)" style="position:absolute;right:-8px;bottom:-4px;min-width:'+Math.round(size*0.42)+'px;height:'+Math.round(size*0.42)+'px;border-radius:'+Math.round(size*0.21)+'px;border:2px solid #fff;background:'+(left>0?'#fff':'#E2E8F0')+';box-shadow:0 2px 6px rgba(0,0,0,.25);font-size:'+Math.round(size*0.2)+'px;font-weight:800;color:#475569;line-height:1;padding:0 '+Math.round(size*0.05)+'px;cursor:pointer;white-space:nowrap;">🎲'+left+'</button></div>';
}
function stuTeacherCardRender(){
  var box=document.getElementById('stu-teacher-slot');if(!box)return;
  var t=_currentStuTeacher,tn=t&&t.display_name?t.display_name:'',ta=t&&t.avatar_url?t.avatar_url:'';
  if(!tn){box.innerHTML='<div style="font-size:12px;color:var(--text3);">ครูผู้สอน</div>';return;}
  var size=(window.innerWidth||400)>=700?64:48;
  var tp=ta?'<img src="'+escapeHtml(ta)+'" alt="" style="width:'+size+'px;height:'+size+'px;border-radius:50%;object-fit:cover;border:2px solid var(--blue-light,#DBEAFE);flex:none;display:block;">'
    :'<div style="width:'+size+'px;height:'+size+'px;border-radius:50%;background:var(--blue-light,#DBEAFE);color:var(--blue-dark,#1D4ED8);font-weight:800;display:flex;align-items:center;justify-content:center;font-size:'+Math.round(size*0.45)+'px;flex:none;">'+escapeHtml((tn.replace(/^ครู/,'')||'ค').substring(0,1))+'</div>';
  // ตัดบรรทัดที่ช่องว่างแรก (ชื่อ / นามสกุล) ไม่ใช้ ...
  var parts=tn.trim().split(/\s+/),first=parts.shift()||'',rest=parts.join(' ');
  box.style.cursor='pointer';box.onclick=stuTeacherPopup;
  box.innerHTML=tp+'<div style="font-size:11px;color:var(--text3);">ครูผู้สอน</div><div style="font-size:12px;font-weight:800;color:var(--text);line-height:1.35;word-break:break-word;">'+escapeHtml(first)+(rest?'<br>'+escapeHtml(rest):'')+'</div>';
}

// สถานะผ่าน/ไม่ผ่านของงานที่ครูตั้งคะแนนผ่านไว้ (null = ไม่มีเกณฑ์ หรือยังไม่ส่ง)
function stuPassState(h,sub){
  if(!h||!sub||h.passScore===null||h.passScore===undefined)return null;
  const ms=Number(h.maxScore||sub.maxScore||100);
  const sc=(sub.score!==null&&sub.score!==undefined)?Number(sub.score):ms;
  return sc>=Number(h.passScore)?'pass':'fail';
}
function renderStudentView(s, stuDB){
  const db=stuDB||{student:s,homeworks:DB.homeworks,submissions:DB.submissions};
  stuTeacherCardRender();
  // render term tab bar + indicator สำหรับนักเรียน
  const stuTermBar=document.getElementById('stu-term-tab-bar');
  const allStuTerms=[...new Set((db.homeworks||[]).map(h=>h.term||1))].sort();
  if(stuTermBar){
    if(allStuTerms.length>1){
      stuTermBar.style.display='flex';
      stuTermBar.innerHTML=allStuTerms.map(t=>`<button class="term-tab${(DB.currentTerm||1)===t?' on':''}" data-term="${t}" onclick="setStudentTerm(${t})">เทอม ${t}</button>`).join('');
    } else {
      stuTermBar.style.display='none';
      stuTermBar.innerHTML='';
    }
  }
  onlRenderStudent(db.online);
  stuHelpRender();
  const curTerm=DB.currentTerm||1;
  const roomHWs=termHWs(db.homeworks).filter(h=>!h.room||h.room===s.room);
  const teacher = _currentStuTeacher;
  document.getElementById('stu-avatar').textContent=s.name.substring(0,2);
  document.getElementById('stu-display-name').textContent=s.name;
  document.getElementById('stu-display-room').textContent='ห้อง '+s.room+' · รหัส '+s.id;
  const done=roomHWs.filter(h=>db.submissions[subKey(s.id,h.num,h.room,h.term||1)]);
  const miss=roomHWs.filter(h=>!db.submissions[subKey(s.id,h.num,h.room,h.term||1)]);
  const pct=roomHWs.length?Math.round(done.length/roomHWs.length*100):0;
  const failHWs=done.filter(h=>stuPassState(h,db.submissions[subKey(s.id,h.num,h.room,h.term||1)])==='fail');
  try{stuRankRender(done.length,roomHWs.length,db);}catch(e){}

  // ===== รวมคะแนนทั้งหมดของนักเรียน =====
  // ชิ้นที่ส่งแล้วแต่ยังไม่มีคะแนนตัวเลข (แค่ติ๊กถูกว่าส่งแล้ว) ให้นับเป็นคะแนนเต็มของชิ้นนั้น
  // (ใช้หลักการเดียวกับหน้าครู/PDF export: ส่งแล้ว = ได้คะแนนเต็ม ถ้ายังไม่ได้ระบุคะแนนเจาะจง)
  const gradedHWs=done.filter(h=>{
    const sub=db.submissions[subKey(s.id,h.num,h.room,h.term||1)];
    return sub.score!==null && sub.score!==undefined;
  });
  const pendingCount=done.length-gradedHWs.length;
  const totalScore=done.reduce((sum,h)=>{
    const sub=db.submissions[subKey(s.id,h.num,h.room,h.term||1)];
    const ms=Number(h.maxScore||sub.maxScore||100);
    const sc=(sub.score!==null&&sub.score!==undefined)?Number(sub.score):ms;
    return sum+sc;
  },0);
  const totalMax=roomHWs.reduce((sum,h)=>sum+Number(h.maxScore||100),0); // คะแนนเต็มทุกชิ้นในห้อง
  const scorePct=totalMax?Math.round(totalScore/totalMax*100):0;
  // เก็บไว้ใช้ในตัวแปลงคะแนน (ทดลองเทียบเป็นคะแนนเต็มอื่น)
  _stuTotalScore=totalScore; _stuTotalMax=totalMax;

  // ── Term indicator banner ──
  const termLabel=curTerm===1?'☀️ ภาคเรียนที่ 1':'🍂 ภาคเรียนที่ 2';
  const termClass=curTerm===1?'t1':'t2';

  // ── ตรวจว่านักเรียนลงทะเบียนในเทอมนี้ไหม ──
  const allHWsInRoom=(db.homeworks||[]).filter(h=>!h.room||h.room===s.room);
  const hasAnyHWInThisTerm=allHWsInRoom.some(h=>(h.term||1)===curTerm);
  const hasHWInOtherTerm=allHWsInRoom.some(h=>(h.term||1)!==curTerm);

  if(!hasAnyHWInThisTerm && allHWsInRoom.length>0){
    // มีงานเทอมอื่นแต่ไม่มีเทอมนี้ → ไม่ได้ลงทะเบียนเทอมนี้
    var _ss=document.getElementById('stu-score-slot');if(_ss)_ss.innerHTML='';
    document.getElementById('stu-content').innerHTML=`
      <div class="term-indicator-banner ${termClass}">${termLabel}</div>
      <div style="text-align:center;padding:40px 20px;">
        <div style="font-size:52px;margin-bottom:16px;">📭</div>
        <div style="font-size:18px;font-weight:800;color:var(--text);margin-bottom:8px;">ไม่พบข้อมูลการเรียน</div>
        <div style="font-size:14px;color:var(--text2);line-height:1.6;">ท่านไม่ได้ลงทะเบียนเรียน<br>ในภาคเรียนที่ ${curTerm}</div>
        ${hasHWInOtherTerm?`<button onclick="setStudentTerm(${curTerm===1?2:1})" style="margin-top:20px;padding:12px 28px;border-radius:20px;border:none;background:var(--term-topbar);color:#fff;font-size:15px;font-weight:700;cursor:pointer;">ดูภาคเรียนที่ ${curTerm===1?2:1} แทน</button>`:''}
      </div>`;
    return;
  }

  // ===== ตัวละคร (มุมขวาบน) + กล่องคะแนนรวม + กล่องครูผู้สอน =====
  (function(){
    var ring=(done.length&&totalMax>=100)?gradeColor(calcGrade(scorePct)):'#fff';
    var bdg=(done.length&&done.length===roomHWs.length)?'🏅':'';
    try{stuAvLoad(s.id);}catch(e){}
    var av=document.getElementById('stu-topbar-avatar');if(av)av.innerHTML=stuAvatarHtml(s.id,(window.innerWidth||400)>=700?136:84,ring,bdg);
    stuApplyAvTheme(s.id);
    try{stuMediaRender();}catch(e){}
    var sl=document.getElementById('stu-score-slot');
    if(sl)sl.innerHTML='<div class="score-hero"><div class="score-hero-lbl">🏆 คะแนนรวมทั้งหมด</div>'
      +'<div class="score-hero-num">'+totalScore+'<span>/'+totalMax+'</span></div>'
      +'<div class="score-hero-sub">'+(done.length?('ได้ '+scorePct+'% · ส่งแล้ว '+done.length+' ชิ้น'+(pendingCount?' (รอตรวจ '+pendingCount+')':'')):'ยังไม่มีงานที่ส่ง')+'</div>'
      +(done.length&&totalMax>=100?'<div style="margin-top:8px;display:flex;align-items:center;justify-content:center;gap:8px;"><span style="font-size:12px;color:rgba(255,255,255,.85);">เกรด</span><span style="font-size:20px;font-weight:900;padding:2px 16px;border-radius:20px;color:'+gradeColor(calcGrade(scorePct))+';background:'+gradeBg(calcGrade(scorePct))+';">'+calcGrade(scorePct)+'</span></div>':(totalMax>0&&totalMax<100?'<div style="margin-top:6px;font-size:11px;color:rgba(255,255,255,.8);">คะแนนเต็มรวมยังไม่ถึง 100 ('+totalMax+'/100)</div>':''))
      +'</div>';
  })();
  let html=`<div class="term-indicator-banner ${termClass}">${termLabel}</div>
  ${totalMax?`<div class="card" style="margin-bottom:14px;">
    <div style="font-size:13px;font-weight:700;color:var(--text2);margin-bottom:8px;">🧮 ลองเทียบคะแนน</div>
    <div style="font-size:12px;color:var(--text3);margin-bottom:10px;">คะแนนดิบตอนนี้ของคุณคือ <b style="color:var(--purple);">${totalScore}/${totalMax}</b> — อยากรู้ว่าถ้าคะแนนเต็มรวมเปลี่ยนเป็นเท่าไหร่ คุณจะได้กี่คะแนน ลองกรอกด้านล่างได้เลย</div>
    <div style="display:flex;align-items:center;gap:8px;">
      <input type="number" id="grade-conv-input" inputmode="decimal" placeholder="เช่น 30" min="0"
        oninput="calcGradeConversion()" style="flex:1;margin:0;text-align:center;font-weight:700;">
      <span style="font-size:13px;color:var(--text3);">คะแนน</span>
    </div>
    <div id="grade-conv-result" style="margin-top:10px;font-size:14px;color:var(--text2);"></div>
  </div>`:''}
  ${failHWs.length?`<div style="margin-bottom:12px;padding:10px 14px;border-radius:12px;background:#FEF2F2;border:1.5px solid #FCA5A5;color:#B91C1C;font-size:13px;font-weight:700;line-height:1.5;">⚠️ ยังไม่ผ่านเกณฑ์ ${failHWs.length} ชิ้น: ${failHWs.map(h=>'ชิ้นที่ '+h.num).join(', ')}<div style="font-weight:400;font-size:12px;margin-top:2px;">ติดต่อครูเพื่อแก้ไข เมื่อครูปรับคะแนนจนถึงเกณฑ์แล้วจะขึ้นว่า "ผ่านแล้ว"</div></div>`:''}
  <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:14px;">
    <div class="scard" style="background:linear-gradient(135deg,#DCFCE7,#BBF7D0);border:1.5px solid #86EFAC;"><div class="snum" style="color:#16A34A;">${done.length}</div><div class="slbl">✅ ส่งแล้ว</div></div>
    <div class="scard" style="background:linear-gradient(135deg,#FEE2E2,#FECACA);border:1.5px solid #FCA5A5;"><div class="snum" style="color:#B91C1C;">${miss.length}</div><div class="slbl">❌ ยังไม่ส่ง</div></div>
  </div>
  <div class="card" style="margin-bottom:14px;"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><span style="font-size:14px;color:var(--text2);font-weight:600;">ความคืบหน้า</span><span style="font-size:16px;font-weight:700;color:${pct===100?'var(--green-dark)':'var(--blue)'};">${pct}%</span></div><div class="prog-bar" style="height:10px;"><div class="prog-fill" style="width:${pct}%;"></div></div></div>`;
  if(!roomHWs.length){html+='<div class="empty">ยังไม่มีรายการงาน</div>';}
  else{
  // จัดกลุ่มตามวิชา
  const subjects = {};
  roomHWs.forEach(h => {
    const subj = h.subject || 'ไม่ระบุวิชา';
    if(!subjects[subj]) subjects[subj] = [];
    subjects[subj].push(h);
  });

  Object.entries(subjects).forEach(([subj, hws]) => {
    const doneInSubj = hws.filter(h => db.submissions[subKey(s.id,h.num,h.room,h.term||1)]).length;
    const pctSubj = Math.round(doneInSubj/hws.length*100);
    const pctColor = pctSubj===100?'var(--green-dark)':pctSubj>=60?'var(--blue)':'var(--red)';

    html += `<div style="margin-bottom:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:8px;">
          <span style="font-size:13px;font-weight:800;color:var(--purple);background:var(--purple-light);padding:4px 12px;border-radius:20px;">📚 ${subj}</span>
        </div>
        <span style="font-size:13px;font-weight:700;color:${pctColor};">${doneInSubj}/${hws.length} (${pctSubj}%)</span>
      </div>
      <div style="height:4px;background:var(--bg);border-radius:2px;margin-bottom:10px;overflow:hidden;">
        <div style="height:100%;width:${pctSubj}%;background:${pctColor};border-radius:2px;transition:width .5s;"></div>
      </div>
      <div class="my-hw-card" style="margin-bottom:0;">`;

    hws.forEach(h => {
      const sub = db.submissions[subKey(s.id,h.num,h.room,h.term||1)];
      html += `<div class="my-hw-row" style="flex-wrap:wrap;gap:8px;">
        <div style="flex:1;min-width:0;">
          <div style="font-size:15px;font-weight:700;color:var(--text);">ชิ้นที่ ${h.num}: ${escapeHtml(h.title)}</div>
          ${h.note?`<div style="font-size:12px;color:#92400E;background:#FFFBEB;border:1px solid #FDE68A;border-radius:8px;padding:5px 9px;margin-top:5px;white-space:pre-wrap;word-break:break-word;">📝 ${escapeHtml(h.note)}</div>`:''}
          ${h.deadline?`<div style="font-size:11px;color:var(--text3);margin-top:2px;">กำหนดส่ง: ${new Date(h.deadline).toLocaleDateString('th-TH',{day:'numeric',month:'short',year:'2-digit'})}</div>`:''}
          ${h.fileUrl?`<a href="${h.fileUrl}" target="_blank" download="${h.fileName||'homework'}" style="display:inline-flex;align-items:center;gap:5px;margin-top:6px;padding:5px 12px;background:linear-gradient(135deg,var(--blue),var(--purple));color:#fff;border-radius:20px;font-size:12px;font-weight:700;text-decoration:none;box-shadow:0 2px 8px rgba(79,142,247,0.3);">⬇️ ดาวน์โหลดไฟล์งาน</a>`:''}
        </div>
        ${sub
          ? `<div class="hw-status-ok"${stuPassState(h,sub)==='fail'?' style="background:#FEE2E2;color:#B91C1C;"':''}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><path d="M8 12l3 3 5-5"/></svg>
              ${(sub.score!==null&&sub.score!==undefined?sub.score:authMaxScore(h,sub))+'/'+authMaxScore(h,sub)+' คะแนน'}
            </div>`
          : `<div class="hw-status-no">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/></svg>
              ยังไม่ส่ง
            </div>`
        }
        ${(function(){var ps=stuPassState(h,sub);if(!ps)return '';return ps==='fail'?'<div style="flex:0 0 100%;"><span style="display:inline-block;font-size:12px;font-weight:700;background:#FEE2E2;color:#B91C1C;padding:3px 10px;border-radius:20px;">ไม่ผ่าน · ต้องได้อย่างน้อย '+h.passScore+'</span></div>':'<div style="flex:0 0 100%;"><span style="display:inline-block;font-size:12px;font-weight:700;background:#DCFCE7;color:#15803D;padding:3px 10px;border-radius:20px;">ผ่านแล้ว ✓</span></div>';})()}
        ${sub?stuPartsHtml(db,s.id,h,sub.score):''}
      </div>`;
    });

    html += `</div></div>`;
  });
}
      
  document.getElementById('stu-content').innerHTML=html;
}
async function refreshStudentView(){
  if(!_currentStuId || !_currentStuTeacher) return;
  const tid = _currentStuTeacher.id;
  
  // โหลดทั้ง submissions และ homeworks
  const [subRes, hwRes] = await Promise.all([
    SB.from('submissions').select('*').eq('student_id', _currentStuId).eq('teacher_id', tid),
    SB.from('homeworks').select('*').eq('teacher_id',tid).eq('room',_currentStuDB.student.room).order('num')
  ]);
  let _nts={};
  try{const nr=await SB.from('settings').select('value').eq('key','hw_notes_'+tid).maybeSingle();_nts=(nr&&nr.data&&nr.data.value)||{};}catch(e){}

  // อัพเดต homeworks
  _currentStuDB.homeworks = (hwRes.data||[]).map(r=>({
    num:r.num, title:r.title, subject:r.subject||'', maxScore:r.max_score||100,passScore:(r.pass_score==null?null:Number(r.pass_score)),
    deadline:r.deadline||'', fileUrl:r.file_url||'', fileName:r.file_name||'', room:r.room||'', term:r.term||1, note:r.note||_nts[_hwNoteKey(r.room||'',r.term||1,r.num)]||''
  }));

  // อัพเดต submissions
  const subs = {};
  (subRes.data||[]).forEach(r => {
    const _rt=r.term||1;
    subs[subKey(r.student_id,r.hw_num,r.room,_rt)] = {
      sid:r.student_id, hwNum:r.hw_num, hwTitle:r.hw_title, term:_rt,
      room:r.room, score: r.score !== null && r.score !== undefined ? Number(r.score) : null, maxScore:r.max_score||100,
      ts:r.submitted_at ? new Date(r.submitted_at).toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'}) : ''
    };
  });
  _currentStuDB.submissions = subs;
  _currentStuDB.online = await onlLoadForStudent(tid,_currentStuDB.student.room);
  _currentStuDB.calcpub = await calcPubLoadForStudent(tid);

  renderStudentView(_currentStuDB.student, _currentStuDB);
}
/* ===== เหรียญระดับ (นักเรียน) จาก % การส่งงาน ===== */
var _RANKS=[['iron','Iron',0,'#6B7280'],['bronze','Bronze',20,'#B45309'],['silver','Silver',35,'#64748B'],['gold','Gold',50,'#B45309'],['platinum','Platinum',65,'#0F766E'],['diamond','Diamond',80,'#1D4ED8'],['ascendant','Ascendant',90,'#15803D'],['immortal','Immortal',95,'#BE185D'],['radiant','Radiant',100,'#B45309']];
var _rankOpen=false;
function stuRankIndex(pct){var k=0;_RANKS.forEach(function(r,i){if(pct>=r[2])k=i;});return k;}
function stuRankToggle(){_rankOpen=!_rankOpen;var e=document.getElementById('stu-rank-ladder'),b=document.getElementById('stu-rank-tg');if(e)e.style.display=_rankOpen?'grid':'none';if(b)b.textContent=_rankOpen?'ซ่อนเส้นทางเหรียญ ▴':'ดูเส้นทางเหรียญ ▾';}
function stuRankRender(done,total,db){
  var box=document.getElementById('stu-rank-box');if(!box)return;
  var off=db&&db.calcpub&&db.calcpub.__rank&&db.calcpub.__rank.off;
  if(off||total<3){box.innerHTML='';return;}
  var pct=Math.floor(done/total*100),i=stuRankIndex(pct),R=_RANKS[i],N=_RANKS[i+1];
  var img=function(r,w,extra){return '<img src="medals/'+r[0]+'.jpg" alt="'+r[1]+'" width="'+w+'" style="display:block;width:'+w+'px;height:auto;border-radius:14px;'+(extra||'')+'">';};
  var need=0;if(N){for(var n=1;n<=total-done;n++){if(Math.floor((done+n)/total*100)>=N[2]){need=n;break;}}}
  var prevT=R[2],nextT=N?N[2]:100,bar=N?Math.max(4,Math.min(100,Math.round((pct-prevT)/(nextT-prevT)*100))):100;
  var msg=!N?'ส่งครบทุกชิ้นแล้ว ยอดเยี่ยมที่สุด!':(i===0?'เริ่มต้นได้เลย ส่งงานชิ้นต่อไปเพื่อขึ้นขั้น':(need?'ส่งอีก '+need+' ชิ้น ขึ้น '+N[1]:'ใกล้ขึ้น '+N[1]+' แล้ว'));
  box.innerHTML='<div class="stu-card" style="margin:0 0 10px;padding:12px 14px;">'
   +'<div style="display:flex;gap:12px;align-items:center;">'
   +'<div style="flex:none;">'+img(R,104,i===8?'" class="rank-aura':'')+'</div>'
   +'<div style="flex:1;min-width:0;"><div style="font-size:11px;color:var(--text2);font-weight:700;">ระดับของฉัน</div>'
   +'<div style="font-size:22px;font-weight:800;color:'+R[3]+';line-height:1.2;">'+R[1]+'</div>'
   +'<div style="font-size:12px;color:var(--text2);">ส่งแล้ว '+done+' จาก '+total+' ชิ้น ('+pct+'%)</div>'
   +'<div style="height:9px;border-radius:5px;background:#E2E8F0;margin-top:7px;overflow:hidden;"><div style="height:100%;width:'+bar+'%;background:'+R[3]+';border-radius:5px;"></div></div>'
   +(N?'<div style="display:flex;justify-content:space-between;font-size:10px;color:#94A3B8;margin-top:2px;"><span>'+R[1]+' '+prevT+'%</span><span>'+N[1]+' '+nextT+'%</span></div>':'')
   +'<div style="font-size:13px;font-weight:700;margin-top:3px;">'+msg+'</div></div></div>'
   +'<button id="stu-rank-tg" onclick="stuRankToggle()" style="width:100%;margin-top:8px;padding:7px;border:none;border-radius:10px;background:#F1F5F9;color:#475569;font-size:12px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">'+(_rankOpen?'ซ่อนเส้นทางเหรียญ ▴':'ดูเส้นทางเหรียญ ▾')+'</button>'
   +'<div id="stu-rank-ladder" style="display:'+(_rankOpen?'grid':'none')+';grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:8px;">'
   +_RANKS.map(function(r,k){var on=k<=i;return '<div style="text-align:center;border-radius:12px;padding:4px 4px 6px;border:'+(k===i?'2px solid '+r[3]:'1px solid #E2E8F0')+';background:#fff;">'
      +'<div style="'+(on?'':'filter:grayscale(1);opacity:.45;')+'">'+img(r,84)+'</div>'
      +'<div style="font-size:12px;font-weight:800;margin-top:2px;color:'+(on?r[3]:'#94A3B8')+';">'+r[1]+'</div><div style="font-size:11px;color:#94A3B8;">'+r[2]+'%</div></div>';}).join('')
   +'</div></div>';
}
/* ===== แจ้งครู (นักเรียน -> ครู) ===== */
var _REQ_KINDS={score_missing:'ส่งงานแล้วแต่คะแนนไม่ขึ้น',score_wrong:'คะแนนไม่ถูกต้อง',late:'ขอส่งงานช้า / ส่งเพิ่ม',other:'เรื่องอื่น ๆ'};
function _reqTime(t){try{return new Date(t).toLocaleString('th-TH',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});}catch(e){return '';}}
function _reqStatusLabel(st){return st==='replied'?'<span style="color:#15803D;font-weight:800;">✅ ครูตอบแล้ว</span>':st==='closed'?'<span style="color:#64748B;font-weight:800;">ปิดเรื่องแล้ว</span>':'<span style="color:#D97706;font-weight:800;">⏳ รอครูตอบ</span>';}
function stuHelpRender(){
  var box=document.getElementById('stu-help-box');if(!box)return;
  box.innerHTML='<button onclick="stuReqOpen()" style="width:100%;padding:12px;margin-bottom:12px;border-radius:14px;border:1.5px solid #FDBA74;background:#FFF7ED;color:#C2410C;font-size:15px;font-weight:800;cursor:pointer;font-family:Sarabun,sans-serif;">📨 แจ้งครู <span id="stu-req-dot" style="display:none;background:#EF4444;color:#fff;font-size:11px;border-radius:20px;padding:1px 8px;margin-left:6px;">มีคำตอบ</span></button>';
  stuReqLoad().then(function(list){
    var seen=0;try{seen=parseInt(localStorage.getItem('tg_req_seen_'+_currentStuId))||0;}catch(e){}
    var has=(list||[]).some(function(r){return r.status!=='new'&&r.reply&&new Date(r.replied_at||0).getTime()>seen;});
    var d=document.getElementById('stu-req-dot');if(d)d.style.display=has?'inline-block':'none';
    stuNoticeLoad().then(function(nl){if(nl.some(function(n){return !n.read_at;})){var d2=document.getElementById('stu-req-dot');if(d2)d2.style.display='inline-block';}});
  });
}
async function stuNoticeLoad(){
  try{
    if(!_currentStuId||!_currentStuTeacher)return [];
    var r=await SB.rpc('get_my_notices',{p_teacher:_currentStuTeacher.id,p_student:_currentStuId});
    if(r.error)return [];
    return Array.isArray(r.data)?r.data:[];
  }catch(e){return [];}
}
async function stuReqLoad(){
  try{
    if(!_currentStuId||!_currentStuTeacher)return [];
    var r=await SB.rpc('get_my_requests',{p_teacher:_currentStuTeacher.id,p_student:_currentStuId});
    if(r.error)return [];
    return Array.isArray(r.data)?r.data:[];
  }catch(e){return [];}
}
async function stuReqOpen(){
  var ov=document.getElementById('stu-req-ov');
  if(!ov){ov=document.createElement('div');ov.id='stu-req-ov';ov.style.cssText='position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.55);display:flex;align-items:flex-end;justify-content:center;font-family:Sarabun,sans-serif;';ov.onclick=function(e){if(e.target===ov)ov.style.display='none';};document.body.appendChild(ov);}
  ov.style.display='flex';
  var hws=[];try{hws=termHWs(_currentStuDB.homeworks||[]).slice().sort(function(a,b){return a.num-b.num;});}catch(e){}
  ov.innerHTML='<div style="background:#fff;width:100%;max-width:520px;max-height:92vh;overflow:auto;border-radius:20px 20px 0 0;padding:16px 16px 24px;">'
   +'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;"><div style="font-size:17px;font-weight:800;">📨 แจ้งครู</div><button onclick="document.getElementById(\'stu-req-ov\').style.display=\'none\'" style="border:none;background:#F1F5F9;border-radius:10px;padding:6px 12px;font-weight:700;cursor:pointer;">ปิด</button></div>'
   +'<label style="font-size:13px;font-weight:700;">เรื่องที่แจ้ง</label>'
   +'<select id="sr-kind" style="width:100%;box-sizing:border-box;margin:4px 0 10px;">'+Object.keys(_REQ_KINDS).map(function(k){return '<option value="'+k+'">'+_REQ_KINDS[k]+'</option>';}).join('')+'</select>'
   +'<label style="font-size:13px;font-weight:700;">งานที่เกี่ยวข้อง (ถ้ามี)</label>'
   +'<select id="sr-hw" style="width:100%;box-sizing:border-box;margin:4px 0 10px;"><option value="">— ไม่ระบุ —</option>'+hws.map(function(h){return '<option value="'+h.num+'">ครั้งที่ '+h.num+' · '+escapeHtml(h.title||'')+'</option>';}).join('')+'</select>'
   +'<label style="font-size:13px;font-weight:700;">ข้อความถึงครู</label>'
   +'<textarea id="sr-msg" rows="4" maxlength="300" placeholder="เล่ารายละเอียดสั้น ๆ เช่น ส่งงานเมื่อวันที่... แต่คะแนนยังไม่ขึ้น" style="width:100%;box-sizing:border-box;margin:4px 0 10px;"></textarea>'
   +'<button id="sr-send" onclick="stuReqSend()" style="width:100%;padding:12px;font-size:15px;font-weight:800;border-radius:12px;border:none;cursor:pointer;font-family:Sarabun,sans-serif;background:linear-gradient(135deg,#F97316,#EA580C);color:#fff;">ส่งถึงครู</button>'
   +'<div id="sr-notices"></div>'
   +'<div style="font-size:14px;font-weight:800;margin:18px 0 8px;">ข้อความของฉัน</div><div id="sr-mine"><div style="color:#94A3B8;font-size:13px;">กำลังโหลด...</div></div></div>';
  stuNoticeRender();
  stuReqRenderMine();
}
async function stuNoticeRender(){
  var nl=await stuNoticeLoad(),el=document.getElementById('sr-notices');if(!el||!nl.length)return;
  el.innerHTML='<div style="font-size:14px;font-weight:800;margin:18px 0 8px;">ข้อความจากครู</div>'+nl.map(function(n){
    return '<div style="border:1.5px solid '+(n.read_at?'#E2E8F0':'#99F6E4')+';background:'+(n.read_at?'#fff':'#F0FDFA')+';border-radius:12px;padding:10px 12px;margin-bottom:8px;">'
     +(n.subject?'<div style="font-size:13px;font-weight:800;">'+escapeHtml(n.subject)+'</div>':'')
     +'<div style="font-size:13px;margin-top:2px;white-space:pre-wrap;word-break:break-word;">'+escapeHtml(n.body||'')+'</div>'
     +'<div style="font-size:11px;color:#94A3B8;margin-top:2px;">'+_reqTime(n.created_at)+'</div></div>';}).join('');
  if(nl.some(function(n){return !n.read_at;})){try{await SB.rpc('mark_notices_read',{p_teacher:_currentStuTeacher.id,p_student:_currentStuId});}catch(e){}var d=document.getElementById('stu-req-dot');if(d)d.style.display='none';}
}
async function stuReqRenderMine(){
  var list=await stuReqLoad(),el=document.getElementById('sr-mine');if(!el)return;
  if(!list.length){el.innerHTML='<div style="color:#94A3B8;font-size:13px;">ยังไม่เคยส่งข้อความ</div>';return;}
  el.innerHTML=list.map(function(r){
    return '<div style="border:1.5px solid #E2E8F0;border-radius:12px;padding:10px 12px;margin-bottom:8px;">'
     +'<div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;"><span style="font-weight:800;">'+escapeHtml(_REQ_KINDS[r.kind]||'เรื่องอื่น ๆ')+(r.hw_title?' · '+escapeHtml(r.hw_title):'')+'</span><span>'+_reqStatusLabel(r.status)+'</span></div>'
     +'<div style="font-size:13px;margin-top:4px;white-space:pre-wrap;word-break:break-word;">'+escapeHtml(r.message||'')+'</div>'
     +'<div style="font-size:11px;color:#94A3B8;margin-top:2px;">ส่งเมื่อ '+_reqTime(r.created_at)+'</div>'
     +(r.reply?'<div style="margin-top:6px;background:#ECFDF5;border-radius:10px;padding:8px 10px;font-size:13px;white-space:pre-wrap;word-break:break-word;"><b>ครูตอบ:</b> '+escapeHtml(r.reply)+'<div style="font-size:11px;color:#64748B;margin-top:2px;">'+_reqTime(r.replied_at)+'</div></div>':'')
     +'</div>';
  }).join('');
  try{var mx=0;list.forEach(function(r){if(r.replied_at)mx=Math.max(mx,new Date(r.replied_at).getTime());});localStorage.setItem('tg_req_seen_'+_currentStuId,String(mx));}catch(e){}
  var d=document.getElementById('stu-req-dot');if(d)d.style.display='none';
}
async function stuReqSend(){
  var msg=(document.getElementById('sr-msg').value||'').trim();
  if(!msg){toast('กรุณาพิมพ์ข้อความถึงครู','warn');return;}
  var kind=document.getElementById('sr-kind').value,hwSel=document.getElementById('sr-hw'),hwNum=hwSel.value?parseInt(hwSel.value):null;
  var hw=hwNum!=null?(_currentStuDB.homeworks||[]).filter(function(h){return h.num===hwNum;})[0]:null;
  var btn=document.getElementById('sr-send');if(btn){if(btn.disabled)return;btn.disabled=true;btn.textContent='กำลังส่ง...';}
  try{
    var r=await SB.rpc('submit_student_request',{p_teacher:_currentStuTeacher.id,p_student:_currentStuId,p_kind:kind,p_hw_num:hwNum,p_hw_title:hw?String(hw.title||'').slice(0,100):null,p_message:msg});
    if(r.error){var m=r.error.message||'';throw new Error(/too_many/.test(m)?'ส่งข้อความรอครูตอบครบ 5 เรื่องแล้ว กรุณารอครูตอบก่อน':m);}
    document.getElementById('sr-msg').value='';
    toast('ส่งถึงครูแล้ว ✅');
    await stuReqRenderMine();
  }catch(e){toast('ส่งไม่สำเร็จ: '+(e&&e.message||e),'err');}
  if(btn){btn.disabled=false;btn.textContent='ส่งถึงครู';}
}
/* ----- ฝั่งครู: กล่องข้อความ ----- */
var _inbox=[],_inboxFilter='all',_inboxTab='in',_tmUnread=0,_inboxStuNew=0;
async function refreshInboxBadge(){
  if(!USE_SUPABASE||!CURRENT_TEACHER)return;
  try{
    var r=await SB.from('student_requests').select('id',{count:'exact',head:true}).eq('teacher_id',CURRENT_TEACHER.id).eq('status','new');
    var n=r&&!r.error&&r.count?r.count:0;
    var r2=await SB.from('teacher_messages').select('id',{count:'exact',head:true}).eq('to_id',CURRENT_TEACHER.id).is('read_at',null);
    _tmUnread=r2&&!r2.error&&r2.count?r2.count:0;
    _inboxStuNew=n;n+=_tmUnread;
    if(document.getElementById('inbox-tabs'))inboxRenderTabs();
    ['inbox-badge','inbox-dash-badge'].forEach(function(i){var e=document.getElementById(i);if(e){e.textContent=n;e.style.display=n?'inline-block':'none';}});
  }catch(e){}
}
async function initInboxTab(){
  try{
    var r=await SB.from('student_requests').select('*').eq('teacher_id',CURRENT_TEACHER.id).order('created_at',{ascending:false}).limit(200);
    if(r.error)throw r.error;_inbox=r.data||[];
  }catch(e){_inbox=[];var el=document.getElementById('inbox-list');if(el)el.innerHTML='<div class="empty">โหลดข้อความไม่สำเร็จ (ยังไม่ได้สร้างตารางข้อความ?)</div>';inboxRenderTabs();tmLoad();return;}
  inboxRender();refreshInboxBadge();
  tmLoad();
}
function inboxSetFilter(f){_inboxFilter=f;inboxRender();}
function _mbItems(){
  var me=CURRENT_TEACHER.id,out=[],th=_tmThreads();
  if(_inboxTab==='in'){
    _inbox.forEach(function(r){out.push({t:r.created_at,kind:'stu',r:r,unread:r.status==='new'});});
    th.forEach(function(x){var rec=x.ms.filter(function(m){return m.to_id===me;});if(!rec.length)return;var l=rec[rec.length-1];out.push({t:l.created_at,kind:'tch',th:x,m:l,unread:x.unread>0});});
  }else{
    _inbox.forEach(function(r){if(r.reply)out.push({t:r.replied_at||r.created_at,kind:'stu-out',r:r});});
    var gm={};_sn.forEach(function(n){var k=n.created_at+'|'+n.body;(gm[k]=gm[k]||[]).push(n);});
    Object.keys(gm).forEach(function(k){var g=gm[k];out.push({t:g[0].created_at,kind:'sn-out',g:g});});
    th.forEach(function(x){var snt=x.ms.filter(function(m){return m.from_id===me;});if(!snt.length)return;var l=snt[snt.length-1];out.push({t:l.created_at,kind:'tch-out',th:x,m:l,grp:snt.filter(function(m){return m.created_at===l.created_at&&m.body===l.body;})});});
  }
  return out.sort(function(a,b){return a.t<b.t?1:a.t>b.t?-1:0;});
}
function inboxRender(){
  var f=document.getElementById('inbox-filter'),el=document.getElementById('inbox-list');if(!el)return;
  var items=_mbItems();
  if(f){
    if(_inboxTab==='in'){
      var un=items.filter(function(x){return x.unread;}).length;
      f.innerHTML=[['all','ทั้งหมด ('+items.length+')'],['unread','ยังไม่อ่าน/รอตอบ ('+un+')']].map(function(t){var on=_inboxFilter===t[0];return '<button onclick="inboxSetFilter(\''+t[0]+'\')" style="padding:6px 12px;border-radius:20px;border:1.5px solid '+(on?'#0D9488':'#CBD5E1')+';background:'+(on?'#0D9488':'#fff')+';color:'+(on?'#fff':'#334155')+';font-weight:700;font-size:12px;cursor:pointer;font-family:Sarabun,sans-serif;">'+t[1]+'</button>';}).join('');
      f.style.display='flex';
    }else f.style.display='none';
  }
  if(_inboxTab==='in'&&_inboxFilter==='unread')items=items.filter(function(x){return x.unread;});
  if(!items.length){el.innerHTML='<div class="empty">'+(_inboxTab==='in'?'ไม่มีข้อความ<br><span style="font-size:12px;">นักเรียนกด "แจ้งครู" หรือครูในโรงเรียนเดียวกันส่งมา จะขึ้นที่นี่</span>':'ยังไม่มีข้อความที่ส่ง')+'</div>';return;}
  var tag=function(txt,bg,fg){return '<span style="display:inline-block;font-size:10px;font-weight:700;padding:1px 7px;border-radius:6px;background:'+bg+';color:'+fg+';margin-right:4px;">'+txt+'</span>';};
  var STU=tag('นักเรียน','#FEF3C7','#92400E'),TCH=tag('ครู','#CCFBF1','#115E59');
  el.innerHTML=items.map(function(x){
    if(x.kind==='stu')return _inboxStuCard(x.r,STU);
    if(x.kind==='stu-out'){var r=x.r;return '<div class="card" style="padding:11px 14px;margin-bottom:8px;"><div style="display:flex;justify-content:space-between;gap:8px;"><div style="font-size:14px;font-weight:700;">ตอบ '+escapeHtml(r.student_name||r.student_id)+' <span style="font-weight:500;font-size:12px;color:var(--text2);">· '+escapeHtml(r.room||'')+'</span></div><div style="font-size:11px;color:#94A3B8;white-space:nowrap;">'+_reqTime(x.t)+'</div></div><div style="margin-top:3px;">'+STU+'<span style="font-size:12px;color:#C2410C;">'+escapeHtml(_REQ_KINDS[r.kind]||'เรื่องอื่น ๆ')+'</span></div><div style="font-size:13px;margin-top:4px;white-space:pre-wrap;word-break:break-word;">'+escapeHtml(r.reply)+'</div></div>';}
    if(x.kind==='sn-out'){var g=x.g,rd=g.filter(function(n){return n.read_at;}).length,rooms=[];g.forEach(function(n){if(n.room&&rooms.indexOf(n.room)<0)rooms.push(n.room);});
      var nm=g.map(function(n){return n.student_name||n.student_id;});
      return '<div class="card" style="padding:11px 14px;margin-bottom:8px;"><div style="display:flex;justify-content:space-between;gap:8px;"><div style="font-size:14px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">ถึง '+escapeHtml(nm.length>3?nm.slice(0,3).join(', ')+' และอีก '+(nm.length-3)+' คน':nm.join(', '))+' <span style="font-weight:500;font-size:12px;color:var(--text2);">'+escapeHtml(rooms.join(', '))+'</span></div><div style="font-size:11px;color:#94A3B8;white-space:nowrap;">'+_reqTime(x.t)+'</div></div>'
        +'<div style="margin:2px 0;">'+STU+(g[0].subject?'<span style="font-size:13px;font-weight:600;">'+escapeHtml(g[0].subject)+'</span>':'')+'</div>'
        +'<div style="font-size:13px;white-space:pre-wrap;word-break:break-word;">'+escapeHtml(g[0].body)+'</div>'
        +'<div style="display:flex;justify-content:space-between;margin-top:3px;"><span style="font-size:11px;color:#0D9488;">'+(rd===g.length?'✓✓ อ่านแล้ว':(rd?'อ่านแล้ว '+rd+'/'+g.length:'ส่งแล้ว'))+'</span><button onclick="snDelete('+JSON.stringify(g.map(function(n){return n.id;})).replace(/"/g,'&quot;')+')" style="border:none;background:none;color:#B91C1C;font-size:12px;cursor:pointer;font-family:Sarabun,sans-serif;">ลบ</button></div></div>';}
    var t=x.th,out=x.kind==='tch-out';
    var who=out?'ถึง '+x.th.others.map(_tmNm).join(', '):_tmNm(x.m.from_id);
    return '<div class="card" onclick="tmOpenThread(\''+t.id+'\')" style="padding:11px 14px;margin-bottom:8px;cursor:pointer;display:flex;gap:10px;align-items:flex-start;">'
      +'<div style="width:10px;padding-top:6px;">'+(x.unread?'<div style="width:10px;height:10px;border-radius:50%;background:#2563EB;"></div>':'')+'</div>'
      +'<div style="flex:1;min-width:0;"><div style="display:flex;justify-content:space-between;gap:8px;"><div style="font-size:14px;font-weight:'+(x.unread?'800':'700')+';overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+escapeHtml(who)+'</div><div style="font-size:11px;color:#94A3B8;white-space:nowrap;">'+_reqTime(x.t)+'</div></div>'
      +'<div style="margin:2px 0;">'+TCH+'<span style="font-size:13px;font-weight:'+(x.unread?'800':'600')+';">'+escapeHtml(t.subject)+'</span></div>'
      +'<div style="font-size:12px;color:var(--text2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+escapeHtml(x.m.body)+'</div>'
      +(out?'<div style="font-size:11px;color:#0D9488;margin-top:2px;">'+_tmRead(x.grp)+'</div>':'')
      +'</div></div>';
  }).join('');
}
function _inboxStuCard(r,STU){
    return '<div class="card" style="padding:12px 14px;margin-bottom:8px;">'
     +'<div style="display:flex;justify-content:space-between;gap:8px;"><div style="font-size:14px;font-weight:800;">'+escapeHtml(r.student_name||r.student_id)+' <span style="font-weight:500;font-size:12px;color:var(--text2);">· '+escapeHtml(r.room||'')+' · รหัส '+escapeHtml(r.student_id)+'</span></div><div style="font-size:12px;white-space:nowrap;">'+_reqStatusLabel(r.status)+'</div></div>'
     +'<div style="font-size:12px;color:#C2410C;font-weight:700;margin-top:2px;">'+STU+escapeHtml(_REQ_KINDS[r.kind]||'เรื่องอื่น ๆ')+(r.hw_title?' · ครั้งที่ '+r.hw_num+' '+escapeHtml(r.hw_title):'')+'</div>'
     +'<div style="font-size:14px;margin-top:6px;white-space:pre-wrap;word-break:break-word;">'+escapeHtml(r.message||'')+'</div>'
     +'<div style="font-size:11px;color:#94A3B8;margin-top:2px;">'+_reqTime(r.created_at)+'</div>'
     +(r.reply?'<div style="margin-top:6px;background:#ECFDF5;border-radius:10px;padding:8px 10px;font-size:13px;white-space:pre-wrap;word-break:break-word;"><b>ตอบแล้ว:</b> '+escapeHtml(r.reply)+'</div>':'')
     +(r.status==='closed'?'':'<textarea id="ir-'+r.id+'" rows="2" maxlength="300" placeholder="พิมพ์คำตอบถึงนักเรียน..." style="width:100%;box-sizing:border-box;margin-top:8px;">'+'</textarea>'
       +'<div style="display:flex;gap:8px;margin-top:6px;"><button onclick="inboxReply(\''+r.id+'\')" style="flex:2;padding:9px;border-radius:10px;border:none;background:#0D9488;color:#fff;font-weight:800;font-size:13px;cursor:pointer;font-family:Sarabun,sans-serif;">ตอบกลับ</button>'
       +'<button onclick="inboxClose(\''+r.id+'\')" style="flex:1;padding:9px;border-radius:10px;border:none;background:#F1F5F9;font-weight:700;font-size:13px;cursor:pointer;font-family:Sarabun,sans-serif;">ปิดเรื่อง</button></div>')
     +'<div style="text-align:right;margin-top:6px;"><button onclick="inboxDelete(\''+r.id+'\')" style="border:none;background:none;color:#B91C1C;font-size:12px;cursor:pointer;font-family:Sarabun,sans-serif;">ลบ</button></div>'
     +'</div>';
}
async function inboxReply(id){
  var t=document.getElementById('ir-'+id),txt=t?t.value.trim():'';
  if(!txt){toast('กรุณาพิมพ์คำตอบ','warn');return;}
  var r=await SB.from('student_requests').update({reply:txt,status:'replied',replied_at:new Date().toISOString()}).eq('id',id).eq('teacher_id',CURRENT_TEACHER.id);
  if(r.error){toast('ตอบไม่สำเร็จ: '+r.error.message,'err');return;}
  toast('ส่งคำตอบแล้ว ✅');initInboxTab();
}
async function inboxClose(id){
  var r=await SB.from('student_requests').update({status:'closed'}).eq('id',id).eq('teacher_id',CURRENT_TEACHER.id);
  if(r.error){toast('ไม่สำเร็จ: '+r.error.message,'err');return;}
  initInboxTab();
}
async function inboxDelete(id){
  if(!confirm('ลบข้อความนี้ถาวร? นักเรียนจะไม่เห็นข้อความนี้อีก'))return;
  var r=await SB.from('student_requests').delete().eq('id',id).eq('teacher_id',CURRENT_TEACHER.id);
  if(r.error){toast('ลบไม่สำเร็จ: '+r.error.message,'err');return;}
  initInboxTab();
}

/* ===== ข้อความครู ↔ ครู (โรงเรียนเดียวกัน) ===== */
var _TM_GROUPS=['ภาษาไทย','คณิตศาสตร์','วิทยาศาสตร์และเทคโนโลยี','สังคมศึกษา ศาสนา และวัฒนธรรม','สุขศึกษาและพลศึกษา','ศิลปะ','การงานอาชีพ','ภาษาต่างประเทศ','อื่น ๆ'];
var _sn=[],_tm=[],_tmNames={},_tmOpen=null,_tmColl=null,_tmSel={},_tmBusy=false;

// ===== ลายเซ็นครู (เก็บส่วนตัวในตาราง teacher_private: เห็นได้เฉพาะเจ้าของ) =====
var _SIG=null,_SIG_TID=null;
async function sigLoad(force){
  if(!USE_SUPABASE||!CURRENT_TEACHER)return null;
  if(_SIG_TID===CURRENT_TEACHER.id&&!force)return _SIG;
  try{
    var r=await SB.from('teacher_private').select('signature').eq('teacher_id',CURRENT_TEACHER.id).maybeSingle();
    _SIG=(r&&r.data&&r.data.signature)||null;_SIG_TID=CURRENT_TEACHER.id;
  }catch(e){}
  return _SIG;
}
function sigGet(){return (CURRENT_TEACHER&&_SIG_TID===CURRENT_TEACHER.id)?_SIG:null;}
function _sigSignHTML(sm){
  var name=escapeHtml((CURRENT_TEACHER&&CURRENT_TEACHER.display_name)||'................................'),sg=sigGet();
  if(!sg)return 'ลงชื่อ ................................................ ครูผู้สอน &nbsp;&nbsp; ('+name+')';
  return 'ลงชื่อ <span style="display:inline-block;position:relative;width:'+(sm?'40':'62')+'mm;height:1em;border-bottom:1px dotted #000;vertical-align:baseline;"><img src="'+sg+'" alt="" style="position:absolute;left:50%;bottom:0.5mm;transform:translateX(-50%);height:'+(sm?'9':'15')+'mm;max-width:'+(sm?'38':'60')+'mm;"></span> ครูผู้สอน &nbsp;&nbsp; ('+name+')';
}
// รูปถ่าย/สแกนลายเซ็น → ลบพื้นหลังกระดาษ ตัดขอบ ย่อ → PNG โปร่งใส
function sigProcessFile(file){
  return new Promise(function(res,rej){
    var url=URL.createObjectURL(file),img=new Image();
    img.onerror=function(){URL.revokeObjectURL(url);rej(new Error('เปิดรูปไม่ได้'));};
    img.onload=function(){
      try{
        var W=img.naturalWidth,H=img.naturalHeight,sc=Math.min(1,1000/Math.max(W,H));
        var w=Math.max(1,Math.round(W*sc)),h=Math.max(1,Math.round(H*sc));
        var c=document.createElement('canvas');c.width=w;c.height=h;
        var x=c.getContext('2d',{willReadFrequently:true});
        x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(img,0,0,w,h);URL.revokeObjectURL(url);
        var d=x.getImageData(0,0,w,h),p=d.data,n=w*h,lum=new Uint8Array(n),hist=new Uint32Array(256),i,v;
        for(i=0;i<n;i++){v=(p[i*4]*0.299+p[i*4+1]*0.587+p[i*4+2]*0.114)|0;lum[i]=v;hist[v]++;}
        var acc=0,bg=255;for(v=0;v<256;v++){acc+=hist[v];if(acc>=n*0.9){bg=v;break;}}
        bg=Math.max(bg,110);
        var hi=bg*0.86,lo=bg*0.5,minX=w,minY=h,maxX=-1,maxY=-1,ink=0;
        for(i=0;i<n;i++){
          var a=(hi-lum[i])/(hi-lo);a=a<0?0:a>1?1:a;
          p[i*4]=p[i*4]*0.6|0;p[i*4+1]=p[i*4+1]*0.6|0;p[i*4+2]=p[i*4+2]*0.6|0;p[i*4+3]=a*255;
          if(a>0.25){ink++;var px=i%w,py=(i/w)|0;if(px<minX)minX=px;if(px>maxX)maxX=px;if(py<minY)minY=py;if(py>maxY)maxY=py;}
        }
        if(ink<30||maxX<0){rej(new Error('ไม่พบลายเซ็นในรูป ลองถ่ายให้เห็นลายเซ็นชัดบนกระดาษขาว'));return;}
        if(ink>n*0.45){rej(new Error('รูปมีส่วนมืดมากเกินไป ลองถ่ายบนกระดาษขาวในที่สว่าง'));return;}
        x.putImageData(d,0,0);
        var m=8;minX=Math.max(0,minX-m);minY=Math.max(0,minY-m);maxX=Math.min(w-1,maxX+m);maxY=Math.min(h-1,maxY+m);
        var cw=maxX-minX+1,ch=maxY-minY+1,k=Math.min(1,700/cw);
        var o=document.createElement('canvas');o.width=Math.max(1,Math.round(cw*k));o.height=Math.max(1,Math.round(ch*k));
        o.getContext('2d').drawImage(c,minX,minY,cw,ch,0,0,o.width,o.height);
        var out=o.toDataURL('image/png');
        if(out.length>380000){rej(new Error('ไฟล์ลายเซ็นใหญ่เกินไป'));return;}
        res(out);
      }catch(e){rej(e);}
    };
    img.src=url;
  });
}
function sigRender(){
  var box=document.getElementById('profile-sig-box'),del=document.getElementById('profile-sig-del');if(!box)return;
  var sg=sigGet();
  box.innerHTML=sg?'<img src="'+sg+'" alt="ลายเซ็น" style="max-height:80px;max-width:100%;">':'ยังไม่มีลายเซ็น';
  if(del)del.style.display=sg?'':'none';
}
async function sigUpload(inp){
  var f=inp.files&&inp.files[0];inp.value='';if(!f)return;
  if(!/^image\//.test(f.type)){toast('กรุณาเลือกไฟล์รูปภาพ','warn');return;}
  showActionPopup('กำลังทำลายเซ็น...',f.name,'upload');
  try{
    var du=await sigProcessFile(f);
    var r=await SB.from('teacher_private').upsert({teacher_id:CURRENT_TEACHER.id,signature:du,updated_at:new Date().toISOString()},{onConflict:'teacher_id'});
    if(r.error)throw r.error;
    _SIG=du;_SIG_TID=CURRENT_TEACHER.id;sigRender();
    actionPopupDone('บันทึกลายเซ็นแล้ว','จะใส่ในเอกสาร PDF ที่มีช่องลงชื่อ','upload');
  }catch(e){closeActionPopup();toast('บันทึกลายเซ็นไม่สำเร็จ: '+(e&&e.message||e),'err');}
}
async function sigDelete(){
  if(!confirm('ลบลายเซ็นออกจากระบบ?'))return;
  try{
    var r=await SB.from('teacher_private').delete().eq('teacher_id',CURRENT_TEACHER.id);
    if(r.error)throw r.error;
    _SIG=null;_SIG_TID=CURRENT_TEACHER.id;sigRender();toast('ลบลายเซ็นแล้ว');
  }catch(e){toast('ลบไม่สำเร็จ: '+(e&&e.message||e),'err');}
}
function _profileSchoolInit(d){
  var s=document.getElementById('profile-school'),g=document.getElementById('profile-subject-group');
  if(!s||!g)return;
  s.value=d.school||'';
  g.innerHTML='<option value="">— ไม่ระบุ —</option>'+_TM_GROUPS.map(function(x){return '<option value="'+escapeHtml(x)+'"'+(x===d.subject_group?' selected':'')+'>'+escapeHtml(x)+'</option>';}).join('');
  var dl=document.getElementById('profile-school-list');
  if(dl)SB.rpc('list_schools').then(function(r){if(r&&!r.error&&r.data)dl.innerHTML=r.data.map(function(x){return '<option value="'+escapeHtml(x.school)+'"></option>';}).join('');}).catch(function(){});
}
function inboxRenderTabs(){
  var el=document.getElementById('inbox-tabs');if(!el)return;
  var mk=function(id,label,n){var on=_inboxTab===id;return '<button onclick="inboxSetTab(\''+id+'\')" style="flex:1;padding:9px 6px;border-radius:12px;border:1.5px solid '+(on?'#0D9488':'#CBD5E1')+';background:'+(on?'#0D9488':'#fff')+';color:'+(on?'#fff':'#334155')+';font-weight:800;font-size:13px;cursor:pointer;font-family:Sarabun,sans-serif;">'+label+(n?' <span style="background:#EF4444;color:#fff;border-radius:20px;padding:0 7px;font-size:11px;margin-left:3px;">'+n+'</span>':'')+'</button>';};
  el.innerHTML=mk('in','กล่องเข้า',_inboxStuNew+_tmUnread)+mk('out','ข้อความที่ส่ง',0);
  var sh=document.getElementById('inbox-stu-head'),sl=document.getElementById('inbox-list'),tc=document.getElementById('inbox-tch');
  var th=!!_tmOpen;
  el.style.display=th?'none':'flex';
  if(sh)sh.style.display=th?'none':'';if(sl)sl.style.display=th?'none':'';if(tc)tc.style.display=th?'':'none';
}
function inboxSetTab(t){_inboxTab=t;_tmOpen=null;inboxRenderTabs();inboxRender();}
async function tmLoad(){
  if(!USE_SUPABASE||!CURRENT_TEACHER)return;
  var el=document.getElementById('inbox-tch');
  try{
    var r=await SB.from('teacher_messages').select('*').order('created_at',{ascending:false}).limit(400);
    if(r.error)throw r.error;_tm=r.data||[];
    var me=CURRENT_TEACHER.id,ids={};
    _tm.forEach(function(m){ids[m.from_id]=1;ids[m.to_id]=1;});delete ids[me];
    var need=Object.keys(ids).filter(function(i){return !_tmNames[i];});
    if(need.length){var t=await SB.from('teachers').select('id,display_name').in('id',need);(t.data||[]).forEach(function(x){_tmNames[x.id]=x.display_name||'ครู';});}
  }catch(e){_tm=[];if(el)el.innerHTML='<div class="empty">โหลดข้อความครูไม่สำเร็จ</div>';}
  try{var sn=await SB.from('student_notices').select('*').eq('teacher_id',CURRENT_TEACHER.id).order('created_at',{ascending:false}).limit(300);_sn=(sn&&!sn.error&&sn.data)||[];}catch(e){_sn=[];}
  _tmUnread=_tm.filter(function(m){return m.to_id===CURRENT_TEACHER.id&&!m.read_at;}).length;
  var ids2={};_tm.forEach(function(m){if(m.to_id===CURRENT_TEACHER.id&&!m.read_at)ids2[m.thread_id]=1;});
  inboxRenderTabs();
  ['inbox-badge','inbox-dash-badge'].forEach(function(i){var e=document.getElementById(i);if(e){var n=_inboxStuNew+_tmUnread;e.textContent=n;e.style.display=n?'inline-block':'none';}});
  inboxRenderTabs();if(_tmOpen)tmRenderThread();else inboxRender();
}
function _tmNm(id){return _tmNames[id]||'ครู';}
function _tmThreads(){
  var me=CURRENT_TEACHER.id,map={};
  _tm.forEach(function(m){(map[m.thread_id]=map[m.thread_id]||[]).push(m);});
  return Object.keys(map).map(function(k){
    var ms=map[k].sort(function(a,b){return a.created_at<b.created_at?-1:a.created_at>b.created_at?1:0;});
    var o={};ms.forEach(function(m){o[m.from_id===me?m.to_id:m.from_id]=1;});
    var subj='';ms.forEach(function(m){if(!subj&&m.subject)subj=m.subject;});
    return {id:k,ms:ms,last:ms[ms.length-1],others:Object.keys(o),subject:subj||'(ไม่มีหัวเรื่อง)',unread:ms.filter(function(m){return m.to_id===me&&!m.read_at;}).length};
  }).sort(function(a,b){return a.last.created_at<b.last.created_at?1:-1;});
}
function _tmRead(msgs){var n=msgs.filter(function(m){return m.read_at;}).length;return n===msgs.length?'✓✓ อ่านแล้ว':(n?'อ่านแล้ว '+n+'/'+msgs.length:'ส่งแล้ว');}
function tmRender(){if(_tmOpen)tmRenderThread();else{inboxRenderTabs();inboxRender();}}
async function tmOpenThread(id){
  _tmOpen=id;inboxRenderTabs();tmRenderThread();
  var me=CURRENT_TEACHER.id;
  if(_tm.some(function(m){return m.thread_id===id&&m.to_id===me&&!m.read_at;})){
    var r=await SB.rpc('tm_mark_read',{p_thread:id});
    if(!r.error){var now=new Date().toISOString();_tm.forEach(function(m){if(m.thread_id===id&&m.to_id===me&&!m.read_at)m.read_at=now;});
      _tmUnread=_tm.filter(function(m){return m.to_id===me&&!m.read_at;}).length;refreshInboxBadge();}
  }
}
function tmRenderThread(){
  var el=document.getElementById('inbox-tch');if(!el)return;
  var me=CURRENT_TEACHER.id,t=_tmThreads().filter(function(x){return x.id===_tmOpen;})[0];
  if(!t){_tmOpen=null;inboxRenderTabs();return inboxRender();}
  var rows=[],seen={};
  t.ms.forEach(function(m){
    if(m.from_id===me){var k=m.created_at+'|'+m.body;if(seen[k]){seen[k].to.push(m);return;}var g={mine:true,m:m,to:[m]};seen[k]=g;rows.push(g);}
    else rows.push({mine:false,m:m,to:[m]});
  });
  var h='<div class="card" style="padding:12px 14px;margin-bottom:8px;">'
   +'<button onclick="tmBack()" style="border:none;background:none;color:#0D9488;font-weight:800;font-size:13px;cursor:pointer;padding:0;font-family:Sarabun,sans-serif;">‹ กลับ</button>'
   +'<div style="font-size:16px;font-weight:800;margin-top:4px;word-break:break-word;">'+escapeHtml(t.subject)+'</div>'
   +'<div style="font-size:12px;color:var(--text2);">'+escapeHtml(t.others.map(_tmNm).join(', '))+'</div></div>';
  h+=rows.map(function(g){
    var m=g.m;
    return '<div style="display:flex;justify-content:'+(g.mine?'flex-end':'flex-start')+';margin-bottom:8px;"><div style="max-width:88%;background:'+(g.mine?'#CCFBF1':'#fff')+';border:1px solid '+(g.mine?'#99F6E4':'#E2E8F0')+';border-radius:14px;padding:9px 12px;">'
     +'<div style="font-size:11px;color:#64748B;font-weight:700;">'+(g.mine?'คุณ'+(g.to.length>1?' → '+g.to.map(function(x){return _tmNm(x.to_id);}).join(', '):''):escapeHtml(_tmNm(m.from_id)))+' · '+_reqTime(m.created_at)+'</div>'
     +'<div style="font-size:14px;white-space:pre-wrap;word-break:break-word;margin-top:2px;">'+escapeHtml(m.body)+'</div>'
     +(g.mine?'<div style="font-size:11px;color:#0D9488;text-align:right;margin-top:3px;">'+_tmRead(g.to)+'</div>':'')
     +'</div></div>';
  }).join('');
  h+='<div class="card" style="padding:12px 14px;">'
   +'<textarea id="tm-reply" rows="3" maxlength="2000" placeholder="พิมพ์ข้อความตอบกลับ..." style="width:100%;box-sizing:border-box;padding:10px 12px;border:1.5px solid #E2E8F0;border-radius:12px;font-family:inherit;font-size:14px;"></textarea>'
   +'<div style="display:flex;gap:8px;margin-top:8px;"><button id="tm-reply-btn" onclick="tmReply()" style="flex:3;padding:11px;border-radius:10px;border:none;background:#0D9488;color:#fff;font-weight:800;font-size:14px;cursor:pointer;font-family:Sarabun,sans-serif;">ตอบกลับ</button>'
   +'<button onclick="tmHide()" style="flex:1;padding:11px;border-radius:10px;border:none;background:#FEE2E2;color:#B91C1C;font-weight:700;font-size:13px;cursor:pointer;font-family:Sarabun,sans-serif;">ลบ</button></div></div>';
  el.innerHTML=h;
}
function tmBack(){_tmOpen=null;inboxRenderTabs();inboxRender();}
async function tmReply(){
  if(_tmBusy)return;
  var t=_tmThreads().filter(function(x){return x.id===_tmOpen;})[0];if(!t)return;
  var txt=(document.getElementById('tm-reply').value||'').trim();
  if(!txt){toast('กรุณาพิมพ์ข้อความ','warn');return;}
  _tmBusy=true;var b=document.getElementById('tm-reply-btn');if(b)b.disabled=true;
  var r=await SB.rpc('tm_send',{p_to:t.others,p_subject:t.subject==='(ไม่มีหัวเรื่อง)'?'':t.subject,p_body:txt,p_thread:t.id});
  _tmBusy=false;
  if(r.error){toast('ส่งไม่สำเร็จ: '+r.error.message,'err');if(b)b.disabled=false;return;}
  toast('ส่งแล้ว ✅');await tmLoad();
}
async function tmHide(){
  if(!_tmOpen||!confirm('ลบบทสนทนานี้ออกจากกล่องของคุณ? (อีกฝ่ายยังเห็นอยู่)'))return;
  var r=await SB.rpc('tm_hide_thread',{p_thread:_tmOpen});
  if(r.error){toast('ลบไม่สำเร็จ: '+r.error.message,'err');return;}
  _tmOpen=null;await tmLoad();
}
function tmCloseCompose(){var m=document.getElementById('tm-compose');if(m)m.remove();}
var _tmMode='tch',_tmMe=null,_tmStuSel={};
async function tmCompose(mode){
  tmCloseCompose();
  _tmMode=mode||'tch';_tmSel={};_tmStuSel={};_tmColl=null;_tmMe=null;
  var ov=document.createElement('div');ov.id='tm-compose';
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9100;display:flex;align-items:flex-end;justify-content:center;';
  ov.onclick=function(e){if(e.target===ov)tmCloseCompose();};
  ov.innerHTML='<div style="background:#fff;border-radius:24px 24px 0 0;width:100%;max-width:480px;max-height:92vh;overflow-y:auto;padding:20px 18px 28px;"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;"><div style="font-size:17px;font-weight:800;">✏️ เขียนข้อความ</div><button onclick="tmCloseCompose()" aria-label="ปิด" style="width:32px;height:32px;border-radius:50%;border:1.5px solid #E2E8F0;background:#fff;cursor:pointer;font-size:16px;">✕</button></div><div id="tm-modes" style="display:flex;gap:6px;margin-bottom:12px;"></div><div id="tm-cbody"></div></div>';
  document.body.appendChild(ov);
  await tmComposeMode(_tmMode);
}
async function tmComposeMode(m){
  _tmMode=m;
  var md=document.getElementById('tm-modes');if(!md)return;
  var mk=function(id,label){var on=_tmMode===id;return '<button onclick="tmComposeMode(\''+id+'\')" style="flex:1;padding:9px 6px;border-radius:12px;border:1.5px solid '+(on?'#0D9488':'#CBD5E1')+';background:'+(on?'#0D9488':'#fff')+';color:'+(on?'#fff':'#334155')+';font-weight:800;font-size:13px;cursor:pointer;font-family:Sarabun,sans-serif;">'+label+'</button>';};
  md.innerHTML=mk('tch','ถึงครู')+mk('stu','ถึงนักเรียน');
  var box=document.getElementById('tm-cbody');if(!box)return;
  var fields=function(){return '<input type="text" id="tm-subj" maxlength="120" placeholder="หัวข้อ" style="width:100%;box-sizing:border-box;margin-bottom:8px;">'
    +'<textarea id="tm-body" rows="5" maxlength="'+(_tmMode==='stu'?1000:2000)+'" placeholder="พิมพ์ข้อความ..." style="width:100%;box-sizing:border-box;padding:10px 12px;border:1.5px solid #E2E8F0;border-radius:12px;font-family:inherit;font-size:14px;"></textarea>'
    +'<button id="tm-send-btn" onclick="tmSend()" style="width:100%;padding:13px;border-radius:12px;border:none;background:#0D9488;color:#fff;font-weight:800;font-size:15px;cursor:pointer;font-family:Sarabun,sans-serif;margin-top:10px;">ส่งข้อความ</button>';};
  if(_tmMode==='stu'){
    var rooms=[...new Set((DB.students||[]).filter(function(s){return !s.status||s.status==='active';}).map(function(s){return s.room;}).filter(Boolean))].sort(function(x,y){return x.localeCompare(y,'th',{numeric:true});});
    if(!rooms.length){box.innerHTML='<div style="font-size:13px;color:#64748B;padding:12px 0;">ยังไม่มีรายชื่อนักเรียนในระบบ</div>';return;}
    box.innerHTML='<div style="font-size:12px;font-weight:700;color:#64748B;margin-bottom:4px;">ห้อง</div>'
      +'<select id="tm-room" onchange="tmRenderPick()" style="width:100%;margin-bottom:8px;">'+rooms.map(function(r){return '<option value="'+escapeHtml(r)+'">'+escapeHtml(r)+'</option>';}).join('')+'</select>'
      +'<div style="font-size:12px;font-weight:700;color:#64748B;margin-bottom:4px;">ถึง <span id="tm-sel-n"></span> <button type="button" onclick="tmPickAllRoom()" style="border:none;background:none;color:#0D9488;font-weight:800;font-size:12px;cursor:pointer;font-family:Sarabun,sans-serif;">เลือกทั้งห้อง</button></div>'
      +'<div id="tm-pick" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;max-height:170px;overflow-y:auto;"></div>'+fields();
    tmRenderPick();return;
  }
  box.innerHTML='<div style="text-align:center;padding:24px;color:#64748B;">กำลังโหลดรายชื่อครู...</div>';
  if(!_tmMe){var me=await SB.from('teachers').select('school').eq('id',CURRENT_TEACHER.id).single();_tmMe=(me&&me.data)||{};}
  if(_tmMode!=='tch')return;
  if(!(_tmMe.school||'').trim()){
    box.innerHTML='<div style="font-size:16px;font-weight:800;margin-bottom:6px;">ยังไม่ได้ตั้งชื่อโรงเรียน</div><div style="font-size:13px;color:#64748B;margin-bottom:14px;">ใส่ชื่อโรงเรียนในโปรไฟล์ก่อน ระบบจะแสดงเฉพาะครูที่อยู่โรงเรียนเดียวกัน</div><button onclick="tmCloseCompose();showProfileModal();" style="width:100%;padding:12px;border-radius:12px;border:none;background:#0D9488;color:#fff;font-weight:800;font-size:14px;cursor:pointer;font-family:Sarabun,sans-serif;">ไปตั้งค่าโปรไฟล์</button>';
    return;
  }
  if(!_tmColl){var r=await SB.rpc('list_colleagues');_tmColl=(r&&!r.error&&r.data)||[];}
  if(_tmMode!=='tch')return;
  if(!_tmColl.length){
    box.innerHTML='<div style="font-size:16px;font-weight:800;margin-bottom:6px;">ยังไม่มีครูโรงเรียนเดียวกัน</div><div style="font-size:13px;color:#64748B;">ชวนเพื่อนครูสมัครและใส่ชื่อโรงเรียนให้ตรงกับ "'+escapeHtml(_tmMe.school)+'" แล้วจะขึ้นรายชื่อที่นี่</div>';
    return;
  }
  var groups=[];_tmColl.forEach(function(c){var g=c.subject_group||'ไม่ระบุกลุ่มสาระ';if(groups.indexOf(g)<0)groups.push(g);});
  box.innerHTML='<div style="font-size:12px;font-weight:700;color:#64748B;margin-bottom:4px;">กลุ่มสาระ ('+escapeHtml(_tmMe.school)+')</div>'
   +'<select id="tm-grp" onchange="tmRenderPick()" style="width:100%;margin-bottom:8px;"><option value="">ทั้งหมด</option>'+groups.map(function(g){return '<option value="'+escapeHtml(g)+'">'+escapeHtml(g)+'</option>';}).join('')+'</select>'
   +'<div style="font-size:12px;font-weight:700;color:#64748B;margin-bottom:4px;">ถึง <span id="tm-sel-n"></span></div>'
   +'<div id="tm-pick" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;max-height:150px;overflow-y:auto;"></div>'+fields();
  tmRenderPick();
}
function tmPickAllRoom(){
  var room=(document.getElementById('tm-room')||{}).value;
  var list=(DB.students||[]).filter(function(s){return s.room===room&&(!s.status||s.status==='active');});
  var all=list.every(function(s){return _tmStuSel[s.id];});
  list.forEach(function(s){if(all)delete _tmStuSel[s.id];else _tmStuSel[s.id]=1;});
  tmRenderPick();
}
function tmRenderPick(){
  var el=document.getElementById('tm-pick');if(!el)return;
  var chip=function(on,fn,label){return '<button type="button" onclick="'+fn+'" style="padding:7px 12px;border-radius:20px;border:1.5px solid '+(on?'#0D9488':'#CBD5E1')+';background:'+(on?'#CCFBF1':'#fff')+';font-weight:700;font-size:13px;cursor:pointer;font-family:Sarabun,sans-serif;color:#0F172A;">'+(on?'✓ ':'')+escapeHtml(label)+'</button>';};
  var n;
  if(_tmMode==='stu'){
    var room=(document.getElementById('tm-room')||{}).value;
    var list=(DB.students||[]).filter(function(s){return s.room===room&&(!s.status||s.status==='active');}).sort(function(x,y){return String(x.id).localeCompare(String(y.id),'th',{numeric:true});});
    el.innerHTML=list.map(function(s){return chip(_tmStuSel[s.id],"tmToggleStu('"+String(s.id).replace(/'/g,"\\'")+"')",s.name||s.id);}).join('')||'<div style="font-size:12px;color:#94A3B8;">ไม่มีนักเรียนในห้องนี้</div>';
    n=Object.keys(_tmStuSel).length;
  }else{
    var g=(document.getElementById('tm-grp')||{}).value||'';
    var l2=_tmColl.filter(function(c){return !g||(c.subject_group||'ไม่ระบุกลุ่มสาระ')===g;});
    el.innerHTML=l2.map(function(c){return chip(_tmSel[c.id],"tmTogglePick('"+c.id+"')",c.display_name||'ครู');}).join('')||'<div style="font-size:12px;color:#94A3B8;">ไม่มีครูในกลุ่มนี้</div>';
    n=Object.keys(_tmSel).length;
  }
  var s=document.getElementById('tm-sel-n');if(s)s.textContent=n?'(เลือก '+n+' คน)':'(แตะชื่อเพื่อเลือก)';
}
function tmToggleStu(id){if(_tmStuSel[id])delete _tmStuSel[id];else _tmStuSel[id]=1;tmRenderPick();}
function tmTogglePick(id){if(_tmSel[id])delete _tmSel[id];else _tmSel[id]=1;tmRenderPick();}
async function tmSend(){
  if(_tmBusy)return;
  var subj=(document.getElementById('tm-subj').value||'').trim(),body=(document.getElementById('tm-body').value||'').trim();
  if(!body){toast('กรุณาพิมพ์ข้อความ','warn');return;}
  var b=document.getElementById('tm-send-btn');
  if(_tmMode==='stu'){
    var ids=Object.keys(_tmStuSel);
    if(!ids.length){toast('เลือกนักเรียนอย่างน้อย 1 คน','warn');return;}
    _tmBusy=true;if(b)b.disabled=true;
    var rows=ids.map(function(id){var s=(DB.students||[]).filter(function(x){return String(x.id)===id;})[0]||{};return {teacher_id:CURRENT_TEACHER.id,student_id:id,student_name:s.name||null,room:s.room||null,subject:subj.slice(0,120),body:body.slice(0,1000)};});
    var r0=await SB.from('student_notices').insert(rows);
    _tmBusy=false;
    if(r0.error){toast('ส่งไม่สำเร็จ: '+r0.error.message,'err');if(b)b.disabled=false;return;}
    tmCloseCompose();toast('ส่งถึงนักเรียน '+ids.length+' คนแล้ว ✅');_inboxTab='out';await tmLoad();return;
  }
  var to=Object.keys(_tmSel);
  if(!to.length){toast('เลือกผู้รับอย่างน้อย 1 คน','warn');return;}
  _tmBusy=true;if(b)b.disabled=true;
  var r=await SB.rpc('tm_send',{p_to:to,p_subject:subj,p_body:body});
  _tmBusy=false;
  if(r.error){toast('ส่งไม่สำเร็จ: '+r.error.message,'err');if(b)b.disabled=false;return;}
  to.forEach(function(i){if(!_tmNames[i]){var c=_tmColl.filter(function(x){return x.id===i;})[0];if(c)_tmNames[i]=c.display_name;}});
  tmCloseCompose();toast('ส่งข้อความแล้ว ✅');await tmLoad();
}
async function snDelete(ids){
  if(!confirm('ลบข้อความนี้? นักเรียนจะไม่เห็นข้อความนี้อีก'))return;
  var r=await SB.from('student_notices').delete().in('id',ids).eq('teacher_id',CURRENT_TEACHER.id);
  if(r.error){toast('ลบไม่สำเร็จ: '+r.error.message,'err');return;}
  await tmLoad();
}
/* ===== ช่องทางเรียนออนไลน์ ===== */
var _onl=[];
function onlSafeUrl(u){
  u=String(u||'').trim();if(!u)return '';
  if(!/^[a-z][a-z0-9+.-]*:/i.test(u))u='https://'+u.replace(/^\/+/,'');
  try{var x=new URL(u);if(x.protocol!=='https:'&&x.protocol!=='http:')return '';if(!x.hostname||x.hostname.indexOf('.')<0)return '';return x.href;}catch(e){return '';}
}
async function onlLoadForStudent(tid,room){
  try{
    var r=await SB.from('settings').select('value').eq('key','online_links_'+tid).maybeSingle();
    var v=r&&r.data&&r.data.value;
    if(!Array.isArray(v))return [];
    return v.filter(function(x){return x&&onlSafeUrl(x.url)&&(!x.room||x.room===room);});
  }catch(e){return [];}
}
async function calcPubLoadForStudent(tid){
  try{
    var r=await SB.from('settings').select('value').eq('key','online_links_pub_'+tid).maybeSingle();
    var v=r&&r.data&&r.data.value;
    return (v&&typeof v==='object'&&!Array.isArray(v))?v:{};
  }catch(e){return {};}
}
// บรรทัดคะแนนรายส่วนของนักเรียน (ถ้าครูเปิดให้ดู)
function stuPartsHtml(db,sid,h,score){
  var pub=db&&db.calcpub;var e=pub&&pub[_calcKey(h.room||'',h.term||1,h.num)];
  var vals=e&&e.s&&e.s[sid];if(!vals||!e.p)return '';
  var fmt=function(x){return String(Math.round(x*100)/100);};
  var sum=0,rows=[];
  e.p.forEach(function(pt,i){var v=vals[i];if(v===null||v===undefined)return;sum+=v;rows.push('<span style="display:inline-block;margin:2px 10px 0 0;">'+escapeHtml(pt.n||('ส่วนที่ '+(i+1)))+' <b>'+fmt(v)+'/'+fmt(pt.w)+'</b></span>');});
  if(!rows.length)return '';
  var tot=(score!==null&&score!==undefined)?Number(score):Math.floor(sum+0.5+1e-9);
  var rnd=Math.abs(sum-tot)>1e-9?' → ปัดเป็น <b>'+tot+'</b>':'';
  return '<div style="flex-basis:100%;font-size:12px;color:#475569;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:6px 9px;">'+rows.join('')+'<div style="margin-top:2px;color:#64748B;">รวม '+fmt(sum)+rnd+'</div></div>';
}
function onlRenderStudent(list){
  var box=document.getElementById('stu-online-box');if(!box)return;
  list=(list||[]).filter(function(x){return onlSafeUrl(x.url);});
  if(!list.length){box.innerHTML='';return;}
  box.innerHTML='<div style="background:#fff;border:1.5px solid #BFDBFE;border-radius:16px;padding:12px;margin-bottom:12px;">'
   +'<div style="font-size:14px;font-weight:800;color:#1D4ED8;margin-bottom:8px;">💻 เรียนออนไลน์</div>'
   +list.map(function(x){
      return '<a href="'+escapeHtml(onlSafeUrl(x.url))+'" target="_blank" rel="noopener noreferrer" style="display:block;text-decoration:none;margin-bottom:8px;padding:12px 14px;border-radius:12px;background:linear-gradient(135deg,#0EA5E9,#2563EB);color:#fff;">'
       +'<div style="font-size:15px;font-weight:800;">▶ '+escapeHtml(x.title||'เข้าเรียนออนไลน์')+'</div>'
       +(x.note?'<div style="font-size:12px;opacity:.92;margin-top:3px;white-space:pre-wrap;">'+escapeHtml(x.note)+'</div>':'')
       +'</a>';
   }).join('')+'</div>';
}
async function initOnlineTab(){
  var sel=document.getElementById('onl-room');
  if(sel){var rooms=(DB.rooms||[]).filter(Boolean);sel.innerHTML='<option value="">ทุกห้อง</option>'+rooms.map(function(r){return '<option value="'+escapeHtml(r)+'">'+escapeHtml(r)+'</option>';}).join('');}
  try{
    if(USE_SUPABASE&&CURRENT_TEACHER){var r=await SB.from('settings').select('value').eq('key','online_links_'+CURRENT_TEACHER.id).maybeSingle();_onl=(r&&r.data&&Array.isArray(r.data.value))?r.data.value:[];}
  }catch(e){}
  onlRenderList();
}
function onlRenderList(){
  var el=document.getElementById('onl-list');if(!el)return;
  if(!_onl.length){el.innerHTML='<div class="empty">ยังไม่มีช่องทางเรียนออนไลน์</div>';return;}
  el.innerHTML=_onl.map(function(x,i){
    return '<div class="card" style="padding:12px 14px;margin-bottom:8px;">'
     +'<div style="font-size:15px;font-weight:800;">'+escapeHtml(x.title||'(ไม่มีชื่อ)')+'</div>'
     +'<div style="font-size:12px;color:var(--blue);word-break:break-all;margin:2px 0;">'+escapeHtml(x.url)+'</div>'
     +'<div style="font-size:12px;color:var(--text2);">👥 '+(x.room?'ห้อง '+escapeHtml(x.room):'ทุกห้อง')+(x.note?' · '+escapeHtml(x.note):'')+'</div>'
     +'<div style="display:flex;gap:8px;margin-top:8px;">'
     +'<a href="'+escapeHtml(onlSafeUrl(x.url))+'" target="_blank" rel="noopener noreferrer" style="flex:1;text-align:center;text-decoration:none;padding:9px;border-radius:10px;background:#EFF6FF;color:#1D4ED8;font-weight:700;font-size:13px;">เปิดทดสอบ</a>'
     +'<button onclick="onlDelete('+i+')" style="padding:9px 14px;border-radius:10px;border:none;background:#FEE2E2;color:#B91C1C;font-weight:700;font-size:13px;cursor:pointer;font-family:Sarabun,sans-serif;">ลบ</button>'
     +'</div></div>';
  }).join('');
}
async function onlSave(){
  var title=document.getElementById('onl-title').value.trim(),url=onlSafeUrl(document.getElementById('onl-url').value),room=document.getElementById('onl-room').value,note=document.getElementById('onl-note').value.trim();
  if(!url){toast('ลิงก์ไม่ถูกต้อง (ต้องเป็นลิงก์เว็บ เช่น https://meet.google.com/...)','warn');return;}
  if(!title)title='เข้าเรียนออนไลน์';
  var btn=document.getElementById('onl-save-btn');if(btn){if(btn.disabled)return;btn.disabled=true;}
  var next=_onl.concat([{id:'o'+Date.now().toString(36),title:title,url:url,room:room,note:note}]);
  try{
    await sbSaveSettings('online_links',next);_onl=next;
    ['onl-title','onl-url','onl-note'].forEach(function(i){document.getElementById(i).value='';});
    onlRenderList();toast('เพิ่มช่องทางเรียนออนไลน์แล้ว ✅');
  }catch(e){toast('บันทึกไม่สำเร็จ: '+(e&&e.message||e),'err');}
  if(btn)btn.disabled=false;
}
async function onlDelete(i){
  var x=_onl[i];if(!x)return;
  if(!confirm('ลบช่องทาง "'+(x.title||'')+'" ?\nนักเรียนจะไม่เห็นลิงก์นี้อีก'))return;
  var next=_onl.filter(function(_,k){return k!==i;});
  try{await sbSaveSettings('online_links',next);_onl=next;onlRenderList();toast('ลบแล้ว');}catch(e){toast('ลบไม่สำเร็จ: '+(e&&e.message||e),'err');}
}
function showAP(id,btn){
  // Feature flag gate
  if(id==='attend') {
    if(!checkFeatureGate('attendance','เช็คชื่อ')) return;
  }
  // sync sidebar nav items
  ['scan','dash','media','manage','attend','calendar','online','inbox','grade','sgs'].forEach(function(p){
    var sn = document.getElementById('snav-'+p);
    if(sn) sn.classList.toggle('on', p===id||(p==='dash'&&id==='scan'));
  });
  // ซ่อนทุก page
  document.querySelectorAll('#s-admin .page').forEach(p=>{
    p.classList.remove('on');
    p.style.display='none';
  });
  document.querySelectorAll('.bnav-btn').forEach(b=>b.classList.remove('on'));
  // แสดง page ที่เลือก — ใช้ทั้ง class + inline style เผื่อ CSS override
  const targetPage = document.getElementById('ap-'+id);
  if(targetPage){ targetPage.classList.add('on'); targetPage.style.display='block'; }
  var _bn=document.getElementById('bnav-dash');
  if(id==='scan'){if(_bn)_bn.classList.add('on');}else if(btn){btn.classList.add('on');}
  if(id==='dash') renderDashboard();
  if(id==='manage') renderManage();
  if(id==='attend'){ openAttGrid(); }
  if(id==='calendar') initCalendarTab();
  if(id==='online') initOnlineTab();
  if(id==='media') initMediaTab();
  if(id==='inbox') initInboxTab();
  if(id==='grade'){
    var _gel=document.getElementById('ap-grade-content');
    if(_gel) _gel.innerHTML=renderGradeTab();
    // attach grade-room-btn events
    setTimeout(function(){document.querySelectorAll('.grb').forEach(function(b){b.onclick=function(){openGradeStats(this.dataset.r);};});},100);
  }
  if(id==='sgs-import'){ openSGSImport(); return; }
  if(id==='sgs-config'){ openSGSConfig(); return; }
  if(id==='sgs'){
    _sgsTargetId='sgs-content-main';
    // เพิ่ม room selector ด้านบน
    var sgsHdr=document.getElementById('sgs-room-selector');
    if(!sgsHdr){
      var sgsMain=document.getElementById('sgs-content-main');
      if(sgsMain&&sgsMain.parentElement){
        var sel=document.createElement('div');sel.id='sgs-room-selector';
        sel.style.cssText='margin-bottom:12px;';
        var rooms=(DB&&DB.rooms)||[];
        sel.innerHTML='<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">'
          +'<span style="font-size:13px;font-weight:700;color:#475569;">ห้อง:</span>'
          +rooms.map(function(r){return '<button class="sgs-room-tab" data-room="'+r+'" style="padding:6px 14px;border-radius:20px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;border:1.5px solid '+(r===_sgsRoom?'#2563EB':'#E2E8F0')+';background:'+(r===_sgsRoom?'#2563EB':'#fff')+';color:'+(r===_sgsRoom?'#fff':'#475569')+';">'+r+'</button>';}).join('')
          +'</div>';
        sgsMain.parentElement.insertBefore(sel,sgsMain);
        sel.addEventListener('click',function(e){var b=e.target.closest('.sgs-room-tab');if(b)_sgsSwitchRoom(b.dataset.room);});
      }
    } else {
      // อัพเดต active state
      sgsHdr.querySelectorAll('.sgs-room-tab').forEach(function(b){
        var r=b.textContent.trim();
        b.style.background=r===_sgsRoom?'#2563EB':'#fff';
        b.style.color=r===_sgsRoom?'#fff':'#475569';
        b.style.borderColor=r===_sgsRoom?'#2563EB':'#E2E8F0';
      });
    }
    openSGSTo('sgs-content-main');
  }
}

function ts(){return new Date().toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'});}

let hwAutoSaveTimer=null;

function populateScanSelects(){
  populateHWDropdown();
  const ss=document.getElementById('hw-subj-input');
  if(ss)ss.innerHTML=getSubjectNames().map(n=>`<option>${n}</option>`).join('');
  const saved=lsGet('hw_current');
  // ใช้ค่าที่จำไว้ได้ก็ต่อเมื่อเป็นห้องเดียวกับที่กำลังเลือกอยู่ตอนนี้เท่านั้น
  // (ป้องกันคะแนนเต็มของห้องอื่นเล็ดลอดมาใช้กับห้องปัจจุบัน เพราะ "เลขที่งาน" ซ้ำกันได้ข้ามห้อง)
  if(saved && saved.room===_hwRoom){
    if(document.getElementById('hw-num-input'))document.getElementById('hw-num-input').value=saved.num||'';
    if(document.getElementById('hw-title-input'))document.getElementById('hw-title-input').value=saved.title||'';
    if(ss&&saved.subject)ss.value=saved.subject;
    const msEl=document.getElementById('hw-maxscore-input');
    if(msEl&&saved.maxScore)msEl.value=saved.maxScore;
  } else if(DB.homeworks.length){
    const roomHWs=termHWs().filter(h=>!_hwRoom||h.room===_hwRoom);
    const h=roomHWs[0]||DB.homeworks[0];
    if(document.getElementById('hw-num-input'))document.getElementById('hw-num-input').value=h.num;
    if(document.getElementById('hw-title-input'))document.getElementById('hw-title-input').value=h.title;
    if(ss)ss.value=h.subject;
    const msEl2=document.getElementById('hw-maxscore-input');
    if(msEl2)msEl2.value=h.maxScore||100;
  }
  updateConflictWarn();
}

async function onHWFieldChange(){
  const badge=document.getElementById('hw-save-badge');
  if(badge)badge.style.display='none';
  clearTimeout(hwAutoSaveTimer);
  hwAutoSaveTimer=setTimeout(async()=>{
    const num=parseInt(document.getElementById('hw-num-input').value);
    const title=document.getElementById('hw-title-input').value.trim();
    const subject=document.getElementById('hw-subj-input').value;
    const maxScore=parseInt(document.getElementById('hw-maxscore-input').value)||100;
    if(!num||!title)return;
    // ตรวจ plan limit ถ้าเป็นงานใหม่
    const isNewHWAutoSave=!_hwFind(h=>h.num===num&&h.room===_hwRoom);
    if(isNewHWAutoSave){const autoSaveLimit=checkPlanLimit('homework');if(!autoSaveLimit.ok){toast(autoSaveLimit.msg,'warn');return;}}
    await sbAddHomework({num,title,subject,maxScore,room:_hwRoom});
    lsSet('hw_current',{num,title,subject,maxScore,room:_hwRoom});
    if(badge){badge.style.display='';setTimeout(()=>badge.style.display='none',2000);}
    updateConflictWarn();
  },600);
}

function updateConflictWarn(){
  const num=parseInt(document.getElementById('hw-num-input')?.value);
  const title=document.getElementById('hw-title-input')?.value.trim();
  const warn=document.getElementById('hw-conflict-warn');
  if(!warn)return;
  const existing=num&&_hwFind(h=>h.num===num&&h.room===_hwRoom);
  if(existing&&title&&existing.title!==title){warn.textContent=`⚠️ งานครั้งที่ ${num} มีอยู่แล้ว: "${existing.title}" — จะถูกแทนที่เมื่อบันทึก`;warn.style.display='block';}
  else{warn.style.display='none';}
}


function _normBarcode(s){
  if(!s) return String(s);
  s=s.replace(/[๐-๙]/g,function(c){return c.charCodeAt(0)-3664;});
  var m={'ๅ':'1','/':'2','-':'3','ภ':'4','ถ':'5','ุ':'6','ึ':'7','ค':'8','ต':'9','จ':'0','=':'1','!':'1','@':'2','#':'3','%':'5','^':'6','&':'7','*':'8','(':'9',')':'0'};
  if(!/^\d+$/.test(s)) s=s.split('').map(function(c){return m[c]||c;}).join('');
  return s.trim();
}

async function recordScan(sid, scoreOverride){
  sid=_normBarcode(sid);
  if(!checkFeatureGate('barcode_scan','สแกนบาร์โค้ด', false)) return;
  const hwNum=parseInt(document.getElementById('hw-num-input').value)||1;
  const hwTitle=document.getElementById('hw-title-input').value.trim()||'ชิ้นที่ '+hwNum;
  const formMaxScore=parseInt(document.getElementById('hw-maxscore-input')?.value)||100;
  let score=null;
  if(scoreOverride!==undefined&&scoreOverride!==null&&scoreOverride!==''){
    score=parseFloat(scoreOverride);
  } else {
    // อ่านจาก scan-score-input ก่อน (UI ใหม่)
    const scanScoreEl=document.getElementById('scan-score-input');
    if(scanScoreEl&&scanScoreEl.value!==''){
      score=parseFloat(scanScoreEl.value);
    } else {
      // fallback: manual-score เดิม
      const scoreEl=document.getElementById('manual-score');
      if(scoreEl&&scoreEl.value!==''){score=parseFloat(scoreEl.value);scoreEl.value='';}
    }
  }
  const stu=DB.students.find(s=>s.id===sid);
  // ใช้คะแนนเต็มจากข้อมูลชิ้นงานจริง (ตรงห้อง+เลขที่งาน) เป็นหลักเสมอ ไม่เชื่อค่าที่ค้างอยู่ในฟอร์ม/localStorage
  // เพราะ "เลขที่งาน" ซ้ำกันได้ข้ามห้อง ค่าเต็มที่ค้างมาจากห้องอื่นอาจไม่ตรงกับชิ้นงานจริงที่กำลังตรวจ
  const hwRecord = stu ? (DB.homeworks.find(h=>h.num===hwNum && h.room===stu.room && (h.term||1)===(DB.currentTerm||1))) : null;
  const maxScore = hwRecord ? (hwRecord.maxScore||100) : formMaxScore;
  const _scanTerm = hwRecord ? (hwRecord.term||1) : (DB.currentTerm||1);
  const key=subKey(sid,hwNum,stu?stu.room:'',_scanTerm);
  const log=document.getElementById('scan-log');
  const empty=log.querySelector('.empty');
  if(empty)empty.remove();
  const item=document.createElement('div');
  item.className='log-item';

  if(!stu){
    item.innerHTML=`<div class="log-main"><div>รหัส <b>${sid}</b></div><div class="log-sub">ไม่พบในระบบ</div></div><span class="badge b-err">ไม่พบ</span>`;
    log.prepend(item);
    toast('ไม่พบรหัส '+sid,'err');
  } else if(stu.status&&stu.status!=='active'){
    item.innerHTML=`<div class="log-main"><div style="font-weight:700;">${escapeHtml(stu.name)}</div><div class="log-sub">สถานะ: ${(STU_ST_LABEL&&STU_ST_LABEL[stu.status])||escapeHtml(stu.status)} — ไม่บันทึกคะแนน</div></div><span class="badge b-err">งดบันทึก</span>`;
    log.prepend(item);
    toast(stu.name+' สถานะ '+((STU_ST_LABEL&&STU_ST_LABEL[stu.status])||stu.status)+' ไม่บันทึกคะแนน','warn');
  } else if(!hwRecord){
    item.innerHTML=`<div class="log-main"><div style="font-weight:700;">${escapeHtml(stu.name)} <span class="room-pill">${escapeHtml(stu.room)}</span></div><div class="log-sub">ห้องนี้ไม่มีงานครั้งที่ ${hwNum} ในเทอม ${DB.currentTerm||1} — สร้างงานในหน้า จัดการข้อมูล → งาน ก่อน</div></div><span class="badge b-err">ไม่มีงาน</span>`;
    log.prepend(item);
    toast(stu.room+' ไม่มีงานครั้งที่ '+hwNum+' ในเทอมนี้ — ไม่บันทึก','err');
  } else if(score!==null&&!isNaN(score)&&score>maxScore){
    // กันคะแนนเกินคะแนนเต็ม (เช่น 19/18) ซึ่งเกิดจากพิมพ์ผิดหรือคะแนนเต็มที่ใช้ตอนกรอกไม่ตรงกับชิ้นงานจริง
    item.innerHTML=`<div class="log-main"><div style="font-weight:700;">${escapeHtml(stu.name)}</div><div class="log-sub">คะแนน ${score} เกินคะแนนเต็ม ${maxScore} ของชิ้นที่ ${hwNum}</div></div><span class="badge b-err">เกินคะแนนเต็ม</span>`;
    log.prepend(item);
    toast(`คะแนน ${score} เกินคะแนนเต็ม (${maxScore}) กรุณาตรวจสอบก่อนบันทึก`,'err');
  } else if(DB.submissions[key]&&scoreOverride===undefined){
    item.innerHTML=`<div class="log-main"><div style="font-weight:700;">${escapeHtml(stu.name)}</div><div class="log-sub">งานชิ้นที่ ${hwNum} ส่งซ้ำ</div></div><span class="badge b-dup">ซ้ำ</span>`;
    log.prepend(item);
    toast(stu.name+' ส่งงานนี้แล้ว','warn');
  } else {
    const now=ts();
    const scoreText=score!==null&&!isNaN(score)?score:maxScore; // ไม่กรอก → เต็ม maxScore
    try {
      await sbRecordSubmission({sid,hwNum,hwTitle,room:stu.room,score:scoreText,maxScore,term:_scanTerm});
      const scoreBadge=scoreText!==null?` · <b style="color:var(--purple);">${scoreText}/${maxScore||100}</b>`:'';
      item.innerHTML=`<div class="log-main"><div style="font-weight:700;">${escapeHtml(stu.name)} <span class="room-pill">${escapeHtml(stu.room)}</span></div><div class="log-sub">ชิ้นที่ ${hwNum}: ${escapeHtml(hwTitle)}${scoreBadge} · ${now}</div></div><span class="badge b-ok">✓ บันทึก</span>`;
      log.prepend(item);
      toast('บันทึก '+stu.name+(scoreText!==null?' ('+scoreText+'/'+maxScore+')':'')+'✅');
playScanSuccess();
      showScanSuccessPopup(stu.name, hwNum, hwTitle, scoreText, maxScore);
      stopScan();
    } catch(e) {
      item.innerHTML=`<div class="log-main"><div style="font-weight:700;">${escapeHtml(stu.name)}</div><div class="log-sub">บันทึกไม่สำเร็จ: ${escapeHtml(e.message)}</div></div><span class="badge b-err">Error</span>`;
      log.prepend(item);
      toast('บันทึกไม่สำเร็จ: '+e.message,'err');
    }
  }
  document.getElementById('scan-count').textContent=log.querySelectorAll('.log-item').length+' รายการ';
}

function onManualIdInput(raw){
  const box=document.getElementById('manual-id-suggestions');
  if(!box) return;
  const q=(raw||'').trim().toLowerCase();
  const roomFilter=document.getElementById('scan-room-filter')?.value||'';
  if(!q){
    // ยังไม่ได้พิมพ์อะไร: ถ้าเลือกห้องไว้แล้ว โชว์รายชื่อทั้งห้องให้เลือกได้เลย (ไม่ต้องพิมพ์)
    if(!roomFilter){box.style.display='none';box.innerHTML='';return;}
    const roomList=DB.students.filter(s=>s.room===roomFilter).sort((a,b)=>a.name.localeCompare(b.name,'th'));
    if(!roomList.length){box.style.display='none';box.innerHTML='';return;}
    box.innerHTML=roomList.map(s=>`<div class="manual-suggest-item" onclick="selectManualStudent('${s.id}')">
      <div><div class="manual-suggest-name">${escapeHtml(s.name)}</div><div style="font-size:11px;color:var(--text3);">🪪 ${escapeHtml(s.id)}</div></div>
      <div class="manual-suggest-meta">${escapeHtml(s.room||'-')}</div>
    </div>`).join('');
    box.style.display='block';
    return;
  }
  // ถ้าพิมพ์รหัสตรงกับนักเรียนแบบเป๊ะแล้ว ไม่ต้องโชว์ dropdown ให้กด Enter ยืนยันได้เลยเหมือนเดิม
  const exactId=DB.students.find(s=>s.id.toLowerCase()===q&&(!roomFilter||s.room===roomFilter));
  if(exactId){box.style.display='none';box.innerHTML='';return;}
  let matches=DB.students.filter(s=>
    (!roomFilter||s.room===roomFilter) &&
    (s.id.toLowerCase().includes(q)||s.name.toLowerCase().includes(q))
  ).slice(0,8);
  if(!matches.length){
    box.innerHTML='<div class="manual-suggest-empty">ไม่พบนักเรียนที่ตรงกับ "'+escapeHtml(raw)+'"</div>';
    box.style.display='block';
    return;
  }
  box.innerHTML=matches.map(s=>`<div class="manual-suggest-item" onclick="selectManualStudent('${s.id}')">
    <div><div class="manual-suggest-name">${escapeHtml(s.name)}</div><div style="font-size:11px;color:var(--text3);">🪪 ${escapeHtml(s.id)}</div></div>
    <div class="manual-suggest-meta">${escapeHtml(s.room||'-')}</div>
  </div>`).join('');
  box.style.display='block';
}
function hideManualSuggestions(){
  const box=document.getElementById('manual-id-suggestions');
  if(box) box.style.display='none';
}
function selectManualStudent(sid){
  const input=document.getElementById('manual-id');
  const s=DB.students.find(x=>x.id===sid);
  if(input) input.value=sid;
  hideManualSuggestions();
  const scoreInput=document.getElementById('manual-score');
  if(scoreInput) scoreInput.focus();
}
function submitManual(){
  const input=document.getElementById('manual-id');
  const v=(input.value||'').trim();
  if(!v) return;
  const roomFilter=document.getElementById('scan-room-filter')?.value||'';
  // 1) ตรงกับรหัสนักเรียนแบบเป๊ะ (ของเดิม)
  let stu=DB.students.find(s=>s.id===v&&(!roomFilter||s.room===roomFilter));
  if(!stu){
    const q=v.toLowerCase();
    // 2) ตรงกับรหัส หรือ ชื่อ แบบเป๊ะ (ไม่สนตัวพิมพ์เล็ก/ใหญ่)
    const exact=DB.students.filter(s=>(!roomFilter||s.room===roomFilter)&&(s.id.toLowerCase()===q||s.name.toLowerCase()===q));
    if(exact.length===1){
      stu=exact[0];
    } else if(exact.length===0){
      // 3) ค้นแบบบางส่วน (พิมพ์ชื่อ/รหัสไม่ครบ)
      const partial=DB.students.filter(s=>(!roomFilter||s.room===roomFilter)&&(s.id.toLowerCase().includes(q)||s.name.toLowerCase().includes(q)));
      if(partial.length===1){
        stu=partial[0];
      } else if(partial.length>1){
        toast('พบหลายคนที่ตรงกับ "'+v+'" กรุณาเลือกจากรายการด้านล่าง','warn');
        onManualIdInput(v);
        return;
      } else {
        toast('ไม่พบนักเรียนที่ตรงกับ "'+v+'"','err');
        return;
      }
    } else {
      toast('พบหลายคนชื่อ/รหัสตรงกัน กรุณาเลือกจากรายการด้านล่าง','warn');
      onManualIdInput(v);
      return;
    }
  }
  recordScan(stu.id);
  input.value='';
  hideManualSuggestions();
}

// ===== MOBILE UX HELPERS =====
function dismissKeyboard(){
  // Blur active input to dismiss mobile keyboard
  if(document.activeElement && document.activeElement.blur) {
    document.activeElement.blur();
  }
}

// Auto-dismiss keyboard when scrolling starts
let _touchStartY = 0;
document.addEventListener('touchstart', e => { _touchStartY = e.touches[0].clientY; }, {passive:true});
document.addEventListener('touchmove', e => {
  if(Math.abs(e.touches[0].clientY - _touchStartY) > 10) dismissKeyboard();
}, {passive:true});

// Prevent double-tap zoom on buttons
document.addEventListener('dblclick', e => {
  if(e.target.tagName === 'BUTTON' || e.target.closest('button')) e.preventDefault();
});

function toggleScan(){if(!scanning)startScan();else stopScan();}

let _scanCooldown=false;
let _scanCooldownTimer=null;
const SCAN_COOLDOWN_MS=2500;

function startScan(){
  const ph=document.getElementById('scan-ph');
  if(ph)ph.style.display='none';
  _scanCooldown=false;
  qr=new Html5Qrcode('reader');
  qr.start(
    {facingMode:'environment'},
    {fps:5,qrbox:{width:200,height:200}},
    t=>{
      if(_scanCooldown)return;
      _scanCooldown=true;
      recordScan(t);
      showScanCooldown();
      clearTimeout(_scanCooldownTimer);
      _scanCooldownTimer=setTimeout(()=>{_scanCooldown=false;hideScanCooldown();},SCAN_COOLDOWN_MS);
    },
    ()=>{}
  ).then(()=>{
    scanning=true;
    const b=document.getElementById('scan-toggle');
    b.textContent='⏹ หยุดสแกน';
    b.className='btn-lg btn-scan-stop';
  }).catch(()=>{
    toast('ไม่สามารถเปิดกล้องได้','err');
    if(ph)ph.style.display='';
  });
}

function showScanCooldown(){
  let el=document.getElementById('scan-cooldown-overlay');
  if(!el){
    el=document.createElement('div');
    el.id='scan-cooldown-overlay';
    el.style.cssText='position:absolute;inset:0;background:rgba(34,197,94,0.25);display:flex;align-items:center;justify-content:center;border-radius:12px;pointer-events:none;';
    el.innerHTML='<div style="background:#fff;border-radius:12px;padding:8px 18px;font-size:15px;font-weight:700;color:var(--green-dark);box-shadow:0 2px 8px rgba(0,0,0,0.15);">✅ บันทึกแล้ว — รอสแกนครั้งถัดไป</div>';
    const wrap=document.getElementById('scanner-wrap');
    if(wrap){wrap.style.position='relative';wrap.appendChild(el);}
  }
  el.style.display='flex';
}
function hideScanCooldown(){const el=document.getElementById('scan-cooldown-overlay');if(el)el.style.display='none';}

function playScanSuccess(){
  try{
    const ctx=new(window.AudioContext||window.webkitAudioContext)();
    [880,1320].forEach((freq,i)=>{
      const osc=ctx.createOscillator(),gain=ctx.createGain();
      osc.connect(gain);gain.connect(ctx.destination);
      osc.type='sine';osc.frequency.value=freq;
      const t=ctx.currentTime+i*0.15;
      gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(0.4,t+0.02);gain.gain.exponentialRampToValueAtTime(0.001,t+0.25);
      osc.start(t);osc.stop(t+0.25);
    });
  }catch(e){}
}
function showScanSuccessPopup(stuName,hwNum,hwTitle,score,maxScore){
  document.getElementById('popup-stu-name').textContent=stuName;
  document.getElementById('popup-hw-detail').textContent=`งานครั้งที่ ${hwNum}: ${hwTitle}`;
  const scoreEl=document.getElementById('popup-score');
  if(score!==null&&score!==undefined){scoreEl.textContent=`คะแนน: ${score} / ${maxScore}`;scoreEl.style.display='';}
  else{scoreEl.textContent='';scoreEl.style.display='none';}
  document.getElementById('scan-success-overlay').classList.add('on');
  clearTimeout(window._scanPopupTm);window._scanPopupTm=setTimeout(closeScanSuccess,1800); // ปิดเองเพื่อสแกนคนถัดไปได้ทันที
}
function closeScanSuccess(){clearTimeout(window._scanPopupTm);document.getElementById('scan-success-overlay').classList.remove('on');}

function stopScan(){
  if(qr){
    clearTimeout(_scanCooldownTimer);
    _scanCooldown=false;
    hideScanCooldown();
    qr.stop().then(()=>{
      scanning=false;
      const b=document.getElementById('scan-toggle');
      b.textContent='📷 เปิดกล้องสแกน';
      b.className='btn-lg btn-scan-go';
      const ph=document.getElementById('scan-ph');
      if(ph)ph.style.display='';
    });
  }
}

function renderDashboard(){
  renderPlanBanner();
  // ── อัพเดต topbar term badge ──
  updateTopbarTermBadge(DB.currentTerm||1);
  const rooms=[...new Set(DB.students.map(s=>s.room))].filter(Boolean).sort((a,b)=>a.localeCompare(b,'th',{numeric:true,sensitivity:'base'}));
  // นับเฉพาะการส่งงานของเทอมปัจจุบัน
  const curTermHWNums = new Set(termHWs().map(h=>h.room+'|'+h.num));
  const subsByRoom={};
  Object.values(DB.submissions).forEach(s=>{
    if(curTermHWNums.size===0 || curTermHWNums.has((s.room||'')+'|'+s.hwNum)) {
      const r=s.room||'-'; subsByRoom[r]=(subsByRoom[r]||0)+1;
    }
  });
  const submissionStatHtml = curRoom==='all'
    ? `<div class="scard" style="grid-column:span 2;">
        <div class="slbl" style="margin-bottom:6px;">✅ ส่งงานแล้ว (ครั้ง) แยกตามห้อง · เทอม ${DB.currentTerm||1}</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          ${rooms.length ? rooms.map(r=>`<span style="font-size:12px;font-weight:700;color:var(--green-dark);background:#DCFCE7;border-radius:8px;padding:3px 9px;">${escapeHtml(r)}: ${subsByRoom[r]||0}</span>`).join('') : '<span style="font-size:12px;color:var(--text3);">ยังไม่มีห้องเรียน</span>'}
        </div>
      </div>`
    : `<div class="scard"><div class="snum" style="color:var(--green-dark);">${subsByRoom[curRoom]||0}</div><div class="slbl">✅ ส่งงานแล้ว (ครั้ง) · ${escapeHtml(curRoom)}</div></div>`;
  const _stCounts={active:0,withdrawn:0,transferred:0,leave:0};
  DB.students.forEach(function(s){var st=s.status||'active';_stCounts[st]=(_stCounts[st]||0)+1;});
  document.getElementById('stats-grid').innerHTML=`
    <div class="scard"><div class="snum">${DB.students.length}</div><div class="slbl">👨‍🎓 นักเรียนทั้งหมด</div></div>
    <div class="scard"><div class="snum" style="color:#B45309;">${rooms.length}</div><div class="slbl">🏫 ห้องเรียน</div></div>`;
  // Status bar
  const _sb=document.getElementById('student-status-bar');
  if(_sb){
    const _stDef=[
      {key:'active',   label:'ปกติ',   icon:'✅', bg:'#DCFCE7', color:'#15803D', click:false},
      {key:'withdrawn',label:'ลาออก',  icon:'⛔', bg:'#FEE2E2', color:'#DC2626', click:true},
      {key:'transferred',label:'ย้ายออก',icon:'🔄',bg:'#DBEAFE',color:'#1D4ED8',click:true},
      {key:'leave',    label:'ลาพัก',  icon:'💤', bg:'#FEF3C7', color:'#B45309', click:true},
    ];
    _sb.innerHTML=_stDef.map(function(d){
      var cnt=_stCounts[d.key]||0;
      if(!d.click){
        return '<div style="display:flex;align-items:center;gap:6px;padding:8px 14px;background:'+d.bg+';border-radius:12px;flex:1;min-width:0;">'
          +'<span style="font-size:16px;">'+d.icon+'</span>'
          +'<div><div style="font-size:18px;font-weight:800;color:'+d.color+';">'+cnt+'</div>'
          +'<div style="font-size:11px;color:'+d.color+';opacity:.8;">'+d.label+'</div></div></div>';
      }
      return '<button class="_stbtn" data-stkey="'+d.key+'" style="display:flex;align-items:center;gap:6px;padding:8px 14px;background:'+d.bg+';border-radius:12px;flex:1;min-width:0;border:none;cursor:pointer;font-family:Sarabun,sans-serif;text-align:left;">'
        +'<span style="font-size:16px;">'+d.icon+'</span>'
        +'<div><div style="font-size:18px;font-weight:800;color:'+d.color+';">'+cnt+'</div>'
        +'<div style="font-size:11px;color:'+d.color+';opacity:.8;">'+d.label+' <span style="opacity:.6;">›</span></div></div></button>';
    }).join('');
    document.querySelectorAll('._stbtn').forEach(function(b){b.onclick=function(){openStatusList(this.dataset.stkey);};});
  }
  document.getElementById('room-tabs').innerHTML=
    `<button class="rtab ${curRoom==='all'?'on':''}" onclick="setRoom('all')">ทุกห้อง</button>`+
    rooms.map(r=>`<button class="rtab ${curRoom===r?'on':''}" onclick="setRoom('${r}')">${r}</button>`).join('');
  renderTable();
}


function setRoom(r){curRoom=r;renderDashboard();}

function renderTable(){
  const q=(document.getElementById('srch').value||'').toLowerCase();
  const sl=document.getElementById('stu-list');
  // ซ่อนรายชื่อถ้าไม่ได้พิมพ์ค้นหา
  if(!q){
    sl.innerHTML='<div class="empty" style="padding:24px 0;">🔍 พิมพ์ชื่อหรือรหัสนักเรียนเพื่อค้นหา</div>';
    return;
  }
  let list=DB.students;
  if(curRoom!=='all')list=list.filter(s=>s.room===curRoom);
  if(q)list=list.filter(s=>s.id.includes(q)||s.name.toLowerCase().includes(q));
  if(!list.length){sl.innerHTML='<div class="empty">ไม่พบนักเรียน</div>';return;}
  sl.innerHTML=list.map(s=>{
    const stuHWs=termHWs().filter(h=>!h.room||h.room===s.room);
    const done=stuHWs.filter(h=>DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]).length;
    const pct=stuHWs.length?Math.round(done/stuHWs.length*100):0;
    const dots=stuHWs.map(h=>{
  const sub = DB.submissions[subKey(s.id,h.num,h.room,h.term||1)];
  const scoreLabel = (sub && sub.score !== null && sub.score !== undefined) ? sub.score : '';
  const onclick = sub ? `openEditScoreById('${s.id}',${h.num})` : '';
  return `<div class="hw-dot ${sub?'dot-ok':'dot-no'}"
    style="cursor:${sub?'pointer':'default'};"
    onclick="${onclick}">
    ${scoreLabel!==''?`<span style="font-size:10px;">${scoreLabel}</span>`:h.num}
  </div>`;
}).join('');
    return `<div class="stu-row" onclick="showDetail('${s.id}')">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;">
        <div><div class="stu-name">${escapeHtml(s.name)}</div><div class="stu-meta">${escapeHtml(s.id)} · <span class="room-pill">${escapeHtml(s.room)}</span></div></div>
        <div style="text-align:right;font-size:14px;margin-top:2px;">
          <span style="font-weight:700;color:var(--green-dark);font-size:16px;">${done}</span>
          <span style="color:var(--text3);">/${stuHWs.length}</span>
          ${(()=>{let sc=0,mx=0;stuHWs.forEach(h=>{const sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];if(sub){const ms=authMaxScore(h,sub);sc+=clampedItemScore(sub,ms);mx+=ms;}else{mx+=h.maxScore||100;}});return mx>0?`<span style="font-size:12px;color:var(--purple);font-weight:700;margin-left:4px;">${sc}/${mx}</span>`:'';})()}
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin:8px 0 4px;">
        <div class="prog-bar"><div class="prog-fill" style="width:${pct}%;"></div></div>
        <span style="font-size:12px;color:var(--text2);min-width:32px;text-align:right;font-weight:600;">${pct}%</span>
      </div>
      <div class="dots-row">${dots}</div>
    </div>`;
  }).join('');
}

function showDetail(sid){
  const s=DB.students.find(x=>x.id===sid);
  if(!s)return;
  const stuHWs=termHWs().filter(h=>!h.room||h.room===s.room);
  const done=stuHWs.filter(h=>DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]);
  const miss=stuHWs.filter(h=>!DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]);
  const p=document.getElementById('detail-panel');
  p.style.display='block';
  p.innerHTML=`<div class="detail-sheet">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <div><div style="font-size:16px;font-weight:700;">${escapeHtml(s.name)}</div><div style="font-size:13px;color:var(--text2);margin-top:2px;">${escapeHtml(s.id)} · <span class="room-pill">${escapeHtml(s.room)}</span></div></div>
      <button onclick="document.getElementById('detail-panel').style.display='none'" style="width:32px;height:32px;border-radius:50%;border:1.5px solid var(--border);background:#fff;cursor:pointer;font-size:16px;color:var(--text2);display:flex;align-items:center;justify-content:center;">✕</button>
    </div>
    <div style="font-size:13px;font-weight:700;color:var(--green-dark);margin-bottom:6px;">✅ ส่งแล้ว (${done.length})</div>
    ${done.map(h=>{const sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];const scoreStr=(sub.score!==null&&sub.score!==undefined)?`<span style="font-size:12px;font-weight:700;color:var(--purple);background:var(--purple-light);padding:2px 8px;border-radius:10px;">${sub.score}/${authMaxScore(h,sub)}</span>`:'';;return `<div class="ds-row"><span>${escapeHtml(h.title)} ${scoreStr}</span><span style="font-size:12px;color:var(--text3);">${sub.ts}</span></div>`;}).join('')||'<div style="font-size:13px;color:var(--text3);padding:6px 0;">ยังไม่มี</div>'}
    <div style="font-size:13px;font-weight:700;color:var(--red);margin:12px 0 6px;">❌ ยังไม่ส่ง (${miss.length})</div>
    ${miss.map(h=>`<div class="ds-row"><span>${escapeHtml(h.title)}</span><span style="font-size:12px;color:var(--text2);">${escapeHtml(h.subject)}</span></div>`).join('')||'<div style="font-size:13px;color:var(--green-dark);padding:6px 0;">🎉 ส่งครบทุกชิ้น!</div>'}
  </div>`;
  p.scrollIntoView({behavior:'smooth',block:'nearest'});
}

function openEditStu(id){
  const s=DB.students.find(x=>x.id===id);if(!s)return;
  // รวมห้องจาก DB.rooms + ห้องจากนักเรียนทั้งหมด เผื่อ settings ยังไม่โหลด
  const allRooms=[...new Set([...DB.rooms,...DB.students.map(x=>x.room)])].filter(Boolean).sort();
  // ถ้าห้องของนักเรียนคนนี้ไม่อยู่ใน list ให้เพิ่มเข้าไปด้วย
  if(s.room&&!allRooms.includes(s.room))allRooms.push(s.room);
  document.getElementById('edit-stu-old-id').value=s.id;
  document.getElementById('edit-stu-id').value=s.id;
  document.getElementById('edit-stu-name').value=s.name;
  // แสดง option ห้อง — มีตัวเลือก "ไม่มีห้อง" เสมอ เพื่อรองรับนักเรียนที่ยังไม่ได้ระบุห้อง
  document.getElementById('edit-stu-room').innerHTML=
    `<option value="" ${!s.room?'selected':''}>— ไม่มีห้อง —</option>`+
    allRooms.map(r=>`<option value="${r}" ${r===s.room?'selected':''}>${r}</option>`).join('');
  // เลขที่นักเรียน
  const curSeq=(function(){var n=stuNo(s);return n==='-'?'':n;})();
  const seqEl=document.getElementById('edit-stu-seq');
  if(seqEl)seqEl.value=curSeq;
  document.getElementById('edit-stu-modal').style.display='flex';
}
function closeEditStu(){document.getElementById('edit-stu-modal').style.display='none';}
async function saveEditStu(){
  showActionPopup('กำลังบันทึกข้อมูล','แก้ไขข้อมูลนักเรียน','edit');
  const oldId=document.getElementById('edit-stu-old-id').value;
  const newId=document.getElementById('edit-stu-id').value.trim();
  const newName=document.getElementById('edit-stu-name').value.trim();
  const newRoom=document.getElementById('edit-stu-room').value;
  const seqVal=parseInt(document.getElementById('edit-stu-seq')?.value||'')||0;
  if(!newId||!newName){toast('กรอกให้ครบ','warn');return;}
  if(newId!==oldId&&DB.students.find(x=>x.id===newId)){toast('รหัสนี้มีอยู่แล้ว','warn');return;}
  try {
    await sbUpdateStudent(oldId,{id:newId,name:newName,room:newRoom});
    // บันทึก seqNum: จัดเลขที่ใหม่ ถ้าเลขชนกับคนอื่น คนเดิมเลื่อนเป็นเลขถัดไป
    {
      const tid=CURRENT_TEACHER?CURRENT_TEACHER.id:'';
      const seqKey='seq_nums'; // sbSaveSettings ต่อ _teacherId ให้เอง (ห้ามใส่ tid ซ้ำ)
      const _touched=[];
      if(!DB.seqNums)DB.seqNums={};
      for(const rm in DB.seqNums){if(DB.seqNums[rm][oldId]){delete DB.seqNums[rm][oldId];_touched.push(rm);}}
      _touched.forEach(function(rm){if(rm!==newRoom)_renumberRoom(rm,null);});
      if(newRoom){
        const _me=DB.students.find(x=>x.id===newId);
        const _cur=_me?stuNo(_me):'-';
        _renumberRoom(newRoom,newId,seqVal>0?seqVal:(_cur==='-'?9999:_cur));
      }
      try{await sbSaveSettings(seqKey,DB.seqNums);}catch(e){toast('บันทึกเลขที่ไม่สำเร็จ: '+e.message,'err');}
    }
    closeEditStu();
    try{if(typeof _gsRefreshIfOpen==='function')_gsRefreshIfOpen();}catch(e){}
    actionPopupDone('แก้ไขเรียบร้อย ✅',newName+(newRoom?' · '+newRoom:''),'edit');
    setTimeout(()=>{renderManage();if(_editStuFromRoom){viewRoomStudents(_editStuFromRoom);_editStuFromRoom='';}},100);
  } catch(e){toast('แก้ไขไม่สำเร็จ: '+e.message,'err');}
}

// openEditScore → ใช้ openEditScoreById

let xlImportData=[];
function downloadTemplate(){
  const wb=XLSX.utils.book_new();
  const wsData=[['เลขประจำตัว','ชื่อ-สกุล','ห้อง'],['67001','สมชาย ใจดี','ม.1/1'],['67002','สมหญิง แสนสวย','ม.1/1'],['67003','วิทย์ รู้มาก','ม.1/2']];
  const ws=XLSX.utils.aoa_to_sheet(wsData);ws['!cols']=[{wch:16},{wch:28},{wch:12}];
  XLSX.utils.book_append_sheet(wb,ws,'รายชื่อนักเรียน');XLSX.writeFile(wb,'template_รายชื่อนักเรียน.xlsx');
  toast('ดาวน์โหลด Template แล้ว ✅');
}

// อ่านชีตเป็นแถว โดยตัดช่วงเซลล์ให้เหลือเท่าที่มีข้อมูลจริง
// (ไฟล์จากโปรแกรมโรงเรียนมักมีช่วงจัดรูปแบบยาวเป็นล้านแถว ทำให้ sheet_to_json ค้าง)
const _xlRowsCache=new WeakMap();
function _xlRows(ws){
  if(_xlRowsCache.has(ws))return _xlRowsCache.get(ws);
  let r1=1e9,r2=-1,c1=1e9,c2=-1;
  for(const k in ws){
    if(k.charCodeAt(0)===33)continue; // '!'
    const c=ws[k];if(!c||c.v===undefined||c.v===null||String(c.v).trim()==='')continue;
    const a=XLSX.utils.decode_cell(k);
    if(a.r<r1)r1=a.r;if(a.r>r2)r2=a.r;if(a.c<c1)c1=a.c;if(a.c>c2)c2=a.c;
  }
  let rows=[];
  if(r2>=0){
    // เริ่มที่แถว/คอลัมน์ 0 เสมอ เพื่อให้ตำแหน่งคอลัมน์ตรงกับที่โค้ดอ่านไฟล์คาดไว้
    ws['!ref']=XLSX.utils.encode_range({s:{r:0,c:0},e:{r:r2,c:c2}});
    rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:''});
  }
  _xlRowsCache.set(ws,rows);
  return rows;
}

function handleXLUpload(e){
  const file=e.target.files[0];if(!file)return;
  e.target.value='';
  showActionPopup('กำลังอ่านไฟล์...',file.name,'upload');
  const reader=new FileReader();
  reader.onerror=function(){closeActionPopup();toast('อ่านไฟล์ไม่ได้','err');};
  reader.onload=function(ev){
    // รอให้หน้าจอแสดง popup ก่อนค่อยอ่านไฟล์ (กันหน้าจอดูเหมือนค้าง)
    setTimeout(function(){
      try{
        const data=new Uint8Array(ev.target.result);
        const wb=XLSX.read(data,{type:'array'});
        const validSheets=wb.SheetNames.filter(n=>_xlRows(wb.Sheets[n]).length>3);
        if(validSheets.length>1){parseMultiSheet(wb,validSheets,file.name);}
        else{const ws=wb.Sheets[wb.SheetNames[0]];parseXLRows(_xlRows(ws),file.name);}
      }catch(err){toast('อ่านไฟล์ไม่ได้: '+err.message,'err');}
      finally{closeActionPopup();}
    },60);
  };
  reader.readAsArrayBuffer(file);
}

function parseMultiSheet(wb,sheetNames,filename){
  xlImportData=[];
  sheetNames.forEach(sheetName=>{
    const ws=wb.Sheets[sheetName];
    const rows=_xlRows(ws);
    if(!rows.length)return;
    const r0=String(rows[0]?.[0]||'');
    const isBanchang=r0.includes('รายชื่อนักเรียน')||r0.includes('มัธยม')||r0.includes('ประถม');
    let roomFromTitle='';
    if(isBanchang){const m=r0.match(/ที่\s*(\d+\/\d+)/);if(m)roomFromTitle='ม.'+m[1];else{const m2=r0.match(/(\d+\/\d+)/);if(m2)roomFromTitle='ม.'+m2[1];}}
    if(!roomFromTitle)roomFromTitle=sheetName;
    let headerIdx=2;
    for(let i=0;i<Math.min(6,rows.length);i++){const cells=(rows[i]||[]).map(c=>String(c));if(cells.some(c=>c.includes('เลขที่'))&&cells.some(c=>c.includes('เลขประจำตัว'))){headerIdx=i;break;}}
    const hdr=(rows[headerIdx]||[]).map(c=>String(c).trim());
    let colId=1,colTitle=3,colFirst=4,colLast=5;
    hdr.forEach((h,i)=>{if((h.includes('เลขประจำตัวนร')||(h.includes('เลขประจำตัว')&&!h.includes('ประชาชน')))&&i>0)colId=i;if(h.includes('ชื่อ')&&!h.includes('สกุล')&&!h.includes('โรงเรียน')&&i>colId)colFirst=i;if(h.includes('สกุล')&&!h.includes('ชื่อ'))colLast=i;});
    if(colFirst===colLast||colFirst===colTitle){colFirst=colTitle+1;colLast=colTitle+2;}
    rows.slice(headerIdx+1).forEach(r=>{
      if(!r||r.every(c=>c===null||c===undefined||String(c).trim()===''))return;
      const rawId=String(r[colId]||'').trim().replace(/\.0+$/,'');
      if(!rawId||!/^\d+$/.test(rawId))return;
      const prefix=String(r[colTitle]||'').trim();
      const firstName=String(r[colFirst]||'').trim();
      const lastName=String(r[colLast]||'').trim();
      const fullName=[prefix,firstName,lastName].filter(Boolean).join(' ');
      if(!fullName)return;
      xlImportData.push({id:rawId,name:fullName,room:roomFromTitle});
    });
  });
  if(!xlImportData.length){toast('ไม่พบข้อมูลในไฟล์','warn');return;}
  renderXLPreview(`${filename} (${sheetNames.length} ห้อง)`);
}

function parseXLRows(rows,filename){
  if(!rows.length){toast('ไฟล์ว่างเปล่า','warn');return;}
  function detectBanchang(rows){const r0=String(rows[0]?.[0]||'');const r2=rows[2]||[];const isTitleRow=r0.includes('รายชื่อนักเรียน')||r0.includes('มัธยม')||r0.includes('ประถม');const hasHeader=r2.some(c=>String(c).includes('เลขที่')||String(c).includes('เลขประจำตัว'));return isTitleRow||hasHeader;}
  function extractRoomFromTitle(titleStr){const m=titleStr.match(/ชั้น([^\s]+(?:\s*\d+\/\d+)?)|ที่\s*(\d+\/\d+)|(\d+\/\d+)/);if(m){const raw=(m[1]||m[2]||m[3]||'').trim();const m2=raw.match(/มัธยมศึกษาปีที่\s*(\d+\/\d+)/i);if(m2)return 'ม.'+m2[1];const m3=raw.match(/ประถมศึกษาปีที่\s*(\d+\/\d+)/i);if(m3)return 'ป.'+m3[1];if(/^\d+\/\d+$/.test(raw))return 'ม.'+raw;return raw;}return '';}
  const isBanchang=detectBanchang(rows);
  if(isBanchang){
    const title0=String(rows[0]?.[0]||'');const roomFromTitle=extractRoomFromTitle(title0);
    let headerIdx=2;
    for(let i=0;i<Math.min(6,rows.length);i++){const cells=(rows[i]||[]).map(c=>String(c));if(cells.some(c=>c.includes('เลขที่'))&&cells.some(c=>c.includes('เลขประจำตัว'))){headerIdx=i;break;}}
    const hdr=(rows[headerIdx]||[]).map(c=>String(c).trim());
    let colNum=-1,colId=-1,colTitle=-1,colFirst=-1,colLast=-1;
    hdr.forEach((h,i)=>{if(h.includes('เลขที่')&&colNum<0)colNum=i;if((h.includes('เลขประจำตัวนร')||h.includes('รหัส'))&&colId<0)colId=i;if(h.includes('ชื่อ')&&!h.includes('สกุล')&&!h.includes('โรงเรียน')&&colFirst<0)colFirst=i;if(h.includes('สกุล')&&!h.includes('ชื่อ')&&colLast<0)colLast=i;if(h.includes('คำนำหน้า')||h==='นาย'||h==='น.ส.'||h==='นาง')colTitle=i;});
    if(colNum<0)colNum=0;if(colId<0)colId=1;if(colTitle<0)colTitle=3;if(colFirst<0)colFirst=4;if(colLast<0)colLast=5;if(colFirst===colLast){colFirst=colTitle+1;colLast=colTitle+2;}
    xlImportData=[];
    rows.slice(headerIdx+1).forEach(r=>{
      if(!r||r.every(c=>c===null||c===undefined||String(c).trim()===''))return;
      const rawId=String(r[colId]||'').trim().replace(/\.0+$/,'');
      if(!rawId||!/^\d+$/.test(rawId))return;
      const prefix=String(r[colTitle]||'').trim();const firstName=String(r[colFirst]||'').trim();const lastName=String(r[colLast]||'').trim();
      const fullName=[prefix,firstName,lastName].filter(Boolean).join(' ');
      const room=roomFromTitle||DB.rooms[0]||'';if(!fullName)return;
      xlImportData.push({id:rawId,name:fullName,room});
    });
    renderXLPreview(filename+' (รูปแบบรายชื่อ รร.)');return;
  }
  let headerIdx=0,colMap={id:-1,name:-1,room:-1,pre:-1,last:-1};
  for(let r=0;r<Math.min(5,rows.length);r++){
    const row=rows[r].map(c=>String(c).trim().toLowerCase());
    let id=-1,room=-1,pre=-1,last=-1;const nameC=[];
    row.forEach((cell,ci)=>{
      if(!cell)return;
      if(cell.includes('เลข')&&(cell.includes('ประจำ')||cell.includes('id')))id=ci;
      else if(cell==='id'||cell==='student_id'||cell==='รหัส')id=ci;
      // คอลัมน์ "ชื่อห้อง/ห้องเรียน/ชั้น" เป็นห้อง ไม่ใช่ชื่อนักเรียน
      if(cell.includes('ห้อง')||cell.includes('room')||cell.includes('class')||cell.includes('ชั้น')){if(room<0)room=ci;return;}
      if(cell.includes('โรงเรียน')||cell.includes('school'))return;
      if(cell.includes('คำนำหน้า')||cell==='prefix'||cell==='title'){pre=ci;return;}
      if((cell.includes('นามสกุล')&&!cell.includes('ชื่อ'))||cell==='สกุล'||cell==='lastname'||cell==='last name'||cell==='surname'){last=ci;return;}
      if(cell.includes('ชื่อ')||cell.includes('name'))nameC.push(ci);
    });
    if(id>=0&&nameC.length){
      const full=nameC.find(ci=>row[ci].includes('สกุล')||row[ci].includes('-'));
      colMap={id,name:full!==undefined?full:nameC[0],room,pre:-1,last:-1};
      if(full===undefined){colMap.pre=pre;colMap.last=last;}
      headerIdx=r;break;
    }
  }
  if(colMap.id<0)colMap.id=0;if(colMap.name<0)colMap.name=1;if(colMap.room<0)colMap.room=2;
  const _cell=(r,i)=>i>=0?String(r[i]===undefined||r[i]===null?'':r[i]).trim():'';
  const dataRows=rows.slice(headerIdx+1).filter(r=>String(r[colMap.id]).trim());
  if(!dataRows.length){toast('ไม่พบข้อมูลในไฟล์','warn');return;}
  xlImportData=dataRows.map(r=>({id:_cell(r,colMap.id),name:[_cell(r,colMap.pre),_cell(r,colMap.name),_cell(r,colMap.last)].filter(Boolean).join(' '),room:_cell(r,colMap.room)})).filter(r=>r.id&&r.name);
  renderXLPreview(filename);
}

function renderXLPreview(filename){
  if(_xlParseOnly)return;
  const preview=document.getElementById('xl-preview');
  const infoEl=document.getElementById('xl-preview-info');
  const warnEl=document.getElementById('xl-preview-warn');
  const tbody=document.getElementById('xl-preview-body');
  let dupCount=0,noRoomCount=0,warnings=[];
  const rows=xlImportData.map(s=>{
    const isDup=!!DB.students.find(x=>x.id===s.id);const noRoom=!s.room;
    if(isDup)dupCount++;if(noRoom)noRoomCount++;
    let badge='';
    if(isDup)badge='<span style="font-size:11px;background:#FEF3C7;color:#B45309;padding:2px 6px;border-radius:6px;font-weight:700;">ซ้ำ</span>';
    else if(noRoom)badge='<span style="font-size:11px;background:#FEE2E2;color:#B91C1C;padding:2px 6px;border-radius:6px;font-weight:700;">ไม่มีห้อง</span>';
    else badge='<span style="font-size:11px;background:#DCFCE7;color:#16A34A;padding:2px 6px;border-radius:6px;font-weight:700;">✓</span>';
    return `<tr><td style="font-size:12px;">${escapeHtml(s.id)}</td><td>${escapeHtml(s.name)}</td><td style="font-size:12px;">${escapeHtml(s.room)||'—'}</td><td>${badge}</td></tr>`;
  }).join('');
  tbody.innerHTML=rows;
  const newCount=xlImportData.length-dupCount;
  infoEl.textContent=`📂 ${filename} · พบ ${xlImportData.length} รายการ · ใหม่ ${newCount} · ซ้ำ ${dupCount}`;
  if(dupCount>0||noRoomCount>0){warnings=[];if(dupCount>0)warnings.push(`⚠️ พบรหัสซ้ำ ${dupCount} คน`);if(noRoomCount>0)warnings.push(`⚠️ ไม่มีห้อง ${noRoomCount} คน`);warnEl.innerHTML=warnings.join('<br>');warnEl.style.display='block';}
  else warnEl.style.display='none';
  const confirmBtn=document.getElementById('xl-confirm-btn');
  confirmBtn.textContent=`✅ นำเข้า ${newCount} รายการ`;confirmBtn.disabled=newCount===0;
  confirmBtn.style.opacity=newCount===0?'0.5':'1';
  preview.style.display='block';
}


function cancelXLImport(){xlImportData=[];document.getElementById('xl-preview').style.display='none';document.getElementById('xl-file').value='';document.getElementById('xl-preview-body').innerHTML='';}

async function addRoom(){const n=document.getElementById('n-room').value.trim();if(!n){toast('กรอกชื่อห้อง','warn');return;}if(DB.rooms.includes(n)){toast('ห้องนี้มีอยู่แล้ว','warn');return;}const limit=checkPlanLimit('room');if(!limit.ok){showUpgradeModal(limit.msg);return;}showActionPopup('กำลังเพิ่มห้อง '+n,'','add');try{DB.rooms=[...new Set([...DB.rooms,n])].sort((a,b)=>a.localeCompare(b,'th',{numeric:true,sensitivity:'base'}));await sbSaveSettings('rooms',DB.rooms);actionPopupDone('เพิ่มห้อง '+n+' แล้ว','','add');setTimeout(()=>renderManage(),100);document.getElementById('n-room').value='';}catch(e){DB.rooms=DB.rooms.filter(r=>r!==n);actionPopupError?.('เพิ่มห้องไม่สำเร็จ: '+e.message)||toast('เพิ่มห้องไม่สำเร็จ: '+e.message,'err');}}

async function delRoom(n){
  const stuInRoom=DB.students.filter(s=>s.room===n).length;
  const msg = stuInRoom>0
    ? 'ลบห้อง "'+n+'" และนักเรียน '+stuInRoom+' คนในห้องนี้?\n(ข้อมูลการส่งงานของนักเรียนในห้องนี้จะถูกลบด้วย)'
    : 'ยืนยันลบห้อง "'+n+'"?';
  if(!confirm(msg)) return;

  showActionPopup('กำลังลบห้อง',n,'delete');
  const prevRooms=[...DB.rooms];
  const prevStudents=[...DB.students];
  const prevSubmissions={...DB.submissions};

  try {
    // ลบนักเรียนในห้องนี้ออกทั้งหมด (ทำให้ห้องหายจาก derived list)
    if(stuInRoom>0){
      const stusInRoom = DB.students.filter(s=>s.room===n).map(s=>s.id);
      if(USE_SUPABASE){
        const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : '';
        // ลบ submissions ของนักเรียนในห้องนี้
        for(const sid of stusInRoom){
          const {error:eSub} = await SB.from('submissions').delete().eq('student_id',sid).eq('room',n).eq('teacher_id',tid);
          if(eSub) throw eSub;
          const {error:eStu} = await SB.from('students').delete().eq('id',sid).eq('teacher_id',tid);
          if(eStu) throw eStu;
        }
        await reloadStudents();
        await reloadSubmissions();
      } else {
        DB.students = DB.students.filter(s=>s.room!==n);
        // ลบ submissions
        Object.keys(DB.submissions).forEach(k=>{
          const parts=k.split('_');
          const kSid=parts[0], kRoom=parts.slice(2).join('_');
          if(stusInRoom.includes(kSid) && kRoom===n) delete DB.submissions[k];
        });
        saveDB();
      }
    }

    // ลบออกจาก DB.rooms settings
    DB.rooms = DB.rooms.filter(r=>r!==n);
    await sbSaveSettings('rooms', DB.rooms);
    actionPopupDone('ลบห้อง '+n+' แล้ว','','delete');
  } catch(e) {
    // บันทึกไม่สำเร็จ → คืนค่าเดิมเพื่อไม่ให้ห้อง/นักเรียนหายไปจากหน้าจอทั้งที่ยังอยู่ในฐานข้อมูลจริง
    DB.rooms = prevRooms;
    DB.students = prevStudents;
    DB.submissions = prevSubmissions;
    if(typeof actionPopupError==='function') actionPopupError('ลบห้องไม่สำเร็จ: '+(e.message||e));
    else toast('ลบห้องไม่สำเร็จ: '+(e.message||e),'err');
    renderManage();
    renderDashboard();
    return;
  }

  renderManage();
  renderDashboard();
}

async function addStudent(){
  const id=document.getElementById('ns-id').value.trim();
  const name=document.getElementById('ns-name').value.trim();
  const room=document.getElementById('ns-room').value;
  if(!id||!name){toast('กรอกให้ครบ','warn');return;}
  if(DB.students.find(s=>s.id===id)){toast('รหัสนี้มีแล้ว','warn');return;}
  const limit = checkPlanLimit('student', room);
  if(!limit.ok){ showUpgradeModal(limit.msg); return; }
  showActionPopup('กำลังเพิ่มนักเรียน','รหัส '+id+' · '+name,'add');
  try{await sbAddStudent({id,name,room});document.getElementById('ns-id').value='';document.getElementById('ns-name').value='';actionPopupDone('เพิ่มนักเรียนแล้ว ✅',name+' · '+room,'add');setTimeout(()=>renderManage(),100);}
  catch(e){actionPopupError('เพิ่มไม่สำเร็จ: '+e.message);}
}

async function delStu(id){
  const s=DB.students.find(x=>x.id===id);
  if(!confirm('ลบนักเรียน '+(s?s.name:id)+'?'))return;
  showActionPopup('กำลังลบนักเรียน',s?s.name:id,'delete');
  try{await sbDeleteStudent(id);actionPopupDone('ลบนักเรียนแล้ว',s?s.name:id,'delete');renderManage();}
  catch(e){actionPopupError('ลบไม่สำเร็จ: '+e.message);}
}

async function confirmDeleteStudentFromList(id){
  const s=DB.students.find(x=>x.id===id);
  if(!s)return;
  if(!confirm(`ลบ "${s.name}" (${s.id}) ออกจากระบบ?\n\nการลบจะลบข้อมูลทั้งหมดของนักเรียนคนนี้`))return;
  showActionPopup('กำลังลบนักเรียน',s.name,'delete');
  try{
    await sbDeleteStudent(id);
    actionPopupDone('ลบนักเรียนแล้ว',s.name,'delete');
    renderManage();
  }catch(e){actionPopupError('ลบไม่สำเร็จ: '+e.message);}
}




function _hwSubCount(num,room,term){var n=0;Object.keys(DB.submissions||{}).forEach(function(k){var v=DB.submissions[k];if(v&&String(v.hwNum)===String(num)&&v.room===room&&(v.term||1)===term)n++;});return n;}
async function delHW(num,room){room=(room!==undefined)?room:_hwRoom;const h=_hwFind(x=>x.num===num&&x.room===room);var _cnt=_hwSubCount(num,room,DB.currentTerm||1);if(!confirm('ลบงานครั้งที่ '+num+' ['+room+']'+(h?' — '+h.title:'')+'?'+(_cnt?'\n\n⚠️ มีคะแนนของนักเรียน '+_cnt+' คน ที่จะหายไปพร้อมกัน (กู้คืนไม่ได้)':'')))return;showActionPopup('กำลังลบชิ้นงาน','ครั้งที่ '+num+(h?' · '+h.title:''),'delete');try{await sbDeleteHomework(num,room,DB.currentTerm||1);actionPopupDone('ลบชิ้นงานแล้ว','ครั้งที่ '+num+(h?' · '+h.title:''),'delete');renderManage();}catch(e){actionPopupError('ลบไม่สำเร็จ: '+e.message);}}

async function clearScans(){
  if(!confirm('ล้างข้อมูลการส่งงาน/คะแนนทั้งหมด ('+Object.keys(DB.submissions||{}).length+' รายการ ทั้งเทอม 1 และ 2 ทุกห้อง)?\n\nลบแล้วกู้คืนไม่ได้'))return;
  showActionPopup('กำลังล้างข้อมูล','ข้อมูลการส่งงานทั้งหมด','delete');
  if(USE_SUPABASE){
    const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : '';
    let delQ = SB.from('submissions').delete();
    if(!tid){toast('ไม่พบบัญชีครู ยกเลิกการล้างข้อมูล','err');return;}
    delQ=delQ.eq('teacher_id',tid);
    const {error}=await delQ;
    if(error){toast('ล้างไม่สำเร็จ: '+error.message,'err');return;}
    await reloadSubmissions();
  } else {
    DB.submissions={};saveDB();
  }
  actionPopupDone('ล้างข้อมูลสำเร็จ','ข้อมูลการส่งงานถูกล้างแล้ว','warn');
}

async function clearAllStudents(){
  const count=DB.students.length;
  if(!confirm(`ยืนยันลบรายชื่อนักเรียนทั้งหมด ${count} คน?\n\nข้อมูลการส่งงานทั้งหมดจะถูกลบด้วย`))return;
  if(USE_SUPABASE){
    const tid2 = CURRENT_TEACHER ? CURRENT_TEACHER.id : '';
    let dq1 = SB.from('submissions').delete();
    let dq2 = SB.from('students').delete();
    if(!tid2){toast('ไม่พบบัญชีครู ยกเลิกการลบ','err');return;}
    dq1=dq1.eq('teacher_id',tid2);dq2=dq2.eq('teacher_id',tid2);
    await dq1;
    const {error}=await dq2;
    if(error){toast('ลบไม่สำเร็จ: '+error.message,'err');return;}
    await reloadStudents();await reloadSubmissions();
  } else {
    DB.students=[];DB.submissions=[];saveDB();
  }
  renderManage();actionPopupDone('ลบรายชื่อนักเรียนแล้ว','ลบ '+count+' คนสำเร็จ','delete');
}

// ╔══════════════════════════════════════════════════════╗
// ║  SECTION H.5: BACKUP / RESTORE                      ║
// ╚══════════════════════════════════════════════════════╝
async function _buildBackup(){
  const tid = CURRENT_TEACHER.id;
  const [stuData, hwData, subData, settingsData] = await Promise.all([
    sbFetchAll('students', q => q.eq('teacher_id', tid)),
    sbFetchAll('homeworks', q => q.eq('teacher_id', tid)),
    sbFetchAll('submissions', q => q.eq('teacher_id', tid)),
    sbFetchAll('settings')
  ]);
  // คีย์ settings ที่ผูกกับครูคนนี้เท่านั้น (ลงท้ายด้วย uid ของตัวเอง) — ไม่รวมสำรองอัตโนมัติ (กันบวมซ้อน)
  const suffix = '_'+tid;
  const mySettings = (settingsData||[]).filter(r=>typeof r.key==='string' && r.key.endsWith(suffix) && !/^auto_backup_/.test(r.key));
  return {
    app: 'TaskGenius', backupVersion: 2, exportedAt: new Date().toISOString(),
    teacher: {id: tid, email: CURRENT_TEACHER.email||'', display_name: CURRENT_TEACHER.display_name||''},
    students: stuData||[], homeworks: hwData||[], submissions: subData||[], settings: mySettings
  };
}
function _downloadBackupJSON(backup,label){
  const blob = new Blob([JSON.stringify(backup)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = (backup.exportedAt||new Date().toISOString()).slice(0,10);
  const safeName = (CURRENT_TEACHER.display_name||'teacher').replace(/[^a-zA-Z0-9ก-๙_-]+/g,'_');
  a.href = url; a.download = `taskgenius_${label||'backup'}_${safeName}_${dateStr}.json`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
async function exportBackupData(){
  if(!USE_SUPABASE || !CURRENT_TEACHER){ toast('ต้องเข้าสู่ระบบก่อน','warn'); return; }
  showActionPopup('กำลังสร้างไฟล์สำรอง','กรุณารอสักครู่...','add');
  try{
    const backup = await _buildBackup();
    _downloadBackupJSON(backup,'backup');
    actionPopupDone('สร้างไฟล์สำรองแล้ว',
      `นักเรียน ${backup.students.length} คน · งาน ${backup.homeworks.length} ชิ้น · ส่งงาน ${backup.submissions.length} รายการ`,'add');
  }catch(e){
    actionPopupError('สำรองข้อมูลไม่สำเร็จ: '+(e.message||e));
  }
}

// ===== สำรองอัตโนมัติ: วันละครั้งตอนเข้าระบบ เก็บ 3 ชุดหมุนเวียนใน settings (auto_backup_0..2) =====
async function autoBackupIfDue(force){
  try{
    if(!USE_SUPABASE || !CURRENT_TEACHER || !SB) return;
    const tid=CURRENT_TEACHER.id, today=new Date().toISOString().slice(0,10), lk='tg_autobk_'+tid;
    if(!force && localStorage.getItem(lk)===today) return;
    if(!DB.students.length && !(DB.homeworks||[]).length) return; // ไม่มีข้อมูล ไม่ต้องสำรอง
    const bk = await _buildBackup();
    const slot = Math.floor(Date.now()/86400000)%3;
    await sbSaveSettings('auto_backup_'+slot, {date:today, at:bk.exportedAt, counts:{students:bk.students.length,homeworks:bk.homeworks.length,submissions:bk.submissions.length}, data:bk});
    localStorage.setItem(lk,today);
    if(typeof renderAutoBackupList==='function') renderAutoBackupList();
  }catch(e){ console.warn('[autoBackup]',e&&e.message); }
}
async function renderAutoBackupList(){
  const el=document.getElementById('auto-backup-list'); if(!el||!SB||!CURRENT_TEACHER) return;
  try{
    const tid=CURRENT_TEACHER.id;
    const {data}=await SB.from('settings').select('key,value').in('key',[0,1,2].map(i=>'auto_backup_'+i+'_'+tid));
    const rows=(data||[]).map(r=>({slot:r.key.split('_')[2],v:r.value})).filter(r=>r.v&&r.v.date).sort((a,b)=>b.v.date.localeCompare(a.v.date));
    el.innerHTML=rows.length?rows.map(r=>'<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--border);font-size:13px;"><div style="flex:1;">📅 '+new Date(r.v.at).toLocaleString('th-TH')+'<div style="font-size:11px;color:var(--text3);">นักเรียน '+r.v.counts.students+' · งาน '+r.v.counts.homeworks+' · ส่งงาน '+r.v.counts.submissions+'</div></div><button onclick="downloadAutoBackup(\''+r.slot+'\')" style="padding:7px 12px;border-radius:10px;border:1.5px solid #93C5FD;background:#EFF6FF;color:#1D4ED8;font-weight:700;font-size:12px;cursor:pointer;font-family:Sarabun,sans-serif;">⬇️ ดาวน์โหลด</button></div>').join(''):'<div style="font-size:12px;color:var(--text3);">ยังไม่มีชุดสำรองอัตโนมัติ (ระบบจะสร้างให้วันละครั้งตอนเข้าใช้งาน)</div>';
  }catch(e){ el.textContent=''; }
}
async function downloadAutoBackup(slot){
  try{
    const {data}=await SB.from('settings').select('value').eq('key','auto_backup_'+slot+'_'+CURRENT_TEACHER.id).maybeSingle();
    if(!data||!data.value||!data.value.data){toast('ไม่พบชุดสำรอง','warn');return;}
    _downloadBackupJSON(data.value.data,'autobackup');
    toast('ดาวน์โหลดแล้ว — กู้คืนได้ด้วยปุ่ม "กู้คืนจากไฟล์สำรอง"');
  }catch(e){toast('ดาวน์โหลดไม่สำเร็จ: '+e.message,'err');}
}

async function restoreBackupFile(ev){
  const file = ev.target.files[0];
  if(!file) return;
  if(!USE_SUPABASE || !CURRENT_TEACHER){ toast('ต้องเข้าสู่ระบบก่อน','warn'); ev.target.value=''; return; }

  try{
    const text = await file.text();
    let backup;
    try { backup = JSON.parse(text); } catch(e){ toast('ไฟล์เสีย หรือไม่ใช่ไฟล์ JSON','err'); ev.target.value=''; return; }

    if(!backup || backup.app!=='TaskGenius' || !Array.isArray(backup.students)){
      toast('ไฟล์นี้ไม่ใช่ไฟล์สำรองของ TaskGenius','err'); ev.target.value=''; return;
    }

    const stuCount=backup.students.length, hwCount=(backup.homeworks||[]).length, subCount=(backup.submissions||[]).length;
    const dateLabel = backup.exportedAt ? new Date(backup.exportedAt).toLocaleString('th-TH') : 'ไม่ทราบวันที่';
    const ok = confirm(
      `กู้คืนข้อมูลจากไฟล์สำรอง (สำรองไว้เมื่อ ${dateLabel})?\n\n`+
      `นักเรียน ${stuCount} คน · งาน ${hwCount} ชิ้น · การส่งงาน ${subCount} รายการ\n\n`+
      `⚠️ ข้อมูลปัจจุบันทั้งหมดของบัญชีนี้ (นักเรียน/งาน/การส่งงาน) จะถูกแทนที่ทั้งหมด\n`+
      `การกระทำนี้ย้อนกลับไม่ได้ — แนะนำให้สำรองข้อมูลปัจจุบันไว้ก่อนถ้ายังไม่ได้ทำ`
    );
    if(!ok){ ev.target.value=''; return; }

    const tid = CURRENT_TEACHER.id;
    showActionPopup('กำลังกู้คืนข้อมูล','กำลังสำรองข้อมูลปัจจุบันไว้ก่อน...','add');
    try{ _downloadBackupJSON(await _buildBackup(),'before_restore'); }catch(e){ actionPopupError('สำรองข้อมูลปัจจุบันก่อนกู้คืนไม่สำเร็จ จึงยกเลิกเพื่อความปลอดภัย: '+(e.message||e)); ev.target.value=''; return; }

    // 1) ล้างข้อมูลเดิมของครูคนนี้ทั้งหมด (ลำดับ: submissions → homeworks → students)
    const delSub = await SB.from('submissions').delete().eq('teacher_id', tid);
    if(delSub.error) throw delSub.error;
    const delHw = await SB.from('homeworks').delete().eq('teacher_id', tid);
    if(delHw.error) throw delHw.error;
    const delStu = await SB.from('students').delete().eq('teacher_id', tid);
    if(delStu.error) throw delStu.error;

    const CHUNK = 50;

    // 2) นักเรียน (id เป็นรหัสจริง คงไว้เหมือนเดิม)
    const studentsRows = backup.students.map(s=>({id:s.id, name:s.name, room:s.room, status:s.status||'active', teacher_id: tid}));
    for(let i=0;i<studentsRows.length;i+=CHUNK){
      const {error} = await SB.from('students').insert(studentsRows.slice(i,i+CHUNK));
      if(error) throw error;
    }

    // 3) งาน (ตัด id เดิมออก ให้ DB สร้าง id ใหม่ เพราะเป็น SERIAL)
    const hwRows = (backup.homeworks||[]).map(h=>({
      num:h.num, title:h.title, subject:h.subject||'', max_score:h.max_score||100, teacher_id: tid,
      deadline:h.deadline||null, file_url:h.file_url||null, file_name:h.file_name||null, room:h.room||'', term:h.term||1,
      ...(h.note?{note:h.note}:{})
    }));
    for(let i=0;i<hwRows.length;i+=CHUNK){
      const {error} = await SB.from('homeworks').insert(hwRows.slice(i,i+CHUNK));
      if(error) throw error;
    }

    // 4) การส่งงาน (ตัด id เดิมออก ให้ DB สร้าง UUID ใหม่)
    const subRows = (backup.submissions||[]).map(s=>({
      student_id:s.student_id, hw_num:s.hw_num, hw_title:s.hw_title||'', room:s.room||'',
      score:s.score, max_score:s.max_score||100, teacher_id: tid, submitted_at:s.submitted_at||new Date().toISOString(),
      term: s.term||1
    }));
    for(let i=0;i<subRows.length;i+=CHUNK){
      const {error} = await SB.from('submissions').insert(subRows.slice(i,i+CHUNK));
      if(error) throw error;
    }

    // 5) settings ที่ผูกกับครูคนนี้ — เปลี่ยน uid ท้ายคีย์ให้เป็นของบัญชีปัจจุบัน (เผื่อกู้คืนข้ามบัญชี)
    for(const row of (backup.settings||[])){
      if(typeof row.key !== 'string' || /^auto_backup_/.test(row.key)) continue;
      const newKey = row.key.replace(/_[0-9a-fA-F-]{36}$/, '_'+tid);
      const {error} = await SB.from('settings').upsert({key:newKey, value:row.value}, {onConflict:'key'});
      if(error) throw error;
    }

    actionPopupDone('กู้คืนข้อมูลสำเร็จ','กำลังโหลดข้อมูลใหม่...','add');
    await loadFromSupabase();
    if(typeof loadGlobalBypassIds==='function') await loadGlobalBypassIds();
    renderDashboard();
    renderManage();
  }catch(e){
    actionPopupError('กู้คืนข้อมูลไม่สำเร็จ: '+(e.message||e));
  } finally {
    ev.target.value='';
  }
}

// ╔══════════════════════════════════════════════════════╗
// ║  SECTION I: EXPORT (PDF / EXCEL)                   ║
// ╚══════════════════════════════════════════════════════╝
// ===== EXPORT =====
let exportType='pdf',exportRoomSel=new Set(),exportHWSel=new Set();
function openExportModal(type){
  if(type==='excel' && !checkFeatureGate('export_excel','Export Excel')) return;
  if(type==='excel' && !isPremium()) { showUpgradeModal('Export Excel เฉพาะแพลน Premium 🔒'); return; }
  if(type==='pdf'   && !checkFeatureGate('export_pdf','Export PDF'))   return;
  exportType=type;
  document.getElementById('export-modal-title').textContent=type==='pdf'?'📄 Export PDF':'📊 Export Excel';
  document.getElementById('export-go-label').textContent=type==='pdf'?'ดาวน์โหลด PDF':'ดาวน์โหลด Excel';
  document.getElementById('export-go-icon').textContent=type==='pdf'?'📄':'📊';
  const rooms=[...new Set(DB.students.map(s=>s.room))].filter(Boolean).sort();
  exportRoomSel=new Set(rooms);
  const rg=document.getElementById('export-room-grid');
  rg.innerHTML=rooms.map(r=>`<button class="room-cb checked" data-room="${r}" onclick="toggleExportRoom(this,'${r}')"><span>✓</span> ${r}</button>`).join('');

  // Subject filter dropdown
  const subjSel = document.getElementById('export-subj-filter');
  if(subjSel) {
    subjSel.innerHTML = '<option value="">— ทุกวิชา —</option>' + getSubjectNames().map(n=>`<option value="${n}">${n}</option>`).join('');
    subjSel.value = '';
  }

  _renderExportHWList('');
  document.getElementById('export-progress-bar').classList.remove('on');
  document.getElementById('export-progress-fill').style.width='0%';
  document.getElementById('export-go-btn').disabled=false;
  document.getElementById('export-modal').classList.add('on');
  updateExportScorePreview();
}

function _renderExportHWList(subjFilter) {
  // กรองตามห้องที่เลือกไว้ (exportRoomSel) เสมอ + กรองวิชาถ้ามีระบุ
  // ใช้ key "room|num" เพราะงานเลขเดียวกัน (ครั้งที่ X) อาจมีอยู่ได้หลายห้อง
  const hws = termHWs().filter(h=>
    (exportRoomSel.has(h.room)||!h.room) && (!subjFilter || h.subject===subjFilter)
  );
  exportHWSel = new Set(hws.map(h=>h.room+'|'+h.num));
  const multiRoom = exportRoomSel.size>1;
  const hf=document.getElementById('export-hw-filter');
  hf.innerHTML=`<button class="hw-cb checked" data-hw="all" onclick="toggleAllHW(this)">ทุกชิ้น</button>`
    +hws.map(h=>`<button class="hw-cb checked" data-hw="${h.room}|${h.num}" onclick="toggleExportHW(this,'${h.room}|${h.num}')">ชิ้นที่ ${h.num}${multiRoom?` <span style="font-size:9px;opacity:.6;">[${h.room}]</span>`:''} <span style="font-size:10px;opacity:.7;">/${h.maxScore||100}</span></button>`).join('');
  updateExportScorePreview();
}

function filterExportBySubject(val) {
  _renderExportHWList(val);
  // auto-fill คะแนนเก็บ from subject settings
  if(val) {
    const subj = DB.subjects.find(s=>(typeof s==='string'?s:s.name)===val);
    const collect = subj && typeof subj==='object' ? (subj.total||0) : 0;
    const inp = document.getElementById('export-collect-score');
    if(inp && collect) inp.value = collect;
    updateExportScorePreview();
  }
}

function updateExportScorePreview() {
  const selectedHWs = termHWs().filter(h=>exportHWSel.has(h.room+'|'+h.num));
  const totalMax = selectedHWs.reduce((s,h)=>s+(h.maxScore||100),0);
  const maxEl = document.getElementById('export-total-max');
  if(maxEl) maxEl.textContent = totalMax;
  const maxEl2 = document.getElementById('export-total-max-2');
  if(maxEl2) maxEl2.textContent = totalMax;
  const collectInp = document.getElementById('export-collect-score');
  const collectScore = collectInp ? (parseFloat(collectInp.value)||0) : 0;
  const ratioEl = document.getElementById('export-score-ratio');
  if(ratioEl) {
    if(totalMax>0 && collectScore>0) {
      const ratio = Math.round(collectScore/totalMax*1000)/1000;
      ratioEl.textContent = `(raw × ${ratio})`;
      ratioEl.style.color = 'var(--green-dark)';
    } else {
      ratioEl.textContent = 'กรอกคะแนนเก็บ';
      ratioEl.style.color = 'var(--text3)';
    }
  }
}
function closeExportModal(){document.getElementById('export-modal').classList.remove('on');}
function toggleExportRoom(btn,room){if(exportRoomSel.has(room)){exportRoomSel.delete(room);btn.classList.remove('checked');btn.querySelector('span').textContent='';}else{exportRoomSel.add(room);btn.classList.add('checked');btn.querySelector('span').textContent='✓';}const subjSel=document.getElementById('export-subj-filter');_renderExportHWList(subjSel?subjSel.value:'');}
function toggleExportHW(btn,key){if(exportHWSel.has(key)){exportHWSel.delete(key);btn.classList.remove('checked');}else{exportHWSel.add(key);btn.classList.add('checked');}const items=document.querySelectorAll('#export-hw-filter [data-hw]:not([data-hw="all"])');const allBtn=document.querySelector('#export-hw-filter [data-hw="all"]');if(allBtn)allBtn.classList.toggle('checked',exportHWSel.size===items.length);updateExportScorePreview();}
function toggleAllHW(btn){const items=[...document.querySelectorAll('#export-hw-filter [data-hw]:not([data-hw="all"])')];const allSelected=exportHWSel.size===items.length;items.forEach(b=>{const key=b.dataset.hw;if(allSelected){exportHWSel.delete(key);b.classList.remove('checked');}else{exportHWSel.add(key);b.classList.add('checked');}});btn.classList.toggle('checked',!allSelected);updateExportScorePreview();}
function exportSelectAll(sel){document.querySelectorAll('#export-room-grid .room-cb').forEach(btn=>{const room=btn.dataset.room;if(sel){exportRoomSel.add(room);btn.classList.add('checked');btn.querySelector('span').textContent='✓';}else{exportRoomSel.delete(room);btn.classList.remove('checked');btn.querySelector('span').textContent='';}});const subjSel=document.getElementById('export-subj-filter');_renderExportHWList(subjSel?subjSel.value:'');}
function buildExportData(){
  const selectedRooms=[...exportRoomSel].sort();
  const collectInp = document.getElementById('export-collect-score');
  const collectScore = collectInp ? (parseFloat(collectInp.value)||0) : 0;
  return selectedRooms.map(room=>{
    // เลือกเฉพาะชิ้นงานของห้องนี้จริงๆ (กันเลขชิ้นงานชนกับห้องอื่น)
    const selectedHWs=termHWs().filter(h=>(h.room===room||!h.room)&&exportHWSel.has(h.room+'|'+h.num)).sort((a,b)=>a.num-b.num);
    const hwTotalMax=selectedHWs.reduce((s,h)=>s+(h.maxScore||100),0);
    const students=DB.students.filter(s=>s.room===room).sort(stuCmp);
    const rows=students.map((s,idx)=>{
      const row={เลขที่:stuNo(s),เลขประจำตัว:s.id,'ชื่อ-นามสกุล':s.name,ห้อง:s.room};
      let totalScore=0,totalMax=0,doneCount=0;
      selectedHWs.forEach(h=>{const sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];const maxScore=authMaxScore(h,sub);if(sub){doneCount++;const sc=clampedItemScore(sub,maxScore);totalScore+=sc;totalMax+=maxScore;row['งานครั้งที่ '+h.num]=(sub.score!==null&&sub.score!==undefined)?sub.score:(sub.maxScore||h.maxScore||100);}else{totalMax+=maxScore;row['งานครั้งที่ '+h.num]='—';}});
      row['ส่งแล้ว']=doneCount+'/'+selectedHWs.length;
      row['คะแนนรวม']=totalScore;
      row['คะแนนเต็มรวม']=hwTotalMax;
      const _pctG=hwTotalMax>0?Math.round(totalScore/hwTotalMax*100):0;
      row['%คะแนน']=_pctG+'%';
      row['เกรด']=hwTotalMax>=100&&doneCount>0?calcGrade(_pctG):'—';
      if(collectScore>0 && hwTotalMax>0) {
        row['คะแนนเก็บ']=collectScore;
        row['คะแนนที่ได้']=Math.round(totalScore/hwTotalMax*collectScore*100)/100;
      }
      return row;
    });
    return{room,students,rows,homeworks:selectedHWs,collectScore,hwTotalMax};
  });
}
async function doExport(){
  if(exportRoomSel.size===0){toast('เลือกห้องอย่างน้อย 1 ห้อง','warn');return;}
  if(exportHWSel.size===0){toast('เลือกงานอย่างน้อย 1 ชิ้น','warn');return;}
  // ตรวจสอบ Plan สำหรับ Excel
  if(exportType==='excel'){
    const limit = checkPlanLimit('excel');
    if(!limit.ok){ showUpgradeModal(limit.msg); return; }
  }
  const btn=document.getElementById('export-go-btn');const pb=document.getElementById('export-progress-bar');const pf=document.getElementById('export-progress-fill');
  btn.disabled=true;pb.classList.add('on');pf.style.width='10%';
  try{
    // โหลดข้อมูลล่าสุดจาก Supabase ก่อน export เสมอ กันกรณีข้อมูลในเครื่อง (cache) ไม่ตรงกับที่บันทึกไว้จริง
    // (เช่น เพิ่งตรวจงาน/บันทึกคะแนนมา แต่ realtime sync ยังไม่ทันอัพเดต DB.submissions ในเครื่อง)
    if(USE_SUPABASE && SB){
      await Promise.all([reloadStudents(), reloadHomeworks(), reloadSubmissions()]);
    }
    pf.style.width='25%';
    const data=buildExportData();pf.style.width='40%';
    if(exportType==='excel'){
      const xlCheck = checkPlanLimit('excel');
      if(!xlCheck.ok){ btn.disabled=false;pb.classList.remove('on');pf.style.width='0%';showUpgradeModal(xlCheck.msg);return;}
      await exportExcel(data,pf);
    }else{await exportPDF(data,pf);}
    pf.style.width='100%';setTimeout(()=>{pb.classList.remove('on');pf.style.width='0%';closeExportModal();},800);
    toast('ดาวน์โหลดเสร็จแล้ว ✅');
  }catch(e){console.error(e);toast('เกิดข้อผิดพลาด: '+e.message,'err');}
  btn.disabled=false;
}
function exportExcel(data,pf){return new Promise(resolve=>{const wb=XLSX.utils.book_new();data.forEach((roomData,i)=>{const{room,rows,homeworks,collectScore,hwTotalMax}=roomData;const sheetName=room.replace(/[\\\/\?\*\[\]]/g,'').substring(0,31);const wsData=[];wsData.push([`รายงานการส่งงาน - ${room}`]);wsData.push([`งานที่รายงาน: ${homeworks.map(h=>'ครั้งที่ '+h.num+' '+h.title).join(', ')}`]);wsData.push([`วันที่พิมพ์: ${new Date().toLocaleDateString('th-TH',{year:'numeric',month:'long',day:'numeric'})}`]);wsData.push([]);const header=['เลขที่','เลขประจำตัว','ชื่อ-นามสกุล'];homeworks.forEach(h=>header.push('งานครั้งที่ '+h.num+'\n'+h.title.substring(0,15)+'\n(เต็ม '+(h.maxScore||100)+')'));const hasCollect = collectScore>0;
      header.push('ส่งแล้ว','คะแนนรวม',`คะแนนเต็ม(/${hwTotalMax})`,'%คะแนน','เกรด');
      if(hasCollect) header.push(`คะแนนที่ได้(/${collectScore})`);
      wsData.push(header);rows.forEach(r=>{const row=[r['เลขที่'],r['เลขประจำตัว'],r['ชื่อ-นามสกุล']];homeworks.forEach(h=>row.push(r['งานครั้งที่ '+h.num]));row.push(r['ส่งแล้ว'],r['คะแนนรวม'],r['คะแนนเต็มรวม'],r['%คะแนน'],r['เกรด']??'');if(hasCollect)row.push(r['คะแนนที่ได้']??'');wsData.push(row);});const ws=XLSX.utils.aoa_to_sheet(wsData);ws['!cols']=[{wch:6},{wch:14},{wch:Math.min(60,Math.max(18,...rows.map(r=>String(r['ชื่อ-นามสกุล']||'').length+4)))},...homeworks.map(()=>({wch:14})),{wch:10},{wch:10},{wch:10},{wch:8},...(hasCollect?[{wch:14}]:[])];const totalCols=3+homeworks.length+(hasCollect?5:4)-1;ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:totalCols}},{s:{r:1,c:0},e:{r:1,c:totalCols}},{s:{r:2,c:0},e:{r:2,c:totalCols}}];XLSX.utils.book_append_sheet(wb,ws,sheetName);pf.style.width=(40+(i+1)/data.length*50)+'%';});const date=new Date().toISOString().slice(0,10);XLSX.writeFile(wb,`รายงานส่งงาน_${date}.xlsx`);resolve();});}
async function exportPDF(data,pf){const{jsPDF}=window.jspdf;const doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a4'});let html=`<!DOCTYPE html><html><head><meta charset="UTF-8"><link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;700&display=swap" rel="stylesheet"><style>*{font-family:Sarabun,sans-serif;box-sizing:border-box;margin:0;padding:0;}body{font-size:11pt;color:#1E293B;}.page{padding:12mm 15mm;page-break-after:always;}.page:last-child{page-break-after:avoid;}.page-title{font-size:16pt;font-weight:700;color:#2563EB;margin-bottom:4px;}.page-meta{font-size:9pt;color:#64748B;margin-bottom:12px;border-bottom:2px solid #E2E8F0;padding-bottom:8px;}table{width:100%;border-collapse:collapse;font-size:10pt;}th{background:linear-gradient(135deg,#EBF2FF,#DBEAFE);color:#1E40AF;font-weight:700;padding:7px 6px;border:1px solid #BFDBFE;font-size:9pt;text-align:center;}td{padding:6px;border:1px solid #E2E8F0;vertical-align:middle;}tr:nth-child(even) td{background:#F8FAFF;}.num{text-align:center;color:#64748B;}.ok{text-align:center;color:#16A34A;font-weight:700;background:#DCFCE7!important;font-size:9pt;}.no{text-align:center;color:#94A3B8;font-size:9pt;}.pct-col{text-align:center;font-weight:700;}.footer{margin-top:8px;font-size:8pt;color:#94A3B8;text-align:right;}</style></head><body>`;data.forEach((roomData,i)=>{const{room,rows,homeworks,collectScore,hwTotalMax}=roomData;const dateStr=new Date().toLocaleDateString('th-TH',{year:'numeric',month:'long',day:'numeric'});html+=`<div class="page"><div class="page-title">📋 รายงานการส่งงาน — ${room}</div><div class="page-meta">งานที่รายงาน: ${homeworks.map(h=>'ครั้งที่ '+h.num+' ('+h.title+')').join(' · ')} &nbsp;|&nbsp; วันที่พิมพ์: ${dateStr} &nbsp;|&nbsp; นักเรียน ${rows.length} คน</div><table><thead><tr><th style="width:40px;">เลขที่</th><th style="width:90px;">เลขประจำตัว</th><th style="white-space:nowrap;">ชื่อ-นามสกุล</th>${homeworks.map(h=>`<th style="width:65px;">งานครั้งที่ ${h.num}<br><span style="font-size:8pt;font-weight:400;">(/${h.maxScore||100})</span></th>`).join('')}<th style="width:50px;">ส่งแล้ว</th><th style="width:55px;">คะแนนรวม</th><th style="width:40px;">%</th><th style="width:40px;background:#FAF5FF;color:#7C3AED;">เกรด</th>${collectScore>0?`<th style="width:60px;background:linear-gradient(135deg,#DCFCE7,#BBF7D0);color:#15803D;">คะแนนที่ได้<br><span style="font-size:7pt;font-weight:400;">(/${collectScore})</span></th>`:''}</tr></thead><tbody>${rows.map(r=>{const hwCells=homeworks.map(h=>{const v=r['งานครั้งที่ '+h.num];const isOk=v!==undefined&&v!=='—';const display=isOk?(typeof v==='number'?v:'✓'):'—';return `<td class="${isOk?'ok':'no'}">${display}</td>`;}).join('');const pct=parseInt(r['%คะแนน']);const pctColor=pct===100?'#16A34A':pct>=60?'#2563EB':'#EF4444';const totalScore=r['คะแนนรวม'];const totalMax=r['คะแนนเต็มรวม'];return `<tr><td class="num">${r['เลขที่']}</td><td class="num">${r['เลขประจำตัว']}</td><td style="white-space:nowrap;">${r['ชื่อ-นามสกุล']}</td>${hwCells}<td class="pct-col">${r['ส่งแล้ว']}</td><td class="pct-col" style="color:#6D28D9;font-weight:700;">${totalScore}<span style="font-size:8pt;color:#94A3B8;">/${totalMax}</span></td><td class="pct-col" style="color:${pctColor};">${r['%คะแนน']}</td><td class="pct-col" style="color:${r['เกรด']>=3?'#16A34A':r['เกรด']>=2?'#2563EB':r['เกรด']>=1?'#F59E0B':'#DC2626'};font-weight:800;">${r['เกรด']??'—'}</td>${collectScore>0?`<td class="pct-col" style="color:#15803D;font-weight:800;background:#F0FDF4;">${r['คะแนนที่ได้']??'—'}</td>`:''}</tr>`;}).join('')}</tbody></table><div class="footer">TaskGenius · พิมพ์วันที่ ${dateStr}</div></div>`;pf.style.width=(40+(i+1)/data.length*50)+'%';});html+='</body></html>';const win=window.open('','_blank','width=900,height=700');if(!win){toast('กรุณาอนุญาต Popup เพื่อ Export PDF','warn');return;}win.document.write(html);win.document.close();win.onload=()=>{setTimeout(()=>{win.focus();win.print();},800);};}

// ---- INIT ----
// ╔══════════════════════════════════════════════════════╗
// ║  SECTION E: DASHBOARD & UI RENDERING                ║
// ╚══════════════════════════════════════════════════════╝
// ===== MANAGE TABS =====
function switchManageTab(tab, btn){
  document.querySelectorAll('.mtab-page').forEach(p=>p.style.display='none');
  document.querySelectorAll('.mtab').forEach(b=>b.classList.remove('on'));
  const el=document.getElementById('mtab-'+tab);
  if(el)el.style.display='';
  if(btn)btn.classList.add('on');
  if(tab==='reset') renderAutoBackupList();
  if(tab==='subjects') renderSubjectsFull();
  if(tab==='homework') renderManage();
  if(tab==='grade') openGradeTab();
  if(tab==='sgs') openSGS();
}

// ╔══════════════════════════════════════════════════════╗
// ║  SECTION F: CRUD OPERATIONS (Add/Edit/Delete)       ║
// ╚══════════════════════════════════════════════════════╝
// ===== HW SAVE (supports edit+add) =====

function _hwFind(pred){const t=DB.currentTerm||1;return DB.homeworks.find(h=>(h.term||1)===t&&pred(h));}
var _hwEditing=null; // {num,room} ที่กำลังแก้ไข
function updateHWFormBanner(){_ensureHWNoteField();return _updateHWFormBanner0.apply(this,arguments);}
function _updateHWFormBanner0(){
  const numEl=document.getElementById('n-hwnum');if(!numEl)return;
  const row=numEl.parentElement&&numEl.parentElement.parentElement;if(!row)return;
  let b=document.getElementById('hw-edit-banner');
  if(!b){b=document.createElement('div');b.id='hw-edit-banner';b.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;border-radius:10px;margin-bottom:10px;font-size:13px;font-weight:700;font-family:Sarabun,sans-serif;';row.parentElement.insertBefore(b,row);}
  const t=DB.currentTerm||1;const termTxt=t===1?'☀️ เทอม 1':'🍂 เทอม 2';
  if(_hwEditing){
    b.style.background='#FEF3C7';b.style.color='#92400E';b.style.border='1.5px solid #FCD34D';
    b.innerHTML='<span>✏️ กำลังแก้ไขงานครั้งที่ '+_hwEditing.num+' · '+escapeHtml(_hwEditing.room||'')+' · '+termTxt+'</span><button type="button" onclick="cancelEditHW()" style="margin-left:auto;padding:4px 10px;border-radius:8px;border:1.5px solid #FCD34D;background:#fff;color:#92400E;font-weight:700;font-size:12px;cursor:pointer;font-family:Sarabun,sans-serif;">✕ ยกเลิกการแก้ไข</button>';
  } else {
    b.style.background=t===1?'#FFFBEB':'#F5F3FF';b.style.color=t===1?'#B45309':'#6D28D9';b.style.border='1.5px solid '+(t===1?'#FDE68A':'#DDD6FE');
    b.innerHTML='<span>📌 เพิ่มงานใหม่ลง '+termTxt+'</span>';
  }
}
function _hwNoteKey(room,term,num){return (room||'')+'|'+(term||1)+'|'+num;}
function _ensureHWNoteField(){
  if(document.getElementById('n-hwnote'))return;
  const anchor=document.getElementById('n-hwdeadline')||document.getElementById('n-hwtitle');
  if(!anchor)return;
  const box=document.createElement('div');
  box.style.cssText='margin-top:10px;';
  box.innerHTML='<label style="font-size:12px;font-weight:700;color:var(--text2);display:block;margin-bottom:4px;">📝 หมายเหตุ (แสดงในหน้านักเรียน)</label>'
    +'<textarea id="n-hwnote" rows="2" maxlength="300" placeholder="เช่น ส่งเป็นไฟล์ PDF / ทำในสมุด / นำมาส่งคาบหน้า" style="width:100%;box-sizing:border-box;padding:10px 12px;border:1.5px solid #E2E8F0;border-radius:10px;font-size:14px;font-family:Sarabun,sans-serif;resize:vertical;"></textarea>';
  const host=anchor.closest('.fg,.form-group,.field')||anchor.parentElement;
  host.parentNode.insertBefore(box,host.nextSibling);
}
// หน้านักเรียนอ่าน settings ไม่ได้ (RLS) จึงสำเนาหมายเหตุไปไว้ที่ homeworks.note ซึ่งนักเรียนอ่านได้
async function _syncHwNotesToColumn(){
  if(!USE_SUPABASE||!CURRENT_TEACHER||!DB.hwNotes)return;
  var tid=CURRENT_TEACHER.id;
  for(var i=0;i<DB.homeworks.length;i++){
    var h=DB.homeworks[i],n=DB.hwNotes[_hwNoteKey(h.room||'',h.term||1,h.num)];
    if(n&&!h.note){
      var r=await SB.from('homeworks').update({note:n}).eq('teacher_id',tid).eq('num',h.num).eq('room',h.room||'').eq('term',h.term||1);
      if(!r.error)h.note=n;else break;
    }
  }
}
async function _hwSaveNote(room,term,num,note,oldNum){
  DB.hwNotes=DB.hwNotes||{};
  if(oldNum!==undefined&&oldNum!==num)delete DB.hwNotes[_hwNoteKey(room,term,oldNum)];
  const k=_hwNoteKey(room,term,num);
  if(note)DB.hwNotes[k]=note;else delete DB.hwNotes[k];
  try{await sbSaveSettings('hw_notes',DB.hwNotes);}catch(e){toast('บันทึกหมายเหตุไม่สำเร็จ: '+e.message,'warn');}
  try{if(USE_SUPABASE&&CURRENT_TEACHER){await SB.from('homeworks').update({note:note||null}).eq('teacher_id',CURRENT_TEACHER.id).eq('num',num).eq('room',room||'').eq('term',term||1);var hh=DB.homeworks.find(function(x){return x.num===num&&(x.room||'')===(room||'')&&(x.term||1)===(term||1);});if(hh)hh.note=note||'';}}catch(e){}
}
function resetHWForm(){
  const _nt=document.getElementById('n-hwnote');if(_nt)_nt.value='';
  ['n-hwnum','n-hwtitle','n-hwmaxscore','n-hwpass','n-hwdeadline'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  const fi=document.getElementById('hw-file-input');if(fi)fi.value='';
  const fl=document.getElementById('hw-file-label');if(fl)fl.textContent='📂 คลิกเพื่อเลือกไฟล์ (PDF, Word, Excel, รูปภาพ)';
  const fp=document.getElementById('hw-file-preview-new');if(fp)fp.innerHTML='';
  _hwEditing=null;updateHWFormBanner();
}
function cancelEditHW(){resetHWForm();}
function openEditHW(num){
  const h=_hwFind(x=>x.num===num&&x.room===_hwRoom);
  if(!h)return;
  _hwEditing={num:h.num,room:h.room||_hwRoom};
  document.getElementById('n-hwnum').value=h.num;
  document.getElementById('n-hwtitle').value=h.title;
  document.getElementById('n-hwmaxscore').value=h.maxScore||100;
  var _pe=document.getElementById('n-hwpass');if(_pe)_pe.value=(h.passScore==null?'':h.passScore);
  const subj=document.getElementById('n-hwsubj');
  if(subj)subj.value=h.subject||'';
  if(document.getElementById('n-hwdeadline'))document.getElementById('n-hwdeadline').value=h.deadline||'';
  _ensureHWNoteField();
  const _nf=document.getElementById('n-hwnote');if(_nf)_nf.value=h.note||(DB.hwNotes||{})[_hwNoteKey(h.room||_hwRoom,h.term||DB.currentTerm||1,h.num)]||'';
  switchManageTab('homework',document.querySelectorAll('.mtab')[3]);
  updateHWFormBanner();
  const _t=document.getElementById('n-hwtitle');
  if(_t){_t.scrollIntoView({behavior:'smooth',block:'center'});_t.focus();}
}

// ===== RENDER MANAGE EXTENSIONS =====
function renderStudentsListManage(){
  const tbody=document.getElementById('sl-manage');
  if(!tbody)return;
  const q=(document.getElementById('manage-srch')?.value||'').trim().toLowerCase();
  const roomFilter=document.getElementById('filter-room-manage')?.value||'';
  const list=DB.students.filter(s=>
    (!roomFilter||s.room===roomFilter) &&
    (!q || s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q))
  ).sort((a,b)=>{
    const roomCmp=(a.room||'').localeCompare(b.room||'','th',{numeric:true,sensitivity:'base'});
    if(roomCmp!==0)return roomCmp;
    return stuCmp(a,b);
  });
  const cnt=document.getElementById('manage-stu-count');
  if(cnt) cnt.textContent = list.length+' คน';
  if(!list.length){
    tbody.innerHTML=`<tr><td colspan="4" style="text-align:center;padding:16px;color:var(--text3);font-size:13px;">ไม่พบนักเรียน</td></tr>`;
    return;
  }
  tbody.innerHTML=list.map(s=>{
    const hws=termHWs().filter(h=>!h.room||h.room===s.room);
    const doneCount=hws.filter(h=>DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]).length;
    const seqNum=stuNo(s);
    const isIn=s.status&&s.status!=='active';
    return `<tr style="${isIn?'opacity:.55;':''}">
      <td style="font-size:12px;color:var(--text2);text-align:center;">${seqNum}</td>
      <td style="font-size:12px;color:var(--text2);">${escapeHtml(s.id)}</td>
      <td style="font-size:13px;font-weight:600;${isIn?'text-decoration:line-through;':''}">${escapeHtml(s.name)}${isIn?' <span style="font-size:11px;text-decoration:none;display:inline-block;">'+(STU_ST_LABEL[s.status]||'')+'</span>':''}</td>
      <td style="font-size:12px;color:var(--text2);">${escapeHtml(s.room||'—')}</td>
      <td style="white-space:nowrap;">
        <button onclick="openStudentScoreModal('${s.id}')" title="ค้นหา/แก้ไขคะแนนทุกชิ้นงาน" style="padding:5px 8px;font-size:11px;font-weight:700;border-radius:7px;border:1.5px solid var(--purple);background:var(--purple-light);color:var(--purple);cursor:pointer;">📊 ${doneCount}/${hws.length}</button>
        <button onclick="openEditStu('${s.id}')" title="แก้ไขข้อมูลนักเรียน" style="padding:5px 8px;font-size:11px;font-weight:700;border-radius:7px;border:1.5px solid var(--blue);background:var(--blue-light);color:var(--blue-dark);cursor:pointer;margin-left:4px;">✏️</button>
        <button onclick="confirmDeleteStudentFromList('${s.id}')" title="ลบนักเรียน" style="padding:5px 8px;font-size:11px;font-weight:700;border-radius:7px;border:1.5px solid var(--red-light);background:var(--red-light);color:var(--red);cursor:pointer;margin-left:4px;">🗑️</button>
      </td>
    </tr>`;
  }).join('');
}

// ===== STUDENT SCORES MODAL (ค้นหานักเรียน -> ดู/แก้ไขคะแนนทุกชิ้นงานในที่เดียว) =====
let _ssmSid=null;
function openStudentScoreModal(sid){
  const s=DB.students.find(x=>x.id===sid);
  if(!s){toast('ไม่พบนักเรียน','err');return;}
  _ssmSid=sid;
  const info=document.getElementById('ssm-stu-info');
  if(info) info.textContent=s.name+' · รหัส '+s.id+' · ห้อง '+(s.room||'-');
  renderStudentScoreList();
  document.getElementById('student-scores-modal').classList.add('on');
}
function closeStudentScoreModal(){
  document.getElementById('student-scores-modal').classList.remove('on');
  _ssmSid=null;
}
function renderStudentScoreList(){
  const list=document.getElementById('ssm-list');
  const s=DB.students.find(x=>x.id===_ssmSid);
  if(!list||!s)return;
  const hws=termHWs().filter(h=>!h.room||h.room===s.room).sort((a,b)=>a.num-b.num);
  if(!hws.length){
    list.innerHTML='<div style="text-align:center;color:var(--text3);font-size:13px;padding:16px;">ห้องนี้ยังไม่มีชิ้นงานในเทอม '+(DB.currentTerm||1)+'</div>';
    return;
  }
  list.innerHTML=hws.map(h=>{
    const sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];
    const hasSub=!!sub;
    const scoreVal=hasSub&&sub.score!==null&&sub.score!==undefined?sub.score:'';
    const statusBadge=hasSub
      ?'<span style="color:var(--green-dark);font-weight:700;">✅ ส่งแล้ว</span>'
      :'<span style="color:var(--text3);">⬜ ยังไม่ส่ง</span>';
    return `<div class="ssm-row" data-num="${h.num}" style="display:flex;align-items:center;gap:8px;padding:10px;border-radius:10px;border:1.5px solid var(--border);background:#fff;">
      <div style="flex:1;min-width:0;">
        <div style="font-size:13px;font-weight:700;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">ครั้งที่ ${h.num}: ${escapeHtml(h.title)}</div>
        <div style="font-size:11px;color:var(--text3);margin-top:2px;">${escapeHtml(h.subject||'ไม่ระบุวิชา')} · เต็ม ${h.maxScore||100} · ${statusBadge}</div>
      </div>
      <input type="number" class="ssm-score-input" data-orig="${scoreVal}" min="0" max="${h.maxScore||100}" placeholder="${hasSub?'✓':'—'}" value="${scoreVal}" oninput="markSSMDirty(this)" style="width:64px;padding:8px 6px;border-radius:8px;border:1.5px solid var(--border);font-size:14px;text-align:center;font-family:Sarabun,sans-serif;flex-shrink:0;">
      <button onclick="saveOneStudentScore(${h.num})" title="บันทึกคะแนนชิ้นนี้" style="padding:8px 9px;font-size:13px;border-radius:8px;border:none;background:var(--blue-light);color:var(--blue-dark);cursor:pointer;flex-shrink:0;">💾</button>
      ${hasSub?`<button onclick="clearOneStudentScore(${h.num})" title="ลบการส่ง" style="padding:8px 9px;font-size:13px;border-radius:8px;border:none;background:var(--red-light);color:var(--red);cursor:pointer;flex-shrink:0;">🗑️</button>`:''}
    </div>`;
  }).join('');
}
function markSSMDirty(input){
  const row=input.closest('.ssm-row');
  if(row) row.style.borderColor = input.value!==input.dataset.orig ? 'var(--purple)' : 'var(--border)';
}
async function saveOneStudentScore(num){
  const s=DB.students.find(x=>x.id===_ssmSid);
  if(!s)return;
  const row=document.querySelector(`.ssm-row[data-num="${num}"]`);
  const input=row?.querySelector('.ssm-score-input');
  if(!input)return;
  const hw=DB.homeworks.find(h=>h.num===num&&(!h.room||h.room===s.room)&&(h.term||1)===(DB.currentTerm||1));
  if(!hw){toast('ไม่พบชิ้นงานนี้','err');return;}
  const raw=input.value.trim();
  if(raw!==''){
    const val=parseFloat(raw);
    if(isNaN(val)){toast('กรอกตัวเลขคะแนน','warn');return;}
    if(val<0||val>(hw.maxScore||100)){toast('คะแนนต้องอยู่ระหว่าง 0-'+(hw.maxScore||100),'warn');return;}
  }
  const score=raw===''?null:parseFloat(raw);
  try{
    await sbRecordSubmission({sid:s.id,hwNum:num,hwTitle:hw.title,room:s.room,score,maxScore:hw.maxScore||100,term:hw.term||1});
    toast('บันทึกคะแนนแล้ว ✅');
    renderStudentScoreList();
    renderStudentsListManage();
  }catch(e){
    toast('บันทึกไม่สำเร็จ: '+e.message,'err');
  }
}
async function clearOneStudentScore(num){
  const s=DB.students.find(x=>x.id===_ssmSid);
  if(!s)return;
  if(!confirm('ลบการส่งงานชิ้นนี้ของ '+s.name+'?'))return;
  try{
    if(USE_SUPABASE&&SB){
      const tid=CURRENT_TEACHER?CURRENT_TEACHER.id:'';
      const _hwTerm=DB.currentTerm||1;
      const{error}=await SB.from('submissions').delete().eq('student_id',s.id).eq('hw_num',num).eq('room',s.room||'').eq('teacher_id',tid).eq('term',_hwTerm);
      if(error)throw error;
      await reloadSubmissions();
    }else{
      const _delHW=_hwFind(x=>x.num===num&&x.room===s.room);
      delete DB.submissions[subKey(s.id,num,s.room,_delHW?.term||DB.currentTerm||1)];
      saveDB();
    }
    renderDashboard();
    toast('ลบการส่งแล้ว');
    renderStudentScoreList();
    renderStudentsListManage();
  }catch(e){
    toast('ลบไม่สำเร็จ: '+e.message,'err');
  }
}
async function saveAllStudentScores(){
  const s=DB.students.find(x=>x.id===_ssmSid);
  if(!s)return;
  const rows=[...document.querySelectorAll('#ssm-list .ssm-row')];
  const changed=rows.filter(r=>{
    const input=r.querySelector('.ssm-score-input');
    return input&&input.value!==input.dataset.orig;
  });
  if(!changed.length){toast('ไม่มีรายการที่แก้ไข','warn');return;}
  showActionPopup('กำลังบันทึกคะแนน',s.name+' · '+changed.length+' รายการ','edit');
  let ok=0,fail=0;
  for(const row of changed){
    const num=parseInt(row.dataset.num);
    const input=row.querySelector('.ssm-score-input');
    const hw=DB.homeworks.find(h=>h.num===num&&(!h.room||h.room===s.room)&&(h.term||1)===(DB.currentTerm||1));
    if(!hw){fail++;continue;}
    const raw=input.value.trim();
    if(raw!==''){
      const val=parseFloat(raw);
      if(isNaN(val)||val<0||val>(hw.maxScore||100)){fail++;continue;}
    }
    const score=raw===''?null:parseFloat(raw);
    try{
      await sbRecordSubmission({sid:s.id,hwNum:num,hwTitle:hw.title,room:s.room,score,maxScore:hw.maxScore||100,term:hw.term||1});
      ok++;
    }catch(e){fail++;}
  }
  renderStudentScoreList();
  renderStudentsListManage();
  if(fail===0) actionPopupDone('บันทึกคะแนนแล้ว ✅',s.name+' · สำเร็จ '+ok+' รายการ','edit');
  else actionPopupError('บันทึกสำเร็จ '+ok+' รายการ ผิดพลาด '+fail+' รายการ');
}

function renderManage(){
  try{updateHWFormBanner();}catch(e){}
  renderStudentsListManage();
  renderPlanLimitBadges();
  renderSubjectsFull();
  // populate วิชาใน form เพิ่มงาน
  const nhSubj = document.getElementById('n-hwsubj');
  if(nhSubj) {
    const cur = nhSubj.value;
    nhSubj.innerHTML = '<option value="">— เลือกวิชา —</option>' + getSubjectNames().map(n=>`<option>${n}</option>`).join('');
    if(cur) nhSubj.value = cur;
  }
  // quick subject list in homework tab
  const ql = document.getElementById('subj-quick-list');
  if(ql) {
    const names = getSubjectNames();
    if(names.length) {
      ql.innerHTML = names.map(n => {
        const s = getSubjectObj(n);
        const per = s && s.hwCount > 0 ? Math.round((s.total/s.hwCount)*100)/100 : 100;
        const count = termHWs().filter(h=>h.subject===n).length;
        return '<div style="background:#fff;border:1.5px solid #86EFAC;border-radius:10px;padding:6px 12px;">' +
          '<div style="font-size:13px;font-weight:700;color:var(--green-dark);">' + n + '</div>' +
          '<div style="font-size:11px;color:var(--text2);">' + count + ' ชิ้น · ' + per + ' คะแนน/ชิ้น</div>' +
          '</div>';
      }).join('');
    } else {
      ql.innerHTML = '<div style="font-size:13px;color:var(--text3);">ยังไม่มีวิชา — ไปที่แท็บ 📚 วิชา</div>';
    }
  }
  const allRooms=[...new Set([...DB.rooms,...DB.students.map(x=>x.room)])].filter(Boolean).sort();
  const filterSel=document.getElementById('filter-room-manage');
  if(filterSel){
    const cur=filterSel.value;
    filterSel.innerHTML='<option value="">ทุกห้อง</option>'+allRooms.map(r=>`<option ${r===cur?'selected':''}>${r}</option>`).join('');
  }
  // Room cards
  const chips=document.getElementById('room-chips');
  if(chips)chips.innerHTML=allRooms.length
    ?allRooms.map(r=>{
        const cnt=_roomCountTxt(r).replace(' คน','');
        return `<div class="room-card" style="cursor:pointer;" onclick="viewRoomStudents('${r}')" title="ดูรายชื่อนักเรียน">
          <div style="display:flex;flex-direction:column;gap:2px;">
            <div class="room-card-name">${r}</div>
            <div class="room-card-count">${cnt} คน</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <span style="font-size:12px;color:var(--purple);font-weight:600;">ดูรายชื่อ →</span>
            <button onclick="event.stopPropagation();delRoom(this.dataset.r)" data-r="${r}" style="padding:6px 12px;font-size:12px;font-weight:700;border-radius:8px;border:none;background:var(--red-light);color:var(--red);cursor:pointer;">ลบ</button>
          </div>
        </div>`;
      }).join('')
    :'<div style="font-size:13px;color:var(--text3);text-align:center;padding:12px;grid-column:1/-1;">ยังไม่มีห้องเรียน</div>';
  populateHWRoomSelect();
  const hwList=document.getElementById('hw-card-list');
  if(hwList){
    const hwsToShow=_hwRoom?termHWs().filter(h=>!h.room||h.room===_hwRoom):[];
    if(!_hwRoom){hwList.innerHTML='<div style="font-size:13px;color:#92400E;text-align:center;padding:16px;background:#FFF7ED;border-radius:10px;border:1.5px solid #FED7AA;">👆 เลือกห้องเรียนด้านบนก่อน จึงจะเพิ่มชิ้นงานได้</div>';
    }else if(!hwsToShow.length){hwList.innerHTML=`<div style="font-size:13px;color:var(--text3);text-align:center;padding:12px;">ยังไม่มีชิ้นงานสำหรับ ${_hwRoom} เทอม ${DB.currentTerm||1}</div>`;
    }else{
      const roomStus=DB.students.filter(s=>s.room===_hwRoom);
      hwList.innerHTML=hwsToShow.map(h=>{const locked=isHWLocked(h);const now=new Date();let dlBadge='<span class="deadline-badge dl-none">ไม่มีกำหนด</span>';if(h.deadline){const dl=new Date(h.deadline);const diff=Math.round((dl-now)/86400000);if(diff<0)dlBadge=`<span class="deadline-badge dl-late">เกิน ${Math.abs(diff)} วัน</span>`;else if(diff<=3)dlBadge=`<span class="deadline-badge dl-soon">เหลือ ${diff} วัน</span>`;else dlBadge=`<span class="deadline-badge dl-ok">${dl.toLocaleDateString('th-TH',{day:'numeric',month:'short'})}</span>`;}const submitted=Object.keys(DB.submissions).filter(k=>{const[sid]=k.split('_'+h.num);return k===sid+'_'+h.num&&roomStus.some(s=>s.id===sid);}).length;const lo=locked?`<div style="position:absolute;inset:0;background:rgba(239,68,68,0.08);border-radius:12px;display:flex;align-items:center;justify-content:flex-end;padding:0 10px;pointer-events:none;"><span style="font-size:11px;font-weight:700;color:var(--red);background:#FEE2E2;padding:3px 8px;border-radius:20px;border:1px solid #FCA5A5;">🔒 ล็อค</span></div>`:'';const ws=locked?'position:relative;opacity:0.7;':'position:relative;';return `<div class="hw-card-item" style="${ws}">${lo}<div class="hw-card-num" style="${locked?'background:#FEE2E2;color:var(--red);':''}">${h.num}</div><div class="hw-card-info"><div class="hw-card-title">${escapeHtml(h.title)}${locked?' <span style="font-size:11px;color:var(--red);">🔒</span>':''}</div><div class="hw-card-sub">${h.subject||''} · เต็ม ${h.maxScore||100} · ส่ง ${submitted}/${roomStus.length} · ${dlBadge}</div>${h.fileUrl?'<div style="margin-top:4px;display:flex;align-items:center;gap:6px;"><span style="font-size:12px;">'+getFileIcon(h.fileName)+'</span><span style="font-size:11px;color:var(--green-dark);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:150px;">'+(h.fileName||'ไฟล์แนบ')+'</span><button onclick="removeHWFile('+h.num+')" style="padding:2px 6px;font-size:10px;border-radius:6px;border:none;background:var(--red-light);color:var(--red);cursor:pointer;">ลบไฟล์</button></div>':''}</div>${locked?`<button onclick="openRenewalFlow()" style="padding:6px 10px;font-size:12px;font-weight:700;border-radius:8px;border:none;background:#FEE2E2;color:var(--red);cursor:pointer;white-space:nowrap;">💳 ต่ออายุ</button>`:`<button onclick="openEditHW(${h.num})" style="padding:6px 10px;font-size:12px;font-weight:700;border-radius:8px;border:1.5px solid var(--blue);background:var(--blue-light);color:var(--blue-dark);cursor:pointer;margin-right:4px;white-space:nowrap;">แก้ไข</button><button onclick="delHW(${h.num},'${h.room}')" style="padding:6px 10px;font-size:12px;font-weight:700;border-radius:8px;border:none;background:var(--red-light);color:var(--red);cursor:pointer;white-space:nowrap;">ลบ</button>`}</div>`;}).join('');
    }
  }
}

// ╔══════════════════════════════════════════════════════╗
// ║  SECTION G: QR / BARCODE SCANNER                   ║
// ╚══════════════════════════════════════════════════════╝
// ===== QR / BARCODE =====
let _codeType='qr',_modalCodeType='qr',_lastImportedStudents=[];

function setCodeType(type){
  _codeType=type;
  document.getElementById('codetype-qr').classList.toggle('on',type==='qr');
  document.getElementById('codetype-bar').classList.toggle('on',type==='barcode');
}

function generateCodeEl(value,type,label,size){
  size=size||80;
  const wrap=document.createElement('div');
  wrap.style.cssText='text-align:center;padding:6px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;';
  if(type==='qr'){
    const canvas=document.createElement('canvas');
    wrap.appendChild(canvas);
    try{QRCode.toCanvas(canvas,value,{width:size,margin:1,errorCorrectionLevel:'M'},function(){});}catch(e){}
  }else{
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.style.width=size+'px';
    wrap.appendChild(svg);
    try{JsBarcode(svg,value,{format:'CODE128',width:1.5,height:Math.round(size*0.5),displayValue:false,margin:2});}catch(e){}
  }
  const lbl=document.createElement('div');
  lbl.style.cssText='font-size:11px;margin-top:4px;font-weight:700;color:#1e293b;word-break:break-all;';
  lbl.textContent=label;
  wrap.appendChild(lbl);
  return wrap;
}

function previewCodes(){
  const students=_lastImportedStudents.length?_lastImportedStudents:DB.students;
  const area=document.getElementById('code-preview-area');
  if(!students.length){toast('ไม่มีนักเรียน','warn');return;}
  area.style.display='block';area.innerHTML='';
  const grid=document.createElement('div');
  grid.style.cssText='display:grid;grid-template-columns:repeat(3,1fr);gap:8px;';
  students.slice(0,9).forEach(function(s){grid.appendChild(generateCodeEl(s.id,_codeType,s.name.substring(0,10),72));});
  area.appendChild(grid);
  if(students.length>9){const more=document.createElement('div');more.style.cssText='text-align:center;font-size:12px;color:var(--text3);margin-top:8px;';more.textContent='+ '+(students.length-9)+' คนอื่น (แสดงใน PDF)';area.appendChild(more);}
  document.getElementById('qr-gen-card').style.display='';
}

function previewModalCodes(){
  const roomFilter=document.getElementById('code-room-filter').value;
  const students=DB.students.filter(function(s){return !roomFilter||s.room===roomFilter;});
  const grid=document.getElementById('modal-code-grid');
  const preview=document.getElementById('modal-code-preview');
  if(!students.length){toast('ไม่มีนักเรียน','warn');return;}
  grid.innerHTML='';
  students.slice(0,12).forEach(function(s){grid.appendChild(generateCodeEl(s.id,_modalCodeType,s.name.substring(0,12),72));});
  preview.style.display='block';
}

function openCodeModal(){
  _modalCodeType='barcode'; 
  const allRooms=[...new Set(DB.students.map(s=>s.room))].filter(Boolean).sort();
  const sel=document.getElementById('code-room-filter');
  if(!sel){ toast('เกิดข้อผิดพลาด: modal ไม่พบ','err'); return; } 
  sel.innerHTML='<option value="">ทุกห้อง</option>'+allRooms.map(r=>`<option>${r}</option>`).join('');
  document.getElementById('modal-code-preview').style.display='none';
  document.getElementById('modal-code-grid').innerHTML='';
  document.getElementById('code-modal').classList.add('on');
}
function closeCodeModal(){document.getElementById('code-modal').classList.remove('on');}

async function downloadCodesPDF(){
  const students=_lastImportedStudents.length?_lastImportedStudents:DB.students;
  await _generateCodesPDF(students,_codeType,'codes');
}
async function downloadModalCodesPDF(){
  const roomFilter=document.getElementById('code-room-filter').value;
  const students=DB.students.filter(function(s){return !roomFilter||s.room===roomFilter;});
  await _generateCodesPDF(students,_modalCodeType,'codes');
}

async function _generateCodesPDF(students,type,filename){
  if(!students.length){toast('ไม่มีนักเรียน','warn');return;}
  toast('กำลังสร้าง PDF...');
  const {jsPDF}=window.jspdf;
  const doc=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});
  const perRow=type==='qr'?4:3;
  const cellW=type==='qr'?44:60;
  const cellH=type==='qr'?52:38;
  const marginX=(210-perRow*cellW)/2;
  let row=0,col=0;
  for(let i=0;i<students.length;i++){
    const s=students[i];
    const px=marginX+col*cellW;
    const py=20+row*cellH;
    if(type==='qr'){
      const canvas=document.createElement('canvas');
      await new Promise(function(res){QRCode.toCanvas(canvas,s.id,{width:120,margin:1,errorCorrectionLevel:'M'},res);});
      doc.addImage(canvas.toDataURL('image/png'),'PNG',px+2,py+1,cellW-8,cellW-8);
      doc.setFontSize(7);doc.setFont('helvetica','bold');
      doc.text(s.id,px+cellW/2,py+cellW-5,{align:'center'});
      doc.setFontSize(6);doc.setFont('helvetica','normal');
      doc.text(s.name.length>16?s.name.substring(0,16)+'...':s.name,px+cellW/2,py+cellW-1,{align:'center'});
    }else{
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      JsBarcode(svg,s.id,{format:'CODE128',width:1.5,height:35,displayValue:false,margin:2});
      const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
      const canvas2=document.createElement('canvas');
      canvas2.width=200;canvas2.height=60;
      const ctx=canvas2.getContext('2d');
      const img2=new Image();
      await new Promise(function(res){img2.onload=res;img2.src=url;});
      ctx.fillStyle='#fff';ctx.fillRect(0,0,200,60);ctx.drawImage(img2,0,0,200,60);
      URL.revokeObjectURL(url);
      doc.addImage(canvas2.toDataURL('image/png'),'PNG',px+2,py+2,cellW-4,cellH-12);
      doc.setFontSize(6);doc.setFont('helvetica','bold');
      doc.text(s.id,px+cellW/2,py+cellH-7,{align:'center'});
      doc.setFontSize(5.5);doc.setFont('helvetica','normal');
      doc.text(s.name.length>18?s.name.substring(0,18)+'...':s.name,px+cellW/2,py+cellH-3,{align:'center'});
    }
    doc.setDrawColor(220,220,220);doc.rect(px,py,cellW,cellH);
    col++;
    if(col>=perRow){col=0;row++;if(py+cellH+cellH>275&&i<students.length-1){doc.addPage();row=0;}}
  }
  doc.save(filename+'_'+type+'_'+new Date().toISOString().slice(0,10)+'.pdf');
  toast('ดาวน์โหลด PDF แล้ว');
}

function printCodes(){_printCodesWindow(_lastImportedStudents.length?_lastImportedStudents:DB.students,_codeType);}
function printModalCodes(){
  const roomFilter=document.getElementById('code-room-filter').value;
  _printCodesWindow(DB.students.filter(function(s){return !roomFilter||s.room===roomFilter;}),_modalCodeType);
}

function _printCodesWindow(students,type){
  if(!students.length){toast('ไม่มีนักเรียน','warn');return;}
  const itemW=type==='qr'?'23%':'30%';
  let html='';
  students.forEach(function(s){
    if(type==='qr'){
      const canvas=document.createElement('canvas');
      QRCode.toCanvas(canvas,s.id,{width:100,margin:1},function(){});
      html+='<div style="display:inline-block;width:'+itemW+';text-align:center;padding:6px;border:1px solid #ccc;box-sizing:border-box;margin:2px;vertical-align:top;"><img src="'+canvas.toDataURL()+'" style="width:80px;height:80px;"><br><b style="font-size:9pt;">'+s.id+'</b><br><span style="font-size:7pt;">'+s.name+'</span></div>';
    }else{
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      JsBarcode(svg,s.id,{format:'CODE128',width:1.5,height:40,displayValue:false,margin:2});
      html+='<div style="display:inline-block;width:'+itemW+';text-align:center;padding:6px;border:1px solid #ccc;box-sizing:border-box;margin:2px;vertical-align:top;"><img src="data:image/svg+xml;base64,'+btoa(new XMLSerializer().serializeToString(svg))+'" style="width:100%;height:36px;"><br><b style="font-size:9pt;">'+s.id+'</b><br><span style="font-size:7pt;">'+s.name+'</span></div>';
    }
  });
  const win=window.open('','_blank','width=800,height=600');
  if(!win){toast('กรุณาอนุญาต Popup','warn');return;}
  win.document.write('<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Codes</title><style>@page{size:A4;margin:10mm}body{font-family:sans-serif;padding:0;margin:0}</style></head><body><div style="padding:4px;">'+html+'</div><scr'+'ipt>window.onload=function(){window.print();}<\/scr'+'ipt></body></html>');
  win.document.close();
}

// Patch confirmXLImport to show QR card after import
async function confirmXLImport(){
  _lastImportedStudents=[...xlImportData];
  const newStudents=xlImportData.filter(s=>!DB.students.find(x=>x.id===s.id)).map(s=>({...s,room:s.room||DB.rooms[0]||''}));
  const skipped=xlImportData.length-newStudents.length;

  // ตรวจ plan limit
  if(!isPremium()) {
    const newRoomsInImport = [...new Set(newStudents.map(s=>s.room))].filter(r=>!DB.rooms.includes(r));
    const totalRooms = DB.rooms.length + newRoomsInImport.length;
    if(totalRooms > FREE_LIMITS.rooms) {
      showUpgradeModal(`นำเข้าจะทำให้มี ${totalRooms} ห้อง เกินขีดจำกัด Free Plan (${FREE_LIMITS.rooms} ห้อง) 🔒`);
      return;
    }
  }

  // ตรวจ student per-room limit (free plan)
  if(!isPremium()) {
    const roomGroups = {};
    newStudents.forEach(s => { roomGroups[s.room] = (roomGroups[s.room]||0) + 1; });
    for(const [room, count] of Object.entries(roomGroups)) {
      const existing = DB.students.filter(s => s.room === room).length;
      if(existing + count > FREE_LIMITS.studentsPerRoom) {
        showUpgradeModal(`ห้อง ${room} จะมีนักเรียน ${existing+count} คน เกินขีดจำกัด Free Plan (${FREE_LIMITS.studentsPerRoom} คน/ห้อง) 🔒`);
        return;
      }
    }
  }

  if(!newStudents.length) { toast('ไม่มีรายการใหม่ให้นำเข้า','warn'); return; }

  showActionPopup('กำลังอัพโหลด...','เตรียมบันทึกรายชื่อ '+newStudents.length+' คน...','upload');
  try {
    await sbImportStudents(newStudents);
    try{await _seqKeepImportOrder(newStudents);}catch(_){}
    const newRooms=[...new Set(newStudents.map(s=>s.room))].filter(r=>!DB.rooms.includes(r));
    if(newRooms.length){
      DB.rooms=[...new Set([...DB.rooms,...newRooms])].sort();
      await sbSaveSettings('rooms', DB.rooms);
    }
    cancelXLImport();renderManage();
    const qrc=document.getElementById('qr-gen-card');
    if(qrc&&_lastImportedStudents.length>0)qrc.style.display='';
    actionPopupDone('นำเข้าเรียบร้อย','เพิ่ม '+newStudents.length+' คน'+(skipped?' (ข้าม '+skipped+' ซ้ำ)':''),'upload');
  } catch(e){
    const msg = e.message || String(e);
    closeActionPopup();
    if(msg.includes('constraint') || msg.includes('unique') || msg.includes('duplicate')) {
      toast('นำเข้าบางส่วนไม่สำเร็จ: รหัสนักเรียนซ้ำกับระบบ','warn');
    } else {
      toast('นำเข้าไม่สำเร็จ: '+msg,'err');
    }
  }
}
// ===== EXPIRY SYSTEM =====
function getExpiryInfo(expiresAt) {
  if(!expiresAt) return {status:'none', label:'ไม่มีกำหนด', daysLeft:null, pct:100};
  const now = new Date();
  const exp = new Date(expiresAt);
  const diffMs = exp - now;
  const daysLeft = Math.ceil(diffMs / 86400000);
  if(daysLeft < 0) return {status:'expired', label:'หมดอายุแล้ว', daysLeft, pct:0};
  if(daysLeft <= 7) return {status:'danger', label:'เหลือ '+daysLeft+' วัน', daysLeft, pct: Math.max(0,daysLeft/7*100)};
  if(daysLeft <= 30) return {status:'warn', label:'เหลือ '+daysLeft+' วัน', daysLeft, pct: Math.max(0,daysLeft/30*100)};
  return {status:'ok', label:'เหลือ '+daysLeft+' วัน', daysLeft, pct:100};
}

function renderExpireBadge(expiresAt) {
  const info = getExpiryInfo(expiresAt);
  const colorMap = {none:'expire-ok',ok:'expire-ok',warn:'expire-warn',danger:'expire-danger',expired:'expire-expired'};
  const barColor = {none:'var(--green)',ok:'var(--green)',warn:'var(--yellow)',danger:'var(--red)',expired:'#CBD5E1'};
  return `<div>
    <span class="expire-badge ${colorMap[info.status]}">⏱ ${info.label}</span>
    ${info.daysLeft!==null?`<div class="countdown-bar"><div class="countdown-fill" style="width:${info.pct}%;background:${barColor[info.status]};"></div></div>`:''}
  </div>`;
}

// Auto-check expiry เมื่อ login

// Countdown timer สำหรับครู (แสดงใน topbar)
let _expiryTimer = null;
function startExpiryCountdown(expiresAt) {
  const el = document.getElementById('teacher-expiry-display');
  if(!el || !expiresAt) return;
  if(_expiryTimer) clearInterval(_expiryTimer);
  function update() {
    const info = getExpiryInfo(expiresAt);
    const barColor = {ok:'var(--green)',warn:'var(--yellow)',danger:'var(--red)',expired:'#CBD5E1'};
    el.innerHTML = `<span class="expire-badge ${
      info.status==='ok'?'expire-ok':
      info.status==='warn'?'expire-warn':
      info.status==='danger'?'expire-danger':'expire-expired'
    }" style="font-size:11px;padding:2px 8px;">⏱ ${info.label}</span>`;
    if(info.status === 'expired') {
      clearInterval(_expiryTimer);
      toast('บัญชีของคุณหมดอายุแล้ว — กด ต่ออายุ ด้านบน', 'err');
      showLockedDataBanner(0);
      setTimeout(()=>logout(), 3000);
    }
  }
  update();
  _expiryTimer = setInterval(update, 60000);
}
  function openSetExpiry(tid, currentExpiry) {
  const current = currentExpiry ? new Date(currentExpiry).toISOString().slice(0,10) : '';
  const result = prompt(
    'ตั้งอายุการใช้งานสำหรับครูคนนี้\n\n' +
    'พิมพ์วันหมดอายุ (YYYY-MM-DD) หรือจำนวนวัน (เช่น 30, 90, 365)\n' +
    'พิมพ์ "ไม่มี" เพื่อล้างการกำหนด\n\n' +
    'ปัจจุบัน: ' + (current || 'ไม่มีกำหนด'),
    current
  );
  if(result === null) return;
  let expiresAt = null;
  if(result.trim() === 'ไม่มี' || result.trim() === '') {
    expiresAt = null;
  } else if(/^\d+$/.test(result.trim())) {
    const d = new Date();
    d.setDate(d.getDate() + parseInt(result.trim()));
    expiresAt = d.toISOString();
  } else if(/^\d{4}-\d{2}-\d{2}$/.test(result.trim())) {
    expiresAt = new Date(result.trim()).toISOString();
  } else {
    toast2('รูปแบบไม่ถูกต้อง','err'); return;
  }
  saveTeacherExpiry(tid, expiresAt);
}

async function saveTeacherExpiry(tid, expiresAt) {
  const {error} = await SB.from('teachers').update({
    expires_at: expiresAt,
    status: expiresAt && new Date(expiresAt) < new Date() ? 'expired' : 'approved'
  }).eq('id', tid);
  if(error){toast2('บันทึกไม่สำเร็จ: '+error.message,'err');return;}
  toast2('บันทึกอายุการใช้งานแล้ว ✅');
  loadSuperAdminPanel();
}

// ===== AVATAR UPLOAD =====
const AVATAR_MAX_MB = 2;
const AVATAR_ALLOWED = ['image/jpeg','image/png'];

async function uploadAvatar(file, teacherId) {
  if(!file) return null;
  if(!AVATAR_ALLOWED.includes(file.type)) {
    toast('อนุญาตเฉพาะ JPG/PNG เท่านั้น','err'); return null;
  }
  if(file.size > AVATAR_MAX_MB * 1024 * 1024) {
    toast('ไฟล์ใหญ่เกิน '+AVATAR_MAX_MB+'MB','err'); return null;
  }
  const ext = file.type === 'image/png' ? 'png' : 'jpg';
  const path = `${teacherId}/avatar.${ext}`;
  const { error } = await SB.storage.from('avatars').upload(path, file, {
    upsert: true, contentType: file.type
  });
  if(error) { toast('อัพโหลดไม่สำเร็จ: '+error.message,'err'); return null; }
  const { data } = SB.storage.from('avatars').getPublicUrl(path);
  // เพิ่ม timestamp กัน cache
  return data.publicUrl + '?t=' + Date.now();
}



function previewRegAvatar(e) {
  const file = e.target.files[0];
  if(!file) return;
  if(!AVATAR_ALLOWED.includes(file.type)){toast('อนุญาตเฉพาะ JPG/PNG','err');return;}
  if(file.size > AVATAR_MAX_MB*1024*1024){toast('ไฟล์ใหญ่เกิน 2MB','err');return;}
  const reader = new FileReader();
  reader.onload = ev => {
    const prev = document.getElementById('reg-avatar-preview');
    prev.innerHTML = `<img src="${ev.target.result}" style="width:80px;height:80px;border-radius:50%;object-fit:cover;">`;
  };
  reader.readAsDataURL(file);
}

  function previewProfileAvatar(e) {
  const file = e.target.files[0];
  if(!file) return;
  if(!AVATAR_ALLOWED.includes(file.type)){toast('อนุญาตเฉพาะ JPG/PNG','err');return;}
  if(file.size > AVATAR_MAX_MB*1024*1024){toast('ไฟล์ใหญ่เกิน 2MB','err');return;}
  _profileChar='';try{profileCharRender();}catch(e){}
  const reader = new FileReader();
  reader.onload = ev => {
    const prev = document.getElementById('profile-avatar-preview');
    prev.innerHTML = `<img src="${ev.target.result}" style="width:80px;height:80px;border-radius:50%;object-fit:cover;">`;
  };
  reader.readAsDataURL(file);
}

  // ===== EXPIRY NOTIFICATION SYSTEM =====
function closeExpiryWarning(){
  document.getElementById('expiry-warning-modal').style.display='none';
}

async function checkAndNotifyExpiry(teacher) {
  if(!teacher.expires_at) return;
  const now = new Date();
  const exp = new Date(teacher.expires_at);
  const daysLeft = Math.ceil((exp - now) / 86400000);

  // ถ้าหมดอายุแล้ว
  if(daysLeft <= 0) {
    showExpiryModal('expired', daysLeft, teacher.expires_at);
    return;
  }

  // แจ้งเตือนถ้าเหลือ <= 7 วัน
  if(daysLeft <= 7) {
    showExpiryModal('warning', daysLeft, teacher.expires_at);
  }
}

function showExpiryModal(type, daysLeft, expiresAt) {
  const modal = document.getElementById('expiry-warning-modal');
  const icon = document.getElementById('expiry-warn-icon');
  const title = document.getElementById('expiry-warn-title');
  const body = document.getElementById('expiry-warn-body');
  const daysEl = document.getElementById('expiry-warn-days');
  const dateEl = document.getElementById('expiry-warn-date');

  const expDate = new Date(expiresAt).toLocaleDateString('th-TH', {
    year:'numeric', month:'long', day:'numeric'
  });

  if(type === 'expired') {
    icon.textContent = '🔒';
    title.textContent = 'บัญชีหมดอายุแล้ว';
    body.innerHTML = 'บัญชีของคุณหมดอายุแล้ว';
    body.innerHTML += '<br><button onclick="openRenewalFlow()" style="margin-top:10px;padding:8px 18px;font-size:14px;font-weight:700;border-radius:10px;border:none;background:linear-gradient(135deg,#7C3AED,#4F8EF7);color:#fff;cursor:pointer;font-family:Sarabun,sans-serif;">💳 ต่ออายุ Premium</button>';
    daysEl.textContent = '';
    dateEl.textContent = 'หมดอายุเมื่อ: ' + expDate;
    // ล็อกบัญชีหลัง 5 วินาที
    setTimeout(()=>logout(), 5000);
  } else {
    const urgency = daysLeft <= 3 ? '🚨' : '⚠️';
    icon.textContent = urgency;
    title.textContent = daysLeft <= 3 ? 'บัญชีใกล้หมดอายุมาก!' : 'บัญชีใกล้หมดอายุ';
    body.innerHTML = `บัญชีของคุณจะหมดอายุในอีก <b style="color:var(--red);font-size:18px;">${daysLeft}</b> วัน<br><button onclick="openRenewalFlow()" style="margin-top:10px;padding:8px 18px;font-size:14px;font-weight:700;border-radius:10px;border:none;background:linear-gradient(135deg,#F59E0B,#D97706);color:#fff;cursor:pointer;font-family:Sarabun,sans-serif;">💳 ต่ออายุ Premium</button>`;
    daysEl.textContent = '';
    dateEl.textContent = 'วันหมดอายุ: ' + expDate;
  }

  modal.style.display = 'flex';
}

// ===== SLIP PAYMENT SYSTEM =====

function previewSlip(e) {
  const file = e.target.files[0];
  if(!file) return;
  if(!['image/jpeg','image/png'].includes(file.type)) {
    document.getElementById('slip-err').textContent='อนุญาตเฉพาะ JPG/PNG เท่านั้น'; return;
  }
  if(file.size > 5*1024*1024) {
    document.getElementById('slip-err').textContent='ไฟล์ใหญ่เกิน 5MB'; return;
  }
  document.getElementById('slip-err').textContent='';
  const reader = new FileReader();
  reader.onload = ev => {
    document.getElementById('slip-preview-wrap').innerHTML =
      `<img src="${ev.target.result}" class="slip-preview-img">
       <div style="font-size:13px;color:var(--green-dark);font-weight:600;">✅ เลือกรูปแล้ว — กดปุ่มด้านล่างเพื่อส่ง</div>`;
    document.getElementById('slip-submit-btn').style.display='block';
  };
  reader.readAsDataURL(file);
}

async function uploadSlip() {
  const file = document.getElementById('slip-file-input').files[0];
  if(!file||!CURRENT_TEACHER) return;
  const selectedPlan = document.querySelector('input[name="slip-plan-radio"]:checked')?.value || 'free';
  // ถ้า free plan ไม่ต้องอัพโหลดสลิป
  if(selectedPlan === 'free') {
    await activateFreeTeacher();
    return;
  }
  const btn = document.getElementById('slip-submit-btn');
  btn.textContent='⏳ กำลังอัพโหลด...';
  btn.disabled=true;
  try {
    const ext = file.type==='image/png'?'png':'jpg';
    const path = `${CURRENT_TEACHER.id}/slip.${ext}`;
    const {error:upErr} = await SB.storage.from('slips').upload(path, file, {upsert:true, contentType:file.type});
    if(upErr) throw upErr;
    const {data} = SB.storage.from('slips').getPublicUrl(path);
    const slipUrl = data.publicUrl+'?t='+Date.now();
    const selectedPlan = document.querySelector('input[name="slip-plan-radio"]:checked')?.value || 'free';
    const {error:dbErr} = await SB.from('teachers').update({
      slip_url: slipUrl,
      slip_uploaded_at: new Date().toISOString(),
      status: 'slip_uploaded',
      plan_requested: selectedPlan
    }).eq('id', CURRENT_TEACHER.id);
    if(dbErr) throw dbErr;
    // แสดงหน้ารอการอนุมัติ
    document.getElementById('slip-upload-area').innerHTML=`
      <div class="slip-status-banner" style="background:#DCFCE7;border:1.5px solid #86EFAC;">
        <div style="font-size:24px;margin-bottom:8px;">✅</div>
        <div style="font-size:16px;font-weight:800;color:var(--green-dark);">ส่งสลิปสำเร็จ!</div>
        <div style="font-size:13px;color:#166534;margin-top:6px;font-weight:400;">กรุณารอแอดมินตรวจสอบและอนุมัติ<br>ปกติใช้เวลาไม่เกิน 24 ชั่วโมง</div>
      </div>`;
    toast('ส่งสลิปเรียบร้อยแล้ว รอการอนุมัติ ✅');
  } catch(e) {
    document.getElementById('slip-err').textContent='เกิดข้อผิดพลาด: '+e.message;
    btn.textContent='📤 ส่งสลิปการชำระเงิน';
    btn.disabled=false;
  }
}


// ===== ORPHAN DATA CLEANUP =====
async function checkOrphanData() {
  if(!USE_SUPABASE||!SB) return;
  const statsEl = document.getElementById('orphan-stats');
  statsEl.innerHTML = '<div style="font-size:13px;color:var(--text3);">⏳ กำลังตรวจสอบ...</div>';

  try {
    // ดึง teacher ids ที่มีอยู่
    const {data:teachers} = await SB.from('teachers').select('id');
    const teacherIds = (teachers||[]).map(t => t.id);

    // นับข้อมูลค้าง
    const {data:stuData} = await SB.from('students').select('teacher_id');
    const {data:hwData} = await SB.from('homeworks').select('teacher_id');
    const {data:subData} = await SB.from('submissions').select('teacher_id');

    const orphanStu = (stuData||[]).filter(r => !teacherIds.includes(r.teacher_id)).length;
    const orphanHw = (hwData||[]).filter(r => !teacherIds.includes(r.teacher_id)).length;
    const orphanSub = (subData||[]).filter(r => !teacherIds.includes(r.teacher_id)).length;
    const total = orphanStu + orphanHw + orphanSub;

    if(total === 0) {
      statsEl.innerHTML = `
        <div style="background:var(--green-light);border-radius:10px;padding:10px 14px;font-size:13px;color:var(--green-dark);font-weight:600;">
          ✅ ไม่มีข้อมูลค้างในระบบ
        </div>`;
      document.getElementById('clean-orphan-btn').style.display='none';
    } else {
      statsEl.innerHTML = `
        <div style="background:var(--red-light);border-radius:10px;padding:12px 14px;">
          <div style="font-size:13px;font-weight:700;color:#B91C1C;margin-bottom:8px;">⚠️ พบข้อมูลค้าง ${total} รายการ</div>
          <div style="font-size:12px;color:#991B1B;line-height:2;">
            👤 นักเรียน: <b>${orphanStu} คน</b><br>
            📝 ชิ้นงาน: <b>${orphanHw} ชิ้น</b><br>
            ✅ การส่งงาน: <b>${orphanSub} รายการ</b>
          </div>
        </div>`;
      document.getElementById('clean-orphan-btn').style.display='block';
    }
  } catch(e) {
    statsEl.innerHTML = `<div style="font-size:13px;color:var(--red);">❌ เกิดข้อผิดพลาด: ${e.message}</div>`;
  }
}

async function cleanOrphanData() {
  if(!confirm('ยืนยันลบข้อมูลที่ไม่มีครูในระบบแล้ว?\n\nการดำเนินการนี้ไม่สามารถย้อนกลับได้')) return;

  const statsEl = document.getElementById('orphan-stats');
  statsEl.innerHTML = '<div style="font-size:13px;color:var(--text3);">⏳ กำลังล้างข้อมูล...</div>';

  try {
    const {data:teachers} = await SB.from('teachers').select('id');
    const teacherIds = (teachers||[]).map(t => t.id);

    // ดึงข้อมูลค้างแล้วลบทีละตัว
    const {data:stuData} = await SB.from('students').select('id,teacher_id');
    const orphanStuRows = (stuData||[]).filter(r => !teacherIds.includes(r.teacher_id));
    const orphanStuIds = orphanStuRows.map(r => r.id);

    const {data:hwData} = await SB.from('homeworks').select('id,teacher_id');
    const orphanHwIds = (hwData||[]).filter(r => !teacherIds.includes(r.teacher_id)).map(r => r.id);

    const {data:subData} = await SB.from('submissions').select('id,teacher_id');
    const orphanSubIds = (subData||[]).filter(r => !teacherIds.includes(r.teacher_id)).map(r => r.id);

    // ลบข้อมูลค้าง
    if(orphanSubIds.length) await SB.from('submissions').delete().in('id', orphanSubIds);
    if(orphanHwIds.length) await SB.from('homeworks').delete().in('id', orphanHwIds);
    if(orphanStuRows.length){const _g={};orphanStuRows.forEach(r=>{(_g[r.teacher_id]=_g[r.teacher_id]||[]).push(r.id);});for(const t in _g)await SB.from('students').delete().eq('teacher_id',t).in('id',_g[t]);}

    statsEl.innerHTML = `
      <div style="background:var(--green-light);border-radius:10px;padding:12px 14px;">
        <div style="font-size:13px;font-weight:700;color:var(--green-dark);margin-bottom:6px;">✅ ล้างข้อมูลสำเร็จ</div>
        <div style="font-size:12px;color:#166534;line-height:2;">
          👤 นักเรียน: <b>${orphanStuIds.length} คน</b><br>
          📝 ชิ้นงาน: <b>${orphanHwIds.length} ชิ้น</b><br>
          ✅ การส่งงาน: <b>${orphanSubIds.length} รายการ</b>
        </div>
      </div>`;
    document.getElementById('clean-orphan-btn').style.display='none';
    toast2('ล้างข้อมูลสำเร็จ ✅');
  } catch(e) {
    statsEl.innerHTML = `<div style="font-size:13px;color:var(--red);">❌ เกิดข้อผิดพลาด: ${e.message}</div>`;
    toast2('เกิดข้อผิดพลาด: '+e.message,'err');
  }
}

// ===== MAINTENANCE MODE =====
// ===== BYPASS IDs (TEST ACCOUNTS FOR MAINTENANCE) =====
async function loadGlobalBypassIds() {
  if(!SB) return;
  try {
    const {data} = await SB.from('settings').select('value').eq('key','bypass_ids').maybeSingle();
    _globalBypassIds = Array.isArray(data?.value) ? data.value : [];
  } catch(e) { _globalBypassIds = []; }
}

async function loadBypassIds() {
  if(!USE_SUPABASE||!SB) return;
  try {
    const {data} = await SB.from('settings').select('value').eq('key','bypass_ids').maybeSingle();
    const ids = (data&&data.value) ? data.value : [];
    renderBypassList(ids);
  } catch(e) {}
}

function renderBypassList(ids) {
  const el = document.getElementById('bypass-ids-list');
  if(!el) return;
  if(!ids.length) {
    el.innerHTML = '<div style="font-size:13px;color:var(--text3);text-align:center;padding:8px;">ยังไม่มีบัญชีทดสอบ</div>';
    return;
  }
  el.innerHTML = ids.map((id,i) => `
    <div style="display:flex;align-items:center;gap:8px;padding:8px 10px;background:#fff;border-radius:10px;border:1.5px solid #C4B5FD;margin-bottom:6px;">
      <span style="font-size:16px;">🔓</span>
      <span style="flex:1;font-size:13px;font-weight:600;color:var(--purple);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${id}</span>
      <button onclick="removeBypassId(${i})"
        style="padding:4px 10px;font-size:12px;border-radius:8px;border:none;background:var(--red-light);color:var(--red);cursor:pointer;flex-shrink:0;font-family:Sarabun,sans-serif;">ลบ</button>
    </div>`).join('');
}

async function addBypassId() {
  const val = document.getElementById('bypass-id-input')?.value.trim();
  if(!val) { toast2('กรอก Email หรือ Teacher ID ด้วย','warn'); return; }
  const {data} = await SB.from('settings').select('value').eq('key','bypass_ids').maybeSingle();
  const ids = (data&&data.value) ? data.value : [];
  if(ids.includes(val)) { toast2('มีอยู่แล้ว','warn'); return; }
  ids.push(val);
  const {error} = await SB.from('settings').upsert({key:'bypass_ids',value:ids},{onConflict:'key'});
  if(error) { toast2('ไม่สำเร็จ: '+error.message,'err'); return; }
  renderBypassList(ids);
  document.getElementById('bypass-id-input').value = '';
  toast2('เพิ่มบัญชีทดสอบแล้ว ✅');
}

async function removeBypassId(idx) {
  const {data} = await SB.from('settings').select('value').eq('key','bypass_ids').maybeSingle();
  const ids = (data&&data.value) ? data.value : [];
  ids.splice(idx,1);
  await SB.from('settings').upsert({key:'bypass_ids',value:ids},{onConflict:'key'});
  renderBypassList(ids);
  toast2('ลบบัญชีทดสอบแล้ว','warn');
}

async function checkIdInBypassList(emailOrId) {
  if(!USE_SUPABASE||!SB) return false;
  try {
    const {data} = await SB.from('settings').select('value').eq('key','bypass_ids').maybeSingle();
    const ids = (data&&data.value) ? data.value : [];
    return ids.some(v => v === emailOrId);
  } catch(e) { return false; }
}

async function checkMaintenanceMode() {
  if(!USE_SUPABASE||!SB) return;
  try {
    const {data} = await SB.from('settings').select('value').eq('key','maintenance_mode').maybeSingle();
    const isOn = data && data.value && data.value.enabled === true;
    if(isOn) {
      // ถ้ามี session อยู่แล้ว ให้เช็คว่าเป็น bypass account ไหม
      try {
        const {data:sess} = await SB.auth.getSession();
        if(sess&&sess.session) {
          const email = sess.session.user.email;
          const uid = sess.session.user.id;
          const bypass = await checkIdInBypassList(email) || await checkIdInBypassList(uid);
          if(bypass) return; // ข้ามผ่าน maintenance
        }
      } catch(e2) {}
      showMaintenancePage(data.value);
    }
  } catch(e) {}
}

function showMaintenancePage(config) {
  const overlay = document.getElementById('maintenance-overlay');
  if(!overlay) return;

  // โหลดข้อมูลติดต่อ
  loadContactLinksForLogin().then(() => {
    const links = document.getElementById('contact-admin-links');
    const mLinks = document.getElementById('maintenance-contact-links');
    if(links && mLinks) mLinks.innerHTML = links.innerHTML;
  });

  // แสดงเวลาเริ่มปรับปรุง
  const timeEl = document.getElementById('maintenance-time');
  if(timeEl && config.started_at) {
    timeEl.textContent = 'เริ่มปรับปรุงตั้งแต่: ' +
      new Date(config.started_at).toLocaleString('th-TH');
  }

  // เพิ่มปุ่มลับสำหรับแอดมิน (กดไอคอน 5 ครั้ง)
  const icon = overlay.querySelector('.maintenance-icon');
  if(icon) {
    let tapCount = 0, tapTimer = null;
    icon.style.cursor = 'pointer';
    icon.addEventListener('click', () => {
      tapCount++;
      clearTimeout(tapTimer);
      if(tapCount >= 5) {
        tapCount = 0;
        showAdminBypass();
      }
      tapTimer = setTimeout(() => tapCount = 0, 2000);
    });
  }

  overlay.style.display = 'flex';
}

function showAdminBypass() {
  const overlay = document.getElementById('maintenance-overlay');
  const box = overlay.querySelector('.maintenance-box');
  
  // เพิ่ม input รหัสแอดมิน
  if(document.getElementById('admin-bypass-area')) return;
  
  const bypassDiv = document.createElement('div');
  bypassDiv.id = 'admin-bypass-area';
  bypassDiv.style.cssText = 'margin-top:16px;background:rgba(255,255,255,0.1);border-radius:14px;padding:16px;';
  bypassDiv.innerHTML = `
    <div style="font-size:13px;color:rgba(255,255,255,0.7);margin-bottom:10px;font-weight:600;">🔐 Super Admin เท่านั้น</div>
    <input type="password" id="bypass-pw" placeholder="รหัส Super Admin..." 
      style="width:100%;padding:12px 14px;border-radius:10px;border:1.5px solid rgba(255,255,255,0.3);background:rgba(255,255,255,0.1);color:#fff;font-size:15px;font-family:Sarabun,sans-serif;outline:none;margin-bottom:8px;"
      onkeydown="if(event.key==='Enter')bypassMaintenance()">
    <div id="bypass-err" style="font-size:12px;color:#FCA5A5;min-height:16px;margin-bottom:8px;"></div>
    <button onclick="bypassMaintenance()" style="width:100%;padding:12px;font-size:15px;font-weight:700;border-radius:10px;border:none;background:linear-gradient(135deg,#EF4444,#DC2626);color:#fff;cursor:pointer;font-family:Sarabun,sans-serif;">
      🔐 เข้าสู่ระบบแอดมิน
    </button>
  `;
  box.appendChild(bypassDiv);
  setTimeout(() => document.getElementById('bypass-pw')?.focus(), 100);
}

async function bypassMaintenance() {
  const pw = document.getElementById('bypass-pw')?.value.trim();
  const errEl = document.getElementById('bypass-err');
  if(!pw) return;

  try {
    const {data:authData, error:authErr} = await SB.auth.signInWithPassword({
      email: SUPER_ADMIN_EMAIL, password: pw
    });
    if(authErr || !authData?.user) {
      if(errEl) errEl.textContent = 'รหัสผ่านไม่ถูกต้อง';
      return;
    }
    const {data:tRow, error:tErr} = await SB.from('teachers').select('is_super_admin').eq('id', authData.user.id).maybeSingle();
    if(tErr || !tRow || !tRow.is_super_admin) {
      await SB.auth.signOut();
      if(errEl) errEl.textContent = 'บัญชีนี้ไม่มีสิทธิ์ Super Admin';
      return;
    }

    // ปิด maintenance แล้วเข้าหน้าแอดมิน
    try {
      await SB.from('settings').upsert({key:'maintenance_mode',value:{enabled:false}},{onConflict:'key'});
    } catch(e2) {}
    document.getElementById('maintenance-overlay').style.display = 'none';
    updateMaintenanceBtn(false);
    CURRENT_TEACHER = null;
    showScreen('s-superadmin');
    loadSuperAdminPanel();
  } catch(e) {
    if(errEl) errEl.textContent = 'เกิดข้อผิดพลาด: ' + e.message;
  }
}
function updateMaintenanceBtn(isOn) {
  const btn = document.getElementById('maintenance-toggle-btn');
  if(!btn) return;
  if(isOn) {
    btn.textContent = '✅ ปิดโหมดปรับปรุง';
    btn.style.background = 'linear-gradient(135deg,var(--green),var(--green-dark))';
  } else {
    btn.textContent = '⚙️ เปิดโหมดปรับปรุง';
    btn.style.background = 'linear-gradient(135deg,var(--yellow),#D97706)';
  }
}

async function loadMaintenanceStatus() {
  if(!USE_SUPABASE||!SB) return;
  try {
    const {data} = await SB.from('settings').select('value').eq('key','maintenance_mode').maybeSingle();
    const isOn = data && data.value && data.value.enabled === true;
    updateMaintenanceBtn(isOn);
  } catch(e) {}
}

async function toggleMaintenanceMode(enable) {
  if(!USE_SUPABASE||!SB) return;
  const value = enable ? {
    enabled: true,
    started_at: new Date().toISOString()
  } : { enabled: false };
  const {error} = await SB.from('settings').upsert(
    {key:'maintenance_mode', value},
    {onConflict:'key'}
  );
  if(error) { toast2('ไม่สำเร็จ: '+error.message,'err'); return; }
  if(enable) {
    toast2('เปิดโหมดปรับปรุงระบบแล้ว ⚙️','warn');
  } else {
    toast2('ปิดโหมดปรับปรุงระบบแล้ว ✅');
    const ov = document.getElementById('maintenance-overlay');
    if(ov) ov.style.display='none';
  }
  updateMaintenanceBtn(enable);
}

if('scrollRestoration' in history) history.scrollRestoration='manual';

// ╔══════════════════════════════════════════════════════╗
// ║  SECTION H: SUBJECT & GRADE MANAGEMENT             ║
// ╚══════════════════════════════════════════════════════╝
// ===== SUBJECT MANAGEMENT (FULL) =====

function getSubjectObj(name) {
  if(!Array.isArray(DB.subjects)) return null;
  if(typeof DB.subjects[0] === 'string') return null;
  return DB.subjects.find(s => s.name === name) || null;
}

function getSubjectNames() {
  if(!Array.isArray(DB.subjects)) return [];
  if(typeof DB.subjects[0] === 'string') return DB.subjects;
  const curTerm = DB.currentTerm || 1;
  // กรองเฉพาะวิชาของเทอมปัจจุบัน (วิชาเก่าที่ไม่มี term field → ถือเป็นเทอม 1)
  return DB.subjects
    .filter(s => (s.term||1) === curTerm)
    .map(s => s.name);
}

// calcSubjScorePerHW removed — ไม่ใช้แล้ว

// อัพเดต total เมื่อเปลี่ยนวิชาใน form เพิ่มงาน
function onSubjChangeInHW() {
  const subjName = document.getElementById('n-hwsubj')?.value;
  if(!subjName) return;
  const subj = getSubjectObj(subjName);
  if(!subj) return;
  const maxEl = document.getElementById('n-hwmaxscore');
  if(!maxEl || maxEl.value == subj.scorePerHW) return;
  // คำนวณ scorePerHW
  const per = subj.hwCount > 0 ? Math.round((subj.total / subj.hwCount) * 100) / 100 : subj.total;
  if(maxEl) maxEl.value = per;
}

async function addSubjectFull() {
  const name = document.getElementById('ns-subj-name')?.value.trim();
  if(!name) { toast('กรอกชื่อวิชาด้วย','warn'); return; }

  // ตรวจซ้ำเฉพาะเทอมปัจจุบัน
  const names = getSubjectNames();
  if(names.includes(name)) { toast('วิชานี้มีอยู่แล้วในเทอม '+(DB.currentTerm||1),'warn'); return; }

  const subjObj = { name, term: DB.currentTerm||1 };

  // migrate: ถ้า subjects ยังเป็น string array ให้แปลงเป็น objects
  if(DB.subjects.length > 0 && typeof DB.subjects[0] === 'string') {
    DB.subjects = DB.subjects.map(s => ({name:s}));
  }

  showActionPopup('กำลังเพิ่มวิชา',name,'add');
  DB.subjects.push(subjObj);
  try {
    await sbSaveSettings('subjects', DB.subjects);
    document.getElementById('ns-subj-name').value = '';
    renderSubjectsFull();
    renderManage();
    populateHWDropdown();
    actionPopupDone('เพิ่มวิชาแล้ว ✅',name,'add');
  } catch(e) {
    DB.subjects.pop(); // rollback
    actionPopupError('บันทึกวิชาไม่สำเร็จ: '+e.message);
  }
}

async function deleteSubjectFull(name) {
  const curTerm = DB.currentTerm || 1;
  if(!confirm('ลบวิชา "' + name + '" (เทอม '+curTerm+')?')) return;
  const backup = [...DB.subjects];
  showActionPopup('กำลังลบวิชา',name,'delete');
  // ลบเฉพาะวิชาที่มีชื่อตรงกัน + เป็นเทอมปัจจุบัน
  DB.subjects = DB.subjects.filter(s => {
    const sName = typeof s === 'string' ? s : s.name;
    const sTerm = typeof s === 'string' ? 1 : (s.term||1);
    return !(sName === name && sTerm === curTerm);
  });
  try {
    await sbSaveSettings('subjects', DB.subjects);
    actionPopupDone('ลบวิชาแล้ว',name,'delete');
    renderSubjectsFull();
    renderManage();
  } catch(e) {
    DB.subjects = backup; // rollback
    actionPopupError('ลบวิชาไม่สำเร็จ: '+e.message);
  }
}


function subjRoomsHtml(hws){
  if(!hws.length)return '';
  var by={};
  hws.forEach(function(h){var r=h.room||'';(by[r]=by[r]||[]).push(h);});
  var rooms=Object.keys(by).sort(function(a,b){return a.localeCompare(b,'th',{numeric:true});});
  var one=rooms.length===1;
  return '<div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border);">'
    +'<div style="font-size:12px;color:var(--text2);margin-bottom:6px;">ห้องที่เรียน</div>'
    +rooms.map(function(r){
      var list=by[r].slice().sort(function(a,b){return a.num-b.num;});
      var tot=list.reduce(function(sum,h){return sum+(h.maxScore||100);},0);
      var warn=tot!==100;
      return '<details'+(one?' open':'')+' style="margin-bottom:6px;border:1px solid '+(warn?'#FCD34D':'var(--border)')+';background:'+(warn?'#FFFBEB':'#fff')+';border-radius:10px;padding:8px 10px;">'
        +'<summary style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;list-style:none;font-size:14px;font-weight:700;color:var(--text);">'
        +'<span>'+(r?escapeHtml(r):'ทุกห้อง')+'</span>'
        +'<span style="font-size:12px;font-weight:600;color:'+(warn?'#B45309':'var(--text2)')+';">'+list.length+' งาน · รวม '+tot+' คะแนน'+(warn?' ⚠️':'')+'</span></summary>'
        +'<div style="margin-top:8px;display:flex;flex-direction:column;gap:4px;">'
        +list.map(function(h){return '<div style="display:flex;justify-content:space-between;gap:8px;font-size:13px;"><span style="min-width:0;word-break:break-word;">งาน '+h.num+' · '+escapeHtml(h.title||'')+'</span><span style="flex:none;color:var(--text2);font-weight:700;">'+(h.maxScore||100)+'</span></div>';}).join('')
        +'</div></details>';
    }).join('')+'</div>';
}

function renderSubjectsFull() {
  const el = document.getElementById('subj-full-list');
  if(!el) return;

  // migrate string to object
  if(DB.subjects.length > 0 && typeof DB.subjects[0] === 'string') {
    DB.subjects = DB.subjects.map(s => ({name:s, total:100, hwCount:10, term:1}));
  }

  const curTerm = DB.currentTerm || 1;
  const curSubjects = DB.subjects.filter(s => (s.term||1) === curTerm);

  if(!curSubjects.length) {
    el.innerHTML = `<div class="empty" style="padding:20px 0;text-align:center;">ยังไม่มีวิชาในเทอม ${curTerm}<br><span style="font-size:12px;color:var(--text3);">เพิ่มวิชาด้านบนเพื่อเริ่มใช้งาน</span></div>`;
    return;
  }

  el.innerHTML = curSubjects.map(s => {
    const name = typeof s === 'string' ? s : s.name;
    const hwsInSubj = termHWs().filter(h=>h.subject===name);
    return `<div style="background:#fff;border:1.5px solid var(--border);border-radius:12px;padding:14px;margin-bottom:8px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div style="font-size:15px;font-weight:700;color:var(--text);">${escapeHtml(name)}</div>
        <div style="display:flex;align-items:center;gap:6px;">
          <span style="font-size:11px;background:var(--green-light);color:var(--green-dark);padding:2px 8px;border-radius:20px;font-weight:700;">${new Set(hwsInSubj.map(h=>h.room||'')).size} ห้อง · ${hwsInSubj.length} ชิ้นงาน</span>
          <button onclick="deleteSubjectFull('${name}')" style="padding:4px 10px;font-size:12px;border-radius:8px;border:1.5px solid var(--red-light);background:var(--red-light);color:var(--red);cursor:pointer;">ลบ</button>
        </div>
      </div>
      ${subjRoomsHtml(hwsInSubj)}
    </div>`;
  }).join('');
}

// ===== DROPDOWN SCAN WITH SUBJECT FILTER =====

function populateHWDropdown(){const srs=document.getElementById('scan-room-filter');if(srs){const cr=srs.value;const ar=[...new Set([...DB.rooms,...DB.students.map(s=>s.room)])].filter(Boolean).sort((a,b)=>a.localeCompare(b,'th',{numeric:true,sensitivity:'base'}));srs.innerHTML='<option value="">— ทุกห้อง —</option>'+ar.map(r=>`<option value="${r}" ${r===cr?'selected':''}>${r}</option>`).join('');}const sf=document.getElementById('hw-subj-filter');const dd=document.getElementById('hw-select-dropdown');if(!dd)return;if(sf){const cs=sf.value;sf.innerHTML='<option value="">— ทุกวิชา —</option>';getSubjectNames().forEach(n=>{const o=document.createElement('option');o.value=n;o.textContent=n;sf.appendChild(o);});if(cs)sf.value=cs;}const rf=srs?srs.value:'';const fv=sf?sf.value:'';const cur=dd.value;dd.innerHTML='<option value="">— เลือกชิ้นงาน —</option>';termHWs().filter(h=>(!rf||!h.room||h.room===rf)&&(!fv||h.subject===fv)&&!isHWLocked(h)).forEach(h=>{const o=document.createElement('option');o.value=h.num+'|'+(h.room||'');const dl=h.deadline?' · ส่ง '+new Date(h.deadline).toLocaleDateString('th-TH',{day:'numeric',month:'short'}):'';const rt=h.room?` [${h.room}]`:'';o.textContent='ครั้งที่ '+h.num+' — '+h.title+rt+' (เต็ม '+(h.maxScore||100)+')'+dl;dd.appendChild(o);});if(cur)dd.value=cur;}

function filterHWBySubject(){populateHWDropdown();document.getElementById('hw-selected-detail').style.display='none';const dd=document.getElementById('hw-select-dropdown');if(dd)dd.value='';document.getElementById('hw-num-input').value='';document.getElementById('hw-title-input').value='';document.getElementById('hw-maxscore-input').value='';}
function populateHWRoomSelect(){const sel=document.getElementById('hw-room-select');if(!sel)return;const allR=[...new Set([...DB.rooms,...DB.students.map(s=>s.room)])].filter(Boolean).sort((a,b)=>a.localeCompare(b,'th',{numeric:true,sensitivity:'base'}));if(!allR.length){sel.innerHTML='<option value="">— ยังไม่มีห้องเรียน (ไปเพิ่มที่แท็บ 🏫 ห้องเรียน) —</option>';return;}const cur=sel.value||_hwRoom;sel.innerHTML='<option value="">— เลือกห้องเรียน —</option>'+allR.map(r=>`<option value="${r}" ${r===cur?'selected':''}>${r}</option>`).join('');if(cur&&allR.includes(cur))sel.value=cur;}
function setHWRoom(room){_hwRoom=room;_hwEditing=null;renderManage();}
function filterScanByRoom(){populateHWDropdown();document.getElementById('hw-selected-detail').style.display='none';const dd=document.getElementById('hw-select-dropdown');if(dd)dd.value='';}

function selectHWFromDropdown(val){if(!val){document.getElementById('hw-selected-detail').style.display='none';document.getElementById('hw-num-input').value='';document.getElementById('hw-title-input').value='';document.getElementById('hw-maxscore-input').value='';return;}const[ns,hr]=val.split('|');const num=parseInt(ns);const hw=_hwFind(h=>h.num===num&&(h.room===(hr||'')||(!h.room&&!hr)));if(!hw)return;

  // ใช้ maxScore ของชิ้นงานโดยตรง (ระบบใหม่กำหนดคะแนนต่อชิ้นงาน)
  const scorePerHW = hw.maxScore || 100;

  // set inputs
  document.getElementById('hw-num-input').value = hw.num;
  document.getElementById('hw-title-input').value = hw.title;
  document.getElementById('hw-maxscore-input').value = scorePerHW;
  const subj = document.getElementById('hw-subj-input');
  if(subj && hw.subject) subj.value = hw.subject;

  // show detail
  document.getElementById('hw-detail-num').textContent = hw.num;
  document.getElementById('hw-detail-title').textContent = hw.title;
  const subLabel = hw.subject || 'ไม่ระบุวิชา';
  const dlLabel = hw.deadline ? ' · ส่ง ' + new Date(hw.deadline).toLocaleDateString('th-TH',{day:'numeric',month:'short',year:'2-digit'}) : '';
  document.getElementById('hw-detail-sub').textContent = subLabel + dlLabel;
  document.getElementById('hw-detail-max').textContent = scorePerHW;
  document.getElementById('hw-selected-detail').style.display = 'block';

  lsSet('hw_current',{num:hw.num,title:hw.title,subject:hw.subject,maxScore:scorePerHW,room:hw.room||_hwRoom});
  const badge = document.getElementById('hw-save-badge');
  if(badge){badge.style.display='';setTimeout(()=>badge.style.display='none',1500);}
}


function syncManualFields() {
  const num = document.getElementById('hw-num-manual')?.value;
  const title = document.getElementById('hw-title-manual')?.value;
  const max = document.getElementById('hw-maxscore-manual')?.value;
  if(num) { const el = document.getElementById('hw-num-input'); if(el) el.value = num; }
  if(title) { const el = document.getElementById('hw-title-input'); if(el) el.value = title; }
  if(max) { const el = document.getElementById('hw-maxscore-input'); if(el) el.value = max; }
  onHWFieldChange();
}

function toggleHWManual() {
  const manual = document.getElementById('hw-manual-fields');
  const btn = document.getElementById('hw-manual-toggle-btn');
  if(!manual||!btn) return;
  const isOpen = manual.style.display !== 'none';
  manual.style.display = isOpen ? 'none' : 'block';
  btn.textContent = isOpen ? '✏️ กรอกงานใหม่ด้วยตัวเอง' : '✕ ปิด';
  if(!isOpen) {
    const dd = document.getElementById('hw-select-dropdown');
    if(dd) dd.value = '';
    document.getElementById('hw-selected-detail').style.display = 'none';
  }
}


// ===== ROOM STUDENTS MODAL =====
function _roomCountTxt(room){
  const all=DB.students.filter(s=>s.room===room);
  const act=all.filter(s=>!s.status||s.status==='active').length;
  return act+' คน'+(act!==all.length?' (ไม่ปกติ '+(all.length-act)+')':'');
}
function viewRoomStudents(room) {
  const students = DB.students.filter(s => s.room === room);
  document.getElementById('room-stu-modal-title').textContent = '🏫 ' + room;
  document.getElementById('room-stu-modal-count').textContent = _roomCountTxt(room);
  document.getElementById('room-stu-search').value = '';
  renderRoomModal(students);
  document.getElementById('room-stu-modal').style.display = 'flex';
}

// ===== แก้เลขที่นักเรียนทีเดียวทั้งห้อง =====
var _seqBulkRoom='';
function _seqBulkStus(){
  return (DB.students||[]).filter(function(x){return x.room===_seqBulkRoom&&(!x.status||x.status==='active');}).sort(stuCmp);
}
function openSeqBulk(){
  var t=document.getElementById('room-stu-modal-title');
  _seqBulkRoom=t?t.textContent.replace('🏫 ','').trim():'';
  if(!_seqBulkRoom)return;
  document.getElementById('seq-bulk-title').textContent='แก้เลขที่ '+_seqBulkRoom;
  var stus=_seqBulkStus();
  if(!stus.length){toast('ห้องนี้ยังไม่มีนักเรียนที่เรียนอยู่','warn');return;}
  document.getElementById('seq-bulk-list').innerHTML=stus.map(function(s,i){
    return '<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--border);" data-sid="'+escapeHtml(s.id)+'">'
     +'<input type="text" inputmode="numeric" class="seq-bulk-in" value="'+stuNo(s)+'" oninput="seqBulkCheck()" style="width:64px;flex-shrink:0;text-align:center;font-size:16px;font-weight:800;padding:8px 4px;">'
     +'<div style="min-width:0;"><div style="font-size:14px;font-weight:700;color:var(--text);">'+escapeHtml(s.name)+'</div><div style="font-size:12px;color:var(--text2);">🪪 '+escapeHtml(s.id)+'</div></div></div>';
  }).join('');
  document.getElementById('seq-bulk-modal').style.display='flex';
  seqBulkCheck();
}
function closeSeqBulk(){document.getElementById('seq-bulk-modal').style.display='none';}
function _seqBulkRows(){
  return Array.prototype.map.call(document.querySelectorAll('#seq-bulk-list > div'),function(d){
    return {row:d,sid:d.getAttribute('data-sid'),inp:d.querySelector('input')};
  });
}
// ตรวจเลขซ้ำ/ว่าง/ไม่ใช่ตัวเลข แล้วไฮไลต์แถว  คืน true ถ้าใช้ได้
function seqBulkCheck(){
  var rows=_seqBulkRows(),cnt={},bad=0,empty=0;
  rows.forEach(function(r){var v=parseInt(r.inp.value,10);if(v>0)cnt[v]=(cnt[v]||0)+1;});
  rows.forEach(function(r){
    var v=parseInt(r.inp.value,10),isBad=false;
    if(!(v>0)){isBad=true;empty++;}else if(cnt[v]>1){isBad=true;bad++;}
    r.row.style.background=isBad?'#FEF3C7':'';
  });
  var msg=document.getElementById('seq-bulk-msg');
  if(empty){msg.style.color='#B45309';msg.textContent='มี '+empty+' ช่องที่ยังว่าง/ไม่ใช่ตัวเลข';return false;}
  if(bad){msg.style.color='#B45309';msg.textContent='เลขซ้ำ '+bad+' ช่อง (แถวสีเหลือง) แก้ก่อนบันทึก';return false;}
  msg.style.color='#16A34A';msg.textContent='เลขที่ไม่ซ้ำ พร้อมบันทึก';return true;
}
function _seqBulkSex(n){
  n=String(n||'').trim();
  if(/^(เด็กหญิง|ด\.ญ\.|ดญ\.|นางสาว|น\.ส\.|นส\.|นาง)/.test(n))return 1;
  return 0;
}
function _seqBulkBare(n){
  return String(n||'').trim().replace(/^(เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.|ดช\.|ดญ\.|นางสาว|น\.ส\.|นส\.|นาย|นาง)\s*/,'');
}
function seqBulkSort(mode){
  var stus=_seqBulkStus().slice();
  var cmpId=function(a,b){return String(a.id).localeCompare(String(b.id),'th',{numeric:true});};
  var cmpName=function(a,b){return _seqBulkBare(a.name).localeCompare(_seqBulkBare(b.name),'th')||cmpId(a,b);};
  if(mode==='id')stus.sort(cmpId);
  else if(mode==='name')stus.sort(cmpName);
  else stus.sort(function(a,b){return (_seqBulkSex(a.name)-_seqBulkSex(b.name))||cmpName(a,b);});
  var pos={};stus.forEach(function(s,i){pos[s.id]=i+1;});
  _seqBulkRows().forEach(function(r){r.inp.value=pos[r.sid]||'';});
  seqBulkCheck();
}
// เก็บลำดับตามไฟล์ตอนนำเข้า: นักเรียนใหม่ต่อท้ายคนเดิมของห้อง เรียงตามแถวในไฟล์
async function _seqKeepImportOrder(newStus){
  if(!DB.seqNums)DB.seqNums={};
  var byRoom={};
  newStus.forEach(function(n){if(n.room)(byRoom[n.room]=byRoom[n.room]||[]).push(n.id);});
  Object.keys(byRoom).forEach(function(room){
    var ids={};byRoom[room].forEach(function(i){ids[i]=1;});
    var old=(DB.students||[]).filter(function(x){return x.room===room&&!ids[x.id]&&(!x.status||x.status==='active');}).sort(stuCmp);
    var m=DB.seqNums[room]=DB.seqNums[room]||{},k=0;
    old.forEach(function(x){m[x.id]=++k;});
    byRoom[room].forEach(function(id){m[id]=++k;});
  });
  await sbSaveSettings('seq_nums',DB.seqNums);
}
// อ่านลำดับนักเรียนจากไฟล์ Excel (ไม่นำเข้า แค่ดูลำดับ) แล้วเรียงเลขที่ในหน้าแก้เลขที่ตามนั้น
var _xlParseOnly=false;
function seqBulkFromFile(){
  var inp=document.getElementById('seq-bulk-file');
  if(inp)inp.click();
}
function seqBulkFileChosen(e){
  var file=e.target.files&&e.target.files[0];if(!file)return;
  e.target.value='';
  showActionPopup('กำลังอ่านไฟล์...',file.name,'upload');
  var reader=new FileReader();
  reader.onerror=function(){closeActionPopup();toast('อ่านไฟล์ไม่ได้','err');};
  reader.onload=function(ev){
    setTimeout(function(){
      var saved=xlImportData,got=[];
      try{
        var wb=XLSX.read(new Uint8Array(ev.target.result),{type:'array'});
        var valid=wb.SheetNames.filter(function(n){return _xlRows(wb.Sheets[n]).length>3;});
        _xlParseOnly=true;xlImportData=[];
        if(valid.length>1)parseMultiSheet(wb,valid,file.name);
        else parseXLRows(_xlRows(wb.Sheets[wb.SheetNames[0]]),file.name);
        got=xlImportData.slice();
      }catch(err){toast('อ่านไฟล์ไม่ได้: '+err.message,'err');}
      finally{_xlParseOnly=false;xlImportData=saved;closeActionPopup();}
      if(!got.length){toast('ไม่พบรายชื่อในไฟล์','warn');return;}
      var mine={};_seqBulkStus().forEach(function(s){mine[s.id]=1;});
      var list=got.filter(function(r){return r.room===_seqBulkRoom&&mine[r.id];});
      if(!list.length)list=got.filter(function(r){return mine[r.id];}); // ชื่อห้องในไฟล์ไม่ตรง: จับคู่ด้วยรหัสแทน
      if(!list.length){toast('ไม่พบนักเรียนห้องนี้ในไฟล์','warn');return;}
      var pos={},k=0;
      list.forEach(function(r){if(!pos[r.id])pos[r.id]=++k;});
      var rest=_seqBulkStus().filter(function(s){return !pos[s.id];}).sort(function(a,b){return String(a.id).localeCompare(String(b.id),'th',{numeric:true});});
      rest.forEach(function(s){pos[s.id]=++k;});
      _seqBulkRows().forEach(function(r){r.inp.value=pos[r.sid]||'';});
      seqBulkCheck();
      toast('เรียงตามไฟล์แล้ว '+list.length+' คน'+(rest.length?' (ไม่อยู่ในไฟล์ '+rest.length+' คน ต่อท้าย)':'')+' กดบันทึกเพื่อยืนยัน');
    },60);
  };
  reader.readAsArrayBuffer(file);
}

async function saveSeqBulk(){
  if(!seqBulkCheck()){toast('แก้เลขที่ซ้ำ/ว่างก่อนบันทึก','warn');return;}
  var room=_seqBulkRoom;
  var rows=_seqBulkRows().map(function(r){return {sid:r.sid,v:parseInt(r.inp.value,10)};});
  var bak=JSON.stringify((DB.seqNums||{})[room]||{});
  showActionPopup('กำลังบันทึกเลขที่','ห้อง '+room,'edit');
  try{
    if(!DB.seqNums)DB.seqNums={};
    var m=DB.seqNums[room]=DB.seqNums[room]||{};
    rows.forEach(function(r){m[r.sid]=r.v;});
    _renumberRoom(room,null); // เรียงใหม่ให้เป็น 1..n ต่อเนื่อง
    await sbSaveSettings('seq_nums',DB.seqNums);
    closeSeqBulk();
    try{renderRoomModal(DB.students.filter(function(s){return s.room===room;}));}catch(e){}
    try{if(typeof _gsRefreshIfOpen==='function')_gsRefreshIfOpen();}catch(e){}
    try{renderManage();}catch(e){}
    actionPopupDone('แก้เลขที่เรียบร้อย ✅','ห้อง '+room+' · '+rows.length+' คน','edit');
  }catch(e){
    DB.seqNums[room]=JSON.parse(bak);
    try{actionPopupError('บันทึกไม่สำเร็จ: '+e.message);}catch(_){closeActionPopup();}
    toast('บันทึกเลขที่ไม่สำเร็จ: '+e.message,'err');
  }
}

function filterRoomModal() {
  const q = (document.getElementById('room-stu-search').value || '').toLowerCase();
  const title = document.getElementById('room-stu-modal-title').textContent.replace('🏫 ','');
  const all = DB.students.filter(s => s.room === title);
  const filtered = q ? all.filter(s => s.id.includes(q) || s.name.toLowerCase().includes(q)) : all;
  renderRoomModal(filtered);
}

function renderRoomModal(students){
  const el=document.getElementById('room-stu-list');
  if(!el)return;
  if(!students.length){el.innerHTML='<div class="empty">ไม่พบนักเรียน</div>';return;}
  // เรียงตาม seqNum ถ้ามี
  const room=students[0]&&students[0].room||'';
  const seqMap=DB.seqNums[room]||{};
  const sorted=[...students].sort(stuCmp);
  el.innerHTML=sorted.map((s,i)=>{
    const seq=seqMap[s.id]||'';
    const sh=termHWs().filter(h=>!h.room||h.room===s.room);
    const hc=sh.length;
    const dc=sh.filter(h=>DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]).length;
    const pct=hc>0?Math.round(dc/hc*100):0;
    const seqLabel=stuNo(s);
    const isIn=s.status&&s.status!=='active';
    return `<div style="display:flex;align-items:center;gap:10px;padding:11px 0;border-bottom:1px solid var(--border);">
      <div style="width:30px;height:30px;border-radius:50%;background:var(--purple-light);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:var(--purple);flex-shrink:0;">${seqLabel}</div>
      <div style="flex:1;min-width:0;${isIn?'opacity:.55;':''}">
        <div style="font-size:15px;font-weight:700;color:var(--text);${isIn?'text-decoration:line-through;':''}">${escapeHtml(s.name)}${isIn?' <span style="font-size:11px;font-weight:700;text-decoration:none;display:inline-block;">'+(STU_ST_LABEL[s.status]||'')+'</span>':''}</div>
        <div style="font-size:12px;color:var(--text2);">🪪 ${escapeHtml(s.id)}</div>
      </div>
      <div style="text-align:right;flex-shrink:0;margin-right:4px;">
        <div style="font-size:13px;font-weight:700;color:${pct>=80?'var(--green-dark)':pct>=50?'#B45309':'var(--red)'};">${dc}/${hc}</div>
        <div style="font-size:11px;color:var(--text3);">${pct}%</div>
      </div>
      <button onclick="openStatusMenu('${s.id}')" title="สถานะนักเรียน" style="padding:6px 9px;font-size:12px;font-weight:700;border-radius:8px;border:1.5px solid #E2E8F0;background:#F8FAFC;color:#64748B;cursor:pointer;flex-shrink:0;">⋮</button>
      <button onclick="openEditStuFromRoom('${s.id}')" style="padding:6px 10px;font-size:12px;font-weight:700;border-radius:8px;border:1.5px solid var(--blue);background:var(--blue-light);color:var(--blue-dark);cursor:pointer;white-space:nowrap;flex-shrink:0;">✏️</button>
      <button onclick="deleteStudentFromRoom('${s.id}')" style="padding:6px 10px;font-size:12px;font-weight:700;border-radius:8px;border:1.5px solid var(--red-light);background:var(--red-light);color:var(--red);cursor:pointer;white-space:nowrap;flex-shrink:0;">🗑️</button>
    </div>`;
  }).join('');
}
function openEditStuFromRoom(id){const t=document.getElementById('room-stu-modal-title');_editStuFromRoom=t?t.textContent.replace('🏫 ',''):'';closeRoomModal();openEditStu(id);}

async function deleteStudentFromRoom(id){
  const s=DB.students.find(x=>x.id===id);
  if(!s)return;
  if(!confirm(`ลบ "${s.name}" (${s.id}) ออกจากระบบ?\n\nการลบจะลบข้อมูลทั้งหมดของนักเรียนคนนี้`))return;
  const room=s.room;
  showActionPopup('กำลังลบนักเรียน',s.name,'delete');
  closeRoomModal();
  try{
    await sbDeleteStudent(id);
    actionPopupDone('ลบนักเรียนแล้ว',s.name,'delete');
    renderManage();
    // เปิด modal ห้องเดิมถ้าห้องยังมีอยู่
    if(room)setTimeout(()=>viewRoomStudents(room),300);
  }catch(e){actionPopupError('ลบไม่สำเร็จ: '+e.message);}
}

function closeRoomModal() {
  document.getElementById('room-stu-modal').style.display = 'none';
}


// ╔══════════════════════════════════════════════════════╗
// ║  SECTION K: UI UTILITIES & POPUPS                  ║
// ╚══════════════════════════════════════════════════════╝
// ===== ACTION POPUP =====
let _apTimer = null;
function showActionPopup(title, sub, type) {
  // type: 'loading' | 'add' | 'delete' | 'edit' | 'upload'
  const icons = {loading:'⏳', add:'💾', delete:'🗑️', edit:'✏️', upload:'📤', success:'✅', error:'❌', warn:'⚠️'};
  const colors = {add:'linear-gradient(90deg,var(--green),var(--green-dark))', delete:'linear-gradient(90deg,var(--red),#DC2626)', edit:'linear-gradient(90deg,var(--blue),var(--purple))', upload:'linear-gradient(90deg,var(--blue),var(--purple))', loading:'linear-gradient(90deg,var(--blue),var(--purple))'};
  document.getElementById('ap-icon').textContent = icons[type]||'⏳';
  document.getElementById('ap-title').textContent = title||'กำลังดำเนินการ...';
  document.getElementById('ap-sub').textContent = sub||'';
  document.getElementById('ap-bar').style.width = '0%';
  document.getElementById('ap-bar').style.background = colors[type]||colors.loading;
  document.getElementById('ap-btn').style.display = 'none';
  document.getElementById('ap-btn').style.background = 'linear-gradient(135deg,var(--green),var(--green-dark))';
  document.getElementById('ap-btn').textContent = '✅ เรียบร้อย';
  const apEl = document.getElementById('action-popup');
  apEl.style.display = 'flex';
  apEl.classList.add('ap-busy');   // วงกลมหมุน = กำลังทำงาน
  clearTimeout(_apTimer);
  _apTimer = setTimeout(()=>{ document.getElementById('ap-bar').style.width='70%'; }, 100);
}
function actionPopupDone(title, sub, type) {
  document.getElementById('action-popup').classList.remove('ap-busy');
  const icons = {add:'✅', delete:'✅', edit:'✅', upload:'🎉', success:'✅', warn:'⚠️'};
  const btnColors = {delete:'linear-gradient(135deg,var(--red),#DC2626)', warn:'linear-gradient(135deg,var(--yellow),#D97706)'};
  document.getElementById('ap-icon').textContent = icons[type]||'✅';
  document.getElementById('ap-title').textContent = title||'เสร็จสิ้น!';
  document.getElementById('ap-sub').textContent = sub||'';
  document.getElementById('ap-bar').style.width = '100%';
  if(type==='delete'||type==='warn') document.getElementById('ap-bar').style.background = type==='delete'?'linear-gradient(90deg,var(--red),#DC2626)':'linear-gradient(90deg,var(--yellow),#D97706)';
  const btn = document.getElementById('ap-btn');
  btn.style.background = btnColors[type]||'linear-gradient(135deg,var(--green),var(--green-dark))';
  btn.textContent = type==='delete'?'✅ ลบเสร็จสิ้น':type==='warn'?'⚠️ รับทราบ':'✅ เรียบร้อย';
  btn.style.display = 'block';
  // auto close after 2s
  clearTimeout(_apTimer);
  _apTimer = setTimeout(closeActionPopup, 2500);
}
function actionPopupError(msg) {
  document.getElementById('action-popup').classList.remove('ap-busy');
  document.getElementById('ap-icon').textContent = '❌';
  document.getElementById('ap-title').textContent = 'เกิดข้อผิดพลาด';
  document.getElementById('ap-sub').textContent = msg||'';
  document.getElementById('ap-bar').style.width = '100%';
  document.getElementById('ap-bar').style.background = 'var(--red)';
  const btn = document.getElementById('ap-btn');
  btn.style.display = 'block';
  btn.style.background = 'linear-gradient(135deg,var(--red),#DC2626)';
  btn.textContent = '✕ ปิด';
  clearTimeout(_apTimer);
}
function closeActionPopup() {
  clearTimeout(_apTimer);
  const apEl = document.getElementById('action-popup');
  apEl.classList.remove('ap-busy');
  apEl.style.display = 'none';
}

// ===== HOMEWORK FILE UPLOAD =====

async function uploadHWFile(file, hwNum) {
  if(!SB || !file) return null;
  const tid = CURRENT_TEACHER ? CURRENT_TEACHER.id : 'local';
  const ext = file.name.split('.').pop();
  const path = `hw_files/${tid}/hw_${hwNum}_${Date.now()}.${ext}`;

  // ลอง upload ก่อน ถ้า Bucket not found → สร้าง bucket แล้ว retry
  let uploadResult = await SB.storage.from('homeworks').upload(path, file, { upsert: true });

  if(uploadResult.error) {
    const errMsg = uploadResult.error.message || '';
    if(errMsg.toLowerCase().includes('bucket') || errMsg.toLowerCase().includes('not found')) {
      // สร้าง bucket อัตโนมัติ
      const { error: bucketErr } = await SB.storage.createBucket('homeworks', { public: true });
      if(bucketErr && !bucketErr.message.toLowerCase().includes('already exists')) {
        throw new Error('สร้าง Storage Bucket ไม่สำเร็จ: ' + bucketErr.message + '\n\nกรุณาสร้าง Bucket ชื่อ "homeworks" ใน Supabase Dashboard → Storage ด้วยตนเอง');
      }
      // retry upload
      uploadResult = await SB.storage.from('homeworks').upload(path, file, { upsert: true });
    }
    if(uploadResult.error) throw uploadResult.error;
  }

  const { data: urlData } = SB.storage.from('homeworks').getPublicUrl(path);
  return { url: urlData.publicUrl, name: file.name };
}

async function saveHWWithFile() {
  const num = parseInt(document.getElementById('n-hwnum').value);
  const title = document.getElementById('n-hwtitle').value.trim();
  const subject = document.getElementById('n-hwsubj').value;
  const maxScore = parseInt(document.getElementById('n-hwmaxscore')?.value) || 100;
  const passRaw = (document.getElementById('n-hwpass')?.value||'').trim();
  const passScore = passRaw===''?null:parseInt(passRaw);
  if(passScore!==null&&(isNaN(passScore)||passScore<0||passScore>maxScore)){toast('คะแนนผ่านต้องอยู่ระหว่าง 0 ถึง '+maxScore,'warn');return;}
  const deadlineRaw = document.getElementById('n-hwdeadline')?.value || '';
  const deadline = deadlineRaw.trim() !== '' ? deadlineRaw : null;
  const fileInput = document.getElementById('hw-file-input');
  const file = fileInput?.files[0];

  // ตรวจ plan limit (เฉพาะงานใหม่ ไม่ใช่ update)
  const room=_hwRoom;
  if(!num||isNaN(num)){toast('กรุณากรอกลำดับชิ้นงาน','warn');return;}
  if(!title){toast('กรุณากรอกชื่อชิ้นงาน','warn');return;}
  if(!room){toast('กรุณาเลือกห้องเรียนก่อน','warn');return;}
  const editing=(_hwEditing&&_hwEditing.room===room)?_hwEditing:null;
  const renaming=!!editing&&editing.num!==num;
  if(renaming&&_hwFind(h=>h.num===num&&h.room===room)){toast('มีงานครั้งที่ '+num+' ในห้องนี้แล้ว กรุณาใช้เลขอื่น','warn');return;}
  const isNewHW=!editing&&!_hwFind(h=>h.num===num&&h.room===room);
  if(isNewHW) {
    const hwLimit = checkPlanLimit('homework');
    if(!hwLimit.ok) { showUpgradeModal(hwLimit.msg); return; }
  }

  showActionPopup('กำลังบันทึกชิ้นงาน','ครั้งที่ '+num+': '+title, 'add');

  let fileUrl = '';
  let fileName = '';

  // ถ้ามีไฟล์ใหม่ → อัพโหลดก่อน
  if(file) {
    try {
      document.getElementById('ap-sub').textContent = 'กำลังอัพโหลดไฟล์: '+file.name;
      const result = await uploadHWFile(file, num);
      if(result) { fileUrl = result.url; fileName = result.name; }
    } catch(e) {
      actionPopupError('อัพโหลดไฟล์ไม่สำเร็จ: '+e.message);
      return;
    }
  } else {
    // ใช้ไฟล์เดิมถ้ามี
    const existing = _hwFind(h => h.num === (editing?editing.num:num) && h.room === room);
    if(existing) { fileUrl = existing.fileUrl||''; fileName = existing.fileName||''; }
  }

  try {
    if(renaming) await sbRenameHomework(editing.num, num, room, DB.currentTerm||1, title);
    const _noteVal=(document.getElementById('n-hwnote')?.value||'').trim();
    await sbAddHomework({num, title, subject, maxScore, passScore, deadline, fileUrl, fileName, room, note:_noteVal});
    await _hwSaveNote(room,DB.currentTerm||1,num,_noteVal,editing?editing.num:num);
    updateHWFilePreview(num);
    resetHWForm();
    setTimeout(() => actionPopupDone('บันทึกงานแล้ว ✅','ครั้งที่ '+num+': '+title,'add'), 100);
  } catch(e) {
    actionPopupError('ไม่สำเร็จ: '+e.message);
  }
}

async function removeHWFile(hwNum) {
  if(!confirm('ลบไฟล์แนบของงานชิ้นที่ '+hwNum+'?')) return;
  const h = _hwFind(x => x.num === hwNum);
  if(!h) return;
  h.fileUrl = ''; h.fileName = '';
  await sbAddHomework({num:h.num,title:h.title,subject:h.subject,maxScore:h.maxScore,deadline:h.deadline,fileUrl:'',fileName:'',room:h.room||_hwRoom});
  updateHWFilePreview(hwNum);
  toast('ลบไฟล์แนบแล้ว','warn');
}

function updateHWFilePreview(hwNum) {
  const el = document.getElementById('hw-file-preview-'+hwNum);
  if(!el) return;
  const h = _hwFind(x => x.num === hwNum);
  if(h && h.fileUrl) {
    el.innerHTML = `<div style="display:flex;align-items:center;gap:8px;background:var(--green-light);border:1.5px solid #86EFAC;border-radius:10px;padding:8px 12px;margin-top:8px;">
      <span style="font-size:18px;">${getFileIcon(h.fileName)}</span>
      <div style="flex:1;min-width:0;">
        <div style="font-size:13px;font-weight:700;color:var(--green-dark);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${h.fileName||'ไฟล์แนบ'}</div>
        <div style="font-size:11px;color:var(--text2);">ไฟล์แนบสำหรับชิ้นงานนี้</div>
      </div>
      <button onclick="removeHWFile(${hwNum})" style="padding:4px 8px;font-size:11px;border-radius:8px;border:none;background:var(--red-light);color:var(--red);cursor:pointer;flex-shrink:0;">ลบ</button>
    </div>`;
  } else {
    el.innerHTML = '<div style="font-size:12px;color:var(--text3);margin-top:4px;">ยังไม่มีไฟล์แนบ</div>';
  }
}

function getFileIcon(name) {
  if(!name) return '📎';
  const ext = name.split('.').pop().toLowerCase();
  const icons = {pdf:'📄',doc:'📝',docx:'📝',xls:'📊',xlsx:'📊',ppt:'📑',pptx:'📑',jpg:'🖼️',jpeg:'🖼️',png:'🖼️',gif:'🖼️',zip:'🗜️',rar:'🗜️'};
  return icons[ext]||'📎';
}


function previewSelectedFile(input) {
  const file = input?.files[0];
  const label = document.getElementById('hw-file-label');
  const preview = document.getElementById('hw-file-preview-new');
  if(!label) return;
  if(file) {
    label.innerHTML = getFileIcon(file.name)+' <b>'+file.name+'</b> <span style="color:var(--text3);">('+Math.round(file.size/1024)+' KB)</span>';
    if(preview) preview.innerHTML = '<div style="font-size:11px;color:var(--green-dark);font-weight:600;">✅ เลือกไฟล์แล้ว — จะอัพโหลดเมื่อกดบันทึก</div>';
  } else {
    label.innerHTML = '📂 คลิกเพื่อเลือกไฟล์ (PDF, Word, Excel, รูปภาพ)';
    if(preview) preview.innerHTML = '';
  }
}
// ============================================================
//  PLAN SYSTEM
// ============================================================

const FREE_LIMITS = {
  rooms: 5,
  studentsPerRoom: 40,
  homeworks: 9,
  exportExcel: false,
  ai: false,
  parentReport: false,
  gradeTemplate: false,
};

function getTeacherPlan() {
  if (!CURRENT_TEACHER) return 'free';
  return CURRENT_TEACHER.plan || 'free';
}

function isPremium() {
  // ตรวจจาก teachers.plan field เท่านั้น
  // bypass_ids ใช้สำหรับ bypass maintenance mode เท่านั้น ไม่ใช่ premium
  // การตรวจ plan_expires_at อยู่ใน loginTeacher + checkAndDowngradePremium แล้ว
  return getTeacherPlan() === 'premium';
}

function checkPlanLimit(type, extra) {
  if (isPremium()) return { ok: true };
  switch(type) {
    case 'room':
      if (DB.rooms.length >= FREE_LIMITS.rooms)
        return { ok: false, msg: `แพลน Free จำกัด ${FREE_LIMITS.rooms} ห้องเรียน 🔒`, upgrade: true };
      return { ok: true };
    case 'student': {
      const room = extra;
      const count = DB.students.filter(s => s.room === room).length;
      if (count >= FREE_LIMITS.studentsPerRoom)
        return { ok: false, msg: `แพลน Free จำกัดนักเรียน ${FREE_LIMITS.studentsPerRoom} คน/ห้อง 🔒`, upgrade: true };
      return { ok: true };
    }
    case 'homework': {
      const hwCount=_hwRoom?termHWs().filter(h=>!h.room||h.room===_hwRoom).length:termHWs().length;
      if(hwCount>=FREE_LIMITS.homeworks)return{ok:false,msg:`แพลน Free จำกัด ${FREE_LIMITS.homeworks} ชิ้นงาน/ห้อง 🔒`,upgrade:true};
      return{ok:true};
    }
    case 'excel':
      return { ok: false, msg: 'Export Excel เฉพาะแพลน Premium 🔒', upgrade: true };
    default:
      return { ok: true };
  }
}


function showUpgradeModal(reason) {
  const existing = document.getElementById('upgrade-modal');
  if(existing) existing.remove();
  const modal = document.createElement('div');
  modal.id = 'upgrade-modal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,0.6);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:20px;';
  const features = [
    ['🏫','ห้องเรียนและนักเรียนไม่จำกัด'],
    ['📝','ชิ้นงานไม่จำกัด'],
    ['📊','Export Excel + PDF ครบชุด'],
    ['✅','บันทึกและพิมพ์ตารางเช็คชื่อ'],
  ];
  modal.innerHTML = `
    <div style="background:#fff;border-radius:24px;padding:28px 24px;max-width:360px;width:100%;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,0.3);">
      <div style="font-size:44px;margin-bottom:12px;">💎</div>
      <div style="font-size:18px;font-weight:800;color:var(--text);margin-bottom:6px;">อัปเกรดเป็น Premium</div>
      ${reason ? '<div style="font-size:13px;color:#B45309;background:#FEF3C7;border:1.5px solid #FCD34D;border-radius:10px;padding:8px 12px;margin-bottom:16px;">'+reason+'</div>' : ''}
      <div style="text-align:left;margin-bottom:18px;">
        <div style="font-size:11px;font-weight:700;color:var(--text2);margin-bottom:10px;text-transform:uppercase;letter-spacing:.5px;">สิทธิ์ Premium ครู</div>
        ${features.map(([icon,text])=>'<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--border);"><span style="font-size:16px;width:24px;text-align:center;">'+icon+'</span><span style="font-size:14px;color:var(--text);">'+text+'</span></div>').join('')}
      </div>
      <div style="font-size:13px;color:var(--text2);margin-bottom:16px;">ราคาเริ่มต้น <b style="color:var(--purple);font-size:16px;">฿99</b> / เดือน</div>
      <button onclick="document.getElementById('upgrade-modal').remove();openRenewalFlow()" style="width:100%;padding:14px;font-size:16px;font-weight:700;border-radius:12px;border:none;cursor:pointer;background:linear-gradient(135deg,#7C3AED,#4F8EF7);color:#fff;box-shadow:0 4px 16px rgba(124,58,237,0.35);font-family:Sarabun,sans-serif;">💳 อัพเกรดพรีเมี่ยม</button>
      <button onclick="document.getElementById('upgrade-modal').remove()" style="width:100%;padding:10px;font-size:14px;font-weight:600;border-radius:10px;border:none;cursor:pointer;background:none;color:var(--text3);margin-top:8px;font-family:Sarabun,sans-serif;">ยังไม่สนใจ</button>
    </div>`;
  modal.addEventListener('click', e => { if(e.target === modal) modal.remove(); });
  document.body.appendChild(modal);
}


function renderPlanBanner() {
  try{teacherProfileCardRender();}catch(e){}
  // ===== Topbar badge =====
  const topbarBadge = document.getElementById('topbar-plan-badge');
  if(topbarBadge) {
    if(isPremium()) {
      const exp = CURRENT_TEACHER && CURRENT_TEACHER.plan_expires_at;
      const expStr = exp ? new Date(exp).toLocaleDateString('th-TH',{day:'numeric',month:'short',year:'2-digit'}) : '';
      topbarBadge.style.display = '';
      topbarBadge.innerHTML = `<span style="display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;padding:2px 8px;border-radius:20px;background:linear-gradient(135deg,#FDE68A,#FCD34D);color:#78350F;white-space:nowrap;">💎 Premium${expStr?' · '+expStr:''}</span>`;
    } else {
      topbarBadge.style.display = '';
      topbarBadge.innerHTML = `<span style="display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;padding:2px 8px;border-radius:20px;background:rgba(255,255,255,0.2);color:rgba(255,255,255,0.9);white-space:nowrap;cursor:pointer;" onclick="showUpgradeModal()">🎁 Free ⬆️</span>`;
    }
  }

  // ===== Excel lock icon =====
  const lockIcon = document.getElementById('excel-lock-icon');
  if(lockIcon) lockIcon.textContent = isPremium() ? '' : '🔒';

  // ===== Dashboard plan banner =====
  const el = document.getElementById('plan-banner');
  if (!el) return;
  if (isPremium()) {
    const exp = CURRENT_TEACHER && CURRENT_TEACHER.plan_expires_at;
    const expStr = exp ? new Date(exp).toLocaleDateString('th-TH', {day:'numeric',month:'short',year:'2-digit'}) : 'ไม่มีกำหนด';
    const daysLeft = exp ? Math.ceil((new Date(exp) - new Date()) / 86400000) : null;
    const urgentStyle = daysLeft !== null && daysLeft <= 7 ? 'border-color:#FCD34D;background:linear-gradient(135deg,#FFFBEB,#FEF3C7);' : 'border-color:#C4B5FD;background:linear-gradient(135deg,#FAF5FF,#EDE9FE);';
    if(!(daysLeft !== null && daysLeft <= 7)){el.innerHTML='';return;}
    el.innerHTML = `<div style="display:flex;align-items:center;gap:12px;padding:12px 16px;${urgentStyle}border:1.5px solid;border-radius:12px;margin-bottom:10px;">
      <span style="font-size:24px;">💎</span>
      <div style="flex:1;">
        <div style="font-size:13px;font-weight:700;color:#6D28D9;">Premium Plan</div>
        <div style="font-size:11px;color:#7C3AED;">หมดอายุ: ${expStr}${daysLeft!==null?' · เหลือ '+daysLeft+' วัน':''}</div>
      </div>
      ${daysLeft !== null && daysLeft <= 7 ? '<span style="font-size:11px;font-weight:700;background:#FCD34D;color:#78350F;padding:3px 8px;border-radius:20px;">ใกล้หมดอายุ!</span>' : ''}
    </div>`;
  } else {
    const roomsUsed = DB.rooms.length;
    const hwUsed = DB.homeworks.length;
    const roomPct = Math.min(100, roomsUsed / FREE_LIMITS.rooms * 100);
    const hwPct = Math.min(100, hwUsed / FREE_LIMITS.homeworks * 100);
    const roomWarn = roomPct >= 80;
    const hwWarn = hwPct >= 80;
    el.innerHTML = `<div style="background:#fff;border:1.5px solid ${roomWarn||hwWarn?'#FCD34D':'#CBD5E1'};border-radius:12px;padding:12px 14px;margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <span class="plan-badge-free">🎁 Free Plan</span>
        <button onclick="showUpgradeModal()" style="padding:5px 14px;font-size:12px;font-weight:700;border-radius:20px;border:none;background:linear-gradient(135deg,#7C3AED,#4F8EF7);color:#fff;cursor:pointer;font-family:Sarabun,sans-serif;">⬆️ อัปเกรด</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;">
            <span style="color:var(--text2);">🏫 ห้องเรียน</span>
            <span style="font-weight:700;color:${roomWarn?'#B45309':'var(--text)'};">${roomsUsed}/${FREE_LIMITS.rooms}</span>
          </div>
          <div class="plan-limit-bar"><div class="plan-limit-fill ${roomWarn?'warn':'ok'}" style="width:${roomPct}%;"></div></div>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;">
            <span style="color:var(--text2);">📝 ชิ้นงาน</span>
            <span style="font-weight:700;color:${hwWarn?'#B45309':'var(--text)'};">${hwUsed}/${FREE_LIMITS.homeworks}</span>
          </div>
          <div class="plan-limit-bar"><div class="plan-limit-fill ${hwWarn?'warn':'ok'}" style="width:${hwPct}%;"></div></div>
        </div>
      </div>
      ${roomWarn||hwWarn?`<div style="margin-top:8px;font-size:11px;font-weight:600;color:#B45309;background:#FEF3C7;border-radius:8px;padding:5px 10px;">⚠️ ${roomPct>=100||hwPct>=100?'ถึงขีดจำกัดแล้ว — อัปเกรดเพื่อเพิ่มต่อ':'ใกล้ถึงขีดจำกัด — พิจารณาอัปเกรด'}</div>`:''}
    </div>`;
  }
}

// ===== SUPER ADMIN: SET PLAN MODAL =====
function openSetPlan(tid, currentPlan) {
  document.getElementById('set-plan-tid').value = tid;
  const teacher = (_cachedTeachers || []).find(t => t.id === tid);
  document.getElementById('set-plan-teacher-name').textContent = teacher ? teacher.display_name : '';
  // set radio
  document.querySelectorAll('input[name="set-plan-radio"]').forEach(r => {
    r.checked = r.value === (currentPlan || 'free');
  });
  selectPlanOption(currentPlan || 'free');
  // set expiry date
  const expDate = teacher && teacher.plan_expires_at ? teacher.plan_expires_at.slice(0,10) : '';
  window._setPlanBase = (teacher && teacher.plan_expires_at) ? new Date(teacher.plan_expires_at) : null;
  document.getElementById('set-plan-expiry-date').value = expDate;
  // show/hide expiry row
  document.getElementById('set-plan-expiry-row').style.display = (currentPlan === 'premium') ? '' : 'none';
  // clear error
  const errEl = document.getElementById('set-plan-error');
  if(errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }
  document.getElementById('set-plan-modal').style.display = 'flex';
}

// ปุ่มลัด: นับจากวันนี้ (หรือจากวันหมดอายุเดิมถ้ายังไม่หมด) แล้วเลือก Premium ให้เลย
function setPlanQuick(days) {
  selectPlanOption('premium');
  const inp = document.getElementById('set-plan-expiry-date');
  let base = new Date();
  if(window._setPlanBase && window._setPlanBase > base) base = new Date(window._setPlanBase.getTime()); // ต่อจากวันหมดอายุเดิมที่ยังไม่หมด
  base.setDate(base.getDate() + days);
  const p = n => String(n).padStart(2,'0');
  if(inp) inp.value = base.getFullYear() + '-' + p(base.getMonth()+1) + '-' + p(base.getDate());
}

function setPlanLifetime() {
  selectPlanOption('premium');
  const inp = document.getElementById('set-plan-expiry-date');
  if(inp) inp.value = '';
  window._setPlanBase = null;
  toast2('ตลอดชีพ = ไม่มีวันหมดอายุ กด "บันทึก Plan" เพื่อยืนยัน','ok');
}

function closeSetPlanModal() {
  document.getElementById('set-plan-modal').style.display = 'none';
}

function selectPlanOption(plan) {
  document.getElementById('plan-option-free').style.borderColor = plan === 'free' ? 'var(--blue)' : 'var(--border)';
  document.getElementById('plan-option-free').style.background = plan === 'free' ? 'var(--blue-light)' : '#fff';
  document.getElementById('plan-option-premium').style.borderColor = plan === 'premium' ? 'var(--purple)' : 'var(--border)';
  document.getElementById('plan-option-premium').style.background = plan === 'premium' ? 'var(--purple-light)' : '#fff';
  const radio = document.querySelector(`input[name="set-plan-radio"][value="${plan}"]`);
  if (radio) radio.checked = true;
  const expiryRow = document.getElementById('set-plan-expiry-row');
  if (expiryRow) expiryRow.style.display = plan === 'premium' ? '' : 'none';
}

async function confirmSetPlan() {
  const tid = document.getElementById('set-plan-tid').value;
  if(!tid){ toast2('ไม่พบ ID ครู','err'); return; }
  if(!USE_SUPABASE || !SB){ toast2('ต้องเชื่อมต่อ Supabase ก่อน','err'); return; }

  const plan = document.querySelector('input[name="set-plan-radio"]:checked')?.value || 'free';
  const expiryVal = document.getElementById('set-plan-expiry-date').value;
  const planExpiresAt = (plan === 'premium' && expiryVal) ? new Date(expiryVal).toISOString() : null;

  const btn = document.querySelector('#set-plan-modal button[onclick="confirmSetPlan()"]');
  if(btn){ btn.textContent = '⏳ กำลังบันทึก...'; btn.disabled = true; }

  try {
    // ตรวจสอบก่อนว่า teacher มีอยู่จริง
    const { data: existing, error: fetchErr } = await SB.from('teachers').select('id,plan').eq('id', tid).single();
    if(fetchErr) throw new Error('ไม่พบข้อมูลครู: ' + fetchErr.message);

    const updateData = { plan };
    if(plan === 'premium') {
      updateData.plan_expires_at = planExpiresAt;
    } else {
      updateData.plan_expires_at = null;
    }

    // ถ้าไอดีนี้ status=expired ให้ reactivate เป็น approved ด้วย
    const teacher = (_cachedTeachers || []).find(t => t.id === tid);
    const isExpiredAcc = teacher && (
      teacher.status === 'expired' ||
      (teacher.status === 'approved' && teacher.expires_at && new Date(teacher.expires_at) < new Date())
    );
    if(isExpiredAcc) {
      updateData.status = 'approved';
      // ต่ออายุบัญชี: ใช้ plan_expires_at ถ้าเป็น premium ไม่งั้นให้ 365 วัน
      const newExpiry = planExpiresAt
        ? new Date(planExpiresAt)
        : new Date(Date.now() + 365 * 86400000);
      updateData.expires_at = newExpiry.toISOString();
    }

    const { data, error } = await SB.from('teachers').update(updateData).eq('id', tid).select();
    if(error) throw error;

    // อัปเดต cache ทันที
    if(_cachedTeachers) {
      const idx = _cachedTeachers.findIndex(t => t.id === tid);
      if(idx >= 0) {
        _cachedTeachers[idx].plan = plan;
        _cachedTeachers[idx].plan_expires_at = updateData.plan_expires_at;
        if(updateData.status) _cachedTeachers[idx].status = updateData.status;
        if(updateData.expires_at) _cachedTeachers[idx].expires_at = updateData.expires_at;
      }
    }

    closeSetPlanModal();
    const reactivated = isExpiredAcc ? ' · เปิดใช้งานอีกครั้งแล้ว ✨' : '';
    toast2(`✅ เปลี่ยน Plan เป็น ${plan === 'premium' ? '💎 Premium' : '🎁 Free'} แล้ว${reactivated}`);
    // ถ้า reactivate → สลับ tab ไปหา "ผู้ใช้งาน" เพื่อให้เห็นการเปลี่ยนแปลง
    if(isExpiredAcc) {
      _saStatusFilter = 'active';
      const activeBtn = document.getElementById('sa-tab-active');
      if(activeBtn) setSAFilter('active', activeBtn);
    }
    await loadSuperAdminPanel();
  } catch(e) {
    console.error('[confirmSetPlan] error:', e);
    const errMsg = e.message || JSON.stringify(e);
    toast2('บันทึกไม่สำเร็จ: ' + errMsg, 'err');
    // แสดง error ในตัว modal ด้วย เผื่อ toast ไม่เห็น
    const errEl = document.getElementById('set-plan-error');
    if(errEl) { errEl.textContent = '❌ ' + errMsg; errEl.style.display = ''; }
  } finally {
    if(btn){ btn.textContent = '💾 บันทึก'; btn.disabled = false; }
  }
}


// ===== SLIP PLAN SELECTOR =====

let _selectedSlipPlan = 'free';

function selectSlipPlan(plan) {
  _selectedSlipPlan = plan;
  const freeLabel = document.getElementById('plan-sel-free');
  const premLabel = document.getElementById('plan-sel-premium');
  const note = document.getElementById('slip-plan-note');
  const payAmt = document.getElementById('payment-amount');
  const submitBtn = document.getElementById('slip-submit-btn');
  const uploadArea = document.getElementById('slip-upload-area');

  if(freeLabel) {
    freeLabel.style.borderColor = plan==='free' ? 'var(--blue)' : 'var(--border)';
    freeLabel.style.background = plan==='free' ? 'var(--blue-light)' : '#fff';
  }
  if(premLabel) {
    premLabel.style.borderColor = plan==='premium' ? 'var(--purple)' : 'var(--border)';
    premLabel.style.background = plan==='premium' ? 'linear-gradient(135deg,#FAFAFF,#F5F0FF)' : '#fff';
    premLabel.style.boxShadow = plan==='premium' ? '0 2px 12px rgba(124,58,237,0.15)' : 'none';
  }

  if(plan === 'free') {
    if(payAmt) payAmt.textContent = 'ฟรี (ไม่ต้องชำระ)';
    if(payAmt) payAmt.style.color = 'var(--green-dark)';
    if(note) note.textContent = '✅ แพลนฟรี — กดปุ่มด้านล่างเพื่อเริ่มใช้งานได้เลย';
    if(note) note.style.color = 'var(--green-dark)';
    // ซ่อน upload area แสดงปุ่มเริ่มใช้งานฟรีแทน
    if(uploadArea) uploadArea.style.display = 'none';
    // แสดงปุ่มฟรี
    let freeBtn = document.getElementById('free-plan-btn');
    if(!freeBtn) {
      freeBtn = document.createElement('button');
      freeBtn.id = 'free-plan-btn';
      freeBtn.onclick = uploadSlip;
      freeBtn.style.cssText = 'width:100%;padding:16px;font-size:17px;font-weight:700;border-radius:14px;border:none;background:linear-gradient(135deg,var(--blue),var(--purple));color:#fff;cursor:pointer;font-family:Sarabun,sans-serif;margin-top:8px;';
      freeBtn.textContent = '🚀 เริ่มใช้งาน Free Plan';
      uploadArea.parentNode.insertBefore(freeBtn, uploadArea.nextSibling);
    }
    freeBtn.style.display = 'block';
    // ซ่อน payment info
    const payInfo = document.querySelector('[style*="payment-bank"]');
    const payBlock = document.getElementById('payment-bank')?.closest('[style*="blue-light"]');
    if(payBlock) payBlock.style.display = 'none';
  } else {
    // premium
    if(payAmt) payAmt.textContent = '฿99-149 / เดือน';
    if(payAmt) payAmt.style.color = 'var(--purple)';
    if(note) note.textContent = '💎 Premium — โอนเงินแล้วส่งสลิปด้านล่าง';
    if(note) note.style.color = 'var(--purple)';
    if(uploadArea) uploadArea.style.display = '';
    const freeBtn = document.getElementById('free-plan-btn');
    if(freeBtn) freeBtn.style.display = 'none';
    const payBlock = document.getElementById('payment-bank')?.closest('[style*="blue-light"]') ||
                     document.querySelector('#s-slip [style*="blue-light"]');
    if(payBlock) payBlock.style.display = '';
  }
}

async function activateFreeTeacher() {
  if(!SB || !CURRENT_TEACHER) return;
  try {
    const {error} = await SB.from('teachers').update({
      status: 'approved',
      plan: 'free',
      plan_requested: 'free',
      expires_at: null
    }).eq('id', CURRENT_TEACHER.id);
    if(error) throw error;
    CURRENT_TEACHER.status = 'approved';
    CURRENT_TEACHER.plan = 'free';
    toast('เริ่มใช้งาน Free Plan แล้ว ✅');
    // โหลดข้อมูลและเข้าระบบ
    await loadFromSupabase();
    await loadGlobalBypassIds(); // โหลด bypass IDs ก่อน render เพื่อให้ isPremium() ถูกต้องทันที
    await loadAnthropicKey();
    setTimeout(()=>setupRealtime(),500);
    showScreen('s-admin');
    applyTermTheme(DB.currentTerm||1);
    showTermSelectModal('teacher', (t) => { renderDashboard(); });
  } catch(e) {
    toast('เกิดข้อผิดพลาด: '+e.message, 'err');
  }
}



// เพิ่ม plan badge ใน topbar ของครู

function renderPlanLimitBadges() {
  // แสดง badge ขีดจำกัดใน header ของแต่ละ section
  const plan = getTeacherPlan();

  // ลบ badges เก่าก่อนเสมอ (เพื่อให้ตัวเลขอัพเดตถูกต้อง)
  document.querySelectorAll('.limit-badge').forEach(b => b.remove());

  if(plan === 'premium') return; // premium ไม่แสดง limit

  // Room limit badge
  const roomCard = document.querySelector('#mtab-rooms .card-title');
  if(roomCard) {
    const used = DB.rooms.length;
    const max = FREE_LIMITS.rooms;
    const pct = used/max;
    const color = pct >= 1 ? 'var(--red)' : pct >= 0.8 ? '#B45309' : 'var(--text2)';
    const badge = document.createElement('span');
    badge.className = 'limit-badge';
    badge.style.cssText = 'font-size:11px;font-weight:700;margin-left:8px;padding:2px 8px;border-radius:20px;background:'+(pct>=1?'var(--red-light)':'var(--bg)')+';color:'+color+';';
    badge.textContent = used+'/'+max+' ห้อง';
    roomCard.appendChild(badge);
  }

  // HW limit badge
  const hwCard = document.querySelector('#mtab-homework .card-title');
  if(hwCard) {
    const used = DB.homeworks.length;
    const max = FREE_LIMITS.homeworks;
    const pct = used/max;
    const color = pct >= 1 ? 'var(--red)' : pct >= 0.8 ? '#B45309' : 'var(--text2)';
    const badge = document.createElement('span');
    badge.className = 'limit-badge';
    badge.style.cssText = 'font-size:11px;font-weight:700;margin-left:8px;padding:2px 8px;border-radius:20px;background:'+(pct>=1?'var(--red-light)':'var(--bg)')+';color:'+color+';';
    badge.textContent = used+'/'+max+' ชิ้น';
    hwCard.appendChild(badge);
  }
}

// ╔══════════════════════════════════════════════════════╗
// ║  SECTION J: PREMIUM FEATURES (AI / GRADE)          ║
// ╚══════════════════════════════════════════════════════╝
// ╔══════════════════════════════════════════════════════╗
// ║  SECTION H: SUBJECT & GRADE MANAGEMENT             ║
// ╚══════════════════════════════════════════════════════╝
// ===== GRADE TEMPLATE SYSTEM =====

const DEFAULT_GRADE_CRITERIA = [
  {grade:'A', min:80, gpa:4.0},
  {grade:'B+',min:75, gpa:3.5},
  {grade:'B', min:70, gpa:3.0},
  {grade:'C+',min:65, gpa:2.5},
  {grade:'C', min:60, gpa:2.0},
  {grade:'D+',min:55, gpa:1.5},
  {grade:'D', min:50, gpa:1.0},
  {grade:'F', min:0,  gpa:0.0},
];

let gradeCriteria = JSON.parse(localStorage.getItem('grade_criteria')||'null') || [...DEFAULT_GRADE_CRITERIA];

// ข้อมูลคะแนนสอบที่ import มา
let _priExamScores = {};   // {ชื่อนักเรียน: คะแนน}
let _secMidScores = {};    // {ชื่อนักเรียน: คะแนน}
let _secFinalScores = {};  // {ชื่อนักเรียน: คะแนน}
let _currentSecTerm = 1;

// ==================== NAVIGATION ====================

function isGradeAllowed() {
  return CURRENT_TEACHER?.username === 'test';
}

function openGradeTab() {
  if(!checkFeatureGate('grade','จัดการเกรด')) return;
  const gate = document.getElementById('grade-premium-gate');
  const content = document.getElementById('grade-content');

  // 🔒 ล็อกชั่วคราว — เฉพาะ username 'test' เท่านั้น
  if(!isGradeAllowed()) {
    if(gate) gate.style.display = 'none';
    if(content) {
      content.style.display = 'block';
      content.innerHTML = `
        <div id="grade-tab-content">${renderGradeTab()}</div>`;
    }
    return;
  }

  if(gate && content) {
    const isPrem = isPremium();
    gate.style.display = isPrem ? 'none' : 'block';
    content.style.display = isPrem ? 'block' : 'none';
    if(!isPrem) return;
  }
  // แสดง level selector
  showGradeView('level-selector');
  renderGradeCriteria('grade-criteria-list');
  renderGradeCriteria('grade-criteria-list-sec');
}

function showGradeView(view) {
  ['grade-level-selector','grade-primary-section','grade-secondary-section'].forEach(id => {
    const el = document.getElementById(id);
    if(el) el.style.display = 'none';
  });
  if(view === 'level-selector') {
    document.getElementById('grade-level-selector').style.display = 'block';
  } else if(view === 'primary') {
    document.getElementById('grade-primary-section').style.display = 'block';
    populatePrimarySelects();
    renderPrimaryGrade();
  } else if(view === 'secondary') {
    document.getElementById('grade-secondary-section').style.display = 'block';
    document.getElementById('sec-term-selector').style.display = 'grid';
    document.getElementById('sec-term-detail').style.display = 'none';
  }
}

function selectGradeLevel(level) {
  showGradeView(level);
}

function backToLevelSelector() {
  showGradeView('level-selector');
}

function selectSecTerm(term) {
  _currentSecTerm = term;
  document.getElementById('sec-term-selector').style.display = 'none';
  document.getElementById('sec-term-detail').style.display = 'block';
  document.getElementById('sec-term-title').textContent = '🏛️ มัธยมศึกษา — เทอม ' + term;
  populateSecSelects();
  renderSecGrade();
  renderGradeCriteria('grade-criteria-list-sec');
}

function backToTermSelector() {
  document.getElementById('sec-term-selector').style.display = 'grid';
  document.getElementById('sec-term-detail').style.display = 'none';
}

// ==================== GRADE CRITERIA ====================

function resetGradeCriteria() {
  gradeCriteria = [...DEFAULT_GRADE_CRITERIA];
  localStorage.setItem('grade_criteria', JSON.stringify(gradeCriteria));
  renderGradeCriteria('grade-criteria-list');
  renderGradeCriteria('grade-criteria-list-sec');
}

function getGradeColor(grade) {
  const colors = {A:'#16A34A','B+':'#2563EB',B:'#3B82F6','C+':'#7C3AED',C:'#8B5CF6','D+':'#F59E0B',D:'#D97706',F:'#EF4444'};
  return colors[grade] || 'var(--text)';
}

function calculateGrade(score100) {
  const sorted = [...gradeCriteria].sort((a,b)=>b.min-a.min);
  for(const c of sorted) { if(score100 >= c.min) return c; }
  return {grade:'F', gpa:0.0};
}

function renderGradeCriteria(elId) {
  const el = document.getElementById(elId||'grade-criteria-list');
  if(!el) return;
  el.innerHTML = gradeCriteria.map((c,i) => `
    <div style="display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--border);">
      <div style="width:34px;text-align:center;font-size:14px;font-weight:800;color:${getGradeColor(c.grade)};flex-shrink:0;">${c.grade}</div>
      <div style="font-size:12px;color:var(--text2);flex-shrink:0;">คะแนน ≥</div>
      <input type="number" value="${c.min}" min="0" max="100"
        style="width:64px;text-align:center;font-weight:700;padding:5px;font-size:13px;border-radius:8px;"
        onchange="gradeCriteria[${i}].min=parseFloat(this.value);gradeCriteria.sort((a,b)=>b.min-a.min);localStorage.setItem('grade_criteria',JSON.stringify(gradeCriteria));renderGradeCriteria('${elId||'grade-criteria-list'}');renderPrimaryGrade();renderSecGrade();">
      <div style="font-size:12px;color:var(--text2);flex-shrink:0;margin-left:4px;">GPA</div>
      <input type="number" value="${c.gpa}" min="0" max="4" step="1"
        style="width:56px;text-align:center;font-weight:700;padding:5px;font-size:13px;border-radius:8px;"
        onchange="gradeCriteria[${i}].gpa=parseFloat(this.value);localStorage.setItem('grade_criteria',JSON.stringify(gradeCriteria));">
    </div>
  `).join('');
}

// ==================== EXCEL IMPORT SCORES ====================

function parseScoreExcel(file, callback) {
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const wb = XLSX.read(e.target.result, {type:'array'});
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, {header:1, defval:''});
      const result = {};
      rows.forEach((row, ri) => {
        if(ri === 0) return; // skip header
        const cols = row.map(c => String(c).trim());
        if(cols.length < 2) return;
        let name = '', score = null;
        // auto-detect: 2 cols = name|score, 3 cols = id|name|score
        if(cols.length >= 3 && !isNaN(parseFloat(cols[2]))) {
          name = cols[1]; score = parseFloat(cols[2]);
        } else if(!isNaN(parseFloat(cols[1]))) {
          name = cols[0]; score = parseFloat(cols[1]);
        }
        if(name && score !== null && !isNaN(score)) result[name] = score;
      });
      callback(result, Object.keys(result).length);
    } catch(e) { toast('อ่านไฟล์ไม่สำเร็จ: '+e.message, 'err'); }
  };
  reader.readAsArrayBuffer(file);
}

function matchScoreToStudents(students, scoreMap) {
  // จับคู่ชื่อ (ตรง + trimmed + partial)
  const matched = {};
  students.forEach(s => {
    const sName = s.name.trim();
    if(scoreMap[sName] !== undefined) {
      matched[s.id] = scoreMap[sName]; return;
    }
    // ลอง partial match
    const key = Object.keys(scoreMap).find(k =>
      k.includes(sName) || sName.includes(k) ||
      k.replace(/s/g,'') === sName.replace(/s/g,'')
    );
    if(key) matched[s.id] = scoreMap[key];
  });
  return matched;
}

function importPrimaryScores(input) {
  const file = input.files[0];
  if(!file) return;
  parseScoreExcel(file, (scores, count) => {
    _priExamScores = scores;
    const label = document.getElementById('pri-score-label');
    const result = document.getElementById('pri-import-result');
    if(label) label.innerHTML = '✅ ' + file.name + ' (' + count + ' รายการ)';
    if(result) {
      const students = getFilteredStudentsPri();
      const matched = matchScoreToStudents(students, scores);
      result.innerHTML = '<span style="color:var(--green-dark);font-weight:700;">✅ จับคู่ได้ ' + Object.keys(matched).length + '/' + students.length + ' คน</span>';
    }
    renderPrimaryGrade();
  });
}

function importSecScores(input, type) {
  const file = input.files[0];
  if(!file) return;
  parseScoreExcel(file, (scores, count) => {
    const label = document.getElementById('sec-'+type+'-label');
    const result = document.getElementById('sec-'+type+'-result');
    if(type === 'mid') _secMidScores = scores;
    else _secFinalScores = scores;
    if(label) label.innerHTML = '✅ ' + file.name + ' (' + count + ')';
    const students = getFilteredStudentsSec();
    const matched = matchScoreToStudents(students, scores);
    if(result) result.innerHTML = '<span style="color:var(--green-dark);font-weight:700;">✅ จับคู่ ' + Object.keys(matched).length + '/' + students.length + ' คน</span>';
    renderSecGrade();
  });
}

// ==================== ประถมศึกษา ====================

function populatePrimarySelects() {
  const roomSel = document.getElementById('pri-room-sel');
  const subjSel = document.getElementById('pri-subj-sel');
  if(roomSel) { const c=roomSel.value; roomSel.innerHTML='<option value="">ทุกห้อง</option>'+DB.rooms.map(r=>`<option>${r}</option>`).join(''); if(c)roomSel.value=c; }
  if(subjSel) { const c=subjSel.value; subjSel.innerHTML='<option value="">ทุกวิชา</option>'+getSubjectNames().map(n=>`<option>${n}</option>`).join(''); if(c)subjSel.value=c; }
}

function getFilteredStudentsPri() {
  const room = document.getElementById('pri-room-sel')?.value||'';
  return DB.students.filter(s=>!room||s.room===room);
}

function renderPrimaryGrade() {
  const el = document.getElementById('pri-grade-table');
  if(!el) return;
  const filterSubj = document.getElementById('pri-subj-sel')?.value||'';
  const students = getFilteredStudentsPri();
  if(!students.length) { el.innerHTML='<div class="empty">ไม่พบนักเรียน</div>'; return; }

  const hws = (DB.homeworks||[]).filter(h=>!filterSubj||h.subject===filterSubj);
  const examMatched = matchScoreToStudents(students, _priExamScores);

  const rows = students.map(s => {
    // คะแนนชิ้นงาน
    let hwTotal=0, hwMax=0;
    hws.forEach(h => {
      const sub = DB.submissions[subKey(s.id,h.num,h.room,h.term||1)];
      if(sub?.score!=null){const ms=authMaxScore(h,sub);hwTotal+=Math.min(parseFloat(sub.score)||0,ms);hwMax+=ms;}
      else hwMax+=parseFloat(h.maxScore||100);
    });
    const hwPct = hwMax>0?(hwTotal/hwMax)*100:0;
    const examScore = examMatched[s.id]??null;

    // รวมคะแนน: ถ้ามีคะแนนสอบ ใช้เฉลี่ย 50:50
    let total;
    if(examScore!==null) total = (hwPct*0.5) + (examScore*0.5);
    else total = hwPct;

    const grade = calculateGrade(total);
    return {s, hwPct, examScore, total, grade};
  }).sort((a,b)=>b.total-a.total);

  const gradeSummary = {};
  gradeCriteria.forEach(c=>gradeSummary[c.grade]=0);
  rows.forEach(r=>{ if(gradeSummary[r.grade.grade]!==undefined) gradeSummary[r.grade.grade]++; });
  const avg = rows.reduce((s,r)=>s+r.total,0)/rows.length;

  el.innerHTML = `
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
      ${gradeCriteria.map(c=>`<div style="text-align:center;background:#fff;border-radius:8px;padding:5px 10px;border:1.5px solid var(--border);">
        <div style="font-size:13px;font-weight:800;color:${getGradeColor(c.grade)};">${c.grade}</div>
        <div style="font-size:15px;font-weight:700;">${gradeSummary[c.grade]||0}</div>
      </div>`).join('')}
      <div style="text-align:center;background:var(--blue-light);border-radius:8px;padding:5px 10px;border:1.5px solid #BFDBFE;margin-left:auto;">
        <div style="font-size:11px;color:var(--blue-dark);font-weight:600;">เฉลี่ย</div>
        <div style="font-size:15px;font-weight:700;color:var(--blue-dark);">${avg.toFixed(1)}</div>
      </div>
    </div>
    <div style="overflow-x:auto;border-radius:10px;border:1.5px solid var(--border);">
      <table class="mini-tbl" style="min-width:420px;">
        <thead><tr>
          <th>#</th><th>ชื่อ</th><th>ห้อง</th>
          <th>งาน%</th><th>สอบ</th><th>รวม</th><th>เกรด</th><th>GPA</th>
        </tr></thead>
        <tbody>
          ${rows.map((r,i)=>`<tr style="background:${i%2===0?'#fff':'#FAFAFA'};">
            <td style="color:var(--text3);">${stuNo(r.s)}</td>
            <td style="font-weight:600;">${r.s.name}</td>
            <td><span class="room-pill">${r.s.room}</span></td>
            <td style="text-align:center;color:var(--purple);font-weight:700;">${r.hwPct.toFixed(1)}</td>
            <td style="text-align:center;color:var(--blue);font-weight:700;">${r.examScore!==null?r.examScore.toFixed(1):'—'}</td>
            <td style="text-align:center;font-weight:800;color:${r.total>=80?'var(--green-dark)':r.total>=60?'var(--blue)':'var(--red)'};">${r.total.toFixed(1)}</td>
            <td style="text-align:center;font-size:14px;font-weight:800;color:${getGradeColor(r.grade.grade)};">${r.grade.grade}</td>
            <td style="text-align:center;font-weight:700;">${r.grade.gpa.toFixed(1)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

async function exportPrimaryGradeExcel() {
  if(!isPremium()){showUpgradeModal('Export Excel เฉพาะ Premium 🔒');return;}
  const filterSubj=document.getElementById('pri-subj-sel')?.value||'ทุกวิชา';
  const students=getFilteredStudentsPri();
  const hws=(DB.homeworks||[]).filter(h=>!filterSubj||filterSubj==='ทุกวิชา'||h.subject===filterSubj);
  const examMatched=matchScoreToStudents(students,_priExamScores);
  const wb=XLSX.utils.book_new();
  const wsData=[['ลำดับ','รหัส','ชื่อ','ห้อง','คะแนนงาน%','คะแนนสอบ','รวม','เกรด','GPA'],
    ...students.map((s,i)=>{
      let hwTotal=0,hwMax=0;
      hws.forEach(h=>{const sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];if(sub?.score!=null){const ms=authMaxScore(h,sub);hwTotal+=Math.min(parseFloat(sub.score)||0,ms);hwMax+=ms;}else hwMax+=parseFloat(h.maxScore||100);});
      const hwPct=hwMax>0?(hwTotal/hwMax)*100:0;
      const exam=examMatched[s.id]??null;
      const total=exam!==null?(hwPct*0.5+exam*0.5):hwPct;
      const grade=calculateGrade(total);
      return[stuNo(s),s.id,s.name,s.room,hwPct.toFixed(1),exam??'',total.toFixed(1),grade.grade,grade.gpa];
    })
  ];
  const ws=XLSX.utils.aoa_to_sheet(wsData);
  XLSX.utils.book_append_sheet(wb,ws,'เกรดประถม');
  XLSX.writeFile(wb,'เกรดประถม_'+new Date().toLocaleDateString('th-TH')+'.xlsx');
  toast('Export สำเร็จ ✅');
}

// ==================== มัธยมศึกษา ====================

function populateSecSelects() {
  const roomSel=document.getElementById('sec-room-sel');
  const subjSel=document.getElementById('sec-subj-sel');
  if(roomSel){const c=roomSel.value;roomSel.innerHTML='<option value="">ทุกห้อง</option>'+DB.rooms.map(r=>`<option>${r}</option>`).join('');if(c)roomSel.value=c;}
  if(subjSel){const c=subjSel.value;subjSel.innerHTML='<option value="">ทุกวิชา</option>'+getSubjectNames().map(n=>`<option>${n}</option>`).join('');if(c)subjSel.value=c;}
}

function getFilteredStudentsSec() {
  const room=document.getElementById('sec-room-sel')?.value||'';
  return DB.students.filter(s=>!room||s.room===room);
}

function updateSecWeights() {
  const pre=parseFloat(document.getElementById('sec-w-pre')?.value)||0;
  const mid=parseFloat(document.getElementById('sec-w-mid')?.value)||0;
  const post=parseFloat(document.getElementById('sec-w-post')?.value)||0;
  const fin=parseFloat(document.getElementById('sec-w-final')?.value)||0;
  const total=pre+mid+post+fin;
  const st=document.getElementById('sec-weight-status');
  if(st){
    if(Math.round(total)===100){st.style.background='var(--green-light)';st.style.color='var(--green-dark)';st.textContent='✅ 100%';}
    else{st.style.background='var(--red-light)';st.style.color='var(--red)';st.textContent='⚠️ '+total+'%';}
  }
  renderSecGrade();
}

function renderSecGrade() {
  const el=document.getElementById('sec-grade-table');
  if(!el) return;
  const filterSubj=document.getElementById('sec-subj-sel')?.value||'';
  const cutoff=parseInt(document.getElementById('sec-hw-mid-cutoff')?.value)||5;
  const wPre=(parseFloat(document.getElementById('sec-w-pre')?.value)||20)/100;
  const wMid=(parseFloat(document.getElementById('sec-w-mid')?.value)||30)/100;
  const wPost=(parseFloat(document.getElementById('sec-w-post')?.value)||20)/100;
  const wFin=(parseFloat(document.getElementById('sec-w-final')?.value)||30)/100;

  const students=getFilteredStudentsSec();
  if(!students.length){el.innerHTML='<div class="empty">ไม่พบนักเรียน</div>';return;}

  const allHws=(DB.homeworks||[]).filter(h=>!filterSubj||h.subject===filterSubj);
  const preHws=allHws.filter(h=>h.num<=cutoff);
  const postHws=allHws.filter(h=>h.num>cutoff);
  const midMatched=matchScoreToStudents(students,_secMidScores);
  const finMatched=matchScoreToStudents(students,_secFinalScores);

  const rows=students.map(s=>{
    // คะแนนก่อนกลาง
    let pre=0,preMax=0;
    preHws.forEach(h=>{const sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];if(sub?.score!=null){const ms=authMaxScore(h,sub);pre+=Math.min(parseFloat(sub.score)||0,ms);preMax+=ms;}else preMax+=parseFloat(h.maxScore||100);});
    const prePct=preMax>0?(pre/preMax)*100:0;

    // คะแนนหลังกลาง
    let post=0,postMax=0;
    postHws.forEach(h=>{const sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];if(sub?.score!=null){const ms=authMaxScore(h,sub);post+=Math.min(parseFloat(sub.score)||0,ms);postMax+=ms;}else postMax+=parseFloat(h.maxScore||100);});
    const postPct=postMax>0?(post/postMax)*100:0;

    const midScore=midMatched[s.id]??null;
    const finScore=finMatched[s.id]??null;

    let total=prePct*wPre+postPct*wPost;
    if(midScore!==null) total+=midScore*wMid;
    if(finScore!==null) total+=finScore*wFin;

    const grade=calculateGrade(total);
    return {s,prePct,midScore,postPct,finScore,total,grade};
  }).sort((a,b)=>b.total-a.total);

  const gradeSummary={};
  gradeCriteria.forEach(c=>gradeSummary[c.grade]=0);
  rows.forEach(r=>{if(gradeSummary[r.grade.grade]!==undefined)gradeSummary[r.grade.grade]++;});
  const avg=rows.reduce((s,r)=>s+r.total,0)/rows.length;

  el.innerHTML=`
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
      ${gradeCriteria.map(c=>`<div style="text-align:center;background:#fff;border-radius:8px;padding:5px 10px;border:1.5px solid var(--border);">
        <div style="font-size:13px;font-weight:800;color:${getGradeColor(c.grade)};">${c.grade}</div>
        <div style="font-size:15px;font-weight:700;">${gradeSummary[c.grade]||0}</div>
      </div>`).join('')}
      <div style="text-align:center;background:var(--purple-light);border-radius:8px;padding:5px 10px;border:1.5px solid #C4B5FD;margin-left:auto;">
        <div style="font-size:11px;color:var(--purple);font-weight:600;">เฉลี่ย</div>
        <div style="font-size:15px;font-weight:700;color:var(--purple);">${avg.toFixed(1)}</div>
      </div>
    </div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px;">
      สัดส่วน: ก่อนกลาง ${Math.round(wPre*100)}% · กลาง ${Math.round(wMid*100)}% · หลังกลาง ${Math.round(wPost*100)}% · ปลาย ${Math.round(wFin*100)}%
    </div>
    <div style="overflow-x:auto;border-radius:10px;border:1.5px solid var(--border);">
      <table class="mini-tbl" style="min-width:520px;">
        <thead><tr>
          <th>#</th><th>ชื่อ</th><th>ห้อง</th>
          <th>ก่อนกลาง</th><th>กลางภาค</th><th>หลังกลาง</th><th>ปลายภาค</th>
          <th>รวม</th><th>เกรด</th><th>GPA</th>
        </tr></thead>
        <tbody>
          ${rows.map((r,i)=>`<tr style="background:${i%2===0?'#fff':'#FAFAFA'};">
            <td style="color:var(--text3);">${stuNo(r.s)}</td>
            <td style="font-weight:600;">${r.s.name}</td>
            <td><span class="room-pill">${r.s.room}</span></td>
            <td style="text-align:center;color:var(--purple);font-weight:700;">${r.prePct.toFixed(1)}</td>
            <td style="text-align:center;color:var(--blue);font-weight:700;">${r.midScore!==null?r.midScore.toFixed(1):'—'}</td>
            <td style="text-align:center;color:var(--green-dark);font-weight:700;">${r.postPct.toFixed(1)}</td>
            <td style="text-align:center;color:var(--red);font-weight:700;">${r.finScore!==null?r.finScore.toFixed(1):'—'}</td>
            <td style="text-align:center;font-weight:800;color:${r.total>=80?'var(--green-dark)':r.total>=60?'var(--blue)':'var(--red)'};">${r.total.toFixed(1)}</td>
            <td style="text-align:center;font-size:14px;font-weight:800;color:${getGradeColor(r.grade.grade)};">${r.grade.grade}</td>
            <td style="text-align:center;font-weight:700;">${r.grade.gpa.toFixed(1)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

async function exportSecGradeExcel() {
  if(!isPremium()){showUpgradeModal('Export Excel เฉพาะ Premium 🔒');return;}
  const filterSubj=document.getElementById('sec-subj-sel')?.value||'ทุกวิชา';
  const cutoff=parseInt(document.getElementById('sec-hw-mid-cutoff')?.value)||5;
  const wPre=(parseFloat(document.getElementById('sec-w-pre')?.value)||20)/100;
  const wMid=(parseFloat(document.getElementById('sec-w-mid')?.value)||30)/100;
  const wPost=(parseFloat(document.getElementById('sec-w-post')?.value)||20)/100;
  const wFin=(parseFloat(document.getElementById('sec-w-final')?.value)||30)/100;
  const students=getFilteredStudentsSec();
  const allHws=(DB.homeworks||[]).filter(h=>!filterSubj||filterSubj==='ทุกวิชา'||h.subject===filterSubj);
  const preHws=allHws.filter(h=>h.num<=cutoff);
  const postHws=allHws.filter(h=>h.num>cutoff);
  const midMatched=matchScoreToStudents(students,_secMidScores);
  const finMatched=matchScoreToStudents(students,_secFinalScores);
  const wb=XLSX.utils.book_new();
  const wsData=[['ลำดับ','รหัส','ชื่อ','ห้อง','ก่อนกลาง%','กลางภาค','หลังกลาง%','ปลายภาค','รวม','เกรด','GPA'],
    ...students.map((s,i)=>{
      let pre=0,preMax=0; preHws.forEach(h=>{const sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];if(sub?.score!=null){const ms=authMaxScore(h,sub);pre+=Math.min(parseFloat(sub.score)||0,ms);preMax+=ms;}else preMax+=parseFloat(h.maxScore||100);});
      const prePct=preMax>0?(pre/preMax)*100:0;
      let post=0,postMax=0; postHws.forEach(h=>{const sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];if(sub?.score!=null){const ms=authMaxScore(h,sub);post+=Math.min(parseFloat(sub.score)||0,ms);postMax+=ms;}else postMax+=parseFloat(h.maxScore||100);});
      const postPct=postMax>0?(post/postMax)*100:0;
      const mid=midMatched[s.id]??null; const fin=finMatched[s.id]??null;
      let total=prePct*wPre+postPct*wPost+(mid!==null?mid*wMid:0)+(fin!==null?fin*wFin:0);
      const grade=calculateGrade(total);
      return[stuNo(s),s.id,s.name,s.room,prePct.toFixed(1),mid??'',postPct.toFixed(1),fin??'',total.toFixed(1),grade.grade,grade.gpa];
    })
  ];
  const ws=XLSX.utils.aoa_to_sheet(wsData);
  XLSX.utils.book_append_sheet(wb,ws,'เกรดมัธยม เทอม'+_currentSecTerm);
  XLSX.writeFile(wb,'เกรดมัธยม_เทอม'+_currentSecTerm+'_'+new Date().toLocaleDateString('th-TH')+'.xlsx');
  toast('Export สำเร็จ ✅');
}


// ╔══════════════════════════════════════════════════════╗
// ║  SECTION L: APP INITIALIZATION                     ║
// ╚══════════════════════════════════════════════════════╝

// ╔══════════════════════════════════════════════════════╗
// ║  SCAN HISTORY & EDIT SCORE                         ║
// ╚══════════════════════════════════════════════════════╝

let _editingSubmission = null; // { sid, hwNum, currentScore, maxScore, stuName }

// ===== OPEN / CLOSE =====
async function openScanHistory() {
  const modal = document.getElementById('scan-history-modal');
  if(!modal) return;
  modal.style.display = 'flex';

  // Populate HW filter — show only current term HWs
  const hwFilter = document.getElementById('sh-hw-filter');
  if(hwFilter) {
    hwFilter.innerHTML = '<option value="">ทุกชิ้นงาน</option>' +
      termHWs().map(h => `<option value="${h.num}">ชิ้นที่ ${h.num}: ${escapeHtml(h.title)}</option>`).join('');
  }

  // Populate room filter
  const roomFilter = document.getElementById('sh-room-filter');
  if(roomFilter) {
    roomFilter.innerHTML = '<option value="">ทุกห้อง</option>' +
      DB.rooms.map(r => `<option>${r}</option>`).join('');
  }

  // โหลดข้อมูลล่าสุดจาก Supabase
  if(USE_SUPABASE && SB && CURRENT_TEACHER) {
    const subtitle = document.getElementById('sh-subtitle');
    if(subtitle) subtitle.textContent = 'กำลังโหลด...';
    try {
      await reloadSubmissions();
    } catch(e) {}
  }

  renderScanHistory();
}

function closeScanHistory() {
  const modal = document.getElementById('scan-history-modal');
  if(modal) modal.style.display = 'none';
}

// ===== RENDER CARD GRID =====
function renderScanHistory() {
  const el = document.getElementById('sh-list');
  if(!el) return;

  const hwFilter = document.getElementById('sh-hw-filter')?.value || '';
  const roomFilter = document.getElementById('sh-room-filter')?.value || '';
  const curTerm = DB.currentTerm || 1;

  // รวบรวม submissions เฉพาะเทอมปัจจุบัน
  const subs = Object.entries(DB.submissions).map(([key, sub]) => {
    // ใช้ข้อมูลจาก sub object โดยตรง (ไม่ parse key เพราะ ID อาจมี _)
    const sid = sub.sid;
    const hwNum = sub.hwNum;
    const stu = DB.students.find(s => s.id === sid);
    const hw = DB.homeworks.find(h => h.num === hwNum && (!h.room || h.room === (stu?.room||'')) && (h.term||1)===(sub?.term||DB.currentTerm||1)) || DB.homeworks.find(h => h.num === hwNum && (!h.room || h.room === (stu?.room||'')));
    return { key, sid, hwNum, stu, hw, sub };
  }).filter(item => {
    if(!item.stu) return false;
    // กรองเฉพาะเทอมปัจจุบัน
    if(item.hw && (item.hw.term||1) !== curTerm) return false;
    if(hwFilter && item.hwNum !== parseInt(hwFilter)) return false;
    if(roomFilter && item.stu.room !== roomFilter) return false;
    return true;
  }).sort((a, b) => {
    const ta = a.sub.submitted_at || a.sub.ts || '';
    const tb = b.sub.submitted_at || b.sub.ts || '';
    return tb.localeCompare(ta);
  });

  // อัพเดต subtitle
  const subtitle = document.getElementById('sh-subtitle');
  if(subtitle) subtitle.textContent = subs.length + ' รายการ (เทอม ' + curTerm + ')';

  if(!subs.length) {
    el.innerHTML = '<div class="empty" style="padding:40px 0;text-align:center;color:var(--text3);">ไม่พบรายการในเทอม ' + curTerm + '</div>';
    return;
  }

  // card grid layout
  el.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:10px;padding:4px 0;">` +
    subs.map(({sid, hwNum, stu, hw, sub}) => {
      const score = sub.score !== null && sub.score !== undefined ? sub.score : null;
      const maxScore = authMaxScore(hw, sub);
      const pct = score !== null ? Math.round(score/maxScore*100) : null;
      const timeStr = sub.submitted_at
        ? new Date(sub.submitted_at).toLocaleString('th-TH', {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
        : (sub.ts || '—');
      const scoreColor = pct === null ? 'var(--text3)' : pct >= 80 ? 'var(--green-dark)' : pct >= 60 ? 'var(--blue)' : 'var(--red)';
      const borderColor = pct === null ? 'var(--border)' : pct >= 80 ? 'var(--green)' : pct >= 60 ? 'var(--blue)' : 'var(--red)';
      const hwTitle = hw?.title || sub.hwTitle || '—';

      return `<div style="background:var(--card-bg,#fff);border:1.5px solid var(--border);border-radius:14px;padding:11px 11px 10px;position:relative;overflow:hidden;display:flex;flex-direction:column;gap:3px;">
        <div style="position:absolute;top:0;left:0;width:4px;height:100%;background:${borderColor};border-radius:4px 0 0 4px;"></div>
        <div style="padding-left:6px;">
          <div style="font-size:10px;color:var(--text3);font-weight:600;letter-spacing:.3px;">ชิ้นที่ ${hwNum}</div>
          <div style="font-size:12px;font-weight:700;color:var(--text);line-height:1.3;margin:2px 0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${escapeHtml(hwTitle)}</div>
          <div style="font-size:11px;color:var(--text2);margin-bottom:6px;">${escapeHtml(stu.name)}</div>
          ${stu.room ? `<span style="font-size:10px;background:var(--purple-light);color:var(--purple);padding:2px 6px;border-radius:8px;font-weight:700;">${escapeHtml(stu.room)}</span>` : ''}
        </div>
        <div style="display:flex;align-items:flex-end;justify-content:space-between;margin-top:6px;padding-left:6px;">
          <div>
            <div style="font-size:22px;font-weight:800;color:${scoreColor};line-height:1;">${score !== null ? score : '—'}</div>
            <div style="font-size:10px;color:var(--text3);">/${maxScore}</div>
          </div>
          <div style="font-size:9px;color:var(--text3);text-align:right;">🕐 ${timeStr}</div>
        </div>
        <button onclick="openEditScoreById('${sid}',${hwNum})"
          style="margin-top:6px;width:100%;padding:5px;font-size:11px;font-weight:700;border-radius:8px;border:1.5px solid var(--blue);background:var(--blue-light);color:var(--blue-dark);cursor:pointer;">
          ✏️ แก้ไข
        </button>
      </div>`;
    }).join('') + `</div>`;
}

// ===== EDIT SCORE =====
function openEditScoreById(sid, hwNum) {
  const stu = DB.students.find(s => s.id === sid);
  const _subTerm2 = sub?.term||DB.currentTerm||1;
  const hw = DB.homeworks.find(h => h.num === hwNum && (!stu || !h.room || h.room===stu.room) && (h.term||1)===_subTerm2) || DB.homeworks.find(h => h.num === hwNum && (!stu || !h.room || h.room===stu.room));
  const _esHw = hw;
  const sub = DB.submissions[subKey(sid, hwNum, stu?stu.room:'', _esHw?.term||DB.currentTerm||1)];
  if(!stu || !sub) return;
  openEditScore({
    sid, hwNum,
    currentScore: sub.score !== null && sub.score !== undefined ? sub.score : null,
    maxScore: authMaxScore(hw, sub),
    stuName: stu.name,
    hwTitle: hw?.title || sub.hwTitle || ''
  });
}

function openEditScore(data) {
  _editingSubmission = data;
  const modal = document.getElementById('edit-score-modal');
  const info = document.getElementById('esm-info');
  const scoreInput = document.getElementById('esm-score');
  const maxInfo = document.getElementById('esm-max-info');
  if(!modal || !info || !scoreInput) return;

  info.innerHTML = `<b>${data.stuName}</b><br>ชิ้นที่ ${data.hwNum}: ${data.hwTitle}`;
  scoreInput.value = data.currentScore !== null ? data.currentScore : '';
  scoreInput.max = data.maxScore;
  if(maxInfo) maxInfo.textContent = 'คะแนนเต็ม: ' + data.maxScore;
  modal.style.display = 'flex';
}

function closeEditScoreModal() {
  const modal = document.getElementById('edit-score-modal');
  if(modal) modal.style.display = 'none';
  _editingSubmission = null;
}

function adjustEditScore(delta) {
  const input = document.getElementById('esm-score');
  if(!input || !_editingSubmission) return;
  const cur = parseFloat(input.value) || 0;
  const newVal = Math.min(_editingSubmission.maxScore, Math.max(0, cur + delta));
  input.value = newVal;
}

async function saveEditScore(){if(!_editingSubmission)return;const scoreInput=document.getElementById('esm-score');const rv=scoreInput?.value??'';const newScore=rv!==''?parseFloat(rv):null;if(newScore!==null){if(isNaN(newScore)){toast('กรุณากรอกตัวเลข','warn');return;}if(newScore<0){toast('คะแนนต้องไม่ติดลบ','warn');return;}if(newScore>_editingSubmission.maxScore){toast(`คะแนนเกิน ${_editingSubmission.maxScore}`,'warn');return;}}
  const {sid, hwNum, maxScore, hwTitle} = _editingSubmission;
  const stu = DB.students.find(s => s.id === sid);
  if(!stu) return;

  showActionPopup('กำลังบันทึกคะแนน', stu.name + ' · ชิ้นที่ ' + hwNum, 'edit');

  try {
    await sbRecordSubmission({
      sid, hwNum, hwTitle, room: stu.room,
      score: newScore, maxScore, term: _editingSubmission.term||1
    });
    closeEditScoreModal();
    renderScanHistory();
    setTimeout(() => actionPopupDone('บันทึกคะแนนแล้ว ✅', stu.name + ': ' + newScore + '/' + maxScore, 'edit'), 100);
  } catch(e) {
    actionPopupError('บันทึกไม่สำเร็จ: ' + e.message);
  }
}

async function deleteSubmission() {
  if(!_editingSubmission) return;
  const {sid, hwNum, stuName} = _editingSubmission;
  if(!confirm('ลบการสแกนของ ' + stuName + ' ชิ้นที่ ' + hwNum + '?')) return;
  const stu = DB.students.find(s => s.id === sid);
  const room = stu ? stu.room : '';

  showActionPopup('กำลังลบ', stuName + ' · ชิ้นที่ ' + hwNum, 'delete');

  try {
    if(USE_SUPABASE && SB && CURRENT_TEACHER) {
      const tid = CURRENT_TEACHER.id;
      const _delSub = Object.values(DB.submissions).find(s=>s.sid===sid&&s.hwNum===hwNum&&(s.room||'')===(room||''));
      const _delTerm = _delSub ? (_delSub.term||1) : (DB.currentTerm||1);
      const {error} = await SB.from('submissions')
        .delete()
        .eq('student_id', sid)
        .eq('hw_num', hwNum)
        .eq('room', room||'')
        .eq('teacher_id', tid)
        .eq('term', _delTerm);
      if(error) throw error;
      await reloadSubmissions();
    } else {
      const key = subKey(sid, hwNum, room, DB.currentTerm||1);
      delete DB.submissions[key];
      saveDB();
    }
    renderDashboard();
    closeEditScoreModal();
    renderScanHistory();
    setTimeout(() => actionPopupDone('ลบการสแกนแล้ว', stuName, 'delete'), 100);
  } catch(e) {
    actionPopupError('ลบไม่สำเร็จ: ' + e.message);
  }
}


// ╔════════════════ SECTION M: CALENDAR ════════════════╗
let _calYear=new Date().getFullYear(),_calMonth=new Date().getMonth();
let _calEvents=[],_calSelectedDate=null,_calNotifyTimer=null;
let _calNotifiedIds=new Set(JSON.parse(localStorage.getItem('cal_notified')||'[]'));

async function loadCalendarEvents(){if(!USE_SUPABASE||!CURRENT_TEACHER)return;const{data}=await SB.from('settings').select('value').eq('key','calendar_'+CURRENT_TEACHER.id).maybeSingle();_calEvents=Array.isArray(data?.value)?data.value:[];}
async function saveCalendarEvents(){if(!USE_SUPABASE||!CURRENT_TEACHER)return;await SB.from('settings').upsert({key:'calendar_'+CURRENT_TEACHER.id,value:_calEvents},{onConflict:'key'});}

async function initCalendarTab(){
  try {
    if(!_calEvents.length) await loadCalendarEvents();
  } catch(e) {
    console.warn('[Calendar] loadCalendarEvents error:', e.message);
  }
  const n=new Date(); _calYear=n.getFullYear(); _calMonth=n.getMonth();
  renderCalendar();
  // auto-select today and show events
  const todayStr=toCalDateStr(n);
  _calSelectedDate=todayStr;
  const fab=document.getElementById('cal-add-fab');if(fab)fab.style.display='flex';
  renderCalDayEvents(todayStr);
  requestCalNotifyPermission();
  scheduleCalNotifyCheck();
  updateCalNavDot();
}

function calGoToday(){
  const n=new Date();
  _calYear=n.getFullYear();_calMonth=n.getMonth();
  renderCalendar();
  const todayStr=toCalDateStr(n);
  _calSelectedDate=todayStr;
  const s=document.querySelector('[data-date="'+todayStr+'"]');
  if(s){document.querySelectorAll('.cal-day.selected').forEach(e=>e.classList.remove('selected'));s.classList.add('selected');}
  renderCalDayEvents(todayStr);
  const fab=document.getElementById('cal-add-fab');if(fab)fab.style.display='flex';
}

function toCalDateStr(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}

function renderCalendar(){
  const label=document.getElementById('cal-month-label');const grid=document.getElementById('cal-grid');if(!label||!grid)return;
  const thM=['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
  label.textContent=thM[_calMonth]+' '+(_calYear+543);
  const today=new Date();today.setHours(0,0,0,0);const todayStr=toCalDateStr(today);
  const firstDay=new Date(_calYear,_calMonth,1).getDay();const dim=new Date(_calYear,_calMonth+1,0).getDate();const prevDim=new Date(_calYear,_calMonth,0).getDate();
  let cells='';
  for(let i=firstDay-1;i>=0;i--){const ds=toCalDateStr(new Date(_calYear,_calMonth-1,prevDim-i));cells+=buildCalCell(prevDim-i,ds,true,todayStr);}
  for(let d=1;d<=dim;d++){const ds=toCalDateStr(new Date(_calYear,_calMonth,d));cells+=buildCalCell(d,ds,false,todayStr);}
  const rem=(firstDay+dim)%7===0?0:7-(firstDay+dim)%7;for(let d=1;d<=rem;d++){const ds=toCalDateStr(new Date(_calYear,_calMonth+1,d));cells+=buildCalCell(d,ds,true,todayStr);}
  grid.innerHTML=cells;
  if(_calSelectedDate){const s=grid.querySelector('[data-date="'+_calSelectedDate+'"]');if(s)s.classList.add('selected');renderCalDayEvents(_calSelectedDate);}
}

function buildCalCell(d,ds,other,todayStr){
  const evts=_calEvents.filter(e=>e.date===ds);
  const dots=evts.slice(0,4).map(e=>'<div class="cal-dot" style="background:'+(e.color||'#2563EB')+'"></div>').join('');
  const more=evts.length>4?'<span style="font-size:9px;color:var(--text3);">+'+(evts.length-4)+'</span>':'';
  const cls='cal-day'+(ds===todayStr?' today':'')+(other?' other-month':'');
  return '<div class="'+cls+'" data-date="'+ds+'" onclick="calSelectDay(\''+ds+'\')">'+'<div class="cal-day-num">'+d+'</div>'+(evts.length?'<div class="cal-dots">'+dots+more+'</div>':'')+'</div>';
}

function calMove(dir){_calMonth+=dir;if(_calMonth<0){_calMonth=11;_calYear--;}if(_calMonth>11){_calMonth=0;_calYear++;}renderCalendar();}

function calSelectDay(ds){
  _calSelectedDate=ds;document.querySelectorAll('.cal-day.selected').forEach(el=>el.classList.remove('selected'));
  const s=document.querySelector('[data-date="'+ds+'"]');if(s)s.classList.add('selected');
  renderCalDayEvents(ds);const fab=document.getElementById('cal-add-fab');if(fab)fab.style.display='flex';
}

function renderCalDayEvents(ds){
  const label=document.getElementById('cal-day-label');const list=document.getElementById('cal-event-list');if(!label||!list)return;
  const d=new Date(ds+'T00:00:00');
  const thD=['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัสบดี','ศุกร์','เสาร์'];
  const thMo=['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
  label.textContent='📅 วัน'+thD[d.getDay()]+' '+d.getDate()+' '+thMo[d.getMonth()]+' '+(d.getFullYear()+543);
  const evts=_calEvents.filter(e=>e.date===ds).sort((a,b)=>(a.time||'99:99').localeCompare(b.time||'99:99'));
  if(!evts.length){list.innerHTML='<div style="text-align:center;color:var(--text3);font-size:13px;padding:20px">ไม่มีกิจกรรม<br><span style="font-size:11px">กด ＋ เพื่อเพิ่ม</span></div>';return;}
  list.innerHTML=evts.map(e=>'<div class="cal-event-item" onclick="openCalendarEventModal(\''+ds+'\',\''+e.id+'\')">'+'<div class="cal-event-color" style="background:'+(e.color||'#2563EB')+'"></div>'+'<div class="cal-event-info"><div class="cal-event-title">'+e.title+'</div><div class="cal-event-time">'+(e.time?'🕐 '+e.time:'📅 ทั้งวัน')+(e.notifyBefore>=0?' · 🔔':'')+'</div>'+(e.desc?'<div class="cal-event-desc">'+e.desc+'</div>':'')+'</div><div style="font-size:18px;color:var(--text3)">›</div></div>').join('');
}

function openCalendarEventModal(ds,eid){
  const modal=document.getElementById('cal-event-modal');if(!modal)return;
  const evt=eid?_calEvents.find(e=>e.id===eid):null;
  document.getElementById('cal-modal-title').textContent=evt?'✏️ แก้ไขกิจกรรม':'➕ เพิ่มกิจกรรม';
  document.getElementById('cal-evt-id').value=eid||'';document.getElementById('cal-evt-title').value=evt?evt.title:'';
  document.getElementById('cal-evt-date').value=evt?evt.date:(ds||toCalDateStr(new Date()));
  document.getElementById('cal-evt-time').value=evt?(evt.time||''):'';document.getElementById('cal-evt-desc').value=evt?(evt.desc||''):'';
  document.getElementById('cal-delete-btn').style.display=evt?'block':'none';
  const cc=evt?(evt.color||'#2563EB'):'#2563EB';document.querySelectorAll('.color-chip').forEach(c=>c.classList.toggle('active',c.dataset.color===cc));
  const cn=evt?(evt.notifyBefore??0):0;document.querySelectorAll('.notify-chip').forEach(c=>c.classList.toggle('active',parseInt(c.dataset.val)===cn));
  modal.style.display='flex';setTimeout(()=>document.getElementById('cal-evt-title').focus(),100);
}
function closeCalEventModal(){const m=document.getElementById('cal-event-modal');if(m)m.style.display='none';}
function selectCalColor(el){document.querySelectorAll('.color-chip').forEach(c=>c.classList.remove('active'));el.classList.add('active');}
function selectCalNotify(el){document.querySelectorAll('.notify-chip').forEach(c=>c.classList.remove('active'));el.classList.add('active');}

async function saveCalendarEvent(){
  const title=document.getElementById('cal-evt-title').value.trim();const date=document.getElementById('cal-evt-date').value;
  if(!title){toast('กรุณากรอกชื่อกิจกรรม','warn');return;}if(!date){toast('กรุณาเลือกวันที่','warn');return;}
  const id=document.getElementById('cal-evt-id').value||(Date.now().toString(36)+Math.random().toString(36).slice(2,5));
  const color=document.querySelector('.color-chip.active')?.dataset.color||'#2563EB';
  const notifyBefore=parseInt(document.querySelector('.notify-chip.active')?.dataset.val??'0');
  const evt={id,date,time:document.getElementById('cal-evt-time').value||null,title,desc:document.getElementById('cal-evt-desc').value.trim()||null,color,notifyBefore};
  const idx=_calEvents.findIndex(e=>e.id===id);if(idx>=0)_calEvents[idx]=evt;else _calEvents.push(evt);
  try{await saveCalendarEvents();closeCalEventModal();_calSelectedDate=date;renderCalendar();renderCalDayEvents(date);updateCalNavDot();toast('บันทึกกิจกรรมแล้ว ✅');scheduleCalNotifyCheck();}
  catch(e){toast('บันทึกไม่สำเร็จ: '+e.message,'err');}
}

async function deleteCalendarEvent(){
  const id=document.getElementById('cal-evt-id').value;if(!id)return;
  const evt=_calEvents.find(e=>e.id===id);if(!confirm('ลบกิจกรรม "'+(evt?.title||'')+'"?'))return;
  _calEvents=_calEvents.filter(e=>e.id!==id);
  try{await saveCalendarEvents();closeCalEventModal();renderCalendar();if(_calSelectedDate)renderCalDayEvents(_calSelectedDate);updateCalNavDot();toast('ลบแล้ว','warn');}
  catch(e){toast('ลบไม่สำเร็จ: '+e.message,'err');}
}

function requestCalNotifyPermission(){
  const s=document.getElementById('cal-notify-status');if(!s)return;
  if(!('Notification'in window)){s.textContent='⚠️ เบราว์เซอร์ไม่รองรับการแจ้งเตือน';return;}
  if(Notification.permission==='default'){s.textContent='🔔 แตะที่นี่เพื่อเปิดการแจ้งเตือน';s.style.cursor='pointer';s.onclick=()=>Notification.requestPermission().then(p=>{s.textContent=p==='granted'?'✅ เปิดการแจ้งเตือนแล้ว':'❌ ปฏิเสธ';s.style.cursor='';s.onclick=null;});}
  else if(Notification.permission==='granted')s.textContent='✅ การแจ้งเตือนเปิดอยู่';
  else s.textContent='❌ การแจ้งเตือนถูกปิด';
}

function scheduleCalNotifyCheck(){if(_calNotifyTimer)clearInterval(_calNotifyTimer);checkCalNotifications();_calNotifyTimer=setInterval(checkCalNotifications,60000);}

function checkCalNotifications(){
  if(Notification.permission!=='granted')return;const now=new Date();
  _calEvents.forEach(evt=>{
    if(evt.notifyBefore<0)return;
    let notifyAt;
    if(evt.time){const edt=new Date(evt.date+'T'+evt.time);notifyAt=new Date(edt.getTime()-evt.notifyBefore*60000);}
    else if(evt.notifyBefore===1440){notifyAt=new Date(new Date(evt.date+'T08:00:00').getTime()-86400000);}
    else{notifyAt=new Date(evt.date+'T08:00:00');}
    const key=evt.id+'_'+notifyAt.toISOString().slice(0,16);const diff=notifyAt-now;
    if(diff>=-120000&&diff<=0&&!_calNotifiedIds.has(key)){
      _calNotifiedIds.add(key);localStorage.setItem('cal_notified',JSON.stringify([..._calNotifiedIds].slice(-100)));
      new Notification('📅 '+evt.title,{body:evt.time?'เวลา '+evt.time+(evt.desc?' · '+evt.desc:''):(evt.desc||'วันนี้มีกิจกรรม'),tag:key});
    }
  });
}

function updateCalNavDot(){const dot=document.getElementById('cal-bnav-dot');if(!dot)return;const has=_calEvents.some(e=>e.date===toCalDateStr(new Date()));dot.style.opacity=has?'1':'0';dot.style.background=has?'var(--red)':'';}


/* ===== GRADE SHEET ===== */
var _gsRoom='',_gsChanges={},_gsST=null;

function openGradeSheet(){
  if(!document.getElementById('gs-ov')) _gsMkUI();
  var ov=document.getElementById('gs-ov');ov.style.display='flex';
  var dd=document.getElementById('gs-room-dd');
  if(dd){dd.innerHTML=DB.rooms.map(function(r){return '<option value="'+r+'">'+r+'</option>';}).join('');
    if(_gsRoom&&DB.rooms.indexOf(_gsRoom)>=0)dd.value=_gsRoom;
    else _gsRoom=dd.value||DB.rooms[0]||'';}
  var si=document.getElementById('gs-search');if(si)si.value='';
  _gsChanges={};_gsRender();
}
function _gsMkUI(){
  var ov=document.createElement('div');ov.id='gs-ov';
  ov.style.cssText='display:none;position:fixed;inset:0;z-index:9998;background:#F1F5F9;flex-direction:column;font-family:Sarabun,sans-serif;';
  var hd=document.createElement('div');
  hd.style.cssText='display:flex;align-items:center;gap:8px;padding:10px 12px;background:#fff;border-bottom:2px solid #E2E8F0;flex-shrink:0;flex-wrap:wrap;';
  var cl=document.createElement('button');cl.innerHTML='✕';
  cl.style.cssText='width:34px;height:34px;border-radius:50%;border:1.5px solid #E2E8F0;background:#F8FAFC;cursor:pointer;font-size:16px;flex-shrink:0;';
  cl.onclick=function(){ov.style.display='none';};
  var ti=document.createElement('span');ti.style.cssText='font-size:15px;font-weight:800;color:#0F172A;flex:1;';ti.textContent='📊 ตารางคะแนน';
  var dd=document.createElement('select');dd.id='gs-room-dd';
  dd.style.cssText='padding:7px 10px;border:1.5px solid #BFDBFE;border-radius:10px;font-size:13px;background:#EFF6FF;color:#1E40AF;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;';
  dd.onchange=function(){_gsRoom=this.value;_gsChanges={};_gsRender();};
  var sb=document.createElement('div');
  sb.style.cssText='display:flex;align-items:center;gap:5px;border:1.5px solid #E2E8F0;border-radius:10px;padding:5px 10px;background:#F8FAFC;';
  sb.innerHTML='<span style="color:#94A3B8;font-size:13px;">🔍</span>';
  var si=document.createElement('input');si.id='gs-search';si.placeholder='ค้นหา...';si.type='text';
  si.style.cssText='border:none;background:transparent;font-size:13px;width:100px;outline:none;font-family:Sarabun,sans-serif;';
  si.oninput=function(){_gsFilterRows(this.value);};sb.appendChild(si);
  var sn=document.createElement('div');
  sn.style.cssText='display:flex;align-items:center;gap:5px;border:1.5px solid #E2E8F0;border-radius:10px;padding:5px 10px;background:#F8FAFC;';
  sn.innerHTML='<span style="color:#94A3B8;font-size:13px;">#</span>';
  var sni=document.createElement('input');sni.id='gs-search-no';sni.placeholder='เลขที่';sni.type='text';sni.inputMode='numeric';
  sni.style.cssText='border:none;background:transparent;font-size:13px;width:56px;outline:none;font-family:Sarabun,sans-serif;';
  sni.oninput=function(){_gsFilterRows();};sn.appendChild(sni);
  var sv=document.createElement('button');sv.id='gs-sv-btn';sv.innerHTML='💾 บันทึก';
  sv.style.cssText='padding:9px 14px;background:#2563EB;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;flex-shrink:0;';
  sv.onclick=_gsSaveAll;
  var st=document.createElement('span');st.id='gs-status';st.style.cssText='font-size:11px;font-weight:600;';
  hd.appendChild(cl);hd.appendChild(ti);hd.appendChild(dd);hd.appendChild(sb);hd.appendChild(sn);hd.appendChild(st);hd.appendChild(sv);ov.appendChild(hd);
  var body=document.createElement('div');body.style.cssText='display:flex;flex:1;overflow:hidden;min-height:0;';
  var wp=document.createElement('div');wp.id='gs-wrap';
  wp.style.cssText='flex:1;overflow:auto;-webkit-overflow-scrolling:touch;';
  var tbl=document.createElement('table');tbl.id='gs-tbl';
  tbl.style.cssText='border-collapse:separate;border-spacing:0;table-layout:fixed;min-width:100%;';
  wp.appendChild(tbl);ov.appendChild(wp);document.body.appendChild(ov);
}
function _gsRender(){
  var tbl=document.getElementById('gs-tbl');if(!tbl)return;
  var room=_gsRoom;
  var hws=termHWs().filter(function(h){return !h.room||h.room===room;}).sort(function(a,b){return a.num-b.num;});
  var stus=DB.students.filter(function(s){return s.room===room;}).sort(stuCmp);
  if(!stus.length||!hws.length){tbl.innerHTML='<tr><td colspan="20" style="padding:40px;text-align:center;color:#94A3B8;font-size:14px;">ไม่พบข้อมูล</td></tr>';return;}
  var totalMax=hws.reduce(function(s,h){return s+(h.maxScore||100);},0);
  var NW=34,NW2=160,CW=78;
  var thead=document.createElement('thead');var thr=document.createElement('tr');
  var th0=document.createElement('th');th0.style.cssText='position:sticky;left:0;z-index:3;background:#DBEAFE;border-bottom:2px solid #BFDBFE;border-right:1px solid #BFDBFE;width:'+NW+'px;min-width:'+NW+'px;text-align:center;font-size:10px;color:#64748B;padding:6px 2px;';th0.textContent='#';
  var th1=document.createElement('th');th1.style.cssText='position:sticky;left:'+NW+'px;z-index:3;background:#DBEAFE;border-bottom:2px solid #BFDBFE;border-right:2px solid #BFDBFE;width:'+NW2+'px;min-width:'+NW2+'px;padding:6px 10px;font-size:12px;color:#1E40AF;text-align:left;';th1.textContent='ชื่อ-นามสกุล';
  thr.appendChild(th0);thr.appendChild(th1);
  hws.forEach(function(h){
    var th=document.createElement('th');th.style.cssText='background:#EFF6FF;border-bottom:2px solid #BFDBFE;border-right:1px solid #BFDBFE;width:'+CW+'px;min-width:'+CW+'px;padding:0;';
    th.innerHTML='<div style="display:flex;flex-direction:column;align-items:center;padding:5px 3px;gap:2px;"><div style="font-size:11px;font-weight:800;color:#1E40AF;">งาน '+h.num+'</div><div style="font-size:10px;font-weight:700;color:#7C3AED;background:#EDE9FE;border-radius:6px;padding:1px 6px;">เต็ม '+(h.maxScore||100)+'</div><div title="'+String(h.title||'').replace(/"/g,'&quot;')+'" style="font-size:10px;line-height:1.25;color:#475569;max-width:72px;white-space:normal;word-break:break-word;text-align:center;">'+h.title+'</div><div style="display:flex;gap:3px;align-items:center;"><input id="gsfi_'+h.num+'" type="number" min="0" max="'+(h.maxScore||100)+'" placeholder="'+(h.maxScore||100)+'" style="width:38px;height:22px;min-height:0;padding:0;border:1.5px solid #BFDBFE;border-radius:5px;text-align:center;font-size:11px;font-family:Sarabun,sans-serif;"><button onclick="_gsColFill('+h.num+','+(h.maxScore||100)+')" style="padding:2px 5px;background:#2563EB;color:#fff;border:none;border-radius:5px;font-size:9px;cursor:pointer;font-family:Sarabun,sans-serif;font-weight:700;">ทั้งหมด</button></div><button onclick="_gsOpenCalc('+h.num+',\''+(h.room||room)+'\','+(h.term||1)+')" title="คิดคะแนนจากคะแนนดิบ" style="padding:2px 6px;background:#F5F3FF;color:#6D28D9;border:1.5px solid #DDD6FE;border-radius:6px;font-size:9px;cursor:pointer;font-family:Sarabun,sans-serif;font-weight:700;">🧮 คิดคะแนน</button></div>';
    thr.appendChild(th);
  });
  var tht=document.createElement('th');tht.style.cssText='background:#FAF5FF;border-bottom:2px solid #DDD6FE;width:72px;min-width:72px;text-align:center;font-size:11px;color:#7C3AED;font-weight:700;padding:6px 4px;';tht.innerHTML='รวม<br><span style="font-weight:400;font-size:10px;">/'+totalMax+'</span>';
  var thg=document.createElement('th');thg.style.cssText='background:#FAF5FF;border-bottom:2px solid #DDD6FE;width:56px;min-width:56px;text-align:center;font-size:11px;color:#7C3AED;font-weight:700;padding:6px 4px;';thg.textContent='เกรด';
  thr.appendChild(tht);thr.appendChild(thg);thead.appendChild(thr);
  var tbody=document.createElement('tbody');
  var stMap={'withdrawn':'⛔','transferred':'🔄','leave':'💤'};
  stus.forEach(function(s,i){
    var tr=document.createElement('tr');tr.dataset.sid=s.id;
    var isIn=s.status&&s.status!=='active';
    var tdN=document.createElement('td');tdN.style.cssText='position:sticky;left:0;z-index:2;background:#F8FAFC;border-bottom:1px solid #E2E8F0;border-right:1px solid #E2E8F0;width:'+NW+'px;min-width:'+NW+'px;text-align:center;font-size:11px;color:#94A3B8;padding:6px 2px;vertical-align:middle;';tdN.textContent=stuNo(s);
    var tdNm=document.createElement('td');tdNm.style.cssText='position:sticky;left:'+NW+'px;z-index:2;background:'+(isIn?'#FAFAFA':'#fff')+';border-bottom:1px solid #E2E8F0;border-right:2px solid #BFDBFE;width:'+NW2+'px;min-width:'+NW2+'px;padding:4px 8px;vertical-align:middle;'+(isIn?'opacity:.6;':'');
    var stBtn=document.createElement('button');stBtn.innerHTML='⋮';stBtn.title='สถานะ';stBtn.style.cssText='border:none;background:none;cursor:pointer;font-size:13px;color:#94A3B8;float:right;padding:0 2px;';var _sid=s.id;stBtn.onclick=function(){openStatusMenu(_sid);};
    var nm=document.createElement('div');nm.style.cssText='font-size:12px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:'+(isIn?'#94A3B8':'#0F172A')+';'+(isIn?'text-decoration:line-through;':'');nm.textContent=s.name;
    var id2=document.createElement('div');id2.style.cssText='font-size:10px;color:#94A3B8;';id2.textContent=s.id+(isIn?' '+(stMap[s.status]||''):'');
    tdNm.appendChild(stBtn);tdNm.appendChild(nm);tdNm.appendChild(id2);tr.appendChild(tdN);tr.appendChild(tdNm);
    var rowTotal=0;
    hws.forEach(function(h){
      var key=subKey(s.id,h.num,h.room,h.term||1);
      var sub=DB.submissions[key]||DB.submissions[subKey(s.id,h.num,room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];
      var chg=_gsChanges[key];
      var stored=sub?(sub.score!==null&&sub.score!==undefined?Number(sub.score):(h.maxScore||100)):null;
      var cur=chg!==undefined?chg:stored;
      if(cur!==null)rowTotal+=Number(cur);
      var td=document.createElement('td');td.style.cssText='border-bottom:1px solid #E2E8F0;border-right:1px solid #E2E8F0;width:'+CW+'px;min-width:'+CW+'px;padding:1px;text-align:center;vertical-align:middle;background:'+(cur!==null?'#F0FDF4':'#fff')+';';
      var inp=document.createElement('input');inp.type='number';inp.min='0';inp.max=String(h.maxScore||100);inp.value=cur!==null?String(cur):'';inp.placeholder='-';
      inp.style.cssText='width:100%;height:42px;border:none;text-align:center;font-size:14px;font-weight:700;background:transparent;outline:none;font-family:Sarabun,sans-serif;color:'+(cur!==null?(Number(cur)>=(h.maxScore||100)*0.5?'#16A34A':'#F59E0B'):'#CBD5E1')+';';
      inp.inputMode='decimal';inp.dataset.sid=s.id;inp.dataset.hwnum=h.num;inp.dataset.room=h.room||room;inp.dataset.max=h.maxScore||100;inp.dataset.htitle=h.title;inp.dataset.term=h.term||1;inp.setAttribute('enterkeyhint','next');inp.className='gs-score-inp';if(cur!==null&&Number(cur)>(h.maxScore||100)){inp.style.color='#DC2626';td.style.background='#FEE2E2';inp.title='เกินคะแนนเต็ม — แก้ให้ไม่เกิน '+(h.maxScore||100);}
      inp.oninput=function(){var k=subKey(this.dataset.sid,this.dataset.hwnum,this.dataset.room,parseInt(this.dataset.term)||1);var v=this.value===''?null:parseFloat(this.value);var _mx=parseInt(this.dataset.max);if(v!==null&&!isNaN(v)){if(v<0)v=0;if(v>_mx){v=_mx;this.value=String(v);toast('คะแนนเกินคะแนนเต็ม ('+_mx+') ปรับเป็น '+_mx+' ให้แล้ว','warn');}}if(v!==null&&isNaN(v))v=null;_gsChanges[k]={sid:this.dataset.sid,hwNum:parseInt(this.dataset.hwnum),hwTitle:this.dataset.htitle,room:this.dataset.room,score:v,maxScore:parseInt(this.dataset.max),term:parseInt(this.dataset.term)||1};var max=parseInt(this.dataset.max);this.style.color=v!==null?(v>=max*0.5?'#16A34A':'#F59E0B'):'#CBD5E1';this.parentElement.style.background=v!==null?'#F0FDF4':'#fff';_gsUpdateTot(this.dataset.sid);_gsDirty();};
      inp.onfocus=function(){this.style.color='#0F172A';this.parentElement.style.boxShadow='inset 0 0 0 2px #2563EB';};
      inp.onblur=function(){var v=this.value===''?null:parseFloat(this.value);var max=parseInt(this.dataset.max);this.style.color=v!==null?(v>=max*0.5?'#16A34A':'#F59E0B'):'#CBD5E1';this.parentElement.style.boxShadow='';};
      inp.onkeydown=function(e){if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();var all=[].slice.call(document.querySelectorAll('#gs-tbl .gs-score-inp'));var idx=all.indexOf(this);if(idx>=0&&idx<all.length-1)all[idx+1].focus();}};
      td.appendChild(inp);tr.appendChild(td);
    });
    var tdt=document.createElement('td');tdt.id='gstot_'+s.id;tdt.style.cssText='border-bottom:1px solid #DDD6FE;width:72px;min-width:72px;text-align:center;font-weight:700;font-size:13px;color:#7C3AED;background:#FAF5FF;vertical-align:middle;padding:4px;';rowTotal=_gsRoundTot(rowTotal);tdt.textContent=rowTotal+'/'+totalMax;
    var _gp=totalMax>0?Math.round(rowTotal/totalMax*100):0;
    var _gv=totalMax>=100?calcGrade(_gp):'—';var _gC=totalMax>=100?gradeColor(calcGrade(_gp)):'#94A3B8';var _gB=totalMax>=100?gradeBg(calcGrade(_gp)):'#F1F5F9';
    var _tg=document.createElement('td');_tg.id='gsgrade_'+s.id;
    _tg.style.cssText='border-bottom:1px solid #DDD6FE;width:56px;min-width:56px;text-align:center;font-weight:800;font-size:14px;color:'+_gC+';background:'+_gB+';vertical-align:middle;padding:4px;';
    _tg.textContent=_gv;tr.appendChild(tdt);tr.appendChild(_tg);tbody.appendChild(tr);
  });
  tbl.innerHTML='';tbl.appendChild(thead);tbl.appendChild(tbody);
  var q=document.getElementById('gs-search');_gsFilterRows(q?q.value:'');
}

function _gsFilterRows(q){
  var si=document.getElementById('gs-search');var ni=document.getElementById('gs-search-no');
  var kw=((q!==undefined?q:(si?si.value:''))||'').toLowerCase().trim();
  var nos=((ni?ni.value:'')||'').split(/[\s,]+/).filter(Boolean);
  [].slice.call(document.querySelectorAll('#gs-tbl tbody tr')).forEach(function(tr){
    var numTxt=(tr.firstChild&&tr.firstChild.textContent||'').trim();
    var okName=!kw||(tr.textContent||'').toLowerCase().includes(kw);
    var okNo=!nos.length||nos.indexOf(numTxt)>=0;
    tr.style.display=(okName&&okNo)?'':'none';
  });
}
// ปัดคะแนนรวมของทุกช่อง: เศษ 0.5 ขึ้นไปปัดขึ้น (กัน error ทศนิยม เช่น 31.499999999)
function _gsRoundTot(x){return Math.floor(Number(x)+0.5+1e-9);}
function _gsUpdateTot(sid){
  var room=_gsRoom;var hws=termHWs().filter(function(h){return !h.room||h.room===room;});
  var totalMax=hws.reduce(function(s,h){return s+(h.maxScore||100);},0);var total=0;
  hws.forEach(function(h){
    var inp=document.querySelector('#gs-tbl input[data-sid="'+sid+'"][data-hwnum="'+h.num+'"]');
    if(inp&&inp.value!=='')total+=parseFloat(inp.value)||0;
  });
  total=_gsRoundTot(total);var el=document.getElementById('gstot_'+sid);if(el)el.textContent=total+'/'+totalMax;
  var eg=document.getElementById('gsgrade_'+sid);
  if(eg){if(totalMax>=100){var _p=totalMax>0?Math.round(total/totalMax*100):0;var _gv=calcGrade(_p);eg.textContent=_gv;eg.style.color=gradeColor(_gv);eg.style.background=gradeBg(_gv);}else{eg.textContent='—';eg.style.color='#94A3B8';eg.style.background='#F1F5F9';}}
}
function _gsColFill(hwNum,defMax){
  var fi=document.getElementById('gsfi_'+hwNum);var v=fi&&fi.value!==''?parseFloat(fi.value):defMax;
  document.querySelectorAll('#gs-tbl input[data-hwnum="'+hwNum+'"]').forEach(function(inp){
    var tr=inp.closest('tr');if(tr&&tr.style.display==='none')return;
    inp.value=String(v);var max=parseInt(inp.dataset.max)||100;
    inp.style.color=v>=max*0.5?'#16A34A':'#F59E0B';inp.parentElement.style.background='#F0FDF4';
    var k=subKey(inp.dataset.sid,inp.dataset.hwnum,inp.dataset.room,parseInt(inp.dataset.term)||1);
    _gsChanges[k]={sid:inp.dataset.sid,hwNum:parseInt(inp.dataset.hwnum),hwTitle:inp.dataset.htitle,room:inp.dataset.room,score:v,maxScore:max,term:parseInt(inp.dataset.term)||1};
    _gsUpdateTot(inp.dataset.sid);
  });_gsDirty();
}
function _gsDirty(){clearTimeout(_gsST);var st=document.getElementById('gs-status');if(st){st.textContent='● ยังไม่บันทึก';st.style.color='#F59E0B';}_gsST=setTimeout(_gsSaveAll,3000);}
async function _gsSaveAll(){
  clearTimeout(_gsST);var _all=Object.values(_gsChanges);
  var items=_all.filter(function(c){return c.score!==null&&!isNaN(c.score)&&c.score>=0;}).map(function(c){c.score=Math.min(c.score,c.maxScore||100);return c;});
  var dels=_all.filter(function(c){return c.score===null||isNaN(c.score);}).filter(function(c){return DB.submissions[subKey(c.sid,c.hwNum,c.room,c.term||1)];});
  if(!items.length&&!dels.length){var st=document.getElementById('gs-status');if(st)st.textContent='';_gsChanges={};return;}
  var sv=document.getElementById('gs-sv-btn');if(sv)sv.disabled=true;
  var st=document.getElementById('gs-status');if(st){st.textContent='กำลังบันทึก...';st.style.color='#64748B';}
  var ok=0,fail=0;
  for(var i=0;i<items.length;i++){var c=items[i];try{await sbRecordSubmission({sid:c.sid,hwNum:c.hwNum,hwTitle:c.hwTitle,room:c.room,score:c.score,maxScore:c.maxScore,term:c.term||1,noReload:true});ok++;}catch(e){fail++;}}
  for(var j=0;j<dels.length;j++){var d=dels[j];try{await sbDeleteSubmission(Object.assign({},d,{noReload:true}));ok++;}catch(e){fail++;}}
  try{await reloadSubmissions();}catch(e){}
  _gsChanges={};if(sv)sv.disabled=false;
  if(!fail){if(st){st.textContent='✅ บันทึก '+ok+' รายการ';st.style.color='#22C55E';setTimeout(function(){if(st)st.textContent='';},3000);}renderDashboard();}
  else{if(st){st.textContent='⚠️ สำเร็จ '+ok+' ล้มเหลว '+fail;st.style.color='#EF4444';}}
}

// ===== เครื่องคิดคะแนนงาน: กรอกคะแนนดิบหลายส่วน → รวมเป็นคะแนนงาน (ปัดเป็นจำนวนเต็ม) → ลงตารางคะแนน =====
var _calcCtx=null; // {num,room,term,hw,parts,raws}
function _calcKey(room,term,num){return room+'|'+term+'|'+num;}
function _gsOpenCalc(num,room,term){
  var hw=DB.homeworks.find(function(h){return h.num===num&&(h.room||'')===(room||'')&&(h.term||1)===term;});
  if(!hw){toast('ไม่พบงานนี้','warn');return;}
  if(!DB.calcCfg)DB.calcCfg={};
  var saved=DB.calcCfg[_calcKey(room,term,num)];
  var mx=hw.maxScore||100;
  var parts=saved&&saved.parts&&saved.parts.length?JSON.parse(JSON.stringify(saved.parts)):[{name:'ส่วนที่ 1',raw:15,weight:Math.ceil(mx/2)},{name:'ส่วนที่ 2',raw:15,weight:Math.floor(mx/2)}];
  var raws=saved&&saved.raws?JSON.parse(JSON.stringify(saved.raws)):{};
  _calcCtx={num:num,room:room,term:term,hw:hw,parts:parts,raws:raws,pub:!!(DB.calcPub&&DB.calcPub[_calcKey(room,term,num)])};
  var ov=document.getElementById('calc-ov');if(ov)ov.remove();
  ov=document.createElement('div');ov.id='calc-ov';
  ov.style.cssText='position:fixed;inset:0;z-index:99990;background:#F1F5F9;display:flex;flex-direction:column;font-family:Sarabun,sans-serif;';
  document.body.appendChild(ov);
  _calcRender();
}
function _calcTot(sid){
  var c=_calcCtx,any=false,sum=0;
  c.parts.forEach(function(pt,i){
    var v=(c.raws[sid]||[])[i];
    if(v!==null&&v!==undefined&&v!==''){any=true;var r=Number(pt.raw)||0;if(r>0)sum+=Math.min(Number(v),r)/r*(Number(pt.weight)||0);}
  });
  if(!any)return null;
  return Math.min(Math.round(sum+1e-9),c.hw.maxScore||100);
}
function _calcRender(){
  var c=_calcCtx,ov=document.getElementById('calc-ov');if(!c||!ov)return;
  var mx=c.hw.maxScore||100;
  var wsum=c.parts.reduce(function(a,p){return a+(Number(p.weight)||0);},0);
  var stus=DB.students.filter(function(s){return s.room===c.room&&(!s.status||s.status==='active');}).sort(stuCmp);
  var tl=c.term===1?'☀️ เทอม 1':'🍂 เทอม 2';
  var h='<div style="display:flex;align-items:center;gap:8px;padding:10px 12px;background:#fff;border-bottom:2px solid #E2E8F0;flex-wrap:wrap;">'
    +'<button onclick="_calcClose()" style="width:34px;height:34px;border-radius:50%;border:1.5px solid #E2E8F0;background:#F8FAFC;cursor:pointer;font-size:16px;">✕</button>'
    +'<div style="flex:1;min-width:160px;"><div style="font-size:15px;font-weight:800;color:#0F172A;">🧮 คิดคะแนน · งานครั้งที่ '+c.num+' '+escapeHtml(c.hw.title||'')+'</div><div style="font-size:11px;color:#64748B;">'+escapeHtml(c.room)+' · '+tl+' · คะแนนเต็ม '+mx+'</div></div>'
    +'<div style="display:flex;align-items:center;gap:5px;border:1.5px solid #E2E8F0;border-radius:10px;padding:5px 10px;background:#F8FAFC;"><span style="color:#94A3B8;font-size:13px;">🔍</span><input id="calc-search" value="'+escapeHtml(c.q||'')+'" oninput="_calcCtx.q=this.value;_calcFilter()" placeholder="ค้นหาชื่อ..." style="border:none;background:transparent;font-size:13px;width:100px;outline:none;font-family:Sarabun,sans-serif;"></div>'
    +'<div style="display:flex;align-items:center;gap:5px;border:1.5px solid #E2E8F0;border-radius:10px;padding:5px 10px;background:#F8FAFC;"><span style="color:#94A3B8;font-size:13px;">#</span><input id="calc-search-no" value="'+escapeHtml(c.qn||'')+'" oninput="_calcCtx.qn=this.value;_calcFilter()" placeholder="เลขที่" inputmode="numeric" style="border:none;background:transparent;font-size:13px;width:56px;outline:none;font-family:Sarabun,sans-serif;"></div>'
    +'<span id="calc-status" style="font-size:11px;font-weight:600;"></span>'
    +'<button onclick="_calcSaveToGrid()" style="padding:9px 14px;background:#16A34A;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">💾 บันทึกลงตารางคะแนน</button></div>';
  h+='<div style="padding:10px 12px;background:#FAF5FF;border-bottom:1.5px solid #E9D5FF;">'
    +'<div style="font-size:12px;font-weight:700;color:#6D28D9;margin-bottom:6px;">ส่วนของคะแนน <span style="font-weight:600;color:'+(wsum===mx?'#15803D':'#B91C1C')+';">· น้ำหนักรวม '+wsum+'/'+mx+(wsum===mx?' ✅':' ⚠️ ควรเท่ากับคะแนนเต็ม')+'</span></div>';
  c.parts.forEach(function(pt,i){
    h+='<div style="display:flex;gap:6px;align-items:center;margin-bottom:5px;flex-wrap:wrap;">'
      +'<input value="'+escapeHtml(pt.name||'')+'" oninput="_calcPartEdit('+i+',\'name\',this.value)" placeholder="ชื่อส่วน" style="flex:1;min-width:110px;padding:6px 8px;border:1.5px solid #DDD6FE;border-radius:8px;font-size:13px;font-family:Sarabun,sans-serif;">'
      +'<label style="font-size:11px;color:#64748B;">ดิบเต็ม <input type="number" min="1" value="'+pt.raw+'" onchange="_calcPartEdit('+i+',\'raw\',this.value)" style="width:56px;padding:6px;border:1.5px solid #DDD6FE;border-radius:8px;text-align:center;font-size:13px;"></label>'
      +'<label style="font-size:11px;color:#64748B;">ได้ <input type="number" min="0" step="any" value="'+pt.weight+'" onchange="_calcPartEdit('+i+',\'weight\',this.value)" style="width:56px;padding:6px;border:1.5px solid #DDD6FE;border-radius:8px;text-align:center;font-size:13px;"> คะแนน</label>'
      +(c.parts.length>1?'<button onclick="_calcDelPart('+i+')" style="border:none;background:#FEE2E2;color:#B91C1C;border-radius:8px;padding:6px 9px;cursor:pointer;">🗑️</button>':'')+'</div>';
  });
  h+='<button onclick="_calcAddPart()" style="padding:5px 11px;border:1.5px dashed #A78BFA;background:#fff;color:#6D28D9;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">＋ เพิ่มส่วน</button>'
    +'<div style="font-size:11px;color:#94A3B8;margin-top:6px;">คำนวณ: คะแนนดิบ ÷ ดิบเต็ม × คะแนนของส่วน → รวมทุกส่วน → ปัดเป็นจำนวนเต็ม · ช่องที่ไม่กรอกจะไม่ถูกบันทึกทับ</div>'
    +'<label style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px;padding:8px 12px;background:#fff;border:1.5px solid #DDD6FE;border-radius:12px;font-size:13px;font-weight:700;color:#6D28D9;cursor:pointer;"><span>👁️ แสดงคะแนนแต่ละส่วนให้นักเรียนเห็น</span><input type="checkbox" class="ios-sw" id="calc-pub" '+(c.pub?'checked ':'')+'onchange="_calcCtx.pub=this.checked"></label>'
    +'<div style="font-size:11px;color:#94A3B8;margin-top:4px;">เมื่อกด "บันทึกลงตาราง" นักเรียนจะเห็นคะแนนแต่ละส่วนของงานนี้ (ปิดสวิตช์แล้วบันทึกอีกครั้งเพื่อซ่อน)</div></div>';
  h+='<div style="flex:1;overflow:auto;"><table style="border-collapse:separate;border-spacing:0;width:100%;min-width:'+(260+c.parts.length*90)+'px;">'
    +'<thead><tr><th style="position:sticky;top:0;background:#DBEAFE;padding:6px;width:36px;font-size:11px;">ที่</th><th style="position:sticky;top:0;background:#DBEAFE;padding:6px 10px;text-align:left;font-size:12px;">ชื่อ-นามสกุล</th>'
    +c.parts.map(function(pt){return '<th style="position:sticky;top:0;background:#EFF6FF;padding:6px;font-size:11px;">'+escapeHtml(pt.name||'')+'<div style="font-weight:400;color:#64748B;">/'+pt.raw+'</div></th>';}).join('')
    +'<th style="position:sticky;top:0;background:#F0FDF4;padding:6px;font-size:12px;color:#15803D;width:72px;">คะแนนงาน<div style="font-weight:400;">/'+mx+'</div></th></tr></thead><tbody>';
  stus.forEach(function(s){
    var t=_calcTot(s.id);
    h+='<tr class="calc-row" data-no="'+stuNo(s)+'" data-name="'+escapeHtml(s.name).toLowerCase()+'"><td style="border-bottom:1px solid #E2E8F0;text-align:center;font-size:11px;color:#94A3B8;">'+stuNo(s)+'</td>'
      +'<td style="border-bottom:1px solid #E2E8F0;padding:4px 10px;font-size:12px;font-weight:700;">'+escapeHtml(s.name)+'</td>'
      +c.parts.map(function(pt,i){var v=(c.raws[s.id]||[])[i];return '<td style="border-bottom:1px solid #E2E8F0;padding:1px;"><input class="calc-inp" data-sid="'+s.id+'" data-i="'+i+'" type="number" min="0" step="any" inputmode="decimal" value="'+(v===null||v===undefined?'':v)+'" oninput="_calcRaw(this)" style="display:block;width:100%;max-width:110px;margin:4px auto;height:38px;min-height:0;border:1.5px solid #CBD5E1;border-radius:8px;text-align:center;font-size:14px;font-weight:700;font-family:Sarabun,sans-serif;background:#fff;padding:0 6px;"></td>';}).join('')
      +'<td id="calc-t-'+s.id+'" style="border-bottom:1px solid #E2E8F0;text-align:center;font-weight:800;font-size:15px;color:#15803D;background:#F0FDF4;">'+(t===null?'-':t)+'</td></tr>';
  });
  h+='</tbody></table></div>';
  ov.innerHTML=h;
  _calcFilter();
  ov.querySelectorAll('.calc-inp').forEach(function(inp){inp.onkeydown=function(e){if(e.key==='Enter'){e.preventDefault();var all=[].slice.call(document.querySelectorAll('#calc-ov .calc-inp'));var i=all.indexOf(this);if(i>=0&&i<all.length-1)all[i+1].focus();}};});
}
function _calcFilter(){
  var c=_calcCtx;if(!c)return;
  var kw=(c.q||'').toLowerCase().trim();
  var nos=(c.qn||'').split(/[\s,]+/).filter(Boolean);
  [].slice.call(document.querySelectorAll('#calc-ov .calc-row')).forEach(function(tr){
    var okN=!kw||(tr.dataset.name||'').indexOf(kw)>=0;
    var okNo=!nos.length||nos.indexOf(tr.dataset.no)>=0;
    tr.style.display=(okN&&okNo)?'':'none';
  });
}
function _calcRaw(inp){
  var c=_calcCtx,sid=inp.dataset.sid,i=parseInt(inp.dataset.i),pt=c.parts[i];
  var v=inp.value===''?null:parseFloat(inp.value);
  if(v!==null&&!isNaN(v)){if(v<0)v=0;var r=Number(pt.raw)||0;if(r&&v>r){v=r;inp.value=String(r);toast('เกินคะแนนดิบเต็ม ('+r+') ปรับให้แล้ว','warn');}}
  if(v!==null&&isNaN(v))v=null;
  if(!c.raws[sid])c.raws[sid]=[];
  c.raws[sid][i]=v;
  var el=document.getElementById('calc-t-'+sid);if(el){var t=_calcTot(sid);el.textContent=t===null?'-':t;}
}
function _calcPartEdit(i,f,v){
  var pt=_calcCtx.parts[i];
  if(f==='name')pt.name=v;else pt[f]=Math.max(0,parseFloat(v)||0);
  if(f!=='name')_calcRender();
}
function _calcAddPart(){_calcCtx.parts.push({name:'ส่วนที่ '+(_calcCtx.parts.length+1),raw:10,weight:0});_calcRender();}
function _calcDelPart(i){
  var c=_calcCtx;c.parts.splice(i,1);
  Object.keys(c.raws).forEach(function(sid){if(c.raws[sid])c.raws[sid].splice(i,1);});
  _calcRender();
}
function _calcClose(){var ov=document.getElementById('calc-ov');if(ov)ov.remove();_calcCtx=null;}
async function _calcSaveToGrid(){
  var c=_calcCtx;if(!c)return;
  var mx=c.hw.maxScore||100;
  var wsum=c.parts.reduce(function(a,p){return a+(Number(p.weight)||0);},0);
  if(wsum!==mx&&!confirm('น้ำหนักรวมของแต่ละส่วนคือ '+wsum+' แต่คะแนนเต็มของงานคือ '+mx+'\nบันทึกต่อหรือไม่? (คะแนนที่เกินเต็มจะถูกตัดเป็น '+mx+')'))return;
  var st=document.getElementById('calc-status');if(st){st.textContent='กำลังบันทึก...';st.style.color='#64748B';}
  var stus=DB.students.filter(function(s){return s.room===c.room&&(!s.status||s.status==='active');});
  var _over=stus.filter(function(s){var t=_calcTot(s.id);if(t===null)return false;var ex=DB.submissions[subKey(s.id,c.num,c.room,c.term)];return ex&&Number(ex.score)!==t;}).length;
  if(_over&&!confirm('มีนักเรียน '+_over+' คน ที่มีคะแนนงานนี้อยู่แล้วและค่าใหม่ต่างจากเดิม\nการบันทึกจะเขียนทับคะแนนเดิม ต้องการดำเนินการต่อหรือไม่?')){if(st){st.textContent='ยกเลิกแล้ว';st.style.color='#64748B';}return;}
  var ok=0,fail=0;
  try{
    // เก็บคะแนนดิบไว้แก้ภายหลัง
    DB.calcCfg=DB.calcCfg||{};
    DB.calcCfg[_calcKey(c.room,c.term,c.num)]={parts:c.parts,raws:c.raws};
    await sbSaveSettings('hw_calc',DB.calcCfg);
  }catch(e){toast('เก็บคะแนนดิบไม่สำเร็จ: '+e.message,'err');}
  try{
    // คะแนนรายส่วนสำหรับนักเรียน (เก็บเฉพาะงานที่ครูเปิดสวิตช์)
    DB.calcPub=DB.calcPub||{};
    var _pk=_calcKey(c.room,c.term,c.num);
    if(c.pub){
      var _ps={};
      stus.forEach(function(s){var rw=c.raws[s.id];if(!rw)return;var arr=c.parts.map(function(pt,i){var v=rw[i];if(v===null||v===undefined||v==='')return null;var r=Number(pt.raw)||0;return r>0?Math.round(Math.min(Number(v),r)/r*(Number(pt.weight)||0)*100)/100:null;});if(arr.some(function(x){return x!==null;}))_ps[s.id]=arr;});
      DB.calcPub[_pk]={p:c.parts.map(function(pt){return {n:pt.name||'',w:Number(pt.weight)||0};}),s:_ps};
    }else delete DB.calcPub[_pk];
    await sbSaveSettings('online_links_pub',DB.calcPub);
  }catch(e){toast('เก็บคะแนนรายส่วนให้นักเรียนไม่สำเร็จ: '+(e&&e.message||e),'err');}
  for(var i=0;i<stus.length;i++){
    var s=stus[i],t=_calcTot(s.id);if(t===null)continue;
    try{await sbRecordSubmission({sid:s.id,hwNum:c.num,hwTitle:c.hw.title,room:c.room,score:t,maxScore:mx,term:c.term,noReload:true});ok++;}catch(e){fail++;}
  }
  try{await reloadSubmissions();}catch(e){}
  if(st){st.textContent=fail?('⚠️ สำเร็จ '+ok+' ล้มเหลว '+fail):('✅ บันทึก '+ok+' คน');st.style.color=fail?'#EF4444':'#22C55E';}
  try{renderDashboard();_gsRefreshIfOpen();}catch(e){}
  if(!fail&&ok){toast('✅ ลงคะแนนงานครั้งที่ '+c.num+' แล้ว '+ok+' คน');setTimeout(_calcClose,600);}
}
function _gsRefreshIfOpen(){var ov=document.getElementById('gs-ov');if(ov&&ov.style.display!=='none'){_gsChanges={};_gsRender();}}



/* ===== ใครยังไม่ส่งงาน ===== */
var _umRoom='',_umHw='all';
function openMissingList(){
  var ov=document.getElementById('um-ov');
  if(!ov){
    ov=document.createElement('div');ov.id='um-ov';
    ov.style.cssText='position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.55);display:flex;align-items:flex-end;justify-content:center;';
    ov.onclick=function(e){if(e.target===ov)ov.style.display='none';};
    ov.innerHTML='<div style="background:#fff;width:100%;max-width:560px;max-height:92vh;border-radius:20px 20px 0 0;display:flex;flex-direction:column;overflow:hidden;">'
     +'<div style="padding:14px 16px;border-bottom:1px solid #E2E8F0;display:flex;align-items:center;gap:8px;"><div style="flex:1;font-size:16px;font-weight:800;" id="um-title">📋 ใครยังไม่ส่งงาน</div><button onclick="document.getElementById(\'um-ov\').style.display=\'none\'" style="border:none;background:#F1F5F9;border-radius:50%;width:34px;height:34px;font-size:16px;cursor:pointer;">✕</button></div>'
     +'<div style="padding:10px 16px;display:flex;gap:8px;"><select id="um-room" onchange="_umRoom=this.value;_umHw=\'all\';_umRender()" style="flex:1;min-height:0;height:40px;padding:0 8px;"></select><select id="um-hw" onchange="_umHw=this.value;_umRender()" style="flex:1.4;min-height:0;height:40px;padding:0 8px;"></select></div>'
     +'<div id="um-sum" style="padding:0 16px 6px;font-size:13px;color:#64748B;"></div>'
     +'<div id="um-list" style="flex:1;overflow-y:auto;padding:0 16px 8px;"></div>'
     +'<div style="padding:10px 16px;border-top:1px solid #E2E8F0;display:flex;gap:8px;"><button onclick="_umCopy()" style="flex:1;padding:12px;border-radius:12px;border:1.5px solid #CBD5E1;background:#fff;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">📋 คัดลอกรายชื่อ</button><button onclick="_umPrint()" style="flex:1;padding:12px;border-radius:12px;border:none;background:linear-gradient(135deg,#F59E0B,#D97706);color:#fff;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">🖨️ พิมพ์ใบแจ้ง</button></div></div>';
    document.body.appendChild(ov);
  }
  ov.style.display='flex';
  var rooms=(DB.rooms&&DB.rooms.length?DB.rooms:[...new Set(DB.students.map(function(s){return s.room;}))]).filter(Boolean);
  rooms=rooms.slice().sort(function(a,b){return String(a).localeCompare(String(b),'th',{numeric:true});});
  if(!_umRoom||rooms.indexOf(_umRoom)<0)_umRoom=rooms[0]||'';
  var rs=document.getElementById('um-room');
  rs.innerHTML=rooms.map(function(r){return '<option value="'+escapeHtml(r)+'">'+escapeHtml(r)+'</option>';}).join('');
  rs.value=_umRoom;
  _umRender();
}
function _umData(){
  var hws=termHWs().filter(function(h){return h.room===_umRoom;}).sort(function(a,b){return a.num-b.num;});
  var sel=document.getElementById('um-hw');
  if(sel){var cur=_umHw;sel.innerHTML='<option value="all">ทุกชิ้นงาน (ที่ค้างอยู่)</option>'+hws.map(function(h){return '<option value="'+h.num+'">ครั้งที่ '+h.num+' · '+escapeHtml(h.title||'')+'</option>';}).join('');sel.value=cur;if(sel.value!==cur){_umHw='all';sel.value='all';}}
  var target=_umHw==='all'?hws:hws.filter(function(h){return String(h.num)===String(_umHw);});
  var stus=DB.students.filter(function(s){return s.room===_umRoom&&(!s.status||s.status==='active');}).sort(function(a,b){return (Number(stuNo(a))||0)-(Number(stuNo(b))||0);});
  var rows=[];
  stus.forEach(function(s){
    var miss=target.filter(function(h){return !DB.submissions[subKey(s.id,h.num,h.room,h.term||1)];});
    if(miss.length)rows.push({s:s,miss:miss});
  });
  return {rows:rows,target:target,total:stus.length};
}
function _umRender(){
  var d=_umData();
  var t=document.getElementById('um-title');if(t)t.textContent='📋 ใครยังไม่ส่งงาน · เทอม '+(DB.currentTerm||1);
  document.getElementById('um-sum').textContent=d.target.length?('ค้างส่ง '+d.rows.length+' จาก '+d.total+' คน'):'ห้องนี้ยังไม่มีชิ้นงานในเทอมนี้';
  document.getElementById('um-list').innerHTML=d.rows.length?d.rows.map(function(r){
    return '<div style="padding:8px 0;border-bottom:1px solid #F1F5F9;"><div style="font-weight:700;font-size:14px;">'+escapeHtml(String(stuNo(r.s)||''))+'. '+escapeHtml(r.s.name)+'</div><div style="font-size:12px;color:#DC2626;">ค้าง: '+r.miss.map(function(h){return 'ครั้งที่ '+h.num;}).join(', ')+'</div></div>';
  }).join(''):(d.target.length?'<div style="text-align:center;padding:30px;color:#16A34A;font-weight:700;">🎉 ส่งครบทุกคนแล้ว</div>':'');
}
function _umText(){
  var d=_umData();
  var hwTxt=d.target.map(function(h){return 'ครั้งที่ '+h.num+' '+(h.title||'');}).join(' / ');
  return 'รายชื่อนักเรียนค้างส่งงาน ห้อง '+_umRoom+' (เทอม '+(DB.currentTerm||1)+')\n'+hwTxt+'\n'+d.rows.map(function(r){return (stuNo(r.s)||'')+'. '+r.s.name+' — ค้าง '+r.miss.map(function(h){return 'ครั้งที่ '+h.num;}).join(', ');}).join('\n');
}
function _umCopy(){
  var tx=_umText();
  if(navigator.clipboard)navigator.clipboard.writeText(tx).then(function(){toast('คัดลอกรายชื่อแล้ว ✅');},function(){toast('คัดลอกไม่สำเร็จ','err');});
  else toast('เบราว์เซอร์ไม่รองรับการคัดลอก','warn');
}
function _umPrint(){
  var d=_umData();if(!d.rows.length){toast('ไม่มีรายชื่อค้างส่ง','warn');return;}
  var teacher=(CURRENT_TEACHER&&CURRENT_TEACHER.display_name)||'';
  var today=new Date().toLocaleDateString('th-TH',{year:'numeric',month:'long',day:'numeric'});
  var hwTxt=d.target.map(function(h){return 'ครั้งที่ '+h.num+' '+escapeHtml(h.title||'');}).join(' · ');
  var html='<!DOCTYPE html><html><head><meta charset="UTF-8"><style>body{font-family:Sarabun,"TH Sarabun New",sans-serif;font-size:14pt;padding:14mm;}h2{margin:0 0 4px;}table{width:100%;border-collapse:collapse;margin-top:10px;}th,td{border:1px solid #999;padding:5px 8px;font-size:12pt;}th{background:#eee;}.meta{font-size:11pt;color:#444;}</style></head><body><h2>รายชื่อนักเรียนค้างส่งงาน</h2><div class="meta">ห้อง '+escapeHtml(_umRoom)+' · เทอม '+(DB.currentTerm||1)+' · งาน: '+hwTxt+'<br>ครูผู้สอน: '+escapeHtml(teacher)+' · วันที่ '+today+'</div><table><thead><tr><th style="width:50px;">เลขที่</th><th>ชื่อ-นามสกุล</th><th>งานที่ค้าง</th><th style="width:110px;">ลงชื่อผู้ปกครอง</th></tr></thead><tbody>'
   +d.rows.map(function(r){return '<tr><td style="text-align:center;">'+escapeHtml(String(stuNo(r.s)||''))+'</td><td style="white-space:nowrap;">'+escapeHtml(r.s.name)+'</td><td>'+r.miss.map(function(h){return 'ครั้งที่ '+h.num;}).join(', ')+'</td><td></td></tr>';}).join('')
   +'</tbody></table></body></html>';
  var w=window.open('','_blank','width=800,height=700');if(!w){toast('กรุณาอนุญาต Popup','warn');return;}
  w.document.write(html);w.document.close();w.onload=function(){setTimeout(function(){w.focus();w.print();},400);};
}


/* ===== คู่มือเริ่มต้นใช้งาน (Onboarding) ===== */
var _onbIdx=0;
var _ONB_STEPS=[
  {i:'👋',t:'ยินดีต้อนรับสู่ TaskGenius',d:'ระบบตรวจส่งงานนักเรียนด้วยบาร์โค้ด ใช้ได้ 5 ขั้นตอนง่ายๆ — กด "ถัดไป" เพื่อดูภาพรวมสั้นๆ (เปิดดูซ้ำได้จากเมนู ❓ คู่มือการใช้งาน)'},
  {i:'🏫',t:'1) เพิ่มห้องและนักเรียน',d:'ไปที่ เมนู "จัดการข้อมูล" → แท็บนักเรียน แล้วนำเข้ารายชื่อจาก Excel (ดาวน์โหลดไฟล์ตัวอย่างได้ในหน้าเดียวกัน) หรือเพิ่มทีละคน'},
  {i:'📝',t:'2) สร้างชิ้นงาน',d:'จัดการข้อมูล → แท็บงาน: ตั้งชื่องาน วิชา คะแนนเต็ม วันกำหนดส่ง และ "หมายเหตุ" ที่นักเรียนจะเห็นในแดชบอร์ดของตัวเอง'},
  {i:'📷',t:'3) สแกนบาร์โค้ด',d:'เมนู "สแกนบาร์โค้ด": เลือกห้องและชิ้นงาน แล้วสแกนบัตรนักเรียน (เครื่องสแกน USB หรือกล้อง) หรือพิมพ์รหัสเอง คะแนนจะบันทึกอัตโนมัติ'},
  {i:'📊',t:'4) ดูผลและส่งออก',d:'"ตรวจสอบงาน" ดูภาพรวม · ตารางคะแนน (แบบ Excel) · ปุ่ม "ใครยังไม่ส่งงาน" พิมพ์ใบแจ้งผู้ปกครอง · Export PDF/Excel'},
  {i:'🛡️',t:'5) สำรองข้อมูล',d:'ระบบสำรองข้อมูลให้อัตโนมัติวันละครั้ง (เก็บ 3 ชุดล่าสุด) ดาวน์โหลดได้ที่ จัดการข้อมูล → สำรอง/กู้คืน · นักเรียนเข้าดูคะแนนตัวเองได้จากหน้าแรกด้วยรหัสนักเรียน'}
];
function openOnboarding(){
  _onbIdx=0;
  var ov=document.getElementById('onb-ov');
  if(!ov){
    ov=document.createElement('div');ov.id='onb-ov';
    ov.style.cssText='position:fixed;inset:0;z-index:100200;background:rgba(15,23,42,.6);display:flex;align-items:center;justify-content:center;padding:16px;';
    document.body.appendChild(ov);
  }
  ov.style.display='flex';_onbRender();
}
function closeOnboarding(){
  var ov=document.getElementById('onb-ov');if(ov)ov.style.display='none';
  try{if(CURRENT_TEACHER)localStorage.setItem('tg_onb_'+CURRENT_TEACHER.id,'1');}catch(e){}
}
function _onbRender(){
  var ov=document.getElementById('onb-ov');if(!ov)return;
  var st=_ONB_STEPS[_onbIdx],last=_onbIdx===_ONB_STEPS.length-1;
  ov.innerHTML='<div style="background:#fff;border-radius:22px;max-width:420px;width:100%;padding:26px 22px 18px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.3);">'
   +'<div style="font-size:52px;line-height:1;">'+st.i+'</div>'
   +'<div style="font-size:18px;font-weight:800;margin:12px 0 8px;color:#0F172A;">'+st.t+'</div>'
   +'<div style="font-size:14px;line-height:1.7;color:#475569;min-height:96px;">'+st.d+'</div>'
   +'<div style="display:flex;justify-content:center;gap:6px;margin:12px 0;">'+_ONB_STEPS.map(function(_,i){return '<span style="width:8px;height:8px;border-radius:50%;background:'+(i===_onbIdx?'#2563EB':'#CBD5E1')+';"></span>';}).join('')+'</div>'
   +'<div style="display:flex;gap:8px;">'
   +(_onbIdx>0?'<button onclick="_onbIdx--;_onbRender()" style="flex:1;padding:12px;border-radius:12px;border:1.5px solid #CBD5E1;background:#fff;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">ย้อนกลับ</button>':'<button onclick="closeOnboarding()" style="flex:1;padding:12px;border-radius:12px;border:1.5px solid #CBD5E1;background:#fff;font-weight:700;cursor:pointer;color:#64748B;font-family:Sarabun,sans-serif;">ข้าม</button>')
   +'<button onclick="'+(last?'closeOnboarding()':'_onbIdx++;_onbRender()')+'" style="flex:1.4;padding:12px;border-radius:12px;border:none;background:linear-gradient(135deg,#2563EB,#7C3AED);color:#fff;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">'+(last?'เริ่มใช้งาน 🚀':'ถัดไป')+'</button></div></div>';
}
function _onbMaybeAuto(){
  try{
    if(!CURRENT_TEACHER)return;
    if(localStorage.getItem('tg_onb_'+CURRENT_TEACHER.id))return;
    var termOv=document.getElementById('term-select-overlay');
    if(termOv&&getComputedStyle(termOv).display!=='none')return setTimeout(_onbMaybeAuto,1500);
    if(!document.getElementById('s-admin')||getComputedStyle(document.getElementById('s-admin')).display==='none')return;
    openOnboarding();
  }catch(e){}
}


/* ===== ตารางเช็คชื่อแบบฟอร์มโรงเรียน (แบบบันทึกเวลาเรียน: เดือน/สัปดาห์/วัน/ชั่วโมงที่) ===== */
var _ag={room:'',sid:'',subjects:{},data:null,saveTm:null,modal:null,loading:false};
var _AG_ORDER=['p','x','l','s','k'];            // p=มา(/) x=ขาด l=สาย s=ลาป่วย k=ลากิจ
var _AG_SYM={p:'/',x:'ข',l:'ส',s:'ป',k:'ก'};
var _AG_CLR={p:'#15803D',x:'#DC2626',l:'#D97706',s:'#BE123C',k:'#6D28D9'};
var _AG_BG={p:'#fff',x:'#FEE2E2',l:'#FEF3C7',s:'#FFE4E6',k:'#EDE9FE'};
function _agRoomKey(r){return String(r).replace(/[^a-zA-Z0-9ก-ฮ]/g,'_');}
function _agKey(){return 'agrid_t'+(DB.currentTerm||1)+'_'+_agRoomKey(_ag.room)+'_'+_ag.sid;}
function _agFull(k){return CURRENT_TEACHER?k+'_'+CURRENT_TEACHER.id:k;}
function _agCodes(){return (_ag.subjects&&_ag.subjects.__codes)||{};}
function _agList(){
  var codes=_agCodes(),out=[],seen={};
  try{(getSubjectNames()||[]).forEach(function(n){var id='d_'+_agRoomKey(n);if(seen[id])return;seen[id]=1;out.push({id:id,name:n,code:codes[n]||'',db:true});});}catch(e){}
  (_ag.subjects[_ag.room]||[]).forEach(function(x){if(!seen[x.id])out.push(x);});
  return out;
}
function _agCur(){return _agList().filter(function(x){return x.id===_ag.sid;})[0];}
function _agStudents(){return DB.students.filter(function(s){return s.room===_ag.room&&(!s.status||s.status==='active');}).sort(stuCmp);}
function _agDateObj(ds){return new Date(ds+'T00:00:00');}
function _agSortCols(){var d=_ag.data;if(!d)return;d.cols=d.cols.map(function(c,i){return {c:c,i:i};}).sort(function(a,b){return a.c.date<b.c.date?-1:a.c.date>b.c.date?1:a.i-b.i;}).map(function(x){return x.c;});}
function _agWeekNo(ds){
  var cols=_ag.data.cols;if(!cols.length)return 1;
  var f=_agDateObj(cols[0].date),wd=(f.getDay()+6)%7;f.setDate(f.getDate()-wd);   // จันทร์ของสัปดาห์แรก
  return Math.floor((_agDateObj(ds)-f)/604800000)+1;
}
function _agN(c){if(c&&c.hol)return 0;return Math.max(1,parseInt(c.n)||1);}
function _agBands(){
  var cols=_ag.data.cols,m={},i=0;
  while(i<cols.length){
    if(cols[i].hol){var j=i;while(j+1<cols.length&&cols[j+1].hol&&cols[j+1].hol===cols[i].hol)j++;
      m[cols[i].id]={n:j-i+1,name:cols[i].hol};for(var k=i+1;k<=j;k++)m[cols[k].id]={skip:1};i=j+1;}
    else i++;
  }
  return m;
}
function _agHours(){var h=0;_ag.data.cols.forEach(function(c){h+=_agN(c);});return h;}
function _agHrLabel(i){if(_ag.data.cols[i].hol)return 'หยุด';var st=1;for(var k=0;k<i;k++)st+=_agN(_ag.data.cols[k]);var n=_agN(_ag.data.cols[i]);return n===1?String(st):(n===2?st+'⧄'+(st+1):st+'⧄'+(st+n-1));}
function _agHrCell(i,h,fs){
  if(_ag.data.cols[i].hol)return '<span style="color:#64748B;">หยุด</span>';
  var n=_agN(_ag.data.cols[i]);
  if(n===1)return _agHrLabel(i);
  var st=1;for(var k=0;k<i;k++)st+=_agN(_ag.data.cols[k]);
  return '<div style="position:relative;height:'+h+';min-width:100%;">'
   +'<svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 10 10" style="position:absolute;left:0;top:0;"><line x1="0" y1="10" x2="10" y2="0" stroke="#334155" stroke-width="0.5" vector-effect="non-scaling-stroke" style="stroke-width:1px;"/></svg>'
   +'<span style="position:absolute;left:2px;top:0;font-size:'+fs+';line-height:1.1;">'+st+'</span>'
   +'<span style="position:absolute;right:2px;bottom:0;font-size:'+fs+';line-height:1.1;">'+(st+n-1)+'</span></div>';
}
function _agPct(t){var h=_agHours();return h?(((t.p+t.l)/h)*100).toFixed(0)+'%':'-';}
function _agMark(sid,cid){var m=_ag.data.marks[sid];return (m&&m[cid])||'p';}
function _agTotals(sid){
  var t={p:0,x:0,l:0,s:0,k:0};_ag.data.cols.forEach(function(c){t[_agMark(sid,c.id)]+=_agN(c);});return t;
}
async function openAttGrid(){
  _ag.old=false;
  var ov=document.getElementById('ag-ov');
  if(!ov){
    ov=document.createElement('div');ov.id='ag-ov';
    ov.style.cssText='position:fixed;inset:0;z-index:100000;background:#F1F5F9;display:flex;flex-direction:column;font-family:Sarabun,sans-serif;';
    document.body.appendChild(ov);
  }
  ov.style.display='flex';
  var rooms=(DB.rooms&&DB.rooms.length?DB.rooms:[...new Set(DB.students.map(function(s){return s.room;}))]).filter(Boolean)
    .slice().sort(function(a,b){return String(a).localeCompare(String(b),'th',{numeric:true});});
  if(!_ag.room||rooms.indexOf(_ag.room)<0)_ag.room=rooms[0]||'';
  await _agLoadSubjects();
  if(!isPremium()&&_ag.subjects.__freeRoom){
    if(rooms.indexOf(_ag.subjects.__freeRoom)>=0)_ag.room=_ag.subjects.__freeRoom;
    else{delete _ag.subjects.__freeRoom;_agSaveSubjects();}
  }
  _agPickSubject();
  await _agLoadData();
  _agRender();
}
function closeAttGrid(){
  var ov=document.getElementById('ag-ov');if(ov)ov.style.display='none';
  if(_ag.old)return; // กำลังดูข้อมูลเก่า: คงหน้าเดิมไว้
  var d=document.getElementById('snav-dash');if(d&&typeof showAP==='function')showAP('dash',d);
}
function _agOpenOld(){
  _ag.old=true;var ov=document.getElementById('ag-ov');if(ov)ov.style.display='none';
  try{initAttendanceTab();}catch(e){}
  toast('ข้อมูลเช็คชื่อเดิม (ดูอย่างเดียว) — กดเมนู เช็คชื่อ เพื่อกลับตารางใหม่');
}
async function _agLoadSubjects(){
  try{var r=await SB.from('settings').select('value').eq('key',_agFull('agrid_subjects')).maybeSingle();_ag.subjects=(r&&r.data&&r.data.value)||{};}catch(e){_ag.subjects={};}
}
async function _agSaveSubjects(){await sbSaveSettings('agrid_subjects',_ag.subjects);}
function _agPickSubject(){
  var list=_agList();
  if(!list.length){_ag.sid='';return;}
  if(!list.some(function(x){return x.id===_ag.sid;}))_ag.sid=list[0].id;
}
async function _agLoadData(){
  _ag.data=null;if(!_ag.room||!_ag.sid)return;
  _ag.loading=true;
  try{
    var r=await SB.from('settings').select('value').eq('key',_agFull(_agKey())).maybeSingle();
    var v=r&&r.data&&r.data.value;
    _ag.data=(v&&Array.isArray(v.cols))?{cols:v.cols,marks:v.marks||{},nextId:v.nextId||(v.cols.length+1)}:{cols:[],marks:{},nextId:1};
  }catch(e){_ag.data={cols:[],marks:{},nextId:1};toast('โหลดข้อมูลเช็คชื่อไม่สำเร็จ: '+e.message,'err');}
  _ag.loading=false;
}
function _agScheduleSave(){
  if(!isPremium()&&_ag.room&&!_ag.subjects.__freeRoom){_ag.subjects.__freeRoom=_ag.room;_agSaveSubjects();}
  var st=document.getElementById('ag-status');if(st){st.textContent='● กำลังบันทึก...';st.style.color='#D97706';}
  if(_ag.saveTm)clearTimeout(_ag.saveTm);
  var snap={room:_ag.room,sid:_ag.sid,term:DB.currentTerm||1,data:_ag.data};
  _ag.saveTm=setTimeout(async function(){
    try{
      var key='agrid_t'+snap.term+'_'+_agRoomKey(snap.room)+'_'+snap.sid;
      await sbSaveSettings(key,snap.data);
      _ag.saveTm=null;var s2=document.getElementById('ag-status');if(s2){s2.textContent='✓ บันทึกแล้ว';s2.style.color='#16A34A';}
    }catch(e){_ag.saveTm=null;var s3=document.getElementById('ag-status');if(s3){s3.textContent='✕ บันทึกไม่สำเร็จ';s3.style.color='#DC2626';}toast('บันทึกไม่สำเร็จ: '+e.message,'err');}
  },500);
}
function _agFlushSave(){return new Promise(function(res){if(!_ag.saveTm){res();return;}var t=setInterval(function(){var s=document.getElementById('ag-status');if(!s||s.textContent.indexOf('กำลัง')<0){clearInterval(t);res();}},150);});}
async function _agChangeRoom(r){
  var fr=_ag.subjects&&_ag.subjects.__freeRoom;
  if(!isPremium()&&fr&&r!==fr){showUpgradeModal('แพลน Free เช็คชื่อได้ 1 ห้อง (ห้อง '+fr+') 🔒 อัปเกรดเป็น Premium เพื่อเช็คชื่อได้ทุกห้อง');_agRender();return;}
  await _agFlushSave();_ag.room=r;_agPickSubject();await _agLoadData();_agRender();}
async function _agChangeSubject(id){await _agFlushSave();_ag.sid=id;await _agLoadData();_agRender();}
function _agCycle(sid,cid){
  var cur=_agMark(sid,cid),nx=_AG_ORDER[(_AG_ORDER.indexOf(cur)+1)%_AG_ORDER.length];
  var m=_ag.data.marks;
  if(nx==='p'){if(m[sid]){delete m[sid][cid];if(!Object.keys(m[sid]).length)delete m[sid];}}
  else{(m[sid]=m[sid]||{})[cid]=nx;}
  var td=document.getElementById('agc_'+sid+'_'+cid);
  if(td){td.textContent=_AG_SYM[nx];td.style.color=_AG_CLR[nx];td.style.background=_AG_BG[nx];td.style.fontWeight=nx==='p'?'400':'800';}
  _agUpdateRowTotals(sid);_agScheduleSave();
}
function _agUpdateRowTotals(sid){
  var t=_agTotals(sid),n=_ag.data.cols.length;
  ['p','l','s','k','x'].forEach(function(k){var e=document.getElementById('agt_'+k+'_'+sid);if(e)e.textContent=t[k];});
  var pe=document.getElementById('agt_pct_'+sid);if(pe)pe.textContent=_agPct(t);
}
function _agRender(){
  var ov=document.getElementById('ag-ov');if(!ov)return;
  var rooms=(DB.rooms&&DB.rooms.length?DB.rooms:[...new Set(DB.students.map(function(s){return s.room;}))]).filter(Boolean)
    .slice().sort(function(a,b){return String(a).localeCompare(String(b),'th',{numeric:true});});
  var list=_agList();
  var term=DB.currentTerm||1;
  var sel='padding:0 8px;height:38px;min-height:0;border:1.5px solid #CBD5E1;border-radius:10px;font-size:14px;font-weight:700;font-family:Sarabun,sans-serif;background:#fff;width:auto;';
  var btn='height:38px;padding:0 12px;border-radius:10px;border:1.5px solid #CBD5E1;background:#fff;font-weight:700;font-size:13px;cursor:pointer;font-family:Sarabun,sans-serif;white-space:nowrap;';
  var MOB=window.innerWidth<700;
  var hasCols=!!(_ag.sid&&_ag.data&&_ag.data.cols.length);
  var roomSel='<select onchange="_agChangeRoom(this.value)" style="'+sel+(MOB?'max-width:100px;':'')+'">'+rooms.map(function(r){return '<option value="'+escapeHtml(r)+'"'+(r===_ag.room?' selected':'')+'>'+escapeHtml(r)+((!isPremium()&&_ag.subjects.__freeRoom&&r!==_ag.subjects.__freeRoom)?' 🔒':'')+'</option>';}).join('')+'</select>';
  var subjSel=list.length?'<select onchange="_agChangeSubject(this.value)" style="'+sel+(MOB?'flex:1;min-width:0;':'max-width:230px;')+'">'+list.map(function(x){return '<option value="'+x.id+'"'+(x.id===_ag.sid?' selected':'')+'>'+escapeHtml(x.name)+(x.code?' ('+escapeHtml(x.code)+')':'')+'</option>';}).join('')+'</select>':(MOB?'<span style="flex:1;"></span>':'');
  var termEl='<span style="font-size:12px;font-weight:700;padding:4px 10px;border-radius:20px;background:'+(term===1?'#FEF3C7;color:#B45309':'#F5F3FF;color:#6D28D9')+';">ภาคเรียนที่ '+term+'</span>';
  var statusEl='<span id="ag-status" style="font-size:12px;font-weight:700;color:#94A3B8;"></span>';
  var addBtn=_ag.sid?'<button onclick="_agOpenColModal()" style="'+btn+'background:#2563EB;color:#fff;border-color:#2563EB;">＋ เพิ่มชั่วโมงเรียน</button>':'';
  var h;
  if(MOB){
    var mi=function(label,fn,red){return '<div onclick="_agToggleMenu();'+fn+'" style="padding:11px 12px;min-height:44px;box-sizing:border-box;font-size:14px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;white-space:nowrap;'+(red?'color:#B91C1C;border-top:1px solid #F1F5F9;':'color:#0F172A;')+'">'+label+'</div>';};
    h='<div style="position:relative;background:#fff;border-bottom:1.5px solid #E2E8F0;padding:8px 10px;">'
     +'<div style="display:flex;gap:6px;align-items:center;">'
     +'<button onclick="closeAttGrid()" style="'+btn+'padding:0 10px;">✕ ปิด</button>'+roomSel+subjSel
     +'<button onclick="_agToggleMenu()" aria-label="เมนู" style="'+btn+'padding:0 12px;font-size:18px;">⋯</button></div>'
     +'<div style="display:flex;gap:6px;align-items:center;margin-top:6px;">'+termEl+statusEl+'<span style="flex:1;"></span>'+addBtn+'</div>'
     +'<div id="ag-menu" style="display:none;position:absolute;right:10px;top:52px;z-index:20;background:#fff;border:1.5px solid #CBD5E1;border-radius:12px;padding:4px;min-width:200px;box-shadow:0 6px 20px rgba(0,0,0,.15);">'
     +mi('＋ เพิ่มวิชา','_agOpenSubjectModal()')
     +(_ag.sid?mi('＋ เพิ่มหลายวัน','_agOpenBulkModal()')+mi('🖨️ พิมพ์/PDF','_agExportPDF()')+mi('📊 Excel','_agExportExcel()')+mi('⚙️ ตั้งค่าวิชานี้','_agOpenSubjectModal(true)'):'')
     +(hasCols?mi('🗑️ ลบตารางทั้งหมด','_agClearAll()',true):'')
     +'</div></div>';
  }else{
    h='<div style="background:#fff;border-bottom:1.5px solid #E2E8F0;padding:8px 10px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;">'
     +'<button onclick="closeAttGrid()" style="'+btn+'">✕ ปิด</button>'+roomSel+subjSel
     +'<button onclick="_agOpenSubjectModal()" style="'+btn+'">＋ วิชา</button>'
     +addBtn
     +(_ag.sid?'<button onclick="_agOpenBulkModal()" style="'+btn+'">＋ หลายวัน</button>':'')
     +(hasCols?'<button onclick="_agClearAll()" style="'+btn+'color:#B91C1C;border-color:#FCA5A5;">🗑️ ลบตารางทั้งหมด</button>':'')
     +termEl+statusEl+'<span style="flex:1;"></span>'
     +(_ag.sid?'<button onclick="_agExportPDF()" style="'+btn+'">🖨️ พิมพ์/PDF</button><button onclick="_agExportExcel()" style="'+btn+'">📊 Excel</button>':'')
     +'<button onclick="_agOpenSubjectModal(true)" title="แก้ไข/ลบวิชานี้" style="'+btn+(_ag.sid?'':'display:none;')+'">⚙️</button>'
     +'</div>';
  }
  if(!_ag.room){h+='<div style="padding:40px;text-align:center;color:#64748B;">ยังไม่มีห้องเรียน</div>';}
  else if(!_ag.sid){
    h+='<div style="padding:40px 20px;text-align:center;color:#475569;"><div style="font-size:40px;">📋</div><div style="font-size:16px;font-weight:800;margin:8px 0;">ยังไม่มีรายวิชาของห้อง '+escapeHtml(_ag.room)+'</div><div style="font-size:13px;margin-bottom:14px;">เพิ่มรายวิชา (ชื่อวิชา + รหัสวิชา) เพื่อเริ่มเช็คชื่อตามฟอร์มของโรงเรียน</div><button onclick="_agOpenSubjectModal()" style="'+btn+'background:#2563EB;color:#fff;border-color:#2563EB;height:44px;padding:0 20px;">＋ เพิ่มรายวิชา</button></div>';
  }else if(!_ag.data){h+='<div style="padding:40px;text-align:center;color:#64748B;">กำลังโหลด...</div>';}
  else{h+='<div style="flex:1;overflow:auto;background:#fff;" id="ag-scroll">'+_agTableHTML()+'</div>'
     +'<div style="padding:6px 12px;background:#fff;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;"><span id="ag-lg-s" style="display:'+(MOB?'inline':'none')+'">แตะช่อง: <b>/</b> มา → <b style="color:#DC2626">ข</b> → <b style="color:#D97706">ส</b> → <b style="color:#BE123C">ป</b> → <b style="color:#6D28D9">ก</b> <a onclick="_agLegend()" style="color:#2563EB;font-weight:700;">(รายละเอียด)</a></span><span id="ag-lg-f" onclick="_agLegend()" style="display:'+(MOB?'none':'inline')+'">แตะช่องเพื่อเปลี่ยน: <b>/</b> มา → <b style="color:#DC2626">ข</b> ขาด → <b style="color:#D97706">ส</b> สาย → <b style="color:#BE123C">ป</b> ลาป่วย → <b style="color:#6D28D9">ก</b> ลากิจ → กลับเป็น / · แตะหัวคอลัมน์เพื่อแก้วันที่/ลบ/ล้างทั้งคอลัมน์ · ร้อยละ = (มา+สาย)/ชั่วโมงทั้งหมด</span></div>';}
  ov.innerHTML=h;
}
function _agToggleMenu(){var m=document.getElementById('ag-menu');if(m)m.style.display=m.style.display==='none'?'block':'none';}
function _agLegend(){var a=document.getElementById('ag-lg-s'),b=document.getElementById('ag-lg-f');if(a&&b){var open=b.style.display!=='none';b.style.display=open?'none':'inline';a.style.display=open?'inline':'none';}}
function _agTableHTML(){
  var cols=_ag.data.cols,stus=_agStudents();
  var b='border:1px solid #94A3B8;',th=b+'padding:2px;text-align:center;font-size:11px;background:#F1F5F9;font-weight:700;position:sticky;top:0;z-index:2;';
  var w='min-width:32px;width:32px;';
  var bands=_agBands();
  var holW=function(c){return (c.hol&&bands[c.id]&&bands[c.id].n===1)?'min-width:56px;width:56px;':null;};
  var mo='',wk='',dy='',hr='';
  var mgroups=[];
  cols.forEach(function(c){var m=_agDateObj(c.date).getMonth()+1;if(mgroups.length&&mgroups[mgroups.length-1].m===m)mgroups[mgroups.length-1].n++;else mgroups.push({m:m,n:1});});
  var wgroups=[];
  cols.forEach(function(c){var k=_agWeekNo(c.date);if(wgroups.length&&wgroups[wgroups.length-1].k===k)wgroups[wgroups.length-1].n++;else wgroups.push({k:k,n:1});});
  var ths=function(top){return th.replace('top:0','top:'+top+'px');};
  mo=mgroups.map(function(g){return '<th colspan="'+g.n+'" style="'+ths(0)+'">'+g.m+'</th>';}).join('');
  wk=wgroups.map(function(g){return '<th colspan="'+g.n+'" style="'+ths(22)+'">'+g.k+'</th>';}).join('');
  dy=cols.map(function(c){return '<th onclick="_agOpenColModal(\''+c.id+'\')" style="'+ths(44)+'cursor:pointer;'+(holW(c)||(_agN(c)>1?'min-width:46px;width:46px;':w))+'">'+_agDateObj(c.date).getDate()+'</th>';}).join('');
  hr=cols.map(function(c,i){return '<th onclick="_agOpenColModal(\''+c.id+'\')" style="'+ths(66)+'cursor:pointer;white-space:nowrap;'+(holW(c)||'')+(_agN(c)>1?'padding:0;':'')+'">'+_agHrCell(i,'30px','11px')+'</th>';}).join('');
  var fixed=function(rows,label,sticky){return '';};
  var left='<th rowspan="4" style="'+th+'min-width:34px;left:0;z-index:4;">เลขที่</th><th rowspan="4" style="'+th+'min-width:58px;">เลข<br>ประจำตัว</th><th rowspan="4" style="'+th+'min-width:150px;left:34px;z-index:4;">ชื่อ - สกุล</th>';
  var lab=function(t,top){return '';};
  var sumH=['ม','ส','ป','ก','ข'].map(function(x){return '<th rowspan="4" style="'+th+'min-width:30px;">'+x+'</th>';}).join('')+'<th rowspan="4" style="'+th+'min-width:42px;">ร้อยละ</th>';
  var rowLbl=function(t,top){return '<th style="'+th.replace('top:0','top:'+top+'px')+'text-align:right;padding-right:4px;min-width:50px;left:0;">'+t+'</th>';};
  // แถวหัวตาราง: ใช้ 4 แถว (เดือน/สัปดาห์/วัน/ชั่วโมง) ตามฟอร์ม
  var head='<thead>'
   +'<tr>'+left+'<th style="'+ths(0)+'text-align:right;padding-right:4px;">เดือน</th>'+mo+sumH+'</tr>'
   +'<tr><th style="'+ths(22)+'text-align:right;padding-right:4px;">สัปดาห์ที่</th>'+wk+'</tr>'
   +'<tr><th style="'+ths(44)+'text-align:right;padding-right:4px;">วันที่</th>'+dy+'</tr>'
   +'<tr><th style="'+ths(66)+'text-align:right;padding-right:4px;">ชั่วโมงที่</th>'+hr+'</tr></thead>';
  var body='<tbody>'+stus.map(function(s,ri){
    var t=_agTotals(s.id),n=cols.length;
    var cells=cols.map(function(c){
      if(c.hol){var bd=bands[c.id];if(ri>0||bd.skip)return '';
        return '<td colspan="'+bd.n+'" rowspan="'+stus.length+'" style="'+b+'background:#F1F5F9;color:#64748B;font-weight:700;font-size:13px;text-align:center;vertical-align:top;padding:0 2px;line-height:1.25;"><div style="position:sticky;top:96px;padding:8px 2px;">'+escapeHtml(bd.name)+'</div></td>';}
      var m=_agMark(s.id,c.id);
      return '<td id="agc_'+s.id+'_'+c.id+'" onclick="_agCycle(\''+s.id+'\',\''+c.id+'\')" style="'+b+'height:34px;text-align:center;cursor:pointer;user-select:none;font-size:15px;color:'+_AG_CLR[m]+';background:'+_AG_BG[m]+';font-weight:'+(m==='p'?'400':'800')+';">'+_AG_SYM[m]+'</td>';}).join('');
    var sb='position:sticky;background:#fff;z-index:1;';
    return '<tr><td style="'+b+'text-align:center;font-size:12px;'+sb+'left:0;">'+escapeHtml(String(stuNo(s)||''))+'</td><td style="'+b+'text-align:center;font-size:12px;">'+escapeHtml(String(s.id))+'</td><td style="'+b+'padding:2px 6px;font-size:13px;white-space:nowrap;'+sb+'left:34px;">'+escapeHtml(s.name)+'</td><td style="'+b+'background:#F8FAFC;"></td>'+cells
     +['p','l','s','k','x'].map(function(k){return '<td id="agt_'+k+'_'+s.id+'" style="'+b+'text-align:center;font-size:12px;font-weight:700;background:#F8FAFC;">'+t[k]+'</td>';}).join('')
     +'<td id="agt_pct_'+s.id+'" style="'+b+'text-align:center;font-size:12px;font-weight:700;background:#F8FAFC;">'+_agPct(t)+'</td></tr>';
  }).join('')+'</tbody>';
  if(!cols.length)return '<div style="padding:40px 20px;text-align:center;color:#64748B;"><div style="font-size:38px;">🗓️</div><div style="font-size:15px;font-weight:800;margin:8px 0;">ยังไม่มีชั่วโมงเรียน</div><div style="font-size:13px;">กด "＋ เพิ่มชั่วโมงเรียน" เลือกวันที่ แล้วกรอกการเข้าเรียนได้เลย (ค่าเริ่มต้นคือมาทุกคน)</div></div>';
  return '<table style="border-collapse:separate;border-spacing:0;font-family:Sarabun,sans-serif;">'+head+body+'</table>';
}
/* ---------- modal ---------- */
function _agModal(html){
  var m=document.getElementById('ag-modal');
  if(!m){m=document.createElement('div');m.id='ag-modal';m.style.cssText='position:fixed;inset:0;z-index:100100;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:Sarabun,sans-serif;';m.onclick=function(e){if(e.target===m)m.style.display='none';};document.body.appendChild(m);}
  m.style.display='flex';m.innerHTML='<div style="background:#fff;border-radius:18px;max-width:380px;width:100%;padding:18px;max-height:90vh;overflow:auto;">'+html+'</div>';
}
function _agCloseModal(){var m=document.getElementById('ag-modal');if(m)m.style.display='none';}
var _agIn='width:100%;height:42px;min-height:0;border:1.5px solid #CBD5E1;border-radius:10px;padding:0 10px;font-size:15px;font-family:Sarabun,sans-serif;margin:4px 0 10px;box-sizing:border-box;';
var _agBtn='flex:1;height:44px;border-radius:12px;border:none;font-weight:700;font-size:14px;cursor:pointer;font-family:Sarabun,sans-serif;';
function _agToday(){var d=new Date();return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);}
function _agOpenSubjectModal(edit){
  var cur=edit?_agCur():null;
  _agModal('<div style="font-size:16px;font-weight:800;margin-bottom:8px;">'+(cur?'⚙️ แก้ไขรายวิชา':'＋ เพิ่มรายวิชา')+' · '+escapeHtml(_ag.room)+'</div>'
   +'<label style="font-size:13px;font-weight:700;">ชื่อรายวิชา</label><input id="ag-sn" '+(cur&&cur.db?'readonly ':'')+'value="'+(cur?escapeHtml(cur.name):'')+'" placeholder="เช่น วิทยาศาสตร์เพิ่มเติม 1" style="'+_agIn+'">'
   +'<label style="font-size:13px;font-weight:700;">รหัสวิชา</label><input id="ag-sc" value="'+(cur?escapeHtml(cur.code||''):'')+'" placeholder="เช่น ว21201" style="'+_agIn+'">'
   +'<div style="display:flex;gap:8px;">'+(cur&&cur.db?'<div style="flex:1;font-size:12px;color:#64748B;align-self:center;">ชื่อวิชาดึงมาจากแท็บ "วิชา" (แก้/ลบที่นั่น)</div>':cur?'<button onclick="_agDeleteSubject()" style="'+_agBtn+'background:#FEE2E2;color:#B91C1C;">ลบวิชา</button>':'<button onclick="_agCloseModal()" style="'+_agBtn+'background:#F1F5F9;">ยกเลิก</button>')
   +'<button onclick="_agSaveSubject('+(cur?'true':'false')+')" style="'+_agBtn+'background:#2563EB;color:#fff;">บันทึก</button></div>');
  setTimeout(function(){var e=document.getElementById('ag-sn');if(e)e.focus();},80);
}
async function _agSaveSubject(edit){
  var name=document.getElementById('ag-sn').value.trim(),code=document.getElementById('ag-sc').value.trim();
  if(!name){toast('กรุณากรอกชื่อรายวิชา','warn');return;}
  var btn=document.querySelector('#ag-modal button[onclick^="_agSaveSubject"]');if(btn){if(btn.disabled)return;btn.disabled=true;btn.textContent='กำลังบันทึก...';}
  try{
    var list=_ag.subjects[_ag.room]=_ag.subjects[_ag.room]||[];
    var cc=edit?_agCur():null;
    if(cc&&cc.db){var cd=_ag.subjects.__codes=_ag.subjects.__codes||{};if(code)cd[cc.name]=code;else delete cd[cc.name];}
    else if(edit){var c=list.filter(function(x){return x.id===_ag.sid;})[0];if(c){c.name=name;c.code=code;}}
    else{var id='s'+Date.now().toString(36);list.push({id:id,name:name,code:code});_ag.sid=id;_ag.data={cols:[],marks:{},nextId:1};}
    await _agSaveSubjects();
    toast(edit?'แก้ไขรายวิชาแล้ว ✅':'เพิ่มรายวิชาแล้ว ✅');
  }catch(e){toast('เพิ่มรายวิชาไม่สำเร็จ: '+(e&&e.message||e),'err');}
  _agCloseModal();_agRender();
}
async function _agDeleteSubject(){
  var list=_ag.subjects[_ag.room]||[],cur=list.filter(function(x){return x.id===_ag.sid;})[0];if(!cur)return;
  var n=_ag.data?_ag.data.cols.length:0;
  if(!confirm('ลบวิชา "'+cur.name+'" ของห้อง '+_ag.room+'?'+(n?'\n\n⚠️ ข้อมูลเช็คชื่อ '+n+' ชั่วโมงของเทอมที่เลือกจะถูกลบ (เทอมอื่นยังอยู่ในฐานข้อมูลแต่จะไม่มีวิชาให้เลือก)':'')))return;
  try{await SB.from('settings').delete().eq('key',_agFull(_agKey()));}catch(e){}
  _ag.subjects[_ag.room]=list.filter(function(x){return x.id!==cur.id;});
  await _agSaveSubjects();_ag.sid='';_agPickSubject();await _agLoadData();_agCloseModal();_agRender();
}
var _agTy='h';
function _agSetTy(t){
  _agTy=t;
  var a=document.getElementById('ag-ty-h'),o=document.getElementById('ag-ty-o');
  var st=function(e,bg,fg,bc){if(e){e.style.background=bg;e.style.color=fg;e.style.borderColor=bc;}};
  if(t==='h')st(a,'#DBEAFE','#1D4ED8','#93C5FD');else st(a,'#fff','#334155','#CBD5E1');
  if(t==='hol')st(o,'#FEF3C7','#B45309','#FCD34D');else st(o,'#fff','#334155','#CBD5E1');
  var bh=document.getElementById('ag-box-h'),bo=document.getElementById('ag-box-o');
  if(bh)bh.style.display=t==='h'?'':'none';if(bo)bo.style.display=t==='hol'?'':'none';
  _agHolUpdate();
}
function _agHolDates(){
  var f=document.getElementById('ag-cd').value,te=document.getElementById('ag-ct');
  var t=te&&te.value?te.value:f;
  if(!f)return [];
  if(t===f||t<f)return [f];
  var wds=[].slice.call(document.querySelectorAll('.ag-hwd.on')).map(function(b){return parseInt(b.dataset.wd);});
  var out=[],d=_agDateObj(f),end=_agDateObj(t),n=0;
  while(d<=end&&n<400){
    if(wds.indexOf(d.getDay())>=0)out.push(d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2));
    d.setDate(d.getDate()+1);n++;
  }
  return out;
}
function _agHolUpdate(){
  var el=document.getElementById('ag-hsum');if(!el||!document.getElementById('ag-ct'))return;
  if(_agTy!=='hol'){el.style.display='none';return;}
  var ds=_agHolDates(),have={};
  _ag.data.cols.forEach(function(c){have[c.date]=c;});
  var conv=ds.filter(function(x){return have[x]&&!have[x].hol;}).length;
  el.style.display='';
  el.innerHTML='ไม่นับเป็นชั่วโมงเรียน · '+(ds.length?('ลงตาราง <b>'+ds.length+' วัน</b>'+(conv?'<br><span style="color:#B45309;">'+conv+' วันมีคอลัมน์เรียนอยู่แล้ว จะเปลี่ยนเป็นวันหยุด</span>':'')):'<span style="color:#B91C1C;">ไม่มีวันที่ตรงกับวันที่เลือก</span>');
}
function _agHolToggle(b){b.classList.toggle('on');var on=b.classList.contains('on');b.style.background=on?'#DBEAFE':'#fff';b.style.color=on?'#1D4ED8':'#334155';b.style.borderColor=on?'#93C5FD':'#CBD5E1';_agHolUpdate();}
function _agOpenColModal(cid){
  var c=cid?_ag.data.cols.filter(function(x){return x.id===cid;})[0]:null;
  var tyBtn='flex:1;height:40px;border-radius:10px;border:1.5px solid #CBD5E1;font-weight:700;font-size:14px;cursor:pointer;font-family:Sarabun,sans-serif;';
  var wset={};_ag.data.cols.forEach(function(x){if(!x.hol)wset[_agDateObj(x.date).getDay()]=1;});
  var any=Object.keys(wset).length>0;
  var days=[['จ',1],['อ',2],['พ',3],['พฤ',4],['ศ',5]];
  var title=c?(c.hol?'วันหยุด · '+escapeHtml(c.hol):'ชั่วโมงที่ '+_agHrLabel(_ag.data.cols.indexOf(c))):'＋ เพิ่มวันที่ในตาราง';
  _agModal('<div style="font-size:16px;font-weight:800;margin-bottom:8px;">'+title+'</div>'
   +'<div style="display:flex;gap:6px;margin-bottom:10px;"><button type="button" id="ag-ty-h" onclick="_agSetTy(\'h\')" style="'+tyBtn+'">ชั่วโมงเรียน</button><button type="button" id="ag-ty-o" onclick="_agSetTy(\'hol\')" style="'+tyBtn+'">วันหยุด</button></div>'
   +'<label style="font-size:13px;font-weight:700;" id="ag-dl">วันที่</label><input type="date" id="ag-cd" value="'+(c?c.date:_agToday())+'" onchange="_agHolUpdate()" style="'+_agIn+'">'
   +'<div id="ag-box-h"><label style="font-size:13px;font-weight:700;">จำนวนชั่วโมงในวันนี้ (คาบคู่ = 1 ช่อง ⧄)</label><select id="ag-cn" style="'+_agIn+'">'+[1,2,3].map(function(k){var cur=c&&!c.hol?_agN(c):1;return '<option value="'+k+'"'+(k===cur?' selected':'')+'>'+(k===1?'1 ชั่วโมง (คาบเดี่ยว)':k===2?'2 ชั่วโมง (คาบคู่ ⧄)':'3 ชั่วโมง ⧄')+'</option>';}).join('')+'</select></div>'
   +'<div id="ag-box-o" style="display:none;"><label style="font-size:13px;font-weight:700;">ชื่อวันหยุด</label><input id="ag-hn" value="'+(c&&c.hol?escapeHtml(c.hol):'')+'" placeholder="เช่น วันสงกรานต์" style="'+_agIn+'">'
   +(c?'':'<label style="font-size:13px;font-weight:700;">ถึงวันที่ (ถ้าหยุดหลายวัน)</label><input type="date" id="ag-ct" onchange="_agHolUpdate()" style="'+_agIn+'">'
     +'<label style="font-size:13px;font-weight:700;">วันที่ลงในตาราง</label><div style="display:flex;gap:6px;margin:4px 0 10px;">'+days.map(function(d){var on=any?!!wset[d[1]]:true;return '<button type="button" class="ag-hwd'+(on?' on':'')+'" data-wd="'+d[1]+'" onclick="_agHolToggle(this)" style="flex:1;height:38px;border-radius:10px;border:1.5px solid '+(on?'#93C5FD':'#CBD5E1')+';background:'+(on?'#DBEAFE':'#fff')+';color:'+(on?'#1D4ED8':'#334155')+';font-weight:700;font-size:14px;cursor:pointer;font-family:Sarabun,sans-serif;">'+d[0]+'</button>';}).join('')+'</div>')
   +'<div id="ag-hsum" style="background:#F1F5F9;border-radius:10px;padding:10px;font-size:13px;margin-bottom:10px;"></div></div>'
   +'<div style="display:flex;gap:8px;margin-bottom:8px;"><button onclick="_agSaveCol(\''+(c?c.id:'')+'\')" style="'+_agBtn+'background:#2563EB;color:#fff;">'+(c?'บันทึก':'เพิ่ม')+'</button></div>'
   +(c?'<div style="display:flex;gap:8px;">'+(c.hol?'':'<button onclick="_agClearCol(\''+c.id+'\')" style="'+_agBtn+'background:#ECFDF5;color:#15803D;">ล้างเป็นมาทุกคน</button>')+'<button onclick="_agDeleteCol(\''+c.id+'\')" style="'+_agBtn+'background:#FEE2E2;color:#B91C1C;">ลบคอลัมน์</button></div>':'')
   +'<button onclick="_agCloseModal()" style="'+_agBtn+'background:#F1F5F9;width:100%;margin-top:8px;">ปิด</button>');
  _agSetTy(c&&c.hol?'hol':'h');
}
function _agBulkDates(){
  var f=document.getElementById('ag-bf').value,t=document.getElementById('ag-bt').value;
  var wds=[].slice.call(document.querySelectorAll('.ag-bwd.on')).map(function(b){return parseInt(b.dataset.wd);});
  var out=[];
  if(!f||!t||f>t||!wds.length)return out;
  var d=_agDateObj(f),end=_agDateObj(t),n=0;
  while(d<=end&&n<400){
    if(wds.indexOf(d.getDay())>=0)out.push(d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2));
    d.setDate(d.getDate()+1);n++;
  }
  return out;
}
function _agBulkUpdate(){
  var all=_agBulkDates(),have={};
  _ag.data.cols.forEach(function(c){have[c.date]=1;});
  var add=all.filter(function(x){return !have[x];}),skip=all.length-add.length;
  var el=document.getElementById('ag-bsum'),bt=document.getElementById('ag-bgo');
  if(el)el.innerHTML=all.length||add.length?('จะเพิ่ม <b>'+add.length+' คอลัมน์</b>'+(skip?'<br><span style="color:#64748B;">ข้าม '+skip+' วันที่มีอยู่แล้ว</span>':'')):'<span style="color:#64748B;">เลือกช่วงวันที่และวันที่สอน</span>';
  if(bt){bt.textContent=add.length?('เพิ่ม '+add.length+' คอลัมน์'):'เพิ่ม';bt.style.opacity=add.length?'1':'.5';}
}
function _agBulkToggle(b){b.classList.toggle('on');var on=b.classList.contains('on');b.style.background=on?'#DBEAFE':'#fff';b.style.color=on?'#1D4ED8':'#334155';b.style.borderColor=on?'#93C5FD':'#CBD5E1';_agBulkUpdate();}
function _agOpenBulkModal(){
  var today=_agToday();
  var days=[['จ',1],['อ',2],['พ',3],['พฤ',4],['ศ',5]];
  _agModal('<div style="font-size:16px;font-weight:800;margin-bottom:8px;">＋ เพิ่มหลายวันพร้อมกัน</div>'
   +'<div style="display:flex;gap:8px;"><div style="flex:1;"><label style="font-size:13px;font-weight:700;">ตั้งแต่วันที่</label><input type="date" id="ag-bf" value="'+today+'" onchange="_agBulkUpdate()" style="'+_agIn+'"></div>'
   +'<div style="flex:1;"><label style="font-size:13px;font-weight:700;">ถึงวันที่</label><input type="date" id="ag-bt" onchange="_agBulkUpdate()" style="'+_agIn+'"></div></div>'
   +'<label style="font-size:13px;font-weight:700;">วันที่สอน</label>'
   +'<div style="display:flex;gap:6px;margin:4px 0 10px;">'+days.map(function(d){return '<button type="button" class="ag-bwd" data-wd="'+d[1]+'" onclick="_agBulkToggle(this)" style="flex:1;height:40px;border-radius:10px;border:1.5px solid #CBD5E1;background:#fff;font-weight:700;font-size:14px;cursor:pointer;font-family:Sarabun,sans-serif;color:#334155;">'+d[0]+'</button>';}).join('')+'</div>'
   +'<label style="font-size:13px;font-weight:700;">จำนวนชั่วโมงต่อวัน</label><select id="ag-bn" style="'+_agIn+'"><option value="1">1 ชั่วโมง (คาบเดี่ยว)</option><option value="2">2 ชั่วโมง (คาบคู่ = 1 ช่อง)</option><option value="3">3 ชั่วโมง (= 1 ช่อง)</option></select>'
   +'<div id="ag-bsum" style="background:#F1F5F9;border-radius:10px;padding:10px;font-size:13px;margin-bottom:10px;"></div>'
   +'<div style="display:flex;gap:8px;"><button id="ag-bgo" onclick="_agBulkSave()" style="'+_agBtn+'background:#2563EB;color:#fff;">เพิ่ม</button><button onclick="_agCloseModal()" style="'+_agBtn+'background:#F1F5F9;flex:0 0 90px;">ปิด</button></div>');
  _agBulkUpdate();
}
function _agBulkSave(){
  var all=_agBulkDates(),d=_ag.data,have={};
  d.cols.forEach(function(c){have[c.date]=1;});
  var add=all.filter(function(x){return !have[x];});
  if(!add.length){toast('ไม่มีวันที่ให้เพิ่ม ตรวจช่วงวันที่และวันที่สอน','warn');return;}
  if(add.length>150&&!confirm('จะเพิ่ม '+add.length+' คอลัมน์ ยืนยัน?'))return;
  var n=parseInt(document.getElementById('ag-bn').value)||1;
  add.forEach(function(date){var nc={id:'c'+(d.nextId++),date:date};if(n>1)nc.n=n;d.cols.push(nc);});
  _agSortCols();_agCloseModal();_agRender();_agScheduleSave();
  toast('เพิ่มแล้ว '+add.length+' คอลัมน์','ok');
}
function _agClearAll(){
  var d=_ag.data;if(!d||!d.cols.length)return;
  var hol=d.cols.filter(function(c){return c.hol;}).length,teach=d.cols.length-hol;
  var marked=0;Object.keys(d.marks).forEach(function(sid){marked+=Object.keys(d.marks[sid]).length;});
  var sub=_agCur(),nm=(sub&&sub.name)||'';
  if(!confirm('ลบตารางเช็คชื่อทั้งหมดของ '+_ag.room+(nm?' · '+nm:'')+' ภาคเรียนที่ '+(DB.currentTerm||1)+'?\n\n• ชั่วโมงเรียน '+teach+' คอลัมน์'+(hol?'\n• วันหยุด '+hol+' คอลัมน์':'')+'\n• บันทึกขาด/ลา/สาย '+marked+' รายการ\n\nลบแล้วกู้คืนไม่ได้ (รายวิชายังอยู่)'))return;
  if(!confirm('ยืนยันอีกครั้ง: ลบตารางทั้งหมดจริงหรือไม่?'))return;
  _ag.data={cols:[],marks:{},nextId:1};
  _agRender();_agScheduleSave();
  toast('ลบตารางทั้งหมดแล้ว','ok');
}
function _agClearMarks(cid){var m=_ag.data.marks;Object.keys(m).forEach(function(sid){delete m[sid][cid];if(!Object.keys(m[sid]).length)delete m[sid];});}
function _agMarkCount(cid){var m=_ag.data.marks;return Object.keys(m).filter(function(sid){return m[sid][cid];}).length;}
function _agSaveCol(cid){
  var date=document.getElementById('ag-cd').value;if(!date){toast('กรุณาเลือกวันที่','warn');return;}
  var d=_ag.data;
  if(_agTy==='hol'){
    var name=document.getElementById('ag-hn').value.trim();
    if(!name){toast('กรุณากรอกชื่อวันหยุด','warn');return;}
    if(cid){
      var c=d.cols.filter(function(x){return x.id===cid;})[0];if(!c)return;
      var mk=c.hol?0:_agMarkCount(cid);
      if(mk&&!confirm('เปลี่ยนเป็นวันหยุด? บันทึกขาด/ลา/สาย '+mk+' คนในคอลัมน์นี้จะหายไป'))return;
      _agClearMarks(cid);c.hol=name;c.date=date;delete c.n;
    }else{
      var ds=_agHolDates();
      if(!ds.length){toast('ไม่มีวันที่ตรงกับวันที่เลือก','warn');return;}
      var byDate={};d.cols.forEach(function(x){byDate[x.date]=x;});
      var lost=0;ds.forEach(function(x){var e=byDate[x];if(e&&!e.hol)lost+=_agMarkCount(e.id);});
      if(lost&&!confirm('บางวันมีบันทึกเช็คชื่อแล้ว ('+lost+' รายการ) จะหายไปเมื่อเปลี่ยนเป็นวันหยุด ยืนยัน?'))return;
      ds.forEach(function(x){var e=byDate[x];
        if(e){_agClearMarks(e.id);e.hol=name;delete e.n;}
        else d.cols.push({id:'c'+(d.nextId++),date:x,hol:name});});
    }
    _agSortCols();_agCloseModal();_agRender();_agScheduleSave();
    return;
  }
  var n=parseInt(document.getElementById('ag-cn').value)||1;
  if(cid){d.cols.filter(function(x){return x.id===cid;}).forEach(function(c){c.date=date;delete c.hol;if(n>1)c.n=n;else delete c.n;});}
  else{var nc={id:'c'+(d.nextId++),date:date};if(n>1)nc.n=n;d.cols.push(nc);}
  _agSortCols();_agCloseModal();_agRender();_agScheduleSave();
}
function _agClearCol(cid){
  var m=_ag.data.marks;Object.keys(m).forEach(function(sid){delete m[sid][cid];if(!Object.keys(m[sid]).length)delete m[sid];});
  _agCloseModal();_agRender();_agScheduleSave();
}
function _agDeleteCol(cid){
  var d=_ag.data,i=d.cols.findIndex(function(x){return x.id===cid;}),marked=Object.keys(d.marks).filter(function(sid){return d.marks[sid][cid];}).length;
  if(!confirm((d.cols[i]&&d.cols[i].hol?'ลบวันหยุด "'+d.cols[i].hol+'" ':'ลบชั่วโมงที่ '+_agHrLabel(i))+' ?'+(marked?'\n\n⚠️ มีบันทึกขาด/ลา/สาย '+marked+' คนในคอลัมน์นี้ที่จะหายไป':'')))return;
  d.cols.splice(i,1);Object.keys(d.marks).forEach(function(sid){delete d.marks[sid][cid];if(!Object.keys(d.marks[sid]).length)delete d.marks[sid];});
  _agCloseModal();_agRender();_agScheduleSave();
}
/* ---------- ส่งออก: ฟอร์มพิมพ์ตามแบบของโรงเรียน ---------- */
function _agHeadInfo(){
  var sub=_agCur()||{name:'',code:''};
  var school=(typeof lsGet==='function'&&lsGet('school_name'))||'โรงเรียนบ้านฉางกาญจนกุลวิทยา';
  var cols=_ag.data.cols,term=DB.currentTerm||1,yr=new Date().getFullYear();
  if(cols.length){var f=_agDateObj(cols[0].date);yr=f.getFullYear();if(term===2&&f.getMonth()<=3)yr--;}
  return {school:school,sub:sub,term:term,year:yr+543};
}
function _agExportPDF(){
  if(!isPremium()){showUpgradeModal('Export เช็คชื่อ เฉพาะแพลน Premium 🔒');return;}
  var d=_ag.data;if(!d||!d.cols.length){toast('ยังไม่มีชั่วโมงเรียน','warn');return;}
  var I=_agHeadInfo(),cols=d.cols,stus=_agStudents(),gb=_agBands();
  var HWm=4.9,b='border:1px solid #000;',td=b+'text-align:center;font-size:8.5pt;padding:0;height:5.3mm;line-height:1.1;',cw='width:'+HWm+'mm;min-width:'+HWm+'mm;max-width:'+HWm+'mm;';
  var grp=function(arr,keyf){var o=[];arr.forEach(function(c){var k=keyf(c);if(o.length&&o[o.length-1].k===k)o[o.length-1].n++;else o.push({k:k,n:1});});return o;};
  // แบ่งคอลัมน์เป็นหลายหน้าตามความกว้างกระดาษ: ทุกหน้าใส่หัวเรื่อง + คอลัมน์ซ้าย (เลขที่/เลขประจำตัว/ชื่อ) ซ้ำ หน้าสุดท้ายมีช่องรวม ม ส ป ก ข
  var AVAIL=98,SUMW=0; // ฟอร์มโรงเรียน A4 แนวตั้ง: 20 ชั่วโมง/หน้า + ช่องรวม 5 ช่อง (กันที่ไว้ให้ทุกหน้า)
  var colW=function(i){var c=cols[i];return (c.hol&&gb[c.id]&&gb[c.id].n===1)?HWm*2:HWm;};
  var wOf=function(a){var t=0;a.forEach(function(i){t+=colW(i);});return t;};
  var chunks=[],cur=[],w=0;
  cols.forEach(function(c,i){var wi=colW(i);if(cur.length&&w+wi>AVAIL){chunks.push(cur);cur=[];w=0;}cur.push(i);w+=wi;});
  chunks.push(cur);
  var last=chunks[chunks.length-1];
  if(wOf(last)+SUMW>AVAIL){
    var half=wOf(last)/2,l1=[],l2=[],acc=0;
    last.forEach(function(i){if(acc<half){l1.push(i);acc+=colW(i);}else l2.push(i);});
    if(!l2.length)l2.unshift(l1.pop());
    chunks[chunks.length-1]=l1;chunks.push(l2);
  }
  // แบ่งแถวนักเรียนเป็นช่วง ๆ ให้แต่ละหน้าพอดี (ช่วงสุดท้ายเผื่อที่ให้ช่องลงชื่อ)
  var RMAX=42,RLAST=40,nS=stus.length,blocks=[],nBl=1;
  while((nBl-1)*RMAX+RLAST<nS)nBl++;
  if(nBl===1)blocks.push(stus.slice());
  else{var lastN=Math.min(RLAST,Math.ceil(nS/nBl)),rest=nS-lastN,per=Math.ceil(rest/(nBl-1)),q2=0;
    for(var bi2=0;bi2<nBl-1;bi2++){blocks.push(stus.slice(q2,Math.min(rest,q2+per)));q2+=per;}
    blocks.push(stus.slice(rest));}
  var nPg=chunks.length*blocks.length;
  var localBands=function(sub){var m={},i=0;while(i<sub.length){if(sub[i].hol){var j=i;while(j+1<sub.length&&sub[j+1].hol&&sub[j+1].hol===sub[i].hol)j++;m[sub[i].id]={n:j-i+1,name:sub[i].hol};for(var k=i+1;k<=j;k++)m[sub[k].id]={skip:1};i=j+1;}else i++;}return m;};
  var pageList=[];
  chunks.forEach(function(ix,ci){blocks.forEach(function(bs,bi){pageList.push({ix:ix,bs:bs,ci:ci,bi:bi});});});
  var pages=pageList.map(function(pg,pi){
    var ix=pg.ix,bstus=pg.bs,isLastCol=pg.ci===chunks.length-1,isLast=pi===nPg-1;
    var sub=ix.map(function(i){return cols[i];}),bands=localBands(sub);
    var cwf=function(c){return (c.hol&&bands[c.id]&&bands[c.id].n===1)?'width:'+(HWm*2)+'mm;min-width:'+(HWm*2)+'mm;max-width:'+(HWm*2)+'mm;':cw;};
    var mo=grp(sub,function(c){return _agDateObj(c.date).getMonth()+1;}).map(function(g){return '<th colspan="'+g.n+'" style="'+b+'">'+g.k+'</th>';}).join('');
    var wk=grp(sub,function(c){return _agWeekNo(c.date);}).map(function(g){return '<th colspan="'+g.n+'" style="'+b+'">'+g.k+'</th>';}).join('');
    var dy=sub.map(function(c){return '<th style="'+b+cwf(c)+'">'+_agDateObj(c.date).getDate()+'</th>';}).join('');
    var hr=sub.map(function(c,k){return '<th style="'+b+cwf(c)+'padding:0;">'+_agHrCell(ix[k],'6mm','6pt')+'</th>';}).join('');
    var rows=bstus.map(function(s,ri){
      var t=_agTotals(s.id);
      return '<tr><td style="'+td+'">'+escapeHtml(String(stuNo(s)||''))+'</td><td style="'+td+'">'+escapeHtml(String(s.id))+'</td><td style="'+td+'text-align:left;padding-left:1mm;white-space:nowrap;overflow:hidden;">'+escapeHtml(s.name)+'</td><td style="'+b+'"></td>'
       +sub.map(function(c){
         if(c.hol){var bd=bands[c.id];if(ri>0||bd.skip)return '';return '<td colspan="'+bd.n+'" rowspan="'+bstus.length+'" style="'+b+'background:#E5E7EB;text-align:center;vertical-align:middle;font-size:8.5pt;font-weight:700;line-height:1.2;padding:0.5mm;">'+escapeHtml(bd.name)+'</td>';}
         var m=_agMark(s.id,c.id);return '<td style="'+td+(m==='p'?'':'color:#DC2626;font-weight:700;')+'">'+_AG_SYM[m]+'</td>';}).join('')
       +(isLastCol?['p','l','s','k','x'].map(function(k){return '<td style="'+td+'">'+t[k]+'</td>';}).join(''):'')+'</tr>';
    }).join('');
    return '<div'+(isLast?'':' style="page-break-after:always;"')+'>'
     +'<h3>แบบบันทึกเวลาเรียน '+escapeHtml(I.school)+' &nbsp; ภาคเรียนที่ '+I.term+' / '+I.year+'</h3>'
     +'<div class="s">ชั้น '+escapeHtml(_ag.room)+' &nbsp; รายวิชา '+escapeHtml(I.sub.name)+(nPg>1?' &nbsp; (หน้า '+(pi+1)+'/'+nPg+')':'')+'</div>'
     +'<table style="width:'+(nPg>1?'auto':'99.4%')+';"><thead>'
     +'<tr><th rowspan="4" style="'+b+'width:7mm;">เลขที่</th><th rowspan="4" style="'+b+'width:14mm;">เลข<br>ประจำตัว</th><th rowspan="4" style="'+b+'width:38mm;">ชื่อ - สกุล</th><th style="'+b+'text-align:right;padding-right:0.8mm;width:11mm;">เดือน</th>'+mo+(isLastCol?'<th colspan="5" rowspan="3" style="'+b+'">รวม</th>':'')+'</tr>'
     +'<tr><th style="'+b+'text-align:right;padding-right:0.8mm;">สัปดาห์ที่</th>'+wk+'</tr>'
     +'<tr><th style="'+b+'text-align:right;padding-right:0.8mm;">วันที่</th>'+dy+'</tr>'
     +'<tr><th style="'+b+'text-align:right;padding-right:0.8mm;">ชั่วโมงที่</th>'+hr+(isLastCol?['ม','ส','ป','ก','ข'].map(function(x){return '<th style="'+b+'width:4.8mm;">'+x+'</th>';}).join(''):'')+'</tr>'
     +'</thead><tbody>'+rows+'</tbody></table>'
     +(isLast?'<div style="margin-top:'+(sigGet()?'8':'5')+'mm;font-size:8.5pt;text-align:right;">'+_sigSignHTML(1)+'</div>':'')
     +'</div>';
  }).join('');
  var html='<!DOCTYPE html><html><head><meta charset="UTF-8">'+_SARABUN_LINK+'<title>แบบบันทึกเวลาเรียน</title><style>@page{size:A4 portrait;margin:7mm;}body{font-family:Sarabun,"TH Sarabun New",sans-serif;color:#000;margin:0;}h3{text-align:center;margin:0 0 2px;font-size:12pt;}.s{text-align:center;font-size:11pt;margin:0 0 5px;}table{border-collapse:collapse;}thead{display:table-header-group;}tr{page-break-inside:avoid;}th{font-size:8pt;font-weight:700;padding:0;line-height:1.15;white-space:nowrap;}</style></head><body>'
   +pages+'</body></html>';
  var w=window.open('','_blank','width=1100,height=800');if(!w){toast('กรุณาอนุญาต Popup เพื่อพิมพ์','warn');return;}
  w.document.write(html);w.document.close();_winPrintWithFont(w,500);
}
function _agExportExcel(){
  if(!isPremium()){showUpgradeModal('Export เช็คชื่อ เฉพาะแพลน Premium 🔒');return;}
  var d=_ag.data;if(!d||!d.cols.length){toast('ยังไม่มีชั่วโมงเรียน','warn');return;}
  if(typeof XLSX==='undefined'){toast('ไม่พบไลบรารี Excel','err');return;}
  var I=_agHeadInfo(),cols=d.cols,stus=_agStudents(),nc=cols.length,bands=_agBands();
  var aoa=[];
  aoa.push(['แบบบันทึกเวลาเรียน '+I.school+'  ภาคเรียนที่ '+I.term+' / '+I.year]);
  aoa.push(['ชั้น '+_ag.room+'  รายวิชา '+I.sub.name+'  รหัสวิชา '+(I.sub.code||'')]);
  aoa.push([]);
  var pad=['','',''];
  aoa.push(['เลขที่','เลขประจำตัว','ชื่อ - สกุล','เดือน'].concat(cols.map(function(c){return _agDateObj(c.date).getMonth()+1;})).concat(['รวม','','','','','']));
  aoa.push(pad.concat(['สัปดาห์ที่']).concat(cols.map(function(c){return _agWeekNo(c.date);})));
  aoa.push(pad.concat(['วันที่']).concat(cols.map(function(c){return _agDateObj(c.date).getDate();})));
  aoa.push(pad.concat(['ชั่วโมงที่']).concat(cols.map(function(c,i){return _agHrLabel(i);})).concat(['ม','ส','ป','ก','ข','ร้อยละ']));
  stus.forEach(function(s,ri){var t=_agTotals(s.id);
    aoa.push([stuNo(s)||'',s.id,s.name,''].concat(cols.map(function(c){if(c.hol){var bd=bands[c.id];return (ri===0&&!bd.skip)?bd.name:'';}return _AG_SYM[_agMark(s.id,c.id)];})).concat([t.p,t.l,t.s,t.k,t.x,_agHours()?Math.round(((t.p+t.l)/_agHours())*1000)/10:'']));});
  var ws=XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols']=[{wch:6},{wch:12},{wch:30},{wch:10}].concat(cols.map(function(){return {wch:5};})).concat([{wch:5},{wch:5},{wch:5},{wch:5},{wch:5},{wch:8}]);
  ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:4+nc+5}},{s:{r:1,c:0},e:{r:1,c:4+nc+5}}];
  if(stus.length)cols.forEach(function(c,i){var bd=c.hol&&bands[c.id];if(bd&&!bd.skip)ws['!merges'].push({s:{r:7,c:4+i},e:{r:7+stus.length-1,c:4+i+bd.n-1}});});
  var wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'เช็คชื่อ');
  var safe=function(x){return String(x).replace(/[\\\/:*?"<>|]/g,'-');};
  XLSX.writeFile(wb,'เช็คชื่อ_'+safe(_ag.room)+'_'+safe(I.sub.code||I.sub.name)+'_เทอม'+I.term+'.xlsx');
}

/* ===== STUDENT FILTER ===== */
var _sfPct=60,_sfScore=0,_sfGrade=0,_sfRoom='all',_sfMode='below',_sfType='pct';
function openStudentFilter(){
  if(!document.getElementById('sf-ov')) _sfBuild();
  var ov=document.getElementById('sf-ov');ov.style.display='flex';
  var dd=document.getElementById('sf-room-dd');
  if(dd){dd.innerHTML='<option value="all">ทุกห้อง</option>'+DB.rooms.map(function(r){return '<option value="'+r+'">'+r+'</option>';}).join('');dd.value=_sfRoom;}
  var sfTi=document.getElementById('sf-title');if(sfTi){var t=DB.currentTerm||1;sfTi.textContent='🔍 คัดกรองนักเรียนตามคะแนน · '+(t===1?'☀️ เทอม 1':'🍂 เทอม 2');}
  _sfRun();
}
function _sfBuild(){
  var ov=document.createElement('div');ov.id='sf-ov';
  ov.style.cssText='display:none;position:fixed;inset:0;z-index:9997;background:#F1F5F9;flex-direction:column;font-family:Sarabun,sans-serif;';
  var hd=document.createElement('div');hd.style.cssText='background:#fff;border-bottom:1.5px solid #E2E8F0;padding:12px 14px;display:flex;align-items:center;gap:8px;flex-shrink:0;';
  var cl=document.createElement('button');cl.style.cssText='width:34px;height:34px;border-radius:50%;border:1.5px solid #E2E8F0;background:#F8FAFC;cursor:pointer;font-size:16px;';cl.innerHTML='✕';cl.onclick=function(){ov.style.display='none';};
  var ti=document.createElement('div');ti.style.cssText='font-size:15px;font-weight:800;color:#0F172A;flex:1;';ti.textContent='🔍 คัดกรองนักเรียนตามคะแนน';ti.id='sf-title';
  hd.appendChild(cl);hd.appendChild(ti);ov.appendChild(hd);
  var ctrl=document.createElement('div');ctrl.style.cssText='background:#fff;padding:12px 14px;border-bottom:1.5px solid #E2E8F0;display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;flex-shrink:0;';
  function mkG(lbl){var g=document.createElement('div');g.style.cssText='display:flex;flex-direction:column;gap:4px;';var l=document.createElement('div');l.style.cssText='font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;';l.textContent=lbl;g.appendChild(l);return g;}
  function chip(txt,act){var b=document.createElement('button');b.style.cssText='padding:7px 13px;border-radius:20px;border:1.5px solid '+(act?'#F59E0B':'#E2E8F0')+';font-size:12px;font-weight:700;cursor:pointer;background:'+(act?'#F59E0B':'#fff')+';color:'+(act?'#fff':'#475569')+';font-family:Sarabun,sans-serif;';b.textContent=txt;return b;}
  var rg=mkG('ห้อง');var rdd=document.createElement('select');rdd.id='sf-room-dd';rdd.style.cssText='padding:7px 10px;border:1.5px solid #E2E8F0;border-radius:10px;font-size:13px;font-family:Sarabun,sans-serif;background:#F8FAFC;cursor:pointer;';rdd.onchange=function(){_sfRoom=this.value;_sfRun();};rg.appendChild(rdd);ctrl.appendChild(rg);
  var mg=mkG('แสดงนักเรียน');mg.id='sf-mode-group';var mw=document.createElement('div');mw.style.cssText='display:flex;gap:6px;';
  [['below','ต่ำกว่า'],['above','สูงกว่า']].forEach(function(p){var b=chip(p[1],_sfMode===p[0]);b.dataset.mode=p[0];b.onclick=function(){_sfMode=this.dataset.mode;mw.querySelectorAll('button').forEach(function(x){var a=x.dataset.mode===_sfMode;x.style.background=a?'#F59E0B':'#fff';x.style.borderColor=a?'#F59E0B':'#E2E8F0';x.style.color=a?'#fff':'#475569';});_sfRun();};mw.appendChild(b);});mg.appendChild(mw);ctrl.appendChild(mg);
  var tg=mkG('เงื่อนไข');var tw=document.createElement('div');tw.style.cssText='display:flex;gap:6px;';
  var ppanel,spanel;
  [['pct','%'],['score','คะแนน'],['grade','เกรด']].forEach(function(p){var b=chip(p[1],_sfType===p[0]);b.dataset.type=p[0];b.onclick=function(){_sfType=this.dataset.type;tw.querySelectorAll('button').forEach(function(x){var a=x.dataset.type===_sfType;x.style.background=a?'#F59E0B':'#fff';x.style.borderColor=a?'#F59E0B':'#E2E8F0';x.style.color=a?'#fff':'#475569';});if(ppanel)ppanel.style.display=_sfType==='pct'?'flex':'none';if(spanel)spanel.style.display=_sfType==='score'?'flex':'none';var gp=document.getElementById('sf-grade-panel');if(gp)gp.style.display=_sfType==='grade'?'flex':'none';_sfRun();};tw.appendChild(b);});tg.appendChild(tw);ctrl.appendChild(tg);
  var pg=mkG('เปอร์เซ็นต์');pg.style.display='flex';var pw=document.createElement('div');pw.style.cssText='display:flex;gap:6px;flex-wrap:wrap;align-items:center;';
  [50,60,70,80,90].forEach(function(p){var b=chip(p+'%',_sfPct===p);b.dataset.pct=p;b.onclick=function(){_sfPct=parseInt(this.dataset.pct);pw.querySelectorAll('[data-pct]').forEach(function(x){var a=parseInt(x.dataset.pct)===_sfPct;x.style.background=a?'#F59E0B':'#fff';x.style.borderColor=a?'#F59E0B':'#E2E8F0';x.style.color=a?'#fff':'#475569';});pci.value='';_sfRun();};pw.appendChild(b);});
  var pci=document.createElement('input');pci.type='number';pci.min='0';pci.max='100';pci.placeholder='?';pci.style.cssText='width:48px;padding:7px 8px;border:1.5px solid #E2E8F0;border-radius:10px;font-size:13px;font-weight:700;text-align:center;font-family:Sarabun,sans-serif;';pci.oninput=function(){var v=parseInt(this.value);if(!isNaN(v)&&v>=0&&v<=100){_sfPct=v;pw.querySelectorAll('[data-pct]').forEach(function(x){x.style.background='#fff';x.style.borderColor='#E2E8F0';x.style.color='#475569';});_sfRun();}};pw.appendChild(pci);pg.appendChild(pw);ctrl.appendChild(pg);ppanel=pg;
  var sg=mkG('คะแนน');sg.style.display='none';var sw=document.createElement('div');sw.style.cssText='display:flex;gap:6px;flex-wrap:wrap;align-items:center;';
  [20,40,60,80].forEach(function(sc){var b=chip(sc+' คะแนน',_sfScore===sc);b.dataset.sc=sc;b.onclick=function(){_sfScore=parseInt(this.dataset.sc);sw.querySelectorAll('[data-sc]').forEach(function(x){var a=parseInt(x.dataset.sc)===_sfScore;x.style.background=a?'#F59E0B':'#fff';x.style.borderColor=a?'#F59E0B':'#E2E8F0';x.style.color=a?'#fff':'#475569';});sci.value='';_sfRun();};sw.appendChild(b);});
  var sci=document.createElement('input');sci.type='number';sci.min='0';sci.placeholder='กรอก';sci.style.cssText='width:60px;padding:7px 8px;border:1.5px solid #E2E8F0;border-radius:10px;font-size:13px;font-weight:700;text-align:center;font-family:Sarabun,sans-serif;';sci.oninput=function(){var v=parseFloat(this.value);if(!isNaN(v)&&v>=0){_sfScore=v;sw.querySelectorAll('[data-sc]').forEach(function(x){x.style.background='#fff';x.style.borderColor='#E2E8F0';x.style.color='#475569';});_sfRun();}};sw.appendChild(sci);sg.appendChild(sw);ctrl.appendChild(sg);spanel=sg;

  // grade panel
  var gpanel=document.createElement('div');gpanel.id='sf-grade-panel';gpanel.style.cssText='display:none;flex-direction:column;gap:4px;';
  var gl=document.createElement('div');gl.style.cssText='font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;';gl.textContent='เลือกเกรด';
  var gw=document.createElement('div');gw.style.cssText='display:flex;gap:6px;flex-wrap:wrap;';
  [[4,'4 ดีเยี่ยม'],[3.5,'3.5'],[3,'3 ดี'],[2.5,'2.5'],[2,'2 ปานกลาง'],[1.5,'1.5'],[1,'1 ผ่าน'],[0,'0 ไม่ผ่าน']].forEach(function(gr){
    var b=chip('เกรด '+gr[0],_sfGrade===gr[0]);b.dataset.gr=gr[0];b.title=gr[1];
    b.onclick=function(){
      _sfGrade=parseFloat(this.dataset.gr);
      gw.querySelectorAll('[data-gr]').forEach(function(x){
        var a=parseFloat(x.dataset.gr)===_sfGrade;
        x.style.background=a?'#7C3AED':'#fff';x.style.borderColor=a?'#7C3AED':'#E2E8F0';x.style.color=a?'#fff':'#475569';
      });_sfRun();
    };
    gw.appendChild(b);
  });
  gpanel.appendChild(gl);gpanel.appendChild(gw);ctrl.appendChild(gpanel);

  ov.appendChild(ctrl);
  var sm=document.createElement('div');sm.id='sf-summary';sm.style.cssText='padding:10px 14px;background:#FEF3C7;border-bottom:1.5px solid #FCD34D;font-size:13px;color:#92400E;font-weight:600;display:none;flex-shrink:0;';ov.appendChild(sm);
  var list=document.createElement('div');list.id='sf-list';list.style.cssText='flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:10px 12px 80px;';ov.appendChild(list);
  var ex=document.createElement('button');ex.style.cssText='position:fixed;bottom:16px;right:16px;padding:12px 20px;background:#D97706;color:#fff;border:none;border-radius:14px;font-size:14px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;z-index:10;';ex.innerHTML='📋 คัดลอกรายชื่อ';ex.onclick=_sfCopy;ov.appendChild(ex);
  document.body.appendChild(ov);
}
function _sfRun(){
  var sm=document.getElementById('sf-summary');var list=document.getElementById('sf-list');if(!list)return;
  var results=[];
  DB.students.forEach(function(s){
    if(_sfRoom!=='all'&&s.room!==_sfRoom)return;
    if(s.status&&s.status!=='active')return; // ข้ามนักเรียนที่ลาออก/ย้ายออก
    var hws=termHWs().filter(function(h){return !h.room||h.room===s.room;});
    if(!hws.length)return;
    var totalMax=hws.reduce(function(sum,h){return sum+(h.maxScore||100);},0);
    var totalScore=0;var done=0;
    hws.forEach(function(h){var sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,s.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];if(sub){done++;totalScore+=(sub.score!==null&&sub.score!==undefined)?Number(sub.score):(h.maxScore||100);}});
    var pct=totalMax>0?Math.round(totalScore/totalMax*100):0;
    var gv=totalMax>=100?calcGrade(pct):null;
    var ok=_sfType==='grade'?(gv!==null&&gv===_sfGrade):_sfType==='score'?(_sfMode==='below'?totalScore<_sfScore:totalScore>=_sfScore):(_sfMode==='below'?pct<_sfPct:pct>=_sfPct);
    if(ok)results.push({s:s,totalScore:totalScore,totalMax:totalMax,pct:pct,done:done,total:hws.length});
  });
  results.sort(function(a,b){return _sfMode==='below'?a.pct-b.pct:b.pct-a.pct;});
  var condTxt=_sfType==='grade'?(_sfMode==='below'?'เกรดต่ำกว่า '+_sfGrade:'เกรดสูงกว่าหรือเท่ากับ '+_sfGrade):_sfType==='score'?(_sfMode==='below'?'ต่ำกว่า '+_sfScore+' คะแนน':'สูงกว่า '+_sfScore+' คะแนน'):(_sfMode==='below'?'ต่ำกว่า '+_sfPct+'%':'สูงกว่า '+_sfPct+'%');
  if(sm){sm.style.display='block';sm.innerHTML=results.length?'พบ <b>'+results.length+' คน</b> ที่คะแนน<b>'+condTxt+'</b>':'✅ ไม่พบนักเรียนตามเงื่อนไขนี้';}
  list.innerHTML='';
  if(!results.length){list.innerHTML='<div style="text-align:center;padding:40px;color:#94A3B8;font-size:14px;">✅ ไม่พบนักเรียนตามเงื่อนไขนี้</div>';return;}
  results.forEach(function(r,i){var bc=r.pct<50?'#FFF5F5':r.pct<75?'#FFFBEB':'#F0FDF4';var bc2=r.pct<50?'#FCA5A5':r.pct<75?'#FCD34D':'#86EFAC';var pc=r.pct<50?'#DC2626':r.pct<75?'#D97706':'#16A34A';var rbc=r.pct<50?'#FEE2E2;color:#DC2626':r.pct<75?'#FEF3C7;color:#B45309':'#DCFCE7;color:#15803D';
    var card=document.createElement('div');card.style.cssText='background:'+bc+';border:1.5px solid '+bc2+';border-radius:14px;padding:14px 16px;margin-bottom:10px;display:flex;align-items:center;gap:12px;';
    var stLblSF={'withdrawn':'⛔ ลาออก','transferred':'🔄 ย้ายออก','leave':'💤 ลาพัก'};
    var sfIsOut=r.s.status&&r.s.status!=='active';
    var sfStBadge=sfIsOut?'<span style="background:#FEE2E2;color:#DC2626;font-size:10px;font-weight:700;padding:1px 8px;border-radius:20px;margin-left:6px;vertical-align:middle;">'+(stLblSF[r.s.status]||r.s.status)+'</span>':'';
    if(sfIsOut){card.style.opacity='0.5';card.style.textDecoration='line-through';card.style.background='#F8FAFC';card.style.borderColor='#CBD5E1';}
    card.innerHTML='<div style="width:28px;height:28px;border-radius:50%;background:'+(sfIsOut?'#94A3B8':rbc)+';display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;flex-shrink:0;">'+(i+1)+'</div><div style="flex:1;min-width:0;"><div style="font-size:14px;font-weight:700;color:'+(sfIsOut?'#94A3B8':'#0F172A')+';overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+r.s.name+sfStBadge+'</div><div style="font-size:12px;color:#64748B;margin-top:2px;">'+r.s.id+' · ห้อง '+r.s.room+' · ส่ง '+r.done+'/'+r.total+' ชิ้น</div><div style="margin-top:6px;background:#E2E8F0;border-radius:6px;height:6px;overflow:hidden;"><div style="width:'+r.pct+'%;height:100%;border-radius:6px;background:'+pc+';"></div></div></div><div style="text-align:right;flex-shrink:0;"><div style="font-size:18px;font-weight:800;color:#0F172A;">'+r.totalScore+'</div><div style="font-size:11px;color:#94A3B8;">จาก '+r.totalMax+'</div><div style="padding:3px 10px;border-radius:20px;font-size:13px;font-weight:800;background:'+rbc+';">'+r.pct+'%</div><div style="margin-top:4px;padding:2px 10px;border-radius:20px;font-size:15px;font-weight:900;color:'+(r.totalMax>=100?gradeColor(calcGrade(r.pct)):'#64748B')+';background:'+(r.totalMax>=100?gradeBg(calcGrade(r.pct)):'#F1F5F9')+';">'+(r.totalMax>=100?'เกรด '+calcGrade(r.pct):'ยังไม่ถึง 100')+'</div></div>';
    list.appendChild(card);
  });
}
function _sfCopy(){var cards=[].slice.call(document.querySelectorAll('#sf-list > div'));if(!cards.length){toast('ไม่มีรายชื่อ','warn');return;}var sep='\n';var lines=cards.map(function(c,i){var d=c.querySelector('div:nth-child(2)');return (i+1)+'. '+(d?d.textContent.trim().replace(/\s+/g,' ').substring(0,60):'');});navigator.clipboard?navigator.clipboard.writeText(lines.join(sep)).then(function(){toast('คัดลอก '+lines.length+' รายการ ✅');}).catch(function(){toast('ไม่สำเร็จ','err');}):toast('ไม่รองรับ','warn');}


var _stuStatusMap={'active':'✅ ปกติ','withdrawn':'⛔ ลาออก','transferred':'🔄 ย้ายออก','leave':'💤 ลาพัก'};
async function updateStudentStatus(sid,ns){var s=DB.students.find(function(x){return x.id===sid;});if(!s)return;s.status=ns;if(USE_SUPABASE){const tid=CURRENT_TEACHER?CURRENT_TEACHER.id:'';const _old=s._oldStatus;try{const _r=await SB.from('students').update({status:ns}).eq('id',sid).eq('teacher_id',tid);if(_r.error)throw _r.error;toast('อัพเดต '+s.name+' ✅');}catch(e){toast('บันทึกสถานะไม่สำเร็จ: '+(e.message||e),'err');}}if(typeof _gsRender==='function')_gsRender();try{renderManage();var _rt=document.getElementById('room-stu-modal-title'),_rm=document.getElementById('room-stu-modal');if(_rt&&_rm&&_rm.style.display!=='none'){var _rn=_rt.textContent.replace('🏫 ','');document.getElementById('room-stu-modal-count').textContent=_roomCountTxt(_rn);filterRoomModal();}}catch(e){}}
function openStatusMenu(sid){var ex=document.getElementById('_smov');if(ex)ex.remove();var s=DB.students.find(function(x){return x.id===sid;});if(!s)return;var ov=document.createElement('div');ov.id='_smov';ov.style.cssText='position:fixed;inset:0;z-index:99998;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:20px;';var box=document.createElement('div');box.style.cssText='background:#fff;border-radius:18px;padding:20px;min-width:240px;max-width:300px;width:100%;font-family:Sarabun,sans-serif;';var ti=document.createElement('div');ti.style.cssText='font-size:15px;font-weight:800;color:#0F172A;margin-bottom:12px;';ti.textContent='สถานะ: '+s.name;box.appendChild(ti);[['active','✅ ปกติ','#DCFCE7','#15803D'],['leave','💤 ลาพัก','#FEF3C7','#B45309'],['transferred','🔄 ย้ายออก','#DBEAFE','#1D4ED8'],['withdrawn','⛔ ลาออก','#FEE2E2','#DC2626']].forEach(function(opt){var btn=document.createElement('button');btn.style.cssText='width:100%;padding:10px 14px;margin-bottom:8px;border:'+(s.status===opt[0]?'2.5px solid '+opt[3]:'1.5px solid transparent')+';border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;background:'+opt[2]+';color:'+opt[3]+';text-align:left;';btn.textContent=opt[1];btn.onclick=function(){updateStudentStatus(sid,opt[0]);ov.remove();};box.appendChild(btn);});var cx=document.createElement('button');cx.style.cssText='width:100%;padding:10px;border:none;border-radius:10px;font-size:13px;cursor:pointer;font-family:Sarabun,sans-serif;background:#F1F5F9;color:#64748B;font-weight:600;';cx.textContent='ยกเลิก';cx.onclick=function(){ov.remove();};box.appendChild(cx);ov.appendChild(box);ov.onclick=function(e){if(e.target===ov)ov.remove();};document.body.appendChild(ov);}


function calcGrade(pct){if(pct>=80)return 4;if(pct>=75)return 3.5;if(pct>=70)return 3;if(pct>=65)return 2.5;if(pct>=60)return 2;if(pct>=55)return 1.5;if(pct>=50)return 1;return 0;}
function gradeColor(g){if(g>=3.5)return'#16A34A';if(g>=2.5)return'#2563EB';if(g>=1.5)return'#F59E0B';if(g>=1)return'#EA580C';return'#DC2626';}
function gradeBg(g){if(g>=3.5)return'#DCFCE7';if(g>=2.5)return'#DBEAFE';if(g>=1.5)return'#FEF3C7';if(g>=1)return'#FFEDD5';return'#FEE2E2';}

function renderGradeTab(){
  var rooms=DB.rooms.slice().sort();
  if(!rooms.length) return '<div style="text-align:center;padding:40px;color:#94A3B8;font-size:14px;">ยังไม่มีห้องเรียน</div>';
  setTimeout(function(){document.querySelectorAll('.grb').forEach(function(b){b.onclick=function(){openGradeStats(this.dataset.r);};});},50);
  return '<div style="padding:8px 0;">'
    +rooms.map(function(room){
      var stus=DB.students.filter(function(s){return s.room===room;});
      var activeStus=stus.filter(function(s){return !s.status||s.status==='active';});
      var hws=termHWs().filter(function(h){return !h.room||h.room===room;});
      var totalMax=hws.reduce(function(s,h){return s+(h.maxScore||100);},0);
      var hasGrade=totalMax>=100;
      return '<button data-r="'+room+'" class="grb" style="width:100%;text-align:left;padding:14px 16px;margin-bottom:10px;background:#fff;border:1.5px solid #E2E8F0;border-radius:14px;cursor:pointer;font-family:Sarabun,sans-serif;display:flex;align-items:center;gap:12px;box-shadow:0 1px 4px rgba(0,0,0,.04);">'
        +'<div style="font-size:28px;">🏫</div>'
        +'<div style="flex:1;">'
        +'<div style="font-size:15px;font-weight:800;color:#0F172A;">'+room+'</div>'
        +'<div style="font-size:12px;color:#64748B;margin-top:2px;">'+activeStus.length+' คน (active) · คะแนนเต็มรวม '+totalMax+(hasGrade?' · ✅ พร้อมดูเกรด':' · ⚠️ คะแนนยังไม่ถึง 100')+'</div>'
        +'</div>'
        +'<div style="color:#94A3B8;font-size:18px;">›</div>'
        +'</button>';
    }).join('')
    +'</div>';
}

function openGradeStats(room){
  var stus=DB.students.filter(function(s){return s.room===room;});
  var hws=termHWs().filter(function(h){return !h.room||h.room===room;});
  var totalMax=hws.reduce(function(s,h){return s+(h.maxScore||100);},0);

  // คำนวณเกรดแต่ละคน
  var gradeCount={0:0,1:0,1.5:0,2:0,2.5:0,3:0,3.5:0,4:0};
  var gradeList=[4,3.5,3,2.5,2,1.5,1,0];
  var total=stus.length;
  stus.forEach(function(s){
    if(s.status&&s.status!=='active')return;
    var score=0;
    hws.forEach(function(h){
      var sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];
      if(sub)score+=(sub.score!==null&&sub.score!==undefined?Number(sub.score):(h.maxScore||100));
    });
    var pct=totalMax>0?Math.round(score/totalMax*100):0;
    var g=totalMax>=100?calcGrade(pct):null;
    if(g!==null) gradeCount[g]=(gradeCount[g]||0)+1;
  });
  var activeTotal=stus.filter(function(s){return !s.status||s.status==='active';}).length;
  var grade34=( gradeCount[3]||0)+(gradeCount[3.5]||0)+(gradeCount[4]||0);
  var pct34=activeTotal>0?Math.round(grade34/activeTotal*100):0;
  var maxCount=Math.max.apply(null,gradeList.map(function(g){return gradeCount[g]||0;}));

  var modal=document.getElementById('_gmov');
  if(!modal){modal=document.createElement('div');modal.id='_gmov';modal.style.cssText='position:fixed;inset:0;z-index:9990;background:rgba(0,0,0,.5);display:flex;align-items:flex-start;justify-content:center;padding:20px;overflow-y:auto;';document.body.appendChild(modal);}
  modal.onclick=function(e){if(e.target===modal)modal.style.display='none';};

  var gColors={4:'#16A34A',3.5:'#22C55E',3:'#2563EB',2.5:'#60A5FA',2:'#F59E0B',1.5:'#FB923C',1:'#EA580C',0:'#DC2626'};
  var html='<div style="background:#fff;border-radius:20px;width:100%;max-width:500px;padding:24px;font-family:Sarabun,sans-serif;margin:auto;">'
    +'<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;">'
    +'<div><div style="font-size:18px;font-weight:800;color:#0F172A;">📊 สถิติเกรด — '+room+'</div>'
    +'<div style="font-size:12px;color:#64748B;margin-top:2px;">นักเรียน '+activeTotal+' คน · คะแนนเต็มรวม '+totalMax+'</div></div>'
    +'<button id="_gmcl" style="width:34px;height:34px;border-radius:50%;border:1.5px solid #E2E8F0;background:#F8FAFC;cursor:pointer;font-size:16px;">✕</button>'
    +'</div>';

  if(totalMax<100){
    html+='<div style="text-align:center;padding:30px;color:#F59E0B;font-size:14px;">⚠️ คะแนนเต็มรวมยังไม่ถึง 100 ยังไม่สามารถคำนวณเกรดได้</div></div>';
    modal.innerHTML=html;modal.style.display='flex';return;
  }

  // Bar chart
  html+='<div style="margin-bottom:20px;">';
  gradeList.forEach(function(g){
    var cnt=gradeCount[g]||0;
    var barPct=maxCount>0?Math.round(cnt/maxCount*100):0;
    var pctOfClass=activeTotal>0?Math.round(cnt/activeTotal*100):0;
    html+='<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">'
      +'<div style="width:44px;text-align:right;font-size:13px;font-weight:700;color:'+gColors[g]+';flex-shrink:0;">เกรด '+g+'</div>'
      +'<div style="flex:1;background:#F1F5F9;border-radius:6px;height:28px;overflow:hidden;">'
      +'<div style="width:'+barPct+'%;height:100%;background:'+gColors[g]+';border-radius:6px;display:flex;align-items:center;justify-content:flex-end;padding-right:6px;transition:width .3s;">'
      +(barPct>20?'<span style="color:#fff;font-size:12px;font-weight:700;">'+cnt+' คน</span>':'')
      +'</div></div>'
      +(barPct<=20?'<div style="font-size:12px;font-weight:700;color:'+gColors[g]+';width:50px;">'+cnt+' คน</div>':'<div style="width:50px;"></div>')
      +'<div style="width:36px;text-align:right;font-size:11px;color:#64748B;">'+pctOfClass+'%</div>'
      +'</div>';
  });
  html+='</div>';

  // Summary stats
  html+='<div style="background:#F8FAFC;border-radius:12px;padding:14px;display:grid;grid-template-columns:1fr 1fr;gap:10px;">'
    +'<div style="text-align:center;padding:10px;background:#DCFCE7;border-radius:10px;">'
    +'<div style="font-size:22px;font-weight:900;color:#16A34A;">'+pct34+'%</div>'
    +'<div style="font-size:11px;color:#15803D;margin-top:2px;">เกรด 3-4<br>('+grade34+' คน)</div></div>'
    +'<div style="text-align:center;padding:10px;background:#FEE2E2;border-radius:10px;">'
    +'<div style="font-size:22px;font-weight:900;color:#DC2626;">'+(gradeCount[0]||0)+'</div>'
    +'<div style="font-size:11px;color:#991B1B;margin-top:2px;">ไม่ผ่าน (เกรด 0)<br>('+(activeTotal>0?Math.round((gradeCount[0]||0)/activeTotal*100):0)+'%)</div></div>'
    +'</div>';

  // Grade distribution
  html+='<div style="margin-top:14px;"><div style="font-size:12px;font-weight:700;color:#64748B;margin-bottom:8px;">สัดส่วนแต่ละเกรด</div><div style="display:flex;border-radius:8px;overflow:hidden;height:20px;">';
  gradeList.slice().reverse().forEach(function(g){
    var cnt=gradeCount[g]||0;
    var pctBar=activeTotal>0?Math.round(cnt/activeTotal*100):0;
    if(pctBar>0) html+='<div style="width:'+pctBar+'%;background:'+gColors[g]+';height:100%;" title="เกรด '+g+': '+pctBar+'%"></div>';
  });
  html+='</div><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">';
  gradeList.slice().reverse().forEach(function(g){
    var pctBar=activeTotal>0?Math.round((gradeCount[g]||0)/activeTotal*100):0;
    if(pctBar>0||gradeCount[g]>0) html+='<span style="font-size:11px;padding:2px 8px;border-radius:10px;background:'+gColors[g]+'22;color:'+gColors[g]+';font-weight:700;">เกรด '+g+': '+pctBar+'%</span>';
  });
  html+='</div></div></div>';
  modal.innerHTML=html;modal.style.display='flex';
  var cl=document.getElementById('_gmcl');if(cl)cl.onclick=function(){modal.style.display='none';};
}


function openStatusList(statusKey){
  var labels={withdrawn:'⛔ ลาออก',transferred:'🔄 ย้ายออก',leave:'💤 ลาพัก'};
  var colors={withdrawn:'#DC2626',transferred:'#1D4ED8',leave:'#B45309'};
  var bgs={withdrawn:'#FEE2E2',transferred:'#DBEAFE',leave:'#FEF3C7'};
  var stus=DB.students.filter(function(s){return (s.status||'active')===statusKey;});
  var modal=document.getElementById('_stlmod');
  if(!modal){modal=document.createElement('div');modal.id='_stlmod';modal.style.cssText='position:fixed;inset:0;z-index:9990;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:20px;';document.body.appendChild(modal);}
  modal.onclick=function(e){if(e.target===modal)modal.style.display='none';};
  var title=labels[statusKey]||statusKey;
  var color=colors[statusKey]||'#475569';
  var bg=bgs[statusKey]||'#F1F5F9';
  var html='<div style="background:#fff;border-radius:20px;width:100%;max-width:420px;max-height:80vh;display:flex;flex-direction:column;font-family:Sarabun,sans-serif;">'
    +'<div style="padding:18px 20px;border-bottom:1.5px solid #E2E8F0;display:flex;align-items:center;justify-content:space-between;flex-shrink:0;">'
    +'<div><div style="font-size:16px;font-weight:800;color:'+color+';">'+title+'</div>'
    +'<div style="font-size:12px;color:#64748B;margin-top:2px;">'+stus.length+' คน</div></div>'
    +'<button id="_stlcl" style="width:34px;height:34px;border-radius:50%;border:1.5px solid #E2E8F0;background:#F8FAFC;cursor:pointer;font-size:16px;">✕</button>'
    +'</div>'
    +'<div style="overflow-y:auto;padding:12px 16px;flex:1;">';
  if(!stus.length){
    html+='<div style="text-align:center;padding:30px;color:#94A3B8;font-size:14px;">ไม่มีนักเรียนในสถานะนี้</div>';
  } else {
    stus.sort(function(a,b){return a.room.localeCompare(b.room)||a.id.localeCompare(b.id);});
    var curRoom='';
    stus.forEach(function(s,i){
      if(s.room!==curRoom){
        if(curRoom) html+='</div>';
        html+='<div style="font-size:11px;font-weight:700;color:#64748B;margin:'+(i>0?'12px':'0')+'px 0 6px;text-transform:uppercase;">ห้อง '+s.room+'</div><div>';
        curRoom=s.room;
      }
      html+='<div style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:'+bg+';border-radius:10px;margin-bottom:6px;">'
        +'<div style="width:32px;height:32px;border-radius:50%;background:'+color+';color:#fff;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;flex-shrink:0;">'+s.name.substring(0,1)+'</div>'
        +'<div><div style="font-size:13px;font-weight:700;color:#0F172A;">'+escapeHtml(s.name)+'</div>'
        +'<div style="font-size:11px;color:#64748B;">'+s.id+'</div></div></div>';
    });
    if(curRoom) html+='</div>';
  }
  html+='</div></div>';
  modal.innerHTML=html;modal.style.display='flex';
  var cl=document.getElementById('_stlcl');if(cl)cl.onclick=function(){modal.style.display='none';};
}


/* ===== SGS: ลงระบบ SGS ===== */
var _sgsRoom='';
var _sgsCfg={
  sections:[
    {id:'pre',  name:'ก่อนกลางภาค', max:20, hws:[], minScore:0},
    {id:'mid',  name:'กลางภาค',      max:30, hws:[], minScore:0},
    {id:'post', name:'หลังกลางภาค', max:20, hws:[], minScore:0},
    {id:'final',name:'ปลายภาค',      max:30, hws:[], minScore:0},
  ]
};
var _sgsScores={}; // {sid: {pre:X, mid:Y, post:Z, final:W}}

var _sgsTargetId='sgs-content';
function openSGSTo(targetId){
  _sgsTargetId=targetId||'sgs-content';
  openSGS();
}
function openSGS(){
  var el=document.getElementById(_sgsTargetId||'sgs-content');
  if(!el){console.error('sgs-content not found');return;}
  var rooms=DB&&DB.rooms?DB.rooms:[];
  if(!_sgsRoom&&rooms.length)_sgsRoom=rooms[0];
  if(!rooms.length){
    el.innerHTML='<div style="text-align:center;padding:40px;color:#94A3B8;font-size:14px;">⚠️ ยังไม่มีห้องเรียน</div>';return;
  }
  // แสดง loading + โหลด config จาก DB
  el.innerHTML='<div style="text-align:center;padding:40px;color:#64748B;font-size:14px;">⏳ กำลังโหลดตั้งค่า SGS...</div>';
  _sgsLoadCfg(_sgsRoom).then(function(loaded){
    _sgsOpenWithRoom(_sgsRoom,el,loaded);
  });
}

function _sgsOpenWithRoom(room,el,cfgLoaded){
  var errs=_sgsValidateHW();
  if(!cfgLoaded||errs.length>0){
    // ยังไม่มี config หรือ config ไม่ valid → แสดง prompt ไปตั้งค่า
    el.innerHTML='<div style="text-align:center;padding:40px;">'
      +'<div style="font-size:48px;margin-bottom:12px;">⚙️</div>'
      +'<div style="font-size:15px;font-weight:800;color:#0F172A;margin-bottom:8px;">'+(cfgLoaded?'ตั้งค่า SGS ไม่ครบ':'ยังไม่มีตั้งค่า SGS สำหรับห้อง '+room)+'</div>'
      +'<div style="font-size:13px;color:#64748B;margin-bottom:16px;">'+(errs.length?errs.join('<br>'):'กรุณาตั้งค่าก่อนใช้งาน')+'</div>'
      +'<button onclick="openSGSConfig()" style="padding:12px 24px;background:#2563EB;color:#fff;border:none;border-radius:12px;font-size:14px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">⚙️ ไปตั้งค่า SGS</button>'
      +'</div>';
    return;
  }
  // config ดี → pre-fill + render table
  _sgsPreFillFromHW();
  _sgsRenderTable();
}



function _sgsCalcActual(sid){
  // คำนวณคะแนนจริงนักเรียนจาก DB
  var room=_sgsRoom;
  var hws=termHWs().filter(function(h){return !h.room||h.room===room;});
  var totalMax=hws.reduce(function(s,h){return s+(h.maxScore||100);},0);
  var totalScore=0;
  hws.forEach(function(h){
    var sub=DB.submissions[subKey(sid,h.num,h.room,h.term||1)]||DB.submissions[subKey(sid,h.num,'',h.term||1)];
    if(sub) totalScore+=(sub.score!==null&&sub.score!==undefined?Number(sub.score):(h.maxScore||100));
  });
  // scale เป็น 100
  return totalMax>0?Math.round(totalScore/totalMax*100*10)/10:0;
}

function _sgsRawTot(sid){
  var hws=termHWs().filter(function(h){return !h.room||h.room===_sgsRoom;});
  var mx=0,got=0;
  hws.forEach(function(h){
    mx+=(h.maxScore||100);
    var sub=DB.submissions[subKey(sid,h.num,h.room,h.term||1)]||DB.submissions[subKey(sid,h.num,'',h.term||1)];
    if(sub)got+=(sub.score!==null&&sub.score!==undefined?Number(sub.score):(h.maxScore||100));
  });
  return {got:Math.round(got*10)/10,mx:mx};
}
function _sgsAutoDistribute(sid){
  // เกลี่ยเฉพาะช่องที่ติ๊กงานแล้ว ช่องที่ยังไม่ติ๊กงานปล่อยว่าง
  var actual=Math.round(_sgsCalcActual(sid));
  if(!_sgsScores[sid]) _sgsScores[sid]={};
  _sgsCfg.sections.forEach(function(sec){if(!sec.hws.length)_sgsScores[sid][sec.id]=null;});
  var secs=_sgsCfg.sections.filter(function(sec){return sec.hws.length>0;});
  if(!secs.length)return _sgsScores[sid];
  var tMax=secs.reduce(function(sum,sec){return sum+sec.max;},0);
  var target=Math.round(actual*tMax/100);
  // Step1: สัดส่วน largest-remainder → integer
  var raw=secs.map(function(sec){return actual*(sec.max/100);});
  var floors=raw.map(function(v){return Math.floor(v);});
  var leftover=target-floors.reduce(function(s,v){return s+v;},0);
  raw.map(function(v,i){return {i:i,r:v-floors[i]};}).sort(function(a,b){return b.r-a.r;}).forEach(function(o,k){if(k<leftover)floors[o.i]++;});
  var scores=floors.slice();
  // Step2: apply minScore → เพิ่ม locked, ลด free
  var freeIdx=[];var forcedExtra=0;
  secs.forEach(function(sec,i){
    var mn=sec.minScore||0;
    if(mn>0&&scores[i]<mn){forcedExtra+=mn-scores[i];scores[i]=mn;}
    else freeIdx.push(i);
  });
  if(forcedExtra>0&&freeIdx.length>0){
    var remaining=forcedExtra;
    freeIdx.forEach(function(i,fi){
      var cut=fi<freeIdx.length-1?Math.min(scores[i],Math.round(forcedExtra*(scores[i]/Math.max(1,freeIdx.reduce(function(s,j){return s+scores[j];},0))))):remaining;
      cut=Math.min(cut,scores[i]);scores[i]-=cut;remaining-=cut;
    });
  }
  // Step3: fix rounding → sum = target
  var sum=scores.reduce(function(s,v){return s+v;},0);
  var diff=target-sum;
  if(diff!==0){var ai=freeIdx.length>0?freeIdx[freeIdx.length-1]:secs.length-1;scores[ai]=Math.max(0,scores[ai]+diff);}
  secs.forEach(function(sec,i){_sgsScores[sid][sec.id]=Math.min(sec.max,scores[i]);});
  return _sgsScores[sid];
}


function _sgsRenderTable(){
  var INC=_sgsIncomplete();
  var el=document.getElementById(_sgsTargetId||'sgs-content');if(!el){console.error('[SGS] el not found:',_sgsTargetId);return;}
  var stus=DB.students.filter(function(s){return s.room===_sgsRoom;}).sort(stuCmp);
  console.log('[SGS] room='+_sgsRoom+' stus='+stus.length+' el='+( el?el.id:'null')+' targetId='+_sgsTargetId);
  if(!stus.length){
    el.innerHTML='<div style="text-align:center;padding:40px;"><div style="font-size:40px;margin-bottom:12px;">🔍</div><div style="font-size:14px;font-weight:700;color:#94A3B8;">ไม่พบนักเรียนในห้อง: '+_sgsRoom+'</div><div style="font-size:12px;color:#CBD5E1;margin-top:6px;">ห้องที่มีในระบบ: '+((DB&&DB.rooms)||[]).join(', ')+'</div><button onclick="openSGS()" style="margin-top:14px;padding:8px 16px;background:#EFF6FF;color:#2563EB;border:1.5px solid #BFDBFE;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">← กลับตั้งค่า</button></div>';
    return;
  }

  // ปุ่ม action
  var html='<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;">'
    +'<button onclick="_sgsAutoAll()" style="padding:9px 16px;background:#2563EB;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">✨ เกลี่ยทุกคนอัตโนมัติ</button>'
    +'<button onclick="_sgsCopyTable()" style="padding:9px 16px;background:#059669;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">📋 คัดลอกตาราง</button>'
    +'<button onclick="_sgsPrint()" style="padding:9px 16px;background:#7C3AED;color:#fff;border:none;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">🖨️ พิมพ์</button>'
    +'<button onclick="openSGS()" style="padding:9px 16px;background:#F1F5F9;color:#475569;border:none;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">⚙️ แก้ตั้งค่า</button>'
    +'<button onclick="_sgsResetScores()" style="padding:9px 16px;background:#FEE2E2;color:#DC2626;border:1.5px solid #FECACA;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">🗑️ รีเซตคะแนน</button>'
    +'<button onclick="_sgsRenderTable()" style="padding:9px 16px;background:#F0FDF4;color:#16A34A;border:1.5px solid #BBF7D0;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">🔄 รีเฟรชคะแนน</button>'
    +'</div>';

  if(INC)html+='<div style="background:#FFFBEB;border:1.5px solid #FCD34D;color:#92400E;border-radius:12px;padding:9px 12px;font-size:12px;line-height:1.6;margin-bottom:10px;">⏳ ตั้งค่ายังไม่ครบ 100 (งานบางช่องยังไม่ครบ) แสดงคะแนนที่นักเรียนได้จริงจากงานที่ติ๊กไว้ตอนนี้ครับ</div>';
  // table
  html+='<div style="overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:14px;border:1.5px solid #E2E8F0;">'
    +'<table style="border-collapse:collapse;min-width:100%;font-size:13px;font-family:Sarabun,sans-serif;">'
    +'<thead><tr style="background:#EFF6FF;">'
    +'<th style="padding:10px 8px;border-bottom:2px solid #BFDBFE;text-align:center;white-space:nowrap;min-width:34px;">#</th>'
    +'<th style="padding:10px 10px;border-bottom:2px solid #BFDBFE;text-align:left;min-width:140px;">ชื่อ-นามสกุล</th>'
    +'<th style="padding:10px 8px;border-bottom:2px solid #BFDBFE;text-align:center;white-space:nowrap;color:#7C3AED;">คะแนนที่ได้<br><span style="font-size:10px;font-weight:400;">เต็ม '+_sgsRawTot((stus[0]||{}).id).mx+'</span></th>';
  _sgsCfg.sections.forEach(function(sec){
    var _sm=_sgsSecMax(sec);
    html+='<th style="padding:10px 8px;border-bottom:2px solid #BFDBFE;text-align:center;white-space:nowrap;">'+sec.name+'<br><span style="font-size:10px;font-weight:400;color:#64748B;">เต็ม '+sec.max+'</span>'+(!sec.hws.length?'<br><span style="font-size:10px;color:#D97706;">ยังไม่ติ๊กงาน</span>':_sm!==sec.max?'<br><span style="font-size:10px;color:#D97706;">งานที่ติ๊กเต็ม '+_sm+'</span>':'')+'</th>';
  });
  html+='<th style="padding:10px 8px;border-bottom:2px solid #BFDBFE;text-align:center;white-space:nowrap;background:#F0FDF4;">รวม SGS</th>'
    +'<th style="padding:10px 8px;border-bottom:2px solid #BFDBFE;text-align:center;background:#DCFCE7;color:#16A34A;white-space:nowrap;">อ่าน-คิด<br>วิเคราะห์<br><span style=\"font-size:9px;font-weight:400;\">/3</span></th>'
    +'<th style="padding:10px 8px;border-bottom:2px solid #BFDBFE;text-align:center;">สถานะ</th>'
    +'<th style="padding:10px 8px;border-bottom:2px solid #BFDBFE;text-align:center;white-space:nowrap;">เกลี่ย</th>'
    +'</tr>'
    +'<tr style="background:#FFF7ED;">'
    +'<td colspan="3" style="padding:6px 10px;font-size:12px;font-weight:700;color:#B45309;text-align:right;">คะแนนขั้นต่ำ:</td>';
  _sgsCfg.sections.forEach(function(sec){
    html+='<td style="padding:3px;text-align:center;"><input type="number" class="sgs-min-inp" data-sec="'+sec.id+'" min="0" max="'+sec.max+'" value="'+(sec.minScore||'')+'" placeholder="0" style="width:58px;height:28px;border:1.5px solid #FCD34D;border-radius:7px;text-align:center;font-size:12px;font-weight:700;font-family:Sarabun,sans-serif;background:#FFFBEB;outline:none;"></td>';
  });
  html+='<td colspan="3" style="padding:6px;font-size:10px;color:#B45309;text-align:center;">เกลี่ยจะไม่ลดต่ำกว่านี้</td>'
    +'</tr>'
    +'</thead><tbody>';
  stus.forEach(function(s,i){
    var actual=Math.round(_sgsCalcActual(s.id));
    if(!_sgsScores[s.id]) _sgsScores[s.id]={};
    var sgsTotal=_sgsCfg.sections.reduce(function(sum,sec){return sum+(Number(_sgsScores[s.id][sec.id])||0);},0);
    sgsTotal=Math.round(sgsTotal*100)/100;
    var ok=Math.abs(sgsTotal-actual)<0.01;
    var isInactive=s.status&&s.status!=='active';
    var rowBg=isInactive?'#F8FAFC':i%2===0?'#fff':'#FAFBFF';

    html+='<tr data-sid="'+s.id+'" style="background:'+rowBg+(isInactive?';opacity:.55':'')+';">'
      +'<td style="padding:8px;border-bottom:1px solid #F1F5F9;text-align:center;color:#94A3B8;font-size:11px;">'+stuNo(s)+'</td>'
      +'<td style="padding:8px 10px;border-bottom:1px solid #F1F5F9;font-weight:600;color:'+( isInactive?'#94A3B8':'#0F172A')+';'+(isInactive?'text-decoration:line-through;':'')+'">'+s.name+'<div style="font-size:10px;color:#94A3B8;font-weight:400;">'+s.id+'</div></td>'
      +'<td style="padding:8px;border-bottom:1px solid #F1F5F9;text-align:center;font-weight:700;color:#7C3AED;">'+_sgsRawTot(s.id).got+'</td>';

    _sgsCfg.sections.forEach(function(sec){
      var val=_sgsScores[s.id][sec.id]!=null?_sgsScores[s.id][sec.id]:'';
      html+='<td style="padding:2px;border-bottom:1px solid #F1F5F9;text-align:center;">'
        +'<input type="number" class="sgs-inp" data-sid="'+s.id+'" data-sec="'+sec.id+'" data-max="'+sec.max+'" min="0" max="'+sec.max+'" step="1" value="'+val+'" placeholder="-"'
        +' style="width:70px;height:36px;border:1.5px solid #E2E8F0;border-radius:8px;text-align:center;font-size:13px;font-weight:700;font-family:Sarabun,sans-serif;outline:none;background:#F8FAFC;">'
        +'</td>';
    });

    var totColor=INC?'#64748B':(ok?'#16A34A':'#DC2626');
    html+='<td id="sgstot_'+s.id+'" style="padding:8px;border-bottom:1px solid #F1F5F9;text-align:center;font-weight:800;font-size:14px;color:'+totColor+';background:#F0FDF4;">'+( sgsTotal||'-')+'</td>'
      +'<td id="sgsrta_'+s.id+'" style="padding:8px;border-bottom:1px solid #F1F5F9;text-align:center;font-weight:800;font-size:16px;background:#DCFCE7;color:'+rtaColor(calcRTA(actual))+';">'+calcRTA(actual)+'</td>'
      +'<td id="sgsok_'+s.id+'"" style="padding:8px;border-bottom:1px solid #F1F5F9;text-align:center;font-size:16px;">'+(INC?'⏳':(ok&&sgsTotal>0?'✅':'⚠️'))+'</td>'
      +'<td style="padding:4px;border-bottom:1px solid #F1F5F9;text-align:center;">'
      +'<button onclick="_sgsAutoSingle(\''+s.id+'\')" style="padding:4px 8px;background:#EFF6FF;color:#2563EB;border:1.5px solid #BFDBFE;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">เกลี่ย</button>'
      +'</td></tr>';
  });

  html+='</tbody></table></div>';
  el.innerHTML=html;

  // attach input events
  document.querySelectorAll('.sgs-inp').forEach(function(inp){
    inp.oninput=function(){
      var sid=this.dataset.sid;var sec=this.dataset.sec;var max=parseFloat(this.dataset.max);
      var v=this.value===''?null:parseFloat(this.value);
      if(v!==null&&v>max){v=max;this.value=max;}
      if(!_sgsScores[sid])_sgsScores[sid]={};
      _sgsScores[sid][sec]=v;
      _sgsUpdateRow(sid);
    };
    inp.onfocus=function(){this.style.borderColor='#2563EB';this.style.background='#EFF6FF';};
    inp.onblur=function(){this.style.borderColor='#E2E8F0';this.style.background='#F8FAFC';};
    inp.onkeydown=function(e){
      if(e.key==='Enter'||e.key==='Tab'){
        e.preventDefault();
        var all=[].slice.call(document.querySelectorAll('.sgs-inp'));
        var idx=all.indexOf(this);if(idx>=0&&idx<all.length-1)all[idx+1].focus();
      }
    };
  });

  document.querySelectorAll('.sgs-min-inp').forEach(function(inp){
    inp.oninput=function(){
      var sid=this.dataset.sec;
      var sec=_sgsCfg.sections.find(function(s){return s.id===sid;});
      if(sec){sec.minScore=this.value===''?0:parseInt(this.value)||0;this.style.borderColor=sec.minScore>0?'#F59E0B':'#FCD34D';}
    };
  });
}

function _sgsUpdateRow(sid){
  var actual=Math.round(_sgsCalcActual(sid));
  var sgsTotal=_sgsCfg.sections.reduce(function(sum,sec){return sum+(Number(_sgsScores[sid]&&_sgsScores[sid][sec.id])||0);},0);
  sgsTotal=Math.round(sgsTotal*100)/100;
  var ok=Math.abs(sgsTotal-actual)<0.01;
  var totEl=document.getElementById('sgstot_'+sid);
  var okEl=document.getElementById('sgsok_'+sid);
  var INC=_sgsIncomplete();
  if(totEl){totEl.textContent=sgsTotal||'-';totEl.style.color=INC?'#64748B':(ok?'#16A34A':'#DC2626');}
  if(okEl)okEl.textContent=INC?'⏳':(ok&&sgsTotal>0?'✅':'⚠️');
  var rtaEl=document.getElementById("sgsrta_"+sid);if(rtaEl){rtaEl.textContent=calcRTA(actual);rtaEl.style.color=rtaColor(calcRTA(actual));}
}

function _sgsAutoSingle(sid){
  _sgsAutoDistribute(sid);
  // อัพเดต inputs
  _sgsCfg.sections.forEach(function(sec){
    var inp=document.querySelector('.sgs-inp[data-sid="'+sid+'"][data-sec="'+sec.id+'"]');
    if(inp) inp.value=_sgsScores[sid][sec.id]!=null?_sgsScores[sid][sec.id]:'';
  });
  _sgsUpdateRow(sid);
}

function _sgsAutoAll(){
  var stus=DB.students.filter(function(s){return s.room===_sgsRoom;});
  stus.forEach(function(s){_sgsAutoSingle(s.id);});
}

function _sgsCopyTable(){
  var stus=DB.students.filter(function(s){return s.room===_sgsRoom;}).sort(stuCmp);
  var header=['เลขที่','รหัส','ชื่อ-นามสกุล','คะแนนที่ได้'].concat(_sgsCfg.sections.map(function(s){return s.name+'('+s.max+')';})).concat(['รวมSGS','อ่าน-คิด-วิเคราะห์','สถานะ']);
  var rows=[header.join('\t')];
  stus.forEach(function(s,i){
    var actual=_sgsCalcActual(s.id);
    var vals=_sgsCfg.sections.map(function(sec){return _sgsScores[s.id]&&_sgsScores[s.id][sec.id]!=null?_sgsScores[s.id][sec.id]:'-';});
    var tot=_sgsCfg.sections.reduce(function(sum,sec){return sum+(Number(_sgsScores[s.id]&&_sgsScores[s.id][sec.id])||0);},0);
    tot=Math.round(tot*100)/100;
    var ok=Math.abs(tot-actual)<0.01;
    rows.push([stuNo(s),s.id,s.name,_sgsRawTot(s.id).got].concat(vals).concat([tot,calcRTA(actual),ok?'✓':'✗']).join('\t'));
  });
  if(navigator.clipboard){
    navigator.clipboard.writeText(rows.join('\n')).then(function(){if(typeof toast==='function')toast('คัดลอกตารางแล้ว ✅');});
  }
}


function _sgsPrint(){
  var stus=DB.students.filter(function(s){return s.room===_sgsRoom;}).sort(stuCmp);
  var now=new Date().toLocaleDateString('th-TH',{year:'numeric',month:'long',day:'numeric'});
  var secHeaders=_sgsCfg.sections.map(function(sec){return '<th style="padding:8px 6px;border:1px solid #ccc;text-align:center;font-size:11px;white-space:nowrap;">'+sec.name+'<br><span style="font-weight:400;font-size:10px;">เต็ม '+sec.max+'</span></th>';}).join('');
  var rows=stus.map(function(s,i){
    var actual=Math.round(_sgsCalcActual(s.id));
    var secCells=_sgsCfg.sections.map(function(sec){
      var v=_sgsScores[s.id]&&_sgsScores[s.id][sec.id]!=null?_sgsScores[s.id][sec.id]:'-';
      return '<td style="padding:6px;border:1px solid #ccc;text-align:center;font-weight:700;">'+v+'</td>';
    }).join('');
    var sgsTotal=_sgsCfg.sections.reduce(function(sum,sec){return sum+(Number(_sgsScores[s.id]&&_sgsScores[s.id][sec.id])||0);},0);
    var ok=Math.abs(sgsTotal-actual)<0.01;
    var isInactive=s.status&&s.status!=='active';
    var stLabel={'withdrawn':'(ลาออก)','transferred':'(ย้ายออก)','leave':'(ลาพัก)'};
    return '<tr style="'+(i%2===0?'background:#fff':'background:#F8FAFF')+(isInactive?';opacity:.6':'')+'">'+
      '<td style="padding:6px;border:1px solid #ccc;text-align:center;color:#999;font-size:11px;">'+stuNo(s)+'</td>'+
      '<td style="padding:6px;border:1px solid #ccc;font-size:11px;color:#999;">'+(s.id)+'</td>'+
      '<td style="padding:6px 8px;border:1px solid #ccc;font-weight:600;'+(isInactive?'text-decoration:line-through;color:#94A3B8;':'')+'">'+s.name+(isInactive?' '+(stLabel[s.status]||''):'')+'</td>'+
      '<td style="padding:6px;border:1px solid #ccc;text-align:center;font-weight:700;color:#7C3AED;">'+_sgsRawTot(s.id).got+'</td>'+
      secCells+
      '<td style="padding:6px;border:1px solid #ccc;text-align:center;font-weight:800;font-size:14px;color:'+(ok?'#16A34A':'#DC2626')+';">'+sgsTotal+'</td>'+
      '<td style="padding:6px;border:1px solid #ccc;text-align:center;font-weight:800;font-size:15px;color:'+rtaColor(calcRTA(actual))+';">'+calcRTA(actual)+'</td>'+
      '<td style="padding:6px;border:1px solid #ccc;text-align:center;">'+(ok&&sgsTotal>0?'✓':'✗')+'</td>'+
      '</tr>';
  }).join('');

  var win=window.open('','_blank');
  win.document.write('<!DOCTYPE html><html><head><meta charset="utf-8">'+
    '<title>SGS — '+_sgsRoom+'</title>'+
    '<style>@page{size:A4 landscape;margin:15mm;}body{font-family:Sarabun,sans-serif;font-size:13px;color:#0F172A;}'+
    'h2{margin:0 0 4px;font-size:16px;}p{margin:0 0 12px;font-size:12px;color:#64748B;}'+
    'table{border-collapse:collapse;width:100%;}th{background:#EFF6FF;padding:8px 6px;border:1px solid #ccc;font-size:11px;}'+
    '@media print{button{display:none!important;}}'+
    '</style></head><body>'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:12px;">'+
    '<div><h2>📊 ตาราง SGS — ห้อง '+_sgsRoom+'</h2><p>พิมพ์วันที่ '+now+' · นักเรียน '+stus.length+' คน</p></div>'+
    '<div style="text-align:right;font-size:11px;color:#64748B;">'+
    _sgsCfg.sections.map(function(s){return s.name+': เต็ม '+s.max;}).join(' · ')+'<br>รวมทั้งหมด: 100 คะแนน</div>'+
    '</div>'+
    '<table><thead><tr>'+
    '<th style="padding:8px 6px;border:1px solid #ccc;width:36px;text-align:center;">#</th>'+
    '<th style="padding:8px 6px;border:1px solid #ccc;width:80px;text-align:center;">รหัส</th>'+
    '<th style="padding:8px 6px;border:1px solid #ccc;text-align:left;min-width:140px;">ชื่อ-นามสกุล</th>'+
    '<th style="padding:8px 6px;border:1px solid #ccc;text-align:center;color:#7C3AED;">คะแนนที่ได้<br><span style="font-weight:400;">เต็ม '+(stus.length?_sgsRawTot(stus[0].id).mx:100)+'</span></th>'+
    secHeaders+
    '<th style="padding:8px 6px;border:1px solid #ccc;text-align:center;background:#F0FDF4;color:#16A34A;">รวม SGS</th>'+
    '<th style="padding:8px 6px;border:1px solid #ccc;text-align:center;color:#16A34A;">อ่าน-คิด-วิเคราะห์<br>/3</th>'+'<th style="padding:8px 6px;border:1px solid #ccc;text-align:center;width:40px;">✓</th>'+
    '</tr></thead><tbody>'+rows+'</tbody></table>'+
    '<div style="margin-top:16px;display:flex;gap:20px;font-size:11px;color:#64748B;">'+
    '<span>✓ = คะแนน SGS รวมตรงกับคะแนนจริง</span>'+
    '<span>✗ = คะแนน SGS ยังไม่สมบูรณ์</span></div>'+
    '<div style="margin-top:24px;text-align:center;"><button onclick="window.print()" style="padding:10px 24px;background:#7C3AED;color:#fff;border:none;border-radius:10px;font-size:14px;font-weight:700;cursor:pointer;">🖨️ พิมพ์เอกสาร</button></div>'+
    '</body></html>');
  win.document.close();
}


/* ===== SGS Import from Excel ===== */
var _sgsImportData = []; // [{name, score}]
var _sgsImportScores = {}; // {name: {pre,mid,post,final}}

function openSGSImport(){
  // switch to import page
  document.querySelectorAll('#s-admin .page').forEach(function(p){p.classList.remove('on');p.style.display='none';});
  var pg = document.getElementById('ap-sgs-import');
  if(pg){pg.classList.add('on');pg.style.display='block';}
  document.querySelectorAll('.bnav-btn').forEach(function(b){b.classList.remove('on');});
  _renderSGSImportSetup();
}

function _renderSGSImportSetup(){
  var el=document.getElementById('sgs-import-content');if(!el)return;
  var totalMax=_sgsCfg.sections.reduce(function(s,sec){return s+sec.max;},0);
  var totalOk=totalMax===100;

  el.innerHTML='<div style="background:#FAF5FF;border-radius:14px;padding:16px;margin-bottom:14px;border:1.5px solid #DDD6FE;">'
    +'<div style="font-size:14px;font-weight:800;color:#7C3AED;margin-bottom:8px;">⚙️ ตั้งค่าคะแนนเต็มแต่ละช่อง (ใช้ร่วมกับ SGS ปกติ)</div>'
    +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">'
    +_sgsCfg.sections.map(function(sec){
      return '<div style="background:#fff;border-radius:10px;padding:10px;border:1.5px solid #E2E8F0;">'
        +'<div style="font-size:12px;font-weight:700;color:#475569;margin-bottom:6px;">'+sec.name+'</div>'
        +'<div style="display:flex;align-items:center;gap:6px;">'
        +'<span style="font-size:12px;color:#64748B;">เต็ม</span>'
        +'<input type="number" class="sgs-max-inp" data-sec="'+sec.id+'" value="'+sec.max+'" min="0" max="100" '
        +'style="width:60px;padding:5px 8px;border:1.5px solid #BFDBFE;border-radius:8px;font-size:14px;font-weight:700;text-align:center;font-family:Sarabun,sans-serif;">'
        +'<span style="font-size:12px;color:#64748B;">คะแนน</span></div></div>';
    }).join('')
    +'</div>'
    +'<div style="font-size:12px;color:'+(totalOk?'#16A34A':'#DC2626')+';font-weight:700;">รวมคะแนนเต็ม: '+totalMax+'/100 '+(totalOk?'✅':'⚠️ ต้องรวม = 100')+'</div>'
    +'</div>'

    // upload area
    +'<div style="background:#fff;border-radius:14px;padding:20px;border:2px dashed #BFDBFE;text-align:center;margin-bottom:14px;" id="sgs-drop-zone">'
    +'<div style="font-size:36px;margin-bottom:8px;">📂</div>'
    +'<div style="font-size:14px;font-weight:700;color:#1E40AF;margin-bottom:6px;">เลือกไฟล์ Excel (.xlsx / .xls / .csv)</div>'
    +'<div style="font-size:12px;color:#64748B;margin-bottom:14px;">ไฟล์ต้องมีคอลัมน์: <b>ชื่อ</b> และ <b>คะแนน</b> (เต็ม 100)</div>'
    +'<input type="file" id="sgs-file-inp" accept=".xlsx,.xls,.csv" style="display:none;" onchange="_sgsHandleFile(this.files[0])">'
    +'<button id="sgs-pick-btn" style="padding:10px 24px;background:#2563EB;color:#fff;border:none;border-radius:10px;font-size:14px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">เลือกไฟล์</button>'
    +'</div>'

    // preview area
    +'<div id="sgs-import-preview"></div>';

  // pick file button
  setTimeout(function(){var pb=document.getElementById('sgs-pick-btn');if(pb)pb.onclick=function(){document.getElementById('sgs-file-inp').click();};},50);
  // attach max-score events
  document.querySelectorAll('.sgs-max-inp').forEach(function(inp){
    inp.oninput=function(){
      var sec=_sgsCfg.sections.find(function(s){return s.id===inp.dataset.sec;});
      if(sec) sec.max=Number(inp.value)||0;
      _renderSGSImportSetup();
    };
  });

  // drag-drop
  var dz=document.getElementById('sgs-drop-zone');
  if(dz){
    dz.ondragover=function(e){e.preventDefault();this.style.background='#EFF6FF';};
    dz.ondragleave=function(){this.style.background='#fff';};
    dz.ondrop=function(e){e.preventDefault();this.style.background='#fff';var f=e.dataTransfer.files[0];if(f)_sgsHandleFile(f);};
  }
}

function _sgsHandleFile(file){
  if(!file)return;
  var ext=file.name.split('.').pop().toLowerCase();
  if(ext==='csv'){
    var reader=new FileReader();
    reader.onload=function(e){_sgsParseCsv(e.target.result);};
    reader.readAsText(file,'utf-8');
  } else {
    // xlsx via SheetJS (loaded dynamically)
    var reader=new FileReader();
    reader.onload=function(e){
      try{
        var data=new Uint8Array(e.target.result);
        var wb=XLSX.read(data,{type:'array'});
        var ws=wb.Sheets[wb.SheetNames[0]];
        var rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:''});
        _sgsParsRows(rows);
      }catch(err){
        document.getElementById('sgs-import-preview').innerHTML='<div style="color:#DC2626;padding:12px;">❌ อ่านไฟล์ไม่ได้: '+err.message+'</div>';
      }
    };
    reader.readAsArrayBuffer(file);
  }
}

function _sgsParseCsv(text){
  var lines=text.split('\n').filter(function(l){return l.trim();});
  var rows=lines.map(function(l){return l.split(',').map(function(c){return c.trim().replace(/^"|"$/g,'');});});
  _sgsParsRows(rows);
}

function _sgsParsRows(rows){
  if(!rows.length){_showImportError('ไฟล์ว่างเปล่า');return;}
  var header=rows[0].map(function(h){return String(h).trim().toLowerCase();});
  // หา column ชื่อ และ คะแนน
  var nameCol=-1, scoreCol=-1;
  header.forEach(function(h,i){
    if(nameCol<0 && (h.includes('ชื่อ')||h.includes('name')||h==='ชื่อ-นามสกุล')) nameCol=i;
    if(scoreCol<0 && (h.includes('คะแนน')||h.includes('score')||h.includes('รวม')||h.includes('total'))) scoreCol=i;
  });
  if(nameCol<0||scoreCol<0){
    // ลองใช้ column แรก=ชื่อ, สอง=คะแนน
    if(rows.length>1 && rows[0].length>=2){
      nameCol=0; scoreCol=1;
    } else {
      _showImportError('ไม่พบคอลัมน์ "ชื่อ" และ "คะแนน" — กรุณาตรวจสอบ header ของไฟล์'); return;
    }
  }
  var data=[];
  for(var i=1;i<rows.length;i++){
    var row=rows[i];
    var name=String(row[nameCol]||'').trim();
    var score=parseFloat(row[scoreCol]);
    if(name && !isNaN(score) && score>=0) data.push({name:name,score:Math.min(100,score)});
  }
  if(!data.length){_showImportError('ไม่พบข้อมูลนักเรียน');return;}
  _sgsImportData=data;
  _sgsImportScores={};
  _renderImportPreview();
}

function _showImportError(msg){
  var el=document.getElementById('sgs-import-preview');
  if(el) el.innerHTML='<div style="background:#FEE2E2;border-radius:12px;padding:14px;color:#DC2626;font-size:13px;font-weight:700;">❌ '+msg+'</div>';
}

function _renderImportPreview(){
  var el=document.getElementById('sgs-import-preview');if(!el)return;
  var totalMax=_sgsCfg.sections.reduce(function(s,sec){return s+sec.max;},0);
  if(totalMax!==100){_showImportError('คะแนนเต็มรวมต้องเท่ากับ 100 (ตอนนี้ '+totalMax+')');return;}
  var data=_sgsImportData;

  var html='<div style="background:#F0FDF4;border-radius:12px;padding:12px 16px;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;">'
    +'<div style="font-size:13px;font-weight:700;color:#16A34A;">✅ อ่านไฟล์สำเร็จ — พบ '+data.length+' คน</div>'
    +'<div style="display:flex;gap:8px;">'
    +'<button onclick="_sgsImportAutoAll()" style="padding:8px 14px;background:#2563EB;color:#fff;border:none;border-radius:9px;font-size:12px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">✨ เกลี่ยทุกคน</button>'
    +'<button onclick="_sgsImportPrint()" style="padding:8px 14px;background:#7C3AED;color:#fff;border:none;border-radius:9px;font-size:12px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">🖨️ พิมพ์</button>'
    +'<button onclick="_sgsImportCopy()" style="padding:8px 14px;background:#059669;color:#fff;border:none;border-radius:9px;font-size:12px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">📋 คัดลอก</button>'
    +'</div></div>';

  // min-score setup
  html+='<div style="background:#FFF7ED;border-radius:12px;padding:10px 14px;margin-bottom:12px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;">'
    +'<span style="font-size:12px;font-weight:700;color:#B45309;">คะแนนขั้นต่ำ:</span>'
    +_sgsCfg.sections.map(function(sec){
      return '<div style="display:flex;align-items:center;gap:5px;">'
        +'<span style="font-size:11px;color:#92400E;">'+sec.name+':</span>'
        +'<input type="number" class="sgs-imp-min" data-sec="'+sec.id+'" min="0" max="'+sec.max+'" value="'+(sec.minScore||'')+'" placeholder="0" '
        +'style="width:52px;height:28px;border:1.5px solid #FCD34D;border-radius:8px;text-align:center;font-size:12px;font-weight:700;font-family:Sarabun,sans-serif;background:#FFFBEB;outline:none;">'
        +'</div>';
    }).join('')
    +'</div>';

  // table
  var secTh=_sgsCfg.sections.map(function(sec){
    return '<th style="padding:8px;border-bottom:2px solid #BFDBFE;text-align:center;white-space:nowrap;">'+sec.name+'<br><span style="font-size:10px;font-weight:400;color:#64748B;">เต็ม '+sec.max+'</span></th>';
  }).join('');

  html+='<div style="overflow-x:auto;border-radius:12px;border:1.5px solid #E2E8F0;">'
    +'<table style="border-collapse:collapse;min-width:100%;font-size:13px;font-family:Sarabun,sans-serif;">'
    +'<thead><tr style="background:#EFF6FF;">'
    +'<th style="padding:8px;border-bottom:2px solid #BFDBFE;text-align:center;width:36px;">#</th>'
    +'<th style="padding:8px 10px;border-bottom:2px solid #BFDBFE;text-align:left;min-width:140px;">ชื่อ</th>'
    +'<th style="padding:8px;border-bottom:2px solid #BFDBFE;text-align:center;color:#7C3AED;">คะแนน<br><span style="font-size:10px;font-weight:400;">/100</span></th>'
    +secTh
    +'<th style="padding:8px;border-bottom:2px solid #BFDBFE;text-align:center;background:#F0FDF4;">รวม</th>'
    +'<th style="padding:8px;border-bottom:2px solid #BFDBFE;text-align:center;width:40px;">✓</th>'
    +'<th style="padding:8px;border-bottom:2px solid #BFDBFE;text-align:center;white-space:nowrap;">เกลี่ย</th>'
    +'</tr></thead><tbody>';

  data.forEach(function(d,i){
    var sc=_sgsImportScores[d.name]||{};
    var tot=_sgsCfg.sections.reduce(function(s,sec){return s+(Number(sc[sec.id])||0);},0);
    var actual=Math.round(d.score);
    var ok=Math.abs(tot-actual)<0.01&&tot>0;
    html+='<tr style="background:'+(i%2===0?'#fff':'#FAFBFF')+'">'
      +'<td style="padding:7px;border-bottom:1px solid #F1F5F9;text-align:center;color:#94A3B8;font-size:11px;">'+(i+1)+'</td>'
      +'<td style="padding:7px 10px;border-bottom:1px solid #F1F5F9;font-weight:600;">'+d.name+'</td>'
      +'<td style="padding:7px;border-bottom:1px solid #F1F5F9;text-align:center;font-weight:700;color:#7C3AED;">'+actual+'</td>';
    _sgsCfg.sections.forEach(function(sec){
      var v=sc[sec.id]!=null?sc[sec.id]:'';
      html+='<td style="padding:2px;border-bottom:1px solid #F1F5F9;text-align:center;">'
        +'<input type="number" class="sgs-imp-inp" data-name="'+d.name+'" data-sec="'+sec.id+'" data-max="'+sec.max+'" min="0" max="'+sec.max+'" step="1" value="'+v+'" placeholder="-"'
        +' style="width:64px;height:34px;border:1.5px solid #E2E8F0;border-radius:8px;text-align:center;font-size:13px;font-weight:700;font-family:Sarabun,sans-serif;outline:none;background:#F8FAFC;">'
        +'</td>';
    });
    html+='<td id="sgsimp_tot_'+i+'" style="padding:7px;border-bottom:1px solid #F1F5F9;text-align:center;font-weight:800;font-size:14px;color:'+(ok?'#16A34A':'#DC2626')+';background:#F0FDF4;">'+(tot||'-')+'</td>'
      +'<td id="sgsimp_ok_'+i+'" style="padding:7px;border-bottom:1px solid #F1F5F9;text-align:center;font-size:15px;">'+(ok?'✅':'⚠️')+'</td>'
      +'<td style="padding:4px;border-bottom:1px solid #F1F5F9;text-align:center;">'
      +'<button onclick="_sgsImportAutoOne('+i+')" style="padding:3px 8px;background:#EFF6FF;color:#2563EB;border:1.5px solid #BFDBFE;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">เกลี่ย</button>'
      +'</td></tr>';
  });
  html+='</tbody></table></div>';
  el.innerHTML=html;

  // events: min inputs
  document.querySelectorAll('.sgs-imp-min').forEach(function(inp){
    inp.oninput=function(){
      var sec=_sgsCfg.sections.find(function(s){return s.id===this.dataset.sec;}.bind(this));
      if(sec) sec.minScore=parseInt(this.value)||0;
    };
  });
  // events: score inputs
  document.querySelectorAll('.sgs-imp-inp').forEach(function(inp,idx2){
    inp.oninput=function(){
      var name=this.dataset.name;var sec=this.dataset.sec;var max=parseFloat(this.dataset.max);
      var v=this.value===''?null:Math.min(parseFloat(this.value),max);
      if(!_sgsImportScores[name])_sgsImportScores[name]={};
      _sgsImportScores[name][sec]=v;
      _sgsImportUpdateRow(name);
    };
    inp.onfocus=function(){this.style.borderColor='#2563EB';this.style.background='#EFF6FF';};
    inp.onblur=function(){this.style.borderColor='#E2E8F0';this.style.background='#F8FAFC';};
  });
}

function _sgsImportCalcDist(score){
  var actual=Math.round(score);
  var secs=_sgsCfg.sections;
  var raw=secs.map(function(sec){return actual*(sec.max/100);});
  var floors=raw.map(function(v){return Math.floor(v);});
  var leftover=actual-floors.reduce(function(s,v){return s+v;},0);
  raw.map(function(v,i){return {i:i,r:v-floors[i]};}).sort(function(a,b){return b.r-a.r;}).forEach(function(o,k){if(k<leftover)floors[o.i]++;});
  var scores=floors.slice();
  var freeIdx=[];var forcedExtra=0;
  secs.forEach(function(sec,i){var mn=sec.minScore||0;if(mn>0&&scores[i]<mn){forcedExtra+=mn-scores[i];scores[i]=mn;}else freeIdx.push(i);});
  if(forcedExtra>0&&freeIdx.length>0){
    var rem=forcedExtra;
    freeIdx.forEach(function(i,fi){var cut=fi<freeIdx.length-1?Math.min(scores[i],Math.round(forcedExtra*(scores[i]/Math.max(1,freeIdx.reduce(function(s,j){return s+scores[j];},0))))):rem;cut=Math.min(cut,scores[i]);scores[i]-=cut;rem-=cut;});
  }
  var sum=scores.reduce(function(s,v){return s+v;},0);var diff=actual-sum;
  if(diff!==0){var ai=freeIdx.length>0?freeIdx[freeIdx.length-1]:secs.length-1;scores[ai]=Math.max(0,scores[ai]+diff);}
  var result={};
  secs.forEach(function(sec,i){result[sec.id]=scores[i];});
  return result;
}

function _sgsImportAutoOne(idx){
  var d=_sgsImportData[idx];if(!d)return;
  var dist=_sgsImportCalcDist(d.score);
  if(!_sgsImportScores[d.name])_sgsImportScores[d.name]={};
  Object.assign(_sgsImportScores[d.name],dist);
  // อัพเดต inputs
  _sgsCfg.sections.forEach(function(sec){
    var inp=document.querySelector('.sgs-imp-inp[data-name="'+d.name+'"][data-sec="'+sec.id+'"]');
    if(inp){inp.value=dist[sec.id]!=null?dist[sec.id]:'';}
  });
  _sgsImportUpdateRow(d.name);
}

function _sgsImportAutoAll(){
  _sgsImportData.forEach(function(d,i){_sgsImportAutoOne(i);});
}

function _sgsImportUpdateRow(name){
  var idx=_sgsImportData.findIndex(function(d){return d.name===name;});
  if(idx<0)return;
  var sc=_sgsImportScores[name]||{};
  var tot=_sgsCfg.sections.reduce(function(s,sec){return s+(Number(sc[sec.id])||0);},0);
  var actual=Math.round(_sgsImportData[idx].score);
  var ok=Math.abs(tot-actual)<0.01&&tot>0;
  var te=document.getElementById('sgsimp_tot_'+idx);var oe=document.getElementById('sgsimp_ok_'+idx);
  if(te){te.textContent=tot||'-';te.style.color=ok?'#16A34A':'#DC2626';}
  if(oe)oe.textContent=ok?'✅':'⚠️';
}

function _sgsImportCopy(){
  var header=['#','ชื่อ','คะแนน'].concat(_sgsCfg.sections.map(function(s){return s.name+'('+s.max+')';})).concat(['รวม','✓']);
  var rows=[header.join('	')];
  _sgsImportData.forEach(function(d,i){
    var sc=_sgsImportScores[d.name]||{};
    var tot=_sgsCfg.sections.reduce(function(s,sec){return s+(Number(sc[sec.id])||0);},0);
    var ok=Math.abs(tot-Math.round(d.score))<0.01&&tot>0;
    var vals=_sgsCfg.sections.map(function(sec){return sc[sec.id]!=null?sc[sec.id]:'-';});
    rows.push([(i+1),d.name,Math.round(d.score)].concat(vals).concat([tot,ok?'✓':'✗']).join('	'));
  });
  if(navigator.clipboard) navigator.clipboard.writeText(rows.join('\n')).then(function(){if(typeof toast==='function')toast('คัดลอกแล้ว ✅');});
}

function _sgsImportPrint(){
  var now=new Date().toLocaleDateString('th-TH',{year:'numeric',month:'long',day:'numeric'});
  var secTh=_sgsCfg.sections.map(function(sec){return '<th style="padding:7px 5px;border:1px solid #ccc;font-size:11px;text-align:center;">'+sec.name+'<br><span style="font-weight:400;font-size:10px;">เต็ม '+sec.max+'</span></th>';}).join('');
  var rows=_sgsImportData.map(function(d,i){
    var sc=_sgsImportScores[d.name]||{};
    var tot=_sgsCfg.sections.reduce(function(s,sec){return s+(Number(sc[sec.id])||0);},0);
    var ok=Math.abs(tot-Math.round(d.score))<0.01&&tot>0;
    var cells=_sgsCfg.sections.map(function(sec){return '<td style="padding:6px;border:1px solid #ccc;text-align:center;font-weight:700;">'+(sc[sec.id]!=null?sc[sec.id]:'-')+'</td>';}).join('');
    return '<tr style="background:'+(i%2===0?'#fff':'#F8FAFF')+'"><td style="padding:6px;border:1px solid #ccc;text-align:center;color:#999;font-size:11px;">'+(i+1)+'</td><td style="padding:6px 8px;border:1px solid #ccc;font-weight:600;">'+d.name+'</td><td style="padding:6px;border:1px solid #ccc;text-align:center;font-weight:700;color:#7C3AED;">'+Math.round(d.score)+'</td>'+cells+'<td style="padding:6px;border:1px solid #ccc;text-align:center;font-weight:800;color:'+(ok?'#16A34A':'#DC2626')+';">'+tot+'</td><td style="padding:6px;border:1px solid #ccc;text-align:center;">'+(ok&&tot>0?'✓':'✗')+'</td></tr>';
  }).join('');
  var win=window.open('','_blank');
  win.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>SGS Import</title><style>@page{size:A4 landscape;margin:15mm;}body{font-family:Sarabun,sans-serif;font-size:13px;}table{border-collapse:collapse;width:100%;}th{background:#EFF6FF;padding:7px 5px;border:1px solid #ccc;}@media print{button{display:none!important;}}</style></head><body><div style="display:flex;justify-content:space-between;margin-bottom:12px;"><div><h2 style="margin:0;font-size:16px;">📊 ตาราง SGS (จากไฟล์ภายนอก)</h2><p style="margin:4px 0 0;font-size:12px;color:#64748B;">พิมพ์วันที่ '+now+' · '+_sgsImportData.length+' คน</p></div></div><table><thead><tr><th style="border:1px solid #ccc;width:36px;">#</th><th style="border:1px solid #ccc;text-align:left;min-width:140px;">ชื่อ</th><th style="border:1px solid #ccc;text-align:center;color:#7C3AED;">คะแนน/100</th>'+secTh+'<th style="border:1px solid #ccc;text-align:center;background:#F0FDF4;color:#16A34A;">รวม</th><th style="border:1px solid #ccc;width:36px;">✓</th></tr></thead><tbody>'+rows+'</tbody></table><div style="margin-top:24px;text-align:center;"><button onclick="window.print()" style="padding:10px 24px;background:#7C3AED;color:#fff;border:none;border-radius:10px;font-size:14px;font-weight:700;cursor:pointer;">🖨️ พิมพ์เอกสาร</button></div></body></html>');
  win.document.close();
}


function _sgsResetScores(){
  if(!confirm('ล้างคะแนน SGS ทั้งหมดในห้อง '+_sgsRoom+' ใช่ไหม?')) return;
  var stus=DB.students.filter(function(s){return s.room===_sgsRoom;});
  stus.forEach(function(s){_sgsScores[s.id]={};});
  _sgsRenderTable();
}


function calcRTA(s){return s>=70?3:s>=60?2:s>=40?1:0;}
function rtaColor(v){return v>=3?"#16A34A":v>=2?"#2563EB":v>=1?"#F59E0B":"#DC2626";}

function _sgsValidateHW(){
  var hws=termHWs(DB&&DB.homeworks?DB.homeworks:[]).filter(function(h){return !h.room||h.room===_sgsRoom;});
  var errs=[];
  if(!_sgsCfg.sections.some(function(sec){return sec.hws.length>0;})) errs.push('ยังไม่ได้เลือกงานในช่องใดเลย');
  return errs;
}

function _sgsSecMax(sec){
  var hws=termHWs().filter(function(h){return !h.room||h.room===_sgsRoom;});
  return sec.hws.reduce(function(sum,n){var h=hws.find(function(x){return x.num===n;});return sum+(h?h.maxScore||100:0);},0);
}
function _sgsIncomplete(){return _sgsCfg.sections.some(function(sec){return !sec.hws.length||_sgsSecMax(sec)!==sec.max;})||_sgsCfg.sections.reduce(function(a,b){return a+b.max;},0)!==100;}
function _sgsPreFillFromHW(){
  var room=_sgsRoom;
  var stus=DB.students.filter(function(s){return s.room===room;});
  var hws=termHWs().filter(function(h){return !h.room||h.room===room;});
  stus.forEach(function(s){
    if(!_sgsScores[s.id])_sgsScores[s.id]={};
    _sgsCfg.sections.forEach(function(sec){
      var secHWs=hws.filter(function(h){return sec.hws.indexOf(h.num)>=0;});
      var score=secHWs.reduce(function(sum,h){
        var sub=DB.submissions[subKey(s.id,h.num,h.room,h.term||1)]||DB.submissions[subKey(s.id,h.num,'',h.term||1)];
        if(sub) return sum+(sub.score!==null&&sub.score!==undefined?Number(sub.score):(h.maxScore||100));
        return sum;
      },0);
      var selMax=secHWs.reduce(function(sum,h){return sum+(h.maxScore||100);},0);
      _sgsScores[s.id][sec.id]=!secHWs.length?null:Math.round(score);
    });
  });
}



/* ===== SGS Config (Save/Load per room) ===== */
var _sgsCfgCache = {}; // {room: {sections:[...]}}

function openSGSConfig(){
  document.querySelectorAll('#s-admin .page').forEach(function(p){p.classList.remove('on');p.style.display='none';});
  var pg=document.getElementById('ap-sgs-config');
  if(pg){pg.classList.add('on');pg.style.display='block';}
  document.querySelectorAll('.bnav-btn,.sidebar-nav-item').forEach(function(b){b.classList.remove('on');});
  _renderSGSConfig();
}

function _renderSGSConfig(){
  var el=document.getElementById('sgs-config-content');if(!el)return;
  var rooms=(DB&&DB.rooms)?DB.rooms:[];
  if(!rooms.length){el.innerHTML='<div style="text-align:center;padding:40px;color:#94A3B8;">ยังไม่มีห้องเรียน</div>';return;}
  if(!_sgsRoom&&rooms.length)_sgsRoom=rooms[0];

  var roomOpts=rooms.map(function(r){return '<option value="'+r+'"'+(r===_sgsRoom?' selected':'')+'>'+r+'</option>';}).join('');
  var hws=termHWs().filter(function(h){return !h.room||h.room===_sgsRoom;}).sort(function(a,b){return a.num-b.num;});
  var totalMax=_sgsCfg.sections.reduce(function(s,sec){return s+sec.max;},0);
  var totalOk=totalMax===100;

  var html='<div style="background:#F8FAFC;border-radius:14px;padding:14px;margin-bottom:12px;border:1.5px solid #E2E8F0;">'
    +'<div style="font-size:13px;font-weight:700;color:#475569;margin-bottom:8px;">เลือกห้องเรียน</div>'
    +'<select id="sgscfg-room" style="width:100%;padding:9px 12px;border:1.5px solid #E2E8F0;border-radius:10px;font-size:14px;font-family:Sarabun,sans-serif;background:#fff;">'+roomOpts+'</select>'
    +'</div>';

  // sections
  html+='<div class="sgscfg-grid" style="display:grid;gap:10px;margin-bottom:14px;">';
  _sgsCfg.sections.forEach(function(sec){
    var selMax=sec.hws.reduce(function(s,n){var h=hws.find(function(x){return x.num===n;});return s+(h?h.maxScore||100:0);},0);
    var secOk=sec.hws.length>0&&selMax===sec.max;
    var valColor=sec.hws.length===0?'#94A3B8':secOk?'#16A34A':'#F59E0B';
    var valMsg=sec.hws.length===0?'ยังไม่ได้เลือก':secOk?'✅ ครบ':selMax>sec.max?'⚠️ งานเกิน '+selMax+'/'+sec.max+' (ปรับสัดส่วนลง)':'⏳ งานยังไม่ครบ '+selMax+'/'+sec.max+' (ปรับสัดส่วนให้)';
    var hwOpts=hws.map(function(h){
      var on=sec.hws.indexOf(h.num)>=0;
      var other=null;
      if(!on)_sgsCfg.sections.forEach(function(o){if(o.id!==sec.id&&o.hws.indexOf(h.num)>=0)other=o;});
      return '<div class="sgscfg-row" role="checkbox" aria-checked="'+on+'" tabindex="0" onclick="_sgsToggleHw(\''+sec.id+'\','+h.num+')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();_sgsToggleHw(\''+sec.id+'\','+h.num+');}" '
        +'style="display:flex;align-items:center;gap:10px;min-height:44px;padding:6px 10px;margin-bottom:6px;border-radius:10px;cursor:pointer;-webkit-tap-highlight-color:transparent;border:1.5px solid '+(on?'#86EFAC':'#E2E8F0')+';background:'+(on?'#F0FDF4':other?'#F8FAFC':'#fff')+';">'
        +'<span style="flex:none;width:22px;height:22px;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:800;color:#fff;border:2px solid '+(on?'#16A34A':'#CBD5E1')+';background:'+(on?'#16A34A':'#fff')+';">'+(on?'✓':'')+'</span>'
        +'<span style="flex:1;min-width:0;font-size:14px;color:'+(other?'#64748B':'#0F172A')+';word-break:break-word;">งาน '+h.num+' · '+escapeHtml(h.title||'')+'</span>'
        +(other?'<span style="flex:none;font-size:11px;background:#E2E8F0;color:#475569;border-radius:6px;padding:2px 8px;">อยู่ใน'+escapeHtml(other.name)+'</span>':'<span style="flex:none;font-size:12px;color:#64748B;">เต็ม '+(h.maxScore||100)+'</span>')
        +'</div>';
    }).join('')||'<div style="font-size:12px;color:#94A3B8;padding:8px 0;">ห้องนี้ยังไม่มีงาน</div>';
    html+='<div style="background:#fff;border-radius:12px;padding:12px;border:1.5px solid '+(secOk?'#86EFAC':'#E2E8F0')+';box-shadow:0 1px 4px rgba(0,0,0,.04);">'
      +'<div style="font-size:13px;font-weight:800;color:#0F172A;margin-bottom:8px;">'+sec.name+'</div>'
      +'<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">'
      +'<span style="font-size:12px;color:#64748B;">เต็ม</span>'
      +'<input type="text" inputmode="numeric" maxlength="3" class="sgscfg-max" data-sec="'+sec.id+'" value="'+sec.max+'" '
      +'style="width:58px;padding:5px;border:1.5px solid #BFDBFE;border-radius:8px;font-size:14px;font-weight:700;text-align:center;font-family:Sarabun,sans-serif;">'
      +'<span style="font-size:11px;font-weight:700;color:'+valColor+';">'+valMsg+'</span>'
      +'</div>'
      +'<div style="font-size:11px;color:#64748B;margin-bottom:6px;">แตะงานเพื่อเลือก / เอาออก</div>'
      +hwOpts
      +'</div>';
  });
  html+='</div>';

  // validate total + save
  var allSecOk=_sgsCfg.sections.every(function(sec){
    var sm=sec.hws.reduce(function(s,n){var h=hws.find(function(x){return x.num===n;});return s+(h?h.maxScore||100:0);},0);
    return sec.hws.length>0&&sm===sec.max;
  });
  var canSave=_sgsCfg.sections.some(function(sec){return sec.hws.length>0;});
  html+='<div style="background:#F8FAFC;border-radius:12px;padding:12px 14px;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;">'
    +'<div style="font-size:13px;font-weight:700;color:'+(totalOk?'#16A34A':'#F59E0B')+';"> รวมคะแนนเต็ม: '+totalMax+'/100</div>'
    +'<div style="font-size:12px;color:'+(canSave?'#16A34A':'#F59E0B')+';font-weight:700;">'+(!canSave?'⚠️ ติ๊กงานอย่างน้อย 1 ช่อง':(totalOk&&allSecOk?'✅ ครบ 100 พร้อมบันทึก':'💾 บันทึกได้ (ยังไม่ครบ 100 ก็เช็คใน SGS ได้)'))+'</div>'
    +'</div>'
    +'<div style="display:flex;gap:8px;">'
    +'<button id="sgscfg-save-btn" onclick="_sgsSaveCfg()" style="flex:1;padding:12px;background:'+(canSave?'#2563EB':'#94A3B8')+';color:#fff;border:none;border-radius:12px;font-size:14px;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">'+(canSave?'💾 บันทึกตั้งค่า':'⚠️ ติ๊กงานอย่างน้อย 1 ช่องก่อน')+'</button>'
    +'</div>';

  el.innerHTML=html;

  // events
  document.getElementById('sgscfg-room').onchange=function(){_sgsRoom=this.value;_renderSGSConfig();};
  document.querySelectorAll('.sgscfg-max').forEach(function(inp){
    inp.oninput=function(){
      var sec=_sgsCfg.sections.find(function(s){return s.id===inp.dataset.sec;});
      if(sec){
        sec.max=Math.min(100,parseInt(String(inp.value).replace(/\D/g,''))||0);
        var sid=inp.dataset.sec;
        _renderSGSConfig();
        var ni=document.querySelector('.sgscfg-max[data-sec="'+sid+'"]');
        if(ni){ni.focus();try{var L=ni.value.length;ni.setSelectionRange(L,L);}catch(e){}}
      }
    };
  });
}

function _sgsToggleHw(secId,num){
  var sec=_sgsCfg.sections.find(function(x){return x.id===secId;});if(!sec)return;
  var y=window.pageYOffset;
  var i=sec.hws.indexOf(num);
  if(i>=0)sec.hws.splice(i,1);
  else{_sgsCfg.sections.forEach(function(o){var j=o.hws.indexOf(num);if(j>=0)o.hws.splice(j,1);});sec.hws.push(num);}
  _renderSGSConfig();
  window.scrollTo(0,y);
}

async function _sgsSaveCfg(){
  if(!CURRENT_TEACHER)return;
  var room=_sgsRoom;
  var key='sgs_cfg_'+room+'_'+CURRENT_TEACHER.id+'_t'+(DB.currentTerm||1);
  var val={sections:_sgsCfg.sections.map(function(s){return {id:s.id,name:s.name,max:s.max,hws:s.hws.slice(),minScore:s.minScore||0};})};
  try{
    var btn=document.getElementById('sgscfg-save-btn');
    if(btn){btn.textContent='⏳ กำลังบันทึก...';btn.disabled=true;}
    var {data:ex}=await SB.from('settings').select('key').eq('key',key).maybeSingle();
    if(ex){await SB.from('settings').update({value:val}).eq('key',key);}
    else{await SB.from('settings').insert({key:key,value:val});}
    _sgsCfgCache[room+'_t'+(DB.currentTerm||1)]=val;
    if(typeof toast==='function')toast('บันทึกตั้งค่า SGS สำเร็จ ✅');
    _renderSGSConfig();
  }catch(err){
    alert('บันทึกไม่สำเร็จ: '+err.message);
    _renderSGSConfig();
  }
}

async function _sgsLoadCfg(room){
  if(!CURRENT_TEACHER||!room)return false;
  var cacheKey=room+'_t'+(DB.currentTerm||1);
  if(_sgsCfgCache[cacheKey]){
    _applySGSCfg(_sgsCfgCache[cacheKey]);return true;
  }
  var key='sgs_cfg_'+room+'_'+CURRENT_TEACHER.id+'_t'+(DB.currentTerm||1);
  try{
    var {data}=await SB.from('settings').select('value').eq('key',key).maybeSingle();
    if(data&&data.value&&data.value.sections){
      _sgsCfgCache[cacheKey]=data.value;
      _applySGSCfg(data.value);return true;
    }
  }catch(e){}
  // ไม่พบ config → รีเซ็ตค่าให้เป็น default ไม่ให้ค่าเทอมก่อนค้างอยู่
  _sgsResetCfg();
  return false;
}

function _applySGSCfg(cfg){
  _sgsCfg.sections.forEach(function(sec){
    var saved=cfg.sections.find(function(s){return s.id===sec.id;});
    if(saved){sec.max=saved.max;sec.hws=saved.hws.slice();sec.minScore=saved.minScore||0;}
  });
}


function _sgsSwitchRoom(room){
  _sgsRoom=room;
  var sel=document.getElementById('sgs-room-selector');
  if(sel){
    sel.querySelectorAll('.sgs-room-tab').forEach(function(b){
      var r=b.textContent.trim();
      b.style.background=r===room?'#2563EB':'#fff';
      b.style.color=r===room?'#fff':'#475569';
      b.style.borderColor=r===room?'#2563EB':'#E2E8F0';
    });
  }
  openSGSTo('sgs-content-main');
}

window.addEventListener('load', () => {
  checkSetupOnLoad();
  setTimeout(loadSiteTheme,0);
  checkResetRedirect();
  initMobileModals();
  // ===== BARCODE SCANNER (USB/Bluetooth) =====
(function(){
  let barcodeBuffer = '';
  let barcodeTimer = null;
  const BARCODE_TIMEOUT = 50; // ms ระหว่างตัวอักษร
  const MIN_LENGTH = 3;

  document.addEventListener('keydown', function(e) {
    // ไม่รับถ้ากำลังพิมพ์ใน input หรือ textarea
    if(!document.activeElement) return;
    const tag = document.activeElement.tagName;
    if(tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    // ไม่รับถ้าหน้า admin ไม่ได้เปิดอยู่
    const adminScreen = document.getElementById('s-admin');
    if(!adminScreen || !adminScreen.classList.contains('on')) return;

    // ไม่รับถ้าไม่ได้อยู่หน้าสแกน
    const scanPage = document.getElementById('ap-scan');
    if(!scanPage || !scanPage.classList.contains('on')) return;

    if(e.key === 'Enter') {
      // Enter = จบการสแกน
      if(barcodeBuffer.length >= MIN_LENGTH) {
        const code = barcodeBuffer.trim();
        barcodeBuffer = '';
        clearTimeout(barcodeTimer);
        recordScan(code);
      }
      barcodeBuffer = '';
      return;
    }

    // รับเฉพาะตัวเลขและตัวอักษร
    if(e.key && e.key.length === 1) {
      barcodeBuffer += e.key;
      clearTimeout(barcodeTimer);
      // ถ้าไม่มี input ใหม่ใน 50ms ถือว่าสแกนเสร็จ
      barcodeTimer = setTimeout(() => {
        if(barcodeBuffer.length >= MIN_LENGTH) {
          const code = barcodeBuffer.trim();
          barcodeBuffer = '';
          recordScan(code);
        }
        barcodeBuffer = '';
      }, BARCODE_TIMEOUT);
    }
  });
})();
  document.addEventListener('click', e => {
    const search = document.getElementById('stu-teacher-search');
    const dd = document.getElementById('teacher-dropdown');
    if(dd && search && !search.contains(e.target) && !dd.contains(e.target)){
      dd.style.display = 'none';
    }
  });
});

function initMobileModals(){
  // Add pull-down-to-close for bottom sheet modals
  const sheets = document.querySelectorAll('.modal-sheet, .edit-modal-sheet');
  sheets.forEach(sheet => {
    let startY = 0;
    sheet.addEventListener('touchstart', e => { startY = e.touches[0].clientY; }, {passive:true});
    sheet.addEventListener('touchend', e => {
      const dy = e.changedTouches[0].clientY - startY;
      if(dy > 80) { // swipe down 80px to close
        const overlay = sheet.closest('.modal-overlay, .edit-modal-overlay');
        if(overlay) overlay.classList.remove('on');
        const editOverlay = document.getElementById('edit-stu-modal');
        if(sheet.closest('#edit-stu-modal')) closeEditStu();
        const exportOverlay = document.getElementById('export-modal');
        if(sheet.closest('#export-modal')) closeExportModal();
      }
    }, {passive:true});
  });
}
// ╔══════════════════════════════════════════════════════╗
// ║  SECTION J: AI (ใช้ตรวจสลิป)                         ║
// ╚══════════════════════════════════════════════════════╝

let ANTHROPIC_KEY = '';

// AI เรียกผ่าน Supabase Edge Function "ai-proxy" (คีย์เก็บเป็น Secret ฝั่งเซิร์ฟเวอร์ ไม่อยู่ในเบราว์เซอร์)
async function loadAnthropicKey() { /* เลิกใช้: คีย์ไม่ถูกโหลดมาที่เบราว์เซอร์แล้ว */ ANTHROPIC_KEY = ''; }
async function callClaude(body) {
  if(!SB || !SB.functions) throw new Error('ยังไม่ได้เชื่อมต่อ Supabase');
  const { data, error } = await SB.functions.invoke('ai-proxy', { body });
  if(error) {
    let msg = error.message || 'เรียก AI ไม่สำเร็จ';
    try { const j = await error.context.json(); if(j && j.error) msg = j.error; } catch(e) {}
    if(/not found|404|Failed to send/i.test(msg)) msg = 'ยังไม่ได้ติดตั้ง Edge Function ai-proxy (ดูหน้า Super Admin → AI)';
    throw new Error(msg);
  }
  if(data && data.error) throw new Error(typeof data.error==='string'?data.error:(data.error.message||'AI error'));
  return data;
}




// ╔══════════════════════════════════════════════════════╗
// ║  PREMIUM EXPIRY & LOCKED DATA SYSTEM                ║
// ╚══════════════════════════════════════════════════════╝

async function checkAndDowngradePremium() {
  if(!CURRENT_TEACHER || !SB) return;
  if(CURRENT_TEACHER.plan !== 'premium') return;
  const exp = CURRENT_TEACHER.plan_expires_at;
  if(!exp || new Date(exp) > new Date()) return;

  // Downgrade to free
  try {
    await SB.from('teachers').update({plan:'free', plan_expires_at: null}).eq('id', CURRENT_TEACHER.id);
    CURRENT_TEACHER.plan = 'free';
    CURRENT_TEACHER.plan_expires_at = null;
    renderPlanBanner();
    // Check locked HWs
    const locked = getLockedHomeworks();
    if(locked.length > 0) {
      showLockedDataBanner(locked.length);
    } else {
      toast('แผน Premium หมดอายุแล้ว — เปลี่ยนเป็น Free Plan', 'warn');
    }
  } catch(e) { console.error('downgrade error', e); }
}

function isHWLocked(hw) {
  if(isPremium()) return false;
  const sorted = [...DB.homeworks].sort((a,b) => a.num - b.num);
  const idx = sorted.findIndex(h => h.num === hw.num);
  return idx >= FREE_LIMITS.homeworks;
}

function getLockedHomeworks() {
  if(isPremium()) return [];
  return DB.homeworks.filter(hw => isHWLocked(hw));
}

function checkLockedDataOnLoad() {
  if(isPremium()) return;
  const locked = getLockedHomeworks();
  if(locked.length > 0) showLockedDataBanner(locked.length);
}

function showLockedDataBanner(count) {
  const existing = document.getElementById('locked-data-banner');
  if(existing) existing.remove();
  const banner = document.createElement('div');
  banner.id = 'locked-data-banner';
  banner.style.cssText = 'position:fixed;top:64px;left:0;right:0;z-index:9000;padding:10px 16px;background:linear-gradient(135deg,#EF4444,#B91C1C);color:#fff;display:flex;align-items:center;justify-content:space-between;gap:10px;font-family:Sarabun,sans-serif;box-shadow:0 4px 12px rgba(239,68,68,0.4);';
  banner.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;">
      <span style="font-size:18px;">🔒</span>
      <div>
        <div style="font-size:13px;font-weight:700;">ชิ้นงาน ${count} ชิ้นถูกล็อค</div>
        <div style="font-size:11px;opacity:0.85;">แผน Premium หมดอายุ — ชิ้นงานที่เกิน ${FREE_LIMITS.homeworks} ชิ้นถูกล็อคชั่วคราว</div>
      </div>
    </div>
    <button onclick="openRenewalFlow()" style="padding:7px 14px;font-size:12px;font-weight:700;border-radius:10px;border:none;background:#fff;color:#B91C1C;cursor:pointer;white-space:nowrap;font-family:Sarabun,sans-serif;">💳 อัพเกรดพรีเมี่ยม</button>`;
  document.body.appendChild(banner);
}

// ============================================================
//  RENEWAL FLOW
// ============================================================
let _renewalSlipFile = null;
let _renewalPayInfo = null;

async function openRenewalFlow() {
  if(!checkFeatureGate('renewal','ระบบชำระเงิน', false)) return;
  const modal = document.getElementById('renewal-modal');
  if(!modal) return;
  // Adjust title based on context
  const titleEl = document.getElementById('renewal-modal-title');
  const _lockedHWs = getLockedHomeworks();
  if(titleEl) titleEl.textContent = _lockedHWs.length > 0 ? 'ต่ออายุ Premium' : 'อัพเกรดพรีเมี่ยม';

  // Load payment info
  try {
    if(SB) {
      const {data} = await SB.from('settings').select('value').eq('key','payment_info').maybeSingle();
      _renewalPayInfo = data?.value || null;
    }
  } catch(e) {}

  // Render locked HWs
  const locked = getLockedHomeworks();
  const lockedEl = document.getElementById('renewal-locked-list');
  if(lockedEl) {
    lockedEl.innerHTML = locked.length
      ? locked.map(h => `<div style="display:flex;align-items:center;gap:8px;padding:6px 10px;background:#FEE2E2;border-radius:8px;margin-bottom:4px;">
          <span style="font-size:16px;">🔒</span>
          <div style="flex:1;"><div style="font-size:13px;font-weight:700;color:var(--text);">งานครั้งที่ ${h.num}: ${escapeHtml(h.title)}</div>
          <div style="font-size:11px;color:var(--text2);">${h.subject||'ไม่มีวิชา'} · เต็ม ${h.maxScore||100} คะแนน</div></div>
        </div>`).join('')
      : '<div style="font-size:13px;color:var(--text3);text-align:center;padding:12px;">ไม่มีชิ้นงานที่ถูกล็อค</div>';
  }

  // Render payment info
  const payEl = document.getElementById('renewal-pay-info');
  if(payEl && _renewalPayInfo) {
    const p = _renewalPayInfo;
    const rawAmount = (p.amount || '').replace(/[^0-9.,]/g, '').replace(',','.');
    payEl.innerHTML = `
      <div style="background:linear-gradient(135deg,#F0FDF4,#DCFCE7);border:1.5px solid #86EFAC;border-radius:12px;padding:14px;">
        <div style="font-size:13px;font-weight:700;color:var(--green-dark);margin-bottom:8px;">💳 ข้อมูลการชำระเงิน</div>
        <div style="display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:13px;">
          <span style="color:var(--text2);">ธนาคาร</span><span style="font-weight:600;">${p.bank||'-'}</span>
          <span style="color:var(--text2);">เลขบัญชี</span><span style="font-weight:700;font-size:15px;letter-spacing:1px;">${p.account||'-'}</span>
          <span style="color:var(--text2);">ชื่อบัญชี</span><span style="font-weight:600;">${p.name||'-'}</span>
          <span style="color:var(--text2);">ยอดชำระ</span><span style="font-weight:800;font-size:16px;color:var(--green-dark);">${p.amount||'-'}</span>
        </div>
      </div>`;
  } else if(payEl) {
    payEl.innerHTML = '<div style="font-size:13px;color:var(--text3);text-align:center;padding:12px;">ยังไม่ได้ตั้งค่าข้อมูลการชำระเงิน</div>';
  }

  // Reset slip area
  _renewalSlipFile = null;
  const previewEl = document.getElementById('renewal-slip-preview');
  if(previewEl) previewEl.innerHTML = '';
  const statusEl = document.getElementById('renewal-verify-status');
  if(statusEl) statusEl.innerHTML = '';
  const submitBtn = document.getElementById('renewal-submit-btn');
  if(submitBtn) submitBtn.style.display = 'none';

  modal.style.display = 'flex';
}

function closeRenewalFlow() {
  const modal = document.getElementById('renewal-modal');
  if(modal) modal.style.display = 'none';
}

function handleRenewalSlipSelect(e) {
  const file = e.target.files[0];
  if(!file) return;
  _renewalSlipFile = file;
  const preview = document.getElementById('renewal-slip-preview');
  if(preview) {
    const url = URL.createObjectURL(file);
    preview.innerHTML = `<img src="${url}" style="width:100%;max-height:180px;object-fit:contain;border-radius:10px;border:1.5px solid var(--border);">
      <div style="font-size:12px;color:var(--text3);margin-top:4px;text-align:center;">${file.name}</div>`;
  }
  const submitBtn = document.getElementById('renewal-submit-btn');
  if(submitBtn) submitBtn.style.display = 'block';
  const statusEl = document.getElementById('renewal-verify-status');
  if(statusEl) statusEl.innerHTML = '';
}

async function submitRenewalSlip() {
  if(!_renewalSlipFile) { toast('กรุณาเลือกสลิปก่อน','err'); return; }

  const btn = document.getElementById('renewal-submit-btn');
  const statusEl = document.getElementById('renewal-verify-status');
  if(btn) { btn.disabled = true; btn.textContent = '⏳ กำลังตรวจสอบ...'; }
  if(statusEl) statusEl.innerHTML = '<div style="text-align:center;padding:8px;font-size:13px;color:var(--text2);">🤖 AI กำลังอ่านสลิป...</div>';

  try {
    // Read file as base64
    const base64 = await new Promise((res, rej) => {
      const reader = new FileReader();
      reader.onload = () => res(reader.result.split(',')[1]);
      reader.onerror = rej;
      reader.readAsDataURL(_renewalSlipFile);
    });
    const mediaType = _renewalSlipFile.type || 'image/jpeg';

    // Parse required amount from payment info
    const rawAmount = (_renewalPayInfo?.amount || '').replace(/[^0-9.]/g, '');
    const requiredAmount = parseFloat(rawAmount) || 0;

    // AI verify slip
    const readAmount = await verifySlipAmountWithAI(base64, mediaType);

    const match = requiredAmount > 0 && readAmount > 0 && Math.abs(readAmount - requiredAmount) <= 10;

    if(statusEl) {
      statusEl.innerHTML = `
        <div style="padding:12px;border-radius:10px;text-align:center;background:${match?'#DCFCE7':'#FEE2E2'};border:1.5px solid ${match?'#86EFAC':'#FCA5A5'};">
          <div style="font-size:20px;margin-bottom:4px;">${match?'✅':'❌'}</div>
          <div style="font-size:13px;font-weight:700;color:${match?'var(--green-dark)':'var(--red)'};">
            ${match ? 'ยอดตรงกัน! กำลังปลดล็อค...' : `ยอดไม่ตรง (AI อ่านได้: ฿${readAmount} · ต้องการ: ฿${requiredAmount})`}
          </div>
        </div>`;
    }

    if(match) {
      // Upload slip & unlock premium
      await activatePremiumAfterPayment(base64, mediaType);
    } else {
      if(btn) { btn.disabled = false; btn.textContent = '🤖 ตรวจสอบสลิปอีกครั้ง'; }
    }
  } catch(err) {
    if(statusEl) statusEl.innerHTML = `<div style="padding:10px;border-radius:8px;background:#FEE2E2;color:var(--red);font-size:13px;text-align:center;">เกิดข้อผิดพลาด: ${err.message}</div>`;
    if(btn) { btn.disabled = false; btn.textContent = '🤖 ตรวจสอบสลิป'; }
  }
}

async function verifySlipAmountWithAI(base64, mediaType) {
  const data = await callClaude({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 100,
      messages: [{role:'user', content:[
        {type:'image', source:{type:'base64', media_type: mediaType, data: base64}},
        {type:'text', text:'ดูสลิปการโอนเงินนี้ แล้วบอกยอดเงินที่โอน ตอบเฉพาะตัวเลขเป็นบาทเท่านั้น เช่น 299 หรือ 1490 ห้ามใส่ข้อความอื่นใด'}
      ]}]
    });
  const text = data.content?.[0]?.text?.trim() || '0';
  return parseFloat(text.replace(/[^0-9.]/g, '')) || 0;
}

async function activatePremiumAfterPayment(base64, mediaType) {
  try {
    // Upload slip to storage
    const path = `slips/${CURRENT_TEACHER.id}_renewal_${Date.now()}.jpg`;
    let slipUrl = '';
    if(SB) {
      const blob = await (await fetch(`data:${mediaType};base64,${base64}`)).blob();
      const {data:upData} = await SB.storage.from('slips').upload(path, blob, {upsert:true, contentType:mediaType});
      if(upData) {
        const {data:urlData} = SB.storage.from('slips').getPublicUrl(path);
        slipUrl = urlData?.publicUrl || '';
      }
      // Set plan back to premium (30 days default)
      const newExpiry = new Date();
      newExpiry.setDate(newExpiry.getDate() + 30);
      await SB.from('teachers').update({
        plan: 'premium',
        plan_expires_at: newExpiry.toISOString(),
        plan_requested: null,
        slip_url: slipUrl || undefined,
        slip_uploaded_at: new Date().toISOString()
      }).eq('id', CURRENT_TEACHER.id);
      CURRENT_TEACHER.plan = 'premium';
      CURRENT_TEACHER.plan_expires_at = newExpiry.toISOString();
    }
    // Remove banner & close modal
    setTimeout(() => {
      const banner = document.getElementById('locked-data-banner');
      if(banner) banner.remove();
      closeRenewalFlow();
      renderPlanBanner();
      renderManage();
      populateHWDropdown();
      toast('🎉 ปลดล็อคสำเร็จ! ใช้งาน Premium ต่อได้เลย');
    }, 1500);
  } catch(err) {
    console.error('activate premium error', err);
    toast('เกิดข้อผิดพลาดในการปลดล็อค: '+err.message, 'err');
  }
}

// ============================================================
//  ADMIN UI STATS
// ============================================================
function renderSAStats(teachers) {
  const el = document.getElementById('sa-stats-row');
  if(!el) return;
  const total = teachers.length;
  const approved = teachers.filter(t=>t.status==='approved').length;
  const premium = teachers.filter(t=>t.plan==='premium').length;
  const pending = teachers.filter(t=>t.status==='pending'||t.status==='slip_uploaded').length;
  const expired = teachers.filter(t=>{
    if(t.plan!=='premium') return false;
    return t.plan_expires_at && new Date(t.plan_expires_at) < new Date();
  }).length;
  // Compact sidebar stats
  el.innerHTML = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
      <div style="background:rgba(255,255,255,0.08);border-radius:10px;padding:8px;text-align:center;">
        <div style="font-size:20px;font-weight:800;color:#fff;">${total}</div>
        <div style="font-size:10px;color:#64748B;">ทั้งหมด</div>
      </div>
      <div style="background:rgba(34,197,94,0.15);border-radius:10px;padding:8px;text-align:center;">
        <div style="font-size:20px;font-weight:800;color:#4ADE80;">${approved}</div>
        <div style="font-size:10px;color:#4ADE80;">อนุมัติ</div>
      </div>
      <div style="background:rgba(139,92,246,0.15);border-radius:10px;padding:8px;text-align:center;">
        <div style="font-size:20px;font-weight:800;color:#A78BFA;">${premium}</div>
        <div style="font-size:10px;color:#A78BFA;">Premium</div>
      </div>
      <div style="background:rgba(245,158,11,0.15);border-radius:10px;padding:8px;text-align:center;">
        <div style="font-size:20px;font-weight:800;color:#FCD34D;">${pending}</div>
        <div style="font-size:10px;color:#FCD34D;">รอ</div>
      </div>
    </div>
    ${expired > 0 ? `<div style="margin-top:6px;background:rgba(239,68,68,0.2);border-radius:8px;padding:6px 8px;font-size:11px;color:#FCA5A5;font-weight:700;">⚠️ ${expired} Premium หมดอายุ</div>` : ''}`;
}

// ╔══════════════════════════════════════════════════════╗
// ║  ANNOUNCEMENT SYSTEM                                ║
// ╚══════════════════════════════════════════════════════╝

let _announceType = 'info';
let _announceData = null;

const ANNOUNCE_THEMES = {
  info:        { bg:'linear-gradient(135deg,#DBEAFE,#BFDBFE)', color:'#1D4ED8', icon:'ℹ️', label:'ประกาศข้อมูล',  btnBg:'#2563EB', title:'ประกาศจากแอดมิน' },
  update:      { bg:'linear-gradient(135deg,#DCFCE7,#BBF7D0)', color:'#15803D', icon:'🚀', label:'อัพเดตใหม่',    btnBg:'#16A34A', title:'มีการอัพเดต' },
  warning:     { bg:'linear-gradient(135deg,#FEF3C7,#FDE68A)', color:'#B45309', icon:'⚠️', label:'แจ้งเตือน',    btnBg:'#D97706', title:'แจ้งเตือนสำคัญ' },
  maintenance: { bg:'linear-gradient(135deg,#FEE2E2,#FECACA)', color:'#B91C1C', icon:'🔧', label:'ปิดปรับปรุง',  btnBg:'#DC2626', title:'แจ้งปิดปรับปรุงระบบ' },
};

function setAnnounceType(type, btn) {
  _announceType = type;
  document.querySelectorAll('.ann-type-btn').forEach(b => {
    b.style.borderColor = 'var(--border)';
    b.style.background = '#fff';
    b.style.color = 'var(--text2)';
  });
  if(btn) {
    const th = ANNOUNCE_THEMES[type] || ANNOUNCE_THEMES.info;
    btn.style.borderColor = th.btnBg;
    btn.style.background = th.bg;
    btn.style.color = th.color;
  }
}

async function loadAnnouncementSettings() {
  if(!SB) return;
  try {
    const { data } = await SB.from('settings').select('value').eq('key','announcement').maybeSingle();
    _announceData = data?.value || null;
    if(_announceData) {
      const el = document.getElementById('announce-text');
      const cb = document.getElementById('announce-enabled');
      if(el) el.value = _announceData.text || '';
      if(cb) cb.checked = !!_announceData.enabled;
      if(_announceData.type) {
        _announceType = _announceData.type;
        const btn = document.getElementById('ann-type-' + _announceData.type);
        if(btn) setAnnounceType(_announceData.type, btn);
      }
    }
  } catch(e) {}
}

function toggleAnnouncementEnabled(checked) {
  // Auto-save toggle state
  saveAnnouncement(checked);
}

async function saveAnnouncement(overrideEnabled) {

  const btn = document.getElementById('announce-save-btn');
  const statusEl = document.getElementById('announce-status');
  const showStatus = (msg, ok) => {
    if(statusEl) {
      statusEl.textContent = msg;
      statusEl.style.display = 'block';
      statusEl.style.background = ok ? '#DCFCE7' : '#FEE2E2';
      statusEl.style.color = ok ? '#15803D' : '#B91C1C';
    }
    toast2(msg, ok ? 'ok' : 'err');
  };

  if(!USE_SUPABASE || !SB) { showStatus('❌ ต้องเชื่อมต่อ Supabase ก่อน', false); return; }

  const text = (document.getElementById('announce-text')?.value || '').trim();
  const enabled = overrideEnabled !== undefined ? overrideEnabled : !!(document.getElementById('announce-enabled')?.checked);

  if(!text && enabled) {
    showStatus('❌ กรุณากรอกข้อความประกาศก่อนเปิดใช้งาน', false);
    const cb = document.getElementById('announce-enabled');
    if(cb) cb.checked = false;
    return;
  }

  if(btn) { btn.disabled = true; btn.textContent = '⏳ กำลังบันทึก...'; }
  if(statusEl) statusEl.style.display = 'none';

  const data = { text, enabled, type: _announceType, updatedAt: new Date().toISOString() };
  const { data: existing } = await SB.from('settings').select('key').eq('key','announcement').maybeSingle();
  const { error } = existing
    ? await SB.from('settings').update({ value: data }).eq('key','announcement')
    : await SB.from('settings').insert({ key: 'announcement', value: data });

  if(btn) { btn.disabled = false; btn.innerHTML = '💾 บันทึกประกาศ'; }

  if(error) { showStatus('❌ บันทึกไม่สำเร็จ: ' + error.message, false); return; }
  _announceData = data;
  showStatus(enabled ? '✅ บันทึกและเปิดประกาศแล้ว' : '✅ บันทึกประกาศแล้ว (ยังปิดอยู่)', true);
  setTimeout(() => { if(statusEl) statusEl.style.display='none'; }, 4000);
}

function previewAnnouncement() {
  const text = (document.getElementById('announce-text')?.value || '').trim();
  if(!text) { toast2('กรอกข้อความก่อนดูตัวอย่าง', 'warn'); return; }
  showAnnouncementPopup({ text, type: _announceType, enabled: true, updatedAt: new Date().toISOString() });
}

async function checkAnnouncement() {
  if(!SB) return;
  // Show only once per browser session
  if(sessionStorage.getItem('ann_dismissed')) return;
  try {
    const { data } = await SB.from('settings').select('value').eq('key','announcement').maybeSingle();
    const ann = data?.value;
    if(!ann || !ann.enabled || !ann.text) return;
    // Check if same announcement was already dismissed this session
    const lastSeen = sessionStorage.getItem('ann_seen_at');
    if(lastSeen === ann.updatedAt) return;
    showAnnouncementPopup(ann);
  } catch(e) {}
}

function showAnnouncementPopup(ann) {
  const overlay = document.getElementById('announcement-overlay');
  if(!overlay) return;
  const th = ANNOUNCE_THEMES[ann.type] || ANNOUNCE_THEMES.info;
  // Header
  const header = document.getElementById('announcement-header');
  if(header) header.style.background = th.bg;
  const icon = document.getElementById('announcement-icon');
  if(icon) icon.textContent = th.icon;
  const typeLabel = document.getElementById('announcement-type-label');
  if(typeLabel) { typeLabel.textContent = th.label; typeLabel.style.color = th.color; }
  const title = document.getElementById('announcement-title');
  if(title) { title.textContent = th.title; title.style.color = '#1E293B'; }
  // Body
  const body = document.getElementById('announcement-body');
  if(body) body.textContent = ann.text;
  // Date
  const dateEl = document.getElementById('announcement-date');
  if(dateEl && ann.updatedAt) {
    dateEl.textContent = 'ประกาศเมื่อ ' + new Date(ann.updatedAt).toLocaleString('th-TH', { day:'numeric', month:'short', year:'2-digit', hour:'2-digit', minute:'2-digit' });
  }
  // Button
  const btn = document.getElementById('announcement-close-btn');
  if(btn) { btn.style.background = th.btnBg; btn.style.color = '#fff'; }
  overlay.style.display = 'flex';
  // Store seen state
  if(ann.updatedAt) sessionStorage.setItem('ann_seen_at', ann.updatedAt);
}

function closeAnnouncement() {
  const overlay = document.getElementById('announcement-overlay');
  if(overlay) overlay.style.display = 'none';
  sessionStorage.setItem('ann_dismissed', '1');
}

// ╔══════════════════════════════════════════════════════╗
// ║  ATTENDANCE SYSTEM (เช็คชื่อ)                       ║
// ╚══════════════════════════════════════════════════════╝

let _attRecords = {};   // {studentId: status}
let _attLoaded = false;
let _attIsDouble = false; // true = คาบคู่ (นับมา/ขาด เป็น 2 คาบ)

const ATT_STATUS = {
  present:  { label:'มา',     icon:'✅', bg:'#DCFCE7', color:'#15803D', border:'#86EFAC' },
  absent:   { label:'ขาด',    icon:'❌', bg:'#FEE2E2', color:'#B91C1C', border:'#FCA5A5' },
  late:     { label:'สาย',    icon:'⏰', bg:'#FEF3C7', color:'#B45309', border:'#FCD34D' },
  sick:     { label:'ลาป่วย', icon:'🤒', bg:'#FFF1F2', color:'#BE123C', border:'#FDA4AF' },
  personal: { label:'ลากิจ',  icon:'📋', bg:'#F5F3FF', color:'#6D28D9', border:'#C4B5FD' },
};

// นักเรียนที่เช็คชื่อได้ในห้อง: เฉพาะคนที่ยังเรียนอยู่ เรียงตามเลขที่
function _attActiveStudents(room){
  return DB.students.filter(s=>s.room===room&&(!s.status||s.status==='active')).sort(stuCmp);
}
function _attLocalDate(){var d=new Date();return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);}
function initAttendanceTab() {
  _attStatsData = null; // clear cache ทุกครั้ง เพื่อไม่ให้ข้อมูลเทอมเก่าค้าง
  // Populate room selector
  const sel = document.getElementById('att-room-sel');
  if(!sel) return;
  const rooms = DB.rooms || [...new Set(DB.students.map(s=>s.room))].filter(Boolean).sort();
  sel.innerHTML = rooms.map(r=>`<option value="${r}">${r}</option>`).join('');

  // Set today's date
  const dateEl = document.getElementById('att-date');
  if(dateEl && !dateEl.value) {
    dateEl.value = _attLocalDate();
  }

  // Inject or update term badge near room selector
  const t = DB.currentTerm || 1;
  let termBadge = document.getElementById('att-term-badge');
  if(!termBadge) {
    termBadge = document.createElement('div');
    termBadge.id = 'att-term-badge';
    termBadge.style.cssText = 'display:inline-block;padding:4px 12px;border-radius:20px;font-size:12px;font-weight:800;margin:0 0 10px 0;font-family:Sarabun,sans-serif;';
    sel.parentElement && sel.parentElement.insertBefore(termBadge, sel);
  }
  termBadge.textContent = t === 1 ? '☀️ ภาคเรียนที่ 1' : '🍂 ภาคเรียนที่ 2';
  termBadge.style.background = t === 1 ? '#FEF3C7' : '#F5F3FF';
  termBadge.style.color = t === 1 ? '#B45309' : '#6D28D9';

  renderAttendanceList();
}

function renderAttendanceList() {
  const room = document.getElementById('att-room-sel')?.value || '';
  const date = document.getElementById('att-date')?.value || '';
  if(!room) return;

  const students = _attActiveStudents(room);

  // Load saved records if date+room changed
  _attLoaded = false;
  loadAttendanceForDate(date, room).then(() => {
    const dblEl = document.getElementById('att-double-period');
    if(dblEl) dblEl.checked = _attIsDouble;
    _buildStudentList(students);
    updateAttSummary();
  });
}

async function loadAttendanceForDate(date, room) {
  if(!SB || !date || !room) {
    // default all present
    const students = _attActiveStudents(room);
    _attRecords = {};
    _attIsDouble = false;
    students.forEach(s => _attRecords[s.id] = 'present');
    return;
  }
  const dateKey = date.replace(/-/g,'');
  const roomKey = room.replace(/[^a-zA-Z0-9ก-ฮ]/g,'_');
  const term = DB.currentTerm || 1;
  const key = `att_t${term}_${dateKey}_${roomKey}`;
  const keyOld = `att_${dateKey}_${roomKey}`; // backward compat
  let { data } = await SB.from('settings').select('value')
    .eq('key', key + '_' + CURRENT_TEACHER.id).maybeSingle();
  // fallback to old key (records saved before term separation)
  if(!data) {
    const { data: dataOld } = await SB.from('settings').select('value')
      .eq('key', keyOld + '_' + CURRENT_TEACHER.id).maybeSingle();
    data = dataOld;
  }

  _attRecords = {};
  _attIsDouble = !!data?.value?.isDouble;
  if(data?.value?.records) {
    // migrate old 'leave' → 'sick'
    data.value.records.forEach(r => { _attRecords[r.id] = r.status === 'leave' ? 'sick' : r.status; });
  } else {
    _attActiveStudents(room).forEach(s => _attRecords[s.id] = 'present');
  }
  _attLoaded = true;
}

function _buildStudentList(students) {
  const el = document.getElementById('att-student-list');
  if(!el) return;
  if(!students.length) {
    el.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text3);font-size:13px;">ไม่มีนักเรียนในห้องนี้</div>';
    return;
  }
  el.innerHTML = students.map((s, idx) => {
    const cur = _attRecords[s.id] || 'present';
    const btns = Object.entries(ATT_STATUS).map(([key, cfg]) => {
      const isActive = cur === key;
      return `<button onclick="setAttStatus('${s.id}',this,'${key}')"
        title="${cfg.label}"
        style="width:36px;height:36px;font-size:13px;border-radius:7px;border:1.5px solid ${isActive?cfg.border:'#E2E8F0'};background:${isActive?cfg.bg:'#F8FAFC'};color:${isActive?cfg.color:'#94A3B8'};cursor:pointer;font-family:Sarabun,sans-serif;display:flex;align-items:center;justify-content:center;">
        ${cfg.icon}
      </button>`;
    }).join('');
    return `<div style="display:flex;align-items:center;gap:6px;padding:6px 4px;border-bottom:1px solid #F1F5F9;">
      <div style="width:20px;text-align:center;font-size:11px;color:var(--text3);flex-shrink:0;">${stuNo(s)}</div>
      <div style="flex:1;font-size:13px;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(s.name)}</div>
      <div style="display:flex;gap:3px;flex-shrink:0;">${btns}</div>
    </div>`;
  }).join('');
}

function setAttStatus(studentId, btn, status) {
  _attRecords[studentId] = status;
  // Update buttons in this row
  const row = btn.closest('div[style*="display:flex"]');
  if(row) {
    const allBtns = row.querySelectorAll('button');
    const keys = Object.keys(ATT_STATUS);
    allBtns.forEach((b, i) => {
      const k = keys[i];
      const cfg = ATT_STATUS[k];
      const isActive = k === status;
      b.style.borderColor = isActive ? cfg.border : '#E2E8F0';
      b.style.background = isActive ? cfg.bg : '#F8FAFC';
      b.style.color = isActive ? cfg.color : '#94A3B8';
    });
  }
  updateAttSummary();
}

function setAllAttStatus(status) {
  const room = document.getElementById('att-room-sel')?.value || '';
  const students = _attActiveStudents(room);
  students.forEach(s => _attRecords[s.id] = status);
  _buildStudentList(students);
  updateAttSummary();
}

function updateAttSummary() {
  const el = document.getElementById('att-summary');
  if(!el) return;
  const weight = _attIsDouble ? 2 : 1;
  const counts = { present:0, absent:0, late:0, sick:0, personal:0 };
  const _room = document.getElementById('att-room-sel')?.value || '';
  const _ok = new Set(_attActiveStudents(_room).map(s=>s.id));
  Object.entries(_attRecords).forEach(([id,s]) => { if(_ok.has(id)&&counts[s]!==undefined) counts[s]++; });
  el.innerHTML = Object.entries(ATT_STATUS).map(([k,cfg]) =>
    `<div style="flex:1;text-align:center;padding:7px 4px;border-radius:8px;background:${cfg.bg};border:1.5px solid ${cfg.border};">
      <div style="font-size:16px;">${cfg.icon}</div>
      <div style="font-size:18px;font-weight:800;color:${cfg.color};">${counts[k]*weight}</div>
      <div style="font-size:10px;color:${cfg.color};font-weight:600;">${cfg.label}${weight>1?' (×2)':''}</div>
    </div>`
  ).join('');
}

function onAttDoubleChange() {
  _attIsDouble = !!document.getElementById('att-double-period')?.checked;
  updateAttSummary();
}

function onAttDateChange() {
  renderAttendanceList();
}

async function saveAttendance() {
  if(!isPremium()) { showUpgradeModal('🔒 การบันทึกเช็คชื่อเฉพาะแพลน Premium'); return; }
  if(!SB || !CURRENT_TEACHER) { toast('ต้องเชื่อมต่อก่อน','err'); return; }
  const room = document.getElementById('att-room-sel')?.value || '';
  const date = document.getElementById('att-date')?.value || '';
  if(!room || !date) { toast('กรุณาเลือกห้องและวันที่','err'); return; }

  const btn = document.getElementById('att-save-btn');
  const statusEl = document.getElementById('att-save-status');
  if(btn) { btn.disabled = true; btn.textContent = '⏳ กำลังบันทึก...'; }

  const students = _attActiveStudents(room);
  const records = students.map(s => ({ id:s.id, name:s.name, status:_attRecords[s.id]||'present' }));
  const counts = { present:0, absent:0, late:0, sick:0, personal:0 };
  records.forEach(r => { if(counts[r.status]!==undefined) counts[r.status]++; });
  // เก็บบันทึกเดิมของคนที่ลาออก/ย้ายภายหลัง ไม่ให้ประวัติวันก่อนหน้าหาย (ไม่นับในยอดวันนี้)
  DB.students.filter(s=>s.room===room&&s.status&&s.status!=='active'&&_attRecords[s.id]).forEach(s=>records.push({id:s.id,name:s.name,status:_attRecords[s.id]}));
  const weight = _attIsDouble ? 2 : 1;

  const dateKey = date.replace(/-/g,'');
  const roomKey = room.replace(/[^a-zA-Z0-9ก-ฮ]/g,'_');
  const term = DB.currentTerm || 1;
  const key = `att_t${term}_${dateKey}_${roomKey}`;
  const value = { date, room, term, records, counts, isDouble: _attIsDouble, weight, savedAt: new Date().toISOString() };

  const { error } = await SB.from('settings').upsert({ key: key + '_' + CURRENT_TEACHER.id, value }, { onConflict: 'key' });

  if(btn) { btn.disabled = false; btn.textContent = '💾 บันทึกเช็คชื่อ'; }
  if(error) {
    if(statusEl) { statusEl.textContent = '❌ บันทึกไม่สำเร็จ: '+error.message; statusEl.style.display='block'; statusEl.style.background='#FEE2E2'; statusEl.style.color='#B91C1C'; }
    return;
  }
  const dateDisplay = new Date(date).toLocaleDateString('th-TH',{day:'numeric',month:'short',year:'2-digit'});
  if(statusEl) {
    statusEl.textContent = `✅ บันทึกเช็คชื่อวันที่ ${dateDisplay}${weight>1?' (คาบคู่ ×2)':''} · มา ${counts.present} / ขาด ${counts.absent} / สาย ${counts.late} / ลา ${counts.leave}`;
    statusEl.style.display='block'; statusEl.style.background='#DCFCE7'; statusEl.style.color='#15803D';
    setTimeout(() => { statusEl.style.display='none'; }, 5000);
  }
  toast('✅ บันทึกเช็คชื่อแล้ว');
}

async function loadAttendanceHistory() {
  if(!SB || !CURRENT_TEACHER) return;
  const histEl = document.getElementById('att-history-list');
  if(histEl) histEl.innerHTML = '<div style="text-align:center;padding:12px;color:var(--text3);font-size:13px;">⏳ กำลังโหลด...</div>';

  const term = DB.currentTerm || 1;
  // ดึง key ใหม่ (att_t${term}_...) + key เก่า (att_...) แล้วกรองใน JS
  const [resNew, resOld] = await Promise.all([
    SB.from('settings').select('key,value').like('key', `att_t${term}_%_${CURRENT_TEACHER.id}`).order('key', { ascending: false }).limit(30),
    SB.from('settings').select('key,value').like('key', `att_%_${CURRENT_TEACHER.id}`).not('key','like',`att_t%_${CURRENT_TEACHER.id}`).order('key', { ascending: false }).limit(30)
  ]);
  const error = resNew.error;
  const termDateFilter = (dateStr) => {
    if(!dateStr) return false;
    const m = new Date(dateStr).getMonth() + 1;
    return term === 1 ? (m >= 5 && m <= 10) : (m >= 11 || m <= 3);
  };
  const oldFiltered = (resOld.data||[]).filter(row => termDateFilter(row.value?.date));
  // รวมและ de-dup + sort desc
  const seen = new Set();
  const data = [...(resNew.data||[]), ...oldFiltered]
    .filter(r => { if(seen.has(r.key)) return false; seen.add(r.key); return true; })
    .sort((a,b) => b.key.localeCompare(a.key))
    .slice(0,30);

  if(error || !data) { if(histEl) histEl.innerHTML = '<div style="font-size:13px;color:var(--red);padding:8px;">โหลดประวัติไม่สำเร็จ</div>'; return; }

  if(!data.length) { if(histEl) histEl.innerHTML = '<div style="text-align:center;padding:12px;color:var(--text3);font-size:13px;">ยังไม่มีประวัติเช็คชื่อ</div>'; return; }

  if(histEl) histEl.innerHTML = data.map(row => {
    const v = row.value;
    const d = v.date ? new Date(v.date).toLocaleDateString('th-TH',{weekday:'short',day:'numeric',month:'short',year:'2-digit'}) : '-';
    const c = v.counts || {};
    return `<div onclick="loadHistoryRecord('${v.date}','${v.room}')"
      style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:#fff;border-radius:10px;margin-bottom:5px;border:1.5px solid #F1F5F9;cursor:pointer;"
      onmouseover="this.style.borderColor='var(--blue)'" onmouseout="this.style.borderColor='#F1F5F9'">
      <div style="flex:1;">
        <div style="font-size:13px;font-weight:700;color:var(--text);">${d} · ${v.room||'-'}${v.isDouble?' <span style="font-size:10px;font-weight:800;color:#1D4ED8;background:#DBEAFE;padding:1px 6px;border-radius:6px;">🔁×2</span>':''}<span style="font-size:10px;font-weight:800;color:${(v.term||1)===1?'#B45309':'#6D28D9'};background:${(v.term||1)===1?'#FEF3C7':'#F5F3FF'};padding:1px 6px;border-radius:6px;margin-left:4px;">${(v.term||1)===1?'☀️ เทอม 1':'🍂 เทอม 2'}</span></div>
        <div style="font-size:11px;color:var(--text3);margin-top:2px;">
          ✅ ${c.present||0} · ❌ ${c.absent||0} · ⏰ ${c.late||0} · 🏥 ${c.leave||0}
        </div>
      </div>
      <span style="font-size:16px;color:#CBD5E1;">›</span>
    </div>`;
  }).join('');
}

function loadHistoryRecord(date, room) {
  const dateEl = document.getElementById('att-date');
  const roomSel = document.getElementById('att-room-sel');
  if(dateEl) dateEl.value = date;
  if(roomSel) roomSel.value = room;
  renderAttendanceList();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ╔══════════════════════════════════════════════════════╗
// ║  ATTENDANCE EXPORT (Excel + PDF)                    ║
// ╚══════════════════════════════════════════════════════╝

function _buildAttExportRows() {
  const room = document.getElementById('att-room-sel')?.value || '';
  const date = document.getElementById('att-date')?.value || '';
  const students = _attActiveStudents(room);
  const dateDisplay = date ? new Date(date).toLocaleDateString('th-TH',{weekday:'long',day:'numeric',month:'long',year:'numeric'}) : '';
  const rows = students.map((s,i) => {
    const st = _attRecords[s.id] || 'present';
    const cfg = ATT_STATUS[st];
    return { เลขที่:stuNo(s), รหัส:s.id, ชื่อ:s.name, ห้อง:s.room, สถานะ:`${cfg.icon} ${cfg.label}`, ประเภท:cfg.label };
  });
  const counts = {};
  Object.keys(ATT_STATUS).forEach(k => counts[k] = rows.filter(r=>r.ประเภท===ATT_STATUS[k].label).length);
  const weight = _attIsDouble ? 2 : 1;
  return { room, date, dateDisplay, students, rows, counts, weight };
}

function exportAttendanceExcel() {
  if(!checkFeatureGate('export_excel','Export Excel')) return;
  if(!isPremium()) { showUpgradeModal('Export Excel เฉพาะ Premium 🔒'); return; }
  if(typeof XLSX === 'undefined') { toast('กำลังโหลด Excel library...','warn'); return; }
  const { room, dateDisplay, rows, counts, weight } = _buildAttExportRows();
  const ws_data = [
    [`รายงานการเช็คชื่อ — ${room} — ${dateDisplay}${weight>1?' (คาบคู่ ×2)':''}`],
    [],
    ['เลขที่','รหัส','ชื่อ-นามสกุล','ห้อง','สถานะ'],
    ...rows.map(r=>[r.เลขที่, r.รหัส, r.ชื่อ, r.ห้อง, r.สถานะ]),
    [],
    ['สรุป (นับเป็นคาบ)','','มา','ขาด','สาย','ลาป่วย','ลากิจ'],
    ['','',(counts.present||0)*weight, (counts.absent||0)*weight, (counts.late||0)*weight, (counts.sick||0)*weight, (counts.personal||0)*weight],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(ws_data);
  ws['!cols'] = [{wch:6},{wch:14},{wch:28},{wch:10},{wch:12}];
  ws['!merges'] = [{s:{r:0,c:0},e:{r:0,c:4}}];
  XLSX.utils.book_append_sheet(wb, ws, String(room).replace(/[:\\\/?*\[\]]/g,'-').slice(0,31));
  XLSX.writeFile(wb, `เช็คชื่อ_${room}_${(document.getElementById('att-date')?.value||'').replace(/-/g,'')}.xlsx`);
  toast('✅ Export Excel เช็คชื่อสำเร็จ');
}

// ใบเช็คชื่อรายเดือน (แบบฟอร์มเปล่าสำหรับเขียนมือ) — ตามแบบฟอร์มกระดาษของโรงเรียน

// รายงานเช็คชื่อรายวัน (แบบเดิม) — เก็บไว้เผื่อใช้
// พิมพ์หน้าต่างรายงานหลังฟอนต์ Sarabun โหลดเสร็จ (กันตกไปใช้ฟอนต์อื่น)
const _SARABUN_LINK='<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap" rel="stylesheet">';
function _winPrintWithFont(win,delay){
  var done=false;
  function go(){if(done)return;done=true;try{win.focus();win.print();}catch(e){}}
  function start(){
    try{
      var f=win.document.fonts;
      if(f&&f.load){Promise.all([f.load('400 12pt Sarabun'),f.load('700 12pt Sarabun')]).then(function(){setTimeout(go,delay||300);},function(){setTimeout(go,delay||300);});}
      else setTimeout(go,1200);
    }catch(e){setTimeout(go,1200);}
    setTimeout(go,5000);
  }
  if(win.document.readyState==='complete')start();else win.addEventListener('load',start);
}

function exportAttendancePDF() {
  if(!checkFeatureGate('export_pdf','Export PDF')) return;
  if(!isPremium()) { showUpgradeModal('Export PDF เฉพาะ Premium 🔒'); return; }
  const { room, dateDisplay, rows, counts, weight } = _buildAttExportRows();
  const dateFile = (document.getElementById('att-date')?.value||'').replace(/-/g,'');
  const statusColors = {
    present:'#15803D', absent:'#B91C1C', late:'#B45309', sick:'#BE123C', personal:'#6D28D9'
  };

  const html = `<!DOCTYPE html><html><head>
    <meta charset="UTF-8">
    ${_SARABUN_LINK}
    <title>เช็คชื่อ ${room} ${dateDisplay}</title>
    <style>
      *{font-family:Sarabun,sans-serif;box-sizing:border-box;margin:0;padding:0;}
      body{font-size:11pt;color:#1E293B;padding:12mm 15mm;}
      h1{font-size:16pt;font-weight:700;color:#2563EB;margin-bottom:4px;}
      .meta{font-size:9pt;color:#64748B;border-bottom:2px solid #E2E8F0;padding-bottom:8px;margin-bottom:10px;}
      .summary{display:flex;gap:10px;margin-bottom:12px;}
      .sum-box{flex:1;text-align:center;padding:8px;border-radius:8px;}
      table{width:100%;border-collapse:collapse;font-size:10pt;}
      th{background:#DBEAFE;color:#1E40AF;font-weight:700;padding:7px 6px;border:1px solid #BFDBFE;text-align:center;}
      td{padding:6px 8px;border:1px solid #E2E8F0;}
      tr:nth-child(even) td{background:#F8FAFF;}
      .num{text-align:center;color:#64748B;}
      .status{text-align:center;font-weight:700;}
      @media print{body{padding:8mm 10mm;}}
    </style>
  </head><body>
    <h1>📋 รายงานเช็คชื่อ — ${room}${weight>1?' <span style="font-size:11pt;color:#1D4ED8;">(คาบคู่ ×2)</span>':''}</h1>
    <div class="meta">วันที่: ${dateDisplay} &nbsp;|&nbsp; นักเรียน ${rows.length} คน &nbsp;|&nbsp; พิมพ์: ${new Date().toLocaleDateString('th-TH',{year:'numeric',month:'long',day:'numeric'})}</div>
    <div class="summary">
      <div class="sum-box" style="background:#DCFCE7;color:#15803D;"><b style="font-size:18pt;">${(counts.present||0)*weight}</b><br>✅ มา</div>
      <div class="sum-box" style="background:#FEE2E2;color:#B91C1C;"><b style="font-size:18pt;">${(counts.absent||0)*weight}</b><br>❌ ขาด</div>
      <div class="sum-box" style="background:#FEF3C7;color:#B45309;"><b style="font-size:18pt;">${(counts.late||0)*weight}</b><br>⏰ สาย</div>
      <div class="sum-box" style="background:#FFF1F2;color:#BE123C;"><b style="font-size:18pt;">${(counts.sick||0)*weight}</b><br>🤒 ลาป่วย</div>
      <div class="sum-box" style="background:#F5F3FF;color:#6D28D9;"><b style="font-size:18pt;">${(counts.personal||0)*weight}</b><br>📋 ลากิจ</div>
    </div>
    <table><thead><tr><th style="width:40px;">ที่</th><th style="width:90px;">รหัส</th><th>ชื่อ-นามสกุล</th><th style="width:100px;">สถานะ</th></tr></thead>
    <tbody>${rows.map(r=>{
      const st = Object.entries(_attRecords).find(([id])=>id===r.รหัส)?.[1]||'present';
      const cfg = ATT_STATUS[st]||ATT_STATUS.present;
      return `<tr><td class="num">${r.เลขที่}</td><td class="num">${r.รหัส||''}</td><td>${r.ชื่อ}</td><td class="status" style="color:${statusColors[st]||'#000'};">${cfg.icon} ${cfg.label}</td></tr>`;
    }).join('')}</tbody></table>
  </body></html>`;

  const win = window.open('','_blank','width=800,height=700');
  if(!win) { toast('กรุณาอนุญาต Popup เพื่อ Export PDF','warn'); return; }
  win.document.write(html);
  win.document.close();
  _winPrintWithFont(win);
  toast('✅ Export PDF เช็คชื่อสำเร็จ');
}

// ╔══════════════════════════════════════════════════════╗
// ║  FEATURE FLAG SYSTEM                                ║
// ╚══════════════════════════════════════════════════════╝

let _featureFlags = {};
let _globalBypassIds = []; // email/id ที่ bypass ทุก lock

function isBypassAccount() {
  if(!CURRENT_TEACHER || !_globalBypassIds.length) return false;
  return _globalBypassIds.some(id =>
    id && (id === CURRENT_TEACHER.email || id === CURRENT_TEACHER.id || id === CURRENT_TEACHER.username)
  );
}

const FEATURE_DEFS = [
  { key:'attendance',   icon:'📋', label:'เช็คชื่อ',          plan:'Premium', desc:'หน้าเช็คชื่อนักเรียน + Export' },
  { key:'export_excel', icon:'📊', label:'Export Excel',       plan:'Premium', desc:'ดาวน์โหลดรายงาน Excel' },
  { key:'export_pdf',   icon:'📄', label:'Export PDF',         plan:'Premium', desc:'ดาวน์โหลดรายงาน PDF' },
  { key:'grade',        icon:'🎓', label:'จัดการเกรด',         plan:'Premium', desc:'คำนวณและ Export เกรด' },
  { key:'renewal',      icon:'💳', label:'ระบบชำระเงิน',      plan:'ทุกคน',   desc:'ต่ออายุ Premium ด้วยสลิป' },
  { key:'ai_slip',      icon:'🔍', label:'AI อ่านสลิป',        plan:'ทุกคน',   desc:'ตรวจสอบสลิปอัตโนมัติ' },
  { key:'barcode_scan', icon:'📷', label:'สแกนบาร์โค้ด',      plan:'ทุกคน',   desc:'สแกนบาร์โค้ดบันทึกงาน' },
];

async function loadFeatureFlags(renderList = false) {
  if(!SB) return;
  try {
    const { data } = await SB.from('settings').select('value').eq('key','feature_flags').maybeSingle();
    _featureFlags = data?.value || {};
  } catch(e) { _featureFlags = {}; }

  if(renderList) renderFeatureFlagsList();
}

function renderFeatureFlagsList() {
  const el = document.getElementById('feature-flags-list');
  if(!el) return;

  el.innerHTML = FEATURE_DEFS.map(f => {
    const enabled = _featureFlags[f.key] !== false; // default ON
    const planBadge = f.plan === 'Premium'
      ? `<span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:8px;background:linear-gradient(135deg,#EDE9FE,#DDD6FE);color:#6D28D9;border:1px solid #C4B5FD;">💎 ${f.plan}</span>`
      : `<span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:8px;background:#F1F5F9;color:#64748B;border:1px solid #E2E8F0;">🆓 ${f.plan}</span>`;

    return `<div style="display:flex;align-items:center;gap:10px;padding:9px 10px;background:#fff;border-radius:10px;margin-bottom:6px;border:1.5px solid ${enabled?'#C7D2FE':'#FCA5A5'};">
      <span style="font-size:18px;flex-shrink:0;">${f.icon}</span>
      <div style="flex:1;min-width:0;">
        <div style="font-size:13px;font-weight:700;color:${enabled?'var(--text)':'#94A3B8'};">${f.label}</div>
        <div style="font-size:11px;color:var(--text3);display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${planBadge} <span>${f.desc}</span>
        </div>
      </div>
      <button onclick="toggleFeatureFlag('${f.key}',${!enabled})"
        style="padding:6px 12px;font-size:12px;font-weight:700;border-radius:8px;border:none;cursor:pointer;white-space:nowrap;font-family:Sarabun,sans-serif;
        background:${enabled?'#DCFCE7':'#FEE2E2'};color:${enabled?'#15803D':'#B91C1C'};">
        ${enabled ? '🔓 เปิด' : '🔒 ปิด'}
      </button>
    </div>`;
  }).join('');
}

async function toggleFeatureFlag(featureKey, enabledState) {
  if(!SB) return;
  _featureFlags[featureKey] = enabledState;

  const { data: existing } = await SB.from('settings').select('key').eq('key','feature_flags').maybeSingle();
  const { error } = existing
    ? await SB.from('settings').update({ value: _featureFlags }).eq('key','feature_flags')
    : await SB.from('settings').insert({ key: 'feature_flags', value: _featureFlags });

  if(error) { toast2('บันทึกไม่สำเร็จ: ' + error.message, 'err'); return; }

  renderFeatureFlagsList();
  const def = FEATURE_DEFS.find(f=>f.key===featureKey);
  toast2(`${enabledState ? '🔓 เปิด' : '🔒 ปิด'} ${def?.label || featureKey} แล้ว`);
}

function isFeatureEnabled(key) {
  return _featureFlags[key] !== false;
}

function showFeatureLockedPopup(label) {
  const overlay = document.getElementById('feature-locked-overlay');
  const nameEl = document.getElementById('feature-locked-name');
  if(!overlay) return;
  if(nameEl) nameEl.textContent = '"' + label + '"';
  overlay.style.display = 'flex';
}

function closeFeatureLockedPopup() {
  const overlay = document.getElementById('feature-locked-overlay');
  if(overlay) overlay.style.display = 'none';
}

// requiresPremium: true = Premium-only feature, false = available to all
function checkFeatureGate(key, label, requiresPremium = true) {
  if(isBypassAccount()) return true; // bypass accounts ใช้ทุกฟีเจอร์ได้
  if(!isFeatureEnabled(key)) {
    if(requiresPremium && !isPremium()) {
      // Free user + admin locked → ให้ plan check จัดการ (แสดง upgrade modal ตามปกติ)
      return true;
    }
    // Premium user + admin locked → ปิดปรับปรุงชั่วคราว
    // หรือ feature ทุกคน + admin locked → ปิดปรับปรุงชั่วคราว
    showFeatureLockedPopup(label);
    return false;
  }
  return true;
}

// ╔══════════════════════════════════════════════════════╗
// ║  SA SIDEBAR NAVIGATION                              ║
// ╚══════════════════════════════════════════════════════╝

function showSASection(id, btn) {
  if(id==='api'&&typeof _loadApiKeyStatus==='function')_loadApiKeyStatus();
  // Hide all sections
  document.querySelectorAll('.sa-section').forEach(s => s.style.display = 'none');
  // Show target
  const sec = document.getElementById('sa-sec-' + id);
  if(sec) sec.style.display = 'block';
  // Update nav highlight
  document.querySelectorAll('.sa-nav-item').forEach(b => {
    b.style.background = 'transparent';
    b.style.color = '#94A3B8';
  });
  const activeBtn = btn || document.getElementById('sanav-' + id);
  if(activeBtn) {
    activeBtn.style.background = 'rgba(99,102,241,0.25)';
    activeBtn.style.color = '#C7D2FE';
  }
  // Lazy-load section data
  if(id === 'features') loadFeatureFlags(true);
  if(id === 'announce') loadAnnouncementSettings();
  if(id === 'plans')    { loadPlansSettings(); loadPaymentSettings(); }
  if(id === 'contact')  loadContactSettings();
  if(id === 'themes')   themeGridRender();
  if(id === 'system')   { loadMaintenanceStatus(); checkOrphanData(); }
  if(id === 'api')      loadAnthropicKey();
  if(id === 'security') loadBypassIds?.();
}

// ╔══════════════════════════════════════════════════════╗
// ║  ATTENDANCE STATISTICS (สถิติสะสม)                  ║
// ╚══════════════════════════════════════════════════════╝

// สัญลักษณ์สถานะในตาราง
const ATT_SYMBOL = {
  present: '',          // มา = ช่องว่าง
  absent:  'ข',         // ขาด
  late:    'ส',         // สาย
  sick:    'ป',         // ลาป่วย
  personal:'ก',         // ลากิจ
};
const ATT_CELL_COLOR = {
  present: 'transparent',
  absent:  '#FEE2E2',
  late:    '#FEF3C7',
  sick:    '#FFF1F2',
  personal:'#F5F3FF',
};
const ATT_TEXT_COLOR = {
  present: '#000',
  absent:  '#B91C1C',
  late:    '#B45309',
  sick:    '#BE123C',
  personal:'#6D28D9',
};

let _attStatsData = null; // cache for export

async function loadAttendanceStats() {
  const room = document.getElementById('att-room-sel')?.value || '';
  if(!room || !SB || !CURRENT_TEACHER) return;

  const statsEl = document.getElementById('att-stats-content');
  if(statsEl) statsEl.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text3);">⏳ กำลังโหลดสถิติ...</div>';

  const roomKey = room.replace(/[^a-zA-Z0-9ก-ฮ]/g,'_');
  const term = DB.currentTerm || 1;
  // โหลด key ทั้งหมดของห้องนี้ แล้วกรอง term ใน JS
  const { data: rawData, error } = await SB.from('settings')
    .select('key,value')
    .like('key', `att_%_${roomKey}%_${CURRENT_TEACHER.id}`)
    .order('key');

  // คำนวณช่วงวันที่ของแต่ละเทอม เพื่อกรอง key เก่า (ไม่มี term ใน key)
  const curYear = new Date().getFullYear();
  // เทอม 1: พ.ค.(05) – ต.ค.(10) | เทอม 2: พ.ย.(11) – มี.ค.(03) ปีหน้า
  const termDateFilter = (dateStr) => {
    if(!dateStr) return false;
    const d = new Date(dateStr);
    const m = d.getMonth() + 1; // 1-12
    if(term === 1) return m >= 5 && m <= 10;
    return m >= 11 || m <= 3; // พ.ย.–มี.ค.
  };
  // กรอง: key ใหม่ (att_t${term}_...) หรือ key เก่า (att_YYYY...) ตรงช่วงเทอม
  const data = (rawData||[]).filter(row => {
    const k = row.key || '';
    if(k.startsWith(`att_t${term}_`)) return true;         // key ใหม่ ตรง term
    if(/^att_t\d_/.test(k)) return false;                  // key ใหม่ แต่ต่าง term
    return termDateFilter(row.value?.date);                 // key เก่า → กรองด้วยวันที่
  });

  if(error || !data?.length) {
    if(statsEl) statsEl.innerHTML = `<div style="text-align:center;padding:20px;color:var(--text3);font-size:13px;">${error?'โหลดไม่สำเร็จ':'ยังไม่มีข้อมูลเช็คชื่อ'}</div>`;
    return;
  }

  const students = DB.students.filter(s=>s.room===room).sort(stuCmp);
  // Build date list (sorted)
  const dates = data.map(r=>r.value?.date).filter(Boolean).sort();
  // Build lookup: date → {sid: status}
  const dayMap = {};
  const dayWeight = {};
  data.forEach(row => {
    const d = row.value?.date;
    if(!d) return;
    dayMap[d] = {};
    dayWeight[d] = row.value?.isDouble ? 2 : 1;
    (row.value?.records||[]).forEach(r => { dayMap[d][r.id] = r.status || 'present'; });
  });

  // Cache for export
  _attStatsData = { room, students, dates, dayMap, dayWeight };

  if(!statsEl) return;
  statsEl.innerHTML = _buildAttStatsTableHTML(room, students, dates, dayMap, false, dayWeight);
}

function _buildAttStatsTableHTML(room, students, dates, dayMap, forPrint = false, dayWeight = {}) {
  // Group dates by month
  const monthGroups = {};
  dates.forEach(d => {
    const dt = new Date(d);
    const mKey = dt.getFullYear() + '-' + String(dt.getMonth()+1).padStart(2,'0');
    const mLabel = dt.toLocaleDateString('th-TH',{month:'short', year:'2-digit'});
    if(!monthGroups[mKey]) monthGroups[mKey] = {label:mLabel, dates:[]};
    monthGroups[mKey].dates.push(d);
  });

  const cs = 'border:1px solid #999;'; // cell style base
  const thS = `${cs}padding:3px 4px;text-align:center;background:#f0f0f0;font-size:11px;font-weight:700;`;
  const tdS = `${cs}padding:2px 3px;text-align:center;font-size:11px;`;

  // Count totals per student
  const totals = {};
  students.forEach(s => { totals[s.id] = {present:0,absent:0,late:0,sick:0,personal:0}; });
  dates.forEach(d => {
    const w = dayWeight[d] || 1;
    students.forEach(s => {
      const st = dayMap[d]?.[s.id] ?? 'present';
      if(totals[s.id][st] !== undefined) totals[s.id][st] += w;
    });
  });

  // Build header rows
  let monthHeader = `<th rowspan="4" style="${thS}min-width:30px;">เลขที่</th>
    <th rowspan="4" style="${thS}min-width:60px;">เลข<br>ประจำตัว</th>
    <th rowspan="4" style="${thS}min-width:120px;">ชื่อ - สกุล</th>`;
  let weekHeader = ``;
  let dayHeader = ``;
  let symbolHeader = ``;

  Object.values(monthGroups).forEach(mg => {
    monthHeader += `<th colspan="${mg.dates.length}" style="${thS}background:#dbeafe;">${mg.label}</th>`;
    // Week numbers
    mg.dates.forEach(d => {
      const dt = new Date(d);
      const weekOfMonth = Math.ceil(dt.getDate()/7);
      const isDbl = (dayWeight[d]||1) > 1;
      weekHeader += `<th style="${thS}min-width:22px;">${weekOfMonth}</th>`;
      dayHeader  += `<th style="${thS}${isDbl?'background:#DBEAFE;color:#1D4ED8;':''}" title="${isDbl?'คาบคู่ ×2':''}">${dt.getDate()}${isDbl?'²':''}</th>`;
      symbolHeader += `<th style="${thS}font-size:9px;">${['อา','จ','อ','พ','พฤ','ศ','ส'][dt.getDay()]}</th>`;
    });
  });

  // Summary header
  const sumH = `<th rowspan="4" style="${thS}min-width:30px;background:#d1fae5;">ม</th>
    <th rowspan="4" style="${thS}min-width:30px;background:#fef3c7;">ส</th>
    <th rowspan="4" style="${thS}min-width:30px;background:#fff1f2;">ป</th>
    <th rowspan="4" style="${thS}min-width:30px;background:#f5f3ff;">ก</th>
    <th rowspan="4" style="${thS}min-width:30px;background:#fee2e2;">ข</th>`;

  // Build data rows
  const dataRows = students.map((s, idx) => {
    const tot = totals[s.id];
    let cells = '';
    dates.forEach(d => {
      const st = dayMap[d]?.[s.id] ?? 'present';
      const sym = ATT_SYMBOL[st] || '';
      const bg = ATT_CELL_COLOR[st] || 'transparent';
      const tc = ATT_TEXT_COLOR[st] || '#000';
      cells += `<td style="${tdS}background:${bg};color:${tc};font-weight:700;">${sym}</td>`;
    });
    return `<tr>
      <td style="${tdS}">${stuNo(s)}</td>
      <td style="${tdS}">${s.id}</td>
      <td style="${cs}padding:2px 6px;font-size:11px;text-align:left;">${escapeHtml(s.name)}</td>
      ${cells}
      <td style="${tdS}background:#d1fae5;font-weight:700;color:#15803D;">${tot.present}</td>
      <td style="${tdS}background:#fef3c7;color:#B45309;">${tot.late}</td>
      <td style="${tdS}background:#fff1f2;color:#BE123C;">${tot.sick}</td>
      <td style="${tdS}background:#f5f3ff;color:#6D28D9;">${tot.personal}</td>
      <td style="${tdS}background:#fee2e2;font-weight:700;color:#B91C1C;">${tot.absent}</td>
    </tr>`;
  }).join('');

  const tableHTML = `<table style="border-collapse:collapse;font-family:Sarabun,sans-serif;${forPrint?'width:100%;':''}">
    <thead>
      <tr>${monthHeader}${sumH}</tr>
      <tr>${weekHeader}</tr>
      <tr>${dayHeader}</tr>
      <tr>${symbolHeader}</tr>
    </thead>
    <tbody>${dataRows}</tbody>
  </table>`;

  return forPrint ? tableHTML : `
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px;">
      📅 <b>${dates.length} วัน</b> · ห้อง ${room}
      &nbsp;|&nbsp; ม=มา ส=สาย ป=ลาป่วย ก=ลากิจ ข=ขาด &nbsp;|&nbsp; <span style="color:#1D4ED8;">²</span>=คาบคู่ (นับ ×2 ในผลรวม)
    </div>
    <div style="overflow-x:auto;">${tableHTML}</div>`;
}

async function exportAttendanceStatsPDF() {
  if(!isPremium()) { showUpgradeModal('Export PDF เฉพาะ Premium 🔒'); return; }
  if(!_attStatsData) { toast('กรุณากด "โหลดสถิติ" ก่อน', 'warn'); return; }
  const { room, students, dates, dayMap, dayWeight } = _attStatsData;
  if(!dates.length) { toast('ยังไม่มีข้อมูลเช็คชื่อ','warn'); return; }

  const thMonths = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
  const first = new Date(dates[0]), last = new Date(dates[dates.length-1]);
  const yearBE = last.getFullYear() + 543;
  const acadYear = first.getMonth() >= 4 ? first.getFullYear() + 543 : first.getFullYear() + 542;
  const monthTxt = (first.getFullYear()===last.getFullYear() && first.getMonth()===last.getMonth())
    ? thMonths[first.getMonth()] : thMonths[first.getMonth()] + ' – ' + thMonths[last.getMonth()];
  let school = lsGet('school_name');
  if(!school) {
    school = (prompt('ชื่อโรงเรียน (ใช้พิมพ์หัวใบเช็คชื่อ — จำไว้ให้ครั้งต่อไป)', 'โรงเรียน') || '').trim();
    if(school) lsSet('school_name', school);
  }
  const roomLabel = /^ม\./.test(room) ? 'ชั้นมัธยมศึกษาปีที่ ' + room.replace(/^ม\./,'') : 'ห้อง ' + room;

  // เดือน → กลุ่มคอลัมน์
  const groups = [];
  dates.forEach(d => {
    const dt = new Date(d), key = dt.getFullYear()+'-'+dt.getMonth();
    let g = groups[groups.length-1];
    if(!g || g.key !== key) { g = { key, label: thMonths[dt.getMonth()], dates: [] }; groups.push(g); }
    g.dates.push(d);
  });
  const totals = {};
  students.forEach(s => { totals[s.id] = {present:0,absent:0,late:0,sick:0,personal:0}; });
  dates.forEach(d => {
    const w = dayWeight[d] || 1;
    students.forEach(s => {
      const st = dayMap[d]?.[s.id] ?? 'present';
      if(totals[s.id][st] !== undefined) totals[s.id][st] += w;
    });
  });
  const stLabel = {withdrawn:'(ลาออก)', transferred:'(ย้ายออก)', leave:'(ลาพัก)'};
  const body = students.map((s, i) => {
    const isIn = s.status && s.status !== 'active';
    const t = totals[s.id];
    const cells = dates.map(d => {
      const st = dayMap[d]?.[s.id] ?? 'present';
      return `<td class="c">${ATT_SYMBOL[st] || ''}</td>`;
    }).join('');
    const thick = ((i+1) % 5 === 0) ? ' class="g5"' : '';
    return `<tr${thick}><td class="id">${escapeHtml(String(s.id))}</td><td class="nm">${escapeHtml(s.name)}${isIn?' '+(stLabel[s.status]||''):''}</td>${cells}<td class="c b">${t.present}</td><td class="c">${t.late}</td><td class="c">${t.sick}</td><td class="c">${t.personal}</td><td class="c b">${t.absent}</td></tr>`;
  }).join('');
  const monthHead = groups.map(g => `<th colspan="${g.dates.length}">${g.label}</th>`).join('');
  const dayHead = dates.map(d => {
    const dt = new Date(d), dbl = (dayWeight[d]||1) > 1;
    return `<th class="dd">${dt.getDate()}${dbl?'<sup>2</sup>':''}</th>`;
  }).join('');
  const wide = dates.length > 24;
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8">
    ${_SARABUN_LINK}
    <link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;700&display=swap" rel="stylesheet">
    <title>สถิติสะสม ${room}</title>
    <style>
      @page{size:${wide?'A3':'A4'} landscape;margin:8mm;}
      *{font-family:Sarabun,sans-serif;box-sizing:border-box;margin:0;padding:0;}
      body{color:#000;font-size:10.5pt;}
      .h{text-align:center;font-weight:700;font-size:13pt;line-height:1.55;}
      .h2{text-align:center;font-weight:700;font-size:12pt;line-height:1.55;}
      .mon{font-weight:700;font-size:12pt;margin:2px 0 4px 6mm;}
      .dots{display:inline-block;border-bottom:1px dotted #000;min-width:70mm;text-align:center;}
      table{width:100%;border-collapse:collapse;border:2px solid #000;}
      th,td{border:1px solid #000;height:6mm;padding:0 1mm;font-size:10pt;white-space:nowrap;}
      th{font-weight:700;text-align:center;font-size:9.5pt;height:6mm;}
      thead tr:last-child th{border-bottom:2px solid #000;}
      td.id{text-align:center;width:20mm;}
      td.nm{text-align:left;width:58mm;}
      td.c{text-align:center;}
      td.b{font-weight:700;}
      th.dd{font-weight:400;padding:0;min-width:5.5mm;}
      tr.g5 td{border-bottom:2px solid #000;}
      thead{display:table-header-group;}
      tr{page-break-inside:avoid;}
      .legend{font-size:9pt;margin-top:3mm;}
    </style></head><body>
    <div class="h">รายชื่อนักเรียน ${roomLabel} ปีการศึกษา ${acadYear} ${escapeHtml(school||'')}</div>
    <div class="h2">ครูที่ปรึกษา : <span class="dots" style="min-width:90mm;">&nbsp;</span></div>
    <div class="mon">ประจำเดือน <span class="dots">${monthTxt}</span> พ.ศ. <span class="dots" style="min-width:40mm;">${yearBE}</span></div>
    <table><thead>
      <tr><th rowspan="2" style="width:20mm">เลขประจำตัว</th><th rowspan="2" style="width:58mm">ชื่อ - สกุล</th>${monthHead}<th rowspan="2" style="width:7mm">ม</th><th rowspan="2" style="width:7mm">ส</th><th rowspan="2" style="width:7mm">ป</th><th rowspan="2" style="width:7mm">ก</th><th rowspan="2" style="width:7mm">ข</th></tr>
      <tr>${dayHead}</tr>
    </thead><tbody>${body}</tbody></table>
    <div class="legend">ม=มา ส=สาย ป=ลาป่วย ก=ลากิจ ข=ขาด · <sup>2</sup>=คาบคู่ (นับ ×2 ในผลรวม) · พิมพ์ ${new Date().toLocaleDateString('th-TH',{year:'numeric',month:'long',day:'numeric'})}</div>
  </body></html>`;

  const win = window.open('','_blank');
  if(!win) { toast('กรุณาอนุญาต Popup','warn'); return; }
  win.document.write(html);
  win.document.close();
  _winPrintWithFont(win);
  toast('✅ เปิดหน้า Export PDF สถิติสะสม');
}

function switchAttTab(tab) {
  const histPanel = document.getElementById('att-panel-history');
  const statsPanel = document.getElementById('att-panel-stats');
  const histBtn = document.getElementById('att-tab-history');
  const statsBtn = document.getElementById('att-tab-stats');
  if(tab === 'history') {
    if(histPanel) histPanel.style.display = 'block';
    if(statsPanel) statsPanel.style.display = 'none';
    if(histBtn) { histBtn.style.background = 'var(--blue-light)'; histBtn.style.color = 'var(--blue-dark)'; histBtn.style.borderBottom = '2px solid var(--blue)'; }
    if(statsBtn) { statsBtn.style.background = '#fff'; statsBtn.style.color = 'var(--text2)'; statsBtn.style.borderBottom = '2px solid transparent'; }
    loadAttendanceHistory();
  } else {
    if(histPanel) histPanel.style.display = 'none';
    if(statsPanel) statsPanel.style.display = 'block';
    if(statsBtn) { statsBtn.style.background = 'var(--blue-light)'; statsBtn.style.color = 'var(--blue-dark)'; statsBtn.style.borderBottom = '2px solid var(--blue)'; }
    if(histBtn) { histBtn.style.background = '#fff'; histBtn.style.color = 'var(--text2)'; histBtn.style.borderBottom = '2px solid transparent'; }
    loadAttendanceStats(); // โหลดใหม่ทุกครั้ง ไม่ใช้ cache ข้ามเทอม
  }
}

async function clearAttendanceData() {
  const room = document.getElementById('att-room-sel')?.value || '';
  if(!room) { toast('กรุณาเลือกห้องก่อน', 'warn'); return; }
  if(!SB || !CURRENT_TEACHER) return;

  // Confirm dialog
  const confirmed = confirm(`⚠️ ล้างข้อมูลเช็คชื่อทั้งหมดของห้อง "${room}"?\n\nข้อมูลทุกวันจะถูกลบถาวร กรุณา Export ก่อนถ้าต้องการเก็บ`);
  if(!confirmed) return;

  const btn = document.getElementById('att-clear-btn');
  if(btn) { btn.disabled = true; btn.textContent = '⏳ กำลังล้าง...'; }

  try {
    const roomKey = room.replace(/[^a-zA-Z0-9ก-ฮ]/g,'_');
    const pattern = `att_%_${roomKey}%_${CURRENT_TEACHER.id}`;
    // Fetch all matching keys first
    const { data, error } = await SB.from('settings').select('key').like('key', pattern);
    if(error) throw error;
    if(!data?.length) { toast('ไม่พบข้อมูลเช็คชื่อ', 'warn'); return; }

    // Delete all
    for(const row of data) {
      await SB.from('settings').delete().eq('key', row.key);
    }

    _attStatsData = null;
    _attRecords = {};
    document.getElementById('att-history-list').innerHTML = '';
    const statsEl = document.getElementById('att-stats-content');
    if(statsEl) statsEl.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text3);font-size:13px;">ล้างข้อมูลแล้ว</div>';
    updateAttSummary();
    toast(`🗑️ ล้างข้อมูลเช็คชื่อห้อง ${room} แล้ว (${data.length} วัน)`);
  } catch(e) {
    toast('ล้างไม่สำเร็จ: ' + e.message, 'err');
  } finally {
    if(btn) { btn.disabled = false; btn.textContent = '🗑️ ล้างข้อมูลเช็คชื่อ'; }
  }
}

// ============================================================
//  [Ver6.8] ฟังก์ชันที่ปุ่มใน index.html เรียกแต่เดิมยังไม่มี
// ============================================================
async function _loadApiKeyStatus(){
  var st=document.getElementById('sa-api-key-status'); if(st){st.style.color='var(--text3)';st.textContent='ยังไม่ได้ทดสอบ — กดปุ่มด้านล่าง';}
}
async function testAIProxy(){
  var st=document.getElementById('sa-api-key-status');
  if(st){st.style.color='var(--text3)';st.textContent='กำลังทดสอบ...';}
  try{
    var d=await callClaude({model:'claude-sonnet-4-20250514',max_tokens:20,messages:[{role:'user',content:'ตอบสั้นๆ ว่า OK'}]});
    var t=(d.content&&d.content[0]&&d.content[0].text)||'';
    if(st){st.style.color='#16A34A';st.textContent='✅ เชื่อมต่อ AI สำเร็จ ('+t.slice(0,30)+')';}
  }catch(e){ if(st){st.style.color='#DC2626';st.textContent='❌ '+e.message;} }
}
async function changeSuperAdminPw(){
  var a=document.getElementById('new-sa-pw'),b=document.getElementById('new-sa-pw2'),err=document.getElementById('sa-pw-err');
  var p1=a?a.value:'',p2=b?b.value:'';
  if(err)err.textContent='';
  if(p1.length<6){if(err)err.textContent='รหัสผ่านอย่างน้อย 6 ตัวอักษร';return;}
  if(p1!==p2){if(err)err.textContent='รหัสผ่านสองช่องไม่ตรงกัน';return;}
  if(!confirm('เปลี่ยนรหัสผ่าน Super Admin?'))return;
  try{
    var r=await SB.auth.updateUser({password:p1});
    if(r.error)throw r.error;
    a.value='';b.value='';
    toast('เปลี่ยนรหัสผ่านแล้ว ✅');
  }catch(e){if(err)err.textContent='เปลี่ยนไม่สำเร็จ: '+e.message;}
}
var _scTestOn=false;
function testScannerConnection(){
  if(_scTestOn)return;
  _scTestOn=true;
  var dot=document.getElementById('scanner-dot'),tx=document.getElementById('scanner-status-text'),sub=document.getElementById('scanner-last-scan');
  function set(cls,t,s){if(dot)dot.className='scanner-dot '+cls;if(tx)tx.textContent=t;if(sub)sub.textContent=s;}
  set('scanner-dot-active','กำลังทดสอบ…','สแกนบาร์โค้ดอะไรก็ได้ภายใน 10 วินาที');
  var buf='',last=0,fast=0,done=false;
  function finish(ok,msg){
    if(done)return;done=true;_scTestOn=false;
    document.removeEventListener('keydown',onKey,true);clearTimeout(tm);
    if(ok)set('scanner-dot-scanning','สแกนเนอร์พร้อมใช้งาน ✅',msg);
    else set('scanner-dot-idle','ไม่พบสัญญาณสแกนเนอร์',msg);
  }
  function onKey(e){
    var now=Date.now();
    if(e.key==='Enter'){
      if(buf.length>=4&&fast>=3){e.preventDefault();e.stopPropagation();finish(true,'อ่านได้: '+buf.slice(0,20));}
      buf='';fast=0;return;
    }
    if(e.key.length!==1)return;
    if(last&&now-last<60)fast++;
    buf+=e.key;last=now;
    if(buf.length>=4&&fast>=3){e.preventDefault();}
  }
  document.addEventListener('keydown',onKey,true);
  var tm=setTimeout(function(){finish(false,'ลองเสียบ USB/เปิด Bluetooth ใหม่ แล้วกดทดสอบอีกครั้ง (หรือใช้กล้องมือถือสแกนแทน)');},10000);
}


// ===== แท็บหน้าล็อกอิน (มือถือ): นักเรียน | ครู — จำแท็บล่าสุดไว้ในเครื่อง =====
function setLoginTab(t,noSave){
  t=(t==='teacher')?'teacher':'stu';
  var col=document.getElementById('login-panels-col');if(col)col.setAttribute('data-tab',t);
  var a=document.getElementById('ltab-stu'),b=document.getElementById('ltab-teacher');
  if(a)a.classList.toggle('on',t==='stu');if(b)b.classList.toggle('on',t==='teacher');
  if(!noSave){try{localStorage.setItem('tg_login_tab',t);}catch(e){}}
}
(function(){var t='stu';try{t=localStorage.getItem('tg_login_tab')||'stu';}catch(e){}setLoginTab(t,true);})();

/* ===== สลับอิโมจิเป็นรูปไอคอนการ์ตูน (แสดงผลเท่านั้น) ===== */
(function(){
  var MAP={'📚':'bookstack','📖':'openbook','📘':'openbook','📝':'notebook','🎓':'gradcap','🏆':'trophy','🏅':'medal','⏰':'alarm','⏱':'alarm','🕐':'alarm','🧮':'calculator','💻':'laptop','✏':'pencil','🖊':'pen','📋':'clipboard','📅':'calendar','🗓':'calendar','⏳':'hourglass','📢':'megaphone','🔔':'bell','🎯':'target','🎁':'gift','📄':'paper','📎':'clip','📐':'triangle','📏':'ruler','✂':'scissors','📌':'pushpin','🎧':'headphones','💡':'lamp','☕':'coffee','📑':'sticky','🎒':'pencilcase'};
  var keys=Object.keys(MAP),RE=new RegExp('('+keys.join('|')+')\uFE0F?','g'),TEST=new RegExp('('+keys.join('|')+')'),FAILED={};
  var SKIP={SCRIPT:1,STYLE:1,TEXTAREA:1,OPTION:1,SELECT:1,TITLE:1,INPUT:1,NOSCRIPT:1,CANVAS:1};
  function okParent(n){var p=n.parentNode;return p&&!SKIP[p.nodeName]&&!(p.isContentEditable);}
  function swapText(tn){
    var s=tn.nodeValue;if(!s||!TEST.test(s)||!okParent(tn))return;
    var frag=document.createDocumentFragment(),last=0,m,any=false;RE.lastIndex=0;
    while((m=RE.exec(s))){
      var e=m[1],name=MAP[e];if(FAILED[name])continue;
      if(m.index>last)frag.appendChild(document.createTextNode(s.slice(last,m.index)));
      var im=document.createElement('img');im.className='ic';im.alt=e;im.draggable=false;im.setAttribute('data-e',e);
      im.onerror=(function(n,emo,node){return function(){FAILED[n]=1;if(node.parentNode)node.parentNode.replaceChild(document.createTextNode(emo),node);};})(name,e,im);
      im.src='icons/'+name+'.png';frag.appendChild(im);last=m.index+m[0].length;any=true;
    }
    if(!any)return;
    if(last<s.length)frag.appendChild(document.createTextNode(s.slice(last)));
    tn.parentNode.replaceChild(frag,tn);
  }
  function walk(root){
    if(!root)return;
    if(root.nodeType===3){swapText(root);return;}
    if(root.nodeType!==1||SKIP[root.nodeName])return;
    var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,null),list=[],n;
    while((n=w.nextNode()))list.push(n);
    for(var i=0;i<list.length;i++)swapText(list[i]);
  }
  var pending=[],sched=false,mo;
  function flush(){
    sched=false;var items=pending;pending=[];
    mo.disconnect();
    try{for(var i=0;i<items.length;i++){if(items[i].isConnected!==false)walk(items[i]);}}catch(e){}
    mo.observe(document.body,{childList:true,subtree:true,characterData:true});
  }
  function start(){
    if(!document.body)return;
    mo=new MutationObserver(function(ms){
      for(var i=0;i<ms.length;i++){var m=ms[i];
        if(m.type==='characterData')pending.push(m.target);
        else for(var j=0;j<m.addedNodes.length;j++)pending.push(m.addedNodes[j]);
      }
      if(!sched&&pending.length){sched=true;(window.requestAnimationFrame||setTimeout)(flush);}
    });
    walk(document.body);
    mo.observe(document.body,{childList:true,subtree:true,characterData:true});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
  window.swapEmojiIcons=function(r){walk(r||document.body);};
})();

function stuTeacherPopup(){
  var t=_currentStuTeacher;if(!t||!t.display_name)return;
  var old=document.getElementById('stu-tpop');if(old)old.remove();
  var tn=t.display_name,ta=t.avatar_url||'';
  var pic=ta?'<img src="'+escapeHtml(ta)+'" alt="" style="width:100%;height:100%;object-fit:cover;display:block;">'
    :'<span style="font-size:80px;font-weight:800;color:#1D4ED8;">'+escapeHtml((tn.replace(/^ครู/,'')||'ค').substring(0,1))+'</span>';
  var d=document.createElement('div');d.id='stu-tpop';
  d.style.cssText='position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:20px;';
  d.innerHTML='<div style="background:#fff;border-radius:20px;padding:26px 24px 20px;width:min(300px,100%);text-align:center;position:relative;box-shadow:0 12px 40px rgba(0,0,0,.3);">'
    +'<button type="button" aria-label="ปิด" style="position:absolute;top:10px;right:10px;width:32px;height:32px;border-radius:50%;border:none;background:#F1F5F9;font-size:16px;cursor:pointer;color:#475569;">✕</button>'
    +'<div style="width:190px;height:190px;max-width:70vw;max-height:70vw;border-radius:50%;overflow:hidden;background:#DBEAFE;border:4px solid #BFDBFE;margin:0 auto;display:flex;align-items:center;justify-content:center;">'+pic+'</div>'
    +'<div style="font-size:13px;color:#64748B;margin-top:14px;">ครูผู้สอน</div>'
    +'<div style="font-size:19px;font-weight:800;color:#0F172A;line-height:1.4;word-break:break-word;">'+escapeHtml(tn)+'</div></div>';
  d.onclick=function(e){if(e.target===d||e.target.tagName==='BUTTON')d.remove();};
  document.body.appendChild(d);
}


/* ===== ฝั่งครู: ตัวการ์ตูน + สีพื้นหลัง + การ์ดโปรไฟล์ ===== */
var _profileChar='';
function teacherCharIdx(url){var m=/avatars\/s(\d\d)\.png/.exec(url||'');if(!m)return -1;var i=parseInt(m[1],10)-1;return (i>=0&&i<STU_AV_N)?i:-1;}
function teacherApplyBg(){
  var scr=document.getElementById('s-admin');if(!scr||!scr.classList.contains('on'))return;
  var i=teacherCharIdx(CURRENT_TEACHER&&CURRENT_TEACHER.avatar_url);
  var bg=i>=0?_stuMix(STU_AV_COL[i],'#FFFFFF',0.9):'';
  document.body.style.background=bg;document.documentElement.style.background=bg;
}
function profileCharRender(cur){
  var g=document.getElementById('profile-char-grid');if(!g)return;
  if(cur===undefined)cur=(CURRENT_TEACHER&&CURRENT_TEACHER.avatar_url)||'';
  var sel=_profileChar||cur,h='';
  for(var i=1;i<=STU_AV_N;i++){
    var u='avatars/s'+(i<10?'0':'')+i+'.png',on=(sel===u);
    h+='<button type="button" onclick="profilePickChar(\''+u+'\')" style="padding:2px;border-radius:50%;cursor:pointer;background:'+_stuMix(STU_AV_COL[i-1],'#FFFFFF',0.78)+';border:3px solid '+(on?'#2563EB':'transparent')+';aspect-ratio:1;"><img src="'+u+'" alt="" draggable="false" style="width:100%;height:100%;object-fit:contain;display:block;"></button>';
  }
  g.innerHTML=h;
}
function profilePickChar(u){
  _profileChar=u;
  var fi=document.getElementById('profile-avatar-input');if(fi)fi.value='';
  var prev=document.getElementById('profile-avatar-preview');
  if(prev)prev.innerHTML='<img src="'+u+'" style="width:80px;height:80px;border-radius:50%;object-fit:contain;background:#fff;">';
  profileCharRender(u);
}
function teacherProfileCardRender(){
  var box=document.getElementById('teacher-profile-card');if(!box||!CURRENT_TEACHER)return;
  var t=CURRENT_TEACHER,tn=t.display_name||'',url=t.avatar_url||'',ci=teacherCharIdx(url);
  var col=ci>=0?STU_AV_COL[ci]:'#4F8EF7';
  var pic;
  if(url)pic='<img src="'+escapeHtml(url)+'" alt="" style="width:100%;height:100%;object-fit:'+(ci>=0?'contain':'cover')+';display:block;">';
  else pic='<span style="font-size:36px;font-weight:800;color:#1D4ED8;">'+escapeHtml((tn.replace(/^ครู/,'')||'ค').substring(0,1))+'</span>';
  var prem=false;try{prem=isPremium();}catch(e){}
  var exp=t.plan_expires_at,expStr=exp?new Date(exp).toLocaleDateString('th-TH',{day:'numeric',month:'short',year:'2-digit'}):'';
  var badge=prem?'<span style="font-size:11px;font-weight:700;background:#EDE9FE;color:#6D28D9;border:1.5px solid #C4B5FD;padding:2px 10px;border-radius:20px;">💎 Premium'+(exp?' · หมดอายุ '+expStr:'')+'</span>'
    :'<span style="font-size:11px;font-weight:700;background:#F1F5F9;color:#475569;border:1.5px solid #CBD5E1;padding:2px 10px;border-radius:20px;">🎁 Free Plan</span>';
  box.innerHTML='<div class="stu-card" style="display:flex;align-items:center;gap:14px;padding:14px 16px;">'
    +'<div style="width:88px;height:88px;flex:none;border-radius:50%;overflow:hidden;background:'+(ci>=0?_stuMix(col,'#FFFFFF',0.78):'#DBEAFE')+';border:3px solid '+col+';box-sizing:border-box;display:flex;align-items:center;justify-content:center;">'+pic+'</div>'
    +'<div style="min-width:0;flex:1;"><div style="font-size:17px;font-weight:800;color:var(--text);line-height:1.35;word-break:break-word;">'+escapeHtml(tn)+'</div>'
    +'<div style="font-size:12px;color:var(--text2);margin:1px 0 6px;word-break:break-all;">'+escapeHtml(t.email||'')+'</div>'+badge
    +'<div style="display:flex;gap:6px;flex-wrap:wrap;"><button type="button" onclick="showProfileModal()" style="margin-top:8px;padding:5px 12px;font-size:12px;font-weight:700;border-radius:20px;border:1.5px solid var(--border);background:#fff;color:var(--text2);cursor:pointer;font-family:Sarabun,sans-serif;">✏️ แก้ไขโปรไฟล์ / เลือกตัวการ์ตูน</button><button type="button" class="sched-pill" onclick="schedOpen()" style="margin-top:8px;padding:5px 12px;font-size:12px;font-weight:700;border-radius:20px;border:1.5px solid #FDBA74;background:#FFF7ED;color:#C2410C;cursor:pointer;font-family:Sarabun,sans-serif;">📅 ตารางสอน</button></div></div>'
    +'<button type="button" class="sched-tile" onclick="schedOpen()"><span class="sched-ic">📅</span><span>ตารางสอน</span></button></div>';
}

/* ===== คลังสื่อ (ส่วนตัว + แชร์ให้ครู/ห้องนักเรียน) ===== */
var _media={tab:'mine',q:'',items:[],shares:[],recv:[],names:{},error:''};
var MEDIA_MAX=10*1024*1024;
var MEDIA_EXT={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
var MEDIA_LEVELS=['ป.1-6','ม.1','ม.2','ม.3','ม.4','ม.5','ม.6','อื่น ๆ'];
function mediaSafeUrl(u){u=String(u||'').trim();return /^https?:\/\//i.test(u)?u:'';}
function mediaFileUrl(p){try{return SB.storage.from('media').getPublicUrl(p).data.publicUrl;}catch(e){return '';}}
function mediaItemUrl(it){return it.kind==='file'?mediaFileUrl(it.file_path):mediaSafeUrl(it.url);}
function mediaFmtSize(n){n=Number(n)||0;return n>=1048576?(Math.round(n/104857.6)/10)+' MB':Math.max(1,Math.round(n/1024))+' KB';}
function mediaIcon(it){
  if(it.kind==='link'){var u=String(it.url||'').toLowerCase();if(u.indexOf('youtu')>=0)return '🎬';if(u.indexOf('canva')>=0||u.indexOf('docs.google.com/presentation')>=0)return '📊';return '🔗';}
  var ext=String(it.file_name||'').split('.').pop().toLowerCase();
  return ext==='pdf'?'📄':(ext==='pptx'?'📊':(ext==='docx'?'📝':(ext==='xlsx'?'🧮':'🖼️')));
}
function mediaQuotaLimit(){var p=false;try{p=isPremium();}catch(e){}return p?524288000:52428800;}
function mediaUsed(){return _media.items.reduce(function(s,x){return s+(x.kind==='file'?(Number(x.file_size)||0):0);},0);}
async function initMediaTab(){
  mediaSetTab(_media.tab||'mine',true);
  await mediaLoad();
  mediaRender();
}
async function mediaLoad(){
  if(!USE_SUPABASE||!CURRENT_TEACHER)return;
  var tid=CURRENT_TEACHER.id;_media.error='';
  try{
    var a=await SB.from('media_items').select('*').eq('owner_id',tid).order('created_at',{ascending:false});
    var b=await SB.from('media_shares').select('*').eq('owner_id',tid);
    var c=await SB.from('media_shares').select('id,owner_id,created_at,media_items(*)').eq('to_teacher_id',tid).order('created_at',{ascending:false});
    var err=a.error||b.error||c.error;if(err)throw err;
    _media.items=a.data||[];_media.shares=b.data||[];
    _media.recv=(c.data||[]).filter(function(x){return x.media_items;});
    var ids={};_media.shares.forEach(function(s){if(s.to_teacher_id)ids[s.to_teacher_id]=1;});_media.recv.forEach(function(s){ids[s.owner_id]=1;});
    var list=Object.keys(ids);
    if(list.length){var t=await SB.from('teachers').select('id,display_name').in('id',list);(t.data||[]).forEach(function(x){_media.names[x.id]=x.display_name;});}
  }catch(e){_media.error=e.message||String(e);}
}
function mediaSetTab(t,silent){
  _media.tab=t;
  var set=function(id,on){var e=document.getElementById(id);if(!e)return;e.style.background=on?'#EDE9FE':'#fff';e.style.color=on?'#6D28D9':'#64748B';e.style.borderColor=on?'#C4B5FD':'var(--border)';};
  set('mtab-mine',t==='mine');set('mtab-recv',t==='recv');
  if(!silent)mediaRender();
}
function mediaSetQ(v){_media.q=String(v||'').toLowerCase();mediaRender();}
function mediaMatch(it){var q=_media.q;if(!q)return true;return [it.title,it.subject,it.level,it.description].join(' ').toLowerCase().indexOf(q)>=0;}
function mediaRender(){
  var box=document.getElementById('media-list');if(!box)return;
  var used=mediaUsed(),lim=mediaQuotaLimit(),pct=Math.min(100,Math.round(used/lim*100));
  var qb=document.getElementById('media-quota');
  if(qb)qb.innerHTML='<div style="font-size:12px;color:var(--text2);display:flex;justify-content:space-between;margin-bottom:4px;"><span>พื้นที่ไฟล์ที่ใช้ '+mediaFmtSize(used)+' / '+mediaFmtSize(lim)+(lim>60000000?' (Premium)':' (Free)')+'</span><span>'+pct+'%</span></div><div style="height:6px;border-radius:3px;background:#E2E8F0;overflow:hidden;"><div style="height:100%;width:'+pct+'%;background:'+(pct>=90?'#EF4444':'#14B8A6')+';"></div></div>';
  var rb=document.getElementById('media-recv-badge');
  if(rb)rb.innerHTML=_media.recv.length?'<span style="background:#EF4444;color:#fff;border-radius:20px;padding:0 7px;font-size:11px;">'+_media.recv.length+'</span>':'';
  if(_media.error){box.innerHTML='<div style="padding:16px;border-radius:12px;background:#FEF2F2;color:#B91C1C;font-size:13px;">โหลดคลังสื่อไม่สำเร็จ: '+escapeHtml(_media.error)+'</div>';return;}
  var html='';
  if(_media.tab==='mine'){
    var list=_media.items.filter(mediaMatch);
    if(!list.length)html='<div style="text-align:center;padding:36px 16px;color:var(--text3);font-size:14px;">'+(_media.items.length?'ไม่พบสื่อที่ค้นหา':'ยังไม่มีสื่อ กด "+ เพิ่มสื่อ" เพื่อเก็บลิงก์หรืออัพไฟล์')+'</div>';
    list.forEach(function(it){
      var sh=_media.shares.filter(function(s){return s.media_id===it.id;});
      var nT=sh.filter(function(s){return s.to_teacher_id;}).length,rooms=sh.filter(function(s){return s.room;}).map(function(s){return s.room;});
      var badges=(nT?'<span style="font-size:11px;font-weight:700;background:#DCFCE7;color:#15803D;padding:2px 8px;border-radius:20px;">แชร์ครู '+nT+' คน</span> ':'')
        +(rooms.length?'<span style="font-size:11px;font-weight:700;background:#DBEAFE;color:#1D4ED8;padding:2px 8px;border-radius:20px;">ห้อง '+rooms.map(escapeHtml).join(', ')+'</span>':'')
        +(!nT&&!rooms.length?'<span style="font-size:11px;font-weight:700;background:#F1F5F9;color:#64748B;padding:2px 8px;border-radius:20px;">ส่วนตัว</span>':'');
      html+=mediaCardHtml(it,badges,'<button type="button" onclick="mediaOpen(\''+it.id+'\')" class="mini-btn" style="padding:6px 12px;font-size:12px;">เปิด</button>'
        +'<button type="button" onclick="mediaOpenShare(\''+it.id+'\')" class="mini-btn" style="padding:6px 12px;font-size:12px;border-color:#14B8A6;color:#0D9488;">แชร์</button>'
        +'<button type="button" onclick="mediaDelete(\''+it.id+'\')" class="mini-btn" style="padding:6px 12px;font-size:12px;border-color:#FCA5A5;color:#DC2626;">ลบ</button>');
    });
  }else{
    var rl=_media.recv.filter(function(x){return mediaMatch(x.media_items);});
    if(!rl.length)html='<div style="text-align:center;padding:36px 16px;color:var(--text3);font-size:14px;">'+(_media.recv.length?'ไม่พบสื่อที่ค้นหา':'ยังไม่มีสื่อที่ครูท่านอื่นแชร์ให้')+'</div>';
    rl.forEach(function(x){
      var it=x.media_items;
      html+=mediaCardHtml(it,'<span style="font-size:11px;color:var(--text2);">จาก '+escapeHtml(_media.names[x.owner_id]||'ครู')+'</span>','<button type="button" onclick="mediaOpen(\''+it.id+'\',1)" class="mini-btn" style="padding:6px 12px;font-size:12px;">เปิด</button>');
    });
  }
  box.innerHTML=html;
}
function mediaCardHtml(it,badges,btns){
  var meta=[it.subject,it.level].filter(Boolean).map(escapeHtml).join(' · ');
  if(it.kind==='file'&&it.file_size)meta+=(meta?' · ':'')+mediaFmtSize(it.file_size);
  return '<div class="card" style="margin-bottom:8px;padding:12px;">'
    +'<div style="display:flex;gap:10px;align-items:flex-start;">'
    +'<div style="font-size:26px;line-height:1.2;flex:none;">'+mediaIcon(it)+'</div>'
    +'<div style="min-width:0;flex:1;"><div style="font-size:15px;font-weight:800;color:var(--text);word-break:break-word;">'+escapeHtml(it.title)+'</div>'
    +(meta?'<div style="font-size:12px;color:var(--text2);margin-top:2px;">'+meta+'</div>':'')
    +(it.description?'<div style="font-size:12px;color:var(--text2);margin-top:4px;white-space:pre-wrap;word-break:break-word;">'+escapeHtml(it.description)+'</div>':'')
    +'<div style="margin-top:6px;">'+badges+'</div></div></div>'
    +'<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">'+btns+'</div></div>';
}
function mediaFind(id,recv){
  if(recv){var r=_media.recv.filter(function(x){return x.media_items&&x.media_items.id===id;})[0];return r?r.media_items:null;}
  return _media.items.filter(function(x){return x.id===id;})[0]||null;
}
function mediaOpen(id,recv){var it=mediaFind(id,recv);if(!it)return;var u=mediaItemUrl(it);if(!u){toast('ลิงก์ไม่ถูกต้อง','err');return;}window.open(u,'_blank','noopener,noreferrer');}
async function mediaDelete(id){
  var it=mediaFind(id);if(!it)return;
  if(!confirm('ลบ "'+it.title+'" ?\nถ้าแชร์ไว้ ครูและนักเรียนจะไม่เห็นสื่อนี้อีก และกู้คืนไม่ได้'))return;
  try{
    if(it.kind==='file'&&it.file_path){await SB.storage.from('media').remove([it.file_path]);}
    var r=await SB.from('media_items').delete().eq('id',id);if(r.error)throw r.error;
    toast('ลบสื่อแล้ว','ok');
    await mediaLoad();mediaRender();
  }catch(e){toast('ลบไม่สำเร็จ: '+(e.message||e),'err');}
}
/* ---- เพิ่มสื่อ ---- */
var _maKind='link';
function mediaCloseOv(id){var o=document.getElementById(id);if(o)o.remove();}
function mediaOv(id,inner,w){
  mediaCloseOv(id);
  var d=document.createElement('div');d.id=id;
  d.style.cssText='position:fixed;inset:0;z-index:99990;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:14px;';
  d.innerHTML='<div style="background:#fff;border-radius:18px;width:100%;max-width:'+(w||440)+'px;max-height:92vh;overflow-y:auto;padding:18px 18px 16px;box-shadow:0 12px 40px rgba(0,0,0,.3);">'+inner+'</div>';
  d.onclick=function(e){if(e.target===d)d.remove();};
  document.body.appendChild(d);return d;
}
function mediaOpenAdd(){
  _maKind='link';
  var tags=['(ไม่ระบุ)'].concat(TEACHER_TAGS),lv=['(ไม่ระบุ)'].concat(MEDIA_LEVELS);
  var opt=function(a){return a.map(function(x,i){return '<option value="'+(i?escapeHtml(x):'')+'">'+escapeHtml(x)+'</option>';}).join('');};
  mediaOv('media-add-ov','<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;"><div style="font-size:17px;font-weight:800;">เพิ่มสื่อ</div><button type="button" onclick="mediaCloseOv(\'media-add-ov\')" style="width:32px;height:32px;border-radius:50%;border:1.5px solid var(--border);background:#fff;cursor:pointer;">✕</button></div>'
   +'<div style="display:flex;gap:6px;margin-bottom:10px;"><button type="button" id="ma-k-link" onclick="mediaAddKind(\'link\')" style="flex:1;padding:8px;border-radius:10px;border:1.5px solid #C4B5FD;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">ลิงก์</button><button type="button" id="ma-k-file" onclick="mediaAddKind(\'file\')" style="flex:1;padding:8px;border-radius:10px;border:1.5px solid var(--border);font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">อัพไฟล์</button></div>'
   +'<label class="lbl">ชื่อสื่อ</label><input type="text" id="ma-title" maxlength="200" placeholder="เช่น สไลด์ เซลล์และการแบ่งเซลล์">'
   +'<div id="ma-link-box"><label class="lbl">ลิงก์ (ขึ้นต้นด้วย https://)</label><input type="url" id="ma-url" placeholder="https://..." inputmode="url"></div>'
   +'<div id="ma-file-box" style="display:none;"><label class="lbl">ไฟล์ (PDF, รูป, PowerPoint, Word, Excel · ไม่เกิน 10 MB)</label><input type="file" id="ma-file" accept=".pdf,.png,.jpg,.jpeg,.webp,.pptx,.docx,.xlsx">'
   +'<div style="font-size:12px;color:#B45309;background:#FEF3C7;border-radius:8px;padding:6px 9px;margin-top:6px;">ใครมีลิงก์ไฟล์ก็เปิดได้ อย่าอัพข้อสอบหรือเฉลยที่เป็นความลับ ควรใช้ลิงก์แทน</div></div>'
   +'<div style="display:flex;gap:8px;"><div style="flex:1;"><label class="lbl">วิชา</label><select id="ma-subject">'+opt(tags)+'</select></div><div style="flex:1;"><label class="lbl">ระดับชั้น</label><select id="ma-level">'+opt(lv)+'</select></div></div>'
   +'<label class="lbl">คำอธิบายสั้นๆ (ไม่บังคับ)</label><textarea id="ma-desc" rows="2" maxlength="1000" style="width:100%;box-sizing:border-box;"></textarea>'
   +'<div id="ma-err" style="color:#DC2626;font-size:13px;min-height:18px;margin-top:6px;"></div>'
   +'<button type="button" id="ma-save" onclick="mediaSave()" style="width:100%;padding:12px;font-size:15px;font-weight:700;border-radius:12px;border:none;background:#0D9488;color:#fff;cursor:pointer;font-family:Sarabun,sans-serif;">บันทึก</button>');
  mediaAddKind('link');
}
function mediaAddKind(k){
  _maKind=k;
  var a=document.getElementById('ma-k-link'),b=document.getElementById('ma-k-file');
  if(a)a.style.background=k==='link'?'#EDE9FE':'#fff';if(b)b.style.background=k==='file'?'#EDE9FE':'#fff';
  if(a)a.style.borderColor=k==='link'?'#C4B5FD':'var(--border)';if(b)b.style.borderColor=k==='file'?'#C4B5FD':'var(--border)';
  var lb=document.getElementById('ma-link-box'),fb=document.getElementById('ma-file-box');
  if(lb)lb.style.display=k==='link'?'block':'none';if(fb)fb.style.display=k==='file'?'block':'none';
}
async function mediaSave(){
  var err=document.getElementById('ma-err'),btn=document.getElementById('ma-save');err.textContent='';
  var title=document.getElementById('ma-title').value.trim();
  if(!title){err.textContent='กรุณาใส่ชื่อสื่อ';return;}
  var row={owner_id:CURRENT_TEACHER.id,kind:_maKind,title:title,subject:document.getElementById('ma-subject').value||null,level:document.getElementById('ma-level').value||null,description:document.getElementById('ma-desc').value.trim()||null};
  var up=null;
  if(_maKind==='link'){
    var u=document.getElementById('ma-url').value.trim();
    if(!mediaSafeUrl(u)){err.textContent='ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://';return;}
    row.url=u;
  }else{
    var f=document.getElementById('ma-file').files[0];
    if(!f){err.textContent='กรุณาเลือกไฟล์';return;}
    var ext=String(f.name.split('.').pop()||'').toLowerCase();
    if(!MEDIA_EXT[ext]){err.textContent='ชนิดไฟล์ไม่รองรับ (รับ PDF, รูป, pptx, docx, xlsx)';return;}
    if(f.size>MEDIA_MAX){err.textContent='ไฟล์ใหญ่เกิน 10 MB';return;}
    if(mediaUsed()+f.size>mediaQuotaLimit()){err.textContent='พื้นที่ไม่พอ ('+mediaFmtSize(mediaUsed())+' / '+mediaFmtSize(mediaQuotaLimit())+') ลบไฟล์เก่าหรืออัปเกรดเป็น Premium';return;}
    up={f:f,ext:ext,path:CURRENT_TEACHER.id+'/'+Date.now().toString(36)+Math.random().toString(36).slice(2,8)+'.'+ext};
    row.file_path=up.path;row.file_name=f.name;row.file_size=f.size;row.mime=MEDIA_EXT[ext];
  }
  btn.disabled=true;btn.textContent='กำลังบันทึก...';
  try{
    if(up){var r1=await SB.storage.from('media').upload(up.path,up.f,{contentType:MEDIA_EXT[up.ext],upsert:false});if(r1.error)throw r1.error;}
    var r2=await SB.from('media_items').insert(row);
    if(r2.error){if(up)await SB.storage.from('media').remove([up.path]);throw r2.error;}
    mediaCloseOv('media-add-ov');toast('เพิ่มสื่อแล้ว','ok');
    await mediaLoad();mediaSetTab('mine',true);mediaRender();
  }catch(e){err.textContent='บันทึกไม่สำเร็จ: '+(e.message||e);btn.disabled=false;btn.textContent='บันทึก';}
}
/* ---- แชร์ ---- */
var _msh={id:'',teachers:{},rooms:{},orig:null,all:null};
async function mediaOpenShare(id){
  var it=mediaFind(id);if(!it)return;
  _msh={id:id,teachers:{},rooms:{},orig:{t:{},r:{}},all:_msh.all};
  _media.shares.filter(function(s){return s.media_id===id;}).forEach(function(s){if(s.to_teacher_id){_msh.teachers[s.to_teacher_id]=_media.names[s.to_teacher_id]||'ครู';_msh.orig.t[s.to_teacher_id]=1;}if(s.room){_msh.rooms[s.room]=1;_msh.orig.r[s.room]=1;}});
  mediaOv('media-share-ov','<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;"><div style="font-size:16px;font-weight:800;word-break:break-word;">แชร์ "'+escapeHtml(it.title)+'"</div><button type="button" onclick="mediaCloseOv(\'media-share-ov\')" style="width:32px;height:32px;border-radius:50%;border:1.5px solid var(--border);background:#fff;cursor:pointer;flex:none;">✕</button></div>'
   +'<div style="font-size:13px;font-weight:700;color:var(--text2);margin-bottom:4px;">ให้ครู (ค้นหาชื่อหรือวิชา)</div>'
   +'<input type="text" id="msh-q" placeholder="พิมพ์ชื่อครู..." oninput="mediaShareSearch()" autocomplete="off">'
   +'<div id="msh-res" style="margin:4px 0;"></div><div id="msh-chips" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;"></div>'
   +'<div style="font-size:13px;font-weight:700;color:var(--text2);margin-bottom:4px;">ให้นักเรียน (เลือกห้อง)</div><div id="msh-rooms" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;"></div>'
   +'<div style="font-size:11px;color:var(--text3);margin-bottom:12px;">นักเรียนในห้องที่เลือกจะเห็นสื่อนี้ในหน้าของตัวเอง</div>'
   +'<div id="msh-err" style="color:#DC2626;font-size:13px;min-height:16px;"></div>'
   +'<div style="display:flex;gap:8px;"><button type="button" onclick="mediaCloseOv(\'media-share-ov\')" style="flex:1;padding:11px;border-radius:12px;border:1.5px solid var(--border);background:#fff;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">ยกเลิก</button><button type="button" id="msh-save" onclick="mediaShareSave()" style="flex:1;padding:11px;border-radius:12px;border:none;background:#0D9488;color:#fff;font-weight:700;cursor:pointer;font-family:Sarabun,sans-serif;">บันทึกการแชร์</button></div>');
  mediaShareDraw();
  if(!_msh.all){
    try{var t=await SB.from('teachers').select('id,display_name,subject_tags').eq('status','approved').order('display_name');_msh.all=(t.data||[]).filter(function(x){return x.id!==CURRENT_TEACHER.id;});}catch(e){_msh.all=[];}
  }
}
function mediaShareDraw(){
  var ch=document.getElementById('msh-chips'),rm=document.getElementById('msh-rooms');if(!ch||!rm)return;
  var ids=Object.keys(_msh.teachers);
  ch.innerHTML=ids.length?ids.map(function(i){return '<span style="font-size:12px;padding:4px 8px;border-radius:20px;background:#DBEAFE;color:#1D4ED8;cursor:pointer;" onclick="mediaShareRemove(\''+i+'\')">'+escapeHtml(_msh.teachers[i])+' ×</span>';}).join(''):'<span style="font-size:12px;color:var(--text3);">ยังไม่ได้เลือกครู</span>';
  var rooms=(DB.rooms||[]).filter(Boolean);
  rm.innerHTML=rooms.length?rooms.map(function(r){var on=!!_msh.rooms[r];return '<span style="font-size:12px;padding:5px 11px;border-radius:20px;cursor:pointer;border:1.5px solid '+(on?'#86EFAC':'var(--border)')+';background:'+(on?'#DCFCE7':'#fff')+';color:'+(on?'#15803D':'#64748B')+';" data-room="'+escapeHtml(r)+'" onclick="mediaShareRoom(this.dataset.room)">'+escapeHtml(r)+(on?' ✓':'')+'</span>';}).join(''):'<span style="font-size:12px;color:var(--text3);">ยังไม่มีห้องเรียน</span>';
}
function mediaShareSearch(){
  var q=(document.getElementById('msh-q').value||'').trim().toLowerCase(),res=document.getElementById('msh-res');
  if(!q||!_msh.all){res.innerHTML='';return;}
  var m=_msh.all.filter(function(t){return !_msh.teachers[t.id]&&((t.display_name||'').toLowerCase().indexOf(q)>=0||(t.subject_tags||[]).join(' ').toLowerCase().indexOf(q)>=0);}).slice(0,6);
  res.innerHTML=m.length?m.map(function(t){return '<div style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;margin-bottom:4px;cursor:pointer;font-size:14px;" onclick="mediaShareAdd(\''+t.id+'\')">'+escapeHtml(t.display_name||'')+((t.subject_tags||[]).length?' <span style="font-size:11px;color:var(--text3);">'+escapeHtml((t.subject_tags||[]).join(', '))+'</span>':'')+'</div>';}).join(''):'<div style="font-size:12px;color:var(--text3);">ไม่พบครูที่ค้นหา</div>';
}
function mediaShareAdd(id){var t=(_msh.all||[]).filter(function(x){return x.id===id;})[0];if(!t)return;_msh.teachers[id]=t.display_name||'ครู';_media.names[id]=_msh.teachers[id];document.getElementById('msh-q').value='';document.getElementById('msh-res').innerHTML='';mediaShareDraw();}
function mediaShareRemove(id){delete _msh.teachers[id];mediaShareDraw();}
function mediaShareRoom(r){if(_msh.rooms[r])delete _msh.rooms[r];else _msh.rooms[r]=1;mediaShareDraw();}
async function mediaShareSave(){
  var btn=document.getElementById('msh-save'),err=document.getElementById('msh-err');err.textContent='';btn.disabled=true;btn.textContent='กำลังบันทึก...';
  var tid=CURRENT_TEACHER.id,mid=_msh.id,o=_msh.orig;
  try{
    var addRows=[],delT=[],delR=[];
    Object.keys(_msh.teachers).forEach(function(i){if(!o.t[i])addRows.push({media_id:mid,owner_id:tid,to_teacher_id:i});});
    Object.keys(_msh.rooms).forEach(function(r){if(!o.r[r])addRows.push({media_id:mid,owner_id:tid,room:r});});
    Object.keys(o.t).forEach(function(i){if(!_msh.teachers[i])delT.push(i);});
    Object.keys(o.r).forEach(function(r){if(!_msh.rooms[r])delR.push(r);});
    if(delT.length){var d1=await SB.from('media_shares').delete().eq('media_id',mid).in('to_teacher_id',delT);if(d1.error)throw d1.error;}
    if(delR.length){var d2=await SB.from('media_shares').delete().eq('media_id',mid).in('room',delR);if(d2.error)throw d2.error;}
    if(addRows.length){var i1=await SB.from('media_shares').insert(addRows);if(i1.error)throw i1.error;}
    mediaCloseOv('media-share-ov');toast('บันทึกการแชร์แล้ว','ok');
    await mediaLoad();mediaRender();
  }catch(e){err.textContent='บันทึกไม่สำเร็จ: '+(e.message||e);btn.disabled=false;btn.textContent='บันทึกการแชร์';}
}
/* ---- ฝั่งนักเรียน ---- */
var _stuMedia={key:'',at:0,list:[]};
async function stuMediaRender(){
  var box=document.getElementById('stu-media-box');if(!box)return;
  var t=(typeof _currentStuTeacher!=='undefined')?_currentStuTeacher:null,s=_currentStuDB&&_currentStuDB.student;
  if(!t||!t.id||!s||!s.room||!USE_SUPABASE){box.innerHTML='';return;}
  var key=t.id+'|'+s.room;
  if(_stuMedia.key!==key||Date.now()-_stuMedia.at>60000){
    try{var r=await SB.rpc('get_student_media',{p_teacher:t.id,p_room:s.room});_stuMedia={key:key,at:Date.now(),list:(r.data||[])};}catch(e){_stuMedia={key:key,at:Date.now(),list:[]};}
  }
  var list=_stuMedia.list.filter(function(it){return mediaItemUrl(it);});
  if(!list.length){box.innerHTML='';return;}
  box.innerHTML='<div style="background:#fff;border:1.5px solid #DDD6FE;border-radius:16px;padding:12px;margin-bottom:12px;">'
    +'<div style="font-size:14px;font-weight:800;color:#6D28D9;margin-bottom:8px;">📚 สื่อการเรียนจากครู</div>'
    +list.map(function(it){
      var meta=[it.subject].filter(Boolean).map(escapeHtml).join(' · ');
      return '<a href="'+escapeHtml(mediaItemUrl(it))+'" target="_blank" rel="noopener noreferrer" style="display:flex;gap:10px;align-items:center;text-decoration:none;margin-bottom:8px;padding:10px 12px;border-radius:12px;background:#F5F3FF;color:#4C1D95;">'
        +'<span style="font-size:22px;flex:none;">'+mediaIcon(it)+'</span>'
        +'<span style="min-width:0;flex:1;"><span style="display:block;font-size:14px;font-weight:800;word-break:break-word;">'+escapeHtml(it.title)+'</span>'
        +(meta?'<span style="display:block;font-size:11px;opacity:.8;">'+meta+'</span>':'')
        +(it.description?'<span style="display:block;font-size:12px;opacity:.9;margin-top:2px;white-space:pre-wrap;word-break:break-word;">'+escapeHtml(it.description)+'</span>':'')
        +'</span><span style="font-size:16px;flex:none;">↗</span></a>';
    }).join('')+'</div>';
}

/* ===== ตารางสอนครู (รูปภาพ + ป๊อบอัพ) ===== */
var _sched={loaded:false,path:'',tid:''};
async function schedLoad(){
  if(!USE_SUPABASE||!CURRENT_TEACHER)return;
  if(_sched.loaded&&_sched.tid===CURRENT_TEACHER.id)return;
  try{
    var r=await SB.from('settings').select('value').eq('key','teacher_schedule_'+CURRENT_TEACHER.id).maybeSingle();
    _sched={loaded:true,tid:CURRENT_TEACHER.id,path:(r.data&&r.data.value&&r.data.value.path)||''};
  }catch(e){_sched={loaded:true,tid:CURRENT_TEACHER.id,path:''};}
}
function schedBody(){
  var url=_sched.path?mediaFileUrl(_sched.path):'';
  var img=url?'<a href="'+escapeHtml(url)+'" target="_blank" rel="noopener noreferrer"><img src="'+escapeHtml(url)+'?t='+Date.now()+'" alt="ตารางสอน" style="width:100%;border-radius:10px;border:1px solid var(--border);display:block;"></a><div style="font-size:11px;color:var(--text3);margin-top:4px;text-align:center;">แตะรูปเพื่อเปิดขยาย</div>'
    :'<div style="text-align:center;padding:30px 10px;color:var(--text3);font-size:14px;">ยังไม่ได้อัพโหลดตารางสอน<br>กด "อัพโหลดรูป" เพื่อเพิ่ม</div>';
  return img
    +'<div id="sched-err" style="color:#DC2626;font-size:13px;min-height:16px;margin-top:6px;"></div>'
    +'<div style="display:flex;gap:8px;margin-top:6px;">'
    +'<label style="flex:1;padding:11px;text-align:center;border-radius:12px;background:#0D9488;color:#fff;font-weight:700;font-size:14px;cursor:pointer;font-family:Sarabun,sans-serif;">'+(url?'เปลี่ยนรูป':'อัพโหลดรูป')+'<input type="file" accept="image/*" style="display:none;" onchange="schedUpload(this)"></label>'
    +(url?'<button type="button" onclick="schedRemove()" style="padding:11px 16px;border-radius:12px;border:1.5px solid #FCA5A5;background:#fff;color:#DC2626;font-weight:700;font-size:14px;cursor:pointer;font-family:Sarabun,sans-serif;">ลบ</button>':'')
    +'</div>';
}
async function schedOpen(){
  var o=mediaOv('sched-ov','<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;"><div style="font-size:17px;font-weight:800;">📅 ตารางสอนของฉัน</div><button type="button" onclick="mediaCloseOv(\'sched-ov\')" style="width:32px;height:32px;border-radius:50%;border:1.5px solid var(--border);background:#fff;cursor:pointer;">✕</button></div><div id="sched-body"><div style="text-align:center;padding:30px;color:var(--text3);">กำลังโหลด...</div></div>',900);
  await schedLoad();
  var b=document.getElementById('sched-body');if(b)b.innerHTML=schedBody();
}
function schedResize(file){
  return new Promise(function(res,rej){
    var fr=new FileReader();
    fr.onerror=function(){rej(new Error('อ่านไฟล์ไม่ได้'));};
    fr.onload=function(){
      var im=new Image();
      im.onerror=function(){rej(new Error('ไฟล์นี้ไม่ใช่รูปภาพ'));};
      im.onload=function(){
        var m=2000,w=im.width,h=im.height,k=Math.min(1,m/Math.max(w,h));
        var c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);
        var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);
        c.toBlob(function(b){b?res(b):rej(new Error('แปลงรูปไม่สำเร็จ'));},'image/jpeg',0.85);
      };
      im.src=fr.result;
    };
    fr.readAsDataURL(file);
  });
}
async function schedUpload(inp){
  var f=inp.files&&inp.files[0];if(!f)return;
  var err=document.getElementById('sched-err');err.textContent='';
  if(!USE_SUPABASE||!CURRENT_TEACHER){err.textContent='ต้องเข้าสู่ระบบก่อน';return;}
  if(!/^image\//.test(f.type)){err.textContent='กรุณาเลือกไฟล์รูปภาพ (JPG/PNG)';return;}
  err.style.color='#64748B';err.textContent='กำลังอัพโหลด...';
  try{
    var blob=await schedResize(f);
    var path=CURRENT_TEACHER.id+'/schedule_'+Date.now().toString(36)+'.jpg';
    var up=await SB.storage.from('media').upload(path,blob,{contentType:'image/jpeg',upsert:false});if(up.error)throw up.error;
    var old=_sched.path;
    try{await sbSaveSettings('teacher_schedule',{path:path});}catch(e){await SB.storage.from('media').remove([path]);throw e;}
    _sched.path=path;
    if(old)try{await SB.storage.from('media').remove([old]);}catch(e){}
    var b=document.getElementById('sched-body');if(b)b.innerHTML=schedBody();
    toast('บันทึกตารางสอนแล้ว','ok');
  }catch(e){err.style.color='#DC2626';err.textContent='อัพโหลดไม่สำเร็จ: '+(e.message||e);}
}
async function schedRemove(){
  if(!_sched.path||!confirm('ลบรูปตารางสอนนี้?'))return;
  try{
    var old=_sched.path;
    await sbSaveSettings('teacher_schedule',{path:''});_sched.path='';
    try{await SB.storage.from('media').remove([old]);}catch(e){}
    var b=document.getElementById('sched-body');if(b)b.innerHTML=schedBody();
    toast('ลบตารางสอนแล้ว','ok');
  }catch(e){toast('ลบไม่สำเร็จ: '+(e.message||e),'err');}
}
