-- ORBIT: jalankan sekali di Supabase > SQL Editor.
-- Setelah itu: buat akun di Authentication > Users, lalu daftarkan anggota (contoh di bagian paling bawah).

create table members(id uuid primary key default gen_random_uuid(), auth_id uuid unique, nama text not null, email text unique,
  jabatan text not null default 'Staff', sekbid int check (sekbid between 1 and 10), kelas text, aktif bool default true);
create table programs(id uuid primary key default gen_random_uuid(), nama text not null, deskripsi text, mulai date, selesai date,
  status text default 'Rencana', ketua_pelaksana uuid references members, created_by uuid references members);
create table committee(program_id uuid references programs on delete cascade, member_id uuid references members, peran text, primary key(program_id, member_id));
create table tasks(id uuid primary key default gen_random_uuid(), judul text not null, deskripsi text, assignee uuid references members, creator uuid references members,
  program_id uuid references programs on delete cascade, tenggat date, status text default 'To do' check (status in ('To do','In progress','Review','Completed')),
  butuh_bukti bool default false, bukti_url text, selesai_at timestamptz);
create table transactions(id uuid primary key default gen_random_uuid(), program_id uuid references programs, jenis text check (jenis in ('Pemasukan','Pengeluaran')),
  jumlah numeric not null check (jumlah > 0), kategori text, keterangan text, reverses uuid references transactions, created_by uuid references members, created_at timestamptz default now());
create table letters(id uuid primary key default gen_random_uuid(), tanggal date, nomor text, deskripsi text, pic uuid references members, program_id uuid references programs,
  status text default 'Not Yet' check (status in ('Not Yet','Pengajuan TTD','Done')), file_path text);
create table notifications(id uuid primary key default gen_random_uuid(), member_id uuid references members, pesan text, rute text, dibaca bool default false, created_at timestamptz default now());
create table audit_log(id bigserial primary key, pelaku uuid, aksi text, objek text, at timestamptz default now());

-- Identitas pengguna yang sedang login
create function my_id() returns uuid language sql stable security definer set search_path = public as $$ select id from members where auth_id = auth.uid() or email = auth.jwt()->>'email' limit 1 $$;
create function my_jab() returns text language sql stable security definer set search_path = public as $$ select jabatan from members where auth_id = auth.uid() or email = auth.jwt()->>'email' limit 1 $$;
create function my_sekbid() returns int language sql stable security definer set search_path = public as $$ select sekbid from members where auth_id = auth.uid() or email = auth.jwt()->>'email' limit 1 $$;

-- RLS: pengendali akses akhir (menu di frontend hanya membantu tampilan)
do $$ declare t text; begin
  foreach t in array array['members','programs','committee','tasks','transactions','letters','notifications','audit_log'] loop
    execute format('alter table %I enable row level security', t); end loop; end $$;

create policy mem_r on members for select to authenticated using (true);
create policy mem_link on members for update to authenticated using (email = auth.jwt()->>'email') with check (email = auth.jwt()->>'email');
create policy prog_r on programs for select to authenticated using (true);
create policy prog_w on programs for all to authenticated using (my_jab() in ('Ketua','Wakil Ketua','Koordinator')) with check (my_jab() in ('Ketua','Wakil Ketua','Koordinator'));
create policy com_r on committee for select to authenticated using (true);
create policy com_w on committee for all to authenticated using (my_jab() in ('Ketua','Wakil Ketua')) with check (my_jab() in ('Ketua','Wakil Ketua'));
create policy task_r on tasks for select to authenticated using (assignee = my_id() or creator = my_id() or my_jab() in ('Ketua','Wakil Ketua'));
create policy task_i on tasks for insert to authenticated with check (creator = my_id() and (assignee = my_id()
  or my_jab() in ('Ketua','Wakil Ketua','Sekretaris','Wakil Sekretaris','Bendahara','Wakil Bendahara')
  or (my_jab() = 'Koordinator' and assignee in (select id from members where sekbid = my_sekbid()))));
create policy task_u on tasks for update to authenticated using (assignee = my_id() or creator = my_id());
create policy trx_r on transactions for select to authenticated using (my_jab() in ('Pembina','Ketua','Wakil Ketua','Bendahara','Wakil Bendahara'));
create policy trx_i on transactions for insert to authenticated with check (my_jab() in ('Bendahara','Wakil Bendahara') and created_by = my_id());
-- transaksi sengaja tanpa policy update/delete: buku kas append-only, koreksi lewat transaksi pembalik
create policy let_r on letters for select to authenticated using (my_jab() in ('Pembina','Ketua','Wakil Ketua','Sekretaris','Wakil Sekretaris'));
create policy let_w on letters for all to authenticated using (my_jab() in ('Sekretaris','Wakil Sekretaris')) with check (my_jab() in ('Sekretaris','Wakil Sekretaris'));
create policy notif_r on notifications for select to authenticated using (member_id = my_id());
create policy notif_u on notifications for update to authenticated using (member_id = my_id());

-- Aturan bisnis di database
create function chk_task() returns trigger language plpgsql as $$ begin
  if new.status in ('Review','Completed') and new.butuh_bukti and coalesce(new.bukti_url,'') = '' then
    raise exception 'Tugas ini wajib bukti sebelum masuk Review atau Completed'; end if;
  if new.status = 'Completed' then new.selesai_at = now(); end if; return new; end $$;
create trigger t_chk before insert or update on tasks for each row execute function chk_task();

create function task_notif() returns trigger language plpgsql security definer set search_path = public as $$ begin
  if tg_op = 'INSERT' then insert into notifications(member_id, pesan, rute) values (new.assignee, 'Tugas baru: ' || new.judul, 'tugas');
  elsif new.status = 'Review' and old.status <> 'Review' then insert into notifications(member_id, pesan, rute) values (new.creator, 'Tugas masuk Review: ' || new.judul, 'tugas'); end if;
  return new; end $$;
create trigger t_notif after insert or update on tasks for each row execute function task_notif();

create function chk_letter() returns trigger language plpgsql as $$ begin
  if new.status = 'Done' and coalesce(new.file_path,'') = '' then raise exception 'Status Done wajib unggah PDF surat bertanda tangan'; end if; return new; end $$;
create trigger t_letter before insert or update on letters for each row execute function chk_letter();

create function kp_set() returns trigger language plpgsql security definer set search_path = public as $$ begin
  if new.ketua_pelaksana is not null and (tg_op = 'INSERT' or old.ketua_pelaksana is distinct from new.ketua_pelaksana) then
    insert into committee values (new.id, new.ketua_pelaksana, 'Ketua Pelaksana') on conflict do nothing;
    insert into tasks(judul, assignee, creator, program_id, tenggat) values ('Lengkapi susunan panitia: ' || new.nama, new.ketua_pelaksana, coalesce(new.created_by, new.ketua_pelaksana), new.id, coalesce(new.mulai, current_date)); end if;
  return new; end $$;
create trigger t_kp after insert or update of ketua_pelaksana on programs for each row execute function kp_set();

-- Penyimpanan privat untuk PDF surat (akses lewat signed URL)
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('dokumen','dokumen',false,26214400,array['application/pdf']) on conflict do nothing;
create policy dok_rw on storage.objects for all to authenticated using (bucket_id = 'dokumen') with check (bucket_id = 'dokumen');

-- Pengingat tenggat 08.00 WIB (aktifkan dulu ekstensi pg_cron di Database > Extensions, lalu hilangkan tanda komentar)
-- select cron.schedule('pengingat-tenggat','0 1 * * *', $$ insert into notifications(member_id,pesan,rute)
--   select assignee, case when tenggat > current_date then 'H-1: ' when tenggat = current_date then 'Hari ini: ' else 'Terlambat: ' end || judul, 'tugas'
--   from tasks where status <> 'Completed' and tenggat <= current_date + 1 $$);

-- Contoh mendaftarkan anggota (email harus sama dengan akun di Authentication):
-- insert into members(nama, email, jabatan) values ('Nama Ketua', 'ketua@contoh.com', 'Ketua');
