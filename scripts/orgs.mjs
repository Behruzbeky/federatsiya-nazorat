// Prints the organisation list (regions, societies, support groups) as JSON. The deploy script publishes it next to
// app.php as orgs.json: the server then refuses records of organisations that do not exist.
import { REGIONS, SOCIETIES, GROUPS } from '../js/data.js';
process.stdout.write(JSON.stringify([...REGIONS.map((r) => r.id), ...SOCIETIES.map((s) => s.id), ...GROUPS.map((g) => g.id)].sort()));
