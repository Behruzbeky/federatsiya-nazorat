// Where the app signs in.
//   server: false            local development and tests only (pick a role; never published)
//   server: true, api: 'php' shared hosting: PHP + MySQL behind /api (written by scripts/deploy-shared.py)
//   server: true, api: 'supabase', anonKey  the VPS (written by deploy/04-deploy-app.sh)
export const AUTH = { server: false, api: 'supabase', anonKey: '' };
