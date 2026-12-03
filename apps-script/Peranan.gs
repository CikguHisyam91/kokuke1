// ===== Peranan.gs — log masuk ikut peranan (PK / SU Sukan / JK Statistik) =====
// Satu pautan, kata laluan berbeza = paparan berbeza.
//   Kata laluan sistem (sedia ada)  → 'pk'  (akses penuh, seperti biasa)
//   Kata laluan SU Sukan            → 'su'  (modul Sukan Tahunan sahaja)
//   Kata laluan JK Statistik        → 'js'  (modul Sukan Tahunan sahaja)
// Kata laluan SU/JS disimpan dalam Script Properties (PW_SU, PW_JS) supaya PK boleh membacanya
// jika guru terlupa. Kata laluan lalai di bawah dipakai sehingga PK menukarnya dalam menu Tetapan.
// Fail ini TIDAK mengandungi kata laluan sistem; ia memanggil kataLaluanSemasa() dalam Code.gs.

var PERANAN_LALAI = { SU: 'ssukanke1', JS: 'staske1' };

// fungsi yang boleh dipanggil oleh SU Sukan dan JK Statistik
var PERANAN_FUNGSI = ['dapatkanDataSistem', 'dapatkanRekodModul', 'simpanRekodModul', 'simpanRekodModulPukal', 'padamRekodModul', 'dapatkanPortal'];
// fungsi tulis rekod hanya untuk sheet Sukan Tahunan ("KOKO - SUKAN ...")
var PERANAN_TULIS = ['simpanRekodModul', 'simpanRekodModulPukal', 'padamRekodModul'];

// Script Properties dibaca SEKALI setiap permintaan (lebih pantas daripada getProperty berulang kali)
var _PROPS_PERANAN = null;
function _propsPeranan() {
  if (!_PROPS_PERANAN) _PROPS_PERANAN = PropertiesService.getScriptProperties().getProperties();
  return _PROPS_PERANAN;
}
function _pwPeranan(k) {
  return _propsPeranan()['PW_' + k] || PERANAN_LALAI[k];
}

// token → 'pk' | 'su' | 'js' | ''
function perananToken(token) {
  token = String(token || '');
  if (!token) return '';
  if (token === (_propsPeranan()['SISTEM_KATA_LAUAN'] || kataLaluanSemasa())) return 'pk';
  if (token === _pwPeranan('SU')) return 'su';
  if (token === _pwPeranan('JS')) return 'js';
  var R = rumahSukan();
  for (var i = 0; i < R.length; i++) if (token === _pwRumah(R[i])) return 'kr:' + R[i];
  return '';
}

// ---------- KETUA RUMAH SUKAN (Fasa 5) ----------
// Peranan 'kr:CAMERON' dsb. Kata laluan dalam Script Properties PW_KR_<RUMAH>; lalai = nama rumah huruf kecil + 'ke1'.
// senarai rumah disimpan dalam cache 6 jam supaya sheet tidak dibaca pada setiap permintaan
function rumahSukan() {
  var c = CacheService.getScriptCache(), simpan = c.get('RUMAH_SUKAN');
  if (simpan) { try { return JSON.parse(simpan); } catch (e) {} }
  var sh = getSS().getSheetByName('DATA MASTER - RUJUKAN') || getSS().getSheetByName('RUJUKAN'), out = [];
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) { var x = String(r[0] || '').trim().toUpperCase(); if (x && out.indexOf(x) < 0) out.push(x); });
  if (!out.length) out = ['CAMERON', 'STAINER', 'FREEMAN', 'STEVEN'];
  c.put('RUMAH_SUKAN', JSON.stringify(out), 21600);
  return out;
}
function _pwRumah(r) {
  return _propsPeranan()['PW_KR_' + r] || (String(r).toLowerCase().replace(/\s+/g, '') + 'ke1');
}
// Ketua Rumah hanya boleh menulis pendaftaran rumahnya sendiri (SUKAN PESERTA) dan kehadiran (SUKAN HADIR)
function _krBoleh(rumah, fn, args) {
  var sheet = String((args || [])[0] || '').toUpperCase();
  if (sheet === 'SUKAN HADIR') return fn !== 'padamRekodModul';
  if (sheet !== 'SUKAN PESERTA') return false;
  var rumahRek = function (o) { var k = Object.keys(o || {}).filter(function (x) { return String(x).toUpperCase() === 'RUMAH'; })[0]; return String(k ? o[k] : '').trim().toUpperCase(); };
  if (fn === 'simpanRekodModul') return rumahRek(args[1]) === rumah;
  if (fn === 'simpanRekodModulPukal') return (args[1] || []).every(function (o) { return rumahRek(o) === rumah; });
  if (fn === 'padamRekodModul') {
    var sh = getSS().getSheetByName('KOKO - SUKAN PESERTA'); if (!sh) return false;
    var d = sh.getDataRange().getValues(), h = d[0].map(function (x) { return String(x).trim().toUpperCase(); }), iId = h.indexOf('ID'), iR = h.indexOf('RUMAH');
    for (var i = 1; i < d.length; i++) if (String(d[i][iId]) === String(args[1])) return String(d[i][iR]).trim().toUpperCase() === rumah;
    return false;
  }
  return false;
}
// SU Sukan & PK: baca / tukar kata laluan Ketua Rumah
function dapatkanKataLaluanRumah() {
  return { success: true, rumah: rumahSukan().map(function (r) { return { rumah: r, pw: _pwRumah(r) }; }) };
}
function simpanKataLaluanRumah(senarai) {
  try {
    var R = rumahSukan(), lain = [kataLaluanSemasa(), _pwPeranan('SU'), _pwPeranan('JS')], baru = {}, guna = {};
    for (var i = 0; i < (senarai || []).length; i++) {
      var r = String(senarai[i].rumah || '').toUpperCase(), pw = String(senarai[i].pw || '').trim();
      if (R.indexOf(r) < 0) continue;
      if (pw.length < 6) return { success: false, error: 'Kata laluan ' + r + ' mesti sekurang-kurangnya 6 aksara.' };
      if (lain.indexOf(pw) >= 0 || guna[pw]) return { success: false, error: 'Kata laluan ' + r + ' sama dengan kata laluan lain. Setiap kata laluan mesti berbeza.' };
      guna[pw] = 1; baru['PW_KR_' + r] = pw;
    }
    PropertiesService.getScriptProperties().setProperties(baru);
    _PROPS_PERANAN = null;
    return { success: true };
  } catch (e) { return { success: false, error: e.toString() }; }
}

// adakah peranan ini dibenarkan memanggil fungsi fn?
function perananBoleh(peranan, fn, args) {
  if (peranan === 'pk') return true;
  if (fn === 'dapatkanKataLaluanRumah' || fn === 'simpanKataLaluanRumah') return peranan === 'su';
  if (PERANAN_FUNGSI.indexOf(fn) < 0) return false;
  if (peranan.indexOf('kr:') === 0 && PERANAN_TULIS.indexOf(fn) >= 0) return _krBoleh(peranan.slice(3), fn, args);
  if (PERANAN_TULIS.indexOf(fn) >= 0) return /^SUKAN /i.test(String((args || [])[0] || ''));
  return true;
}

// tapis hasil supaya SU/JS hanya menerima data Sukan Tahunan daripada rekod modul
// (SU/JS boleh BACA takwim untuk laman utama, tetapi tidak boleh mengubahnya)
function tapisPeranan(peranan, fn, hasil) {
  if (peranan === 'pk' || !hasil) return hasil;
  if (fn === 'dapatkanRekodModul' && hasil.modul) {
    var m = {};
    Object.keys(hasil.modul).forEach(function (k) { if (/^SUKAN /i.test(k) || k === 'TAKWIM' || (peranan === 'su' && k === 'UNIT')) m[k] = hasil.modul[k]; });
    hasil.modul = m;
  }
  // SU / JS / Ketua Rumah tidak perlukan kehadiran, pencapaian, arkib & jawatankuasa — data lebih kecil, lebih pantas
  if (fn === 'dapatkanDataSistem' && hasil.success) {
    if (peranan === 'su') {
      // SU Sukan: hanya data kategori sukan & permainan (kehadiran, pencapaian, jawatankuasa)
      var sk = function (v) { return /sukan/i.test(String(v || '')); };
      hasil.kehadiran = (hasil.kehadiran || []).filter(function (l) { return sk(l.kategori); });
      hasil.pencapaian = (hasil.pencapaian || []).filter(function (x) { return sk(x.kategori); });
      hasil.jawatankuasa = (hasil.jawatankuasa || []).filter(function (x) { return sk(x.kategori); });
      hasil.arkib = [];
    } else { hasil.kehadiran = []; hasil.pencapaian = []; hasil.arkib = []; hasil.jawatankuasa = []; }
  }
  if (fn === 'dapatkanPortal') return { success: hasil.success, takwim: hasil.takwim || [], cuti: hasil.cuti || [], guru: [], jk: [] };
  return hasil;
}

// ---- untuk PK sahaja (tidak tersenarai dalam PERANAN_FUNGSI) ----
function dapatkanKataLaluanPeranan() {
  return { success: true, su: _pwPeranan('SU'), js: _pwPeranan('JS') };
}

function simpanKataLaluanPeranan(o) {
  try {
    o = o || {};
    var su = String(o.su || '').trim(), js = String(o.js || '').trim();
    if (su.length < 6 || js.length < 6) return { success: false, error: 'Kata laluan mesti sekurang-kurangnya 6 aksara.' };
    if (su === js) return { success: false, error: 'Kata laluan SU Sukan dan JK Statistik mesti berbeza.' };
    if (su === kataLaluanSemasa() || js === kataLaluanSemasa()) return { success: false, error: 'Jangan guna kata laluan sistem PK.' };
    PropertiesService.getScriptProperties().setProperties({ PW_SU: su, PW_JS: js });
    return { success: true };
  } catch (e) { return { success: false, error: e.toString() }; }
}
