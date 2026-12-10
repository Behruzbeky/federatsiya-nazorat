<?php
// Federatsiya Nazorat: sign-in and accounts on shared hosting (PHP 8.2 + MySQL).
// Lives OUTSIDE public_html (~/fn-nazorat/app.php); public_html/api/index.php only requires it.
// Secrets are in ~/fn-nazorat/config.php (never in git): DB access, the key that encrypts 2FA secrets,
// the audit HMAC key and a one-time setup token.
//
// Sign-in: e-mail + password -> TOTP (enrol on first sign-in) -> forced change of a temporary password.
// Session: random token in an HttpOnly, Secure, SameSite=Strict cookie; only its SHA-256 is stored.
// Every state-changing request needs the X-FN header (a cross-site page cannot send it without CORS, which we never allow).
declare(strict_types=1);

const FN_SCHEMA = 8;
const LOGIN_KEEP = 604800; // the sign-in journal keeps one week
const CODE_TTL = 600;        // a sign-in code sent by e-mail works for 10 min
const DEVICE_TTL = 31536000; // a device that passed the e-mailed code once is not asked again for a year
const TEMP_TTL = 259200;     // a temporary password works for 72 h, then the administrator issues a new one
const IDLE = 1800;            // 30 min without requests ends the session
const ABSOLUTE = 43200;       // 12 h at most
const PW_STAGE = 600;         // 10 min to finish 2FA after the password
const ROLES = ['head' => 'republic', 'fin' => 'republic', 'auditor' => 'republic', 'admin' => 'republic',
               'region' => 'region', 'chair' => 'society', 'acc' => 'society', 'group' => 'group'];
const SCOPE_RE = ['republic' => '/^$/', 'region' => '/^R\d{1,3}$/', 'society' => '/^R\d{1,3}-S\d{1,3}$/', 'group' => '/^R\d{1,3}-S\d{1,3}-G\d{1,3}$/'];

$CFG = require __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function out(int $code, $data = null): never { http_response_code($code); echo json_encode($data ?? new stdClass(), JSON_UNESCAPED_UNICODE); exit; }
function fail(int $code, string $err, array $extra = []): never { out($code, ['error' => $err] + $extra); }

function db(): PDO {
  static $pdo = null; global $CFG;
  if ($pdo) return $pdo;
  $pdo = new PDO('mysql:host=' . $CFG['db_host'] . ';dbname=' . $CFG['db_name'] . ';charset=utf8mb4', $CFG['db_user'], $CFG['db_pass'],
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false]);
  $pdo->exec("SET time_zone = '+00:00'");
  migrate($pdo);
  return $pdo;
}
function q(string $sql, array $args = []): PDOStatement { $s = db()->prepare($sql); $s->execute($args); return $s; }

function migrate(PDO $pdo): void {
  try { $v = (int)$pdo->query("SELECT v FROM fn_meta WHERE k = 'schema'")->fetchColumn(); } catch (PDOException $e) { $v = 0; }
  if ($v >= FN_SCHEMA) return;
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_meta (k VARCHAR(32) PRIMARY KEY, v VARCHAR(255) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_users (
    id INT AUTO_INCREMENT PRIMARY KEY, email VARCHAR(190) NOT NULL UNIQUE, full_name VARCHAR(120) NOT NULL,
    role VARCHAR(16) NOT NULL, scope_org VARCHAR(32) NULL, scope_group VARCHAR(32) NULL,
    pw_hash VARCHAR(255) NOT NULL, must_change TINYINT NOT NULL DEFAULT 1, active TINYINT NOT NULL DEFAULT 1,
    totp VARBINARY(200) NULL, totp_pending VARBINARY(200) NULL, totp_step BIGINT NOT NULL DEFAULT 0,
    fails INT NOT NULL DEFAULT 0, mfa_fails INT NOT NULL DEFAULT 0, locked_until DATETIME NULL, last_login DATETIME NULL, cred_ver INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, created_by INT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_sessions (
    id CHAR(64) PRIMARY KEY, user_id INT NOT NULL, stage VARCHAR(8) NOT NULL, code_fails INT NOT NULL DEFAULT 0, cred_ver INT NOT NULL,
    created_at DATETIME NOT NULL, last_seen DATETIME NOT NULL, ip VARCHAR(45) NOT NULL, ua VARCHAR(200) NOT NULL,
    INDEX (user_id), FOREIGN KEY (user_id) REFERENCES fn_users(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_attempts (ip VARCHAR(45) NOT NULL, at DATETIME NOT NULL, INDEX (ip, at)) ENGINE=InnoDB");
  // the working data everyone shares: 'records' (entries made in the system) and 'holidays' (calendar edits),
  // each a JSON document, with one version number for optimistic locking
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_state (part VARCHAR(16) PRIMARY KEY, doc LONGTEXT NOT NULL, updated_at DATETIME NOT NULL, updated_by INT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  $pdo->exec("INSERT IGNORE INTO fn_meta (k, v) VALUES ('state_version', '0')");
  // every replaced version is kept: any overwrite can be seen and rolled back by the administrator
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_state_history (id BIGINT AUTO_INCREMENT PRIMARY KEY, part VARCHAR(16) NOT NULL, version INT NOT NULL, doc LONGTEXT NOT NULL, saved_at DATETIME NOT NULL, saved_by INT NULL, INDEX (part, id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_audit (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, at DATETIME(6) NOT NULL, user_id INT NULL, kind VARCHAR(40) NOT NULL,
    object VARCHAR(190) NULL, basis VARCHAR(255) NULL, ip VARCHAR(45) NULL, prev_hash CHAR(64) NULL, hash CHAR(64) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  // one row per record: org/org2/grp/owner say whose it is, so reads and writes are checked per organisation
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_rows (tbl VARCHAR(20) NOT NULL, id VARCHAR(100) NOT NULL, org VARCHAR(40) NOT NULL DEFAULT '', org2 VARCHAR(40) NOT NULL DEFAULT '',
    grp VARCHAR(40) NOT NULL DEFAULT '', owner VARCHAR(60) NOT NULL DEFAULT '', ver INT NOT NULL, doc MEDIUMTEXT NOT NULL, updated_at DATETIME NOT NULL, updated_by INT NULL,
    PRIMARY KEY (tbl, id), INDEX (org), INDEX (org2)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_rows_hist (id BIGINT AUTO_INCREMENT PRIMARY KEY, tbl VARCHAR(20) NOT NULL, rid VARCHAR(100) NOT NULL, ver INT NOT NULL,
    doc MEDIUMTEXT NOT NULL, saved_at DATETIME NOT NULL, saved_by INT NULL, INDEX (tbl, rid)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_events (id BIGINT AUTO_INCREMENT PRIMARY KEY, at DATETIME NOT NULL, user_id INT NULL, label VARCHAR(200) NOT NULL,
    scope VARCHAR(40) NOT NULL, kind VARCHAR(20) NOT NULL, text VARCHAR(500) NOT NULL, obj VARCHAR(100) NOT NULL, basis VARCHAR(500) NOT NULL, INDEX (scope)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  $pdo->exec("INSERT IGNORE INTO fn_meta (k, v) VALUES ('dataset', 'demo')");
  // ids are compared byte for byte, as the app does (ABC1 and abc1 are two receipts)
  $pdo->exec("ALTER TABLE fn_rows MODIFY id VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL");
  // people asking for an account from the sign-in page; an administrator approves (account + temporary password) or refuses
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_requests (id INT AUTO_INCREMENT PRIMARY KEY, at DATETIME NOT NULL, ip VARCHAR(45) NOT NULL,
    email VARCHAR(190) NOT NULL, full_name VARCHAR(120) NOT NULL, phone VARCHAR(40) NOT NULL, org VARCHAR(200) NOT NULL, role VARCHAR(16) NOT NULL,
    note VARCHAR(500) NOT NULL, status VARCHAR(10) NOT NULL DEFAULT 'new', decided_at DATETIME NULL, decided_by INT NULL, reason VARCHAR(300) NULL,
    INDEX (status), INDEX (email), INDEX (ip, at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  if (!$pdo->query("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fn_users' AND COLUMN_NAME = 'temp_until'")->fetchColumn())
    $pdo->exec("ALTER TABLE fn_users ADD COLUMN temp_until DATETIME NULL");
  // second step by e-mail: one code at a time per account, bound to the sign-in it was sent for
  foreach (['mail_code' => 'CHAR(64) NULL', 'mail_code_until' => 'DATETIME NULL', 'mail_code_sent' => 'DATETIME NULL', 'mail_code_n' => 'INT NOT NULL DEFAULT 0'] as $col => $type)
    if (!$pdo->query("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fn_users' AND COLUMN_NAME = '$col'")->fetchColumn())
      $pdo->exec("ALTER TABLE fn_users ADD COLUMN $col $type");
  // devices a person chose to remember: the code is not asked there for 30 days; a password change or reset forgets them all
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_devices (id CHAR(64) PRIMARY KEY, user_id INT NOT NULL, cred_ver INT NOT NULL, created_at DATETIME NOT NULL, expires DATETIME NOT NULL,
    ua VARCHAR(200) NOT NULL, INDEX (user_id), FOREIGN KEY (user_id) REFERENCES fn_users(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  // every sign-in attempt, kept one week: who, when, from which address and browser, and how it ended
  $pdo->exec("CREATE TABLE IF NOT EXISTS fn_logins (id BIGINT AUTO_INCREMENT PRIMARY KEY, at DATETIME NOT NULL, user_id INT NULL, email VARCHAR(190) NOT NULL,
    event VARCHAR(16) NOT NULL, ip VARCHAR(45) NOT NULL, ua VARCHAR(255) NOT NULL, INDEX (at), INDEX (user_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  if ($v > 0 && $v < 4) migrate_records($pdo);
  $pdo->exec("INSERT INTO fn_meta (k, v) VALUES ('schema', '" . FN_SCHEMA . "') ON DUPLICATE KEY UPDATE v = VALUES(v)");
}
/** Up to schema 3 all records lived in one JSON document (fn_state 'records'); it is kept, and copied here row by row. */
function migrate_records(PDO $pdo): void {
  $doc = $pdo->query("SELECT doc FROM fn_state WHERE part = 'records'")->fetchColumn();
  $st = $doc === false ? null : json_decode((string)$doc, true);
  if (!is_array($st)) return;
  $ins = $pdo->prepare('INSERT IGNORE INTO fn_rows (tbl, id, org, org2, grp, owner, ver, doc, updated_at) VALUES (?,?,?,?,?,?,1,?,?)');
  foreach (array_keys(TABLES) as $tbl) {
    $rows = $tbl === 'agg' ? array_map(fn($id, $a) => ['id' => $id] + (is_array($a) ? $a : []), array_keys((array)($st['agg'] ?? [])), array_values((array)($st['agg'] ?? []))) : ($st[$tbl] ?? []);
    if (!is_array($rows)) continue;
    foreach ($rows as $r) {
      if (!is_array($r) || !is_string($r['id'] ?? null)) continue;
      $id = $tbl === 'bank' && !empty($r['dupOf']) ? $r['id'] . ':duplicate' : $r['id'];
      if ($tbl === 'agg') { $id = $r['id']; $r = ['year' => 2026, 'charged' => $r['charged'] ?? [], 'received' => $r['received'] ?? []]; }
      $m = row_meta($tbl, $id, $r);
      $ins->execute([$tbl, substr($id, 0, 100), $m['org'], $m['org2'], $m['grp'], $m['owner'], json_encode($r, JSON_UNESCAPED_UNICODE), now()]);
    }
  }
  $ev = $pdo->prepare('INSERT INTO fn_events (at, user_id, label, scope, kind, text, obj, basis) VALUES (?,?,?,?,?,?,?,?)');
  foreach (array_reverse((array)($st['events'] ?? [])) as $e) {
    if (!is_array($e) || !is_string($e['kind'] ?? null)) continue;
    $t = strtotime((string)($e['at'] ?? '')) ?: time();
    $ev->execute([gmdate('Y-m-d H:i:s', $t), null, mb_substr((string)($e['user'] ?? ''), 0, 200), event_scope((string)($e['obj'] ?? ''), ''), mb_substr($e['kind'], 0, 20),
      mb_substr((string)($e['text'] ?? ''), 0, 500), mb_substr((string)($e['obj'] ?? ''), 0, 100), mb_substr((string)($e['basis'] ?? ''), 0, 500)]);
  }
}

/** Run $fn in one transaction: the change and its audit entry are saved together or not at all.
    fail() inside exits before commit, and the open transaction is rolled back when the connection closes. */
function tx(callable $fn) { $pdo = db(); $pdo->beginTransaction(); $r = $fn(); $pdo->commit(); return $r; }
function lock_user(int $id): array { $u = q('SELECT * FROM fn_users WHERE id = ? FOR UPDATE', [$id])->fetch(); if (!$u) fail(401, 'no_session'); return $u; }

function ip(): string { return substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45); }
function now(): string { return gmdate('Y-m-d H:i:s'); }

/** One line of the sign-in journal; lines older than a week are removed as new ones come. */
function login_log(?int $uid, string $email, string $event): void {
  q('INSERT INTO fn_logins (at, user_id, email, event, ip, ua) VALUES (?,?,?,?,?,?)', [now(), $uid, mb_substr($email, 0, 190), $event, ip(), mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255)]);
  q('DELETE FROM fn_logins WHERE at < ?', [gmdate('Y-m-d H:i:s', time() - LOGIN_KEEP)]);
}

/** Append-only audit trail; each entry carries an HMAC over the previous one, so edits or deletions show. */
function audit(?int $uid, string $kind, ?string $object = null, ?string $basis = null): void {
  global $CFG;
  $pdo = db(); $own = !$pdo->inTransaction(); if ($own) $pdo->beginTransaction();
  $prev = $pdo->query('SELECT hash FROM fn_audit ORDER BY id DESC LIMIT 1 FOR UPDATE')->fetchColumn() ?: null;
  $at = gmdate('Y-m-d H:i:s') . '.' . sprintf('%06d', (int)(fmod(microtime(true), 1) * 1e6));
  $hash = hash_hmac('sha256', implode("\x1f", [$prev ?? 'GENESIS', $at, (string)$uid, $kind, (string)$object, (string)$basis, ip()]), $CFG['audit_key']);
  q('INSERT INTO fn_audit (at, user_id, kind, object, basis, ip, prev_hash, hash) VALUES (?,?,?,?,?,?,?,?)', [$at, $uid, $kind, $object, $basis, ip(), $prev, $hash]);
  if ($own) $pdo->commit();
}

/* ---------- 2FA (RFC 6238, 30 s, 6 digits) ---------- */
function b32enc(string $bin): string { $a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; $bits = ''; foreach (str_split($bin) as $c) $bits .= str_pad(decbin(ord($c)), 8, '0', STR_PAD_LEFT);
  $o = ''; foreach (str_split($bits, 5) as $ch) $o .= $a[bindec(str_pad($ch, 5, '0'))]; return $o; }
function b32dec(string $s): string { $a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; $bits = ''; foreach (str_split($s) as $c) $bits .= str_pad(decbin(strpos($a, $c)), 5, '0', STR_PAD_LEFT);
  $o = ''; foreach (str_split($bits, 8) as $ch) if (strlen($ch) === 8) $o .= chr(bindec($ch)); return $o; }
function totp(string $secret, int $step): string {
  $h = hash_hmac('sha1', pack('J', $step), b32dec($secret), true); $o = ord($h[19]) & 15;
  return str_pad((string)((unpack('N', substr($h, $o, 4))[1] & 0x7fffffff) % 1000000), 6, '0', STR_PAD_LEFT);
}
/** The matching time step (±30 s for clock drift), or 0. */
function totp_match(string $secret, string $code, int $after): int {
  $now = intdiv(time(), 30);
  foreach ([$now - 1, $now, $now + 1] as $s) if ($s > $after && hash_equals(totp($secret, $s), $code)) return $s;
  return 0;
}
function seal(string $plain): string { global $CFG; $n = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES); return $n . sodium_crypto_secretbox($plain, $n, sodium_base642bin($CFG['totp_key'], SODIUM_BASE64_VARIANT_ORIGINAL)); }
function unseal(string $box): string { global $CFG; $p = sodium_crypto_secretbox_open(substr($box, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), substr($box, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), sodium_base642bin($CFG['totp_key'], SODIUM_BASE64_VARIANT_ORIGINAL));
  if ($p === false) throw new RuntimeException('2FA secret cannot be decrypted'); return $p; }

/* ---------- passwords ---------- */
function dummy_hash(): string { // a real hash of a random password, made once: unknown e-mails cost the same time as known ones
  $h = q("SELECT v FROM fn_meta WHERE k = 'dummy'")->fetchColumn();
  if (!$h) { $h = pw_hash(bin2hex(random_bytes(16))); q("INSERT IGNORE INTO fn_meta (k, v) VALUES ('dummy', ?)", [$h]); }
  return $h;
}
function pw_hash(string $pw): string { return password_hash($pw, PASSWORD_ARGON2ID); }
function temp_password(): string {
  $a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  do { $r = ''; for ($i = 0; $i < 16; $i++) $r .= $a[random_int(0, strlen($a) - 1)]; }
  while (!preg_match('/[A-Z]/', $r) || !preg_match('/[a-z]/', $r) || !preg_match('/\d/', $r));
  return implode('-', str_split($r, 4));
}
const COMMON_PW = ['password', 'parol', 'пароль', 'qwerty', 'йцукен', 'asdfgh', 'zxcvbn', '123456', '654321', '111111', '000000', 'abc123', 'admin',
  'welcome', 'letmein', 'iloveyou', 'monkey', 'dragon', 'master', 'secret', 'login', 'user', 'test', 'uzbekistan', 'ozbekiston', 'toshkent', 'tashkent',
  'federatsiya', 'nazorat', 'istemol', 'parolim', 'salom', 'privet', 'qwertyuiop', '1q2w3e', 'zaq1', 'p@ssw0rd', 'passw0rd'];
/** At least 12 characters, not built on a well-known password, not one character repeated, not a plain run of digits. */
function pw_ok(string $pw): bool {
  $n = mb_strlen($pw); if ($n < 12 || $n > 200) return false;
  $low = mb_strtolower($pw);
  foreach (COMMON_PW as $c) if (str_contains($low, $c) && mb_strlen($c) * 2 >= $n - 2) return false; // mostly a known word
  if (count(array_unique(mb_str_split($low))) < 5) return false;
  if (preg_match('/^\d+$/', $pw)) return false;
  return true;
}
/** A fresh code from the administrator's phone app for a dangerous action (reset of 2FA, switch to real work). */
function fresh_mfa(array $a, $code): void {
  if ($a['role'] === 'admin') return; // the administrator has no second step (federation's decision)
  if (!is_string($code) || !preg_match('/^\d{6}$/', $code)) fail(403, 'mfa_required');
  $u = lock_user((int)$a['id']);
  if (mail_code_ok($u, $a['sid'], $code)) { q('UPDATE fn_users SET mfa_fails = 0 WHERE id = ?', [$u['id']]); return; }
  $step = $u['totp'] !== null ? totp_match(unseal($u['totp']), $code, (int)$u['totp_step']) : 0;
  if (!$step) {
    // wrong codes are counted (kept even though the request fails): after 5 the e-mailed code is void
    q('UPDATE fn_users SET mail_code = IF(mfa_fails >= 4, NULL, mail_code), mfa_fails = IF(mfa_fails >= 4, 0, mfa_fails + 1) WHERE id = ?', [$u['id']]);
    if (db()->inTransaction()) db()->commit();
    fail(403, 'mfa_required');
  }
  q('UPDATE fn_users SET totp_step = ? WHERE id = ?', [$step, $u['id']]); // the same code never works twice
}
function code_hash(string $sid, string $code): string { global $CFG; return hash_hmac('sha256', $sid . ':' . $code, (string)$CFG['audit_key']); }
/** The e-mailed code of this session, used once; the caller holds the user row locked. */
function mail_code_ok(array $u, string $sid, string $code): bool {
  if (!$u['mail_code'] || !$u['mail_code_until'] || strtotime($u['mail_code_until'] . ' UTC') < time() || !preg_match('/^\d{6}$/', $code)) return false;
  if (!hash_equals($u['mail_code'], code_hash($sid, $code))) return false;
  q('UPDATE fn_users SET mail_code = NULL, mail_code_until = NULL WHERE id = ?', [$u['id']]);
  return true;
}
/** Send a fresh code for this session (the caller holds the user row locked). 'wait' within a minute of the last one. */
function send_code(array $u, string $sid, bool $first): string {
  if (!$first && $u['mail_code_sent'] && strtotime($u['mail_code_sent'] . ' UTC') > time() - 60) return 'wait';
  if (!$first && (int)$u['mail_code_n'] >= 5) return 'wait';
  $code = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
  q('UPDATE fn_users SET mail_code = ?, mail_code_until = ?, mail_code_sent = ?, mail_code_n = ? WHERE id = ?',
    [code_hash($sid, $code), gmdate('Y-m-d H:i:s', time() + CODE_TTL), now(), $first ? 0 : (int)$u['mail_code_n'] + 1, $u['id']]);
  return send_mail($u['email'], 'Federatsiya Nazorat: kod ' . $code, "Kod / Код: $code\n\nFederatsiya Nazorat tizimiga kirish yoki amalni tasdiqlash kodi. 10 daqiqa amal qiladi.\n"
    . "Код для входа в Federatsiya Nazorat или подтверждения действия. Действует 10 минут.\n\n"
    . "Agar bu siz boʻlmasangiz, parolingizni almashtiring va administratorga xabar bering.\nЕсли это были не вы, смените пароль и сообщите администратору.\n") ? 'sent' : 'failed';
}
function mask_email(string $e): string { [$a, $d] = array_pad(explode('@', $e, 2), 2, ''); return mb_substr($a, 0, 2) . str_repeat('•', max(1, min(6, mb_strlen($a) - 2))) . '@' . $d; }
function device_cookie(string $value, int $ttl): void {
  setcookie('fn_dev', $value, ['expires' => $ttl ? time() + $ttl : time() - 3600, 'path' => '/api/', 'secure' => true, 'httponly' => true, 'samesite' => 'Strict']);
}
/** This browser was remembered by this person, and nothing about the account changed since. */
function device_known(array $u): bool {
  $tok = $_COOKIE['fn_dev'] ?? '';
  if (!preg_match('/^[0-9a-f]{64}$/', $tok)) return false;
  $d = q('SELECT * FROM fn_devices WHERE id = ? AND user_id = ?', [hash('sha256', $tok), $u['id']])->fetch();
  return $d && (int)$d['cred_ver'] === (int)$u['cred_ver'] && strtotime($d['expires'] . ' UTC') > time();
}
function remember_device(int $uid, int $credVer): void {
  $tok = bin2hex(random_bytes(32));
  q('DELETE FROM fn_devices WHERE user_id = ? AND (expires < ? OR cred_ver <> ?)', [$uid, now(), $credVer]);
  q('INSERT INTO fn_devices (id, user_id, cred_ver, created_at, expires, ua) VALUES (?,?,?,?,?,?)',
    [hash('sha256', $tok), $uid, $credVer, now(), gmdate('Y-m-d H:i:s', time() + DEVICE_TTL), substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 200)]);
  device_cookie($tok, DEVICE_TTL);
}
/** The organisation list published with the site (orgs.json next to app.php): unknown ids are refused. */
function org_known(string $id, bool $reload = false): bool {
  static $set = null;
  if ($set === null || $reload) {
    $d = orgs_doc();
    if ($d) { // the directory the administrator loaded: the 14 regions, its societies and groups
      $set = [];
      for ($i = 1; $i <= 14; $i++) $set[sprintf('R%02d', $i)] = 1;
      foreach ($d['societies'] as $o) $set[$o['id']] = 1;
      foreach ($d['groups'] as $o) $set[$o['id']] = 1;
    } else { $f = __DIR__ . '/orgs.json'; $set = is_file($f) ? array_flip(json_decode((string)file_get_contents($f), true) ?: []) : []; }
  }
  return $id === '' || $id === 'CENTER' || !$set || isset($set[$id]);
}
/** The organisation directory loaded by the administrator ({ societies, groups }), or null while the built-in one is used. */
function orgs_doc(): ?array {
  $d = q("SELECT doc FROM fn_state WHERE part = 'orgs'")->fetchColumn();
  $d = $d === false ? null : json_decode((string)$d, true);
  return is_array($d) && isset($d['societies'], $d['groups']) ? $d : null;
}
/** Check a directory sent by the administrator; returns it cleaned, or fails with what is wrong. */
function orgs_valid($d): array {
  if (!is_array($d) || !is_array($d['societies'] ?? null) || !is_array($d['groups'] ?? null) || count($d['societies']) > 3000 || count($d['groups']) > 30000) fail(422, 'bad_orgs');
  $soc = []; $acc = []; $out = ['societies' => [], 'groups' => []];
  foreach ($d['societies'] as $o) {
    $id = (string)($o['id'] ?? ''); $name = trim((string)($o['name'] ?? '')); $a = preg_replace('/\s+/', '', (string)($o['account'] ?? ''));
    if (!preg_match('/^(R(0[1-9]|1[0-4]))-S\d{1,3}$/', $id, $m) || ($o['region'] ?? '') !== $m[1] || $name === '' || mb_strlen($name) > 120) fail(422, 'bad_orgs', ['at' => $id]);
    if ($a !== '' && !preg_match('/^\d{16,27}$/', $a)) fail(422, 'bad_account', ['at' => $id]);
    if (isset($soc[$id])) fail(422, 'bad_orgs', ['at' => $id]);
    if ($a !== '' && isset($acc[$a])) fail(422, 'account_twice', ['at' => $id]);
    $soc[$id] = 1; if ($a !== '') $acc[$a] = 1;
    $out['societies'][] = ['id' => $id, 'region' => $m[1], 'name' => $name, 'account' => $a];
  }
  $grp = [];
  foreach ($d['groups'] as $o) {
    $id = (string)($o['id'] ?? ''); $name = trim((string)($o['name'] ?? ''));
    if (!preg_match('/^(R\d{2}-S\d{1,3})-G\d{1,3}$/', $id, $m) || !isset($soc[$m[1]]) || ($o['society'] ?? '') !== $m[1] || isset($grp[$id]) || mb_strlen($name) > 120) fail(422, 'bad_orgs', ['at' => $id]);
    $grp[$id] = 1;
    $out['groups'][] = ['id' => $id, 'society' => $m[1], 'name' => $name];
  }
  return $out;
}

/* ---------- session ---------- */
function cookie(string $value, int $ttl): void {
  setcookie('fn_sid', $value, ['expires' => $ttl ? time() + $ttl : time() - 3600, 'path' => '/api/', 'secure' => true, 'httponly' => true, 'samesite' => 'Strict']);
}
function new_session(int $uid, string $stage, int $credVer): string {
  $tok = bin2hex(random_bytes(32)); $sid = hash('sha256', $tok);
  q('INSERT INTO fn_sessions (id, user_id, stage, created_at, last_seen, ip, ua, cred_ver) VALUES (?,?,?,?,?,?,?,?)',
    [$sid, $uid, $stage, now(), now(), ip(), substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 200), $credVer]);
  cookie($tok, ABSOLUTE);
  return $sid;
}
/** The current session joined with its user, or null. Expired sessions are removed. */
function session(): ?array {
  $tok = $_COOKIE['fn_sid'] ?? '';
  if (!preg_match('/^[0-9a-f]{64}$/', $tok)) return null;
  // u.* is read first: the session's own times and stage must not be shadowed by the account's columns (fn_users.created_at)
  $s = q('SELECT u.*, s.id sid, s.stage, s.code_fails, s.created_at s_created, s.last_seen s_seen, s.cred_ver s_ver FROM fn_sessions s JOIN fn_users u ON u.id = s.user_id WHERE s.id = ?', [hash('sha256', $tok)])->fetch();
  if (!$s) { cookie('', 0); return null; }
  $t = time(); $created = strtotime($s['s_created'] . ' UTC'); $seen = strtotime($s['s_seen'] . ' UTC');
  $limit = $s['stage'] === 'full' ? IDLE : PW_STAGE;
  if ($s['stage'] !== 'full') $seen = $created;
  // a password change, reset or switch-off bumps cred_ver: every session made before it is dead, even one still being created
  if (!$s['active'] || (int)$s['s_ver'] !== (int)$s['cred_ver'] || $t - $seen > $limit || $t - $created > ABSOLUTE) { q('DELETE FROM fn_sessions WHERE id = ?', [$s['sid']]); cookie('', 0); return null; }
  q('UPDATE fn_sessions SET last_seen = ? WHERE id = ?', [now(), $s['sid']]);
  return $s;
}
function need(string $stage = 'full', bool $passwordChanged = true): array {
  $s = session();
  if (!$s || ($stage === 'full' && $s['stage'] !== 'full') || ($stage === 'password' && $s['stage'] !== 'password')) fail(401, 'no_session');
  if ($stage === 'full' && $passwordChanged && $s['must_change']) fail(403, 'must_change_password');
  return $s;
}
function me(array $u): array {
  return ['id' => (int)$u['id'], 'full_name' => $u['full_name'], 'role' => $u['role'], 'scope_org' => $u['scope_org'], 'scope_group' => $u['scope_group'],
          'active' => (bool)$u['active'], 'must_change_password' => (bool)$u['must_change'], 'email' => $u['email']];
}
function public_user(array $u): array {
  return ['id' => (int)$u['id'], 'email' => $u['email'], 'full_name' => $u['full_name'], 'role' => $u['role'],
          'scope' => $u['scope_group'] ?: ($u['scope_org'] ?: ''), 'active' => (bool)$u['active'], 'must_change' => (bool)$u['must_change'],
          'has_2fa' => $u['totp'] !== null, 'last_login' => $u['last_login'],
          'temp_expired' => (bool)$u['must_change'] && !empty($u['temp_until']) && strtotime($u['temp_until'] . ' UTC') < time()];
}

/* ---------- who may see and change which record ---------- */
const WRITERS = ['head', 'fin', 'region', 'chair', 'acc'];   // the auditor, support groups and the administrator only read
// numeric fields per table: rendered by the browser as numbers, so they must BE numbers (no markup can hide in them)
const TABLES = [
  'members' => ['paid', 'due', 'startM', 'startYear', 'startMonth', 'ph', 'payrollCredit'],
  'bank' => ['amount', 'month'],
  'obligations' => ['amount', 'paid', 'pct', 'month', 'overdueDays', 'base', 'originalAmount', 'createdById'],
  'allocations' => ['amount', 'month', 'pct'],
  'closings' => ['month', 'control', 'year'],
  'districtContacts' => [],
  'agg' => ['year'],
];
const ORG_RE = '/^(R\d{1,3}(-S\d{1,3}(-G\d{1,3})?)?)?$/';
/** The society month a money record belongs to, and whether that month is closed (and not reopened). */
function period_closed(string $tbl, array $m, array $d): bool {
  if (!in_array($tbl, ['bank', 'obligations', 'allocations'], true) || !preg_match('/^R\d+-S\d+$/', $m['org']) || !is_int($d['month'] ?? null)) return false;
  $iso = (string)($tbl === 'bank' ? ($d['date'] ?? '') : ($tbl === 'allocations' ? ($d['effective'] ?? '') : ($d['dueDate'] ?? '')));
  $t = strtotime($iso); if ($t === false) return false;
  [$year, $mon] = array_map('intval', explode('-', gmdate('Y-n', $t + 5 * 3600))); // dates are Tashkent days (UTC+5)
  if ($tbl === 'obligations' && $mon - 1 < $d['month']) $year--; // December's deadline falls in January
  foreach (q("SELECT doc FROM fn_rows WHERE tbl = 'closings' AND org = ?", [$m['org']])->fetchAll(PDO::FETCH_COLUMN) as $c) {
    $c = json_decode($c, true);
    if (is_array($c) && ($c['month'] ?? null) === $d['month'] && (int)($c['year'] ?? 2026) === $year && empty($c['reopened'])) return true;
  }
  return false;
}
/** The organisation named in an object id (R10-S1-…), if any; else $fallback. */
function event_scope(string $obj, string $fallback): string {
  return preg_match('/(?<![A-Za-z0-9])(R\d{1,3}(?:-S\d{1,3}(?:-G\d{1,3})?)?)(?![0-9])/', $obj, $x) ? $x[1] : $fallback;
}
/** The statute's splits (as js/data.js RULES): parts in order; the retained part gives up what the groups get above 10%. */
const SPLITS = ['R-5.9' => [['region', 20], ['center', 10], ['society', 60], ['groups', 10]], 'R-5.10' => [['groups', 10], ['center', 36], ['region', 54]]];
/** '' when a split matches its rule to the tiyin (same arithmetic as distribute() in the app), else the reason. */
function split_error(array $d): string {
  if (!empty($d['voided'])) return '';
  $parts = SPLITS[$d['rule'] ?? ''] ?? null; $rows = $d['rows'] ?? null; $amount = $d['amount'] ?? null;
  if ($parts === null || !is_array($rows) || !array_is_list($rows) || count($rows) !== count($parts) || !is_numeric($amount)) return 'split_rule';
  $retained = $d['rule'] === 'R-5.9' ? 'society' : 'region';
  $avail = 0; foreach ($parts as [$k, $v]) if ($k === $retained) $avail = $v + 10;
  $gr = null; foreach ($rows as $r) if (is_array($r) && ($r['to'] ?? '') === 'groups') $gr = $r['pct'] ?? null;
  if (!is_numeric($gr) || $gr < 10 || $gr > $avail) return 'split_groups';
  $acc = 0.0;
  foreach ($parts as $i => [$k, $v]) {
    $r = $rows[$i]; $pct = $k === 'groups' ? (float)$gr : ($k === $retained ? $avail - (float)$gr : $v);
    if (!is_array($r) || ($r['to'] ?? '') !== $k || !is_numeric($r['pct'] ?? null) || abs((float)$r['pct'] - $pct) > 1e-9) return 'split_part';
    $sum = $i === count($parts) - 1 ? (float)$amount - $acc : floor((float)$amount * $pct / 100); $acc += $sum;
    if (!is_numeric($r['sum'] ?? null) || abs((float)$r['sum'] - $sum) > 0.005) return 'split_sum';
  }
  return '';
}
function dataset(): string { return (string)(q("SELECT v FROM fn_meta WHERE k = 'dataset'")->fetchColumn() ?: 'demo'); }
/** [type, id] of the signed-in person's organisation. */
function scope_type(array $s): array {
  if (!empty($s['scope_group'])) return ['group', $s['scope_group']];
  $o = (string)$s['scope_org'];
  if ($o === '' || $o === 'CENTER') return ['republic', ''];
  return [preg_match('/^R\d+$/', $o) ? 'region' : 'society', $o];
}
function scope_id(array $s): string { return scope_type($s)[1]; }
/** The organisation $org is the person's own, or one under it (a region covers its societies and their groups). */
function covers(array $s, string $org): bool {
  if ($org === '') return false;
  [$t, $id] = scope_type($s);
  return $t === 'republic' || $org === $id || str_starts_with($org, $id . '-');
}
function sees_scope(array $s, string $scope): bool { [$t] = scope_type($s); return $t === 'republic' || covers($s, $scope); }
/** Owner of a receipt nobody is assigned to yet: the role together with its organisation. */
function owner_of(array $s): string { return $s['role'] . ':' . (scope_id($s) ?: 'republic'); }
function can_read(array $s, array $r): bool {
  return scope_type($s)[0] === 'republic' || covers($s, $r['org']) || covers($s, $r['org2']) || ($r['grp'] !== '' && covers($s, $r['grp']))
    || ($r['org'] === '' && $r['owner'] !== '' && $r['owner'] === owner_of($s));
}
function row_meta(string $tbl, string $id, array $d): array {
  $str = fn($k) => is_string($d[$k] ?? null) ? $d[$k] : '';
  $m = ['org' => '', 'org2' => '', 'grp' => '', 'owner' => ''];
  switch ($tbl) {
    case 'members': $m['org'] = $str('society'); $m['grp'] = $str('group'); break;
    case 'bank': $m['org'] = $str('society') ?: $str('region'); if ($m['org'] === '') $m['owner'] = substr($str('importedBy'), 0, 60); break;
    case 'obligations': $m['org'] = $str('from'); $m['org2'] = $str('to'); break;
    case 'allocations': $m['org'] = $str('society') ?: $str('region'); break;
    case 'closings': $m['org'] = $str('society'); break;
    default: $m['org'] = $id; // districtContacts and agg are keyed by the organisation itself
  }
  return $m;
}
/** Shape check of one record: '' when fine, else the reason. */
function check_row(string $tbl, string $id, $d): string {
  if (!is_array($d) || array_is_list($d)) return 'not_object';
  if ($tbl === 'agg') {
    foreach (['charged', 'received'] as $k) { $a = $d[$k] ?? null; if (!is_array($a) || count($a) > 12) return $k; foreach ($a as $x) if (!is_int($x) && !is_float($x)) return $k; }
  } elseif (!is_string($d['id'] ?? null) || ($id !== $d['id'] && $id !== $d['id'] . ':duplicate')) return 'id';
  foreach (TABLES[$tbl] as $k) if (array_key_exists($k, $d) && $d[$k] !== null && !is_int($d[$k]) && !is_float($d[$k])) return $k;
  foreach (['rule' => '/^R-\d{1,2}\.\d{1,2}$/', 'status' => '/^[A-Za-z]{1,20}$/', 'kind' => '/^[A-Za-z]{1,20}$/'] as $k => $re)
    if (array_key_exists($k, $d) && $d[$k] !== null && (!is_string($d[$k]) || !preg_match($re, $d[$k]))) return $k;
  $m = row_meta($tbl, $id, $d);
  if (!preg_match(ORG_RE, $m['org']) || !preg_match(ORG_RE, $m['grp']) || ($m['org2'] !== 'CENTER' && !preg_match(ORG_RE, $m['org2']))) return 'org';
  if (in_array($tbl, ['members', 'closings', 'districtContacts', 'agg', 'obligations', 'allocations'], true) && $m['org'] === '') return 'org';
  if (!org_known($m['org']) || !org_known($m['org2']) || !org_known($m['grp'])) return 'org_unknown';
  if ($m['grp'] !== '' && !str_starts_with($m['grp'], $m['org'] . '-')) return 'group_of_other_society';
  foreach (['amount', 'paid', 'control'] as $k) if (isset($d[$k]) && (abs((float)$d[$k]) > 1e12 || abs(round((float)$d[$k], 2) - (float)$d[$k]) > 1e-6)) return $k; // tiyin precision, sane range
  return '';
}
/** '' when the person may store this version of the record, else the reason. $old/$prev: the stored row and its document. */
function may_write(array $s, string $tbl, array $m, array $d, ?array $prev, ?array $old, bool $live): string {
  $role = $s['role'];
  $edit = in_array($role, ['fin', 'acc'], true); // entering financial data (the app's 'edit' permission)
  if ($tbl === 'closings' && !in_array($role, ['head', 'fin', 'region', 'chair'], true)) return 'role';
  if (in_array($tbl, ['members', 'bank', 'allocations', 'districtContacts', 'agg'], true) && !$edit) return 'role'; // approvers approve; they do not enter data
  if ($tbl === 'closings' && $prev !== null) {
    // a closing is a snapshot: only a reopening may be added, and only by the region or the central office
    if (!in_array($role, ['head', 'fin', 'region'], true)) return 'reopen_role';
    $a = $prev; $b = $d; unset($a['reopened'], $b['reopened']);
    if (json_encode($a) !== json_encode($b) || !empty($prev['reopened'])) return 'closing_changed';
  }
  if ($tbl === 'closings' && $prev === null && $live) {
    // the control total must match the bank lines the server holds for that society and month, with nothing unassigned
    $y = (int)($d['year'] ?? 0); $mo = $d['month'] ?? null; $tot = 0.0;
    foreach (q("SELECT org, doc FROM fn_rows WHERE tbl = 'bank' AND (org = ? OR org = '')", [$m['org']])->fetchAll() as $b) {
      $x = json_decode($b['doc'], true); if (!is_array($x) || ($x['month'] ?? null) !== $mo || ($x['status'] ?? '') === 'duplicate') continue;
      $t = strtotime((string)($x['date'] ?? '')); if ($t === false || (int)gmdate('Y', $t + 5 * 3600) !== $y) continue;
      if ($b['org'] === '' && (($x['region'] ?? '') !== '' || ($x['account'] ?? null) !== ($d['account'] ?? false))) continue;
      if (($x['status'] ?? '') === 'unclear') return 'closing_unclear';
      $tot += (float)($x['amount'] ?? 0);
    }
    if (abs($tot - (float)($d['control'] ?? -1)) > 0.005) return 'closing_total';
    foreach (q("SELECT doc FROM fn_rows WHERE tbl = 'closings' AND org = ?", [$m['org']])->fetchAll(PDO::FETCH_COLUMN) as $c) {
      $c = json_decode($c, true); if (is_array($c) && ($c['month'] ?? null) === $mo && (int)($c['year'] ?? 2026) === $y && empty($c['reopened'])) return 'closing_twice';
    }
  }
  if ($tbl === 'allocations' && ($e = split_error($d))) return $e;
  if ($tbl === 'allocations' && $prev === null && is_string($d['ref'] ?? null)) {
    // the split is of the receipt it names: same amount
    $b = q("SELECT doc FROM fn_rows WHERE tbl = 'bank' AND id = ?", [$d['ref']])->fetchColumn();
    if ($b !== false && abs((float)(json_decode($b, true)['amount'] ?? -1) - (float)($d['amount'] ?? 0)) > 0.005) return 'split_amount';
  }
  if ($tbl === 'members' && is_string($d['cardNo'] ?? null) && ($prev === null || ($prev['cardNo'] ?? null) !== $d['cardNo'])) {
    // a membership card number is unique across the republic
    $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], substr(json_encode(['cardNo' => $d['cardNo']], JSON_UNESCAPED_UNICODE), 1, -1)) . '%';
    foreach (q("SELECT doc FROM fn_rows WHERE tbl = 'members' AND id <> ? AND doc LIKE ?", [(string)($d['id'] ?? ''), $like])->fetchAll(PDO::FETCH_COLUMN) as $o)
      if ((json_decode($o, true)['cardNo'] ?? null) === $d['cardNo']) return 'card_taken';
  }
  $own = fn($x) => covers($s, $x['org']) || ($x['org'] === '' && $x['owner'] !== '' && $x['owner'] === owner_of($s)) || ($tbl === 'obligations' && covers($s, $x['org2']));
  if (!$own($m) || ($old && !$own($old))) return 'scope';
  if ($tbl === 'obligations') {
    $p = $prev ?? [];
    $rc = fn($x) => json_encode(array_values(is_array($x['receipts'] ?? null) ? $x['receipts'] : []));
    // the terms of a transfer (who pays whom, how much, for what) are set by the paying side's split; nobody else changes them
    if ($prev !== null && !covers($s, $m['org']) || ($prev !== null && !$edit)) {
      foreach (['from', 'to', 'kind', 'rule', 'month', 'amount', 'originalAmount', 'pct', 'base', 'allocation', 'allocationId', 'receipt', 'society', 'region'] as $k)
        if (json_encode($d[$k] ?? null) !== json_encode($p[$k] ?? null)) return 'terms';
    }
    // a bank confirmation is entered by the RECEIVING side (or the central office), never by the payer or by whoever issued the order
    if ($rc($d) !== $rc($p)) {
      if (!in_array($role, ['head', 'fin', 'region'], true)) return 'confirm_role';
      [$t, $sid] = scope_type($s);
      if ($t === 'region' && ($m['org2'] !== $sid || $m['org'] === $sid)) return 'confirm_side';
      $author = $p['createdById'] ?? $d['createdById'] ?? null;
      if ($author !== null && (int)$author === (int)$s['id']) return 'separation';
      // confirmations are history: earlier ones stay as they were, a reversal only adds its mark
      $was = is_array($p['receipts'] ?? null) ? array_values($p['receipts']) : []; $now = array_values(is_array($d['receipts'] ?? null) ? $d['receipts'] : []);
      if (count($now) < count($was)) return 'receipt_removed';
      if (count($now) > count($was)) {
        // a confirmation needs an issued order, a positive amount within what is still owed, and a bank reference used nowhere else
        if (!is_string($d['orderNo'] ?? null) || $d['orderNo'] === '' || ($d['status'] ?? '') === 'voided') return 'no_order';
        foreach (array_slice($now, count($was)) as $x) {
          if (!is_array($x) || !is_numeric($x['amount'] ?? null) || (float)$x['amount'] <= 0 || !is_string($x['reference'] ?? null) || trim($x['reference']) === '') return 'receipt';
          $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], substr(json_encode(['reference' => $x['reference']], JSON_UNESCAPED_UNICODE), 1, -1)) . '%';
          foreach (q("SELECT id, doc FROM fn_rows WHERE tbl = 'obligations' AND doc LIKE ?", [$like])->fetchAll() as $o) {
            $od = $o['id'] === (string)$d['id'] ? $p : json_decode($o['doc'], true);
            foreach ((array)($od['receipts'] ?? []) as $y) if (is_array($y) && empty($y['reversed']) && ($y['reference'] ?? null) === $x['reference']) return 'reference_used';
          }
        }
        if ((float)($d['paid'] ?? 0) > (float)($d['amount'] ?? 0) + 0.005) return 'overpaid';
      }
      foreach ($was as $i => $x) {
        $y = $now[$i]; if (!is_array($x) || !is_array($y)) return 'receipt';
        if (!empty($x['reversed']) && json_encode($x) !== json_encode($y)) return 'receipt_changed';
        unset($x['reversed'], $y['reversed']); if (json_encode($x) !== json_encode($y)) return 'receipt_changed';
      }
    }
    // the sample's starting orders (OB-…, never saved) already carry their number: confirming one is not issuing it
    $sample = $prev === null && !$live && preg_match('/^OB-/', (string)($d['id'] ?? ''));
    if (($d['orderNo'] ?? null) !== ($p['orderNo'] ?? null) && !$sample) {
      if (!covers($s, $m['org']) || !$edit) return 'order_side';
      if ((int)($d['createdById'] ?? -1) !== (int)$s['id']) return 'author'; // the issuer is the person signed in, nobody else
    } elseif (($d['createdById'] ?? null) !== ($p['createdById'] ?? null) && $prev !== null) return 'author';
    // the paid amount is the sum of the confirmations in force; it cannot be typed in
    if (is_array($d['receipts'] ?? null)) {
      $sum = 0.0; foreach ($d['receipts'] as $x) if (is_array($x) && empty($x['reversed'])) { if (!is_int($x['amount'] ?? null) && !is_float($x['amount'] ?? null)) return 'receipt'; $sum += $x['amount']; }
      if (abs($sum - (float)($d['paid'] ?? 0)) > 0.005) return 'paid';
    } elseif ($prev !== null ? abs((float)($d['paid'] ?? 0) - (float)($p['paid'] ?? 0)) > 0.005
      // a new obligation starts unpaid; only the sample's own starting rows (OB-…) arrive already paid
      : ((float)($d['paid'] ?? 0) > 0 && ($live || !preg_match('/^OB-/', (string)$d['id'])))) return 'paid';
  }
  if (period_closed($tbl, $m, $d) || ($prev !== null && period_closed($tbl, row_meta($tbl, (string)($prev['id'] ?? ''), $prev), $prev))) return 'period_closed';
  return '';
}

/** Validate an account form; returns the columns to store. */
function account_fields(array $b): array {
  $name = trim((string)($b['full_name'] ?? '')); $email = strtolower(trim((string)($b['email'] ?? '')));
  $role = (string)($b['role'] ?? ''); $scope = strtoupper(trim((string)($b['scope'] ?? '')));
  if ($name === '' || mb_strlen($name) > 120) fail(422, 'bad_name');
  if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 190) fail(422, 'bad_email');
  if (!isset(ROLES[$role])) fail(422, 'bad_role');
  if (!preg_match(SCOPE_RE[ROLES[$role]], $scope) || !org_known($scope)) fail(422, 'bad_scope');
  return ['full_name' => $name, 'email' => $email, 'role' => $role,
          'scope_org' => ROLES[$role] === 'group' || $scope === '' ? null : $scope, 'scope_group' => ROLES[$role] === 'group' ? $scope : null];
}

/** Plain-text e-mail through the hosting's mail(); false when it could not be handed over (the administrator then passes it on himself). */
function send_mail(string $to, string $subject, string $text): bool {
  global $CFG;
  if ((!empty($CFG['mail_off']) && empty($CFG['mail_dir'])) || !filter_var($to, FILTER_VALIDATE_EMAIL) || preg_match('/[\r\n]/', $to)) return false;
  if (!empty($CFG['mail_dir'])) { // test servers: the message is written to a folder instead of being sent
    file_put_contents($CFG['mail_dir'] . '/' . sprintf('%.6f', microtime(true)) . '-' . bin2hex(random_bytes(3)) . '.txt', "To: $to\nSubject: $subject\n\n$text");
    return true;
  }
  $from = (string)($CFG['mail_from'] ?? ('noreply@' . preg_replace('/[^a-z0-9.\-]/i', '', (string)($_SERVER['HTTP_HOST'] ?? 'localhost'))));
  if (!filter_var($from, FILTER_VALIDATE_EMAIL)) return false;
  $h = ['From: Federatsiya Nazorat <' . $from . '>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: 8bit', 'Auto-Submitted: auto-generated'];
  try { return @mail($to, mb_encode_mimeheader($subject, 'UTF-8'), $text, implode("\r\n", $h), '-f' . $from); } catch (Throwable $e) { return false; }
}
function site_url(): string { global $CFG; return rtrim((string)($CFG['site_url'] ?? ('https://' . ($_SERVER['HTTP_HOST'] ?? ''))), '/'); }
/** New account with a temporary password (valid TEMP_TTL); returns the password, shown once. */
function create_account(array $f, int $by, string $basis): string {
  if (q('SELECT 1 FROM fn_users WHERE email = ?', [$f['email']])->fetchColumn()) fail(409, 'email_exists');
  $pw = temp_password(); $hash = pw_hash($pw);
  try {
    q('INSERT INTO fn_users (email, full_name, role, scope_org, scope_group, pw_hash, created_by, temp_until) VALUES (?,?,?,?,?,?,?,?)',
      [$f['email'], $f['full_name'], $f['role'], $f['scope_org'], $f['scope_group'], $hash, $by, gmdate('Y-m-d H:i:s', time() + TEMP_TTL)]);
  } catch (PDOException $e) { if ($e->getCode() === '23000') fail(409, 'email_exists'); throw $e; }
  audit($by, 'admin.user_created', $f['email'], $basis);
  return $pw;
}
function temp_mail(string $email, string $name, string $pw): bool {
  $url = site_url();
  return send_mail($email, 'Federatsiya Nazorat: kirish / вход', "Assalomu alaykum, $name!\n\nFederatsiya Nazorat tizimiga kirish ochildi.\nManzil: $url\nLogin: $email\nVaqtinchalik parol: $pw\n\n"
    . "Parol 72 soat amal qiladi. Kirishda pochtangizga 6 xonali kod keladi; birinchi kirishda oʻz parolingizni oʻrnatasiz.\n\n---\n\n"
    . "Здравствуйте, $name!\n\nВам открыт доступ к системе Federatsiya Nazorat.\nАдрес: $url\nЛогин: $email\nВременный пароль: $pw\n\n"
    . "Пароль действует 72 часа. При входе на почту придёт 6-значный код; при первом входе вы зададите свой пароль.\n\nAgar siz soʻrov yubormagan boʻlsangiz, bu xatni eʼtiborsiz qoldiring. / Если вы не отправляли заявку, просто проигнорируйте это письмо.\n");
}
function public_request(array $r): array {
  return ['id' => (int)$r['id'], 'at' => $r['at'], 'email' => $r['email'], 'full_name' => $r['full_name'], 'phone' => $r['phone'], 'org' => $r['org'],
          'role' => $r['role'], 'note' => $r['note'], 'status' => $r['status'], 'decided_at' => $r['decided_at'], 'reason' => $r['reason'], 'decided_by' => $r['decider'] ?? null];
}

/* ---------- routing ---------- */
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = preg_replace('#^/api#', '', parse_url((string)($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH) ?? '');
if ($method !== 'GET' && ($_SERVER['HTTP_X_FN'] ?? '') !== '1') fail(403, 'bad_request');
$host = $_SERVER['HTTP_HOST'] ?? '';
$scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http'; // the site itself forces https; plain http is the local test server
if (isset($_SERVER['HTTP_ORIGIN']) && $_SERVER['HTTP_ORIGIN'] !== $scheme . '://' . $host) fail(403, 'bad_origin');
$raw = file_get_contents('php://input', false, null, 0, $path === '/rows' ? 12000000 : ($path === '/state' ? 300000 : ($path === '/admin/orgs' ? 4000000 : 20000))) ?: '';
$body = $raw !== '' ? json_decode($raw, true) : [];
if (!is_array($body)) fail(400, 'bad_json');

try {
  // first administrator: only while there are no accounts at all, and only with the token from config.php
  if ($method === 'POST' && $path === '/setup') {
    if (!hash_equals((string)$CFG['setup_token'], (string)($_SERVER['HTTP_X_FN_SETUP'] ?? '')) || strlen((string)$CFG['setup_token']) < 32) fail(403, 'bad_request');
    if ((int)q('SELECT COUNT(*) FROM fn_users')->fetchColumn() > 0) fail(409, 'already_set_up');
    $f = account_fields($body + ['role' => 'admin', 'scope' => '']);
    if ($f['role'] !== 'admin') fail(422, 'bad_role');
    $pw = temp_password();
    $hash = pw_hash($pw);
    tx(function () use ($f, $hash) {
      if ((int)q('SELECT COUNT(*) FROM fn_users FOR UPDATE')->fetchColumn() > 0) fail(409, 'already_set_up');
      q('INSERT INTO fn_users (email, full_name, role, scope_org, scope_group, pw_hash) VALUES (?,?,?,?,?,?)', [$f['email'], $f['full_name'], 'admin', null, null, $hash]);
      audit(null, 'admin.setup', $f['email'], 'Birinchi administrator');
    });
    out(200, ['email' => $f['email'], 'password' => $pw]);
  }

  if ($method === 'POST' && $path === '/login') {
    $email = strtolower(trim((string)($body['email'] ?? ''))); $pw = (string)($body['password'] ?? '');
    q('DELETE FROM fn_attempts WHERE at < ?', [gmdate('Y-m-d H:i:s', time() - 900)]);
    if ((int)q('SELECT COUNT(*) FROM fn_attempts WHERE ip = ?', [ip()])->fetchColumn() >= 20) { login_log(null, $email, 'blocked'); fail(429, 'rate'); }
    // sessions nobody will come back to (closed tab, expired) are cleared here rather than kept forever
    q("DELETE FROM fn_sessions WHERE created_at < ? OR last_seen < ? OR (stage <> 'full' AND created_at < ?)", [gmdate('Y-m-d H:i:s', time() - ABSOLUTE), gmdate('Y-m-d H:i:s', time() - IDLE), gmdate('Y-m-d H:i:s', time() - PW_STAGE)]);
    $u = q('SELECT * FROM fn_users WHERE email = ?', [$email])->fetch();
    // a lock that has run out starts the count again: one more wrong password must not lock at once
    if ($u && $u['locked_until'] && strtotime($u['locked_until'] . ' UTC') <= time()) { q('UPDATE fn_users SET fails = 0, locked_until = NULL WHERE id = ? AND locked_until = ?', [$u['id'], $u['locked_until']]); $u['fails'] = 0; $u['locked_until'] = null; }
    // same work whether or not the e-mail exists, so timing does not reveal accounts
    $ok = password_verify($pw, $u['pw_hash'] ?? dummy_hash());
    if ($u && $u['locked_until'] && strtotime($u['locked_until'] . ' UTC') > time()) { login_log((int)$u['id'], $email, 'locked'); fail(429, 'rate'); }
    if (!$u || !$ok) {
      login_log($u ? (int)$u['id'] : null, $email, $u ? 'bad_password' : 'unknown');
      q('INSERT INTO fn_attempts (ip, at) VALUES (?, ?)', [ip(), now()]);
      if ($u) {
        q('UPDATE fn_users SET fails = fails + 1, locked_until = IF(fails >= 5, ?, locked_until) WHERE id = ?', [gmdate('Y-m-d H:i:s', time() + 900), $u['id']]);
        if ((int)$u['fails'] + 1 >= 5) audit((int)$u['id'], 'auth.locked', $u['email'], '5 notoʻgʻri urinish');
      }
      fail(400, 'invalid_credentials');
    }
    if (!$u['active']) { login_log((int)$u['id'], $email, 'off'); fail(403, 'no_profile'); }
    if ($u['must_change'] && $u['temp_until'] && strtotime($u['temp_until'] . ' UTC') < time()) { login_log((int)$u['id'], $email, 'temp_expired'); fail(403, 'temp_expired'); }
    $r = tx(function () use ($u) {
      $now = lock_user((int)$u['id']);
      // the password was checked against $u; if an administrator reset it meanwhile, this sign-in does not count
      if ($now['pw_hash'] !== $u['pw_hash'] || !$now['active'] || ($now['locked_until'] && strtotime($now['locked_until'] . ' UTC') > time())) fail(400, 'invalid_credentials');
      q('UPDATE fn_users SET fails = 0 WHERE id = ?', [$u['id']]);
      if ($now['role'] === 'admin' || device_known($now)) { // the administrator, or a device that passed the code before: the password is enough
        new_session((int)$u['id'], 'full', (int)$now['cred_ver']);
        q('UPDATE fn_users SET last_login = ? WHERE id = ?', [now(), $u['id']]);
        audit((int)$u['id'], 'auth.login', $u['email'], $now['role'] === 'admin' ? 'Parol bilan' : 'Tanish qurilma');
        login_log((int)$u['id'], $u['email'], 'ok');
        return ['step' => 'done'];
      }
      $sid = new_session((int)$u['id'], 'password', (int)$now['cred_ver']);
      login_log((int)$u['id'], $u['email'], 'code_asked');
      return ['step' => 'code', 'mailed' => send_code($now, $sid, true) === 'sent', 'app' => $now['totp'] !== null, 'to' => mask_email($u['email'])];
    });
    out(200, $r);
  }

  if ($method === 'POST' && $path === '/mfa/enroll') {
    $s = need('password');
    if ($s['totp'] !== null) fail(409, 'already_enrolled');
    $secret = b32enc(random_bytes(20));
    q('UPDATE fn_users SET totp_pending = ? WHERE id = ?', [seal($s['sid'] . ':' . $secret), $s['id']]);
    out(200, ['secret' => $secret, 'uri' => 'otpauth://totp/' . rawurlencode('Federatsiya Nazorat:' . $s['email']) . '?secret=' . $secret . '&issuer=' . rawurlencode('Federatsiya Nazorat') . '&digits=6&period=30']);
  }

  // another e-mailed code: during sign-in (password stage) or to confirm an action (full session)
  if ($method === 'POST' && ($path === '/mfa/resend' || $path === '/mfa/send')) {
    $s = $path === '/mfa/resend' ? need('password') : need('full');
    // a new code for an action is sent at once when none is waiting; repeats wait a minute, at most 5 in a row
    $r = tx(function () use ($s, $path) { $u = lock_user((int)$s['id']); return send_code($u, $s['sid'], $path === '/mfa/send' && !$u['mail_code']); });
    if ($r === 'wait') fail(429, 'wait');
    out(200, ['mailed' => $r === 'sent', 'to' => mask_email($s['email'])]);
  }

  if ($method === 'POST' && $path === '/mfa/verify') {
    $s = need('password');
    $code = (string)($body['code'] ?? '');
    $r = tx(function () use ($s, $code) {
      $u = lock_user((int)$s['id']); // one verification per account at a time: a code cannot be used twice in parallel
      if ($u['locked_until'] && strtotime($u['locked_until'] . ' UTC') > time()) return 'rate';
      $byMail = mail_code_ok($u, $s['sid'], $code);
      $enrolling = !$byMail && $u['totp'] === null;
      $secret = null;
      if (!$byMail && !$enrolling) $secret = unseal($u['totp']);
      elseif (!$byMail && $u['totp_pending'] !== null) { $p = explode(':', (string)unseal($u['totp_pending']), 2); if (count($p) === 2 && hash_equals($p[0], $s['sid'])) $secret = $p[1]; }
      $step = $byMail ? (int)$u['totp_step'] : (($secret !== null && preg_match('/^\d{6}$/', $code)) ? totp_match($secret, $code, (int)$u['totp_step']) : 0);
      if (!$byMail && !$step) {
        login_log((int)$u['id'], $u['email'], 'bad_code');
        q('INSERT INTO fn_attempts (ip, at) VALUES (?, ?)', [ip(), now()]);
        // 5 wrong codes on one account, across all its sessions: locked for 15 min, every session closed
        if ((int)$u['mfa_fails'] + 1 >= 5) {
          q('UPDATE fn_users SET mfa_fails = 0, locked_until = ?, cred_ver = cred_ver + 1 WHERE id = ?', [gmdate('Y-m-d H:i:s', time() + 900), $u['id']]);
          q('DELETE FROM fn_sessions WHERE user_id = ?', [$u['id']]);
          audit((int)$u['id'], 'auth.locked', $u['email'], '5 notoʻgʻri 2FA kodi');
          return 'rate';
        }
        q('UPDATE fn_users SET mfa_fails = mfa_fails + 1 WHERE id = ?', [$u['id']]);
        return 'bad';
      }
      if (q('DELETE FROM fn_sessions WHERE id = ? AND cred_ver = ?', [$s['sid'], $u['cred_ver']])->rowCount() !== 1) return 'gone';
      q('UPDATE fn_users SET totp_step = ?, mfa_fails = 0, last_login = ?' . ($enrolling ? ', totp = ?, totp_pending = NULL' : '') . ' WHERE id = ?', $enrolling ? [$step, now(), seal($secret), $u['id']] : [$step, now(), $u['id']]);
      new_session((int)$u['id'], 'full', (int)$u['cred_ver']); // a new id: the one seen before 2FA is never promoted
      remember_device((int)$u['id'], (int)$u['cred_ver']); // the code is asked once per device
      if ($enrolling) audit((int)$u['id'], 'auth.2fa_enrolled', $u['email'], 'Ikki bosqichli himoya ulandi');
      audit((int)$u['id'], 'auth.login', $u['email']);
      login_log((int)$u['id'], $u['email'], 'ok_code');
      return 'ok';
    });
    if ($r === 'rate') { cookie('', 0); fail(429, 'rate'); }
    if ($r === 'gone') { cookie('', 0); fail(401, 'no_session'); }
    if ($r === 'bad') fail(422, 'mfa_verification_failed');
    out(200, ['ok' => true]);
  }

  /* ---------- working data: one row per record, each checked against the person's organisation ---------- */
  if ($method === 'GET' && $path === '/state') {
    $s = need('full');
    $d = tx(function () use ($s) {
      // the holiday calendar is one document, shared by everyone
      $v = (int)q("SELECT v FROM fn_meta WHERE k = 'state_version' LOCK IN SHARE MODE")->fetchColumn();
      $hol = q("SELECT doc FROM fn_state WHERE part = 'holidays'")->fetchColumn();
      $rows = [];
      [$t, $sid] = scope_type($s);
      if ($t === 'republic') $st = q('SELECT tbl, id, org, org2, grp, owner, ver, doc FROM fn_rows');
      elseif ($t === 'group') $st = q('SELECT tbl, id, org, org2, grp, owner, ver, doc FROM fn_rows WHERE grp = ? OR org = ?', [$sid, $sid]);
      else $st = q('SELECT tbl, id, org, org2, grp, owner, ver, doc FROM fn_rows WHERE org = ? OR org LIKE ? OR org2 = ? OR org2 LIKE ? OR (org = \'\' AND owner = ?)',
        [$sid, $sid . '-%', $sid, $sid . '-%', owner_of($s)]);
      foreach ($st as $r) {
        if (!can_read($s, $r)) continue; // what is not yours never leaves the server
        $rows[$r['tbl']][] = ['id' => $r['id'], 'ver' => (int)$r['ver'], 'doc' => $r['doc']];
      }
      $events = [];
      $ev = $t === 'republic' ? q('SELECT at, scope, kind, text, obj, basis, label FROM fn_events ORDER BY id DESC LIMIT 5000')
        : q('SELECT at, scope, kind, text, obj, basis, label FROM fn_events WHERE scope = ? OR scope LIKE ? ORDER BY id DESC LIMIT 5000', [$sid, $sid . '-%']);
      foreach ($ev as $e) {
        if (!sees_scope($s, $e['scope'])) continue;
        $events[] = ['at' => $e['at'], 'user' => $e['label'], 'kind' => $e['kind'], 'text' => $e['text'], 'obj' => $e['obj'], 'basis' => $e['basis']];
        if (count($events) >= 5000) break;
      }
      return ['dataset' => dataset(), 'version' => $v, 'holidays' => $hol === false ? null : $hol, 'orgs' => orgs_doc(), 'rows' => (object)$rows, 'events' => $events];
    });
    out(200, $d);
  }
  if ($method === 'POST' && $path === '/rows') {
    $s = need('full');
    $role = $s['role'];
    if (!in_array($role, WRITERS, true)) fail(403, 'forbidden');
    $in = $body['rows'] ?? null; $evs = $body['events'] ?? [];
    if (($body['dataset'] ?? '') !== dataset()) fail(409, 'dataset_changed'); // a page opened before the switch to real work saves nothing
    if (!is_array($in) || !array_is_list($in) || count($in) > 20000 || !is_array($evs) || !array_is_list($evs) || count($evs) > 200) fail(422, 'bad_request');
    $note = mb_substr(trim((string)($body['note'] ?? '')), 0, 250);
    $clean = [];
    $seen = [];
    foreach ($in as $i => $r) {
      if (!is_array($r) || !is_string($r['tbl'] ?? null) || !is_string($r['id'] ?? null) || !is_int($r['base'] ?? null) || !is_string($r['doc'] ?? null)) fail(422, 'bad_request', ['row' => $i]);
      if (!isset(TABLES[$r['tbl']]) || !preg_match('/^[A-Za-z0-9_.:~-]{1,100}$/', $r['id']) || strlen($r['doc']) > ($r['tbl'] === 'bank' ? 4000000 : 65000)) fail(422, 'bad_row', ['row' => $i]);
      if (isset($seen[$r['tbl'] . ':' . $r['id']])) fail(422, 'bad_row', ['row' => $i, 'why' => 'twice']);
      $seen[$r['tbl'] . ':' . $r['id']] = true;
      $doc = json_decode($r['doc'], true);
      $err = check_row($r['tbl'], $r['id'], $doc);
      if ($err) fail(422, 'bad_row', ['row' => $i, 'id' => $r['id'], 'why' => $err]);
      $clean[] = ['tbl' => $r['tbl'], 'id' => $r['id'], 'base' => $r['base'], 'doc' => $r['doc'], 'd' => $doc, 'm' => row_meta($r['tbl'], $r['id'], $doc)];
    }
    foreach ($evs as $e) if (!is_array($e) || !is_string($e['kind'] ?? null) || !preg_match('/^[a-z]{2,20}$/', $e['kind'])) fail(422, 'bad_request');
    $res = tx(function () use ($s, $clean, $evs, $note) {
      $me = lock_user((int)$s['id']);
      if (!$me['active'] || (int)$me['cred_ver'] !== (int)$s['s_ver']) return null; // switched off or reset meanwhile
      // saves run one after another: checks across records (closing totals, unique references and card numbers) see a settled ledger
      $live = q("SELECT v FROM fn_meta WHERE k = 'dataset' FOR UPDATE")->fetchColumn() === 'live';
      $vers = []; $stale = []; $olds = [];
      $order = $clean; usort($order, fn($x, $y) => strcmp($x['tbl'] . "\0" . $x['id'], $y['tbl'] . "\0" . $y['id'])); // one lock order for everyone
      foreach ($order as $r) {
        $old = q('SELECT org, org2, grp, owner, ver, doc FROM fn_rows WHERE tbl = ? AND id = ? FOR UPDATE', [$r['tbl'], $r['id']])->fetch();
        $olds[$r['tbl'] . ':' . $r['id']] = $old;
        if ((int)($old['ver'] ?? 0) !== $r['base']) $stale[] = $r['tbl'] . ':' . $r['id'];
      }
      if ($stale) { db()->rollBack(); out(409, ['error' => 'conflict', 'rows' => $stale]); } // nothing of the batch is written
      foreach ($clean as $r) {
        $old = $olds[$r['tbl'] . ':' . $r['id']];
        // the writer must own the record as it was AND as it will be: nobody moves a record into or out of another organisation
        $why = may_write($s, $r['tbl'], $r['m'], $r['d'], $old ? json_decode($old['doc'], true) : null, $old ?: null, $live);
        if ($why) fail(403, 'forbidden_row', ['id' => $r['id'], 'why' => $why]);
        if ($old) q('INSERT INTO fn_rows_hist (tbl, rid, ver, doc, saved_at, saved_by) VALUES (?,?,?,?,?,?)', [$r['tbl'], $r['id'], $old['ver'], $old['doc'], now(), $s['id']]);
        $v = (int)($old['ver'] ?? 0) + 1;
        q('INSERT INTO fn_rows (tbl, id, org, org2, grp, owner, ver, doc, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)
           ON DUPLICATE KEY UPDATE org = VALUES(org), org2 = VALUES(org2), grp = VALUES(grp), owner = VALUES(owner), ver = VALUES(ver), doc = VALUES(doc), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)',
          [$r['tbl'], $r['id'], $r['m']['org'], $r['m']['org2'], $r['m']['grp'], $r['m']['owner'], $v, $r['doc'], now(), $s['id']]);
        $vers[$r['tbl'] . ':' . $r['id']] = $v;
      }
      foreach ($clean as $r) if ($r['tbl'] === 'obligations' && !$olds[$r['tbl'] . ':' . $r['id']] && is_string($r['d']['allocationId'] ?? null)) {
        $a = q("SELECT doc FROM fn_rows WHERE tbl = 'allocations' AND id = ?", [$r['d']['allocationId']])->fetchColumn();
        $a = $a === false ? null : json_decode($a, true); $to = ($r['d']['to'] ?? '') === 'CENTER' ? 'center' : 'region';
        $part = null; foreach ((array)($a['rows'] ?? []) as $x) if (is_array($x) && ($x['to'] ?? '') === $to) $part = (float)($x['sum'] ?? 0);
        if ($a !== null && ($part === null || abs($part - (float)($r['d']['amount'] ?? 0)) > 0.005)) fail(403, 'forbidden_row', ['id' => $r['id'], 'why' => 'split_part_amount']);
      }
      // the business journal: time, person and organisation are stamped here, never taken from the browser
      $label = $s['full_name'] . ' (' . $s['role'] . ')';
      foreach ($evs as $e) q('INSERT INTO fn_events (at, user_id, label, scope, kind, text, obj, basis) VALUES (?,?,?,?,?,?,?,?)',
        [gmdate('Y-m-d H:i:s'), $s['id'], $label, ($o = event_scope((string)($e['obj'] ?? ''), '')) !== '' && covers($s, $o) ? $o : scope_id($s), $e['kind'], mb_substr((string)($e['text'] ?? ''), 0, 500), mb_substr((string)($e['obj'] ?? ''), 0, 100), mb_substr((string)($e['basis'] ?? ''), 0, 500)]);
      audit((int)$s['id'], 'data.rows', count($clean) . ' / ' . count($evs), $note !== '' ? $note : null);
      return ['vers' => $vers];
    });
    if ($res === null) fail(401, 'no_session');
    out(200, ['vers' => (object)$res['vers']]);
  }
  if ($method === 'POST' && $path === '/state') {
    // the holiday calendar: administrator only, one document with a version
    $s = need('full');
    if ($s['role'] !== 'admin') fail(403, 'forbidden');
    $doc = $body['doc'] ?? null; $base = $body['base'] ?? null;
    if (($body['part'] ?? '') !== 'holidays' || !is_int($base) || $base < 0 || !is_string($doc) || strlen($doc) > 200000 || !is_array(json_decode($doc, true))) fail(422, 'bad_request');
    $note = mb_substr(trim((string)($body['note'] ?? '')), 0, 250);
    $v = tx(function () use ($s, $doc, $base, $note) {
      $me = lock_user((int)$s['id']);
      if (!$me['active'] || (int)$me['cred_ver'] !== (int)$s['s_ver']) return null;
      $v = (int)q("SELECT v FROM fn_meta WHERE k = 'state_version' FOR UPDATE")->fetchColumn();
      if ($base !== $v) return -$v - 1;
      q("INSERT INTO fn_state_history (part, version, doc, saved_at, saved_by) SELECT part, ?, doc, updated_at, updated_by FROM fn_state WHERE part = 'holidays'", [$v]);
      q("INSERT INTO fn_state (part, doc, updated_at, updated_by) VALUES ('holidays',?,?,?) ON DUPLICATE KEY UPDATE doc = VALUES(doc), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)", [$doc, now(), $s['id']]);
      q("UPDATE fn_meta SET v = ? WHERE k = 'state_version'", [(string)($v + 1)]);
      q("DELETE FROM fn_state_history WHERE part = 'holidays' AND id < (SELECT m FROM (SELECT MIN(id) m FROM (SELECT id FROM fn_state_history WHERE part = 'holidays' ORDER BY id DESC LIMIT 200) a) b)");
      audit((int)$s['id'], 'data.holidays', $s['email'], $note !== '' ? $note : null);
      return $v + 1;
    });
    if ($v === null) fail(401, 'no_session');
    if ($v < 0) out(409, ['error' => 'conflict', 'version' => -$v - 1]);
    out(200, ['version' => $v]);
  }

  // anyone may ask for an account; the answer is the same whether or not the e-mail is known, so it reveals nothing
  if ($method === 'POST' && $path === '/access/request') {
    if (trim((string)($body['website'] ?? '')) !== '') out(200, ['ok' => true]); // a field people never see: filled only by bots
    $name = trim(preg_replace('/\s+/u', ' ', (string)($body['full_name'] ?? ''))); $email = strtolower(trim((string)($body['email'] ?? '')));
    $phone = trim((string)($body['phone'] ?? '')); $org = trim(preg_replace('/\s+/u', ' ', (string)($body['org'] ?? '')));
    $role = (string)($body['role'] ?? ''); $note = trim((string)($body['note'] ?? ''));
    if ($name === '' || mb_strlen($name) > 120) fail(422, 'bad_name');
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 190) fail(422, 'bad_email');
    if (!preg_match('/^\+?[0-9 ()\-]{7,25}$/', $phone)) fail(422, 'bad_phone');
    if ($org === '' || mb_strlen($org) > 200) fail(422, 'bad_org');
    if (!isset(ROLES[$role]) || $role === 'admin') fail(422, 'bad_role');
    if (mb_strlen($note) > 500) fail(422, 'bad_request');
    $r = tx(function () use ($name, $email, $phone, $org, $role, $note) {
      q('SELECT v FROM fn_meta WHERE k = ? FOR UPDATE', ['schema']); // one request at a time: the limits below cannot be raced
      if ((int)q('SELECT COUNT(*) FROM fn_requests WHERE ip = ? AND at > ?', [ip(), gmdate('Y-m-d H:i:s', time() - 3600)])->fetchColumn() >= 3) return 'rate';
      if ((int)q("SELECT COUNT(*) FROM fn_requests WHERE status = 'new'")->fetchColumn() >= 300) return 'rate';
      // an account already there, or a request already waiting: nothing new is stored, the answer stays the same
      if (q('SELECT 1 FROM fn_users WHERE email = ?', [$email])->fetchColumn() || q("SELECT 1 FROM fn_requests WHERE email = ? AND status = 'new'", [$email])->fetchColumn()) return 'ok';
      q('INSERT INTO fn_requests (at, ip, email, full_name, phone, org, role, note) VALUES (?,?,?,?,?,?,?,?)', [now(), ip(), $email, $name, $phone, $org, $role, $note]);
      audit(null, 'access.requested', $email, $role . ' · ' . mb_substr($org, 0, 150));
      return 'new';
    });
    if ($r === 'rate') fail(429, 'rate');
    if ($r === 'new') foreach (q("SELECT email FROM fn_users WHERE role = 'admin' AND active = 1")->fetchAll(PDO::FETCH_COLUMN) as $to)
      send_mail($to, 'Federatsiya Nazorat: yangi soʻrov / новая заявка', "Kirish uchun yangi soʻrov / Новая заявка на доступ:\n\n$name\n$email\n$phone\n$org\nRol / роль: $role\n\n"
        . "Koʻrib chiqish / Рассмотреть: " . site_url() . " → Sozlamalar / Настройки → Soʻrovlar / Заявки\n");
    out(200, ['ok' => true]);
  }

  if ($method === 'GET' && $path === '/health') { q('SELECT 1')->fetchColumn(); out(200, ['ok' => true, 'schema' => FN_SCHEMA]); }
  if ($method === 'GET' && $path === '/me') { $s = need('full', false); out(200, me($s)); }

  if ($method === 'POST' && $path === '/password') {
    $s = need('full', false);
    $pw = (string)($body['password'] ?? '');
    if (!pw_ok($pw)) fail(422, 'weak_password');
    if (password_verify($pw, $s['pw_hash'])) fail(422, 'same_password');
    if (stripos($pw, explode('@', $s['email'])[0]) !== false && strlen(explode('@', $s['email'])[0]) >= 4) fail(422, 'weak_password');
    $hash = pw_hash($pw);
    tx(function () use ($s, $hash) {
      $u = lock_user((int)$s['id']);
      if ((int)$u['cred_ver'] !== (int)$s['s_ver']) fail(401, 'no_session');
      q('UPDATE fn_users SET pw_hash = ?, must_change = 0, temp_until = NULL, cred_ver = cred_ver + 1 WHERE id = ?', [$hash, $u['id']]);
      q('UPDATE fn_sessions SET cred_ver = ? WHERE id = ?', [(int)$u['cred_ver'] + 1, $s['sid']]);
      // the device in hand stays known (the code was entered on it); every other device asks again
      if (preg_match('/^[0-9a-f]{64}$/', (string)($_COOKIE['fn_dev'] ?? ''))) q('UPDATE fn_devices SET cred_ver = ? WHERE id = ? AND user_id = ?', [(int)$u['cred_ver'] + 1, hash('sha256', $_COOKIE['fn_dev']), $u['id']]);
      q('DELETE FROM fn_sessions WHERE user_id = ? AND id <> ?', [$u['id'], $s['sid']]); // other devices must sign in again
      audit((int)$u['id'], 'auth.password', $u['email'], 'Parol almashtirildi');
    });
    out(200, ['ok' => true]);
  }

  if ($method === 'POST' && $path === '/logout') {
    $s = session();
    if ($s) tx(function () use ($s) { q('DELETE FROM fn_sessions WHERE id = ?', [$s['sid']]); if ($s['stage'] === 'full') { audit((int)$s['id'], 'auth.logout', $s['email']); login_log((int)$s['id'], $s['email'], 'logout'); } });
    cookie('', 0);
    out(200, ['ok' => true]);
  }

  /* ---------- administration (role admin, full session, own password set) ---------- */
  if (str_starts_with($path, '/admin/')) {
    $a = need('full');
    if ($a['role'] !== 'admin') fail(403, 'forbidden');
    if ($method === 'GET' && $path === '/admin/users') out(200, array_map('public_user', q('SELECT * FROM fn_users ORDER BY full_name')->fetchAll()));
    if ($method === 'POST' && $path === '/admin/dataset') {
      if (($body['mode'] ?? '') !== 'live' || ($body['confirm'] ?? '') !== 'LIVE') fail(422, 'bad_request');
      tx(function () use ($a, $body) {
        if (q("SELECT v FROM fn_meta WHERE k = 'dataset' FOR UPDATE")->fetchColumn() === 'live') fail(409, 'already_live');
        fresh_mfa($a, $body['code'] ?? null);
        q('DELETE FROM fn_rows'); q('DELETE FROM fn_events');
        q("UPDATE fn_meta SET v = 'live' WHERE k = 'dataset'");
        audit((int)$a['id'], 'admin.dataset_live', 'live', 'Oʻquv maʼlumotlari oʻchirildi: ish rejimi');
      });
      out(200, ['ok' => true]);
    }
    if ($method === 'GET' && $path === '/admin/audit/verify') {
      $prev = null; $n = 0; $bad = null; $last = 0;
      // in batches: the whole journal is never held in memory at once
      while ($bad === null && ($batch = q('SELECT id, at, user_id, kind, object, basis, ip, prev_hash, hash FROM fn_audit WHERE id > ? ORDER BY id LIMIT 2000', [$last])->fetchAll())) foreach ($batch as $r) {
        $last = (int)$r['id'];
        $at = substr((string)$r['at'], 0, 26); if (strlen($at) === 19) $at .= '.000000';
        $h = hash_hmac('sha256', implode("\x1f", [$prev ?? 'GENESIS', $at, (string)$r['user_id'], $r['kind'], (string)$r['object'], (string)$r['basis'], (string)$r['ip']]), $GLOBALS['CFG']['audit_key']);
        if ($r['prev_hash'] !== $prev || !hash_equals($h, $r['hash'])) { $bad = (int)$r['id']; break; }
        $prev = $r['hash']; $n++;
      }
      out(200, ['ok' => $bad === null, 'checked' => $n, 'first_bad' => $bad]);
    }
    // the sign-in journal of the last week, and who is in the system right now
    if ($method === 'GET' && $path === '/admin/logins') {
      q('DELETE FROM fn_logins WHERE at < ?', [gmdate('Y-m-d H:i:s', time() - LOGIN_KEEP)]);
      $rows = q('SELECT l.at, l.email, l.event, l.ip, l.ua, u.full_name, u.role FROM fn_logins l LEFT JOIN fn_users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 3000')->fetchAll();
      $online = q("SELECT u.full_name, u.email, u.role, s.ip, s.ua, s.created_at, s.last_seen FROM fn_sessions s JOIN fn_users u ON u.id = s.user_id WHERE s.stage = 'full' AND s.last_seen >= ? ORDER BY s.last_seen DESC", [gmdate('Y-m-d H:i:s', time() - IDLE)])->fetchAll();
      out(200, ['keep_days' => LOGIN_KEEP / 86400, 'rows' => $rows, 'online' => $online]);
    }
    if ($method === 'GET' && $path === '/admin/audit') out(200, q('SELECT a.id, a.at, a.kind, a.object, a.basis, a.ip, u.full_name FROM fn_audit a LEFT JOIN fn_users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 300')->fetchAll());
    if ($method === 'POST' && $path === '/admin/users') {
      $f = account_fields($body);
      $pw = tx(fn() => create_account($f, (int)$a['id'], $f['role'] . ' ' . ($f['scope_group'] ?? $f['scope_org'] ?? 'republic')));
      out(200, ['email' => $f['email'], 'password' => $pw, 'mailed' => !empty($body['mail']) && temp_mail($f['email'], $f['full_name'], $pw)]);
    }
    // the organisation directory (societies with their bank accounts, support groups); nothing in use may disappear
    if ($method === 'POST' && $path === '/admin/orgs') {
      $d = orgs_valid($body['doc'] ?? null);
      $n = tx(function () use ($a, $d) {
        // only for real work: the sample records keep the built-in list
        if (q("SELECT v FROM fn_meta WHERE k = 'dataset' FOR UPDATE")->fetchColumn() !== 'live') fail(409, 'not_live');
        $keep = array_flip(array_merge(array_column($d['societies'], 'id'), array_column($d['groups'], 'id')));
        $used = [];
        foreach (q("SELECT org AS o FROM fn_rows WHERE org LIKE 'R%-S%' UNION SELECT org2 FROM fn_rows WHERE org2 LIKE 'R%-S%' UNION SELECT grp FROM fn_rows WHERE grp <> ''
                    UNION SELECT scope_org FROM fn_users WHERE scope_org LIKE 'R%-S%' UNION SELECT scope_group FROM fn_users WHERE scope_group IS NOT NULL")->fetchAll(PDO::FETCH_COLUMN) as $o)
          if ($o !== null && $o !== '' && !isset($keep[$o])) $used[] = $o;
        if ($used) fail(409, 'org_in_use', ['ids' => array_slice($used, 0, 20)]);
        $doc = json_encode($d, JSON_UNESCAPED_UNICODE);
        $old = q("SELECT doc FROM fn_state WHERE part = 'orgs'")->fetchColumn();
        if ($old !== false) q('INSERT INTO fn_state_history (part, version, doc, saved_at, saved_by) VALUES (?,?,?,?,?)', ['orgs', 0, $old, now(), $a['id']]);
        q('REPLACE INTO fn_state (part, doc, updated_at, updated_by) VALUES (?,?,?,?)', ['orgs', $doc, now(), $a['id']]);
        audit((int)$a['id'], 'admin.orgs', 'orgs', count($d['societies']) . ' jamiyat, ' . count($d['groups']) . ' guruh');
        return count($d['societies']);
      });
      out(200, ['ok' => true, 'societies' => $n]);
    }
    // a full copy of the working data for the administrator to keep (passwords, keys and codes are never in it)
    if ($method === 'GET' && $path === '/admin/backup') {
      $d = ['made' => now(), 'schema' => FN_SCHEMA, 'dataset' => dataset()];
      foreach (['fn_rows', 'fn_events', 'fn_state', 'fn_audit', 'fn_requests', 'fn_rows_hist'] as $tb) $d[$tb] = q("SELECT * FROM $tb")->fetchAll();
      $d['fn_users'] = q('SELECT id, email, full_name, role, scope_org, scope_group, active, must_change, created_at, created_by, last_login FROM fn_users')->fetchAll();
      audit((int)$a['id'], 'admin.backup', 'backup', count($d['fn_rows']) . ' yozuv');
      header('Content-Disposition: attachment; filename="nazorat-zaxira-' . gmdate('Y-m-d-Hi') . '.json"');
      out(200, $d);
    }
    if ($method === 'GET' && $path === '/admin/requests')
      out(200, array_map('public_request', q("SELECT r.*, u.full_name AS decider FROM fn_requests r LEFT JOIN fn_users u ON u.id = r.decided_by
        WHERE r.status = 'new' OR r.decided_at > ? ORDER BY r.status = 'new' DESC, r.id DESC LIMIT 200", [gmdate('Y-m-d H:i:s', time() - 30 * 86400)])->fetchAll()));
    if ($method === 'POST' && preg_match('#^/admin/requests/(\d+)/(approve|reject)$#', $path, $m)) {
      $id = (int)$m[1];
      if ($m[2] === 'reject') {
        $reason = trim((string)($body['reason'] ?? '')); if (mb_strlen($reason) > 300) fail(422, 'bad_request');
        $r = tx(function () use ($id, $a, $reason) {
          $r = q('SELECT * FROM fn_requests WHERE id = ? FOR UPDATE', [$id])->fetch();
          if (!$r) fail(404, 'not_found');
          if ($r['status'] !== 'new') fail(409, 'already_decided');
          q("UPDATE fn_requests SET status = 'rejected', decided_at = ?, decided_by = ?, reason = ? WHERE id = ?", [now(), $a['id'], $reason, $id]);
          audit((int)$a['id'], 'access.rejected', $r['email'], $reason);
          return $r;
        });
        out(200, ['ok' => true]);
      }
      $res = tx(function () use ($id, $a, $body) {
        $r = q('SELECT * FROM fn_requests WHERE id = ? FOR UPDATE', [$id])->fetch();
        if (!$r) fail(404, 'not_found');
        if ($r['status'] !== 'new') fail(409, 'already_decided');
        // the administrator decides role and organisation; the e-mail stays the one the person gave (the password goes there)
        $f = account_fields(['email' => $r['email'], 'full_name' => $body['full_name'] ?? $r['full_name'], 'role' => $body['role'] ?? '', 'scope' => $body['scope'] ?? '']);
        $pw = create_account($f, (int)$a['id'], 'Soʻrov #' . $id . ': ' . $f['role'] . ' ' . ($f['scope_group'] ?? $f['scope_org'] ?? 'republic'));
        q("UPDATE fn_requests SET status = 'approved', decided_at = ?, decided_by = ? WHERE id = ?", [now(), $a['id'], $id]);
        return ['f' => $f, 'pw' => $pw];
      });
      out(200, ['email' => $res['f']['email'], 'password' => $res['pw'], 'mailed' => temp_mail($res['f']['email'], $res['f']['full_name'], $res['pw'])]);
    }
    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/(reset|active)$#', $path, $m)) {
      $u = q('SELECT * FROM fn_users WHERE id = ?', [(int)$m[1]])->fetch();
      if (!$u) fail(404, 'not_found');
      if ((int)$u['id'] === (int)$a['id']) fail(422, 'not_self');
      if ($m[2] === 'reset') {
        $mfa = $body['mfa'] ?? false; if (!is_bool($mfa)) fail(422, 'bad_request');
        if ($mfa) tx(fn() => fresh_mfa($a, $body['code'] ?? null)); // wiping someone's 2FA needs the administrator's own fresh code
        $pw = temp_password(); $hash = pw_hash($pw);
        tx(function () use ($u, $a, $mfa, $hash) {
          lock_user((int)$u['id']);
          q('UPDATE fn_users SET pw_hash = ?, must_change = 1, temp_until = UTC_TIMESTAMP() + INTERVAL ' . (TEMP_TTL / 3600) . ' HOUR, fails = 0, mfa_fails = 0, locked_until = NULL, cred_ver = cred_ver + 1' . ($mfa ? ', totp = NULL, totp_pending = NULL, totp_step = 0' : '') . ' WHERE id = ?', [$hash, $u['id']]);
          q('DELETE FROM fn_sessions WHERE user_id = ?', [$u['id']]);
          audit((int)$a['id'], 'admin.password_reset', $u['email'], $mfa ? 'Parol va 2FA tiklandi' : 'Vaqtinchalik parol berildi');
        });
        out(200, ['email' => $u['email'], 'password' => $pw, 'mailed' => !empty($body['mail']) && temp_mail($u['email'], $u['full_name'], $pw)]);
      }
      $on = $body['active'] ?? null; if (!is_bool($on)) fail(422, 'bad_request');
      tx(function () use ($u, $a, $on) {
        // at least one administrator stays active, even when two switch each other off at the same moment
        if (!$on && $u['role'] === 'admin') {
          $left = q("SELECT id FROM fn_users WHERE role = 'admin' AND active = 1 FOR UPDATE")->fetchAll();
          if (count(array_filter($left, fn($r) => (int)$r['id'] !== (int)$u['id'])) < 1) fail(422, 'last_admin');
        }
        q('UPDATE fn_users SET active = ?, cred_ver = cred_ver + ? WHERE id = ?', [$on ? 1 : 0, $on ? 0 : 1, $u['id']]);
        if (!$on) q('DELETE FROM fn_sessions WHERE user_id = ?', [$u['id']]);
        audit((int)$a['id'], $on ? 'admin.user_on' : 'admin.user_off', $u['email']);
      });
      out(200, ['ok' => true]);
    }
  }
  fail(404, 'not_found');
} catch (Throwable $e) {
  error_log('fn api: ' . $e->getMessage());
  fail(500, 'server');
}
