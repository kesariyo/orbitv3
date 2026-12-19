// Isi dua nilai ini dari Supabase > Project Settings > API (anon/publishable key aman di frontend)
const SB_URL = 'https://cnzyoiiayyjhnplacvmp.supabase.co', SB_KEY = 'sb_publishable_v7lKf51oPLernLVAtx34Bw_NctXVwwz';
const sb = supabase.createClient(SB_URL, SB_KEY);
const $ = s => document.querySelector(s), root = $('#root');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rp = n => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
const tgl = d => d ? new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-';
const ST = ['To do', 'In progress', 'Review', 'Completed'];
const J = (m, ...l) => l.includes(m.jabatan);
const ROLE = {
  program: m => J(m, 'Ketua', 'Wakil Ketua', 'Koordinator'),
  uang: m => J(m, 'Bendahara', 'Wakil Bendahara'),
  surat: m => J(m, 'Sekretaris', 'Wakil Sekretaris'),
  keu: m => J(m, 'Pembina', 'Ketua', 'Wakil Ketua', 'Bendahara', 'Wakil Bendahara'),
  adm: m => J(m, 'Pembina', 'Ketua', 'Wakil Ketua', 'Sekretaris', 'Wakil Sekretaris')
};
const MENU = [['dashboard', 'Dashboard', '◐'], ['struktur', 'Struktur', '◈'], ['program', 'Program Kerja', '▣'],
  ['tugas', 'Tugas', '✔'], ['keuangan', 'Keuangan', 'Rp', ROLE.keu], ['administrasi', 'Administrasi', '✉', ROLE.adm]];
let me, mem = [], timer, TX = [], pq = '';

const toast = (m, bad) => { const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = m; document.body.append(t); setTimeout(() => t.remove(), 3500) };
const ok = ({ data, error }, msg) => { if (error) { toast(error.message, 1); return null } if (msg) toast(msg); return data ?? true };
const list = (a, empty) => a.length ? `<ul class="list">${a.join('')}</ul>` : `<p class="empty">${empty}</p>`;
const nm = id => mem.find(m => m.id === id)?.nama || '-';
const opts = (a, v) => a.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('');

function dlg(title, fields, onOk) {
  const d = document.createElement('dialog');
  const f = x => `<label>${x.l}${x.t === 'select' ? `<select name="${x.n}">${x.o.map(o => `<option value="${o[0]}">${esc(o[1])}</option>`).join('')}</select>`
    : x.t === 'textarea' ? `<textarea name="${x.n}" rows="3"></textarea>`
    : `<input name="${x.n}" type="${x.t || 'text'}" ${x.r ? 'required' : ''} ${x.a ? `accept="${x.a}"` : ''}>`}</label>`;
  d.innerHTML = `<form method="dialog"><h3>${title}</h3>${fields.map(f).join('')}<div class="row"><button class="ghost" value="x" formnovalidate>Batal</button><button class="btn" value="ok">Simpan</button></div></form>`;
  document.body.append(d); d.showModal();
  d.onclose = async () => { if (d.returnValue === 'ok') await onOk(Object.fromEntries(new FormData(d.querySelector('form')))); d.remove() };
}

/* ---------- Autentikasi ---------- */
function loginView(err = '') {
  clearInterval(timer); me = null;
  root.innerHTML = `<main class="login"><section class="hero"><div class="logos"><img src="assets/logo-osis.png" alt="Logo OSIS"><img src="assets/logo-sekolah.png" alt="Logo SMAN 2 Karawang"></div>
  <h1>ORBIT</h1><p>Program kerja, tugas, kas, dan surat OSIS SMAN 2 Karawang dalam satu tempat.</p></section>
  <form class="lf" id="lf"><h2>Masuk ke ORBIT</h2><label>Email<input name="email" type="email" required autocomplete="username"></label>
  <label>Kata sandi<input name="password" type="password" required autocomplete="current-password"></label>
  <p class="err" role="alert">${esc(err)}</p><button class="btn">Masuk</button></form></main>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    const { data, error } = await sb.auth.signInWithPassword(Object.fromEntries(new FormData(e.target)));
    error ? loginView('Email atau kata sandi salah. Periksa lagi lalu coba masuk.') : enter(data.user);
  };
}

async function enter(u) {
  const { data } = await sb.from('members').select('*').or(`auth_id.eq.${u.id},email.eq.${u.email}`).limit(1);
  if (!data?.length) { await sb.auth.signOut(); return loginView('Akun ini belum terhubung ke data anggota. Hubungi Sekretaris atau Ketua OSIS.') }
  me = data[0];
  if (!me.auth_id) sb.from('members').update({ auth_id: u.id }).eq('id', me.id);
  mem = (await sb.from('members').select('*').eq('aktif', true).order('nama')).data || [];
  shell(); notif(); timer = setInterval(notif, 45000);
  if (!location.hash) location.hash = 'dashboard'; else route();
}

function shell() {
  const vis = MENU.filter(m => !m[3] || m[3](me));
  root.innerHTML = `<div class="shell"><aside><div class="brand"><img src="assets/logo-osis.png" alt="">ORBIT</div>
  <nav>${vis.map(m => `<a href="#${m[0]}" data-r="${m[0]}"><i>${m[2]}</i>${m[1]}</a>`).join('')}</nav>
  <div class="me"><b>${esc(me.nama)}</b><span>${esc(me.jabatan)}${me.sekbid ? ', Sekbid ' + me.sekbid : ''}</span><button class="ghost" data-a="out">Keluar</button></div></aside>
  <div class="main"><header><h1 id="ttl"></h1><div class="bell"><button data-a="bell" aria-label="Notifikasi">🔔<em id="bc" hidden>0</em></button><div id="bl" class="pop" hidden></div></div></header><section id="view"></section></div></div>`;
}

/* ---------- Halaman ---------- */
async function dashboard() {
  const t = (await sb.from('tasks').select('*').eq('assignee', me.id).order('tenggat')).data || [];
  const c = s => t.filter(x => x.status === s).length, aktif = t.filter(x => x.status !== 'Completed');
  return `<div class="hello"><h2>Halo, ${esc(me.nama.split(' ')[0])}</h2><p>${aktif.length} tugas masih berjalan di tanganmu.</p></div>
  <div class="stats">${ST.map((s, i) => `<div class="stat s${i}"><span>${s}</span><b>${c(s)}</b></div>`).join('')}</div>
  <h3>Tenggat terdekat</h3>${list(aktif.slice(0, 5).map(x => `<li><b>${esc(x.judul)}</b><span class="pill">${tgl(x.tenggat)}</span></li>`), 'Belum ada tugas aktif. Buat tugas baru di menu Tugas.')}`;
}

async function struktur() {
  const card = m => `<div class="mc"><i>${esc(m.nama[0])}</i><b>${esc(m.nama)}</b><span>${esc(m.jabatan)}${m.kelas ? ', ' + esc(m.kelas) : ''}</span></div>`;
  const grp = (t, a) => a.length ? `<h3>${t}</h3><div class="grid">${a.map(card).join('')}</div>` : '';
  return grp('Pembina dan pengurus inti', mem.filter(m => !m.sekbid)) + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => grp('Sekbid ' + n, mem.filter(m => m.sekbid == n))).join('');
}

async function program() {
  const p = (await sb.from('programs').select('*').order('mulai', { ascending: false })).data || [];
  const t = (await sb.from('tasks').select('program_id,status')).data || [];
  const rows = p.filter(x => x.nama.toLowerCase().includes(pq.toLowerCase())).map(x => {
    const tt = t.filter(y => y.program_id === x.id), d = tt.filter(y => y.status === 'Completed').length, pc = tt.length ? Math.round(d / tt.length * 100) : 0;
    return `<article class="card"><div class="row"><h4>${esc(x.nama)}</h4><span class="pill ${x.status === 'Batal' ? 'bad' : ''}">${esc(x.status)}</span></div>
    <p>${esc(x.deskripsi || '')}</p><div class="bar"><i style="width:${pc}%"></i></div>
    <small>${pc}% tugas selesai (${d} dari ${tt.length}). Ketua Pelaksana: ${esc(nm(x.ketua_pelaksana))}. ${tgl(x.mulai)} sampai ${tgl(x.selesai)}</small>
    ${ROLE.program(me) ? `<div class="row acts"><select data-c="pst" data-id="${x.id}">${opts(['Rencana', 'Berjalan', 'Selesai', 'Batal'], x.status)}</select><button class="ghost" data-a="pdel" data-id="${x.id}">Hapus permanen</button></div>` : ''}</article>`;
  }).join('');
  return `<div class="bar2"><input placeholder="Cari nama program" value="${esc(pq)}" data-c="psearch" aria-label="Cari program">${ROLE.program(me) ? '<button class="btn" data-a="pnew">Buat program</button>' : ''}</div>
  <div class="grid2">${rows || '<p class="empty">Belum ada program. Buat program pertama untuk mulai membagi tugas.</p>'}</div>`;
}

async function tugas() {
  const t = (await sb.from('tasks').select('*').or(`assignee.eq.${me.id},creator.eq.${me.id}`).order('tenggat')).data || [];
  return `<div class="bar2"><span></span><button class="btn" data-a="tnew">Buat tugas</button></div>` + list(t.map(x => `<li><div><b>${esc(x.judul)}</b>
  <small>Untuk ${esc(nm(x.assignee))}, tenggat ${tgl(x.tenggat)}${x.butuh_bukti ? ', wajib bukti' : ''}</small></div>
  ${x.assignee === me.id ? `<select data-c="tst" data-id="${x.id}" data-b="${x.butuh_bukti}">${opts(ST, x.status)}</select>` : `<span class="pill">${x.status}</span>`}</li>`), 'Belum ada tugas untuk kamu.');
}

async function keuangan() {
  TX = (await sb.from('transactions').select('*').order('created_at', { ascending: false })).data || [];
  const s = j => TX.filter(x => x.jenis === j).reduce((a, x) => a + Number(x.jumlah), 0), masuk = s('Pemasukan'), keluar = s('Pengeluaran');
  const done = new Set(TX.map(x => x.reverses));
  return `<div class="stats three"><div class="stat s0"><span>Saldo</span><b>${rp(masuk - keluar)}</b></div><div class="stat"><span>Pemasukan</span><b>${rp(masuk)}</b></div><div class="stat"><span>Pengeluaran</span><b>${rp(keluar)}</b></div></div>
  <h3>Riwayat transaksi</h3><div class="bar2"><button class="ghost" data-a="csv">Ekspor CSV</button>${ROLE.uang(me) ? '<button class="btn" data-a="xnew">Catat transaksi</button>' : ''}</div>
  <div class="tw"><table><thead><tr><th>Tanggal</th><th>Keterangan</th><th>Kategori</th><th class="r">Jumlah</th><th></th></tr></thead><tbody>
  ${TX.map(x => `<tr><td>${tgl(x.created_at)}</td><td>${esc(x.keterangan)}${x.reverses ? ' <span class="pill">Koreksi</span>' : ''}</td><td>${esc(x.kategori)}</td>
  <td class="r ${x.jenis === 'Pemasukan' ? 'in' : 'out'}">${x.jenis === 'Pemasukan' ? '+' : '-'}${rp(x.jumlah)}</td>
  <td>${ROLE.uang(me) && !x.reverses && !done.has(x.id) ? `<button class="ghost" data-a="rev" data-id="${x.id}">Koreksi</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Belum ada transaksi.</td></tr>'}</tbody></table></div>`;
}

async function administrasi() {
  const t = (await sb.from('letters').select('*').order('tanggal', { ascending: false })).data || [];
  return `${ROLE.surat(me) ? '<div class="bar2"><span></span><button class="btn" data-a="snew">Catat surat</button></div>' : ''}
  <div class="tw"><table><thead><tr><th>Tanggal</th><th>Nomor</th><th>Perihal</th><th>PIC</th><th>Status</th><th>Berkas</th></tr></thead><tbody>
  ${t.map(x => `<tr><td>${tgl(x.tanggal)}</td><td>${esc(x.nomor)}</td><td>${esc(x.deskripsi)}</td><td>${esc(nm(x.pic))}</td>
  <td>${ROLE.surat(me) ? `<select data-c="lst" data-id="${x.id}">${opts(['Not Yet', 'Pengajuan TTD', 'Done'], x.status)}</select>` : `<span class="pill">${x.status}</span>`}</td>
  <td>${x.file_path ? `<button class="ghost" data-a="sf" data-p="${esc(x.file_path)}">Buka PDF</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Belum ada surat tercatat.</td></tr>'}</tbody></table></div>`;
}

const V = { dashboard, struktur, program, tugas, keuangan, administrasi };
async function route() {
  if (!me) return;
  let k = location.hash.slice(1);
  const m = MENU.find(x => x[0] === k && (!x[3] || x[3](me)));
  if (!m) { if (k !== 'dashboard') location.hash = 'dashboard'; else k = 'dashboard' }
  k = m ? k : 'dashboard';
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.r === k));
  $('#ttl').textContent = MENU.find(x => x[0] === k)[1];
  $('#view').innerHTML = '<p class="mute">Memuat…</p>';
  $('#view').innerHTML = await V[k]();
}
window.onhashchange = route;

/* ---------- Notifikasi ---------- */
async function notif() {
  const n = (await sb.from('notifications').select('*').eq('member_id', me.id).order('created_at', { ascending: false }).limit(15)).data || [];
  const u = n.filter(x => !x.dibaca).length;
  $('#bc').hidden = !u; $('#bc').textContent = u;
  $('#bl').innerHTML = `<div class="row"><b>Notifikasi</b><button class="ghost" data-a="readall">Tandai semua dibaca</button></div>` +
    (n.map(x => `<a href="#${x.rute || 'dashboard'}" data-a="read" data-id="${x.id}" class="${x.dibaca ? '' : 'new'}">${esc(x.pesan)}<small>${tgl(x.created_at)}</small></a>`).join('') || '<p class="empty">Belum ada notifikasi.</p>');
}

/* ---------- Aksi ---------- */
const sel = (a, blank) => (blank ? [['', 'Tidak ada']] : []).concat(a.map(m => [m.id, m.nama]));
const A = {
  out: async () => { await sb.auth.signOut(); loginView() },
  bell: () => { const b = $('#bl'); b.hidden = !b.hidden },
  read: async d => { ok(await sb.from('notifications').update({ dibaca: true }).eq('id', d.id)); notif() },
  readall: async () => { ok(await sb.from('notifications').update({ dibaca: true }).eq('member_id', me.id).eq('dibaca', false)); notif() },
  pnew: () => dlg('Buat program kerja', [{ n: 'nama', l: 'Nama program', r: 1 }, { n: 'deskripsi', l: 'Deskripsi', t: 'textarea' },
    { n: 'mulai', l: 'Mulai', t: 'date', r: 1 }, { n: 'selesai', l: 'Selesai', t: 'date', r: 1 }, { n: 'ketua_pelaksana', l: 'Ketua Pelaksana', t: 'select', o: sel(mem, 1) }],
    async v => { v.ketua_pelaksana ||= null; ok(await sb.from('programs').insert({ ...v, status: 'Rencana', created_by: me.id }), 'Program dibuat'); route() }),
  pdel: async d => { if (confirm('Hapus program ini secara permanen?')) { ok(await sb.from('programs').delete().eq('id', d.id), 'Program dihapus'); route() } },
  tnew: async () => {
    const prog = (await sb.from('programs').select('id,nama').neq('status', 'Batal')).data || [];
    const bph = J(me, 'Ketua', 'Wakil Ketua', 'Sekretaris', 'Wakil Sekretaris', 'Bendahara', 'Wakil Bendahara');
    const pool = bph ? mem : me.jabatan === 'Koordinator' ? mem.filter(m => m.id === me.id || m.sekbid === me.sekbid) : mem.filter(m => m.id === me.id);
    dlg('Buat tugas', [{ n: 'judul', l: 'Judul tugas', r: 1 }, { n: 'deskripsi', l: 'Deskripsi', t: 'textarea' }, { n: 'assignee', l: 'Penerima', t: 'select', o: sel(pool) },
      { n: 'program_id', l: 'Program', t: 'select', o: [['', 'Tanpa program']].concat(prog.map(p => [p.id, p.nama])) }, { n: 'tenggat', l: 'Tenggat', t: 'date', r: 1 },
      { n: 'butuh_bukti', l: 'Wajib bukti link?', t: 'select', o: [['false', 'Tidak'], ['true', 'Ya']] }],
      async v => { v.program_id ||= null; v.butuh_bukti = v.butuh_bukti === 'true'; ok(await sb.from('tasks').insert({ ...v, creator: me.id }), 'Tugas dibuat'); route() });
  },
  xnew: () => dlg('Catat transaksi', [{ n: 'jenis', l: 'Jenis', t: 'select', o: [['Pemasukan', 'Pemasukan'], ['Pengeluaran', 'Pengeluaran']] },
    { n: 'jumlah', l: 'Jumlah (Rp)', t: 'number', r: 1 }, { n: 'kategori', l: 'Kategori', r: 1 }, { n: 'keterangan', l: 'Keterangan', r: 1 }],
    async v => { ok(await sb.from('transactions').insert({ ...v, created_by: me.id }), 'Transaksi dicatat'); route() }),
  rev: async d => {
    const x = TX.find(t => t.id === d.id);
    if (confirm('Buat transaksi pembalik untuk transaksi ini?')) { ok(await sb.from('transactions').insert({ jenis: x.jenis === 'Pemasukan' ? 'Pengeluaran' : 'Pemasukan', jumlah: x.jumlah, kategori: x.kategori, keterangan: 'Koreksi: ' + x.keterangan, reverses: x.id, program_id: x.program_id, created_by: me.id }), 'Koreksi dicatat'); route() }
  },
  csv: () => {
    const c = ['Tanggal,Jenis,Kategori,Keterangan,Jumlah', ...TX.map(x => [x.created_at.slice(0, 10), x.jenis, x.kategori, x.keterangan, x.jumlah].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([c], { type: 'text/csv' })); a.download = 'laporan-keuangan.csv'; a.click();
  },
  snew: () => dlg('Catat surat', [{ n: 'tanggal', l: 'Tanggal', t: 'date', r: 1 }, { n: 'nomor', l: 'Nomor surat', r: 1 }, { n: 'deskripsi', l: 'Perihal', r: 1 }, { n: 'pic', l: 'PIC', t: 'select', o: sel(mem) }],
    async v => { ok(await sb.from('letters').insert(v), 'Surat dicatat'); route() }),
  sf: async d => { const { data, error } = await sb.storage.from('dokumen').createSignedUrl(d.p, 300); error ? toast(error.message, 1) : window.open(data.signedUrl, '_blank') }
};

const C = {
  psearch: el => { pq = el.value; route() },
  pst: async el => { ok(await sb.from('programs').update({ status: el.value }).eq('id', el.dataset.id), 'Status program diperbarui'); route() },
  tst: async el => {
    const u = { status: el.value };
    if (el.dataset.b === 'true' && ['Review', 'Completed'].includes(el.value)) {
      const url = prompt('Tempel link bukti pengerjaan (wajib untuk tugas ini)');
      if (!url) return route(); u.bukti_url = url;
    }
    ok(await sb.from('tasks').update(u).eq('id', el.dataset.id), 'Status tugas diperbarui'); route();
  },
  lst: el => {
    if (el.value !== 'Done') return sb.from('letters').update({ status: el.value }).eq('id', el.dataset.id).then(r => { ok(r, 'Status surat diperbarui'); route() });
    route();
    dlg('Unggah surat bertanda tangan', [{ n: 'file', l: 'File PDF (maks. 25 MB)', t: 'file', r: 1, a: 'application/pdf' }], async v => {
      const f = v.file;
      if (f.type !== 'application/pdf' || f.size > 25 * 1048576) return toast('File harus PDF dan maksimal 25 MB.', 1);
      const path = `surat/${el.dataset.id}-${Date.now()}.pdf`;
      if (!ok(await sb.storage.from('dokumen').upload(path, f))) return;
      ok(await sb.from('letters').update({ status: 'Done', file_path: path }).eq('id', el.dataset.id), 'Surat selesai'); route();
    });
  }
};

document.addEventListener('click', e => { const a = e.target.closest('[data-a]'); if (a) A[a.dataset.a]?.(a.dataset, a); else if (!e.target.closest('.bell')) { const b = $('#bl'); if (b) b.hidden = true } });
document.addEventListener('change', e => { const c = e.target.closest('[data-c]'); if (c) C[c.dataset.c]?.(c) });

sb.auth.getSession().then(({ data: { session } }) => session ? enter(session.user) : loginView());
