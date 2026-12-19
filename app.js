import { createClient, Upload } from './vendor.js';

const $ = (id) => document.getElementById(id);
const config = window.CLUB_CONFIG;
const categories = { talk: 'Пизделка с макияном', leaks: 'Макиян сливы', random: 'Рандом штука с галереи' };
const configured = Boolean(config.supabaseUrl && config.supabasePublishableKey);
const client = configured ? createClient(config.supabaseUrl, config.supabasePublishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'makiyan-club-session' }
}) : null;
// Local design preview never connects to data and cannot enable a deployed site's access.
const preview = !configured && ['localhost','127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('preview');
let role = null, loginMode = 'viewer', category = 'talk', videos = [], uploading = false, currentUpload = null, toastTimer, loadVersion = 0, playerVersion = 0;
const signedUrls = new Map();

function toast(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 4500); }
function countLabel(n) { return `${n} видео`; }
function showLogin(mode = 'viewer') {
  loginMode = mode; role = null; videos = []; signedUrls.clear(); $('video-grid').replaceChildren();
  $('archive-screen').hidden = true; $('login-screen').hidden = false;
  $('login-index').textContent = mode === 'admin' ? '[ АДМИНКА ]' : '[ ВХОД В АРХИВ ]';
  $('login-title').textContent = mode === 'admin' ? 'Здесь ты главный.' : 'Ты знаешь пароль.';
  $('login-description').textContent = mode === 'admin' ? 'Войди, чтобы добавлять видео с телефона.' : 'Значит, тебе сюда. Вводи и заходи.';
  $('login-mode').textContent = mode === 'admin' ? '← Вернуться к обычному входу' : 'Вход для администратора ↗';
  $('login-form').reset(); $('password').type = 'password'; $('show-password').textContent = 'Показать';
  $('show-password').setAttribute('aria-label', 'Показать пароль'); $('login-error').textContent = '';
  $('setup-notice').hidden = configured; $('login-form').querySelector('button[type=submit]').disabled = !configured;
}
function showArchive(userRole) {
  role = userRole; $('login-screen').hidden = true; $('archive-screen').hidden = false;
  $('role-tag').textContent = preview ? 'МАКЕТ' : role === 'admin' ? 'АДМИНИСТРАТОР' : 'ДЛЯ СВОИХ';
  $('add-video').hidden = role !== 'admin'; $('empty-upload').hidden = role !== 'admin'; $('admin-link').hidden = role === 'admin';
  render();
}
async function validateSession() {
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) { showLogin(); return false; }
  const nextRole = user.app_metadata?.club_role;
  if (!['admin', 'viewer'].includes(nextRole)) { await client.auth.signOut({scope:'local'}); showLogin(); $('login-error').textContent = 'У этой учётной записи нет доступа к архиву.'; return false; }
  showArchive(nextRole); return true;
}
$('login-mode').onclick = () => showLogin(loginMode === 'admin' ? 'viewer' : 'admin');
$('show-password').onclick = () => { const visible = $('password').type === 'password'; $('password').type = visible ? 'text' : 'password'; $('show-password').textContent = visible ? 'Скрыть' : 'Показать'; $('show-password').setAttribute('aria-label', visible ? 'Скрыть пароль' : 'Показать пароль'); };
$('login-form').onsubmit = async (event) => {
  event.preventDefault(); if (!client) return;
  const submit = event.submitter; submit.disabled = true; $('login-error').textContent = '';
  try {
    const {error} = await client.auth.signInWithPassword({ email: loginMode === 'admin' ? config.adminEmail : config.viewerEmail, password: $('password').value });
    if (error) { $('login-error').textContent = error.status === 429 ? 'Слишком много попыток. Подожди немного.' : error.status === 400 ? 'Пароль не подошёл. Попробуй ещё раз.' : 'Не удалось войти. Проверь подключение к интернету.'; return; }
    $('password').value = ''; if (await validateSession()) await loadVideos();
  } catch { $('login-error').textContent = 'Нет связи с сервером. Попробуй ещё раз.'; }
  finally { submit.disabled = false; }
};
async function logout(mode = 'viewer') {
  if (uploading) { toast('Дождись окончания загрузки.'); return; }
  $('player-dialog').close(); if (client) await client.auth.signOut({scope:'local'});
  ++loadVersion; showLogin(mode); window.scrollTo(0,0);
}
$('logout').onclick = () => logout(); $('admin-link').onclick = () => logout('admin');

async function loadVideos() {
  if (!client) { render(); return; }
  const version = ++loadVersion; $('collection-error').textContent = ''; $('empty-description').textContent = 'Открываем архив…';
  const {data, error} = await client.from('videos').select('*').order('created_at', {ascending:false}).limit(1000);
  if (version !== loadVersion || !role) return;
  if (error) { $('collection-error').textContent = 'Не удалось загрузить список видео. Обнови страницу, чтобы попробовать снова.'; return; }
  videos = data ?? []; render();
}
function render() {
  document.querySelectorAll('[data-count]').forEach(el => el.textContent = countLabel(videos.filter(v => v.category === el.dataset.count).length));
  document.querySelectorAll('[data-category]').forEach(el => { const active = el.dataset.category === category; el.classList.toggle('active', active); el.setAttribute('aria-pressed', String(active)); });
  const term = $('search').value.trim().toLocaleLowerCase('ru');
  const rows = videos.filter(v => v.category === category && v.title.toLocaleLowerCase('ru').includes(term));
  const sort = $('sort').value;
  rows.sort((a,b) => sort === 'name' ? a.title.localeCompare(b.title, 'ru') : sort === 'old' ? new Date(a.created_at)-new Date(b.created_at) : new Date(b.created_at)-new Date(a.created_at));
  $('collection-title').firstChild.textContent = `${categories[category]} `; $('collection-count').textContent = String(rows.length).padStart(2,'0');
  $('video-grid').replaceChildren(); $('empty-state').hidden = rows.length > 0; $('shuffle').disabled = rows.length === 0;
  $('empty-state').querySelector('h3').textContent = term ? 'Такой видос не нашёлся' : 'Эта кассета пока пустая';
  $('empty-description').textContent = term ? 'Попробуй другое название или открой соседнюю папку.' : role === 'admin' ? 'Добавь первый ролик — и папка оживёт.' : 'Скоро здесь будут те самые видосы.';
  $('empty-upload').hidden = role !== 'admin' || Boolean(term);
  for (const item of rows) {
    const card = document.createElement('article'); card.className = 'video-card';
    const thumb = document.createElement('button'); thumb.className = 'video-thumb'; thumb.setAttribute('aria-label',`Смотреть: ${item.title}`);
    const still = document.createElement('video'); still.muted = true; still.playsInline = true; still.preload = 'none'; still.setAttribute('aria-hidden','true');
    const badge = document.createElement('span'); badge.className = 'play-badge'; badge.innerHTML = '<svg><use href="#i-play"/></svg>';
    thumb.append(still,badge); thumb.onclick = () => play(item);
    const title = document.createElement('h3'); title.textContent = item.title;
    const meta = document.createElement('div'); meta.className = 'video-meta';
    const info = document.createElement('span'); info.textContent = `${new Date(item.created_at).toLocaleDateString('ru-RU')} · ${(item.size_bytes / 1048576).toFixed(1)} МБ`; meta.append(info);
    if (role === 'admin') { const remove = document.createElement('button'); remove.className = 'remove-video'; remove.textContent = 'Удалить'; remove.setAttribute('aria-label', `Удалить: ${item.title}`); remove.onclick = () => removeVideo(item, remove); meta.append(remove); }
    card.append(thumb,title,meta); $('video-grid').append(card);
    const observer = new IntersectionObserver(async (entries) => { if (!entries.some(e=>e.isIntersecting)) return; observer.disconnect(); try { const url = await signedUrl(item.object_path); if (still.isConnected) { still.preload = 'metadata'; still.src = url + '#t=0.1'; } } catch { /* A failed thumbnail must not block playback retry. */ } },{rootMargin:'100px'});
    observer.observe(card);
  }
}
document.querySelectorAll('[data-category]').forEach(el => el.onclick = () => { category = el.dataset.category; $('search').value = ''; render(); });
$('search').addEventListener('input', render); $('sort').onchange = render;
$('shuffle').onclick = () => { const term = $('search').value.trim().toLocaleLowerCase('ru'); const options = videos.filter(v => v.category === category && v.title.toLocaleLowerCase('ru').includes(term)); if (options.length) play(options[Math.floor(Math.random()*options.length)]); };
async function signedUrl(path) {
  const cached = signedUrls.get(path); if(cached && cached.expires > Date.now()) return cached.url;
  const {data, error} = await client.storage.from(config.bucket).createSignedUrl(path,3600); if(error) throw error;
  signedUrls.set(path, {url:data.signedUrl, expires:Date.now()+3300000}); return data.signedUrl;
}
async function play(item) {
  const version = ++playerVersion; $('player-title').textContent = item.title; $('player-error').textContent = ''; $('player-dialog').showModal();
  try { const url = await signedUrl(item.object_path); if(version !== playerVersion || !$('player-dialog').open) return; $('player').src = url; $('player').play().catch(()=>{}); }
  catch { $('player-error').textContent = 'Не удалось открыть видео. Проверь интернет и попробуй снова.'; }
}
$('player').addEventListener('error', () => { if ($('player').hasAttribute('src')) $('player-error').textContent = 'Браузер не смог проиграть этот формат. Попробуй другой браузер; для загрузки лучше использовать MP4 (H.264).'; });
$('player-dialog').addEventListener('close', () => { ++playerVersion; $('player').pause(); $('player').removeAttribute('src'); $('player').load(); });
document.querySelectorAll('[data-close]').forEach(button => button.onclick = () => { if (button.dataset.close === 'upload-dialog' && uploading) { toast('Видео загружается. Дождись завершения.'); return; } $(button.dataset.close).close(); });
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click',event => { if(event.target !== dialog || uploading) return; const box=dialog.getBoundingClientRect(); if(event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom) dialog.close(); }));
$('upload-dialog').addEventListener('cancel',event=>{if(uploading) event.preventDefault();});
function openUpload() {
  if(role !== 'admin') return; $('upload-form').reset(); $('video-category').value=category; $('file-label').textContent='Выбрать видео'; $('upload-status').textContent=''; $('upload-progress').hidden=true; $('upload-dialog').showModal();
}
$('add-video').onclick=openUpload; $('empty-upload').onclick=openUpload;
$('video-file').onchange=()=>{const file=$('video-file').files[0]; $('file-label').textContent=file ? file.name : 'Выбрать видео'; if(file && !$('video-title').value) $('video-title').value=file.name.replace(/\.[^.]+$/,'').slice(0,100);};
function lockUpload(locked) { uploading=locked; for(const el of $('upload-form').elements) el.disabled=locked; $('upload-submit').textContent=locked ? 'Загружаем…' : 'Загрузить в архив →'; }
function uploadFile(file, objectPath, token, contentType) {
  const url = new URL(config.supabaseUrl); const directHost = url.hostname.endsWith('.supabase.co') ? url.hostname.replace('.supabase.co','.storage.supabase.co') : url.hostname;
  const endpoint = `${url.protocol}//${directHost}${url.port ? ':'+url.port : ''}/storage/v1/upload/resumable`;
  return new Promise((resolve,reject)=>{
    currentUpload=new Upload(file, { endpoint, retryDelays:[0,1000,3000,5000,10000], headers:{authorization:`Bearer ${token}`, apikey:config.supabasePublishableKey, 'x-upsert':'false'}, uploadDataDuringCreation:true, removeFingerprintOnSuccess:true, chunkSize:6*1024*1024,
      metadata:{bucketName:config.bucket,objectName:objectPath,contentType,cacheControl:'3600'},
      onError:reject, onProgress:(sent,total)=>{const pct=total ? Math.round(sent/total*100) : 0; $('upload-progress').value=pct; $('upload-status').textContent=`${pct}% · Оставь эту страницу открытой до конца загрузки.`;}, onSuccess:resolve });
    currentUpload.start();
  });
}
$('upload-form').onsubmit=async(event)=>{
  event.preventDefault(); if(uploading || role!=='admin') return;
  if(preview || !client) { $('upload-status').textContent='Это макет. Для загрузки нужно подключить хранилище.'; return; }
  const file=$('video-file').files[0], title=$('video-title').value.trim(), folder=$('video-category').value;
  if(!file || !title || !categories[folder]) return;
  const ext=file.name.split('.').pop().toLowerCase(); const mime={mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm'}[ext];
  if(!mime) {$('upload-status').textContent='Выбери видео MP4, MOV или WebM.';return;}
  if(file.size===0 || file.size>config.maxFileBytes) {$('upload-status').textContent='Нужен непустой ролик размером до 50 МБ. Можно обрезать его в галерее телефона.';return;}
  lockUpload(true); $('upload-progress').hidden=false; $('upload-progress').value=0; $('upload-status').textContent='Подключаемся…';
  let path=null, uploaded=false;
  try {
    const {data:{user},error:userError}=await client.auth.getUser(); if(userError || user?.app_metadata?.club_role!=='admin') throw new Error('SESSION');
    const {data:{session},error:sessionError}=await client.auth.getSession(); if(sessionError || !session) throw new Error('SESSION');
    const id=crypto.randomUUID(); path=`${folder}/${id}.${ext}`;
    await uploadFile(file,path,session.access_token,mime); uploaded=true; $('upload-status').textContent='Сохраняем в архив…';
    const {error}=await client.from('videos').insert({id,title,category:folder,object_path:path,size_bytes:file.size,mime_type:mime}); if(error) throw error;
    category=folder; $('search').value=''; $('upload-dialog').close(); await loadVideos(); toast('Готово. Видео появилось в архиве.');
  } catch(error) {
    if(uploaded && path) { const {error:cleanupError}=await client.storage.from(config.bucket).remove([path]); if(cleanupError) console.warn('An unlisted upload needs cleanup in Storage.'); }
    $('upload-status').textContent=error.message==='SESSION' ? 'Сессия закончилась. Закрой окно и войди в админку заново.' : 'Не удалось загрузить видео. Проверь интернет и свободное место в хранилище, затем попробуй ещё раз.';
  } finally {currentUpload=null;lockUpload(false);}
};
async function removeVideo(item,button) {
  if(role!=='admin' || !confirm(`Удалить «${item.title}» из архива? Восстановить ролик можно будет повторной загрузкой.`)) return;
  button.disabled=true;
  // Remove the file first. If deleting its metadata fails, the row can be retried safely.
  const {error:fileError}=await client.storage.from(config.bucket).remove([item.object_path]);
  if(fileError){toast('Не удалось удалить видео. Попробуй ещё раз.');button.disabled=false;return;}
  const {error}=await client.from('videos').delete().eq('id',item.id);
  if(error){toast('Файл удалён, но запись осталась. Нажми «Удалить» ещё раз.');button.disabled=false;return;}
  signedUrls.delete(item.object_path); await loadVideos(); toast('Видео удалено.');
}
window.addEventListener('beforeunload',event=>{if(uploading){event.preventDefault();event.returnValue='';}});
if(preview){showArchive('admin');toast('Предпросмотр оформления. Хранилище не подключено.');}
else if(client){
  showLogin();
  const {data:{session}}=await client.auth.getSession();
  if(session && await validateSession()) await loadVideos();
  client.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){++loadVersion;$('player-dialog').close();$('upload-dialog').close();showLogin();}});
} else showLogin();
