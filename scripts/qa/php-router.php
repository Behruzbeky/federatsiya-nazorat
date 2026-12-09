<?php
// Local test server for the PHP sign-in: php -S localhost:8791 -t <repo> scripts/qa/php-router.php
// /api/* -> the API (FN_APP_DIR/app.php with its test config.php); /js/config.js -> php mode; the rest: static files.
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (str_starts_with($path, '/api/')) { require getenv('FN_APP_DIR') . '/app.php'; return true; }
if ($path === '/js/config.js') { header('Content-Type: text/javascript'); header('Cache-Control: no-store'); echo "export const AUTH = { server: true, api: 'php' };"; return true; }
if (str_ends_with($path, '.js')) { header('Content-Type: text/javascript'); readfile(__DIR__ . '/../..' . $path); return true; }
return false;
