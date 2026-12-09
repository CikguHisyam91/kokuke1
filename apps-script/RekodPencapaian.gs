// ============================================================
// KOKOSMART PRO — RekodPencapaian.gs (PROJEK APPS SCRIPT BERASINGAN, untuk semua guru)
// Halaman rekod.html → guru hantar laporan pencapaian murid → terus masuk sheet
// "DATA MASTER - PENCAPAIAN" (sama seperti KokoSmart) + gambar ke Drive. Guru boleh edit rekod
// yang dihantar dari peranti yang sama (kunci edit rahsia).
//
// PEMASANGAN (sekali sahaja):
//  1. script.google.com → New project → namakan "KokoSmart Rekod Pencapaian"
//  2. Padam semua isi Code.gs dalam projek baharu itu, tampal fail ini.
//  3. Project Settings (⚙) → Script Properties → tambah:
//       DATA_ID = ID Google Sheet DATA MASTER KokoSmart (kod panjang dalam pautan .../d/<ID>/edit)
//  4. Deploy → New deployment → Web app → Execute as: Me · Who has access: Anyone → Deploy → salin URL /exec
//  5. Beri URL itu kepada Claude (atau tampal dalam config.js: REKOD_API).
// Tiada kata laluan sistem dalam fail ini.
// ============================================================

var RP_HEADER = ['TARIKH', 'NAMA MURID', 'KATEGORI', 'PERINGKAT', 'PERTANDINGAN', 'PENCAPAIAN', 'MATA', 'LINK GAMBAR', 'NAMA GURU', 'JENIS AKTIVITI'];
var RP_JEJAK = ['ID', 'KUNCI', 'DIKEMASKINI', 'TARIKH', 'PERTANDINGAN', 'PENCAPAIAN', 'NAMA GURU', 'BIL MURID'];
var RP_FOLDER = 'KOKOSMART_PENCAPAIAN_BERGAMBAR';

function _rDB() {
  var id = PropertiesService.getScriptProperties().getProperty('DATA_ID');
  if (!id) throw new Error('DATA_ID belum ditetapkan');
  return SpreadsheetApp.openById(id);
}
function _rS(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
function _rJ(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function _rTz(ss) { return ss.getSpreadsheetTimeZone() || 'Asia/Kuala_Lumpur'; }
function _rTgl(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'dd/MM/yyyy');
  var s = _rS(v), m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[3] + '/' + m[2] + '/' + m[1];
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? ('0' + m[1]).slice(-2) + '/' + ('0' + m[2]).slice(-2) + '/' + m[3] : s;
}
function _rHash(s) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
function _rSheet(ss, nama, header) { var sh = ss.getSheetByName(nama); if (!sh) { sh = ss.insertSheet(nama); sh.appendRow(header); } return sh; }
function _rPencapaian(ss) { return ss.getSheetByName('DATA MASTER - PENCAPAIAN') || _rSheet(ss, 'DATA MASTER - PENCAPAIAN', RP_HEADER); }

var RP_MATA_PKT = { 'SEKOLAH': 10, 'ZON': 20, 'DAERAH': 30, 'NEGERI': 40, 'KEBANGSAAN': 50, 'ANTARABANGSA': 60 };
var RP_MATA_CAPAI = { 'JOHAN': 10, 'NAIB JOHAN': 8, 'KETIGA': 6, 'TEMPAT KEEMPAT': 5, 'TEMPAT KELIMA': 4, 'PESERTA': 2,
  'LANS KOPERAL': 5, 'KOPERAL': 8, 'SARJAN': 11, 'SARJAN TAMBAHAN': 14, 'KERIS GANGSA': 6, 'KERIS PERAK': 9, 'KERIS EMAS': 12, 'RAMBU BIRU': 15 };
function _rMata(pkt, capai) { return (RP_MATA_PKT[_rS(pkt).toUpperCase()] || 0) + (RP_MATA_CAPAI[_rS(capai).toUpperCase()] || 0); }

// ---------- GET: senarai murid untuk cadangan nama ----------
function doGet(e) {
  try {
    var ss = _rDB(), sh = ss.getSheetByName('DATA MASTER - MASTER') || ss.getSheetByName('MASTER'), out = [];
    if (sh && sh.getLastRow() > 1) {
      var d = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), h = d[0].map(function (x) { return _rS(x).toUpperCase(); });
      var cn = h.indexOf('NAMA MURID') >= 0 ? h.indexOf('NAMA MURID') : 3, ct = h.indexOf('TAHUN') >= 0 ? h.indexOf('TAHUN') : 1, ck = h.indexOf('KELAS') >= 0 ? h.indexOf('KELAS') : 2;
      var ix = function (nm, def) { for (var q = 0; q < h.length; q++) if (h[q].indexOf(nm) >= 0) return q; return def; }, cu = ix('UNIFORM', 5), cl = ix('KELAB', 6), cs = ix('SUKAN', 7);
      for (var i = 1; i < d.length; i++) { var n = _rS(d[i][cn]); if (n) out.push([n, _rS(d[i][ct]), _rS(d[i][ck]), _rS(d[i][cu]).toUpperCase(), _rS(d[i][cl]).toUpperCase(), _rS(d[i][cs]).toUpperCase()]); }
    }
    var gs = ss.getSheetByName('DATA MASTER - GURU'), guru = [];
    if (gs && gs.getLastRow() > 1) gs.getRange(2, 1, gs.getLastRow() - 1, 1).getValues().forEach(function (r) { var n = _rS(r[0]).toUpperCase(); if (n && guru.indexOf(n) < 0) guru.push(n); });
    return _rJ({ success: true, sekolah: 'SK KING EDWARD VII (1) TAIPING', murid: out, guru: guru.sort() });
  } catch (x) { return _rJ({ success: false, error: 'Sistem belum sedia: ' + x.message }); }
}

// ---------- POST: hantar · senarai · edit ----------
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var req = JSON.parse(e.postData.contents || '{}'), ss = _rDB(), tz = _rTz(ss);
    if (req.tindakan === 'senarai') return _rJ(_rSenarai(ss, tz, req.rekod || []));
    if (req.tindakan === 'arkib') return _rJ(_rArkib(ss, tz));
    if (req.tindakan === 'hadirStatus') return _rJ(_hStatus(ss, tz, req));
    if (req.tindakan === 'hadirSesi') return _rJ(_hSesi(ss, tz, req));
    var cache = CacheService.getScriptCache(), n = +(cache.get('rp_jam') || 0);
    if (n >= 60) return _rJ({ success: false, error: 'Terlalu banyak penghantaran dalam masa sejam. Cuba lagi sebentar.' });
    if (!lock.tryLock(30000)) return _rJ({ success: false, error: 'Sistem sibuk. Cuba lagi sebentar.' });
    var r = req.tindakan === 'hadirHantar' ? _hHantar(ss, tz, req) : req.tindakan === 'edit' ? _rEdit(ss, tz, req) : _rHantar(ss, tz, req);
    if (r.success) cache.put('rp_jam', String(n + 1), 3600);
    return _rJ(r);
  } catch (x) { return _rJ({ success: false, error: String(x.message || x) }); }
  finally { try { lock.releaseLock(); } catch (z) {} }
}

function _rSemak(d, murid) {
  d = d || {};
  var o = { tarikh: _rS(d.tarikh), kategori: _rS(d.kategori), peringkat: _rS(d.peringkat), pertandingan: _rS(d.pertandingan).toUpperCase(),
    pencapaian: _rS(d.pencapaian), guru: _rS(d.guru).toUpperCase(), jenis: _rS(d.jenis).toUpperCase() };
  if (!o.tarikh || !o.kategori || !o.peringkat || !o.pertandingan || !o.pencapaian || !o.guru) throw new Error('Sila lengkapkan semua medan wajib.');
  var m = [], s = {};
  (murid || []).forEach(function (x) { var k = _rS(x).toUpperCase(); if (k && !s[k]) { s[k] = 1; m.push(k); } });
  if (!m.length) throw new Error('Sila pilih sekurang-kurangnya seorang murid.');
  if (m.length > 200) throw new Error('Terlalu ramai murid dalam satu rekod.');
  return { d: o, m: m };
}
function _rGambar(senarai, awalan) {
  var urls = [], ada = (senarai || []).filter(function (g) { return /^data:image\/(jpeg|png|webp);base64,/.test(String(g)) && String(g).length < 6000000; }).slice(0, 4);
  if (!ada.length) return urls;
  var it = DriveApp.getFoldersByName(RP_FOLDER), folder = it.hasNext() ? it.next() : DriveApp.createFolder(RP_FOLDER);
  ada.forEach(function (g, i) {
    var m = String(g).match(/^data:(image\/\w+);base64,(.*)$/), ext = m[1].indexOf('png') >= 0 ? '.png' : '.jpg';
    var f = folder.createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], awalan + new Date().getTime() + '_' + i + ext));
    try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); }
    catch (a) { try { f.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (b) {} }
    urls.push(f.getUrl());
  });
  return urls;
}
function _rTulis(ss, tz, o, murid, link) {
  var sh = _rPencapaian(ss), tg = _rTgl(o.tarikh, tz), mata = _rMata(o.peringkat, o.pencapaian);
  var rows = murid.map(function (n) { return [tg, n, o.kategori, o.peringkat, o.pertandingan, o.pencapaian, mata, link, o.guru, o.jenis]; });
  var mula = sh.getLastRow() + 1;
  sh.getRange(mula, 1, rows.length, 1).setNumberFormat('@');
  sh.getRange(mula, 1, rows.length, RP_HEADER.length).setValues(rows);
  return { tarikh: tg, mata: mata };
}
function _rHantar(ss, tz, req) {
  var v = _rSemak(req.data, req.murid), urls = _rGambar(req.gambar, 'BUKTI_');
  var t = _rTulis(ss, tz, v.d, v.m, urls.join(' | '));
  var id = 'RP' + new Date().getTime().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase();
  var kunci = Utilities.getUuid();
  _rSheet(ss, 'KOKO - REKOD GURU', RP_JEJAK).appendRow([id, _rHash(kunci), new Date(), "'" + t.tarikh, v.d.pertandingan, v.d.pencapaian, v.d.guru, v.m.length]);
  return { success: true, id: id, kunci: kunci, tarikh: t.tarikh, mata: t.mata, urls: urls };
}
function _rCariJejak(ss, id, kunci) {
  var sh = ss.getSheetByName('KOKO - REKOD GURU'); if (!sh) return null;
  var d = sh.getDataRange().getValues();
  for (var i = 1; i < d.length; i++) if (String(d[i][0]) === String(id)) return String(d[i][1]) === _rHash(kunci) ? { sh: sh, baris: i + 1, r: d[i] } : null;
  return null;
}
function _rSama(r, tz, tarikh, pertandingan, pencapaian) {
  return _rTgl(r[0], tz) === _rTgl(tarikh, tz) && _rS(r[4]).toUpperCase() === _rS(pertandingan).toUpperCase() && _rS(r[5]).toUpperCase() === _rS(pencapaian).toUpperCase();
}
function _rSenarai(ss, tz, rekod) {
  var sh = ss.getSheetByName('DATA MASTER - PENCAPAIAN'), d = sh ? sh.getDataRange().getValues() : [], out = [];
  (rekod || []).slice(0, 100).forEach(function (q) {
    var j = _rCariJejak(ss, q.id, q.kunci); if (!j) return;
    var o = { id: q.id, tarikh: _rTgl(j.r[3], tz), pertandingan: _rS(j.r[4]), pencapaian: _rS(j.r[5]), guru: _rS(j.r[6]), murid: [], kategori: '', peringkat: '', jenis: '', mata: 0, link: '' };
    for (var i = 1; i < d.length; i++) if (_rSama(d[i], tz, o.tarikh, o.pertandingan, o.pencapaian)) {
      o.murid.push(_rS(d[i][1])); o.kategori = _rS(d[i][2]); o.peringkat = _rS(d[i][3]); o.mata = d[i][6]; o.link = o.link || _rS(d[i][7]); o.jenis = _rS(d[i][9]);
    }
    out.push(o);
  });
  return { success: true, rekod: out };
}
function _rEdit(ss, tz, req) {
  var j = _rCariJejak(ss, req.id, req.kunci);
  if (!j) return { success: false, error: 'Rekod tidak dijumpai atau anda tidak dibenarkan mengedit rekod ini.' };
  var v = _rSemak(req.data, req.murid);
  var sh = _rPencapaian(ss), d = sh.getDataRange().getValues(), simpan = [d[0]], lama = '';
  for (var i = 1; i < d.length; i++) {
    if (_rSama(d[i], tz, j.r[3], j.r[4], j.r[5])) { lama = lama || _rS(d[i][7]); continue; }
    simpan.push(d[i]);
  }
  var kekal = (req.gambarKekal || []).filter(function (u) { return lama.indexOf(u) >= 0; });
  var baru = _rGambar(req.gambarBaru, 'BUKTI_'), link = kekal.concat(baru).slice(0, 4).join(' | ');
  // tulis semula sheet tanpa baris lama (tarikh kekal teks), kemudian tambah baris baharu
  var lebar = d[0].length;
  simpan = simpan.map(function (r) { r = r.slice(0, lebar); while (r.length < lebar) r.push(''); return r; });
  for (var k = 1; k < simpan.length; k++) simpan[k][0] = _rTgl(simpan[k][0], tz);
  sh.clearContents();
  sh.getRange(1, 1, simpan.length, 1).setNumberFormat('@');
  sh.getRange(1, 1, simpan.length, lebar).setValues(simpan);
  var t = _rTulis(ss, tz, v.d, v.m, link);
  j.sh.getRange(j.baris, 3, 1, 6).setValues([[new Date(), "'" + t.tarikh, v.d.pertandingan, v.d.pencapaian, v.d.guru, v.m.length]]);
  return { success: true, id: req.id, tarikh: t.tarikh, mata: t.mata, urls: link ? link.split(' | ') : [] };
}

// ---------- ARKIB: semua rekod pencapaian (dikumpul ikut tarikh + pertandingan + pencapaian) ----------
function _rArkib(ss, tz) {
  var sh = ss.getSheetByName('DATA MASTER - PENCAPAIAN'), d = sh ? sh.getDataRange().getValues() : [], g = {}, susun = [];
  for (var i = 1; i < d.length; i++) {
    var n = _rS(d[i][1]); if (!n) continue;
    var tg = _rTgl(d[i][0], tz), k = tg + '|' + _rS(d[i][4]).toUpperCase() + '|' + _rS(d[i][5]).toUpperCase();
    if (!g[k]) { g[k] = { tarikh: tg, kategori: _rS(d[i][2]), peringkat: _rS(d[i][3]), pertandingan: _rS(d[i][4]), pencapaian: _rS(d[i][5]), mata: d[i][6], link: _rS(d[i][7]), guru: _rS(d[i][8]), jenis: _rS(d[i][9]), murid: [], id: '' }; susun.push(k); }
    g[k].murid.push(n); if (!g[k].link) g[k].link = _rS(d[i][7]);
  }
  var j = ss.getSheetByName('KOKO - REKOD GURU');
  if (j) j.getDataRange().getValues().slice(1).forEach(function (r) { var k = _rTgl(r[3], tz) + '|' + _rS(r[4]).toUpperCase() + '|' + _rS(r[5]).toUpperCase(); if (g[k]) g[k].id = String(r[0]); });
  var ms = function (t) { var m = String(t).match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? m[3] + m[2] + m[1] : '0'; };
  var out = susun.map(function (k) { return g[k]; }).sort(function (a, b) { return ms(b.tarikh) < ms(a.tarikh) ? -1 : ms(b.tarikh) > ms(a.tarikh) ? 1 : 0; });
  return { success: true, rekod: out.slice(0, 1500) };
}

// ===================== KEHADIRAN PERJUMPAAN (hadir.html) =====================
// Format sama seperti KokoSmart: DATA MASTER - KEHADIRAN
// TARIKH, KATEGORI(uniform/kelab/sukan), NAMA UNIT, PERJUMPAAN KE, NAMA MURID, STATUS(Hadir/Tidak Hadir), TAHUN ALIRAN, LINK GAMBAR, KETERANGAN AKTIVITI, NAMA GURU
// Unit beruniform dipecah ikut tahun (tahun = '4'); kelab & sukan satu kumpulan (tahun = '' → semua tahun).
var HD_HEADER = ['TARIKH', 'KATEGORI', 'NAMA UNIT', 'PERJUMPAAN KE', 'NAMA MURID', 'STATUS', 'TAHUN ALIRAN', 'LINK GAMBAR', 'KETERANGAN AKTIVITI', 'NAMA GURU'];
function _hSheet(ss) { return ss.getSheetByName('DATA MASTER - KEHADIRAN') || _rSheet(ss, 'DATA MASTER - KEHADIRAN', HD_HEADER); }
function _hSama(r, kat, unit, tahun) {
  return _rS(r[1]).toLowerCase() === _rS(kat).toLowerCase() && _rS(r[2]).toUpperCase() === _rS(unit).toUpperCase() && (!tahun || _rS(r[6]) === _rS(tahun));
}
function _hThn(tg) { var m = String(tg).match(/(\d{4})$/); return m ? m[1] : ''; }
function _hStatus(ss, tz, q) {
  var d = _hSheet(ss).getDataRange().getValues(), y = String(new Date().getFullYear()), siri = {};
  for (var i = 1; i < d.length; i++) {
    if (!_hSama(d[i], q.kategori, q.unit, q.tahun)) continue;
    var tg = _rTgl(d[i][0], tz); if (_hThn(tg) !== y) continue;
    var n = _rS(d[i][3]); if (!siri[n]) siri[n] = { tarikh: tg, hadir: 0, jumlah: 0 };
    siri[n].jumlah++; if (/^hadir$/i.test(_rS(d[i][5]))) siri[n].hadir++;
  }
  var modul = {}, ms = ss.getSheetByName('KOKO - MODUL UNIT');
  if (ms && ms.getLastRow() > 1) {
    var md = ms.getDataRange().getValues(), h = md[0].map(function (x) { return _rS(x).toUpperCase(); }), iu = h.indexOf('UNIT'), ip = h.indexOf('PERJUMPAAN KE-'), ia = h.indexOf('AKTIVITI');
    for (var k = 1; k < md.length; k++) if (_rS(md[k][iu]).toUpperCase() === _rS(q.unit).toUpperCase()) modul[_rS(md[k][ip])] = _rS(md[k][ia]);
  }
  return { success: true, siri: siri, modul: modul };
}
function _hSesi(ss, tz, q) {
  var d = _hSheet(ss).getDataRange().getValues(), y = String(new Date().getFullYear()), o = { success: true, status: {}, tarikh: '', ket: '', guru: '', link: '' };
  for (var i = 1; i < d.length; i++) {
    if (!_hSama(d[i], q.kategori, q.unit, q.tahun) || _rS(d[i][3]) !== _rS(q.siri)) continue;
    var tg = _rTgl(d[i][0], tz); if (_hThn(tg) !== y) continue;
    o.tarikh = tg; o.status[_rS(d[i][4]).toUpperCase()] = _rS(d[i][5]); o.link = o.link || _rS(d[i][7]); o.ket = o.ket || _rS(d[i][8]); o.guru = o.guru || _rS(d[i][9]);
  }
  return o;
}
function _hHantar(ss, tz, req) {
  var q = req.data || {}, kat = _rS(q.kategori).toLowerCase(), unit = _rS(q.unit).toUpperCase(), siri = _rS(q.siri), tg = _rTgl(q.tarikh, tz);
  if (['uniform', 'kelab', 'sukan'].indexOf(kat) < 0 || !unit || !siri || !tg) throw new Error('Maklumat unit, perjumpaan dan tarikh tidak lengkap.');
  if (!_rS(q.ket) || !_rS(q.guru)) throw new Error('Sila isi keterangan aktiviti dan nama guru.');
  var murid = (req.murid || []).filter(function (m) { return _rS(m.nama); });
  if (!murid.length) throw new Error('Tiada murid dalam senarai.');
  var sh = _hSheet(ss), d = sh.getDataRange().getValues(), y = _hThn(tg), simpan = [d[0]], lama = '';
  for (var i = 1; i < d.length; i++) {
    if (_hSama(d[i], kat, unit, q.tahun) && _rS(d[i][3]) === siri && _hThn(_rTgl(d[i][0], tz)) === y) { lama = lama || _rS(d[i][7]); continue; }
    simpan.push(d[i]);
  }
  var kekal = (req.gambarKekal || []).filter(function (u) { return lama.indexOf(u) >= 0; });
  var baru = _rGambar(req.gambar, 'IMG_'), link = kekal.concat(baru).slice(0, 4).join(' | ');
  var rows = murid.map(function (m) { return [tg, kat, unit, siri, _rS(m.nama).toUpperCase(), /^hadir$/i.test(m.status) ? 'Hadir' : 'Tidak Hadir', _rS(q.tahun) || _rS(m.tahun), link, _rS(q.ket), _rS(q.guru).toUpperCase()]; });
  var lebar = Math.max(d[0].length, HD_HEADER.length);
  var semua = simpan.concat(rows).map(function (r) { r = r.slice(0, lebar); while (r.length < lebar) r.push(''); return r; });
  for (var k = 1; k < semua.length; k++) semua[k][0] = _rTgl(semua[k][0], tz);
  if (simpan.length === d.length) {
    var mula = sh.getLastRow() + 1; // tiada rekod lama: tambah di hujung sahaja
    sh.getRange(mula, 1, rows.length, 1).setNumberFormat('@');
    sh.getRange(mula, 1, rows.length, lebar).setValues(semua.slice(simpan.length));
  } else {
    sh.clearContents();
    sh.getRange(1, 1, semua.length, 1).setNumberFormat('@');
    sh.getRange(1, 1, semua.length, lebar).setValues(semua);
  }
  var h = rows.filter(function (r) { return r[5] === 'Hadir'; }).length;
  return { success: true, tarikh: tg, hadir: h, jumlah: rows.length, urls: link ? link.split(' | ') : [], ganti: simpan.length !== d.length };
}
