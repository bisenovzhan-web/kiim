// Usage: npm run admin -- person@example.com
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDb} from './db.js';
const email=(process.argv[2]||'').toLowerCase(),db=openDb(process.env.DATA_DIR||join(fileURLToPath(new URL('.',import.meta.url)),'data'));
const done=email&&db.prepare('UPDATE users SET admin=1 WHERE email=?').run(email).changes;
console.log(done?`${email} is now an admin`:'No account with this email. Register in the app first.');
process.exit(done?0:1);
