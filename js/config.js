// Where the app signs in. Empty = demo mode (pick a role, data stays in this browser).
// On the server deploy/04-deploy-app.sh overwrites this file with { server: true, anonKey: '<public anon key>' }:
// the Supabase API is then reached on the same origin (/auth/v1, /rest/v1) through Caddy.
export const AUTH = { server: false, anonKey: '' };
